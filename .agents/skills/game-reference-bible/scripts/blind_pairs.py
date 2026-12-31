#!/usr/bin/env python3
"""Build anonymous reference/candidate image pairs for a blind visual judge, then score them.

The key that says which pairs are controls is written outside the pairs directory, so the judge
only ever sees neutral `pair-N.png` files. Requires ffmpeg (auto-discovers mise/homebrew/PATH).
"""

from __future__ import annotations

import argparse
import json
import os
import random
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

MIN_CONTROL_SCORE = 85
FIT = "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1"
SUBSCORE_KEYS = ("shape", "surface", "lighting", "density")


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


def stack(ffmpeg_bin: str, top: Path, bottom: Path, out: Path) -> None:
    graph = f"[0]{FIT},format=rgb24[a];[1]{FIT},format=rgb24[b];[a][b]vstack"
    subprocess.run(
        [ffmpeg_bin, "-loglevel", "error", "-y", "-i", str(top), "-i", str(bottom)]
        + ["-filter_complex", graph, "-frames:v", "1", str(out)],
        check=True,
    )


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

    raw_shots = json.loads(Path(args.shots).read_text())
    if not isinstance(raw_shots, list):
        raise SystemExit("--shots must be a JSON array of {ref, candidate} objects")
    entries: list[dict[str, Any]] = []
    for shot in raw_shots:
        if not isinstance(shot, dict) or "ref" not in shot or "candidate" not in shot:
            raise SystemExit("each --shots entry must include 'ref' and 'candidate'")
        entries.append({"kind": "candidate", "ref": shot["ref"], "candidate": shot["candidate"]})
    if not entries:
        raise SystemExit("--shots contains no pairs")
    for top, bottom in args.control:
        if Path(top).resolve() == Path(bottom).resolve():
            raise SystemExit("a control needs two different original screenshots")
        entries.append({"kind": "control", "ref": top, "candidate": bottom})
    for entry in entries:
        for side in ("ref", "candidate"):
            if not Path(entry[side]).is_file():
                raise SystemExit(f"missing image: {entry[side]}")

    random.shuffle(entries)
    pairs_dir.mkdir(parents=True, exist_ok=True)
    key_path.parent.mkdir(parents=True, exist_ok=True)
    key: dict[str, dict[str, Any]] = {}
    files: list[str] = []
    for index, entry in enumerate(entries, start=1):
        name = f"pair-{index}"
        out_file = pairs_dir / f"{name}.png"
        swapped = bool(args.shuffle and random.random() < 0.5)
        actual_top = entry["candidate"] if swapped else entry["ref"]
        actual_bottom = entry["ref"] if swapped else entry["candidate"]
        stack(ffmpeg_bin, Path(actual_top), Path(actual_bottom), out_file)
        files.append(str(out_file))
        key[name] = {
            "kind": entry["kind"],
            "ref": entry["ref"],
            "candidate": entry["candidate"],
            "top": actual_top,
            "bottom": actual_bottom,
            "swapped": swapped,
            "pairImage": str(out_file),
        }
    key_path.write_text(json.dumps(key, indent=2) + "\n")
    print(
        json.dumps(
            {
                "pairsDir": str(pairs_dir),
                "pairs": len(key),
                "shuffled": bool(args.shuffle),
                "files": files,
                "key": str(key_path),
            }
        )
    )


def score(args: argparse.Namespace) -> None:
    key_path = Path(args.key)
    scores_path = Path(args.scores)
    if not key_path.is_file():
        raise SystemExit(f"missing key file: {key_path}")
    if not scores_path.is_file():
        raise SystemExit(f"missing scores file: {scores_path}")

    try:
        key = json.loads(key_path.read_text())
    except json.JSONDecodeError as exc:
        raise SystemExit(f"key file is not valid JSON: {exc}") from exc
    if not isinstance(key, dict) or not key:
        raise SystemExit("key must be a non-empty JSON object")

    try:
        rows = parse_json_payload(scores_path.read_text())
    except json.JSONDecodeError as exc:
        raise SystemExit(f"scores file is not valid JSON: {exc}") from exc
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

    for name, entry in key.items():
        if not isinstance(entry, dict) or "kind" not in entry:
            raise SystemExit(f"malformed key entry for {name}: missing 'kind'")

    controls = [scores[n]["overall"] for n, e in key.items() if e["kind"] == "control"]
    if not controls:
        raise SystemExit("key contains no control pairs")
    if len(controls) < 2 and not args.allow_single_control:
        raise SystemExit(
            f"key contains only {len(controls)} control pair; at least 2 controls are required "
            "(pass --allow-single-control to override)"
        )

    shots: list[dict[str, Any]] = []
    for name, entry in key.items():
        if entry["kind"] != "candidate":
            continue
        row = scores[name]
        ref_path = entry.get("ref") or entry.get("top")
        cand_path = entry.get("candidate") or entry.get("bottom")
        if not ref_path or not cand_path:
            raise SystemExit(f"malformed key entry for {name}: missing ref/candidate paths")
        item: dict[str, Any] = {
            "pair": name,
            "pairImage": entry.get("pairImage"),
            "ref": ref_path,
            "candidate": cand_path,
            "overall": row["overall"],
        }
        if "swapped" in entry:
            item["candidatePosition"] = "top" if entry["swapped"] else "bottom"
        for subkey in SUBSCORE_KEYS:
            if subkey in row and is_valid_score(row[subkey]):
                item[subkey] = row[subkey]
        item["differences"] = row.get("differences", [])
        shots.append(item)

    if not shots:
        raise SystemExit("key contains no candidate pairs")

    shots.sort(key=lambda shot: shot["overall"])
    valid = min(controls) >= MIN_CONTROL_SCORE
    blind_score = round(sum(s["overall"] for s in shots) / len(shots), 1) if valid else None
    result: dict[str, Any] = {
        "valid": valid,
        "controls": controls,
        **({"floor": args.floor} if args.floor is not None else {}),
        "blindScore": blind_score,
        "worstFirst": shots,
    }
    print(json.dumps(result, indent=2))
    if not valid:
        raise SystemExit(f"INVALID ROUND: a control scored below {MIN_CONTROL_SCORE}")
    if args.floor is not None and (blind_score is None or blind_score < args.floor):
        raise SystemExit(f"BELOW FLOOR: blindScore {blind_score} < {args.floor}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True)

    build_cmd = commands.add_parser("build", help="Create shuffled pairs and the hidden key")
    build_cmd.add_argument("--shots", required=True, help="JSON array of {ref, candidate} paths")
    build_cmd.add_argument(
        "--control", nargs=2, action="append", required=True, metavar=("REF_A", "REF_B")
    )
    build_cmd.add_argument("--pairs-dir", required=True)
    build_cmd.add_argument("--key", required=True)
    build_cmd.add_argument(
        "--shuffle",
        action="store_true",
        help="Randomize TOP vs BOTTOM placement per pair (recorded in key)",
    )
    build_cmd.set_defaults(run=build)

    score_cmd = commands.add_parser("score", help="Combine judge scores with the hidden key")
    score_cmd.add_argument("--key", required=True)
    score_cmd.add_argument("--scores", required=True, help="Judge's JSON array")
    score_cmd.add_argument(
        "--floor",
        type=float,
        default=None,
        help="Optional minimum passing blindScore (exits 1 if below floor)",
    )
    score_cmd.add_argument(
        "--allow-single-control",
        action="store_true",
        help="Allow scoring a key with only 1 control pair instead of >= 2",
    )
    score_cmd.set_defaults(run=score)

    args = parser.parse_args()
    args.run(args)


if __name__ == "__main__":
    main()
