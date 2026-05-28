#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────────────────
// generate_trajectories.js — offline STE exploration phase.
//
// Implements Wang et al. (2024) STE exploration:
//   1. Imagination  — LLM generates synthetic commands from API docs (/imagine)
//   2. Exploration  — ReAct loops (Thought→Action→Observation) per command
//                     chain length 6-10 steps (/functional-react, max_retries=8)
//   3. Reflection   — LLM reflects on each trajectory (/reflect)
//   4. Long-term memory — accumulated across all sessions; injected into each call
//   5. Short-term memory — within-session trace; prefixed to next command context
//
// Output:
//   jarvis eval/data/trajectories.json      — all episodes (success + failure)
//   jarvis eval/data/long_term_memory.json  — final accumulated long-term memory
//
// Usage:
//   cd "jarvis eval"
//   node generate_trajectories.js [--rate-limit-ms 600] [--backend http://localhost:5000]
//
// Prerequisites:
//   Backend running: cd backend && python api/ste_react.py
// ─────────────────────────────────────────────────────────────────────────────

const fs = require("fs");
const path = require("path");
const { buildContext } = require("./eval-loader");

// ─── Config ───────────────────────────────────────────────────────────────────

const BACKEND = process.argv.includes("--backend")
  ? process.argv[process.argv.indexOf("--backend") + 1]
  : "http://localhost:5000";

const RATE_LIMIT_MS = process.argv.includes("--rate-limit-ms")
  ? parseInt(process.argv[process.argv.indexOf("--rate-limit-ms") + 1])
  : 600;

const SESSIONS = 15;
const CMDS_PER_SESSION = 4;
const MAX_REACT_STEPS = 8; // 6-10 per paper; 8 balances yield vs API cost

const _outArg = process.argv.includes("--out")
  ? process.argv[process.argv.indexOf("--out") + 1]
  : null;
const DATA_DIR = _outArg
  ? path.dirname(_outArg)
  : path.join(__dirname, "results", "exploration");
const TRAJ_OUT = _outArg || path.join(DATA_DIR, "trajectories.json");
const LTMEM_OUT = path.join(DATA_DIR, "long_term_memory.json");

// Plugin focus per session — clusters so short-term memory accumulates signal
const SESSION_PLUGINS = [
  "reverb",
  "reverb",
  "reverb",
  "reverb", // sessions 1-4
  "compressor",
  "compressor",
  "compressor",
  "compressor", // sessions 5-8
  "saturation",
  "saturation",
  "saturation", // sessions 9-11
  "eq",
  "eq",
  "eq", // sessions 12-14
  null, // session 15: mixed
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function post(endpoint, body) {
  const r = await fetch(BACKEND + endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status} on ${endpoint}`);
  return r.json();
}

// ─── Long-term memory ────────────────────────────────────────────────────────

function initLTM() {
  return {
    plugins: {
      reverb: { confirmed: [], rejected: [], patterns: [] },
      compressor: { confirmed: [], rejected: [], patterns: [] },
      saturation: { confirmed: [], rejected: [], patterns: [] },
      eq: { confirmed: [], rejected: [], patterns: [] },
    },
  };
}

function updateLTM(ltm, reflection) {
  if (!reflection?.plugin || !ltm.plugins[reflection.plugin]) return;
  const p = ltm.plugins[reflection.plugin];
  for (const x of reflection.confirmed_params || [])
    if (!p.confirmed.includes(x)) p.confirmed.push(x);
  for (const x of reflection.rejected_params || [])
    if (!p.rejected.includes(x)) p.rejected.push(x);
  for (const x of reflection.patterns || [])
    if (!p.patterns.includes(x)) p.patterns.push(x);
}

// Convert long-term memory into the plugin_memory shape /functional-react expects
function ltmToPluginMemory(ltm) {
  const pm = {};
  for (const [plugin, m] of Object.entries(ltm.plugins)) {
    if (!m.confirmed.length && !m.rejected.length) continue;
    pm[plugin] = {
      known: Object.fromEntries(m.confirmed.map((p) => [p, true])),
      failed: Object.fromEntries(m.rejected.map((p) => [p, true])),
      schemaHint: m.confirmed,
    };
  }
  return pm;
}

// ─── Imagination ──────────────────────────────────────────────────────────────

async function imagine(n, pluginFocus) {
  const data = await post("/imagine", { n, plugin_focus: pluginFocus });
  if (data.status !== "ok")
    throw new Error("Imagination failed: " + data.message);
  return data.commands.slice(0, n);
}

// ─── ReAct exploration loop ───────────────────────────────────────────────────
// Runs up to MAX_REACT_STEPS Thought→Action→Observation cycles.
// Returns { ok, calls, attempts, trace }.

async function runReActExploration(cmd, handles, ltm, shortTermSummary) {
  let attempt = 0,
    lastCode = "";
  const priorTrace = [];

  // Prefix the command with a short-term summary of recent session activity
  const contextualCmd = shortTermSummary
    ? `[Session so far: ${shortTermSummary}]\n${cmd}`
    : cmd;

  while (attempt < MAX_REACT_STEPS) {
    const body = {
      text: contextualCmd,
      state: {},
      attempt,
      prior_trace: priorTrace,
      plugin_memory: ltmToPluginMemory(ltm),
      max_retries: MAX_REACT_STEPS,
    };

    let data;
    try {
      data = await post("/functional-react", body);
    } catch (err) {
      priorTrace.push({
        thought: "",
        calls: [],
        observation: "network error: " + err.message,
      });
      break;
    }

    if (data.status !== "ok" || !data.calls?.length) {
      priorTrace.push({
        thought: data.thought || "",
        calls: [],
        observation: data.message || "backend failed",
      });
      break;
    }

    lastCode = data.calls.join("\n");
    const execResult = handles.executeCode(lastCode);
    const observation = execResult.ok
      ? "Success"
      : execResult.error || "execution failed";

    priorTrace.push({
      thought: data.thought || "",
      calls: data.calls,
      observation,
    });

    if (execResult.ok)
      return {
        ok: true,
        calls: data.calls,
        attempts: attempt + 1,
        trace: priorTrace,
      };

    attempt++;
    await sleep(RATE_LIMIT_MS);
  }

  return {
    ok: false,
    calls: lastCode ? lastCode.split("\n") : [],
    attempts: attempt,
    trace: priorTrace,
  };
}

// ─── Self-reflection ──────────────────────────────────────────────────────────

async function reflect(cmd, trace, success) {
  // Convert priorTrace shape to what /reflect expects
  const reflectTrace = trace.map((step) => ({
    thought: step.thought,
    action: (step.calls || []).join("; "),
    observation: step.observation,
  }));
  const data = await post("/reflect", {
    command: cmd,
    trace: reflectTrace,
    success,
  });
  return data.status === "ok" ? data.reflection : null;
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  // Health check — requires ste_react.py to be running
  try {
    const r = await fetch(BACKEND + "/health");
    if (!r.ok) throw new Error();
  } catch {
    console.error(`Backend not reachable at ${BACKEND}`);
    console.error("Start it: cd backend && python api/ste_react.py");
    process.exit(1);
  }

  // Verify /imagine and /reflect exist
  try {
    await post("/imagine", { n: 1, plugin_focus: "reverb" });
  } catch {
    console.error(
      "ERROR: /imagine not found. Make sure you started ste_react.py, not server.py."
    );
    process.exit(1);
  }

  const handles = buildContext({
    srcDir: path.join(__dirname, "..", "frontend"),
    discoveryMode: "verbose",
    memoryEnabled: false, // long-term memory managed manually below
  });

  const ltm = initLTM();
  const trajectories = [];

  // ── Phase 1: Imagination ──────────────────────────────────────────────────
  console.log("╔════════════════════════════════════════════════════════════╗");
  console.log("║  IMAGINATION PHASE                                         ║");
  console.log("╚════════════════════════════════════════════════════════════╝");

  const sessionCommands = [];
  for (let s = 0; s < SESSIONS; s++) {
    const focus = SESSION_PLUGINS[s];
    process.stdout.write(
      `  Session ${s + 1}/${SESSIONS} (${focus || "mixed"})... `
    );
    try {
      const cmds = await imagine(CMDS_PER_SESSION, focus);
      sessionCommands.push(cmds);
      console.log(`${cmds.length} commands generated`);
    } catch (err) {
      console.log(`FAILED: ${err.message}`);
      sessionCommands.push([]);
    }
    await sleep(RATE_LIMIT_MS);
  }

  // ── Phase 2: Exploration + Reflection ────────────────────────────────────
  console.log(
    "\n╔════════════════════════════════════════════════════════════╗"
  );
  console.log(
    "║  EXPLORATION PHASE (ReAct loops, max " +
      MAX_REACT_STEPS +
      " steps)            ║"
  );
  console.log("╚════════════════════════════════════════════════════════════╝");

  for (let s = 0; s < SESSIONS; s++) {
    const focus = SESSION_PLUGINS[s] || "mixed";
    console.log(
      `\n─── Session ${
        s + 1
      }/${SESSIONS} (${focus}) ───────────────────────────────`
    );

    handles._resetState();
    const shortTermHistory = []; // resets each session (short-term memory)

    for (let p = 0; p < sessionCommands[s].length; p++) {
      const cmd = sessionCommands[s][p];
      console.log(`  [${p + 1}/${CMDS_PER_SESSION}] ${cmd}`);

      // Build short-term summary from last 2 commands in this session
      const shortTermSummary = shortTermHistory
        .slice(-2)
        .map(
          (t) =>
            `"${t.command}" → ${t.success ? "succeeded" : "failed"} in ${
              t.attempts
            } steps`
        )
        .join("; ");

      // Exploration: ReAct loop up to MAX_REACT_STEPS
      const result = await runReActExploration(
        cmd,
        handles,
        ltm,
        shortTermSummary
      );
      process.stdout.write(
        `         → ${result.ok ? "✓" : "✗"} ${result.attempts} steps\n`
      );

      // Print thought chain
      for (const step of result.trace) {
        if (step.thought)
          console.log(`         💭 ${step.thought.slice(0, 90)}`);
      }

      // Self-reflection: extract lessons → update long-term memory
      let reflection = null;
      try {
        reflection = await reflect(cmd, result.trace, result.ok);
        updateLTM(ltm, reflection);
        if (reflection?.patterns?.length)
          console.log(`         📝 ${reflection.patterns[0]}`);
      } catch (err) {
        console.log(`         ⚠ reflection failed: ${err.message}`);
      }

      // Update short-term memory
      shortTermHistory.push({
        command: cmd,
        success: result.ok,
        attempts: result.attempts,
      });

      // Store trajectory — Wang et al. keep BOTH successes and failures
      trajectories.push({
        query: cmd,
        calls: result.calls,
        attempts: result.attempts,
        success: result.ok,
        trace: result.trace,
        reflection,
        session: s,
        position: p,
        plugin_focus: SESSION_PLUGINS[s],
      });

      await sleep(RATE_LIMIT_MS);
    }
  }

  // ── Save outputs ─────────────────────────────────────────────────────────
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(TRAJ_OUT, JSON.stringify(trajectories, null, 2));
  fs.writeFileSync(LTMEM_OUT, JSON.stringify(ltm, null, 2));

  const successes = trajectories.filter((t) => t.success).length;
  const total = trajectories.length;

  console.log(
    "\n╔════════════════════════════════════════════════════════════╗"
  );
  console.log(`║  DONE: ${successes}/${total} successful trajectories`);
  console.log("╚════════════════════════════════════════════════════════════╝");
  console.log(`  Trajectories    → ${TRAJ_OUT}`);
  console.log(`  Long-term memory → ${LTMEM_OUT}`);
  console.log("");
  console.log("  Next: run_path_icl.js uses these trajectories for C6 eval.");
  console.log(
    `  Pass to ICL eval: --trajectories "${DATA_DIR}/trajectories.json"`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
