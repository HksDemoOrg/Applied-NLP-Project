"""
SocialFX Dataset Processor — Colab Version
=============================================
1. Upload this notebook to Google Colab
2. Upload your CSV files using the file upload cell
3. Run all cells
4. Download the outputs
"""

# ── CELL 1: Upload files ──
from google.colab import files
import os

os.makedirs('/content/socialfx_data', exist_ok=True)

print("Upload your contribution CSV files (e.g. compressor_contributions.csv, eq_contributions.csv, reverb_contributions.csv)")
print("You do NOT need the effect parameter files (compression.csv etc.)\n")

uploaded = files.upload()
for name, data in uploaded.items():
    with open(f'/content/socialfx_data/{name}', 'wb') as f:
        f.write(data)
    print(f"  Saved {name} ({len(data)} bytes)")

# ── CELL 2: Process ──
import csv
import json
import re
import ast
from collections import defaultdict
import statistics

INPUT_DIR = '/content/socialfx_data'
OUTPUT_DIR = '/content/processed'
MIN_COUNT = 3  # minimum contributions per word — increase for stricter filtering

os.makedirs(OUTPUT_DIR, exist_ok=True)

PARAM_NAMES = {
    'compression': ['threshold', 'ratio', 'attack', 'release', 'knee'],
    'eq': [f'band_{i}' for i in range(40)],
    'reverb': [
        'comb_delay_1', 'comb_delay_2', 'comb_delay_3', 'comb_delay_4',
        'comb_gain_1', 'comb_gain_2', 'comb_gain_3', 'comb_gain_4',
        'allpass_delay_1', 'allpass_delay_2',
        'allpass_gain_1', 'allpass_gain_2',
        'wet_gain'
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
    if 'eq' in name: return 'eq'
    if 'reverb' in name: return 'reverb'
    return None

# Read all contribution files
all_entries = []
csv_files = [f for f in os.listdir(INPUT_DIR) if f.endswith('.csv') and 'contribution' in f.lower()]

for fname in csv_files:
    path = os.path.join(INPUT_DIR, fname)
    effect_type = detect_effect(path)
    count = 0
    with open(path, 'r', encoding='utf-8', errors='replace') as f:
        reader = csv.DictReader(f)
        for row in reader:
            words = clean_words(row.get('words', '')) or clean_words(row.get('agreed', ''))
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
                'words': words,
                'params': params,
                'effect': effect_type or row.get('effect', ''),
                'instrument': instrument,
                'likert': likert,
            })
            count += 1
    print(f"{fname}: {count} valid entries")

print(f"\nTotal: {len(all_entries)} entries")

# Build word → parameter mappings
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
    std_p = [round(statistics.stdev([p[i] for p in param_lists]) if len(param_lists) > 1 else 0, 4) for i in range(n)]

    names = PARAM_NAMES.get(effect, [f'param_{i}' for i in range(n)])
    if len(names) < n:
        names = [f'param_{i}' for i in range(n)]

    key = f"{effect}:{word}"
    mappings[key] = {
        'word': word,
        'effect': effect,
        'count': len(param_lists),
        'param_names': names[:n],
        'mean_params': mean_p,
        'std_params': std_p,
        'params': dict(zip(names[:n], mean_p)),
    }

mappings = dict(sorted(mappings.items(), key=lambda x: -x[1]['count']))
print(f"\n{len(mappings)} descriptor mappings found (min_count={MIN_COUNT})")

# ── CELL 3: Save and preview ──

# Save JSON
with open(f'{OUTPUT_DIR}/descriptor_mappings.json', 'w') as f:
    json.dump(mappings, f, indent=2)

with open(f'{OUTPUT_DIR}/all_contributions.json', 'w') as f:
    json.dump(all_entries, f, indent=2)

# Print summary
by_effect = defaultdict(list)
for m in mappings.values():
    by_effect[m['effect']].append(m)

for effect in sorted(by_effect):
    words = sorted(by_effect[effect], key=lambda x: -x['count'])
    print(f"\n{'='*50}")
    print(f"{effect.upper()} — {len(words)} descriptors")
    print(f"{'='*50}")
    for m in words[:20]:  # top 20
        preview = ', '.join(f"{n}={v}" for n, v in list(m['params'].items())[:4])
        print(f"  {m['word']:20s} (n={m['count']:3d})  {preview}")
    if len(words) > 20:
        print(f"  ... and {len(words) - 20} more")

# ── CELL 4: Download outputs ──
from google.colab import files as colab_files

colab_files.download(f'{OUTPUT_DIR}/descriptor_mappings.json')
colab_files.download(f'{OUTPUT_DIR}/all_contributions.json')
print("\nDone! Check your downloads.")
