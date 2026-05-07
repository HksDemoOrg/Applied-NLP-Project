## Tier 2 — LLM-generated Prolog rules

Tier 2 fires when the command contains no known descriptor keyword.
Gemini coins a Prolog atom and writes `rule/5` facts for it.
The Prolog solver then runs them against the current state, returning
the same `pluginSetParam()` call format as Tier 1.

---

## Test 1: Health check (version should now be tier2)

curl http://localhost:5000/health

{
"status": "ok",
"version": "tier2"
}

---

## Test 2: Tier 2 — unknown descriptor, all channels

curl -X POST http://localhost:5000/command \
  -H "Content-Type: application/json" \
  -d '{"text": "make it sound vintage", "state": {}}'

{
"attempt": 1,
"calls": [
"pluginSetParam('kick', 'eq', 'Band8_Frequency', 14000.0)",
"pluginSetParam('kick', 'eq', 'Band2_Gain', 2.0)",
"pluginSetParam('kick', 'reverb', 'Mix', 15.0)",
"pluginSetParam('kick', 'reverb', 'DecayTime', 2.5)",
"setVelocity('kick', 0.7)",
"pluginSetParam('snare', 'eq', 'Band8_Frequency', 14000.0)",
...
],
"status": "ok",
"tier": 2
}

---

## Test 3: Tier 2 — unknown descriptor, single channel

curl -X POST http://localhost:5000/command \
  -H "Content-Type: application/json" \
  -d '{"text": "make the snare sound aggressive", "state": {}}'

{
"attempt": 1,
"calls": [
"pluginSetParam('snare', 'compressor', 'Attack', 1.0)",
"pluginSetParam('snare', 'compressor', 'Ratio', 6.0)",
"pluginSetParam('snare', 'eq', 'Band4_Gain', 3.0)",
"setVelocity('snare', 0.95)"
],
"status": "ok",
"tier": 2
}

---

## Test 4: Tier 2 — state-aware (delta applied on top of current state)

curl -X POST http://localhost:5000/command \
  -H "Content-Type: application/json" \
  -d '{"text":"make the kick sound fuzzy","state":{"plugins":{"kick":{"eq":{"params":{"Band8_Frequency":12000,"Band2_Gain":0,"Band4_Gain":0,"Band4_Frequency":1000}},"reverb":{"params":{"Mix":10,"DecayTime":1.5}},"compressor":{"params":{"Attack":10,"Release":250,"Ratio":2,"Threshold":-24}}}}}}'

{
"attempt": 1,
"calls": [
"pluginSetParam('kick', 'eq', 'Band8_Frequency', 9000.0)",
"pluginSetParam('kick', 'reverb', 'Mix', 25.0)",
"pluginSetParam('kick', 'reverb', 'DecayTime', 2.5)"
],
"status": "ok",
"tier": 2
}

---

## Test 5: Tier 2 — compound phrase descriptor

curl -X POST http://localhost:5000/command \
  -H "Content-Type: application/json" \
  -d '{"text": "make the hihat sound retro and dusty", "state": {}}'

{
"attempt": 1,
"calls": [
"pluginSetParam('hihat', 'eq', 'Band8_Frequency', 13000.0)",
"pluginSetParam('hihat', 'eq', 'Band2_Gain', 2.0)",
"pluginSetParam('hihat', 'reverb', 'Mix', 10.0)",
"setVelocity('hihat', 0.7)"
],
"status": "ok",
"tier": 2
}

---

## Test 6: Tier 1 regression check (known descriptor still routes to Tier 1)

curl -X POST http://localhost:5000/command \
  -H "Content-Type: application/json" \
  -d '{"text": "make the kick darker", "state": {}}'

{
"attempt": 1,
"calls": [
"pluginSetParam('kick', 'eq', 'Band8_Frequency', 16000.0)",
"pluginSetParam('kick', 'eq', 'Band2_Gain', 3.0)",
"pluginSetParam('kick', 'reverb', 'Mix', 15.0)",
"pluginSetParam('kick', 'reverb', 'DecayTime', 2.0)",
"setVelocity('kick', 0.7)"
],
"status": "ok",
"tier": 1
}
