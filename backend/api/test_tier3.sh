#!/bin/bash
# Run this after starting the server to confirm it is working

echo "=== Test 1: Health check ==="
curl -s http://localhost:5000/health
echo ""

echo ""
echo "=== Test 2: Subjective command — make the kick darker ==="
curl -s -X POST http://localhost:5000/command \
  -H "Content-Type: application/json" \
  -d '{
    "text": "make the kick darker",
    "state": {
      "plugins": {
        "kick": {
          "reverb":     { "Mix": 0.0, "PreDelay": 0, "DecayTime": 1.5, "Size": 0.5, "HiCut": 20000, "Dampening": 0 },
          "compressor": { "Threshold": -24, "Ratio": 2, "Attack": 20, "Release": 250, "Knee": 0 },
          "saturation": { "Drive": 0, "Style": "A", "Tone": 0, "Mix": 0 },
          "eq":         { "Band8_Frequency": 10000, "Band8_Gain": 0, "Band8_Q": 1 }
        }
      }
    },
    "attempt": 0,
    "execution_error": null,
    "previous_calls": null
  }'
echo ""

echo ""
echo "=== Test 3: Baseline endpoint ==="
curl -s -X POST http://localhost:5000/command-baseline \
  -H "Content-Type: application/json" \
  -d '{
    "text": "make the snare punchier",
    "state": {}
  }'
echo ""

echo ""
echo "=== Test 4: Retry with execution error ==="
curl -s -X POST http://localhost:5000/command \
  -H "Content-Type: application/json" \
  -d '{
    "text": "make the kick darker",
    "state": {},
    "attempt": 1,
    "execution_error": "pluginSetParam is not a function",
    "previous_calls": ["pluginSetParam(\"kick\", \"reverb\", \"Mix\", 0.15)"]
  }'
echo ""