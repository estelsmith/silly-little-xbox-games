"""Reusable CC0 source download/cache and transient-preserving DSP library.

Intended for game-specific SFX cutting scripts under `assets-src/<game-id>/scripts/` that
shape recorded CC0 audio via:
  cut -> decay envelope -> layer -> gentle EQ -> single oversampled saturator -> fade
with final loudness mastering performed by `yarn audio:build`.

Run game scripts using `uv run --with numpy --with scipy ...`.
"""

from __future__ import annotations

import hashlib
import io
import os
from pathlib import Path
import shutil
import subprocess
import urllib.request
import wave
import zipfile

import numpy as np
from scipy import signal

DEFAULT_SAMPLE_RATE = 48000


def verify_sha256(file_path: Path, expected_hex: str) -> None:
    """Verify a cached file's SHA-256 digest and raise ValueError on mismatch."""
    digest = hashlib.sha256(file_path.read_bytes()).hexdigest()
    if digest.lower() != expected_hex.strip().lower():
        raise ValueError(
            f"SHA-256 mismatch for {file_path}: expected {expected_hex}, got {digest}"
        )


def fetch_cached(
    url: str,
    dest: Path,
    *,
    sha256: str | None = None,
    timeout: int = 120,
    user_agent: str = "Mozilla/5.0",
) -> Path:
    """Download `url` once into `dest` using an atomic temp file, with optional SHA-256 check."""
    if not dest.exists():
        dest.parent.mkdir(parents=True, exist_ok=True)
        req = urllib.request.Request(url, headers={"User-Agent": user_agent})
        tmp = dest.with_name(f".{dest.name}.tmp-{os.getpid()}")
        try:
            with urllib.request.urlopen(req, timeout=timeout) as res:
                tmp.write_bytes(res.read())
            if sha256 is not None:
                verify_sha256(tmp, sha256)
            tmp.replace(dest)
        finally:
            if tmp.exists():
                tmp.unlink(missing_ok=True)
    elif sha256 is not None:
        verify_sha256(dest, sha256)
    return dest


def extract_zip_member(archive_path: Path, member_suffix: str, dest: Path) -> Path:
    """Extract a single file matching `member_suffix` from a cached CC0 zip pack."""
    if not dest.exists():
        with zipfile.ZipFile(archive_path) as archive:
            matches = [
                m
                for m in archive.namelist()
                if m.endswith(member_suffix) and "MACOSX" not in m
            ]
            if not matches:
                raise KeyError(f"Zip member ending with {member_suffix!r} not found in {archive_path}")
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(io.BytesIO(archive.read(matches[0])).getvalue())
    return dest


def load_audio(
    source_path: Path | str,
    *,
    sample_rate: int = DEFAULT_SAMPLE_RATE,
    channels: int = 2,
    ffmpeg_bin: str | None = None,
) -> np.ndarray:
    """Decode any audio file via ffmpeg into float64 PCM shaped `(samples, channels)`."""
    ffmpeg = ffmpeg_bin or os.environ.get("FFMPEG_BIN") or shutil.which("ffmpeg") or "ffmpeg"
    cmd = [
        ffmpeg,
        "-v",
        "error",
        "-i",
        str(source_path),
        "-ac",
        str(channels),
        "-ar",
        str(sample_rate),
        "-f",
        "f32le",
        "-",
    ]
    raw = subprocess.run(cmd, capture_output=True, check=True).stdout
    arr = np.frombuffer(raw, "<f4").astype(np.float64)
    return arr.reshape(-1, channels) if channels > 1 else arr


# ---------------------------------------------------------------------------
# Transient-Preserving DSP Primitives
# ---------------------------------------------------------------------------


def rms_envelope(x: np.ndarray, ms: float, *, sr: int = DEFAULT_SAMPLE_RATE) -> np.ndarray:
    """Moving-window RMS envelope in linear amplitude."""
    n = max(1, int(ms / 1000.0 * sr))
    return np.sqrt(np.convolve(x**2, np.ones(n) / n, "same") + 1e-14)


def butter_filter(
    x: np.ndarray,
    kind: str,
    hz: float,
    *,
    order: int = 2,
    sr: int = DEFAULT_SAMPLE_RATE,
) -> np.ndarray:
    """Apply a Butterworth filter (`low`, `high`, `band`) via second-order sections."""
    sos = signal.butter(order, hz, kind, fs=sr, output="sos")
    return signal.sosfilt(sos, x, axis=0)


def biquad_shelf(
    x: np.ndarray,
    hz: float,
    db: float,
    *,
    high: bool = True,
    sr: int = DEFAULT_SAMPLE_RATE,
) -> np.ndarray:
    """Apply a gentle shelving EQ (`high=True` for treble shelf, `False` for bass shelf)."""
    a = 10.0 ** (db / 40.0)
    w = 2.0 * np.pi * hz / sr
    c = np.cos(w)
    r = np.sqrt(2.0 * a) * np.sin(w)
    m = -1.0 if high else 1.0
    b = [
        a * ((a + 1.0) - m * (a - 1.0) * c + r),
        2.0 * m * a * ((a - 1.0) - m * (a + 1.0) * c),
        a * ((a + 1.0) - m * (a - 1.0) * c - r),
    ]
    d = [
        (a + 1.0) + m * (a - 1.0) * c + r,
        -2.0 * m * ((a - 1.0) + m * (a + 1.0) * c),
        (a + 1.0) + m * (a - 1.0) * c - r,
    ]
    return signal.lfilter(np.array(b) / d[0], np.array(d) / d[0], x, axis=0)


def normalize_rms_window(
    x: np.ndarray,
    db: float = 0.0,
    *,
    window_ms: float = 50.0,
    sr: int = DEFAULT_SAMPLE_RATE,
) -> np.ndarray:
    """Normalize a mono layer by its loudest `window_ms` RMS so layer dB gains stay consistent."""
    pad = max(1, int(window_ms / 1000.0 * sr))
    peak_rms = float(rms_envelope(np.pad(x, pad), window_ms, sr=sr).max())
    if peak_rms <= 1e-12:
        return x.copy()
    return x * (10.0 ** (db / 20.0) * 0.1 / peak_rms)


def repitch(x: np.ndarray, rate: float) -> np.ndarray:
    """Linearly resample a mono clip by `rate` (> 1 raises pitch, < 1 lowers pitch)."""
    n = max(1, int(len(x) / rate))
    return np.interp(np.arange(n) * rate, np.arange(len(x)), x)


def fit_duration(x: np.ndarray, sec: float, *, sr: int = DEFAULT_SAMPLE_RATE) -> np.ndarray:
    """Trim or zero-pad a 1D/2D audio array to exact duration `sec`."""
    n = max(1, int(sec * sr))
    if len(x) >= n:
        return x[:n]
    pad_width = ((0, n - len(x)),) + ((0, 0),) * (x.ndim - 1)
    return np.pad(x, pad_width)


def mix_layers(*layers: np.ndarray) -> np.ndarray:
    """Sum variable-length 1D layers into a single buffer."""
    if not layers:
        return np.zeros(1, dtype=np.float64)
    out = np.zeros(max(len(layer) for layer in layers), dtype=np.float64)
    for layer in layers:
        out[: len(layer)] += layer
    return out


def soft_saturate(
    x: np.ndarray,
    drive_db: float,
    *,
    hp_hz: float = 28.0,
    oversample: int = 4,
    sr: int = DEFAULT_SAMPLE_RATE,
) -> np.ndarray:
    """Single oversampled asymmetric `tanh` saturator followed by DC/sub-rumble highpass."""
    peak = float(np.abs(x).max())
    if peak <= 1e-12:
        return x.copy()
    driven = x / peak * (10.0 ** (drive_db / 20.0))
    up = signal.resample_poly(driven, oversample, 1)
    shaped = np.tanh(up + 0.1) - np.tanh(0.1)
    down = signal.resample_poly(shaped, 1, oversample)
    return butter_filter(down, "high", hp_hz, order=2, sr=sr)


def cosine_fade(
    x: np.ndarray,
    out_sec: float,
    *,
    in_sec: float = 0.0005,
    sr: int = DEFAULT_SAMPLE_RATE,
) -> np.ndarray:
    """Apply click-free linear fade-in and half-cosine fade-out."""
    y = x.copy()
    shape = (-1,) + (1,) * (y.ndim - 1)
    if out_sec > 0.0:
        n = max(1, min(len(y), int(out_sec * sr)))
        y[-n:] *= (0.5 * (1.0 + np.cos(np.linspace(0.0, np.pi, n)))).reshape(shape)
    if in_sec > 0.0:
        m = max(1, min(len(y), int(in_sec * sr)))
        y[:m] *= np.linspace(0.0, 1.0, m).reshape(shape)
    return y


def shape_decay(
    x: np.ndarray,
    *parts: tuple[float, float],
    floor_db: float = 44.0,
    sr: int = DEFAULT_SAMPLE_RATE,
) -> np.ndarray:
    """Reshape a recording's decay envelope as a sum of `(gain_db, tau_sec)` exponentials."""
    env_fast = rms_envelope(x, 5.0, sr=sr)
    env_mid = rms_envelope(x, 15.0, sr=sr)
    e = np.maximum(env_fast, 0.6 * env_mid)
    t = np.arange(len(x)) / float(sr)
    target = sum((10.0 ** (g / 20.0)) * np.exp(-t / tau) for g, tau in parts)
    gain = np.minimum(target * float(e.max()) / np.maximum(e, 1e-12), 10.0 ** (floor_db / 20.0))
    return x * gain


def cut_transient(
    mono: np.ndarray,
    at_sec: float,
    duration_sec: float,
    *,
    peak: bool = False,
    pre_sec: float = 0.0008,
    search_window_sec: float = 0.06,
    sr: int = DEFAULT_SAMPLE_RATE,
) -> np.ndarray:
    """Extract `duration_sec` anchored on the attack transient near `at_sec`."""
    a = max(0, int((at_sec - search_window_sec) * sr))
    win = np.abs(mono[a : a + int(2.0 * search_window_sec * sr)])
    if len(win) == 0:
        return np.zeros(max(1, int(duration_sec * sr)), dtype=np.float64)
    k = int(win.argmax())
    if not peak:
        onset_hits = np.flatnonzero(win[: k + 1] > win[k] * 0.1)
        if len(onset_hits) > 0:
            k = int(onset_hits[0])
    start = max(0, a + k - int(pre_sec * sr))
    return fit_duration(mono[start:].copy(), duration_sec, sr=sr)


def detick(x: np.ndarray, *, guard_ms: float = 20.0, sr: int = DEFAULT_SAMPLE_RATE) -> np.ndarray:
    """Hold down isolated grit spikes after the initial `guard_ms` attack window."""
    fast = rms_envelope(x, 2.0, sr=sr)
    slow = rms_envelope(x, 40.0, sr=sr)
    g = np.minimum(1.0, 1.4 * slow / np.maximum(fast, 1e-12))
    g[: max(1, int(guard_ms / 1000.0 * sr))] = 1.0
    return x * g


def seamless_loop_fold(
    x: np.ndarray,
    crossfade_sec: float,
    *,
    sr: int = DEFAULT_SAMPLE_RATE,
) -> np.ndarray:
    """Fold the final `crossfade_sec` over the start using an equal-power sin/cos crossfade."""
    n = max(1, min(len(x) // 2, int(crossfade_sec * sr)))
    t = (np.arange(n) / float(n) * np.pi * 0.5).reshape((-1,) + (1,) * (x.ndim - 1))
    out = x[: len(x) - n].copy()
    out[:n] = out[:n] * np.sin(t) + x[len(x) - n :] * np.cos(t)
    return out


# ---------------------------------------------------------------------------
# High-Level Firearm, Footstep & Mechanical Shaping Helpers
# ---------------------------------------------------------------------------


def shape_firearm_shot(
    near_mono: np.ndarray,
    behind_mono: np.ndarray,
    far_mono: np.ndarray,
    sec: float,
    *,
    body: tuple[float, float] = (0.04, 0.10),
    tail: tuple[float, float] = (0.05, 0.12),
    low: float = 0.07,
    gains: tuple[float, float, float, float, float] = (-6.0, 3.0, -2.0, -2.0, -5.0),
    pitch: float = 0.75,
    drive: float = 16.0,
    body_hz: float = 800.0,
    treble: float = 2.0,
    low_hz: float = 150.0,
    sr: int = DEFAULT_SAMPLE_RATE,
) -> np.ndarray:
    """Layer near (body), behind (crack/air), and far (tail + octave-down thump) firearm mics."""
    crack_len = min(len(near_mono), len(behind_mono), int(0.029 * sr))
    b_peak = max(1e-12, float(np.abs(behind_mono).max()))
    n_peak = max(1e-12, float(np.abs(near_mono).max()))
    crack = cosine_fade(
        mix_layers(behind_mono[:crack_len] / b_peak, 0.6 * near_mono[:crack_len] / n_peak),
        0.02,
        sr=sr,
    )
    full = butter_filter(
        shape_decay(fit_duration(repitch(near_mono, pitch), sec, sr=sr), (0.0, body[0]), (-10.0, body[1]), sr=sr),
        "low",
        body_hz,
        sr=sr,
    )
    air = shape_decay(
        butter_filter(behind_mono, "high", 1000.0, sr=sr),
        (0.0, body[0] * 0.7),
        (-13.0, body[1]),
        sr=sr,
    )
    ring = shape_decay(far_mono, (0.0, tail[0]), (-8.0, tail[1]), sr=sr)
    parts = [normalize_rms_window(p, g, sr=sr) for p, g in zip((crack, full, air, ring), gains)]
    top = soft_saturate(butter_filter(mix_layers(*parts), "high", 90.0, order=3, sr=sr), drive, sr=sr)

    # Add sub-thump after the primary saturator so low-frequency waves don't duck mid/high crack.
    thump_src = butter_filter(
        butter_filter(fit_duration(repitch(far_mono, 0.5), sec, sr=sr), "high", 48.0, order=3, sr=sr),
        "low",
        low_hz,
        order=3,
        sr=sr,
    )
    thump = butter_filter(shape_decay(thump_src, (0.0, low), sr=sr), "low", 260.0, sr=sr)
    combined = mix_layers(
        normalize_rms_window(top, 0.0, sr=sr),
        normalize_rms_window(thump, gains[4], sr=sr),
    )
    return cosine_fade(
        biquad_shelf(soft_saturate(combined, 3.0, sr=sr), 5000.0, treble, high=True, sr=sr),
        sec * 0.3,
        sr=sr,
    )


def shape_footstep(
    surface_mono: np.ndarray,
    thud_mono: np.ndarray,
    sec: float,
    *,
    tex_db: float = 0.0,
    thud_db: float = -5.0,
    hp: float = 110.0,
    lp: float = 9000.0,
    soften: float = 0.5,
    high_db: float = 0.0,
    high_hz: float = 2500.0,
    tau: float = 0.09,
    drive: float = 9.0,
    sr: int = DEFAULT_SAMPLE_RATE,
) -> np.ndarray:
    """Combine surface grit texture with low-end boot-weight thud (< 320 Hz)."""
    top = butter_filter(fit_duration(surface_mono, sec, sr=sr), "high", hp, sr=sr)
    if soften > 0.0:
        e = rms_envelope(top, 8.0, sr=sr)
        e_max = max(1e-12, float(e.max()))
        top = top * (np.maximum(e, e_max * 0.03) / e_max) ** (-soften)
    if abs(high_db) > 1e-4:
        top = biquad_shelf(top, high_hz, high_db, high=True, sr=sr)
    top = butter_filter(detick(top, sr=sr), "low", lp, sr=sr)

    weight = butter_filter(
        butter_filter(fit_duration(thud_mono, min(sec, 0.24), sr=sr), "high", 50.0, sr=sr),
        "low",
        320.0,
        order=3,
        sr=sr,
    )
    n = max(1, int(sec * sr))
    y = fit_duration(
        mix_layers(normalize_rms_window(top, tex_db, sr=sr), normalize_rms_window(weight, thud_db, sr=sr)),
        sec,
        sr=sr,
    ) * np.exp(-np.arange(n) / float(sr) / max(1e-3, tau))
    return cosine_fade(soft_saturate(y, drive, sr=sr), sec * 0.4, in_sec=0.004, sr=sr)


def shape_mechanical_click(
    x: np.ndarray,
    *,
    high_cut_db: float = -6.0,
    drive: float = 14.0,
    sr: int = DEFAULT_SAMPLE_RATE,
) -> np.ndarray:
    """Tame sharp metallic clicks so weapon/UI foley doesn't spike as loud as gunfire."""
    shaped = biquad_shelf(x, 4500.0, high_cut_db, high=True, sr=sr)
    e = rms_envelope(shaped, 1.5, sr=sr)
    e_max = max(1e-12, float(e.max()))
    leveled = shaped * (np.maximum(e, e_max * 0.06) / e_max) ** (-0.5)
    return cosine_fade(
        soft_saturate(leveled, drive, sr=sr),
        len(leveled) / float(sr) * 0.4,
        in_sec=0.002,
        sr=sr,
    )


def write_wav_pcm16(
    dest: Path,
    x: np.ndarray,
    *,
    src_sr: int = DEFAULT_SAMPLE_RATE,
    out_sr: int = 44100,
    peak_limit: float = 0.84,
) -> Path:
    """Peak-normalize, resample to `out_sr`, and write a 16-bit PCM WAV file."""
    peak = float(np.abs(x).max())
    scaled = (x / peak * peak_limit) if peak > 1e-12 else x.copy()
    if src_sr != out_sr:
        gcd = int(np.gcd(src_sr, out_sr))
        y = signal.resample_poly(scaled, out_sr // gcd, src_sr // gcd, axis=0)
    else:
        y = scaled
    dest.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(dest), "wb") as wav:
        wav.setnchannels(1 if y.ndim == 1 else int(y.shape[1]))
        wav.setsampwidth(2)
        wav.setframerate(int(out_sr))
        wav.writeframes((np.clip(y, -1.0, 1.0) * 32767.0).astype("<i2").tobytes())
    return dest
