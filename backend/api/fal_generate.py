"""
fal_generate.py — text-to-beat generation via fal.ai, with an offline cache.

  POST /generate   {"prompt": "dark trap beat, punchy 808s", "bpm": 140, "seconds": 13.7}
     -> {"status": "ok", "source": "fal" | "cache", "url": "/generated/<file>", "bpm": 140, ...}
  GET  /generated/<file>   serves a cached clip (same origin as the API, CORS on)

The FAL_KEY lives only in the server's environment (backend/api/.env or the
shell). It is never returned to the browser and never written to disk.

Every successful fal generation is downloaded into backend/api/generated/
(gitignored) and indexed in generated/index.json. If fal fails (no key, bad
wifi, timeout, out of credits) the route falls back to the cached clip whose
prompt matches best, then to the most recent one, so a rehearsal run on good
wifi makes the live demo survive bad wifi.

Env:
  FAL_KEY              fal API key (required for live generation)
  FAL_MODEL            fal endpoint id (default fal-ai/stable-audio-25/text-to-audio)
  FAL_RUN_URL          base URL of fal's sync API (default https://fal.run) — tests point it at a mock
  FAL_TIMEOUT          seconds before giving up on fal and using the cache (default 60)
  JARVIS_GEN_OFFLINE   "1" = never call fal, always serve from cache
  FAL_STEMS_MODEL      fal endpoint for stem separation (default fal-ai/demucs)

  POST /separate   {"url": "/generated/<file>"}
     -> {"status": "ok", "source": "fal" | "cache", "stems": {"drums": "/generated/...", "bass": ..., "other": ...}}
  Splits a generated clip into drums / bass / other (melody) with Demucs on
  fal (~$0.0007 per second of audio, so ~1 cent per loop). Stems are cached
  next to the clip, so a rehearsed split also works offline.
"""
import base64
import hashlib
import json
import os
import re
import time

import requests
from flask import Blueprint, jsonify, request, send_from_directory

bp = Blueprint('fal_generate', __name__)

GEN_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'generated')
INDEX_PATH = os.path.join(GEN_DIR, 'index.json')

DEFAULT_MODEL = 'fal-ai/stable-audio-25/text-to-audio'
# Approximate list prices (fal model pages, checked 6 Dec 2026). Logged so the
# presenter can see what each call cost.
PRICE_PER_CLIP = {
    'fal-ai/stable-audio-25/text-to-audio': 0.20,
    'fal-ai/stable-audio-3/small/music/text-to-audio': 0.0217,
}
STEMS = ['drums', 'bass', 'other']


def _cfg():
    return {
        'key': os.environ.get('FAL_KEY', '').strip(),
        'model': os.environ.get('FAL_MODEL', DEFAULT_MODEL).strip(),
        'base': os.environ.get('FAL_RUN_URL', 'https://fal.run').rstrip('/'),
        'timeout': float(os.environ.get('FAL_TIMEOUT', 60)),
        'offline': os.environ.get('JARVIS_GEN_OFFLINE', '').strip() in ('1', 'true', 'yes'),
        'stems_model': os.environ.get('FAL_STEMS_MODEL', 'fal-ai/demucs').strip(),
    }


# ─── cache index ───────────────────────────────────────────────────────────

def _load_index():
    try:
        with open(INDEX_PATH, encoding='utf-8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return []


def _save_index(entries):
    os.makedirs(GEN_DIR, exist_ok=True)
    tmp = INDEX_PATH + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(entries, f, indent=2)
    os.replace(tmp, INDEX_PATH)


def _words(s):
    return set(re.findall(r'[a-z0-9]+', (s or '').lower()))


def _pick_cached(prompt, bpm):
    """Best cached clip for this prompt: most shared words, then same BPM,
    then most recent. Returns an index entry or None."""
    entries = [e for e in _load_index() if os.path.exists(os.path.join(GEN_DIR, e['file']))]
    if not entries:
        return None
    want = _words(prompt)

    def score(e):
        return (len(want & _words(e.get('prompt'))), e.get('bpm') == bpm, e.get('created', 0))

    return max(entries, key=score)


# ─── fal call ──────────────────────────────────────────────────────────────

def build_fal_input(model, prompt, bpm, seconds):
    """Map our request onto the model's input schema. Stable Audio follows a
    'BPM' tag in the prompt; we ask for a bit more than one loop and the
    browser trims to the exact loop length."""
    text = f'{prompt}, {bpm} BPM, instrumental loop, tight drums, no vocals'
    if 'stable-audio-25' in model:
        # integer seconds, 1..190
        return {'prompt': text, 'seconds_total': int(min(190, max(1, round(seconds + 1)))),
                'num_inference_steps': 8}
    # Stable Audio 3 (and most other fal music endpoints): float `duration`
    return {'prompt': text, 'duration': float(min(120, max(1, seconds + 0.5))),
            'output_format': 'mp3'}


def call_fal(cfg, prompt, bpm, seconds):
    """Run the model synchronously, download the clip into the cache.
    Returns (index_entry, elapsed_seconds). Raises on any failure."""
    t0 = time.time()
    payload = build_fal_input(cfg['model'], prompt, bpm, seconds)
    r = requests.post(
        f"{cfg['base']}/{cfg['model']}",
        headers={'Authorization': f"Key {cfg['key']}", 'Content-Type': 'application/json'},
        json=payload, timeout=cfg['timeout'])
    if r.status_code != 200:
        # fal error bodies are JSON with a `detail`; keep it short for the log
        raise RuntimeError(f'fal HTTP {r.status_code}: {r.text[:200]}')
    data = r.json()
    audio = data.get('audio') or {}
    url = audio.get('url') if isinstance(audio, dict) else None
    if not url:
        raise RuntimeError(f'fal response had no audio url: {str(data)[:200]}')

    remaining = max(5.0, cfg['timeout'] - (time.time() - t0))
    a = requests.get(url, timeout=remaining)
    a.raise_for_status()

    ctype = (audio.get('content_type') or a.headers.get('Content-Type') or '').lower()
    ext = '.mp3' if ('mpeg' in ctype or url.lower().endswith('.mp3')) else '.wav'
    stamp = time.strftime('%Y%m%d-%H%M%S')
    digest = hashlib.sha1(f'{prompt}|{bpm}|{time.time()}'.encode()).hexdigest()[:8]
    fname = f'{stamp}-{bpm}bpm-{digest}{ext}'
    os.makedirs(GEN_DIR, exist_ok=True)
    with open(os.path.join(GEN_DIR, fname), 'wb') as f:
        f.write(a.content)

    entry = {'file': fname, 'prompt': prompt, 'bpm': bpm, 'model': cfg['model'],
             'seed': data.get('seed'), 'created': time.time(), 'fal_url': url}
    idx = _load_index()
    idx.append(entry)
    _save_index(idx)
    return entry, time.time() - t0


# ─── routes ────────────────────────────────────────────────────────────────

@bp.route('/generate', methods=['POST'])
def generate():
    body = request.get_json(silent=True) or {}
    prompt = str(body.get('prompt', '')).strip()[:300]
    if not prompt:
        return jsonify({'status': 'error', 'message': 'empty prompt'}), 400
    try:
        bpm = int(round(float(body.get('bpm', 120))))
    except (TypeError, ValueError):
        bpm = 120
    bpm = max(60, min(200, bpm))
    try:
        seconds = float(body.get('seconds', 8 * 4 * 60 / bpm))
    except (TypeError, ValueError):
        seconds = 8 * 4 * 60 / bpm
    seconds = max(2.0, min(60.0, seconds))

    cfg = _cfg()
    fal_error = None
    if cfg['offline']:
        fal_error = 'offline mode (JARVIS_GEN_OFFLINE=1)'
    elif not cfg['key']:
        fal_error = 'FAL_KEY is not set on the server'
    else:
        try:
            entry, elapsed = call_fal(cfg, prompt, bpm, seconds)
            cost = PRICE_PER_CLIP.get(cfg['model'])
            print(f"[generate] fal ok in {elapsed:.1f}s ({cfg['model']}, ~${cost if cost is not None else '?'}) -> {entry['file']}")
            return jsonify({'status': 'ok', 'source': 'fal', 'url': f"/generated/{entry['file']}",
                            'bpm': bpm, 'prompt': prompt, 'model': cfg['model'],
                            'seed': entry.get('seed'), 'elapsed': round(elapsed, 2),
                            'approx_cost_usd': cost})
        except Exception as e:  # network, timeout, HTTP error, bad payload
            fal_error = str(e)
    print(f'[generate] fal unavailable: {fal_error}')

    cached = _pick_cached(prompt, bpm)
    if cached:
        print(f"[generate] serving cached clip {cached['file']} (prompt: {cached.get('prompt')!r})")
        return jsonify({'status': 'ok', 'source': 'cache', 'url': f"/generated/{cached['file']}",
                        'bpm': cached.get('bpm', bpm), 'prompt': cached.get('prompt'),
                        'model': cached.get('model'), 'fal_error': fal_error})
    return jsonify({'status': 'error', 'source': None, 'fal_error': fal_error,
                    'message': 'fal call failed and there is no cached clip yet. '
                               'Run one generation on good wifi to fill the cache.'}), 503


def _stem_paths_ok(entry):
    stems = entry.get('stems') or {}
    return all(stems.get(k) and os.path.exists(os.path.join(GEN_DIR, stems[k])) for k in STEMS)


def call_fal_stems(cfg, entry):
    """Demucs on fal. Uses the clip's original fal URL when we have it, else
    sends the cached file inline as a data URI. Saves each stem next to the
    clip and records them in the index entry. Returns elapsed seconds."""
    t0 = time.time()
    path = os.path.join(GEN_DIR, entry['file'])
    audio_url = entry.get('fal_url')
    if not audio_url:
        mime = 'audio/mpeg' if path.endswith('.mp3') else 'audio/wav'
        with open(path, 'rb') as f:
            audio_url = f'data:{mime};base64,' + base64.b64encode(f.read()).decode()
    r = requests.post(
        f"{cfg['base']}/{cfg['stems_model']}",
        headers={'Authorization': f"Key {cfg['key']}", 'Content-Type': 'application/json'},
        json={'audio_url': audio_url, 'model': 'htdemucs', 'stems': STEMS, 'output_format': 'mp3'},
        timeout=cfg['timeout'])
    if r.status_code != 200:
        raise RuntimeError(f'fal stems HTTP {r.status_code}: {r.text[:200]}')
    data = r.json()
    base = os.path.splitext(entry['file'])[0]
    saved = {}
    for k in STEMS:
        f = data.get(k)
        u = f.get('url') if isinstance(f, dict) else None
        if not u:
            raise RuntimeError(f'fal stems response missing {k}: {str(data)[:200]}')
        a = requests.get(u, timeout=max(5.0, cfg['timeout'] - (time.time() - t0)))
        a.raise_for_status()
        name = f'{base}.{k}.mp3'
        with open(os.path.join(GEN_DIR, name), 'wb') as fh:
            fh.write(a.content)
        saved[k] = name
    idx = _load_index()
    for e in idx:
        if e.get('file') == entry['file']:
            e['stems'] = saved
    _save_index(idx)
    entry['stems'] = saved
    return time.time() - t0


@bp.route('/separate', methods=['POST'])
def separate():
    body = request.get_json(silent=True) or {}
    fname = os.path.basename(str(body.get('url', '')))
    entry = next((e for e in _load_index() if e.get('file') == fname), None)
    if not entry or not os.path.exists(os.path.join(GEN_DIR, fname)):
        return jsonify({'status': 'error', 'message': f'no generated clip {fname!r} in the cache'}), 404

    def ok(source, **extra):
        stems = {k: f"/generated/{entry['stems'][k]}" for k in STEMS}
        return jsonify({'status': 'ok', 'source': source, 'stems': stems, 'bpm': entry.get('bpm'), **extra})

    if _stem_paths_ok(entry):
        print(f'[separate] stems for {fname} served from cache')
        return ok('cache')
    cfg = _cfg()
    if cfg['offline']:
        err = 'offline mode (JARVIS_GEN_OFFLINE=1)'
    elif not cfg['key']:
        err = 'FAL_KEY is not set on the server'
    else:
        try:
            elapsed = call_fal_stems(cfg, entry)
            print(f'[separate] fal demucs ok in {elapsed:.1f}s -> {entry["stems"]}')
            return ok('fal', elapsed=round(elapsed, 2))
        except Exception as e:
            err = str(e)
    print(f'[separate] failed: {err}')
    return jsonify({'status': 'error', 'fal_error': err,
                    'message': f'stem split failed ({err}) and this clip has no cached stems. '
                               'Split it once on good wifi to cache them.'}), 503


@bp.route('/generated/<path:fname>', methods=['GET'])
def generated_file(fname):
    return send_from_directory(GEN_DIR, fname)


@bp.route('/generate/status', methods=['GET'])
def generate_status():
    cfg = _cfg()
    return jsonify({'fal_key_set': bool(cfg['key']), 'model': cfg['model'],
                    'offline': cfg['offline'], 'cached_clips': len(_load_index()),
                    'approx_cost_usd_per_clip': PRICE_PER_CLIP.get(cfg['model'])})
