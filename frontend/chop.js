// ─────────────────────────────────────────────
// chop.js — splice a loop clip into equal slices and rearrange them.
//
//   "chop the drums into 8"     "chop it"            (default 8 slices)
//   "swap slice 2 and 5"        "move slice 3 to 1"  "replace slice 4 with slice 1"
//   "repeat slice 2"            (copies slice 2 into slot 3)
//   "reverse slice 3"           "mute slice 6"       "unmute slice 6"
//   "shuffle the chops"         "reset the chops" / "unchop"
//
// Slice numbers are 1-based slots in the loop. Each edit re-renders the pad's
// buffer from the ORIGINAL clip (so edits never degrade audio) and swaps it
// into the playing Tone.Player at the current loop position. The lane shows
// numbered slice boxes: drag one box onto another to swap them, click a box
// to reverse it, shift-click to mute it.
// ─────────────────────────────────────────────

const chops = {};      // ch → { original: AudioBuffer, n, order: [{src, rev, mute}], tone }
let lastChopPad = null;
const CHOP_SIZES = [2, 4, 8, 16, 32];

function _chopActive(ch) {
  const c = chops[ch];
  const src = (typeof channelSource !== 'undefined') ? channelSource[ch] : null;
  // Stale if something else (a new beat, a stem split) replaced the buffer.
  if (c && src && src.buffer !== c.tone) { delete chops[ch]; return false; }
  return !!c;
}

function _audioBufOf(ch) {
  const src = channelSource[ch];
  if (!src || !src.buffer) return null;
  return (typeof src.buffer.get === 'function') ? src.buffer.get() : src.buffer;
}

// Pure: build the slot list → sample ranges. Exposed for tests.
function chopRender(original, n, order, makeBuffer) {
  const len = original.length;
  const sliceLen = Math.floor(len / n);
  const out = makeBuffer(original.numberOfChannels, len, original.sampleRate);
  const fade = Math.min(Math.floor(sliceLen / 4), Math.round(0.003 * original.sampleRate));
  for (let c = 0; c < original.numberOfChannels; c++) {
    const src = original.getChannelData(c);
    const dst = out.getChannelData(c);
    for (let slot = 0; slot < n; slot++) {
      const o = order[slot];
      if (!o || o.mute) continue;
      const s0 = o.src * sliceLen, d0 = slot * sliceLen;
      for (let i = 0; i < sliceLen; i++) {
        let v = src[o.rev ? s0 + sliceLen - 1 - i : s0 + i] || 0;
        if (i < fade) v *= i / fade;                       // de-click edges
        else if (i >= sliceLen - fade) v *= (sliceLen - 1 - i) / fade;
        dst[d0 + i] = v;
      }
    }
  }
  return out;
}

function _applyChop(ch) {
  const c = chops[ch];
  const buf = chopRender(c.original, c.n, c.order,
    (nc, len, sr) => Tone.context.createBuffer(nc, len, sr));
  const tone = new Tone.ToneAudioBuffer(buf);
  const src = channelSource[ch];
  src.buffer = tone;
  if (src.player) src.player.buffer = tone;
  c.tone = tone;
  if (typeof renderAllMarkers === 'function') renderAllMarkers(ch);
  if (typeof syncClipNow === 'function') syncClipNow(ch);
}

function chopPad(ch, n) {
  if (!TRACKS.includes(ch)) return false;
  const src = channelSource[ch];
  if (!src || src.mode !== 'sample' || !src.isClip || !src.buffer) {
    addLog('JARVIS', `Nothing to chop on ${ch.toUpperCase()} — generate a beat (or split stems) first.`, null);
    return false;
  }
  n = CHOP_SIZES.reduce((best, s) => Math.abs(s - n) < Math.abs(best - n) ? s : best, 8);
  const original = _chopActive(ch) ? chops[ch].original : _audioBufOf(ch);
  chops[ch] = { original, n, order: Array.from({ length: n }, (_, i) => ({ src: i, rev: false, mute: false })), tone: null };
  lastChopPad = ch;
  _applyChop(ch);
  addLog('JARVIS', `Chopped ${ch.toUpperCase()} into ${n} slices. Try "swap slice 2 and 5", "reverse slice 3", or drag the boxes.`, null);
  emitCode(`chopPad('${ch}', ${n})`);
  showToast(`${ch.toUpperCase()} chopped ×${n}`);
  return true;
}

// Order edits. a, b are 0-based slots. Return a log string or null if invalid.
function chopEdit(ch, op, a, b) {
  if (!_chopActive(ch)) {
    addLog('JARVIS', `${ch.toUpperCase()} isn't chopped yet — say "chop the ${ch} into 8" first.`, null);
    return false;
  }
  const c = chops[ch], o = c.order, n = c.n;
  const ok = i => Number.isInteger(i) && i >= 0 && i < n;
  let msg = null;
  switch (op) {
    case 'swap':    if (ok(a) && ok(b)) { [o[a], o[b]] = [o[b], o[a]]; msg = `swapped slices ${a + 1} and ${b + 1}`; } break;
    case 'move':    if (ok(a) && ok(b)) { const [x] = o.splice(a, 1); o.splice(b, 0, x); msg = `moved slice ${a + 1} to ${b + 1}`; } break;
    case 'replace': if (ok(a) && ok(b)) { o[a] = { ...o[b] }; msg = `slot ${a + 1} now plays slice ${b + 1}`; } break;
    case 'repeat':  if (ok(a) && ok(a + 1)) { o[a + 1] = { ...o[a] }; msg = `repeated slice ${a + 1} into ${a + 2}`; } break;
    case 'reverse': if (ok(a)) { o[a].rev = !o[a].rev; msg = `${o[a].rev ? 'reversed' : 'un-reversed'} slice ${a + 1}`; } break;
    case 'mute':    if (ok(a)) { o[a].mute = true; msg = `muted slice ${a + 1}`; } break;
    case 'unmute':  if (ok(a)) { o[a].mute = false; msg = `unmuted slice ${a + 1}`; } break;
    case 'shuffle': for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } msg = 'shuffled the slices'; break;
    case 'reset':   c.order = o.map((_, i) => ({ src: i, rev: false, mute: false })); msg = 'reset the chops'; break;
  }
  if (!msg) {
    addLog('JARVIS', `Slice numbers go from 1 to ${n} on ${ch.toUpperCase()}.`, null);
    return false;
  }
  lastChopPad = ch;
  _applyChop(ch);
  addLog('JARVIS', `${ch.toUpperCase()}: ${msg}.`, null);
  emitCode(`chopEdit('${ch}', '${op}'${a != null ? `, ${a}` : ''}${b != null ? `, ${b}` : ''})`);
  return true;
}

function unchopPad(ch) {
  if (!_chopActive(ch)) return false;
  const c = chops[ch];
  const tone = new Tone.ToneAudioBuffer(c.original);
  channelSource[ch].buffer = tone;
  if (channelSource[ch].player) channelSource[ch].player.buffer = tone;
  delete chops[ch];
  if (typeof renderAllMarkers === 'function') renderAllMarkers(ch);
  if (typeof syncClipNow === 'function') syncClipNow(ch);
  addLog('JARVIS', `${ch.toUpperCase()}: back to the original loop.`, null);
  emitCode(`unchopPad('${ch}')`);
  return true;
}

// ── command parsing ───────────────────────────────────────────────────────
const _NUM_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  'thirty-two': 32, 'thirty two': 32, first: 1, second: 2, third: 3, fourth: 4, fifth: 5,
  sixth: 6, seventh: 7, eighth: 8, last: -1 };
function _numify(s) {
  return String(s).toLowerCase().replace(/\b(thirty[-\s]two|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|first|second|third|fourth|fifth|sixth|seventh|eighth)\b/g,
    w => String(_NUM_WORDS[w]));
}

function isChopRequest(cmd) {
  const l = String(cmd || '').toLowerCase();
  return /\b(chop|chops|chopped|unchop|slices?)\b/.test(l);
}

// Parse a chop command. Returns { op, ch, a, b, n } (a/b 0-based) or null.
function parseChopCmd(cmd, fallbackCh) {
  const l = _numify(cmd);
  const ch = (typeof extractMentionedChannel === 'function' && extractMentionedChannel(l)) ||
             TRACKS.find(t => new RegExp(`\\b${t}\\b`).test(l)) || fallbackCh;
  let m;
  if (/\b(unchop|reset\s+(the\s+)?(chops?|slices?)|undo\s+(the\s+)?chops?)\b/.test(l)) return { op: 'reset', ch };
  if (/\bshuffle\b/.test(l)) return { op: 'shuffle', ch };
  if ((m = l.match(/\bswap\s+(?:slices?\s*)?(\d+)\s*(?:and|with|&|,)\s*(?:slice\s*)?(\d+)/))) return { op: 'swap', ch, a: +m[1] - 1, b: +m[2] - 1 };
  if ((m = l.match(/\bmove\s+slice\s*(\d+)\s*(?:to|into)\s*(?:slot\s*|position\s*|spot\s*)?(\d+)/))) return { op: 'move', ch, a: +m[1] - 1, b: +m[2] - 1 };
  if ((m = l.match(/\breplace\s+slice\s*(\d+)\s*with\s*(?:slice\s*)?(\d+)/))) return { op: 'replace', ch, a: +m[1] - 1, b: +m[2] - 1 };
  if ((m = l.match(/\b(?:repeat|double)\s+slice\s*(\d+)/))) return { op: 'repeat', ch, a: +m[1] - 1 };
  if ((m = l.match(/\b(?:reverse|flip)\s+slice\s*(\d+)/))) return { op: 'reverse', ch, a: +m[1] - 1 };
  if ((m = l.match(/\bunmute\s+slice\s*(\d+)/))) return { op: 'unmute', ch, a: +m[1] - 1 };
  if ((m = l.match(/\b(?:mute|silence|kill|cut)\s+slice\s*(\d+)/))) return { op: 'mute', ch, a: +m[1] - 1 };
  if (/\bchop\b/.test(l)) {
    m = l.match(/\b(?:into|in|to)\s+(\d+)/) || l.match(/\b(\d+)\s*(?:slices|pieces|parts|chops)\b/);
    return { op: 'chop', ch, n: m ? +m[1] : 8 };
  }
  return null;
}

function handleChopCmd(cmd) {
  const fallback = lastChopPad || (typeof lastChannel !== 'undefined' && lastChannel) ||
                   (typeof GEN_PAD !== 'undefined' ? GEN_PAD : 'kick');
  const p = parseChopCmd(cmd, fallback);
  if (!p) {
    addLog('JARVIS', 'Chop commands: "chop the drums into 8", "swap slice 2 and 5", "move slice 3 to 1", ' +
      '"repeat slice 2", "reverse slice 3", "mute slice 6", "shuffle the chops", "unchop".', null);
    return false;
  }
  if (typeof lastChannel !== 'undefined') lastChannel = p.ch;
  if (p.op === 'chop') return chopPad(p.ch, p.n);
  if (p.op === 'reset') return unchopPad(p.ch);
  return chopEdit(p.ch, p.op, p.a, p.b);
}

// ── lane overlay: numbered, draggable slice boxes ─────────────────────────
function drawChopOverlay(ch) {
  if (!_chopActive(ch)) return;
  const lane = document.getElementById(`clips-${ch}`);
  const clip = lane && lane.querySelector('.sample-clip');
  if (!clip) return;
  const c = chops[ch];
  const wrap = document.createElement('div');
  wrap.className = 'chop-overlay';
  wrap.style.cssText = `position:absolute; top:4px; bottom:4px; left:${clip.style.left}; width:${clip.style.width};` +
    ' display:flex; z-index:3;';
  c.order.forEach((o, slot) => {
    const box = document.createElement('div');
    box.className = 'chop-slice';
    box.draggable = true;
    box.dataset.slot = slot;
    box.textContent = `${o.src + 1}${o.rev ? 'R' : ''}`;
    box.title = `slot ${slot + 1} plays slice ${o.src + 1}${o.rev ? ' reversed' : ''}${o.mute ? ' (muted)' : ''}\n` +
      'drag onto another box to swap · click = reverse · shift-click = mute';
    box.style.cssText = `flex:1; border-right:1px dashed ${COLORS[ch]}; color:${COLORS[ch]}; font:600 10px 'DM Mono',monospace;` +
      ` padding:2px 3px; cursor:grab; user-select:none; box-sizing:border-box;` +
      (o.src !== slot || o.rev ? ` background:${COLORS[ch]}33;` : '') +
      (o.mute ? ' background:repeating-linear-gradient(45deg,#0008 0 4px,#0000 4px 8px); opacity:.5;' : '');
    const stop = e => e.stopPropagation(); // don't add hits / start lane drags
    box.addEventListener('mousedown', stop);
    box.addEventListener('click', e => {
      e.stopPropagation();
      chopEdit(ch, e.shiftKey ? (o.mute ? 'unmute' : 'mute') : 'reverse', slot);
    });
    box.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', String(slot)); });
    box.addEventListener('dragover', e => e.preventDefault());
    box.addEventListener('drop', e => {
      e.preventDefault(); e.stopPropagation();
      const from = parseInt(e.dataTransfer.getData('text/plain'), 10);
      if (Number.isInteger(from) && from !== slot) chopEdit(ch, 'swap', from, slot);
    });
    wrap.appendChild(box);
  });
  wrap.addEventListener('click', e => e.stopPropagation());
  lane.appendChild(wrap);
}

// Redraw the overlay whenever the lane is redrawn (BPM change, edits, undo).
if (typeof renderAllMarkers === 'function') {
  const _renderAllMarkersBase = renderAllMarkers;
  renderAllMarkers = function (type) {
    _renderAllMarkersBase(type);
    try { drawChopOverlay(type); } catch (e) { /* overlay is cosmetic */ }
  };
}
