from flask import Flask, request, jsonify
from flask_cors import CORS
import requests
import json
import os
import re
import threading
from pyswip import Prolog as PrologEngine
from dotenv import load_dotenv

load_dotenv()  # reads .env file in the same folder as this script

GEMINI_API_KEY = os.environ.get('GEMINI_API_KEY')
if not GEMINI_API_KEY:
    raise RuntimeError("GEMINI_API_KEY not found. Add it to your .env file.")

GEMINI_URL = f'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={GEMINI_API_KEY}'

app = Flask(__name__)
CORS(app)

# ─── Prolog solver ─────────────────────────────────────────────────────────

RULES_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'solver', 'jarvis-rules.pl')
_prolog = PrologEngine()
_prolog.consult(RULES_PATH)
_prolog_lock = threading.Lock()

# Multi-word patterns must come before their substrings to prevent partial matches
DESCRIPTOR_PATTERNS = [
    ('more reverb',    'more_reverb'),
    ('higher pitch',   'higher_pitch'),
    ('lower pitch',    'lower_pitch'),
    ('like king krule','like_king_krule'),
    ('like timbaland', 'like_timbaland'),
    ('like pharrell',  'like_pharrell'),
    ('like kanye',     'like_kanye'),
    ('boom-bap',       'boom_bap'),
    ('boom bap',       'boom_bap'),
    ('lo-fi',          'lo_fi'),
    ('lo fi',          'lo_fi'),
    ('lofi',           'lo_fi'),
    ('808',            'sound_808'),
    ('darker',         'darker'),
    ('brighter',       'brighter'),
    ('shinier',        'shinier'),
    ('warmer',         'warmer'),
    ('lighter',        'lighter'),
    ('punchier',       'punchier'),
    ('softer',         'softer'),
    ('louder',         'louder'),
    ('quieter',        'quieter'),
    ('crispy',         'crispy'),
    ('crunchy',        'crunchy'),
    ('distorted',      'distorted'),
    ('muddy',          'muddy'),
    ('cleaner',        'cleaner'),
    ('noisy',          'noisy'),
    ('crackling',      'crackling'),
    ('drier',          'drier'),
    ('spacious',       'spacious'),
    ('tighter',        'tighter'),
    ('slower',         'slower'),
    ('quicker',        'quicker'),
    ('boomy',          'boomy'),
    ('murder',         'murder'),
]

CHANNELS = ['kick', 'snare', 'hihat', 'clap']


def extract_descriptor(text):
    """Return (prolog_atom, [channels]) or (None, None) if no known descriptor found."""
    lower = text.lower().replace('hi-hat', 'hihat')

    descriptor = None
    for pattern, atom in DESCRIPTOR_PATTERNS:
        if pattern in lower:
            descriptor = atom
            break

    if not descriptor:
        return None, None

    channels = [ch for ch in CHANNELS if ch in lower]
    if not channels:
        channels = CHANNELS

    return descriptor, channels


# Read current parameter value from the JSON state sent by the frontend.
# state.plugins[ch][pluginType].params holds live values after any pluginSetParam calls.
STATE_READERS = {
    ('reverb',     'wet'):       lambda s, ch: s.get('plugins', {}).get(ch, {}).get('reverb',     {}).get('params', {}).get('Mix',              0.0) / 100.0,
    ('reverb',     'decay'):     lambda s, ch: s.get('plugins', {}).get(ch, {}).get('reverb',     {}).get('params', {}).get('DecayTime',         1.5),
    ('compressor', 'attack'):    lambda s, ch: s.get('plugins', {}).get(ch, {}).get('compressor', {}).get('params', {}).get('Attack',           10.0),
    ('compressor', 'release'):   lambda s, ch: s.get('plugins', {}).get(ch, {}).get('compressor', {}).get('params', {}).get('Release',         250.0),
    ('compressor', 'ratio'):     lambda s, ch: s.get('plugins', {}).get(ch, {}).get('compressor', {}).get('params', {}).get('Ratio',             2.0),
    ('compressor', 'threshold'): lambda s, ch: s.get('plugins', {}).get(ch, {}).get('compressor', {}).get('params', {}).get('Threshold',       -24.0),
    ('eq',         'highCut'):   lambda s, ch: s.get('plugins', {}).get(ch, {}).get('eq',         {}).get('params', {}).get('Band8_Frequency', 18000.0),
    ('eq',         'lowShelf'):  lambda s, ch: s.get('plugins', {}).get(ch, {}).get('eq',         {}).get('params', {}).get('Band2_Gain',         0.0),
    ('eq',         'midGain'):   lambda s, ch: s.get('plugins', {}).get(ch, {}).get('eq',         {}).get('params', {}).get('Band4_Gain',         0.0),
    ('eq',         'midFreq'):   lambda s, ch: s.get('plugins', {}).get(ch, {}).get('eq',         {}).get('params', {}).get('Band4_Frequency',  1000.0),
    ('channel',    'velocity'):  lambda s, ch: s.get('channels', {}).get(ch, {}).get('velocity',   0.8),
    ('channel',    'volume'):    lambda s, ch: s.get('channels', {}).get(ch, {}).get('volume',    80.0),
    ('channel',    'swing'):     lambda s, ch: s.get('channels', {}).get(ch, {}).get('swing',      0.0),
}

ALL_EFFECTS_PARAMS = list(STATE_READERS.keys())

# Prolog (effect, param) → (pluginType, apiParamName, optional_transform)
# transform is applied to the Prolog output value before emitting the JS call.
PROLOG_TO_PLUGIN = {
    ('reverb',     'wet'):       ('reverb',     'Mix',             lambda v: round(v * 100, 2)),
    ('reverb',     'decay'):     ('reverb',     'DecayTime',       None),
    ('compressor', 'attack'):    ('compressor', 'Attack',          None),
    ('compressor', 'release'):   ('compressor', 'Release',         None),
    ('compressor', 'ratio'):     ('compressor', 'Ratio',           None),
    ('compressor', 'threshold'): ('compressor', 'Threshold',       None),
    ('eq',         'highCut'):   ('eq',         'Band8_Frequency', None),
    ('eq',         'lowShelf'):  ('eq',         'Band2_Gain',      None),
    ('eq',         'midGain'):   ('eq',         'Band4_Gain',      None),
    ('eq',         'midFreq'):   ('eq',         'Band4_Frequency', None),
}

# Effects that don't go through pluginSetParam (utility API)
NON_PLUGIN_EFFECTS = {
    ('channel', 'velocity'): lambda ch, v: f"setVelocity('{ch}', {round(v, 3)})",
    ('channel', 'volume'):   lambda ch, v: f"setVol('{ch}', {round(v)})",
    ('channel', 'swing'):    lambda ch, v: f"setSwing('{ch}', {round(v, 3)})",
    ('global',  'bpm'):      lambda ch, v: f"setBpm({round(v)})",
}


# pyswip returns compound terms as strings: 'mod(kick, eq, highCut, 16000.0)'
_MOD_RE = re.compile(r'mod\((\w+),\s*(\w+),\s*(\w+),\s*([+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\)')

def _parse_mod(mod_str):
    m = _MOD_RE.match(str(mod_str).strip())
    if not m:
        return None
    return m.group(1), m.group(2), m.group(3), float(m.group(4))


def run_prolog_solver(descriptor, channels, state):
    """Assert current state, query apply_rules, return list of JS API call strings."""
    calls = []
    bpm_emitted = False

    with _prolog_lock:
        try:
            for ch in channels:
                for effect, param in ALL_EFFECTS_PARAMS:
                    try:
                        value = float(STATE_READERS[(effect, param)](state, ch))
                    except Exception:
                        value = 0.0
                    _prolog.assertz(f'current_state({ch}, {effect}, {param}, {value})')
                # bpm is global but apply_rules binds to the queried channel,
                # so assert it under each channel name
                bpm_val = float(state.get('bpm', 120))
                _prolog.assertz(f'current_state({ch}, global, bpm, {bpm_val})')

            for ch in channels:
                results = list(_prolog.query(f'apply_rules({descriptor}, {ch}, _, Mods)'))
                if not results:
                    continue
                for mod_str in results[0]['Mods']:
                    parsed = _parse_mod(mod_str)
                    if not parsed:
                        continue
                    ch_out, effect, param, new_val = parsed
                    key = (effect, param)

                    if key in PROLOG_TO_PLUGIN:
                        plugin_type, api_param, transform = PROLOG_TO_PLUGIN[key]
                        api_val = transform(new_val) if transform else round(new_val, 4)
                        calls.append(f"pluginSetParam('{ch_out}', '{plugin_type}', '{api_param}', {api_val})")
                    elif key in NON_PLUGIN_EFFECTS:
                        if key == ('global', 'bpm'):
                            if bpm_emitted:
                                continue
                            bpm_emitted = True
                        calls.append(NON_PLUGIN_EFFECTS[key](ch_out, new_val))

        finally:
            list(_prolog.query('retractall(current_state(_,_,_,_))'))

    return calls


# ─── Gemini fallback ───────────────────────────────────────────────────────

SYSTEM_PROMPT = """You control a drum machine via JavaScript.
The available channels are: kick, snare, hihat, clap.

AVAILABLE PLUGIN TYPES AND THEIR PARAMETERS:
reverb     → Mix (0-100), PreDelay (0-500), DecayTime (0.1-10), Size (0-100), HiCut (500-20000), Dampening (0-100)
compressor → Threshold (-60-0), Ratio (1-100), Attack (0.005-250), Release (1-2500), Knee (0-72)
saturation → Drive (0-100), Style (A/E/N/T/P), Tone (0-100), Mix (0-100)
eq         → Band1_Frequency to Band8_Frequency (20-20000), Band1_Gain to Band8_Gain (-15 to +15), Band1_Q to Band8_Q (0.1-18)

FUNCTION TO USE:
pluginSetParam(channel, pluginType, paramName, value)

Examples:
pluginSetParam('kick', 'reverb', 'Mix', 30)
pluginSetParam('snare', 'compressor', 'Attack', 5)
pluginSetParam('kick', 'eq', 'Band8_Frequency', 5000)

RULES:
- Output only pluginSetParam calls, one per line
- Stay within the parameter ranges shown above
- Apply changes to all channels if none is specified
- No explanation, no markdown, no backticks"""


def call_gemini(system_prompt, user_message, state):
    full_prompt = system_prompt + f"\n\nCURRENT PROJECT STATE:\n{json.dumps(state, indent=2)}"
    payload = {
        "system_instruction": {"parts": [{"text": full_prompt}]},
        "contents": [{"role": "user", "parts": [{"text": user_message}]}],
        "generationConfig": {"maxOutputTokens": 2048, "temperature": 0.2}
    }
    response = requests.post(GEMINI_URL, json=payload)
    data = response.json()
    if 'error' in data:
        raise Exception(data['error']['message'])
    raw = data['candidates'][0]['content']['parts'][0]['text'].strip()
    raw = raw.replace('```javascript', '').replace('```js', '').replace('```', '').strip()
    return raw


def parse_calls(raw_text):
    lines = [l.strip() for l in raw_text.split('\n') if l.strip()]
    return [l for l in lines if l.startswith('pluginSetParam')]


# ─── Routes ───────────────────────────────────────────────────────────────

@app.route('/command', methods=['POST'])
def handle_command():
    data            = request.json
    text            = data.get('text', '')
    state           = data.get('state', {})
    attempt         = data.get('attempt', 0)
    execution_error = data.get('execution_error')
    previous_calls  = data.get('previous_calls')

    # Tier 1 — Prolog symbolic solver
    # Only on first attempt (not on execution-error retries, which go straight to Gemini)
    if not execution_error:
        descriptor, channels = extract_descriptor(text)
        if descriptor:
            try:
                calls = run_prolog_solver(descriptor, channels, state)
                if calls:
                    return jsonify({'status': 'ok', 'calls': calls, 'attempt': 1, 'tier': 1})
            except Exception as e:
                app.logger.warning(f'Prolog solver failed ({descriptor}): {e}')

    # Tier 3 — Gemini fallback
    MAX_RETRIES = 3
    if attempt >= MAX_RETRIES:
        return jsonify({'status': 'failed', 'calls': [], 'attempt': attempt,
                        'message': f'Max retries ({MAX_RETRIES}) exceeded.'})

    try:
        if execution_error and previous_calls:
            retry_prompt = f"""These JavaScript calls failed to execute. Fix them.

ORIGINAL COMMAND: "{text}"

CALLS THAT FAILED:
{chr(10).join(previous_calls)}

EXECUTION ERROR:
{execution_error}

Output only the corrected pluginSetParam calls. One per line. No explanation."""
            raw = call_gemini(SYSTEM_PROMPT, retry_prompt, state)
        else:
            raw = call_gemini(SYSTEM_PROMPT, text, state)

        calls = parse_calls(raw)
        if not calls:
            return jsonify({'status': 'failed', 'calls': [], 'attempt': attempt + 1,
                            'message': 'No valid pluginSetParam calls generated.'})

        return jsonify({'status': 'ok', 'calls': calls, 'attempt': attempt + 1, 'tier': 3})

    except Exception as e:
        return jsonify({'status': 'failed', 'calls': [], 'attempt': attempt + 1, 'message': str(e)})


@app.route('/command-baseline', methods=['POST'])
def handle_baseline():
    data  = request.json
    text  = data.get('text', '')
    state = data.get('state', {})
    try:
        raw   = call_gemini(SYSTEM_PROMPT, text, state)
        calls = parse_calls(raw)
        return jsonify({'status': 'ok' if calls else 'failed', 'calls': calls, 'attempt': 1})
    except Exception as e:
        return jsonify({'status': 'failed', 'calls': [], 'attempt': 1, 'message': str(e)})


@app.route('/health', methods=['GET'])
def health():
    return jsonify({'status': 'ok', 'version': 'tier1'})


if __name__ == '__main__':
    print("Jarvis Logic-LM backend — Tier 1 (Prolog) + Tier 3 (Gemini fallback)")
    print("Endpoints:")
    print("  POST http://localhost:5000/command")
    print("  POST http://localhost:5000/command-baseline")
    print("  GET  http://localhost:5000/health")
    app.run(port=5000, debug=True, threaded=False)
