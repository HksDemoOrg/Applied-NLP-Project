// ─────────────────────────────────────────────
// plugin-memory.js — STE plugin memory
// Persists successful/failed parameter discoveries across sessions
// so the STE loop doesn't re-explore from scratch each time.
// This is the piece that turns "retry on error" into actual STE.
// ─────────────────────────────────────────────

const pluginMemory = {
  // pluginName (e.g. "ValhallaRoom") → { known, failed, schemaHint }
  data: {},

  _init(pluginName) {
    if (!this.data[pluginName]) {
      this.data[pluginName] = { known: {}, failed: {}, schemaHint: [] };
    }
    return this.data[pluginName];
  },

  recordSuccess(pluginName, paramName, value) {
    const m = this._init(pluginName);
    m.known[paramName] = value;
    delete m.failed[paramName];
    this.persist();
    renderPluginMemory();
  },

  recordFailure(pluginName, paramName, reason) {
    const m = this._init(pluginName);
    m.failed[paramName] = reason;
    this.persist();
    renderPluginMemory();
  },

  // Extract just the plugin name from an error like "[ValhallaRoom] ..."
  // Used in sparse mode where there's no schema list to harvest, but we still
  // know which plugin rejected the param so we can record the failure.
  extractPluginFromError(errMsg) {
    const m = errMsg.match(/^\[([^\]]+)\]/);
    return m ? m[1] : null;
  },

  // When an error message reveals the available parameter list, harvest it.
  // This is the key STE insight: use the environment's error signal as training data.
  harvestSchemaFromError(errMsg) {
    const pluginMatch = errMsg.match(/^\[([^\]]+)\]/);
    const listMatch = errMsg.match(/Available parameters?:\s*([^.]+?)(?:\.|$)/i);
    if (pluginMatch && listMatch) {
      const name = pluginMatch[1];
      const params = listMatch[1].split(',').map(s => s.trim()).filter(Boolean);
      const m = this._init(name);
      m.schemaHint = [...new Set([...m.schemaHint, ...params])];
      this.persist();
      renderPluginMemory();
      return { plugin: name, params };
    }
    return null;
  },

  // Produce a compact summary to inject into STE prompts
  asPromptContext() {
    const lines = [];
    for (const [plugin, m] of Object.entries(this.data)) {
      const known = Object.keys(m.known);
      const failed = Object.keys(m.failed);
      const hint = m.schemaHint;
      if (known.length === 0 && failed.length === 0 && hint.length === 0) continue;
      let line = `  ${plugin}:`;
      if (known.length) line += ` known=[${known.join(', ')}]`;
      if (hint.length) {
        const extra = hint.filter(p => !m.known[p]);
        if (extra.length) line += ` available=[${extra.join(', ')}]`;
      }
      if (failed.length) line += ` DO_NOT_USE=[${failed.join(', ')}]`;
      lines.push(line);
    }
    return lines.length ? `\n\nPLUGIN MEMORY (from prior successful calls in this session):\n${lines.join('\n')}\nUse these exact names — they are confirmed to work.` : '';
  },

  persist() {
    try { sessionStorage.setItem('JARVIS_PLUGIN_MEMORY', JSON.stringify(this.data)); } catch(e) {}
  },

  load() {
    try {
      const raw = sessionStorage.getItem('JARVIS_PLUGIN_MEMORY');
      if (raw) this.data = JSON.parse(raw);
    } catch(e) { this.data = {}; }
  },

  reset() {
    this.data = {};
    sessionStorage.removeItem('JARVIS_PLUGIN_MEMORY');
    renderPluginMemory();
    showToast('Plugin memory cleared');
  },
};
