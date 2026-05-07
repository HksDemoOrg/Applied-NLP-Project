#!/bin/bash
# Run this after starting the server to confirm Tier 2 (LLM-generated Prolog) is working.
# Tier 2 fires when the command contains no known descriptor but is still a subjective
# sound request. The LLM coins a Prolog atom + rule/5 facts, the solver runs them, and
# the response carries "tier": 2.
# Tests 7-8 confirm the fallback chain: Tier 2 fails gracefully → Tier 3 (Gemini direct).

echo "=== Test 1: Health check (version should be tier2) ==="
curl -s http://localhost:5000/health
echo ""

echo ""
echo "=== Test 2: Tier 2 — unknown descriptor, no channel (applies to all four) ==="
curl -s -X POST http://localhost:5000/command \
  -H "Content-Type: application/json" \
  -d '{
    "text": "make it sound vintage",
    "state": {}
  }'
echo ""

echo ""
echo "=== Test 3: Tier 2 — unknown descriptor, single channel ==="
curl -s -X POST http://localhost:5000/command \
  -H "Content-Type: application/json" \
  -d '{
    "text": "make the snare sound aggressive",
    "state": {}
  }'
echo ""

echo ""
echo "=== Test 4: Tier 2 — state-aware (current state fed in, delta applied on top) ==="
curl -s -X POST http://localhost:5000/command \
  -H "Content-Type: application/json" \
  -d '{
    "text": "make the kick sound fuzzy",
    "state": {
      "plugins": {
        "kick": {
          "eq":         { "params": { "Band8_Frequency": 12000, "Band2_Gain": 0, "Band4_Gain": 0, "Band4_Frequency": 1000 } },
          "reverb":     { "params": { "Mix": 10, "DecayTime": 1.5 } },
          "compressor": { "params": { "Attack": 10, "Release": 250, "Ratio": 2, "Threshold": -24 } }
        }
      }
    }
  }'
echo ""

echo ""
echo "=== Test 5: Tier 2 — compound phrase descriptor ==="
curl -s -X POST http://localhost:5000/command \
  -H "Content-Type: application/json" \
  -d '{
    "text": "make the hihat sound retro and dusty",
    "state": {}
  }'
echo ""

echo ""
echo "=== Test 6: Tier 1 still fires for known descriptors (regression check) ==="
curl -s -X POST http://localhost:5000/command \
  -H "Content-Type: application/json" \
  -d '{
    "text": "make the kick darker",
    "state": {}
  }'
echo ""

echo ""
echo "=== Test 7: Tier 3 baseline (always Gemini, no Prolog) ==="
curl -s -X POST http://localhost:5000/command-baseline \
  -H "Content-Type: application/json" \
  -d '{
    "text": "make the kick sound vintage",
    "state": {}
  }'
echo ""
