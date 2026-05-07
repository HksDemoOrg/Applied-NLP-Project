# Jarvis Logic-LM Backend

Flask backend for the Logic-LM path of Jarvis. Handles subjective descriptor
commands ("make it darker", "warmer", "lo-fi") through a three-tier fallback:

| Tier | What it does | When it fires |
|------|-------------|---------------|
| **1** | Permanent Prolog rules + solver | Descriptor found in command |
| **2** | LLM-generated temporary Prolog rules | *(coming — Tier 2)* |
| **3** | Direct Gemini call | No descriptor match, or Prolog produces nothing |

The response format is identical across all tiers so the frontend never needs
to change. A `"tier"` field in the response tells you which path fired.

---

## Setup

**Requirements:** Python 3.10+, SWI-Prolog installed system-wide (`swipl`).

```bash
# 1. Install SWI-Prolog (if not already installed)
sudo apt install swi-prolog        # Ubuntu/Debian

# 2. Activate the virtual environment
cd backend
source venv/bin/activate

# 3. Install Python dependencies
pip install -r requirements.txt

# 4. Create your .env file
cp api/.env.example api/.env
# Then edit api/.env and paste your Gemini API key
```

---

## Running the server

```bash
cd backend
source venv/bin/activate
python api/server.py
```

Server starts on `http://localhost:5000`.

To stop it: `kill $(lsof -ti:5000)`

---

## Endpoints

### `POST /command`

Main endpoint. Tries Tier 1 (Prolog) first, falls back to Gemini.

**Request body:**
```json
{
  "text": "make the kick darker",
  "state": {}
}
```

`state` is the full `getProjectState()` object from the frontend. Pass `{}`
if you have no live state (defaults are used).

**Response:**
```json
{
  "status": "ok",
  "calls": [
    "pluginSetParam('kick', 'eq', 'Band8_Frequency', 6000.0)",
    "pluginSetParam('kick', 'reverb', 'Mix', 15.0)"
  ],
  "attempt": 1,
  "tier": 1
}
```

`tier: 1` = Prolog solver fired. `tier: 3` = Gemini fallback fired.

---

### `POST /command-baseline`

LLM-only baseline for the ablation study. Always calls Gemini directly,
no Prolog, no retry. Used as condition (a) in the eval table.

**Request / response format:** same as `/command`, no `tier` field.

---

### `GET /health`

```json
{ "status": "ok", "version": "tier1" }
```

---

## Testing

```bash
# Tier 1 tests (Prolog solver + fallback)
bash api/test_tier1.sh

# Tier 3 tests (original Gemini-only tests)
bash api/test_tier3.sh
```

Tests 2–6 in `test_tier1.sh` should all return `"tier": 1`.
Test 7 should return `"tier": 3` (Gemini fallback).
Test 8 hits `/command-baseline` — no `tier` field.

---

## Project structure

```
backend/
├── api/
│   ├── server.py          # Flask server (Tier 1 + Tier 3 fallback)
│   ├── test_tier1.sh     # Tier 1 test script
│   ├── test_tier3.sh     # Original Tier 3 test script
│   ├── tier1.md          # Tier 1 sample outputs
│   ├── tier3.md          # Tier 3 sample outputs
│   ├── .env              # Your Gemini key (not committed)
│   └── .env.example      # Template
├── solver/
│   └── jarvis-rules.pl   # Prolog knowledge base (descriptor → parameter rules)
└── requirements.txt
```

---

## How Tier 1 works

1. `extract_descriptor(text)` scans the command for a known descriptor keyword
   (`darker`, `warmer`, `lo-fi`, `boom-bap`, etc.) and extracts the target
   channel(s). If no channel is mentioned, all four are targeted.

2. `run_prolog_solver(descriptor, channels, state)` asserts the current
   parameter values from `state` as `current_state/4` Prolog facts, then
   queries `apply_rules/4` from `jarvis-rules.pl`. The solver applies relative
   deltas from the rules and clamps results to valid ranges.

3. The `mod/4` results are translated to `pluginSetParam()` calls (EQ, reverb,
   compressor, saturation) or utility calls (`setVelocity`, `setVol`,
   `setSwing`, `setBpm`).

4. If no descriptor is found, or Prolog produces no output, the request falls
   through to Gemini (Tier 3).
