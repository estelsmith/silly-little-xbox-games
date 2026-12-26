#!/usr/bin/env python3
"""Headless ACE-Step 1.5 music generator for Silly Little Xbox Games.

Supports both batch mode (`--batch jobs.json`) and single-shot prototyping
(`--prompt ... --out ... --duration ...`). Uses MLX backend on Apple Silicon
macOS and loads DiT + 5Hz LM once per batch invocation.
"""

from __future__ import annotations

import argparse
import dataclasses
import json
import os
import platform
import shutil
import sys
import tempfile
import time
from pathlib import Path
from typing import Any


def resolve_repo_dir(explicit: str | None) -> Path:
    if explicit:
        return Path(explicit).resolve()
    script_dir = Path(__file__).resolve().parent
    root_dir = script_dir.parent.parent
    return root_dir / ".cache" / "audio-tools" / "acestep" / "repo"


def is_apple_silicon() -> bool:
    return sys.platform == "darwin" and platform.machine().lower() in ("arm64", "aarch64")


def filter_dataclass_kwargs(cls: Any, raw: dict[str, Any]) -> dict[str, Any]:
    if dataclasses.is_dataclass(cls):
        valid = {field.name for field in dataclasses.fields(cls)}
        return {k: v for k, v in raw.items() if k in valid}
    return raw


def load_acestep(repo_dir: Path) -> tuple[Any, Any, Any, Any, Any]:
    if not repo_dir.is_dir():
        raise FileNotFoundError(
            f"ACE-Step 1.5 repository not found at {repo_dir}. Run `yarn audio:setup acestep` first."
        )

    if str(repo_dir) not in sys.path:
        sys.path.insert(0, str(repo_dir))

    if is_apple_silicon():
        os.environ.setdefault("ACESTEP_LM_BACKEND", "mlx")

    from acestep.handler import AceStepHandler
    from acestep.inference import GenerationConfig, GenerationParams, generate_music
    from acestep.llm_inference import LLMHandler

    checkpoint_dir = repo_dir / "checkpoints"
    lm_backend = os.environ.get("ACESTEP_LM_BACKEND", "mlx" if is_apple_silicon() else "pt")

    print(
        f"[acestep] Loading ACE-Step 1.5 DiT (turbo) & 5Hz LM (backend={lm_backend})...",
        flush=True,
    )
    t0 = time.time()

    dit_handler = AceStepHandler()
    dit_status, dit_ok = dit_handler.initialize_service(
        project_root=str(repo_dir),
        config_path="acestep-v15-turbo",
        device="auto",
        offload_to_cpu=False,
    )
    if not dit_ok:
        raise RuntimeError(f"ACE-Step DiT initialization failed: {dit_status}")

    lm_model_path = os.environ.get("ACESTEP_LM_MODEL", "").strip()
    if not lm_model_path:
        for candidate in ("acestep-5Hz-lm-1.7B", "acestep-5Hz-lm-0.6B", "acestep-5Hz-lm-4B"):
            if (checkpoint_dir / candidate).is_dir():
                lm_model_path = candidate
                break
        if not lm_model_path:
            lm_model_path = "acestep-5Hz-lm-1.7B"

    print(f"[acestep] Using 5Hz LM checkpoint: {lm_model_path}", flush=True)
    llm_handler = LLMHandler()
    llm_status, llm_ok = llm_handler.initialize(
        checkpoint_dir=str(checkpoint_dir),
        lm_model_path=lm_model_path,
        backend=lm_backend,
        device="auto",
        offload_to_cpu=False,
        dtype=None,
    )
    if not llm_ok:
        raise RuntimeError(f"ACE-Step LLM initialization failed: {llm_status}")

    print(f"[acestep] Models ready in {time.time() - t0:.1f}s.", flush=True)
    return dit_handler, llm_handler, GenerationParams, GenerationConfig, generate_music


def write_wav_safely(src_path: Path, dst_path: Path) -> None:
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    try:
        import numpy as np
        import soundfile as sf

        data, sample_rate = sf.read(str(src_path), dtype="float32", always_2d=True)
        data = np.nan_to_num(data, nan=0.0, posinf=0.0, neginf=0.0).astype(np.float32)
        peak = float(np.max(np.abs(data))) if data.size > 0 else 0.0
        if peak < 1e-3:
            raise RuntimeError(
                f"ACE-Step generated effectively silent audio (peak={peak:.6f}); try a different seed or prompt."
            )
        if peak > 0.98:
            data = data * (0.98 / peak)
        sf.write(str(dst_path), data, int(sample_rate), subtype="PCM_16")
    except RuntimeError:
        raise
    except Exception:
        shutil.copyfile(src_path, dst_path)


def run_job(
    dit_handler: Any,
    llm_handler: Any,
    generation_params_cls: Any,
    generation_config_cls: Any,
    generate_music_fn: Any,
    job: dict[str, Any],
) -> None:
    clip_id = str(job.get("id") or Path(str(job["outputPath"])).stem)
    prompt = str(job["prompt"])
    output_path = Path(str(job["outputPath"]))
    duration_sec = float(job.get("durationSec", 30.0))
    steps = int(job.get("steps") or 8)
    guidance_scale = float(job.get("guidanceScale") or 1.0)
    seed = job.get("seed")
    bpm = job.get("bpm")
    key_scale = str(job.get("keyScale") or "")
    negative_prompt = str(job.get("negativePrompt") or "NO USER INPUT")

    has_seed = seed is not None and int(seed) >= 0
    seed_val = int(seed) if has_seed else -1

    params_kwargs = filter_dataclass_kwargs(
        generation_params_cls,
        {
            "task_type": "text2music",
            "thinking": True,
            "caption": prompt,
            "lyrics": "[Instrumental]",
            "instrumental": True,
            "bpm": int(bpm) if bpm is not None else None,
            "keyscale": key_scale,
            "duration": duration_sec,
            "inference_steps": steps,
            "guidance_scale": guidance_scale,
            "seed": seed_val,
            "lm_negative_prompt": negative_prompt,
        },
    )
    config_kwargs = filter_dataclass_kwargs(
        generation_config_cls,
        {
            "batch_size": 1,
            "use_random_seed": not has_seed,
            "seeds": [seed_val] if has_seed else None,
            "audio_format": "wav",
        },
    )

    params = generation_params_cls(**params_kwargs)
    config = generation_config_cls(**config_kwargs)

    print(
        f"[acestep] Generating '{clip_id}' ({duration_sec:.1f}s, steps={steps}, bpm={bpm}, seed={seed_val})...",
        flush=True,
    )
    t0 = time.time()

    with tempfile.TemporaryDirectory(prefix="slxg-acestep-") as tmp_dir:
        result = generate_music_fn(
            dit_handler,
            llm_handler,
            params=params,
            config=config,
            save_dir=tmp_dir,
        )
        if not getattr(result, "success", False):
            err = getattr(result, "error", None) or getattr(
                result, "status_message", "unknown error"
            )
            raise RuntimeError(f"ACE-Step generation failed for '{clip_id}': {err}")

        audios = getattr(result, "audios", None) or []
        if not audios:
            raise RuntimeError(f"ACE-Step returned no audio outputs for '{clip_id}'")

        first_audio = audios[0]
        audio_path_str = first_audio.get("path") if isinstance(first_audio, dict) else None
        if not audio_path_str or not Path(audio_path_str).is_file():
            raise RuntimeError(f"ACE-Step did not write a wav file for '{clip_id}'")

        write_wav_safely(Path(audio_path_str), output_path)

    print(f"[acestep] Wrote {output_path} ({time.time() - t0:.1f}s).", flush=True)


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="ACE-Step 1.5 headless music generator")
    parser.add_argument("--batch", type=str, help="Path to JSON batch specification file")
    parser.add_argument(
        "--prompt", type=str, help="Music caption prompt for single-shot generation"
    )
    parser.add_argument("--out", type=str, help="Output .wav path for single-shot generation")
    parser.add_argument("--duration", type=float, default=30.0, help="Duration in seconds")
    parser.add_argument(
        "--steps", type=int, default=8, help="Diffusion steps (default 8 for turbo)"
    )
    parser.add_argument("--guidance-scale", type=float, default=1.0, help="CFG guidance scale")
    parser.add_argument("--seed", type=int, default=-1, help="Deterministic seed (-1 for random)")
    parser.add_argument("--bpm", type=int, default=None, help="Target tempo in BPM")
    parser.add_argument("--key-scale", type=str, default="", help="Musical key (e.g. 'D Minor')")
    parser.add_argument(
        "--negative-prompt", type=str, default="", help="Optional negative prompt"
    )
    parser.add_argument("--repo-dir", type=str, default=None, help="ACE-Step 1.5 repo path")
    return parser.parse_args(argv)


def main(argv: list[str]) -> int:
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
                "bpm": args.bpm,
                "keyScale": args.key_scale,
                "negativePrompt": args.negative_prompt,
            }
        ]
    else:
        print(
            "Usage: acestep_runner.py --batch <jobs.json> | --prompt <text> --out <file.wav>",
            file=sys.stderr,
        )
        return 2

    if not jobs:
        print("[acestep] No jobs to generate.")
        return 0

    repo_dir = resolve_repo_dir(args.repo_dir)
    dit_handler, llm_handler, params_cls, config_cls, generate_music_fn = load_acestep(repo_dir)
    for job in jobs:
        run_job(dit_handler, llm_handler, params_cls, config_cls, generate_music_fn, job)

    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
