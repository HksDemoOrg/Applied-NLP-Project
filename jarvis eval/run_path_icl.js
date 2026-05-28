#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────────────────
// run_path_icl.js — eval runner for the STE-ICL exploitation path (/functional-icl).
//
// C6 in Table 2: offline trajectory retrieval + one-shot ICL injection before
// the ReAct retry loop (Wang et al. 2024 exploitation phase).
//
// CLI:
//   --out        <path.jsonl>           (required)
//   --backend    http://localhost:5000
//   --max        N                      (default: all)
//   --rate-limit-ms N                   (default: 500)
//   --no-memory                         disable plugin memory
//   --discovery  verbose|sparse         (default: verbose)
//   --src        <frontend dir>
// ─────────────────────────────────────────────────────────────────────────────

const fs = require("fs");
const path = require("path");
const { buildContext } = require("./eval-loader");
const { SESSIONS } = require("./dataset");
const { scoreCommand, aggregate, attemptsByPosition } = require("./score");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function backendPost(url, body) {
  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

// ─── Client-side trajectory lookup ───────────────────────────────────────────

function tokenJaccard(a, b) {
  const ta = new Set(a.toLowerCase().split(/\s+/));
  const tb = new Set(b.toLowerCase().split(/\s+/));
  if (!ta.size || !tb.size) return 0;
  const inter = [...ta].filter((x) => tb.has(x)).length;
  return inter / (ta.size + tb.size - inter);
}

function findNearest(trajectories, query, threshold = 0.1) {
  let best = null,
    bestScore = 0;
  for (const t of trajectories) {
    const score = tokenJaccard(query, t.query);
    if (score > bestScore) {
      best = t;
      bestScore = score;
    }
  }
  return bestScore >= threshold ? { traj: best, score: bestScore } : null;
}

function formatIclExample(trajectory) {
  const lines = [
    "EXAMPLE FROM PRIOR EXPERIENCE:",
    `Command: "${trajectory.query}"`,
  ];
  const trace = trajectory.trace || [];
  if (trace.length) {
    for (let i = 0; i < trace.length; i++) {
      const step = trace[i];
      lines.push(`Step ${i + 1}:`);
      if (step.thought) lines.push(`  Thought: ${step.thought}`);
      for (const call of step.calls || []) lines.push(`  Action: ${call}`);
      lines.push(`  Observation: ${step.observation}`);
      if (step.observation === "Success") break;
    }
  } else {
    lines.push("Output:");
    for (const call of trajectory.calls || []) lines.push(`  ${call}`);
  }
  lines.push("");
  return lines.join("\n");
}

// ─── STE-ICL runner ───────────────────────────────────────────────────────────
// On attempt 0 the client finds the nearest trajectory and passes it as
// icl_example in the request body. The server uses it directly.
// Subsequent attempts run the plain ReAct retry loop with prior_trace.

async function runFunctionalIcl(cmd, backendUrl, handles, trajectories) {
  const MAX_ATTEMPTS = 3;
  let attempt = 0,
    lastCode = "";
  const priorTrace = [];
  let iclSource = null,
    iclSimilarity = 0;

  // Client-side ICL lookup — find nearest trajectory once before the loop
  let iclExample = null;
  if (attempt === 0 && trajectories) {
    const hit = findNearest(trajectories, cmd);
    if (hit) {
      iclExample = formatIclExample(hit.traj);
      iclSource = hit.traj.query;
      iclSimilarity = hit.score;
    }
  }

  while (attempt < MAX_ATTEMPTS) {
    const body = {
      text: cmd,
      state: {},
      attempt,
      prior_trace: priorTrace,
      plugin_memory: handles.pluginMemory.data || {},
    };
    if (attempt === 0 && iclExample) {
      body.icl_example = iclExample;
      body.icl_source = iclSource;
      body.icl_similarity = iclSimilarity;
    }

    let data;
    try {
      data = await backendPost(backendUrl + "/functional-icl", body);
    } catch (err) {
      return {
        ok: false,
        code: lastCode,
        attempts: attempt + 1,
        error: "network: " + err.message,
        trace: priorTrace,
        iclSource,
        iclSimilarity,
      };
    }

    if (data.status !== "ok" || !data.calls?.length) {
      return {
        ok: false,
        code: lastCode,
        attempts: attempt + 1,
        error: data.message || "backend failed",
        trace: priorTrace,
        iclSource,
        iclSimilarity,
      };
    }

    // Capture ICL metadata from first attempt
    if (attempt === 0) {
      iclSource = data.icl_source ?? null;
      iclSimilarity = data.icl_similarity ?? 0;
    }

    lastCode = handles.sanitizeCode(data.calls.join("\n"));
    const execResult = handles.executeCode(lastCode);

    priorTrace.push({
      thought: data.thought || "",
      calls: data.calls,
      observation: execResult.ok
        ? "Success"
        : execResult.error || "execution failed",
    });

    if (execResult.ok) {
      const execError = execResult.error;
      if (execError) {
        handles.pluginMemory.harvestSchemaFromError?.(execError);
        const badParam = execError.match(/Unknown parameter '([^']+)'/);
        if (badParam) {
          const pluginName =
            handles.pluginMemory.extractPluginFromError?.(execError);
          if (pluginName)
            handles.pluginMemory.recordFailure(
              pluginName,
              badParam[1],
              "not a valid parameter"
            );
        }
      }
      return {
        ok: true,
        code: lastCode,
        attempts: attempt + 1,
        error: null,
        trace: priorTrace,
        iclSource,
        iclSimilarity,
      };
    }

    const execError = execResult.error || "execution failed";
    handles.pluginMemory.harvestSchemaFromError?.(execError);
    const badParam = execError.match(/Unknown parameter '([^']+)'/);
    if (badParam) {
      const pluginName =
        handles.pluginMemory.extractPluginFromError?.(execError);
      if (pluginName)
        handles.pluginMemory.recordFailure(
          pluginName,
          badParam[1],
          "not a valid parameter"
        );
    }

    attempt++;
  }
  return {
    ok: false,
    code: lastCode,
    attempts: attempt,
    error: "max retries exceeded",
    trace: priorTrace,
    iclSource,
    iclSimilarity,
  };
}

// ─── Arg parsing ──────────────────────────────────────────────────────────────

function parseArgs(argv) {
  const args = {
    out: null,
    trajectories: null,
    backend: "http://localhost:5000",
    max: Infinity,
    rateLimitMs: 500,
    noMemory: false,
    discovery: "verbose",
    src: path.join(__dirname, "..", "frontend"),
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i],
      next = argv[i + 1];
    if (a === "--out") {
      args.out = next;
      i++;
    } else if (a === "--trajectories") {
      args.trajectories = next;
      i++;
    } else if (a === "--backend") {
      args.backend = next;
      i++;
    } else if (a === "--max") {
      args.max = parseInt(next);
      i++;
    } else if (a === "--rate-limit-ms") {
      args.rateLimitMs = parseInt(next);
      i++;
    } else if (a === "--no-memory") {
      args.noMemory = true;
    } else if (a === "--discovery") {
      args.discovery = next;
      i++;
    } else if (a === "--src") {
      args.src = next;
      i++;
    } else {
      console.error(`Unknown flag: ${a}`);
      process.exit(1);
    }
  }
  if (!args.out) {
    console.error("--out is required");
    process.exit(1);
  }
  return args;
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const args = parseArgs(process.argv);

  try {
    const resp = await fetch(args.backend + "/health");
    if (!resp.ok) throw new Error();
  } catch {
    console.error(`Backend not reachable at ${args.backend}`);
    console.error("Start it: cd backend && python api/ste_react.py");
    process.exit(1);
  }

  // Verify /functional-icl exists — only present when ste_react.py is running
  try {
    const probe = await fetch(args.backend + "/functional-icl", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "__probe__",
        state: {},
        attempt: 99,
        max_retries: 0,
      }),
    });
    const data = await probe.json();
    if (data.message?.includes("404") || probe.status === 404)
      throw new Error("404");
  } catch (err) {
    if (err.message === "404") {
      console.error("ERROR: /functional-icl not found.");
      console.error("Make sure you started ste_react.py, not server.py:");
      console.error("  cd backend && python api/ste_react.py");
      process.exit(1);
    }
  }

  const outDir = path.dirname(args.out);
  if (outDir) fs.mkdirSync(outDir, { recursive: true });

  // Load model-specific trajectories if provided
  let trajectories = null;
  if (args.trajectories) {
    if (!fs.existsSync(args.trajectories)) {
      console.error(`ERROR: trajectories file not found: ${args.trajectories}`);
      console.error("Run generate_trajectories.js --out <path> first.");
      process.exit(1);
    }
    const raw = JSON.parse(fs.readFileSync(args.trajectories, "utf8"));
    trajectories = raw.filter((t) => t.success);
    console.log(
      `Loaded ${trajectories.length} trajectories from ${args.trajectories}`
    );
  } else {
    console.warn(
      "No --trajectories provided — server will use its loaded pool (may be shared across models)."
    );
  }

  console.log(`─── func-ste-icl → /functional-icl (C6) ───`);
  console.log(`Output: ${args.out}\n`);

  const handles = buildContext({
    srcDir: args.src,
    discoveryMode: args.discovery,
    memoryEnabled: !args.noMemory,
  });

  fs.writeFileSync(args.out, "");
  const write = (obj) =>
    fs.appendFileSync(args.out, JSON.stringify(obj) + "\n");

  write({
    type: "meta",
    path: "func-ste-icl",
    endpoint: "/functional-icl",
    memory: args.noMemory ? "off" : "on",
    discovery: args.discovery,
    timestamp: new Date().toISOString(),
  });

  const results = [];
  let count = 0;

  for (let s = 0; s < SESSIONS.length && count < args.max; s++) {
    handles._resetState();
    for (let p = 0; p < SESSIONS[s].length && count < args.max; p++) {
      const gt = SESSIONS[s][p];
      const tStart = Date.now();

      const run = await runFunctionalIcl(
        gt.cmd,
        args.backend,
        handles,
        trajectories
      );
      const scored = scoreCommand(run, gt);
      scored.session = s;
      scored.position = p;
      scored.elapsedMs = Date.now() - tStart;
      scored.trace = run.trace || [];
      scored.iclSource = run.iclSource ?? null;
      scored.iclSimilarity = run.iclSimilarity ?? 0;

      results.push(scored);
      write({ type: "result", ...scored });

      const iclTag = run.iclSource
        ? ` ICL≈${run.iclSimilarity.toFixed(2)}("${run.iclSource.slice(
            0,
            30
          )}…")`
        : " ICL=none";

      process.stdout.write(
        `  S${s + 1}P${p + 1}: ${scored.ok ? "✓" : "✗"} ${
          scored.attempts
        }att ` + `J=${scored.sigJaccard.toFixed(2)}${iclTag} | ${gt.cmd}\n`
      );

      count++;
      if (args.rateLimitMs > 0) await sleep(args.rateLimitMs);
    }
  }

  write({
    type: "summary",
    aggregate: aggregate(results),
    byPosition: attemptsByPosition(results),
  });
  console.log(`\nDone: ${count} commands → ${args.out}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
