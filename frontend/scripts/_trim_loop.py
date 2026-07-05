"""Trim one audio file to an exact N-bar (default 8) 4/4 loop and re-encode to
mp3, for the Jarvis song library. Sample-accurate cut via ffmpeg.

  python _trim_loop.py <input> <output.mp3> --bpm 117 --start 12.34 [--bars 8]
                                            [--bitrate 192k] [--fade 0]

8 bars 4/4 = 32 beats = 1920/bpm seconds. --fade adds a tiny equal in/out
(milliseconds) only if a loop-seam click needs taming; default 0 = clean cut.
Untracked scratch util (_-prefixed)."""
import argparse
import json
import subprocess
import sys

p = argparse.ArgumentParser()
p.add_argument("input")
p.add_argument("output")
p.add_argument("--bpm", type=float, required=True)
p.add_argument("--start", type=float, required=True, help="downbeat, seconds")
p.add_argument("--bars", type=int, default=8)
p.add_argument("--bitrate", default="192k")
p.add_argument("--fade", type=float, default=0.0, help="ms in/out fade (0=off)")
args = p.parse_args()

dur = args.bars * 4 * 60.0 / args.bpm  # 1920/bpm for 8 bars
af = []
if args.fade > 0:
    f = args.fade / 1000.0
    af = ["-af", f"afade=t=in:st=0:d={f:.4f},afade=t=out:st={dur - f:.4f}:d={f:.4f}"]

# -ss AFTER -i = accurate (decoded) output seek; -t = exact duration.
cmd = [
    "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
    "-i", args.input, "-ss", f"{args.start:.6f}", "-t", f"{dur:.6f}",
    *af, "-ar", "44100", "-ac", "2", "-c:a", "libmp3lame", "-b:a", args.bitrate,
    args.output,
]
print(f"trim: {args.input}\n  start={args.start:.3f}s  bars={args.bars}  "
      f"bpm={args.bpm}  -> dur={dur:.4f}s  -> {args.output}")
r = subprocess.run(cmd)
if r.returncode != 0:
    sys.exit(f"ffmpeg failed ({r.returncode})")

# Confirm the actual encoded duration.
probe = subprocess.run(
    ["ffprobe", "-v", "error", "-show_entries", "format=duration",
     "-of", "json", args.output],
    capture_output=True, text=True)
try:
    actual = float(json.loads(probe.stdout)["format"]["duration"])
    print(f"  OK: wrote {actual:.4f}s (target {dur:.4f}s, "
          f"delta {1000*(actual-dur):+.1f}ms)")
except Exception:
    print("  wrote (duration probe unavailable)")
