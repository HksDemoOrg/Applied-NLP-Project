## First you need to create .env file like .env.example and set your gemini key

## curl http://localhost:5000/health

{
"status": "ok",
"version": "tier3"
}

## sudo bash test_tier3.sh

=== Test 1: Health check ===
{
"status": "ok",
"version": "tier3"
}

=== Test 2: Subjective command — make the kick darker ===
{
"attempt": 1,
"calls": [
"pluginSetParam('kick', 'eq', 'Band8_Gain', -6)"
],
"status": "ok"
}

=== Test 3: Baseline endpoint ===
{
"attempt": 1,
"calls": [
"pluginSetParam('snare', 'compressor', 'Threshold', -20)",
"pluginSetParam('snare', 'compressor', 'Ratio', 4)",
"pluginSetParam('snare', 'compressor', 'Attack', 15)",
"pluginSetParam('snare', 'compressor', 'Release', 80)",
"pluginSetParam('snare', 'compressor', 'Knee', 15)"
],
"status": "ok"
}

=== Test 4: Retry with execution error ===
{
"attempt": 2,
"calls": [
"pluginSetParam('kick', 'eq', 'Band8_Frequency', 5000)",
"pluginSetParam('kick', 'eq', 'Band8_Gain', -6)",
"pluginSetParam('kick', 'eq', 'Band1_Frequency', 100)",
"pluginSetParam('kick', 'eq', 'Band1_Gain', 3)"
],
"status": "ok"
}
