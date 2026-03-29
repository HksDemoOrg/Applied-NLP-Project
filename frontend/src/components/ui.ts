// ─────────────────────────────────────────────
// UI
// Voice log, toast, tabs, code panel, keyboard
// ─────────────────────────────────────────────

let toastTimer: ReturnType<typeof setTimeout> | null = null;

export function showToast(msg: string) {
  const t = document.getElementById("toast")!;
  t.textContent = msg;
  t.classList.add("show");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2000);
}

export function addLog(who: string, text: string, action: string | null) {
  const log = document.getElementById("voiceLog")!;
  const el = document.createElement("div");
  el.className = "log-entry";
  el.innerHTML = `
    <div class="log-who" style="color:${
      who === "YOU" ? "#FF6B35" : "#CCFF00"
    }">${who}</div>
    <div class="log-text">${text}</div>
    ${action ? `<div class="log-action">↳ ${action}</div>` : ""}
  `;
  log.appendChild(el);
  log.scrollTop = log.scrollHeight;
}

export function switchTab(name: string, btn: HTMLElement) {
  document
    .querySelectorAll(".tab-btn")
    .forEach((b) => b.classList.remove("active"));
  document
    .querySelectorAll(".panel-content")
    .forEach((p) => p.classList.remove("active"));
  btn.classList.add("active");
  document.getElementById(`tab-${name}`)!.classList.add("active");
}

export function emitCode(line: string) {
  const editor = document.getElementById("codeEditor") as HTMLTextAreaElement;
  editor.value += "\n" + line;
  editor.scrollTop = editor.scrollHeight;
}

export function codeLog(type: "ok" | "err" | "info", msg: string) {
  const out = document.getElementById("codeOutput")!;
  const line = document.createElement("div");
  line.className = "code-out-line " + type;
  line.textContent = msg;
  out.appendChild(line);
  out.scrollTop = out.scrollHeight;
}

export function clearCode() {
  (document.getElementById("codeEditor") as HTMLTextAreaElement).value =
    "// Code cleared\n";
  document.getElementById("codeOutput")!.innerHTML =
    '<div class="code-out-line info">// Output</div>';
}

export function copyCode() {
  navigator.clipboard.writeText(
    (document.getElementById("codeEditor") as HTMLTextAreaElement).value
  );
  showToast("Code copied");
}

// Re-export for playhead (avoids circular dep with timeline)
export { startPlayhead, stopPlayhead } from "./timeline";
