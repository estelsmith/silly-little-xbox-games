#!/usr/bin/env python3
"""Headless TangoFlux SFX / foley / ambience generator for Silly Little Xbox Games.

Supports both batch mode (`--batch jobs.json`) and single-shot prototyping
(`--prompt ... --out ... --duration ...`). Loads the model once per invocation
and runs on Apple Silicon MPS (automatically falling back to CPU if an MPS
tensor-device mismatch occurs inside TangoFlux).
"""

from __future__ import annotations

import argparse
import inspect
import json
import os
import sys
import time
from pathlib import Path
from typing import Any


def select_device(explicit: str | None = None) -> str:
    import torch

    if explicit:
        return explicit
    if hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
        return "mps"
    if torch.cuda.is_available():
        return "cuda"
    return "cpu"


def move_engine_to_device(engine: Any, device: str) -> None:
    if hasattr(engine, "vae") and engine.vae is not None:
        engine.vae.to(device)
    if hasattr(engine, "model") and engine.model is not None:
        engine.model.to(device)
        text_encoder = getattr(engine.model, "text_encoder", None)
        if text_encoder is not None:
            text_encoder.to(device)


def load_tangoflux(device: str) -> Any:
    from tangoflux import TangoFluxInference

    print(f"[tangoflux] Loading declare-lab/TangoFlux on device={device}...", flush=True)
    t0 = time.time()
    engine = TangoFluxInference(name="declare-lab/TangoFlux", device=device)
    move_engine_to_device(engine, device)
    print(f"[tangoflux] Model ready in {time.time() - t0:.1f}s.", flush=True)
    return engine


def generate_waveform(
    engine: Any,
    prompt: str,
    duration_sec: float,
    steps: int,
    guidance_scale: float,
    seed: int | None,
) -> Any:
    import torch

    inference_flow = engine.model.inference_flow
    sig = inspect.signature(inference_flow)
    kwargs: dict[str, Any] = {
        "duration": duration_sec,
        "num_inference_steps": steps,
        "guidance_scale": guidance_scale,
    }
    if seed is not None and "seed" in sig.parameters:
        kwargs["seed"] = int(seed)

    with torch.no_grad():
        latents = inference_flow(prompt, **kwargs)
        wave = engine.vae.decode(latents.transpose(2, 1)).sample.cpu()[0]

    sample_rate = 44100
    if hasattr(engine, "vae") and hasattr(engine.vae, "config"):
        sample_rate = int(getattr(engine.vae.config, "sampling_rate", 44100))

    waveform_end = int(duration_sec * sample_rate)
    if wave.ndim == 2 and waveform_end > 0:
        wave = wave[:, :waveform_end]
    return wave, sample_rate


def run_job(engine: Any, active_device: str, job: dict[str, Any]) -> str:
    import numpy as np
    import soundfile as sf
    import torch

    clip_id = str(job.get("id") or Path(str(job["outputPath"])).stem)
    prompt = str(job["prompt"])
    output_path = Path(str(job["outputPath"]))
    duration_sec = float(job.get("durationSec", 4.0))
    steps = int(job.get("steps") or 25)
    guidance_scale = float(job.get("guidanceScale") or 4.5)
    seed = job.get("seed")

    def apply_seed(dev: str, seed_val: int | None) -> None:
        if seed_val is not None:
            seed_int = int(seed_val)
            torch.manual_seed(seed_int)
            np.random.seed(seed_int & 0xFFFFFFFF)
            if dev == "cuda" and torch.cuda.is_available():
                torch.cuda.manual_seed_all(seed_int)

    print(
        f"[tangoflux] Generating '{clip_id}' ({duration_sec:.2f}s, steps={steps}, seed={seed}, device={active_device})...",
        flush=True,
    )
    t0 = time.time()

    max_attempts = 3
    audio: Any = None
    sample_rate = 44100
    peak = 0.0

    for attempt in range(max_attempts):
        attempt_seed = (
            (int(seed) + attempt * 1009) if seed is not None else (None if attempt == 0 else attempt * 1009)
        )
        apply_seed(active_device, attempt_seed)

        try:
            wave, sample_rate = generate_waveform(
                engine, prompt, duration_sec, steps, guidance_scale, attempt_seed
            )
        except RuntimeError as exc:
            msg = str(exc).lower()
            if active_device == "mps" and (
                "same device" in msg or "mps" in msg or "cpu" in msg
            ):
                print(
                    f"[tangoflux] MPS device mismatch encountered ({exc}); retrying cleanly on CPU...",
                    flush=True,
                )
                active_device = "cpu"
                move_engine_to_device(engine, active_device)
                apply_seed(active_device, attempt_seed)
                wave, sample_rate = generate_waveform(
                    engine, prompt, duration_sec, steps, guidance_scale, attempt_seed
                )
            else:
                raise

        if hasattr(wave, "detach"):
            audio = wave.detach().cpu().float().numpy()
        else:
            audio = np.asarray(wave, dtype=np.float32)

        # Convert [channels, samples] -> [samples, channels] for soundfile
        if audio.ndim == 2 and audio.shape[0] <= 2 and audio.shape[1] > audio.shape[0]:
            audio = audio.T
        elif audio.ndim == 3:
            audio = audio[0]
            if audio.shape[0] <= 2 and audio.shape[1] > audio.shape[0]:
                audio = audio.T

        audio = np.nan_to_num(audio, nan=0.0, posinf=0.0, neginf=0.0).astype(np.float32)
        peak = float(np.max(np.abs(audio))) if audio.size > 0 else 0.0
        if peak >= 1e-3:
            break
        if attempt + 1 < max_attempts:
            print(
                f"[tangoflux] Silent take for '{clip_id}' (peak={peak:.6f}); retrying with seed={attempt_seed} -> next attempt...",
                flush=True,
            )

    if peak < 1e-3:
        raise RuntimeError(
            f"TangoFlux generated effectively silent audio for '{clip_id}' after {max_attempts} attempts (peak={peak:.6f}). "
            "Avoid words like 'silence' in the prompt and try a different seed or prompt."
        )
    if peak > 0.98:
        audio = audio * (0.98 / peak)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(output_path), audio, sample_rate, subtype="PCM_16")
    print(
        f"[tangoflux] Wrote {output_path} ({time.time() - t0:.1f}s, peak={min(peak, 0.98):.3f}).",
        flush=True,
    )
    return active_device


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="TangoFlux headless SFX generator")
    parser.add_argument("--batch", type=str, help="Path to JSON batch specification file")
    parser.add_argument("--prompt", type=str, help="Prompt for standalone single-shot generation")
    parser.add_argument("--out", type=str, help="Output .wav path for single-shot generation")
    parser.add_argument("--duration", type=float, default=4.0, help="Duration in seconds")
    parser.add_argument("--steps", type=int, default=25, help="Flow-matching inference steps")
    parser.add_argument("--guidance-scale", type=float, default=4.5, help="CFG guidance scale")
    parser.add_argument("--seed", type=int, default=None, help="Deterministic integer seed")
    parser.add_argument("--device", type=str, default=None, help="Torch device override")
    return parser.parse_args(argv)


def main(argv: list[str]) -> int:
    os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
    args = parse_args(argv)

    jobs: list[dict[str, Any]]
    if args.batch:
        with open(args.batch, "r", encoding="utf-8") as fh:
            raw = json.load(fh)
        if not isinstance(raw, list):
            raise ValueError("--batch JSON must contain an array of job objects")
        jobs = raw
    elif args.prompt and args.out:
        jobs = [
            {
                "id": Path(args.out).stem,
                "outputPath": args.out,
                "prompt": args.prompt,
                "durationSec": args.duration,
                "steps": args.steps,
                "guidanceScale": args.guidance_scale,
                "seed": args.seed,
            }
        ]
    else:
        print(
            "Usage: tangoflux_runner.py --batch <jobs.json> | --prompt <text> --out <file.wav>",
            file=sys.stderr,
        )
        return 2

    if not jobs:
        print("[tangoflux] No jobs to generate.")
        return 0

    device = select_device(args.device)
    engine = load_tangoflux(device)
    for job in jobs:
        device = run_job(engine, device, job)

    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
