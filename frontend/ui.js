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
    const badge = a.ok ? '✓ SUCCESS' : (a.error ? '✗ FAILED' : '…');
    let html = `<div class="trace-attempt ${cls}">`;
    html += `<div class="trace-attempt-n">ATTEMPT ${a.n} · ${badge}</div>`;
    if (a.code) html += `<div class="trace-code">${escapeHtml(a.code)}</div>`;
    if (a.error) html += `<div class="trace-err">→ ${escapeHtml(a.error)}</div>`;
    if (a.discovered) html += `<div class="trace-discovered">◆ learned [${escapeHtml(a.discovered.plugin)}] params: ${escapeHtml(a.discovered.params.join(', '))}</div>`;
    html += `</div>`;
    parts.push(html);
  });
  area.innerHTML = parts.join('');
  area.scrollTop = area.scrollHeight;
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
