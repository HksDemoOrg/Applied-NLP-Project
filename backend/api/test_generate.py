"""
Tests for fal_generate.py against a MOCK fal server (no key, no credits used).

  python test_generate.py          # run the checks
  python test_generate.py --serve  # run a mock-only backend on :5000 for a
                                   # browser test (no Gemini/Prolog needed)

The mock imitates fal's sync API: POST /<model-id> with "Authorization: Key …"
returns {"audio": {"url": ...}, "seed": ...}; the url serves a 16 s WAV.
"""
import io
import math
import os
import shutil
import struct
import sys
import tempfile
import threading
import wave

from flask import Flask, jsonify, request, Response
from werkzeug.serving import make_server

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)


def make_wav(seconds=16.0, sr=44100, bpm=140):
    """Synthetic drum loop: kick on beats 1 & 3, snare on 2 & 4, closed hats on
    8ths — so the browser kit split (kit.js) has something real to find."""
    import random
    rnd = random.Random(7)
    n = int(seconds * sr)
    beat = 60 / bpm
    out = [0.0] * n

    def add(t0, dur, fn):
        s0 = int(t0 * sr)
        for k in range(int(dur * sr)):
            if s0 + k >= n:
                break
            out[s0 + k] += fn(k / sr)

    t, b = 0.0, 0
    while t < seconds:
        if b % 2 == 0:   # kick
            add(t, 0.35, lambda x: 0.9 * math.sin(2 * math.pi * (45 + 110 * math.exp(-x * 30)) * x) * math.exp(-x * 9))
        else:            # snare: noise + 190 Hz body
            add(t, 0.25, lambda x: (0.5 * (rnd.random() * 2 - 1) + 0.4 * math.sin(2 * math.pi * 190 * x)) * math.exp(-x * 18))
        for h in (0, 0.5):  # hats: differentiated noise ~ high-passed
            prev = [0.0]
            def hat(x, prev=prev):
                w = rnd.random() * 2 - 1
                v = w - prev[0]
                prev[0] = w
                return 0.18 * v * math.exp(-x * 60)
            add(t + h * beat, 0.06, hat)
        t += beat
        b += 1
    frames = bytearray()
    for v in out:
        frames += struct.pack('<h', int(max(-1, min(1, v)) * 26000))
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(bytes(frames))
    return buf.getvalue()


def mock_fal_app(state):
    m = Flask('mock_fal')

    @m.route('/<path:model>', methods=['POST'])
    def run(model):
        state['calls'].append({'model': model, 'auth': request.headers.get('Authorization'),
                               'body': request.get_json()})
        if state.get('fail'):
            return jsonify({'detail': 'mock failure'}), 500
        if request.headers.get('Authorization') != 'Key test-key':
            return jsonify({'detail': 'bad key'}), 401
        if 'demucs' in model:
            return jsonify({k: {'url': f"{state['base']}/files/{k}.mp3"} for k in ('drums', 'bass', 'other')})
        return jsonify({'audio': {'url': f"{state['base']}/files/clip.wav", 'content_type': 'audio/wav'},
                        'seed': 42})

    @m.route('/files/clip.wav')
    def clip():
        return Response(state['wav'], mimetype='audio/wav')

    @m.route('/files/<stem>.mp3')
    def stem(stem):
        # served as WAV bytes under an .mp3 name: browsers decode by content
        return Response(state['wav'], mimetype='audio/wav')

    return m


def start_mock():
    state = {'calls': [], 'wav': make_wav()}
    srv = make_server('127.0.0.1', 0, mock_fal_app(state))
    state['base'] = f'http://127.0.0.1:{srv.server_port}'
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return state, srv


def make_app():
    import fal_generate
    app = Flask('jarvis_generate_test')
    from flask_cors import CORS
    CORS(app)
    app.register_blueprint(fal_generate.bp)
    return app, fal_generate


failures = 0


def check(label, cond, extra=''):
    global failures
    print(f"{'✓' if cond else '✗'} {label}{'' if cond else '  ' + str(extra)}")
    if not cond:
        failures += 1


def run_tests():
    state, srv = start_mock()
    app, fg = make_app()
    tmp = tempfile.mkdtemp()
    fg.GEN_DIR = tmp
    fg.INDEX_PATH = os.path.join(tmp, 'index.json')
    os.environ['FAL_RUN_URL'] = state['base']
    os.environ.pop('JARVIS_GEN_OFFLINE', None)
    c = app.test_client()
    try:
        # 1. no key, empty cache → 503 with a clear message, fal never called
        os.environ.pop('FAL_KEY', None)
        r = c.post('/generate', json={'prompt': 'dark trap beat', 'bpm': 140})
        check('no key + empty cache → 503', r.status_code == 503, r.get_json())
        check('no key → fal not called', len(state['calls']) == 0)

        # 2. key set → fal called with Key auth, clip cached and served
        os.environ['FAL_KEY'] = 'test-key'
        r = c.post('/generate', json={'prompt': 'dark trap beat, punchy 808s', 'bpm': 140, 'seconds': 13.71})
        d = r.get_json()
        check('fal ok → 200 source=fal', r.status_code == 200 and d['source'] == 'fal', d)
        call = state['calls'][-1]
        check('model path is stable-audio-25 default', call['model'] == 'fal-ai/stable-audio-25/text-to-audio', call['model'])
        check('auth header uses "Key <FAL_KEY>"', call['auth'] == 'Key test-key', call['auth'])
        check('prompt carries BPM tag', '140 BPM' in call['body']['prompt'], call['body'])
        check('seconds_total is an int ≥ loop length', call['body']['seconds_total'] == 15, call['body'])
        check('key never in response', 'test-key' not in r.get_data(as_text=True))
        f = c.get(d['url'])
        check('cached file served', f.status_code == 200 and f.data[:4] == b'RIFF', f.status_code)
        check('reported cost ~$0.20', d.get('approx_cost_usd') == 0.20, d.get('approx_cost_usd'))

        # 3. second clip at another tempo so the matcher has a choice
        c.post('/generate', json={'prompt': 'lofi hip hop loop, dusty drums', 'bpm': 80})

        # 4. fal down → closest cached clip by prompt words
        state['fail'] = True
        r = c.post('/generate', json={'prompt': 'a dark trap beat with 808s', 'bpm': 140})
        d = r.get_json()
        check('fal 500 → 200 source=cache', r.status_code == 200 and d['source'] == 'cache', d)
        check('cache picks the trap clip', d.get('bpm') == 140 and 'trap' in d.get('prompt', ''), d)
        check('fal_error reported', 'fal HTTP 500' in (d.get('fal_error') or ''), d)

        # 5. unreachable fal (connection refused) → cache
        os.environ['FAL_RUN_URL'] = 'http://127.0.0.1:9'
        r = c.post('/generate', json={'prompt': 'lofi chill', 'bpm': 80})
        d = r.get_json()
        check('fal unreachable → cache lofi clip', d.get('source') == 'cache' and d.get('bpm') == 80, d)
        os.environ['FAL_RUN_URL'] = state['base']
        state['fail'] = False

        # 6. offline mode never calls fal
        n = len(state['calls'])
        os.environ['JARVIS_GEN_OFFLINE'] = '1'
        r = c.post('/generate', json={'prompt': 'trap', 'bpm': 140})
        check('offline → cache, no fal call', r.get_json().get('source') == 'cache' and len(state['calls']) == n)
        os.environ.pop('JARVIS_GEN_OFFLINE')

        # 7. SA3 model uses float duration + mp3
        os.environ['FAL_MODEL'] = 'fal-ai/stable-audio-3/small/music/text-to-audio'
        c.post('/generate', json={'prompt': 'house beat', 'bpm': 124, 'seconds': 15.48})
        b = state['calls'][-1]['body']
        check('SA3 body uses duration float', abs(b.get('duration', 0) - 15.98) < 1e-6 and b.get('output_format') == 'mp3', b)
        os.environ.pop('FAL_MODEL')

        # 8. stem split: fal demucs called with the clip's fal URL, stems cached
        os.environ['FAL_RUN_URL'] = state['base']
        clip_url = c.post('/generate', json={'prompt': 'boom bap beat', 'bpm': 92}).get_json()['url']
        n = len(state['calls'])
        r = c.post('/separate', json={'url': clip_url})
        d = r.get_json()
        check('separate → 200 source=fal', r.status_code == 200 and d.get('source') == 'fal', d)
        call = state['calls'][-1]
        check('separate calls fal-ai/demucs once', len(state['calls']) == n + 1 and call['model'] == 'fal-ai/demucs', call['model'])
        check('separate sends the original fal audio url', call['body'].get('audio_url', '').endswith('/files/clip.wav'), call['body'])
        check('separate returns drums/bass/other', sorted(d.get('stems', {})) == ['bass', 'drums', 'other'], d)
        check('stem file served', c.get(d['stems']['bass']).status_code == 200)
        r = c.post('/separate', json={'url': clip_url})
        check('second split served from cache, no fal call', r.get_json().get('source') == 'cache' and len(state['calls']) == n + 1)
        os.environ['JARVIS_GEN_OFFLINE'] = '1'
        check('cached stems work offline', c.post('/separate', json={'url': clip_url}).get_json().get('source') == 'cache')
        os.environ.pop('JARVIS_GEN_OFFLINE')
        # an old cache entry without fal_url is sent inline as a data URI
        idx = fg._load_index()
        idx[0].pop('fal_url', None); idx[0].pop('stems', None)
        fg._save_index(idx)
        c.post('/separate', json={'url': '/generated/' + idx[0]['file']})
        check('no fal_url → data URI upload', state['calls'][-1]['body']['audio_url'].startswith('data:audio/wav;base64,'))
        state['fail'] = True
        r = c.post('/separate', json={'url': '/generated/' + idx[1]['file']})
        check('split fails without cache → 503', r.status_code == 503, r.get_json())
        state['fail'] = False
        check('unknown clip → 404', c.post('/separate', json={'url': '/generated/nope.wav'}).status_code == 404)

        # 9. validation
        check('empty prompt → 400', c.post('/generate', json={'prompt': '  '}).status_code == 400)
        s = c.get('/generate/status').get_json()
        check('status reports key set, no key value', s['fal_key_set'] is True and 'test-key' not in str(s), s)
    finally:
        srv.shutdown()
        shutil.rmtree(tmp, ignore_errors=True)
    print(f'\n{failures} failure(s)')
    return failures


def serve():
    """Mock-only backend on :5000 for the browser test. Uses a temp cache dir."""
    state, _ = start_mock()
    app, fg = make_app()
    tmp = tempfile.mkdtemp()
    fg.GEN_DIR = tmp
    fg.INDEX_PATH = os.path.join(tmp, 'index.json')
    os.environ['FAL_RUN_URL'] = state['base']
    os.environ['FAL_KEY'] = 'test-key'
    print('mock backend on http://127.0.0.1:5000 (fal mocked at ' + state['base'] + ')', flush=True)
    app.run(port=5000, threaded=False)


if __name__ == '__main__':
    if '--serve' in sys.argv:
        serve()
    else:
        sys.exit(1 if run_tests() else 0)
