from flask import Flask, request, jsonify
from flask_cors import CORS
import requests
import json
import os
import re
import sys
import threading
from pyswip import Prolog as PrologEngine
from dotenv import load_dotenv

# Windows consoles default to cp1252, which can't encode the → / ✓ glyphs in
# startup log lines. Force UTF-8 so prints don't crash the server on boot.
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")

load_dotenv()  # reads .env file in the same folder as this script

GEMINI_API_KEY = os.environ.get('GEMINI_API_KEY')
if not GEMINI_API_KEY:
    raise RuntimeError("GEMINI_API_KEY not found. Add it to your .env file.")

GEMINI_MODEL = os.environ.get('GEMINI_MODEL', 'gemini-3.5-flash')
GEMINI_URL = f'https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent?key={GEMINI_API_KEY}'
GEMINI_TIMEOUT = float(os.environ.get('GEMINI_TIMEOUT', 30))


class GeminiError(Exception):
    """Gemini call failure with a classified `kind` so the UI can show what
    went wrong (timeout / quota / rate_limit / network / unavailable / api)."""
    def __init__(self, message, kind='api'):
        super().__init__(message)
        self.kind = kind


def _error_kind(e):
    return getattr(e, 'kind', 'error')


app = Flask(__name__)
CORS(app)

# fal.ai text-to-beat generation (POST /generate, GET /generated/<file>).
# Key comes from FAL_KEY in .env; see fal_generate.py.
from fal_generate import bp as fal_generate_bp
app.register_blueprint(fal_generate_bp)

# ─── Prolog solver ─────────────────────────────────────────────────────────

# Demo server uses the frontend fork of the rules; jarvis-rules.pl is kept
# unchanged for the partner's frozen server_experiments.py.
RULES_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'solver', 'jarvis-rules-frontend.pl')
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


# ─── Trace parsing helpers (structured data for the cascade visualization) ──

_PLUGIN_CALL_RE = re.compile(
    r"(pluginSetParam|setVelocity|setVol|setSwing|setBpm)\(([^)]*)\)"
)

def _direction(frm, to):
    """Human-readable direction of a value change."""
    if frm is None:
        return 'set'
    if to > frm:
        return 'increase'
    if to < frm:
        return 'decrease'
    return 'unchanged'


def _parse_plugin_call(call_str):
    """Parse a JS API call string into a structured change for the trace.
    Handles pluginSetParam(ch, type, param, val) and the utility setX(...) forms."""
    m = _PLUGIN_CALL_RE.match(call_str.strip())
    if not m:
        return {'raw': call_str}
    fn = m.group(1)
    args = [a.strip().strip("'\"") for a in m.group(2).split(',')]
    if fn == 'pluginSetParam' and len(args) == 4:
        return {'channel': args[0], 'effect': args[1], 'param': args[2],
                'to': _to_num(args[3]), 'call': call_str}
    if fn == 'setBpm' and len(args) == 1:
        return {'channel': 'global', 'effect': 'global', 'param': 'bpm',
                'to': _to_num(args[0]), 'call': call_str}
    if len(args) == 2:  # setVelocity / setVol / setSwing
        param = {'setVelocity': 'velocity', 'setVol': 'volume', 'setSwing': 'swing'}.get(fn, fn)
        return {'channel': args[0], 'effect': 'channel', 'param': param,
                'to': _to_num(args[1]), 'call': call_str}
    return {'raw': call_str}


def _to_num(s):
    try:
        f = float(s)
        return int(f) if f.is_integer() else f
    except (ValueError, TypeError):
        return s


def _round(v, n=3):
    """Round floats for display; leave ints/others untouched."""
    if isinstance(v, float):
        r = round(v, n)
        return int(r) if r.is_integer() else r
    return v


def run_prolog_solver(descriptor, channels, state):
    """Assert current state, query apply_rules, return (calls, detail).
    `detail` carries the Prolog goals queried and the parsed from→to changes
    for the cascade visualization."""
    calls = []
    changes = []
    queries = []
    bpm_emitted = False
    state_vals = {}

    with _prolog_lock:
        try:
            for ch in channels:
                for effect, param in ALL_EFFECTS_PARAMS:
                    try:
                        value = float(STATE_READERS[(effect, param)](state, ch))
                    except Exception:
                        value = 0.0
                    state_vals[(ch, effect, param)] = value
                    _prolog.assertz(f'current_state({ch}, {effect}, {param}, {value})')
                # bpm is global but apply_rules binds to the queried channel,
                # so assert it under each channel name
                bpm_val = float(state.get('bpm', 120))
                state_vals[(ch, 'global', 'bpm')] = bpm_val
                _prolog.assertz(f'current_state({ch}, global, bpm, {bpm_val})')

            for ch in channels:
                goal = f'apply_rules({descriptor}, {ch}, _, Mods)'
                queries.append(goal)
                results = list(_prolog.query(goal))
                if not results:
                    continue
                for mod_str in results[0]['Mods']:
                    parsed = _parse_mod(mod_str)
                    if not parsed:
                        continue
                    ch_out, effect, param, new_val = parsed
                    key = (effect, param)
                    frm = state_vals.get((ch_out, effect, param))

                    if key in PROLOG_TO_PLUGIN:
                        plugin_type, api_param, transform = PROLOG_TO_PLUGIN[key]
                        api_val = transform(new_val) if transform else round(new_val, 4)
                        call = f"pluginSetParam('{ch_out}', '{plugin_type}', '{api_param}', {api_val})"
                    elif key in NON_PLUGIN_EFFECTS:
                        if key == ('global', 'bpm'):
                            if bpm_emitted:
                                continue
                            bpm_emitted = True
                        call = NON_PLUGIN_EFFECTS[key](ch_out, new_val)
                    else:
                        continue

                    calls.append(call)
                    changes.append({
                        'channel': ch_out, 'effect': effect, 'param': param,
                        'from': _round(frm), 'to': _round(new_val),
                        'direction': _direction(frm, new_val), 'call': call,
                    })

        finally:
            list(_prolog.query('retractall(current_state(_,_,_,_))'))

    detail = {'descriptor': descriptor, 'channels': channels,
              'queries': queries, 'changes': changes}
    return calls, detail


# ─── Tier 2 — LLM-generated temporary Prolog rules ───────────────────────

TIER2_SYSTEM_PROMPT = """You write temporary Prolog rules for a drum machine.

Given a user command, output:
LINE 1: a snake_case atom describing the sound quality (e.g. fuzzy, aggressive, vintage)
REMAINING LINES: rule/5 Prolog facts for that atom

Rule format (one per line, ending with a period):
  rule(descriptor, effect, param, direction, delta).

Valid (effect, param) pairs:
  reverb,     wet        — reverb mix 0.0-1.0       deltas 0.05-0.3
  reverb,     decay      — reverb tail 0.1-10.0     deltas 0.5-2.0
  compressor, attack     — attack ms 1-100           deltas 5-20
  compressor, release    — release ms 50-500         deltas 50-150
  compressor, ratio      — ratio 1-20                deltas 1-5
  compressor, threshold  — threshold dB -60-0        deltas 3-12
  eq,         highCut    — high-cut Hz 1000-20000    deltas 1000-5000
  eq,         lowShelf   — low shelf dB -12-12       deltas 1-5
  eq,         midGain    — mid gain dB -12-12        deltas 1-4
  eq,         midFreq    — mid frequency Hz 200-8000 set_absolute only
  channel,    velocity   — note velocity 0.0-1.0     deltas 0.05-0.2
  channel,    volume     — channel volume 0-100       deltas 5-20
  channel,    swing      — swing 0.0-1.0              deltas 0.05-0.3
  global,     bpm        — tempo BPM 40-300           deltas 5-20

Valid directions: increase | decrease | set_absolute

Example output for "make it sound vintage":
vintage
rule(vintage, eq, highCut, decrease, 4000).
rule(vintage, eq, lowShelf, increase, 2).
rule(vintage, reverb, wet, increase, 0.15).
rule(vintage, reverb, decay, increase, 1.0).
rule(vintage, channel, velocity, decrease, 0.1).

RULES:
- Line 1: the descriptor atom only (no punctuation, no "rule(...)")
- Use only (effect, param) pairs from the list above
- No explanation, no comments, no markdown, no backticks"""

VALID_EFFECT_PARAMS = {
    ('reverb',     'wet'),
    ('reverb',     'decay'),
    ('compressor', 'attack'),
    ('compressor', 'release'),
    ('compressor', 'ratio'),
    ('compressor', 'threshold'),
    ('eq',         'highCut'),
    ('eq',         'lowShelf'),
    ('eq',         'midGain'),
    ('eq',         'midFreq'),
    ('channel',    'velocity'),
    ('channel',    'volume'),
    ('channel',    'swing'),
    ('global',     'bpm'),
}

_RULE_RE = re.compile(
    r'^rule\('
    r'\w+,\s*'
    r'(reverb|compressor|eq|channel|global),\s*'
    r'(wet|decay|attack|release|ratio|threshold|highCut|lowShelf|midGain|midFreq|velocity|volume|swing|bpm),\s*'
    r'(increase|decrease|set_absolute),\s*'
    r'[+-]?\d+(?:\.\d+)?'
    r'\)\.$'
)


_RULE_PARTS_RE = re.compile(
    r'^rule\(\s*([^,]+?)\s*,\s*([^,]+?)\s*,\s*([^,]+?)\s*,\s*([^,]+?)\s*,\s*([^)]+?)\s*\)\.?$'
)
_VALID_DIRECTIONS = ('increase', 'decrease', 'set_absolute')


def _validate_rules(lines):
    """Parse candidate rule/5 lines into structured rules, splitting valid from
    rejected. Each valid rule carries a re-built canonical `line` (so we never
    assert raw LLM text into Prolog). Rejected rules carry a `why`.
    Returns (valid: [dict], rejected: [dict])."""
    valid, rejected = [], []
    for raw in lines:
        line = raw.strip()
        m = _RULE_PARTS_RE.match(line)
        if not m:
            rejected.append({'line': line, 'why': 'not a well-formed rule/5 fact'})
            continue
        descriptor, effect, param, direction, delta = (g.strip() for g in m.groups())
        if not re.match(r'^[a-z][a-z0-9_]*$', descriptor):
            rejected.append({'line': line, 'why': f'unsafe descriptor atom "{descriptor}"'})
            continue
        if (effect, param) not in VALID_EFFECT_PARAMS:
            rejected.append({'line': line, 'effect': effect, 'param': param,
                             'why': f'({effect}, {param}) is not a valid effect/param pair'})
            continue
        if direction not in _VALID_DIRECTIONS:
            rejected.append({'line': line, 'effect': effect, 'param': param,
                             'why': f'invalid direction "{direction}"'})
            continue
        delta_num = _to_num(delta)
        if not isinstance(delta_num, (int, float)):
            rejected.append({'line': line, 'effect': effect, 'param': param,
                             'why': f'delta "{delta}" is not numeric'})
            continue
        valid.append({
            'descriptor': descriptor, 'effect': effect, 'param': param,
            'direction': direction, 'delta': delta_num,
            'line': f'rule({descriptor}, {effect}, {param}, {direction}, {delta_num})',
        })
    return valid, rejected


# ─── Scripted demo example (rejected-rule beat) ─────────────────────────────
# Gemini in the wild almost never proposes out-of-vocab rules — the Tier 2
# prompt lists the valid pairs and says "use only these" — so an organic rule
# rejection can't be relied on for a live demo. This designated trigger returns
# a *scripted* proposal (mixing valid rules with out-of-vocab ones) instead of
# calling Gemini. The rejection itself is still produced by the real
# _validate_rules below — the veto is genuine; only the proposal is canned.
DEMO_REJECT_TRIGGER = 'glitchy'
DEMO_REJECT_PROPOSAL = ('glitchy', [
    'rule(glitchy, eq, highCut, decrease, 5000).',       # valid
    'rule(glitchy, compressor, ratio, increase, 4).',    # valid
    'rule(glitchy, channel, velocity, decrease, 0.1).',  # valid
    'rule(glitchy, bitcrush, depth, increase, 8).',      # rejected: no such effect/param
    'rule(glitchy, distortion, grit, increase, 6).',     # rejected: no such effect/param
    'rule(glitchy, stutter, rate, set_absolute, 16).',   # rejected: no such effect/param
])

# ─── Scripted demo: forced API errors (error-handling beat) ─────────────────
# Real Gemini failures (429 quota / rate-limit, 503 down, network timeouts)
# can't be summoned on demand and would burn quota. Typing one of these phrases
# makes the next Gemini call raise that classified error, so the red error box
# can be shown on cue during the demo — same idea as DEMO_REJECT_TRIGGER above,
# but driven by typed text so no server restart is needed. Checked in
# call_gemini against the command text; absent the phrase, behaviour is normal.
DEMO_ERROR_TRIGGERS = {
    'demo timeout':     'timeout',
    'demo quota':       'quota',
    'demo ratelimit':   'rate_limit',
    'demo unavailable': 'unavailable',
}


def _generate_tier2_rules(text):
    """Ask Gemini to coin a descriptor atom and write rule/5 facts for it.
    Returns (atom_str, [valid_rule_dicts], [rejected_rule_dicts]).
    On failure returns (None, [], []).

    Demo seam: DEMO_REJECT_TRIGGER returns a scripted proposal so the
    rejected-rule path reliably fires; validation/rejection stays real."""
    if DEMO_REJECT_TRIGGER in text.lower():
        atom, rule_lines = DEMO_REJECT_PROPOSAL
    else:
        raw = call_gemini(TIER2_SYSTEM_PROMPT, text, {})
        lines = [l.strip() for l in raw.strip().split('\n') if l.strip()]
        if not lines:
            return None, [], []
        atom = lines[0].rstrip('.')
        rule_lines = lines[1:]
    if not re.match(r'^[a-z][a-z0-9_]*$', atom):
        return None, [], []
    valid, rejected = _validate_rules(rule_lines)
    return atom, valid, rejected


def run_tier2(text, channels, state):
    """Generate LLM Prolog rules, run solver, return (calls, detail).
    `detail` carries the coined atom, the accepted/rejected rules, the Prolog
    goals queried, and the parsed from→to changes for the visualization."""
    atom, valid_rules, rejected_rules = _generate_tier2_rules(text)
    detail = {'coined_atom': atom, 'channels': channels,
              'rules': valid_rules, 'rejected': rejected_rules,
              'queries': [], 'changes': []}
    if not atom or not valid_rules:
        return [], detail

    calls = []
    changes = []
    queries = []
    bpm_emitted = False
    state_vals = {}

    with _prolog_lock:
        try:
            for rule in valid_rules:
                _prolog.assertz(rule['line'])

            for ch in channels:
                for effect, param in ALL_EFFECTS_PARAMS:
                    try:
                        value = float(STATE_READERS[(effect, param)](state, ch))
                    except Exception:
                        value = 0.0
                    state_vals[(ch, effect, param)] = value
                    _prolog.assertz(f'current_state({ch}, {effect}, {param}, {value})')
                bpm_val = float(state.get('bpm', 120))
                state_vals[(ch, 'global', 'bpm')] = bpm_val
                _prolog.assertz(f'current_state({ch}, global, bpm, {bpm_val})')

            for ch in channels:
                goal = f'apply_rules({atom}, {ch}, _, Mods)'
                queries.append(goal)
                results = list(_prolog.query(goal))
                if not results:
                    continue
                for mod_str in results[0]['Mods']:
                    parsed = _parse_mod(mod_str)
                    if not parsed:
                        continue
                    ch_out, effect, param, new_val = parsed
                    key = (effect, param)
                    frm = state_vals.get((ch_out, effect, param))

                    if key in PROLOG_TO_PLUGIN:
                        plugin_type, api_param, transform = PROLOG_TO_PLUGIN[key]
                        api_val = transform(new_val) if transform else round(new_val, 4)
                        call = f"pluginSetParam('{ch_out}', '{plugin_type}', '{api_param}', {api_val})"
                    elif key in NON_PLUGIN_EFFECTS:
                        if key == ('global', 'bpm'):
                            if bpm_emitted:
                                continue
                            bpm_emitted = True
                        call = NON_PLUGIN_EFFECTS[key](ch_out, new_val)
                    else:
                        continue

                    calls.append(call)
                    changes.append({
                        'channel': ch_out, 'effect': effect, 'param': param,
                        'from': _round(frm), 'to': _round(new_val),
                        'direction': _direction(frm, new_val), 'call': call,
                    })

        finally:
            try:
                list(_prolog.query(f'retractall(rule({atom}, _, _, _, _))'))
            except Exception:
                pass
            list(_prolog.query('retractall(current_state(_,_,_,_))'))

    detail['queries'] = queries
    detail['changes'] = changes
    return calls, detail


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
    low = user_message.lower()
    for phrase, kind in DEMO_ERROR_TRIGGERS.items():
        if phrase in low:
            raise GeminiError(f'Forced {kind} error (demo trigger "{phrase}")', kind=kind)
    full_prompt = system_prompt + f"\n\nCURRENT PROJECT STATE:\n{json.dumps(state, indent=2)}"
    payload = {
        "system_instruction": {"parts": [{"text": full_prompt}]},
        "contents": [{"role": "user", "parts": [{"text": user_message}]}],
        "generationConfig": {"maxOutputTokens": 2048, "temperature": 0.2}
    }
    try:
        response = requests.post(GEMINI_URL, json=payload, timeout=GEMINI_TIMEOUT)
    except requests.exceptions.Timeout:
        raise GeminiError(f'Gemini API did not respond within {GEMINI_TIMEOUT:g}s', kind='timeout')
    except requests.exceptions.RequestException as e:
        raise GeminiError(f'Could not reach Gemini API: {e}', kind='network')

    try:
        data = response.json()
    except ValueError:
        raise GeminiError(f'Gemini API returned non-JSON (HTTP {response.status_code})', kind='api')

    if 'error' in data:
        err = data['error']
        msg = err.get('message', 'unknown error')
        status = err.get('status', '')
        code = err.get('code', response.status_code)
        if code == 429 or status == 'RESOURCE_EXHAUSTED':
            # Free-tier per-minute cap and depleted-credits both report 429.
            kind = 'rate_limit' if 'per minute' in msg.lower() or 'retry' in msg.lower() else 'quota'
        elif code in (500, 503):
            kind = 'unavailable'
        else:
            kind = 'api'
        raise GeminiError(msg, kind=kind)

    try:
        raw = data['candidates'][0]['content']['parts'][0]['text'].strip()
    except (KeyError, IndexError):
        raise GeminiError('Gemini API returned no content', kind='api')
    raw = raw.replace('```javascript', '').replace('```js', '').replace('```', '').strip()
    return raw


def parse_calls(raw_text):
    lines = [l.strip() for l in raw_text.split('\n') if l.strip()]
    return [l for l in lines if l.startswith('pluginSetParam')]


# ─── Cascade trace assembly ─────────────────────────────────────────────────
# Each /command call records which tiers were attempted and each one's verdict,
# so the frontend can draw the Tier 1→2→3 decision tree. status is one of:
#   matched/solved · miss · empty · error · skipped
_TIER_LABELS = {
    1: 'Known descriptor → Prolog',
    2: 'LLM coins atom → Prolog',
    3: 'Gemini fallback',
}

def _tier(n, status, detail):
    return {'tier': n, 'label': _TIER_LABELS[n], 'status': status, 'detail': detail or {}}


# ─── Routes ───────────────────────────────────────────────────────────────

@app.route('/command', methods=['POST'])
def handle_command():
    data            = request.json
    text            = data.get('text', '')
    state           = data.get('state', {})
    attempt         = data.get('attempt', 0)
    execution_error = data.get('execution_error')
    previous_calls  = data.get('previous_calls')

    trace = []

    # Tier 1 — permanent Prolog rules (known descriptors)
    # Tier 2 — LLM-generated temporary Prolog rules (unknown descriptors)
    # Only on first attempt; execution-error retries go straight to Tier 3
    if not execution_error:
        descriptor, channels = extract_descriptor(text)
        if descriptor:
            try:
                calls, detail = run_prolog_solver(descriptor, channels, state)
                if calls:
                    trace.append(_tier(1, 'solved', detail))
                    return jsonify({'status': 'ok', 'calls': calls, 'attempt': 1,
                                    'tier': 1, 'trace': trace})
                trace.append(_tier(1, 'empty', detail))
            except Exception as e:
                app.logger.warning(f'Prolog solver failed ({descriptor}): {e}')
                trace.append(_tier(1, 'error', {'descriptor': descriptor, 'error': str(e), 'error_kind': 'prolog'}))
        else:
            trace.append(_tier(1, 'miss', {'matched_descriptor': None}))
            lower = text.lower().replace('hi-hat', 'hihat')
            channels = [ch for ch in CHANNELS if ch in lower] or CHANNELS
            try:
                calls, detail = run_tier2(text, channels, state)
                if calls:
                    trace.append(_tier(2, 'solved', detail))
                    return jsonify({'status': 'ok', 'calls': calls, 'attempt': 1,
                                    'tier': 2, 'trace': trace})
                trace.append(_tier(2, 'empty', detail))
            except Exception as e:
                app.logger.warning(f'Tier 2 failed: {e}')
                trace.append(_tier(2, 'error', {'error': str(e), 'error_kind': _error_kind(e)}))
    else:
        trace.append(_tier(1, 'skipped', {'reason': 'execution-error retry'}))
        trace.append(_tier(2, 'skipped', {'reason': 'execution-error retry'}))

    # Tier 3 — Gemini fallback
    MAX_RETRIES = 3
    if attempt >= MAX_RETRIES:
        trace.append(_tier(3, 'error', {'error': f'Max retries ({MAX_RETRIES}) exceeded', 'error_kind': 'retry'}))
        return jsonify({'status': 'failed', 'calls': [], 'attempt': attempt,
                        'message': f'Max retries ({MAX_RETRIES}) exceeded.', 'trace': trace})

    prompt_kind = 'retry' if (execution_error and previous_calls) else 'fresh'
    try:
        if prompt_kind == 'retry':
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
            trace.append(_tier(3, 'empty', {'prompt_kind': prompt_kind, 'changes': []}))
            return jsonify({'status': 'failed', 'calls': [], 'attempt': attempt + 1,
                            'message': 'No valid pluginSetParam calls generated.', 'trace': trace})

        changes = [_parse_plugin_call(c) for c in calls]
        trace.append(_tier(3, 'solved', {'prompt_kind': prompt_kind, 'changes': changes}))
        return jsonify({'status': 'ok', 'calls': calls, 'attempt': attempt + 1,
                        'tier': 3, 'trace': trace})

    except Exception as e:
        trace.append(_tier(3, 'error', {'prompt_kind': prompt_kind, 'error': str(e), 'error_kind': _error_kind(e)}))
        return jsonify({'status': 'failed', 'calls': [], 'attempt': attempt + 1,
                        'message': str(e), 'trace': trace})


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
    return jsonify({'status': 'ok', 'version': 'tier2'})


if __name__ == '__main__':
    print("Jarvis Logic-LM backend — Tier 1 (Prolog) + Tier 2 (LLM→Prolog) + Tier 3 (Gemini fallback)")
    print("Endpoints:")
    print("  POST http://localhost:5000/command")
    print("  POST http://localhost:5000/command-baseline")
    print("  GET  http://localhost:5000/health")
    print("  POST http://localhost:5000/generate   (fal.ai beat, FAL_KEY " + ("set" if os.environ.get('FAL_KEY') else "NOT set -> cache only") + ")")
    # use_reloader=False: keep debug error pages but stop Werkzeug's reloader
    # from forking a second process. The reloader was the source of the
    # recurring "N stale server.py procs" clutter (and the wrong-server-answers
    # confusion). One process now; restart manually after editing rules/code.
    app.run(port=5000, debug=True, threaded=False, use_reloader=False)