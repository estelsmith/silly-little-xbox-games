#!/usr/bin/env python3
"""Build a self-contained, swipeable HTML screenshot preview gallery.

Designed for T3 Code `html_preview` + `html_render` inline review after parity
hill-climbs, using `:root` theme CSS variables and zero external dependencies.

Examples:
  # Auto-discover Playwright goldens, diagnostic captures, and preview.svg
  python3 build_gallery.py \\
    --title "Hellbreaker — 45.0% Parity Review" \\
    --screenshots-dir e2e/__screenshots__/hellbreaker.spec.ts \\
    --captures-dir /abs/path/to/captures \\
    --preview src/games/hellbreaker/preview.svg \\
    --out .cache/reference-bibles/hellbreaker/review-gallery.html

  # Or pass curated captions & categories via JSON:
  # [{"path": "/abs/img.png", "title": "01 — Title", "desc": "...", "category": "Game"}]
  python3 build_gallery.py \\
    --title "ARK: Survival Evolved — 96.5% Parity Review" \\
    --slides-json /abs/path/to/slides.json \\
    --out .cache/reference-bibles/ark-survival/review-gallery.html
"""

from __future__ import annotations

import argparse
import hashlib
import html
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import urllib.parse
from pathlib import Path
from typing import Any

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".svg"}
OPTIMIZE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}


def resolve_ffmpeg() -> str | None:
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
    return shutil.which("ffmpeg")


def read_image_dimensions(path: Path) -> tuple[int, int] | None:
    """Return (width, height) for PNG, JPEG, or WebP files using stdlib only."""
    try:
        data = path.read_bytes()
    except OSError:
        return None
    if len(data) < 24:
        return None
    if data[:8] == b"\x89PNG\r\n\x1a\n" and data[12:16] == b"IHDR":
        w, h = struct.unpack(">II", data[16:24])
        return (w, h) if w > 0 and h > 0 else None
    if data[:2] == b"\xff\xd8":
        i = 2
        n = len(data)
        while i + 4 < n:
            if data[i] != 0xFF:
                break
            while i < n and data[i] == 0xFF:
                i += 1
            if i >= n:
                break
            marker = data[i]
            i += 1
            if marker in (0xD8, 0xD9, 0x01) or (0xD0 <= marker <= 0xD7):
                continue
            if i + 2 > n:
                break
            seg_len = struct.unpack(">H", data[i : i + 2])[0]
            if seg_len < 2 or i + seg_len > n:
                break
            if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                if i + 7 <= n:
                    h, w = struct.unpack(">HH", data[i + 3 : i + 7])
                    return (w, h) if w > 0 and h > 0 else None
                break
            i += seg_len
        return None
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        chunk = data[12:16]
        if chunk == b"VP8X" and len(data) >= 30:
            w = 1 + int.from_bytes(data[24:27], "little")
            h = 1 + int.from_bytes(data[27:30], "little")
            return (w, h) if w > 0 and h > 0 else None
        if chunk == b"VP8 " and len(data) >= 30:
            w, h = struct.unpack("<HH", data[26:30])
            w &= 0x3FFF
            h &= 0x3FFF
            return (w, h) if w > 0 and h > 0 else None
        if chunk == b"VP8L" and len(data) >= 25:
            bits = struct.unpack("<I", data[21:25])[0]
            w = (bits & 0x3FFF) + 1
            h = ((bits >> 14) & 0x3FFF) + 1
            return (w, h) if w > 0 and h > 0 else None
    return None


def encode_img_src(path_str: str) -> str:
    """Percent-encode #, ?, %, spaces, etc. while keeping absolute paths T3 Code compatible."""
    encoded = urllib.parse.quote(path_str, safe="/:@!$&'()*+,;=-._~")
    return html.escape(encoded, quote=True)


def humanize_stem(path: Path) -> str:
    stem = path.stem
    stem = re.sub(r"^[0-9]+[-_.\s]+", "", stem)
    words = [w for w in re.split(r"[-_\s]+", stem) if w]
    if not words:
        return path.name
    acronyms = {"hud", "kbm", "fps", "vfx", "sfx", "ui", "ko", "npc", "ai", "3d", "2d", "svg"}
    formatted = [w.upper() if w.lower() in acronyms else w.capitalize() for w in words]
    return " ".join(formatted)


def collect_dir_images(directory: Path, category: str) -> list[dict[str, str]]:
    if not directory.is_dir():
        return []
    slides: list[dict[str, str]] = []
    for entry in sorted(directory.iterdir()):
        if not entry.is_file():
            continue
        if entry.suffix.lower() not in IMAGE_EXTS:
            continue
        if entry.name.startswith("."):
            continue
        slides.append(
            {
                "path": str(entry.resolve()),
                "title": humanize_stem(entry),
                "desc": entry.name,
                "category": category,
            }
        )
    return slides


def load_slides(args: argparse.Namespace) -> list[dict[str, str]]:
    slides: list[dict[str, str]] = []
    seen_paths: set[str] = set()

    def add_slide(raw: dict[str, Any]) -> None:
        raw_path = str(raw.get("path", "")).strip()
        if not raw_path:
            return
        resolved = Path(raw_path).expanduser().resolve()
        if not resolved.is_file():
            return
        key = str(resolved)
        if key in seen_paths:
            return
        seen_paths.add(key)
        slides.append(
            {
                "path": key,
                "title": str(raw.get("title") or humanize_stem(resolved)).strip(),
                "desc": str(raw.get("desc") or "").strip(),
                "category": str(raw.get("category") or "Game").strip() or "Game",
            }
        )

    if args.slides_json:
        json_path = Path(args.slides_json).expanduser().resolve()
        data = json.loads(json_path.read_text(encoding="utf-8"))
        if not isinstance(data, list):
            raise SystemExit("--slides-json must contain a JSON array of slide objects")
        for item in data:
            if isinstance(item, dict):
                add_slide(item)

    if args.screenshots_dir:
        for item in collect_dir_images(Path(args.screenshots_dir).expanduser(), "Playwright"):
            add_slide(item)

    if args.captures_dir:
        for item in collect_dir_images(Path(args.captures_dir).expanduser(), "Captures"):
            add_slide(item)

    if args.preview:
        preview_path = Path(args.preview).expanduser().resolve()
        if preview_path.is_file():
            add_slide(
                {
                    "path": str(preview_path),
                    "title": "Launcher Card Preview",
                    "desc": preview_path.name,
                    "category": "Playwright" if args.screenshots_dir else "Game",
                }
            )

    if args.refs_dir:
        for item in collect_dir_images(Path(args.refs_dir).expanduser(), "Original Refs"):
            add_slide(item)

    for extra in args.image or []:
        p = Path(extra).expanduser().resolve()
        if p.is_file():
            add_slide(
                {
                    "path": str(p),
                    "title": humanize_stem(p),
                    "desc": p.name,
                    "category": "Game",
                }
            )

    return slides


def optimize_image(src: Path, dst_dir: Path, max_width: int, quality: int) -> Path:
    if src.suffix.lower() not in OPTIMIZE_EXTS:
        return src
    if src.suffix.lower() in {".jpg", ".jpeg"} and src.stat().st_size <= 250_000:
        return src

    dst_dir.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha1(f"{src}:{src.stat().st_mtime_ns}:{src.stat().st_size}".encode()).hexdigest()[:10]
    dst = dst_dir / f"{src.stem}-{digest}.jpg"
    if dst.is_file() and dst.stat().st_size > 0:
        return dst

    # Prefer macOS built-in sips (fast, zero deps)
    if shutil.which("sips"):
        cmd = [
            "sips",
            "-s",
            "format",
            "jpeg",
            "-s",
            "formatOptions",
            str(quality),
            "-Z",
            str(max_width),
            str(src),
            "--out",
            str(dst),
        ]
        res = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
        if res.returncode == 0 and dst.is_file() and dst.stat().st_size > 0:
            return dst

    # Fallback to ffmpeg (mise / Homebrew / PATH) if available
    ffmpeg_bin = resolve_ffmpeg()
    if ffmpeg_bin:
        qscale = max(2, min(12, round((100 - quality) / 4)))
        cmd = [
            ffmpeg_bin,
            "-y",
            "-loglevel",
            "error",
            "-i",
            str(src),
            "-vf",
            f"scale='min({max_width},iw)':-2",
            "-q:v",
            str(qscale),
            str(dst),
        ]
        res = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
        if res.returncode == 0 and dst.is_file() and dst.stat().st_size > 0:
            return dst

    return src


def build_html(title: str, slides: list[dict[str, str]]) -> str:
    categories: list[str] = []
    for slide in slides:
        cat = slide["category"]
        if cat not in categories:
            categories.append(cat)

    show_filters = len(categories) > 1
    escaped_title = html.escape(title)
    slides_json = json.dumps(slides, ensure_ascii=False).replace("</", "<\\/")

    filter_buttons_html = ""
    if show_filters:
        chips = ['<button class="chip active" type="button" data-cat="__all__">All</button>']
        for cat in categories:
            escaped_cat = html.escape(cat)
            chips.append(
                f'<button class="chip" type="button" data-cat="{escaped_cat}">{escaped_cat}</button>'
            )
        filter_buttons_html = f'<div class="filters" id="filters">{"".join(chips)}</div>'

    slide_divs = []
    thumb_btns = []
    initial_ar = "16 / 9"
    for idx, slide in enumerate(slides):
        src = encode_img_src(slide["path"])
        alt = html.escape(slide["title"])
        cat = html.escape(slide["category"])
        dims = read_image_dimensions(Path(slide["path"]))
        ar_val = (dims[0] / dims[1]) if dims else None
        if idx == 0 and ar_val is not None:
            clamped = max(0.45, min(2.5, ar_val))
            initial_ar = f"{clamped:.4f}"
        is_tall = ar_val is not None and ar_val < 1.2
        active_cls = " active" if idx == 0 else ""
        tall_cls = " tall" if is_tall else ""
        slide_divs.append(
            f'        <div class="slide" data-idx="{idx}" data-cat="{cat}">'
            f'<img src="{src}" alt="{alt}" /></div>'
        )
        thumb_btns.append(
            f'      <button class="thumb{active_cls}{tall_cls}" type="button" data-idx="{idx}" data-cat="{cat}" '
            f'aria-label="Slide {idx + 1}: {alt}"><img src="{src}" alt="" /></button>'
        )

    first_title = html.escape(slides[0]["title"])
    first_desc = html.escape(slides[0]["desc"])
    first_cat = html.escape(slides[0]["category"])
    total = len(slides)

    toolbar_html = ""
    if show_filters:
        toolbar_html = f"""    <div class="toolbar">
      {filter_buttons_html}
    </div>
"""

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{escaped_title}</title>
  <style>
    *, *::before, *::after {{ box-sizing: border-box; }}
    html, body {{
      margin: 0;
      padding: 0;
      font-family: var(--font-sans, system-ui, -apple-system, sans-serif);
      color: var(--foreground, #e5e7eb);
    }}
    .gallery {{
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 10px;
      user-select: none;
    }}
    .toolbar {{
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
    }}
    .filters {{
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }}
    .chip {{
      appearance: none;
      border: 1px solid var(--border, rgba(255, 255, 255, 0.16));
      background: var(--secondary, rgba(255, 255, 255, 0.06));
      color: var(--foreground, #e5e7eb);
      border-radius: 999px;
      padding: 4px 11px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
    }}
    .chip:hover {{ border-color: var(--primary, #38bdf8); }}
    .chip.active {{
      background: var(--primary, #38bdf8);
      border-color: var(--primary, #38bdf8);
      color: var(--primary-foreground, #091118);
      font-weight: 600;
    }}
    .stage-wrap {{
      position: relative;
      width: 100%;
      aspect-ratio: var(--stage-ar, {initial_ar});
      max-height: 1500px;
      overflow: hidden;
      border-radius: var(--radius, 8px);
      border: 1px solid var(--border, rgba(255, 255, 255, 0.16));
      background: #0b0e11;
      touch-action: pan-y;
      cursor: grab;
      transition: aspect-ratio 0.18s ease;
    }}
    .stage-wrap:active {{ cursor: grabbing; }}
    .track {{
      display: flex;
      width: 100%;
      height: 100%;
      transition: transform 0.26s cubic-bezier(0.22, 1, 0.36, 1);
      will-change: transform;
    }}
    .track.dragging {{ transition: none; }}
    .slide {{
      flex: 0 0 100%;
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #0b0e11;
    }}
    .slide[hidden] {{ display: none; }}
    .slide img {{
      width: 100%;
      height: 100%;
      object-fit: contain;
      display: block;
      pointer-events: none;
      -webkit-user-drag: none;
    }}
    .nav-btn {{
      position: absolute;
      top: 50%;
      transform: translateY(-50%);
      width: 36px;
      height: 36px;
      border-radius: 999px;
      border: 1px solid rgba(255, 255, 255, 0.24);
      background: rgba(11, 14, 17, 0.72);
      color: #f4f7f9;
      font-size: 18px;
      line-height: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      z-index: 3;
      transition: background 0.15s ease, border-color 0.15s ease;
    }}
    .nav-btn:hover {{
      background: var(--primary, #38bdf8);
      color: var(--primary-foreground, #091118);
      border-color: var(--primary, #38bdf8);
    }}
    .nav-btn:focus-visible {{ outline: 2px solid var(--ring, #38bdf8); outline-offset: 2px; }}
    .nav-prev {{ left: 10px; }}
    .nav-next {{ right: 10px; }}
    .counter-pill {{
      position: absolute;
      top: 10px;
      right: 10px;
      padding: 3px 9px;
      border-radius: 999px;
      font-family: var(--font-mono, ui-monospace, monospace);
      font-size: 11px;
      font-weight: 600;
      background: rgba(11, 14, 17, 0.78);
      color: #e8eef2;
      border: 1px solid rgba(255, 255, 255, 0.18);
      z-index: 3;
    }}
    .cat-badge {{
      display: inline-flex;
      align-items: center;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      background: var(--secondary, rgba(255, 255, 255, 0.08));
      color: var(--muted-foreground, #9ca3af);
      border: 1px solid var(--border, rgba(255, 255, 255, 0.14));
      vertical-align: middle;
    }}
    .caption-bar {{
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 14px;
      border-radius: var(--radius, 8px);
      background: var(--card, rgba(255, 255, 255, 0.04));
      color: var(--card-foreground, var(--foreground, #e5e7eb));
      border: 1px solid var(--border, rgba(255, 255, 255, 0.14));
    }}
    .caption-text {{ min-width: 0; }}
    .caption-head {{
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
    }}
    .caption-title {{
      font-size: 13px;
      font-weight: 600;
      color: var(--foreground, #e5e7eb);
    }}
    .caption-desc {{
      font-size: 12px;
      color: var(--muted-foreground, #9ca3af);
      margin-top: 2px;
      line-height: 1.4;
    }}
    .swipe-hint {{
      flex-shrink: 0;
      font-size: 11px;
      font-family: var(--font-mono, ui-monospace, monospace);
      color: var(--muted-foreground, #9ca3af);
    }}
    .thumbs {{
      display: flex;
      gap: 6px;
      overflow-x: auto;
      padding-bottom: 2px;
      scrollbar-width: thin;
    }}
    .thumb {{
      flex: 0 0 92px;
      padding: 0;
      border: 2px solid transparent;
      border-radius: 6px;
      overflow: hidden;
      background: #0b0e11;
      aspect-ratio: 16 / 9;
      cursor: pointer;
      opacity: 0.6;
      transition: opacity 0.15s ease, border-color 0.15s ease, transform 0.15s ease;
    }}
    .thumb[hidden] {{ display: none; }}
    .thumb:hover {{ opacity: 0.9; }}
    .thumb.active {{
      opacity: 1;
      border-color: var(--primary, #38bdf8);
      transform: translateY(-1px);
    }}
    .thumb img {{
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }}
    .thumb.tall {{
      flex: 0 0 64px;
      aspect-ratio: 8 / 9;
    }}
    .thumb.tall img {{
      object-fit: contain;
    }}
  </style>
</head>
<body>
  <div class="gallery" tabindex="0" id="gallery" aria-label="{escaped_title}">
{toolbar_html}    <div class="stage-wrap" id="stage">
      <div class="track" id="track">
{chr(10).join(slide_divs)}
      </div>
      <button class="nav-btn nav-prev" id="prevBtn" type="button" aria-label="Previous screenshot">&#8249;</button>
      <button class="nav-btn nav-next" id="nextBtn" type="button" aria-label="Next screenshot">&#8250;</button>
      <div class="counter-pill" id="counter">1 / {total}</div>
    </div>

    <div class="caption-bar">
      <div class="caption-text">
        <div class="caption-head">
          <div class="caption-title" id="capTitle">{first_title}</div>
          <span class="cat-badge" id="catPill">{first_cat}</span>
        </div>
        <div class="caption-desc" id="capDesc">{first_desc}</div>
      </div>
      <div class="swipe-hint">Swipe / &#8592; &#8594;</div>
    </div>

    <div class="thumbs" id="thumbs">
{chr(10).join(thumb_btns)}
    </div>
  </div>

  <script>
    (function () {{
      const slides = {slides_json};
      const track = document.getElementById("track");
      const stage = document.getElementById("stage");
      const counter = document.getElementById("counter");
      const catPill = document.getElementById("catPill");
      const capTitle = document.getElementById("capTitle");
      const capDesc = document.getElementById("capDesc");
      const slideEls = Array.from(document.querySelectorAll(".slide"));
      const thumbEls = Array.from(document.querySelectorAll(".thumb"));
      const chipEls = Array.from(document.querySelectorAll(".chip"));

      let activeCat = "__all__";
      let visibleIndices = slides.map(function (_, i) {{ return i; }});
      let pos = 0;

      function syncStageAspect(slideIdx) {{
        const el = slideEls[slideIdx];
        if (!el) return;
        const img = el.querySelector("img");
        if (!img) return;
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {{
          const ratio = Math.max(0.45, Math.min(2.5, img.naturalWidth / img.naturalHeight));
          stage.style.setProperty("--stage-ar", ratio.toFixed(4));
          if (thumbEls[slideIdx]) {{
            thumbEls[slideIdx].classList.toggle("tall", ratio < 1.2);
          }}
        }}
      }}

      slideEls.forEach(function (el, idx) {{
        const img = el.querySelector("img");
        if (!img) return;
        function onReady() {{
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {{
            const ratio = img.naturalWidth / img.naturalHeight;
            if (thumbEls[idx]) {{
              thumbEls[idx].classList.toggle("tall", ratio < 1.2);
            }}
            if (visibleIndices[pos] === idx) {{
              syncStageAspect(idx);
            }}
          }}
        }}
        if (img.complete) onReady();
        else img.addEventListener("load", onReady);
      }});

      function applyFilter(cat) {{
        activeCat = cat;
        visibleIndices = [];
        slides.forEach(function (s, i) {{
          const match = cat === "__all__" || s.category === cat;
          slideEls[i].hidden = !match;
          thumbEls[i].hidden = !match;
          if (match) visibleIndices.push(i);
        }});
        chipEls.forEach(function (chip) {{
          chip.classList.toggle("active", chip.getAttribute("data-cat") === cat);
        }});
        pos = 0;
        goTo(0);
      }}

      function goTo(nextPos) {{
        const count = visibleIndices.length;
        if (count === 0) return;
        pos = ((nextPos % count) + count) % count;
        const slideIdx = visibleIndices[pos];
        const meta = slides[slideIdx];
        track.classList.remove("dragging");
        track.style.transform = "translateX(" + (-pos * 100) + "%)";
        syncStageAspect(slideIdx);
        counter.textContent = (pos + 1) + " / " + count;
        catPill.textContent = meta.category;
        capTitle.textContent = meta.title;
        capDesc.textContent = meta.desc || "";
        capDesc.style.display = meta.desc ? "block" : "none";
        thumbEls.forEach(function (btn, i) {{
          const isCurrent = i === slideIdx;
          btn.classList.toggle("active", isCurrent);
          if (isCurrent) {{
            btn.scrollIntoView({{ behavior: "smooth", block: "nearest", inline: "nearest" }});
          }}
        }});
      }}

      document.getElementById("prevBtn").addEventListener("click", function () {{ goTo(pos - 1); }});
      document.getElementById("nextBtn").addEventListener("click", function () {{ goTo(pos + 1); }});

      thumbEls.forEach(function (btn) {{
        btn.addEventListener("click", function () {{
          const rawIdx = Number(btn.getAttribute("data-idx") || "0");
          const mapped = visibleIndices.indexOf(rawIdx);
          if (mapped >= 0) goTo(mapped);
        }});
      }});

      chipEls.forEach(function (chip) {{
        chip.addEventListener("click", function () {{
          applyFilter(chip.getAttribute("data-cat") || "__all__");
        }});
      }});

      document.addEventListener("keydown", function (ev) {{
        if (ev.key === "ArrowLeft") {{ ev.preventDefault(); goTo(pos - 1); }}
        else if (ev.key === "ArrowRight") {{ ev.preventDefault(); goTo(pos + 1); }}
      }});

      let dragging = false;
      let startX = 0;
      let deltaX = 0;

      stage.addEventListener("pointerdown", function (ev) {{
        if (ev.target && ev.target.closest && ev.target.closest("button")) return;
        dragging = true;
        startX = ev.clientX;
        deltaX = 0;
        track.classList.add("dragging");
        stage.setPointerCapture(ev.pointerId);
      }});

      stage.addEventListener("pointermove", function (ev) {{
        if (!dragging) return;
        deltaX = ev.clientX - startX;
        const pct = (deltaX / Math.max(1, stage.clientWidth)) * 100;
        track.style.transform = "translateX(" + (-pos * 100 + pct) + "%)";
      }});

      function endDrag(ev) {{
        if (!dragging) return;
        dragging = false;
        if (stage.hasPointerCapture(ev.pointerId)) {{
          stage.releasePointerCapture(ev.pointerId);
        }}
        const threshold = Math.max(40, stage.clientWidth * 0.12);
        if (deltaX <= -threshold) goTo(pos + 1);
        else if (deltaX >= threshold) goTo(pos - 1);
        else goTo(pos);
      }}

      stage.addEventListener("pointerup", endDrag);
      stage.addEventListener("pointercancel", endDrag);
      goTo(0);
    }})();
  </script>
</body>
</html>
"""


def main() -> int:
    parser = argparse.ArgumentParser(description="Build a swipeable HTML screenshot review gallery.")
    parser.add_argument("--title", required=True, help="Gallery title")
    parser.add_argument("--out", required=True, help="Output HTML path")
    parser.add_argument("--slides-json", help="JSON array of {path, title, desc, category} slides")
    parser.add_argument("--screenshots-dir", help="Directory of Playwright golden screenshots")
    parser.add_argument("--captures-dir", help="Directory of diagnostic captures")
    parser.add_argument("--preview", help="Optional preview.svg / card art file")
    parser.add_argument("--refs-dir", help="Optional reference screenshots directory")
    parser.add_argument("--image", action="append", help="Additional individual image path (repeatable)")
    parser.add_argument("--optimize-dir", help="Directory for compressed JPEG copies")
    parser.add_argument("--max-width", type=int, default=1280, help="Max optimized image width (default 1280)")
    parser.add_argument("--quality", type=int, default=86, help="JPEG quality 1-100 (default 86)")
    parser.add_argument("--no-optimize", action="store_true", help="Keep original image paths unmodified")
    args = parser.parse_args()

    slides = load_slides(args)
    if not slides:
        print("Error: no valid image files found for gallery", file=sys.stderr)
        return 1

    out_path = Path(args.out).expanduser().resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)

    total_bytes = sum(Path(s["path"]).stat().st_size for s in slides)
    should_optimize = (not args.no_optimize) and (len(slides) > 6 or total_bytes > 3_000_000)
    optimized_count = 0
    if should_optimize:
        opt_dir = (
            Path(args.optimize_dir).expanduser().resolve()
            if args.optimize_dir
            else (out_path.parent / "gallery-img")
        )
        for slide in slides:
            src = Path(slide["path"])
            opt = optimize_image(src, opt_dir, args.max_width, args.quality)
            if opt != src:
                slide["path"] = str(opt)
                optimized_count += 1

    html_content = build_html(args.title, slides)
    out_path.write_text(html_content, encoding="utf-8")

    categories = list(dict.fromkeys(s["category"] for s in slides))
    print(
        json.dumps(
            {
                "out": str(out_path),
                "slideCount": len(slides),
                "categories": categories,
                "optimizedCount": optimized_count,
            }
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
