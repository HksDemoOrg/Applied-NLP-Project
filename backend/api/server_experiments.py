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

LLM_PROVIDER = os.environ.get('LLM_PROVIDER', 'gemini').lower()  # 'gemini' | 'ollama'
OLLAMA_URL   = os.environ.get('OLLAMA_URL',   'http://localhost:11434/v1/chat/completions')
OLLAMA_MODEL = os.environ.get('OLLAMA_MODEL', 'qwen2.5-coder:7b')

GEMINI_API_KEY = os.environ.get('GEMINI_API_KEY')
if LLM_PROVIDER == 'gemini' and not GEMINI_API_KEY:
    raise RuntimeError("GEMINI_API_KEY not found. Add it to your .env file.")

GEMINI_URL = (
    f'https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent?key={GEMINI_API_KEY}'
    if GEMINI_API_KEY else None
)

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

_DESCRIPTOR_ATOMS = sorted(set(atom for _, atom in DESCRIPTOR_PATTERNS))

_EXTRACTION_PROMPT = (
    "Extract the music production goal from this command.\n"
    "Return ONLY a single line of valid JSON: "
    '{{"descriptor": "<atom_or_null>", "channels": [<channel_list>]}}\n\n'
    "Rules:\n"
    "- descriptor: use a known descriptor ONLY if the command is literally requesting\n"
    "  that quality, is a direct natural-language paraphrase of it, or is an inversion\n"
    "  where the stated problem implies its corrective opposite.\n"
    "  Do NOT map based on loose thematic similarity — if the descriptor word is not\n"
    "  in the known list and is not a paraphrase of one, return null.\n"
    "- Paraphrase examples (DO map): 'needs more space' → 'spacious',\n"
    "  'too much reverb' → 'drier', 'more punch' → 'punchier', 'less bright' → 'darker'.\n"
    "- Inversion examples (DO map): 'too muddy, make it clean' → 'cleaner',\n"
    "  'sounds too bright, tone it down' → 'darker', 'too harsh' → 'softer'.\n"
    "- Null examples (do NOT map to a thematically similar known descriptor):\n"
    "  'add echo' → null  (echo is a distinct effect, not the same as more_reverb)\n"
    "  'make it distant' → null  (no known descriptor for spatial distance)\n"
    "  'make it hollow' → null  (hollow is not a known quality)\n"
    "  'make it muffled' → null  (muffled is not the same as muddy or darker)\n"
    "  'make it smoother' → null  (smooth is not in the known list)\n"
    "  'make it heavier' → null  (heavy is not in the known list)\n"
    "  'apply a phaser' → null  (technical effect with no known equivalent)\n"
    "- channels: the specific drum channels mentioned (kick/snare/hihat/clap),\n"
    "  or all four if none are specified.\n\n"
    "Known descriptors: {atoms}\n\n"
    'Command: "{text}"'
)


def _ollama_chat(system_prompt, user_message, temperature, max_tokens):
    payload = {
        "model": OLLAMA_MODEL,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user",   "content": user_message},
        ],
        "temperature": temperature,
        "max_tokens":  max_tokens,
        "stream":      False,
    }
    response = requests.post(OLLAMA_URL, json=payload)
    raw = response.json()['choices'][0]['message']['content'].strip()
    return raw.replace('```javascript', '').replace('```js', '').replace('```', '').strip()



def _ollama_extract(prompt):
    payload = {
        "model":       OLLAMA_MODEL,
        "messages":    [{"role": "user", "content": prompt}],
        "temperature": 0.0,
        "max_tokens":  256,
        "stream":      False,
    }
    response = requests.post(OLLAMA_URL, json=payload)
    raw = response.json()['choices'][0]['message']['content'].strip()
    raw = raw.replace('```json', '').replace('```', '').strip()
    m = re.search(r'\{[^{}]+\}', raw)
    if not m:
        raise Exception(f'No JSON object in: {raw[:80]}')
    return json.loads(m.group())


def call_gemini_extract(text):
    """LLM call for descriptor+channel extraction (Gemini or Ollama)."""
    prompt = _EXTRACTION_PROMPT.format(
        atoms=', '.join(_DESCRIPTOR_ATOMS),
        text=text,
    )
    if LLM_PROVIDER == 'ollama':
        return _ollama_extract(prompt)

    payload = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {
            "maxOutputTokens": 256,
            "temperature": 0.0,
            "thinkingConfig": {"thinkingBudget": 0},
        },
    }
    response = requests.post(GEMINI_URL, json=payload)
    data = response.json()
    if 'error' in data:
        raise Exception(data['error']['message'])

    candidates = data.get('candidates', [])
    if not candidates:
        raise Exception('No candidates in response')
    parts = candidates[0].get('content', {}).get('parts', [])
    if not parts:
        raise Exception('No parts in response content')

    raw = parts[0].get('text', '').strip()
    raw = raw.replace('```json', '').replace('```', '').strip()

    m = re.search(r'\{[^{}]+\}', raw)
    if not m:
        raise Exception(f'No JSON object in: {raw[:80]}')
    return json.loads(m.group())


def _extract_descriptor_keyword(text):
    """Keyword substring fallback — used when LLM extraction fails."""
    lower = text.lower().replace('hi-hat', 'hihat')
    descriptor = None
    for pattern, atom in DESCRIPTOR_PATTERNS:
        if pattern in lower:
            descriptor = atom
            break
    if not descriptor:
        return None, None
    channels = [ch for ch in CHANNELS if ch in lower] or CHANNELS
    return descriptor, channels


def extract_descriptor(text):
    """Return (prolog_atom, [channels]) or (None, None).

    Uses LLM to extract the goal predicate so that negated/contrasted commands
    (e.g. 'too muddy, make it clean') resolve to the CORRECTIVE descriptor
    ('cleaner') rather than the problem descriptor ('muddy').
    Falls back to keyword matching if the LLM call fails.
    """
    try:
        result = call_gemini_extract(text)
        descriptor = result.get('descriptor')
        channels   = result.get('channels') or []

        if not descriptor or descriptor in ('null', 'none', ''):
            return None, None

        if descriptor not in set(_DESCRIPTOR_ATOMS):
            return None, None

        valid_channels = [ch for ch in channels if ch in CHANNELS]
        return descriptor, valid_channels or CHANNELS

    except Exception as e:
        app.logger.warning(f'LLM descriptor extraction failed, using keyword fallback: {e}')
        return _extract_descriptor_keyword(text)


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


def _validate_rules(lines):
    """Keep only syntactically valid rule/5 lines with whitelisted (effect, param) pairs."""
    valid = []
    for line in lines:
        m = _RULE_RE.match(line.strip())
        if not m:
            continue
        effect, param = m.group(1), m.group(2)
        if (effect, param) in VALID_EFFECT_PARAMS:
            valid.append(line.strip())
    return valid


def _generate_tier2_rules(text):
    """Ask Gemini to coin a descriptor atom and write rule/5 facts for it.
    Returns (atom_str, [validated_rule_lines]) or (None, [])."""
    raw = call_gemini(TIER2_SYSTEM_PROMPT, text, {})
    lines = [l.strip() for l in raw.strip().split('\n') if l.strip()]
    if not lines:
        return None, []
    atom = lines[0].rstrip('.')
    if not re.match(r'^[a-z][a-z0-9_]*$', atom):
        return None, []
    rule_lines = _validate_rules(lines[1:])
    return atom, rule_lines


def run_tier2(text, channels, state):
    """Generate LLM Prolog rules, run solver, return JS API call strings."""
    atom, rule_lines = _generate_tier2_rules(text)
    if not atom or not rule_lines:
        return []

    calls = []
    bpm_emitted = False

    with _prolog_lock:
        try:
            for rule_line in rule_lines:
                _prolog.assertz(rule_line.rstrip('.'))

            for ch in channels:
                for effect, param in ALL_EFFECTS_PARAMS:
                    try:
                        value = float(STATE_READERS[(effect, param)](state, ch))
                    except Exception:
                        value = 0.0
                    _prolog.assertz(f'current_state({ch}, {effect}, {param}, {value})')
                bpm_val = float(state.get('bpm', 120))
                _prolog.assertz(f'current_state({ch}, global, bpm, {bpm_val})')

            for ch in channels:
                results = list(_prolog.query(f'apply_rules({atom}, {ch}, _, Mods)'))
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
            try:
                list(_prolog.query(f'retractall(rule({atom}, _, _, _, _))'))
            except Exception:
                pass
            list(_prolog.query('retractall(current_state(_,_,_,_))'))

    return calls


# ─── Logic-LM self-refinement (Pan et al. 2023) ───────────────────────────
# When the symbolic solver returns nothing, feed the failure back to the LLM
# to fix its formulation — not as a cue to switch strategy.

MAX_REFINE = 2  # refinement iterations per tier (1-2 per paper)

_TIER1_REFINE_PROMPT = (
    "You extracted descriptor '{descriptor}' for this command, but the Prolog solver "
    "returned no parameter modifications.\n\n"
    'Command: "{text}"\n\n'
    "Choose a DIFFERENT descriptor from the known list, or return null if none apply "
    "(Tier 2 will then generate custom rules).\n\n"
    "Known descriptors: {atoms}\n\n"
    'Return ONLY valid JSON: {{"descriptor": "<atom_or_null>", "channels": [<channel_list>]}}\n'
    "Available channels: kick, snare, hihat, clap"
)

_TIER2_INVALID_RULES_PROMPT = (
    "You generated Prolog rules for this command, but some lines were rejected as invalid.\n\n"
    'Command: "{text}"\n'
    "Descriptor atom: {atom}\n\n"
    "All generated lines:\n{generated}\n\n"
    "Rejected lines (invalid syntax or unknown effect/param):\n{rejected}\n\n"
    "Valid format: rule(atom, effect, param, direction, delta).\n"
    "Valid (effect, param) pairs: reverb/wet, reverb/decay, compressor/attack, "
    "compressor/release, compressor/ratio, compressor/threshold, eq/highCut, "
    "eq/lowShelf, eq/midGain, eq/midFreq, channel/velocity, channel/volume, "
    "channel/swing, global/bpm\n"
    "Valid directions: increase | decrease | set_absolute\n"
    "Delta must be a number.\n\n"
    "Line 1: the atom ({atom}). Remaining lines: corrected rule/5 facts only. No explanation."
)

_TIER2_EMPTY_SOLVER_PROMPT = (
    "You generated these Prolog rules — all syntactically valid — but the solver "
    "returned no parameter modifications.\n\n"
    'Command: "{text}"\n'
    "Descriptor atom: {atom}\n\n"
    "Rules that ran:\n{rules}\n\n"
    "Likely causes: wrong effect/param for this command, or direction/delta with no "
    "meaningful effect here. Rewrite rules that better match the command.\n\n"
    "Line 1: the atom ({atom}). Remaining lines: rule/5 facts only. No explanation."
)


def _generate_tier2_raw(text):
    """Like _generate_tier2_rules but also returns all generated lines before validation."""
    raw   = call_gemini(TIER2_SYSTEM_PROMPT, text, {})
    lines = [l.strip() for l in raw.strip().split('\n') if l.strip()]
    if not lines:
        return None, [], []
    atom = lines[0].rstrip('.')
    if not re.match(r'^[a-z][a-z0-9_]*$', atom):
        return None, lines, []
    all_rule_lines   = lines[1:]
    valid_rule_lines = _validate_rules(all_rule_lines)
    return atom, all_rule_lines, valid_rule_lines


def _execute_asserted_rules(atom, rule_lines, channels, state):
    """Assert rule_lines into Prolog, run apply_rules, clean up, return JS call strings."""
    calls       = []
    bpm_emitted = False

    with _prolog_lock:
        try:
            for rule_line in rule_lines:
                _prolog.assertz(rule_line.rstrip('.'))

            for ch in channels:
                for effect, param in ALL_EFFECTS_PARAMS:
                    try:
                        value = float(STATE_READERS[(effect, param)](state, ch))
                    except Exception:
                        value = 0.0
                    _prolog.assertz(f'current_state({ch}, {effect}, {param}, {value})')
                bpm_val = float(state.get('bpm', 120))
                _prolog.assertz(f'current_state({ch}, global, bpm, {bpm_val})')

            for ch in channels:
                results = list(_prolog.query(f'apply_rules({atom}, {ch}, _, Mods)'))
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
                        calls.append(
                            f"pluginSetParam('{ch_out}', '{plugin_type}', '{api_param}', {api_val})"
                        )
                    elif key in NON_PLUGIN_EFFECTS:
                        if key == ('global', 'bpm'):
                            if bpm_emitted:
                                continue
                            bpm_emitted = True
                        calls.append(NON_PLUGIN_EFFECTS[key](ch_out, new_val))
        finally:
            try:
                list(_prolog.query(f'retractall(rule({atom}, _, _, _, _))'))
            except Exception:
                pass
            list(_prolog.query('retractall(current_state(_,_,_,_))'))

    return calls


def _run_tier1_refined(text, state, max_refine=MAX_REFINE):
    """
    Tier 1 with self-refinement: extract known descriptor → run Prolog.
    If solver returns nothing, tell LLM which descriptor failed and ask for a
    different one. Retries up to max_refine times.
    Returns (calls, meta_dict) or (None, None).
    """
    descriptor, channels = extract_descriptor(text)
    if not descriptor:
        return None, None

    tried = set()
    for attempt in range(max_refine + 1):
        if not descriptor or descriptor in tried:
            break
        tried.add(descriptor)

        try:
            calls = run_prolog_solver(descriptor, channels, state)
        except Exception:
            break

        if calls:
            return calls, {'descriptor': descriptor, 'tier1_refinements': attempt}

        if attempt >= max_refine:
            break

        refine_prompt = _TIER1_REFINE_PROMPT.format(
            descriptor=descriptor,
            text=text,
            atoms=', '.join(_DESCRIPTOR_ATOMS),
        )
        try:
            raw = call_gemini('', refine_prompt, {}, temperature=0.0, max_tokens=200)
            raw = raw.replace('```json', '').replace('```', '').strip()
            m   = re.search(r'\{[^{}]+\}', raw)
            if not m:
                break
            result   = json.loads(m.group())
            new_desc = result.get('descriptor')
            if not new_desc or new_desc in ('null', 'none', ''):
                break
            if new_desc not in set(_DESCRIPTOR_ATOMS):
                break
            descriptor = new_desc
            new_ch     = [ch for ch in (result.get('channels') or []) if ch in CHANNELS]
            channels   = new_ch or channels
        except Exception:
            break

    return None, None


def _run_tier2_refined(text, channels, state, max_refine=MAX_REFINE):
    """
    Tier 2 with self-refinement: generate rule/5 facts → validate → run Prolog.
    If lines are invalid: show LLM which lines failed and why, regenerate.
    If solver returns nothing despite valid rules: tell LLM and regenerate.
    Retries up to max_refine times.
    Returns (calls, meta_dict) or (None, None).
    """
    atom, all_lines, valid_lines = _generate_tier2_raw(text)
    if not atom:
        return None, None

    for attempt in range(max_refine + 1):
        rejected = [l for l in all_lines if l not in valid_lines]

        if valid_lines:
            try:
                calls = _execute_asserted_rules(atom, valid_lines, channels, state)
            except Exception:
                return None, None
            if calls:
                return calls, {
                    'atom':              atom,
                    'tier2_refinements': attempt,
                    'rules_generated':   len(all_lines),
                    'rules_valid':       len(valid_lines),
                }
            refine_prompt = (
                _TIER2_INVALID_RULES_PROMPT.format(
                    text=text, atom=atom,
                    generated='\n'.join(all_lines),
                    rejected='\n'.join(rejected),
                ) if rejected else
                _TIER2_EMPTY_SOLVER_PROMPT.format(
                    text=text, atom=atom,
                    rules='\n'.join(valid_lines),
                )
            )
        else:
            refine_prompt = _TIER2_INVALID_RULES_PROMPT.format(
                text=text, atom=atom,
                generated='\n'.join(all_lines) if all_lines else '(none)',
                rejected='\n'.join(all_lines) if all_lines else '(none)',
            )

        if attempt >= max_refine:
            break

        try:
            raw        = call_gemini(TIER2_SYSTEM_PROMPT, refine_prompt, {})
            lines      = [l.strip() for l in raw.strip().split('\n') if l.strip()]
            if not lines:
                break
            new_atom = lines[0].rstrip('.')
            if not re.match(r'^[a-z][a-z0-9_]*$', new_atom):
                break
            atom        = new_atom
            all_lines   = lines[1:]
            valid_lines = _validate_rules(all_lines)
        except Exception:
            break

    return None, None


# ─── Gemini fallback ───────────────────────────────────────────────────────

SYSTEM_PROMPT = """You are Jarvis, an AI music production assistant.
You control a drum machine through SIMULATED PLUGINS via a JavaScript API.
Available channels: kick, snare, hihat, clap.

PLUGIN API (use this for ALL effect/parameter changes):
    pluginSetParam(channel, pluginType, paramName, value)

Available plugin types per channel (use these strings for pluginType):
  "reverb"     — a ValhallaRoom-style studio reverb
  "compressor" — a FabFilter Pro-C-style dynamics compressor
  "saturation" — a Decapitator-style analog saturation unit
  "eq"         — an Ableton EQ Eight-style 8-band parametric EQ

Utility functions (non-plugin):
  setBpm(bpm)            // 40-300
  setVol(channel, vol)   // 0-100
  toggleMute(channel)
  solo(channel)

RULES:
- Output only pluginSetParam calls, one per line
- Use musically sensible parameter values
- Parameter names follow PascalCase convention (e.g. Mix, DecayTime, HiCut, PreDelay)
- Apply changes to all channels if none is specified
- No explanation, no markdown, no backticks"""


def call_gemini(system_prompt, user_message, state, temperature=0.2, max_tokens=2048):
    full_prompt = system_prompt + f"\n\nCURRENT PROJECT STATE:\n{json.dumps(state, indent=2)}"
    if LLM_PROVIDER == 'ollama':
        return _ollama_chat(full_prompt, user_message, temperature, max_tokens)

    payload = {
        "system_instruction": {"parts": [{"text": full_prompt}]},
        "contents": [{"role": "user", "parts": [{"text": user_message}]}],
        "generationConfig": {"maxOutputTokens": max_tokens, "temperature": temperature}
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


# ─── STE (functional) path ────────────────────────────────────────────────

STE_SYSTEM_PROMPT = """You are Jarvis, an AI music production assistant.
You control a drum machine through SIMULATED PLUGINS via a JavaScript API.
Available channels: kick, snare, hihat, clap.

PLUGIN API (use this for ALL effect/parameter changes):
  pluginSetParam(channel, pluginType, paramName, value)

Available plugin types per channel (use these strings for pluginType):
  "reverb"     — a ValhallaRoom-style studio reverb
  "compressor" — a FabFilter Pro-C-style dynamics compressor
  "saturation" — a Decapitator-style analog saturation unit
  "eq"         — an Ableton EQ Eight-style 8-band parametric EQ

Utility functions (non-plugin):
  setBpm(bpm)            // 40-300
  setVol(channel, vol)   // 0-100
  toggleMute(channel)
  solo(channel)

IMPORTANT: You do NOT know the exact parameter names for each plugin a priori.
Guess reasonable names based on the named plugins (ValhallaRoom, FabFilter Pro-C,
Decapitator, Ableton EQ Eight). Parameter names follow PascalCase convention
(e.g. Mix, DecayTime, HiCut, PreDelay). If a call fails, the error message lists
available parameters — use those exact names to correct.

RULES:
- Output only pluginSetParam calls, one per line
- Use musically sensible parameter values
- Apply changes to all channels if none is specified
- No explanation, no markdown, no backticks"""

_FUNCTIONAL_PREFIXES = (
    'pluginSetParam(', 'setBpm(', 'setVol(', 'toggleMute(', 'solo(', 'log('
)


def parse_functional_calls(raw_text):
    lines = [l.strip() for l in raw_text.split('\n') if l.strip()]
    return [l for l in lines if any(l.startswith(p) for p in _FUNCTIONAL_PREFIXES)]


def _build_plugin_memory_context(plugin_memory):
    """Convert serialized pluginMemory.data into a prompt context string."""
    if not plugin_memory:
        return ''
    lines = []
    for plugin, m in plugin_memory.items():
        known  = list(m.get('known',  {}).keys())
        failed = list(m.get('failed', {}).keys())
        hint   = m.get('schemaHint', [])
        if not known and not failed and not hint:
            continue
        line = f'  {plugin}:'
        if known:
            line += f' known=[{", ".join(known)}]'
        if hint:
            extra = [p for p in hint if p not in m.get('known', {})]
            if extra:
                line += f' available=[{", ".join(extra)}]'
        if failed:
            line += f' DO_NOT_USE=[{", ".join(failed)}]'
        lines.append(line)
    if not lines:
        return ''
    return (
        '\n\nKNOWN VALID PARAMETER NAMES (exact spelling confirmed this session):\n'
        + '\n'.join(lines)
        + '\nThese spellings are correct. Read the command to decide which parameter is needed; use a name from this list only when it matches what the command is asking for.'
    )


# ─── Routes ───────────────────────────────────────────────────────────────

@app.route('/command', methods=['POST'])
def handle_command():
    data            = request.json
    text            = data.get('text', '')
    state           = data.get('state', {})
    attempt         = data.get('attempt', 0)
    execution_error = data.get('execution_error')
    previous_calls  = data.get('previous_calls')

    # Tier 1/2 only on first attempt; execution-error retries go straight to Tier 3
    if not execution_error:
        # Tier 1: known descriptor → permanent Prolog rules (with self-refinement)
        calls, meta = _run_tier1_refined(text, state)
        if calls:
            return jsonify({'status': 'ok', 'calls': calls, 'attempt': 1, 'tier': 1, **meta})

        # Tier 2: LLM-generated temporary Prolog rules (with self-refinement)
        lower    = text.lower().replace('hi-hat', 'hihat')
        channels = [ch for ch in CHANNELS if ch in lower] or CHANNELS
        try:
            calls, meta = _run_tier2_refined(text, channels, state)
            if calls:
                return jsonify({'status': 'ok', 'calls': calls, 'attempt': 1, 'tier': 2, **meta})
        except Exception as e:
            app.logger.warning(f'Tier 2 refined failed: {e}')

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


@app.route('/functional', methods=['POST'])
def handle_functional():
    data            = request.json
    text            = data.get('text', '')
    state           = data.get('state', {})
    attempt         = data.get('attempt', 0)
    execution_error = data.get('execution_error')
    previous_calls  = data.get('previous_calls')
    plugin_memory   = data.get('plugin_memory', {})

    MAX_RETRIES = 3
    if attempt >= MAX_RETRIES:
        return jsonify({'status': 'failed', 'calls': [], 'attempt': attempt,
                        'message': f'Max retries ({MAX_RETRIES}) exceeded.'})

    mem_context = _build_plugin_memory_context(plugin_memory)
    state_summary = {
        'bpm': state.get('bpm'),
        'channels': {
            ch: {
                'volume': state.get('channels', {}).get(ch, {}).get('volume'),
                'mute':   state.get('channels', {}).get(ch, {}).get('mute'),
            }
            for ch in CHANNELS
        },
    }

    try:
        if execution_error and previous_calls:
            user_message = (
                f'These JavaScript calls failed to execute. Fix them.\n\n'
                f'ORIGINAL COMMAND: "{text}"\n\n'
                f'CALLS THAT FAILED:\n{chr(10).join(previous_calls)}\n\n'
                f'EXECUTION ERROR:\n{execution_error}\n\n'
                f'Use the exact parameter names revealed by the error.{mem_context}\n'
                f'Output only the corrected JavaScript API calls. One per line. No explanation.'
            )
        else:
            user_message = (
                text
                + f'\n\nCURRENT STATE (volumes/mutes only):\n{json.dumps(state_summary)}'
                + mem_context
            )

        raw   = call_gemini(STE_SYSTEM_PROMPT, user_message, {}, temperature=0.1, max_tokens=500)
        calls = parse_functional_calls(raw)

        if not calls:
            return jsonify({'status': 'failed', 'calls': [], 'attempt': attempt + 1,
                            'message': 'No valid API calls generated.'})

        return jsonify({'status': 'ok', 'calls': calls, 'attempt': attempt + 1, 'tier': 'ste'})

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


@app.route('/command-logicml', methods=['POST'])
def handle_command_logicml():
    """Logic-LM baseline (Pan et al. 2023): Tier 2 with self-refinement, CoT fallback.
    No permanent Prolog rules (no Tier 1). Falls back to direct LLM (CoT) for
    un-executable cases, matching Pan et al. §2 behaviour."""
    data     = request.json
    text     = data.get('text', '')
    state    = data.get('state', {})
    lower    = text.lower().replace('hi-hat', 'hihat')
    channels = [ch for ch in CHANNELS if ch in lower] or CHANNELS
    try:
        calls, meta = _run_tier2_refined(text, channels, state)
        if calls:
            return jsonify({'status': 'ok', 'calls': calls, 'attempt': 1, 'tier': 2, **(meta or {})})
    except Exception as e:
        app.logger.warning(f'Tier 2 failed in logicml: {e}')

    # CoT fallback — mirrors Pan et al. chain-of-thought for un-executable cases
    try:
        raw   = call_gemini(SYSTEM_PROMPT, text, state)
        calls = parse_calls(raw)
        if calls:
            return jsonify({'status': 'ok', 'calls': calls, 'attempt': MAX_REFINE + 1, 'tier': 3})
        return jsonify({'status': 'failed', 'calls': [], 'attempt': MAX_REFINE + 1,
                        'message': 'Logic-LM: symbolic path and CoT fallback both produced no calls.'})
    except Exception as e:
        return jsonify({'status': 'failed', 'calls': [], 'attempt': MAX_REFINE + 1, 'message': str(e)})


@app.route('/health', methods=['GET'])
def health():
    return jsonify({'status': 'ok', 'version': 'tier2'})


if __name__ == '__main__':
    print("Jarvis Logic-LM backend — Tier 1 (Prolog) + Tier 2 (LLM→Prolog) + Tier 3 (Gemini fallback) + STE (functional)")
    print("Endpoints:")
    print("  POST http://localhost:5000/command          — full 3-tier pipeline")
    print("  POST http://localhost:5000/command-logicml  — Logic-LM baseline (Tier 2 + self-refinement only)")
    print("  POST http://localhost:5000/command-baseline — direct LLM baseline")
    print("  POST http://localhost:5000/functional       — STE functional path")
    print("  GET  http://localhost:5000/health")
    app.run(port=5000, debug=True, threaded=False)