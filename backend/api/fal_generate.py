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
"""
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


def _cfg():
    return {
        'key': os.environ.get('FAL_KEY', '').strip(),
        'model': os.environ.get('FAL_MODEL', DEFAULT_MODEL).strip(),
        'base': os.environ.get('FAL_RUN_URL', 'https://fal.run').rstrip('/'),
        'timeout': float(os.environ.get('FAL_TIMEOUT', 60)),
        'offline': os.environ.get('JARVIS_GEN_OFFLINE', '').strip() in ('1', 'true', 'yes'),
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
             'seed': data.get('seed'), 'created': time.time()}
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


@bp.route('/generated/<path:fname>', methods=['GET'])
def generated_file(fname):
    return send_from_directory(GEN_DIR, fname)


@bp.route('/generate/status', methods=['GET'])
def generate_status():
    cfg = _cfg()
    return jsonify({'fal_key_set': bool(cfg['key']), 'model': cfg['model'],
                    'offline': cfg['offline'], 'cached_clips': len(_load_index()),
                    'approx_cost_usd_per_clip': PRICE_PER_CLIP.get(cfg['model'])})
