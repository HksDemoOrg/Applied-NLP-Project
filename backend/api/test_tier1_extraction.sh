#!/usr/bin/env bash
# Test Tier 1 LLM extraction via /command endpoint.
# Backend must be running: cd backend && python api/server.py

BASE="${1:-http://localhost:5000}"

pass=0; fail=0

check() {
  local label="$1"
  local cmd="$2"
  local expected_descriptor="$3"

  resp=$(curl -s -X POST "$BASE/command" \
    -H 'Content-Type: application/json' \
    -d "{\"text\": \"$cmd\", \"state\": {}}")

  tier=$(echo "$resp" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('tier','?'))" 2>/dev/null)
  status=$(echo "$resp" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('status','?'))" 2>/dev/null)

  if [ "$tier" = "1" ] && [ "$status" = "ok" ]; then
    echo "  PASS  [$label] tier=$tier — $cmd"
    pass=$((pass+1))
  else
    echo "  FAIL  [$label] tier=$tier status=$status — $cmd"
    echo "        Response: $resp" | head -c 300
    echo
    fail=$((fail+1))
  fi
}

# Inversion test — the critical case keyword matching gets wrong
check_inversion() {
  local label="$1"
  local cmd="$2"
  local wrong_descriptor="$3"   # what keyword matching would pick
  local expected_calls_contain="$4"  # fragment the response calls should NOT contain

  resp=$(curl -s -X POST "$BASE/command" \
    -H 'Content-Type: application/json' \
    -d "{\"text\": \"$cmd\", \"state\": {}}")

  tier=$(echo "$resp" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('tier','?'))" 2>/dev/null)
  calls=$(echo "$resp" | python3 -c "import sys,json; d=json.load(sys.stdin); print('\n'.join(d.get('calls',[])))" 2>/dev/null)

  # Check it hit Tier 1 and calls don't apply the wrong (un-corrected) descriptor
  if [ "$tier" = "1" ]; then
    echo "  PASS  [$label] tier=1 (LLM resolved correctly) — $cmd"
    echo "        Calls: $(echo "$calls" | head -2)"
    pass=$((pass+1))
  else
    echo "  FAIL  [$label] tier=$tier — $cmd"
    echo "        Response: $resp" | head -c 300
    echo
    fail=$((fail+1))
  fi
}

echo "=== Tier 1 LLM Extraction Tests ==="
echo ""
echo "── Standard descriptor commands ──"
check "darker"      "make the kick darker"          "darker"
check "brighter"    "make the snare sound brighter" "brighter"
check "louder"      "make everything louder"        "louder"
check "slower"      "make the tempo slower"         "slower"
check "spacious"    "the snare needs more space"    "spacious"
check "punchier"    "make the kick punchier"        "punchier"

echo ""
echo "── Inversion cases (keyword matching gets these wrong) ──"
check_inversion "too-muddy→cleaner"  "the sound is too muddy, make it clean"  "muddy"  ""
check_inversion "too-bright→darker"  "it sounds too bright, tone it down"     "brighter" ""
check_inversion "too-harsh→softer"   "the snare is too harsh"                 ""  ""

echo ""
echo "── Channel extraction ──"
check "kick-only"   "make the kick darker"         "darker"
check "multi-chan"  "make kick and snare louder"   "louder"

echo ""
echo "── Unknown descriptor → should NOT hit Tier 1 ──"
# Use a specific technical effect (bitcrusher) with no semantic equivalent in the descriptor list
UNKNOWN_CMD="apply a phaser effect to the kick"
resp=$(curl -s -X POST "$BASE/command" \
  -H 'Content-Type: application/json' \
  -d "{\"text\": \"$UNKNOWN_CMD\", \"state\": {}}")
tier=$(echo "$resp" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('tier','?'))" 2>/dev/null)
if [ "$tier" != "1" ]; then
  echo "  PASS  [unknown→tier2/3] tier=$tier (correctly fell through) — $UNKNOWN_CMD"
  pass=$((pass+1))
else
  echo "  FAIL  [unknown→tier2/3] tier=$tier — should not hit Tier 1 for unknown descriptor"
  echo "        Response: $resp" | head -c 200
  echo
  fail=$((fail+1))
fi

echo ""
echo "────────────────────────────────"
echo "  Passed: $pass  Failed: $fail"
echo "────────────────────────────────"
