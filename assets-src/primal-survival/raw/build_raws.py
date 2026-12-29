#!/usr/bin/env python3
"""Primal Survival: build the raw WAVs that need more than a straight generator take.

Inputs are the FLAC takes in `raw/takes/`:
- `<clip>-<seed>.flac`: TangoFlux takes. Prompts and seeds are in TAKES below.
- `first-<clip>.flac`: the take that shipped before this recipe existed.

Outputs are `raw/<clip>.wav`, which `yarn audio:build --game primal-survival` compiles. Do not run
`yarn audio:generate --force` on these ids: it would replace a finished raw with a bare take.

Loops are finished here (circular crossfade, seam choice, level) and use `targetLufs: null` in
`audio.json`. With a numeric target the compiler appends a lookahead limiter that delays the clip by
2 ms, which puts a silent gap at every wrap.

Run: .cache/audio-tools/tangoflux/.venv/bin/python assets-src/primal-survival/raw/build_raws.py [id ...]
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
import tempfile
from collections.abc import Callable
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal
from scipy.ndimage import minimum_filter1d

SR = 44100
RAW = Path(__file__).resolve().parent
TAKES_DIR = RAW / "takes"

# Takes made for this recipe (guidance 4.5; 30 steps for seeds 90101 to 90405, otherwise 36).
# Bed, campfire and torch takes reuse the `generator.prompt` of their clip in audio.json.
TAKES: dict[str, tuple[str, float]] = {
    "dino-megalodon-90103": (
        "Huge deep-sea whale-like predator letting out a low guttural bellowing groan underwater, "
        "deep rumbling throaty growl resonating through deep water",
        3.5,
    ),
    "dino-anky-90203": (
        "Massive heavy armored rhinoceros letting out one short gruff low nasal grunt and a heavy "
        "snort, close outdoor recording",
        2.4,
    ),
    "dino-anky-90211 / 90213": (
        "Huge old bull hippopotamus grunting deep and rough two times, wheezing heavy breath, "
        "close dry outdoor recording",
        2.4,
    ),
    "structure-demolish-90301 / 90302 / 90304": (
        "Wooden hut frame cracking and collapsing, heavy timber beams and dry thatch tumbling down "
        "onto dirt ground, short settling debris",
        3.0,
    ),
    "player-land-90401 / 90405": (
        "Single dull soft body landing thud, person jumping down with both boots onto grassy dirt "
        "ground, close dry foley",
        1.6,
    ),
    "player-land-90414": (
        "Heavy boots landing hard on packed dirt with a deep dull thud and a small crunch of "
        "grass, close foley recording",
        1.2,
    ),
    "bow-release-92001": (
        "Close dry recording of a wooden longbow releasing an arrow, thick bowstring twang and "
        "thump with a short airy arrow whoosh",
        1.2,
    ),
    "status-shiver-92013": (
        "Close recording of a person shivering in the cold, shaky trembling breath out and fast "
        "chattering teeth",
        1.6,
    ),
    "dino-eat-crunch-92032": (
        "Close recording of a large animal biting and chewing crunchy food, two loud wet crunches",
        1.4,
    ),
    "dino-dilo-hiss-92042": (
        "Angry lizard hissing loudly at close range, raspy throaty reptile hiss with a rattling "
        "growl",
        1.8,
    ),
    "spear-break-92053": (
        "Thick dry wooden pole snapping in half with a loud crack, splinters falling onto the "
        "ground",
        1.4,
    ),
}


# --- primitives -----------------------------------------------------------------------------


def db(x: float) -> float:
    return 20 * float(np.log10(max(x, 1e-9)))


def amp(d: float) -> float:
    return float(10 ** (d / 20))


def take(name: str, mono: bool = False) -> np.ndarray:
    x, sr = sf.read(TAKES_DIR / f"{name}.flac", always_2d=True)
    if sr != SR:
        x = signal.resample_poly(x, SR, sr, axis=0)
    if mono:
        return x.mean(1)
    return x if x.shape[1] == 2 else np.repeat(x, 2, axis=1)


def filt(x: np.ndarray, kind: str, hz: float, order: int = 2) -> np.ndarray:
    return signal.sosfiltfilt(signal.butter(order, hz, kind, fs=SR, output="sos"), x, axis=0)


def hp(x: np.ndarray, hz: float, order: int = 2) -> np.ndarray:
    return filt(x, "hp", hz, order)


def lp(x: np.ndarray, hz: float, order: int = 2) -> np.ndarray:
    return filt(x, "lp", hz, order)


def loudness(x: np.ndarray, tile_to: float = 0.0) -> float:
    """Integrated LUFS (ffmpeg ebur128). Short clips are repeated up to `tile_to` seconds."""
    k = max(1, int(np.ceil(tile_to * SR / len(x))))
    with tempfile.NamedTemporaryFile(suffix=".wav") as tmp:
        sf.write(tmp.name, np.concatenate([x] * k), SR, subtype="FLOAT")
        out = subprocess.run(
            ["ffmpeg", "-hide_banner", "-nostats", "-i", tmp.name]
            + ["-af", "ebur128", "-f", "null", "-"],
            capture_output=True,
            text=True,
            check=True,
        ).stderr
    return float(re.findall(r"I:\s+(-?[\d.]+) LUFS", out)[-1])


def limit(x: np.ndarray, ceiling_db: float, hold_ms: float = 1.5, rel_ms: float = 40) -> np.ndarray:
    """Zero-latency offline peak limiter: the gain dips smoothly before and after each peak."""
    peak = np.abs(x) if x.ndim == 1 else np.abs(x).max(1)
    need = np.minimum(1.0, amp(ceiling_db) / np.maximum(peak, 1e-9))
    size = int(SR * hold_ms / 1000) * 2 + 1
    g = minimum_filter1d(need, size)
    # Exponential release in dB, then smooth over the hold window so the gain has no corners.
    coeff = float(np.exp(-1 / (SR * rel_ms / 1000)))
    gdb = 20 * np.log10(g)
    out = np.empty_like(gdb)
    state = 0.0
    for i, v in enumerate(gdb):
        state = v if v < state else state * coeff
        out[i] = min(state, v)
    win = np.hanning(size)
    smooth = np.convolve(np.pad(out, size // 2, mode="edge"), win / win.sum(), mode="valid")
    gain = 10 ** (np.minimum(smooth, 0) / 20)
    return x * (gain if x.ndim == 1 else gain[:, None])


def ride(x: np.ndarray, amount: float, window_s: float, circular: bool = False) -> np.ndarray:
    """Slow level ride: pulls the RMS envelope toward its mean by `amount` (0 to 1)."""
    p = (x**2).mean(1) if x.ndim == 2 else x**2
    n = int(window_s * SR)
    win = np.hanning(n)
    pad = np.pad(p, n // 2, mode="wrap" if circular else "reflect")
    env = signal.fftconvolve(pad, win / win.sum(), mode="same")[n // 2 : n // 2 + len(p)]
    e = 10 * np.log10(np.maximum(env, 1e-12))
    g = 10 ** ((np.median(e) - e) * amount / 20)
    return x * (g[:, None] if x.ndim == 2 else g)


# --- loops ----------------------------------------------------------------------------------


def circular(fn: Callable[[np.ndarray], np.ndarray], x: np.ndarray) -> np.ndarray:
    """Apply `fn` as if the loop had always been playing, so filters leave no edge at the wrap."""
    n = len(x)
    return fn(np.concatenate([x, x, x]))[n : 2 * n]


def make_loop(x: np.ndarray, seconds: float, fade: float) -> np.ndarray:
    """Equal-power crossfade of the tail into the head. out[-1] and out[0] are neighbours in x."""
    n, f = int(seconds * SR), int(fade * SR)
    assert len(x) >= n + f, (len(x) / SR, seconds, fade)
    out = x[:n].copy()
    t = np.linspace(0, np.pi / 2, f)[:, None]
    out[:f] = x[:f] * np.sin(t) + x[n : n + f] * np.cos(t)
    return out


def best_seam(x: np.ndarray, window_s: float = 0.5) -> np.ndarray:
    """Rotate the loop so the wrap sits where level is even on both sides and samples are flat."""
    p = (x**2).mean(1)
    n, w = len(x), int(window_s * SR)
    s = int(0.05 * SR)
    c = np.concatenate([[0], np.cumsum(np.concatenate([p, p, p]))])
    best, best_cost = 0, np.inf
    for i in range(0, n, 64):
        j = i + n
        level = abs(10 * np.log10((c[j + w] - c[j]) / (c[j] - c[j - w]) + 1e-12))
        near = abs(10 * np.log10((c[j + s] - c[j]) / (c[j] - c[j - s]) + 1e-12))
        quiet = np.sqrt((c[j + s] - c[j - s]) / (2 * s)) / np.sqrt(p.mean())
        cost = level + 0.5 * near + quiet
        if cost < best_cost:
            best, best_cost = i, cost
    # Settle on the smallest sample near the chosen point.
    span = np.arange(best, best + 400) % n
    best = int(span[np.argmin(np.abs(x[span]).max(1) + np.abs(x[span] - x[span - 1]).max(1))])
    return np.roll(x, -best, axis=0)


def finish_loop(x: np.ndarray, lufs: float, peak_db: float = -3.5, seam: bool = True) -> np.ndarray:
    lufs += LAME_LOSS_DB
    for _ in range(3):
        x = x * amp(lufs - loudness(np.concatenate([x, x])))
        x = circular(lambda y: limit(y, peak_db), x)
    x = x * amp(lufs - loudness(np.concatenate([x, x])))
    return best_seam(x) if seam else x


def shaped_noise(
    seconds: float, seed: int, curve: list[tuple[float, float]], width: float
) -> np.ndarray:
    """Stereo noise that is periodic over `seconds`. `curve` is (Hz, dB) points on a log axis."""
    n = int(seconds * SR)
    rng = np.random.default_rng(seed)
    f = np.fft.rfftfreq(n, 1 / SR)
    hz, level = zip(*curve)
    mag = 10 ** (np.interp(np.log(np.maximum(f, 1)), np.log(hz), level) / 20)
    mag[f < 20] = 0

    def one() -> np.ndarray:
        spec = mag * (rng.standard_normal(len(f)) + 1j * rng.standard_normal(len(f)))
        y = np.fft.irfft(spec, n)
        return y / np.sqrt((y**2).mean())

    mid, left, right = one(), one(), one()
    return np.stack([mid + width * left, mid + width * right], 1) / np.sqrt(1 + width**2)


def swell(seconds: float, seed: int, depth_db: float, cycles: int, lag_s: float = 0) -> np.ndarray:
    """Slow periodic gain curve built from whole cycles per loop."""
    rng = np.random.default_rng(seed)
    t = np.arange(int(seconds * SR)) / SR - lag_s
    y = sum(
        np.sin(2 * np.pi * k * t / seconds + rng.uniform(0, 2 * np.pi)) / k**0.5
        for k in range(1, cycles + 1)
    )
    return (10 ** (depth_db * y / np.abs(y).max() / 20))[:, None]


def unit(x: np.ndarray) -> np.ndarray:
    return x / np.sqrt((x**2).mean())


BED = 22.0
# libmp3lame scales its input by 0.95 at these bitrates.
LAME_LOSS_DB = 0.45


def bed(name: str, low: float, high: float, even: float, window: float = 2.0) -> np.ndarray:
    x = take(name)[int(0.3 * SR) :]
    x = lp(hp(x, low, 3), high)
    return make_loop(ride(x, even, window), BED, 2.5)


def amb_beach_waves() -> np.ndarray:
    return finish_loop(bed("amb-beach-waves-91003", 60, 4800, 0.45, 4.0), -24)


def amb_jungle_day() -> np.ndarray:
    # 91104 carries the faint bird calls, 91102 the steady leaves.
    a = bed("amb-jungle-day-91102", 90, 4800, 0.5)
    b = bed("amb-jungle-day-91104", 160, 4800, 0.5)
    x = unit(a) + 0.6 * np.roll(unit(b), 7 * SR, 0)
    # Tilt the leaves toward the warmth of the ARK biome reference, then let the breeze move.
    low = circular(lambda y: lp(y, 420, 1), x)
    x = low * swell(BED, 31, 1.5, 3) + 0.42 * (x - low) * swell(BED, 32, 4.0, 5)
    return finish_loop(x, -24, -12)


def amb_jungle_night() -> np.ndarray:
    return finish_loop(bed("amb-jungle-night-91203", 80, 4200, 0.5), -24)


def amb_rain_storm() -> np.ndarray:
    return finish_loop(bed("amb-rain-storm-91301", 90, 7500, 0.7), -23, -6)


def amb_highland_wind() -> np.ndarray:
    """Seven of eight generated wind takes flutter like a microphone in wind (3.5 to 5.1 dB between
    50 ms windows; the ARK ambience reference has 1.2 dB) and the eighth is two bursts over near
    silence. So the body is shaped noise with slow gusts, and a steady leaf take adds texture."""
    low = shaped_noise(BED, 1, [(40, -14), (90, 0), (200, 0), (420, -16), (1500, -60)], 0.5)
    mid = shaped_noise(BED, 2, [(120, -30), (280, -4), (450, 0), (700, -6), (2500, -50)], 0.8)
    air = shaped_noise(BED, 3, [(400, -40), (900, -3), (1500, 0), (3500, -16), (8000, -60)], 1.0)
    wind = low * swell(BED, 11, 3.0, 4) + 0.75 * mid * swell(BED, 11, 5.0, 4, 0.35)
    wind = wind + 0.16 * air * swell(BED, 11, 6.5, 4, 0.7)
    grass = bed("amb-jungle-day-91104", 220, 4200, 0.5)
    return finish_loop(unit(wind) + 0.3 * unit(grass[::-1]), -24)


def amb_underwater() -> np.ndarray:
    """The generated takes jump 22 to 31 dB from second to second. A steady pressure rumble carries
    the level and the take supplies the bubbles and movement."""
    deep = shaped_noise(BED, 21, [(28, -10), (55, 0), (110, -3), (260, -18), (700, -50)], 0.4)
    wash = shaped_noise(BED, 22, [(90, -24), (240, 0), (420, -4), (900, -34)], 0.8)
    body = deep * swell(BED, 23, 2.0, 3) + 0.45 * wash * swell(BED, 24, 3.5, 5)
    life = bed("amb-underwater-91401", 60, 750, 0.85, 0.8)
    life = circular(lambda y: limit(y, -20), unit(life) * amp(-20))
    return finish_loop(unit(body) + 0.55 * unit(life), -22)


def fire(a: str, b: str, low: float, high: float, blend: float) -> np.ndarray:
    parts = []
    for name in (a, b):
        x = lp(hp(take(name)[int(0.3 * SR) :], low, 3), high)
        parts.append(unit(make_loop(ride(x, 0.6, 1.5), 13.0, 1.2)))
    return parts[0] + blend * np.roll(parts[1], int(5.3 * SR), 0)


def loop_campfire() -> np.ndarray:
    return finish_loop(fire("loop-campfire-93001", "loop-campfire-93004", 110, 4800, 0.8), -23, -4)


def loop_torch_flame() -> np.ndarray:
    x = fire("loop-torch-flame-93103", "loop-torch-flame-93102", 140, 4200, 0.6)
    return finish_loop(x, -23, -5)


def loop_obelisk_hum() -> np.ndarray:
    x = lp(hp(take("first-loop-obelisk-hum")[int(0.3 * SR) :], 35), 4000)
    return finish_loop(make_loop(ride(x, 0.6, 1.5), 7.4, 1.2), -22)


def loop_heartbeat() -> np.ndarray:
    """The take beats irregularly, so one clean thump is placed on a steady lub-dub grid."""
    x = lp(hp(take("first-loop-heartbeat"), 30), 450)
    at = int(1.16 * SR) + int(np.argmax(np.abs(x[int(1.16 * SR) : int(1.36 * SR)]).max(1)))
    pre, post = int(0.09 * SR), int(0.21 * SR)
    thump = unit(x[at - pre : at + post] * signal.windows.tukey(pre + post, 0.6)[:, None])
    n = int(2.28 * SR)
    out = np.zeros((n, 2))
    for beat, trim in enumerate((0.0, -0.6, -0.3)):
        for offset, level, rate in ((0.12, trim, 1.0), (0.39, trim - 3.5, 1.12)):
            y = signal.resample(thump, int(len(thump) / rate)) * amp(level)
            start = int((beat * 0.76 + offset) * SR) - pre
            out[np.arange(start, start + len(y)) % n] += y
    return finish_loop(out, -18, -4, seam=False)


# --- one-shots ------------------------------------------------------------------------------


def cut(x: np.ndarray, start: float, end: float, fade_in: float, fade_out: float) -> np.ndarray:
    y = x[int(start * SR) : int(end * SR)].copy()
    i, o = max(1, int(fade_in * SR)), max(1, int(fade_out * SR))
    y[:i] *= np.sin(np.linspace(0, np.pi / 2, i)) ** 2
    y[-o:] *= np.cos(np.linspace(0, np.pi / 2, o)) ** 2
    return y


def mix(*layers: tuple[float, float, np.ndarray]) -> np.ndarray:
    """Sum (start seconds, gain dB, samples). Each layer is first scaled to a peak of 1."""
    n = max(int(at * SR) + len(y) for at, _, y in layers)
    out = np.zeros(n)
    for at, gain, y in layers:
        i = int(at * SR)
        out[i : i + len(y)] += y / np.abs(y).max() * amp(gain)
    return out


def pitch(x: np.ndarray, rate: float) -> np.ndarray:
    return signal.resample(x, int(len(x) / rate))


def shelf(x: np.ndarray, hz: float, gain_db: float) -> np.ndarray:
    return x + (amp(gain_db) - 1) * hp(x, hz, 1)


def squash(x: np.ndarray, amount: float, window_s: float = 0.03) -> np.ndarray:
    """Even out a decay without lifting anything more than 24 dB below the loudest moment."""
    n = int(window_s * SR)
    win = np.hanning(n)
    env = np.sqrt(np.maximum(np.convolve(x**2, win / win.sum(), mode="same"), 0))
    e = np.maximum(env / env.max(), amp(-24))
    return x * e**-amount


def dense(x: np.ndarray, lufs: float, max_cut_db: float = 7.0, pad: bool = False) -> np.ndarray:
    """Lower single peaks until the clip can reach `lufs` under the compiler's -2 dB peak ceiling.

    The compiler levels clips under 1.2 s by RMS, which leaves low-pitched ones 2 to 3 dB quiet.
    `pad` adds silence up to 1.25 s so they take the LUFS path instead.
    """
    if pad:
        x = np.pad(x, (0, max(0, int(1.25 * SR) - len(x))))
    y = x / np.abs(x).max()
    for step in np.arange(0, max_cut_db + 0.01, 0.5):
        y = limit(x / np.abs(x).max(), -step, 0.7, 25)
        if loudness(y, 0.8) - db(np.abs(y).max()) >= lufs + 2.6:
            break
    print(f"    peaks lowered {step:.1f} dB")
    return y / np.abs(y).max() * amp(-3)


def dino_megalodon() -> np.ndarray:
    x = hp(take("dino-megalodon-90103", True), 38)
    # Lift the 300 to 1200 Hz harmonics so the call survives small speakers.
    x = shelf(ride(x, 0.35, 0.3), 330, 9)
    return dense(cut(x, 0.75, 2.95, 0.09, 0.75), -16)


def dino_anky() -> np.ndarray:
    grunt = take("dino-anky-90213", True)
    snort = take("dino-anky-90211", True)
    weight = take("dino-anky-90203", True)
    x = mix(
        (0.0, 0, pitch(cut(grunt, 0.80, 1.30, 0.02, 0.14), 0.88)),
        (0.0, -7, pitch(cut(weight, 0.645, 1.15, 0.01, 0.3), 0.9)),
        (0.60, -2, pitch(cut(snort, 1.60, 1.80, 0.015, 0.06), 0.72)),
        (0.60, -10, cut(weight, 0.65, 1.1, 0.01, 0.3)),
    )
    # Same small-speaker lift as the Megalodon, one octave of grit above the chest tone.
    return dense(shelf(hp(x, 42), 380, 9), -16, pad=True)


def structure_demolish() -> np.ndarray:
    a, b = take("structure-demolish-90304", True), take("structure-demolish-90301", True)
    thatch = hp(take("structure-demolish-90302", True), 700)
    x = mix(
        (0.0, 0, cut(a, 1.18, 1.72, 0.002, 0.2)),
        (0.17, -2, cut(b, 1.835, 2.70, 0.01, 0.4)),
        (0.30, -4, cut(thatch, 2.74, 2.99, 0.02, 0.12)),
        (0.62, -5, cut(a, 1.865, 2.42, 0.002, 0.25)),
        (1.13, -10, cut(a, 2.50, 2.95, 0.002, 0.3)),
    )
    return dense(shelf(hp(x, 45), 2200, 8), -16)


def player_land() -> np.ndarray:
    body, thud = take("player-land-90405", True), take("player-land-90401", True)
    grass = hp(take("player-land-90414", True), 500)
    x = mix(
        (0.0, 0, cut(body, 1.10, 1.30, 0.004, 0.12)),
        (0.0, -2, lp(cut(thud, 0.765, 0.95, 0.006, 0.1), 400)),
        (0.03, -9, cut(grass, 0.31, 0.62, 0.01, 0.2)),
    )
    return dense(squash(hp(x, 40), 0.3), -17, 9, pad=True)


def bow_release() -> np.ndarray:
    twang, snap = take("bow-release-92001", True), hp(take("first-bow-release", True), 500)
    at = 0.60 + np.argmax(np.abs(twang[int(0.60 * SR) : int(0.80 * SR)])) / SR
    crack = 0.65 + np.argmax(np.abs(snap[int(0.65 * SR) : int(0.80 * SR)])) / SR
    x = mix(
        (0.0, -7, hp(cut(twang, at - 0.006, at + 0.27, 0.002, 0.16), 140)),
        (0.0, 0, cut(snap, crack - 0.006, crack + 0.09, 0.002, 0.06)),
        (0.015, -11, cut(snap, crack + 0.13, crack + 0.36, 0.03, 0.14)),
    )
    return dense(squash(x, 0.3), -16, 12)


def status_shiver() -> np.ndarray:
    x = hp(take("status-shiver-92013", True), 220)
    return dense(cut(x, 0.004, 0.80, 0.02, 0.10), -19)


def drink_water() -> np.ndarray:
    return dense(cut(hp(take("first-drink-water", True), 130), 0, 0.65, 0.003, 0.08), -17, 14)


def dino_eat_crunch() -> np.ndarray:
    x = hp(take("dino-eat-crunch-92032", True), 170)
    x = mix(
        (0.0, 0, cut(x, 0.305, 0.50, 0.004, 0.06)),
        (0.15, -1, cut(x, 0.525, 0.72, 0.05, 0.06)),
        (0.32, -2, cut(x, 0.825, 1.02, 0.04, 0.12)),
    )
    return dense(squash(x, 0.45), -18, 11)


def dino_dilo_hiss() -> np.ndarray:
    call = hp(take("first-dino-dilo-hiss", True), 260)[int(0.58 * SR) : int(1.32 * SR)]
    air = hp(take("dino-dilo-hiss-92042", True), 900)[int(0.4 * SR) :][: len(call)]
    t = np.arange(len(call)) / SR
    shape = np.minimum(t / 0.09, 1) * np.exp(-np.maximum(t - 0.28, 0) / 0.2)
    throat = 0.72 + 0.28 * np.sin(2 * np.pi * 34 * t)
    call = unit(ride(call, 0.35, 0.12))
    x = lp(call + 0.5 * unit(air * shape * throat), 7500, 1)
    return dense(cut(x, 0, 0.74, 0.012, 0.16), -16, 9)


def spear_break() -> np.ndarray:
    snap, debris = take("first-spear-break", True), take("spear-break-92053", True)
    x = mix(
        (0.0, 0, cut(snap, 0.286, 0.56, 0.002, 0.16)),
        (0.004, -11, cut(debris, 0.605, 0.74, 0.003, 0.08)),
        (0.17, -18, shelf(cut(debris, 0.79, 0.90, 0.003, 0.06), 1500, 6)),
        (0.28, -21, shelf(cut(debris, 0.93, 1.12, 0.003, 0.12), 1500, 6)),
    )
    return dense(squash(shelf(hp(x, 100), 2500, 5), 0.3), -15, 11)


def stinger_dawn() -> np.ndarray:
    # One struck low note, a short run above it, and the ring-out up to the next strike.
    x = shelf(take("first-stinger-dawn"), 1400, 9)
    at = int(5.0 * SR) + int(np.argmax(np.abs(x[int(5.0 * SR) : int(5.5 * SR)]).max(1)))
    y = x[at - int(0.012 * SR) : int(7.86 * SR)].copy()
    n, i, o = len(y), int(0.008 * SR), int(1.3 * SR)
    y[:i] *= np.linspace(0, 1, i)[:, None]
    y[n - o :] *= (np.cos(np.linspace(0, np.pi / 2, o)) ** 2)[:, None]
    return limit(y / np.abs(y).max(), -3) * amp(-1)


def dino_parasaur() -> np.ndarray:
    x = shelf(hp(take("first-dino-parasaur", True), 85), 3500, 2)
    return dense(cut(x, 1.028, 2.10, 0.008, 0.40), -16, pad=True)


def dino_ptera() -> np.ndarray:
    x = hp(take("first-dino-ptera", True), 220)
    return dense(cut(x, 1.20, 1.985, 0.015, 0.16), -16)


def tighten(
    clip: str,
    start: float | None,
    length: float,
    low: float,
    lufs: float,
    high_shelf: float = 0,
    fade_in: float = 0.001,
    fade_out: float = 0.04,
    max_cut_db: float = 7.0,
    pad: bool = False,
) -> Callable[[], np.ndarray]:
    """Same take, same cut: only stray peaks come down so the clip can reach its target."""

    def build() -> np.ndarray:
        x = hp(take(f"first-{clip}", True), low)
        if high_shelf:
            x = shelf(x, 3500, high_shelf)
        # With no start given, begin 3 ms before the first sample over -42 dBFS.
        at = start if start is not None else max(0.0, np.argmax(np.abs(x) > amp(-42)) / SR - 0.003)
        return dense(cut(x, at, min(at + length, len(x) / SR), fade_in, fade_out), lufs, max_cut_db, pad)

    return build


def harvest_carcass() -> np.ndarray:
    # The chop lands 90 ms before the take ends, so pad it instead of leaving 40 ms of lead-in.
    chop = tighten("harvest-carcass", 1.112, 0.09, 75, -16, fade_out=0.03)()
    return np.pad(chop, (0, int(0.03 * SR)))


BUILDERS: dict[str, Callable[[], np.ndarray]] = {
    "amb-beach-waves": amb_beach_waves,
    "amb-jungle-day": amb_jungle_day,
    "amb-jungle-night": amb_jungle_night,
    "amb-highland-wind": amb_highland_wind,
    "amb-rain-storm": amb_rain_storm,
    "amb-underwater": amb_underwater,
    "loop-campfire": loop_campfire,
    "loop-torch-flame": loop_torch_flame,
    "loop-obelisk-hum": loop_obelisk_hum,
    "loop-heartbeat": loop_heartbeat,
    "dino-megalodon": dino_megalodon,
    "dino-anky": dino_anky,
    "structure-demolish": structure_demolish,
    "player-land": player_land,
    "bow-release": bow_release,
    "status-shiver": status_shiver,
    "drink-water": drink_water,
    "dino-eat-crunch": dino_eat_crunch,
    "dino-dilo-hiss": dino_dilo_hiss,
    "spear-break": spear_break,
    "stinger-dawn": stinger_dawn,
    "dino-parasaur": dino_parasaur,
    "dino-ptera": dino_ptera,
    "dino-ko-thud": tighten("dino-ko-thud", 0, 0.88, 32, -15, fade_out=0.06, pad=True),
    "dino-stomp-light": tighten("dino-stomp-light", 0.02, 0.26, 60, -17, max_cut_db=9),
    "dino-saddle-mount": tighten("dino-saddle-mount", None, 0.48, 100, -17, fade_in=0.004),
    "harvest-wood-1": tighten("harvest-wood-1", 0.3, 0.44, 65, -16),
    "harvest-wood-2": tighten("harvest-wood-2", 1.09, 0.4, 65, -16, 8),
    "harvest-stone-1": tighten("harvest-stone-1", 0.102, 0.43, 110, -16),
    "harvest-stone-2": tighten("harvest-stone-2", 0.2, 0.28, 110, -16, max_cut_db=8),
    "harvest-bush": tighten("harvest-bush", 0, 0.38, 150, -16, fade_in=0.004, max_cut_db=11),
    "harvest-carcass": harvest_carcass,
    "harvest-tree-fall": tighten("harvest-tree-fall", 0.365, 1.75, 35, -15, fade_out=0.25),
    "slingshot-fire": tighten("slingshot-fire", 0.088, 0.2, 140, -17),
    "club-bonk": tighten("club-bonk", 0.72, 0.38, 40, -15, 6),
    "craft-complete": tighten("craft-complete", 1.047, 0.41, 120, -16, 4.5, fade_out=0.06, max_cut_db=9),
    "build-snap": tighten("build-snap", 0.62, 0.5, 55, -16),
    "torch-ignite": tighten("torch-ignite", None, 0.65, 90, -17, 1.5, 0.004, 0.05),
    "water-submerge": tighten("water-submerge", 0, 0.72, 55, -15, fade_in=0.004, fade_out=0.06),
    "step-swim-1": tighten("step-swim-1", 0, 0.34, 90, -18, fade_in=0.004),
    "hit-flesh": tighten("hit-flesh", 0, 0.34, 45, -16),
    "beacon-chime": tighten("beacon-chime", None, 1.4, 80, -16, fade_in=0.012, fade_out=0.12),
    "dino-stego": tighten("dino-stego", 0, 1.04, 45, -16, fade_in=0.005, fade_out=0.065, pad=True),
    "whistle-follow": tighten("whistle-follow", 0.15, 0.62, 700, -17, 1.5, 0.012, 0.08),
}


# LUFS after the trim and crossfade that audio.json asks the compiler for.
MUSIC_LUFS = {"music-title": -20, "music-combat": -19, "music-obelisk": -21, "music-boss": -19}


def level_music(clip: str) -> None:
    """Scale the full-length ACE-Step raw in place. Running it twice changes nothing."""
    entry = next(
        c for c in json.loads((RAW.parent / "audio.json").read_text())["clips"] if c["id"] == clip
    )
    x, sr = sf.read(RAW / f"{clip}.wav", always_2d=True)
    y = signal.resample_poly(x, SR, sr, axis=0) if sr != SR else x
    start = int(entry.get("trimStartSec", 0) * SR)
    y = y[start : start + int(entry["maxDurationSec"] * SR)]
    f = int(entry["loopCrossfadeMs"] / 1000 * SR)
    ramp = np.linspace(0, 1, f)[:, None]
    looped = np.concatenate([y[f:-f], y[-f:] * (1 - ramp) + y[:f] * ramp])
    change = MUSIC_LUFS[clip] + LAME_LOSS_DB - loudness(looped)
    print(f"    level {change:+.2f} dB")
    if abs(change) > 0.12:
        assert np.abs(x[start:]).max() * amp(change) < 1, clip
        sf.write(RAW / f"{clip}.wav", np.clip(x * amp(change), -1, 1), sr, subtype="PCM_16")


def main(only: list[str]) -> None:
    for clip in only or [*BUILDERS, *MUSIC_LUFS]:
        print(clip)
        if clip in MUSIC_LUFS:
            level_music(clip)
            continue
        y = BUILDERS[clip]()
        assert np.isfinite(y).all() and np.abs(y).max() < 1, clip
        sf.write(RAW / f"{clip}.wav", y, SR, subtype="PCM_16")


if __name__ == "__main__":
    main(sys.argv[1:])
