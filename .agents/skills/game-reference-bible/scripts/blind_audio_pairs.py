#!/usr/bin/env python3
"""Build anonymous reference/candidate audio pairs for a blind audio judge, score them, and audit banks.

Mirrors `blind_pairs.py` for Pillar 4 (Audio, Music & Soundscape Parity):
- `build`: Normalizes each reference & candidate clip to equal loudness (-16 LUFS), stitches them
  into anonymous `pair-N.mp3` files (Clip A, 0.8s silence gap, Clip B) with shuffled order plus
  original-vs-original control pairs. Writes the key outside `--pairs-dir` so the blind judge
  never sees clip names, prompts, or which pairs are controls.
- `score`: Validates the blind judge's JSON scores, checks control calibration (>= 80), and
  outputs the capped blind audio score alongside worst-first pairs and objective FFT deltas.
- `audit`: Runs an objective forensic sweep over a game's compiled audio bank and `audio.json`
  manifest (clipping, lead-in dead air, spectral bandwidth / muffling, cross-group WAV cloning).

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
SUBSCORE_KEYS = ("punch", "clarity", "realism", "tone")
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
    """Compute a linear gain + soft ceiling limiter so both clips in a pair match loudness cleanly."""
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

    norm_a = _rms_norm_filter(samples_a, target_rms_db=PAIR_TARGET_LUFS)
    norm_b = _rms_norm_filter(samples_b, target_rms_db=PAIR_TARGET_LUFS)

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
        spec_a, spec_b = stitch_pair(
            ffmpeg_bin,
            Path(entry["first"]),
            Path(entry["second"]),
            out_file,
            max_sec=args.max_clip_sec,
            gap_sec=args.gap_sec,
        )
        files.append(str(out_file))
        key[name] = {
            **entry,
            "pairAudio": str(out_file),
            "firstSpectrum": spec_a,
            "secondSpectrum": spec_b,
        }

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
    key = json.loads(Path(args.key).read_text())
    rows = parse_json_payload(Path(args.scores).read_text())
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

    controls = [scores[n]["overall"] for n, e in key.items() if e["kind"] == "control"]
    if not controls:
        raise SystemExit("key contains no control pairs")

    pairs_out: list[dict[str, Any]] = []
    for name, entry in key.items():
        if entry["kind"] != "candidate":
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
        for subkey in SUBSCORE_KEYS:
            if subkey in row and is_valid_score(row[subkey]):
                item[subkey] = row[subkey]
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

    pairs_out.sort(key=lambda item: item["overall"])
    valid = min(controls) >= MIN_CONTROL_SCORE
    result = {
        "valid": valid,
        "minControlRequired": MIN_CONTROL_SCORE,
        "controls": controls,
        "blindScore": round(sum(p["overall"] for p in pairs_out) / len(pairs_out), 1)
        if valid
        else None,
        "worstFirst": pairs_out,
    }
    print(json.dumps(result, indent=2))
    if not valid:
        raise SystemExit(f"INVALID ROUND: a control scored below {MIN_CONTROL_SCORE}")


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

    # 1. Detect cloned raw source WAVs across distinct groups / ungrouped clip IDs
    src_hashes: dict[str, list[dict[str, Any]]] = {}
    lowpass_flagged: list[dict[str, Any]] = []
    missing_generator: list[str] = []
    clipped_clips: list[dict[str, Any]] = []
    lead_in_flagged: list[dict[str, Any]] = []
    muffled_sfx: list[dict[str, Any]] = []
    per_clip: list[dict[str, Any]] = []

    sub_bass_exempt = ("heartbeat", "rumble", "sub", "thunder", "engine", "mud", "generator", "shutoff")

    for entry in clips:
        cid = entry["id"]
        kind = entry["kind"]
        group = entry.get("group") or cid
        src_path = manifest_path.parent / entry["source"]
        mp3_path = out_dir / f"{cid}.mp3"

        if "generator" not in entry:
            missing_generator.append(cid)

        if src_path.is_file():
            h = hashlib.sha256(src_path.read_bytes()).hexdigest()[:16]
            src_hashes.setdefault(h, []).append({"id": cid, "group": group, "source": entry["source"]})

        lp = entry.get("lowpassHz")
        if kind == "sfx" and isinstance(lp, (int, float)) and lp <= DEFAULT_LOWPASS_WARN_HZ:
            if not any(tok in cid for tok in sub_bass_exempt):
                lowpass_flagged.append({"id": cid, "lowpassHz": lp})

        if not mp3_path.is_file():
            continue

        samples = decode_mono_f32(ffmpeg_bin, mp3_path)
        clipped_count, peak_db = decode_native_clipped_count(ffmpeg_bin, mp3_path)
        spec = compute_spectrum(samples)
        lead_ms = compute_lead_in_ms(samples) if kind == "sfx" else 0.0

        row = {
            "id": cid,
            "kind": kind,
            "group": group,
            "bytes": mp3_path.stat().st_size,
            "durationSec": spec["durationSec"],
            "rmsDb": spec["rmsDb"],
            "peakDb": peak_db,
            "clippedSamples": clipped_count,
            "leadInMs": lead_ms,
            "centroidHz": spec["centroidHz"],
            "rolloff90Hz": spec["rolloff90Hz"],
            "air8k20kPct": spec["bandsPct"]["8k-20k"],
            "bandsPct": spec["bandsPct"],
        }
        per_clip.append(row)

        if clipped_count > 0:
            clipped_clips.append({"id": cid, "clippedSamples": clipped_count, "peakDb": peak_db})
        if kind == "sfx" and lead_ms > 20.0:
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

    sfx_rows = [r for r in per_clip if r["kind"] == "sfx"]
    dead_air_8k = sum(1 for r in sfx_rows if r["air8k20kPct"] < 0.5)
    rolloff_sub2k = sum(1 for r in sfx_rows if r["rolloff90Hz"] < 2000)

    report = {
        "gameId": game_id,
        "totalClips": len(per_clip),
        "sfxCount": len(sfx_rows),
        "totalBytes": sum(r["bytes"] for r in per_clip),
        "summary": {
            "clippedClipCount": len(clipped_clips),
            "leadInOver20msCount": len(lead_in_flagged),
            "crossGroupClonedSources": len(cross_group_clones),
            "sameGroupClonedSources": len(same_group_clones),
            "sfxWithLowpassLeq8k": len(lowpass_flagged),
            "sfxWithAir8k20kUnder0_5Pct": dead_air_8k,
            "sfxWithRolloff90Under2kHz": rolloff_sub2k,
            "muffledSfxFlaggedCount": len(muffled_sfx),
        },
        "defects": {
            "clipped": clipped_clips,
            "leadInOver20ms": lead_in_flagged,
            "crossGroupClones": cross_group_clones,
            "sameGroupClones": same_group_clones,
            "lowpassLeq8k": lowpass_flagged,
            "muffledSfx": muffled_sfx,
            "missingGenerator": missing_generator,
        },
    }
    if args.full:
        report["clips"] = per_clip
    print(json.dumps(report, indent=2))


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
    score_cmd.set_defaults(run=score)

    audit_cmd = commands.add_parser(
        "audit", help="Run objective clipping, lead-in, spectral bandwidth, and cloning audit"
    )
    audit_cmd.add_argument("--game", required=True, help="Game ID under src/games/<game-id>/")
    audit_cmd.add_argument("--repo-root", default=".", help="Repository root path")
    audit_cmd.add_argument("--full", action="store_true", help="Include per-clip telemetry rows")
    audit_cmd.set_defaults(run=audit)

    args = parser.parse_args()
    args.run(args)


if __name__ == "__main__":
    main()
