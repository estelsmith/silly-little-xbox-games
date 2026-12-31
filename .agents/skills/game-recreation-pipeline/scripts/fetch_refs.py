#!/usr/bin/env python3
"""Fetch and verify reference game screenshots into a scratch directory.

Supports multiple public sources using Python stdlib only (no browser automation
or anti-bot bypasses):
  - Xbox / Microsoft Store (`--xbox-search`, `--xbox-id`) via Display Catalog API
  - Steam Store (`--steam-search`, `--steam-appid`) via Steam Store API
  - Auto-discovery (`--auto`, trying Xbox/Steam in order)
  - Generic public image URLs (`--urls` or `--urls-file`) from press kits, wikis,
    itch.io, MobyGames, Wikimedia Commons, Xbox Wire, etc.

Validates real PNG/JPEG/WebP magic bytes and pixel dimensions for every saved file.
"""

from __future__ import annotations

import argparse
import http.client
import json
import re
import socket
import struct
import sys
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

USER_AGENT = "Mozilla/5.0 (compatible; SillyLittleXboxGames-GameResearcher/1.0)"
XBOX_MS_CV = "DGU1mcuYo0WMMp+F.1"
STEAM_NON_BASE_RE = re.compile(
    r"\b(?:soundtrack|ost|dlc|demo|prologue|artbook|art book|season pass|expansion|"
    r"bundle|supporter pack|playtest|dedicated server|mod tools|sdk|test server|beta)\b"
)


def fetch_bytes(url: str, timeout: int = 20) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def fetch_json(url: str, timeout: int = 20) -> dict:
    raw = fetch_bytes(url, timeout=timeout)
    return json.loads(raw.decode("utf-8"))


def detect_image_info(data: bytes) -> tuple[str, int, int] | None:
    """Return (ext, width, height) for PNG, JPEG, or WebP bytes, else None."""
    if len(data) < 24:
        return None
    # PNG
    if data[:8] == b"\x89PNG\r\n\x1a\n" and data[12:16] == b"IHDR":
        w, h = struct.unpack(">II", data[16:24])
        return ("png", w, h)
    # JPEG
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
                    return ("jpg", w, h)
                break
            i += seg_len
        return ("jpg", 0, 0)
    # WebP (VP8 / VP8L / VP8X)
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        chunk = data[12:16]
        if chunk == b"VP8X" and len(data) >= 30:
            w = 1 + int.from_bytes(data[24:27], "little")
            h = 1 + int.from_bytes(data[27:30], "little")
            return ("webp", w, h)
        if chunk == b"VP8 " and len(data) >= 30:
            w, h = struct.unpack("<HH", data[26:30])
            return ("webp", w & 0x3FFF, h & 0x3FFF)
        if chunk == b"VP8L" and len(data) >= 25:
            bits = struct.unpack("<I", data[21:25])[0]
            w = (bits & 0x3FFF) + 1
            h = ((bits >> 14) & 0x3FFF) + 1
            return ("webp", w, h)
        return ("webp", 0, 0)
    return None


def pick_even_subset(items: list[str], limit: int) -> list[str]:
    if len(items) <= limit:
        return items
    if limit <= 1:
        return items[:1]
    step = (len(items) - 1) / (limit - 1)
    indices = sorted({round(i * step) for i in range(limit)})
    return [items[idx] for idx in indices]


def normalize_text(text: str) -> str:
    ascii_text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^a-z0-9]+", " ", ascii_text.lower()).strip()


def slugify(text: str) -> str:
    slug = normalize_text(text).replace(" ", "-")
    return slug or "game"


def normalize_url(uri: str) -> str:
    uri = uri.strip()
    if uri.startswith("//"):
        return "https:" + uri
    return uri


def pick_best_steam_item(items: list[dict], query: str) -> dict:
    q_norm = normalize_text(query)
    q_tokens = set(q_norm.split())
    query_wants_non_base = bool(STEAM_NON_BASE_RE.search(q_norm))

    def score(pair: tuple[int, dict]) -> tuple[int, int, int, int, int, int, int]:
        idx, item = pair
        t_norm = normalize_text(str(item.get("name") or ""))
        t_tokens = set(t_norm.split())
        is_non_base = 1 if (not query_wants_non_base and STEAM_NON_BASE_RE.search(t_norm)) else 0
        is_non_app = 0 if item.get("type", "app") == "app" else 1
        exact_match = 0 if (q_norm and t_norm == q_norm) else 1
        substr_match = 0 if (q_norm and (q_norm in t_norm or (q_tokens and q_tokens <= t_tokens))) else 1
        overlap_penalty = -len(q_tokens & t_tokens)
        extra_len = abs(len(t_norm) - len(q_norm)) if q_norm else 0
        return (is_non_base, is_non_app, exact_match, substr_match, overlap_penalty, extra_len, idx)

    return min(enumerate(items), key=score)[1]


def resolve_steam_urls(appid: int | None, query: str | None) -> tuple[str, str, list[str]]:
    found_name = query
    if appid is None:
        if not query:
            raise RuntimeError("Steam lookup requires --steam-appid or --steam-search")
        encoded = urllib.parse.urlencode({"term": query, "l": "english", "cc": "US"})
        data = fetch_json(f"https://store.steampowered.com/api/storesearch/?{encoded}")
        items = data.get("items") or []
        if not items:
            raise RuntimeError(f"No Steam Store results found for {query!r}")
        best = pick_best_steam_item(items, query)
        appid = int(best["id"])
        found_name = str(best.get("name") or query)

    payload = fetch_json(
        f"https://store.steampowered.com/api/appdetails?appids={appid}&l=english&cc=US"
    )
    entry = payload.get(str(appid))
    if not entry or not entry.get("success") or not entry.get("data"):
        raise RuntimeError(f"Steam appdetails failed for appid={appid}")

    game_data = entry["data"]
    name = str(game_data.get("name") or found_name or f"steam-{appid}")
    urls: list[str] = []
    for shot in game_data.get("screenshots") or []:
        shot_url = shot.get("path_full") or shot.get("path_thumbnail")
        if shot_url:
            urls.append(normalize_url(str(shot_url)))
    if not urls:
        raise RuntimeError(f"No Steam screenshots found for {name} (appid={appid})")
    return f"steam:{appid}", name, urls


def extract_xbox_screenshots_with_kind(product: dict) -> tuple[str, list[str], bool]:
    loc = (product.get("LocalizedProperties") or [{}])[0]
    title = str(loc.get("ProductTitle") or product.get("ProductId") or "xbox-game")
    images = loc.get("Images") or []

    def build_urls(purpose_set: set[str]) -> list[str]:
        seen: set[str] = set()
        out: list[str] = []
        for img in images:
            if img.get("ImagePurpose") not in purpose_set:
                continue
            raw_uri = img.get("Uri")
            if not raw_uri:
                continue
            uri = normalize_url(str(raw_uri))
            width = int(img.get("Width") or 0)
            if "store-images.s-microsoft.com" in uri and width > 1920 and "?" not in uri:
                uri = f"{uri}?w=1920&mode=scale"
            if uri not in seen:
                seen.add(uri)
                out.append(uri)
        return out

    shots = build_urls({"Screenshot"})
    if shots:
        return title, shots, True
    fallback = build_urls({"SuperHeroArt", "TitledHeroArt", "FeaturePromotionalSquareArt"})
    return title, fallback, False


def extract_xbox_screenshots(product: dict) -> tuple[str, list[str]]:
    title, shots, _ = extract_xbox_screenshots_with_kind(product)
    return title, shots


def pick_best_xbox_product(payload: dict, query: str | None) -> dict:
    products = payload.get("Products") or []
    if not products:
        raise RuntimeError(f"No Xbox Store products found for {query!r}")
    rank_order = {str(pid).upper(): idx for idx, pid in enumerate(payload.get("ProductIds") or [])}
    q_norm = normalize_text(query or "")
    q_tokens = set(q_norm.split())

    def score(prod: dict) -> tuple[int, int, int, int, int]:
        title, shots, has_real_shots = extract_xbox_screenshots_with_kind(prod)
        t_norm = normalize_text(title)
        t_tokens = set(t_norm.split())
        # Prefer real Xbox Screenshot entries (0) over fallback key art (1) over no images (2).
        media_tier = 0 if (shots and has_real_shots) else (1 if shots else 2)
        exact_match = 0 if (q_norm and t_norm == q_norm) else 1
        substr_match = 0 if (q_norm and (q_norm in t_norm or (q_tokens and q_tokens <= t_tokens))) else 1
        extra_len = abs(len(t_norm) - len(q_norm)) if q_norm else 0
        rank = rank_order.get(str(prod.get("ProductId") or "").upper(), 999)
        return (media_tier, exact_match, substr_match, extra_len, rank)

    return min(products, key=score)


def resolve_xbox_urls(product_id: str | None, query: str | None) -> tuple[str, str, list[str]]:
    if product_id:
        params = urllib.parse.urlencode(
            {"bigIds": product_id, "market": "US", "languages": "en-US", "MS-CV": XBOX_MS_CV}
        )
        payload = fetch_json(f"https://displaycatalog.mp.microsoft.com/v7.0/products?{params}")
        products = payload.get("Products") or []
        if not products:
            raise RuntimeError(f"No Xbox Store product found for id={product_id}")
        product = products[0]
    else:
        if not query:
            raise RuntimeError("Xbox lookup requires --xbox-id or --xbox-search")
        params = urllib.parse.urlencode(
            {"query": query, "market": "US", "languages": "en-US", "MS-CV": XBOX_MS_CV}
        )
        payload = fetch_json(
            f"https://displaycatalog.mp.microsoft.com/v7.0/productFamilies/Games/products?{params}"
        )
        product = pick_best_xbox_product(payload, query)

    pid = str(product.get("ProductId") or product_id or "unknown")
    title, urls = extract_xbox_screenshots(product)
    if not urls:
        raise RuntimeError(f"No Xbox Store screenshots found for {title} ({pid})")
    return f"xbox:{pid}", title, urls


def download_verified_images(
    urls: list[str], out_dir: Path, slug: str, limit: int, min_width: int = 320
) -> list[dict]:
    target = max(1, limit)
    deduped = list(dict.fromkeys(urls))
    primary = pick_even_subset(deduped, target)
    primary_set = set(primary)
    ordered = primary + [u for u in deduped if u not in primary_set]

    out_dir.mkdir(parents=True, exist_ok=True)
    saved: list[dict] = []
    for attempt_idx, shot_url in enumerate(ordered, start=1):
        if len(saved) >= target:
            break
        try:
            raw = fetch_bytes(shot_url)
        except (
            urllib.error.URLError,
            TimeoutError,
            socket.timeout,
            http.client.HTTPException,
            ConnectionResetError,
            OSError,
        ) as err:
            print(f"WARN: failed to fetch candidate #{attempt_idx} ({shot_url}): {err}", file=sys.stderr)
            continue

        info = detect_image_info(raw)
        if info is None:
            print(
                f"WARN: skipped non-image response for candidate #{attempt_idx} ({shot_url})",
                file=sys.stderr,
            )
            continue

        ext, width, height = info
        if width and width < min_width:
            print(
                f"WARN: skipped tiny image ({width}x{height}) for candidate #{attempt_idx} ({shot_url})",
                file=sys.stderr,
            )
            continue

        save_idx = len(saved) + 1
        filename = f"{save_idx:02d}-{slug}-ref.{ext}"
        dest = out_dir / filename
        dest.write_bytes(raw)
        saved.append(
            {
                "index": save_idx,
                "path": str(dest.resolve()),
                "width": width,
                "height": height,
                "bytes": len(raw),
                "url": shot_url,
            }
        )
    return saved


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Download verified game reference screenshots from Xbox Store, Steam, or public URLs."
    )
    store_group = parser.add_mutually_exclusive_group(required=False)
    store_group.add_argument("--auto", type=str, help="Auto-search Steam and Xbox Store by game name")
    store_group.add_argument("--steam-appid", type=int, help="Steam App ID (e.g. 3164500)")
    store_group.add_argument("--steam-search", type=str, help="Search Steam Store by game name")
    store_group.add_argument("--xbox-id", type=str, help="Xbox / Microsoft Store ProductId (e.g. BW9TFFJ50MKV)")
    store_group.add_argument("--xbox-search", type=str, help="Search Xbox / Microsoft Store by game name")
    parser.add_argument("--urls", nargs="+", help="One or more public image URLs to download & verify")
    parser.add_argument("--urls-file", type=Path, help="Text file with one public image URL per line")

    parser.add_argument(
        "--prefer",
        choices=("steam", "xbox"),
        default="steam",
        help="Store lookup priority for --auto (default: steam)",
    )
    parser.add_argument("--slug", type=str, help="Filename slug override (useful with --urls)")
    parser.add_argument("--out", type=Path, required=True, help="Output directory for reference screenshots")
    parser.add_argument("--limit", type=int, default=8, help="Max screenshots to download (default: 8)")
    args = parser.parse_args()

    has_store = any(
        [
            bool(args.auto),
            args.steam_appid is not None,
            bool(args.steam_search),
            bool(args.xbox_id),
            bool(args.xbox_search),
        ]
    )
    has_urls = bool(args.urls or args.urls_file)
    if has_store and has_urls:
        parser.error("cannot combine store lookup flags with --urls / --urls-file")
    if not has_store and not has_urls:
        parser.error("must specify a store lookup flag (--auto/--steam-*/--xbox-*) or --urls / --urls-file")

    try:
        if args.steam_appid is not None or args.steam_search:
            source_id, name, urls = resolve_steam_urls(args.steam_appid, args.steam_search)
        elif args.xbox_id or args.xbox_search:
            source_id, name, urls = resolve_xbox_urls(args.xbox_id, args.xbox_search)
        elif args.auto:
            providers = (
                [("steam", lambda: resolve_steam_urls(None, args.auto)), ("xbox", lambda: resolve_xbox_urls(None, args.auto))]
                if args.prefer == "steam"
                else [("xbox", lambda: resolve_xbox_urls(None, args.auto)), ("steam", lambda: resolve_steam_urls(None, args.auto))]
            )
            errors: list[str] = []
            resolved: tuple[str, str, list[str]] | None = None
            for label, fn in providers:
                try:
                    resolved = fn()
                    break
                except Exception as exc:
                    errors.append(f"{label}: {exc}")
            if resolved is None:
                raise RuntimeError("Auto lookup failed (" + "; ".join(errors) + ")")
            source_id, name, urls = resolved
        else:
            raw_urls = list(args.urls or [])
            if args.urls_file:
                raw_urls.extend(
                    line.strip()
                    for line in args.urls_file.read_text(encoding="utf-8").splitlines()
                    if line.strip() and not line.strip().startswith("#")
                )
            urls = [normalize_url(u) for u in raw_urls]
            if not urls:
                raise RuntimeError("No URLs provided")
            source_id = "urls"
            name = args.slug or "game"

        slug = slugify(args.slug or name)
        saved = download_verified_images(urls, args.out, slug, args.limit)
        print(
            json.dumps(
                {
                    "source": source_id,
                    "name": name,
                    "totalAvailable": len(urls),
                    "downloaded": len(saved),
                    "files": saved,
                },
                indent=2,
            )
        )
        return 0 if saved else 1
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
