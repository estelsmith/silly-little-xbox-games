"""Reusable deterministic procedural PBR texture helpers (NumPy + optional PIL + Blender).

Provides seamless toroidal noise primitives (fBm, anisotropic fBm, Worley cellular),
periodic Sobel normal map derivation, BMesh UV projection helpers, and compact Blender
image packing + Principled BSDF material builders.
"""

from __future__ import annotations

import math
import os
from pathlib import Path
import re
import tempfile
from typing import Any

import numpy as np


def srgb_to_linear_scalar(c: float) -> float:
    """Convert an sRGB scalar in [0, 1] to linear light."""
    v = max(0.0, min(1.0, float(c)))
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def _safe_filename(name: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_.-]+", "_", name).strip("_")
    return cleaned or "tex"


def height_to_normal_rgb(height_hw: np.ndarray, strength: float = 2.4) -> np.ndarray:
    """Convert a periodic 2D float32 heightmap [0..1] into a tileable tangent-space normal map."""
    h = np.asarray(height_hw, dtype=np.float32)
    gx = (
        (np.roll(np.roll(h, -1, axis=1), -1, axis=0) - np.roll(np.roll(h, 1, axis=1), -1, axis=0))
        + 2.0 * (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1))
        + (np.roll(np.roll(h, -1, axis=1), 1, axis=0) - np.roll(np.roll(h, 1, axis=1), 1, axis=0))
    ) * (0.25 * float(strength))
    gy = (
        (np.roll(np.roll(h, -1, axis=0), -1, axis=1) - np.roll(np.roll(h, 1, axis=0), -1, axis=1))
        + 2.0 * (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0))
        + (np.roll(np.roll(h, -1, axis=0), 1, axis=1) - np.roll(np.roll(h, 1, axis=0), 1, axis=1))
    ) * (0.25 * float(strength))
    nz = np.ones_like(h, dtype=np.float32)
    inv_len = 1.0 / np.sqrt(gx * gx + gy * gy + nz * nz + 1e-8)
    nx = -gx * inv_len
    ny = -gy * inv_len
    nz = nz * inv_len
    nrm = np.stack([nx * 0.5 + 0.5, ny * 0.5 + 0.5, nz * 0.5 + 0.5], axis=-1)
    return np.clip(nrm, 0.0, 1.0).astype(np.float32)


# ---------------------------------------------------------------------------
# Vectorized Seamless Toroidal Noise Primitives
# ---------------------------------------------------------------------------


def periodic_value_noise(
    size: int,
    freq_y: int,
    freq_x: int,
    rng: np.random.Generator,
) -> np.ndarray:
    """Vectorized tileable 2D value noise with smoothstep interpolation."""
    fy = max(1, int(freq_y))
    fx = max(1, int(freq_x))
    grid = rng.random((fy, fx), dtype=np.float32)

    gy = np.linspace(0.0, float(fy), size, endpoint=False, dtype=np.float32)
    gx = np.linspace(0.0, float(fx), size, endpoint=False, dtype=np.float32)

    iy0 = np.floor(gy).astype(np.int32) % fy
    ix0 = np.floor(gx).astype(np.int32) % fx
    iy1 = (iy0 + 1) % fy
    ix1 = (ix0 + 1) % fx

    ty = gy - np.floor(gy)
    tx = gx - np.floor(gx)
    sy = (ty * ty * (3.0 - 2.0 * ty))[:, None]
    sx = (tx * tx * (3.0 - 2.0 * tx))[None, :]

    c00 = grid[iy0[:, None], ix0[None, :]]
    c10 = grid[iy0[:, None], ix1[None, :]]
    c01 = grid[iy1[:, None], ix0[None, :]]
    c11 = grid[iy1[:, None], ix1[None, :]]

    top = c00 + (c10 - c00) * sx
    bot = c01 + (c11 - c01) * sx
    return (top + (bot - top) * sy).astype(np.float32)


def gen_fbm(
    size: int,
    seed: int,
    octaves: int = 4,
    base_freq: int = 4,
) -> np.ndarray:
    """Deterministic seamlessly tileable 2D fractal Brownian motion noise in [0..1]."""
    rng = np.random.default_rng(int(seed))
    out = np.zeros((size, size), dtype=np.float32)
    amp = 1.0
    total = 0.0
    freq = max(1, int(base_freq))
    for _ in range(max(1, int(octaves))):
        out += periodic_value_noise(size, freq, freq, rng) * amp
        total += amp
        amp *= 0.5
        freq = min(size, freq * 2)
    out /= max(1e-6, total)
    lo = float(out.min())
    hi = float(out.max())
    if hi - lo > 1e-5:
        out = (out - lo) / (hi - lo)
    return out.astype(np.float32)


def gen_aniso_fbm(
    size: int,
    seed: int,
    freq_y: int,
    freq_x: int,
    octaves: int = 3,
) -> np.ndarray:
    """Seamlessly tileable anisotropic fBm for streaks, wood grain, bark, and brushed metal."""
    rng = np.random.default_rng(int(seed))
    out = np.zeros((size, size), dtype=np.float32)
    amp = 1.0
    total = 0.0
    fy = max(1, int(freq_y))
    fx = max(1, int(freq_x))
    for _ in range(max(1, int(octaves))):
        out += periodic_value_noise(size, fy, fx, rng) * amp
        total += amp
        amp *= 0.5
        fy = min(size, fy * 2)
        fx = min(size, fx * 2)
    out /= max(1e-6, total)
    return np.clip(out, 0.0, 1.0).astype(np.float32)


def gen_worley(size: int, seed: int, cells: int = 8) -> tuple[np.ndarray, np.ndarray]:
    """Seamlessly tileable Worley cellular distances `(f1, edge = f2 - f1)` in [0..1]."""
    rng = np.random.default_rng(int(seed))
    c = max(2, int(cells))
    px = rng.random((c, c), dtype=np.float32)
    py = rng.random((c, c), dtype=np.float32)

    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32)
    yv = yv * (c / float(size))
    xv = xv * (c / float(size))
    cy = np.floor(yv).astype(np.int32)
    cx = np.floor(xv).astype(np.int32)
    fy = yv - cy
    fx = xv - cx

    d1 = np.full((size, size), 10.0, dtype=np.float32)
    d2 = np.full((size, size), 10.0, dtype=np.float32)

    for dy in (-1, 0, 1):
        ny = (cy + dy) % c
        for dx in (-1, 0, 1):
            nx = (cx + dx) % c
            ox = dx + px[ny, nx] - fx
            oy = dy + py[ny, nx] - fy
            dist = np.sqrt(ox * ox + oy * oy)
            closer = dist < d1
            d2 = np.where(closer, d1, np.minimum(d2, dist))
            d1 = np.where(closer, dist, d1)

    f1 = np.clip(d1 / 1.15, 0.0, 1.0).astype(np.float32)
    edge = np.clip((d2 - d1) / 0.85, 0.0, 1.0).astype(np.float32)
    return f1, edge


def smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / max(1e-6, edge1 - edge0), 0.0, 1.0)
    return (t * t * (3.0 - 2.0 * t)).astype(np.float32)


def lerp_rgb(
    c0: tuple[float, float, float],
    c1: tuple[float, float, float],
    t: np.ndarray,
) -> np.ndarray:
    tt = np.clip(t, 0.0, 1.0)[..., None]
    a = np.array(c0, dtype=np.float32)[None, None, :]
    b = np.array(c1, dtype=np.float32)[None, None, :]
    return (a + (b - a) * tt).astype(np.float32)


def mix_rgb(
    base_rgb: np.ndarray,
    overlay: tuple[float, float, float] | np.ndarray,
    mask: np.ndarray,
) -> np.ndarray:
    m = np.clip(mask, 0.0, 1.0)[..., None]
    ov = overlay if isinstance(overlay, np.ndarray) else np.array(overlay, dtype=np.float32)[None, None, :]
    return (base_rgb * (1.0 - m) + ov * m).astype(np.float32)


# ---------------------------------------------------------------------------
# Generic Parameterized Material Map Presets
# ---------------------------------------------------------------------------


def gen_bark_maps(
    size: int = 256,
    seed: int = 101,
    *,
    dark_rgb: tuple[float, float, float] = (0.08, 0.06, 0.045),
    light_rgb: tuple[float, float, float] = (0.25, 0.18, 0.13),
    moss: float = 0.35,
    moss_rgb: tuple[float, float, float] = (0.18, 0.29, 0.12),
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Tileable furrowed bark albedo, roughness, and height/bump maps."""
    n_ridge = 1.0 - np.abs(2.0 * gen_aniso_fbm(size, seed, freq_y=3, freq_x=18, octaves=4) - 1.0)
    n_chunk = gen_aniso_fbm(size, seed + 1, freq_y=6, freq_x=12, octaves=3)
    n_moss = gen_fbm(size, seed + 2, octaves=4, base_freq=5)

    furrow = np.clip(n_ridge * 0.68 + n_chunk * 0.32, 0.0, 1.0)
    albedo = lerp_rgb(dark_rgb, light_rgb, furrow)

    moss_mask = np.zeros((size, size), dtype=np.float32)
    if moss > 1e-3:
        m_thresh = max(0.24, 0.88 - float(moss) * 0.55)
        moss_mask = smoothstep(m_thresh, m_thresh + 0.18, n_moss) * (1.0 - furrow * 0.42)
        albedo = mix_rgb(albedo, moss_rgb, moss_mask * 0.86)

    rough = np.clip(0.76 + (1.0 - furrow) * 0.12 + moss_mask * 0.08, 0.55, 0.95).astype(np.float32)
    bump = np.clip(furrow * 0.85 + 0.10, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0), rough, bump


def gen_brushed_metal_maps(
    size: int = 256,
    seed: int = 41,
    *,
    base_rgb: tuple[float, float, float] = (0.18, 0.20, 0.23),
    wear: float = 0.35,
    rust: float = 0.0,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Tileable anisotropic brushed metal albedo, roughness, and height/bump maps."""
    n_brush = gen_aniso_fbm(size, seed, freq_y=40, freq_x=4, octaves=3)
    n_mottle = gen_fbm(size, seed + 1, octaves=4, base_freq=5)
    n_scratch = gen_aniso_fbm(size, seed + 2, freq_y=28, freq_x=3, octaves=3)
    n_rust = gen_fbm(size, seed + 3, octaves=4, base_freq=6)

    b = np.array(base_rgb, dtype=np.float32)
    lo = tuple(np.clip(b * 0.72, 0.0, 1.0).tolist())
    hi = tuple(np.clip(b * 1.34 + 0.03, 0.0, 1.0).tolist())
    albedo = lerp_rgb(lo, hi, n_brush * 0.62 + n_mottle * 0.38)

    w_thresh = max(0.38, 0.88 - float(wear) * 0.42)
    scratch_mask = smoothstep(w_thresh, w_thresh + 0.10, n_scratch) * smoothstep(0.35, 0.75, n_mottle)
    albedo = mix_rgb(albedo, (0.66, 0.70, 0.75), scratch_mask * min(0.9, 0.45 + float(wear) * 0.6))

    rust_mask = np.zeros((size, size), dtype=np.float32)
    if rust > 1e-3:
        r_thresh = max(0.24, 0.86 - float(rust) * 0.56)
        rust_mask = smoothstep(r_thresh, r_thresh + 0.16, n_rust)
        rust_col = lerp_rgb((0.24, 0.09, 0.05), (0.48, 0.21, 0.09), n_mottle)
        albedo = mix_rgb(albedo, rust_col, rust_mask * 0.90)

    rough = np.clip(0.34 + (n_mottle - 0.5) * 0.16 - scratch_mask * 0.16 + rust_mask * 0.48, 0.14, 0.90).astype(
        np.float32
    )
    bump = np.clip(0.48 + (n_brush - 0.5) * 0.24 - scratch_mask * 0.24 + rust_mask * 0.28, 0.0, 1.0).astype(
        np.float32
    )
    return np.clip(albedo, 0.0, 1.0), rough, bump


def gen_concrete_maps(
    size: int = 256,
    seed: int = 111,
    *,
    dark_rgb: tuple[float, float, float] = (0.30, 0.32, 0.31),
    light_rgb: tuple[float, float, float] = (0.50, 0.52, 0.50),
    cracks_strength: float = 0.7,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Tileable weathered concrete albedo, roughness, and height/bump maps."""
    n_base = gen_fbm(size, seed, octaves=4, base_freq=5)
    n_grit = gen_fbm(size, seed + 1, octaves=3, base_freq=22)
    n_streak = gen_aniso_fbm(size, seed + 2, freq_y=3, freq_x=16, octaves=3)
    _f1, edge = gen_worley(size, seed + 3, cells=6)

    albedo = lerp_rgb(dark_rgb, light_rgb, n_base * 0.7 + n_grit * 0.3)
    albedo = mix_rgb(albedo, (0.16, 0.18, 0.17), smoothstep(0.58, 0.86, n_streak) * 0.40)
    cracks = (1.0 - smoothstep(0.012, 0.065, edge)) * max(0.0, min(1.0, float(cracks_strength)))
    albedo = mix_rgb(albedo, (0.11, 0.12, 0.11), cracks)

    rough = np.clip(0.78 + (n_grit - 0.5) * 0.16 + cracks * 0.10, 0.55, 0.96).astype(np.float32)
    bump = np.clip(0.52 + (n_grit - 0.5) * 0.30 - cracks * 0.42, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0), rough, bump


# ---------------------------------------------------------------------------
# UV Projection Helpers (BMesh)
# ---------------------------------------------------------------------------


def apply_box_uvs(bm: Any, scale: float = 1.0) -> None:
    """Apply deterministic triplanar box projection UVs directly onto a BMesh."""
    bm.normal_update()
    uv_layer = bm.loops.layers.uv.verify()
    s = float(scale)
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        if az >= ax and az >= ay:
            for loop in face.loops:
                co = loop.vert.co
                loop[uv_layer].uv = (co.x * s, co.y * s)
        elif ax >= ay:
            for loop in face.loops:
                co = loop.vert.co
                loop[uv_layer].uv = (co.y * s, co.z * s)
        else:
            for loop in face.loops:
                co = loop.vert.co
                loop[uv_layer].uv = (co.x * s, co.z * s)


def apply_cylindrical_uvs(
    bm: Any,
    axis: str = "Z",
    scale_u: float = 1.0,
    scale_v: float = 1.0,
    z_min: float = 0.0,
    z_max: float = 1.0,
) -> None:
    """Apply seam-corrected cylindrical UVs along axis 'X', 'Y', or 'Z'."""
    uv_layer = bm.loops.layers.uv.verify()
    ax = axis.upper()
    inv_span = 1.0 / max(1e-5, float(z_max) - float(z_min))
    su = float(scale_u)
    sv = float(scale_v)
    z0 = float(z_min)
    inv_two_pi = 1.0 / (2.0 * math.pi)
    half_u = 0.5 * abs(su)

    for face in bm.faces:
        coords: list[tuple[float, float]] = []
        for loop in face.loops:
            co = loop.vert.co
            if ax == "X":
                a, b, h = co.y, co.z, co.x
            elif ax == "Y":
                a, b, h = co.x, co.z, co.y
            else:
                a, b, h = co.x, co.y, co.z
            u = (math.atan2(b, a) * inv_two_pi + 0.5) * su
            v = ((h - z0) * inv_span) * sv
            coords.append((u, v))

        if len(coords) >= 3 and half_u > 1e-6:
            u_vals = [c[0] for c in coords]
            if max(u_vals) - min(u_vals) > half_u:
                mid_u = (max(u_vals) + min(u_vals)) * 0.5
                coords = [(u + su if u < mid_u else u, v) for u, v in coords]

        for loop, uv in zip(face.loops, coords):
            loop[uv_layer].uv = uv


# ---------------------------------------------------------------------------
# Optional Standalone PIL Export & Blender Packing + Material Factory
# ---------------------------------------------------------------------------


def save_image_array(
    dest: Path | str,
    arr_float: np.ndarray,
    *,
    jpeg_quality: int = 86,
) -> Path:
    """Save an (H, W, 3|4) float [0..1] array to disk using Pillow (for offline texture generation)."""
    from PIL import Image  # optional runtime dependency outside Blender

    out_path = Path(dest)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    arr = np.asarray(arr_float, dtype=np.float32)
    if arr.ndim == 2:
        arr = np.stack([arr, arr, arr], axis=-1)
    u8 = np.clip(np.round(arr * 255.0), 0, 255).astype(np.uint8)
    mode = "RGBA" if u8.shape[2] == 4 else "RGB"
    img = Image.fromarray(u8[:, :, : (4 if mode == "RGBA" else 3)], mode=mode)
    ext = out_path.suffix.lower()
    if ext in (".jpg", ".jpeg"):
        img.convert("RGB").save(out_path, format="JPEG", quality=max(40, min(98, int(jpeg_quality))))
    else:
        img.save(out_path)
    return out_path


def pack_numpy_texture(
    bpy: Any,
    name: str,
    rgb_float_hwc: np.ndarray,
    *,
    jpeg_quality: int = 84,
    colorspace: str = "sRGB",
    file_format: str = "JPEG",
    alpha_hw: np.ndarray | None = None,
) -> Any:
    """Pack a NumPy float32 [0..1] texture as an embedded Blender `bpy.types.Image`."""
    arr = np.asarray(rgb_float_hwc, dtype=np.float32)
    if arr.ndim == 2:
        arr = np.stack([arr, arr, arr], axis=-1)
    if arr.ndim != 3 or arr.shape[2] < 3:
        raise ValueError(f"Expected (H, W, 3|4) array for texture '{name}', got {arr.shape}")

    h, w = int(arr.shape[0]), int(arr.shape[1])
    use_alpha = alpha_hw is not None or arr.shape[2] >= 4 or file_format.upper() == "PNG"
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(arr[:, :, :3], 0.0, 1.0)
    if alpha_hw is not None:
        rgba[:, :, 3] = np.clip(np.asarray(alpha_hw, dtype=np.float32), 0.0, 1.0)
    elif arr.shape[2] >= 4:
        rgba[:, :, 3] = np.clip(arr[:, :, 3], 0.0, 1.0)

    fmt = "PNG" if use_alpha and file_format.upper() == "PNG" else "JPEG"
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=(fmt == "PNG"))
    img.pixels.foreach_set(rgba.ravel())

    quality = max(40, min(98, int(jpeg_quality)))
    safe = _safe_filename(name)
    ext = "png" if fmt == "PNG" else "jpg"
    with tempfile.TemporaryDirectory(prefix="slxg_pbr_") as tmpdir:
        tmp_path = os.path.join(tmpdir, f"{safe}.{ext}")
        img.filepath_raw = tmp_path
        img.file_format = fmt
        if fmt == "JPEG":
            img.save(filepath=tmp_path, quality=quality)
        else:
            img.save(filepath=tmp_path)
        img.pack()

    img.colorspace_settings.name = colorspace
    return img


def make_pbr_textured_material(
    bpy: Any,
    name: str,
    albedo_rgb: np.ndarray,
    *,
    roughness_map: np.ndarray | None = None,
    bump_map: np.ndarray | None = None,
    bump_strength: float = 0.35,
    normal_height_scale: float = 2.6,
    metallic: float | np.ndarray = 0.0,
    roughness: float = 0.65,
    emission_color: tuple[float, float, float] | tuple[float, float, float, float] | None = None,
    emission_strength: float = 0.0,
    jpeg_quality: int = 84,
) -> Any:
    """Create a Principled BSDF material with packed Albedo, optional ORM, and Sobel Normal maps."""
    mat = bpy.data.materials.new(name=name)
    if not getattr(mat, "use_nodes", True):
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    albedo_img = pack_numpy_texture(
        bpy,
        f"{name}_albedo",
        albedo_rgb,
        jpeg_quality=jpeg_quality,
        colorspace="sRGB",
    )
    albedo_node = nt.nodes.new("ShaderNodeTexImage")
    albedo_node.image = albedo_img
    albedo_node.location = (-480, 260)
    nt.links.new(albedo_node.outputs["Color"], bsdf.inputs["Base Color"])

    if roughness_map is not None:
        rmap = np.clip(np.asarray(roughness_map, dtype=np.float32), 0.04, 1.0)
        if rmap.ndim == 3:
            rmap = rmap[:, :, 0]
        h, w = rmap.shape
        if isinstance(metallic, np.ndarray):
            mmap = np.clip(np.asarray(metallic, dtype=np.float32), 0.0, 1.0)
        else:
            mmap = np.full((h, w), max(0.0, min(1.0, float(metallic))), dtype=np.float32)
        orm = np.stack([np.ones((h, w), dtype=np.float32), rmap, mmap], axis=-1)
        orm_img = pack_numpy_texture(
            bpy,
            f"{name}_orm",
            orm,
            jpeg_quality=max(74, jpeg_quality - 4),
            colorspace="Non-Color",
        )
        orm_node = nt.nodes.new("ShaderNodeTexImage")
        orm_node.image = orm_img
        orm_node.location = (-520, -20)
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        sep.location = (-240, -20)
        nt.links.new(orm_node.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    else:
        bsdf.inputs["Roughness"].default_value = max(0.04, min(1.0, float(roughness)))
        bsdf.inputs["Metallic"].default_value = max(
            0.0,
            min(1.0, float(metallic.mean()) if isinstance(metallic, np.ndarray) else float(metallic)),
        )

    if bump_map is not None and bump_strength > 1e-4:
        nrm_rgb = height_to_normal_rgb(bump_map, strength=normal_height_scale)
        nrm_img = pack_numpy_texture(
            bpy,
            f"{name}_nrm",
            nrm_rgb,
            jpeg_quality=max(76, jpeg_quality - 2),
            colorspace="Non-Color",
        )
        nrm_tex = nt.nodes.new("ShaderNodeTexImage")
        nrm_tex.image = nrm_img
        nrm_tex.location = (-520, -320)
        nrm_node = nt.nodes.new("ShaderNodeNormalMap")
        nrm_node.inputs["Strength"].default_value = float(bump_strength)
        nrm_node.location = (-240, -320)
        nt.links.new(nrm_tex.outputs["Color"], nrm_node.inputs["Color"])
        nt.links.new(nrm_node.outputs["Normal"], bsdf.inputs["Normal"])

    if emission_color is not None and emission_strength > 0.0:
        er = srgb_to_linear_scalar(emission_color[0])
        eg = srgb_to_linear_scalar(emission_color[1])
        eb = srgb_to_linear_scalar(emission_color[2])
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (er, eg, eb, 1.0)
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = float(emission_strength)

    return mat
