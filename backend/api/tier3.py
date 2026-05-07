from flask import Flask, request, jsonify
from flask_cors import CORS
import requests
import json
import os
from dotenv import load_dotenv

load_dotenv()  # reads .env file in the same folder as this script

GEMINI_API_KEY = os.environ.get('GEMINI_API_KEY')
if not GEMINI_API_KEY:
    raise RuntimeError("GEMINI_API_KEY not found. Add it to your .env file.")

GEMINI_URL = f'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={GEMINI_API_KEY}'

app = Flask(__name__)
CORS(app)  # allows all origins including file://

SYSTEM_PROMPT = """You control a drum machine via JavaScript.
The available channels are: kick, snare, hihat, clap.

AVAILABLE PLUGIN TYPES AND THEIR PARAMETERS:
reverb     → Mix (0-100), PreDelay (0-500), DecayTime (0.1-10), Size (0-1), HiCut (1000-20000), Dampening (0-100)
compressor → Threshold (-60-0), Ratio (1-20), Attack (0.005-250), Release (1-2500), Knee (0-72)
saturation → Drive (0-100), Style (A/E/N/T/P), Tone (-5 to 5), Mix (0-100)
eq         → Band1_Frequency to Band8_Frequency (20-20000), Band1_Gain to Band8_Gain (-15 to +15), Band1_Q to Band8_Q (0.1-10)

FUNCTION TO USE:
pluginSetParam(channel, pluginType, paramName, value)

Examples:
pluginSetParam('kick', 'reverb', 'Mix', 0.3)
pluginSetParam('snare', 'compressor', 'Attack', 5)
pluginSetParam('kick', 'eq', 'Band8_Frequency', 5000)

RULES:
- Output only pluginSetParam calls, one per line
- Stay within the parameter ranges shown above
- Apply changes to all channels if none is specified
- No explanation, no markdown, no backticks"""


def call_gemini(system_prompt, user_message, state):
    full_prompt = system_prompt + f"\n\nCURRENT PROJECT STATE:\n{json.dumps(state, indent=2)}"
    
    payload = {
        "system_instruction": {
            "parts": [{"text": full_prompt}]
        },
        "contents": [
            {"role": "user", "parts": [{"text": user_message}]}
        ],
        "generationConfig": {
            "maxOutputTokens": 2048,
            "temperature": 0.2
        }
    }
    
    response = requests.post(GEMINI_URL, json=payload)
    data = response.json()
    
    if 'error' in data:
        raise Exception(data['error']['message'])
    
    raw = data['candidates'][0]['content']['parts'][0]['text'].strip()
    # Strip markdown fences if model wraps output despite instructions
    raw = raw.replace('```javascript', '').replace('```js', '').replace('```', '').strip()
    return raw


def parse_calls(raw_text):
    lines = [l.strip() for l in raw_text.split('\n') if l.strip()]
    calls = [l for l in lines if l.startswith('pluginSetParam')]
    return calls


@app.route('/command', methods=['POST'])
def handle_command():
    data = request.json
    text            = data.get('text', '')
    state           = data.get('state', {})
    attempt         = data.get('attempt', 0)
    execution_error = data.get('execution_error')
    previous_calls  = data.get('previous_calls')

    # Max retries check
    MAX_RETRIES = 3
    if attempt >= MAX_RETRIES:
        return jsonify({
            'status': 'failed',
            'calls': [],
            'attempt': attempt,
            'message': f'Max retries ({MAX_RETRIES}) exceeded.'
        })

    try:
        if execution_error and previous_calls:
            # Retry path — execution error fed back from frontend
            retry_prompt = f"""These JavaScript calls failed to execute. Fix them.

ORIGINAL COMMAND: "{text}"

CALLS THAT FAILED:
{chr(10).join(previous_calls)}

EXECUTION ERROR:
{execution_error}

Output only the corrected pluginSetParam calls. One per line. No explanation."""
            
            raw = call_gemini(SYSTEM_PROMPT, retry_prompt, state)
        else:
            # Normal path — first call
            raw = call_gemini(SYSTEM_PROMPT, text, state)

        calls = parse_calls(raw)

        if not calls:
            return jsonify({
                'status': 'failed',
                'calls': [],
                'attempt': attempt + 1,
                'message': 'No valid pluginSetParam calls generated.'
            })

        return jsonify({
            'status': 'ok',
            'calls': calls,
            'attempt': attempt + 1
        })

    except Exception as e:
        return jsonify({
            'status': 'failed',
            'calls': [],
            'attempt': attempt + 1,
            'message': str(e)
        })


@app.route('/command-baseline', methods=['POST'])
def handle_baseline():
    # Identical to /command but this is the LLM2Fx baseline endpoint
    # used for evaluation comparison — no Prolog, no rules, just direct LLM
    data  = request.json
    text  = data.get('text', '')
    state = data.get('state', {})

    try:
        raw   = call_gemini(SYSTEM_PROMPT, text, state)
        calls = parse_calls(raw)

        return jsonify({
            'status': 'ok' if calls else 'failed',
            'calls': calls,
            'attempt': 1
        })
    except Exception as e:
        return jsonify({
            'status': 'failed',
            'calls': [],
            'attempt': 1,
            'message': str(e)
        })


@app.route('/health', methods=['GET'])
def health():
    return jsonify({'status': 'ok', 'version': 'tier3'})


if __name__ == '__main__':
    print("Jarvis Logic-LM backend — Tier 3")
    print("Endpoints:")
    print("  POST http://localhost:5000/command")
    print("  POST http://localhost:5000/command-baseline")
    print("  GET  http://localhost:5000/health")
    app.run(port=5000, debug=True)