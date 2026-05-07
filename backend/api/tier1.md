## First you need to create .env file like .env.example and set your gemini key

## curl http://localhost:5000/health

{
"status": "ok",
"version": "tier1"
}

## Test 1: Health check

curl http://localhost:5000/health

{
"status": "ok",
"version": "tier1"
}

## Test 2: Tier 1 — Prolog path, single channel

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

## Test 3: Tier 1 — no channel specified, applies to all four

curl -X POST http://localhost:5000/command \
  -H "Content-Type: application/json" \
  -d '{"text": "make it warmer", "state": {}}'

{
"attempt": 1,
"calls": [
"pluginSetParam('kick', 'eq', 'Band8_Frequency', 16500.0)",
"pluginSetParam('kick', 'eq', 'Band2_Gain', 2.0)",
"pluginSetParam('kick', 'eq', 'Band4_Gain', 1.0)",
"pluginSetParam('kick', 'eq', 'Band4_Frequency', 400.0)",
"pluginSetParam('kick', 'reverb', 'Mix', 5.0)",
"pluginSetParam('snare', 'eq', 'Band8_Frequency', 16500.0)",
"pluginSetParam('snare', 'eq', 'Band2_Gain', 2.0)",
"pluginSetParam('snare', 'eq', 'Band4_Gain', 1.0)",
"pluginSetParam('snare', 'eq', 'Band4_Frequency', 400.0)",
"pluginSetParam('snare', 'reverb', 'Mix', 5.0)",
"pluginSetParam('hihat', 'eq', 'Band8_Frequency', 16500.0)",
"pluginSetParam('hihat', 'eq', 'Band2_Gain', 2.0)",
"pluginSetParam('hihat', 'eq', 'Band4_Gain', 1.0)",
"pluginSetParam('hihat', 'eq', 'Band4_Frequency', 400.0)",
"pluginSetParam('hihat', 'reverb', 'Mix', 5.0)",
"pluginSetParam('clap', 'eq', 'Band8_Frequency', 16500.0)",
"pluginSetParam('clap', 'eq', 'Band2_Gain', 2.0)",
"pluginSetParam('clap', 'eq', 'Band4_Gain', 1.0)",
"pluginSetParam('clap', 'eq', 'Band4_Frequency', 400.0)",
"pluginSetParam('clap', 'reverb', 'Mix', 5.0)"
],
"status": "ok",
"tier": 1
}

## Test 4: Tier 1 — global parameter (bpm)

curl -X POST http://localhost:5000/command \
  -H "Content-Type: application/json" \
  -d '{"text": "make it slower", "state": {"bpm": 120}}'

{
"attempt": 1,
"calls": [
"setBpm(110)"
],
"status": "ok",
"tier": 1
}

## Test 5: Tier 1 — state-aware delta (Band8_Frequency starts at 8000)

curl -X POST http://localhost:5000/command \
  -H "Content-Type: application/json" \
  -d '{"text":"make the kick darker","state":{"plugins":{"kick":{"eq":{"params":{"Band8_Frequency":8000,"Band2_Gain":0,"Band4_Gain":0,"Band4_Frequency":1000}},"reverb":{"params":{"Mix":0,"DecayTime":1.5}},"compressor":{"params":{"Attack":10,"Release":250,"Ratio":2,"Threshold":-24}}}}}}'

{
"attempt": 1,
"calls": [
"pluginSetParam('kick', 'eq', 'Band8_Frequency', 6000.0)",
"pluginSetParam('kick', 'eq', 'Band2_Gain', 3.0)",
"pluginSetParam('kick', 'reverb', 'Mix', 15.0)",
"pluginSetParam('kick', 'reverb', 'DecayTime', 2.0)",
"setVelocity('kick', 0.7)"
],
"status": "ok",
"tier": 1
}

## Test 6: Tier 3 fallback — functional command, no descriptor match

curl -X POST http://localhost:5000/command \
  -H "Content-Type: application/json" \
  -d '{"text": "compress the snare harder", "state": {}}'

{
"attempt": 1,
"calls": [
"pluginSetParam('snare', 'compressor', 'Threshold', -30)",
"pluginSetParam('snare', 'compressor', 'Ratio', 8)"
],
"status": "ok",
"tier": 3
}
