// ─────────────────────────────────────────────
// ui.js — voice log, tabs, toast, code panel, trace + memory renderers
// ─────────────────────────────────────────────

// ─────────────────────────────────────────────
// VOICE LOG
// ─────────────────────────────────────────────
function addLog(who, text, action) {
  const log = document.getElementById('voiceLog');
  const el = document.createElement('div');
  el.className = 'log-entry';
  el.innerHTML = `
    <div class="log-who" style="color:${who==='YOU'?'#FF6B35':'#CCFF00'}">${who}</div>
    <div class="log-text">${text}</div>
    ${action ? `<div class="log-action">↳ ${action}</div>` : ''}
  `;
  log.appendChild(el);
  log.scrollTop = log.scrollHeight;
}

// ─────────────────────────────────────────────
// CODE PANEL
// ─────────────────────────────────────────────
function emitCode(line) {
  const editor = document.getElementById('codeEditor');
  editor.value += '\n' + line;
  editor.scrollTop = editor.scrollHeight;
}

function codeLog(type, msg) {
  const out = document.getElementById('codeOutput');
  const line = document.createElement('div');
  line.className = 'code-out-line ' + type;
  line.textContent = msg;
  out.appendChild(line);
  out.scrollTop = out.scrollHeight;
}

// ─────────────────────────────────────────────
// TABS
// ─────────────────────────────────────────────
function switchTab(name, btn) {
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.panel-content').forEach(p => p.classList.remove('active'));
  btn.classList.add('active');
  document.getElementById(`tab-${name}`).classList.add('active');
  if (name === 'memory') renderPluginMemory();
  if (name === 'trace') renderSteTrace();
  if (name === 'seq') renderSequencer();
}

// ─────────────────────────────────────────────
// TOAST
// ─────────────────────────────────────────────
let toastT = null;
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), 2000);
}

// ─────────────────────────────────────────────
// STE TRACE + MEMORY RENDERERS
// ─────────────────────────────────────────────
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

// ─────────────────────────────────────────────
// Tier cascade tree — renders the backend's Tier 1→2→3 decision trace.
// The backend attaches one cascade per attempt (see processSubjectiveCmdBackend
// in llm.js); this draws which tiers were tried, each verdict, and — for solved
// tiers — the coined atom / accepted+rejected rules / from→to changes.
// ─────────────────────────────────────────────
const TIER_VERDICT = {
  solved:  { sym: '✓', text: 'SOLVED',    cls: 'solved' },
  miss:    { sym: '✗', text: 'NO MATCH',  cls: 'miss' },
  empty:   { sym: '∅', text: 'NO OUTPUT', cls: 'empty' },
  error:   { sym: '✗', text: 'ERROR',     cls: 'error' },
  skipped: { sym: '–', text: 'SKIPPED',   cls: 'skipped' },
};

function tcArrow(dir) {
  if (dir === 'increase') return '<span class="tc-up">▲</span>';
  if (dir === 'decrease') return '<span class="tc-down">▼</span>';
  if (dir === 'set')      return '<span class="tc-set">→</span>';
  return '';
}

function renderTierChange(c) {
  if (c.raw) return `<div class="tc-change">${escapeHtml(c.raw)}</div>`;
  const hasFrom = c.from !== undefined && c.from !== null;
  const fromTo = hasFrom
    ? `<span class="tc-from">${escapeHtml(String(c.from))}</span> → <span class="tc-to">${escapeHtml(String(c.to))}</span>`
    : `<span class="tc-to">${escapeHtml(String(c.to))}</span>`;
  return `<div class="tc-change">
      <span class="tc-chan">${escapeHtml(c.channel)}</span>
      <span class="tc-pp">${escapeHtml(c.effect)}·${escapeHtml(c.param)}</span>
      ${fromTo} ${tcArrow(c.direction)}
    </div>`;
}

// Explicit error display — names the failure (API timeout/quota/rate-limit/etc.)
// so a failed cascade reads clearly instead of as a generic "error".
const TIER_ERROR_LABEL = {
  timeout:     '⚠ API TIMEOUT',
  quota:       '⚠ API QUOTA EXCEEDED',
  rate_limit:  '⚠ API RATE LIMITED',
  network:     '⚠ API UNREACHABLE',
  unavailable: '⚠ API UNAVAILABLE',
  api:         '⚠ API ERROR',
  prolog:      '⚠ PROLOG ERROR',
  retry:       '⚠ MAX RETRIES',
};

function renderTierError(d) {
  const head = TIER_ERROR_LABEL[d.error_kind] || '⚠ ERROR';
  const msg = d.error ? `<div class="tc-apierr-msg">${escapeHtml(d.error)}</div>` : '';
  return `<div class="tc-apierr"><span class="tc-apierr-head">${head}</span>${msg}</div>`;
}

function renderTierDetail(step) {
  const d = step.detail || {};
  if (step.status === 'skipped') return `<div class="tc-note">${escapeHtml(d.reason || 'skipped')}</div>`;
  if (step.status === 'miss')    return `<div class="tc-note">no known descriptor matched the command</div>`;
  if (step.status === 'error')   return renderTierError(d);
  if (step.status === 'empty')   return `<div class="tc-note">tier produced no changes</div>`;

  let html = '';
  if (step.tier === 1 && d.descriptor) {
    html += `<div class="tc-meta">descriptor <span class="tc-atom">${escapeHtml(d.descriptor)}</span></div>`;
  }
  if (step.tier === 2 && d.coined_atom) {
    html += `<div class="tc-meta">LLM coined <span class="tc-atom">${escapeHtml(d.coined_atom)}</span></div>`;
    if (d.rules && d.rules.length) {
      html += `<div class="tc-sub">rules accepted</div>`;
      html += d.rules.map(r =>
        `<div class="tc-rule ok">${escapeHtml(r.effect)} ${escapeHtml(r.param)} <span class="tc-dir">${escapeHtml(r.direction)} ${escapeHtml(String(r.delta))}</span></div>`
      ).join('');
    }
    if (d.rejected && d.rejected.length) {
      html += `<div class="tc-sub">rules rejected</div>`;
      html += d.rejected.map(r => {
        const label = r.effect ? `${escapeHtml(r.effect)} ${escapeHtml(r.param || '')}` : escapeHtml(r.line || '');
        return `<div class="tc-rule bad">${label} <span class="tc-why">${escapeHtml(r.why || '')}</span></div>`;
      }).join('');
    }
  }
  if (step.tier === 3 && d.prompt_kind) {
    html += `<div class="tc-meta">prompt <span class="tc-atom">${escapeHtml(d.prompt_kind)}</span></div>`;
  }
  if (d.queries && d.queries.length) {
    html += `<div class="tc-query">${d.queries.map(escapeHtml).join('<br>')}</div>`;
  }
  if (d.changes && d.changes.length) {
    html += `<div class="tc-sub">resulting changes</div>`;
    html += d.changes.map(renderTierChange).join('');
  }
  return html;
}

function renderTierCascade(trace) {
  if (!trace || !trace.length) return '';
  const steps = trace.map(step => {
    const v = TIER_VERDICT[step.status] || { sym: '?', text: String(step.status).toUpperCase(), cls: '' };
    return `<div class="tier-step t-${v.cls}">
        <div class="tier-node">
          <span class="tier-num">TIER ${step.tier}</span>
          <span class="tier-label-txt">${escapeHtml(step.label)}</span>
          <span class="tier-verdict">${v.sym} ${v.text}</span>
        </div>
        <div class="tier-detail">${renderTierDetail(step)}</div>
      </div>`;
  }).join('');
  return `<div class="tier-cascade">${steps}</div>`;
}

function renderSteTrace() {
  const area = document.getElementById('traceArea');
  if (!area) return;
  const modeBadge = `<div class="trace-mode-row">
    <span class="trace-mode-label">STE DISCOVERY:</span>
    <span class="trace-mode-${STE_DISCOVERY_MODE}">${STE_DISCOVERY_MODE.toUpperCase()}</span>
    <button class="code-btn" onclick="setDiscoveryMode('${STE_DISCOVERY_MODE === 'verbose' ? 'sparse' : 'verbose'}')">⇄ TOGGLE</button>
  </div>`;
  if (!lastSteTrace) {
    area.innerHTML = modeBadge + '<div class="trace-empty">No command run yet. STE traces appear here — each attempt, the error, and what was learned.</div>';
    return;
  }
  const t = lastSteTrace;
  const parts = [
    modeBadge,
    `<div class="trace-header">LAST COMMAND · ${t.path || 'functional'} PATH · ${t.attempts.length} attempt${t.attempts.length !== 1 ? 's' : ''}</div>`,
    `<div class="trace-cmd">"${escapeHtml(t.cmd)}"</div>`,
  ];
  t.attempts.forEach(a => {
    const cls = a.ok ? 'ok' : (a.error ? 'err' : '');
    const v = a.ok
      ? { txt: '✓ SUCCESS', cls: 'ok' }
      : (a.error ? { txt: '✗ FAILED', cls: 'fail' } : { txt: '… RUNNING', cls: 'pending' });
    let html = `<div class="trace-attempt ${cls}">`;
    html += `<div class="trace-attempt-head">
        <span class="trace-attempt-n">ATTEMPT ${a.n}</span>
        <span class="trace-verdict trace-verdict-${v.cls}">${v.txt}</span>
      </div>`;
    if (a.code) html += `<div class="trace-code">${escapeHtml(a.code)}</div>`;
    // A classified API/transport failure reuses the cascade's red box for
    // visual parity. An execution error (STE retry — no error_kind) stays plain.
    if (a.error_kind) html += renderTierError({ error_kind: a.error_kind, error: a.error });
    else if (a.error) html += `<div class="trace-err">→ ${escapeHtml(a.error)}</div>`;
    if (a.discovered) html += `<div class="trace-discovered">◆ learned [${escapeHtml(a.discovered.plugin)}] params: ${escapeHtml(a.discovered.params.join(', '))}</div>`;
    if (a.tierTrace) html += renderTierCascade(a.tierTrace);
    html += `</div>`;
    parts.push(html);
  });
  area.innerHTML = parts.join('');
  // Anchor to the top so the Tier 1→2→3 decision reads top-down (the cascade
  // is taller than the panel; scrolling to the bottom would hide the branch
  // that was taken). Each render shows only the latest command's trace.
  area.scrollTop = 0;
}

// Re-renders the trace if the mode badge changes — called from setDiscoveryMode in config.js
function updateDiscoveryModeBadge() {
  if (document.getElementById('traceArea')) renderSteTrace();
}

function renderPluginMemory() {
  const area = document.getElementById('memoryArea');
  if (!area) return;
  const pluginNames = Object.keys(pluginMemory.data);
  if (pluginNames.length === 0) {
    area.innerHTML = '<div class="trace-empty">Plugin memory is empty. As Jarvis tries parameter names and learns from errors, discoveries accumulate here and feed into every future prompt.</div>';
    return;
  }
  const parts = pluginNames.map(name => {
    const m = pluginMemory.data[name];
    const known = Object.entries(m.known);
    const hint = (m.schemaHint || []).filter(p => !m.known[p]);
    const failed = Object.keys(m.failed);
    let html = `<div class="mem-plugin"><div class="mem-plugin-name">${escapeHtml(name)}</div>`;
    if (known.length) {
      html += `<div class="mem-row"><span class="mem-label">discovered:</span> <span class="mem-known">${known.map(([k,v]) => `${escapeHtml(k)}=${escapeHtml(JSON.stringify(v))}`).join(', ')}</span></div>`;
    }
    if (hint.length) {
      html += `<div class="mem-row"><span class="mem-label">seen in schema:</span> <span class="mem-hint">${hint.map(escapeHtml).join(', ')}</span></div>`;
    }
    if (failed.length) {
      html += `<div class="mem-row"><span class="mem-label">rejected:</span> <span class="mem-bad">${failed.map(escapeHtml).join(', ')}</span></div>`;
    }
    html += `</div>`;
    return html;
  });
  parts.push(`<div class="mem-reset"><button class="code-btn" onclick="pluginMemory.reset()">CLEAR MEMORY</button></div>`);
  area.innerHTML = parts.join('');
}