#!/usr/bin/env python3
"""Reproducible DSP transient-shaping & spectral-craft processor for Paint the Bar Red.

Run with the project-local TangoFlux venv (which includes numpy, scipy, soundfile):
    .cache/audio-tools/tangoflux/.venv/bin/python assets-src/paint-the-bar-red/scripts/layer_sfx.py ...

Mastering Philosophy (Paint the Town Red AAA parity):
  - CLEAN, UN-BOXY DRY FOLEY: ZERO baked early-reflection room taps on individual .wav clips!
    Let the runtime stereo diffuse room reverb bus (and stitch_audio_pairs.py diffuse stereo room
    glue) place every hit inside the venue without canned/boxy double-convolution.
  - Rich 60-220 Hz chest weight on punches/kicks/impacts/firearms, scooped boxy 350-550 Hz mud,
    smooth non-harsh 2.5-6 kHz bite, silky 1.0-2.5% crisp air in 8-20 kHz (zero muffled < 0.5%,
    zero lowpassHz <= 8000!).
  - Natural unchopped decay tails, <= 10 ms lead-in onset, zero digital clipping.
  - Genre-authentic mastering for all 6 ACE-Step music tracks and 5 seamless stereo loops.
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
from typing import Any

import numpy as np
import soundfile as sf
from scipy import signal

SR = 44100


def to_mono(data: np.ndarray) -> np.ndarray:
    if data.ndim == 1:
        return data.astype(np.float64, copy=False)
    left = data[:, 0].astype(np.float64)
    right = data[:, 1].astype(np.float64) if data.shape[1] > 1 else left
    corr = float(np.dot(left, right)) / (
        float(np.linalg.norm(left) * np.linalg.norm(right)) + 1e-12
    )
    if corr < -0.2:
        return left if np.linalg.norm(left) >= np.linalg.norm(right) else right
    return 0.5 * (left + right)


def biquad_peaking(sr: int, freq: float, gain_db: float, q: float) -> tuple[np.ndarray, np.ndarray]:
    a = 10.0 ** (gain_db / 40.0)
    w0 = 2.0 * math.pi * freq / sr
    cos_w0 = math.cos(w0)
    alpha = math.sin(w0) / (2.0 * q)
    b0 = 1.0 + alpha * a
    b1 = -2.0 * cos_w0
    b2 = 1.0 - alpha * a
    a0 = 1.0 + alpha / a
    a1 = -2.0 * cos_w0
    a2 = 1.0 - alpha / a
    return np.array([b0, b1, b2]) / a0, np.array([a0, a1, a2]) / a0


def biquad_highshelf(sr: int, freq: float, gain_db: float, slope: float = 0.7) -> tuple[np.ndarray, np.ndarray]:
    a = 10.0 ** (gain_db / 40.0)
    w0 = 2.0 * math.pi * freq / sr
    cos_w0 = math.cos(w0)
    sin_w0 = math.sin(w0)
    alpha = sin_w0 / 2.0 * math.sqrt((a + 1.0 / a) * (1.0 / slope - 1.0) + 2.0)
    two_sqrt_a_alpha = 2.0 * math.sqrt(a) * alpha
    b0 = a * ((a + 1.0) + (a - 1.0) * cos_w0 + two_sqrt_a_alpha)
    b1 = -2.0 * a * ((a - 1.0) + (a + 1.0) * cos_w0)
    b2 = a * ((a + 1.0) + (a - 1.0) * cos_w0 - two_sqrt_a_alpha)
    a0 = (a + 1.0) - (a - 1.0) * cos_w0 + two_sqrt_a_alpha
    a1 = 2.0 * ((a - 1.0) - (a + 1.0) * cos_w0)
    a2 = (a + 1.0) - (a - 1.0) * cos_w0 - two_sqrt_a_alpha
    return np.array([b0, b1, b2]) / a0, np.array([a0, a1, a2]) / a0


def biquad_lowshelf(sr: int, freq: float, gain_db: float, slope: float = 0.7) -> tuple[np.ndarray, np.ndarray]:
    a = 10.0 ** (gain_db / 40.0)
    w0 = 2.0 * math.pi * freq / sr
    cos_w0 = math.cos(w0)
    sin_w0 = math.sin(w0)
    alpha = sin_w0 / 2.0 * math.sqrt((a + 1.0 / a) * (1.0 / slope - 1.0) + 2.0)
    two_sqrt_a_alpha = 2.0 * math.sqrt(a) * alpha
    b0 = a * ((a + 1.0) - (a - 1.0) * cos_w0 + two_sqrt_a_alpha)
    b1 = 2.0 * a * ((a - 1.0) - (a + 1.0) * cos_w0)
    b2 = a * ((a + 1.0) - (a - 1.0) * cos_w0 - two_sqrt_a_alpha)
    a0 = (a + 1.0) + (a - 1.0) * cos_w0 + two_sqrt_a_alpha
    a1 = -2.0 * ((a - 1.0) + (a + 1.0) * cos_w0)
    a2 = (a + 1.0) + (a - 1.0) * cos_w0 - two_sqrt_a_alpha
    return np.array([b0, b1, b2]) / a0, np.array([a0, a1, a2]) / a0


def apply_biquad(x: np.ndarray, b: np.ndarray, a: np.ndarray) -> np.ndarray:
    return signal.lfilter(b, a, x, axis=0)


def highpass(x: np.ndarray, sr: int, cutoff: float, order: int = 2) -> np.ndarray:
    sos = signal.butter(order, cutoff / (0.5 * sr), btype="highpass", output="sos")
    return signal.sosfilt(sos, x, axis=0)


def bandpass(x: np.ndarray, sr: int, lo: float, hi: float, order: int = 2) -> np.ndarray:
    nyq = 0.5 * sr
    sos = signal.butter(
        order, [max(10.0, lo) / nyq, min(nyq * 0.98, hi) / nyq], btype="bandpass", output="sos"
    )
    return signal.sosfilt(sos, x, axis=0)


def lowpass(x: np.ndarray, sr: int, cutoff: float, order: int = 2) -> np.ndarray:
    nyq = 0.5 * sr
    sos = signal.butter(order, min(nyq * 0.98, cutoff) / nyq, btype="lowpass", output="sos")
    return signal.sosfilt(sos, x, axis=0)


def find_impact_onset(x: np.ndarray, sr: int, search_window_sec: float | None = None) -> int:
    """Locate the primary sharp impact attack onset so lead-in is <= 5 ms."""
    n = len(x)
    if n == 0:
        return 0
    search_end = n if search_window_sec is None else min(n, int(search_window_sec * sr))
    seg = x[:search_end]
    win = max(8, int(0.002 * sr))
    env = np.sqrt(np.convolve(seg * seg, np.ones(win) / win, mode="same") + 1e-18)
    peak_val = float(np.max(env))
    if peak_val < 1e-5:
        return 0

    strong_idxs = np.where(env >= peak_val * 0.42)[0]
    first_strong = int(strong_idxs[0]) if len(strong_idxs) > 0 else int(np.argmax(env))

    thresh = peak_val * 0.08
    onset = first_strong
    while onset > 0 and env[onset] > thresh:
        onset -= 1
    onset = max(0, onset - int(0.0008 * sr))
    return onset


def organic_hf_exciter(
    x: np.ndarray,
    sr: int,
    drive: float = 2.4,
    hp_in: float = 1600.0,
    hp_out: float = 8200.0,
    target_air_pct: float = 1.6,
) -> np.ndarray:
    """Add smooth, envelope-tracked silky air (8.2-15.8 kHz) from organic source harmonics.

    Targets 1.0-2.5% energy share in 8-20 kHz (never muffled < 0.5%, never shrill > 4%).
    """
    if target_air_pct <= 0.0:
        return x
    cur_spec = measure_signal(x, sr, "tmp")
    cur_air = float(cur_spec.get("air8k_20kPct", 0.0))
    if cur_air >= target_air_pct:
        return x

    src_mid = highpass(x, sr, hp_in, order=2)
    rms_mid = float(np.sqrt(np.mean(src_mid * src_mid) + 1e-12))
    if rms_mid < 1e-6:
        src_mid = highpass(x, sr, 400.0, order=2)
        rms_mid = float(np.sqrt(np.mean(src_mid * src_mid) + 1e-12))
    if rms_mid < 1e-6:
        return x

    norm_hi = src_mid / (rms_mid * 2.5)
    excited = np.tanh(norm_hi * drive) + 0.45 * np.abs(np.tanh(norm_hi * (drive * 0.85)))
    excited -= np.mean(excited)
    air = bandpass(excited, sr, hp_out, 15800.0, order=3)

    win = max(16, int(0.004 * sr))
    env = np.sqrt(np.convolve(x * x, np.ones(win) / win, mode="same") + 1e-18)
    env_norm = env / (float(np.max(env)) + 1e-12)
    air = air * (env_norm ** 0.85)

    air_energy = float(np.sum(air * air))
    tot_energy = float(np.sum(x * x)) + 1e-12
    if air_energy < 1e-12:
        return x

    needed_frac = max(0.0, (target_air_pct - cur_air) / 100.0)
    scale = math.sqrt((needed_frac * tot_energy) / air_energy)
    return x + air * scale


# =============================================================================
# Physical Dry Transient Layers (Zero Boxy Early Reflections!)
# =============================================================================


def synth_punch_transient(length: int, sr: int, seed: int, weight: float = 1.25) -> np.ndarray:
    """Visceral meat/bone punch layer: deep chest thump + meaty mid-smack + warm bone snap."""
    rng = np.random.default_rng(seed)
    t = np.arange(length, dtype=np.float64) / sr
    out = np.zeros(length, dtype=np.float64)

    thud_len = min(length, int(0.145 * sr))
    tt = t[:thud_len]
    f0 = rng.uniform(96.0, 126.0)
    f_end = rng.uniform(44.0, 56.0)
    inst_freq = f_end + (f0 - f_end) * np.exp(-tt / 0.022)
    phase = 2.0 * math.pi * np.cumsum(inst_freq) / sr
    thud = np.sin(phase) * np.exp(-tt / rng.uniform(0.036, 0.052)) * (1.0 - np.exp(-tt / 0.0014))
    thud_warm = 0.28 * np.sin(2.0 * phase + 0.3) * np.exp(-tt / 0.020)
    out[:thud_len] += 0.92 * weight * (thud + thud_warm)

    slap_len = min(length, int(0.034 * sr))
    st = t[:slap_len]
    noise = rng.standard_normal(slap_len)
    meat_mid = bandpass(noise, sr, rng.uniform(260, 420), rng.uniform(1600, 2500), order=2) * np.exp(-st / 0.010)
    slap_hi = bandpass(noise, sr, rng.uniform(2500, 3400), rng.uniform(9500, 12600), order=2) * np.exp(-st / 0.0040)
    out[:slap_len] += 0.44 * meat_mid + 0.26 * slap_hi

    n_cracks = int(rng.integers(2, 4))
    for i in range(n_cracks):
        offset_ms = 0.8 + i * rng.uniform(4.0, 7.5)
        start = int(offset_ms * 0.001 * sr)
        c_len = min(length - start, int(0.015 * sr))
        if c_len <= 16:
            continue
        ct = np.arange(c_len, dtype=np.float64) / sr
        c_filt = bandpass(rng.standard_normal(c_len), sr, rng.uniform(1100, 1800), rng.uniform(6200, 9800), order=2)
        c_env = np.exp(-ct / rng.uniform(0.0018, 0.0032))
        amp = 0.36 if i == 0 else rng.uniform(0.16, 0.26)
        out[start : start + c_len] += amp * c_filt * c_env

    peak = float(np.max(np.abs(out)) + 1e-12)
    return out / peak


def synth_kick_transient(length: int, sr: int, seed: int) -> np.ndarray:
    """Heavy leather boot front kick: booming 50-95 Hz torso impact + denim cloth snap."""
    rng = np.random.default_rng(seed)
    t = np.arange(length, dtype=np.float64) / sr
    out = np.zeros(length, dtype=np.float64)

    thud_len = min(length, int(0.175 * sr))
    tt = t[:thud_len]
    f0 = rng.uniform(86.0, 108.0)
    f_end = rng.uniform(38.0, 48.0)
    inst_freq = f_end + (f0 - f_end) * np.exp(-tt / 0.026)
    phase = 2.0 * math.pi * np.cumsum(inst_freq) / sr
    out[:thud_len] += 1.0 * np.sin(phase) * np.exp(-tt / 0.056) * (1.0 - np.exp(-tt / 0.0016))

    snap_len = min(length, int(0.045 * sr))
    st = t[:snap_len]
    n_snap = rng.standard_normal(snap_len)
    cloth = bandpass(n_snap, sr, 900.0, 4800.0, order=2) * np.exp(-st / 0.012)
    leather = bandpass(n_snap, sr, 240.0, 900.0, order=2) * np.exp(-st / 0.024)
    out[:snap_len] += 0.36 * cloth + 0.42 * leather

    peak = float(np.max(np.abs(out)) + 1e-12)
    return out / peak


def synth_glass_transient(length: int, sr: int, seed: int) -> np.ndarray:
    """Clean dry thick-bottle impact + crisp crystalline fracture + natural tumbling shards."""
    rng = np.random.default_rng(seed)
    t = np.arange(length, dtype=np.float64) / sr
    out = np.zeros(length, dtype=np.float64)

    # Solid heavy bottle/head impact thud (80-200 Hz physical weight without hollow boxiness)
    thud_len = min(length, int(0.088 * sr))
    tt = t[:thud_len]
    f0 = rng.uniform(130.0, 168.0)
    f_end = rng.uniform(56.0, 74.0)
    inst_freq = f_end + (f0 - f_end) * np.exp(-tt / 0.015)
    phase = 2.0 * math.pi * np.cumsum(inst_freq) / sr
    out[:thud_len] += 0.90 * np.sin(phase) * np.exp(-tt / 0.025) * (1.0 - np.exp(-tt / 0.0010))

    # Crisp clean glass fracture crack (smoothed 3.5-5.5 kHz clatter, silky 7-14 kHz crystal)
    burst_len = min(length, int(0.044 * sr))
    bt = t[:burst_len]
    b_noise = rng.standard_normal(burst_len)
    b_mid = bandpass(b_noise, sr, 1800.0, 4200.0, order=2) * np.exp(-bt / rng.uniform(0.006, 0.010))
    b_air = bandpass(b_noise, sr, 7200.0, 14200.0, order=2) * np.exp(-bt / rng.uniform(0.005, 0.009))
    out[:burst_len] += 0.40 * b_mid + 0.30 * b_air

    # Clean dry glass shard tinkles scattering across floor (pure dry impulses, no canned echoes)
    max_scatter = min(0.70, (length / sr) - 0.05)
    n_shards = int(rng.integers(12, 18))
    for i in range(n_shards):
        offset_sec = rng.uniform(0.006, 0.085) if i < 5 else rng.uniform(0.085, max(0.15, max_scatter))
        start = int(offset_sec * sr)
        s_len = min(length - start, int(rng.uniform(0.016, 0.042) * sr))
        if s_len <= 24:
            continue
        st = np.arange(s_len, dtype=np.float64) / sr
        f1 = rng.uniform(3600.0, 10600.0)
        f2 = f1 * rng.uniform(1.26, 1.65)
        ring = (
            0.55 * np.sin(2.0 * math.pi * f1 * st + rng.uniform(0, 6.28)) * np.exp(-st / rng.uniform(0.005, 0.013))
            + 0.45 * np.sin(2.0 * math.pi * f2 * st + rng.uniform(0, 6.28)) * np.exp(-st / rng.uniform(0.003, 0.009))
        )
        click = bandpass(rng.standard_normal(s_len), sr, 5200.0, 12600.0, order=2) * np.exp(-st / 0.0016)
        amp = rng.uniform(0.06, 0.16) * math.exp(-offset_sec * 2.9)
        out[start : start + s_len] += amp * (0.56 * ring + 0.44 * click)

    peak = float(np.max(np.abs(out)) + 1e-12)
    return out / peak


def synth_shotgun_transient(length: int, sr: int, seed: int) -> np.ndarray:
    """Clean dry 12-gauge shotgun boom: heavy chest pressure sub + authoritative muzzle crack."""
    rng = np.random.default_rng(seed)
    t = np.arange(length, dtype=np.float64) / sr
    out = np.zeros(length, dtype=np.float64)

    boom_len = min(length, int(0.185 * sr))
    bt = t[:boom_len]
    f0 = rng.uniform(92.0, 112.0)
    f_end = rng.uniform(38.0, 48.0)
    inst_freq = f_end + (f0 - f_end) * np.exp(-bt / 0.028)
    phase = 2.0 * math.pi * np.cumsum(inst_freq) / sr
    boom = np.sin(phase) * np.exp(-bt / rng.uniform(0.048, 0.064)) * (1.0 - np.exp(-bt / 0.0010))
    low_rumble = bandpass(rng.standard_normal(boom_len), sr, 55.0, 240.0, order=2) * np.exp(-bt / 0.056)
    out[:boom_len] += 0.92 * boom + 0.48 * low_rumble

    crack_len = min(length, int(0.052 * sr))
    ct = t[:crack_len]
    c_noise = rng.standard_normal(crack_len)
    crack_body = bandpass(c_noise, sr, 950.0, 6200.0, order=2) * np.exp(-ct / rng.uniform(0.008, 0.012))
    crack_air = bandpass(c_noise, sr, 5800.0, 13800.0, order=2) * np.exp(-ct / rng.uniform(0.004, 0.0065))
    out[:crack_len] += 0.54 * crack_body + 0.30 * crack_air

    peak = float(np.max(np.abs(out)) + 1e-12)
    return out / peak


def synth_pistol_transient(length: int, sr: int, seed: int) -> np.ndarray:
    """Snappy tight 9mm handgun crack — crisper, faster, less sub-heavy than 12-gauge shotgun."""
    rng = np.random.default_rng(seed)
    t = np.arange(length, dtype=np.float64) / sr
    out = np.zeros(length, dtype=np.float64)

    pop_len = min(length, int(0.085 * sr))
    pt = t[:pop_len]
    f0 = rng.uniform(135.0, 165.0)
    f_end = rng.uniform(58.0, 74.0)
    inst_freq = f_end + (f0 - f_end) * np.exp(-pt / 0.012)
    phase = 2.0 * math.pi * np.cumsum(inst_freq) / sr
    out[:pop_len] += 0.72 * np.sin(phase) * np.exp(-pt / 0.022) * (1.0 - np.exp(-pt / 0.0006))

    crack_len = min(length, int(0.036 * sr))
    ct = t[:crack_len]
    c_noise = rng.standard_normal(crack_len)
    crack_mid = bandpass(c_noise, sr, 1400.0, 7200.0, order=2) * np.exp(-ct / 0.0065)
    crack_hi = bandpass(c_noise, sr, 6500.0, 14500.0, order=2) * np.exp(-ct / 0.0038)
    out[:crack_len] += 0.64 * crack_mid + 0.38 * crack_hi

    peak = float(np.max(np.abs(out)) + 1e-12)
    return out / peak


def synth_wood_transient(length: int, sr: int, seed: int, splinter: bool = False) -> np.ndarray:
    """Hardwood impact knock with tight 70-130 Hz punch weight + crisp dry wood splinter snaps."""
    rng = np.random.default_rng(seed)
    t = np.arange(length, dtype=np.float64) / sr
    out = np.zeros(length, dtype=np.float64)

    thud_len = min(length, int(0.115 * sr))
    tt = t[:thud_len]
    f0 = rng.uniform(108.0, 132.0)
    f_end = rng.uniform(58.0, 72.0)
    inst_freq = f_end + (f0 - f_end) * np.exp(-tt / 0.014)
    phase = 2.0 * math.pi * np.cumsum(inst_freq) / sr
    out[:thud_len] += 0.94 * np.sin(phase) * np.exp(-tt / 0.028) * (1.0 - np.exp(-tt / 0.0009))

    count = int(rng.integers(5, 8)) if splinter else int(rng.integers(3, 5))
    for i in range(count):
        start = int((i * rng.uniform(0.012, 0.052 if splinter else 0.034)) * sr)
        c_len = min(length - start, int(0.022 * sr))
        if c_len <= 24:
            continue
        ct = np.arange(c_len, dtype=np.float64) / sr
        c_filt = bandpass(rng.standard_normal(c_len), sr, rng.uniform(880, 1450), rng.uniform(4600, 8200), order=2)
        amp = 0.50 if i == 0 else rng.uniform(0.18, 0.34) * math.exp(-i * 0.20)
        out[start : start + c_len] += amp * c_filt * np.exp(-ct / 0.0034)

    peak = float(np.max(np.abs(out)) + 1e-12)
    return out / peak


def synth_metal_transient(length: int, sr: int, seed: int, bright_parry: bool = False) -> np.ndarray:
    """Dry metallic impact / steel parry clash with solid physical weight & smooth inharmonic modes."""
    rng = np.random.default_rng(seed)
    t = np.arange(length, dtype=np.float64) / sr
    out = np.zeros(length, dtype=np.float64)

    # Physical contact click (kept crisp without piercing 4-5 kHz spike)
    clk_len = min(length, int(0.022 * sr))
    ct = t[:clk_len]
    clk = bandpass(rng.standard_normal(clk_len), sr, 1600.0, 11800.0, order=2) * np.exp(-ct / 0.0032)
    out[:clk_len] += 0.50 * clk

    # Physical weapon impact body (even steel-on-steel parry carries solid handle/wrist thud at 85-200 Hz)
    thud_len = min(length, int((0.088 if bright_parry else 0.125) * sr))
    tt = t[:thud_len]
    f0 = rng.uniform(118.0, 156.0) if bright_parry else rng.uniform(108.0, 142.0)
    f_end = rng.uniform(58.0, 76.0) if bright_parry else rng.uniform(48.0, 66.0)
    phase = 2.0 * math.pi * np.cumsum(f_end + (f0 - f_end) * np.exp(-tt / 0.015)) / sr
    out[:thud_len] += (0.68 if bright_parry else 0.88) * np.sin(phase) * np.exp(-tt / (0.024 if bright_parry else 0.032))

    # Natural damped inharmonic steel modes (warm, smooth decay — zero thin clattery tin!)
    base_f = rng.uniform(1280.0, 1680.0) if bright_parry else rng.uniform(560.0, 820.0)
    ratios = [1.0, 1.47, 2.13, 2.91, 3.84]
    ring_len = min(length, int((0.25 if bright_parry else 0.20) * sr))
    rt = t[:ring_len]
    for idx, r in enumerate(ratios):
        freq = base_f * r * rng.uniform(0.97, 1.03)
        if freq > 13200.0:
            continue
        tau = (0.056 if bright_parry else 0.042) / (1.0 + idx * 0.52)
        amp = (0.21 if bright_parry else 0.18) / (1.0 + idx * 0.42)
        out[:ring_len] += amp * np.sin(2.0 * math.pi * freq * rt + rng.uniform(0, 6.28)) * np.exp(-rt / tau)

    peak = float(np.max(np.abs(out)) + 1e-12)
    return out / peak


def synth_blade_transient(length: int, sr: int, seed: int) -> np.ndarray:
    """Razor steel zip + visceral meaty flesh cleave weight."""
    rng = np.random.default_rng(seed)
    t = np.arange(length, dtype=np.float64) / sr
    out = np.zeros(length, dtype=np.float64)

    zip_len = min(length, int(0.052 * sr))
    zt = t[:zip_len]
    z_noise = rng.standard_normal(zip_len)
    steel_zip = bandpass(z_noise, sr, 5200.0, 13400.0, order=2) * np.exp(-zt / 0.010)
    wet_tear = bandpass(z_noise, sr, 750.0, 2900.0, order=2) * np.exp(-zt / 0.018)
    out[:zip_len] += 0.44 * steel_zip + 0.52 * wet_tear

    # Strong physical flesh/chest thud under slash so blades hit with satisfying visceral weight
    thud_len = min(length, int(0.115 * sr))
    tt = t[:thud_len]
    phase = 2.0 * math.pi * np.cumsum(54.0 + 82.0 * np.exp(-tt / 0.018)) / sr
    out[:thud_len] += 0.82 * np.sin(phase) * np.exp(-tt / 0.034) * (1.0 - np.exp(-tt / 0.0012))

    peak = float(np.max(np.abs(out)) + 1e-12)
    return out / peak


def synth_gore_transient(length: int, sr: int, seed: int, dismember: bool = False) -> np.ndarray:
    """Wet pressurized gore crunch + bone/tissue tear."""
    rng = np.random.default_rng(seed)
    t = np.arange(length, dtype=np.float64) / sr
    out = np.zeros(length, dtype=np.float64)

    thud_len = min(length, int(0.11 * sr))
    tt = t[:thud_len]
    phase = 2.0 * math.pi * np.cumsum(52.0 + 88.0 * np.exp(-tt / 0.018)) / sr
    out[:thud_len] += (0.80 if dismember else 0.58) * np.sin(phase) * np.exp(-tt / 0.032)

    n_pops = 4 if dismember else 3
    for i in range(n_pops):
        start = int((i * rng.uniform(0.008, 0.026)) * sr)
        p_len = min(length - start, int(0.028 * sr))
        if p_len <= 24:
            continue
        pt = np.arange(p_len, dtype=np.float64) / sr
        p_n = rng.standard_normal(p_len)
        wet = bandpass(p_n, sr, rng.uniform(1100, 2200), rng.uniform(5500, 10500), order=2) * np.exp(-pt / 0.006)
        out[start : start + p_len] += (0.50 if i == 0 else rng.uniform(0.20, 0.34)) * wet

    peak = float(np.max(np.abs(out)) + 1e-12)
    return out / peak


def synth_power_transient(length: int, sr: int, seed: int, kind: str) -> np.ndarray:
    """Tight punchy upper impact crack (2-6 kHz) + controlled deep sub-bass drop (50-120 Hz).

    Zero cavernous hall boom — stays tight so the unified indoor room bus glues powers & hits!
    """
    rng = np.random.default_rng(seed)
    t = np.arange(length, dtype=np.float64) / sr
    out = np.zeros(length, dtype=np.float64)

    if kind == "power-smite":
        # Tight blinding overhead lightning snap + controlled punchy thunder drop
        crack_len = min(length, int(0.075 * sr))
        ct = t[:crack_len]
        cn = rng.standard_normal(crack_len)
        out[:crack_len] += 0.72 * bandpass(cn, sr, 2000.0, 6200.0, order=2) * np.exp(-ct / 0.014)
        out[:crack_len] += 0.44 * bandpass(cn, sr, 6200.0, 14500.0, order=2) * np.exp(-ct / 0.010)
        boom_len = min(length, int(0.28 * sr))
        bt = t[:boom_len]
        phase = 2.0 * math.pi * np.cumsum(46.0 + 74.0 * np.exp(-bt / 0.036)) / sr
        out[:boom_len] += 0.92 * np.sin(phase) * np.exp(-bt / 0.095) * (1.0 - np.exp(-bt / 0.0014))
    else:
        # Tight concussive kinetic slam (punchy 2-6 kHz impact crack + controlled 48-115 Hz drop)
        crack_len = min(length, int(0.068 * sr))
        ct = t[:crack_len]
        cn = rng.standard_normal(crack_len)
        out[:crack_len] += 0.64 * bandpass(cn, sr, 1800.0, 5600.0, order=2) * np.exp(-ct / 0.012)
        out[:crack_len] += 0.34 * bandpass(cn, sr, 5600.0, 12800.0, order=2) * np.exp(-ct / 0.008)
        boom_len = min(length, int(0.30 * sr))
        bt = t[:boom_len]
        phase = 2.0 * math.pi * np.cumsum(44.0 + 78.0 * np.exp(-bt / 0.040)) / sr
        out[:boom_len] += 0.96 * np.sin(phase) * np.exp(-bt / 0.105) * (1.0 - np.exp(-bt / 0.0014))
        gust_len = min(length, int(0.14 * sr))
        gt = t[:gust_len]
        out[:gust_len] += 0.30 * bandpass(rng.standard_normal(gust_len), sr, 650.0, 4800.0, order=2) * np.exp(-gt / 0.035)

    peak = float(np.max(np.abs(out)) + 1e-12)
    return out / peak


def soft_limit(x: np.ndarray, ceiling_db: float = -1.5) -> np.ndarray:
    """Transparent soft-knee limiter ensuring zero digital clipping (works for mono or stereo)."""
    ceiling = 10.0 ** (ceiling_db / 20.0)
    peak = float(np.max(np.abs(x)) + 1e-12)
    if peak > ceiling:
        y = np.tanh(x / (ceiling * 1.18)) * (ceiling * 1.18)
        y_peak = float(np.max(np.abs(y)) + 1e-12)
        return y * (ceiling / y_peak)
    return x * (ceiling / peak)


def apply_fades(x: np.ndarray, sr: int, fade_in_ms: float = 0.5, fade_out_ms: float = 48.0) -> np.ndarray:
    y = x.copy()
    fi = min(len(y) // 4, int(fade_in_ms * 0.001 * sr))
    if fi > 1:
        ramp_in = np.linspace(0.0, 1.0, fi)
        y[:fi] *= ramp_in[:, None] if y.ndim == 2 else ramp_in
    fo = min(len(y) // 2, int(fade_out_ms * 0.001 * sr))
    if fo > 1:
        ramp_out = 0.5 * (1.0 + np.cos(np.linspace(0.0, math.pi, fo)))
        y[-fo:] *= ramp_out[:, None] if y.ndim == 2 else ramp_out
    return y


# =============================================================================
# Music & Ambience/Loop Mastering
# =============================================================================


def process_music(in_path: Path, out_path: Path, style: str = "music-rock") -> dict[str, Any]:
    """Genre-tailored mastering for ACE-Step music loops (zero clipping, balanced air)."""
    raw, sr = sf.read(str(in_path), dtype="float32", always_2d=True)
    data = raw.astype(np.float64)
    if data.shape[1] == 1:
        data = np.repeat(data, 2, axis=1)
    if sr != SR:
        data = signal.resample_poly(data, SR, sr, axis=0)
        sr = SR

    data = data - np.mean(data, axis=0, keepdims=True)
    data = highpass(data, sr, 38.0, order=2)

    if style in ("music-rock", "music-rock-calm"):
        # Authentic raw Marshall tube-amp hard-rock guitar grit + punchy low-mid drum glue + live crash air
        is_calm = style == "music-rock-calm"
        b, a = biquad_lowshelf(sr, 105.0, -3.2 if is_calm else -2.6, 0.7)
        data = apply_biquad(data, b, a)
        b, a = biquad_peaking(sr, 255.0, 2.8 if is_calm else 3.2, 0.85)
        data = apply_biquad(data, b, a)
        b, a = biquad_peaking(sr, 1750.0, 3.0 if is_calm else 2.4, 0.95)
        data = apply_biquad(data, b, a)
        b, a = biquad_peaking(sr, 4200.0, -1.0, 1.1)
        data = apply_biquad(data, b, a)
        b, a = biquad_highshelf(sr, 8400.0, 2.8 if is_calm else 1.8, 0.7)
        data = apply_biquad(data, b, a)
        mid_band = bandpass(data, sr, 140.0, 2800.0, order=2)
        rms = float(np.sqrt(np.mean(mid_band * mid_band) + 1e-12))
        if rms > 1e-6:
            drive = 2.05 if is_calm else 2.25
            blend = 0.36 if is_calm else 0.40
            norm_mid = mid_band / (rms * 2.1)
            sat = np.tanh((norm_mid + 0.16) * drive) - math.tanh(0.16 * drive)
            sat = sat * (rms * 2.05)
            data = data + blend * (sat - mid_band)
    elif style == "music-disco":
        # Lush, punchy, sparkling 1978 disco action mix (targets ~810-860 Hz centroid, 2.2-3.0% 8-20 kHz air)
        b, a = biquad_peaking(sr, 82.0, 1.8, 1.0)
        data = apply_biquad(data, b, a)
        b, a = biquad_peaking(sr, 390.0, -1.4, 1.0)
        data = apply_biquad(data, b, a)
        b, a = biquad_peaking(sr, 2800.0, 0.8, 1.0)
        data = apply_biquad(data, b, a)
        b, a = biquad_highshelf(sr, 9600.0, -1.2, 0.7)
        data = apply_biquad(data, b, a)
    elif style == "music-calm":
        # Warm smoky blues-rock jukebox / institutional tension with clear ride/hi-hat air
        b, a = biquad_peaking(sr, 220.0, 1.4, 0.9)
        data = apply_biquad(data, b, a)
        b, a = biquad_highshelf(sr, 8000.0, 2.0, 0.7)
        data = apply_biquad(data, b, a)
    elif style == "music-prison":
        # Crushing industrial chug + metallic snare snap + tight sub
        b, a = biquad_lowshelf(sr, 90.0, -1.2, 0.7)
        data = apply_biquad(data, b, a)
        b, a = biquad_peaking(sr, 240.0, 2.4, 0.9)
        data = apply_biquad(data, b, a)
        b, a = biquad_peaking(sr, 2400.0, 2.2, 1.0)
        data = apply_biquad(data, b, a)
        b, a = biquad_highshelf(sr, 8200.0, 2.2, 0.7)
        data = apply_biquad(data, b, a)

    data = soft_limit(data, ceiling_db=-1.2)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(out_path), data.astype(np.float32), sr, subtype="PCM_16")
    return measure_signal(data, sr, str(out_path.name))


def process_ambience(in_path: Path, out_path: Path, is_berserk: bool = False) -> dict[str, Any]:
    """Master clean stereo ambience or warm sub-bass fiery Berserk rumble loop."""
    raw, sr = sf.read(str(in_path), dtype="float32", always_2d=True)
    data = raw.astype(np.float64)
    if data.shape[1] == 1:
        data = np.repeat(data, 2, axis=1)
    if sr != SR:
        data = signal.resample_poly(data, SR, sr, axis=0)
        sr = SR

    data = data - np.mean(data, axis=0, keepdims=True)
    if is_berserk:
        # Warm pulsing sub-bass fiery roar — ZERO sawtooth/square buzz!
        data = highpass(data, sr, 30.0, order=2)
        b, a = biquad_lowshelf(sr, 120.0, 4.5, 0.7)
        data = apply_biquad(data, b, a)
        b, a = biquad_peaking(sr, 420.0, -2.5, 1.0)
        data = apply_biquad(data, b, a)
        # Keep natural fiery crackle air while keeping the body deep and ominous
        b, a = biquad_highshelf(sr, 6500.0, -1.5, 0.7)
        data = apply_biquad(data, b, a)
    else:
        data = highpass(data, sr, 42.0, order=2)
        b, a = biquad_lowshelf(sr, 160.0, 2.2, 0.7)
        data = apply_biquad(data, b, a)
        b, a = biquad_highshelf(sr, 5800.0, -2.0, 0.7)
        data = apply_biquad(data, b, a)

    data = soft_limit(data, ceiling_db=-2.0)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(out_path), data.astype(np.float32), sr, subtype="PCM_16")
    return measure_signal(data, sr, str(out_path.name))


# =============================================================================
# Dry SFX Category Dispatcher (Zero Boxy Baked Room Reflections!)
# =============================================================================


CATEGORY_DEFAULTS: dict[str, dict[str, float]] = {
    "punch-flesh": {"dur": 0.34, "tmix": 0.44, "emix": 1.75, "fade_out": 36.0},
    "punch-heavy": {"dur": 0.50, "tmix": 0.52, "emix": 1.80, "fade_out": 50.0},
    "front-kick": {"dur": 0.42, "tmix": 0.50, "emix": 1.55, "fade_out": 44.0},
    "block-thud": {"dur": 0.28, "tmix": 0.30, "emix": 1.25, "fade_out": 32.0},
    "swing-light": {"dur": 0.24, "tmix": 0.0, "emix": 1.65, "fade_out": 28.0},
    "swing-heavy": {"dur": 0.36, "tmix": 0.0, "emix": 1.40, "fade_out": 38.0},
    "swing-sharp": {"dur": 0.28, "tmix": 0.0, "emix": 2.00, "fade_out": 30.0},
    "parry-clang": {"dur": 0.54, "tmix": 0.36, "emix": 2.30, "fade_out": 55.0},
    "glass-shatter": {"dur": 0.84, "tmix": 0.28, "emix": 2.15, "fade_out": 72.0},
    "wood-crack": {"dur": 0.56, "tmix": 0.34, "emix": 1.80, "fade_out": 54.0},
    "wood-splinter": {"dur": 0.68, "tmix": 0.36, "emix": 1.90, "fade_out": 64.0},
    "metal-clang": {"dur": 0.48, "tmix": 0.34, "emix": 2.05, "fade_out": 50.0},
    "iron-crunch": {"dur": 0.48, "tmix": 0.42, "emix": 1.75, "fade_out": 50.0},
    "blade-slice": {"dur": 0.38, "tmix": 0.38, "emix": 2.15, "fade_out": 40.0},
    "machete-draw": {"dur": 0.52, "tmix": 0.24, "emix": 2.25, "fade_out": 50.0},
    "shotgun-blast": {"dur": 0.58, "tmix": 0.46, "emix": 2.00, "fade_out": 58.0},
    "pistol-shot": {"dur": 0.30, "tmix": 0.46, "emix": 2.15, "fade_out": 34.0},
    "gun-empty-click": {"dur": 0.16, "tmix": 0.22, "emix": 2.10, "fade_out": 20.0},
    "shell-clatter": {"dur": 0.38, "tmix": 0.0, "emix": 2.20, "fade_out": 38.0},
    "gore-splat": {"dur": 0.38, "tmix": 0.36, "emix": 1.75, "fade_out": 40.0},
    "dismember-rip": {"dur": 0.48, "tmix": 0.44, "emix": 1.85, "fade_out": 48.0},
    "body-fall": {"dur": 0.42, "tmix": 0.34, "emix": 1.35, "fade_out": 44.0},
    "footstep-boot": {"dur": 0.18, "tmix": 0.0, "emix": 1.60, "fade_out": 22.0},
    "footstep-land": {"dur": 0.28, "tmix": 0.28, "emix": 1.45, "fade_out": 32.0},
    "grunt-hit": {"dur": 0.46, "tmix": 0.0, "emix": 1.50, "fade_out": 44.0},
    "brawler-shout": {"dur": 0.52, "tmix": 0.0, "emix": 1.55, "fade_out": 48.0},
    "ko-groan": {"dur": 0.68, "tmix": 0.0, "emix": 1.35, "fade_out": 60.0},
    "boss-roar": {"dur": 1.10, "tmix": 0.22, "emix": 1.55, "fade_out": 85.0},
    "power-shockwave": {"dur": 0.78, "tmix": 0.56, "emix": 1.85, "fade_out": 85.0},
    "power-berserk-start": {"dur": 0.80, "tmix": 0.48, "emix": 1.85, "fade_out": 85.0},
    "power-berserk-end": {"dur": 0.68, "tmix": 0.0, "emix": 1.45, "fade_out": 65.0},
    "power-smite": {"dur": 0.86, "tmix": 0.56, "emix": 2.15, "fade_out": 90.0},
    "power-smite-aim": {"dur": 0.48, "tmix": 0.0, "emix": 1.95, "fade_out": 48.0},
    "brawl-ignite": {"dur": 1.05, "tmix": 0.0, "emix": 1.80, "fade_out": 75.0},
    "stinger": {"dur": 1.45, "tmix": 0.0, "emix": 1.65, "fade_out": 110.0},
    "ui-click": {"dur": 0.14, "tmix": 0.0, "emix": 1.90, "fade_out": 18.0},
    "weapon-pickup": {"dur": 0.22, "tmix": 0.0, "emix": 1.75, "fade_out": 26.0},
    "weapon-throw": {"dur": 0.30, "tmix": 0.0, "emix": 1.60, "fade_out": 32.0},
}


def process_clip(
    in_path: Path,
    out_path: Path,
    category: str,
    seed: int,
    duration_sec: float | None = None,
    transient_mix: float | None = None,
    exciter_mix: float | None = None,
    trim_offset_ms: float = 0.0,
    start_sec: float | None = None,
) -> dict[str, Any]:
    if category in ("music-rock", "music-warm-grit"):
        return process_music(in_path, out_path, style="music-rock")
    if category == "music-rock-calm":
        return process_music(in_path, out_path, style="music-rock-calm")
    if category == "music-disco":
        return process_music(in_path, out_path, style="music-disco")
    if category == "music-calm":
        return process_music(in_path, out_path, style="music-calm")
    if category == "music-prison":
        return process_music(in_path, out_path, style="music-prison")
    if category in ("ambience-bar", "ambience"):
        return process_ambience(in_path, out_path, is_berserk=False)
    if category == "loop-berserk":
        return process_ambience(in_path, out_path, is_berserk=True)

    if category not in CATEGORY_DEFAULTS:
        raise ValueError(f"Unsupported category: {category}")

    raw, sr = sf.read(str(in_path), dtype="float32", always_2d=True)
    mono = to_mono(raw)
    if sr != SR:
        mono = signal.resample_poly(mono, SR, sr)
        sr = SR

    mono = mono - np.mean(mono)
    onset = max(0, int(start_sec * sr)) if start_sec is not None else find_impact_onset(mono, sr)
    onset = max(0, onset + int(trim_offset_ms * 0.001 * sr))
    mono = mono[onset:]

    cfg = CATEGORY_DEFAULTS[category]
    target_dur = duration_sec if duration_sec is not None else cfg["dur"]
    tmix = transient_mix if transient_mix is not None else cfg["tmix"]
    emix = exciter_mix if exciter_mix is not None else cfg["emix"]

    target_len = int(target_dur * sr)
    if len(mono) > target_len:
        mono = mono[:target_len]
    elif len(mono) < target_len:
        mono = np.pad(mono, (0, target_len - len(mono)))

    mono = mono / (float(np.max(np.abs(mono))) + 1e-12)

    if category == "punch-flesh":
        body = highpass(mono, sr, 42.0, order=2)
        b, a = biquad_lowshelf(sr, 135.0, 4.2, 0.7)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 440.0, -2.2, 1.1)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 2800.0, 2.0, 1.1)
        body = apply_biquad(body, b, a)
        mixed = body + tmix * synth_punch_transient(len(body), sr, seed=seed, weight=1.0)
        mixed = organic_hf_exciter(mixed, sr, drive=2.5, hp_in=1500.0, hp_out=8300.0, target_air_pct=emix)

    elif category == "punch-heavy":
        body = highpass(mono, sr, 36.0, order=2)
        b, a = biquad_lowshelf(sr, 130.0, 5.2, 0.7)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 195.0, 2.6, 1.0)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 450.0, -2.4, 1.2)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 2400.0, 1.6, 1.1)
        body = apply_biquad(body, b, a)
        mixed = body + tmix * synth_punch_transient(len(body), sr, seed=seed, weight=1.38)
        mixed = organic_hf_exciter(mixed, sr, drive=2.6, hp_in=1500.0, hp_out=8300.0, target_air_pct=emix)

    elif category == "front-kick":
        body = highpass(mono, sr, 34.0, order=2)
        b, a = biquad_lowshelf(sr, 120.0, 5.0, 0.7)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 420.0, -2.4, 1.1)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 2200.0, 1.5, 1.0)
        body = apply_biquad(body, b, a)
        mixed = body + tmix * synth_kick_transient(len(body), sr, seed=seed)
        mixed = organic_hf_exciter(mixed, sr, drive=2.4, hp_in=1400.0, hp_out=8300.0, target_air_pct=emix)

    elif category == "block-thud":
        body = highpass(mono, sr, 48.0, order=2)
        b, a = biquad_peaking(sr, 150.0, 3.6, 0.9)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 480.0, -2.0, 1.1)
        body = apply_biquad(body, b, a)
        mixed = body + tmix * synth_punch_transient(len(body), sr, seed=seed, weight=0.75)
        mixed = organic_hf_exciter(mixed, sr, drive=2.3, hp_in=1400.0, hp_out=8300.0, target_air_pct=emix)

    elif category == "glass-shatter":
        body = highpass(mono, sr, 58.0, order=2)
        b, a = biquad_lowshelf(sr, 175.0, 3.2, 0.7)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 420.0, -2.4, 1.0)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 1850.0, 1.2, 1.0)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 4400.0, -3.6, 0.95)
        body = apply_biquad(body, b, a)
        mixed = body + tmix * synth_glass_transient(len(body), sr, seed=seed)
        mixed = organic_hf_exciter(mixed, sr, drive=2.2, hp_in=3000.0, hp_out=8600.0, target_air_pct=emix)

    elif category in ("wood-crack", "wood-splinter"):
        body = highpass(mono, sr, 48.0, order=2)
        # Tighten 70-130 Hz punch weight without bloating 200-350 Hz hollowness
        b, a = biquad_peaking(sr, 98.0, 3.4, 1.05)
        body = apply_biquad(body, b, a)
        # Deeper scoop on 350-500 Hz boxiness (-4.6 dB total, -2.4 dB cleaner than R2)
        b, a = biquad_peaking(sr, 415.0, -4.6, 0.85)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 1650.0, 2.4, 1.0)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 4600.0, -1.8, 1.0)
        body = apply_biquad(body, b, a)
        mixed = body + tmix * synth_wood_transient(len(body), sr, seed=seed, splinter=(category == "wood-splinter"))
        mixed = organic_hf_exciter(mixed, sr, drive=2.4, hp_in=1600.0, hp_out=8400.0, target_air_pct=emix)

    elif category in ("metal-clang", "parry-clang", "machete-draw"):
        is_parry = category in ("parry-clang", "machete-draw")
        body = highpass(mono, sr, 55.0 if category == "parry-clang" else (95.0 if category == "machete-draw" else 48.0), order=2)
        if category != "machete-draw":
            b, a = biquad_lowshelf(sr, 170.0, 3.2, 0.7)
            body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 450.0, -2.4, 1.1)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 2200.0 if is_parry else 1650.0, 1.8, 1.0)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 4400.0, -3.0, 0.95)
        body = apply_biquad(body, b, a)
        mixed = body + tmix * synth_metal_transient(len(body), sr, seed=seed, bright_parry=is_parry)
        mixed = organic_hf_exciter(mixed, sr, drive=2.3, hp_in=2400.0, hp_out=8600.0, target_air_pct=emix)

    elif category == "iron-crunch":
        body = highpass(mono, sr, 38.0, order=2)
        b, a = biquad_lowshelf(sr, 130.0, 5.0, 0.7)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 440.0, -2.4, 1.1)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 2100.0, 1.8, 1.0)
        body = apply_biquad(body, b, a)
        mixed = (
            body
            + (tmix * 0.6) * synth_punch_transient(len(body), sr, seed=seed, weight=1.3)
            + (tmix * 0.45) * synth_metal_transient(len(body), sr, seed=seed + 19, bright_parry=False)
        )
        mixed = organic_hf_exciter(mixed, sr, drive=2.5, hp_in=1600.0, hp_out=8300.0, target_air_pct=emix)

    elif category == "blade-slice":
        body = highpass(mono, sr, 42.0, order=2)
        b, a = biquad_lowshelf(sr, 165.0, 3.8, 0.7)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 440.0, -2.2, 1.1)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 2600.0, 1.8, 1.0)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 4800.0, -2.2, 1.0)
        body = apply_biquad(body, b, a)
        mixed = body + tmix * synth_blade_transient(len(body), sr, seed=seed)
        mixed = organic_hf_exciter(mixed, sr, drive=2.4, hp_in=2200.0, hp_out=8600.0, target_air_pct=emix)

    elif category == "shotgun-blast":
        body = highpass(mono, sr, 36.0, order=2)
        b, a = biquad_lowshelf(sr, 120.0, 4.8, 0.7)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 180.0, 2.4, 0.9)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 430.0, -2.8, 1.0)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 2400.0, 1.8, 1.0)
        body = apply_biquad(body, b, a)
        mixed = body + tmix * synth_shotgun_transient(len(body), sr, seed=seed)
        mixed = organic_hf_exciter(mixed, sr, drive=2.6, hp_in=1600.0, hp_out=8300.0, target_air_pct=emix)

    elif category == "pistol-shot":
        body = highpass(mono, sr, 54.0, order=2)
        b, a = biquad_peaking(sr, 440.0, -2.6, 1.0)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 2900.0, 2.2, 1.0)
        body = apply_biquad(body, b, a)
        mixed = body + tmix * synth_pistol_transient(len(body), sr, seed=seed)
        mixed = organic_hf_exciter(mixed, sr, drive=2.5, hp_in=1800.0, hp_out=8400.0, target_air_pct=emix)

    elif category in ("gore-splat", "dismember-rip"):
        body = highpass(mono, sr, 42.0, order=2)
        b, a = biquad_lowshelf(sr, 140.0, 3.6, 0.7)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 420.0, -2.2, 1.1)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 2400.0, 1.8, 1.0)
        body = apply_biquad(body, b, a)
        mixed = body + tmix * synth_gore_transient(len(body), sr, seed=seed, dismember=(category == "dismember-rip"))
        mixed = organic_hf_exciter(mixed, sr, drive=2.5, hp_in=1500.0, hp_out=8300.0, target_air_pct=emix)

    elif category in ("body-fall", "footstep-land"):
        body = highpass(mono, sr, 36.0, order=2)
        b, a = biquad_lowshelf(sr, 130.0, 4.4, 0.7)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 440.0, -2.0, 1.1)
        body = apply_biquad(body, b, a)
        mixed = body + tmix * synth_kick_transient(len(body), sr, seed=seed)
        mixed = organic_hf_exciter(mixed, sr, drive=2.4, hp_in=1300.0, hp_out=8300.0, target_air_pct=emix)

    elif category in ("grunt-hit", "brawler-shout", "ko-groan", "boss-roar"):
        body = highpass(mono, sr, 72.0, order=2)
        b, a = biquad_peaking(sr, 210.0, 2.6, 1.0)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 460.0, -1.6, 1.1)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 2000.0, 2.2, 1.1)
        body = apply_biquad(body, b, a)
        mixed = body
        if category == "boss-roar" and tmix > 0.0:
            mixed = mixed + tmix * synth_power_transient(len(body), sr, seed=seed, kind="power-shockwave")
        mixed = organic_hf_exciter(mixed, sr, drive=2.7, hp_in=900.0, hp_out=8300.0, target_air_pct=emix)

    elif category in ("power-shockwave", "power-berserk-start", "power-smite"):
        body = highpass(mono, sr, 36.0, order=2)
        # Tight tail-tamer removes cavernous mismatched synthetic hall boom from raw TangoFlux takes
        t_env = np.arange(len(body), dtype=np.float64) / sr
        tail_tamer = np.where(t_env > 0.20, np.exp(-(t_env - 0.20) / 0.20), 1.0)
        body = body * tail_tamer
        b, a = biquad_lowshelf(sr, 115.0, 3.6, 0.7)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 380.0, -3.2, 1.0)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 2900.0, 3.2, 0.95)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 5200.0, 1.4, 1.1)
        body = apply_biquad(body, b, a)
        mixed = body + tmix * synth_power_transient(len(body), sr, seed=seed, kind=category)
        mixed = organic_hf_exciter(mixed, sr, drive=2.5, hp_in=1700.0, hp_out=8500.0, target_air_pct=emix)

    else:
        # Swings, footsteps, gun-empty-click, shell-clatter, berserk-end, igniters, stingers, UI clicks
        hp = 90.0 if category in ("ui-click", "gun-empty-click", "shell-clatter", "swing-sharp") else 48.0
        body = highpass(mono, sr, hp, order=2)
        b, a = biquad_peaking(sr, 440.0, -1.8, 1.1)
        body = apply_biquad(body, b, a)
        b, a = biquad_peaking(sr, 2600.0, 1.8, 1.0)
        body = apply_biquad(body, b, a)
        mixed = body
        if category == "gun-empty-click" and tmix > 0.0:
            mixed = mixed + tmix * synth_metal_transient(len(body), sr, seed=seed, bright_parry=True)
        mixed = organic_hf_exciter(mixed, sr, drive=2.5, hp_in=1400.0, hp_out=8300.0, target_air_pct=emix)

    mixed = apply_fades(mixed, sr, fade_in_ms=0.4, fade_out_ms=cfg["fade_out"])
    mixed = soft_limit(mixed, ceiling_db=-1.5)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(out_path), mixed.astype(np.float32), sr, subtype="PCM_16")
    return measure_signal(mixed, sr, str(out_path.name))


def measure_signal(samples: np.ndarray, sr: int, label: str) -> dict[str, Any]:
    mono = to_mono(samples)
    n = len(mono)
    if n == 0:
        return {"file": label, "durationSec": 0.0}
    peak = float(np.max(np.abs(mono)))
    rms = float(np.sqrt(np.mean(mono * mono)))
    peak_db = round(20.0 * math.log10(peak), 2) if peak > 1e-12 else -120.0
    rms_db = round(20.0 * math.log10(rms), 1) if rms > 1e-12 else -120.0

    thresh = 10.0 ** (-40.0 / 20.0)
    above = np.where(np.abs(mono) >= thresh)[0]
    lead_ms = round((int(above[0]) / sr) * 1000.0, 1) if len(above) > 0 else round((n / sr) * 1000.0, 1)

    fft_size = 2048
    hop = 1024
    win = np.hanning(fft_size)
    if n < fft_size:
        padded = np.pad(mono, (0, fft_size - n))
        frames = [padded * win]
    else:
        starts = list(range(0, n - fft_size + 1, hop))
        if len(starts) > 400:
            step = max(1, len(starts) // 400)
            starts = starts[::step]
        frames = [mono[s : s + fft_size] * win for s in starts]

    power = np.zeros(fft_size // 2 + 1, dtype=np.float64)
    for fr in frames:
        spec = np.fft.rfft(fr)
        power += spec.real * spec.real + spec.imag * spec.imag

    total = float(np.sum(power)) + 1e-20
    freqs = np.fft.rfftfreq(fft_size, 1.0 / sr)
    centroid = int(round(float(np.sum(freqs * power) / total)))
    cum = np.cumsum(power)
    roll_idx = int(np.searchsorted(cum, 0.90 * total))
    rolloff90 = int(round(float(freqs[min(roll_idx, len(freqs) - 1)])))

    def band_pct(lo: float, hi: float) -> float:
        mask = (freqs >= lo) & (freqs < hi)
        return round(float(np.sum(power[mask]) / total) * 100.0, 1)

    return {
        "file": label,
        "durationSec": round(n / sr, 3),
        "leadInMs": lead_ms,
        "peakDb": peak_db,
        "rmsDb": rms_db,
        "centroidHz": centroid,
        "rolloff90Hz": rolloff90,
        "sub20_120Pct": band_pct(20, 120),
        "low120_500Pct": band_pct(120, 500),
        "mid2_5k_8kPct": band_pct(2500, 8000),
        "air8k_20kPct": band_pct(8000, 20001),
    }


def cmd_inspect(args: argparse.Namespace) -> None:
    rows = []
    for p_str in args.paths:
        p = Path(p_str)
        files = sorted(p.glob("*.wav")) if p.is_dir() else [p]
        for f in files:
            data, sr = sf.read(str(f), dtype="float32", always_2d=True)
            rows.append(measure_signal(data, sr, f.name))
    print(json.dumps(rows, indent=2))


def cmd_process(args: argparse.Namespace) -> None:
    res = process_clip(
        in_path=Path(args.input),
        out_path=Path(args.output),
        category=args.category,
        seed=args.seed,
        duration_sec=args.duration,
        transient_mix=args.transient_mix,
        exciter_mix=args.exciter_mix,
        trim_offset_ms=args.trim_offset_ms,
        start_sec=args.start_sec,
    )
    print(json.dumps(res, indent=2))


def cmd_batch(args: argparse.Namespace) -> None:
    jobs = json.loads(Path(args.spec).read_text())
    results = []
    for job in jobs:
        res = process_clip(
            in_path=Path(job["input"]),
            out_path=Path(job["output"]),
            category=job["category"],
            seed=int(job.get("seed", 101)),
            duration_sec=job.get("durationSec"),
            transient_mix=job.get("transientMix"),
            exciter_mix=job.get("exciterMix"),
            trim_offset_ms=float(job.get("trimOffsetMs", 0.0)),
            start_sec=job.get("startSec"),
        )
        results.append(res)
    print(json.dumps(results, indent=2))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(required=True)

    p_ins = sub.add_parser("inspect", help="Measure acoustic/spectral telemetry for WAV/MP3 files")
    p_ins.add_argument("paths", nargs="+", help="Audio file(s) or directory")
    p_ins.set_defaults(run=cmd_inspect)

    all_categories = sorted(
        list(CATEGORY_DEFAULTS.keys())
        + [
            "music-rock",
            "music-rock-calm",
            "music-warm-grit",
            "music-disco",
            "music-calm",
            "music-prison",
            "ambience-bar",
            "ambience",
            "loop-berserk",
        ]
    )

    p_proc = sub.add_parser("process", help="Process one raw take into mastered WAV")
    p_proc.add_argument("--input", required=True)
    p_proc.add_argument("--output", required=True)
    p_proc.add_argument("--category", required=True, choices=all_categories)
    p_proc.add_argument("--seed", type=int, default=101)
    p_proc.add_argument("--duration", type=float, default=None)
    p_proc.add_argument("--transient-mix", type=float, default=None)
    p_proc.add_argument("--exciter-mix", type=float, default=None)
    p_proc.add_argument("--trim-offset-ms", type=float, default=0.0)
    p_proc.add_argument("--start-sec", type=float, default=None)
    p_proc.set_defaults(run=cmd_process)

    p_batch = sub.add_parser("batch", help="Process a JSON list of clip jobs")
    p_batch.add_argument("--spec", required=True)
    p_batch.set_defaults(run=cmd_batch)

    args = parser.parse_args()
    args.run(args)


if __name__ == "__main__":
    main()
