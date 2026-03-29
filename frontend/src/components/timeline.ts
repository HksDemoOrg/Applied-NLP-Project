// ─────────────────────────────────────────────
// TIMELINE
// Bar ruler, track rows, hit markers, playhead
// ─────────────────────────────────────────────
import * as Tone from "tone";
import { TRACKS, COLORS, TIMELINE_S, type TrackName } from "../engine/state";

let playheadRafId: number | null = null;
let playheadLoopLen = 4;

export function buildTimeline() {
  const ruler = document.getElementById("barRuler")!;
  ruler.innerHTML = "";
  for (let i = 1; i <= 16; i++) {
    const m = document.createElement("div");
    m.className = "bar-marker";
    m.textContent = String(i);
    ruler.appendChild(m);
  }

  const container = document.getElementById("tracksContainer")!;
  container.innerHTML = "";
  TRACKS.forEach((type) => {
    const row = document.createElement("div");
    row.className = "track-row";
    row.id = `track-${type}`;
    row.innerHTML = `
      <div class="track-info">
        <div class="track-color-bar" style="background:${COLORS[type]}"></div>
        <div>
          <div class="track-name">${type.toUpperCase()}</div>
          <div class="track-type">BEATBOX</div>
        </div>
        <button class="track-mute" id="mute-${type}" onclick="toggleMute('${type}')">M</button>
      </div>
      <div class="track-clips" id="clips-${type}"></div>
    `;
    container.appendChild(row);
  });
}

export function renderHitMarker(type: TrackName, t: number) {
  const clips = document.getElementById(`clips-${type}`);
  if (!clips) return;
  const pct = Math.min((t / TIMELINE_S) * 100, 99.5);
  const m = document.createElement("div");
  m.className = "hit-marker";
  m.style.cssText = `left:${pct}%; background:${COLORS[type]}; box-shadow:0 0 4px ${COLORS[type]}`;
  clips.appendChild(m);
}

export function startPlayhead(loopLen: number) {
  playheadLoopLen = loopLen;
  document.getElementById("playheadThumb")!.style.display = "block";
  if (playheadRafId) cancelAnimationFrame(playheadRafId);

  function tick() {
    playheadRafId = requestAnimationFrame(tick);
    const pos = Tone.Transport.seconds % playheadLoopLen;
    const pct = (pos / playheadLoopLen) * 100;
    document.getElementById("playheadFill")!.style.width = pct + "%";
    document.getElementById("playheadThumb")!.style.left = pct + "%";
    const secs = Math.floor(pos);
    const ms = Math.floor((pos % 1) * 10);
    document.getElementById("playheadTime")!.textContent =
      Math.floor(secs / 60) +
      ":" +
      String(secs % 60).padStart(2, "0") +
      "." +
      ms;
  }
  tick();
}

export function stopPlayhead() {
  if (playheadRafId) {
    cancelAnimationFrame(playheadRafId);
    playheadRafId = null;
  }
  document.getElementById("playheadFill")!.style.width = "0%";
  document.getElementById("playheadThumb")!.style.left = "0%";
  document.getElementById("playheadThumb")!.style.display = "none";
  document.getElementById("playheadTime")!.textContent = "0:00";
}

export function scrubPlayhead(e: MouseEvent) {
  if (!document.getElementById("playBtn")!.classList.contains("active")) return;
  const bar = document.getElementById("playheadBar")!;
  const pct = e.offsetX / bar.offsetWidth;
  Tone.Transport.seconds = pct * playheadLoopLen;
}
