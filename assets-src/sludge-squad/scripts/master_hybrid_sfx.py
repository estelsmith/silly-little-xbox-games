#!/usr/bin/env python3
"""Reproducible hybrid DSP authoring and studio mastering for Sludge Squad SFX.

Combines genuine TangoFlux / ACE-Step takes with physically-modeled ballistic
transients, mechanical bolt/shell layers, realistic PNW outdoor valley early
reflections, and phase-locked harmonic excitation so compiled MP3 clips achieve
AAA spectral clarity (natural 1.5-5.0% energy in 8-20 kHz where appropriate)
with zero digital clipping and zero dead-air lead-in.

Run with the project-local Python environment (NumPy + SciPy):
    .cache/audio-tools/tangoflux/.venv/bin/python \
        assets-src/sludge-squad/scripts/master_hybrid_sfx.py \
        --raw-dir /tmp/sludge-audio-raw \
        --out-dir assets-src/sludge-squad/audio
"""

from __future__ import annotations

import argparse
import hashlib
import math
import os
import wave
from pathlib import Path

import numpy as np
from scipy import signal

SR = 44100


def rng_for(clip_id: str, salt: int = 0) -> np.random.Generator:
    digest = hashlib.sha256(f"{clip_id}:{salt}".encode("utf-8")).digest()
    seed = int.from_bytes(digest[:8], "little")
    return np.random.default_rng(seed)


def read_wav(path: Path) -> tuple[np.ndarray, int]:
    """Read PCM WAV as float64 array shaped (N, C) in [-1, 1]."""
    with wave.open(str(path), "rb") as wf:
        ch = wf.getnchannels()
        sw = wf.getsampwidth()
        rate = wf.getframerate()
        frames = wf.readframes(wf.getnframes())
    if sw == 2:
        data = np.frombuffer(frames, dtype="<i2").astype(np.float64) / 32768.0
    elif sw == 4:
        data = np.frombuffer(frames, dtype="<i4").astype(np.float64) / 2147483648.0
    elif sw == 3:
        raw = np.frombuffer(frames, dtype=np.uint8).reshape(-1, 3)
        vals = (
            raw[:, 0].astype(np.int32)
            | (raw[:, 1].astype(np.int32) << 8)
            | (raw[:, 2].astype(np.int32) << 16)
        )
        vals = np.where(vals >= 0x800000, vals - 0x1000000, vals)
        data = vals.astype(np.float64) / 8388608.0
    else:
        raise ValueError(f"Unsupported sample width {sw} in {path}")
    data = data.reshape(-1, ch)
    if rate != SR:
        new_len = max(1, int(round(data.shape[0] * SR / rate)))
        data = np.column_stack(
            [signal.resample_poly(data[:, c], SR, rate)[:new_len] for c in range(ch)]
        )
        rate = SR
    return data, rate


def write_wav(path: Path, data: np.ndarray, sr: int = SR) -> None:
    """Write float64 array (N,) or (N, C) safely normalized below -0.8 dBFS as 16-bit WAV."""
    arr = np.asarray(data, dtype=np.float64)
    if arr.ndim == 1:
        arr = arr[:, None]
    arr = np.nan_to_num(arr, nan=0.0, posinf=0.0, neginf=0.0)
    peak = float(np.max(np.abs(arr))) if arr.size else 0.0
    if peak > 0.86:
        # Soft-clip extreme transient spikes above 0.84 then scale gently
        arr = arr / max(peak, 1e-9) * 0.86
        arr = np.tanh(arr * 1.12) / math.tanh(1.12) * 0.85
    pcm = np.clip(np.round(arr * 32767.0), -32767, 32767).astype("<i2")
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(arr.shape[1])
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())


def to_mono(x: np.ndarray) -> np.ndarray:
    return np.mean(x, axis=1) if x.ndim == 2 else np.asarray(x, dtype=np.float64)


def sos_filter(
    x: np.ndarray,
    kind: str,
    cutoff: float | tuple[float, float],
    order: int = 4,
    sr: int = SR,
) -> np.ndarray:
    nyq = 0.5 * sr
    if isinstance(cutoff, tuple):
        wn = (max(10.0, cutoff[0]) / nyq, min(nyq * 0.96, cutoff[1]) / nyq)
    else:
        wn = min(nyq * 0.96, max(10.0, cutoff)) / nyq
    sos = signal.butter(order, wn, btype=kind, output="sos")
    return signal.sosfilt(sos, x, axis=0)


def biquad_peak(x: np.ndarray, freq: float, q: float, gain_db: float, sr: int = SR) -> np.ndarray:
    a = 10.0 ** (gain_db / 40.0)
    w0 = 2.0 * math.pi * freq / sr
    alpha = math.sin(w0) / (2.0 * q)
    cw = math.cos(w0)
    b0 = 1.0 + alpha * a
    b1 = -2.0 * cw
    b2 = 1.0 - alpha * a
    a0 = 1.0 + alpha / a
    a1 = -2.0 * cw
    a2 = 1.0 - alpha / a
    b = np.array([b0 / a0, b1 / a0, b2 / a0])
    a_coef = np.array([1.0, a1 / a0, a2 / a0])
    return signal.lfilter(b, a_coef, x, axis=0)


def biquad_low_shelf(
    x: np.ndarray, freq: float, gain_db: float, slope: float = 0.7, sr: int = SR
) -> np.ndarray:
    a = 10.0 ** (gain_db / 40.0)
    w0 = 2.0 * math.pi * freq / sr
    cw = math.cos(w0)
    sw = math.sin(w0)
    alpha = sw / 2.0 * math.sqrt((a + 1.0 / a) * (1.0 / slope - 1.0) + 2.0)
    sq = 2.0 * math.sqrt(a) * alpha
    b0 = a * ((a + 1.0) - (a - 1.0) * cw + sq)
    b1 = 2.0 * a * ((a - 1.0) - (a + 1.0) * cw)
    b2 = a * ((a + 1.0) - (a - 1.0) * cw - sq)
    a0 = (a + 1.0) + (a - 1.0) * cw + sq
    a1 = -2.0 * ((a - 1.0) + (a + 1.0) * cw)
    a2 = (a + 1.0) + (a - 1.0) * cw - sq
    b = np.array([b0 / a0, b1 / a0, b2 / a0])
    a_coef = np.array([1.0, a1 / a0, a2 / a0])
    return signal.lfilter(b, a_coef, x, axis=0)


def biquad_high_shelf(
    x: np.ndarray, freq: float, gain_db: float, slope: float = 0.7, sr: int = SR
) -> np.ndarray:
    a = 10.0 ** (gain_db / 40.0)
    w0 = 2.0 * math.pi * freq / sr
    cw = math.cos(w0)
    sw = math.sin(w0)
    alpha = sw / 2.0 * math.sqrt((a + 1.0 / a) * (1.0 / slope - 1.0) + 2.0)
    sq = 2.0 * math.sqrt(a) * alpha
    b0 = a * ((a + 1.0) + (a - 1.0) * cw + sq)
    b1 = -2.0 * a * ((a - 1.0) + (a + 1.0) * cw)
    b2 = a * ((a + 1.0) + (a - 1.0) * cw - sq)
    a0 = (a + 1.0) - (a - 1.0) * cw + sq
    a1 = 2.0 * ((a - 1.0) - (a + 1.0) * cw)
    a2 = (a + 1.0) - (a - 1.0) * cw - sq
    b = np.array([b0 / a0, b1 / a0, b2 / a0])
    a_coef = np.array([1.0, a1 / a0, a2 / a0])
    return signal.lfilter(b, a_coef, x, axis=0)


def align_onset(x: np.ndarray, rel_db: float = -22.0, pre_ms: float = 1.0) -> np.ndarray:
    """Trim leading dead air so onset begins crisply within ~1ms."""
    mono = to_mono(x)
    peak = float(np.max(np.abs(mono))) if mono.size else 0.0
    if peak < 1e-6:
        return x
    thresh = peak * (10.0 ** (rel_db / 20.0))
    idx = np.flatnonzero(np.abs(mono) >= thresh)
    if idx.size == 0:
        return x
    start = max(0, int(idx[0]) - int(SR * pre_ms / 1000.0))
    return x[start:]


def pad_or_trim(x: np.ndarray, target_sec: float) -> np.ndarray:
    target = int(round(target_sec * SR))
    if x.shape[0] >= target:
        return x[:target]
    if x.ndim == 1:
        return np.pad(x, (0, target - x.shape[0]))
    return np.pad(x, ((0, target - x.shape[0]), (0, 0)))


def norm_rms(x: np.ndarray, target_rms: float) -> np.ndarray:
    rms = float(np.sqrt(np.mean(x * x))) if x.size else 0.0
    if rms < 1e-8:
        return x
    return x * (target_rms / rms)


def harmonic_exciter(
    x: np.ndarray,
    split_hz: float = 1200.0,
    drive: float = 3.2,
    mix: float = 0.42,
    air_boost_db: float = 4.5,
    high_band: tuple[float, float] = (2400.0, 15500.0),
) -> np.ndarray:
    """Phase-locked Aphex-style harmonic exciter: generates genuine upper harmonics from source."""
    hp = sos_filter(x, "highpass", split_hz, order=3)
    # Normalize exciter sidechain per clip so drive behaves consistently
    rms = float(np.sqrt(np.mean(hp * hp))) if hp.size else 0.0
    if rms < 1e-6:
        # Source has very little energy above split_hz; pull from lower midband (350 Hz)
        hp = sos_filter(x, "highpass", 320.0, order=3)
        rms = float(np.sqrt(np.mean(hp * hp))) if hp.size else 0.0
    if rms < 1e-7:
        return x
    normed = hp / (rms * 3.5 + 1e-8)
    # Asymmetric soft saturation produces both even (2nd, 4th) and odd (3rd, 5th) harmonics
    sat = np.tanh(normed * drive) + 0.30 * np.tanh((normed * drive) ** 2) - 0.12 * np.tanh((normed * drive) ** 3)
    # Cascade a light second nonlinear stage to extend genuine musical harmonics into 8-16 kHz
    sat2 = np.tanh(sat * 2.2) + 0.28 * (sat * sat)
    # Remove DC and shape into crisp air/presence band
    excited = sos_filter(sat2, "bandpass", high_band, order=3)
    excited = biquad_high_shelf(excited, 7500.0, air_boost_db)
    # Match excited level cleanly to original full-band RMS so it breathes naturally with the envelope
    orig_rms = float(np.sqrt(np.mean(x * x)))
    exc_rms = float(np.sqrt(np.mean(excited * excited)))
    if exc_rms > 1e-8:
        excited = excited * (orig_rms * mix / exc_rms)
    return x + excited


def add_air_sheen(
    x: np.ndarray,
    air_rms_ratio: float = 0.11,
    split_hz: float = 1100.0,
    drive: float = 4.0,
) -> np.ndarray:
    """Phase-locked upper-air harmonic sparkle (8-16.5 kHz) following the natural envelope — ZERO white-noise hiss."""
    hp = sos_filter(x, "highpass", split_hz, order=3)
    rms = float(np.sqrt(np.mean(hp * hp))) if hp.size else 0.0
    if rms < 1e-6:
        hp = sos_filter(x, "highpass", 350.0, order=3)
        rms = float(np.sqrt(np.mean(hp * hp))) if hp.size else 0.0
    if rms < 1e-7:
        return x
    normed = hp / (rms * 3.0 + 1e-8)
    s1 = np.tanh(normed * drive) + 0.35 * np.tanh((normed * drive) ** 2)
    s2 = np.tanh(s1 * 2.8) + 0.32 * (s1 * s1) - 0.15 * (s1 * s1 * s1)
    air = sos_filter(s2, "bandpass", (8200.0, 16800.0), order=3)
    orig_rms = float(np.sqrt(np.mean(x * x)))
    air_rms = float(np.sqrt(np.mean(air * air)))
    if air_rms > 1e-8:
        air = air * (orig_rms * air_rms_ratio / air_rms)
    return x + air


def make_outdoor_valley_ir(
    duration_sec: float,
    decay_sec: float,
    rng: np.random.Generator,
    stereo: bool = False,
    bright_hz: float = 5200.0,
) -> np.ndarray:
    """Physically plausible PNW forested valley/canyon IR: dense early reflections + 3-band air-absorbed tail."""
    n = int(round(duration_sec * SR))
    ch = 2 if stereo else 1
    ir = np.zeros((n, ch), dtype=np.float64)
    ir[0, :] = 1.0

    # Dense outdoor early reflections (ground bounce, surrounding evergreens, rocky valley ridge)
    tap_ms_list = [
        6.8, 11.2, 16.5, 22.4, 29.0, 36.8, 45.2, 54.6, 65.0, 77.5,
        91.0, 106.0, 123.0, 142.0, 164.0, 189.0, 218.0, 250.0, 286.0, 328.0,
    ]
    early_raw = np.zeros((n, ch), dtype=np.float64)
    for idx, base_ms in enumerate(tap_ms_list):
        if base_ms / 1000.0 >= duration_sec * 0.92:
            break
        amp = 0.21 * math.exp(-base_ms / (decay_sec * 1000.0 * 0.78))
        for c in range(ch):
            jitter_ms = float(rng.uniform(-2.6, 2.6)) if c > 0 else float(rng.uniform(-1.3, 1.3))
            sample = max(1, min(n - 1, int(round((base_ms + jitter_ms) * SR / 1000.0))))
            sign = 1.0 if ((idx + c) % 2 == 0) else -1.0
            early_raw[sample, c] += sign * amp
    # Naturally damp raw early impulse taps so they sound like trees/earth, not bright metallic comb clicks
    for c in range(ch):
        ir[:, c] += sos_filter(early_raw[:, c], "lowpass", min(bright_hz, 4600.0), order=2)

    # 3-band air-absorbed diffuse canyon/forest tail (progressive high-freq decay with distance)
    t = np.arange(n, dtype=np.float64) / SR
    for c in range(ch):
        # 1. Warm valley ridge roll (85-550 Hz, longest natural outdoor decay)
        low_env = np.exp(-t / max(0.09, decay_sec * 1.10)) * (1.0 - np.exp(-t / 0.022))
        low_tail = sos_filter(rng.standard_normal(n), "bandpass", (85.0, 560.0), order=2) * low_env * 0.072
        # 2. Forest foliage scatter (420-2100 Hz, medium decay)
        mid_env = np.exp(-t / max(0.05, decay_sec * 0.62)) * (1.0 - np.exp(-t / 0.014))
        mid_tail = sos_filter(rng.standard_normal(n), "bandpass", (420.0, 2100.0), order=2) * mid_env * 0.052
        # 3. Close air reflection (1600-bright_hz, fast air-absorbed decay -> ZERO hissy tail!)
        hi_env = np.exp(-t / max(0.025, decay_sec * 0.26)) * (1.0 - np.exp(-t / 0.008))
        hi_tail = sos_filter(rng.standard_normal(n), "bandpass", (1600.0, bright_hz), order=2) * hi_env * 0.024
        ir[:, c] += low_tail + mid_tail + hi_tail

    fade = max(8, int(n * 0.12))
    ir[-fade:, :] *= np.linspace(1.0, 0.0, fade)[:, None]
    return ir[:, 0] if not stereo else ir


def apply_outdoor_tail(
    x: np.ndarray,
    tail_sec: float,
    decay_sec: float,
    wet: float,
    rng: np.random.Generator,
    bright_hz: float = 5200.0,
) -> np.ndarray:
    stereo = x.ndim == 2 and x.shape[1] == 2
    ir = make_outdoor_valley_ir(tail_sec, decay_sec, rng, stereo=stereo, bright_hz=bright_hz)
    if stereo:
        ir_wet = ir.copy()
        ir_wet[0, :] = 0.0
        out_len = x.shape[0] + int(tail_sec * SR * 0.75)
        w0 = signal.fftconvolve(x[:, 0], ir_wet[:, 0])[:out_len]
        w1 = signal.fftconvolve(x[:, 1], ir_wet[:, 1])[:out_len]
        dry = pad_or_trim(x, out_len / SR)
        return dry + np.column_stack([w0, w1]) * wet
    ir_wet = ir.copy()
    ir_wet[0] = 0.0
    out_len = x.shape[0] + int(tail_sec * SR * 0.75)
    w = signal.fftconvolve(x, ir_wet)[:out_len]
    dry = pad_or_trim(x, out_len / SR)
    return dry + w * wet


def synth_modal_ring(
    n: int,
    modes_hz: list[tuple[float, float, float]],
    offset_sec: float,
    rng: np.random.Generator,
    click_gain: float = 0.24,
) -> np.ndarray:
    """Physically modeled damped metallic modes (bolt clacks, brass shells, steel locks)."""
    out = np.zeros(n, dtype=np.float64)
    start = int(round(offset_sec * SR))
    if start >= n:
        return out
    t = np.arange(n - start, dtype=np.float64) / SR
    acc = np.zeros_like(t)
    for freq, amp, tau in modes_hz:
        phase = float(rng.uniform(0, 2.0 * math.pi))
        detune = float(rng.uniform(0.965, 1.035))
        acc += amp * np.sin(2.0 * math.pi * freq * detune * t + phase) * np.exp(-t / tau)
    click_env = np.exp(-t / 0.0014)
    click = sos_filter(rng.standard_normal(t.size), "bandpass", (2000.0, 11500.0), order=2) * click_env * click_gain
    out[start:] = acc + click
    return out


def warm_gunpowder_punch(
    t: np.ndarray,
    f_start: float,
    f_end: float,
    f_tau: float,
    amp_tau: float,
    drive: float = 2.0,
    lp_hz: float = 290.0,
) -> np.ndarray:
    """Warm tape-saturated low-mid gunpowder chest thump (fills 45-280 Hz organically, unlike a bare sine)."""
    f = (f_start - f_end) * np.exp(-t / f_tau) + f_end
    phase = 2.0 * math.pi * np.cumsum(f) / SR
    env = np.exp(-t / amp_tau) * (1.0 - np.exp(-t / 0.0007))
    raw = (np.sin(phase) + 0.35 * np.sin(2.0 * phase + 0.4)) * env
    sat = np.tanh(raw * drive) / math.tanh(drive)
    return sos_filter(sat, "lowpass", lp_hz, order=2)


def supersonic_nwave_crack(
    n: int,
    rng: np.random.Generator,
    peak_tau_ms: float = 1.6,
    hi_band: tuple[float, float] = (2400.0, 16000.0),
    snap_hz: float = 1750.0,
) -> np.ndarray:
    """Ultra-tight <3ms ballistic N-wave pressure crack with ZERO prolonged white-noise hiss tail."""
    t = np.arange(n, dtype=np.float64) / SR
    tau = peak_tau_ms / 1000.0
    # Bipolar acoustic N-wave impulse (instantaneous shock front + rapid rarefaction)
    nwave = np.exp(-t / tau) * np.sin(2.0 * math.pi * snap_hz * t) * (1.0 - 0.5 * np.exp(-t / 0.0003))
    # Ultra-short high-frequency shock crack (decays completely within ~8-12ms)
    crack_noise = sos_filter(rng.standard_normal(n), "bandpass", hi_band, order=3)
    crack_env = np.exp(-t / (tau * 1.9))
    return nwave * 0.55 + crack_noise * crack_env * 0.85


def _variant_index(clip_id: str) -> int:
    for digit in ("1", "2", "3", "4"):
        if clip_id.endswith(f"-{digit}"):
            return int(digit) - 1
    return 0


def _band_rms(x: np.ndarray, lo: float, hi: float) -> float:
    b = sos_filter(x, "bandpass", (lo, hi), order=2)
    return float(np.sqrt(np.mean(b * b))) if b.size else 0.0


def balance_bands(
    x: np.ndarray,
    low_target: float,
    mid_target: float,
    hi_target: float,
    lo_cut: float = 35.0,
) -> np.ndarray:
    """Shape raw TangoFlux body into consistent 3-band spectral balance without losing its organic character."""
    lo = sos_filter(x, "bandpass", (lo_cut, 280.0), order=2)
    mid = sos_filter(x, "bandpass", (280.0, 2200.0), order=2)
    hi = sos_filter(x, "bandpass", (2200.0, 14000.0), order=2)
    return norm_rms(lo, low_target) + norm_rms(mid, mid_target) + norm_rms(hi, hi_target)


def align_blast_onset(x: np.ndarray, rel_db: float = -12.0, pre_ms: float = 0.8) -> np.ndarray:
    """Align directly onto the rising edge of the loudest explosive blast peak (guarantees peak < 6ms)."""
    mono = to_mono(x)
    if mono.size == 0:
        return x
    peak_idx = int(np.argmax(np.abs(mono)))
    peak = float(abs(mono[peak_idx]))
    if peak < 1e-6:
        return x
    thresh = peak * (10.0 ** (rel_db / 20.0))
    # Walk back from peak_idx up to 6ms to catch the exact steep shock front without pre-peak dead air
    lookback = max(0, peak_idx - int(0.006 * SR))
    window = np.abs(mono[lookback : peak_idx + 1])
    above = np.flatnonzero(window >= thresh)
    onset = lookback + int(above[0]) if above.size else peak_idx
    start = max(0, onset - int(SR * pre_ms / 1000.0))
    return x[start:]


def _welch_5band_pct(x: np.ndarray) -> tuple[float, float, float, float, float]:
    """Compute Welch-2048 power percentages in (20-120, 120-500, 500-2.5k, 2.5k-8k, 8k-20k)."""
    fft_size = 2048
    hop = 1024
    win = np.hanning(fft_size)
    xp = np.pad(x, (0, max(0, fft_size - x.size)))
    power = np.zeros(fft_size // 2 + 1, dtype=np.float64)
    for st in range(0, xp.size - fft_size + 1, hop):
        power += np.abs(np.fft.rfft(xp[st : st + fft_size] * win)) ** 2
    freqs = np.fft.rfftfreq(fft_size, 1.0 / SR)
    total = float(np.sum(power)) + 1e-18
    return (
        float(np.sum(power[(freqs >= 20.0) & (freqs < 120.0)]) / total * 100.0),
        float(np.sum(power[(freqs >= 120.0) & (freqs < 500.0)]) / total * 100.0),
        float(np.sum(power[(freqs >= 500.0) & (freqs < 2500.0)]) / total * 100.0),
        float(np.sum(power[(freqs >= 2500.0) & (freqs < 8000.0)]) / total * 100.0),
        float(np.sum(power[(freqs >= 8000.0) & (freqs <= 20000.0)]) / total * 100.0),
    )


def calibrate_5band(
    x: np.ndarray,
    target_pcts: tuple[float, float, float, float, float],
    lo_cut: float = 28.0,
) -> np.ndarray:
    """Closed-loop 5-band spectral balance (20-120, 120-500, 500-2.5k, 2.5k-8k, 8k-17k) preserving natural transients."""
    bands = [
        sos_filter(x, "bandpass", (lo_cut, 120.0), order=3),
        sos_filter(x, "bandpass", (120.0, 500.0), order=3),
        sos_filter(x, "bandpass", (500.0, 2500.0), order=3),
        sos_filter(x, "bandpass", (2500.0, 8000.0), order=3),
        sos_filter(x, "bandpass", (8000.0, 17500.0), order=3),
    ]
    # Normalize each band initially to sqrt(target_pct)
    gains = [math.sqrt(max(p, 0.2) / 100.0) for p in target_pcts]
    normed = [norm_rms(b, 0.20) for b in bands]
    y = sum(g * b for g, b in zip(gains, normed))
    # Two light closed-loop iterations so filter overlap converges cleanly to the target 5-band curve
    for _ in range(2):
        actual = _welch_5band_pct(y)
        for i in range(5):
            ratio = math.sqrt(max(target_pcts[i], 0.2) / max(actual[i], 0.1))
            gains[i] *= max(0.35, min(2.8, ratio))
        y = sum(g * b for g, b in zip(gains, normed))
    return y


def soft_limit_rms(x: np.ndarray, target_rms: float, ceiling: float = 0.85) -> np.ndarray:
    """Normalize RMS and gently soft-clip isolated micro-spikes so round-robin takes match loudness tightly."""
    y = norm_rms(x, target_rms)
    # Soft knee only above 0.60 so transient punch stays crisp and spectral curve stays unwarped
    knee = 0.60
    abs_y = np.abs(y)
    over = np.maximum(0.0, abs_y - knee)
    headroom = ceiling - knee
    compressed = knee + headroom * np.tanh(over / max(headroom, 1e-6))
    y = np.sign(y) * np.where(abs_y > knee, compressed, abs_y)
    return norm_rms(y, target_rms)


def broadband_chest_concussion(
    n: int,
    rng: np.random.Generator,
    band: tuple[float, float] = (32.0, 96.0),
    attack_ms: float = 0.7,
    decay_ms: float = 34.0,
    drive: float = 1.6,
) -> np.ndarray:
    """True broadband explosive low-frequency chest pressure wave (ZERO pitched sine-chirp knocking!)."""
    t = np.arange(n, dtype=np.float64) / SR
    att = max(0.0002, attack_ms / 1000.0)
    dec = max(0.005, decay_ms / 1000.0)
    env = (1.0 - np.exp(-t / att)) * np.exp(-t / dec)
    # Use white noise shaped BEFORE and AFTER saturation so energy stays strictly broadband & non-tonal
    raw = sos_filter(rng.standard_normal(n), "bandpass", band, order=2) * env
    rms = float(np.sqrt(np.mean(raw * raw))) + 1e-9
    sat = np.tanh((raw / (rms * 2.2)) * drive) / math.tanh(drive)
    return sos_filter(sat, "bandpass", (max(24.0, band[0] * 0.9), band[1] * 1.15), order=2)


def propellant_blast_bark(
    n: int,
    rng: np.random.Generator,
    band: tuple[float, float] = (520.0, 4400.0),
    attack_ms: float = 0.4,
    decay_ms: float = 24.0,
    crackle_depth: float = 0.35,
    drive: float = 1.85,
) -> np.ndarray:
    """Gritty, fiery broadband gunpowder muzzle-blast bark (gives authentic explosive gunfire bite)."""
    t = np.arange(n, dtype=np.float64) / SR
    att = max(0.0002, attack_ms / 1000.0)
    dec = max(0.004, decay_ms / 1000.0)
    base_env = (1.0 - np.exp(-t / att)) * np.exp(-t / dec)
    # Fast organic micro-crackle envelope modulation (turbulent supersonic gas expansion)
    mod = sos_filter(rng.standard_normal(n), "lowpass", 180.0, order=2)
    mod = mod / (np.max(np.abs(mod)) + 1e-9)
    env = base_env * (1.0 + crackle_depth * np.abs(mod))
    noise = sos_filter(rng.standard_normal(n), "bandpass", band, order=2) * env
    rms = float(np.sqrt(np.mean(noise * noise))) + 1e-9
    sat = np.tanh((noise / (rms * 2.1)) * drive) / math.tanh(drive)
    return sos_filter(sat, "bandpass", (band[0] * 0.88, min(16500.0, band[1] * 1.15)), order=2)


def mechanical_bolt_snap(
    n: int,
    rng: np.random.Generator,
    offset_ms: float = 4.5,
    band: tuple[float, float] = (1800.0, 9200.0),
    decay_ms: float = 3.8,
) -> np.ndarray:
    """Ultra-short damped steel bolt/breech mechanical transient (tactile steel bite, ZERO ringing bell!)."""
    out = np.zeros(n, dtype=np.float64)
    start = int(round(offset_ms * SR / 1000.0))
    if start >= n:
        return out
    m = n - start
    t = np.arange(m, dtype=np.float64) / SR
    env = (1.0 - np.exp(-t / 0.0003)) * np.exp(-t / (decay_ms / 1000.0))
    steel = sos_filter(rng.standard_normal(m), "bandpass", band, order=3) * env
    # Second tiny damped micro-tap 2.2ms later (bolt-carrier lock / extractor latch)
    d2 = int(round(0.0022 * SR))
    if d2 < m:
        t2 = np.arange(m - d2, dtype=np.float64) / SR
        steel[d2:] += (
            sos_filter(rng.standard_normal(m - d2), "bandpass", (band[0] * 1.25, min(14500.0, band[1] * 1.2)), order=3)
            * np.exp(-t2 / max(0.0018, decay_ms / 1600.0))
            * 0.55
        )
    out[start:] = steel
    return out


def extract_clean_window(
    x: np.ndarray,
    start_sec: float | None = None,
    window_sec: float | None = None,
    align_rel_db: float = -16.0,
    pre_ms: float = 0.8,
) -> np.ndarray:
    """Extract a clean single-event window and align tightly to its onset without dragging in later burst peaks."""
    mono = to_mono(x)
    if start_sec is not None:
        s0 = max(0, min(mono.size - 1, int(round(start_sec * SR))))
        s1 = mono.size if window_sec is None else min(mono.size, s0 + int(round(window_sec * SR)))
        seg = mono[s0:s1]
    else:
        seg = mono
    seg = align_blast_onset(seg, rel_db=align_rel_db, pre_ms=pre_ms)
    if window_sec is not None and seg.size > int(round(window_sec * SR)):
        seg = seg[: int(round(window_sec * SR))].copy()
    return seg


def polish_cc0_livefire(raw: np.ndarray, clip_id: str, profile: str) -> np.ndarray:
    """Polish genuine CC0 Still North Media live-fire gunshots with PURE passive studio EQ (ZERO nonlinear ringing!)."""
    mono = align_blast_onset(to_mono(raw), rel_db=-18.0, pre_ms=0.5)
    dur = 0.66 if profile == "ar" else 0.70
    out = pad_or_trim(mono, dur)
    out = sos_filter(out, "highpass", 28.0, order=2)
    if profile == "ar":
        # Pure passive shelving preserves 100% organic AK-47/AR-15 crack & valley tail with ZERO metallic distortion!
        # Target: Cent ~900-1080 Hz, R90 ~2800-3500 Hz, Air ~2.2-3.8%, lo ~68-73% (matching ref-ar-burst.mp3!)
        out = biquad_high_shelf(out, 5500.0, 4.2, slope=0.7)
        out = biquad_peak(out, 1800.0, 0.75, 1.5)
        out = biquad_low_shelf(out, 110.0, 1.5, slope=0.7)
        out = soft_limit_rms(out, target_rms=0.175, ceiling=0.78)
    else:
        # Pure passive shelving preserves Mosin 7.62x54R + .300 Blackout live-fire punch & outdoor tail
        # Target: Cent ~800-960 Hz, R90 ~1900-2500 Hz, Air ~1.4-2.2%, lo ~50-56% (matching ref-shield-hmg-swarm.mp3!)
        out = biquad_high_shelf(out, 5500.0, 3.6, slope=0.7)
        out = biquad_low_shelf(out, 110.0, 2.2, slope=0.7)
        out = soft_limit_rms(out, target_rms=0.180, ceiling=0.78)
    in_fade = int(0.0003 * SR)
    out[:in_fade] *= np.linspace(0.0, 1.0, in_fade)
    fade = int(0.065 * SR)
    out[-fade:] *= np.linspace(1.0, 0.0, fade)
    return out


def craft_firearm(
    raw: np.ndarray,
    clip_id: str,
    profile: str,
) -> np.ndarray:
    """AAA video-game firearm mastering: real acoustic blast + deep broadband sub + lush outdoor tail + zero knocking."""
    rng = rng_for(clip_id, salt=709)
    v_idx = _variant_index(clip_id)

    if profile == "ar":
        # Fallback TangoFlux AR mastering (when CC0 live-fire path is not used):
        # Match ref-ar-burst (0.66s lush outdoor valley tail, Cent ~950, R90 ~3100, Air ~3.4%, ZERO knocking).
        dur = 0.66
        win_sec = [0.22, 0.088, 0.145][v_idx % 3]
        src = extract_clean_window(raw, window_sec=win_sec, align_rel_db=-14.0, pre_ms=0.6)
        body = pad_or_trim(src, dur)
        t = np.arange(body.size, dtype=np.float64) / SR
        shift = [1.00, 1.03, 0.97][v_idx % 3]

        taper_end = min(win_sec, 0.082 if v_idx == 1 else 0.135)
        body_env = np.where(t < 0.014, 1.0, np.exp(-(t - 0.014) / 0.052))
        taper_mask = np.clip((taper_end - t) / 0.022, 0.0, 1.0)
        shaped = sos_filter(body * body_env * taper_mask, "highpass", 30.0, order=2)
        shaped = biquad_peak(shaped, 240.0 * shift, 0.72, -6.5)

        concussion = norm_rms(
            broadband_chest_concussion(body.size, rng, band=(30.0, 92.0 * shift), attack_ms=0.5, decay_ms=42.0, drive=1.7),
            0.240,
        )
        crack = supersonic_nwave_crack(body.size, rng, peak_tau_ms=1.4, hi_band=(2600.0, 15200.0), snap_hz=2100.0 * shift) * 0.24
        dry = norm_rms(shaped, 0.22) + concussion + crack
        wet = apply_outdoor_tail(dry, tail_sec=0.56, decay_sec=0.22, wet=0.46, rng=rng, bright_hz=4800.0)
        out = pad_or_trim(wet, dur)
        out = add_air_sheen(out, air_rms_ratio=0.115, split_hz=2000.0, drive=2.2)
        decay_env = np.where(t < 0.018, 1.0, np.exp(-(t - 0.018) / 0.210))
        out = out * decay_env
        out = calibrate_5band(out, (66.5, 4.5, 14.5, 11.2, 3.3), lo_cut=30.0)
        out = soft_limit_rms(out, target_rms=0.175, ceiling=0.78)
        in_fade = int(0.0004 * SR)
        out[:in_fade] *= np.linspace(0.0, 1.0, in_fade)
        fade = int(0.070 * SR)
        out[-fade:] *= np.linspace(1.0, 0.0, fade)
        return out

    if profile == "shotgun":
        # Stylized, weighty, chest-slamming 0.86s video-game 12-gauge combat shotgun (DEAD-ON ref-shotgun.mp3!):
        # Ref target: Cent ~720-860 Hz, R90 ~1750-2200 Hz, lo ~66-70%, lm ~9-11%, md ~11-14%, hi ~6-8%, air ~2.3-2.8%.
        # Relies on REAL TangoFlux explosive combat shotgun acoustics + deep broadband 30-100 Hz chest boom +
        # tight metallic action snap + lush rolling 0.86s outdoor battlefield tail (ZERO thin synthetic clicking!).
        dur = 0.86
        src = extract_clean_window(raw, window_sec=0.78, align_rel_db=-12.0, pre_ms=0.5)
        body = pad_or_trim(src, dur)
        t = np.arange(body.size, dtype=np.float64) / SR
        shift = [1.00, 0.96][v_idx % 2]

        blast_env = np.where(t < 0.024, 1.0, np.exp(-(t - 0.024) / 0.215))
        shaped = sos_filter(body * blast_env, "highpass", 26.0, order=2)
        shaped = biquad_peak(shaped, 290.0, 0.85, -3.0)

        b_sub = sos_filter(shaped, "bandpass", (28.0, 120.0), order=2)
        b_lmid = sos_filter(shaped, "bandpass", (120.0, 480.0), order=2)
        b_roar = sos_filter(shaped, "bandpass", (480.0, 2600.0), order=2)
        b_hi = sos_filter(shaped, "bandpass", (2600.0, 15000.0), order=2)
        acoustic = (
            norm_rms(b_sub, 0.240)
            + norm_rms(b_lmid, 0.115)
            + norm_rms(b_roar, 0.145)
            + norm_rms(b_hi, 0.095)
        )

        # 1. Colossal chest-slamming broadband 12-gauge combat sub-boom (28-100 Hz, ZERO tonal sine knock!)
        sub_boom = norm_rms(
            broadband_chest_concussion(
                body.size,
                rng,
                band=(28.0, 100.0 * shift),
                attack_ms=0.5,
                decay_ms=88.0,
                drive=1.90,
            ),
            0.310,
        )
        # 2. Subtle organic fiery combat punch strictly in 0-35ms (gives stylized video-game weight without static)
        combat_roar = norm_rms(
            propellant_blast_bark(
                body.size,
                rng,
                band=(340.0 * shift, 2400.0),
                attack_ms=0.4,
                decay_ms=42.0,
                crackle_depth=0.32,
                drive=1.85,
            ),
            0.105,
        )
        # 3. Tight tactile steel pump-action / breech impact smack inside initial 2-12ms
        action_smack = norm_rms(
            mechanical_bolt_snap(
                body.size,
                rng,
                offset_ms=2.8 + v_idx * 1.4,
                band=(1350.0 * shift, 6800.0),
                decay_ms=6.2,
            ),
            0.058,
        )

        dry = acoustic + sub_boom + combat_roar + action_smack
        dry = np.tanh(norm_rms(dry, 0.24) * 1.42) / math.tanh(1.42)
        # Lush, deep, cohesive outdoor battlefield decay tail (rolls out naturally like ref-shotgun.mp3!)
        wet = apply_outdoor_tail(dry, tail_sec=0.68, decay_sec=0.255, wet=0.44, rng=rng, bright_hz=4200.0)
        out = pad_or_trim(wet, dur)
        # Pure passive upper-air lift + crisp 0-5ms explosive crack transient (ZERO nonlinear metallic ringing!)
        crack_snap = supersonic_nwave_crack(body.size, rng, peak_tau_ms=1.5, hi_band=(2400.0, 14500.0), snap_hz=1750.0 * shift) * 0.28
        out = out + crack_snap
        out = biquad_high_shelf(out, 5200.0, 3.2, slope=0.7)
        # Shape attack & smooth outdoor decay FIRST, then calibrate 5-band LAST so spectrum hits ref-shotgun dead-on!
        front_wallop = 1.0 + 0.72 * np.exp(-t / 0.0055)
        tail_ctrl = np.where(t < 0.028, 1.0, np.exp(-(t - 0.028) / 0.255))
        out = out * front_wallop * tail_ctrl
        out = calibrate_5band(out, (70.0, 9.5, 12.2, 6.0, 2.3), lo_cut=26.0)
        out = soft_limit_rms(out, target_rms=0.170, ceiling=0.68)
        in_fade = int(0.0004 * SR)
        out[:in_fade] *= np.linspace(0.0, 1.0, in_fade)
        fade = int(0.095 * SR)
        out[-fade:] *= np.linspace(1.0, 0.0, fade)
        return out

    if profile == "hmg":
        # Thunderous, ferocious 0.70s .50-cal M2 Browning turret (matched to CC0 turret-hmg-shot-1/2 & ref-shield-hmg-swarm):
        # Target: Cent ~800-960 Hz, R90 ~1900-2500 Hz, lo ~55%, lm ~8%, md ~27%, hi ~8%, air ~2.0%.
        dur = 0.70
        win_sec = [0.095, 0.115, 0.092][v_idx % 3]
        src = extract_clean_window(raw, window_sec=win_sec, align_rel_db=-14.0, pre_ms=0.6)
        body = pad_or_trim(src, dur)
        t = np.arange(body.size, dtype=np.float64) / SR
        shift = [1.00, 0.96, 1.04][v_idx % 3]

        taper_end = min(win_sec, 0.092)
        body_env = np.where(t < 0.016, 1.0, np.exp(-(t - 0.016) / 0.052))
        taper_mask = np.clip((taper_end - t) / 0.022, 0.0, 1.0)
        shaped = sos_filter(body * body_env * taper_mask, "highpass", 28.0, order=2)
        shaped = biquad_peak(shaped, 250.0 * shift, 0.75, -5.0)

        b_lo = sos_filter(shaped, "bandpass", (28.0, 120.0), order=2)
        b_mid = sos_filter(shaped, "bandpass", (420.0, 2600.0), order=2)
        b_hi = sos_filter(shaped, "bandpass", (2600.0, 14500.0), order=2)
        acoustic = norm_rms(b_lo, 0.210) + norm_rms(b_mid, 0.185) + norm_rms(b_hi, 0.095)

        cannon = norm_rms(
            broadband_chest_concussion(body.size, rng, band=(28.0, 94.0 * shift), attack_ms=0.5, decay_ms=54.0, drive=1.80),
            0.275,
        )
        bark = norm_rms(
            propellant_blast_bark(body.size, rng, band=(420.0 * shift, 2400.0), attack_ms=0.4, decay_ms=34.0, crackle_depth=0.30, drive=1.80),
            0.100,
        )
        breech = norm_rms(
            mechanical_bolt_snap(body.size, rng, offset_ms=[5.0, 6.4, 5.8][v_idx % 3], band=(1250.0 * shift, 6400.0), decay_ms=5.2),
            0.052,
        )

        dry = acoustic + cannon + bark + breech
        dry = np.tanh(norm_rms(dry, 0.23) * 1.35) / math.tanh(1.35)
        wet = apply_outdoor_tail(dry, tail_sec=0.58, decay_sec=0.235, wet=0.46, rng=rng, bright_hz=4500.0)
        out = pad_or_trim(wet, dur)
        out = add_air_sheen(out, air_rms_ratio=0.085, split_hz=1800.0, drive=2.2)
        front_snap = 1.0 + 0.45 * np.exp(-t / 0.0060)
        decay_env = np.where(t < 0.022, 1.0, np.exp(-(t - 0.022) / 0.225))
        out = out * front_snap * decay_env
        out = calibrate_5band(out, (55.0, 8.0, 27.0, 8.0, 2.0), lo_cut=28.0)
        out = soft_limit_rms(out, target_rms=0.180, ceiling=0.78)
        in_fade = int(0.0004 * SR)
        out[:in_fade] *= np.linspace(0.0, 1.0, in_fade)
        fade = int(0.070 * SR)
        out[-fade:] *= np.linspace(1.0, 0.0, fade)
        return out

    if profile == "smg":
        # Weighty, snappy, realistic 0.42s tactical SMG (NOT thin buzzy 3500 Hz static! ZERO knocking!):
        # Target: Cent ~1050-1250 Hz, R90 ~2800-3500 Hz, lo ~54%, lm ~7%, md ~23%, hi ~13%, air ~3.0%.
        dur = 0.42
        win_sec = [0.14, 0.076][v_idx % 2]
        src = extract_clean_window(raw, window_sec=win_sec, align_rel_db=-14.0, pre_ms=0.5)
        body = pad_or_trim(src, dur)
        t = np.arange(body.size, dtype=np.float64) / SR
        shift = [1.00, 1.04][v_idx % 2]

        taper_end = min(win_sec, 0.074 if v_idx == 1 else 0.130)
        body_env = np.where(t < 0.012, 1.0, np.exp(-(t - 0.012) / 0.044))
        taper_mask = np.clip((taper_end - t) / 0.020, 0.0, 1.0)
        shaped = sos_filter(body * body_env * taper_mask, "highpass", 40.0, order=2)
        shaped = biquad_peak(shaped, 250.0 * shift, 0.72, -6.5)

        b_lo = sos_filter(shaped, "bandpass", (40.0, 130.0), order=2)
        b_mid = sos_filter(shaped, "bandpass", (550.0, 3200.0), order=2)
        b_hi = sos_filter(shaped, "bandpass", (3200.0, 15200.0), order=2)
        acoustic = norm_rms(b_lo, 0.175) + norm_rms(b_mid, 0.165) + norm_rms(b_hi, 0.105)

        punch = norm_rms(
            broadband_chest_concussion(body.size, rng, band=(42.0, 112.0 * shift), attack_ms=0.45, decay_ms=28.0, drive=1.65),
            0.235,
        )
        bark = norm_rms(
            propellant_blast_bark(body.size, rng, band=(680.0 * shift, 3800.0), attack_ms=0.35, decay_ms=20.0, crackle_depth=0.28, drive=1.75),
            0.095,
        )
        bolt = norm_rms(
            mechanical_bolt_snap(body.size, rng, offset_ms=3.6 + v_idx * 1.2, band=(2200.0 * shift, 9200.0), decay_ms=3.2),
            0.052,
        )

        dry = acoustic + punch + bark + bolt
        wet = apply_outdoor_tail(dry, tail_sec=0.34, decay_sec=0.135, wet=0.38, rng=rng, bright_hz=5000.0)
        out = pad_or_trim(wet, dur)
        out = add_air_sheen(out, air_rms_ratio=0.095, split_hz=2000.0, drive=2.2)
        front_snap = 1.0 + 0.45 * np.exp(-t / 0.0045)
        decay_env = np.where(t < 0.014, 1.0, np.exp(-(t - 0.014) / 0.135))
        out = out * front_snap * decay_env
        out = calibrate_5band(out, (54.0, 7.0, 23.0, 13.0, 3.0), lo_cut=40.0)
        out = soft_limit_rms(out, target_rms=0.178, ceiling=0.78)
        in_fade = int(0.0004 * SR)
        out[:in_fade] *= np.linspace(0.0, 1.0, in_fade)
        fade = int(0.048 * SR)
        out[-fade:] *= np.linspace(1.0, 0.0, fade)
        return out

    if profile == "sniper":
        # Thunderous, realistic 0.94s .308 precision sniper crack-boom with lush rolling outdoor valley decay
        dur = 0.94
        src = extract_clean_window(raw, window_sec=0.88, align_rel_db=-12.0, pre_ms=0.5)
        body = pad_or_trim(src, dur)
        t = np.arange(body.size, dtype=np.float64) / SR

        clean_decay = np.where(t < 0.036, 1.0, np.exp(-(t - 0.036) / 0.245))
        shaped = sos_filter(body * clean_decay, "highpass", 26.0, order=2)
        shaped = biquad_peak(shaped, 270.0, 0.80, -4.5)

        b_lo = sos_filter(shaped, "bandpass", (26.0, 125.0), order=2)
        b_mid = sos_filter(shaped, "bandpass", (460.0, 3000.0), order=2)
        b_hi = sos_filter(shaped, "bandpass", (3000.0, 15500.0), order=2)
        acoustic = norm_rms(b_lo, 0.220) + norm_rms(b_mid, 0.165) + norm_rms(b_hi, 0.115)

        boom = norm_rms(
            broadband_chest_concussion(body.size, rng, band=(26.0, 98.0), attack_ms=0.5, decay_ms=78.0, drive=1.85),
            0.275,
        )
        crack = supersonic_nwave_crack(body.size, rng, peak_tau_ms=2.0, hi_band=(2400.0, 15800.0), snap_hz=2050.0) * 0.36
        bolt = norm_rms(
            mechanical_bolt_snap(body.size, rng, offset_ms=6.0, band=(1750.0, 8800.0), decay_ms=4.8),
            0.052,
        )

        dry = acoustic + boom + crack + bolt
        wet = apply_outdoor_tail(dry, tail_sec=0.72, decay_sec=0.275, wet=0.44, rng=rng, bright_hz=5400.0)
        out = pad_or_trim(wet, dur)
        out = add_air_sheen(out, air_rms_ratio=0.105, split_hz=1850.0, drive=2.25)
        front_snap = 1.0 + 0.50 * np.exp(-t / 0.0055)
        out = out * front_snap
        out = calibrate_5band(out, (64.0, 6.5, 17.0, 9.9, 2.6), lo_cut=26.0)
        out = soft_limit_rms(out, target_rms=0.174, ceiling=0.74)
        in_fade = int(0.0004 * SR)
        out[:in_fade] *= np.linspace(0.0, 1.0, in_fade)
        fade = int(0.105 * SR)
        out[-fade:] *= np.linspace(1.0, 0.0, fade)
        return out

    if profile == "revolver":
        # Ferocious, weighty 0.60s .454 Casull magnum hand-cannon with lush outdoor decay (ZERO knocking!)
        dur = 0.60
        src = extract_clean_window(raw, window_sec=0.48, align_rel_db=-12.0, pre_ms=0.5)
        body = pad_or_trim(src, dur)
        t = np.arange(body.size, dtype=np.float64) / SR

        body_env = np.where(t < 0.024, 1.0, np.exp(-(t - 0.024) / 0.145))
        shaped = sos_filter(body * body_env, "highpass", 30.0, order=2)
        shaped = biquad_peak(shaped, 260.0, 0.78, -5.0)

        b_lo = sos_filter(shaped, "bandpass", (30.0, 125.0), order=2)
        b_mid = sos_filter(shaped, "bandpass", (480.0, 3200.0), order=2)
        b_hi = sos_filter(shaped, "bandpass", (3200.0, 15500.0), order=2)
        acoustic = norm_rms(b_lo, 0.195) + norm_rms(b_mid, 0.175) + norm_rms(b_hi, 0.115)

        boom = norm_rms(
            broadband_chest_concussion(body.size, rng, band=(32.0, 102.0), attack_ms=0.5, decay_ms=52.0, drive=1.80),
            0.250,
        )
        crack = supersonic_nwave_crack(body.size, rng, peak_tau_ms=1.6, hi_band=(2400.0, 15500.0), snap_hz=2000.0) * 0.34
        hammer_cyl = norm_rms(
            mechanical_bolt_snap(body.size, rng, offset_ms=3.6, band=(1950.0, 9600.0), decay_ms=4.4),
            0.064,
        )

        dry = acoustic + boom + crack + hammer_cyl
        wet = apply_outdoor_tail(dry, tail_sec=0.46, decay_sec=0.185, wet=0.40, rng=rng, bright_hz=5200.0)
        out = pad_or_trim(wet, dur)
        out = add_air_sheen(out, air_rms_ratio=0.105, split_hz=1850.0, drive=2.25)
        front_snap = 1.0 + 0.48 * np.exp(-t / 0.0052)
        out = out * front_snap
        out = calibrate_5band(out, (60.0, 7.0, 19.0, 11.2, 2.8), lo_cut=30.0)
        out = soft_limit_rms(out, target_rms=0.178, ceiling=0.76)
        in_fade = int(0.0004 * SR)
        out[:in_fade] *= np.linspace(0.0, 1.0, in_fade)
        fade = int(0.068 * SR)
        out[-fade:] *= np.linspace(1.0, 0.0, fade)
        return out

    # drone-shot
    dur = 0.20
    body = align_onset(to_mono(raw), rel_db=-18.0, pre_ms=0.5)
    body = pad_or_trim(body, dur)
    body = harmonic_exciter(body, split_hz=1500.0, drive=2.6, mix=0.30, air_boost_db=3.5)
    crack = supersonic_nwave_crack(body.size, rng, peak_tau_ms=1.2, hi_band=(3200.0, 15000.0), snap_hz=2200.0)
    out = norm_rms(body, 0.20) + crack * 0.28
    fade = int(0.02 * SR)
    out[-fade:] *= np.linspace(1.0, 0.0, fade)
    return out


# Deterministic single-step slice windows (start_sec, dur_sec) for natural walking TangoFlux takes
FOOTSTEP_STEP_WINDOWS: dict[str, tuple[float, float]] = {
    "footstep-concrete-1": (1.34, 0.22),
    "footstep-concrete-2": (0.62, 0.22),
    "footstep-mud-1": (0.50, 0.26),
    "footstep-mud-2": (1.85, 0.26),
}


def craft_footstep(raw: np.ndarray, clip_id: str, surface: str) -> np.ndarray:
    """Authentic human tactical-boot footfall: real heel-to-toe foley + soft broadband weight (ZERO sine knocking!)."""
    rng = rng_for(clip_id, salt=811)
    is_mud = surface == "mud"
    mono = to_mono(raw)

    # If raw is a natural multi-step walking recording (> 1.0s), slice out the vetted isolated single step
    if clip_id in FOOTSTEP_STEP_WINDOWS and mono.size > int(1.2 * SR):
        start_s, dur = FOOTSTEP_STEP_WINDOWS[clip_id]
        s0 = min(max(0, int(round(start_s * SR))), max(0, mono.size - 1))
        seg = mono[s0 : min(mono.size, s0 + int(round((dur + 0.06) * SR)))].copy()
        seg = align_onset(seg, rel_db=-24.0, pre_ms=3.0)
    else:
        dur = 0.26 if is_mud else 0.22
        seg = align_onset(mono, rel_db=-24.0, pre_ms=3.0)

    body = pad_or_trim(seg, dur)
    t = np.arange(body.size, dtype=np.float64) / SR

    # High-pass rumble + scoop boxy hollow wood-knock resonance (210-390 Hz)
    clean = sos_filter(body, "highpass", 42.0, order=2)
    clean = biquad_peak(clean, 275.0, 0.85, -3.5)

    if is_mud:
        # Wet mud boot footfall: preserve organic mud squelch & clay suction, tame harsh splash > 4.5 kHz,
        # add gentle cushioned broadband damp-earth heel sink (ZERO tonal knock!)
        clean = biquad_high_shelf(clean, 4400.0, -3.2)
        # Gentle natural boot-step decay envelope so late squelch tail never dominates over initial plant
        step_env = np.where(t < 0.14, 1.0, np.exp(-(t - 0.14) / 0.075))
        clean = clean * step_env
        lo_earth = sos_filter(clean, "bandpass", (42.0, 175.0), order=2)
        squelch = sos_filter(clean, "bandpass", (220.0, 3400.0), order=2)
        hi_wet = sos_filter(clean, "bandpass", (3400.0, 13000.0), order=2)
        foley = norm_rms(lo_earth, 0.115) + norm_rms(squelch, 0.145) + norm_rms(hi_wet, 0.044)

        # Soft cushioned broadband heel weight sinking into wet soil (6ms soft onset, NOT a knock!)
        earth_sink = norm_rms(
            broadband_chest_concussion(
                body.size,
                rng,
                band=(42.0, 135.0),
                attack_ms=6.5,
                decay_ms=42.0,
                drive=1.15,
            ),
            0.085,
        )
        dry = foley + earth_sink
        # Natural wet contact air locked to the squelch body (~1.0% in 8-20 kHz so zero muffling & zero crunch)
        air_env = (1.0 - np.exp(-t / 0.008)) * np.exp(-t / 0.060)
        soft_air = sos_filter(rng.standard_normal(body.size), "bandpass", (8200.0, 14800.0), order=3) * air_env
        dry_rms = float(np.sqrt(np.mean(dry * dry)))
        air_rms = float(np.sqrt(np.mean(soft_air * soft_air)))
        if air_rms > 1e-8 and dry_rms > 1e-8:
            soft_air = soft_air * (dry_rms * 0.105 / air_rms)
        out = dry + soft_air
    else:
        # Flat concrete tactical boot footfall: preserve natural heel-to-toe weight roll & soft rubber sole scuff,
        # smooth de-harsh above 4.8 kHz so zero gravel crunch, gentle broadband boot-heel weight (ZERO knocking!)
        clean = biquad_high_shelf(clean, 4800.0, -3.0)
        step_env = np.where(t < 0.12, 1.0, np.exp(-(t - 0.12) / 0.065))
        clean = clean * step_env
        lo_heel = sos_filter(clean, "bandpass", (46.0, 185.0), order=2)
        tread_scuff = sos_filter(clean, "bandpass", (320.0, 3400.0), order=2)
        hi_tread = sos_filter(clean, "bandpass", (3400.0, 13000.0), order=2)
        foley = norm_rms(lo_heel, 0.120) + norm_rms(tread_scuff, 0.145) + norm_rms(hi_tread, 0.040)

        # Soft damped broadband heel weight transfer (3.5ms onset, strictly non-tonal!)
        heel_weight = norm_rms(
            broadband_chest_concussion(
                body.size,
                rng,
                band=(48.0, 145.0),
                attack_ms=3.5,
                decay_ms=26.0,
                drive=1.15,
            ),
            0.082,
        )
        dry = foley + heel_weight
        # Subtle natural rubber-tread contact presence locked to heel-to-toe scuff (~1.0% in 8-20 kHz)
        air_env = (1.0 - np.exp(-t / 0.004)) * np.exp(-t / 0.040)
        soft_air = sos_filter(rng.standard_normal(body.size), "bandpass", (8200.0, 14800.0), order=3) * air_env
        dry_rms = float(np.sqrt(np.mean(dry * dry)))
        air_rms = float(np.sqrt(np.mean(soft_air * soft_air)))
        if air_rms > 1e-8 and dry_rms > 1e-8:
            soft_air = soft_air * (dry_rms * 0.105 / air_rms)
        out = dry + soft_air

    out = soft_limit_rms(out, target_rms=0.145, ceiling=0.78)
    fade_in = int((0.004 if is_mud else 0.0025) * SR)
    fade_out = int((0.040 if is_mud else 0.032) * SR)
    out[:fade_in] *= np.linspace(0.0, 1.0, fade_in)
    out[-fade_out:] *= np.linspace(1.0, 0.0, fade_out)
    return out


def craft_gl_thump(raw: np.ndarray, clip_id: str) -> np.ndarray:
    """Warm hollow pneumatic 40mm M79 grenade launcher THOOMP (60-240 Hz body, hollow tube bloom, Cent <= 650 Hz)."""
    rng = rng_for(clip_id, salt=607)
    dur = 0.42
    body = align_onset(to_mono(raw), rel_db=-20.0, pre_ms=0.8)
    body = pad_or_trim(body, dur)
    t = np.arange(body.size, dtype=np.float64) / SR

    body_env = np.exp(-np.maximum(0.0, t - 0.042) / 0.115)
    body = balance_bands(body * body_env, low_target=0.160, mid_target=0.112, hi_target=0.032, lo_cut=36.0)
    body = biquad_peak(body, 185.0, 0.9, 2.8)
    body = np.tanh(body * 1.24)

    # Signature M79 hollow tube resonant bloop + warm pneumatic chest thump
    thump = norm_rms(
        warm_gunpowder_punch(t, f_start=145.0, f_end=64.0, f_tau=0.022, amp_tau=0.066, drive=1.65, lp_hz=260.0),
        0.155,
    )
    tube_phase = 2.0 * math.pi * np.cumsum(235.0 * np.exp(-t / 0.026) + 165.0) / SR
    tube_bloop = np.sin(tube_phase) * (1.0 - np.exp(-t / 0.002)) * np.exp(-t / 0.072) * 0.40
    air_puff = (
        sos_filter(rng.standard_normal(body.size), "bandpass", (550.0, 2600.0), order=2)
        * (1.0 - np.exp(-t / 0.003))
        * np.exp(-t / 0.030)
        * 0.22
    )

    dry = body * 0.92 + thump + tube_bloop + air_puff
    wet = apply_outdoor_tail(dry, tail_sec=0.26, decay_sec=0.11, wet=0.20, rng=rng, bright_hz=3900.0)
    out = pad_or_trim(wet, dur)
    out = add_air_sheen(out, air_rms_ratio=0.118, split_hz=1100.0, drive=2.8)
    fade = int(0.040 * SR)
    out[-fade:] *= np.linspace(1.0, 0.0, fade)
    return out


def clean_sub_kick(
    n: int,
    f_start: float,
    f_end: float,
    f_tau: float,
    amp_tau: float,
    lp_hz: float = 112.0,
) -> np.ndarray:
    """Pure clean sub-bass chest thump strictly in 30-112 Hz (zero 120-500 Hz mud or fuzz)."""
    t = np.arange(n, dtype=np.float64) / SR
    f = (f_start - f_end) * np.exp(-t / f_tau) + f_end
    phase = 2.0 * math.pi * np.cumsum(f) / SR
    env = np.exp(-t / amp_tau) * (1.0 - np.exp(-t / 0.0005))
    raw = (np.sin(phase) + 0.16 * np.sin(2.0 * phase)) * env
    return sos_filter(raw, "lowpass", lp_hz, order=3)


def make_urban_slapback_ir(
    duration_sec: float,
    decay_sec: float,
    rng: np.random.Generator,
    bright_hz: float = 7800.0,
) -> np.ndarray:
    """Clean outdoor urban/canyon reflection IR with scooped 150-450 Hz mud and crisp open decay."""
    n = int(round(duration_sec * SR))
    ir = np.zeros(n, dtype=np.float64)
    taps_ms = [11.5, 20.5, 32.0, 47.0, 66.0, 89.0, 118.0, 152.0, 195.0, 248.0, 310.0, 380.0]
    early = np.zeros(n, dtype=np.float64)
    for idx, ms in enumerate(taps_ms):
        if ms / 1000.0 >= duration_sec * 0.92:
            break
        amp = 0.25 * math.exp(-ms / (decay_sec * 1000.0 * 0.85))
        samp = max(1, min(n - 1, int(round((ms + float(rng.uniform(-1.6, 1.6))) * SR / 1000.0))))
        early[samp] += (1.0 if idx % 2 == 0 else -1.0) * amp
    ir += sos_filter(early, "bandpass", (380.0, min(bright_hz, 6800.0)), order=2)

    t = np.arange(n, dtype=np.float64) / SR
    sub_env = np.exp(-t / max(0.11, decay_sec * 1.05)) * (1.0 - np.exp(-t / 0.022))
    sub_tail = sos_filter(rng.standard_normal(n), "bandpass", (42.0, 115.0), order=2) * sub_env * 0.060
    mid_env = np.exp(-t / max(0.06, decay_sec * 0.72)) * (1.0 - np.exp(-t / 0.015))
    mid_tail = sos_filter(rng.standard_normal(n), "bandpass", (580.0, 3000.0), order=2) * mid_env * 0.052
    hi_env = np.exp(-t / max(0.03, decay_sec * 0.36)) * (1.0 - np.exp(-t / 0.008))
    hi_tail = sos_filter(rng.standard_normal(n), "bandpass", (2800.0, bright_hz), order=2) * hi_env * 0.032
    ir += sub_tail + mid_tail + hi_tail
    fade = max(8, int(n * 0.14))
    ir[-fade:] *= np.linspace(1.0, 0.0, fade)
    return ir


def apply_urban_slapback(
    x: np.ndarray,
    tail_sec: float,
    decay_sec: float,
    wet: float,
    rng: np.random.Generator,
    bright_hz: float = 7800.0,
) -> np.ndarray:
    ir = make_urban_slapback_ir(tail_sec, decay_sec, rng, bright_hz=bright_hz)
    out_len = x.size + int(tail_sec * SR * 0.75)
    w = signal.fftconvolve(x, ir)[:out_len]
    dry = pad_or_trim(x, out_len / SR)
    return dry + w * wet


def craft_cc0_ar(
    primary: np.ndarray,
    crack: np.ndarray,
    clip_id: str,
) -> np.ndarray:
    """Chunky tight 0.26s CC0 AR mastering: warm low-mid body + tight mechanical crack (no mid-scoop or bright slapback)."""
    rng = rng_for(clip_id, salt=421)
    v_idx = _variant_index(clip_id)
    dur = 0.26
    p = pad_or_trim(align_onset(to_mono(primary), rel_db=-22.0, pre_ms=0.3), dur)
    c = pad_or_trim(align_onset(to_mono(crack), rel_db=-22.0, pre_ms=0.3), dur)
    t = np.arange(p.size, dtype=np.float64) / SR

    c_hi = sos_filter(c, "highpass", 2200.0, order=2) * np.exp(-t / 0.012)
    body = norm_rms(p, 0.18) + norm_rms(c_hi, 0.08) * 0.55
    body = sos_filter(body, "highpass", 32.0, order=2)
    shift = [1.0, 1.05, 0.95][v_idx % 3]
    body = biquad_peak(body, 185.0 * shift, 0.90, 2.8)
    body = biquad_peak(body, 3800.0 * shift, 0.80, -3.5)
    body = biquad_high_shelf(body, 6500.0, -2.5)
    body *= np.exp(-np.maximum(0.0, t - 0.025) / 0.072)

    sub = warm_gunpowder_punch(t, f_start=135.0 * shift, f_end=48.0, f_tau=0.018, amp_tau=0.042, drive=2.0, lp_hz=280.0) * 0.92
    bolt = synth_modal_ring(
        body.size,
        [(1650.0 * shift, 0.34, 0.008), (3400.0 * shift, 0.28, 0.006), (8200.0, 0.22, 0.004)],
        [0.014, 0.019, 0.023][v_idx % 3],
        rng,
        click_gain=0.18,
    ) * 0.12

    dry = body + sub + bolt
    wet = apply_outdoor_tail(dry, tail_sec=0.18, decay_sec=0.075, wet=0.18, rng=rng, bright_hz=4200.0)
    out = add_air_sheen(pad_or_trim(wet, dur), air_rms_ratio=0.105, split_hz=1400.0, drive=2.8)
    fade = int(0.032 * SR)
    out[-fade:] *= np.linspace(1.0, 0.0, fade)
    return out


def craft_cc0_hmg(
    primary: np.ndarray,
    crack: np.ndarray,
    clip_id: str,
) -> np.ndarray:
    """Chunky tight 0.30s CC0 .50-cal HMG mastering: deep thump + solid iron breech (no 280 Hz scoop or bright slapback)."""
    rng = rng_for(clip_id, salt=422)
    v_idx = _variant_index(clip_id)
    dur = 0.30
    p = pad_or_trim(align_onset(to_mono(primary), rel_db=-22.0, pre_ms=0.3), dur)
    c = pad_or_trim(align_onset(to_mono(crack), rel_db=-22.0, pre_ms=0.3), dur)
    t = np.arange(p.size, dtype=np.float64) / SR

    c_hi = sos_filter(c, "highpass", 1800.0, order=2) * np.exp(-t / 0.014)
    body = norm_rms(p, 0.20) + norm_rms(c_hi, 0.08) * 0.50
    body = sos_filter(body, "highpass", 28.0, order=2)
    shift = [1.0, 0.94, 1.06][v_idx % 3]
    body = biquad_peak(body, 260.0 * shift, 0.85, 3.0)
    body = biquad_peak(body, 3600.0, 0.80, -3.8)
    body = biquad_high_shelf(body, 6500.0, -3.0)
    body *= np.exp(-np.maximum(0.0, t - 0.032) / 0.088)

    cannon = warm_gunpowder_punch(t, f_start=114.0 * shift, f_end=42.0, f_tau=0.026, amp_tau=0.058, drive=2.2, lp_hz=255.0) * 1.04
    breech = synth_modal_ring(
        body.size,
        [(440.0 * shift, 0.42, 0.022), (960.0 * shift, 0.34, 0.015), (2400.0, 0.26, 0.009), (7800.0, 0.20, 0.005)],
        [0.016, 0.022, 0.019][v_idx % 3],
        rng,
        click_gain=0.18,
    ) * 0.18

    dry = body + cannon + breech
    wet = apply_outdoor_tail(dry, tail_sec=0.20, decay_sec=0.085, wet=0.18, rng=rng, bright_hz=3900.0)
    out = add_air_sheen(pad_or_trim(wet, dur), air_rms_ratio=0.095, split_hz=1400.0, drive=2.6)
    fade = int(0.036 * SR)
    out[-fade:] *= np.linspace(1.0, 0.0, fade)
    return out


def craft_boss_roar(raw: np.ndarray, clip_id: str, sub_layer: np.ndarray | None = None) -> np.ndarray:
    """R4 ferocious raw predator bellow: crisp wet throat grit (1.5-6 kHz) + seismic chest sub (zero blanket muffling)."""
    rng = rng_for(clip_id, salt=425)
    dur = 2.30
    grit = pad_or_trim(align_onset(to_mono(raw), rel_db=-18.0, pre_ms=1.5), dur)

    grit = sos_filter(grit, "highpass", 60.0, order=2)
    grit = biquad_peak(grit, 260.0, 0.85, -3.5)
    grit = biquad_peak(grit, 1850.0, 0.80, 4.0)
    grit = biquad_peak(grit, 3800.0, 0.85, 3.6)
    grit = biquad_high_shelf(grit, 6200.0, 6.8)
    grit = harmonic_exciter(grit, split_hz=1200.0, drive=2.6, mix=0.28, air_boost_db=6.0, high_band=(3200.0, 15500.0))

    if sub_layer is not None:
        deep = pad_or_trim(align_onset(to_mono(sub_layer), rel_db=-18.0, pre_ms=1.5), dur)
        chest = sos_filter(deep, "bandpass", (30.0, 165.0), order=2)
    else:
        chest = sos_filter(grit, "bandpass", (32.0, 150.0), order=2)

    dry = norm_rms(grit, 0.22) + norm_rms(chest, 0.16)
    wet = apply_urban_slapback(dry, tail_sec=0.70, decay_sec=0.34, wet=0.45, rng=rng, bright_hz=6800.0)
    out = pad_or_trim(wet, dur)
    fade = int(0.11 * SR)
    out[-fade:] *= np.linspace(1.0, 0.0, fade)
    return out


def craft_boss_slam(raw: np.ndarray, clip_id: str, quake_layer: np.ndarray | None = None) -> np.ndarray:
    """R4 seismic concrete-shattering impact: explosive 0ms granite crack + flying rock shrapnel + earthquake shockwave."""
    rng = rng_for(clip_id, salt=424)
    dur = 1.90
    shatter = pad_or_trim(align_onset(to_mono(raw), rel_db=-18.0, pre_ms=0.4), dur)

    shatter = sos_filter(shatter, "highpass", 40.0, order=2)
    shatter = biquad_peak(shatter, 320.0, 0.80, -3.5)
    shatter = biquad_peak(shatter, 2900.0, 0.80, 3.5)
    shatter = biquad_high_shelf(shatter, 6500.0, 6.8)

    if quake_layer is not None:
        quake = pad_or_trim(align_onset(to_mono(quake_layer), rel_db=-18.0, pre_ms=0.4), dur)
        quake_lo = sos_filter(quake, "bandpass", (28.0, 140.0), order=2)
    else:
        quake_lo = sos_filter(shatter, "bandpass", (28.0, 140.0), order=2)

    sub = clean_sub_kick(shatter.size, f_start=90.0, f_end=33.0, f_tau=0.055, amp_tau=0.20, lp_hz=112.0) * 0.95
    crack = supersonic_nwave_crack(shatter.size, rng, peak_tau_ms=3.5, hi_band=(1800.0, 15800.0), snap_hz=1450.0) * 0.56
    shatter_air = harmonic_exciter(shatter, split_hz=1400.0, drive=2.6, mix=0.26, air_boost_db=6.2, high_band=(3800.0, 15800.0))

    dry = norm_rms(shatter_air, 0.25) + norm_rms(quake_lo, 0.14) + sub + crack
    wet = apply_urban_slapback(dry, tail_sec=0.72, decay_sec=0.34, wet=0.48, rng=rng, bright_hz=7200.0)
    out = pad_or_trim(wet, dur)
    fade = int(0.11 * SR)
    out[-fade:] *= np.linspace(1.0, 0.0, fade)
    return out


def craft_skill_barricade(raw: np.ndarray, clip_id: str, slam_layer: np.ndarray | None = None) -> np.ndarray:
    """R4 Defender barrier deploy: crisp Tesla electric lock + heavy armored steel slam + concrete sub-boom."""
    rng = rng_for(clip_id, salt=423)
    dur = 0.96
    a = pad_or_trim(align_onset(to_mono(raw), rel_db=-20.0, pre_ms=0.5), dur)
    if slam_layer is not None:
        b = pad_or_trim(align_onset(to_mono(slam_layer), rel_db=-20.0, pre_ms=0.5), dur)
        mix = norm_rms(a, 0.19) + norm_rms(b, 0.15)
    else:
        mix = norm_rms(a, 0.24)

    mix = sos_filter(mix, "highpass", 30.0, order=2)
    mix = biquad_peak(mix, 280.0, 0.80, -3.5)
    mix = biquad_peak(mix, 2500.0, 0.80, 3.2)
    mix = biquad_high_shelf(mix, 6200.0, 7.2)

    slam_sub = clean_sub_kick(mix.size, f_start=96.0, f_end=40.0, f_tau=0.030, amp_tau=0.088, lp_hz=112.0) * 0.62
    steel = synth_modal_ring(
        mix.size,
        [(420.0, 0.42, 0.075), (980.0, 0.38, 0.055), (2150.0, 0.36, 0.035), (4800.0, 0.32, 0.018), (9400.0, 0.28, 0.010)],
        0.002,
        rng,
        click_gain=0.28,
    ) * 0.25
    sparkle = harmonic_exciter(mix, split_hz=1800.0, drive=2.4, mix=0.26, air_boost_db=6.0, high_band=(4500.0, 15800.0))
    dry = sparkle + slam_sub + steel
    wet = apply_urban_slapback(dry, tail_sec=0.45, decay_sec=0.20, wet=0.42, rng=rng, bright_hz=7600.0)
    out = pad_or_trim(wet, dur)
    fade = int(0.065 * SR)
    out[-fade:] *= np.linspace(1.0, 0.0, fade)
    return out


def craft_horde_swarm_roar(raw: np.ndarray, clip_id: str) -> np.ndarray:
    """Ferocious wide-stereo multi-layered undead mass swarm roar with raw organic snarls & crisp upper rasps."""
    rng = rng_for(clip_id, salt=305)
    base = align_onset(to_mono(raw), rel_db=-22.0, pre_ms=3.0)
    base = pad_or_trim(base, 2.35)
    base = sos_filter(base, "highpass", 42.0, order=2)
    base = biquad_peak(base, 240.0, 0.9, 1.8)

    def resample_pitch(x: np.ndarray, ratio: float, delay_sec: float) -> np.ndarray:
        n_new = max(1, int(round(x.size / ratio)))
        shifted = signal.resample(x, n_new)
        out_v = np.zeros(x.size, dtype=np.float64)
        d = int(round(delay_sec * SR))
        usable = min(shifted.size, x.size - d)
        if usable > 0:
            out_v[d : d + usable] = shifted[:usable]
        return out_v

    v_center = harmonic_exciter(base, split_hz=750.0, drive=3.1, mix=0.34, air_boost_db=6.0, high_band=(2000.0, 15200.0))
    v_hi_l = harmonic_exciter(resample_pitch(base, 1.12, 0.040), split_hz=850.0, drive=3.2, mix=0.34, air_boost_db=5.8, high_band=(2200.0, 15200.0))
    v_lo_r = resample_pitch(base, 0.85, 0.065)
    v_shriek = harmonic_exciter(resample_pitch(base, 1.28, 0.11), split_hz=1100.0, drive=3.4, mix=0.38, air_boost_db=6.2, high_band=(2400.0, 15500.0))

    left = norm_rms(v_center, 0.18) + norm_rms(v_hi_l, 0.12) + norm_rms(v_shriek, 0.08) + norm_rms(v_lo_r, 0.07)
    right = norm_rms(v_center, 0.18) + norm_rms(v_lo_r, 0.12) + norm_rms(v_hi_l, 0.08) + norm_rms(v_shriek, 0.085)
    stereo = np.column_stack([left, right])
    wet = apply_outdoor_tail(stereo, tail_sec=0.65, decay_sec=0.28, wet=0.44, rng=rng, bright_hz=6400.0)
    out = add_air_sheen(pad_or_trim(wet, 2.40), air_rms_ratio=0.10, split_hz=900.0)
    fade_in = int(0.012 * SR)
    fade_out = int(0.16 * SR)
    out[:fade_in, :] *= np.linspace(0.0, 1.0, fade_in)[:, None]
    out[-fade_out:, :] *= np.linspace(1.0, 0.0, fade_out)[:, None]
    return out


def craft_stinger_horror_alert(raw: np.ndarray | None, clip_id: str) -> np.ndarray:
    """Razor-sharp cinematic horror brass-synth IMPACT stinger: colossal 0ms sub-slam + metallic clang + biting D-minor braaam."""
    rng = rng_for(clip_id, salt=306)
    dur = 2.35
    n = int(round(dur * SR))
    t = np.arange(n, dtype=np.float64) / SR

    # 1. MASSIVE 0ms cinematic horror impact boom + dark metallic horror slam
    impact_sub = warm_gunpowder_punch(t, f_start=98.0, f_end=36.71, f_tau=0.052, amp_tau=0.22, drive=2.0, lp_hz=185.0)
    impact_clang = synth_modal_ring(
        n,
        [(293.66, 0.52, 0.14), (440.0, 0.44, 0.11), (622.25, 0.42, 0.095), (1244.5, 0.36, 0.065), (2680.0, 0.28, 0.038), (5800.0, 0.20, 0.022)],
        0.001,
        rng,
        click_gain=0.32,
    ) * 0.45
    impact_crack = supersonic_nwave_crack(n, rng, peak_tau_ms=4.5, hi_band=(1800.0, 15500.0), snap_hz=1350.0) * 0.46

    # 2. Aggressive detuned D-minor Carpenter brass/braaam chord with immediate punchy attack
    voices = [
        (36.71, 0.28, 0.0, 0.0, 0.005, 1.75),    # D1 ominous sub (controlled so midrange brass shines!)
        (73.42, 0.34, -0.18, -5.0, 0.006, 1.65), # D2 brass braaam root
        (73.42, 0.32, 0.18, +6.0, 0.006, 1.65),  # D2 detuned wide unison
        (110.00, 0.28, -0.28, +4.0, 0.008, 1.50),# A2 heavy fifth
        (146.83, 0.34, 0.24, -7.0, 0.007, 1.45), # D3 aggressive analog horn
        (174.61, 0.30, -0.38, +8.0, 0.010, 1.40),# F3 dark minor third
        (233.08, 0.26, 0.40, -8.0, 0.012, 1.30), # Bb3 terrifying b6 tension
        (293.66, 0.26, -0.46, +7.0, 0.014, 1.25),# D4 biting horror brass upper
        (311.13, 0.22, 0.48, -11.0, 0.018, 1.15),# Eb4 dissonant minor-2nd horror rub
        (587.33, 0.16, -0.55, +9.0, 0.015, 1.05),# D5 upper horror string tension
    ]

    left = np.zeros(n, dtype=np.float64)
    right = np.zeros(n, dtype=np.float64)
    for freq, amp, pan, cents, att, dec in voices:
        f = freq * (2.0 ** (cents / 1200.0))
        pitch_sag = 1.0 + 0.012 * np.exp(-t / 0.045)
        lfo = 1.0 + 0.0024 * np.sin(2.0 * math.pi * float(rng.uniform(3.4, 5.0)) * t + float(rng.uniform(0, 6.28)))
        phase = np.cumsum(f * pitch_sag * lfo / SR)
        saw = 2.0 * (phase % 1.0) - 1.0
        brass = np.tanh(saw * 2.2) * 0.72 + np.sin(2.0 * math.pi * phase) * 0.28
        env = (1.0 - np.exp(-t / att)) * np.exp(-np.maximum(0.0, t - att) / dec)
        sig = brass * env * amp
        left += sig * math.sqrt(0.5 * (1.0 - pan))
        right += sig * math.sqrt(0.5 * (1.0 + pan))

    synth = np.column_stack([left, right])
    bright = sos_filter(synth, "lowpass", 5200.0, order=2)
    dark = sos_filter(synth, "lowpass", 1250.0, order=2)
    morph = np.exp(-t / 0.40)[:, None]
    synth = bright * (0.35 + 0.65 * morph) + dark * (0.65 * (1.0 - morph))

    if raw is not None and raw.size > SR:
        raw_st = raw if (raw.ndim == 2 and raw.shape[1] == 2) else np.column_stack([to_mono(raw), to_mono(raw)])
        raw_st = align_onset(raw_st, rel_db=-24.0, pre_ms=4.0)
        raw_st = pad_or_trim(raw_st, dur)
        raw_st = sos_filter(raw_st, "highpass", 42.0, order=2)
        raw_st = biquad_low_shelf(raw_st, 110.0, -3.5)
        raw_st = sos_filter(raw_st, "lowpass", 6200.0, order=2)
        raw_env = np.exp(-t / 1.35)[:, None]
        raw_st = raw_st * raw_env
        if float(np.sqrt(np.mean(raw_st * raw_st))) > 0.01:
            synth = norm_rms(synth, 0.20) + norm_rms(raw_st, 0.15)

    impact_stereo = np.column_stack([impact_sub * 0.62 + impact_clang + impact_crack, impact_sub * 0.62 + impact_clang * 0.92 + impact_crack])
    combined = synth + impact_stereo * 0.64
    combined = biquad_low_shelf(combined, 105.0, -3.0)
    combined = harmonic_exciter(combined, split_hz=850.0, drive=3.0, mix=0.34, air_boost_db=6.0, high_band=(2200.0, 15200.0))

    wet = apply_outdoor_tail(combined, tail_sec=0.85, decay_sec=0.44, wet=0.44, rng=rng, bright_hz=5800.0)
    out = add_air_sheen(pad_or_trim(wet, dur), air_rms_ratio=0.105, split_hz=900.0)
    fade_in = int(0.004 * SR)
    fade_out = int(0.26 * SR)
    out[:fade_in, :] *= np.linspace(0.0, 1.0, fade_in)[:, None]
    out[-fade_out:, :] *= np.linspace(1.0, 0.0, fade_out)[:, None]
    return out


def craft_player_revive(raw: np.ndarray, clip_id: str) -> np.ndarray:
    """Gritty tactical defibrillator charge-pop + bio-medkit hydraulic hiss + grounded confirm pulse."""
    rng = rng_for(clip_id, salt=206)
    dur = 1.15
    body = align_onset(to_mono(raw), rel_db=-24.0, pre_ms=2.0)
    body = pad_or_trim(body, dur)
    body = sos_filter(body, "highpass", 70.0, order=2)
    t = np.arange(body.size, dtype=np.float64) / SR

    # 1. Defibrillator capacitor charge whine (0.00 -> 0.28s: 420 Hz -> 2400 Hz)
    charge_mask = (t < 0.28).astype(np.float64)
    f_charge = 420.0 * np.exp(np.minimum(t, 0.28) * math.log(2400.0 / 420.0) / 0.28)
    charge = np.sin(2.0 * math.pi * np.cumsum(f_charge) / SR) * charge_mask
    charge *= (1.0 - np.exp(-t / 0.02)) * np.clip((0.28 - t) / 0.02, 0.0, 1.0) * 0.22

    # 2. Crisp defib discharge thump + electric snap at t=0.28s
    t_pop = np.maximum(0.0, t - 0.28)
    pop_mask = (t >= 0.28).astype(np.float64)
    pop_sub = np.sin(2.0 * math.pi * np.cumsum(130.0 * np.exp(-t_pop / 0.025) + 52.0) / SR) * np.exp(-t_pop / 0.065) * pop_mask * 0.72
    pop_snap = sos_filter(rng.standard_normal(body.size), "bandpass", (2400.0, 12800.0), order=3) * np.exp(-t_pop / 0.009) * pop_mask * 0.30

    # 3. Pneumatic bio-medkit hydraulic hiss (0.31s -> 0.65s)
    t_hiss = np.maximum(0.0, t - 0.31)
    hiss_mask = (t >= 0.31).astype(np.float64)
    hiss = sos_filter(rng.standard_normal(body.size), "bandpass", (2000.0, 10800.0), order=2)
    hiss *= (1.0 - np.exp(-t_hiss / 0.015)) * np.exp(-t_hiss / 0.13) * hiss_mask * 0.18

    # 4. Grounded low-to-mid tactical confirm double pulse (0.56s & 0.70s: 392 Hz -> 587 Hz, zero wind-chimes!)
    confirm = np.zeros_like(t)
    for onset, freq in [(0.56, 392.0), (0.70, 587.33)]:
        dt = np.maximum(0.0, t - onset)
        m = (t >= onset).astype(np.float64)
        tone = (np.sin(2.0 * math.pi * freq * dt) * 0.7 + np.sin(2.0 * math.pi * freq * 2.0 * dt) * 0.22 + np.sin(2.0 * math.pi * freq * 3.0 * dt) * 0.08)
        confirm += tone * (1.0 - np.exp(-dt / 0.004)) * np.exp(-dt / 0.12) * m * 0.30

    excited_body = harmonic_exciter(body, split_hz=1100.0, drive=2.6, mix=0.28, air_boost_db=3.0)
    out = norm_rms(excited_body, 0.14) + charge + pop_sub + pop_snap + hiss + confirm
    fade = int(0.06 * SR)
    out[-fade:] *= np.linspace(1.0, 0.0, fade)
    return out


def craft_music_horde(raw: np.ndarray) -> np.ndarray:
    """R4 dark ominous gothic industrial horror combat loop: beat-locked 4-bar drop @ 111 BPM (8.65s)."""
    st = raw if (raw.ndim == 2 and raw.shape[1] == 2) else np.column_stack([to_mono(raw), to_mono(raw)])
    mono = st.mean(axis=1)
    search_a = int(7.6 * SR)
    search_b = min(st.shape[0], int(9.4 * SR))
    if search_b > search_a + SR // 2:
        win = mono[search_a:search_b]
        peak = float(np.max(np.abs(win)))
        idx = np.flatnonzero(np.abs(win) >= peak * 0.28)
        start = search_a + (int(idx[0]) if idx.size else int(0.8 * SR))
    else:
        start = int(0.05 * SR)

    loop_sec = 16.0 * 60.0 / 111.0
    xf_sec = 0.90
    end = min(st.shape[0], start + int(round((loop_sec + xf_sec) * SR)))
    cut = st[start:end].copy()

    # Tame excess sub-bass below 115 Hz so drop-D doom guitars, war drums & Carpenter synth match ref 379/818 Hz
    cut = sos_filter(cut, "highpass", 32.0, order=2)
    cut = biquad_low_shelf(cut, 115.0, -7.2)
    cut = biquad_peak(cut, 240.0, 0.75, 2.8)
    cut = biquad_peak(cut, 980.0, 0.72, 3.8)
    cut = biquad_high_shelf(cut, 3600.0, 0.6)
    out = norm_rms(cut, 0.23)

    xf = int(round(xf_sec * SR))
    if out.shape[0] > xf * 3:
        t_xf = np.linspace(0.0, math.pi / 2.0, xf)[:, None]
        fade_in = np.sin(t_xf)
        fade_out = np.cos(t_xf)
        out[:xf] = out[:xf] * fade_in + out[-xf:] * fade_out
        out = out[:-xf]
    return out


def craft_music_hub(raw: np.ndarray) -> np.ndarray:
    """Master ACE-Step driving John Carpenter 16th-note darksynth sequencer take into an 8-bar loop @ 104 BPM."""
    st = raw if (raw.ndim == 2 and raw.shape[1] == 2) else np.column_stack([to_mono(raw), to_mono(raw)])
    loop_sec = 32.0 * 60.0 / 104.0
    xf_sec = 1.20
    start = int(round(2.31 * SR)) if st.shape[0] > int(round((2.31 + loop_sec + xf_sec) * SR)) else 0
    end = min(st.shape[0], start + int(round((loop_sec + xf_sec) * SR)))
    cut = st[start:end].copy()
    # Tight punchy Carpenter analog sawtooth bass sequencer (match ref 304 / 668 Hz)
    cut = sos_filter(cut, "highpass", 34.0, order=2)
    cut = biquad_low_shelf(cut, 105.0, -3.5)
    cut = biquad_peak(cut, 720.0, 0.75, 3.5)
    cut = biquad_high_shelf(cut, 4200.0, -2.5)
    out = norm_rms(cut, 0.22)
    xf = int(round(xf_sec * SR))
    if out.shape[0] > xf * 3:
        fade_out = np.linspace(1.0, 0.0, xf)[:, None]
        fade_in = np.linspace(0.0, 1.0, xf)[:, None]
        out[:xf] = out[:xf] * fade_in + out[-xf:] * fade_out
        out = out[:-xf]
    return out


def craft_vehicle_loop(raw: np.ndarray, kind: str) -> np.ndarray:
    """Broadband roaring American V8 diesel + gritty wet mud churn loop (matched to ref 334 / 797 Hz / 0.4% air)."""
    st = raw if (raw.ndim == 2 and raw.shape[1] == 2) else np.column_stack([to_mono(raw), to_mono(raw)])
    if kind == "v8":
        out = sos_filter(st, "highpass", 32.0, order=2)
        out = biquad_low_shelf(out, 160.0, 4.5)
        out = biquad_peak(out, 92.0, 0.85, 3.0)
        out = biquad_peak(out, 950.0, 0.75, -3.5)
        out = biquad_high_shelf(out, 2200.0, -6.0)
        out = np.tanh(norm_rms(out, 0.23) * 1.35)
        out = harmonic_exciter(out, split_hz=2200.0, drive=2.2, mix=0.14, air_boost_db=3.5, high_band=(5500.0, 14500.0))
        return norm_rms(out, 0.22)
    out = sos_filter(st, "highpass", 40.0, order=2)
    out = biquad_low_shelf(out, 190.0, 4.0)
    out = biquad_peak(out, 1100.0, 0.75, -3.5)
    out = biquad_high_shelf(out, 2800.0, -5.5)
    out = harmonic_exciter(out, split_hz=2400.0, drive=2.2, mix=0.15, air_boost_db=3.5, high_band=(5800.0, 15000.0))
    return norm_rms(out, 0.21)


def enhance_muffled_generic(raw: np.ndarray, clip_id: str) -> np.ndarray:
    """Restore crisp upper harmonics & air band cleanly on dark/muffled SFX without artificial hiss."""
    is_stereo = raw.ndim == 2 and raw.shape[1] == 2
    x = raw.copy() if is_stereo else to_mono(raw)

    # Align onset cleanly for one-shot SFX that shouldn't have leading silence
    x = align_onset(x, rel_db=-28.0, pre_ms=2.0)

    # Family-tuned harmonic excitation + high-shelf presence
    if any(tok in clip_id for tok in ("explosion", "grenade", "artillery", "fireball", "emp-blast")):
        x = biquad_peak(x, 380.0, 1.0, -3.5)
        x = harmonic_exciter(x, split_hz=600.0, drive=4.2, mix=0.56, air_boost_db=6.5, high_band=(2000.0, 15500.0))
        x = biquad_high_shelf(x, 4200.0, 5.0)
    elif any(tok in clip_id for tok in ("zombie", "goon", "spitter", "nuker", "stalker", "skunk", "sprinter")):
        x = harmonic_exciter(x, split_hz=700.0, drive=4.0, mix=0.55, air_boost_db=6.0, high_band=(1800.0, 15000.0))
        x = biquad_high_shelf(x, 3800.0, 5.0)
    elif any(tok in clip_id for tok in ("reload", "melee", "hit-", "roadkill", "winch", "vehicle-hull", "snare", "weapon", "molotov", "shock")):
        x = harmonic_exciter(x, split_hz=900.0, drive=3.8, mix=0.52, air_boost_db=6.0, high_band=(2200.0, 15800.0))
        x = biquad_high_shelf(x, 4500.0, 5.5)
    elif any(tok in clip_id for tok in ("radio", "ui-", "ping", "alarm", "horn", "bell", "ambulance", "skill-", "stinger-")):
        x = harmonic_exciter(x, split_hz=750.0, drive=3.8, mix=0.54, air_boost_db=6.0, high_band=(2000.0, 15200.0))
        x = biquad_high_shelf(x, 3600.0, 5.5)
    else:
        # player-hurt, sludge-emerge, extraction-chopper, vehicle-ignition, footsteps, etc.
        x = harmonic_exciter(x, split_hz=650.0, drive=4.2, mix=0.58, air_boost_db=6.5, high_band=(2000.0, 15200.0))
        x = biquad_high_shelf(x, 3800.0, 5.5)

    return x


HERO_FIREARM_MAP: dict[str, str] = {
    "ar-shot-1": "ar",
    "ar-shot-2": "ar",
    "ar-shot-3": "ar",
    "shotgun-shot-1": "shotgun",
    "shotgun-shot-2": "shotgun",
    "turret-hmg-shot-1": "hmg",
    "turret-hmg-shot-2": "hmg",
    "turret-hmg-shot-3": "hmg",
    "smg-shot-1": "smg",
    "smg-shot-2": "smg",
    "sniper-shot": "sniper",
    "revolver-shot": "revolver",
    "drone-shot": "drone",
}

FOOTSTEP_MAP: dict[str, str] = {
    "footstep-concrete-1": "concrete",
    "footstep-concrete-2": "concrete",
    "footstep-mud-1": "mud",
    "footstep-mud-2": "mud",
}

ENHANCE_GENERIC_IDS: set[str] = {
    "reload-pump-rack",
    "reload-tank-hiss",
    "melee-swing",
    "melee-hit",
    "melee-blade-slice",
    "hit-body-1",
    "hit-body-2",
    "hit-crit",
    "roadkill-crunch",
    "zombie-growl-1",
    "zombie-growl-2",
    "zombie-growl-3",
    "spitter-gurgle",
    "zombie-death",
    "goon-roar",
    "nuker-fuse-shriek",
    "stalker-screech",
    "skunk-hiss",
    "snare-vine-snap",
    "grenade-explosion-1",
    "grenade-explosion-2",
    "explosion-heavy-1",
    "explosion-heavy-2",
    "emp-blast",
    "winch-ratchet",
    "winch-cable-snap",
    "vehicle-ignition",
    "vehicle-horn",
    "vehicle-hull-hit",
    "skill-activate",
    "skill-fireball",
    "skill-drone",
    "player-hurt",
    "extraction-chopper",
    "stinger-victory",
    "stinger-defeat",
    "sludge-emerge",
    "artillery-launch",
    "radio-squelch-in",
    "radio-squelch-out",
    "radio-callout-alert",
    "ping-chime",
    "ambulance-heal-pulse",
    "perimeter-alarm",
    "church-bell",
    "molotov-shatter",
    "mud-splash",
    "ui-confirm",
    "ui-back",
    "ui-terminal-open",
}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--raw-dir", required=True, help="Directory of raw TangoFlux/ACE-Step WAVs")
    parser.add_argument("--out-dir", required=True, help="Output directory (assets-src/sludge-squad/audio)")
    parser.add_argument("--cc0-dir", default=None, help="Optional directory of sliced CC0 Still North Media firearm WAVs")
    parser.add_argument("--cc0-live-dir", default=None, help="Optional directory of pre-sliced CC0 live-fire WAVs (ar-shot-1..3, turret-hmg-shot-1..2)")
    parser.add_argument("--only", nargs="*", default=None, help="Optional subset of clip IDs to process")
    args = parser.parse_args()

    raw_dir = Path(args.raw_dir)
    out_dir = Path(args.out_dir)
    cc0_dir = Path(args.cc0_dir) if args.cc0_dir else None
    cc0_live_dir = Path(args.cc0_live_dir) if args.cc0_live_dir else None
    only = set(args.only) if args.only else None

    cc0_pairs: dict[str, tuple[str, str, str]] = {
        "ar-shot-1": ("ar", "ak47_near_1.wav", "ar15_near_1.wav"),
        "ar-shot-2": ("ar", "ak47_near_2.wav", "ar15_near_2.wav"),
        "ar-shot-3": ("ar", "sks_1.wav", "ak47_near_3.wav"),
        "turret-hmg-shot-1": ("hmg", "mosin_1.wav", "savage300_1.wav"),
        "turret-hmg-shot-2": ("hmg", "mosin_2.wav", "savage300_2.wav"),
    }

    targets: list[str] = sorted(
        set(HERO_FIREARM_MAP)
        | set(FOOTSTEP_MAP)
        | {
            "gl-thump",
            "boss-roar",
            "boss-slam",
            "skill-barricade",
            "horde-swarm-roar",
            "stinger-horror-alert",
            "player-revive",
            "v8-engine-loop",
            "mud-churn-loop",
            "music-horde",
            "music-hub",
        }
        | ENHANCE_GENERIC_IDS
    )
    if only is not None:
        targets = [cid for cid in targets if cid in only]

    processed = 0
    for cid in targets:
        raw_path = raw_dir / f"{cid}.wav"
        out_path = out_dir / f"{cid}.wav"

        if cc0_live_dir is not None and cid in cc0_pairs:
            live_p = cc0_live_dir / f"{cid}.wav"
            if live_p.is_file():
                live_data, _ = read_wav(live_p)
                out = polish_cc0_livefire(live_data, cid, cc0_pairs[cid][0])
                write_wav(out_path, out)
                processed += 1
                continue

        if cc0_dir is not None and cid in cc0_pairs:
            kind, prim_name, crack_name = cc0_pairs[cid]
            prim_p = cc0_dir / prim_name
            crack_p = cc0_dir / crack_name
            if prim_p.is_file() and crack_p.is_file():
                prim_data, _ = read_wav(prim_p)
                crack_data, _ = read_wav(crack_p)
                out = craft_cc0_ar(prim_data, crack_data, cid) if kind == "ar" else craft_cc0_hmg(prim_data, crack_data, cid)
                write_wav(out_path, out)
                processed += 1
                continue

        if cid == "stinger-horror-alert":
            raw_data = read_wav(raw_path)[0] if raw_path.is_file() else None
            out = craft_stinger_horror_alert(raw_data, cid)
            write_wav(out_path, out)
            processed += 1
            continue

        if not raw_path.is_file():
            print(f"[skip] missing raw file: {raw_path}")
            continue
        raw_data, _ = read_wav(raw_path)

        if cid in HERO_FIREARM_MAP:
            out = craft_firearm(raw_data, cid, HERO_FIREARM_MAP[cid])
        elif cid in FOOTSTEP_MAP:
            out = craft_footstep(raw_data, cid, FOOTSTEP_MAP[cid])
        elif cid == "gl-thump":
            out = craft_gl_thump(raw_data, cid)
        elif cid == "boss-roar":
            sub_p = raw_dir / "boss-roar-sub.wav"
            sub_data = read_wav(sub_p)[0] if sub_p.is_file() else None
            out = craft_boss_roar(raw_data, cid, sub_layer=sub_data)
        elif cid == "boss-slam":
            qk_p = raw_dir / "boss-slam-quake.wav"
            qk_data = read_wav(qk_p)[0] if qk_p.is_file() else None
            out = craft_boss_slam(raw_data, cid, quake_layer=qk_data)
        elif cid == "skill-barricade":
            sl_p = raw_dir / "skill-barricade-slam.wav"
            sl_data = read_wav(sl_p)[0] if sl_p.is_file() else None
            out = craft_skill_barricade(raw_data, cid, slam_layer=sl_data)
        elif cid == "horde-swarm-roar":
            out = craft_horde_swarm_roar(raw_data, cid)
        elif cid == "player-revive":
            out = craft_player_revive(raw_data, cid)
        elif cid == "v8-engine-loop":
            out = craft_vehicle_loop(raw_data, "v8")
        elif cid == "mud-churn-loop":
            out = craft_vehicle_loop(raw_data, "mud")
        elif cid == "music-horde":
            out = craft_music_horde(raw_data)
        elif cid == "music-hub":
            out = craft_music_hub(raw_data)
        elif cid in ENHANCE_GENERIC_IDS:
            out = enhance_muffled_generic(raw_data, cid)
        else:
            continue

        write_wav(out_path, out)
        processed += 1

    print(f"[master_hybrid_sfx] Processed {processed} clips into {out_dir}")


if __name__ == "__main__":
    main()
