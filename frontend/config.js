// ─────────────────────────────────────────────
// config.js — Gemini API key management
// Key is prompted at runtime, stored in sessionStorage only
// (clears on tab close; never committed to source)
// ─────────────────────────────────────────────

const GEMINI_MODEL = 'gemini-2.5-flash-lite';

function geminiUrl() {
  const key = sessionStorage.getItem('GEMINI_API_KEY');
  if (!key) return null;
  return `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${key}`;
}

function ensureApiKey() {
  let key = sessionStorage.getItem('GEMINI_API_KEY');
  if (key) return key;
  key = prompt('Enter your Gemini API key (stored only in this tab, cleared on close):');
  if (key && key.trim()) {
    sessionStorage.setItem('GEMINI_API_KEY', key.trim());
    return key.trim();
  }
  return null;
}

function clearApiKey() {
  sessionStorage.removeItem('GEMINI_API_KEY');
  updateKeyBtn();
  showToast('API key cleared');
}

function manageKey() {
  const existing = sessionStorage.getItem('GEMINI_API_KEY');
  if (existing) {
    if (confirm('A key is set. Clear it? (Cancel to replace instead)')) {
      clearApiKey();
    } else {
      const k = prompt('Replace with new key:', '');
      if (k && k.trim()) {
        sessionStorage.setItem('GEMINI_API_KEY', k.trim());
        updateKeyBtn();
        showToast('Key updated');
      }
    }
  } else {
    ensureApiKey();
    updateKeyBtn();
  }
}

function updateKeyBtn() {
  const btn = document.getElementById('keyBtn');
  if (!btn) return;
  const has = !!sessionStorage.getItem('GEMINI_API_KEY');
  btn.style.color = has ? 'var(--lime)' : '#888';
  btn.style.borderColor = has ? 'var(--lime)' : 'var(--border)';
  btn.textContent = has ? '🔑 SET' : '🔑 KEY';
}

// ─────────────────────────────────────────────
// Logic-LM backend config
// Set USE_LOCAL_BACKEND = true to route subjective commands through
// the local Flask backend (mock or real) instead of direct Gemini.
// When partner's real endpoint is up, just change LOGIC_LM_URL.
// ─────────────────────────────────────────────
const USE_LOCAL_BACKEND = false;
const LOGIC_LM_URL    = 'http://localhost:5000/command';
const FUNCTIONAL_URL  = 'http://localhost:5000/functional';

// ─────────────────────────────────────────────
// STE discovery mode — controls how much help the LLM gets in error messages.
//
// 'verbose'  (default): errors list all available parameter names.
//                       Fast, demo-friendly, lookup-style. Memory contribution
//                       is harder to isolate because errors already reveal schemas.
//
// 'sparse'            : errors only say the name is wrong, no parameter list.
//                       Forces real exploration. Memory contribution becomes
//                       visible because memory is the only persistence mechanism
//                       (errors no longer leak schema info via harvestSchemaFromError).
//
// For the paper's ablation, run eval in BOTH modes and report the curves side by side.
// For the live demo, keep 'verbose'.
// ─────────────────────────────────────────────
let STE_DISCOVERY_MODE = 'verbose';

function setDiscoveryMode(mode) {
  if (mode !== 'verbose' && mode !== 'sparse') {
    console.warn(`Unknown discovery mode: ${mode}. Use 'verbose' or 'sparse'.`);
    return;
  }
  STE_DISCOVERY_MODE = mode;
  if (typeof updateDiscoveryModeBadge === 'function') updateDiscoveryModeBadge();
  if (typeof showToast === 'function') showToast(`STE discovery: ${mode}`);
}