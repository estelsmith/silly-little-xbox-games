#!/usr/bin/env python3
"""Build anonymous reference/candidate audio pairs for a blind audio judge, score them, and audit banks.

Mirrors `blind_pairs.py` for Pillar 4 (Audio, Music & Soundscape Parity):
- `build`: Normalizes both clips to equal loudness, puts them in random A/B order in anonymous
  `pair-N.mp3` files, and adds original-vs-original controls plus one trap pair (a reference against
  a muffled copy of itself). The key stays outside `--pairs-dir`.
- `score`: Checks the controls (>= 80) and the trap (<= 60, proves the judge can hear), then gives
  the blind score and a verdict. Exits 1 unless the verdict is TARGET MET.
- `audit`: Objective sweep over the compiled bank and over recordings of the running game's output.
  Exits 1 while any P0/P1 remains or when no combat recording was given (unless `--bank-only`).
- `stitch`: Concatenate or pace a sequence of clips with configurable gaps or cadence for clean A/B
  pair preparation.

Requires ffmpeg (auto-discovers mise/homebrew/PATH).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import random
import re
import shutil
import struct
import subprocess
from pathlib import Path
from typing import Any

MIN_CONTROL_SCORE = 80
MAX_TRAP_SCORE = 60
DEFAULT_FLOOR = 88
MIN_PAIR_SCORE = 70
# Bank checks. A gun needs body (120-500 Hz) or it is a click over a sub thump, i.e. a knock.
GUN_WEAPON_TOKEN = (
    r"(?:ar|smg|hmg|lmg|dmr|shotgun|revolver|sniper|rifle|pistol|minigun|carbine|handgun|magnum|"
    r"machinegun|machine-gun|gun)"
)
GUN_SHOT = re.compile(
    rf"(?:^|-)gunshot(?:-\d+)?$|(?:^|-){GUN_WEAPON_TOKEN}(?:-(?:fire|shot|blast|burst))?(?:-\d+)?$"
)
NON_GUN_ABILITY = re.compile(
    r"(?:^|-)(?:emp|amp|plasma-blast|fireball|slap|ice|frost|sonic|acid|magic|arcane|"
    r"laser-blast|energy-blast|spell|ability|ult|ultimate|grenade|rocket|missile|bomb|mortar)(?:-|$)"
)
GUN_FOLEY = re.compile(r"reload|mag-(in|out)|bolt|pump|shell-insert|dry-fire|casing")


def is_gun_shot(clip_id: str) -> bool:
    return bool(
        GUN_SHOT.search(clip_id)
        and not GUN_FOLEY.search(clip_id)
        and not NON_GUN_ABILITY.search(clip_id)
    )
MIN_GUN_BODY_PCT = 15.0
MAX_GUN_SUB_PCT = 50.0
MAX_STEP_CLICK_PCT = 50.0
# Runtime checks on the recorded output.
MAX_TRUE_PEAK_DB = -1.0
COMBAT_LUFS = (-21.0, -14.0)
MAX_MUSIC_STARTS_PER_MIN = 4.0
PAIR_MAX_CLIP_SEC = 6.0
PAIR_GAP_SEC = 0.8
PAIR_TARGET_LUFS = -16.0
PAIR_SAMPLE_RATE = 44100
PAIR_BITRATE_KBPS = 192
DEFAULT_LOWPASS_WARN_HZ = 8000


def resolve_ffmpeg() -> str:
    env_bin = os.environ.get("FFMPEG_BIN", "").strip()
    candidates: list[str] = []
    if env_bin:
        candidates.append(env_bin)
    home = Path.home()
    mise_dir = home / ".local/share/mise/installs/ffmpeg"
    if mise_dir.is_dir():
        for sub in sorted(mise_dir.iterdir(), reverse=True):
            candidates.append(str(sub / ".mise-bins/ffmpeg"))
            candidates.append(str(sub / "bin/ffmpeg"))
            candidates.append(str(sub / "ffmpeg"))
    candidates.extend(
        [
            str(home / ".local/share/mise/shims/ffmpeg"),
            "/opt/homebrew/bin/ffmpeg",
            "/usr/local/bin/ffmpeg",
            "/usr/bin/ffmpeg",
        ]
    )
    for cand in candidates:
        if os.path.isfile(cand) and os.access(cand, os.X_OK):
            return cand
    found = shutil.which("ffmpeg")
    if found:
        return found
    raise SystemExit("ffmpeg not found on PATH or in mise/homebrew locations")


def decode_mono_f32(ffmpeg_bin: str, path: Path, max_sec: float | None = None) -> list[float]:
    cmd = [ffmpeg_bin, "-hide_banner", "-loglevel", "error", "-i", str(path)]
    if max_sec is not None:
        cmd.extend(["-t", f"{max_sec:.3f}"])
    cmd.extend(["-ac", "1", "-ar", str(PAIR_SAMPLE_RATE), "-f", "f32le", "-"])
    proc = subprocess.run(cmd, capture_output=True, check=True)
    raw = proc.stdout
    count = len(raw) // 4
    if count == 0:
        return []
    return list(struct.unpack(f"<{count}f", raw[: count * 4]))


def decode_native_clipped_count(ffmpeg_bin: str, path: Path) -> tuple[int, float]:
    cmd = [
        ffmpeg_bin,
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(path),
        "-f",
        "f32le",
        "-",
    ]
    proc = subprocess.run(cmd, capture_output=True, check=True)
    raw = proc.stdout
    count = len(raw) // 4
    if count == 0:
        return 0, -120.0
    samples = struct.unpack(f"<{count}f", raw[: count * 4])
    clipped = 0
    peak = 0.0
    for s in samples:
        a = abs(s)
        if a > peak:
            peak = a
        if a >= 0.999:
            clipped += 1
    peak_db = 20.0 * math.log10(peak) if peak > 1e-12 else -120.0
    return clipped, round(peak_db, 2)


def compute_lead_in_ms(samples: list[float], threshold_db: float = -40.0) -> float:
    if not samples:
        return 0.0
    thresh = 10.0 ** (threshold_db / 20.0)
    for idx, s in enumerate(samples):
        if abs(s) >= thresh:
            return round((idx / PAIR_SAMPLE_RATE) * 1000.0, 1)
    return round((len(samples) / PAIR_SAMPLE_RATE) * 1000.0, 1)


def step_click_pct(samples: list[float]) -> float:
    """Share of the energy above 300 Hz that sits in the loudest 10 ms. High = one tick, not a step."""
    alpha = 1.0 / (1.0 + 2.0 * math.pi * 300.0 / PAIR_SAMPLE_RATE)
    for _ in range(2):
        prev_in = prev_out = 0.0
        out: list[float] = []
        for s in samples:
            prev_out = alpha * (prev_out + s - prev_in)
            prev_in = s
            out.append(prev_out)
        samples = out
    window = PAIR_SAMPLE_RATE // 100
    total = running = best = 0.0
    for i, s in enumerate(samples):
        total += s * s
        running += s * s - (samples[i - window] ** 2 if i >= window else 0.0)
        best = max(best, running)
    return round(100.0 * best / total, 1) if total > 0 else 0.0


def measure_recording(ffmpeg_bin: str, path: Path) -> dict[str, float]:
    """Integrated loudness and true peak of a recording of the running game."""
    cmd = [ffmpeg_bin, "-hide_banner", "-nostats", "-i", str(path), "-af", "ebur128=peak=true", "-f", "null", "-"]
    text = subprocess.run(cmd, capture_output=True, check=True, text=True).stderr
    idx = text.rfind("Summary:")
    summary = text[idx:] if idx != -1 else ""
    lufs = re.search(r"I:\s*(-?[\d.]+) LUFS", summary)
    peak = re.search(r"Peak:\s*(-?[\d.]+) dBFS", summary)
    if not lufs or not peak:
        raise SystemExit(f"could not measure {path}; is it silent?")
    return {"integratedLufs": float(lufs[1]), "truePeakDb": float(peak[1])}


def measure_integrated_lufs(ffmpeg_bin: str, path: Path, max_sec: float | None = None) -> float | None:
    """Measure K-weighted integrated LUFS via ebur128; returns None if undefined/gated (< 0.4s)."""
    cmd = [ffmpeg_bin, "-hide_banner", "-nostats", "-i", str(path)]
    if max_sec is not None:
        cmd.extend(["-t", f"{max_sec:.3f}"])
    cmd.extend(["-af", "ebur128=peak=true", "-f", "null", "-"])
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        return None
    text = proc.stderr
    idx = text.rfind("Summary:")
    if idx == -1:
        return None
    summary = text[idx:]
    match = re.search(r"I:\s*(-?[\d.]+)\s*LUFS", summary)
    if not match:
        return None
    lufs = float(match.group(1))
    # ffmpeg ebur128 outputs -70.0 LUFS when clip is silent or below the 400 ms gating window.
    if not math.isfinite(lufs) or lufs <= -69.5:
        return None
    return lufs


def _fft_radix2(re_vals: list[float], im_vals: list[float]) -> None:
    """In-place iterative Cooley-Tukey radix-2 FFT (zero external deps)."""
    n = len(re_vals)
    j = 0
    for i in range(1, n):
        bit = n >> 1
        while j & bit:
            j ^= bit
            bit >>= 1
        j ^= bit
        if i < j:
            re_vals[i], re_vals[j] = re_vals[j], re_vals[i]
            im_vals[i], im_vals[j] = im_vals[j], im_vals[i]

    length = 2
    while length <= n:
        half = length >> 1
        angle = -2.0 * math.pi / length
        w_re = math.cos(angle)
        w_im = math.sin(angle)
        for start in range(0, n, length):
            cur_re = 1.0
            cur_im = 0.0
            for k in range(half):
                u_re = re_vals[start + k]
                u_im = im_vals[start + k]
                v_idx = start + k + half
                v_re = re_vals[v_idx] * cur_re - im_vals[v_idx] * cur_im
                v_im = re_vals[v_idx] * cur_im + im_vals[v_idx] * cur_re
                re_vals[start + k] = u_re + v_re
                im_vals[start + k] = u_im + v_im
                re_vals[v_idx] = u_re - v_re
                im_vals[v_idx] = u_im - v_im
                next_re = cur_re * w_re - cur_im * w_im
                cur_im = cur_re * w_im + cur_im * w_re
                cur_re = next_re
        length <<= 1


def compute_spectrum(samples: list[float]) -> dict[str, Any]:
    """Welch-averaged Hann-windowed power spectrum across 2048-sample frames."""
    n = len(samples)
    if n == 0:
        return {
            "durationSec": 0.0,
            "rmsDb": -120.0,
            "bandsPct": {"20-120": 0.0, "120-500": 0.0, "500-2.5k": 0.0, "2.5k-8k": 0.0, "8k-20k": 0.0},
            "centroidHz": 0,
            "rolloff90Hz": 0,
        }

    sum_sq = sum(s * s for s in samples)
    rms = math.sqrt(sum_sq / n)
    rms_db = round(20.0 * math.log10(rms), 1) if rms > 1e-12 else -120.0

    fft_size = 2048
    hop = 1024
    half = fft_size // 2
    window = [0.5 * (1.0 - math.cos(2.0 * math.pi * i / (fft_size - 1))) for i in range(fft_size)]
    power = [0.0] * (half + 1)
    frames = 0

    if n < fft_size:
        padded = samples + [0.0] * (fft_size - n)
        starts = [0]
        src = padded
    else:
        starts = list(range(0, n - fft_size + 1, hop))
        # Cap analyzed frames to keep long loops fast (~10s max)
        if len(starts) > 400:
            step = max(1, len(starts) // 400)
            starts = starts[::step]
        src = samples

    for st in starts:
        re_vals = [src[st + i] * window[i] for i in range(fft_size)]
        im_vals = [0.0] * fft_size
        _fft_radix2(re_vals, im_vals)
        for k in range(half + 1):
            power[k] += re_vals[k] * re_vals[k] + im_vals[k] * im_vals[k]
        frames += 1

    total = sum(power)
    if total <= 1e-20:
        return {
            "durationSec": round(n / PAIR_SAMPLE_RATE, 3),
            "rmsDb": rms_db,
            "bandsPct": {"20-120": 0.0, "120-500": 0.0, "500-2.5k": 0.0, "2.5k-8k": 0.0, "8k-20k": 0.0},
            "centroidHz": 0,
            "rolloff90Hz": 0,
        }

    bin_hz = PAIR_SAMPLE_RATE / fft_size
    bands = {"20-120": 0.0, "120-500": 0.0, "500-2.5k": 0.0, "2.5k-8k": 0.0, "8k-20k": 0.0}
    weighted_freq = 0.0
    cum = 0.0
    rolloff90 = 0
    rolloff_target = 0.90 * total

    for k, p in enumerate(power):
        freq = k * bin_hz
        weighted_freq += freq * p
        cum += p
        if rolloff90 == 0 and cum >= rolloff_target:
            rolloff90 = int(round(freq))
        if 20.0 <= freq < 120.0:
            bands["20-120"] += p
        elif 120.0 <= freq < 500.0:
            bands["120-500"] += p
        elif 500.0 <= freq < 2500.0:
            bands["500-2.5k"] += p
        elif 2500.0 <= freq < 8000.0:
            bands["2.5k-8k"] += p
        elif 8000.0 <= freq <= 20000.0:
            bands["8k-20k"] += p

    return {
        "durationSec": round(n / PAIR_SAMPLE_RATE, 3),
        "rmsDb": rms_db,
        "bandsPct": {k: round((v / total) * 100.0, 1) for k, v in bands.items()},
        "centroidHz": int(round(weighted_freq / total)),
        "rolloff90Hz": rolloff90,
    }


def _rms_norm_filter(samples: list[float], target_rms_db: float = -16.0) -> str:
    """Fallback linear gain + soft ceiling limiter for ultra-short (< 0.4s) clips."""
    if not samples:
        return "alimiter=limit=0.89:level=false:attack=2:release=40"
    rms = math.sqrt(sum(s * s for s in samples) / len(samples))
    peak = max(abs(s) for s in samples)
    if rms <= 1e-6 or peak <= 1e-6:
        return "alimiter=limit=0.89:level=false:attack=2:release=40"
    rms_db = 20.0 * math.log10(rms)
    peak_db = 20.0 * math.log10(peak)
    # Match RMS cleanly without slamming peaks more than +4 dB into the soft limiter
    gain_db = min(target_rms_db - rms_db, -1.5 - peak_db + 4.0)
    gain_db = max(-24.0, min(24.0, gain_db))
    return f"volume={gain_db:.2f}dB,alimiter=limit=0.89:level=false:attack=2:release=40"


def _lufs_norm_filter(
    ffmpeg_bin: str,
    path: Path,
    samples: list[float],
    max_sec: float,
    target_lufs: float = PAIR_TARGET_LUFS,
) -> str:
    """K-weighted integrated LUFS gain + soft limiter; falls back to RMS only for < 0.4s clips."""
    if not samples:
        return "alimiter=limit=0.89:level=false:attack=2:release=40"
    peak = max(abs(s) for s in samples)
    if peak <= 1e-6:
        return "alimiter=limit=0.89:level=false:attack=2:release=40"
    dur_sec = len(samples) / PAIR_SAMPLE_RATE
    if dur_sec >= 0.4:
        lufs = measure_integrated_lufs(ffmpeg_bin, path, max_sec=max_sec)
        if lufs is not None:
            peak_db = 20.0 * math.log10(peak)
            gain_db = min(target_lufs - lufs, -1.5 - peak_db + 4.0)
            gain_db = max(-24.0, min(24.0, gain_db))
            return f"volume={gain_db:.2f}dB,alimiter=limit=0.89:level=false:attack=2:release=40"
    return _rms_norm_filter(samples, target_rms_db=target_lufs)


def stitch_pair(
    ffmpeg_bin: str,
    clip_a: Path,
    clip_b: Path,
    out: Path,
    max_sec: float,
    gap_sec: float,
) -> tuple[dict[str, Any], dict[str, Any]]:
    samples_a = decode_mono_f32(ffmpeg_bin, clip_a, max_sec=max_sec)
    samples_b = decode_mono_f32(ffmpeg_bin, clip_b, max_sec=max_sec)
    spec_a = compute_spectrum(samples_a)
    spec_b = compute_spectrum(samples_b)

    norm_a = _lufs_norm_filter(ffmpeg_bin, clip_a, samples_a, max_sec=max_sec, target_lufs=PAIR_TARGET_LUFS)
    norm_b = _lufs_norm_filter(ffmpeg_bin, clip_b, samples_b, max_sec=max_sec, target_lufs=PAIR_TARGET_LUFS)

    fmt = f"aformat=sample_fmts=fltp:sample_rates={PAIR_SAMPLE_RATE}:channel_layouts=stereo"
    graph = (
        f"[0:a]atrim=duration={max_sec:.3f},asetpts=PTS-STARTPTS,{norm_a},{fmt}[a];"
        f"anullsrc=r={PAIR_SAMPLE_RATE}:cl=stereo,atrim=duration={gap_sec:.3f},asetpts=PTS-STARTPTS[gap];"
        f"[1:a]atrim=duration={max_sec:.3f},asetpts=PTS-STARTPTS,{norm_b},{fmt}[b];"
        f"[a][gap][b]concat=n=3:v=0:a=1[out]"
    )
    subprocess.run(
        [
            ffmpeg_bin,
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-i",
            str(clip_a),
            "-i",
            str(clip_b),
            "-filter_complex",
            graph,
            "-map",
            "[out]",
            "-c:a",
            "libmp3lame",
            "-b:a",
            f"{PAIR_BITRATE_KBPS}k",
            "-write_xing",
            "1",
            "-map_metadata",
            "-1",
            str(out),
        ],
        check=True,
    )
    return spec_a, spec_b


def parse_json_payload(raw_text: str) -> Any:
    text = raw_text.strip()
    fence = re.match(r"^```(?:json)?\s*\n(.*?)\n```\s*$", text, re.DOTALL | re.IGNORECASE)
    if fence:
        text = fence.group(1).strip()
    return json.loads(text)


def is_valid_score(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and 0 <= value <= 100


def build(args: argparse.Namespace) -> None:
    ffmpeg_bin = resolve_ffmpeg()
    pairs_dir = Path(args.pairs_dir).resolve()
    key_path = Path(args.key).resolve()
    if key_path.is_relative_to(pairs_dir):
        raise SystemExit("--key must be outside --pairs-dir so the judge cannot see it")
    if pairs_dir.exists() and any(pairs_dir.iterdir()):
        raise SystemExit(f"{pairs_dir} is not empty; use a new directory for each round")

    raw_clips = json.loads(Path(args.clips).read_text())
    entries: list[dict[str, Any]] = []
    for item in raw_clips:
        if "ref" not in item or "candidate" not in item:
            raise SystemExit("each --clips entry must include 'ref' and 'candidate'")
        entries.append(
            {
                "kind": "candidate",
                "first": item["ref"],
                "second": item["candidate"],
                **({"label": item["label"]} if "label" in item else {}),
            }
        )
    if not entries:
        raise SystemExit("--clips contains no pairs")
    for ref_a, ref_b in args.control:
        if Path(ref_a).resolve() == Path(ref_b).resolve():
            raise SystemExit("a control needs two different original reference audio clips")
        entries.append({"kind": "control", "first": ref_a, "second": ref_b})
    # A judge that cannot hear (or guesses from context) will not spot the muffled copy.
    trap = key_path.parent / f"{key_path.stem}-trap.wav"
    trap.parent.mkdir(parents=True, exist_ok=True)
    trap_ref = args.control[0][0]
    if not Path(trap_ref).is_file():
        raise SystemExit(f"missing audio clip: {trap_ref}")
    subprocess.run(
        [ffmpeg_bin, "-v", "error", "-y", "-i", trap_ref, "-af", "lowpass=f=500,lowpass=f=500", str(trap)],
        check=True,
    )
    entries.append({"kind": "trap", "first": trap_ref, "second": str(trap)})

    try:
        for entry in entries:
            for side in ("first", "second"):
                if not Path(entry[side]).is_file():
                    raise SystemExit(f"missing audio clip: {entry[side]}")

        random.shuffle(entries)
        pairs_dir.mkdir(parents=True, exist_ok=True)
        key_path.parent.mkdir(parents=True, exist_ok=True)
        key: dict[str, dict[str, Any]] = {}
        files: list[str] = []

        for index, entry in enumerate(entries, start=1):
            name = f"pair-{index}"
            out_file = pairs_dir / f"{name}.mp3"
            swapped = random.random() < 0.5
            sides = ("second", "first") if swapped else ("first", "second")
            spec_a, spec_b = stitch_pair(
                ffmpeg_bin,
                Path(entry[sides[0]]),
                Path(entry[sides[1]]),
                out_file,
                max_sec=args.max_clip_sec,
                gap_sec=args.gap_sec,
            )
            files.append(str(out_file))
            key[name] = {
                **entry,
                "pairAudio": str(out_file),
                "swapped": swapped,
                "firstSpectrum": spec_b if swapped else spec_a,
                "secondSpectrum": spec_a if swapped else spec_b,
            }
    finally:
        trap.unlink(missing_ok=True)

    key_path.write_text(json.dumps(key, indent=2) + "\n")
    print(
        json.dumps(
            {
                "pairsDir": str(pairs_dir),
                "pairs": len(key),
                "files": files,
                "key": str(key_path),
            },
            indent=2,
        )
    )


def score(args: argparse.Namespace) -> None:
    key_path = Path(args.key)
    scores_path = Path(args.scores)
    if not key_path.is_file():
        raise SystemExit(f"missing key file: {key_path}")
    if not scores_path.is_file():
        raise SystemExit(f"missing scores file: {scores_path}")

    key = json.loads(key_path.read_text())
    if not isinstance(key, dict) or not key:
        raise SystemExit("key must be a non-empty JSON object")

    raw_scores_text = scores_path.read_text().strip()
    if re.search(r"\bCANNOT\s+HEAR\b", raw_scores_text, re.IGNORECASE):
        try:
            maybe_json = parse_json_payload(raw_scores_text)
        except json.JSONDecodeError:
            maybe_json = None
        if not isinstance(maybe_json, list):
            result = {
                "verdict": "NOT VERIFIED BY EAR",
                "reason": raw_scores_text,
                "problems": ["judge reported CANNOT HEAR; audio could not be auditioned"],
                "floor": args.floor,
                "controls": [],
                "traps": [],
                "blindScore": None,
                f"pairsBelow{MIN_PAIR_SCORE}": [],
                "worstFirst": [],
            }
            print(json.dumps(result, indent=2))
            return

    try:
        rows = parse_json_payload(raw_scores_text)
    except json.JSONDecodeError as exc:
        raise SystemExit(f"scores file is not valid JSON: {exc}") from exc
    if not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows):
        raise SystemExit("scores must be a JSON array of objects")

    scores: dict[str, dict[str, Any]] = {}
    for row in rows:
        if "pair" not in row or "overall" not in row:
            raise SystemExit("each score row must include 'pair' and 'overall'")
        pair_name = Path(str(row["pair"])).stem
        scores[pair_name] = row

    if len(rows) != len(scores) or set(scores) != set(key):
        raise SystemExit("scores must cover every pair exactly once")
    for name, row in scores.items():
        if not is_valid_score(row["overall"]):
            raise SystemExit(f"{name}: overall must be a number between 0 and 100")

    controls = [scores[n]["overall"] for n, e in key.items() if e.get("kind") == "control"]
    if not controls:
        raise SystemExit("key contains no control pairs")
    if len(controls) < 2 and not args.allow_single_control:
        raise SystemExit(
            f"key contains only {len(controls)} control pair; at least 2 controls are required "
            "(pass --allow-single-control to override)"
        )

    traps = [scores[n]["overall"] for n, e in key.items() if e.get("kind") == "trap"]

    pairs_out: list[dict[str, Any]] = []
    for name, entry in key.items():
        if entry.get("kind") != "candidate":
            continue
        row = scores[name]
        ref_spec = entry.get("firstSpectrum", {})
        cand_spec = entry.get("secondSpectrum", {})
        item: dict[str, Any] = {
            "pair": name,
            **({"label": entry["label"]} if "label" in entry else {}),
            "pairAudio": entry.get("pairAudio"),
            "ref": entry["first"],
            "candidate": entry["second"],
            "overall": row["overall"],
        }
        item["candidateIs"] = "A" if entry.get("swapped") else "B"
        if row.get("weaker") in ("A", "B", "same"):
            item["candidateJudgedWeaker"] = row["weaker"] == item["candidateIs"]
        item["differences"] = row.get("differences", [])
        item["spectralComparison"] = {
            "refAir8k20kPct": ref_spec.get("bandsPct", {}).get("8k-20k"),
            "candAir8k20kPct": cand_spec.get("bandsPct", {}).get("8k-20k"),
            "refCentroidHz": ref_spec.get("centroidHz"),
            "candCentroidHz": cand_spec.get("centroidHz"),
            "refRolloff90Hz": ref_spec.get("rolloff90Hz"),
            "candRolloff90Hz": cand_spec.get("rolloff90Hz"),
        }
        pairs_out.append(item)

    if not pairs_out:
        raise SystemExit("key contains no candidate pairs")

    pairs_out.sort(key=lambda item: item["overall"])
    problems = []
    if min(controls) < MIN_CONTROL_SCORE:
        problems.append(f"a control scored below {MIN_CONTROL_SCORE}")
    if not traps or max(traps) > MAX_TRAP_SCORE:
        problems.append("the judge did not notice a heavily muffled copy, so it probably cannot hear")
    blind = round(sum(p["overall"] for p in pairs_out) / len(pairs_out), 1)
    weak = [p["pair"] for p in pairs_out if p["overall"] < MIN_PAIR_SCORE]
    if problems:
        verdict = "INVALID ROUND"
    elif blind >= args.floor and not weak:
        verdict = "TARGET MET"
    else:
        verdict = "NOT MET"
    result = {
        "verdict": verdict,
        "problems": problems,
        "floor": args.floor,
        "controls": controls,
        "traps": traps,
        "blindScore": None if problems else blind,
        f"pairsBelow{MIN_PAIR_SCORE}": weak,
        "worstFirst": pairs_out,
    }
    print(json.dumps(result, indent=2))
    if verdict != "TARGET MET":
        raise SystemExit(f"{verdict}: audio must not be reported as done")


BLOCKING_DEFECTS = (
    "runtime",
    "missingCompiled",
    "clipped",
    "crossGroupClones",
    "leadInOver20ms",
    "hollowGuns",
    "clickyFootsteps",
    "gunFoleyAsLoudAsGuns",
)


def audit_runtime(
    ffmpeg_bin: str, args: argparse.Namespace, music_ids: set[str]
) -> tuple[list[dict[str, Any]], list[str]]:
    """Peak, loudness and music-restart rate of recordings made by `yarn audio:record` (`scripts/audio/recordRuntime.ts`)."""
    rows: list[dict[str, Any]] = []
    defects: list[str] = []
    if not args.combat and not args.bank_only:
        defects.append("no --combat recording: clip files cannot show what the mix does in a fight")
    for kind, raw in [("combat", p) for p in args.combat] + [("other", p) for p in args.recording]:
        path = Path(raw)
        row: dict[str, Any] = {"file": path.name, "kind": kind, **measure_recording(ffmpeg_bin, path)}
        rows.append(row)
        if row["truePeakDb"] > MAX_TRUE_PEAK_DB:
            defects.append(f"{path.name}: true peak {row['truePeakDb']} dBFS is over {MAX_TRUE_PEAK_DB}")
        low, high = COMBAT_LUFS
        if kind == "combat" and not low <= row["integratedLufs"] <= high:
            defects.append(f"{path.name}: {row['integratedLufs']} LUFS is outside {low}..{high}")
        log_path = path.with_suffix(".json")
        if not log_path.is_file():
            defects.append(f"{path.name}: no {log_path.name} play log next to it")
            continue
        log = json.loads(log_path.read_text())
        starts = sum(
            1
            for e in log.get("starts", [])
            if (e.get("id") in music_ids if music_ids else "music" in str(e.get("id", "")))
        )
        row["musicStarts"] = starts
        # Two starts are a normal change of track however short the recording is.
        if starts > max(2.0, MAX_MUSIC_STARTS_PER_MIN * log["durationSec"] / 60.0):
            defects.append(f"{path.name}: music started {starts} times in {log['durationSec']} s")
    return rows, defects


def audit(args: argparse.Namespace) -> None:
    """Objective forensic sweep over a game's audio.json manifest and compiled MP3s."""
    ffmpeg_bin = resolve_ffmpeg()
    repo_root = Path(args.repo_root).resolve()
    game_id = args.game
    manifest_path = repo_root / "assets-src" / game_id / "audio.json"
    out_dir = repo_root / "src" / "games" / game_id / "assets" / "audio"

    if not manifest_path.is_file():
        raise SystemExit(f"missing manifest: {manifest_path}")
    manifest = json.loads(manifest_path.read_text())
    clips = manifest.get("clips", [])
    music_ids = {entry["id"] for entry in clips if entry.get("kind") == "music" and "id" in entry}

    # 1. Detect cloned raw source WAVs across distinct groups / ungrouped clip IDs
    src_hashes: dict[str, list[dict[str, Any]]] = {}
    lowpass_flagged: list[dict[str, Any]] = []
    without_generator: list[str] = []
    missing_compiled: list[dict[str, str]] = []
    clipped_clips: list[dict[str, Any]] = []
    lead_in_flagged: list[dict[str, Any]] = []
    muffled_sfx: list[dict[str, Any]] = []
    per_clip: list[dict[str, Any]] = []
    hollow_guns: list[dict[str, Any]] = []
    clicky_steps: list[dict[str, Any]] = []

    sub_bass_exempt = ("heartbeat", "rumble", "sub", "thunder", "engine", "mud", "generator", "shutoff")

    for entry in clips:
        cid = entry["id"]
        kind = entry["kind"]
        group = entry.get("group") or cid
        gain = float(entry.get("gain", 1.0))
        src_path = manifest_path.parent / entry["source"]
        mp3_path = out_dir / f"{cid}.mp3"

        if "generator" not in entry:
            without_generator.append(cid)

        if src_path.is_file():
            h = hashlib.sha256(src_path.read_bytes()).hexdigest()[:16]
            src_hashes.setdefault(h, []).append({"id": cid, "group": group, "source": entry["source"]})

        lp = entry.get("lowpassHz")
        if kind == "sfx" and isinstance(lp, (int, float)) and lp <= DEFAULT_LOWPASS_WARN_HZ:
            if not any(tok in cid for tok in sub_bass_exempt):
                lowpass_flagged.append({"id": cid, "lowpassHz": lp})

        if not mp3_path.is_file():
            missing_compiled.append({"id": cid, "expectedPath": str(mp3_path)})
            continue

        samples = decode_mono_f32(ffmpeg_bin, mp3_path)
        clipped_count, peak_db = decode_native_clipped_count(ffmpeg_bin, mp3_path)
        effective_peak_db = round(peak_db + 20.0 * math.log10(max(1e-6, gain)), 2)
        spec = compute_spectrum(samples)
        lead_ms = compute_lead_in_ms(samples) if kind == "sfx" else 0.0

        row = {
            "id": cid,
            "kind": kind,
            "group": group,
            "gain": gain,
            "bytes": mp3_path.stat().st_size,
            "durationSec": spec["durationSec"],
            "rmsDb": spec["rmsDb"],
            "peakDb": peak_db,
            "effectivePeakDb": effective_peak_db,
            "clippedSamples": clipped_count,
            "leadInMs": lead_ms,
            "centroidHz": spec["centroidHz"],
            "rolloff90Hz": spec["rolloff90Hz"],
            "air8k20kPct": spec["bandsPct"]["8k-20k"],
            "bandsPct": spec["bandsPct"],
        }
        per_clip.append(row)

        if kind == "sfx" and is_gun_shot(cid):
            bands = spec["bandsPct"]
            if bands["120-500"] < MIN_GUN_BODY_PCT or bands["20-120"] > MAX_GUN_SUB_PCT:
                hollow_guns.append({"id": cid, "body120to500Pct": bands["120-500"], "sub20to120Pct": bands["20-120"]})
        if kind == "sfx" and "footstep" in cid:
            click = step_click_pct(samples)
            if click > MAX_STEP_CLICK_PCT:
                clicky_steps.append({"id": cid, "loudest10msPct": click})
        if clipped_count > 0:
            clipped_clips.append({"id": cid, "clippedSamples": clipped_count, "peakDb": peak_db})
        # A long manifest fade-in is a deliberate swell (an approaching helicopter), not dead air.
        if kind == "sfx" and lead_ms > 20.0 and entry.get("fadeInMs", 0) < 200:
            lead_in_flagged.append({"id": cid, "leadInMs": lead_ms})
        if kind == "sfx" and not any(tok in cid for tok in sub_bass_exempt):
            if spec["bandsPct"]["8k-20k"] < 0.5 and spec["rolloff90Hz"] < 2000:
                muffled_sfx.append(
                    {
                        "id": cid,
                        "air8k20kPct": spec["bandsPct"]["8k-20k"],
                        "centroidHz": spec["centroidHz"],
                        "rolloff90Hz": spec["rolloff90Hz"],
                        "lowpassHz": lp,
                    }
                )

    cross_group_clones = []
    same_group_clones = []
    for digest, members in src_hashes.items():
        if len(members) <= 1:
            continue
        distinct_groups = sorted({m["group"] for m in members})
        bucket = cross_group_clones if len(distinct_groups) > 1 else same_group_clones
        bucket.append({"sha256": digest, "groups": distinct_groups, "clips": members})

    # Metal clicks that peak like gunshots are heard as knocking (compare gain-adjusted playback peaks).
    gun_peaks = [r["effectivePeakDb"] for r in per_clip if is_gun_shot(r["id"])]
    gun_peak = max(gun_peaks, default=0.0)
    loud_foley = [
        {
            "id": r["id"],
            "peakDb": r["peakDb"],
            "gain": r["gain"],
            "effectivePeakDb": r["effectivePeakDb"],
            "loudestGunEffectivePeakDb": gun_peak,
        }
        for r in per_clip
        if gun_peaks and GUN_FOLEY.search(r["id"]) and r["effectivePeakDb"] > gun_peak - 3.0
    ]

    runtime, runtime_defects = audit_runtime(ffmpeg_bin, args, music_ids)

    sfx_rows = [r for r in per_clip if r["kind"] == "sfx"]
    dead_air_8k = sum(1 for r in sfx_rows if r["air8k20kPct"] < 0.5)
    rolloff_sub2k = sum(1 for r in sfx_rows if r["rolloff90Hz"] < 2000)

    report = {
        "gameId": game_id,
        "bankOnly": bool(args.bank_only),
        "totalClips": len(per_clip),
        "sfxCount": len(sfx_rows),
        "totalBytes": sum(r["bytes"] for r in per_clip),
        "summary": {
            "missingCompiledCount": len(missing_compiled),
            "clippedClipCount": len(clipped_clips),
            "leadInOver20msCount": len(lead_in_flagged),
            "crossGroupClonedSources": len(cross_group_clones),
            "sameGroupClonedSources": len(same_group_clones),
            "sfxWithLowpassLeq8k": len(lowpass_flagged),
            "sfxWithAir8k20kUnder0_5Pct": dead_air_8k,
            "sfxWithRolloff90Under2kHz": rolloff_sub2k,
            "muffledSfxFlaggedCount": len(muffled_sfx),
            "hollowGunCount": len(hollow_guns),
            "clickyFootstepCount": len(clicky_steps),
            "gunFoleyAsLoudAsGunsCount": len(loud_foley),
        },
        "runtime": runtime,
        "defects": {
            "runtime": runtime_defects,
            "missingCompiled": missing_compiled,
            "hollowGuns": hollow_guns,
            "clickyFootsteps": clicky_steps,
            "gunFoleyAsLoudAsGuns": loud_foley,
            "clipped": clipped_clips,
            "leadInOver20ms": lead_in_flagged,
            "crossGroupClones": cross_group_clones,
            "sameGroupClones": same_group_clones,
            "lowpassLeq8k": lowpass_flagged,
            "muffledSfx": muffled_sfx,
        },
        "info": {
            "withoutGeneratorCount": len(without_generator),
            "withoutGenerator": without_generator,
        },
    }
    if args.full:
        report["clips"] = per_clip
    blocking = [name for name in BLOCKING_DEFECTS if report["defects"][name]]
    report["verdict"] = "FAIL" if blocking else "PASS"
    report["blocking"] = blocking
    print(json.dumps(report, indent=2))
    if blocking:
        raise SystemExit(f"AUDIT FAIL: {', '.join(blocking)}")


def stitch_sequence(args: argparse.Namespace) -> None:
    """Concatenate or cadence-place a list of audio clips for consistent A/B pair prep."""
    ffmpeg_bin = resolve_ffmpeg()
    items: list[dict[str, Any]] = []
    if args.clips_json:
        raw_json = json.loads(Path(args.clips_json).read_text())
        if not isinstance(raw_json, list):
            raise SystemExit("--clips-json must be a JSON array of paths or {path, gapSec?, maxSec?, gainDb?} objects")
        for entry in raw_json:
            if isinstance(entry, str):
                items.append({"path": entry})
            elif isinstance(entry, dict) and "path" in entry:
                items.append(entry)
            else:
                raise SystemExit("each --clips-json element must be a path string or object with 'path'")
    for clip_path in args.clips or []:
        items.append({"path": clip_path})
    if not items:
        raise SystemExit("stitch requires at least one clip via --clips or --clips-json")

    for item in items:
        p = Path(item["path"])
        if not p.is_file():
            raise SystemExit(f"missing audio clip: {p}")

    out_path = Path(args.out).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fmt = f"aformat=sample_fmts=fltp:sample_rates={PAIR_SAMPLE_RATE}:channel_layouts=stereo"
    cmd = [ffmpeg_bin, "-hide_banner", "-loglevel", "error", "-y"]
    for item in items:
        cmd.extend(["-i", str(item["path"])])

    filter_parts: list[str] = []
    if args.cadence_sec is not None:
        if args.cadence_sec <= 0:
            raise SystemExit("--cadence-sec must be positive")
        mix_labels: list[str] = []
        for idx, item in enumerate(items):
            chain: list[str] = []
            clip_max = item.get("maxSec", args.max_clip_sec)
            if clip_max is not None:
                chain.append(f"atrim=duration={float(clip_max):.3f}")
            chain.append("asetpts=PTS-STARTPTS")
            gain_db = item.get("gainDb")
            if gain_db is not None:
                chain.append(f"volume={float(gain_db):.2f}dB")
            delay_ms = int(round(idx * args.cadence_sec * 1000.0))
            if delay_ms > 0:
                chain.append(f"adelay={delay_ms}:all=1")
            chain.append(fmt)
            label = f"c{idx}"
            filter_parts.append(f"[{idx}:a]{','.join(chain)}[{label}]")
            mix_labels.append(f"[{label}]")
        if len(mix_labels) == 1:
            post = f"{mix_labels[0]}alimiter=limit=0.89:level=false:attack=2:release=40[out]"
        else:
            post = (
                f"{''.join(mix_labels)}amix=inputs={len(mix_labels)}:duration=longest:normalize=0,"
                f"alimiter=limit=0.89:level=false:attack=2:release=40[out]"
            )
        filter_parts.append(post)
    else:
        concat_labels: list[str] = []
        for idx, item in enumerate(items):
            chain = []
            clip_max = item.get("maxSec", args.max_clip_sec)
            if clip_max is not None:
                chain.append(f"atrim=duration={float(clip_max):.3f}")
            chain.append("asetpts=PTS-STARTPTS")
            gain_db = item.get("gainDb")
            if gain_db is not None:
                chain.append(f"volume={float(gain_db):.2f}dB")
            chain.append(fmt)
            label = f"c{idx}"
            filter_parts.append(f"[{idx}:a]{','.join(chain)}[{label}]")
            concat_labels.append(f"[{label}]")
            if idx < len(items) - 1:
                gap = float(item.get("gapSec", args.gap_sec))
                if gap > 0:
                    gap_label = f"g{idx}"
                    filter_parts.append(
                        f"anullsrc=r={PAIR_SAMPLE_RATE}:cl=stereo,"
                        f"atrim=duration={gap:.3f},asetpts=PTS-STARTPTS[{gap_label}]"
                    )
                    concat_labels.append(f"[{gap_label}]")
        filter_parts.append(
            f"{''.join(concat_labels)}concat=n={len(concat_labels)}:v=0:a=1,"
            f"alimiter=limit=0.89:level=false:attack=2:release=40[out]"
        )

    graph = ";".join(filter_parts)
    cmd.extend(["-filter_complex", graph, "-map", "[out]"])
    if out_path.suffix.lower() == ".mp3":
        cmd.extend(["-c:a", "libmp3lame", "-b:a", f"{PAIR_BITRATE_KBPS}k", "-write_xing", "1"])
    else:
        cmd.extend(["-c:a", "pcm_s16le"])
    cmd.extend(["-map_metadata", "-1", str(out_path)])
    subprocess.run(cmd, check=True)

    if args.normalize:
        samples = decode_mono_f32(ffmpeg_bin, out_path)
        norm_filter = _lufs_norm_filter(
            ffmpeg_bin,
            out_path,
            samples,
            max_sec=max(1.0, len(samples) / PAIR_SAMPLE_RATE + 1.0),
            target_lufs=PAIR_TARGET_LUFS,
        )
        tmp_path = out_path.with_name(f"{out_path.stem}.norm{out_path.suffix}")
        try:
            norm_cmd = [
                ffmpeg_bin,
                "-hide_banner",
                "-loglevel",
                "error",
                "-y",
                "-i",
                str(out_path),
                "-af",
                norm_filter,
            ]
            if out_path.suffix.lower() == ".mp3":
                norm_cmd.extend(["-c:a", "libmp3lame", "-b:a", f"{PAIR_BITRATE_KBPS}k", "-write_xing", "1"])
            else:
                norm_cmd.extend(["-c:a", "pcm_s16le"])
            norm_cmd.extend(["-map_metadata", "-1", str(tmp_path)])
            subprocess.run(norm_cmd, check=True)
            tmp_path.replace(out_path)
        finally:
            tmp_path.unlink(missing_ok=True)

    out_samples = decode_mono_f32(ffmpeg_bin, out_path)
    print(
        json.dumps(
            {
                "out": str(out_path),
                "clipCount": len(items),
                "durationSec": round(len(out_samples) / PAIR_SAMPLE_RATE, 3),
            },
            indent=2,
        )
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True)

    build_cmd = commands.add_parser("build", help="Create shuffled audio A/B pairs and hidden key")
    build_cmd.add_argument(
        "--clips", required=True, help="JSON array of {ref, candidate, label?} paths"
    )
    build_cmd.add_argument(
        "--control",
        nargs=2,
        action="append",
        required=True,
        metavar=("REF_A", "REF_B"),
        help="Two different original-game reference clips for blind calibration",
    )
    build_cmd.add_argument("--pairs-dir", required=True)
    build_cmd.add_argument("--key", required=True)
    build_cmd.add_argument("--max-clip-sec", type=float, default=PAIR_MAX_CLIP_SEC)
    build_cmd.add_argument("--gap-sec", type=float, default=PAIR_GAP_SEC)
    build_cmd.set_defaults(run=build)

    score_cmd = commands.add_parser("score", help="Combine blind judge scores with the hidden key")
    score_cmd.add_argument("--key", required=True)
    score_cmd.add_argument("--scores", required=True, help="Blind Audio Judge JSON array")
    score_cmd.add_argument("--floor", type=float, default=DEFAULT_FLOOR, help="Lowest passing score")
    score_cmd.add_argument(
        "--allow-single-control",
        action="store_true",
        help="Allow scoring a key with only 1 control pair instead of >= 2",
    )
    score_cmd.set_defaults(run=score)

    audit_cmd = commands.add_parser(
        "audit", help="Run objective clipping, lead-in, spectral bandwidth, and cloning audit"
    )
    audit_cmd.add_argument("--game", required=True, help="Game ID under src/games/<game-id>/")
    audit_cmd.add_argument("--repo-root", default=".", help="Repository root path")
    audit_cmd.add_argument(
        "--combat", action="append", default=[], help="Runtime recording of a fight (repeatable)"
    )
    audit_cmd.add_argument(
        "--recording", action="append", default=[], help="Any other runtime recording (repeatable)"
    )
    audit_cmd.add_argument(
        "--bank-only",
        action="store_true",
        help="Audit compiled bank files only without failing on a missing --combat recording",
    )
    audit_cmd.add_argument("--full", action="store_true", help="Include per-clip telemetry rows")
    audit_cmd.set_defaults(run=audit)

    stitch_cmd = commands.add_parser(
        "stitch", help="Concatenate or cadence-pace clips with configurable gaps for A/B pair prep"
    )
    stitch_cmd.add_argument("--clips", nargs="+", help="Ordered list of input audio clip paths")
    stitch_cmd.add_argument(
        "--clips-json",
        help="JSON array of clip paths or {path, gapSec?, maxSec?, gainDb?} objects",
    )
    stitch_cmd.add_argument("--out", required=True, help="Output .wav or .mp3 file path")
    stitch_cmd.add_argument(
        "--gap-sec", type=float, default=0.25, help="Silence gap between clips in seconds (default: 0.25)"
    )
    stitch_cmd.add_argument(
        "--cadence-sec",
        type=float,
        default=None,
        help="Fixed start-to-start interval in seconds (overlaps tails cleanly via adelay+amix)",
    )
    stitch_cmd.add_argument("--max-clip-sec", type=float, default=None, help="Optional per-clip trim limit")
    stitch_cmd.add_argument(
        "--normalize", action="store_true", help="Normalize stitched output to -16 LUFS with soft limiter"
    )
    stitch_cmd.set_defaults(run=stitch_sequence)

    args = parser.parse_args()
    args.run(args)


if __name__ == "__main__":
    main()
