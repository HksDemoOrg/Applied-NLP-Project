"""
SocialFX Dataset Processor — local version
Reads CSVs from the same directory, writes JSON output here too.
Run: python3 process_socialfx_local.py
"""

import csv
import json
import re
import ast
import os
import statistics
from collections import defaultdict

INPUT_DIR  = os.path.dirname(os.path.abspath(__file__))
OUTPUT_DIR = INPUT_DIR
MIN_COUNT  = 3

PARAM_NAMES = {
    'compression': ['threshold', 'ratio', 'attack', 'release', 'knee'],
    'reverb': [
        'comb_delay_1', 'comb_delay_2', 'comb_delay_3', 'comb_delay_4',
        'comb_gain_1', 'comb_gain_2', 'comb_gain_3', 'comb_gain_4',
        'allpass_delay_1', 'allpass_delay_2',
        'allpass_gain_1', 'allpass_gain_2',
        'wet_gain',
    ],
}

def parse_params(s):
    if not s or s == 'nan':
        return None
    s = str(s).strip()
    if re.match(r'^-?\d', s) and ',' in s:
        try:
            return [float(x.strip()) for x in s.split(',')]
        except ValueError:
            pass
    try:
        cleaned = s.replace("u'", "'").replace('u"', '"')
        parsed = ast.literal_eval(cleaned)
        if isinstance(parsed, (list, tuple)):
            return [float(x) for x in parsed]
    except (ValueError, SyntaxError):
        pass
    return None

def clean_words(s):
    if not s or s == 'nan' or s == 'none of the above':
        return []
    s = str(s).strip().lower().replace('none of the above', '')
    words = [w.strip() for w in s.split(',')]
    return [w for w in words if w and len(w) > 1 and w != 'none' and w != 'the']

def detect_effect(filepath):
    name = os.path.basename(filepath).lower()
    if 'compress' in name: return 'compression'
    if 'eq' in name:       return 'eq'
    if 'reverb' in name:   return 'reverb'
    return None

# ── Read contribution files ──────────────────────────────────────────────────

all_entries = []
csv_files = [
    f for f in os.listdir(INPUT_DIR)
    if f.endswith('.csv') and 'contribution' in f.lower()
]

if not csv_files:
    print("No *contribution*.csv files found in", INPUT_DIR)
    raise SystemExit(1)

for fname in sorted(csv_files):
    path = os.path.join(INPUT_DIR, fname)
    effect_type = detect_effect(path)

    # eq_contributions.csv uses a different schema (RSC frequency bands)
    # — not compatible with the words/param layout; skip with a note.
    if effect_type == 'eq':
        print(f"SKIP {fname}: EQ file uses RSC frequency-band schema, not words/param layout.")
        print("       Validate EQ rules manually against the frequency-band data if needed.")
        continue

    count = 0
    with open(path, 'r', encoding='utf-8', errors='replace') as f:
        reader = csv.DictReader(f)
        for row in reader:
            words  = clean_words(row.get('words', '')) or clean_words(row.get('agreed', ''))
            params = parse_params(row.get('param', ''))
            if not words or not params:
                continue

            instrument = ''
            audio = row.get('audioFile', '')
            match = re.search(r'(vocals|drums|guitar|piano|bass)', audio.lower()) if audio else None
            if match:
                instrument = match.group(1)

            likert = None
            try:
                likert = int(row.get('likert', ''))
            except (ValueError, TypeError):
                pass

            all_entries.append({
                'words':      words,
                'params':     params,
                'effect':     effect_type or row.get('effect', ''),
                'instrument': instrument,
                'likert':     likert,
            })
            count += 1

    print(f"{fname}: {count} valid entries")

print(f"\nTotal: {len(all_entries)} entries")

# ── Build word → parameter mappings ─────────────────────────────────────────

word_params = defaultdict(list)
for entry in all_entries:
    for word in entry['words']:
        word_params[(entry['effect'], word)].append(entry['params'])

mappings = {}
for (effect, word), param_lists in word_params.items():
    if len(param_lists) < MIN_COUNT:
        continue
    n = len(param_lists[0])
    param_lists = [p for p in param_lists if len(p) == n]
    if len(param_lists) < MIN_COUNT:
        continue

    mean_p = [round(statistics.mean([p[i] for p in param_lists]), 4) for i in range(n)]
    std_p  = [round(statistics.stdev([p[i] for p in param_lists]) if len(param_lists) > 1 else 0, 4) for i in range(n)]

    names = PARAM_NAMES.get(effect, [f'param_{i}' for i in range(n)])
    if len(names) < n:
        names = [f'param_{i}' for i in range(n)]

    key = f"{effect}:{word}"
    mappings[key] = {
        'word':        word,
        'effect':      effect,
        'count':       len(param_lists),
        'param_names': names[:n],
        'mean_params': mean_p,
        'std_params':  std_p,
        'params':      dict(zip(names[:n], mean_p)),
    }

mappings = dict(sorted(mappings.items(), key=lambda x: -x[1]['count']))
print(f"\n{len(mappings)} descriptor mappings found (min_count={MIN_COUNT})")

# ── Save JSON ────────────────────────────────────────────────────────────────

out_mappings = os.path.join(OUTPUT_DIR, 'descriptor_mappings.json')
out_all      = os.path.join(OUTPUT_DIR, 'all_contributions.json')

with open(out_mappings, 'w') as f:
    json.dump(mappings, f, indent=2)

with open(out_all, 'w') as f:
    json.dump(all_entries, f, indent=2)

print(f"\nWrote: {out_mappings}")
print(f"Wrote: {out_all}")

# ── Summary by effect ────────────────────────────────────────────────────────

by_effect = defaultdict(list)
for m in mappings.values():
    by_effect[m['effect']].append(m)

for effect in sorted(by_effect):
    words = sorted(by_effect[effect], key=lambda x: -x['count'])
    print(f"\n{'='*50}")
    print(f"{effect.upper()} — {len(words)} descriptors")
    print(f"{'='*50}")
    for m in words[:30]:
        preview = ', '.join(f"{n}={v}" for n, v in list(m['params'].items())[:4])
        print(f"  {m['word']:22s} (n={m['count']:3d})  {preview}")
    if len(words) > 30:
        print(f"  ... and {len(words) - 30} more")

# ── Cross-reference against Jarvis Prolog descriptors ───────────────────────

JARVIS_DESCRIPTORS = {
    'darker', 'brighter', 'shinier', 'warmer', 'lighter',
    'punchier', 'softer', 'louder', 'quieter',
    'crispy', 'crunchy', 'distorted', 'muddy', 'cleaner', 'noisy', 'crackling',
    'more_reverb', 'drier', 'spacious', 'tighter',
    'slower', 'quicker', 'higher_pitch', 'lower_pitch',
    'boomy', 'murder',
    'boom_bap', 'lo_fi', 'sound_808',
    'like_king_krule', 'like_kanye', 'like_timbaland', 'like_pharrell',
}

socialfx_words = {m['word'] for m in mappings.values()}
jarvis_normalised = {d.replace('_', ' '): d for d in JARVIS_DESCRIPTORS}

print(f"\n{'='*50}")
print("OVERLAP: Jarvis descriptors found in SocialFX")
print(f"{'='*50}")
matched = []
for sfx_word in sorted(socialfx_words):
    jarvis_atom = jarvis_normalised.get(sfx_word) or (sfx_word if sfx_word in JARVIS_DESCRIPTORS else None)
    if jarvis_atom:
        m = mappings.get(f"compression:{sfx_word}") or mappings.get(f"reverb:{sfx_word}")
        if m:
            matched.append((jarvis_atom, m['effect'], m['count']))
            print(f"  {jarvis_atom:22s}  [{m['effect']}]  n={m['count']}")

print(f"\n{len(matched)} Jarvis descriptors have SocialFX ground truth.")
print("These are the ones you can use for directional validation in the paper.")
