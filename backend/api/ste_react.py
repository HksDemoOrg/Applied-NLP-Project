"""
ste_react.py — extends server.py with three new endpoints:

  POST /functional-react   ReAct (Thought→Action→Observation) STE loop
  POST /imagine            LLM imagines synthetic plugin commands (exploration)
  POST /reflect            LLM reflects on a trajectory (self-reflection)

Run this instead of server.py to get all original endpoints + the new ones:
  cd backend && python api/ste_react.py

Nothing in server.py is modified.
"""

import json
import os
import re

# Import the Flask app and shared helpers from server_experiments.py.
# server_experiments has Ollama support, /command-logicml, and all base routes.
import server_experiments as server
from server_experiments import (
    app,
    call_gemini,
    _build_plugin_memory_context,
    _FUNCTIONAL_PREFIXES,
    CHANNELS,
)

# ─── Trajectory pool (loaded once at startup) ─────────────────────────────────

_TRAJ_PATH = os.environ.get('TRAJ_PATH') or os.path.join(
    os.path.dirname(os.path.abspath(__file__)),
    '..', '..', 'jarvis eval', 'results', 'exploration', 'trajectories.json',
)
_TRAJECTORIES = []
if os.path.exists(_TRAJ_PATH):
    with open(_TRAJ_PATH) as _f:
        _TRAJECTORIES = [t for t in json.load(_f) if t.get('success')]
    print(f"Loaded {len(_TRAJECTORIES)} successful trajectories for ICL exploitation")
else:
    print(f"No trajectories found at {_TRAJ_PATH} — /functional-icl will behave like /functional-react")


def _token_jaccard(a, b):
    ta, tb = set(a.lower().split()), set(b.lower().split())
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / len(ta | tb)


def find_nearest_trajectory(query, threshold=0.1):
    """Return the most similar successful trajectory or None."""
    best, best_score = None, 0.0
    for t in _TRAJECTORIES:
        score = _token_jaccard(query, t['query'])
        if score > best_score:
            best, best_score = t, score
    return best if best_score >= threshold else None


def format_icl_example(trajectory):
    """Format a trajectory as a one-shot ICL prefix for the system prompt."""
    lines = [
        'EXAMPLE FROM PRIOR EXPERIENCE:',
        f'Command: "{trajectory["query"]}"',
    ]
    # Use full ReAct trace if available, otherwise just the final calls
    trace = trajectory.get('trace', [])
    if trace:
        for i, step in enumerate(trace):
            lines.append(f'Step {i + 1}:')
            if step.get('thought'):
                lines.append(f'  Thought: {step["thought"]}')
            for call in step.get('calls', []):
                lines.append(f'  Action: {call}')
            lines.append(f'  Observation: {step["observation"]}')
            if step['observation'] == 'Success':
                break
    else:
        lines.append('Output:')
        for call in trajectory.get('calls', []):
            lines.append(f'  {call}')
    lines.append('')
    return '\n'.join(lines)

# ─── ReAct system prompt (parallel to server.STE_SYSTEM_PROMPT) ──────────────

STE_REACT_SYSTEM_PROMPT = """You are Jarvis, an AI music production assistant.
You control a drum machine through SIMULATED PLUGINS via a JavaScript API.
Available channels: kick, snare, hihat, clap.

PLUGIN API:
  pluginSetParam(channel, pluginType, paramName, value)

Plugin types:
  "reverb"     — ValhallaRoom-style studio reverb
  "compressor" — FabFilter Pro-C-style dynamics compressor
  "saturation" — Decapitator-style analog saturation unit
  "eq"         — Ableton EQ Eight-style 8-band parametric EQ

Utility: setBpm(bpm), setVol(channel, vol), toggleMute(channel), solo(channel)

You do NOT know exact parameter names a priori. Reason about them from the plugin
analogies. Parameter names follow PascalCase convention (e.g. Mix, DecayTime, HiCut,
PreDelay). When a call fails, the error reveals valid names — use them to correct.

YOU MUST RESPOND IN THIS EXACT FORMAT:
Thought: <verbalize your reasoning — which plugin, channel, and parameter name to use and why>
Action: <one or more API calls, one per line>

On retry you will see the full Thought→Action→Observation history.
Reason explicitly about what went wrong before choosing your next Action.

RULES:
- Always include Thought: before Action:
- Use musically sensible values
- Apply to all channels if none specified
- No markdown, no backticks outside Thought/Action"""

# ─── Parser ──────────────────────────────────────────────────────────────────

def parse_react_response(raw_text):
    """Return (thought_str, [call_lines]) from a Thought→Action response."""
    thought_parts, call_lines = [], []
    mode = None
    for line in raw_text.split('\n'):
        s = line.strip()
        if s.startswith('Thought:'):
            mode = 'thought'
            rest = s[len('Thought:'):].strip()
            if rest:
                thought_parts.append(rest)
        elif s.startswith('Action:'):
            mode = 'action'
            rest = s[len('Action:'):].strip()
            if rest and any(rest.startswith(p) for p in _FUNCTIONAL_PREFIXES):
                call_lines.append(rest)
        elif mode == 'thought' and s:
            thought_parts.append(s)
        elif mode == 'action' and s:
            if any(s.startswith(p) for p in _FUNCTIONAL_PREFIXES):
                call_lines.append(s)
    return ' '.join(thought_parts), call_lines

# ─── /functional-react ───────────────────────────────────────────────────────

@app.route('/functional-react', methods=['POST'])
def handle_functional_react():
    """
    ReAct STE loop. Accepts prior_trace to carry the full
    Thought→Action→Observation chain across attempts.

    Body fields:
      text          str   — the natural language command
      state         obj   — current plugin state (volumes/mutes)
      attempt       int   — current attempt index (0-based)
      prior_trace   list  — [{thought, calls, observation}, ...]
      plugin_memory obj   — serialized pluginMemory.data
      max_retries   int   — default 3 for eval; pass 8 for exploration
    """
    from flask import request, jsonify

    data          = request.json
    text          = data.get('text', '')
    state         = data.get('state', {})
    attempt       = data.get('attempt', 0)
    prior_trace   = data.get('prior_trace', [])
    plugin_memory = data.get('plugin_memory', {})
    max_retries   = data.get('max_retries', 3)

    if attempt >= max_retries:
        return jsonify({'status': 'failed', 'calls': [], 'thought': '',
                        'attempt': attempt,
                        'message': f'Max retries ({max_retries}) exceeded.'})

    mem_context   = _build_plugin_memory_context(plugin_memory)
    state_summary = {
        'bpm': state.get('bpm'),
        'channels': {
            ch: {
                'volume': state.get('channels', {}).get(ch, {}).get('volume'),
                'mute':   state.get('channels', {}).get(ch, {}).get('mute'),
            }
            for ch in CHANNELS
        },
    }

    try:
        if prior_trace:
            # Reconstruct the full ReAct chain so the LLM sees the whole history
            trace_text = f'COMMAND: "{text}"\n\n'
            for i, step in enumerate(prior_trace):
                trace_text += f'Step {i + 1}:\n'
                if step.get('thought'):
                    trace_text += f'Thought: {step["thought"]}\n'
                for call in step.get('calls', []):
                    trace_text += f'Action: {call}\n'
                trace_text += f'Observation: {step["observation"]}\n\n'
            trace_text += 'Continue the Thought→Action→Observation loop:'
            user_message = trace_text + mem_context
        else:
            user_message = (
                text
                + f'\n\nCURRENT STATE:\n{json.dumps(state_summary)}'
                + mem_context
            )

        raw            = call_gemini(STE_REACT_SYSTEM_PROMPT, user_message, {},
                                     temperature=0.1, max_tokens=600)
        thought, calls = parse_react_response(raw)

        if not calls:
            return jsonify({'status': 'failed', 'calls': [], 'thought': thought,
                            'attempt': attempt + 1,
                            'message': 'No valid API calls in Thought→Action response.'})

        return jsonify({'status': 'ok', 'calls': calls, 'thought': thought,
                        'attempt': attempt + 1, 'tier': 'ste-react'})

    except Exception as e:
        return jsonify({'status': 'failed', 'calls': [], 'thought': '',
                        'attempt': attempt + 1, 'message': str(e)})

# ─── /imagine ────────────────────────────────────────────────────────────────

_IMAGINATION_PROMPT = """You are generating synthetic training commands for a drum machine.

The system has these plugins (use colloquial names, NOT exact API parameter names):
  reverb (ValhallaRoom): wet/mix, decay/tail, pre-delay, size, high cut, dampening
  compressor (FabFilter Pro-C): threshold, ratio, attack, release, knee
  saturation (Decapitator): drive, tone, mix, output
  eq (Ableton EQ Eight): frequency bands 1-8, gains, Q values

Channels: kick, snare, hihat, clap

Generate {n} natural language commands a music producer would say.
Use colloquial words (not exact API names) so the system must discover param names
through trial and error.

Good examples:
  "set kick reverb wet to 60"          (colloquial "wet" → API "Mix")
  "change snare compressor threshold to -20"
  "reduce hihat eq mid gain by 3 db"
  "set clap reverb decay to 4 seconds" (colloquial "decay" → API "DecayTime")

Plugin focus: {focus}
Output one command per line. No numbering, no explanation."""


@app.route('/imagine', methods=['POST'])
def handle_imagine():
    """
    LLM imagination step: generate synthetic plugin commands from API docs.
    Used during offline exploration to build the trajectory corpus.

    Body: { n: int, plugin_focus: str|null }
    """
    from flask import request, jsonify

    data   = request.json
    n      = data.get('n', 4)
    focus  = data.get('plugin_focus') or 'all plugins equally'
    prompt = _IMAGINATION_PROMPT.format(n=n, focus=focus)
    try:
        raw  = call_gemini('', prompt, {}, temperature=0.9, max_tokens=600)
        cleaned = []
        for l in raw.strip().split('\n'):
            l = l.strip()
            l = re.sub(r'^[\d]+[.)]\s*', '', l)   # strip "1. " or "1) "
            l = re.sub(r'^[-*•]\s*', '', l)        # strip "- " or "* "
            if l:
                cleaned.append(l)
        return jsonify({'status': 'ok', 'commands': cleaned[:n]})
    except Exception as e:
        return jsonify({'status': 'failed', 'message': str(e)})

# ─── /reflect ────────────────────────────────────────────────────────────────

_REFLECTION_PROMPT = """You just executed a drum machine command.
Extract exactly what you learned from the Thought→Action→Observation trace.

Command: "{command}"

Trace:
{trace}

Result: {result}

Reply with ONLY valid JSON — no markdown, no explanation outside the JSON:
{{
  "plugin": "<reverb|compressor|saturation|eq|null>",
  "confirmed_params": ["exact param names that succeeded"],
  "rejected_params": ["exact param names that caused errors"],
  "patterns": ["one-line insight about this plugin's naming conventions"]
}}
Only include what was directly observed in this trace."""


@app.route('/reflect', methods=['POST'])
def handle_reflect():
    """
    Self-reflection step: LLM extracts structured lessons from a trajectory.
    Used after each exploration episode to update long-term memory.

    Body: { command: str, trace: [{thought, action, observation}], success: bool }
    """
    from flask import request, jsonify

    data    = request.json
    command = data.get('command', '')
    trace   = data.get('trace', [])
    success = data.get('success', False)

    trace_text = '\n'.join(
        f'  Step {i + 1}:\n'
        f'    Thought:     {s.get("thought", "")}\n'
        f'    Action:      {s.get("action", "")}\n'
        f'    Observation: {s.get("observation", "")}'
        for i, s in enumerate(trace)
    )
    prompt = _REFLECTION_PROMPT.format(
        command=command,
        trace=trace_text,
        result='SUCCESS' if success else 'FAILED after all attempts',
    )
    try:
        raw = call_gemini('', prompt, {}, temperature=0.0, max_tokens=400)
        raw = raw.replace('```json', '').replace('```', '').strip()
        m   = re.search(r'\{.*\}', raw, re.DOTALL)
        if not m:
            return jsonify({'status': 'failed', 'message': 'no JSON in reflection'})
        return jsonify({'status': 'ok', 'reflection': json.loads(m.group())})
    except Exception as e:
        return jsonify({'status': 'failed', 'message': str(e)})

# ─── /functional-icl ─────────────────────────────────────────────────────────
# Exploitation path: finds the nearest offline trajectory and injects it as a
# one-shot ICL example before running the ReAct loop.
# C6 in Table 2 — the Wang et al. STE-ICL baseline comparison.

@app.route('/functional-icl', methods=['POST'])
def handle_functional_icl():
    """
    STE-ICL exploitation. Retrieves nearest trajectory from the offline pool,
    injects it as a few-shot example, then runs the ReAct retry loop.

    Body fields: same as /functional-react.
    """
    from flask import request, jsonify

    data          = request.json
    text          = data.get('text', '')
    state         = data.get('state', {})
    attempt       = data.get('attempt', 0)
    prior_trace   = data.get('prior_trace', [])
    plugin_memory = data.get('plugin_memory', {})
    max_retries   = data.get('max_retries', 3)

    if attempt >= max_retries:
        return jsonify({'status': 'failed', 'calls': [], 'thought': '',
                        'attempt': attempt,
                        'message': f'Max retries ({max_retries}) exceeded.'})

    mem_context   = _build_plugin_memory_context(plugin_memory)
    state_summary = {
        'bpm': state.get('bpm'),
        'channels': {
            ch: {
                'volume': state.get('channels', {}).get(ch, {}).get('volume'),
                'mute':   state.get('channels', {}).get(ch, {}).get('mute'),
            }
            for ch in CHANNELS
        },
    }

    # ICL injection — only on attempt 0 (first call, no prior errors yet).
    # Client (run_path_icl.js --trajectories) may pass a pre-formatted icl_example
    # using its own model-specific trajectory pool; use that if present, otherwise
    # fall back to the server-loaded pool.
    icl_prefix  = ''
    nearest     = None
    icl_example = data.get('icl_example')
    if attempt == 0:
        if icl_example:
            icl_prefix = '\n\n' + icl_example
        else:
            nearest = find_nearest_trajectory(text)
            if nearest:
                icl_prefix = '\n\n' + format_icl_example(nearest)

    system_prompt = STE_REACT_SYSTEM_PROMPT + icl_prefix

    try:
        if prior_trace:
            trace_text = f'COMMAND: "{text}"\n\n'
            for i, step in enumerate(prior_trace):
                trace_text += f'Step {i + 1}:\n'
                if step.get('thought'):
                    trace_text += f'Thought: {step["thought"]}\n'
                for call in step.get('calls', []):
                    trace_text += f'Action: {call}\n'
                trace_text += f'Observation: {step["observation"]}\n\n'
            trace_text += 'Continue the Thought→Action→Observation loop:'
            user_message = trace_text + mem_context
        else:
            user_message = (
                text
                + f'\n\nCURRENT STATE:\n{json.dumps(state_summary)}'
                + mem_context
            )

        raw            = call_gemini(system_prompt, user_message, {},
                                     temperature=0.1, max_tokens=600)
        thought, calls = parse_react_response(raw)

        if not calls:
            return jsonify({'status': 'failed', 'calls': [], 'thought': thought,
                            'attempt': attempt + 1,
                            'message': 'No valid API calls in Thought→Action response.'})

        icl_source = (data.get('icl_source') if icl_example
                      else (nearest['query'] if nearest else None))
        icl_sim    = (data.get('icl_similarity', 0) if icl_example
                      else (round(_token_jaccard(text, nearest['query']), 3) if nearest else 0))
        return jsonify({
            'status':         'ok',
            'calls':          calls,
            'thought':        thought,
            'attempt':        attempt + 1,
            'tier':           'ste-icl',
            'icl_source':     icl_source,
            'icl_similarity': icl_sim,
        })

    except Exception as e:
        return jsonify({'status': 'failed', 'calls': [], 'thought': '',
                        'attempt': attempt + 1, 'message': str(e)})


# ─── Entry point ─────────────────────────────────────────────────────────────

if __name__ == '__main__':
    print("Jarvis STE-ReAct backend — all original routes + ReAct + ICL exploitation")
    print("Endpoints (original):")
    print("  POST http://localhost:5000/command")
    print("  POST http://localhost:5000/functional")
    print("  POST http://localhost:5000/command-baseline")
    print("Endpoints (new):")
    print("  POST http://localhost:5000/functional-react")
    print("  POST http://localhost:5000/functional-icl")
    print("  POST http://localhost:5000/imagine")
    print("  POST http://localhost:5000/reflect")
    print("  GET  http://localhost:5000/health")
    app.run(port=5000, debug=True, threaded=False)
