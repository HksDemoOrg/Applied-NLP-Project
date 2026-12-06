// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// llm.js â€” command classifier + LLM routing (STE + subjective paths)
//
// v0.8.9 changes
//   - JARVIS_SYSTEM_PROMPT documents addHit / removeHit so the subjective
//     path can translate commands like "add a kick on beat 2" or "remove
//     the snare around 3 seconds" into precise API calls.
//
// v0.8.1 changes
//   - Removed broken renderPatternAsHits (BPM-independent stepDur math â€”
//     would have spread 16 steps across 16 seconds at 120 BPM = 8 bars).
//     Sequencer covers this use case correctly. BAKE feature (Bug B
//     phase 1) will replace it with BPM-aware logic when implemented.
//   - Classifier disambiguates 'wet' / 'dry' which appeared in BOTH
//     keyword lists. They now route functional when paired with a number
//     ("set kick reverb wet to 25"), subjective otherwise ("make it wet").
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// VOICE CONTROL
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function toggleVoice() {
  voiceEnabled ? disableVoice() : enableVoice();
}

function enableVoice() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    addLog("JARVIS", "Voice needs Chrome. Use the text input.", null);
    return;
  }
  speechRec = new SR();
  speechRec.continuous = true;
  speechRec.interimResults = false;
  speechRec.onresult = (e) => {
    const t = e.results[e.results.length - 1][0].transcript.trim();
    addLog("YOU", t, null);
    routeCmd(t);
  };
  speechRec.onerror = (e) => {
    if (e.error === "no-speech" || e.error === "aborted") return;
    addLog("JARVIS", `Voice error: ${e.error}`, null);
  };
  speechRec.start();
  voiceEnabled = true;
  document.getElementById("voiceOrb").className = "voice-orb listening";
  addLog(
    "JARVIS",
    'Listening. Try: "record kick", "stop", "play", "mute snare", "louder", "clear"',
    null
  );
}

function disableVoice() {
  if (speechRec) speechRec.stop();
  voiceEnabled = false;
  document.getElementById("voiceOrb").className = "voice-orb";
}

function sendCmd() {
  const input = document.getElementById("voiceInput");
  const cmd = input.value.trim();
  if (!cmd) return;
  addLog("YOU", cmd, null);
  input.value = "";
  routeCmd(cmd);
}

function routeCmd(cmd) {
  // Fast-path: binary pattern entry. Skip the LLM entirely.
  // Accepts:
  //   "1 0 0 1 0 0 1 1 1 0 0 1 0 0 1 1"        (16 bits, applies to focused channel)
  //   "kick 1 0 0 1 0 0 1 1 1 0 0 1 0 0 1 1"   (channel prefix)
  //   "kick: 1 0 0 1 ..."                       (with colon)
  //   "kick 1001 0010 1100 0011"                (compact 4-groups)
  //   "kick 1001001011001100"                   (compact no spaces)
  // Falls through to LLM if it doesn't parse.
  const binaryResult = tryBinaryPattern(cmd);
  if (binaryResult) {
    setPatternForChannel(binaryResult.channel, binaryResult.steps);
    addLog(
      "JARVIS",
      `Pattern set on ${binaryResult.channel}: ${binaryResult.steps.join(
        ""
      )} â€” open the SEQUENCER tab and hit PLAY PATTERN`,
      null
    );
    showToast(`${binaryResult.channel.toUpperCase()} pattern set`);
    emitCode(
      `setPatternForChannel('${
        binaryResult.channel
      }', [${binaryResult.steps.join(",")}])`
    );
    return;
  }

  // fal.ai beat generation + stems + chopping (generate.js, chop.js):
  // "generate a dark trap beat, 140 bpm", "split it into stems",
  // "chop the drums into 8", "swap slice 2 and 5". Deterministic, no LLM.
  // After a stem split, "drums/bass/melody" are rewritten to their pads.
  if (typeof handleGenCmd === "function") {
    cmd = rewriteStemAliases(cmd);
    if (typeof Tone !== "undefined") Tone.start().catch(() => {}); // still inside the key/click gesture
    if (handleGenCmd(cmd)) return;
  }

  // Pronoun / coreference resolution: "make it dirtier" after "mute the snare"
  // → "make the snare dirtier". Updates lastChannel from explicit mentions and
  // substitutes bare pronouns. Must run BEFORE classify so the resolved cmd
  // (with explicit channel) routes/dispatches correctly downstream.
  cmd = resolvePronouns(cmd);

  // Demo error triggers must reach the functional path regardless of how the
  // classifier would route the words (it defaults to subjective). Force it here.
  const path = demoFnTrigger(cmd) ? "functional" : classifyCommand(cmd);
  const thinkingEl = document.createElement("div");
  thinkingEl.className = "log-entry";
  thinkingEl.id = "jarvis-thinking";
  thinkingEl.innerHTML = `
    <div class="log-who" style="color:#CCFF00">JARVIS</div>
    <div class="log-text" style="color:#444;font-style:italic">thinking... [${path}]</div>
  `;
  document.getElementById("voiceLog").appendChild(thinkingEl);
  document.getElementById("voiceLog").scrollTop = 99999;

  addLog(
    "JARVIS",
    `[${path.toUpperCase()}] â†’ ${
      path === "functional" ? "STE plugin path" : "subjective/descriptor path"
    }`,
    null
  );
  const runner =
    path === "functional" ? processFunctionalCmd : processSubjectiveCmd;
  // v0.8.9 undo: one LLM command = one undo step. The outer batch captures
  // a single pre-command snapshot. Inner executeCode batches nest harmlessly
  // (their startBatch sees depth>0 and skips pushing). Retries don't add
  // snapshots either, since pushUndo() inside the batch is a no-op.
  if (typeof startBatch === "function") startBatch();
  runner(cmd).finally(() => {
    document.getElementById("jarvis-thinking")?.remove();
    if (typeof endBatch === "function") endBatch();
  });
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// BINARY PATTERN PARSER
// Recognizes 16-step binary patterns with optional channel prefix.
// Returns { channel, steps } or null if not a pattern.
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function tryBinaryPattern(cmd) {
  const lower = cmd.toLowerCase().trim();

  // Try: "channel: 1 0 1 0..." or "channel 1010..."
  let channel = null;
  let rest = lower;
  const channelMatch = lower.match(
    /^(kick|snare|hihat|hi-hat|hat|clap|cl)\s*[:,\-]?\s*(.+)$/
  );
  if (channelMatch) {
    const c = channelMatch[1];
    channel = c === "hi-hat" || c === "hat" ? "hihat" : c === "cl" ? "clap" : c;
    rest = channelMatch[2];
  }

  // Strip everything but 0, 1, and whitespace
  const cleaned = rest.replace(/[^01\s]/g, "").trim();
  // Collapse to a digit sequence
  const digits = cleaned.replace(/\s+/g, "");

  // Must be exactly 16 binary digits
  if (digits.length !== 16) return null;
  if (!/^[01]{16}$/.test(digits)) return null;

  // If no explicit channel, use focused channel; if focus is 'all', no target
  if (!channel) {
    if (focusMode === "all") {
      addLog(
        "JARVIS",
        'Pattern detected but no target â€” set focus to a channel first, or prefix with "kick:", "snare:", etc.',
        null
      );
      return null;
    }
    channel = focusMode;
  }
  if (!TRACKS.includes(channel)) return null;

  const steps = digits.split("").map((d) => parseInt(d, 10));
  return { channel, steps };
}

// (renderPatternAsHits removed in v0.8.1 â€” its TIMELINE_S/16 step duration
// was BPM-independent, which made the timeline render wrong at any BPM â‰  60.
// Sequencer's pattern playback covers this use case. BAKE feature replacing
// it is on the Bug B roadmap.)

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// COMMAND CLASSIFIER
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const FUNCTIONAL_KEYWORDS = [
  "bpm",
  "tempo",
  "volume",
  "vol",
  "gain",
  "mute",
  "unmute",
  "solo",
  "unsolo",
  // Inflected forms — word-boundary matching means "unmuted" does NOT contain
  // "unmute" as a \b-word, so without these an inflected bare verb matched no
  // keyword and fell through to the subjective default (haywire cascade).
  "muted",
  "unmuted",
  "soloed",
  "unsoloed",
  "threshold",
  "ratio",
  "attack",
  "release",
  "knee",
  "compressor",
  "compression",
  "reverb",
  "decay",
  "room",
  "wet",
  "dry",
  "predelay",
  "distortion",
  "drive",
  "saturation",
  "eq",
  "frequency",
  "freq",
  "highcut",
  "lowcut",
  "lowshelf",
  "midgain",
  "band",
  "swing",
  "velocity",
  "pattern",
  "noise",
  // Hit-editing / note-entry vocabulary. Without these, concrete commands
  // ("put a kick on beat 2", "remove the snare hit") matched no keyword and
  // fell through to the subjective default → went to the backend, which can't
  // place hits. These route them functional, where addHit/removeHit/moveHit
  // live. Safe alongside descriptors ("make the kick punchier") because the
  // hasSubjective check in classifyCommand precedes the hasFunctional one.
  "kick",
  "snare",
  "hihat",
  "hat",
  "clap",
  "beat",
  "beats",
  "step",
  "steps",
  "hit",
  "hits",
  "clear",
  "reset",
  "bake",
  // Project I/O + quantize vocabulary. These live in buildApi and (now) the
  // STE prompt; without keywords here, "save my project" / "quantize the hats"
  // fell through to the subjective default → the cascade, which can't do them.
  "quantize",
  "quantized",
  "snap",
  "save",
  "export",
  "project",
  // Looper vocabulary (recordLoop/muteLoop/clearLoop in looper.js).
  "loop",
  "loops",
  "looper",
  "overdub",
];

const SUBJECTIVE_KEYWORDS = [
  "darker",
  "brighter",
  "warmer",
  "cooler",
  "colder",
  "punchier",
  "muddier",
  "muddy",
  "crispy",
  "crispier",
  "fatter",
  "thinner",
  "wider",
  "tighter",
  "looser",
  "airy",
  "boxy",
  "harsh",
  "smooth",
  "aggressive",
  "boomy",
  "tinny",
  "dull",
  "sparkly",
  "clean",
  "dirty",
  "wet",
  "dry",
  "heavier",
  "lighter",
  "fuller",
  "emptier",
  "thicker",
  "more presence",
  "less presence",
  "more body",
  "less body",
  "lo-fi",
  "lofi",
  "vintage",
  "modern",
  "analog",
  "digital",
  // v0.9: descriptors with Prolog rules that were missing from this list.
  // Without them, "make the snare spacious" routed functional because "snare"
  // is in FUNCTIONAL_KEYWORDS, so the cascade never fired. Adding here lets
  // the unambiguous-subjective short-circuit win and reach Tier 1.
  "spacious",
  "crunchy",
  "distorted",
  "noisy",
  "crackling",
  "cleaner",
  "shinier",
  "drier",
  "softer",
  "louder",
  "quieter",
  "more reverb",
  "higher pitch",
  "lower pitch",
];

// 'wet' and 'dry' appear in both lists. Treat them as functional when
// paired with a number ("set kick reverb wet to 25"), subjective otherwise
// ("make it wet"). The check below filters subjective matches by removing
// these ambiguous tokens, so the routing logic can disambiguate.
const AMBIGUOUS_KEYWORDS = ["wet", "dry"];

// ─────────────────────────────────────────────
// PRONOUN / COREFERENCE RESOLUTION
//
// "Make it dirtier" after "mute the snare" should apply to the snare, not
// default to whatever the cascade picks (kick in practice). Track the last
// channel the user explicitly named; before classifying/dispatching, if the
// current command has a bare pronoun ("it" / "that" / "them" / "the same")
// and no explicit channel, substitute "the <lastChannel>" so downstream
// (functional Gemini or subjective backend) sees an unambiguous target.
// Classic dialogue-state-tracking trick — the NLP-paper-grade demo point.
// ─────────────────────────────────────────────
let lastChannel = null;

function extractMentionedChannel(lower) {
  for (const ch of ["kick", "snare", "hihat", "clap"]) {
    if (new RegExp("\\b" + ch + "\\b").test(lower)) return ch;
  }
  // Common aliases that map onto hihat.
  if (/\bhi[-\s]?hats?\b|\bhats?\b/.test(lower)) return "hihat";
  return null;
}

// Matches a bare reference: "it", "that", "them", or "the same"/"the same one".
const PRONOUN_RE = /\b(it|that|them|the\s+same(\s+one)?)\b/i;

// A command that is JUST a toggle verb (optionally inflected): "mute",
// "unmuted", "solo", "unsoloed". Used to infer lastChannel when the command
// names neither a channel nor a pronoun.
const BARE_TOGGLE_RE = /^(un)?(mute|solo)(s|d|ed|ing)?$/i;

function resolvePronouns(cmd) {
  const lower = cmd.toLowerCase();
  const mentioned = extractMentionedChannel(lower);
  if (mentioned) {
    lastChannel = mentioned; // explicit channel → update context, no substitution
    return cmd;
  }
  if (lastChannel && PRONOUN_RE.test(lower)) {
    const resolved = cmd.replace(PRONOUN_RE, `the ${lastChannel}`);
    addLog("JARVIS", `(resolved "${cmd}" → "${resolved}")`, null);
    return resolved;
  }
  // Bare toggle verb alone ("mute" / "unmuted" / "solo") with no channel and no
  // pronoun → infer the last-named channel, so it routes functionally to that
  // channel instead of falling through to the subjective cascade (which would
  // otherwise run a haywire setVol/escalation).
  if (lastChannel && BARE_TOGGLE_RE.test(lower.trim())) {
    const resolved = `${cmd.trim()} the ${lastChannel}`;
    addLog("JARVIS", `(resolved "${cmd}" → "${resolved}")`, null);
    return resolved;
  }
  return cmd;
}

// Song-library commands ("use the drums from X", "pitch the synth up",
// "match the tempo") must route FUNCTIONAL â€” the functional/STE path runs
// direct against Gemini with the song catalog + library fns in its prompt.
// The subjective path goes to the Flask backend, which knows nothing about
// the library. Matches phrasing and any catalog song title/alias.
function isSongReference(lower) {
  if (/\b(drums?|synth|bass|vocals?|hats?|hi-?hats?|melody|lead|beat|loop|kit)\s+(from|of|out\s+of)\b/.test(lower)) return true;
  if (/\buse\s+the\s+(drums?|synth|bass|vocals?|beat|loop)\b/.test(lower)) return true;
  if (/\bpitch\s+(it|the|that|them|up|down)\b/.test(lower)) return true;
  if (typeof libraryCatalog === "function") {
    for (const s of libraryCatalog()) {
      const names = [s.title, ...(s.aliases || [])]
        .filter(Boolean)
        .map((x) => String(x).toLowerCase());
      if (names.some((n) => n.length > 2 && lower.includes(n))) return true;
    }
  }
  return false;
}

// Live performance FX gestures — the drop, filter sweep, echo/delay throw,
// bitcrush, tape-stop, sidechain pump. These are direct functional API calls
// (drop / filterSweep / setEcho / setLoFi / tapeStop / setPump) but match no
// entry in FUNCTIONAL_KEYWORDS, so without this they'd fall through to the
// subjective default and Gemini would never see them on the functional path.
// Patterns are kept specific so ordinary commands ("drop a kick on beat 2",
// "open the hi-hat") don't match.
// Clip-nudge phrases: "nudge the synth later", "move the bass earlier". Maps to
// nudgeClip(channel, deltaSec). Must route functional (nudgeClip lives there,
// not in the Prolog cascade). Narrow patterns so "move the kick to beat 2"
// (moveHit — already functional via hit-editing keywords) still routes correctly.
function isNudgeGesture(lower) {
  return /\b(nudge|shift|slide|push|pull)\s+(the\s+)?(\w+\s+){1,3}(earlier|later|forward|back(wards?)?|ahead)\b/.test(lower) ||
    /\b(nudge|shift)\s+(it|the\s+clip|the\s+loop|the\s+stem)\b/.test(lower);
}

function isFxGesture(lower) {
  if (/\bthe\s+drop\b|\bdo\s+a\s+drop\b|\bdrop\s+it\b|\bdrop\s+the\s+(beat|bass|track|mix)\b|\bbuild\s+(it\s+)?(up\s+)?(and|then|to\s+the|into\s+the)\s+drop\b/.test(lower)) return true;
  if (/\bfilter\s*sweep\b|\bsweep\s+the\s+filter\b|\bopen\s+(it|them|the\s+\w+)\s+up\b|\bopen\s+up\b|\bfilter\s+(it\s+|them\s+)?(up|down)\b|\bclose\s+the\s+filter\b/.test(lower)) return true;
  if (/\btape[\s-]?stop\b|\bstop\s+the\s+tape\b/.test(lower)) return true;
  if (/\bside[\s-]?chain\b|\bpump\s+it\b/.test(lower)) return true;
  if (/\b(add\s+(an?\s+)?)?echo\b|\bdelay\s+throw\b|\bthrow\s+(an?\s+)?(echo|delay)\b/.test(lower)) return true;
  if (/\bbit[\s-]?crush\b|\bcrush\s+it\b|\bmake\s+it\s+(8|eight)[\s-]?bit\b/.test(lower)) return true;
  return false;
}

function classifyCommand(cmd) {
  const lower = cmd.toLowerCase().trim();

  if (isSongReference(lower)) return "functional";

  // Live performance FX gestures (the drop, filter sweep, echo, bitcrush,
  // tape-stop, sidechain pump) are direct functional calls — route functional.
  if (isFxGesture(lower)) return "functional";

  // Clip-nudge gestures ("nudge the synth later") → functional.
  if (isNudgeGesture(lower)) return "functional";

  // Unloading a loaded loop/sample → functional (removeStem lives there). Matches
  // a remove/unload verb paired with a stem or channel word: "remove the synth",
  // "take off the bass", "unload the drums". ("clear" already routes functional;
  // "drop" is NOT a remove verb here — it triggers the build-and-drop FX above.)
  if (/\b(remove|unload|delete|get\s+rid\s+of|take\s+off)\b.*\b(everything|all|synths?|keys?|melody|lead|instrumental|drums?|bass|vocals?|voice|acapella|loops?|stems?|samples?|full\s+song|whole\s+song|whole\s+thing|full\s+mix|whole\s+mix|kick|snare|hi[-\s]?hats?|hats?|clap)\b/.test(lower))
    return "functional";

  // "make it (more like) an 808" / "make the kick bassy" → functional (make808
  // reshapes the kick synth; it's a frontend call, not a Prolog descriptor).
  if (/\b808s?\b/.test(lower) || /\bbass(y|ier)\b/.test(lower)) return "functional";

  const hasNumber = /\b\d+(\.\d+)?\b/.test(lower);
  const hasExplicitSet =
    /\b(set|change|adjust|turn|move|make it)\b.*\b(to|at|by)\b/.test(lower);

  const subjectiveMatches = SUBJECTIVE_KEYWORDS.filter((kw) =>
    lower.includes(kw)
  );
  const hasFunctional = FUNCTIONAL_KEYWORDS.some((kw) => {
    const re = new RegExp("\\b" + kw + "\\b", "i");
    return re.test(lower);
  });

  // Subjective triggers OTHER than 'wet'/'dry' â€” these are unambiguous
  // descriptor signals (punchier, darker, warmer, etc.).
  const hasUnambiguousSubjective = subjectiveMatches.some(
    (kw) => !AMBIGUOUS_KEYWORDS.includes(kw)
  );
  const hasSubjective = subjectiveMatches.length > 0;

  // Fast-path decisions. The `!hasUnambiguousSubjective` checks ignore
  // wet/dry-only triggers so "set kick reverb wet to 25" routes functional
  // instead of incorrectly burning an LLM round trip on the subjective path.
  if (hasNumber && hasFunctional && !hasUnambiguousSubjective)
    return "functional";
  if (hasUnambiguousSubjective && !hasNumber && !hasFunctional)
    return "subjective";
  if (hasExplicitSet && hasFunctional && !hasUnambiguousSubjective)
    return "functional";

  // Mixed / ambiguous â†’ subjective (it now emits pluginSetParam too)
  if (hasSubjective) return "subjective";
  if (hasFunctional) return "functional";

  return "subjective";
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// PROMPTS
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const STE_SYSTEM_PROMPT = `You are Jarvis, an AI music production assistant.
You control a drum machine through SIMULATED PLUGINS via a JavaScript API.
Available channels: kick, snare, hihat, clap.

PLUGIN API (use this for ALL effect/parameter changes):
  pluginSetParam(channel, pluginType, paramName, value)
  pluginGetParams(channel, pluginType)

Available plugin types per channel (use these strings for pluginType):
  "reverb"     â€” a ValhallaRoom-style studio reverb
  "compressor" â€” a FabFilter Pro-C-style dynamics compressor
  "saturation" â€” a Decapitator-style analog saturation unit
  "eq"         â€” an Ableton EQ Eight-style 8-band parametric EQ

Utility functions (non-plugin):
  setBpm(bpm)            // 40-300
  setVol(channel, vol)   // 0-100
  toggleMute(channel)
  solo(channel)
  make808(on)           // on=true: turn the kick into a deep, long 808-style sub boom; on=false: restore the normal punchy kick. "make it more like an 808" / "make the kick bassy" => make808(true); "normal kick" / "undo the 808" => make808(false).
  bakePatternToTimeline()// write the 16-step Sequencer pattern onto the main timeline as hits (repeated across the 8-bar loop), so the sequenced beat plays with ▶. "bake the pattern" / "bring the pattern into the timeline/playlist" / "put the pattern on the timeline" => bakePatternToTimeline().

HIT EDITING (place/remove notes on the timeline):
  addHit(channel, t, v?)        // place a hit at time t (seconds), optional velocity v (0..1, default 1)
  removeHit(channel, t)         // remove the hit closest to t
  moveHit(channel, fromT, toT)  // relocate the hit closest to fromT to toT
  setHitVelocity(channel, t, v) // set velocity (0..1) of the hit closest to t
  // Time is in musical seconds at reference BPM 120: 1 beat = 0.5s.
  // Beat 1 = 0s, beat 2 = 0.5s, beat 3 = 1.0s, beat 4 = 1.5s. The loop is 8 bars = 32 beats = 16s.
  // "put a kick on beats 1-4" => addHit('kick',0) addHit('kick',0.5) addHit('kick',1.0) addHit('kick',1.5)

MASTER BUS (effects on the whole kit sum — no channel argument):
  setMasterCompressor({ threshold, ratio, attack, release, knee }) // glue/tighten the mix; threshold in dB (negative)
  setMasterLimiter({ threshold })                                  // brickwall ceiling to prevent clipping; threshold in dB
  // "compress the master" / "glue the mix" / "tighten it" => setMasterCompressor(...).  "add a limiter" => setMasterLimiter(...).

HIT QUANTIZE (snap recorded hits to the grid):
  quantizeHits(channel, gridDiv, amount)  // snap one channel's hits to the nearest 1/gridDiv
  quantizeAllHits(gridDiv, amount)        // same, all channels at once
  // gridDiv is 4, 8, 16, or 32 (default 16). amount 0..1 (default 1 = full snap).
  // "quantize the hats" => quantizeHits('hihat', 16, 1).  "tighten the timing" / "snap everything to the grid" => quantizeAllHits(16, 1).

PROJECT I/O:
  exportLoopWav()  // render the loop offline and download it as a .wav. "export the loop" / "download this as a wav" => exportLoopWav()
  saveProject()    // serialize the project and download a .json. "save my project" / "save this" => saveProject()
  loadProject()    // open a file picker to load a saved .json project. "load a project" / "open my project" => loadProject()

LIVE PERFORMANCE FX (transient "wow" moves — call these DIRECTLY, do NOT use pluginSetParam):
  nudgeClip(channel, deltaSec)    // shift a loaded clip's timing earlier (negative) or later (positive). deltaSec at ref-120: 0.5 = one beat, 0.125 = one 16th. "nudge the synth later" => nudgeClip('snare', 0.125).  "move the bass clip back a beat" => nudgeClip('kick', -0.5).
  drop(anchorChannel?)            // build-and-drop: strip the mix to the anchor lane (default 'kick'), then slam every lane back in on the next downbeat. "do a drop" / "drop it" / "drop the beat" => drop().  "drop but keep the snare" => drop('snare').
  filterSweep(channel?, targetHz, durationSec?) // sweep a channel's (or 'all') lowpass filter. "open it up" => filterSweep('all', 20000, 2).  "filter it down" / "close the filter" => filterSweep('all', 400, 2).
  setEcho(channel, on)            // tempo-synced echo / delay throw on a channel. "add an echo on the snare" => setEcho('snare', true).  "kill the echo on the snare" => setEcho('snare', false).
  setLoFi(channel, bits)          // bitcrush a channel (bits 1-16; lower = grittier; 0 = off). "bitcrush the clap" / "make the clap 8-bit" => setLoFi('clap', 6).  "take the lo-fi off the clap" => setLoFi('clap', 0).
  tapeStop(durationSec?)          // tape-stop the whole groove, then recover. "tape stop" / "stop the tape" => tapeStop().
  setPump(on, depth?)             // sidechain pump on the master bus (depth 0-1). "sidechain pump" / "pump it" => setPump(true, 0.6).  "stop the pump" => setPump(false).

MIC LOOP TRACKS (4 free-running looper lanes below the drum rows — they record the USER'S MICROPHONE press-to-press and loop the take at exactly its recorded length; audio-in only, the playing mix is never captured; fully independent of the beat/transport):
  recordLoop(n)          // start recording on loop track n (1-4) IMMEDIATELY. "record a loop" / "loop my voice on track 2" => recordLoop(2). Calling it again on the recording track closes the loop.
  stopLoopRecording()    // close the current take — it starts looping right away at the recorded length. "stop the loop recording" / "close the loop" => stopLoopRecording()
  muteLoop(n, on)        // silence loop track n but keep it running in place. "mute loop 1" => muteLoop(1, true).  "bring loop 1 back in" => muteLoop(1, false)
  clearLoop(n)           // erase loop track n. "clear loop 3" / "delete that loop" => clearLoop(3)

IMPORTANT: You do NOT know the exact parameter names for each plugin a priori.
You must GUESS reasonable parameter names based on real-world knowledge of the named plugins
(ValhallaRoom, FabFilter Pro-C, Decapitator, Ableton EQ Eight).
If a call fails, the error message will list the available parameters â€” use that to correct.

RULES:
- Respond ONLY with valid JavaScript API calls, one per line.
- No explanation, no markdown, no backticks, no comments in your response.
- Do NOT use setReverb, setCompressor, setDistortion, setEQ â€” use pluginSetParam.
- If you cannot understand the command, respond with: log('I did not understand that command')`;

const JARVIS_SYSTEM_PROMPT = `You are Jarvis, an AI music production assistant.
You control a drum machine via a JavaScript API. Channels: kick, snare, hihat, clap.

PRIMARY API â€” use pluginSetParam for ALL effect changes:
  pluginSetParam(channel, pluginType, paramName, value)

Plugin types and the real plugins they simulate (parameter names follow each plugin's conventions):
  "reverb"     â†’ ValhallaRoom         (params like Mix, DecayTime, Size, PreDelay, HiCut, Dampening)
  "compressor" â†’ FabFilter Pro-C      (params like Threshold, Ratio, Attack, Release, Knee, Style)
  "saturation" â†’ Decapitator          (params like Drive, Style, Tone, LowCut, HighCut, Punish, Mix)
  "eq"         â†’ Ableton EQ Eight     (params like Band{1-8}_Frequency, Band{N}_Gain, Band{N}_Q, Band{N}_Type, Band{N}_On)

UTILITY API (non-plugin):
  setBpm(bpm)                // 40-300
  setVol(channel, vol)       // 0-100
  toggleMute(channel)
  solo(channel)
  setVelocity(channel, v)    // 0-1
  setSwing(channel, a)       // 0-1
  setPattern(channel, [16 zeros/ones])
  adjustVol(channel, delta)  // use 'all' as channel to affect everything
  clearAll()

HIT EDITING (v0.8.9 / v0.8.12):
  addHit(channel, t, v?)       // place a hit at time t with optional velocity v (0..1, default 1)
  removeHit(channel, t)        // remove the hit closest to t (within 10ms)
  moveHit(channel, fromT, toT) // relocate the hit closest to fromT, place it at toT
  setHitVelocity(channel, t, v) // set velocity (0..1) of the hit closest to t
  // At reference BPM 120, 1 beat = 0.5s. Beat 1 of bar 1 = 0s, beat 3 = 1.0s, etc.
  // The loop is 16 musical-seconds-at-120 = 32 beats = 8 bars of 4/4.
  // hitLog entries are now {t, v} objects â€” v=1 is full strike, v=0.5 is half-strength.

MASTER BUS (v0.8.15):
  setMasterCompressor({ threshold, ratio, attack, release, knee }) // glue comp on the kit sum
  setMasterLimiter({ threshold })                                  // brickwall ceiling in dB
  // Both default to gentle settings. Use master comp for "tighten/glue the mix",
  // limiter to prevent peaks/clipping. Threshold is in dB (negative).

PROJECT I/O (v0.8.13 / v0.8.14 / v0.8.16):
  exportLoopWav()  // render the loop offline â†’ download .wav (samples included as of v0.8.16)
  saveProject()    // serialize project â†’ download .json
  loadProject()    // open file picker, load a .json project

HIT QUANTIZE (v0.8.10):
  quantizeHits(channel, gridDiv, amount)    // snap one channel's hits to nearest 1/gridDiv
  quantizeAllHits(gridDiv, amount)          // same, all channels at once
  // gridDiv âˆˆ {4, 8, 16, 32} (default 16). amount âˆˆ 0..1 (default 1 = full snap, 0.5 = halfway).

TRANSLATING SUBJECTIVE DESCRIPTORS:
  Translate each descriptor into 1-4 pluginSetParam calls that achieve the sound.
  Examples of the *mapping style* (NOT the exact parameter names â€” guess from the plugin conventions above):
    "darker"   â†’ lower an EQ high band's gain AND/OR lower the HiCut of the saturation
    "warmer"   â†’ add moderate saturation Drive, slight low-shelf boost
    "punchier" â†’ faster compressor Attack, higher Ratio
    "wetter"   â†’ raise reverb Mix
    "lo-fi"    â†’ add saturation, roll off high EQ, add a touch of reverb
  Apply to ALL channels if no channel specified. Prefer small, musical values.

RULES:
- Output ONLY valid JavaScript API calls, one per line.
- No markdown, no backticks, no commentary.
- If the command is ambiguous, respond: log('I did not understand that command')`;

// Built fresh per request (the catalog loads async after these consts exist).
// Appended to the system prompt so Gemini can resolve a spoken song name to
// its exact id and emit the right library call.
function librarySection() {
  let s = `

SONG LIBRARY â€” compose from real songs:
  useDrumsFrom(songId)               // load a song's full drum loop onto the kit; press play to hear it. ONLY for songs whose stems list includes 'drums'.
  loadSongStem(songId, stem, channel)// load ONE stem as a synced LOOP onto a pad (like useDrumsFrom, for non-drum parts). stem: 'other'(=synth/keys/melody/lead) | 'bass' | 'vocals' | 'drums' | 'full'(=the whole mixed song, all components together). channel is OPTIONAL - omit it and a free non-kick pad is auto-picked so the layer sits on top of the drums.
  //   STEM AVAILABILITY: each song's stems:[...] below lists the ONLY stem files that exist for it (most songs ship just one). NEVER request a stem that is not in that song's list - pick the closest listed stem, or tell the user which stems that song actually has.
  //   "use the synth/melody from <song>" -> loadSongStem('<id>', 'other')   (synth lives in the 'other' stem)
  //   "play the full song from <song>" / "use the whole <song>" -> loadSongStem('<id>', 'full')
  //   "add the bass from <song>"         -> loadSongStem('<id>', 'bass')
  //   Only layer parts from DIFFERENT songs when they share a BPM (no time-stretch); each song's bpm is listed below.
  matchTempo()                       // set BPM to the most-recently-referenced song's tempo
  setPitchShift(channel, semitones)  // pitch a loaded clip by N semitones, RELATIVE to current (varispeed)
  removeStem(target)                 // UNLOAD a loaded song loop/sample from its pad (inverse of useDrumsFrom/loadSongStem). NOT for turning off effects. target = a stem ('drums'/'synth'/'bass'/'vocals'/'full'), a channel ('kick'/'snare'/'hihat'/'clap'), or 'all'.
  //   "remove the synth" / "take off the synth" -> removeStem('synth')
  //   "remove the drums"                         -> removeStem('drums')
  //   "remove everything" / "clear all the loops"-> removeStem('all')
  // Resolve the user's spoken song name to the exact songId below BEFORE calling.
  // "use the drums from <song>" â†’ useDrumsFrom('<id>')
  // "pitch it up a bit" â†’ setPitchShift('<channel>', 2)   (negative to pitch down)`;
  if (typeof libraryCatalog === "function" && libraryCatalog().length) {
    const list = libraryCatalog()
      .map(
        (x) =>
          `  - id:"${x.id}" title:"${x.title}" artist:"${x.artist}" aliases:[${(x.aliases || [])
            .map((a) => `"${a}"`)
            .join(",")}] bpm:${x.bpm}${
            Array.isArray(x.stems)
              ? ` stems:[${x.stems.map((t) => `"${t}"`).join(",")}]`
              : "" /* no manifest (old index.json) — advertise nothing rather than lie */
          }`
      )
      .join("\n");
    s += `\n\nAVAILABLE SONGS (call with the id):\n${list}`;
  } else {
    s += `\n\n(No songs are currently loaded in the library.)`;
  }
  return s;
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// STE PATH (functional commands â†’ plugin API with retry + memory)
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const STE_MAX_RETRIES = 3;
let lastSteTrace = null;

// Functional path runs against Gemini directly in the browser, so â€” unlike the
// backend cascade, which classifies server-side â€” it must classify its own
// failures here. The returned strings MUST match keys in TIER_ERROR_LABEL
// (ui.js) so renderTierError draws the same red box on both paths.
// Two entry points mirror the two real failure sites in processFunctionalCmd:
//   classifyGeminiHttpError â€” fetch resolved but the body carries data.error
//   classifyGeminiThrow     â€” fetch rejected (network failure or our abort)
function classifyGeminiHttpError(errObj) {
  const code = errObj && errObj.code;
  if (code === 429) return "rate_limit"; // free-tier key is per-minute limited
  if (code === 503) return "unavailable";
  return "api"; // 400/401/403/500/â€¦ â€” bad key, bad request, server error
}
function classifyGeminiThrow(err) {
  if (err && err.name === "AbortError") return "timeout";
  return "network"; // offline / DNS / CORS / parse failure
}

// Per-request timeout for the direct-Gemini fetch (ms). The functional fetch
// previously had none and would hang indefinitely on a stalled connection;
// an AbortController turns that into a classifiable `timeout`.
const GEMINI_FETCH_TIMEOUT = 30000;

// Per-request timeout for the subjective backend fetch (ms). The Flask cascade
// (Prolog Tier-1→2→3, with a possible Gemini Tier-3 call) can be slower than
// direct Gemini, so it gets the same generous ceiling. Without this, a stalled
// backend leaves the command hanging forever — there was no abort on this path.
const BACKEND_FETCH_TIMEOUT = 30000;

// Demo seam for the functional path â€” the in-browser analogue of server.py's
// DEMO_ERROR_TRIGGERS. Each trigger injects a REALISTIC failure at the network
// boundary (a Gemini-shaped error body, or a thrown error) and lets the real
// detection + classifier run forward, so the demo exercises the same branch a
// live error would. The wire itself is skipped â†’ no quota burned.
// `quota` is intentionally absent: real classification collapses 429â†’rate_limit,
// so the quota label is demoed on the cascade path (server.py) where it's genuine.
const DEMO_FN_ERROR_TRIGGERS = {
  "demo fn rate": {
    body: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Resource has been exhausted (e.g. check quota)." },
  },
  "demo fn unavailable": {
    body: { code: 503, status: "UNAVAILABLE", message: "The model is overloaded. Please try again later." },
  },
  "demo fn api": {
    body: { code: 400, status: "INVALID_ARGUMENT", message: "API key not valid. Please pass a valid API key." },
  },
  "demo fn timeout": { throwName: "AbortError", throwMsg: "The operation was aborted." },
  "demo fn net": { throwName: "TypeError", throwMsg: "Failed to fetch" },
};
function demoFnTrigger(cmd) {
  return DEMO_FN_ERROR_TRIGGERS[cmd.toLowerCase().trim()] || null;
}

async function processFunctionalCmd(cmd) {
  const url = geminiUrl();
  if (!url) {
    if (!ensureApiKey()) {
      addLog("JARVIS", "No API key set. Click ðŸ”‘ KEY in the topbar.", null);
      return;
    }
  }

  const state = getProjectState();
  const memContext = pluginMemory.asPromptContext();

  const initialUser =
    cmd +
    `\n\nCURRENT STATE (volumes/mutes only):\n${JSON.stringify({
      bpm: state.bpm,
      channels: Object.fromEntries(
        TRACKS.map((t) => [
          t,
          { volume: state.channels[t].volume, mute: state.channels[t].mute },
        ])
      ),
    })}` +
    memContext;

  let history = [{ role: "user", content: initialUser }];

  const trace = {
    cmd,
    attempts: [],
    startedAt: Date.now(),
    path: "functional",
  };
  lastSteTrace = trace;

  for (let attempt = 0; attempt <= STE_MAX_RETRIES; attempt++) {
    const attemptRec = {
      n: attempt + 1,
      code: null,
      error: null,
      error_kind: null, // set only for true API/transport failures (see below)
      discovered: null,
      ok: false,
    };
    trace.attempts.push(attemptRec);

    try {
      const demo = demoFnTrigger(cmd);
      let data;
      if (demo) {
        // Inject a realistic failure at the network boundary and skip the wire,
        // so the real detection + classifier below run exactly as for a live
        // error (no quota burned). A throw-trigger exercises the catch path.
        if (demo.throwName) {
          const e = new Error(demo.throwMsg);
          e.name = demo.throwName;
          throw e;
        }
        data = { error: demo.body };
      } else {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), GEMINI_FETCH_TIMEOUT);
        try {
          const response = await fetch(geminiUrl(), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              system_instruction: { parts: [{ text: STE_SYSTEM_PROMPT + librarySection() }] },
              contents: history.map((m) => ({
                role: m.role === "model" ? "model" : "user",
                parts: [{ text: m.content }],
              })),
              generationConfig: { maxOutputTokens: 500, temperature: 0.1 },
            }),
            signal: controller.signal,
          });
          data = await response.json();
        } finally {
          clearTimeout(timer);
        }
      }
      if (data.error) {
        addLog("JARVIS", `API error: ${data.error.message}`, null);
        attemptRec.error_kind = classifyGeminiHttpError(data.error);
        attemptRec.error = data.error.message;
        renderSteTrace();
        return;
      }

      const rawCode = data.candidates[0].content.parts[0].text.trim();
      const code = rawCode
        .replace(/^```[a-z]*\n?/i, "")
        .replace(/\n?```$/i, "")
        .trim();
      attemptRec.code = code;

      emitCode(`// â”€â”€ STE attempt ${attempt + 1}: "${cmd}" â”€â”€\n${code}`);

      const result = executeCode(code);

      if (result.ok) {
        attemptRec.ok = true;
        const label = attempt > 0 ? ` (after ${attempt + 1} attempts)` : "";
        addLog(
          "JARVIS",
          `âœ“ Functional command executed${label}`,
          code.split("\n")[0]
        );
        renderSteTrace();
        return;
      }

      attemptRec.error = result.error;
      const harvested = pluginMemory.harvestSchemaFromError(result.error);
      if (harvested) attemptRec.discovered = harvested;
      const badParamMatch = result.error.match(/Unknown parameter '([^']+)'/);
      if (badParamMatch) {
        // In verbose mode, harvested.plugin gives us the plugin name.
        // In sparse mode there's no schema list, but the error still has the
        // [PluginName] prefix, so failure tracking still works.
        const pluginName =
          harvested?.plugin ||
          pluginMemory.extractPluginFromError(result.error);
        if (pluginName) {
          pluginMemory.recordFailure(
            pluginName,
            badParamMatch[1],
            "not a valid parameter"
          );
        }
      }

      if (attempt < STE_MAX_RETRIES) {
        addLog(
          "JARVIS",
          `Attempt ${attempt + 1} failed â€” retrying...`,
          result.error
        );
        history.push({ role: "model", content: code });
        const freshMem = pluginMemory.asPromptContext();
        history.push({
          role: "user",
          content: `That code failed with error: ${result.error}\n\nThe error reveals the correct parameter names. Use them exactly.${freshMem}\nTry again.`,
        });
      } else {
        addLog(
          "JARVIS",
          `Failed after ${STE_MAX_RETRIES + 1} attempts.`,
          result.error
        );
      }
    } catch (err) {
      attemptRec.error_kind = classifyGeminiThrow(err);
      attemptRec.error = err.message;
      addLog("JARVIS", `Request failed: ${err.message}`, null);
      renderSteTrace();
      return;
    }
  }
  renderSteTrace();
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// SUBJECTIVE PATH â€” now also goes through pluginSetParam
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
async function processSubjectiveCmd(cmd) {
  if (USE_LOCAL_BACKEND) return processSubjectiveCmdBackend(cmd);

  const url = geminiUrl();
  if (!url) {
    if (!ensureApiKey()) {
      addLog("JARVIS", "No API key set. Click ðŸ”‘ KEY in the topbar.", null);
      return;
    }
  }

  const state = getProjectState();
  const memContext = pluginMemory.asPromptContext();

  let history = [
    {
      role: "user",
      content:
        cmd +
        `\n\nCURRENT PROJECT STATE:\n${JSON.stringify(state, null, 2)}` +
        memContext,
    },
  ];

  const trace = {
    cmd,
    attempts: [],
    startedAt: Date.now(),
    path: "subjective",
  };
  lastSteTrace = trace;

  for (let attempt = 0; attempt <= STE_MAX_RETRIES; attempt++) {
    const attemptRec = {
      n: attempt + 1,
      code: null,
      error: null,
      discovered: null,
      ok: false,
    };
    trace.attempts.push(attemptRec);

    try {
      // Same per-request abort as the functional path — without it, a stalled
      // connection on this (dormant, USE_LOCAL_BACKEND=false) path hangs forever.
      let data;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), GEMINI_FETCH_TIMEOUT);
      try {
        const response = await fetch(geminiUrl(), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            system_instruction: { parts: [{ text: JARVIS_SYSTEM_PROMPT + librarySection() }] },
            contents: history.map((m) => ({
              role: m.role === "model" ? "model" : "user",
              parts: [{ text: m.content }],
            })),
            generationConfig: { maxOutputTokens: 1000, temperature: 0.2 },
          }),
          signal: controller.signal,
        });
        data = await response.json();
      } finally {
        clearTimeout(timer);
      }
      document.getElementById("jarvis-thinking")?.remove();

      if (data.error) {
        addLog("JARVIS", `API error: ${data.error.message}`, null);
        attemptRec.error = "API: " + data.error.message;
        renderSteTrace();
        return;
      }

      const rawCode = data.candidates[0].content.parts[0].text.trim();
      const code = rawCode
        .replace(/^```[a-z]*\n?/i, "")
        .replace(/\n?```$/i, "")
        .trim();
      attemptRec.code = code;

      emitCode(`// â”€â”€ "${cmd}" (attempt ${attempt + 1}) â”€â”€\n${code}`);

      const result = executeCode(code);

      if (result.ok) {
        attemptRec.ok = true;
        const preview =
          code.split("\n")[0] +
          (code.split("\n").length > 1
            ? ` (+${code.split("\n").length - 1} more)`
            : "");
        const label = attempt > 0 ? ` (after ${attempt + 1} attempts)` : "";
        addLog("JARVIS", `Executing${label}`, preview);
        renderSteTrace();
        return;
      }

      attemptRec.error = result.error;
      const harvested = pluginMemory.harvestSchemaFromError(result.error);
      if (harvested) attemptRec.discovered = harvested;
      const badParamMatch = result.error.match(/Unknown parameter '([^']+)'/);
      if (badParamMatch) {
        const pluginName =
          harvested?.plugin ||
          pluginMemory.extractPluginFromError(result.error);
        if (pluginName) {
          pluginMemory.recordFailure(
            pluginName,
            badParamMatch[1],
            "not a valid parameter"
          );
        }
      }

      if (attempt < STE_MAX_RETRIES) {
        addLog(
          "JARVIS",
          `Attempt ${attempt + 1} failed â€” retrying...`,
          result.error
        );
        history.push({ role: "model", content: code });
        const freshMem = pluginMemory.asPromptContext();
        history.push({
          role: "user",
          content: `That code failed with: ${result.error}\n\nUse the exact parameter names from the error.${freshMem}\nTry again.`,
        });
      } else {
        addLog(
          "JARVIS",
          `Execution failed after ${STE_MAX_RETRIES + 1} attempts.`,
          null
        );
      }
    } catch (err) {
      document.getElementById("jarvis-thinking")?.remove();
      attemptRec.error = "Request: " + err.message;
      addLog("JARVIS", `Request failed: ${err.message}`, null);
      renderSteTrace();
      return;
    }
  }
  renderSteTrace();
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// SUBJECTIVE PATH â€” backend route (USE_LOCAL_BACKEND = true)
// POSTs to LOGIC_LM_URL; backend runs Tier1â†’Tier2â†’Tier3 internally.
// On JS execution failure, retries with execution_error so backend can
// issue a corrected Tier-3 response.
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
async function processSubjectiveCmdBackend(cmd) {
  const state = getProjectState();
  const trace = {
    cmd,
    attempts: [],
    startedAt: Date.now(),
    path: "subjective-backend",
  };
  lastSteTrace = trace;

  let previousCalls = null;
  let executionError = null;

  for (let attempt = 0; attempt < STE_MAX_RETRIES; attempt++) {
    const attemptRec = { n: attempt + 1, code: null, error: null, ok: false };
    trace.attempts.push(attemptRec);

    try {
      const body = { text: cmd, state, attempt };
      if (executionError) {
        body.execution_error = executionError;
        body.previous_calls = previousCalls;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), BACKEND_FETCH_TIMEOUT);
      let data;
      try {
        const resp = await fetch(LOGIC_LM_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        data = await resp.json();
      } finally {
        clearTimeout(timer);
      }
      document.getElementById("jarvis-thinking")?.remove();

      // Per-attempt tier cascade (Tier 1â†’2â†’3 decision tree) for the trace panel
      attemptRec.tierTrace = data.trace || null;

      if (data.status === "failed") {
        attemptRec.error = data.message || "no calls generated";
        addLog(
          "JARVIS",
          `Backend: ${data.message || "no calls generated"}`,
          null
        );
        renderSteTrace();
        return;
      }

      const calls = data.calls || [];
      const code = calls.join("\n");
      attemptRec.code = code;

      const tierLabel = data.tier ? ` [tier ${data.tier}]` : "";
      emitCode(
        `// â”€â”€ "${cmd}"${tierLabel} (attempt ${attempt + 1}) â”€â”€\n${code}`
      );

      const result = executeCode(code);

      if (result.ok) {
        attemptRec.ok = true;
        const preview =
          calls[0] + (calls.length > 1 ? ` (+${calls.length - 1} more)` : "");
        addLog("JARVIS", `Executing${tierLabel}`, preview);
        renderSteTrace();
        return;
      }

      attemptRec.error = result.error;
      executionError = result.error;
      previousCalls = calls;

      if (attempt < STE_MAX_RETRIES - 1) {
        addLog(
          "JARVIS",
          `Attempt ${attempt + 1} failed â€” retrying with backend...`,
          result.error
        );
      } else {
        addLog(
          "JARVIS",
          `Execution failed after ${STE_MAX_RETRIES} attempts.`,
          null
        );
      }
    } catch (err) {
      document.getElementById("jarvis-thinking")?.remove();
      const msg =
        err.name === "AbortError"
          ? `backend timed out after ${BACKEND_FETCH_TIMEOUT / 1000}s`
          : err.message;
      attemptRec.error = "Request: " + msg;
      addLog("JARVIS", `Backend request failed: ${msg}`, null);
      renderSteTrace();
      return;
    }
  }
  renderSteTrace();
}
