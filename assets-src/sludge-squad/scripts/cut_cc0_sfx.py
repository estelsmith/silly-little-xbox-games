#!/usr/bin/env python3
"""Cut every recorded (non-generated) Sludge Squad sound from its CC0 source recording.

One recipe per clip group, no band matching and no synthesised layers: every sample in the output
comes from a recording. The steps are cut -> decay envelope -> layer -> gentle EQ -> one saturator
-> fade. Loudness is set later by `yarn audio:build` (`targetMomentaryLufs` in audio.json).

    uv run --with numpy --with scipy assets-src/sludge-squad/scripts/cut_cc0_sfx.py [clip-id-prefix ...]

Sources download once into .cache/audio-sources/sludge-squad/ (gitignored). Licences are listed in
assets-src/sludge-squad/README.md. Freesound files are the site's public high-quality previews.
"""

from __future__ import annotations

import argparse
import io
import os
import shutil
import subprocess
import urllib.parse
import urllib.request
import wave
import zipfile
from functools import lru_cache
from pathlib import Path

import numpy as np
from scipy import signal

SR = 48000
ROOT = Path(__file__).resolve().parents[3]
CACHE = ROOT / ".cache" / "audio-sources" / "sludge-squad"
OUT = ROOT / "assets-src" / "sludge-squad" / "audio"

# --- Sources -------------------------------------------------------------------------------------
# Free Firearm Sound Library (CC0-1.0): the file letter identifies the gun folder.
GUN_REPO = "https://raw.githubusercontent.com/buddingmonkey/FreeFirearmsSFXLibrary/main/"
GUN_DIRS = {
    "C": "AK-47", "D": "AR-15", "H": "Charles Daly", "K": "Model 12", "M": "Mosin Nagant",
    "N": "Mossberg", "O": "Nova", "P": "PPSh", "V": "Smith & Wesson 642", "W": "Tikka",
}  # fmt: skip
# Freesound id -> preview path stem (all CC0-1.0, checked on each sound page).
FREESOUND = {
    "147261": "147/147261_2631402",
    "149454": "149/149454_221578",
    "210102": "210/210102_3278936",
    "213977": "213/213977_2214631",
    "241190": "241/241190_2659425",
    "243614": "243/243614_260969",
    "365574": "365/365574_5463915",
    "403050": "403/403050_338690",
    "435656": "435/435656_2347916",
    "437004": "437/437004_8031303",
    "452633": "452/452633_612689",
    "478155": "478/478155_2554042",
    "528834": "528/528834_11537497",
    "546759": "546/546759_9250976",
    "554655": "554/554655_7990256",
    "558477": "558/558477_9250976",
    "574386": "574/574386_97550",
    "574412": "574/574412_97550",
    "614291": "614/614291_1056843",
    "641046": "641/641046_11537497",
    "651534": "651/651534_2396512",
    "699699": "699/699699_11537497",
    "735343": "735/735343_13973196",
    "748274": "748/748274_12846320",
    "777607": "777/777607_6921828",
    "802068": "802/802068_5287430",
    "816760": "816/816760_6921828",
    "840628": "840/840628_16682330",
    "846017": "846/846017_13649189",
    "872226": "872/872226_19256798",
    "881278": "881/881278_19512113",
}
# OpenGameArt zip packs (all CC0-1.0).
OGA = {
    "swishes": "swishes.zip",
    "slime": "water-splash-slime-sfx.zip",
    "winch": "winch.zip",
}


def fetch(url: str, dest: Path) -> Path:
    if not dest.exists():
        dest.parent.mkdir(parents=True, exist_ok=True)
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=120) as res:
            dest.write_bytes(res.read())
    return dest


def source_path(ref: str) -> Path:
    kind, _, name = ref.rpartition(":")
    if kind == "fs":
        url = f"https://cdn.freesound.org/previews/{FREESOUND[name]}-hq.ogg"
        return fetch(url, CACHE / "freesound" / f"{name}.ogg")
    if kind in OGA:
        pack = fetch(f"https://opengameart.org/sites/default/files/{OGA[kind]}", CACHE / OGA[kind])
        dest = CACHE / kind / f"{name.replace('/', '_')}.wav"
        if not dest.exists():
            with zipfile.ZipFile(pack) as archive:
                member = next(m for m in archive.namelist() if m.endswith(name) and "MACOSX" not in m)
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(io.BytesIO(archive.read(member)).getvalue())
        return dest
    prepared = name.endswith("P")
    folder = ("Prepared SFX/" if prepared else "Master Tracks/") + GUN_DIRS[name[0]]
    return fetch(GUN_REPO + urllib.parse.quote(f"{folder}/{name}.wav"), CACHE / "guns" / f"{name}.wav")


@lru_cache(maxsize=48)
def load(ref: str) -> np.ndarray:
    ffmpeg = os.environ.get("FFMPEG_BIN") or shutil.which("ffmpeg") or "ffmpeg"
    cmd = [ffmpeg, "-v", "error", "-i", str(source_path(ref)), "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"]
    raw = subprocess.run(cmd, capture_output=True, check=True).stdout
    return np.frombuffer(raw, "<f4").astype(np.float64).reshape(-1, 2)


# --- Small DSP kit ---------------------------------------------------------------------------------
def env(x: np.ndarray, ms: float) -> np.ndarray:
    n = max(1, int(ms / 1000 * SR))
    return np.sqrt(np.convolve(x**2, np.ones(n) / n, "same") + 1e-14)


def filt(x: np.ndarray, kind: str, hz: float, order: int = 2) -> np.ndarray:
    return signal.sosfilt(signal.butter(order, hz, kind, fs=SR, output="sos"), x, axis=0)


def shelf(x: np.ndarray, hz: float, db: float, high: bool) -> np.ndarray:
    a, w = 10 ** (db / 40), 2 * np.pi * hz / SR
    c, r, m = np.cos(w), np.sqrt(2 * a) * np.sin(w), -1 if high else 1
    b = [a * ((a + 1) - m * (a - 1) * c + r), 2 * m * a * ((a - 1) - m * (a + 1) * c), a * ((a + 1) - m * (a - 1) * c - r)]
    d = [(a + 1) + m * (a - 1) * c + r, -2 * m * ((a - 1) + m * (a + 1) * c), (a + 1) + m * (a - 1) * c - r]
    return signal.lfilter(np.array(b) / d[0], np.array(d) / d[0], x, axis=0)


def level(x: np.ndarray, db: float = 0.0) -> np.ndarray:
    """Set the loudest 50 ms RMS so layer gains below mean the same thing for every source."""
    return x * 10 ** (db / 20) * 0.1 / env(np.pad(x, 2400), 50).max()


def repitch(x: np.ndarray, rate: float) -> np.ndarray:
    n = int(len(x) / rate)
    return np.interp(np.arange(n) * rate, np.arange(len(x)), x)


def fit(x: np.ndarray, sec: float) -> np.ndarray:
    n = int(sec * SR)
    return x[:n] if len(x) >= n else np.pad(x, (0, n - len(x)))


def mix(*layers: np.ndarray) -> np.ndarray:
    out = np.zeros(max(map(len, layers)))
    for layer in layers:
        out[: len(layer)] += layer
    return out


def saturate(x: np.ndarray, drive_db: float) -> np.ndarray:
    y = signal.resample_poly(x / np.abs(x).max() * 10 ** (drive_db / 20), 4, 1)
    return filt(signal.resample_poly(np.tanh(y + 0.1) - np.tanh(0.1), 1, 4), "high", 28)


def fade(x: np.ndarray, out_sec: float, in_sec: float = 0.0005) -> np.ndarray:
    y = x.copy()
    shape = (-1,) + (1,) * (y.ndim - 1)
    n, m = max(1, min(len(y), int(out_sec * SR))), max(1, int(in_sec * SR))
    y[-n:] *= (0.5 * (1 + np.cos(np.linspace(0, np.pi, n)))).reshape(shape)
    y[:m] *= np.linspace(0, 1, m).reshape(shape)
    return y


def decay(x: np.ndarray, *parts: tuple[float, float], floor_db: float = 44.0) -> np.ndarray:
    """Give a recording a chosen decay: sum of (level dB, time constant s). A real gunshot is a 3 ms
    spike 20 dB over its body; without this the body is inaudible and only a click remains."""
    e = np.maximum(env(x, 5), 0.6 * env(x, 15))
    t = np.arange(len(x)) / SR
    target = sum(10 ** (g / 20) * np.exp(-t / tau) for g, tau in parts)
    return x * np.minimum(target * e.max() / e, 10 ** (floor_db / 20))


def cut(ref: str, at: float, sec: float, ch: int = 0, peak: bool = False, pre: float = 0.0008) -> np.ndarray:
    """Cut `sec` seconds starting at the attack found within 60 ms of `at`. `peak` starts at the
    loudest sample instead (far microphones hear the bullet crack ~20 ms before the blast)."""
    x = load(ref)[:, ch]
    a = max(0, int((at - 0.06) * SR))
    win = np.abs(x[a : a + int(0.12 * SR)])
    k = int(win.argmax())
    if not peak:
        k = int(np.flatnonzero(win[: k + 1] > win[k] * 0.1)[0])
    start = max(0, a + k - int(pre * SR))
    return fit(x[start:].copy(), sec)


# --- Guns ------------------------------------------------------------------------------------------
Shot = tuple[str, float, int]


def gun(near: Shot, behind: Shot, far: Shot, sec: float, *, body: tuple[float, float], tail: tuple[float, float],
        low: float, gains: tuple[float, float, float, float, float], pitch: float = 0.8, drive: float = 12.0, body_hz: float = 800.0,
        treble: float = 2.0, low_hz: float = 150.0) -> np.ndarray:  # fmt: skip
    """near = body, behind-the-shooter mic = crack and air, far mic = tail and (an octave down) thump.
    `body`/`tail`/`low` are decay times, `gains` = crack, body, air, tail, low in dB."""
    n, b = cut(near[0], near[1], sec, near[2]), cut(behind[0], behind[1], sec, behind[2])
    f = cut(far[0], far[1], sec, far[2], peak=True)
    crack = fade(mix(b[:1400] / np.abs(b).max(), 0.6 * n[:1400] / np.abs(n).max()), 0.02)
    full = filt(decay(fit(repitch(n, pitch), sec), (0, body[0]), (-10, body[1])), "low", body_hz)
    air = decay(filt(b, "high", 1000), (0, body[0] * 0.7), (-13, body[1]))
    ring = decay(f, (0, tail[0]), (-8, tail[1]))
    parts = [level(p, g) for p, g in zip((crack, full, air, ring), gains)]
    top = saturate(filt(mix(*parts), "high", 90, 3), drive)
    # The thump joins after the saturator: inside it, one slow wave would mute everything above it.
    thump = filt(decay(filt(filt(fit(repitch(f, 0.5), sec), "high", 48, 3), "low", low_hz, 3), (0, low)), "low", 260)
    return fade(shelf(saturate(mix(level(top), level(thump, gains[4])), 3), 5000, treble, True), sec * 0.3)


def shots(near: list[Shot], behind: list[Shot], far: list[Shot], count: int, sec: float, **kw):
    """Distinct takes: every take pairs a different near shot with a different behind/far shot."""
    return [
        gun(near[i % len(near)], behind[(i * 3 + 1) % len(behind)], far[(i * 2) % len(far)], sec, **kw)
        for i in range(count)
    ]


def both(ref: str, *times: float) -> list[Shot]:
    return [(ref, t, ch) for ch in (0, 1) for t in times]


def distant(ref: str, at: float, sec: float, ch: int, tau: float) -> np.ndarray:
    """Squadmate gunfire: the library's far microphone, lightly levelled."""
    return fade(saturate(decay(cut(ref, at, sec, ch, peak=True), (0, tau), (-9, tau * 3)), 10), sec * 0.4)


# --- Foley -----------------------------------------------------------------------------------------
def trim(ref: str, at: float, sec: float, *, hp: float = 70, rate: float = 1.0, soften: float = 0.0,
         high_db: float = 0.0, high_hz: float = 2500, out: float = 0.08) -> np.ndarray:  # fmt: skip
    """Straight cut. `soften` (0-0.6) flattens the attack so hard surfaces do not reduce to a tick."""
    y = load(ref).mean(1)[int(at * SR) :][: int(sec * rate * SR)]
    y = filt(repitch(y, rate) if rate != 1.0 else y, "high", hp)
    if soften:
        e = env(y, 8)
        y = y * (np.maximum(e, e.max() * 0.03) / e.max()) ** -soften
    if high_db:
        y = shelf(y, high_hz, high_db, True)
    return fade(y, min(out, len(y) / SR * 0.5), 0.002)


def detick(x: np.ndarray) -> np.ndarray:
    """Hold down grit ticks after the first 20 ms: one 2 ms spike makes a boot sound like a knock."""
    fast, slow = env(x, 2), env(x, 40)
    g = np.minimum(1, 1.4 * slow / fast)
    g[: int(0.02 * SR)] = 1
    return x * g


MECHANICAL = (
    "shotgun-pump", "sniper-bolt", "reload-mag-out", "ar-reload-mag-in", "reload-bolt-rack", "smg-mag-out", "smg-mag-in",
    "smg-bolt", "sniper-mag-out", "sniper-mag-in", "revolver-open", "revolver-load", "revolver-close", "thumper-open",
    "thumper-load", "thumper-close", "reload-shell-insert", "weapon-dry-fire", "hit-body",
)  # fmt: skip


def mechanical(x: np.ndarray) -> np.ndarray:
    """Even out metal clicks: raw, a pump or magazine peaks as high as the gunshot and reads as a knock."""
    x = shelf(x, 4500, -6, True)
    e = env(x, 1.5)
    return fade(saturate(x * (np.maximum(e, e.max() * 0.06) / e.max()) ** -0.5, 14), len(x) / SR * 0.4, 0.002)


def step(texture: tuple[str, float], thud: float, sec: float, *, tex_db: float, thud_db: float, hp: float = 110,
         soften: float = 0.6, high_db: float = 0.0, lp: float = 9000, tau: float = 0.09) -> np.ndarray:  # fmt: skip
    """One boot fall: the surface recording plus the boot-weight part (< 320 Hz) of a boot on wood."""
    top = filt(detick(trim(texture[0], texture[1], sec, hp=hp, soften=soften, high_db=high_db)), "low", lp)
    weight = filt(trim("fs:735343", thud, min(sec, 0.24), hp=50, soften=0.3), "low", 320, 3)
    y = mix(level(top, tex_db), level(weight, thud_db)) * np.exp(-np.arange(int(sec * SR)) / SR / tau)
    return fade(saturate(y, 9), sec * 0.4, 0.004)


def layers(sec: float, *parts: tuple[np.ndarray, float], drive: float = 6.0) -> np.ndarray:
    return fade(saturate(detick(fit(mix(*(level(p, g) for p, g in parts)), sec)), drive), sec * 0.4, 0.001)


def steady_pitch(ref: str, at: float, sec: float, lo: float, hi: float) -> np.ndarray:
    """Time-warp a falling engine note to a constant pitch so it can loop as the full-load layer."""
    x = load(ref).mean(1)[int(at * SR) :][: int(sec * SR)]
    f, t, p = signal.stft(filt(x, "low", 600)[::16], SR / 16, nperseg=1024, noverlap=896)
    band = (f >= lo) & (f <= hi)
    trend = np.polyval(np.polyfit(t, f[band][np.abs(p[band]).argmax(0)], 2), np.arange(len(x)) / SR)
    pos = np.cumsum(trend.mean() / trend)
    return np.interp(np.arange(int(pos[-1])), pos, x)


def seamless(x: np.ndarray, sec: float) -> np.ndarray:
    """Fold the last `sec` seconds over the start with an equal-power crossfade (no dip at the seam)."""
    n = int(sec * SR)
    t = (np.arange(n) / n * np.pi / 2).reshape((-1,) + (1,) * (x.ndim - 1))
    out = x[: len(x) - n].copy()
    out[:n] = out[:n] * np.sin(t) + x[len(x) - n :] * np.cos(t)
    return out


def stereo_bed(ref: str, at: float, sec: float) -> np.ndarray:
    return filt(load(ref)[int(at * SR) : int((at + sec) * SR)], "high", 45)


# --- Recipes ---------------------------------------------------------------------------------------
THUDS = (20.289, 23.368, 34.709, 15.320, 11.443, 22.794, 19.662)
HITS = ((1.68, 0.17), (3.43, 2.09), (6.18, 3.65), (7.69, 4.36), (9.16, 4.99))


def recipes() -> dict[str, object]:
    """clip id (or group prefix when the recipe returns several takes) -> function."""
    r: dict[str, object] = {}
    r["ar-shot"] = lambda: shots(
        both("D_31", 0.5, 7.17, 12.55) + both("D_32", 0.7, 5.65), both("D_27", 0.5, 4.79, 10.16) + both("D_29", 0.63, 5.58),
        both("D_25", 0.74, 4.22) + both("D_26", 0.42, 3.64), 8, 0.38, body=(0.038, 0.099), tail=(0.044, 0.09),
        low=0.081, gains=(-6, 2, -2, -2, -6), pitch=0.64, drive=17, body_hz=890, low_hz=165)  # fmt: skip
    r["smg-shot"] = lambda: shots(
        both("P_24", 1.42, 5.01, 12.09) + both("P_30", 0.97, 8.24, 11.42), both("P_25", 1.6, 5.19, 8.88) + both("P_31", 0.69, 7.96),
        both("P_12", 1.27, 5.28, 8.73), 8, 0.3, body=(0.02, 0.04), tail=(0.037, 0.068), low=0.033,
        gains=(-8, 4.4, -0.7, -2.7, -2.6), pitch=0.62, drive=22, body_hz=725, low_hz=122)  # fmt: skip
    r["turret-hmg-shot"] = lambda: shots(
        both("M_21", 1.03, 8.11, 16.03) + both("M_19", 2.38, 11.15), both("M_20", 1.84, 10.61, 18.73),
        both("W_25", 0.71, 7.34) + both("W_23", 0.92), 6, 0.5, body=(0.046, 0.12), tail=(0.05, 0.12), low=0.06,
        gains=(-7, 4.5, -2.5, -4, -3), pitch=0.77, drive=22, body_hz=800, low_hz=132)  # fmt: skip
    r["shotgun-shot"] = lambda: shots(
        [("K_20", 0.71, 0), ("O_21", 1.69, 1), ("K_22", 0.84, 1), ("O_19", 1.2, 0)],
        [("O_20", 1.14, 1), ("K_19", 0.56, 0), ("K_21", 0.68, 1), ("O_18", 1.48, 0)],
        [("O_17", 0.9, 0), ("N_26", 1.44, 0), ("H_17", 0.31, 0)], 4, 0.85, body=(0.06, 0.18), tail=(0.09, 0.26),
        low=0.085, gains=(-6, 5, -2.5, -2, -5), pitch=0.7, drive=17, body_hz=850, low_hz=128)  # fmt: skip
    r["revolver-shot"] = lambda: shots(
        [("V_25", 1.22, 0), ("V_27", 0.8, 1), ("V_27", 6.22, 0)], [("V_24", 0.82, 0), ("V_26", 0.74, 1), ("V_24", 5.86, 1)],
        [("V_23", 0.76, 0), ("V_21", 0.82, 0)], 3, 0.65, body=(0.042, 0.11), tail=(0.05, 0.2), low=0.05,
        gains=(-7, 4, -1.5, -3, -5), pitch=0.66, drive=16, body_hz=830, low_hz=117)  # fmt: skip
    r["sniper-shot"] = lambda: shots(
        [("W_27", 8.83, 1), ("W_27", 0.74, 0)], [("W_28", 0.73, 1), ("W_26", 0.85, 0)],
        [("W_25", 0.71, 0), ("W_23", 0.92, 0)], 2, 1.3, body=(0.06, 0.2), tail=(0.08, 0.32), low=0.081,
        gains=(-5.5, 5, -3, -1, -3), pitch=0.62, drive=20, body_hz=700, low_hz=115)  # fmt: skip
    r["gl-thump"] = lambda: [
        fade(filt(gun(n, b, f, 0.5, body=(0.05, 0.1), tail=(0.05, 0.1), low=0.07, gains=(-14, 6, -10, -6, -3),
                      pitch=0.45, drive=14, treble=-3, body_hz=700), "low", 5000), 0.2)
        for n, b, f in (
            (("K_20", 8.07, 0), ("K_19", 7.92, 0), ("O_17", 6.77, 0)),
            (("O_19", 21.33, 1), ("O_18", 21.6, 1), ("H_17", 5.75, 0)),
        )
    ]  # fmt: skip
    r["drone-shot"] = lambda: [
        gun((n, t, c), (n, t, 1 - c), (n, t, c), 0.17, body=(0.016, 0.03), tail=(0.02, 0.05), low=0.02,
            gains=(-6, 3, 0, -4, -8), pitch=0.8, drive=16, body_hz=1200)
        for n, t, c in (("P_24", 8.71, 0), ("P_24", 15.54, 1), ("P_30", 15.09, 0))
    ]  # fmt: skip
    r["squad-rifle"] = lambda: [distant("C_19", t, 0.36, 0, 0.05) for t in (1.07, 4.87, 12.48, 8.77, 18.63, 21.35)]
    r["squad-smg"] = lambda: [distant("P_14", t, 0.3, 0, 0.035) for t in (0.97, 6.77, 9.95, 3.5, 13.17, 16.33)]
    r["squad-shotgun"] = lambda: [
        distant(f, t, 0.55, 0, 0.08)
        for f, t in (("N_26", 18.58), ("O_17", 6.77), ("H_17", 5.75), ("N_26", 31.3), ("O_16", 1.16), ("K_17", 0.9), ("O_17", 0.89), ("H_16", 6.04))
    ]  # fmt: skip

    r["shotgun-pump"] = lambda: [trim(f, t, s, hp=110) for f, t, s in (("K_2", 0.77, 0.44), ("O_6", 1.02, 0.47), ("K_2", 3.81, 0.42))]
    r["sniper-bolt"] = lambda: [trim("W_16", 0.41, 0.6, hp=110, rate=1.25, out=0.12), trim("W_15", 0.74, 0.52, hp=110, rate=1.3)]
    r["reload-mag-out"] = lambda: trim("D_5", 1.2, 0.46)
    r["ar-reload-mag-in"] = lambda: trim("D_4", 1.27, 0.2)
    r["reload-bolt-rack"] = lambda: trim("D_14", 0.545, 0.3)
    r["smg-mag-out"] = lambda: trim("P_7", 0.56, 0.2)
    r["smg-mag-in"] = lambda: trim("P_6", 0.535, 0.2)
    r["smg-bolt"] = lambda: trim("P_0", 4.75, 0.34)
    r["sniper-mag-out"] = lambda: trim("W_5", 1.075, 0.2)
    r["sniper-mag-in"] = lambda: trim("W_4", 1.0, 0.3)
    r["revolver-open"] = lambda: trim("V_14", 4.79, 0.24)
    r["revolver-load"] = lambda: trim("V_18", 5.28, 0.2)
    r["revolver-close"] = lambda: trim("V_15", 0.955, 0.24)
    r["thumper-open"] = lambda: trim("K_0", 1.385, 0.24)
    r["thumper-load"] = lambda: trim("O_7", 1.58, 0.34)
    r["thumper-close"] = lambda: trim("K_1", 0.95, 0.26)
    r["reload-shell-insert"] = lambda: [trim("K_3", t, s) for t, s in ((1.325, 0.2), (4.1, 0.2), (6.99, 0.22))]
    r["weapon-dry-fire"] = lambda: trim("D_16", 0.37, 0.14)
    r["casing-drop"] = lambda: [trim("fs:210102", t, 0.55, hp=300, soften=0.2) for t in (2.32, 4.09, 5.44, 7.6)]
    r["shell-drop"] = lambda: [trim("fs:147261", t, 0.6, hp=150, soften=0.2) for t in (1.34, 4.73)]

    GRIT = (40.811, 53.349, 10.352, 37.037, 47.058, 32.469)
    r["footstep-concrete"] = lambda: [
        step(("fs:777607", t), th, 0.3, tex_db=0, thud_db=-7, high_db=9, hp=140)
        for t, th in zip(GRIT, THUDS)
    ]
    r["footstep-dirt"] = lambda: [
        step(("fs:452633", t), th, 0.32, tex_db=0, thud_db=-3)
        for t, th in zip((2.805, 39.322, 36.397, 16.466, 8.713, 54.038), THUDS)
    ]
    r["footstep-grass"] = lambda: [
        step((f, t), th, 0.32, tex_db=-3, thud_db=0, hp=250, lp=5200)
        for (f, t), th in zip(
            (("fs:846017", 9.062), ("fs:802068", 74.579), ("fs:846017", 20.297), ("fs:802068", 71.722), ("fs:846017", 5.95), ("fs:802068", 2.214)),
            THUDS,
        )
    ]  # fmt: skip
    r["footstep-mud"] = lambda: [
        step(("fs:816760", t), th, 0.36, tex_db=0, thud_db=-4)
        for t, th in zip((0.797, 25.857, 3.273, 28.491, 30.527, 4.842), THUDS)
    ]
    r["footstep-wood"] = lambda: [
        fade(
            saturate(  # the boards alone are all 120-500 Hz and read as a knock, so add sole grit
                mix(
                    level(step(("fs:614291", t), th, 0.3, tex_db=0, thud_db=-7, hp=110, high_db=16), 0),
                    level(step(("fs:777607", GRIT[i]), th, 0.3, tex_db=0, thud_db=-30, hp=700, tau=0.12), -7),
                ),
                6,
            ),
            0.12,
            0.004,
        )
        for i, (t, th) in enumerate(zip((41.056, 42.596, 21.546, 23.028, 48.486, 30.613), THUDS))
    ]
    r["footstep-metal"] = lambda: [
        step(("fs:149454", a), th, 0.3, tex_db=0, thud_db=-6, hp=90, high_db=6, tau=0.07)
        for a, th in zip((34.898, 5.962, 42.11, 9.553, 116.731, 3.956), THUDS)
    ]
    r["player-land"] = lambda: [
        layers(0.34, (trim("fs:558477", t, 0.3, soften=0.45), 0), (trim("fs:872226", c, 0.3, hp=300), -9), drive=4)
        for t, c in ((0.464, 0.2), (1.996, 0.9))
    ]
    r["player-jump"] = lambda: layers(
        0.26, (trim("fs:872226", 0.3, 0.26, hp=200), 0), (trim("fs:735343", 19.662, 0.2, soften=0.4), -4), drive=3)  # fmt: skip
    r["player-dodge"] = lambda: layers(
        0.62, (trim("fs:872226", 0.0, 0.62, hp=90), 0), (trim("swishes:swish-9.wav", 0, 0.3, rate=0.5), -4), drive=4)  # fmt: skip
    r["grenade-throw"] = lambda: layers(
        0.4, (trim("swishes:swish-7.wav", 0, 0.36, rate=0.5, hp=220, high_db=6, high_hz=900), 0), (trim("fs:872226", 0.6, 0.3, hp=300), -9), drive=4)  # fmt: skip
    r["melee-swing"] = lambda: [
        trim(f"swishes:swish-{n}.wav", 0.035, 0.3, rate=v, hp=260, high_db=8, high_hz=900) for n, v in ((9, 0.48), (7, 0.5), (8, 0.52))
    ]

    r["hit-body"] = lambda: [
        layers(0.2, (trim("fs:478155", a, 0.2, hp=90), 0), (trim("fs:365574", b, 0.14, hp=140), 1),
               (trim(f"slime:slime_{s}.ogg", 0.01, 0.18, hp=300), -4))
        for (a, b), s in zip(HITS, ("16", "07", "01", "12", "04"))
    ]  # fmt: skip
    r["hit-crit"] = lambda: [
        layers(0.26, (trim("fs:699699", a, 0.24, hp=120), 0), (trim("fs:365574", b, 0.14, hp=120), 0), (trim("fs:641046", c, 0.2, hp=400), -4))
        for a, b, c in ((0.0, 5.61, 0.0), (0.12, 4.36, 0.15), (0.27, 4.99, 0.24))
    ]  # fmt: skip
    r["melee-hit"] = lambda: [
        layers(0.32, (trim("fs:478155", a, 0.3, hp=70), 0), (trim("fs:699699", b, 0.2, hp=200), -2), (trim("fs:528834", 0.02, 0.3, hp=200), -4))
        for a, b in ((4.85, 0.12), (6.18, 0.0), (9.16, 0.27))
    ]  # fmt: skip
    r["winch-ratchet"] = lambda: trim("winch:winch - Marker #5.wav", 0.1, 1.2, hp=90, out=0.3)
    r["emp-blast"] = lambda: trim("fs:881278", 0.0, 2.0, hp=45, high_db=4, out=0.6)

    r["thunder-clap"] = lambda: [
        trim(f, t, 5.5, hp=40, high_db=5, high_hz=1500, out=2.5) for f, t in (("fs:574412", 2.75), ("fs:243614", 13.05), ("fs:840628", 0.6))
    ]
    r["thunder-distant"] = lambda: trim("fs:574386", 14.8, 7.0, hp=40, high_db=4, high_hz=900, out=3.0)
    r["church-bell"] = lambda: trim("fs:554655", 0.495, 5.0, hp=60, out=2.5)
    r["extraction-chopper"] = lambda: fade(trim("fs:241190", 9.0, 8.0, hp=55, high_db=6, high_hz=600), 3.0)
    r["maverick-rev"] = lambda: trim("fs:651534", 2.15, 2.6, hp=50, high_db=5, high_hz=400, out=1.0)
    r["v8-idle-loop"] = lambda: seamless(trim("fs:435656", 12.0, 5.8, hp=40, out=0.0), 0.4)
    r["v8-load-loop"] = lambda: seamless(filt(steady_pitch("fs:213977", 17.0, 5.6, 140, 215), "high", 45), 0.4)
    r["generator-loop"] = lambda: seamless(trim("fs:748274", 1.0, 6.4, hp=40, out=0.0), 0.4)
    r["ambience-daylight-wind"] = lambda: seamless(stereo_bed("fs:546759", 3.0, 18.0), 1.5)
    r["ambience-church-dusk"] = lambda: seamless(stereo_bed("fs:403050", 20.0, 18.0) + 0.02 * stereo_bed("fs:437004", 4.0, 18.0), 1.5)
    for name in MECHANICAL:
        r[name] = lambda cut=r[name]: [mechanical(y) for y in made] if isinstance(made := cut(), list) else mechanical(made)
    return r


def write(clip_id: str, x: np.ndarray, out_dir: Path) -> None:
    y = signal.resample_poly(x / np.abs(x).max() * 0.84, 147, 160, axis=0)
    out_dir.mkdir(parents=True, exist_ok=True)
    with wave.open(str(out_dir / f"{clip_id}.wav"), "wb") as f:
        f.setnchannels(1 if y.ndim == 1 else 2)
        f.setsampwidth(2)
        f.setframerate(44100)
        f.writeframes((np.clip(y, -1, 1) * 32767).astype("<i2").tobytes())


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("only", nargs="*", help="Clip id or group prefixes (default: all)")
    parser.add_argument("--out-dir", type=Path, default=OUT)
    args = parser.parse_args()
    for name, recipe in recipes().items():
        if args.only and not any(name.startswith(p) for p in args.only):
            continue
        made = recipe()
        takes = made if isinstance(made, list) else [made]
        for i, take in enumerate(takes):
            write(f"{name}-{i + 1}" if isinstance(made, list) else name, take, args.out_dir)
        print(f"{name}: {len(takes)}")


if __name__ == "__main__":
    main()
