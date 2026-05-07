#!/bin/bash
# Run this after starting the server to confirm Tier 1 (Prolog) is working.
# Tier 1 tests check that descriptor commands are handled by the Prolog solver
# (response includes "tier": 1). The fallback test confirms unknown commands
# still route to Gemini ("tier": 3).

echo "=== Test 1: Health check ==="
curl -s http://localhost:5000/health
echo ""

echo ""
echo "=== Test 2: Tier 1 — single channel descriptor (make the kick darker) ==="
curl -s -X POST http://localhost:5000/command \
  -H "Content-Type: application/json" \
  -d '{
    "text": "make the kick darker",
    "state": {}
  }'
echo ""

echo ""
echo "=== Test 3: Tier 1 — state-aware delta (Band8_Frequency starts at 8000) ==="
curl -s -X POST http://localhost:5000/command \
  -H "Content-Type: application/json" \
  -d '{
    "text": "make the kick darker",
    "state": {
      "plugins": {
        "kick": {
          "eq":         { "params": { "Band8_Frequency": 8000, "Band2_Gain": 0, "Band4_Gain": 0, "Band4_Frequency": 1000 } },
          "reverb":     { "params": { "Mix": 0, "DecayTime": 1.5 } },
          "compressor": { "params": { "Attack": 10, "Release": 250, "Ratio": 2, "Threshold": -24 } }
        }
      }
    }
  }'
echo ""

echo ""
echo "=== Test 4: Tier 1 — no channel specified, applies to all four ==="
curl -s -X POST http://localhost:5000/command \
  -H "Content-Type: application/json" \
  -d '{
    "text": "make it warmer",
    "state": {}
  }'
echo ""

echo ""
echo "=== Test 5: Tier 1 — global parameter (bpm) ==="
curl -s -X POST http://localhost:5000/command \
  -H "Content-Type: application/json" \
  -d '{
    "text": "make it slower",
    "state": { "bpm": 120 }
  }'
echo ""

echo ""
echo "=== Test 6: Tier 1 — multi-word descriptor (lo-fi snare) ==="
curl -s -X POST http://localhost:5000/command \
  -H "Content-Type: application/json" \
  -d '{
    "text": "make the snare lo-fi",
    "state": {}
  }'
echo ""

echo ""
echo "=== Test 7: Tier 3 fallback — no descriptor match, routes to Gemini ==="
curl -s -X POST http://localhost:5000/command \
  -H "Content-Type: application/json" \
  -d '{
    "text": "compress the snare harder",
    "state": {}
  }'
echo ""

echo ""
echo "=== Test 8: Baseline endpoint (always Gemini, no Prolog) ==="
curl -s -X POST http://localhost:5000/command-baseline \
  -H "Content-Type: application/json" \
  -d '{
    "text": "make the kick darker",
    "state": {}
  }'
echo ""
