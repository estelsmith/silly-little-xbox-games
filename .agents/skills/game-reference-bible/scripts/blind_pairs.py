#!/usr/bin/env python3
"""Build anonymous reference/candidate image pairs for a blind visual judge, then score them.

The key that says which pairs are controls is written outside the pairs directory, so the judge
only ever sees neutral `pair-N.png` files. Requires ffmpeg.
"""

from __future__ import annotations

import argparse
import json
import random
import re
import subprocess
from pathlib import Path
from typing import Any

MIN_CONTROL_SCORE = 85
FIT = "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1"
SUBSCORE_KEYS = ("shape", "surface", "lighting", "density")


def stack(top: Path, bottom: Path, out: Path) -> None:
    graph = f"[0]{FIT},format=rgb24[a];[1]{FIT},format=rgb24[b];[a][b]vstack"
    subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-y", "-i", str(top), "-i", str(bottom)]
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
    pairs_dir = Path(args.pairs_dir).resolve()
    key_path = Path(args.key).resolve()
    if key_path.is_relative_to(pairs_dir):
        raise SystemExit("--key must be outside --pairs-dir so the judge cannot see it")
    if pairs_dir.exists() and any(pairs_dir.iterdir()):
        raise SystemExit(f"{pairs_dir} is not empty; use a new directory for each round")

    entries = [
        {"kind": "candidate", "top": shot["ref"], "bottom": shot["candidate"]}
        for shot in json.loads(Path(args.shots).read_text())
    ]
    if not entries:
        raise SystemExit("--shots contains no pairs")
    for top, bottom in args.control:
        if Path(top).resolve() == Path(bottom).resolve():
            raise SystemExit("a control needs two different original screenshots")
        entries.append({"kind": "control", "top": top, "bottom": bottom})
    for entry in entries:
        for side in ("top", "bottom"):
            if not Path(entry[side]).is_file():
                raise SystemExit(f"missing image: {entry[side]}")

    random.shuffle(entries)
    pairs_dir.mkdir(parents=True, exist_ok=True)
    key_path.parent.mkdir(parents=True, exist_ok=True)
    key: dict[str, dict[str, str]] = {}
    files: list[str] = []
    for index, entry in enumerate(entries, start=1):
        name = f"pair-{index}"
        out_file = pairs_dir / f"{name}.png"
        stack(Path(entry["top"]), Path(entry["bottom"]), out_file)
        files.append(str(out_file))
        key[name] = {**entry, "pairImage": str(out_file)}
    key_path.write_text(json.dumps(key, indent=2) + "\n")
    print(
        json.dumps(
            {
                "pairsDir": str(pairs_dir),
                "pairs": len(key),
                "files": files,
                "key": str(key_path),
            }
        )
    )


def score(args: argparse.Namespace) -> None:
    key = json.loads(Path(args.key).read_text())
    rows = parse_json_payload(Path(args.scores).read_text())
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

    controls = [scores[n]["overall"] for n, e in key.items() if e["kind"] == "control"]
    if not controls:
        raise SystemExit("key contains no control pairs")

    shots = []
    for name, entry in key.items():
        if entry["kind"] != "candidate":
            continue
        row = scores[name]
        item: dict[str, Any] = {
            "pair": name,
            "pairImage": entry.get("pairImage"),
            "ref": entry["top"],
            "candidate": entry["bottom"],
            "overall": row["overall"],
        }
        for subkey in SUBSCORE_KEYS:
            if subkey in row and is_valid_score(row[subkey]):
                item[subkey] = row[subkey]
        item["differences"] = row.get("differences", [])
        shots.append(item)

    shots.sort(key=lambda shot: shot["overall"])
    valid = min(controls) >= MIN_CONTROL_SCORE
    result = {
        "valid": valid,
        "controls": controls,
        "blindScore": round(sum(s["overall"] for s in shots) / len(shots), 1) if valid else None,
        "worstFirst": shots,
    }
    print(json.dumps(result, indent=2))
    if not valid:
        raise SystemExit(f"INVALID ROUND: a control scored below {MIN_CONTROL_SCORE}")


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
    build_cmd.set_defaults(run=build)

    score_cmd = commands.add_parser("score", help="Combine judge scores with the hidden key")
    score_cmd.add_argument("--key", required=True)
    score_cmd.add_argument("--scores", required=True, help="Judge's JSON array")
    score_cmd.set_defaults(run=score)

    args = parser.parse_args()
    args.run(args)


if __name__ == "__main__":
    main()
