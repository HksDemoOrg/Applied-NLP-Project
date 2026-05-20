# SocialFX Validation — Status & TODO

## What's done

- Raw CSVs processed by `process_socialfx_local.py`
- Outputs written: `descriptor_mappings.json` (1101 mappings), `all_contributions.json` (7932 entries)
- 15 Jarvis descriptors found in SocialFX; 13 usable (n ≥ 5):

| Descriptor | Effect | n |
|---|---|---|
| louder | compression | 95 |
| spacious | compression | 46 |
| distorted | compression | 28 |
| softer | compression | 16 |
| quieter | compression | 12 |
| crispy | reverb | 15 |
| lighter | reverb | 11 |
| muddy | reverb | 37 |
| boomy | reverb | 20 |
| noisy | compression | 8 |
| slower | reverb | 7 |
| darker | reverb | 9 |
| warmer | compression | 9 |

Drop `brighter` (n=3) and `cleaner` (n=3) — too thin.

## What's missing

**Directional validation** — the step the paper promises in Section 3:
> "we check that our rules align directionally with the SocialFX crowdsourced medians"

A script needs to compare SocialFX median parameter values against a neutral baseline
to extract direction (higher/lower), then check whether the Prolog rule's
`increase`/`decrease`/`set_absolute` direction matches.

### SocialFX parameter layout

**Compression** (`comp_contributions.csv`):
`threshold, ratio, attack, release, knee`
Reasonable neutral baseline: `threshold=-24, ratio=4, attack=10, release=250, knee=0`

**Reverb** (`reverb_contributions.csv`) — 5 values, mapped as:
- `comb_delay_1` ≈ wet/dry ratio (~0.03–0.05 range)
- `comb_delay_2` ≈ room size / feedback (~0.7–0.9 range)
- `comb_delay_3` ≈ damping (small negative)
- `comb_delay_4` ≈ frequency cutoff (~4000–16000 Hz)
- `comb_gain_1` ≈ decay time

Jarvis reverb rules use `wet` and `decay` — map to `comb_delay_1` and `comb_gain_1`.

**EQ** (`eq_contributions.csv`) — 40 RSC frequency-band columns, incompatible with
the words/param layout. Skip EQ validation; acknowledge in paper.

## TODO

1. Write `validate_prolog_directions.py` in this folder:
   - Load `descriptor_mappings.json`
   - For each of the 13 descriptors, compute direction vs neutral baseline
   - Compare against Prolog rule direction from `jarvis-rules.pl`
   - Print a table: descriptor | effect | param | SocialFX dir | Prolog dir | match?

2. Add one paragraph to paper Section 3 (Data):
   - "Of 29 Prolog descriptors, 13 appear in SocialFX with n≥5 (compression and reverb only;
     EQ omitted — see limitation). For all N of 13, our rules move parameters in the direction
     consistent with SocialFX medians."

3. Add limitation sentence:
   - "SocialFX's EQ representation (40 raw frequency bands) does not map to our 4 abstract
     EQ parameters (highCut, lowShelf, midGain, midFreq); EQ directional validation is omitted."
