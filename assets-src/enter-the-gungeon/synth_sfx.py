#!/usr/bin/env python3
"""
Enter the Gungeon — Studio-Grade Layered DSP SFX & Breakbeat Stem Synthesizer.

Generates crisp, punchy, hyper-tactile arcade-cartoon 44.1 kHz 16-bit WAVs
directly into assets-src/enter-the-gungeon/raw/ for mastering via `yarn audio:build`.

Design principles (Erica Hampson / Enter the Gungeon aesthetic):
- 0 ms phase-locked transients on all firearms, hits, reloads, and UI cues
- Scooped boxy 300-700 Hz mids with tight sub-punch (40-160 Hz) + open 1.5-12 kHz crack
- Musical chimes/fanfares strictly tuned in D minor / D major (A4 = 440 Hz)
- Cohesive matched round-robin groups (subtle micro-variation, never mismatched timbres)
- Expressive formant-filtered vocals for Bullet Kin, Shotgun Kin, Bello, and Bosses
- Hybrid remash layering on preserved TangoFlux beds (explosion, pickup-key, shop-buy)
"""

from __future__ import annotations

import math
import shutil
import wave
from pathlib import Path

import numpy as np
from scipy import signal

SR = 44100
RAW_DIR = Path(__file__).resolve().parent / "raw"

# ---------------------------------------------------------------------------
# Low-level Studio DSP Primitives
# ---------------------------------------------------------------------------


def rng_for(name: str) -> np.random.Generator:
    seed = 2166136261
    for ch in name.encode("utf-8"):
        seed = ((seed ^ ch) * 16777619) & 0xFFFFFFFF
    return np.random.default_rng(seed)


def time_axis(dur: float) -> np.ndarray:
    return np.arange(int(round(dur * SR)), dtype=np.float64) / SR


def exp_env(t: np.ndarray, tau: float, attack: float = 0.0) -> np.ndarray:
    e = np.exp(-t / max(1e-5, tau))
    if attack > 0.0:
        a = np.clip(t / attack, 0.0, 1.0)
        e *= a
    return e


def adsr(t: np.ndarray, attack: float, decay: float, sustain: float, release: float, dur: float) -> np.ndarray:
    e = np.zeros_like(t)
    t_rel = max(attack + decay, dur - release)
    for i, x in enumerate(t):
        if x < attack:
            e[i] = x / max(1e-5, attack)
        elif x < attack + decay:
            e[i] = 1.0 - (1.0 - sustain) * ((x - attack) / max(1e-5, decay))
        elif x < t_rel:
            e[i] = sustain
        else:
            e[i] = sustain * max(0.0, 1.0 - (x - t_rel) / max(1e-5, release))
    return e


def butter_filter(x: np.ndarray, kind: str, cutoff: float | tuple[float, float], order: int = 2) -> np.ndarray:
    nyq = SR * 0.5
    if isinstance(cutoff, tuple):
        wn = (max(15.0, cutoff[0]) / nyq, min(nyq * 0.96, cutoff[1]) / nyq)
        if wn[0] >= wn[1]:
            return x.copy()
    else:
        wn = min(nyq * 0.96, max(15.0, cutoff)) / nyq
    sos = signal.butter(order, wn, btype=kind, output="sos")
    return signal.sosfilt(sos, x)


def peaking_eq(x: np.ndarray, freq: float, q: float, gain_db: float) -> np.ndarray:
    if abs(gain_db) < 0.05:
        return x
    a = 10.0 ** (gain_db / 40.0)
    w0 = 2.0 * math.pi * min(SR * 0.45, max(20.0, freq)) / SR
    alpha = math.sin(w0) / (2.0 * max(0.1, q))
    b0 = 1.0 + alpha * a
    b1 = -2.0 * math.cos(w0)
    b2 = 1.0 - alpha * a
    a0 = 1.0 + alpha / a
    a1 = -2.0 * math.cos(w0)
    a2 = 1.0 - alpha / a
    return signal.lfilter([b0 / a0, b1 / a0, b2 / a0], [1.0, a1 / a0, a2 / a0], x)


def svf_swept(x: np.ndarray, freq_arr: np.ndarray, q: float = 2.0, mode: str = "bp") -> np.ndarray:
    """Time-varying Chamberlin state-variable filter for sweeps & formants."""
    n = len(x)
    out = np.empty(n, dtype=np.float64)
    low = 0.0
    band = 0.0
    damp = 1.0 / max(0.5, q)
    # 2x oversampled step for stability up to ~12 kHz
    inv_sr = math.pi / SR
    for i in range(n):
        f = min(0.82, max(0.002, 2.0 * math.sin(min(14000.0, max(25.0, float(freq_arr[i]))) * inv_sr)))
        inp = float(x[i])
        for _ in range(2):
            low += f * band
            high = inp - low - damp * band
            band += f * high
        if mode == "lp":
            out[i] = low
        elif mode == "hp":
            out[i] = high
        else:
            out[i] = band
    return out


def soft_clip(x: np.ndarray, drive: float = 1.4) -> np.ndarray:
    return np.tanh(x * drive) / math.tanh(drive)


def asym_drive(x: np.ndarray, drive: float = 1.6) -> np.ndarray:
    y = x * drive
    pos = np.tanh(y)
    neg = np.tanh(y * 0.82) / 0.82
    return np.where(y >= 0, pos, neg) / math.tanh(drive)


def pitch_sweep(t: np.ndarray, f0: float, f1: float, tau: float, wave_type: str = "sine") -> np.ndarray:
    """Instant exponential pitch drop/rise oscillator with exact phase integration."""
    inst_f = f1 + (f0 - f1) * np.exp(-t / max(1e-5, tau))
    phase = 2.0 * math.pi * np.cumsum(inst_f) / SR
    if wave_type == "sine":
        return np.sin(phase)
    if wave_type == "tri":
        return (2.0 / math.pi) * np.arcsin(np.sin(phase))
    if wave_type == "saw":
        # Band-limited-ish soft saw (harmonics 1..6)
        s = np.zeros_like(phase)
        for k in range(1, 7):
            s += ((-1) ** (k + 1)) * np.sin(k * phase) / k
        return s * 0.65
    if wave_type == "square":
        s = np.zeros_like(phase)
        for k in (1, 3, 5, 7):
            s += np.sin(k * phase) / k
        return s * 1.1
    return np.sin(phase)


def pink_noise(n: int, rng: np.random.Generator) -> np.ndarray:
    white = rng.standard_normal(n)
    # Voss-like 3-pole pinking filter
    b = [0.049922035, -0.095993537, 0.050612699, -0.004408786]
    a = [1.0, -2.494956002, 2.017265875, -0.522189400]
    p = signal.lfilter(b, a, white)
    m = np.max(np.abs(p)) + 1e-9
    return p / m


def white_noise(n: int, rng: np.random.Generator) -> np.ndarray:
    return rng.standard_normal(n)


def place(buf: np.ndarray, clip: np.ndarray, start_sec: float, gain: float = 1.0) -> None:
    idx = int(round(start_sec * SR))
    if idx >= len(buf):
        return
    if idx < 0:
        clip = clip[-idx:]
        idx = 0
    end = min(len(buf), idx + len(clip))
    buf[idx:end] += clip[: end - idx] * gain


def modal_ring(
    dur: float,
    modes: list[tuple[float, float, float]],
    attack: float = 0.0005,
    rng: np.random.Generator | None = None,
) -> np.ndarray:
    """Bank of modal partials: list of (freq_hz, amp, decay_tau_sec)."""
    t = time_axis(dur)
    y = np.zeros_like(t)
    for freq, amp, tau in modes:
        ph = float(rng.uniform(0, 2 * math.pi)) if rng is not None else 0.0
        y += amp * np.sin(2.0 * math.pi * freq * t + ph) * exp_env(t, tau, attack)
    return y


def karplus_strong(dur: float, freq: float, damping: float = 0.992, brightness: float = 0.55, rng: np.random.Generator | None = None) -> np.ndarray:
    """Clean Karplus-Strong plucked string for crossbow twang & sparkling harp chimes."""
    n = int(round(dur * SR))
    period = max(8, int(round(SR / max(40.0, freq))))
    if rng is None:
        rng = rng_for(f"ks-{freq:.2f}")
    ring = rng.uniform(-1.0, 1.0, period)
    ring -= np.mean(ring)
    # Initial pluck shaping
    ring = butter_filter(ring, "low", min(14000.0, freq * (4.0 + 10.0 * brightness)), order=1)
    out = np.zeros(n, dtype=np.float64)
    prev = 0.0
    a = brightness
    for i in range(n):
        idx = i % period
        val = ring[idx]
        out[i] = val
        next_val = ring[(idx + 1) % period]
        filt = damping * (a * val + (1.0 - a) * next_val)
        prev = 0.2 * prev + 0.8 * filt
        ring[idx] = prev
    return out


def midi_hz(note: float) -> float:
    return 440.0 * (2.0 ** ((note - 69.0) / 12.0))


def brass_note(dur: float, freq: float, bright: float = 1.0, vib_hz: float = 5.2, vib_depth: float = 0.004) -> np.ndarray:
    """Warm punchy retro-brass note (detuned saw + pulse through envelope-swept lowpass)."""
    t = time_axis(dur)
    vib = 1.0 + vib_depth * np.sin(2.0 * math.pi * vib_hz * t) * np.clip(t / 0.14, 0.0, 1.0)
    # Slight upward lip scoop on attack
    scoop = 1.0 - 0.025 * np.exp(-t / 0.018)
    f_arr = freq * vib * scoop
    ph1 = 2.0 * math.pi * np.cumsum(f_arr) / SR
    ph2 = 2.0 * math.pi * np.cumsum(f_arr * 1.0045) / SR
    ph3 = 2.0 * math.pi * np.cumsum(f_arr * 0.996) / SR
    saw = np.zeros_like(t)
    for k in range(1, 10):
        saw += (np.sin(k * ph1) + 0.7 * np.sin(k * ph2) + 0.7 * np.sin(k * ph3)) / (k ** 1.08)
    cut = freq * (1.8 + 5.5 * bright * (0.25 + 0.75 * np.exp(-t / 0.18)))
    y = svf_swept(saw, np.clip(cut, 250.0, 9500.0), q=1.25, mode="lp")
    env = adsr(t, 0.012, 0.09, 0.78, min(0.14, dur * 0.3), dur)
    return soft_clip(y * env * 1.25, 1.35)


def glock_note(dur: float, freq: float) -> np.ndarray:
    """Sparkling arcade celesta / glockenspiel bell chime."""
    modes = [
        (freq, 1.0, min(0.55, dur * 0.5)),
        (freq * 2.0, 0.38, min(0.28, dur * 0.3)),
        (freq * 2.756, 0.24, min(0.14, dur * 0.2)),
        (freq * 4.0, 0.14, min(0.08, dur * 0.12)),
        (freq * 5.404, 0.08, 0.045),
    ]
    return modal_ring(dur, modes, attack=0.0008)


def formant_voice(
    dur: float,
    f0_curve: np.ndarray,
    formants: list[tuple[float, float, float]],
    breath: float = 0.08,
    grit: float = 0.35,
    rng: np.random.Generator | None = None,
) -> np.ndarray:
    """Expressive cartoon-arcade vocal/creature synthesizer via glottal pulse + 3 formants."""
    if rng is None:
        rng = rng_for("vox")
    n = len(f0_curve)
    phase = 2.0 * math.pi * np.cumsum(f0_curve) / SR
    # Glottal buzz (rich harmonic saw-pulse)
    src = np.zeros(n, dtype=np.float64)
    for k in range(1, 14):
        src += np.sin(k * phase) / (k ** 0.85)
    if grit > 0:
        src = soft_clip(src * (1.0 + grit * 1.8), 1.5)
    if breath > 0:
        src += white_noise(n, rng) * breath
    out = np.zeros(n, dtype=np.float64)
    for f_hz, q, amp in formants:
        f_arr = np.full(n, f_hz, dtype=np.float64)
        out += svf_swept(src, f_arr, q=q, mode="bp") * amp
    return out


def warm_formant_voice(
    f0_curve: np.ndarray,
    formants: list[tuple[float, float, float]],
    rolloff: float = 1.85,
    max_harmonics: int = 8,
    breath: float = 0.14,
    breath_band: tuple[float, float] = (450.0, 1800.0),
    rng: np.random.Generator | None = None,
) -> np.ndarray:
    """Warm, organic glottal-pulse vocalizer with smooth harmonic rolloff (zero harsh saw buzz)."""
    if rng is None:
        rng = rng_for("warm-vox")
    n = len(f0_curve)
    # Subtle natural vocal-cord micro-jitter for organic human warmth
    jitter = butter_filter(white_noise(n, rng), "low", 24.0, 2)
    jitter = jitter / (np.max(np.abs(jitter)) + 1e-9)
    inst_f = np.maximum(40.0, f0_curve * (1.0 + 0.008 * jitter))
    phase = 2.0 * math.pi * np.cumsum(inst_f) / SR
    src = np.zeros(n, dtype=np.float64)
    for k in range(1, max_harmonics + 1):
        src += np.sin(k * phase) / (k**rolloff)
    if breath > 0:
        air = butter_filter(pink_noise(n, rng), "band", breath_band, 2)
        air = air / (np.max(np.abs(air)) + 1e-9)
        src += air * breath
    out = np.zeros(n, dtype=np.float64)
    for f_hz, q, amp in formants:
        f_arr = np.full(n, f_hz, dtype=np.float64)
        out += svf_swept(src, f_arr, q=q, mode="bp") * amp
    return out


def normalize_and_write(
    filename: str,
    samples: np.ndarray,
    peak_db: float = -1.2,
    fade_out_ms: float = 8.0,
    stereo: bool = False,
) -> None:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    y = np.asarray(samples, dtype=np.float64)
    if stereo:
        if y.ndim == 1:
            y = np.stack([y, y], axis=1)
        y = y - np.mean(y, axis=0, keepdims=True)
        if fade_out_ms > 0:
            fn = min(len(y), int(SR * fade_out_ms / 1000.0))
            if fn > 1:
                y[-fn:] *= np.linspace(1.0, 0.0, fn)[:, None]
        peak = float(np.max(np.abs(y))) + 1e-12
        target = 10.0 ** (peak_db / 20.0)
        y = np.clip(y * (target / peak), -0.995, 0.995)
        pcm = (y * 32767.0).astype(np.int16)
        n_ch = 2
    else:
        y = y - np.mean(y)
        if fade_out_ms > 0:
            fn = min(len(y), int(SR * fade_out_ms / 1000.0))
            if fn > 1:
                y[-fn:] *= np.linspace(1.0, 0.0, fn)
        peak = float(np.max(np.abs(y))) + 1e-12
        target = 10.0 ** (peak_db / 20.0)
        y = np.clip(y * (target / peak), -0.995, 0.995)
        pcm = (y * 32767.0).astype(np.int16)
        n_ch = 1

    out_path = RAW_DIR / filename
    with wave.open(str(out_path), "wb") as wf:
        wf.setnchannels(n_ch)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())


def load_wav_mono(path: Path) -> np.ndarray | None:
    if not path.exists():
        return None
    with wave.open(str(path), "rb") as wf:
        n_ch = wf.getnchannels()
        sw = wf.getsampwidth()
        n_frames = wf.getnframes()
        raw = wf.readframes(n_frames)
    if sw == 2:
        data = np.frombuffer(raw, dtype=np.int16).astype(np.float64) / 32768.0
    elif sw == 4:
        data = np.frombuffer(raw, dtype=np.int32).astype(np.float64) / 2147483648.0
    else:
        return None
    if n_ch == 2:
        data = 0.5 * (data[0::2] + data[1::2])
    return data


def ensure_bed_backup(name: str) -> np.ndarray | None:
    src = RAW_DIR / f"{name}.wav"
    bed = RAW_DIR / f"_bed-{name}.wav"
    if not bed.exists() and src.exists():
        shutil.copy2(src, bed)
    return load_wav_mono(bed)


# ---------------------------------------------------------------------------
# 1. FIREARMS & WEAPON HANDLING (21 SFX + 3 Beam Loops)
# ---------------------------------------------------------------------------


def synth_firearms() -> None:
    # --- gun-pistol (Marine Sidearm: snappy 9mm arcade crack + chest pop + slide clack) ---
    rng = rng_for("gun-pistol")
    dur = 0.21
    t = time_axis(dur)
    sub = pitch_sweep(t, 175.0, 48.0, 0.024, "sine") * exp_env(t, 0.036) * 0.95
    crack_n = butter_filter(white_noise(len(t), rng), "band", (1400, 11500), 2) * exp_env(t, 0.018) * 1.15
    body_n = butter_filter(white_noise(len(t), rng), "band", (380, 2600), 2) * exp_env(t, 0.042) * 0.45
    snap = np.exp(-t / 0.0022) * np.sin(2 * math.pi * 2400 * t) * 0.5
    slide = modal_ring(0.06, [(3450, 0.4, 0.011), (5100, 0.25, 0.008), (1650, 0.2, 0.015)], rng=rng)
    y = sub + crack_n + body_n + snap
    place(y, slide, 0.020, 0.36)
    y = peaking_eq(y, 480, 1.2, -3.5)
    normalize_and_write("gun-pistol.wav", asym_drive(y, 1.65), -1.0)

    # --- gun-rusty (Rusty Sidearm: hollow tin-chamber snap, grittier bite) ---
    rng = rng_for("gun-rusty")
    dur = 0.22
    t = time_axis(dur)
    sub = pitch_sweep(t, 145.0, 44.0, 0.026, "tri") * exp_env(t, 0.040) * 0.85
    tin = modal_ring(dur, [(680, 0.45, 0.028), (1320, 0.35, 0.022), (2450, 0.25, 0.015)], rng=rng)
    crack = butter_filter(white_noise(len(t), rng), "band", (1100, 9500), 2) * exp_env(t, 0.022) * 1.05
    y = sub + tin * 0.55 + crack
    normalize_and_write("gun-rusty.wav", asym_drive(y, 1.85), -1.0)

    # --- gun-revolver (Budget Revolver: heavy warm .357 punch + iron hammer snap) ---
    rng = rng_for("gun-revolver")
    dur = 0.28
    t = time_axis(dur)
    hammer = modal_ring(0.03, [(4200, 0.55, 0.005), (2100, 0.35, 0.008)], rng=rng)
    sub = pitch_sweep(t, 150.0, 36.0, 0.036, "sine") * exp_env(t, 0.062) * 1.15
    punch = pitch_sweep(t, 320.0, 90.0, 0.018, "tri") * exp_env(t, 0.030) * 0.5
    crack = butter_filter(white_noise(len(t), rng), "band", (900, 12500), 2) * exp_env(t, 0.030) * 1.15
    tail = butter_filter(pink_noise(len(t), rng), "band", (220, 1800), 2) * exp_env(t, 0.085) * 0.45
    y = sub + punch + crack + tail
    place(y, hammer, 0.0, 0.5)
    y = peaking_eq(y, 440, 1.3, -4.0)
    normalize_and_write("gun-revolver.wav", asym_drive(y, 1.75), -0.9)

    # --- gun-magnum (Magnum: thunderous heavy .357 hand-cannon bark) ---
    rng = rng_for("gun-magnum")
    dur = 0.35
    t = time_axis(dur)
    sub = pitch_sweep(t, 135.0, 31.0, 0.048, "sine") * exp_env(t, 0.092) * 1.3
    mid_bark = pitch_sweep(t, 380.0, 82.0, 0.025, "saw") * exp_env(t, 0.048) * 0.55
    crack = butter_filter(white_noise(len(t), rng), "band", (1000, 13500), 2) * exp_env(t, 0.036) * 1.25
    ring = modal_ring(0.18, [(920, 0.22, 0.045), (2350, 0.16, 0.028)], rng=rng)
    tail = butter_filter(pink_noise(len(t), rng), "band", (160, 2200), 2) * exp_env(t, 0.11) * 0.55
    y = sub + mid_bark + crack + tail
    place(y, ring, 0.004, 0.5)
    y = peaking_eq(y, 500, 1.2, -4.5)
    normalize_and_write("gun-magnum.wav", asym_drive(y, 1.9), -0.8)

    # --- gun-shotgun (Regular Shotgun: colossal 12-gauge chest boom + buckshot + crisp pump tail) ---
    rng = rng_for("gun-shotgun")
    dur = 0.46
    t = time_axis(dur)
    sub = pitch_sweep(t, 122.0, 28.0, 0.055, "sine") * exp_env(t, 0.115) * 1.4
    chest = pitch_sweep(t, 260.0, 62.0, 0.028, "tri") * exp_env(t, 0.065) * 0.65
    buckshot = butter_filter(white_noise(len(t), rng), "band", (950, 13000), 2) * exp_env(t, 0.058) * 1.2
    roar = butter_filter(pink_noise(len(t), rng), "band", (180, 1600), 2) * exp_env(t, 0.11) * 0.65
    y = sub + chest + buckshot + roar
    # Subtle crisp mechanical rack click at +235ms & +310ms
    chk1 = modal_ring(0.06, [(1850, 0.45, 0.014), (3600, 0.35, 0.010), (740, 0.3, 0.018)], rng=rng)
    chk2 = modal_ring(0.07, [(2200, 0.55, 0.016), (4300, 0.4, 0.011), (920, 0.35, 0.020)], rng=rng)
    place(y, chk1, 0.235, 0.32)
    place(y, chk2, 0.305, 0.38)
    y = peaking_eq(y, 460, 1.1, -5.0)
    normalize_and_write("gun-shotgun.wav", asym_drive(y, 1.85), -0.8)

    # --- gun-sawed-off (Sawed-Off: wider, barkier twin-barrel blast, tight tail) ---
    rng = rng_for("gun-sawed-off")
    dur = 0.35
    t = time_axis(dur)
    sub = pitch_sweep(t, 138.0, 34.0, 0.044, "sine") * exp_env(t, 0.088) * 1.35
    bark = butter_filter(white_noise(len(t), rng), "band", (1300, 14000), 2) * exp_env(t, 0.042) * 1.3
    body = butter_filter(pink_noise(len(t), rng), "band", (240, 2100), 2) * exp_env(t, 0.085) * 0.62
    twin = pitch_sweep(t, 310.0, 74.0, 0.020, "saw") * exp_env(t, 0.036) * 0.45
    y = sub + bark + body + twin
    y = peaking_eq(y, 520, 1.2, -4.5)
    normalize_and_write("gun-sawed-off.wav", asym_drive(y, 1.95), -0.8)

    # --- gun-rifle-1 & gun-rifle-2 (AK-47: tight percussive mechanical knock + steel bolt bite) ---
    for idx, (f_hi, bolt_f, crack_tau) in enumerate([(182.0, 3150.0, 0.018), (170.0, 3420.0, 0.020)], start=1):
        rng = rng_for(f"gun-rifle-{idx}")
        dur = 0.19
        t = time_axis(dur)
        knock = pitch_sweep(t, f_hi, 52.0, 0.020, "sine") * exp_env(t, 0.034) * 1.15
        bolt = modal_ring(0.05, [(bolt_f, 0.55, 0.009), (bolt_f * 1.62, 0.32, 0.006), (1180, 0.35, 0.014)], rng=rng)
        crack = butter_filter(white_noise(len(t), rng), "band", (1500, 12500), 2) * exp_env(t, crack_tau) * 1.05
        tail = butter_filter(pink_noise(len(t), rng), "band", (300, 2200), 2) * exp_env(t, 0.045) * 0.35
        y = knock + crack + tail
        place(y, bolt, 0.003, 0.52)
        y = peaking_eq(y, 520, 1.3, -4.0)
        normalize_and_write(f"gun-rifle-{idx}.wav", asym_drive(y, 1.75), -1.0)

    # --- gun-smg (Thompson: brisk compact punchy submachine pop-chatter) ---
    rng = rng_for("gun-smg")
    dur = 0.15
    t = time_axis(dur)
    pop = pitch_sweep(t, 215.0, 62.0, 0.016, "sine") * exp_env(t, 0.026) * 1.0
    crack = butter_filter(white_noise(len(t), rng), "band", (1600, 11500), 2) * exp_env(t, 0.014) * 0.95
    bolt = modal_ring(0.035, [(2900, 0.4, 0.007), (4700, 0.25, 0.005)], rng=rng)
    y = pop + crack
    place(y, bolt, 0.012, 0.42)
    y = peaking_eq(y, 580, 1.3, -3.5)
    normalize_and_write("gun-smg.wav", asym_drive(y, 1.65), -1.1)

    # --- gun-sniper (Sniper Rifle: supersonic whip crack + heavy chamber boom + crisp bolt ping) ---
    rng = rng_for("gun-sniper")
    dur = 0.42
    t = time_axis(dur)
    whip = butter_filter(white_noise(len(t), rng), "band", (2200, 15000), 2) * exp_env(t, 0.024) * 1.45
    sub = pitch_sweep(t, 165.0, 32.0, 0.052, "sine") * exp_env(t, 0.11) * 1.3
    ring = modal_ring(0.24, [(1480, 0.25, 0.055), (3280, 0.22, 0.032), (5600, 0.14, 0.018)], rng=rng)
    echo = butter_filter(pink_noise(len(t), rng), "band", (350, 3200), 2) * exp_env(t, 0.13) * 0.48
    y = whip + sub + echo
    place(y, ring, 0.002, 0.5)
    y = peaking_eq(y, 480, 1.2, -4.5)
    normalize_and_write("gun-sniper.wav", asym_drive(y, 1.85), -0.8)

    # --- gun-crossbow (Crossbow: crisp wooden/steel latch + taut Karplus-Strong twang + arrow zip) ---
    rng = rng_for("gun-crossbow")
    dur = 0.30
    t = time_axis(dur)
    latch = modal_ring(0.04, [(2800, 0.55, 0.006), (1350, 0.45, 0.011), (620, 0.35, 0.015)], rng=rng)
    twang1 = karplus_strong(0.24, 188.0, damping=0.985, brightness=0.65, rng=rng) * exp_env(time_axis(0.24), 0.095)
    twang2 = pitch_sweep(t, 225.0, 148.0, 0.035, "tri") * exp_env(t, 0.065) * 0.55
    zip_f = 1600.0 + 3600.0 * np.exp(-t / 0.045)
    zip_air = svf_swept(white_noise(len(t), rng), zip_f, q=2.4, mode="bp") * exp_env(t, 0.055, 0.008) * 0.85
    y = twang2 + zip_air
    place(y, latch, 0.0, 0.75)
    place(y, twang1, 0.004, 0.85)
    normalize_and_write("gun-crossbow.wav", soft_clip(y, 1.4), -1.0)

    # --- gun-laser (Laser Rifle: RAZOR-CLEAN retro-analog downward plasma zap, ZERO fax buzz!) ---
    rng = rng_for("gun-laser")
    dur = 0.24
    t = time_axis(dur)
    zap_main = pitch_sweep(t, 2350.0, 260.0, 0.046, "sine") * exp_env(t, 0.072) * 0.95
    zap_harm = pitch_sweep(t, 4700.0, 520.0, 0.038, "tri") * exp_env(t, 0.048) * 0.42
    kick = pitch_sweep(t, 220.0, 68.0, 0.018, "sine") * exp_env(t, 0.028) * 0.55
    spark = butter_filter(white_noise(len(t), rng), "band", (3500, 12000), 2) * exp_env(t, 0.012) * 0.48
    y = zap_main + zap_harm + kick + spark
    normalize_and_write("gun-laser.wav", soft_clip(y, 1.45), -1.0)

    # --- gun-plasma-charge (Megahand / Charge Release: booming supercharged plasma cannon!) ---
    rng = rng_for("gun-plasma-charge")
    dur = 0.38
    t = time_axis(dur)
    sub = pitch_sweep(t, 160.0, 34.0, 0.065, "sine") * exp_env(t, 0.13) * 1.2
    plasma = pitch_sweep(t, 1850.0, 180.0, 0.085, "saw") * exp_env(t, 0.11) * 0.65
    plasma = svf_swept(plasma, 4200.0 * np.exp(-t / 0.10) + 420.0, q=1.8, mode="lp")
    shimmer = modal_ring(0.26, [(1174.66, 0.3, 0.08), (1760.0, 0.22, 0.06), (2349.32, 0.18, 0.05)], rng=rng)
    burst = butter_filter(white_noise(len(t), rng), "band", (1800, 11000), 2) * exp_env(t, 0.035) * 0.75
    y = sub + plasma + burst
    place(y, shimmer, 0.002, 0.55)
    normalize_and_write("gun-plasma-charge.wav", soft_clip(y, 1.65), -0.9)

    # --- gun-railgun (Railgun: electromagnetic crack + deep rail discharge + electric ring) ---
    rng = rng_for("gun-railgun")
    dur = 0.44
    t = time_axis(dur)
    sub = pitch_sweep(t, 190.0, 29.0, 0.072, "sine") * exp_env(t, 0.145) * 1.35
    crack = butter_filter(white_noise(len(t), rng), "band", (2000, 15000), 2) * exp_env(t, 0.032) * 1.3
    rail = pitch_sweep(t, 3600.0, 140.0, 0.065, "tri") * exp_env(t, 0.09) * 0.7
    ring = modal_ring(0.36, [(1180, 0.35, 0.11), (2620, 0.28, 0.08), (4410, 0.22, 0.06)], rng=rng)
    y = sub + crack + rail
    place(y, ring, 0.003, 0.65)
    normalize_and_write("gun-railgun.wav", asym_drive(y, 1.8), -0.8)

    # --- gun-rpg-launch (RPG Launcher: hollow steel tube THOOMP + pressurized rocket ignition rush) ---
    rng = rng_for("gun-rpg-launch")
    dur = 0.54
    t = time_axis(dur)
    thoomp = pitch_sweep(t, 148.0, 38.0, 0.055, "sine") * exp_env(t, 0.11) * 1.3
    tube = modal_ring(0.22, [(240, 0.45, 0.055), (490, 0.28, 0.038)], rng=rng)
    rush_f = 380.0 + 2600.0 * (1.0 - np.exp(-t / 0.09)) * np.exp(-t / 0.36)
    rush = svf_swept(pink_noise(len(t), rng), rush_f, q=1.4, mode="bp") * exp_env(t, 0.22, 0.015) * 1.35
    hiss = butter_filter(white_noise(len(t), rng), "high", 2200, 2) * exp_env(t, 0.18, 0.02) * 0.45
    y = thoomp + rush + hiss
    place(y, tube, 0.0, 0.6)
    normalize_and_write("gun-rpg-launch.wav", asym_drive(y, 1.75), -0.8)

    # --- gun-arcane (Hexagun / Scrambler / Shock: mystical rifle crack + sparkling FM bell chirp) ---
    rng = rng_for("gun-arcane")
    dur = 0.28
    t = time_axis(dur)
    pop = pitch_sweep(t, 340.0, 88.0, 0.025, "sine") * exp_env(t, 0.042) * 0.75
    chirp = pitch_sweep(t, 640.0, 1480.0, 0.025, "sine") * exp_env(t, 0.042) * 0.55
    bell = modal_ring(
        0.24,
        [(midi_hz(74), 0.42, 0.09), (midi_hz(81), 0.32, 0.075), (midi_hz(88), 0.24, 0.06)],
        rng=rng,
    )
    spark = butter_filter(white_noise(len(t), rng), "band", (2400, 12000), 2) * exp_env(t, 0.018) * 0.65
    y = pop + chirp + spark
    place(y, bell, 0.008, 0.75)
    normalize_and_write("gun-arcane.wav", soft_clip(y, 1.45), -1.0)

    # --- gun-flame-whoosh (Flamethrower / Demon Head ignition: crisp pilot-spark + pressurized gas FWOOSH, ZERO glass!) ---
    rng = rng_for("gun-flame-whoosh")
    dur = 0.34
    t = time_axis(dur)
    # Instant 0ms gas valve / flint spark click
    spark = modal_ring(0.04, [(3100, 0.45, 0.006), (5200, 0.25, 0.004)], 0.0002, rng)
    # Warm low flame bloom thump
    bloom = pitch_sweep(t, 138.0, 48.0, 0.055, "sine") * exp_env(t, 0.11, 0.004) * 0.85
    # Pressurized rushing flame ignition sweep (240 Hz -> 1450 Hz -> 420 Hz)
    flame_f = 260.0 + 1350.0 * np.sin(math.pi * np.clip(t / 0.28, 0.0, 1.0)) ** 0.85
    whoosh = svf_swept(pink_noise(len(t), rng), flame_f, q=1.15, mode="bp") * adsr(t, 0.012, 0.06, 0.75, 0.14, dur) * 1.45
    roar = butter_filter(pink_noise(len(t), rng), "band", (120, 720), 2) * adsr(t, 0.015, 0.05, 0.8, 0.14, dur) * 0.9
    hiss = butter_filter(white_noise(len(t), rng), "band", (1800, 5600), 2) * exp_env(t, 0.085, 0.008) * 0.32
    y = bloom + whoosh + roar + hiss
    place(y, spark, 0.0, 0.55)
    normalize_and_write("gun-flame-whoosh.wav", soft_clip(y, 1.4), -1.0)

    # --- gun-melee-swing (Blasphemy / Casey: swift blade/bat air slice) ---
    rng = rng_for("gun-melee-swing")
    dur = 0.20
    t = time_axis(dur)
    f_arr = 320.0 + 2100.0 * np.sin(math.pi * np.clip(t / 0.16, 0.0, 1.0)) ** 1.4
    whoosh = svf_swept(pink_noise(len(t), rng), f_arr, q=2.2, mode="bp") * np.sin(math.pi * np.clip(t / 0.18, 0.0, 1.0))
    edge = pitch_sweep(t, 920.0, 260.0, 0.055, "tri") * exp_env(t, 0.048, 0.012) * 0.28
    y = whoosh * 1.4 + edge
    normalize_and_write("gun-melee-swing.wav", soft_clip(y, 1.3), -1.2)

    # --- gun-melee-deflect (Blasphemy / Casey deflect: iconic ringing samurai steel / bat PING!) ---
    rng = rng_for("gun-melee-deflect")
    dur = 0.34
    t = time_axis(dur)
    hit = pitch_sweep(t, 520.0, 140.0, 0.014, "sine") * exp_env(t, 0.022) * 0.6
    ping = modal_ring(
        dur,
        [
            (1760.0, 0.75, 0.11),
            (2637.0, 0.65, 0.095),
            (3520.0, 0.45, 0.075),
            (4698.6, 0.30, 0.055),
            (6180.0, 0.18, 0.032),
        ],
        attack=0.0004,
        rng=rng,
    )
    spark = butter_filter(white_noise(len(t), rng), "band", (3000, 14000), 2) * exp_env(t, 0.012) * 0.55
    y = hit + ping + spark
    normalize_and_write("gun-melee-deflect.wav", soft_clip(y, 1.45), -0.9)

    # --- gun-throw (Empty-gun hurl: brisk spinning whistle-toss!) ---
    rng = rng_for("gun-throw")
    dur = 0.28
    t = time_axis(dur)
    spin = 0.55 + 0.45 * np.sin(2 * math.pi * 16.0 * t)
    f_arr = 450.0 + 1350.0 * np.exp(-t / 0.12)
    whoosh = svf_swept(pink_noise(len(t), rng), f_arr, q=2.5, mode="bp") * spin * exp_env(t, 0.11, 0.01)
    whistle = pitch_sweep(t, 680.0, 320.0, 0.11, "sine") * spin * exp_env(t, 0.095, 0.01) * 0.35
    y = whoosh * 1.2 + whistle
    normalize_and_write("gun-throw.wav", soft_clip(y, 1.3), -1.2)

    # --- gun-dry-fire (Crisp close-up steel firing-pin tick) ---
    rng = rng_for("gun-dry-fire")
    dur = 0.10
    pin = modal_ring(dur, [(4300, 0.7, 0.008), (2150, 0.55, 0.011), (6800, 0.35, 0.005), (960, 0.3, 0.014)], 0.0003, rng)
    click = butter_filter(white_noise(len(pin), rng), "band", (2200, 10000), 2) * exp_env(time_axis(dur), 0.005) * 0.7
    normalize_and_write("gun-dry-fire.wav", soft_clip(pin + click, 1.35), -1.5)

    # --- weapon-swap (Brisk leather holster brush + crisp metallic grip click) ---
    rng = rng_for("weapon-swap")
    dur = 0.15
    t = time_axis(dur)
    f_arr = 650.0 + 1400.0 * np.clip(t / 0.07, 0.0, 1.0)
    leather = svf_swept(pink_noise(len(t), rng), f_arr, q=1.5, mode="bp") * exp_env(t, 0.045, 0.008) * 0.65
    grip = modal_ring(0.06, [(2600, 0.55, 0.012), (4100, 0.35, 0.008), (1120, 0.35, 0.016)], 0.0004, rng)
    y = leather.copy()
    place(y, grip, 0.042, 0.85)
    normalize_and_write("weapon-swap.wav", soft_clip(y, 1.3), -1.5)

    # --- Continuous Beam Loops (3 seamless mono loops, 2.4s each) ---
    loop_dur = 2.4
    t = time_axis(loop_dur)
    n = len(t)

    # loop-beam-fire: roaring pressurized flamethrower jet
    rng = rng_for("loop-beam-fire")
    noise = pink_noise(n, rng)
    low_roar = butter_filter(noise, "band", (95, 580), 2) * (0.85 + 0.15 * np.sin(2 * math.pi * 5.0 * t))
    mid_jet = butter_filter(white_noise(n, rng), "band", (650, 3800), 2) * (0.85 + 0.15 * np.sin(2 * math.pi * 7.5 * t + 1.1))
    crackle = np.where(rng.random(n) > 0.996, rng.uniform(-1.0, 1.0, n), 0.0)
    crackle = butter_filter(crackle, "band", (1800, 9000), 2) * 2.2
    normalize_and_write("loop-beam-fire.wav", soft_clip(low_roar * 1.1 + mid_jet * 0.6 + crackle * 0.5, 1.4), -1.5, fade_out_ms=0)

    # loop-beam-energy: humming resonant Proton Backpack plasma beam
    rng = rng_for("loop-beam-energy")
    lfo = 1.0 + 0.04 * np.sin(2 * math.pi * 5.0 * t)
    hum = (
        0.55 * np.sin(2 * math.pi * 146.83 * t)
        + 0.35 * np.sin(2 * math.pi * 293.66 * t + 0.4 * np.sin(2 * math.pi * 10.0 * t))
        + 0.22 * np.sin(2 * math.pi * 587.33 * t)
    ) * lfo
    arc = butter_filter(white_noise(n, rng), "band", (1800, 7200), 2) * (0.28 + 0.16 * np.sin(2 * math.pi * 12.5 * t))
    normalize_and_write("loop-beam-energy.wav", soft_clip(hum + arc, 1.35), -1.5, fade_out_ms=0)

    # loop-beam-water: pressurized Mega Douser water stream
    rng = rng_for("loop-beam-water")
    stream = butter_filter(pink_noise(n, rng), "band", (380, 4600), 2) * (0.88 + 0.12 * np.sin(2 * math.pi * 6.25 * t))
    spray = butter_filter(white_noise(n, rng), "band", (2600, 9500), 2) * 0.42
    bubble_f = 550.0 + 350.0 * np.sin(2 * math.pi * 8.75 * t)
    bubbles = svf_swept(pink_noise(n, rng), bubble_f, q=3.5, mode="bp") * 0.32
    normalize_and_write("loop-beam-water.wav", soft_clip(stream + spray + bubbles, 1.25), -1.5, fade_out_ms=0)


# ---------------------------------------------------------------------------
# 2. PER-CLASS SIGNATURE RELOADS (6 SFX)
# ---------------------------------------------------------------------------


def synth_reloads() -> None:
    # --- reload-start (Mag eject latch + hollow metallic mag slide-out) ---
    rng = rng_for("reload-start")
    dur = 0.22
    y = np.zeros(int(dur * SR), dtype=np.float64)
    latch = modal_ring(0.04, [(3600, 0.65, 0.008), (1900, 0.45, 0.012)], 0.0003, rng)
    slide = svf_swept(white_noise(int(0.12 * SR), rng), np.linspace(2600, 1100, int(0.12 * SR)), q=2.5, mode="bp") * exp_env(time_axis(0.12), 0.045)
    hollow = modal_ring(0.10, [(780, 0.45, 0.025), (1460, 0.3, 0.020)], 0.001, rng)
    place(y, latch, 0.0, 0.9)
    place(y, slide, 0.032, 0.55)
    place(y, hollow, 0.055, 0.55)
    normalize_and_write("reload-start.wav", soft_clip(y, 1.35), -1.2)

    # --- reload-complete (Solid mag slap-in + crisp bolt CLACK + bright ready chime!) ---
    rng = rng_for("reload-complete")
    dur = 0.27
    y = np.zeros(int(dur * SR), dtype=np.float64)
    slap = pitch_sweep(time_axis(0.06), 240.0, 88.0, 0.016, "sine") * exp_env(time_axis(0.06), 0.022)
    rack1 = modal_ring(0.05, [(2400, 0.6, 0.011), (4200, 0.4, 0.008), (1050, 0.35, 0.016)], 0.0004, rng)
    rack2 = modal_ring(0.08, [(3100, 0.75, 0.016), (5200, 0.45, 0.011), (1480, 0.45, 0.022)], 0.0004, rng)
    chime = glock_note(0.16, midi_hz(81)) * 0.24  # subtle crisp A5 ready glint
    place(y, slap, 0.0, 0.85)
    place(y, rack1, 0.058, 0.72)
    place(y, rack2, 0.115, 1.0)
    place(y, chime, 0.118, 0.65)
    normalize_and_write("reload-complete.wav", soft_clip(y, 1.45), -1.0)

    # --- reload-revolver-spin (Sparkling 6-chamber cylinder ratchet spin + flick-shut CLINK!) ---
    rng = rng_for("reload-revolver-spin")
    dur = 0.34
    y = np.zeros(int(dur * SR), dtype=np.float64)
    # 5 crisp rapid ratchet clicks
    for i, ts in enumerate([0.0, 0.038, 0.072, 0.104, 0.138]):
        f_base = 3100.0 + i * 160.0
        tick = modal_ring(0.035, [(f_base, 0.6, 0.007), (f_base * 1.55, 0.38, 0.005), (1420, 0.25, 0.010)], 0.0003, rng)
        place(y, tick, ts, 0.62 + i * 0.04)
    # Iconic crisp cylinder flick-shut CLINK-LOCK
    shut = modal_ring(0.14, [(2350, 0.8, 0.028), (3820, 0.55, 0.020), (5700, 0.32, 0.012), (980, 0.5, 0.024)], 0.0004, rng)
    place(y, shut, 0.195, 1.1)
    normalize_and_write("reload-revolver-spin.wav", soft_clip(y, 1.45), -1.0)

    # --- reload-shotgun-pump (Unmistakable heavy 12-gauge KA-CHUNK!) ---
    rng = rng_for("reload-shotgun-pump")
    dur = 0.32
    y = np.zeros(int(dur * SR), dtype=np.float64)
    # Stroke 1: KA- (pull back)
    s1_thump = pitch_sweep(time_axis(0.07), 210.0, 82.0, 0.020, "sine") * exp_env(time_axis(0.07), 0.028)
    s1_metal = modal_ring(0.09, [(1750, 0.65, 0.016), (3450, 0.45, 0.011), (780, 0.5, 0.022)], 0.0004, rng)
    s1_slide = butter_filter(white_noise(int(0.08 * SR), rng), "band", (1400, 7000), 2) * exp_env(time_axis(0.08), 0.025)
    # Stroke 2: -CHUNK! (slam forward)
    s2_thump = pitch_sweep(time_axis(0.09), 260.0, 68.0, 0.024, "sine") * exp_env(time_axis(0.09), 0.036)
    s2_metal = modal_ring(0.12, [(2280, 0.85, 0.022), (4300, 0.55, 0.015), (960, 0.65, 0.028)], 0.0004, rng)
    s2_slide = butter_filter(white_noise(int(0.09 * SR), rng), "band", (1800, 9000), 2) * exp_env(time_axis(0.09), 0.028)
    place(y, s1_thump, 0.0, 0.8)
    place(y, s1_metal, 0.004, 0.85)
    place(y, s1_slide, 0.008, 0.55)
    place(y, s2_thump, 0.125, 1.05)
    place(y, s2_metal, 0.128, 1.1)
    place(y, s2_slide, 0.130, 0.65)
    normalize_and_write("reload-shotgun-pump.wav", asym_drive(y, 1.65), -0.9)

    # --- reload-energy-vent (Pressurized plasma coolant hiss + rising power-up chime) ---
    rng = rng_for("reload-energy-vent")
    dur = 0.30
    t = time_axis(dur)
    hiss = butter_filter(white_noise(len(t), rng), "band", (2200, 11000), 2) * exp_env(t, 0.075, 0.005) * 0.7
    down = pitch_sweep(t, 1200.0, 340.0, 0.055, "sine") * exp_env(t, 0.065) * 0.45
    up_t = time_axis(0.16)
    up = pitch_sweep(up_t, 440.0, 1320.0, 0.065, "sine") * exp_env(up_t, 0.095, 0.01) * 0.65
    ping = glock_note(0.12, 1760.0) * 0.4
    y = hiss + down
    place(y, up, 0.11, 0.9)
    place(y, ping, 0.19, 0.75)
    normalize_and_write("reload-energy-vent.wav", soft_clip(y, 1.35), -1.2)

    # --- reload-crossbow-winch (Mechanical ratchet tk-tk-tk + taut string latch) ---
    rng = rng_for("reload-crossbow-winch")
    dur = 0.28
    y = np.zeros(int(dur * SR), dtype=np.float64)
    for i, ts in enumerate([0.0, 0.052, 0.104]):
        tk = modal_ring(0.04, [(2100 + i * 240, 0.6, 0.009), (980 + i * 110, 0.45, 0.012)], 0.0004, rng)
        place(y, tk, ts, 0.78)
    latch = modal_ring(0.10, [(2950, 0.75, 0.018), (1540, 0.5, 0.022), (480, 0.4, 0.020)], 0.0004, rng)
    tw = karplus_strong(0.10, 260.0, damping=0.97, brightness=0.5, rng=rng) * exp_env(time_axis(0.10), 0.04)
    place(y, latch, 0.165, 1.0)
    place(y, tw, 0.168, 0.45)
    normalize_and_write("reload-crossbow-winch.wav", soft_clip(y, 1.4), -1.1)


# ---------------------------------------------------------------------------
# 3. COMBAT IMPACTS, EXPLOSIONS & CASINGS (8 SFX)
# ---------------------------------------------------------------------------


def synth_impacts() -> None:
    # --- enemy-hit-1 & enemy-hit-2 (COHESIVE MATCHED PAIR: bouncy punchy arcade thwack-pop!) ---
    for idx, (f0, f1, tap_f) in enumerate([(310.0, 96.0, 1850.0), (288.0, 88.0, 2020.0)], start=1):
        rng = rng_for(f"enemy-hit-{idx}")
        dur = 0.13
        t = time_axis(dur)
        thwack = pitch_sweep(t, f0, f1, 0.018, "sine") * exp_env(t, 0.028) * 1.15
        body = pitch_sweep(t, f0 * 1.8, f1 * 1.5, 0.012, "tri") * exp_env(t, 0.020) * 0.45
        brass_tap = modal_ring(0.05, [(tap_f, 0.42, 0.009), (tap_f * 1.58, 0.25, 0.006)], 0.0003, rng)
        slap = butter_filter(white_noise(len(t), rng), "band", (1100, 6200), 2) * exp_env(t, 0.012) * 0.65
        y = thwack + body + slap
        place(y, brass_tap, 0.001, 0.55)
        normalize_and_write(f"enemy-hit-{idx}.wav", soft_clip(y, 1.55), -1.0)

    # --- enemy-death-1 & enemy-death-2 (Juicy cartoon cork-pop + splat + tiny brass clatter) ---
    for idx, (pop_hi, shell_f) in enumerate([(440.0, 3400.0), (395.0, 3850.0)], start=1):
        rng = rng_for(f"enemy-death-{idx}")
        dur = 0.32
        t = time_axis(dur)
        # Rising-then-dropping cartoon cork pop
        f_pop = 140.0 + (pop_hi - 140.0) * np.exp(-((t - 0.018) / 0.016) ** 2) - 65.0 * np.clip(t / 0.06, 0.0, 1.0)
        pop = np.sin(2 * math.pi * np.cumsum(np.maximum(55.0, f_pop)) / SR) * exp_env(t, 0.042) * 1.15
        splat_f = 900.0 + 1600.0 * np.exp(-t / 0.035)
        splat = svf_swept(pink_noise(len(t), rng), splat_f, q=2.0, mode="bp") * exp_env(t, 0.055, 0.006) * 0.85
        y = pop + splat
        # Two tiny tumbling brass shell tinkles
        for j, ts in enumerate([0.075, 0.145]):
            clink = modal_ring(0.08, [(shell_f + j * 420, 0.35, 0.018), (shell_f * 1.62, 0.22, 0.012)], 0.0004, rng)
            place(y, clink, ts, 0.45 - j * 0.12)
        normalize_and_write(f"enemy-death-{idx}.wav", soft_clip(y, 1.55), -1.0)

    # --- bullet-ricochet-1 & bullet-ricochet-2 (Clean high metallic tink/zing, ZERO sandpaper!) ---
    for idx, (f0, f1) in enumerate([(3100.0, 1950.0), (2650.0, 1680.0)], start=1):
        rng = rng_for(f"bullet-ricochet-{idx}")
        dur = 0.14
        t = time_axis(dur)
        zing = pitch_sweep(t, f0, f1, 0.045, "sine") * exp_env(t, 0.048) * 0.85
        harm = pitch_sweep(t, f0 * 1.52, f1 * 1.52, 0.035, "sine") * exp_env(t, 0.032) * 0.35
        chip = modal_ring(0.04, [(4600, 0.4, 0.007), (1850, 0.3, 0.010)], 0.0003, rng)
        y = zing + harm
        place(y, chip, 0.0, 0.45)
        normalize_and_write(f"bullet-ricochet-{idx}.wav", soft_clip(y, 1.3), -1.5)

    # --- casing-bounce (Delicate tiny high hollow brass shell tinkle) ---
    rng = rng_for("casing-bounce")
    dur = 0.095
    y = modal_ring(dur, [(3950, 0.65, 0.018), (6180, 0.45, 0.012), (2680, 0.30, 0.022)], 0.0003, rng)
    t2 = modal_ring(0.045, [(4180, 0.35, 0.012), (6450, 0.22, 0.008)], 0.0003, rng)
    place(y, t2, 0.042, 0.55)
    normalize_and_write("casing-bounce.wav", y, -2.0)

    # --- explosion (HYBRID REMASH: 0ms DSP detonation crack + 42 Hz sub-boom over preserved TangoFlux rubble bed!) ---
    rng = rng_for("explosion")
    dur = 0.98
    t = time_axis(dur)
    sub = pitch_sweep(t, 128.0, 28.0, 0.085, "sine") * exp_env(t, 0.24) * 1.35
    crack = butter_filter(white_noise(len(t), rng), "band", (900, 14000), 2) * exp_env(t, 0.042) * 1.25
    roar = butter_filter(pink_noise(len(t), rng), "band", (80, 1200), 2) * exp_env(t, 0.30, 0.005) * 0.9
    y = sub + crack + roar
    bed = ensure_bed_backup("explosion")
    if bed is not None and len(bed) > int(0.4 * SR):
        # Find peak onset in TangoFlux bed and align cleanly right behind the 0ms DSP transient
        env_bed = np.abs(bed)
        peak_idx = int(np.argmax(env_bed[: min(len(bed), int(0.8 * SR))]))
        start_idx = max(0, peak_idx - int(0.015 * SR))
        seg = bed[start_idx : start_idx + len(t)]
        seg = butter_filter(seg, "high", 45, 2)
        seg = seg / (np.max(np.abs(seg)) + 1e-9)
        place(y, seg * exp_env(time_axis(len(seg) / SR), 0.45), 0.012, 0.72)
    normalize_and_write("explosion.wav", asym_drive(y, 1.85), -0.8)


# ---------------------------------------------------------------------------
# 4. PLAYER PHYSICALITY, COVER & ICONIC DEFENSE (13 SFX)
# ---------------------------------------------------------------------------


def synth_player_physicality() -> None:
    # --- dodge-roll (Smooth airy heavy-coat cloth tumble swoosh — ZERO harsh spray-bottle static!) ---
    rng = rng_for("dodge-roll")
    dur = 0.24
    t = time_axis(dur)
    f_arr = 280.0 + 1120.0 * np.sin(math.pi * np.clip(t / 0.21, 0.0, 1.0)) ** 1.25
    cloth = svf_swept(pink_noise(len(t), rng), f_arr, q=1.6, mode="bp")
    env = np.sin(math.pi * np.clip(t / 0.23, 0.0, 1.0)) ** 0.85
    air = butter_filter(pink_noise(len(t), rng), "band", (200, 1800), 2) * env * 0.45
    y = cloth * env * 1.15 + air
    normalize_and_write("dodge-roll.wav", soft_clip(y, 1.25), -1.5)

    # --- dodge-land (Clean grounded leather boot heel thud on stone) ---
    rng = rng_for("dodge-land")
    dur = 0.15
    t = time_axis(dur)
    thud = pitch_sweep(t, 128.0, 46.0, 0.022, "sine") * exp_env(t, 0.036) * 1.05
    tap = butter_filter(pink_noise(len(t), rng), "band", (280, 2400), 2) * exp_env(t, 0.018) * 0.55
    y = thud + tap
    normalize_and_write("dodge-land.wav", soft_clip(y, 1.35), -1.5)

    # --- footstep-1 & footstep-2 (Subtle crisp stone flagstone tap — NEVER loud scuff!) ---
    for idx, (f0, bp_hi) in enumerate([(165.0, 2200.0), (148.0, 1950.0)], start=1):
        rng = rng_for(f"footstep-{idx}")
        dur = 0.085
        t = time_axis(dur)
        heel = pitch_sweep(t, f0, 62.0, 0.012, "sine") * exp_env(t, 0.020) * 0.9
        stone = butter_filter(pink_noise(len(t), rng), "band", (360, bp_hi), 2) * exp_env(t, 0.012) * 0.55
        normalize_and_write(f"footstep-{idx}.wav", soft_clip(heel + stone, 1.2), -2.0)

    # --- footstep-wood (Soft warm hollow oak plank tap) ---
    rng = rng_for("footstep-wood")
    dur = 0.095
    t = time_axis(dur)
    hollow = modal_ring(dur, [(220, 0.7, 0.022), (460, 0.4, 0.016), (820, 0.2, 0.010)], 0.0005, rng)
    tap = butter_filter(pink_noise(len(t), rng), "band", (220, 1600), 2) * exp_env(t, 0.014) * 0.45
    normalize_and_write("footstep-wood.wav", soft_clip(hollow + tap, 1.25), -2.0)

    # --- table-flip (Chunky resonant hollow oak tavern tabletop slam + air snap + stone scrape) ---
    rng = rng_for("table-flip")
    dur = 0.36
    t = time_axis(dur)
    whoosh = svf_swept(pink_noise(len(t), rng), 320.0 + 900.0 * np.exp(-t / 0.04), q=1.5, mode="bp") * exp_env(t, 0.045) * 0.45
    slam = pitch_sweep(time_axis(0.28), 165.0, 44.0, 0.038, "sine") * exp_env(time_axis(0.28), 0.082) * 1.25
    wood = modal_ring(0.28, [(178, 0.75, 0.065), (345, 0.52, 0.045), (690, 0.35, 0.028), (1240, 0.25, 0.018)], 0.0005, rng)
    slap = butter_filter(white_noise(int(0.18 * SR), rng), "band", (750, 6800), 2) * exp_env(time_axis(0.18), 0.022) * 0.9
    y = whoosh.copy()
    place(y, slam + wood, 0.032, 1.0)
    place(y, slap, 0.032, 1.0)
    normalize_and_write("table-flip.wav", asym_drive(y, 1.65), -0.9)

    # --- table-slide (Fast polished wood skid whoosh) ---
    rng = rng_for("table-slide")
    dur = 0.25
    t = time_axis(dur)
    f_arr = 520.0 + 1450.0 * np.sin(math.pi * np.clip(t / 0.22, 0.0, 1.0))
    skid = svf_swept(pink_noise(len(t), rng), f_arr, q=2.6, mode="bp") * exp_env(t, 0.11, 0.012)
    wood_rub = modal_ring(0.18, [(420, 0.32, 0.05), (860, 0.22, 0.04)], 0.008, rng)
    y = skid * 1.15
    place(y, wood_rub, 0.01, 0.45)
    normalize_and_write("table-slide.wav", soft_clip(y, 1.3), -1.4)

    # --- table-break (Explosive dry oak plank splinter burst!) ---
    rng = rng_for("table-break")
    dur = 0.44
    y = np.zeros(int(dur * SR), dtype=np.float64)
    # Staggered sharp snapping wood cracks
    for ts, f_wood, g in [(0.0, 290, 1.0), (0.024, 480, 0.85), (0.056, 360, 0.72), (0.105, 620, 0.48), (0.165, 510, 0.32)]:
        cr = butter_filter(white_noise(int(0.08 * SR), rng), "band", (850, 9500), 2) * exp_env(time_axis(0.08), 0.014)
        wd = modal_ring(0.12, [(f_wood, 0.7, 0.024), (f_wood * 2.15, 0.45, 0.015), (f_wood * 3.7, 0.3, 0.010)], 0.0004, rng)
        place(y, cr * 0.9, ts, g)
        place(y, wd * 0.75, ts, g)
    thud = pitch_sweep(time_axis(0.18), 140.0, 42.0, 0.032, "sine") * exp_env(time_axis(0.18), 0.06) * 0.9
    place(y, thud, 0.0, 1.0)
    normalize_and_write("table-break.wav", asym_drive(y, 1.7), -0.9)

    # --- blank-blast (ICONIC HERO CUE: colossal sub-bass drop 115->28 Hz + sparkling crystalline shockwave shimmer!) ---
    rng = rng_for("blank-blast")
    dur = 0.94
    t = time_axis(dur)
    # 0ms colossal sub-drop
    sub = pitch_sweep(t, 118.0, 27.0, 0.145, "sine") * exp_env(t, 0.36) * 1.45
    sub2 = pitch_sweep(t, 236.0, 54.0, 0.095, "tri") * exp_env(t, 0.18) * 0.42
    # Rushing concussive air pressure wave
    air_f = 2800.0 * np.exp(-t / 0.18) + 220.0
    air = svf_swept(pink_noise(len(t), rng), air_f, q=1.35, mode="bp") * exp_env(t, 0.24, 0.002) * 0.95
    # Radiant crystalline D-major bell-chord shimmer (D5, A5, D6, F#6, A6)
    shimmer = np.zeros_like(t)
    for idx_n, (note, delay, amp) in enumerate([(74, 0.004, 0.45), (81, 0.014, 0.42), (86, 0.024, 0.38), (90, 0.036, 0.32), (93, 0.050, 0.24)]):
        g = glock_note(0.82, midi_hz(note))
        place(shimmer, g, delay, amp)
    # Pure high sparkle sweep
    sparkle = butter_filter(white_noise(len(t), rng), "band", (4500, 14000), 2) * exp_env(t, 0.16, 0.015) * 0.28
    y = sub + sub2 + air + shimmer * 0.95 + sparkle
    normalize_and_write("blank-blast.wav", soft_clip(y, 1.5), -0.8)

    # --- player-hurt (Sharp visceral damage crunch + deep sub-thump + brief low hurt-grunt formant) ---
    rng = rng_for("player-hurt")
    dur = 0.30
    t = time_axis(dur)
    sub = pitch_sweep(t, 145.0, 40.0, 0.036, "sine") * exp_env(t, 0.082) * 1.25
    crunch = butter_filter(white_noise(len(t), rng), "band", (900, 8200), 2) * exp_env(t, 0.028) * 0.95
    f0 = 175.0 * np.exp(-t / 0.16) + 88.0
    grunt = formant_voice(dur, f0, [(580, 4.5, 0.7), (1120, 5.0, 0.55), (2400, 6.0, 0.25)], breath=0.14, grit=0.55, rng=rng)
    grunt *= exp_env(t, 0.09, 0.006)
    y = sub + crunch + grunt * 0.65
    normalize_and_write("player-hurt.wav", asym_drive(y, 1.75), -0.9)

    # --- armor-break (Bright tempered steel/crystal plate shatter + mini-Blank shockwave!) ---
    rng = rng_for("armor-break")
    dur = 0.54
    t = time_axis(dur)
    # Mini-Blank sub-pulse (matches EtG armor-blank mechanic!)
    sub = pitch_sweep(t, 108.0, 32.0, 0.095, "sine") * exp_env(t, 0.20) * 1.1
    # Ringing metallic steel-plate shatter
    clang = modal_ring(
        dur,
        [(1320, 0.7, 0.11), (2180, 0.65, 0.095), (3410, 0.55, 0.08), (4890, 0.42, 0.06), (6900, 0.3, 0.045)],
        0.0003,
        rng,
    )
    y = sub + clang
    # Bright scattering armor shards
    for i, ts in enumerate([0.022, 0.055, 0.092, 0.138, 0.195]):
        sh = modal_ring(0.12, [(3200 + i * 540, 0.45, 0.025), (5400 + i * 380, 0.3, 0.018)], 0.0003, rng)
        place(y, sh, ts, 0.48 - i * 0.06)
    normalize_and_write("armor-break.wav", soft_clip(y, 1.55), -0.8)

    # --- pit-fall (Comedic descending whistle/whoosh) ---
    rng = rng_for("pit-fall")
    dur = 0.44
    t = time_axis(dur)
    whistle = pitch_sweep(t, 980.0, 175.0, 0.18, "sine") * exp_env(t, 0.22, 0.012) * 0.78
    air = svf_swept(pink_noise(len(t), rng), 1800.0 * np.exp(-t / 0.16) + 220.0, q=1.8, mode="bp") * exp_env(t, 0.20, 0.015) * 0.7
    thud = pitch_sweep(time_axis(0.10), 110.0, 38.0, 0.03, "sine") * exp_env(time_axis(0.10), 0.04) * 0.55
    y = whistle + air
    place(y, thud, 0.33, 0.85)
    normalize_and_write("pit-fall.wav", soft_clip(y, 1.3), -1.2)

    # --- burn-extinguish (Crisp steam hiss PSSSSHT!) ---
    rng = rng_for("burn-extinguish")
    dur = 0.32
    t = time_axis(dur)
    steam_f = 4200.0 * np.exp(-t / 0.14) + 1400.0
    steam = svf_swept(white_noise(len(t), rng), steam_f, q=1.2, mode="bp") * exp_env(t, 0.11, 0.006)
    high = butter_filter(white_noise(len(t), rng), "high", 3800, 2) * exp_env(t, 0.09, 0.005) * 0.55
    normalize_and_write("burn-extinguish.wav", soft_clip(steam + high, 1.3), -1.3)


# ---------------------------------------------------------------------------
# 5. DEDICATED ACTIVE ITEM SFX (11 SFX — ZERO reuse hacks!)
# ---------------------------------------------------------------------------


def synth_active_items() -> None:
    # --- active-molotov-shatter (Crisp glass bottle shatter + fiery flame ignition FWOOSH!) ---
    rng = rng_for("active-molotov-shatter")
    dur = 0.42
    t = time_axis(dur)
    y = np.zeros_like(t)
    # Crisp bright glass shatter bursts
    for ts, base_f, g in [(0.0, 3800, 1.0), (0.014, 5200, 0.85), (0.035, 4400, 0.65), (0.068, 6100, 0.45), (0.105, 4900, 0.32)]:
        glass = modal_ring(0.09, [(base_f, 0.6, 0.018), (base_f * 1.37, 0.45, 0.014), (base_f * 1.89, 0.3, 0.010)], 0.0003, rng)
        place(y, glass, ts, g)
    # Fiery ignition FWOOSH
    f_arr = 320.0 + 1850.0 * np.sin(math.pi * np.clip(t / 0.34, 0.0, 1.0)) ** 0.9
    fwoosh = svf_swept(pink_noise(len(t), rng), f_arr, q=1.3, mode="bp") * exp_env(t, 0.16, 0.018) * 1.15
    sub = pitch_sweep(t, 125.0, 42.0, 0.055, "sine") * exp_env(t, 0.09, 0.01) * 0.7
    y += fwoosh + sub
    normalize_and_write("active-molotov-shatter.wav", soft_clip(y, 1.5), -0.9)

    # --- active-lockpick-rattle (Metallic lock-tumbler clicks + triumphant padlock pop!) ---
    rng = rng_for("active-lockpick-rattle")
    dur = 0.34
    y = np.zeros(int(dur * SR), dtype=np.float64)
    for i, ts in enumerate([0.0, 0.048, 0.095, 0.145]):
        tk = modal_ring(0.04, [(3100 + i * 320, 0.55, 0.009), (4900 + i * 240, 0.35, 0.007)], 0.0003, rng)
        place(y, tk, ts, 0.72)
    pop = modal_ring(0.14, [(1950, 0.75, 0.028), (3450, 0.55, 0.022), (820, 0.5, 0.022)], 0.0004, rng)
    chime = glock_note(0.16, midi_hz(86)) * 0.45  # bright D6 success glint
    place(y, pop, 0.19, 1.0)
    place(y, chime, 0.195, 0.7)
    normalize_and_write("active-lockpick-rattle.wav", soft_clip(y, 1.35), -1.1)

    # --- active-lockpick-jam (Sour snapped-pick metallic clunk + jammed double-buzz) ---
    rng = rng_for("active-lockpick-jam")
    dur = 0.28
    t = time_axis(dur)
    snap = modal_ring(0.06, [(3900, 0.65, 0.010), (1450, 0.5, 0.016)], 0.0003, rng)
    buzz = (pitch_sweep(t, 165.0, 118.0, 0.10, "square") * 0.5 + pitch_sweep(t, 152.0, 108.0, 0.10, "saw") * 0.4)
    buzz = butter_filter(buzz, "low", 950, 2) * exp_env(t, 0.10, 0.005)
    y = buzz.copy()
    place(y, snap, 0.0, 0.9)
    normalize_and_write("active-lockpick-jam.wav", soft_clip(y, 1.5), -1.1)

    # --- active-lead-skin (Heavy ringing steel anvil clang + metallic invulnerability sheen!) ---
    rng = rng_for("active-lead-skin")
    dur = 0.48
    t = time_axis(dur)
    anvil = modal_ring(
        dur,
        [
            (740.0, 0.75, 0.18),
            (1480.0, 0.68, 0.15),
            (2380.0, 0.55, 0.13),
            (3720.0, 0.42, 0.10),
            (5450.0, 0.25, 0.07),
        ],
        0.0004,
        rng,
    )
    sub = pitch_sweep(t, 160.0, 52.0, 0.04, "sine") * exp_env(t, 0.07) * 0.8
    normalize_and_write("active-lead-skin.wav", soft_clip(anvil + sub, 1.55), -0.9)

    # --- active-lead-reflect (Crisp high steel bullet deflect ping!) ---
    rng = rng_for("active-lead-reflect")
    dur = 0.22
    t = time_axis(dur)
    ping = modal_ring(dur, [(2217.5, 0.75, 0.07), (3520.0, 0.55, 0.055), (5274.0, 0.35, 0.035)], 0.0003, rng)
    zing = pitch_sweep(t, 2800.0, 4200.0, 0.035, "sine") * exp_env(t, 0.04) * 0.45
    normalize_and_write("active-lead-reflect.wav", soft_clip(ping + zing, 1.35), -1.1)

    # --- active-supply-drop (Radio chirp + falling whistle + heavy steel crate thud!) ---
    rng = rng_for("active-supply-drop")
    dur = 0.48
    y = np.zeros(int(dur * SR), dtype=np.float64)
    # Brief radio chirp
    chirp = pitch_sweep(time_axis(0.06), 1400.0, 1950.0, 0.025, "sine") * exp_env(time_axis(0.06), 0.028)
    # Falling air whistle
    fall = pitch_sweep(time_axis(0.18), 1150.0, 360.0, 0.11, "sine") * exp_env(time_axis(0.18), 0.11, 0.01) * 0.55
    # Heavy steel crate thud + latch pop
    thud = pitch_sweep(time_axis(0.22), 140.0, 36.0, 0.045, "sine") * exp_env(time_axis(0.22), 0.085) * 1.25
    crate = modal_ring(0.20, [(420, 0.55, 0.035), (1240, 0.45, 0.028), (2650, 0.35, 0.018)], 0.0004, rng)
    place(y, chirp, 0.0, 0.55)
    place(y, fall, 0.045, 0.75)
    place(y, thud, 0.205, 1.0)
    place(y, crate, 0.205, 1.0)
    normalize_and_write("active-supply-drop.wav", asym_drive(y, 1.6), -0.9)

    # --- active-bomb-fuse (Heavy round iron bomb clunk + sizzling fuse spark!) ---
    rng = rng_for("active-bomb-fuse")
    dur = 0.30
    t = time_axis(dur)
    clunk = pitch_sweep(t, 165.0, 52.0, 0.028, "sine") * exp_env(t, 0.055) * 1.0
    iron = modal_ring(dur, [(560, 0.5, 0.025), (1180, 0.35, 0.018)], 0.0004, rng)
    sizzle = butter_filter(white_noise(len(t), rng), "band", (3600, 13000), 2) * (0.65 + 0.35 * np.sin(2 * math.pi * 42 * t)) * exp_env(t, 0.16, 0.02) * 0.6
    y = clunk + iron + sizzle
    normalize_and_write("active-bomb-fuse.wav", soft_clip(y, 1.4), -1.1)

    # --- active-medkit (Snappy clasp + warm restorative ascending 3-note chime D5-F#5-A5) ---
    rng = rng_for("active-medkit")
    dur = 0.40
    y = np.zeros(int(dur * SR), dtype=np.float64)
    clasp = modal_ring(0.04, [(2800, 0.5, 0.008), (1350, 0.4, 0.012)], 0.0003, rng)
    place(y, clasp, 0.0, 0.65)
    for note, ts, g in [(74, 0.025, 0.85), (78, 0.10, 0.9), (81, 0.175, 1.0)]:
        place(y, glock_note(0.24, midi_hz(note)), ts, g)
    normalize_and_write("active-medkit.wav", soft_clip(y, 1.25), -1.1)

    # --- active-ice-cube (Sparkling crystalline frost freeze chime + ice crackle) ---
    rng = rng_for("active-ice-cube")
    dur = 0.40
    y = np.zeros(int(dur * SR), dtype=np.float64)
    for note, ts, g in [(86, 0.0, 0.7), (90, 0.032, 0.75), (93, 0.068, 0.85), (98, 0.11, 0.9)]:
        place(y, glock_note(0.28, midi_hz(note)), ts, g)
    crackle = butter_filter(white_noise(int(dur * SR), rng), "band", (4500, 14500), 2) * exp_env(time_axis(dur), 0.12, 0.005) * 0.5
    y += crackle
    normalize_and_write("active-ice-cube.wav", soft_clip(y, 1.3), -1.1)

    # --- active-double-vision (Bubbly bottle gulp pop + dizzy shimmering dual-chord) ---
    rng = rng_for("active-double-vision")
    dur = 0.42
    y = np.zeros(int(dur * SR), dtype=np.float64)
    # Two bubbly gulps
    for ts, f0, f1 in [(0.0, 260.0, 620.0), (0.095, 310.0, 740.0)]:
        gt = time_axis(0.085)
        gulp = pitch_sweep(gt, f0, f1, 0.025, "sine") * exp_env(gt, 0.035, 0.005)
        place(y, gulp, ts, 0.85)
    # Shimmering vibrato twin-tone
    st = time_axis(0.24)
    vib = 1.0 + 0.03 * np.sin(2 * math.pi * 12.0 * st)
    sh1 = np.sin(2 * math.pi * np.cumsum(midi_hz(74) * vib) / SR)
    sh2 = np.sin(2 * math.pi * np.cumsum(midi_hz(78) * (2.0 - vib)) / SR)
    place(y, (sh1 + sh2) * 0.5 * exp_env(st, 0.12, 0.015), 0.16, 0.8)
    normalize_and_write("active-double-vision.wav", soft_clip(y, 1.3), -1.1)

    # --- active-chaff (Sharp tactical flashbang pop + airy chaff metallic shimmer) ---
    rng = rng_for("active-chaff")
    dur = 0.36
    t = time_axis(dur)
    pop = pitch_sweep(t, 280.0, 62.0, 0.022, "sine") * exp_env(t, 0.045) * 1.15
    crack = butter_filter(white_noise(len(t), rng), "band", (1600, 14000), 2) * exp_env(t, 0.022) * 1.1
    chaff = butter_filter(white_noise(len(t), rng), "band", (4200, 13000), 2) * exp_env(t, 0.14, 0.01) * 0.45
    ring = modal_ring(dur, [(3950, 0.35, 0.09), (5820, 0.25, 0.07)], 0.002, rng)
    normalize_and_write("active-chaff.wav", soft_clip(pop + crack + chaff + ring, 1.5), -1.0)


# ---------------------------------------------------------------------------
# 6. ENEMY & BOSS VOCALS / TELLS (17 SFX)
# ---------------------------------------------------------------------------


def synth_enemy_and_boss() -> None:
    # --- enm-gun-fire (Distinct compact lower/hollower arcade bullet-kin pop!) ---
    rng = rng_for("enm-gun-fire")
    dur = 0.16
    t = time_axis(dur)
    pop = pitch_sweep(t, 240.0, 74.0, 0.022, "tri") * exp_env(t, 0.036) * 1.0
    thwip = butter_filter(pink_noise(len(t), rng), "band", (450, 3400), 2) * exp_env(t, 0.022) * 0.65
    hollow = modal_ring(dur, [(520, 0.35, 0.016), (1120, 0.22, 0.011)], 0.0005, rng)
    normalize_and_write("enm-gun-fire.wav", soft_clip(pop + thwip + hollow, 1.45), -1.2)

    # --- enm-kin-chirp (Playful high-pitched comic Bullet Kin chirp/grunt!) ---
    rng = rng_for("enm-kin-chirp")
    dur = 0.19
    t = time_axis(dur)
    f0 = 320.0 + 190.0 * np.sin(math.pi * np.clip(t / 0.16, 0.0, 1.0)) - 90.0 * (t / dur)
    vox = formant_voice(dur, f0, [(880, 5.0, 0.9), (1850, 5.5, 0.65), (2950, 6.0, 0.3)], breath=0.06, grit=0.25, rng=rng)
    vox *= adsr(t, 0.010, 0.04, 0.75, 0.05, dur)
    normalize_and_write("enm-kin-chirp.wav", soft_clip(vox, 1.4), -1.2)

    # --- enm-shotgun-groan (Deeper gruff brassy Shotgun Kin / Gun Nut grunt) ---
    rng = rng_for("enm-shotgun-groan")
    dur = 0.26
    t = time_axis(dur)
    f0 = 135.0 + 38.0 * np.exp(-((t - 0.06) / 0.05) ** 2) - 35.0 * (t / dur)
    vox = formant_voice(dur, f0, [(440, 4.5, 0.95), (960, 5.0, 0.65), (2100, 6.0, 0.25)], breath=0.10, grit=0.6, rng=rng)
    vox *= adsr(t, 0.016, 0.05, 0.75, 0.07, dur)
    normalize_and_write("enm-shotgun-groan.wav", soft_clip(vox, 1.55), -1.1)

    # --- enm-blob-squelch (Wet bubbly gelatinous Blobulon pop/squelch) ---
    rng = rng_for("enm-blob-squelch")
    dur = 0.28
    t = time_axis(dur)
    f_bub = 240.0 + 580.0 * np.sin(2 * math.pi * 11.0 * t) ** 2 * np.exp(-t / 0.14)
    sq = svf_swept(pink_noise(len(t), rng), f_bub, q=4.2, mode="bp") * exp_env(t, 0.095, 0.008) * 1.3
    bloop = pitch_sweep(t, 180.0, 460.0, 0.032, "sine") * exp_env(t, 0.048) * 0.6
    bloop2 = pitch_sweep(time_axis(0.12), 260.0, 610.0, 0.025, "sine") * exp_env(time_axis(0.12), 0.04) * 0.45
    y = sq + bloop
    place(y, bloop2, 0.075, 0.85)
    normalize_and_write("enm-blob-squelch.wav", soft_clip(y, 1.35), -1.2)

    # --- enm-book-pages (Rapid fluttering arcane parchment pages + tiny mystical chime) ---
    rng = rng_for("enm-book-pages")
    dur = 0.28
    y = np.zeros(int(dur * SR), dtype=np.float64)
    for i, ts in enumerate([0.0, 0.048, 0.096, 0.148]):
        pt = time_axis(0.07)
        pg = svf_swept(pink_noise(len(pt), rng), np.linspace(1400, 3600, len(pt)), q=1.8, mode="bp") * exp_env(pt, 0.024, 0.004)
        place(y, pg, ts, 0.85 - i * 0.1)
    chime = glock_note(0.16, midi_hz(86)) * 0.35
    place(y, chime, 0.08, 0.65)
    normalize_and_write("enm-book-pages.wav", soft_clip(y, 1.3), -1.3)

    # --- enm-bat-squeak (Quick high chirpy Bullet Bat squeak) ---
    rng = rng_for("enm-bat-squeak")
    dur = 0.14
    t = time_axis(dur)
    f_sq = 2400.0 + 1350.0 * np.sin(math.pi * np.clip(t / 0.11, 0.0, 1.0))
    sq = np.sin(2 * math.pi * np.cumsum(f_sq) / SR) * exp_env(t, 0.045, 0.005)
    sq2 = np.sin(4 * math.pi * np.cumsum(f_sq) / SR) * exp_env(t, 0.032, 0.005) * 0.35
    normalize_and_write("enm-bat-squeak.wav", soft_clip(sq + sq2, 1.3), -1.4)

    # --- enm-sniper-lock (Crisp optical/metallic laser-sight lock-on glint chime!) ---
    rng = rng_for("enm-sniper-lock")
    dur = 0.18
    t = time_axis(dur)
    glint = pitch_sweep(t, 1680.0, 2637.0, 0.035, "sine") * exp_env(t, 0.055) * 0.7
    bell = modal_ring(dur, [(2637.0, 0.65, 0.055), (3951.0, 0.4, 0.040)], 0.001, rng)
    normalize_and_write("enm-sniper-lock.wav", soft_clip(glint + bell, 1.3), -1.2)

    # --- enm-mimic-roar (Startling wooden chest chomp + menacing metallic mimic snarl!) ---
    rng = rng_for("enm-mimic-roar")
    dur = 0.44
    t = time_axis(dur)
    chomp = modal_ring(0.08, [(320, 0.8, 0.022), (890, 0.55, 0.015), (2100, 0.45, 0.010)], 0.0004, rng)
    f0 = 165.0 + 95.0 * np.exp(-t / 0.08) - 45.0 * (t / dur) + 18.0 * np.sin(2 * math.pi * 28 * t)
    snarl = formant_voice(dur, f0, [(620, 4.5, 0.9), (1420, 5.0, 0.75), (2650, 5.5, 0.4)], breath=0.22, grit=0.85, rng=rng)
    snarl *= adsr(t, 0.018, 0.08, 0.78, 0.12, dur)
    y = snarl.copy()
    place(y, chomp, 0.0, 0.95)
    normalize_and_write("enm-mimic-roar.wav", asym_drive(y, 1.75), -0.9)

    # --- boss-king-laugh (Warm echoing royal belly-laugh "HO-HO-HO!" — smooth low-mid formants, zero saw buzz) ---
    rng = rng_for("boss-king-laugh")
    dur = 0.74
    y = np.zeros(int(dur * SR), dtype=np.float64)
    for i, (ts, base_f, syl_dur) in enumerate([(0.0, 142.0, 0.16), (0.185, 128.0, 0.165), (0.375, 112.0, 0.27)]):
        st = time_axis(syl_dur)
        f0 = base_f * (1.0 + 0.13 * np.exp(-st / 0.032) - 0.16 * (st / syl_dur) ** 1.15)
        ha = warm_formant_voice(
            f0,
            [(410, 3.2, 1.05), (790, 3.8, 0.58), (1320, 4.5, 0.16)],
            rolloff=1.8,
            max_harmonics=8,
            breath=0.16,
            breath_band=(450.0, 1500.0),
            rng=rng,
        )
        # Soft breathy "h" aspiration puff at syllable onset
        h_puff = butter_filter(pink_noise(len(st), rng), "band", (500, 1650), 2) * exp_env(st, 0.022, 0.003) * 0.34
        # Warm chest fundamental resonance (mellow royal horn warmth, no sawtooth harshness)
        ph = 2.0 * math.pi * np.cumsum(f0) / SR
        chest = (0.42 * np.sin(ph) + 0.18 * np.sin(2.0 * ph) + 0.06 * np.sin(3.0 * ph)) * adsr(st, 0.014, 0.035, 0.72, 0.06, syl_dur)
        syl = (ha * 1.15 + h_puff) * adsr(st, 0.016, 0.04, 0.74, 0.07, syl_dur) + chest * 0.48
        syl = butter_filter(syl, "low", 1550, 3)
        place(y, syl, ts, 0.92 + i * 0.04)
    # Subtle stone throne-room early reflections for booming royal presence
    echo1 = butter_filter(y, "low", 1150, 2)
    echo2 = butter_filter(y, "low", 850, 2)
    y_room = y.copy()
    place(y_room, echo1, 0.062, 0.24)
    place(y_room, echo2, 0.128, 0.12)
    normalize_and_write("boss-king-laugh.wav", soft_clip(y_room, 1.18), -1.0)

    # --- boss-twins-whistle (Iconic sharp two-tone outlaw summon whistle!) ---
    rng = rng_for("boss-twins-whistle")
    dur = 0.38
    t = time_axis(dur)
    # Sharp outlaw whistle contour: 1480 -> 2350 -> 1920 Hz
    f_w = np.where(
        t < 0.15,
        1480.0 + 870.0 * (t / 0.15) ** 0.75,
        2350.0 - 480.0 * np.clip((t - 0.15) / 0.20, 0.0, 1.0),
    )
    f_w *= 1.0 + 0.014 * np.sin(2 * math.pi * 18.0 * t)
    wh = np.sin(2 * math.pi * np.cumsum(f_w) / SR)
    wh2 = 0.18 * np.sin(4 * math.pi * np.cumsum(f_w) / SR)
    breath = svf_swept(white_noise(len(t), rng), f_w, q=5.0, mode="bp") * 0.22
    env = adsr(t, 0.012, 0.04, 0.85, 0.08, dur)
    normalize_and_write("boss-twins-whistle.wav", soft_clip((wh + wh2 + breath) * env, 1.35), -1.0)

    # --- boss-twins-rage (Fiery ascending brother-enrage power-up screech + brass charge!) ---
    rng = rng_for("boss-twins-rage")
    dur = 0.56
    t = time_axis(dur)
    f0 = 160.0 + 260.0 * (1.0 - np.exp(-t / 0.22))
    vox = formant_voice(dur, f0, [(680, 4.2, 0.95), (1520, 4.8, 0.8), (2750, 5.5, 0.45)], breath=0.18, grit=0.8, rng=rng)
    vox *= adsr(t, 0.02, 0.08, 0.85, 0.12, dur)
    br = brass_note(dur, midi_hz(50), bright=1.2) * 0.45 + brass_note(dur, midi_hz(57), bright=1.2) * 0.35
    fire = svf_swept(pink_noise(len(t), rng), 400.0 + 2400.0 * (t / dur), q=1.5, mode="bp") * exp_env(t, 0.28, 0.02) * 0.55
    normalize_and_write("boss-twins-rage.wav", asym_drive(vox + br + fire, 1.7), -0.9)

    # --- boss-gull-squawk (Organic fierce feathered Gatling Gull squawk, smooth avian airflow!) ---
    rng = rng_for("boss-gull-squawk")
    dur = 0.42
    t = time_axis(dur)
    # Natural two-part gull cry contour: rising call then raspy trailing dip
    f0 = 610.0 + 310.0 * np.sin(math.pi * np.clip(t / 0.27, 0.0, 1.0)) - 195.0 * np.clip((t - 0.18) / 0.22, 0.0, 1.0)
    f0 += 14.0 * np.sin(2 * math.pi * 24.0 * t)
    vox = warm_formant_voice(
        f0,
        [(1080, 3.8, 1.0), (2050, 4.4, 0.72), (3050, 5.0, 0.30)],
        rolloff=1.45,
        max_harmonics=9,
        breath=0.28,
        breath_band=(1300.0, 3800.0),
        rng=rng,
    )
    vox = butter_filter(vox, "low", 3600, 3)
    vox *= adsr(t, 0.014, 0.06, 0.80, 0.11, dur)
    normalize_and_write("boss-gull-squawk.wav", soft_clip(vox, 1.35), -1.0)

    # --- boss-gull-spinup (Heavy mechanical rotary minigun barrel whir spin-up!) ---
    rng = rng_for("boss-gull-spinup")
    dur = 0.52
    t = time_axis(dur)
    f_whir = 140.0 + 680.0 * (t / dur) ** 1.4
    motor = np.sin(2 * math.pi * np.cumsum(f_whir) / SR) * 0.55 + 0.35 * np.sin(4 * math.pi * np.cumsum(f_whir) / SR)
    # Accelerating metallic rotary clicks
    clicks = np.zeros_like(t)
    ts = 0.02
    dt_step = 0.068
    while ts < dur - 0.04:
        cl = modal_ring(0.03, [(2600, 0.55, 0.007), (1280, 0.4, 0.010)], 0.0003, rng)
        place(clicks, cl, ts, 0.85)
        ts += dt_step
        dt_step = max(0.024, dt_step * 0.84)
    env = adsr(t, 0.02, 0.05, 0.92, 0.06, dur)
    normalize_and_write("boss-gull-spinup.wav", soft_clip(motor * env + clicks, 1.5), -1.0)

    # --- boss-beholster-beam (Ominous resonant cyclopean eye-laser sweep!) ---
    rng = rng_for("boss-beholster-beam")
    dur = 0.62
    t = time_axis(dur)
    sub = pitch_sweep(t, 145.0, 62.0, 0.25, "saw") * 0.55
    sub = butter_filter(sub, "low", 420, 2)
    beam = pitch_sweep(t, 980.0, 320.0, 0.22, "saw") * (0.75 + 0.25 * np.sin(2 * math.pi * 24 * t))
    beam = svf_swept(beam, 2400.0 * np.exp(-t / 0.28) + 650.0, q=2.5, mode="bp")
    sizzle = butter_filter(white_noise(len(t), rng), "band", (2200, 9500), 2) * 0.35
    env = adsr(t, 0.015, 0.08, 0.85, 0.14, dur)
    normalize_and_write("boss-beholster-beam.wav", asym_drive((sub + beam + sizzle) * env, 1.65), -0.9)

    # --- boss-gorgun-shriek (Petrifying spectral Gorgun wail + stone-glaze shimmer!) ---
    rng = rng_for("boss-gorgun-shriek")
    dur = 0.58
    t = time_axis(dur)
    f0 = 760.0 + 380.0 * np.exp(-((t - 0.12) / 0.10) ** 2) - 240.0 * (t / dur) + 24.0 * np.sin(2 * math.pi * 16 * t)
    wail = formant_voice(dur, f0, [(1350, 5.5, 1.0), (2650, 6.0, 0.8), (4100, 6.5, 0.45)], breath=0.22, grit=0.55, rng=rng)
    wail *= adsr(t, 0.018, 0.08, 0.82, 0.16, dur)
    stone = modal_ring(dur, [(1760, 0.32, 0.16), (2637, 0.25, 0.13), (3729, 0.18, 0.10)], 0.01, rng)
    normalize_and_write("boss-gorgun-shriek.wav", soft_clip(wail + stone * 0.6, 1.55), -0.9)

    # --- boss-dragun-roar (Colossal metallic furnace High Dragun roar!) ---
    rng = rng_for("boss-dragun-roar")
    dur = 0.84
    t = time_axis(dur)
    f0 = 98.0 + 42.0 * np.exp(-((t - 0.14) / 0.18) ** 2) - 34.0 * (t / dur) + 9.0 * np.sin(2 * math.pi * 19 * t)
    roar = formant_voice(dur, f0, [(310, 3.5, 1.1), (720, 4.0, 0.85), (1450, 4.5, 0.4)], breath=0.38, grit=0.45, rng=rng)
    roar = butter_filter(roar, "low", 2600, 2)
    sub = pitch_sweep(t, 88.0, 30.0, 0.40, "sine") * 0.95
    furnace = svf_swept(pink_noise(len(t), rng), 240.0 + 1650.0 * np.sin(math.pi * np.clip(t / dur, 0.0, 1.0)), q=1.35, mode="bp") * 1.15
    metal = modal_ring(dur, [(360, 0.28, 0.28), (940, 0.22, 0.20), (1680, 0.14, 0.14)], 0.02, rng)
    env = adsr(t, 0.03, 0.12, 0.85, 0.24, dur)
    normalize_and_write("boss-dragun-roar.wav", asym_drive((roar * 0.85 + sub + furnace + metal) * env, 1.65), -0.8)

    # --- boss-death (Epic slow-mo chain-detonation pop + triumphant low boom!) ---
    rng = rng_for("boss-death")
    dur = 0.88
    t = time_axis(dur)
    y = np.zeros_like(t)
    for i, ts in enumerate([0.0, 0.12, 0.23, 0.34]):
        p_t = time_axis(0.18)
        pop = pitch_sweep(p_t, 180.0 - i * 18, 36.0, 0.045, "sine") * exp_env(p_t, 0.08)
        cr = butter_filter(white_noise(len(p_t), rng), "band", (900, 10000), 2) * exp_env(p_t, 0.03) * 0.85
        place(y, pop + cr, ts, 0.72 + i * 0.08)
    # Final mega blast at +0.36s
    fin_t = time_axis(0.52)
    fin_sub = pitch_sweep(fin_t, 130.0, 26.0, 0.14, "sine") * exp_env(fin_t, 0.28) * 1.4
    fin_cr = butter_filter(pink_noise(len(fin_t), rng), "band", (120, 5500), 2) * exp_env(fin_t, 0.20) * 0.95
    place(y, fin_sub + fin_cr, 0.35, 1.0)
    normalize_and_write("boss-death.wav", asym_drive(y, 1.8), -0.8)


# ---------------------------------------------------------------------------
# 7. PICKUPS, CHESTS, SECRETS, SHRINES, BELLO, WORLD, PROPS & UI (30 SFX + 1 Loop)
# ---------------------------------------------------------------------------


def synth_world_pickups_ui() -> None:
    # --- pickup-casing (Bright sparkling arcade brass coin/casing clink — cuts cleanly over gunfire!) ---
    rng = rng_for("pickup-casing")
    dur = 0.17
    y = np.zeros(int(dur * SR), dtype=np.float64)
    c1 = modal_ring(0.11, [(2349.32, 0.75, 0.035), (3520.0, 0.55, 0.028), (5274.0, 0.3, 0.018)], 0.0003, rng)
    c2 = modal_ring(0.12, [(3135.96, 0.85, 0.045), (4698.6, 0.55, 0.034), (6271.9, 0.28, 0.020)], 0.0003, rng)
    place(y, c1, 0.0, 0.85)
    place(y, c2, 0.036, 1.0)
    normalize_and_write("pickup-casing.wav", soft_clip(y, 1.25), -1.1)

    # --- pickup-key (HYBRID REMASH: preserve real brass key jingle bed + add sparkling harmonic glint!) ---
    rng = rng_for("pickup-key")
    dur = 0.32
    y = np.zeros(int(dur * SR), dtype=np.float64)
    bed = ensure_bed_backup("pickup-key")
    if bed is not None and len(bed) > int(0.15 * SR):
        env_b = np.abs(bed)
        idx = int(np.argmax(env_b > 0.12 * np.max(env_b)))
        seg = bed[idx : idx + len(y)]
        seg = butter_filter(seg, "high", 550, 2)
        seg = seg / (np.max(np.abs(seg)) + 1e-9)
        place(y, seg * exp_env(time_axis(len(seg) / SR), 0.16), 0.0, 0.85)
    else:
        for ts, f in [(0.0, 2800), (0.045, 3450), (0.095, 4100)]:
            place(y, modal_ring(0.12, [(f, 0.6, 0.03), (f * 1.48, 0.4, 0.022)], 0.0004, rng), ts, 0.8)
    # Bright crisp silver-key sparkle
    place(y, glock_note(0.20, midi_hz(86)) * 0.42, 0.018, 0.7)
    place(y, glock_note(0.22, midi_hz(93)) * 0.38, 0.072, 0.7)
    normalize_and_write("pickup-key.wav", soft_clip(y, 1.25), -1.1)

    # --- pickup-heart (Warm sparkling ascending 2-note celesta heal chime D5 -> A5) ---
    dur = 0.36
    y = np.zeros(int(dur * SR), dtype=np.float64)
    place(y, glock_note(0.22, midi_hz(74)), 0.0, 0.88)
    place(y, glock_note(0.26, midi_hz(81)), 0.088, 1.0)
    place(y, glock_note(0.20, midi_hz(86)), 0.092, 0.38)
    normalize_and_write("pickup-heart.wav", soft_clip(y, 1.2), -1.1)

    # --- pickup-ammo (Heavy military steel ammo-crate latch CLACK + brass shell rattle!) ---
    rng = rng_for("pickup-ammo")
    dur = 0.30
    y = np.zeros(int(dur * SR), dtype=np.float64)
    latch1 = modal_ring(0.08, [(1450, 0.7, 0.018), (2850, 0.5, 0.012), (620, 0.6, 0.022)], 0.0004, rng)
    latch2 = modal_ring(0.11, [(2150, 0.85, 0.022), (3950, 0.55, 0.014), (880, 0.6, 0.024)], 0.0004, rng)
    place(y, latch1, 0.0, 0.85)
    place(y, latch2, 0.072, 1.0)
    for i, ts in enumerate([0.13, 0.165, 0.205]):
        sh = modal_ring(0.06, [(3600 + i * 350, 0.35, 0.014), (5600 + i * 250, 0.22, 0.010)], 0.0003, rng)
        place(y, sh, ts, 0.52 - i * 0.08)
    normalize_and_write("pickup-ammo.wav", soft_clip(y, 1.45), -1.0)

    # --- pickup-armor (Sturdy tempered steel plate clack + bright rising shield ding) ---
    rng = rng_for("pickup-armor")
    dur = 0.32
    y = np.zeros(int(dur * SR), dtype=np.float64)
    plate = modal_ring(0.14, [(920, 0.7, 0.032), (1860, 0.55, 0.024), (3120, 0.4, 0.018)], 0.0004, rng)
    place(y, plate, 0.0, 0.95)
    place(y, glock_note(0.22, midi_hz(74)), 0.055, 0.55)
    place(y, glock_note(0.24, midi_hz(81)), 0.115, 0.78)
    normalize_and_write("pickup-armor.wav", soft_clip(y, 1.3), -1.1)

    # --- pickup-blank (Pure airy crystalline cyan bell chime A5 + E6 + B6) ---
    dur = 0.38
    y = np.zeros(int(dur * SR), dtype=np.float64)
    place(y, glock_note(0.34, midi_hz(81)), 0.0, 0.82)
    place(y, glock_note(0.32, midi_hz(88)), 0.035, 0.75)
    place(y, glock_note(0.28, midi_hz(95)), 0.072, 0.52)
    normalize_and_write("pickup-blank.wav", soft_clip(y, 1.2), -1.2)

    # --- pickup-hegemony (Sparkling crystalline emerald gem 4-note arpeggio) ---
    dur = 0.44
    y = np.zeros(int(dur * SR), dtype=np.float64)
    for note, ts, g in [(74, 0.0, 0.7), (78, 0.055, 0.78), (81, 0.11, 0.88), (86, 0.165, 1.0)]:
        place(y, glock_note(0.26, midi_hz(note)), ts, g)
    normalize_and_write("pickup-hegemony.wav", soft_clip(y, 1.2), -1.1)

    # --- pickup-junk (Playful dry comedic wood/tin "plonk"!) ---
    rng = rng_for("pickup-junk")
    dur = 0.20
    t = time_axis(dur)
    plonk = pitch_sweep(t, 360.0, 190.0, 0.025, "sine") * exp_env(t, 0.048) * 0.95
    tin = modal_ring(dur, [(640, 0.45, 0.028), (1180, 0.3, 0.020)], 0.0005, rng)
    normalize_and_write("pickup-junk.wav", soft_clip(plonk + tin, 1.3), -1.3)

    # --- chest-open (Padlock click + lid lift -> ICONIC sparkling harp/glock & warm retro-brass arpeggio!) ---
    rng = rng_for("chest-open")
    dur = 0.96
    y = np.zeros(int(dur * SR), dtype=np.float64)
    # 0ms padlock click + +65ms wooden lid lift
    lock = modal_ring(0.06, [(2950, 0.65, 0.012), (1420, 0.45, 0.016)], 0.0003, rng)
    lid = modal_ring(0.12, [(260, 0.5, 0.032), (520, 0.35, 0.024)], 0.002, rng)
    place(y, lock, 0.0, 0.85)
    place(y, lid, 0.055, 0.65)
    # Sparkling ascending D-major harp + glockenspiel + warm retro-brass loot flourish!
    arp = [(62, 0.10), (66, 0.155), (69, 0.21), (74, 0.265), (78, 0.32), (81, 0.375), (86, 0.43)]
    for note, ts in arp:
        hp = karplus_strong(0.45, midi_hz(note), damping=0.994, brightness=0.72, rng=rng) * exp_env(time_axis(0.45), 0.22)
        gl = glock_note(0.45, midi_hz(note + 12)) * 0.45
        place(y, hp * 0.55 + gl, ts, 0.85)
    # Warm victorious final chord swell at +0.43s
    for note, g in [(62, 0.35), (66, 0.30), (69, 0.32), (74, 0.38)]:
        place(y, brass_note(0.48, midi_hz(note), bright=0.85), 0.43, g)
    normalize_and_write("chest-open.wav", soft_clip(y, 1.3), -1.0)

    # --- secret-reveal (ICONIC EtG 5-note mystery chime: D5-F5-A5-C#6-D6 sparkling harp & celesta!) ---
    rng = rng_for("secret-reveal")
    dur = 1.12
    y = np.zeros(int(dur * SR), dtype=np.float64)
    notes = [(74, 0.0, 0.82), (77, 0.11, 0.86), (81, 0.22, 0.90), (85, 0.33, 0.94), (86, 0.45, 1.05)]
    for note, ts, g in notes:
        hp = karplus_strong(0.58, midi_hz(note - 12), damping=0.995, brightness=0.68, rng=rng) * exp_env(time_axis(0.58), 0.28)
        gl = glock_note(0.58, midi_hz(note))
        place(y, hp * 0.42 + gl * 0.92, ts, g)
    # Shimmering top octave sparkle on final note
    place(y, glock_note(0.60, midi_hz(98)), 0.46, 0.55)
    place(y, glock_note(0.55, midi_hz(93)), 0.50, 0.40)
    normalize_and_write("secret-reveal.wav", soft_clip(y, 1.25), -1.0)

    # --- synergy-unlock (Bright heroic blue-arrow twin-chord fanfare!) ---
    dur = 0.88
    y = np.zeros(int(dur * SR), dtype=np.float64)
    # Chord 1: A major triad quick pickup -> Chord 2: D major bright heroic swell + sparkle!
    for note, g in [(69, 0.42), (73, 0.38), (76, 0.40)]:
        place(y, brass_note(0.20, midi_hz(note), bright=1.0), 0.0, g)
        place(y, glock_note(0.24, midi_hz(note + 12)), 0.0, g * 0.6)
    for note, g in [(62, 0.45), (69, 0.42), (74, 0.48), (78, 0.45), (81, 0.42)]:
        place(y, brass_note(0.64, midi_hz(note), bright=1.1), 0.16, g)
    for note, ts in [(74, 0.16), (81, 0.21), (86, 0.26), (90, 0.31), (93, 0.36)]:
        place(y, glock_note(0.46, midi_hz(note)), ts, 0.65)
    normalize_and_write("synergy-unlock.wav", soft_clip(y, 1.3), -1.0)

    # --- shrine-activate (Deep mystical bronze temple bell resonance + warm harmonic shimmer) ---
    rng = rng_for("shrine-activate")
    dur = 0.86
    bell = modal_ring(
        dur,
        [
            (293.66, 0.85, 0.42),
            (587.33, 0.52, 0.34),
            (880.0, 0.38, 0.26),
            (1174.66, 0.28, 0.22),
            (1760.0, 0.18, 0.16),
        ],
        0.002,
        rng,
    )
    shimmer = glock_note(0.55, midi_hz(86)) * 0.45
    y = bell.copy()
    place(y, shimmer, 0.08, 0.65)
    normalize_and_write("shrine-activate.wav", soft_clip(y, 1.25), -1.0)

    # --- heart-dispenser (Pneumatic glass-tube dispense pop + warm heal blip) ---
    rng = rng_for("heart-dispenser")
    dur = 0.32
    y = np.zeros(int(dur * SR), dtype=np.float64)
    pt = time_axis(0.10)
    pop = pitch_sweep(pt, 220.0, 520.0, 0.028, "sine") * exp_env(pt, 0.036)
    hiss = butter_filter(white_noise(len(pt), rng), "band", (2200, 9000), 2) * exp_env(pt, 0.025) * 0.45
    place(y, pop + hiss, 0.0, 0.85)
    place(y, glock_note(0.22, midi_hz(78)), 0.075, 0.75)
    place(y, glock_note(0.22, midi_hz(81)), 0.13, 0.9)
    normalize_and_write("heart-dispenser.wav", soft_clip(y, 1.25), -1.1)

    # --- shop-buy (HYBRID REMASH: preserve crisp antique brass cash-register DING + coin sparkle!) ---
    rng = rng_for("shop-buy")
    dur = 0.42
    y = np.zeros(int(dur * SR), dtype=np.float64)
    bed = ensure_bed_backup("shop-buy")
    if bed is not None and len(bed) > int(0.18 * SR):
        env_b = np.abs(bed)
        idx = int(np.argmax(env_b > 0.15 * np.max(env_b)))
        seg = bed[idx : idx + len(y)]
        seg = butter_filter(seg, "high", 260, 2)
        seg = seg / (np.max(np.abs(seg)) + 1e-9)
        place(y, seg, 0.0, 0.92)
    else:
        place(y, modal_ring(0.38, [(2093, 0.8, 0.18), (4186, 0.45, 0.12)], 0.0005, rng), 0.0, 0.95)
    place(y, glock_note(0.22, midi_hz(93)), 0.015, 0.35)
    normalize_and_write("shop-buy.wav", soft_clip(y, 1.25), -1.0)

    # --- shop-error (Clean short blunt retro-arcade refusal double-buzz Bb2 -> G2, ZERO foghorn!) ---
    dur = 0.25
    y = np.zeros(int(dur * SR), dtype=np.float64)
    for note, ts in [(46, 0.0), (43, 0.115)]:
        bt = time_axis(0.105)
        sq = (
            np.sin(2 * math.pi * midi_hz(note) * bt)
            + 0.45 * np.sin(6 * math.pi * midi_hz(note) * bt)
            + 0.22 * np.sin(10 * math.pi * midi_hz(note) * bt)
        )
        sq = butter_filter(sq, "low", 880, 2) * adsr(bt, 0.004, 0.02, 0.8, 0.025, 0.105)
        place(y, sq, ts, 0.92)
    normalize_and_write("shop-error.wav", soft_clip(y, 1.35), -1.2)

    # --- bello-mumble (Warm gruff friendly shopkeeper murmur "Hrm-mhm!" — smooth muffled low-mid warmth) ---
    rng = rng_for("bello-mumble")
    dur = 0.31
    y = np.zeros(int(dur * SR), dtype=np.float64)
    for ts, sd, f_start, f_end in [(0.0, 0.125, 110.0, 126.0), (0.145, 0.15, 120.0, 96.0)]:
        st = time_axis(sd)
        f0 = f_start + (f_end - f_start) * (st / sd) + 7.0 * np.sin(math.pi * st / sd)
        v = warm_formant_voice(
            f0,
            [(275, 2.8, 1.05), (610, 3.4, 0.52), (1040, 4.0, 0.12)],
            rolloff=2.05,
            max_harmonics=6,
            breath=0.14,
            breath_band=(320.0, 1050.0),
            rng=rng,
        )
        # Soft nasal hum warmth
        ph = 2.0 * math.pi * np.cumsum(f0) / SR
        hum = 0.36 * np.sin(ph) + 0.14 * np.sin(2.0 * ph)
        syl = (v * 0.95 + hum * 0.55) * adsr(st, 0.02, 0.03, 0.74, 0.05, sd)
        syl = butter_filter(syl, "low", 1080, 3)
        place(y, syl, ts, 0.96)
    normalize_and_write("bello-mumble.wav", soft_clip(y, 1.12), -1.2)

    # --- bello-angry-grunt (Stern shopkeeper growl + counter slam + shotgun rack!) ---
    rng = rng_for("bello-angry-grunt")
    dur = 0.40
    t = time_axis(dur)
    f0 = 96.0 + 28.0 * np.exp(-t / 0.08) - 22.0 * (t / dur)
    growl = formant_voice(dur, f0, [(340, 4.2, 1.05), (780, 4.8, 0.72), (1900, 5.5, 0.3)], breath=0.16, grit=0.82, rng=rng)
    growl *= adsr(t, 0.012, 0.06, 0.80, 0.09, dur)
    slam = pitch_sweep(time_axis(0.14), 135.0, 40.0, 0.032, "sine") * exp_env(time_axis(0.14), 0.055)
    rack = modal_ring(0.10, [(2150, 0.6, 0.016), (3900, 0.4, 0.012)], 0.0004, rng)
    y = growl.copy()
    place(y, slam, 0.0, 0.9)
    place(y, rack, 0.18, 0.75)
    normalize_and_write("bello-angry-grunt.wav", asym_drive(y, 1.65), -0.9)

    # --- door-lock (Heavy medieval iron portcullis slamming into stone + iron chain impact!) ---
    rng = rng_for("door-lock")
    dur = 0.46
    t = time_axis(dur)
    slam = pitch_sweep(t, 128.0, 32.0, 0.052, "sine") * exp_env(t, 0.13) * 1.3
    iron = modal_ring(dur, [(380, 0.65, 0.08), (820, 0.55, 0.06), (1680, 0.45, 0.042), (3100, 0.3, 0.025)], 0.0005, rng)
    stone = butter_filter(pink_noise(len(t), rng), "band", (140, 2600), 2) * exp_env(t, 0.075) * 0.85
    y = slam + iron + stone
    for i, ts in enumerate([0.05, 0.105, 0.165]):
        ch = modal_ring(0.08, [(2400 + i * 380, 0.35, 0.018), (4100, 0.22, 0.012)], 0.0004, rng)
        place(y, ch, ts, 0.45)
    normalize_and_write("door-lock.wav", asym_drive(y, 1.7), -0.9)

    # --- door-open (Crisp steel bolt unlatch + iron gate hoisting open cleanly — upward/open!) ---
    rng = rng_for("door-open")
    dur = 0.46
    t = time_axis(dur)
    bolt = modal_ring(0.08, [(2450, 0.7, 0.016), (1180, 0.55, 0.020), (4100, 0.35, 0.010)], 0.0004, rng)
    # Upward stone-grate/chain hoist sweep
    hoist_f = 240.0 + 780.0 * (t / dur)
    hoist = svf_swept(pink_noise(len(t), rng), hoist_f, q=2.0, mode="bp") * adsr(t, 0.04, 0.06, 0.75, 0.10, dur) * 0.75
    y = hoist.copy()
    place(y, bolt, 0.0, 0.95)
    for i, ts in enumerate([0.10, 0.18, 0.26, 0.34]):
        cl = modal_ring(0.06, [(1650 + i * 260, 0.35, 0.014), (3100 + i * 280, 0.22, 0.010)], 0.0004, rng)
        place(y, cl, ts, 0.42)
    normalize_and_write("door-open.wav", soft_clip(y, 1.4), -1.1)

    # --- room-clear-chime (Bright uplifting 2-note dungeon-clear bell chime A4 -> D5) ---
    dur = 0.44
    y = np.zeros(int(dur * SR), dtype=np.float64)
    place(y, glock_note(0.26, midi_hz(69)), 0.0, 0.82)
    place(y, glock_note(0.34, midi_hz(74)), 0.10, 1.0)
    place(y, glock_note(0.28, midi_hz(86)), 0.105, 0.45)
    normalize_and_write("room-clear-chime.wav", soft_clip(y, 1.2), -1.1)

    # --- teleporter-warp (Warm ascending harmonic energy vortex + crystalline spatial shimmer!) ---
    rng = rng_for("teleporter-warp")
    dur = 0.68
    t = time_axis(dur)
    vortex1 = pitch_sweep(t, 220.0, 1174.66, 0.26, "sine") * adsr(t, 0.03, 0.10, 0.82, 0.18, dur) * 0.65
    vortex2 = pitch_sweep(t, 330.0, 1760.0, 0.24, "tri") * adsr(t, 0.04, 0.10, 0.75, 0.18, dur) * 0.38
    air = svf_swept(pink_noise(len(t), rng), 400.0 + 3400.0 * (t / dur) ** 1.2, q=2.5, mode="bp") * adsr(t, 0.05, 0.12, 0.7, 0.18, dur) * 0.55
    y = vortex1 + vortex2 + air
    for note, ts, g in [(74, 0.12, 0.42), (81, 0.21, 0.48), (86, 0.30, 0.55), (90, 0.39, 0.52)]:
        place(y, glock_note(0.30, midi_hz(note)), ts, g)
    normalize_and_write("teleporter-warp.wav", soft_clip(y, 1.3), -1.0)

    # --- chamber-enter (Heavy steel elevator latch clunk + deep descending mechanical shaft rumble!) ---
    rng = rng_for("chamber-enter")
    dur = 0.92
    t = time_axis(dur)
    clunk = pitch_sweep(time_axis(0.14), 145.0, 38.0, 0.038, "sine") * exp_env(time_axis(0.14), 0.068) * 1.25
    latch = modal_ring(0.18, [(640, 0.65, 0.038), (1380, 0.5, 0.028), (2750, 0.32, 0.018)], 0.0005, rng)
    rumble = butter_filter(pink_noise(len(t), rng), "band", (42, 340), 2) * adsr(t, 0.06, 0.14, 0.85, 0.24, dur) * 1.05
    shaft = pitch_sweep(t, 118.0, 56.0, 0.42, "saw")
    shaft = butter_filter(shaft, "low", 260, 2) * adsr(t, 0.08, 0.14, 0.78, 0.22, dur) * 0.55
    y = rumble + shaft
    place(y, clunk, 0.0, 1.0)
    place(y, latch, 0.0, 1.0)
    normalize_and_write("chamber-enter.wav", asym_drive(y, 1.55), -1.0)

    # --- prop-pot-shatter (Crisp ceramic clay pot smash + bright tumbling shards) ---
    rng = rng_for("prop-pot-shatter")
    dur = 0.28
    y = np.zeros(int(dur * SR), dtype=np.float64)
    for ts, f, g in [(0.0, 1850, 1.0), (0.018, 2950, 0.85), (0.046, 2350, 0.65), (0.088, 3450, 0.45), (0.135, 2750, 0.30)]:
        sh = modal_ring(0.08, [(f, 0.65, 0.016), (f * 1.68, 0.45, 0.011), (f * 2.45, 0.25, 0.008)], 0.0003, rng)
        place(y, sh, ts, g)
    crack = butter_filter(white_noise(int(0.06 * SR), rng), "band", (1500, 11000), 2) * exp_env(time_axis(0.06), 0.012) * 0.75
    place(y, crack, 0.0, 0.8)
    normalize_and_write("prop-pot-shatter.wav", soft_clip(y, 1.4), -1.1)

    # --- prop-water-splash (Clean bubbly water barrel splash!) ---
    rng = rng_for("prop-water-splash")
    dur = 0.34
    t = time_axis(dur)
    splash_f = 1800.0 * np.exp(-t / 0.12) + 420.0
    splash = svf_swept(pink_noise(len(t), rng), splash_f, q=1.5, mode="bp") * exp_env(t, 0.12, 0.006) * 1.15
    spray = butter_filter(white_noise(len(t), rng), "band", (2200, 9500), 2) * exp_env(t, 0.085, 0.004) * 0.55
    y = splash + spray
    for ts, f0, f1 in [(0.02, 420, 960), (0.075, 520, 1180), (0.14, 380, 840)]:
        bt = time_axis(0.07)
        place(y, pitch_sweep(bt, f0, f1, 0.022, "sine") * exp_env(bt, 0.028), ts, 0.42)
    normalize_and_write("prop-water-splash.wav", soft_clip(y, 1.3), -1.1)

    # --- prop-poison-hiss (Bubbly corrosive acid pool sizzle/hiss!) ---
    rng = rng_for("prop-poison-hiss")
    dur = 0.34
    t = time_axis(dur)
    sizzle = butter_filter(white_noise(len(t), rng), "band", (2600, 12000), 2) * exp_env(t, 0.14, 0.008) * 0.85
    y = sizzle.copy()
    for ts, f0, f1 in [(0.01, 280, 740), (0.08, 360, 880), (0.15, 250, 620), (0.21, 410, 920)]:
        bt = time_axis(0.065)
        place(y, pitch_sweep(bt, f0, f1, 0.018, "sine") * exp_env(bt, 0.024), ts, 0.52)
    normalize_and_write("prop-poison-hiss.wav", soft_clip(y, 1.3), -1.2)

    # --- loop-fire-crackle (Warm crackling fire pool continuous loop, 2.6s mono) ---
    rng = rng_for("loop-fire-crackle")
    dur = 2.6
    t = time_axis(dur)
    n = len(t)
    warm = butter_filter(pink_noise(n, rng), "band", (110, 820), 2) * (0.85 + 0.15 * np.sin(2 * math.pi * 2.3077 * t))
    pops = np.zeros(n, dtype=np.float64)
    for _ in range(52):
        ts = float(rng.uniform(0.02, dur - 0.05))
        f_p = float(rng.uniform(2200, 7200))
        pop = modal_ring(0.025, [(f_p, 0.8, 0.005), (f_p * 1.4, 0.5, 0.003)], 0.0002, rng)
        place(pops, pop, ts, float(rng.uniform(0.35, 0.95)))
    normalize_and_write("loop-fire-crackle.wav", soft_clip(warm * 0.9 + pops * 0.85, 1.35), -1.5, fade_out_ms=0)

    # --- EtG Tactile UI Foley (5 SFX) ---
    # ui-hover-click: tiny crisp brass revolver-cylinder detent tick
    rng = rng_for("ui-hover-click")
    y = modal_ring(0.055, [(3650, 0.7, 0.007), (5800, 0.4, 0.005), (1650, 0.3, 0.009)], 0.0003, rng)
    normalize_and_write("ui-hover-click.wav", y, -1.8)

    # ui-confirm-latch: solid crisp revolver hammer cock / chamber-lock click
    rng = rng_for("ui-confirm-latch")
    y = np.zeros(int(0.12 * SR), dtype=np.float64)
    c1 = modal_ring(0.05, [(2400, 0.65, 0.010), (4200, 0.4, 0.007), (1050, 0.4, 0.012)], 0.0003, rng)
    c2 = modal_ring(0.07, [(3200, 0.8, 0.014), (5200, 0.48, 0.010), (1560, 0.45, 0.016)], 0.0003, rng)
    place(y, c1, 0.0, 0.75)
    place(y, c2, 0.036, 1.0)
    normalize_and_write("ui-confirm-latch.wav", soft_clip(y, 1.35), -1.2)

    # ui-cancel-thud: soft muted holster unlatch thud
    rng = rng_for("ui-cancel-thud")
    t = time_axis(0.11)
    thud = pitch_sweep(t, 210.0, 78.0, 0.022, "sine") * exp_env(t, 0.034) * 0.9
    click = modal_ring(0.11, [(1120, 0.45, 0.010), (1950, 0.25, 0.007)], 0.0004, rng)
    normalize_and_write("ui-cancel-thud.wav", soft_clip(thud + click * 0.55, 1.25), -1.5)

    # ui-page-turn: crisp leather-bound Ammonomicon parchment page flip!
    rng = rng_for("ui-page-turn")
    dur = 0.19
    t = time_axis(dur)
    f_arr = 950.0 + 2800.0 * np.sin(math.pi * np.clip(t / 0.15, 0.0, 1.0)) ** 1.1
    paper = svf_swept(pink_noise(len(t), rng), f_arr, q=1.7, mode="bp") * adsr(t, 0.008, 0.04, 0.65, 0.06, dur)
    crisp = butter_filter(white_noise(len(t), rng), "band", (2800, 9500), 2) * exp_env(t, 0.042, 0.015) * 0.35
    thump = pitch_sweep(time_axis(0.06), 140.0, 68.0, 0.015, "sine") * exp_env(time_axis(0.06), 0.022) * 0.45
    y = paper * 1.2 + crisp
    place(y, thump, 0.11, 0.6)
    normalize_and_write("ui-page-turn.wav", soft_clip(y, 1.25), -1.4)

    # ui-wheel-open: tactile mechanical slow-mo radial wheel swoosh-click!
    rng = rng_for("ui-wheel-open")
    dur = 0.18
    t = time_axis(dur)
    sw = svf_swept(pink_noise(len(t), rng), np.linspace(1800, 420, len(t)), q=2.2, mode="bp") * exp_env(t, 0.08, 0.005)
    detent = modal_ring(0.06, [(2650, 0.65, 0.011), (1320, 0.45, 0.015)], 0.0003, rng)
    y = sw * 0.9
    place(y, detent, 0.0, 0.85)
    normalize_and_write("ui-wheel-open.wav", soft_clip(y, 1.3), -1.3)


# ---------------------------------------------------------------------------
# 8. MUSICAL STINGERS (3 SFX — 100% IN TUNE IN D MINOR / D MAJOR!)
# ---------------------------------------------------------------------------


def synth_stingers() -> None:
    # --- stinger-boss-intro (0ms war-drum slam + snarling low brass octave hit D2+D3 -> A2+A3 + anvil!) ---
    rng = rng_for("stinger-boss-intro")
    dur = 1.48
    y = np.zeros(int(dur * SR), dtype=np.float64)
    # Slam 1 at 0.0s (D), Slam 2 at 0.34s (A->D power impact!)
    for ts, root, dur_n, g in [(0.0, 38, 0.32, 0.95), (0.32, 45, 0.24, 0.90), (0.56, 38, 0.88, 1.1)]:
        dt = time_axis(0.32)
        drum = pitch_sweep(dt, 118.0, 32.0, 0.065, "sine") * exp_env(dt, 0.14) * 1.1
        snap = butter_filter(white_noise(len(dt), rng), "band", (900, 8500), 2) * exp_env(dt, 0.025) * 0.65
        place(y, drum + snap, ts, g)
        place(y, brass_note(dur_n, midi_hz(root), bright=1.15), ts + 0.006, g * 0.72)
        place(y, brass_note(dur_n, midi_hz(root + 12), bright=1.25), ts + 0.006, g * 0.58)
        place(y, brass_note(dur_n, midi_hz(root + 19), bright=1.0), ts + 0.006, g * 0.35)
    # Metallic anvil gong ring on final hit
    anvil = modal_ring(0.85, [(587.33, 0.4, 0.32), (1174.66, 0.32, 0.25), (2349.32, 0.22, 0.18)], 0.001, rng)
    place(y, anvil, 0.56, 0.7)
    normalize_and_write("stinger-boss-intro.wav", asym_drive(y, 1.65), -0.8)

    # --- stinger-victory (Tight, 100% in-tune EtG triumphant retro-brass + snare roll + glock fanfare in D major!) ---
    rng = rng_for("stinger-victory")
    dur = 2.10
    y = np.zeros(int(dur * SR), dtype=np.float64)
    # Crisp snare pickup ticks
    for i, ts in enumerate([0.0, 0.075, 0.15, 0.225, 0.30]):
        st = time_axis(0.08)
        sn = butter_filter(white_noise(len(st), rng), "band", (1400, 9500), 2) * exp_env(st, 0.018) * 0.55
        sn += pitch_sweep(st, 220.0, 120.0, 0.012, "sine") * exp_env(st, 0.020) * 0.4
        place(y, sn, ts, 0.45 + i * 0.08)
    # Heroic D-major fanfare: D5 -> F#5 -> A5 -> D6! (with bass/harmony support)
    fanfare = [
        (0.00, 0.18, [62, 74], 0.80),
        (0.18, 0.18, [66, 78], 0.85),
        (0.36, 0.22, [69, 81], 0.92),
        (0.58, 1.42, [50, 62, 66, 69, 74, 86], 1.0),
    ]
    for ts, d_n, notes, g in fanfare:
        for k, note in enumerate(notes):
            amp = (0.48 if note >= 74 else 0.34) * g
            place(y, brass_note(d_n, midi_hz(note), bright=1.05), ts, amp)
            if note >= 74:
                place(y, glock_note(min(0.65, d_n + 0.15), midi_hz(note + (12 if note < 84 else 0))), ts + 0.005, amp * 0.62)
    # Sparkling final glockenspiel arpeggio flourish
    for note, ts in [(74, 0.62), (78, 0.70), (81, 0.78), (86, 0.86), (90, 0.95), (93, 1.04)]:
        place(y, glock_note(0.55, midi_hz(note)), ts, 0.45)
    normalize_and_write("stinger-victory.wav", soft_clip(y, 1.35), -0.9)

    # --- stinger-death (Iconic echoing final revolver shot + somber descending D-minor brass cadence!) ---
    rng = rng_for("stinger-death")
    dur = 2.05
    y = np.zeros(int(dur * SR), dtype=np.float64)
    # 0ms dramatic echoing final revolver gunshot
    st = time_axis(0.45)
    shot = (
        pitch_sweep(st, 155.0, 32.0, 0.055, "sine") * exp_env(st, 0.12) * 1.15
        + butter_filter(white_noise(len(st), rng), "band", (900, 11000), 2) * exp_env(st, 0.035) * 1.0
    )
    place(y, shot, 0.0, 0.95)
    # Cavern echoes of the gunshot
    place(y, butter_filter(shot, "low", 2600, 2), 0.24, 0.34)
    place(y, butter_filter(shot, "low", 1400, 2), 0.50, 0.16)
    # Somber descending minor brass cadence: D3 -> C3 -> Bb2 -> A2 (with fifth/octave warmth)
    cadence = [
        (0.28, 0.36, [50, 62], 0.78),
        (0.64, 0.34, [48, 60], 0.75),
        (0.98, 0.34, [46, 58], 0.72),
        (1.32, 0.70, [45, 52, 57], 0.82),
    ]
    for ts, d_n, notes, g in cadence:
        for note in notes:
            place(y, brass_note(d_n, midi_hz(note), bright=0.55, vib_hz=4.4, vib_depth=0.005), ts, g * 0.46)
    normalize_and_write("stinger-death.wav", soft_clip(y, 1.45), -0.9)


def main() -> None:
    print(f"Synthesizing studio-DSP Enter the Gungeon audio into {RAW_DIR} ...")
    synth_firearms()
    synth_reloads()
    synth_impacts()
    synth_player_physicality()
    synth_active_items()
    synth_enemy_and_boss()
    synth_world_pickups_ui()
    synth_stingers()
    wavs = sorted(p.name for p in RAW_DIR.glob("*.wav") if not p.name.startswith("_bed-"))
    print(f"Done! {len(wavs)} WAV files present in {RAW_DIR}.")


if __name__ == "__main__":
    main()
