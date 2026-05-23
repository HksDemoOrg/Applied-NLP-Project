#!/usr/bin/env python3
"""
validate_prolog_directions.py — Step 6

Compares SocialFX crowd medians against neutral baselines to extract directional
signals, then checks whether Jarvis Prolog rules for the 13 validated descriptors
move parameters in the same direction.

Inputs (paths relative to repo root):
  jarvis eval/data/descriptor_mappings.json
  backend/solver/jarvis-rules.pl

Zero API calls. Run from anywhere in the repo:
  python3 "jarvis eval/data/validate_prolog_directions.py"

Paper claim (Section 3):
  "Of 29 Prolog descriptors, 13 appear in SocialFX with n>=5. For all N of 13,
   our rules move parameters in the direction consistent with SocialFX medians."
"""

import json
import re
from pathlib import Path

# ─── Paths ────────────────────────────────────────────────────────────────────
ROOT          = Path(__file__).resolve().parents[2]
MAPPINGS_PATH = ROOT / "jarvis eval" / "data" / "descriptor_mappings.json"
RULES_PATH    = ROOT / "backend" / "solver" / "jarvis-rules.pl"

# ─── Neutral baselines (SocialFX "neutral preset") ────────────────────────────
BASELINES = {
    ('compression', 'threshold'): -24,
    ('compression', 'ratio'):       4,
    ('compression', 'attack'):     10,
    ('compression', 'release'):   250,
    ('reverb',      'comb_delay_1'): 0.03,
    ('reverb',      'comb_gain_1'):  15.0,
}

# ─── SocialFX param → (Jarvis effect, Jarvis param) ──────────────────────────
SOCIALFX_TO_JARVIS = {
    ('compression', 'threshold'): ('compressor', 'threshold'),
    ('compression', 'ratio'):     ('compressor', 'ratio'),
    ('compression', 'attack'):    ('compressor', 'attack'),
    ('compression', 'release'):   ('compressor', 'release'),
    ('reverb',      'comb_delay_1'): ('reverb', 'wet'),
    ('reverb',      'comb_gain_1'):  ('reverb', 'decay'),
}

# ─── 13 descriptors validated in SocialFX (n >= 5) ───────────────────────────
DESCRIPTORS = [
    'darker', 'warmer', 'lighter', 'softer', 'louder', 'quieter',
    'crispy', 'distorted', 'muddy', 'noisy', 'spacious', 'slower', 'boomy',
]

# ─── Loaders ──────────────────────────────────────────────────────────────────

def load_socialfx(path):
    with open(path) as f:
        data = json.load(f)
    # {(effect, word): {param: median_value}}
    index = {}
    for entry in data.values():
        index[(entry['effect'], entry['word'])] = entry['params']
    return index


def load_prolog_rules(path):
    """Parse rule/5 facts → {(descriptor, effect, param): direction}."""
    rules = {}
    pat = re.compile(
        r"rule\(\s*(\w+)\s*,\s*(\w+)\s*,\s*(\w+)\s*,\s*(\w+)\s*,\s*[^)]+\)\s*\."
    )
    with open(path) as f:
        for line in f:
            m = pat.search(line)
            if m:
                desc, effect, param, direction = m.groups()
                rules[(desc, effect, param)] = direction
    return rules


def sfx_direction(effect, param, value):
    key = (effect, param)
    baseline = BASELINES.get(key)
    if baseline is None:
        return None
    if value > baseline:
        return 'increase'
    if value < baseline:
        return 'decrease'
    return 'no change'

# ─── Main ─────────────────────────────────────────────────────────────────────

def main():
    sfx    = load_socialfx(MAPPINGS_PATH)
    prolog = load_prolog_rules(RULES_PATH)

    rows = []           # (desc, sfx_effect, jarvis_param, sfx_dir, prolog_dir, match)
    desc_results = {}   # descriptor → list of match bools (True/False) for valid comparisons

    for desc in DESCRIPTORS:
        desc_results[desc] = []

        for (sfx_eff, sfx_param), (j_eff, j_param) in SOCIALFX_TO_JARVIS.items():
            # Does SocialFX have data for this descriptor + effect?
            sfx_params = sfx.get((sfx_eff, desc))
            if sfx_params is None or sfx_param not in sfx_params:
                continue

            sfx_val = sfx_params[sfx_param]
            sfx_dir = sfx_direction(sfx_eff, sfx_param, sfx_val)
            if sfx_dir is None:
                continue

            # Does Prolog have a rule for this descriptor + Jarvis param?
            prolog_dir = prolog.get((desc, j_eff, j_param))

            if prolog_dir is None:
                match = 'n/a'  # Prolog has no rule for this param — not a contradiction
            elif sfx_dir == prolog_dir:
                match = '✓'
                desc_results[desc].append(True)
            else:
                match = '✗'
                desc_results[desc].append(False)

            rows.append((desc, sfx_eff, j_param, sfx_dir, prolog_dir or '—', match))

    # ─── Print table ──────────────────────────────────────────────────────────
    col = [14, 12, 10, 12, 10, 6]
    header = (f"{'descriptor':<{col[0]}} | {'effect':<{col[1]}} | "
              f"{'param':<{col[2]}} | {'SocialFX dir':<{col[3]}} | "
              f"{'Prolog dir':<{col[4]}} | match")
    print(header)
    print('─' * len(header))

    prev_desc = None
    for desc, sfx_eff, j_param, sfx_dir, prolog_dir, match in rows:
        label = desc if desc != prev_desc else ''
        prev_desc = desc
        print(f"{label:<{col[0]}} | {sfx_eff:<{col[1]}} | "
              f"{j_param:<{col[2]}} | {sfx_dir:<{col[3]}} | "
              f"{prolog_dir:<{col[4]}} | {match}")

    # ─── Summary ──────────────────────────────────────────────────────────────
    print()
    passing = sum(1 for v in desc_results.values() if v and all(v))
    with_data = sum(1 for v in desc_results.values() if v)
    no_data   = sum(1 for v in desc_results.values() if not v)

    print(f"Directional match rate: {passing}/{with_data} descriptors "
          f"(all comparable params agree)")
    if no_data:
        print(f"  {no_data} descriptor(s) had no Prolog rule for SocialFX-comparable params "
              f"(not counted as match or mismatch)")
    print()
    print("Note: EQ validation skipped — SocialFX uses 40 raw frequency bands,")
    print("      incompatible with our 4 abstract EQ params. Acknowledged as limitation.")


if __name__ == '__main__':
    main()
