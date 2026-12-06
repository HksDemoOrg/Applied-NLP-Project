#!/usr/bin/env python3
"""
prepare_song.py — Jarvis song-library prep pipeline.

Takes one source audio file and produces a fully-prepped library entry:
  - 4 stems (drums/bass/other/vocals) via Demucs htdemucs, trimmed to an
    8-bar loop window and exported as 128kbps MP3
  - 4 per-drum sample slices (kick/snare/hihat/clap) cut from isolated
    onsets in the drum stem, exported as 96kbps MP3
  - pattern.json: hitLog in Jarvis's reference-120 musical-second schema
  - meta.json: bpm, key, loop window, stem manifest
  - index.json: appended-or-replaced root catalog entry with aliases

Usage:
    python scripts/prepare_song.py path/to/song.mp3 song_id \\
      --title "Heart of the City (Ain't No Love)" \\
      --artist "Jay-Z" \\
      --aliases "aint no love" "heart of the city"

Run from the Jarvis project root so the relative library/ path resolves.

Dependencies (install in this order; Python 3.9-3.11 recommended):
    pip install --upgrade pip
    pip install demucs librosa soundfile numpy
    # ffmpeg must also be in PATH:
    #   Windows: choco install ffmpeg  (or download from ffmpeg.org)
    #   macOS:   brew install ffmpeg
    #   Linux:   apt install ffmpeg

First Demucs invocation downloads the htdemucs model (~80MB) to
~/.cache/torch/hub/. Subsequent runs are fast.

CPU-only: ~2-5 min per 3-min song. GPU (CUDA): ~30s. Apple Silicon (MPS):
~1 min. The script does not configure devices — Demucs picks automatically.
"""

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
import librosa
import soundfile as sf

# Windows consoles default to cp1252, which can't encode the → / ✓ glyphs in
# our log lines (raises UnicodeEncodeError). Force UTF-8 stdout/stderr so the
# script runs identically on Windows; harmless no-op where UTF-8 is default.
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
if hasattr(sys.stderr, 'reconfigure'):
    sys.stderr.reconfigure(encoding='utf-8')

REFERENCE_BPM = 120
LOOP_BARS = 8  # 32 beats — matches Jarvis TIMELINE_S=16 at reference BPM 120

# Frequency bands matching Jarvis state.js BANDS so the offline transcription
# and the live mic detector share the same instrument-classification space.
BANDS_HZ = {
    'kick':  (50,   160),
    'snare': (180,  800),
    'hihat': (7000, 18000),
    'clap':  (900,  4000),
}

# Per-band cooldowns matching Jarvis state.js COOLDOWN (ms → seconds).
# Hi-hat is shorter so fast hat patterns don't get eaten.
COOLDOWN_S = {
    'kick':  0.130,
    'snare': 0.110,
    'hihat': 0.065,
    'clap':  0.110,
}


def log(stage: str, msg: str):
    print(f"[{stage}] {msg}", flush=True)


def run_demucs(input_path: Path, work_dir: Path) -> dict:
    """Run Demucs htdemucs and return {stem_name: wav_path} for the 4 stems."""
    log('demucs', f"separating {input_path.name}...")
    # --mp3: write stems via Demucs's lameenc encoder instead of torchaudio's
    # save path. torchaudio 2.11 routes WAV writes through torchcodec, which
    # isn't installed (and pins FFmpeg 4-7 vs. our 8). MP3 stems are fine here:
    # everything downstream (librosa.load, ffmpeg trim) decodes MP3 natively,
    # and the per-pad slices + stems get re-encoded to MP3 anyway.
    result = subprocess.run(
        [sys.executable, '-m', 'demucs', '-n', 'htdemucs', '--mp3',
         '-o', str(work_dir), str(input_path)],
        capture_output=True, text=True
    )
    if result.returncode != 0:
        print(result.stderr, file=sys.stderr)
        raise RuntimeError(f"demucs failed (rc={result.returncode})")

    # Demucs writes to: <work_dir>/htdemucs/<input_stem>/<stem>.mp3
    stem_dir = work_dir / 'htdemucs' / input_path.stem
    stems = {name: stem_dir / f'{name}.mp3'
             for name in ('drums', 'bass', 'other', 'vocals')}
    for name, p in stems.items():
        if not p.exists():
            raise FileNotFoundError(f"demucs output missing: {p}")
    return stems


def detect_tempo_and_beats(audio_path: Path):
    """Returns (bpm, beat_times_seconds). Beat tracking on the full mix is
    more reliable than on the drum stem alone (the latter loses harmonic
    context that helps confirm downbeats)."""
    log('tempo', f"analyzing {audio_path.name}...")
    y, sr = librosa.load(str(audio_path), sr=None, mono=True)
    tempo, beat_frames = librosa.beat.beat_track(y=y, sr=sr)
    beat_times = librosa.frames_to_time(beat_frames, sr=sr)
    # librosa 0.10+ returns tempo as an ndarray (1-element), not a scalar.
    # float() on a non-0-d array raises, so coerce via the first element.
    tempo = float(tempo) if np.ndim(tempo) == 0 else float(np.asarray(tempo).flat[0])
    # Guard: silent/degenerate input can yield tempo 0/NaN, which would
    # ZeroDivision downstream (bar_dur = 4*60/bpm in pick_loop_window).
    if not np.isfinite(tempo) or tempo <= 0:
        raise SystemExit(f"[tempo] beat tracker returned {tempo!r} — "
                         "can't derive bar length. Trim silence or check the input file.")
    return tempo, beat_times


def pick_loop_window(beat_times: np.ndarray, bpm: float,
                     drums_path: Path) -> tuple:
    """Pick an 8-bar (32-beat) section of the drum stem with stable energy.

    Avoids song intros (sparse) and outros (fading). Scores each candidate
    8-bar block by RMS energy divided by the variance of half-second
    sub-RMS values — favoring high-energy, consistent-energy regions.
    """
    bar_dur = 4 * 60 / bpm
    win_dur = LOOP_BARS * bar_dur

    if len(beat_times) < 32:
        start = float(beat_times[0]) if len(beat_times) else 0.0
        return start, start + win_dur

    y, sr = librosa.load(str(drums_path), sr=None, mono=True)

    # Restrict search to the middle ~60% of the song
    n = len(beat_times)
    search_start = max(0, n // 4)
    search_end = max(search_start + 32, int(n * 0.85))

    best_i, best_score = search_start, -np.inf
    half_sec = sr // 2
    for i in range(search_start, search_end - 32):
        t0 = beat_times[i]
        t1 = t0 + win_dur
        s0, s1 = int(t0 * sr), int(t1 * sr)
        if s1 > len(y):
            continue
        seg = y[s0:s1]
        rms = float(np.sqrt(np.mean(seg ** 2)))
        sub = [np.sqrt(np.mean(seg[j:j+half_sec] ** 2))
               for j in range(0, len(seg), half_sec)]
        score = rms / (1.0 + float(np.var(sub)))
        if score > best_score:
            best_score, best_i = score, i

    start_t = float(beat_times[best_i])
    return start_t, start_t + win_dur


def detect_drum_onsets(drums_path: Path, window: tuple, bpm: float) -> dict:
    """Per-band onset detection on the drum stem inside the loop window.

    Returns hitLog with t in reference-120 musical seconds, v in [0.2, 1.0].
    """
    log('onsets', f"transcribing drums in [{window[0]:.2f}, {window[1]:.2f}]s...")
    duration = window[1] - window[0]
    y, sr = librosa.load(str(drums_path), sr=None, mono=True,
                         offset=window[0], duration=duration)

    n_fft, hop = 1024, 256
    S = np.abs(librosa.stft(y, n_fft=n_fft, hop_length=hop))
    freqs = librosa.fft_frequencies(sr=sr, n_fft=n_fft)

    hitLog = {ch: [] for ch in BANDS_HZ}
    for band, (lo, hi) in BANDS_HZ.items():
        mask = (freqs >= lo) & (freqs <= hi)
        if not mask.any():
            continue
        band_energy = S[mask, :].sum(axis=0)
        # Onset envelope: positive derivative of log energy
        onset_env = np.maximum(0.0, np.diff(np.log1p(band_energy)))
        peak_max = float(onset_env.max()) if onset_env.size else 0.0
        if peak_max <= 0:
            continue

        # Peak picking with per-band cooldown enforced via wait=
        wait_frames = max(1, int(COOLDOWN_S[band] * sr / hop))
        peaks = librosa.util.peak_pick(
            onset_env,
            pre_max=3, post_max=3, pre_avg=5, post_avg=5,
            delta=onset_env.std() * 1.4,
            wait=wait_frames,
        )

        max_band_e = float(band_energy.max()) or 1.0
        for p in peaks:
            t_wall = p * hop / sr  # seconds within the loop window
            if t_wall >= duration:
                continue
            # Convert wall-clock-within-window → reference-120 musical seconds
            t_ref = t_wall * bpm / REFERENCE_BPM
            v = float(np.clip(band_energy[p] / max_band_e, 0.2, 1.0))
            hitLog[band].append({'t': round(t_ref, 4), 'v': round(v, 3)})

    return hitLog


def slice_drum_samples(drums_path: Path, hitLog: dict, window: tuple,
                       bpm: float, out_dir: Path, sr: int = 44100):
    """For each drum type, cut one clean ~250ms slice from a 'well-isolated'
    onset (no other-type onsets within ±30ms). Falls back to the loudest if
    nothing is isolated. This becomes the per-pad sample, so the audience
    actually hears 'the kick from that song' on subsequent pad triggers."""
    log('slice', "extracting per-drum samples...")
    duration = window[1] - window[0]
    y, _ = librosa.load(str(drums_path), sr=sr, mono=True,
                        offset=window[0], duration=duration)

    SAMPLE_LEN_S = 0.25
    ISOLATION_MS = 30

    for ch, hits in hitLog.items():
        if not hits:
            continue
        # Convert ref-120 times back to wall-clock-within-window for slicing
        hits_wall = [(h['t'] * REFERENCE_BPM / bpm, h['v']) for h in hits]

        chosen = None
        # Pass 1: look for isolated hits (no other-channel onset within ±ISOLATION_MS)
        for t_wall, _v in hits_wall:
            isolated = True
            for other_ch, other_hits in hitLog.items():
                if other_ch == ch or not other_hits:
                    continue
                for oh in other_hits:
                    oh_wall = oh['t'] * REFERENCE_BPM / bpm
                    if abs(oh_wall - t_wall) * 1000 < ISOLATION_MS:
                        isolated = False
                        break
                if not isolated:
                    break
            if isolated:
                chosen = t_wall
                break

        # Pass 2 fallback: loudest hit, regardless of isolation
        if chosen is None:
            chosen = max(hits_wall, key=lambda x: x[1])[0]

        # Cut: start 5ms before the onset, length SAMPLE_LEN_S
        s0 = max(0, int((chosen - 0.005) * sr))
        s1 = min(len(y), int((chosen + SAMPLE_LEN_S) * sr))
        slice_y = np.array(y[s0:s1], dtype=np.float32, copy=True)

        # 10ms linear fade-out to avoid the slice clicking at the end
        fade_len = min(int(0.01 * sr), len(slice_y) // 4)
        if fade_len > 0:
            slice_y[-fade_len:] *= np.linspace(1.0, 0.0, fade_len)

        out_wav = out_dir / f'{ch}_sample.wav'
        sf.write(str(out_wav), slice_y, sr, subtype='PCM_16')


def ffmpeg_trim(src: Path, dst: Path, start: float, end: float,
                bitrate: str = '128k'):
    """Trim src to [start, end] seconds and encode as MP3 at the given bitrate."""
    subprocess.run([
        'ffmpeg', '-y', '-hide_banner', '-loglevel', 'error',
        '-ss', f'{start:.3f}', '-to', f'{end:.3f}',
        '-i', str(src),
        '-codec:a', 'libmp3lame', '-b:a', bitrate,
        str(dst),
    ], check=True)


def ffmpeg_wav_to_mp3(src: Path, dst: Path, bitrate: str = '96k'):
    subprocess.run([
        'ffmpeg', '-y', '-hide_banner', '-loglevel', 'error',
        '-i', str(src),
        '-codec:a', 'libmp3lame', '-b:a', bitrate,
        str(dst),
    ], check=True)


def update_index(library_root: Path, song_id: str, title: str, artist: str,
                 aliases: list, bpm: float):
    """Insert or replace the song's entry in library/index.json, sorted by title."""
    index_path = library_root / 'index.json'
    if index_path.exists():
        with open(index_path, 'r', encoding='utf-8') as f:
            index = json.load(f)
    else:
        index = {'version': 'jarvis-library-v1', 'songs': []}

    index['songs'] = [s for s in index.get('songs', []) if s.get('id') != song_id]
    index['songs'].append({
        'id': song_id,
        'title': title,
        'artist': artist,
        'aliases': aliases,
        'bpm': round(bpm, 2),
        'path': f'songs/{song_id}/',
    })
    index['songs'].sort(key=lambda s: s.get('title', '').lower())

    with open(index_path, 'w', encoding='utf-8') as f:
        json.dump(index, f, indent=2, ensure_ascii=False)


def main():
    ap = argparse.ArgumentParser(
        description='Prepare one source MP3 into a Jarvis library entry.',
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    ap.add_argument('input', type=Path, help='Source audio file (mp3/wav/m4a)')
    ap.add_argument('song_id', help='Library ID, e.g. heart_of_the_city')
    ap.add_argument('--title', default=None,
                    help='Display title (default: derived from filename)')
    ap.add_argument('--artist', default='Unknown',
                    help='Artist name (default: Unknown)')
    ap.add_argument('--aliases', nargs='*', default=[],
                    help='Voice aliases the LLM should recognize')
    ap.add_argument('--library-root', type=Path, default=Path('library'),
                    help='Library root dir (default: library/)')
    ap.add_argument('--start', type=float, default=None,
                    help='Manual loop-window start in seconds (skips auto-pick)')
    ap.add_argument('--bpm', type=float, default=None,
                help='Manual BPM override (when librosa half/doubles, common in hip-hop)')
    ap.add_argument('--keep-work', action='store_true',
                    help="Don't delete intermediate WAVs (for debugging)")
    args = ap.parse_args()

    if not args.input.exists():
        sys.exit(f"input not found: {args.input}")

    work_dir = args.library_root / '_work' / args.song_id
    out_dir = args.library_root / 'songs' / args.song_id
    work_dir.mkdir(parents=True, exist_ok=True)
    out_dir.mkdir(parents=True, exist_ok=True)

    # 1. Stems
    stems = run_demucs(args.input, work_dir)

    # 2. Tempo + beat grid (from full mix — more reliable than drums-only)
    

    detected_bpm, beat_times = detect_tempo_and_beats(args.input)
    if args.bpm is not None:
        bpm = args.bpm
        log('tempo', f"{detected_bpm:.1f} detected, overriding to {bpm:.1f} via --bpm")
    else:
        bpm = detected_bpm
        log('tempo', f"{bpm:.1f} BPM, {len(beat_times)} beats detected")

    # 3. Loop window
    if args.start is not None:
        loop_start = float(args.start)
    else:
        loop_start, _ = pick_loop_window(beat_times, bpm, stems['drums'])

    # Snap to nearest detected beat for a clean downbeat
    if len(beat_times):
        loop_start = float(
            beat_times[int(np.argmin(np.abs(beat_times - loop_start)))]
        )
    loop_end = loop_start + LOOP_BARS * 4 * 60 / bpm
    log('loop', f"{loop_start:.3f}s → {loop_end:.3f}s ({loop_end - loop_start:.3f}s)")

    # 4. Transcription
    hitLog = detect_drum_onsets(stems['drums'], (loop_start, loop_end), bpm)
    total = sum(len(v) for v in hitLog.values())
    breakdown = ' '.join(f"{ch}={len(hits)}" for ch, hits in hitLog.items())
    log('transcribed', f"{total} hits  {breakdown}")

    # 5. Per-drum sample slices
    slice_drum_samples(stems['drums'], hitLog, (loop_start, loop_end), bpm, work_dir)

    # 6. Trim + convert all four stems to MP3 inside out_dir
    log('export', "writing stems + samples + JSON...")
    for stem_name, stem_path in stems.items():
        ffmpeg_trim(stem_path, out_dir / f'{stem_name}.mp3', loop_start, loop_end)

    # 7. Convert per-drum sample WAVs to MP3
    for ch in BANDS_HZ:
        wav = work_dir / f'{ch}_sample.wav'
        if wav.exists():
            ffmpeg_wav_to_mp3(wav, out_dir / f'{ch}_sample.mp3')

    # 8. meta.json
    title = args.title or args.input.stem.replace('_', ' ').title()
    meta = {
        'id': args.song_id,
        'title': title,
        'artist': args.artist,
        'aliases': args.aliases,
        'bpm': round(bpm, 2),
        'duration': round(loop_end - loop_start, 3),
        'loop_window': {'start': round(loop_start, 3),
                        'end':   round(loop_end, 3)},
        'stems': list(stems.keys()),
    }
    with open(out_dir / 'meta.json', 'w', encoding='utf-8') as f:
        json.dump(meta, f, indent=2, ensure_ascii=False)

    # 9. pattern.json
    pattern = {
        'id': args.song_id,
        'bpm': round(bpm, 2),
        'reference_bpm': REFERENCE_BPM,
        'hitLog': hitLog,
    }
    with open(out_dir / 'pattern.json', 'w', encoding='utf-8') as f:
        json.dump(pattern, f, indent=2, ensure_ascii=False)

    # 10. Append to root index.json
    update_index(args.library_root, args.song_id, title,
                 args.artist, args.aliases, bpm)

    # 11. Cleanup
    if not args.keep_work:
        shutil.rmtree(work_dir, ignore_errors=True)

    print()
    print(f"✓ done. library/songs/{args.song_id}/  ({total} hits @ {bpm:.1f} BPM)")
    print(f"   stems: {', '.join(meta['stems'])}")
    print(f"   loop:  {loop_end - loop_start:.2f}s wall-clock")


if __name__ == '__main__':
    main()
