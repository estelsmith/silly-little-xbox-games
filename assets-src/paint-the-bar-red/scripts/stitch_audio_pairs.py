#!/usr/bin/env python3
"""Stitch realistic in-game combat audio sequences for Blind Audio Gate evaluation.

Simulates the real runtime SoundBank + BarSoundEngine acoustic mix:
  - Shared stereo-decorrelated warm wooden-tavern room reverb send (16-24% wet),
  - Subtle tavern room ambience floor (ambience-bar-brawl) for acoustic glue,
  - Real bus DynamicsCompressor glue (threshold -14 dBFS, 3:1 ratio, 6 ms attack, 90 ms release)
    so heavy impacts naturally breathe with the music and room instead of sitting dryly on top,
  - Organic human brawl choreography (irregular flurry intervals, varied velocity, stereo pan,
    subtle pitch jitter, full overlapping natural decay tails).

Supports:
  --mode hero : Wave 0A Hero Audio Slice (4 candidate pairs: melee-brawl, glass-shatter,
                shotgun-brawl, music-bar-brawl) + hero-clips.json
  --mode full : Wave 1 Full 84-Clip Bank (all 8 matched pairs from audio-target.md) + audio-clips.json
"""

from __future__ import annotations

import argparse
import json
import math
import os
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any

import numpy as np
import soundfile as sf
from scipy import signal

SR = 44100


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


def decode_audio_stereo(ffmpeg_bin: str, path: Path) -> np.ndarray:
    """Decode any MP3/WAV to float64 stereo [N, 2] at 44100 Hz."""
    proc = subprocess.run(
        [
            ffmpeg_bin,
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(path),
            "-ac",
            "2",
            "-ar",
            str(SR),
            "-f",
            "f32le",
            "-",
        ],
        capture_output=True,
        check=True,
    )
    arr = np.frombuffer(proc.stdout, dtype=np.float32)
    n_frames = len(arr) // 2
    return arr[: n_frames * 2].reshape(n_frames, 2).astype(np.float64)


def resample_rate(clip: np.ndarray, rate: float) -> np.ndarray:
    if abs(rate - 1.0) < 1e-4:
        return clip
    new_len = max(16, int(round(len(clip) / rate)))
    return signal.resample(clip, new_len, axis=0)


def apply_pan(clip: np.ndarray, pan: float) -> np.ndarray:
    """Constant-power stereo panning (-1 left .. +1 right)."""
    mono = 0.5 * (clip[:, 0] + clip[:, 1])
    angle = (max(-1.0, min(1.0, pan)) + 1.0) * (math.pi / 4.0)
    out = np.empty((len(mono), 2), dtype=np.float64)
    out[:, 0] = mono * math.cos(angle)
    out[:, 1] = mono * math.sin(angle)
    return out


def lowpass_stereo(x: np.ndarray, cutoff_hz: float, order: int = 2) -> np.ndarray:
    sos = signal.butter(order, min(0.49 * SR, cutoff_hz) / (0.5 * SR), btype="lowpass", output="sos")
    return signal.sosfilt(sos, x, axis=0)


def build_stereo_tavern_ir(duration_sec: float = 0.42, seed: int = 909) -> np.ndarray:
    """Smooth, spike-free diffuse velvet-noise stereo room IR matching SoundBank runtime reverb.

    Zero discrete comb-filter early reflection spikes — prevents boxy/canned slapback on glass
    shatters and sharp impacts while gluing SFX & music into one cohesive room.
    """
    n = int(round(duration_sec * SR))
    ir = np.zeros((n, 2), dtype=np.float64)
    t = np.arange(n, dtype=np.float64) / SR
    attack = 1.0 - np.exp(-t / 0.014)
    decay = np.exp(-t / 0.11)
    env = attack * decay
    nyq = 0.5 * SR
    grid = max(1, int(round(SR * 0.00028)))

    for ch in range(2):
        rng = np.random.default_rng(seed + ch * 197)
        velvet = np.zeros(n, dtype=np.float64)
        for start in range(0, n, grid):
            end = min(n, start + grid)
            idx = int(rng.integers(start, end))
            velvet[idx] = 1.0 if rng.random() < 0.5 else -1.0
        cutoff_hi = 2600.0 if ch == 0 else 2450.0
        sos = signal.butter(2, [120.0 / nyq, cutoff_hi / nyq], btype="bandpass", output="sos")
        ch_ir = signal.sosfilt(sos, velvet) * env
        ch_ir[: int(0.008 * SR)] = 0.0
        norm = float(np.sqrt(np.sum(ch_ir * ch_ir)) + 1e-12)
        ir[:, ch] = ch_ir / norm
    return ir


def convolve_room_stereo(x: np.ndarray, ir: np.ndarray) -> np.ndarray:
    out = np.empty_like(x)
    out[:, 0] = signal.fftconvolve(x[:, 0], ir[:, 0], mode="full")[: len(x)]
    out[:, 1] = signal.fftconvolve(x[:, 1], ir[:, 1], mode="full")[: len(x)]
    return out


def bus_compress(
    stereo: np.ndarray,
    threshold_db: float = -14.0,
    ratio: float = 3.0,
    attack_ms: float = 6.0,
    release_ms: float = 95.0,
    makeup_db: float = 1.6,
) -> np.ndarray:
    """Smooth stereo-linked bus DynamicsCompressor gluing SFX, reverb, ambience & music."""
    # Stereo-linked peak/RMS hybrid detector (downsampled per 8-sample block for speed)
    block = 8
    n = len(stereo)
    n_blk = (n + block - 1) // block
    padded = np.zeros((n_blk * block, 2), dtype=np.float64)
    padded[:n] = stereo
    blocks = padded.reshape(n_blk, block, 2)
    det = np.max(np.abs(blocks), axis=(1, 2))

    blk_sr = SR / block
    a_att = math.exp(-1.0 / max(1.0, (attack_ms * 0.001) * blk_sr))
    a_rel = math.exp(-1.0 / max(1.0, (release_ms * 0.001) * blk_sr))

    env = np.empty(n_blk, dtype=np.float64)
    cur = 0.0
    for i in range(n_blk):
        x = float(det[i])
        if x > cur:
            cur = a_att * cur + (1.0 - a_att) * x
        else:
            cur = a_rel * cur + (1.0 - a_rel) * x
        env[i] = cur

    env_db = 20.0 * np.log10(np.maximum(env, 1e-6))
    over_db = np.maximum(0.0, env_db - threshold_db)
    # Soft knee 4 dB transition
    gr_db = -over_db * (1.0 - 1.0 / ratio)
    gain_blk = 10.0 ** ((gr_db + makeup_db) / 20.0)
    gain_full = np.repeat(gain_blk, block)[:n]
    return stereo * gain_full[:, None]


def mix_events(
    ffmpeg_bin: str,
    audio_dir: Path,
    duration_sec: float,
    events: list[dict[str, Any]],
    music_bed: dict[str, Any] | None = None,
    ambience_bed: dict[str, Any] | None = None,
    room_send_default: float = 0.22,
    bus_glue: bool = True,
) -> np.ndarray:
    total_len = int(round(duration_sec * SR))
    bed_buf = np.zeros((total_len, 2), dtype=np.float64)
    sfx_dry = np.zeros((total_len, 2), dtype=np.float64)
    sfx_send = np.zeros((total_len, 2), dtype=np.float64)
    cache: dict[str, np.ndarray] = {}

    def load_clip(clip_id: str) -> np.ndarray:
        if clip_id not in cache:
            p = audio_dir / f"{clip_id}.mp3"
            if not p.is_file():
                raise FileNotFoundError(f"Compiled clip not found: {p}")
            cache[clip_id] = decode_audio_stereo(ffmpeg_bin, p)
        return cache[clip_id]

    def tile_slice(clip: np.ndarray, offset_sec: float, length: int) -> np.ndarray:
        offset = int(round(offset_sec * SR)) % max(1, len(clip))
        reps = int(math.ceil((offset + length) / max(1, len(clip))))
        return np.tile(clip, (reps, 1))[offset : offset + length]

    if music_bed is not None:
        m = load_clip(music_bed["id"])
        slice_m = tile_slice(m, float(music_bed.get("offsetSec", 4.0)), total_len)
        lp_hz = music_bed.get("lowpassHz")
        if lp_hz is not None:
            slice_m = lowpass_stereo(slice_m, float(lp_hz), order=2)
        bed_buf += slice_m * float(music_bed.get("gain", 0.46))

    if ambience_bed is not None:
        amb_path = audio_dir / f"{ambience_bed['id']}.mp3"
        if amb_path.is_file():
            amb = load_clip(ambience_bed["id"])
            slice_a = tile_slice(amb, float(ambience_bed.get("offsetSec", 0.5)), total_len)
            bed_buf += slice_a * float(ambience_bed.get("gain", 0.18))

    for ev in events:
        clip = load_clip(ev["id"])
        rate = float(ev.get("rate", 1.0))
        gain = float(ev.get("gain", 1.0))
        pan = float(ev.get("pan", 0.0))
        send = float(ev.get("send", room_send_default))
        t_sec = float(ev["t"])
        if rate != 1.0:
            clip = resample_rate(clip, rate)
        if abs(pan) > 1e-3:
            clip = apply_pan(clip, pan)
        start = int(round(t_sec * SR))
        if start >= total_len:
            continue
        end = min(total_len, start + len(clip))
        seg = clip[: end - start] * gain
        sfx_dry[start:end] += seg
        if send > 0.0:
            sfx_send[start:end] += seg * send

    # Convolve SFX send + subtle bed room glue through the SAME wooden tavern IR
    room_ir = build_stereo_tavern_ir(duration_sec=0.38, seed=909)
    wet_room = convolve_room_stereo(sfx_send + 0.08 * bed_buf, room_ir)

    buf = bed_buf + sfx_dry + wet_room

    if bus_glue:
        buf = bus_compress(buf, threshold_db=-15.0, ratio=3.2, attack_ms=6.0, release_ms=90.0, makeup_db=1.8)

    # Subtle edge fade-in/out to prevent boundary clicks
    edge = int(0.018 * SR)
    buf[:edge] *= np.linspace(0.0, 1.0, edge)[:, None]
    buf[-edge:] *= np.linspace(1.0, 0.0, edge)[:, None]

    # Soft ceiling protection matching runtime limiter
    peak = float(np.max(np.abs(buf)) + 1e-12)
    ceiling = 0.89  # ~ -1.0 dBFS
    if peak > ceiling:
        buf = np.tanh(buf / (ceiling * 1.15)) * (ceiling * 1.15)
        b_peak = float(np.max(np.abs(buf)) + 1e-12)
        buf = buf * (ceiling / b_peak)
    return buf


def write_mp3(ffmpeg_bin: str, stereo: np.ndarray, out_path: Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        tmp_path = Path(tmp.name)
    try:
        sf.write(str(tmp_path), stereo.astype(np.float32), SR, subtype="PCM_16")
        subprocess.run(
            [
                ffmpeg_bin,
                "-hide_banner",
                "-loglevel",
                "error",
                "-y",
                "-i",
                str(tmp_path),
                "-af",
                "alimiter=limit=0.89:level=false:attack=2:release=40",
                "-c:a",
                "libmp3lame",
                "-b:a",
                "192k",
                "-ar",
                str(SR),
                "-ac",
                "2",
                "-write_xing",
                "1",
                str(out_path),
            ],
            check=True,
        )
    finally:
        if tmp_path.exists():
            tmp_path.unlink()


def export_music_slice(
    ffmpeg_bin: str,
    src_mp3: Path,
    out_path: Path,
    start_sec: float = 2.0,
    duration_sec: float = 7.0,
) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            ffmpeg_bin,
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-ss",
            f"{start_sec:.2f}",
            "-t",
            f"{duration_sec:.2f}",
            "-i",
            str(src_mp3),
            "-af",
            f"afade=t=in:st=0:d=0.02,afade=t=out:st={duration_sec - 0.04:.2f}:d=0.04,alimiter=limit=0.89:level=false:attack=2:release=40",
            "-c:a",
            "libmp3lame",
            "-b:a",
            "192k",
            "-ar",
            str(SR),
            "-ac",
            "2",
            "-write_xing",
            "1",
            str(out_path),
        ],
        check=True,
    )


def build_hero_mode(
    ffmpeg_bin: str,
    audio_dir: Path,
    refs_dir: Path,
    out_dir: Path,
    clips_json: Path,
) -> list[dict[str, str]]:
    """Build 4 cohesive Approach-2 Hero Slice sequences & hero-clips.json."""
    # 1. Hero Melee Brawl (organic heavy punch flurries + grunts + wood smash glued over biker rock)
    melee_buf = mix_events(
        ffmpeg_bin,
        audio_dir,
        duration_sec=6.2,
        music_bed={"id": "music-bar-brawl", "offsetSec": 1.8, "gain": 0.56},
        ambience_bed={"id": "ambience-bar-brawl", "offsetSec": 0.4, "gain": 0.18},
        room_send_default=0.22,
        events=[
            {"t": 0.18, "id": "punch-heavy-1", "gain": 0.92, "pan": -0.14, "rate": 0.99},
            {"t": 0.28, "id": "grunt-hit-1", "gain": 0.72, "pan": 0.10, "rate": 1.02},
            {"t": 0.52, "id": "punch-heavy-2", "gain": 0.96, "pan": 0.16, "rate": 1.04},
            {"t": 1.38, "id": "wood-crack-1", "gain": 0.88, "pan": -0.22, "rate": 0.97},
            {"t": 1.72, "id": "punch-heavy-3", "gain": 1.02, "pan": 0.04, "rate": 0.95},
            {"t": 1.84, "id": "grunt-hit-2", "gain": 0.76, "pan": -0.08, "rate": 0.98},
            {"t": 2.86, "id": "punch-heavy-2", "gain": 0.86, "pan": -0.18, "rate": 1.03},
            {"t": 3.22, "id": "punch-heavy-1", "gain": 0.98, "pan": 0.20, "rate": 0.96},
            {"t": 3.54, "id": "glass-shatter-2", "gain": 0.72, "pan": 0.26, "rate": 0.98},
            {"t": 4.48, "id": "wood-crack-2", "gain": 0.85, "pan": 0.14, "rate": 1.01},
            {"t": 4.92, "id": "punch-heavy-3", "gain": 1.04, "pan": -0.06, "rate": 0.94},
            {"t": 5.04, "id": "grunt-hit-1", "gain": 0.78, "pan": 0.12, "rate": 0.95},
            {"t": 5.62, "id": "punch-heavy-1", "gain": 0.90, "pan": 0.18, "rate": 1.02},
        ],
    )
    melee_out = out_dir / "hero-melee-brawl.mp3"
    write_mp3(ffmpeg_bin, melee_buf, melee_out)

    # 2. Hero Glass & Wood Foley (dark low-mixed rock room momentum bed + organic bottle/chair/brawl choreography)
    glass_buf = mix_events(
        ffmpeg_bin,
        audio_dir,
        duration_sec=6.2,
        music_bed={"id": "music-bar-calm", "offsetSec": 3.0, "gain": 0.46, "lowpassHz": 4200.0},
        ambience_bed={"id": "ambience-bar-brawl", "offsetSec": 1.8, "gain": 0.30},
        room_send_default=0.28,
        events=[
            {"t": 0.24, "id": "wood-crack-1", "gain": 0.92, "pan": -0.16, "rate": 0.98},
            {"t": 0.76, "id": "glass-shatter-1", "gain": 0.84, "pan": 0.18, "rate": 0.97},
            {"t": 1.92, "id": "punch-heavy-1", "gain": 0.88, "pan": -0.12, "rate": 0.95},
            {"t": 2.28, "id": "wood-crack-2", "gain": 0.94, "pan": 0.22, "rate": 1.02},
            {"t": 3.35, "id": "glass-shatter-2", "gain": 0.86, "pan": -0.18, "rate": 0.96},
            {"t": 3.92, "id": "grunt-hit-2", "gain": 0.66, "pan": 0.14, "rate": 0.97},
            {"t": 4.42, "id": "punch-heavy-3", "gain": 0.90, "pan": 0.08, "rate": 0.94},
            {"t": 4.86, "id": "glass-shatter-3", "gain": 0.88, "pan": -0.06, "rate": 1.01},
            {"t": 5.58, "id": "wood-crack-1", "gain": 0.84, "pan": 0.18, "rate": 0.96},
        ],
    )
    glass_out = out_dir / "hero-glass-shatter.mp3"
    write_mp3(ffmpeg_bin, glass_buf, glass_out)

    # 3. Hero Shotgun + Brawl Chaos Burst (booming indoor shotgun + chaotic melee/wood/glass over rock)
    shotgun_buf = mix_events(
        ffmpeg_bin,
        audio_dir,
        duration_sec=6.2,
        music_bed={"id": "music-bar-brawl", "offsetSec": 5.0, "gain": 0.54},
        ambience_bed={"id": "ambience-bar-brawl", "offsetSec": 3.0, "gain": 0.18},
        room_send_default=0.24,
        events=[
            {"t": 0.28, "id": "shotgun-blast-1", "gain": 1.04, "pan": 0.00, "rate": 0.98},
            {"t": 0.56, "id": "grunt-hit-2", "gain": 0.72, "pan": -0.16, "rate": 0.96},
            {"t": 1.46, "id": "wood-crack-1", "gain": 0.86, "pan": 0.22, "rate": 1.01},
            {"t": 1.88, "id": "punch-heavy-2", "gain": 0.90, "pan": -0.20, "rate": 0.97},
            {"t": 2.42, "id": "shotgun-blast-2", "gain": 1.06, "pan": 0.06, "rate": 0.96},
            {"t": 2.64, "id": "glass-shatter-2", "gain": 0.78, "pan": 0.28, "rate": 0.98},
            {"t": 3.82, "id": "punch-heavy-3", "gain": 0.94, "pan": -0.12, "rate": 0.95},
            {"t": 4.18, "id": "grunt-hit-1", "gain": 0.74, "pan": 0.14, "rate": 1.02},
            {"t": 4.65, "id": "shotgun-blast-1", "gain": 1.04, "pan": -0.05, "rate": 1.01},
            {"t": 5.42, "id": "wood-crack-2", "gain": 0.84, "pan": 0.18, "rate": 0.97},
        ],
    )
    shotgun_out = out_dir / "hero-shotgun-brawl.mp3"
    write_mp3(ffmpeg_bin, shotgun_buf, shotgun_out)

    # 4. Hero Biker Bar Brawl Music (7.0s excerpt from full-energy main riff)
    music_out = out_dir / "hero-music-bar-brawl.mp3"
    export_music_slice(
        ffmpeg_bin,
        audio_dir / "music-bar-brawl.mp3",
        music_out,
        start_sec=1.5,
        duration_sec=7.0,
    )

    pairs = [
        {
            "label": "hero-melee-brawl",
            "ref": str((refs_dir / "ref-audio-01-melee-hits-vocals.mp3").resolve()),
            "candidate": str(melee_out.resolve()),
        },
        {
            "label": "hero-glass-shatter",
            "ref": str((refs_dir / "ref-audio-02-glass-wood-foley.mp3").resolve()),
            "candidate": str(glass_out.resolve()),
        },
        {
            "label": "hero-shotgun-brawl",
            "ref": str((refs_dir / "ref-audio-04-shotgun-brawl-chaos.mp3").resolve()),
            "candidate": str(shotgun_out.resolve()),
        },
        {
            "label": "hero-music-bar-brawl",
            "ref": str((refs_dir / "ref-audio-06-ost-biker-bar-brawl.mp3").resolve()),
            "candidate": str(music_out.resolve()),
        },
    ]
    clips_json.parent.mkdir(parents=True, exist_ok=True)
    clips_json.write_text(json.dumps(pairs, indent=2) + "\n")
    return pairs


def build_full_mode(
    ffmpeg_bin: str,
    audio_dir: Path,
    refs_dir: Path,
    out_dir: Path,
    clips_json: Path,
) -> list[dict[str, str]]:
    """Build all 8 full-bank matched pairs defined in audio-target.md Section 3."""
    p1 = out_dir / "pair-melee-hits-vocals.mp3"
    write_mp3(
        ffmpeg_bin,
        mix_events(
            ffmpeg_bin,
            audio_dir,
            6.2,
            music_bed={"id": "music-bar-brawl", "offsetSec": 2.0, "gain": 0.56},
            ambience_bed={"id": "ambience-bar-brawl", "offsetSec": 0.5, "gain": 0.18},
            room_send_default=0.24,
            events=[
                {"t": 0.20, "id": "punch-flesh-1", "gain": 0.96, "pan": -0.10, "rate": 0.99},
                {"t": 0.34, "id": "grunt-hit-1", "gain": 0.80, "pan": 0.12, "rate": 1.02},
                {"t": 0.68, "id": "punch-flesh-2", "gain": 0.98, "pan": 0.14, "rate": 1.03},
                {"t": 1.42, "id": "punch-heavy-1", "gain": 1.04, "pan": 0.0, "rate": 0.97},
                {"t": 1.56, "id": "brawler-shout-1", "gain": 0.82, "pan": -0.22, "rate": 1.00},
                {"t": 2.26, "id": "front-kick-1", "gain": 1.02, "pan": 0.05, "rate": 0.98},
                {"t": 2.92, "id": "punch-flesh-3", "gain": 0.95, "pan": -0.15, "rate": 1.02},
                {"t": 3.12, "id": "grunt-hit-2", "gain": 0.82, "pan": 0.18, "rate": 0.98},
                {"t": 3.76, "id": "punch-heavy-2", "gain": 1.04, "pan": 0.0, "rate": 0.96},
                {"t": 4.42, "id": "front-kick-2", "gain": 1.00, "pan": -0.10, "rate": 1.01},
                {"t": 4.86, "id": "punch-heavy-3", "gain": 1.06, "pan": 0.05, "rate": 0.95},
                {"t": 5.04, "id": "ko-groan-1", "gain": 0.86, "pan": 0.10, "rate": 0.98},
                {"t": 5.52, "id": "body-fall-1", "gain": 0.94, "pan": 0.12, "rate": 0.97},
            ],
        ),
        p1,
    )

    p2 = out_dir / "pair-glass-wood-foley.mp3"
    write_mp3(
        ffmpeg_bin,
        mix_events(
            ffmpeg_bin,
            audio_dir,
            6.2,
            music_bed={"id": "music-bar-calm", "offsetSec": 3.0, "gain": 0.48, "lowpassHz": 4200.0},
            ambience_bed={"id": "ambience-bar-brawl", "offsetSec": 1.5, "gain": 0.30},
            room_send_default=0.28,
            events=[
                {"t": 0.22, "id": "glass-shatter-1", "gain": 0.90, "pan": -0.12, "rate": 0.98},
                {"t": 0.36, "id": "grunt-hit-1", "gain": 0.68, "pan": -0.06, "rate": 0.97},
                {"t": 1.08, "id": "wood-crack-1", "gain": 0.96, "pan": 0.18, "rate": 0.99},
                {"t": 1.58, "id": "punch-heavy-1", "gain": 0.92, "pan": -0.10, "rate": 0.96},
                {"t": 2.18, "id": "wood-splinter-1", "gain": 0.98, "pan": 0.08, "rate": 0.98},
                {"t": 2.46, "id": "body-fall-1", "gain": 0.78, "pan": 0.16, "rate": 1.01},
                {"t": 3.18, "id": "glass-shatter-2", "gain": 0.88, "pan": -0.16, "rate": 0.96},
                {"t": 3.74, "id": "gore-splat-1", "gain": 0.90, "pan": 0.05, "rate": 0.99},
                {"t": 4.38, "id": "wood-crack-2", "gain": 0.96, "pan": 0.20, "rate": 1.01},
                {"t": 5.04, "id": "glass-shatter-3", "gain": 0.90, "pan": -0.06, "rate": 0.98},
                {"t": 5.42, "id": "punch-flesh-2", "gain": 0.86, "pan": 0.12, "rate": 0.97},
            ],
        ),
        p2,
    )

    p3 = out_dir / "pair-blades-shatter-clash.mp3"
    write_mp3(
        ffmpeg_bin,
        mix_events(
            ffmpeg_bin,
            audio_dir,
            6.2,
            music_bed={"id": "music-bar-brawl", "offsetSec": 8.0, "gain": 0.52},
            ambience_bed={"id": "ambience-bar-brawl", "offsetSec": 2.2, "gain": 0.18},
            room_send_default=0.25,
            events=[
                {"t": 0.18, "id": "swing-sharp-1", "gain": 0.86, "pan": -0.10, "rate": 0.99},
                {"t": 0.32, "id": "blade-slice-1", "gain": 1.02, "pan": 0.05, "rate": 0.97},
                {"t": 0.48, "id": "grunt-hit-1", "gain": 0.76, "pan": 0.10, "rate": 0.96},
                {"t": 1.06, "id": "parry-clang-1", "gain": 1.00, "pan": 0.14, "rate": 0.98},
                {"t": 1.78, "id": "swing-sharp-2", "gain": 0.86, "pan": 0.12, "rate": 1.01},
                {"t": 1.94, "id": "blade-slice-2", "gain": 1.02, "pan": -0.08, "rate": 0.96},
                {"t": 2.58, "id": "glass-shatter-2", "gain": 0.88, "pan": 0.18, "rate": 0.98},
                {"t": 3.44, "id": "metal-clang-1", "gain": 0.96, "pan": -0.16, "rate": 0.97},
                {"t": 4.08, "id": "parry-clang-2", "gain": 1.00, "pan": 0.02, "rate": 0.99},
                {"t": 4.86, "id": "blade-slice-3", "gain": 1.02, "pan": 0.10, "rate": 0.95},
                {"t": 5.06, "id": "grunt-hit-2", "gain": 0.82, "pan": -0.12, "rate": 0.97},
            ],
        ),
        p3,
    )

    p4 = out_dir / "pair-shotgun-brawl-chaos.mp3"
    write_mp3(
        ffmpeg_bin,
        mix_events(
            ffmpeg_bin,
            audio_dir,
            6.2,
            music_bed={"id": "music-bar-brawl", "offsetSec": 4.5, "gain": 0.54},
            ambience_bed={"id": "ambience-bar-brawl", "offsetSec": 3.0, "gain": 0.18},
            room_send_default=0.24,
            events=[
                {"t": 0.22, "id": "shotgun-blast-1", "gain": 1.06, "pan": 0.00, "rate": 0.98},
                {"t": 0.70, "id": "shell-clatter-1", "gain": 0.76, "pan": 0.26, "rate": 1.00},
                {"t": 1.32, "id": "pistol-shot-1", "gain": 0.96, "pan": -0.20, "rate": 0.99},
                {"t": 1.74, "id": "pistol-shot-2", "gain": 0.96, "pan": -0.16, "rate": 1.02},
                {"t": 2.38, "id": "punch-heavy-2", "gain": 1.00, "pan": 0.16, "rate": 0.96},
                {"t": 2.58, "id": "grunt-hit-3", "gain": 0.84, "pan": 0.20, "rate": 0.98},
                {"t": 3.30, "id": "shotgun-blast-2", "gain": 1.08, "pan": 0.04, "rate": 0.97},
                {"t": 3.78, "id": "shell-clatter-2", "gain": 0.78, "pan": -0.24, "rate": 0.99},
                {"t": 4.52, "id": "shotgun-blast-1", "gain": 1.04, "pan": -0.05, "rate": 1.01},
                {"t": 4.98, "id": "ko-groan-2", "gain": 0.88, "pan": 0.12, "rate": 0.97},
            ],
        ),
        p4,
    )

    p5 = out_dir / "pair-rage-powers-impact.mp3"
    write_mp3(
        ffmpeg_bin,
        mix_events(
            ffmpeg_bin,
            audio_dir,
            6.2,
            music_bed={"id": "music-bar-brawl", "offsetSec": 3.2, "gain": 0.44},
            ambience_bed={"id": "ambience-bar-brawl", "offsetSec": 1.0, "gain": 0.20},
            room_send_default=0.24,
            events=[
                {"t": 0.20, "id": "power-shockwave", "gain": 1.04, "pan": 0.00, "rate": 1.00},
                {"t": 0.64, "id": "wood-splinter-1", "gain": 0.90, "pan": 0.20, "rate": 0.98},
                {"t": 0.82, "id": "grunt-hit-2", "gain": 0.78, "pan": -0.18, "rate": 0.96},
                {"t": 1.92, "id": "power-berserk-start", "gain": 1.02, "pan": 0.00, "rate": 1.00},
                {"t": 2.48, "id": "brawler-shout-1", "gain": 0.80, "pan": 0.16, "rate": 0.98},
                {"t": 3.40, "id": "power-smite", "gain": 1.04, "pan": 0.00, "rate": 1.00},
                {"t": 3.92, "id": "ko-groan-1", "gain": 0.82, "pan": -0.14, "rate": 0.97},
                {"t": 4.95, "id": "punch-heavy-3", "gain": 1.02, "pan": 0.08, "rate": 0.96},
                {"t": 5.36, "id": "body-fall-1", "gain": 0.90, "pan": 0.10, "rate": 0.98},
            ],
        ),
        p5,
    )

    p6 = out_dir / "pair-music-bar-brawl.mp3"
    export_music_slice(ffmpeg_bin, audio_dir / "music-bar-brawl.mp3", p6, 2.0, 7.0)
    p7 = out_dir / "pair-music-disco-brawl.mp3"
    export_music_slice(ffmpeg_bin, audio_dir / "music-disco-brawl.mp3", p7, 2.0, 7.0)
    p8 = out_dir / "pair-music-bar-calm.mp3"
    export_music_slice(ffmpeg_bin, audio_dir / "music-bar-calm.mp3", p8, 2.0, 7.0)

    pairs = [
        {"label": "melee-hits-vocals", "ref": str((refs_dir / "ref-audio-01-melee-hits-vocals.mp3").resolve()), "candidate": str(p1.resolve())},
        {"label": "glass-wood-foley", "ref": str((refs_dir / "ref-audio-02-glass-wood-foley.mp3").resolve()), "candidate": str(p2.resolve())},
        {"label": "blades-shatter-clash", "ref": str((refs_dir / "ref-audio-03-blades-shatter-clash.mp3").resolve()), "candidate": str(p3.resolve())},
        {"label": "shotgun-brawl-chaos", "ref": str((refs_dir / "ref-audio-04-shotgun-brawl-chaos.mp3").resolve()), "candidate": str(p4.resolve())},
        {"label": "rage-powers-impact", "ref": str((refs_dir / "ref-audio-05-rage-powers-impact.mp3").resolve()), "candidate": str(p5.resolve())},
        {"label": "music-bar-brawl", "ref": str((refs_dir / "ref-audio-06-ost-biker-bar-brawl.mp3").resolve()), "candidate": str(p6.resolve())},
        {"label": "music-disco-brawl", "ref": str((refs_dir / "ref-audio-07-ost-disco-brawl.mp3").resolve()), "candidate": str(p7.resolve())},
        {"label": "music-bar-calm", "ref": str((refs_dir / "ref-audio-08-ost-biker-bar-calm.mp3").resolve()), "candidate": str(p8.resolve())},
    ]
    clips_json.parent.mkdir(parents=True, exist_ok=True)
    clips_json.write_text(json.dumps(pairs, indent=2) + "\n")
    return pairs


def main() -> None:
    repo_root = Path(__file__).resolve().parents[3]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=["hero", "full"], default="hero")
    parser.add_argument(
        "--audio-dir",
        default=str(repo_root / "src/games/paint-the-bar-red/assets/audio"),
        help="Compiled MP3 audio directory",
    )
    parser.add_argument(
        "--refs-dir",
        default=str(repo_root / ".cache/reference-bibles/paint-the-bar-red/refs"),
        help="Reference audio clips directory",
    )
    parser.add_argument("--out-dir", required=True, help="Output directory for stitched MP3s")
    parser.add_argument("--clips-json", required=True, help="Output path for blind_audio_pairs clips JSON")
    args = parser.parse_args()

    ffmpeg_bin = resolve_ffmpeg()
    audio_dir = Path(args.audio_dir).resolve()
    refs_dir = Path(args.refs_dir).resolve()
    out_dir = Path(args.out_dir).resolve()
    clips_json = Path(args.clips_json).resolve()

    if args.mode == "hero":
        pairs = build_hero_mode(ffmpeg_bin, audio_dir, refs_dir, out_dir, clips_json)
    else:
        pairs = build_full_mode(ffmpeg_bin, audio_dir, refs_dir, out_dir, clips_json)
    print(json.dumps({"mode": args.mode, "count": len(pairs), "clipsJson": str(clips_json), "pairs": pairs}, indent=2))


if __name__ == "__main__":
    main()
