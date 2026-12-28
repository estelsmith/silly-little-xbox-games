"""Deterministic procedural UV-PBR texture & organic mesh toolkit for Primal Survival 3D assets.

Pure NumPy + Blender API (zero external pip dependencies). Packs compact JPEG
images directly into Blender datablocks so glTF 2.0 (.glb) exports embed crisp
Albedo (sRGB, up to 512x512), downsampled ORM Occlusion/Roughness/Metallic
(Non-Color, <=128x128: R=AO via glTF Material Output, G=Roughness, B=Metallic),
Tangent-Space Normal (Non-Color, <=256x256), and optional Emissive maps (<=128x128).

All material builders cache by `name` in `bpy.data.materials` (automatically
scoped per model run since `blender_runner.py` clears the scene between builds),
so multiple submeshes sharing a material reuse a single material & texture set.
"""

from __future__ import annotations

import math
import os
import re
import tempfile
from typing import Any

import bmesh
import numpy as np

# ---------------------------------------------------------------------------
# Color & Texture Conversion Helpers
# ---------------------------------------------------------------------------


def _srgb_to_linear_scalar(c: float) -> float:
    c = max(0.0, min(1.0, float(c)))
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _parse_hex_srgb(color: str | tuple[float, float, float]) -> tuple[float, float, float]:
    """Parse '#RRGGBB', 'RRGGBB', or an (r, g, b) sRGB tuple in [0..1]."""
    if isinstance(color, (tuple, list)):
        return (
            max(0.0, min(1.0, float(color[0]))),
            max(0.0, min(1.0, float(color[1]))),
            max(0.0, min(1.0, float(color[2]))),
        )
    h = str(color).strip().lstrip("#")
    if len(h) == 3:
        h = "".join(ch * 2 for ch in h)
    if len(h) != 6:
        raise ValueError(f"Invalid hex color '{color}': expected #RRGGBB")
    return (
        int(h[0:2], 16) / 255.0,
        int(h[2:4], 16) / 255.0,
        int(h[4:6], 16) / 255.0,
    )


def _scale_rgb(
    rgb: tuple[float, float, float], factor: float, add: float = 0.0
) -> tuple[float, float, float]:
    return (
        max(0.0, min(1.0, rgb[0] * factor + add)),
        max(0.0, min(1.0, rgb[1] * factor + add)),
        max(0.0, min(1.0, rgb[2] * factor + add)),
    )


def _safe_filename(name: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_.-]+", "_", name).strip("_")
    return cleaned or "tex"


def _height_to_normal_rgb(height_hw: np.ndarray, strength: float = 2.6) -> np.ndarray:
    """Convert a periodic 2D float32 heightmap [0..1] into a tangent-space normal map [0..1]."""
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


def _smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / max(1e-6, edge1 - edge0), 0.0, 1.0)
    return (t * t * (3.0 - 2.0 * t)).astype(np.float32)


def _lerp_rgb(
    c0: tuple[float, float, float],
    c1: tuple[float, float, float],
    t: np.ndarray,
) -> np.ndarray:
    tt = np.clip(t, 0.0, 1.0)[..., None]
    a = np.array(c0, dtype=np.float32)[None, None, :]
    b = np.array(c1, dtype=np.float32)[None, None, :]
    return (a + (b - a) * tt).astype(np.float32)


def _mix_rgb(
    base_rgb: np.ndarray,
    overlay: tuple[float, float, float] | np.ndarray,
    mask: np.ndarray,
) -> np.ndarray:
    m = np.clip(mask, 0.0, 1.0)[..., None]
    if isinstance(overlay, np.ndarray):
        ov = overlay
    else:
        ov = np.array(overlay, dtype=np.float32)[None, None, :]
    return (base_rgb * (1.0 - m) + ov * m).astype(np.float32)


# ---------------------------------------------------------------------------
# Fast Vectorized Periodic Noise Primitives (Pure NumPy)
# ---------------------------------------------------------------------------


def _periodic_value_noise(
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


def _gen_fbm(
    size: int,
    seed: int,
    octaves: int = 4,
    base_freq: int = 4,
) -> np.ndarray:
    """Deterministic tileable NumPy fractal Brownian motion noise in [0..1]."""
    rng = np.random.default_rng(int(seed))
    out = np.zeros((size, size), dtype=np.float32)
    amp = 1.0
    total = 0.0
    freq = max(1, int(base_freq))
    for _ in range(max(1, int(octaves))):
        out += _periodic_value_noise(size, freq, freq, rng) * amp
        total += amp
        amp *= 0.5
        freq = min(size, freq * 2)
    out /= max(1e-6, total)
    lo = float(out.min())
    hi = float(out.max())
    if hi - lo > 1e-5:
        out = (out - lo) / (hi - lo)
    return out.astype(np.float32)


def _gen_aniso_fbm(
    size: int,
    seed: int,
    freq_y: int,
    freq_x: int,
    octaves: int = 3,
) -> np.ndarray:
    """Anisotropic periodic fBm for streaks, wood grain, bark, horn ridges, and straw."""
    rng = np.random.default_rng(int(seed))
    out = np.zeros((size, size), dtype=np.float32)
    amp = 1.0
    total = 0.0
    fy = max(1, int(freq_y))
    fx = max(1, int(freq_x))
    for _ in range(max(1, int(octaves))):
        out += _periodic_value_noise(size, fy, fx, rng) * amp
        total += amp
        amp *= 0.5
        fy = min(size, fy * 2)
        fx = min(size, fx * 2)
    out /= max(1e-6, total)
    return np.clip(out, 0.0, 1.0).astype(np.float32)


def _gen_worley(
    size: int,
    seed: int,
    cells: int = 8,
    warp_x: np.ndarray | None = None,
    warp_y: np.ndarray | None = None,
) -> tuple[np.ndarray, np.ndarray]:
    """Fast vectorized periodic Worley cellular distances (f1, edge = f2 - f1) in [0..1]."""
    rng = np.random.default_rng(int(seed))
    c = max(2, int(cells))
    px = rng.random((c, c), dtype=np.float32)
    py = rng.random((c, c), dtype=np.float32)

    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32)
    yv = yv * (c / float(size))
    xv = xv * (c / float(size))
    if warp_x is not None:
        xv = (xv + warp_x * float(c)) % float(c)
    if warp_y is not None:
        yv = (yv + warp_y * float(c)) % float(c)

    cy = np.floor(yv).astype(np.int32) % c
    cx = np.floor(xv).astype(np.int32) % c
    fy = yv - np.floor(yv)
    fx = xv - np.floor(xv)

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


# ---------------------------------------------------------------------------
# Blender Image Packing & Principled BSDF Material Factory
# ---------------------------------------------------------------------------


def _pack_numpy_texture(
    bpy: Any,
    name: str,
    rgb_float_hwc: np.ndarray,
    *,
    jpeg_quality: int = 84,
    colorspace: str = "sRGB",
) -> Any:
    """Pack an (H, W, 3) float32 [0..1] array as an embedded JPEG bpy.types.Image."""
    arr = np.asarray(rgb_float_hwc, dtype=np.float32)
    if arr.ndim == 2:
        arr = np.stack([arr, arr, arr], axis=-1)
    if arr.ndim != 3 or arr.shape[2] < 3:
        raise ValueError(f"Expected (H, W, 3) array for texture '{name}', got {arr.shape}")

    h, w = int(arr.shape[0]), int(arr.shape[1])
    rgb = np.clip(arr[:, :, :3], 0.0, 1.0)
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = rgb

    img = bpy.data.images.new(name=name, width=w, height=h, alpha=False)
    # Set colorspace BEFORE pixel write & save so Non-Color maps avoid sRGB gamma distortion.
    img.colorspace_settings.name = colorspace
    img.pixels.foreach_set(rgba.ravel())

    quality = max(45, min(96, int(jpeg_quality)))
    safe = _safe_filename(name)
    with tempfile.TemporaryDirectory(prefix="slxg_ark_pbr_") as tmpdir:
        tmp_path = os.path.join(tmpdir, f"{safe}.jpg")
        img.filepath_raw = tmp_path
        img.file_format = "JPEG"
        img.save(filepath=tmp_path, quality=quality)
        img.pack()

    img.colorspace_settings.name = colorspace
    return img


def _downsample_rgb(arr: np.ndarray, max_dim: int) -> np.ndarray:
    """Fast NumPy box-downsample (with bilinear fallback) for (H, W) or (H, W, C) arrays."""
    src = np.asarray(arr, dtype=np.float32)
    limit = max(1, int(max_dim))
    h, w = int(src.shape[0]), int(src.shape[1])
    if h <= limit and w <= limit:
        return src
    scale = limit / float(max(h, w))
    th = max(1, int(round(h * scale)))
    tw = max(1, int(round(w * scale)))
    if h % th == 0 and w % tw == 0:
        ky = h // th
        kx = w // tw
        if src.ndim == 2:
            return src.reshape(th, ky, tw, kx).mean(axis=(1, 3)).astype(np.float32)
        c = int(src.shape[2])
        return src.reshape(th, ky, tw, kx, c).mean(axis=(1, 3)).astype(np.float32)

    ys = np.clip((np.arange(th, dtype=np.float32) + 0.5) * (h / float(th)) - 0.5, 0.0, float(h - 1))
    xs = np.clip((np.arange(tw, dtype=np.float32) + 0.5) * (w / float(tw)) - 0.5, 0.0, float(w - 1))
    y0 = np.floor(ys).astype(np.int32)
    x0 = np.floor(xs).astype(np.int32)
    y1 = np.minimum(y0 + 1, h - 1)
    x1 = np.minimum(x0 + 1, w - 1)
    wy = (ys - y0)[:, None]
    wx = (xs - x0)[None, :]
    if src.ndim == 3:
        wy = wy[..., None]
        wx = wx[..., None]
    top = src[y0[:, None], x0[None, :]] * (1.0 - wx) + src[y0[:, None], x1[None, :]] * wx
    bot = src[y1[:, None], x0[None, :]] * (1.0 - wx) + src[y1[:, None], x1[None, :]] * wx
    return (top * (1.0 - wy) + bot * wy).astype(np.float32)


def _downsample_normal_rgb(arr: np.ndarray, max_dim: int) -> np.ndarray:
    """Box-downsample a [0..1] tangent-space normal map in [-1..1] vector space and re-normalize."""
    src = np.asarray(arr, dtype=np.float32)
    limit = max(1, int(max_dim))
    h, w = int(src.shape[0]), int(src.shape[1])
    if h <= limit and w <= limit:
        return src
    xyz = src[:, :, :3] * 2.0 - 1.0
    down = _downsample_rgb(xyz, limit)
    nx = down[:, :, 0]
    ny = down[:, :, 1]
    nz = np.clip(down[:, :, 2], 0.05, 1.0)
    xy_len = np.sqrt(nx * nx + ny * ny)
    max_xy = np.sqrt(np.maximum(0.0, 1.0 - nz * nz))
    xy_scale = np.where(xy_len > 1e-8, np.minimum(1.0, max_xy / np.maximum(xy_len, 1e-8)), 1.0)
    nx = nx * xy_scale
    ny = ny * xy_scale
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    nrm = np.stack(
        [
            nx * inv_len * 0.5 + 0.5,
            ny * inv_len * 0.5 + 0.5,
            nz * inv_len * 0.5 + 0.5,
        ],
        axis=-1,
    )
    return np.clip(nrm, 0.0, 1.0).astype(np.float32)


def _get_or_create_gltf_ao_group(bpy: Any) -> Any:
    """Return cached 'glTF Material Output' shader node group with float 'Occlusion' input."""
    group_name = "glTF Material Output"
    existing = bpy.data.node_groups.get(group_name)
    if existing is not None:
        return existing
    node_group = bpy.data.node_groups.new(group_name, "ShaderNodeTree")
    node_group.interface.new_socket(
        name="Occlusion",
        in_out="INPUT",
        socket_type="NodeSocketFloat",
    )
    node_group.nodes.new("NodeGroupInput")
    return node_group


def _build_pbr_material(
    bpy: Any,
    name: str,
    albedo_rgb: np.ndarray,
    *,
    roughness_map: np.ndarray | float | None,
    height_map: np.ndarray | None = None,
    normal_strength: float = 0.75,
    normal_slope: float = 2.8,
    metallic: float | np.ndarray = 0.0,
    ao_map: np.ndarray | None = None,
    emission_rgb: np.ndarray | None = None,
    emission_strength: float = 0.0,
    jpeg_quality: int = 80,
    orm_max_dim: int = 128,
    norm_max_dim: int = 256,
    emissive_max_dim: int = 128,
) -> Any:
    """Create a cached Principled BSDF material with JPEG-packed Albedo, ORM+AO & Normal maps."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    mat = bpy.data.materials.new(name=name)
    if not getattr(mat, "use_nodes", True):
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    # 1. Albedo (sRGB JPEG)
    albedo_img = _pack_numpy_texture(
        bpy,
        f"{name}_albedo",
        albedo_rgb,
        jpeg_quality=jpeg_quality,
        colorspace="sRGB",
    )
    albedo_node = nt.nodes.new("ShaderNodeTexImage")
    albedo_node.image = albedo_img
    albedo_node.location = (-520, 280)
    nt.links.new(albedo_node.outputs["Color"], bsdf.inputs["Base Color"])

    # 2. Packed ORM (Non-Color JPEG <=128x128: R=AO, G=Roughness, B=Metallic) or scalar values
    if roughness_map is None or isinstance(roughness_map, (int, float)):
        r_scalar = 0.5 if roughness_map is None else float(roughness_map)
        bsdf.inputs["Roughness"].default_value = max(0.04, min(1.0, r_scalar))
        m_scalar = float(np.mean(metallic)) if isinstance(metallic, np.ndarray) else float(metallic)
        bsdf.inputs["Metallic"].default_value = max(0.0, min(1.0, m_scalar))
    else:
        rmap = np.clip(np.asarray(roughness_map, dtype=np.float32), 0.04, 1.0)
        if rmap.ndim == 3:
            rmap = rmap[:, :, 0]
        h, w = rmap.shape
        if isinstance(metallic, np.ndarray):
            mmap = np.clip(np.asarray(metallic, dtype=np.float32), 0.0, 1.0)
        else:
            mmap = np.full((h, w), max(0.0, min(1.0, float(metallic))), dtype=np.float32)
        if ao_map is not None:
            amap = np.clip(np.asarray(ao_map, dtype=np.float32), 0.25, 1.0)
        else:
            amap = np.ones((h, w), dtype=np.float32)
        orm = _downsample_rgb(np.stack([amap, rmap, mmap], axis=-1), orm_max_dim)
        orm_img = _pack_numpy_texture(
            bpy,
            f"{name}_orm",
            orm,
            jpeg_quality=max(76, jpeg_quality - 4),
            colorspace="Non-Color",
        )
        orm_node = nt.nodes.new("ShaderNodeTexImage")
        orm_node.image = orm_img
        orm_node.location = (-520, -20)
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        sep.location = (-250, -20)
        nt.links.new(orm_node.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

        # Wire real glTF occlusionTexture using the shared ORM Red channel (0 extra VRAM)
        if ao_map is not None:
            ao_group_node = nt.nodes.new("ShaderNodeGroup")
            ao_group_node.node_tree = _get_or_create_gltf_ao_group(bpy)
            ao_group_node.name = "glTF Material Output"
            ao_group_node.label = "glTF Material Output"
            ao_group_node.location = (10, -140)
            nt.links.new(sep.outputs["Red"], ao_group_node.inputs["Occlusion"])

    # 3. Tangent-Space Normal Map (Non-Color JPEG <=256x256, downsampled in vector space)
    if height_map is not None and float(normal_strength) > 1e-4:
        nrm_rgb = _height_to_normal_rgb(height_map, strength=float(normal_slope))
        nrm_rgb = _downsample_normal_rgb(nrm_rgb, norm_max_dim)
        nrm_img = _pack_numpy_texture(
            bpy,
            f"{name}_nrm",
            nrm_rgb,
            jpeg_quality=max(78, jpeg_quality),
            colorspace="Non-Color",
        )
        nrm_tex = nt.nodes.new("ShaderNodeTexImage")
        nrm_tex.image = nrm_img
        nrm_tex.location = (-520, -320)
        nrm_node = nt.nodes.new("ShaderNodeNormalMap")
        nrm_node.inputs["Strength"].default_value = float(normal_strength)
        nrm_node.location = (-250, -320)
        nt.links.new(nrm_tex.outputs["Color"], nrm_node.inputs["Color"])
        nt.links.new(nrm_node.outputs["Normal"], bsdf.inputs["Normal"])

    # 4. Optional Emissive Texture Map (sRGB JPEG <=128x128 + Emission Strength)
    if emission_rgb is not None and float(emission_strength) > 0.0:
        emis_rgb = _downsample_rgb(emission_rgb, emissive_max_dim)
        emis_img = _pack_numpy_texture(
            bpy,
            f"{name}_emissive",
            emis_rgb,
            jpeg_quality=jpeg_quality,
            colorspace="sRGB",
        )
        emis_node = nt.nodes.new("ShaderNodeTexImage")
        emis_node.image = emis_img
        emis_node.location = (-520, -600)
        if "Emission Color" in bsdf.inputs:
            nt.links.new(emis_node.outputs["Color"], bsdf.inputs["Emission Color"])
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = float(emission_strength)

    return mat


# ---------------------------------------------------------------------------
# 12 Primal Survival PBR Material Builders (Scene-Cached)
# ---------------------------------------------------------------------------


def make_dino_scale_pbr(
    bpy: Any,
    name: str,
    base_hex: str,
    accent_hex: str,
    belly_hex: str | None = None,
    scale_freq: float = 18.0,
    roughness: float = 0.58,
    bump: float = 0.75,
    seed: int = 1,
    size: int = 512,
) -> Any:
    """Organic pebbled reptilian scales + skin crease normal map + subtle mottling."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    sz = int(size)
    base_c = _parse_hex_srgb(base_hex)
    accent_c = _parse_hex_srgb(accent_hex)
    dark_c = _scale_rgb(base_c, 0.56)
    hi_c = _scale_rgb(base_c, 1.18, 0.025)

    yv, _xv = np.mgrid[0:sz, 0:sz].astype(np.float32) / float(sz)
    warp_x = (_gen_fbm(sz, seed + 11, octaves=3, base_freq=3) - 0.5) * 0.08
    warp_y = (_gen_fbm(sz, seed + 17, octaves=3, base_freq=3) - 0.5) * 0.08

    cells_primary = max(6, min(42, int(round(float(scale_freq)))))
    cells_micro = max(12, min(56, int(round(float(scale_freq) * 1.9))))

    f1, edge = _gen_worley(sz, seed, cells=cells_primary, warp_x=warp_x, warp_y=warp_y)
    f1_micro, _edge_micro = _gen_worley(sz, seed + 2, cells=cells_micro)
    n_mottle = _gen_fbm(sz, seed + 3, octaves=4, base_freq=4)
    n_stripe = _gen_aniso_fbm(sz, seed + 4, freq_y=4, freq_x=10, octaves=3)
    n_crease = 1.0 - np.abs(2.0 * _gen_aniso_fbm(sz, seed + 5, freq_y=12, freq_x=4, octaves=3) - 1.0)

    # Domed reptilian pebble scales + dark interstitial skin grooves
    scale_dome = np.sqrt(np.clip(1.0 - f1 * f1 * 1.12, 0.0, 1.0)).astype(np.float32)
    groove = 1.0 - _smoothstep(0.03, 0.22, edge)
    crease_fold = _smoothstep(0.74, 0.94, n_crease)

    albedo = _lerp_rgb(dark_c, hi_c, np.clip(0.32 + scale_dome * 0.58 + (n_mottle - 0.5) * 0.22, 0.0, 1.0))

    # Organic accent mottling & faint dorsal camo bands
    accent_mask = _smoothstep(0.46, 0.78, n_mottle * 0.62 + n_stripe * 0.38)
    albedo = _mix_rgb(albedo, accent_c, accent_mask * 0.62)

    # Optional subtle dappled ventral/belly counter-shading band
    if belly_hex is not None:
        belly_c = _parse_hex_srgb(belly_hex)
        belly_wave = 1.0 - yv * 2.15 + (n_mottle - 0.5) * 0.42
        belly_mask = _smoothstep(0.28, 0.68, belly_wave)
        albedo = _mix_rgb(albedo, belly_c, belly_mask * 0.72)

    # Crevice AO darkening between scales & in skin folds
    ao = np.clip(1.0 - groove * 0.42 - crease_fold * 0.22, 0.42, 1.0).astype(np.float32)
    albedo = np.clip(albedo * (0.68 + 0.32 * ao[..., None]), 0.0, 1.0)

    r_base = max(0.18, min(0.92, float(roughness)))
    rough_map = np.clip(
        r_base - scale_dome * 0.14 + groove * 0.18 + (1.0 - f1_micro) * 0.06,
        0.16,
        0.95,
    ).astype(np.float32)

    height = np.clip(
        0.24 + scale_dome * 0.56 - groove * 0.24 - crease_fold * 0.18 + (1.0 - f1_micro) * 0.14,
        0.0,
        1.0,
    ).astype(np.float32)

    return _build_pbr_material(
        bpy,
        name,
        albedo,
        roughness_map=rough_map,
        height_map=height,
        normal_strength=float(bump),
        normal_slope=2.9,
        metallic=0.0,
        ao_map=ao,
    )


def make_dino_feather_pbr(
    bpy: Any,
    name: str,
    base_hex: str,
    accent_hex: str,
    roughness: float = 0.72,
    bump: float = 0.65,
    seed: int = 2,
    size: int = 512,
) -> Any:
    """Layered directional plumage streaks + micro-barb normal map (Dodo, Raptor plumes)."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    sz = int(size)
    base_c = _parse_hex_srgb(base_hex)
    accent_c = _parse_hex_srgb(accent_hex)
    shadow_c = _scale_rgb(base_c, 0.54)
    quill_c = _scale_rgb(accent_c, 1.15, 0.05)

    yv, xv = np.mgrid[0:sz, 0:sz].astype(np.float32) / float(sz)
    n_var = _gen_fbm(sz, seed, octaves=4, base_freq=5)
    n_fine = _gen_aniso_fbm(sz, seed + 1, freq_y=26, freq_x=8, octaves=3)

    # Overlapping staggered shingle feather tiles
    cols = 8.0
    rows = 10.0
    row_idx = np.floor(yv * rows)
    u_shift = (xv * cols + (row_idx % 2.0) * 0.5 + (n_var - 0.5) * 0.22) % 1.0
    v_local = (yv * rows) % 1.0

    dx = np.abs(u_shift - 0.5) * 2.0  # 0 at center quill, 1 at feather edge
    # Rounded V-tip feather silhouette mask
    feather_edge = 1.0 - _smoothstep(0.68, 0.98, dx + v_local * 0.32)
    # Central rachis (quill spine)
    rachis = 1.0 - _smoothstep(0.03, 0.11, dx)
    # Angled diagonal feather micro-barbs radiating from rachis
    barb_wave = 0.5 + 0.5 * np.sin((dx * 16.0 - v_local * 10.0 + n_fine * 1.4) * 2.0 * math.pi)
    barb_split = _smoothstep(0.25, 0.85, barb_wave)

    # Color: base plumage with accent-tipped fringes & underlap shadows
    tip_mask = _smoothstep(0.45, 0.92, v_local + (n_var - 0.5) * 0.25) * feather_edge
    albedo = _lerp_rgb(shadow_c, base_c, np.clip(0.35 + feather_edge * 0.65, 0.0, 1.0))
    albedo = _mix_rgb(albedo, accent_c, tip_mask * 0.68)
    albedo = _mix_rgb(albedo, quill_c, rachis * 0.35)
    albedo *= (0.86 + 0.20 * barb_split * feather_edge)[..., None]

    # Soft shadow beneath each overlapping row
    overlap_ao = np.clip(0.62 + 0.38 * _smoothstep(0.0, 0.34, v_local) * (0.45 + 0.55 * feather_edge), 0.45, 1.0)
    albedo = np.clip(albedo * (0.72 + 0.28 * overlap_ao[..., None]), 0.0, 1.0)

    r_base = max(0.28, min(0.95, float(roughness)))
    rough_map = np.clip(
        r_base - barb_split * 0.10 + (1.0 - feather_edge) * 0.14 + (n_var - 0.5) * 0.08,
        0.24,
        0.96,
    ).astype(np.float32)

    height = np.clip(
        0.22 + feather_edge * 0.42 + barb_split * 0.22 * feather_edge + rachis * 0.18 - (1.0 - overlap_ao) * 0.25,
        0.0,
        1.0,
    ).astype(np.float32)

    return _build_pbr_material(
        bpy,
        name,
        albedo,
        roughness_map=rough_map,
        height_map=height,
        normal_strength=float(bump),
        normal_slope=2.7,
        metallic=0.0,
        ao_map=overlap_ao.astype(np.float32),
    )


def make_dino_armor_pbr(
    bpy: Any,
    name: str,
    base_hex: str,
    ridge_hex: str,
    roughness: float = 0.52,
    bump: float = 0.85,
    seed: int = 3,
    size: int = 512,
) -> Any:
    """Weathered keratinous bone/horn ridges & osteoderm grooves (Trike frill, Stego plates, Anky shell)."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    sz = int(size)
    base_c = _parse_hex_srgb(base_hex)
    ridge_c = _parse_hex_srgb(ridge_hex)
    crevice_c = _scale_rgb(base_c, 0.44)

    yv, _xv = np.mgrid[0:sz, 0:sz].astype(np.float32) / float(sz)
    n_grain = _gen_aniso_fbm(sz, seed, freq_y=4, freq_x=26, octaves=4)
    n_mottle = _gen_fbm(sz, seed + 1, octaves=4, base_freq=5)
    f1, edge = _gen_worley(sz, seed + 2, cells=7)

    # Stepped transverse horn/keratin growth ridges + longitudinal bone striations
    rings = 0.5 + 0.5 * np.sin((yv * 11.0 + n_mottle * 0.85) * 2.0 * math.pi)
    osteoderm = np.clip(1.0 - f1 * 1.15, 0.0, 1.0)
    grooves = 1.0 - _smoothstep(0.02, 0.15, edge)
    ridge_mask = np.clip(osteoderm * 0.52 + rings * 0.34 + n_grain * 0.24, 0.0, 1.0)

    albedo = _lerp_rgb(base_c, ridge_c, _smoothstep(0.32, 0.82, ridge_mask))
    # Dark weathered cracks & osteoderm pits
    pits = _smoothstep(0.76, 0.94, 1.0 - n_mottle) * 0.45
    albedo = _mix_rgb(albedo, crevice_c, np.clip(grooves * 0.72 + pits, 0.0, 1.0))

    ao = np.clip(1.0 - grooves * 0.48 - pits * 0.30, 0.40, 1.0).astype(np.float32)

    r_base = max(0.18, min(0.90, float(roughness)))
    rough_map = np.clip(
        r_base - _smoothstep(0.55, 0.90, ridge_mask) * 0.16 + grooves * 0.24 + (n_grain - 0.5) * 0.10,
        0.16,
        0.92,
    ).astype(np.float32)

    height = np.clip(
        0.28 + osteoderm * 0.34 + rings * 0.20 + (n_grain - 0.5) * 0.26 - grooves * 0.38 - pits * 0.20,
        0.0,
        1.0,
    ).astype(np.float32)

    return _build_pbr_material(
        bpy,
        name,
        albedo,
        roughness_map=rough_map,
        height_map=height,
        normal_strength=float(bump),
        normal_slope=3.1,
        metallic=0.0,
        ao_map=ao,
    )


def make_shark_skin_pbr(
    bpy: Any,
    name: str,
    dorsal_hex: str,
    belly_hex: str,
    roughness: float = 0.32,
    bump: float = 0.45,
    seed: int = 4,
    size: int = 512,
) -> Any:
    """Sleek hydro-sheen counter-shaded marine skin + subtle dermal denticles & scar detail."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    sz = int(size)
    dorsal_c = _parse_hex_srgb(dorsal_hex)
    belly_c = _parse_hex_srgb(belly_hex)
    scar_c = _scale_rgb(belly_c, 0.92, 0.05)
    dark_c = _scale_rgb(dorsal_c, 0.62)

    yv, xv = np.mgrid[0:sz, 0:sz].astype(np.float32) / float(sz)
    n_mottle = _gen_fbm(sz, seed, octaves=4, base_freq=4)
    n_denticle = _gen_fbm(sz, seed + 1, octaves=3, base_freq=28)
    n_scar_raw = 1.0 - np.abs(2.0 * _gen_aniso_fbm(sz, seed + 2, freq_y=3, freq_x=14, octaves=3) - 1.0)

    # Organic wavy dorsal-to-belly counter-shading
    counter_t = _smoothstep(0.28, 0.72, yv + (n_mottle - 0.5) * 0.24)
    albedo = _lerp_rgb(belly_c, dorsal_c, counter_t)

    # Subtle hydrodynamic dorsal shadow mottling
    dorsal_bar = _smoothstep(0.56, 0.88, n_mottle) * counter_t * 0.42
    albedo = _mix_rgb(albedo, dark_c, dorsal_bar)

    # Fine diagonal dermal denticle micro-diamond sheen
    denticle_grid = 0.5 + 0.5 * np.sin((xv + yv) * 64.0 * math.pi) * np.sin((xv - yv) * 64.0 * math.pi)

    # Faint healed battle scars
    scar_mask = _smoothstep(0.91, 0.985, n_scar_raw) * _smoothstep(0.45, 0.75, n_mottle)
    albedo = _mix_rgb(albedo, scar_c, scar_mask * 0.48)

    r_base = max(0.12, min(0.75, float(roughness)))
    rough_map = np.clip(
        r_base + (n_denticle - 0.5) * 0.10 - counter_t * 0.05 + scar_mask * 0.22,
        0.12,
        0.78,
    ).astype(np.float32)

    height = np.clip(
        0.50 + (denticle_grid - 0.5) * 0.18 + (n_denticle - 0.5) * 0.16 - scar_mask * 0.34,
        0.0,
        1.0,
    ).astype(np.float32)

    return _build_pbr_material(
        bpy,
        name,
        albedo,
        roughness_map=rough_map,
        height_map=height,
        normal_strength=float(bump),
        normal_slope=2.2,
        metallic=0.0,
    )


def make_wing_membrane_pbr(
    bpy: Any,
    name: str,
    base_hex: str,
    vein_hex: str,
    roughness: float = 0.60,
    bump: float = 0.55,
    seed: int = 5,
    size: int = 512,
) -> Any:
    """Stretched leathery patagium with branching vein normal relief (Pteranodon, Dilo frill)."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    sz = int(size)
    base_c = _parse_hex_srgb(base_hex)
    vein_c = _parse_hex_srgb(vein_hex)
    warm_thin_c = _scale_rgb(base_c, 1.22, 0.03)
    edge_dark_c = _scale_rgb(base_c, 0.68)

    n_base = _gen_fbm(sz, seed, octaves=4, base_freq=4)
    n_wrinkle = _gen_aniso_fbm(sz, seed + 1, freq_y=18, freq_x=4, octaves=3)
    # Branching organic veins via ridged multi-frequency fBm
    ridge_major = 1.0 - np.abs(2.0 * _gen_fbm(sz, seed + 2, octaves=4, base_freq=4) - 1.0)
    ridge_minor = 1.0 - np.abs(2.0 * _gen_fbm(sz, seed + 3, octaves=3, base_freq=9) - 1.0)

    vein_major = _smoothstep(0.76, 0.94, ridge_major)
    vein_minor = _smoothstep(0.80, 0.95, ridge_minor) * 0.55
    vein_mask = np.clip(vein_major + vein_minor, 0.0, 1.0)

    albedo = _lerp_rgb(edge_dark_c, warm_thin_c, np.clip(n_base * 0.72 + n_wrinkle * 0.28, 0.0, 1.0))
    albedo = _mix_rgb(albedo, vein_c, vein_mask * 0.78)

    r_base = max(0.22, min(0.90, float(roughness)))
    rough_map = np.clip(
        r_base + (n_wrinkle - 0.5) * 0.14 + vein_mask * 0.12 - n_base * 0.08,
        0.20,
        0.90,
    ).astype(np.float32)

    height = np.clip(
        0.44 + (n_wrinkle - 0.5) * 0.24 + vein_major * 0.34 + vein_minor * 0.16,
        0.0,
        1.0,
    ).astype(np.float32)

    return _build_pbr_material(
        bpy,
        name,
        albedo,
        roughness_map=rough_map,
        height_map=height,
        normal_strength=float(bump),
        normal_slope=2.6,
        metallic=0.0,
    )


def make_bark_pbr(
    bpy: Any,
    name: str,
    base_hex: str,
    dark_hex: str,
    style: str = "palm",
    roughness: float = 0.84,
    bump: float = 0.90,
    seed: int = 6,
    size: int = 512,
) -> Any:
    """Ringed fibrous palm bark, mossy jungle bark, or weathered notched cedar timber grain."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    sz = int(size)
    base_c = _parse_hex_srgb(base_hex)
    dark_c = _parse_hex_srgb(dark_hex)
    hi_c = _scale_rgb(base_c, 1.22, 0.02)
    yv, xv = np.mgrid[0:sz, 0:sz].astype(np.float32) / float(sz)

    st = str(style).strip().lower()
    if st == "palm":
        n_warp = _gen_fbm(sz, seed, octaves=3, base_freq=4)
        n_fiber = _gen_aniso_fbm(sz, seed + 1, freq_y=4, freq_x=28, octaves=3)
        # Stepped horizontal frond-scar rings
        ring_phase = (yv * 11.0 + (n_warp - 0.5) * 0.45) % 1.0
        ring_ledge = _smoothstep(0.0, 0.16, ring_phase) * (1.0 - _smoothstep(0.76, 0.98, ring_phase))
        ring_groove = 1.0 - _smoothstep(0.04, 0.22, ring_phase)
        field = np.clip(ring_ledge * 0.62 + n_fiber * 0.38, 0.0, 1.0)
        albedo = _lerp_rgb(dark_c, hi_c, field)
        albedo = _mix_rgb(albedo, dark_c, ring_groove * 0.72)
        ao = np.clip(1.0 - ring_groove * 0.46, 0.42, 1.0).astype(np.float32)
        height = np.clip(0.24 + ring_ledge * 0.46 + (n_fiber - 0.5) * 0.28 - ring_groove * 0.26, 0.0, 1.0)
    elif st == "cedar":
        # Weathered notched timber & plank cathedral grain
        n_warp = _gen_fbm(sz, seed, octaves=4, base_freq=3)
        n_grain = _gen_aniso_fbm(sz, seed + 1, freq_y=3, freq_x=32, octaves=4)
        n_fine = _gen_aniso_fbm(sz, seed + 2, freq_y=6, freq_x=48, octaves=2)
        cathedral = 0.5 + 0.5 * np.sin((xv * 7.0 + n_warp * 2.2) * 2.0 * math.pi)
        plank_seam = ((xv * 3.0) % 1.0 < 0.018).astype(np.float32)
        grain_mix = np.clip(cathedral * 0.44 + n_grain * 0.38 + n_fine * 0.18, 0.0, 1.0)
        albedo = _lerp_rgb(dark_c, hi_c, grain_mix)
        albedo = _mix_rgb(albedo, _scale_rgb(dark_c, 0.55), plank_seam * 0.78)
        ao = np.clip(1.0 - plank_seam * 0.50 - (1.0 - grain_mix) * 0.18, 0.42, 1.0).astype(np.float32)
        height = np.clip(0.32 + grain_mix * 0.52 - plank_seam * 0.34, 0.0, 1.0)
    else:
        # "jungle": deeply furrowed vertical rainforest bark with damp moss in grooves
        n_ridge = 1.0 - np.abs(2.0 * _gen_aniso_fbm(sz, seed, freq_y=3, freq_x=18, octaves=4) - 1.0)
        n_chunk = _gen_aniso_fbm(sz, seed + 1, freq_y=7, freq_x=12, octaves=3)
        n_moss = _gen_fbm(sz, seed + 2, octaves=4, base_freq=5)
        furrow = np.clip(n_ridge * 0.66 + n_chunk * 0.34, 0.0, 1.0)
        albedo = _lerp_rgb(dark_c, hi_c, furrow)
        moss_mask = _smoothstep(0.56, 0.80, n_moss) * (1.0 - furrow * 0.45)
        albedo = _mix_rgb(albedo, (0.20, 0.36, 0.15), moss_mask * 0.68)
        ao = np.clip(0.55 + furrow * 0.45, 0.45, 1.0).astype(np.float32)
        height = np.clip(0.14 + furrow * 0.76 + moss_mask * 0.08, 0.0, 1.0)

    r_base = max(0.38, min(0.96, float(roughness)))
    rough_map = np.clip(r_base + (0.5 - height) * 0.18, 0.42, 0.96).astype(np.float32)

    return _build_pbr_material(
        bpy,
        name,
        np.clip(albedo, 0.0, 1.0),
        roughness_map=rough_map,
        height_map=height.astype(np.float32),
        normal_strength=float(bump),
        normal_slope=3.2,
        metallic=0.0,
        ao_map=ao,
    )


def make_foliage_pbr(
    bpy: Any,
    name: str,
    base_hex: str,
    vein_hex: str,
    style: str = "frond",
    roughness: float = 0.58,
    bump: float = 0.65,
    seed: int = 7,
    size: int = 512,
) -> Any:
    """Rich midrib/veined tropical leaf clusters & serrated palm fronds."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    sz = int(size)
    base_c = _parse_hex_srgb(base_hex)
    vein_c = _parse_hex_srgb(vein_hex)
    deep_c = _scale_rgb(base_c, 0.48)
    sun_c = _scale_rgb(base_c, 1.24, 0.03)
    yv, xv = np.mgrid[0:sz, 0:sz].astype(np.float32) / float(sz)

    st = str(style).strip().lower()
    if st == "frond":
        n_var = _gen_fbm(sz, seed, octaves=3, base_freq=5)
        # Central palm frond midrib + sweeping diagonal chevron leaflet ribs
        center_dist = np.abs(xv - 0.5) * 2.0
        midrib = 1.0 - _smoothstep(0.02, 0.08, center_dist)
        leaflet_phase = (yv * 14.0 - center_dist * 4.5 + (n_var - 0.5) * 0.18) % 1.0
        leaflet_rib = 1.0 - _smoothstep(0.06, 0.24, np.abs(leaflet_phase - 0.5) * 2.0)
        leaflet_gap = 1.0 - _smoothstep(0.0, 0.14, np.minimum(leaflet_phase, 1.0 - leaflet_phase))
        albedo = _lerp_rgb(deep_c, sun_c, np.clip(0.32 + (1.0 - leaflet_gap) * 0.50 + n_var * 0.24, 0.0, 1.0))
        albedo = _mix_rgb(albedo, vein_c, np.clip(midrib * 0.85 + leaflet_rib * 0.48, 0.0, 1.0))
        ao = np.clip(1.0 - leaflet_gap * 0.42, 0.46, 1.0).astype(np.float32)
        height = np.clip(0.36 + midrib * 0.34 + leaflet_rib * 0.24 - leaflet_gap * 0.32, 0.0, 1.0)
    elif st == "bush":
        # Dense crisp tropical shrub leaf facets
        f1, edge = _gen_worley(sz, seed, cells=14)
        n_sun = _gen_fbm(sz, seed + 1, octaves=4, base_freq=5)
        leaf_dome = np.clip(1.0 - f1 * 1.12, 0.0, 1.0)
        gap = 1.0 - _smoothstep(0.03, 0.18, edge)
        albedo = _lerp_rgb(deep_c, sun_c, np.clip(leaf_dome * 0.58 + n_sun * 0.42, 0.0, 1.0))
        albedo = _mix_rgb(albedo, vein_c, _smoothstep(0.68, 0.94, leaf_dome) * 0.45)
        albedo = _mix_rgb(albedo, deep_c, gap * 0.65)
        ao = np.clip(1.0 - gap * 0.45, 0.45, 1.0).astype(np.float32)
        height = np.clip(0.28 + leaf_dome * 0.56 - gap * 0.26, 0.0, 1.0)
    else:
        # "canopy": lush overlapping tropical broadleaf canopy with branching veins
        f1, edge = _gen_worley(sz, seed, cells=9)
        n_sun = _gen_fbm(sz, seed + 1, octaves=4, base_freq=4)
        n_vein = 1.0 - np.abs(2.0 * _gen_fbm(sz, seed + 2, octaves=4, base_freq=8) - 1.0)
        leaf_body = np.clip(1.0 - f1 * 1.05, 0.0, 1.0)
        underlap = 1.0 - _smoothstep(0.02, 0.16, edge)
        vein_mask = _smoothstep(0.76, 0.94, n_vein) * (1.0 - underlap * 0.7)
        albedo = _lerp_rgb(deep_c, sun_c, np.clip(leaf_body * 0.46 + n_sun * 0.54, 0.0, 1.0))
        albedo = _mix_rgb(albedo, vein_c, vein_mask * 0.62)
        albedo = _mix_rgb(albedo, deep_c, underlap * 0.58)
        ao = np.clip(1.0 - underlap * 0.44, 0.46, 1.0).astype(np.float32)
        height = np.clip(0.30 + leaf_body * 0.44 + vein_mask * 0.22 - underlap * 0.28, 0.0, 1.0)

    r_base = max(0.24, min(0.88, float(roughness)))
    rough_map = np.clip(r_base - (height - 0.5) * 0.22, 0.24, 0.88).astype(np.float32)

    return _build_pbr_material(
        bpy,
        name,
        np.clip(albedo, 0.0, 1.0),
        roughness_map=rough_map,
        height_map=height.astype(np.float32),
        normal_strength=float(bump),
        normal_slope=2.7,
        metallic=0.0,
        ao_map=ao,
    )


def make_rock_pbr(
    bpy: Any,
    name: str,
    base_hex: str,
    vein_hex: str,
    moss_hex: str | None = None,
    roughness: float = 0.86,
    bump: float = 0.95,
    seed: int = 8,
    size: int = 512,
) -> Any:
    """Stratified coastal limestone/basalt cracks, pebble pits, mineral veins & optional moss."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    sz = int(size)
    base_c = _parse_hex_srgb(base_hex)
    vein_c = _parse_hex_srgb(vein_hex)
    dark_c = _scale_rgb(base_c, 0.52)
    hi_c = _scale_rgb(base_c, 1.24, 0.02)

    yv, _xv = np.mgrid[0:sz, 0:sz].astype(np.float32) / float(sz)
    n_macro = _gen_fbm(sz, seed, octaves=4, base_freq=4)
    n_grit = _gen_fbm(sz, seed + 1, octaves=3, base_freq=22)
    f1, edge = _gen_worley(sz, seed + 2, cells=6)
    _f1b, edge_fine = _gen_worley(sz, seed + 3, cells=14)

    # Sedimentary strata layers + crisp Voronoi fracture cracks
    strata = 0.5 + 0.5 * np.sin((yv * 6.0 + n_macro * 1.45) * 2.0 * math.pi)
    crack_major = 1.0 - _smoothstep(0.015, 0.11, edge)
    crack_minor = (1.0 - _smoothstep(0.012, 0.075, edge_fine)) * 0.55
    cracks = np.clip(crack_major + crack_minor, 0.0, 1.0)

    # Mineral veins tracing fracture rims & strata seams
    vein_mask = _smoothstep(0.62, 0.90, strata * 0.55 + (1.0 - edge) * 0.45) * _smoothstep(0.35, 0.72, n_macro)

    rock_t = np.clip(n_macro * 0.46 + strata * 0.30 + n_grit * 0.24, 0.0, 1.0)
    albedo = _lerp_rgb(dark_c, hi_c, rock_t)
    albedo = _mix_rgb(albedo, vein_c, vein_mask * 0.58)
    albedo = _mix_rgb(albedo, _scale_rgb(dark_c, 0.52), cracks * 0.78)

    moss_mask = np.zeros((sz, sz), dtype=np.float32)
    if moss_hex is not None:
        moss_c = _parse_hex_srgb(moss_hex)
        n_moss = _gen_fbm(sz, seed + 4, octaves=4, base_freq=5)
        moss_mask = _smoothstep(0.54, 0.78, n_moss + cracks * 0.22)
        albedo = _mix_rgb(albedo, moss_c, moss_mask * 0.78)

    ao = np.clip(1.0 - cracks * 0.52, 0.38, 1.0).astype(np.float32)

    r_base = max(0.42, min(0.98, float(roughness)))
    rough_map = np.clip(
        r_base + (n_grit - 0.5) * 0.14 - vein_mask * 0.14 + cracks * 0.10 + moss_mask * 0.08,
        0.38,
        0.98,
    ).astype(np.float32)

    height = np.clip(
        0.50 + (strata - 0.5) * 0.28 + (f1 - 0.5) * 0.22 + (n_grit - 0.5) * 0.24 - crack_major * 0.46 - crack_minor * 0.22,
        0.0,
        1.0,
    ).astype(np.float32)

    return _build_pbr_material(
        bpy,
        name,
        np.clip(albedo, 0.0, 1.0),
        roughness_map=rough_map,
        height_map=height,
        normal_strength=float(bump),
        normal_slope=3.3,
        metallic=0.0,
        ao_map=ao,
    )


def make_thatch_pbr(
    bpy: Any,
    name: str,
    base_hex: str = "#B8985A",
    dark_hex: str = "#7A5F32",
    roughness: float = 0.86,
    bump: float = 0.92,
    seed: int = 9,
    size: int = 512,
) -> Any:
    """Layered golden-tan woven straw stalks with cross-lashed ties & deep directional normal grain."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    sz = int(size)
    base_c = _parse_hex_srgb(base_hex)
    dark_c = _parse_hex_srgb(dark_hex)
    sun_c = _scale_rgb(base_c, 1.18, 0.03)
    yv, xv = np.mgrid[0:sz, 0:sz].astype(np.float32) / float(sz)

    n_stalk = _gen_aniso_fbm(sz, seed, freq_y=5, freq_x=44, octaves=4)
    n_stalk_fine = _gen_aniso_fbm(sz, seed + 1, freq_y=12, freq_x=64, octaves=2)
    n_bundle = _gen_fbm(sz, seed + 2, octaves=3, base_freq=5)

    # Staggered layered thatch tiers + crisp straw stalk separation
    tier_phase = (yv * 5.0 + (n_bundle - 0.5) * 0.16) % 1.0
    tier_shadow = 1.0 - _smoothstep(0.0, 0.18, tier_phase)
    stalk_rib = 0.5 + 0.5 * np.sin((xv * 38.0 + n_bundle * 1.6) * 2.0 * math.pi)
    stalk = np.clip(n_stalk * 0.55 + n_stalk_fine * 0.25 + stalk_rib * 0.20, 0.0, 1.0)

    # Horizontal cross-lashed reed ties across each bundle tier
    lash_band = _smoothstep(0.045, 0.012, np.abs(tier_phase - 0.26))

    albedo = _lerp_rgb(dark_c, sun_c, stalk)
    albedo = _mix_rgb(albedo, _scale_rgb(dark_c, 0.65), tier_shadow * 0.68)
    albedo = _mix_rgb(albedo, _scale_rgb(dark_c, 0.78), lash_band * 0.72)

    ao = np.clip(1.0 - tier_shadow * 0.44 - (1.0 - stalk) * 0.20, 0.42, 1.0).astype(np.float32)

    r_base = max(0.50, min(0.98, float(roughness)))
    rough_map = np.clip(r_base - stalk * 0.10 + tier_shadow * 0.08, 0.52, 0.98).astype(np.float32)

    height = np.clip(
        0.22 + stalk * 0.58 - tier_shadow * 0.28 + lash_band * 0.24,
        0.0,
        1.0,
    ).astype(np.float32)

    return _build_pbr_material(
        bpy,
        name,
        np.clip(albedo, 0.0, 1.0),
        roughness_map=rough_map,
        height_map=height,
        normal_strength=float(bump),
        normal_slope=3.3,
        metallic=0.0,
        ao_map=ao,
    )


def make_metal_pbr(
    bpy: Any,
    name: str,
    base_hex: str,
    wear_hex: str,
    metallic: float = 0.72,
    roughness: float = 0.38,
    style: str = "forged",
    bump: float = 0.70,
    seed: int = 10,
    size: int = 512,
) -> Any:
    """Hammered forged steel OR machined ancient Relic gunmetal with geometric seams & circuit grooves."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    sz = int(size)
    base_c = _parse_hex_srgb(base_hex)
    wear_c = _parse_hex_srgb(wear_hex)
    dark_c = _scale_rgb(base_c, 0.50)
    yv, xv = np.mgrid[0:sz, 0:sz].astype(np.float32) / float(sz)

    st = str(style).strip().lower()
    m_base = max(0.0, min(1.0, float(metallic)))
    r_base = max(0.10, min(0.88, float(roughness)))

    if st == "relic":
        # Machined ancient Relic gunmetal with crisp geometric panels & recessed circuit traces
        n_brush = _gen_aniso_fbm(sz, seed, freq_y=40, freq_x=4, octaves=3)
        n_mottle = _gen_fbm(sz, seed + 1, octaves=3, base_freq=6)

        # Primary 2x2 chamfered armor plates + diagonal bevel cuts
        px = (xv * 2.0) % 1.0
        py = (yv * 2.0) % 1.0
        diag = np.abs((px - 0.5) + (py - 0.5))
        seam_grid = (px < 0.018) | (px > 0.982) | (py < 0.018) | (py > 0.982)
        seam_chamfer = (np.abs(diag - 0.62) < 0.016)
        seams = (seam_grid | seam_chamfer).astype(np.float32)
        seam_bevel = (
            ((px < 0.045) | (px > 0.955) | (py < 0.045) | (py > 0.955)) & (~seam_grid)
        ).astype(np.float32)

        # Fine rectilinear circuit trace grooves inside panels
        cx = (xv * 8.0) % 1.0
        cy = (yv * 8.0) % 1.0
        trace_h = ((np.abs(cy - 0.5) < 0.032) & (n_mottle > 0.46)).astype(np.float32)
        trace_v = ((np.abs(cx - 0.5) < 0.032) & (n_mottle < 0.54)).astype(np.float32)
        circuits = np.clip((trace_h + trace_v) * (1.0 - seams), 0.0, 1.0)

        albedo = _lerp_rgb(dark_c, _scale_rgb(base_c, 1.24, 0.02), n_brush * 0.65 + n_mottle * 0.35)
        albedo = _mix_rgb(albedo, wear_c, np.clip(seam_bevel * 0.62 + circuits * 0.46, 0.0, 1.0))
        albedo = _mix_rgb(albedo, _scale_rgb(dark_c, 0.40), seams * 0.88)

        metal_map = np.clip(m_base + seam_bevel * 0.16 - seams * 0.36, 0.15, 1.0).astype(np.float32)
        rough_map = np.clip(r_base + (n_brush - 0.5) * 0.12 - seam_bevel * 0.12 + seams * 0.32, 0.12, 0.85).astype(np.float32)
        ao = np.clip(1.0 - seams * 0.55 - circuits * 0.18, 0.38, 1.0).astype(np.float32)
        height = np.clip(0.58 + (n_brush - 0.5) * 0.12 + seam_bevel * 0.14 - seams * 0.46 - circuits * 0.22, 0.0, 1.0)
    else:
        # "forged": hammered dark forged steel with peened dimples & edge wear scratches
        f1, _edge = _gen_worley(sz, seed, cells=14)
        n_brush = _gen_aniso_fbm(sz, seed + 1, freq_y=34, freq_x=4, octaves=3)
        n_mottle = _gen_fbm(sz, seed + 2, octaves=4, base_freq=5)
        n_scratch = _gen_aniso_fbm(sz, seed + 3, freq_y=26, freq_x=3, octaves=3)

        dimple_ridge = np.clip(f1 * 1.15, 0.0, 1.0)
        wear_mask = np.clip(
            _smoothstep(0.62, 0.88, dimple_ridge) * 0.55
            + _smoothstep(0.72, 0.88, n_scratch) * _smoothstep(0.35, 0.72, n_mottle) * 0.75,
            0.0,
            1.0,
        )
        albedo = _lerp_rgb(dark_c, _scale_rgb(base_c, 1.25, 0.02), dimple_ridge * 0.52 + n_brush * 0.28 + n_mottle * 0.20)
        albedo = _mix_rgb(albedo, wear_c, wear_mask * 0.78)

        metal_map = np.clip(m_base + wear_mask * 0.20 - (1.0 - dimple_ridge) * 0.18, 0.20, 1.0).astype(np.float32)
        rough_map = np.clip(r_base - wear_mask * 0.18 + (1.0 - dimple_ridge) * 0.20 + (n_mottle - 0.5) * 0.10, 0.12, 0.88).astype(np.float32)
        ao = np.clip(0.66 + dimple_ridge * 0.34, 0.50, 1.0).astype(np.float32)
        height = np.clip(0.36 + dimple_ridge * 0.42 + (n_brush - 0.5) * 0.18 - wear_mask * 0.12, 0.0, 1.0)

    return _build_pbr_material(
        bpy,
        name,
        np.clip(albedo, 0.0, 1.0),
        roughness_map=rough_map,
        height_map=height.astype(np.float32),
        normal_strength=float(bump),
        normal_slope=2.9,
        metallic=metal_map,
        ao_map=ao,
    )


def make_leather_pbr(
    bpy: Any,
    name: str,
    base_hex: str,
    stitch_hex: str,
    roughness: float = 0.68,
    bump: float = 0.65,
    seed: int = 11,
    size: int = 256,
) -> Any:
    """Pebbled rawhide/leather wrap & straps with subtle crease folds & saddle stitching."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    sz = int(size)
    base_c = _parse_hex_srgb(base_hex)
    stitch_c = _parse_hex_srgb(stitch_hex)
    dark_c = _scale_rgb(base_c, 0.58)
    hi_c = _scale_rgb(base_c, 1.20, 0.02)

    yv, xv = np.mgrid[0:sz, 0:sz].astype(np.float32) / float(sz)
    f1, edge = _gen_worley(sz, seed, cells=22)
    n_wear = _gen_fbm(sz, seed + 1, octaves=4, base_freq=5)
    n_crease = 1.0 - np.abs(2.0 * _gen_fbm(sz, seed + 2, octaves=3, base_freq=6) - 1.0)

    pebble = np.clip(1.0 - f1 * 1.15, 0.0, 1.0)
    pebble_groove = 1.0 - _smoothstep(0.03, 0.20, edge)
    crease = _smoothstep(0.78, 0.95, n_crease)

    albedo = _lerp_rgb(dark_c, hi_c, np.clip(0.35 + pebble * 0.42 + n_wear * 0.28, 0.0, 1.0))
    albedo = _mix_rgb(albedo, dark_c, np.clip(pebble_groove * 0.36 + crease * 0.40, 0.0, 1.0))

    # Subtle twin dashed saddle-stitch rows along strap borders
    stitch_row = (np.abs(yv - 0.12) < 0.018) | (np.abs(yv - 0.88) < 0.018)
    stitch_dash = ((xv * 18.0) % 1.0) < 0.56
    stitches = (stitch_row & stitch_dash).astype(np.float32)
    albedo = _mix_rgb(albedo, stitch_c, stitches * 0.88)

    ao = np.clip(1.0 - pebble_groove * 0.28 - crease * 0.22, 0.50, 1.0).astype(np.float32)

    r_base = max(0.28, min(0.92, float(roughness)))
    rough_map = np.clip(
        r_base - pebble * 0.12 + pebble_groove * 0.16 + stitches * 0.18 + (n_wear - 0.5) * 0.10,
        0.24,
        0.94,
    ).astype(np.float32)

    height = np.clip(
        0.38 + pebble * 0.36 - pebble_groove * 0.18 - crease * 0.18 + stitches * 0.30,
        0.0,
        1.0,
    ).astype(np.float32)

    return _build_pbr_material(
        bpy,
        name,
        np.clip(albedo, 0.0, 1.0),
        roughness_map=rough_map,
        height_map=height,
        normal_strength=float(bump),
        normal_slope=2.6,
        metallic=0.0,
        ao_map=ao,
    )


def make_emissive_crystal_pbr(
    bpy: Any,
    name: str,
    color_hex: str,
    strength: float = 2.6,
    roughness: float = 0.18,
    seed: int = 12,
    size: int = 128,
) -> Any:
    """Glowing faceted crystalline plasma / embers / cyan scroll energy with emissive veins."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    # Pure emissive crystals/plasma/embers stay crisp at <=128x128 and omit redundant ORM/normal maps
    sz = min(int(size), 128)
    core_c = _parse_hex_srgb(color_hex)
    deep_c = _scale_rgb(core_c, 0.38)
    hot_c = _scale_rgb(core_c, 1.25, 0.24)

    f1, edge = _gen_worley(sz, seed, cells=7)
    _f1b, edge_fine = _gen_worley(sz, seed + 1, cells=14)
    n_energy = _gen_fbm(sz, seed + 2, octaves=4, base_freq=5)

    # Faceted crystalline planes + glowing internal energy veins
    facet = np.clip(1.0 - f1 * 0.85, 0.0, 1.0)
    vein = np.clip((1.0 - _smoothstep(0.015, 0.14, edge)) + (1.0 - _smoothstep(0.01, 0.08, edge_fine)) * 0.45, 0.0, 1.0)

    albedo = _lerp_rgb(deep_c, core_c, np.clip(facet * 0.65 + n_energy * 0.35, 0.0, 1.0))
    albedo = _mix_rgb(albedo, hot_c, vein * 0.80)

    # Emissive map burns hottest along internal plasma veins & bright crystal cores
    emissive = _lerp_rgb(_scale_rgb(core_c, 0.55), core_c, np.clip(facet * 0.55 + n_energy * 0.45, 0.0, 1.0))
    emissive = _mix_rgb(emissive, hot_c, np.clip(vein * 0.90 + _smoothstep(0.68, 0.96, n_energy) * 0.35, 0.0, 1.0))

    r_base = max(0.06, min(0.65, float(roughness)))

    return _build_pbr_material(
        bpy,
        name,
        np.clip(albedo, 0.0, 1.0),
        roughness_map=r_base,
        height_map=None,
        normal_strength=0.0,
        metallic=0.05,
        emission_rgb=np.clip(emissive, 0.0, 1.0),
        emission_strength=float(strength),
    )


# ---------------------------------------------------------------------------
# Organic Mesh, Displacement & Headless UV Projection Helpers
# ---------------------------------------------------------------------------


def apply_box_uvs_bmesh(bm: Any, scale: float = 1.0) -> None:
    """Apply deterministic triplanar box projection UVs directly onto a BMesh."""
    bm.normal_update()
    uv_layer = bm.loops.layers.uv.verify()
    s = float(scale)
    for face in bm.faces:
        n = face.normal
        ax = abs(n.x)
        ay = abs(n.y)
        az = abs(n.z)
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


def auto_uv_box_project(obj: Any, scale: float = 1.0) -> Any:
    """Fast deterministic box/triplanar UV unwrap in bmesh (headless-safe, no Viewport needed)."""
    if obj is None or getattr(obj, "type", None) != "MESH" or obj.data is None:
        return obj
    if len(obj.data.polygons) == 0:
        return obj

    bm = bmesh.new()
    try:
        bm.from_mesh(obj.data)
        apply_box_uvs_bmesh(bm, scale=float(scale))
        bm.to_mesh(obj.data)
    finally:
        bm.free()
    obj.data.update()
    return obj


def auto_uv_cylindrical_project(
    obj: Any,
    axis: str = "Z",
    scale_u: float = 1.0,
    scale_v: float = 1.0,
) -> Any:
    """Seam-corrected cylindrical UV unwrap along 'X', 'Y', or 'Z' (great for trunks & shafts)."""
    if obj is None or getattr(obj, "type", None) != "MESH" or obj.data is None:
        return obj
    if len(obj.data.polygons) == 0:
        return obj

    ax = str(axis).upper()
    su = float(scale_u)
    sv = float(scale_v)
    inv_two_pi = 1.0 / (2.0 * math.pi)
    half_u = 0.5 * abs(su)

    bm = bmesh.new()
    try:
        bm.from_mesh(obj.data)
        uv_layer = bm.loops.layers.uv.verify()
        if ax == "X":
            hs = [v.co.x for v in bm.verts]
        elif ax == "Y":
            hs = [v.co.y for v in bm.verts]
        else:
            hs = [v.co.z for v in bm.verts]
        h_min = min(hs) if hs else 0.0
        h_max = max(hs) if hs else 1.0
        inv_span = 1.0 / max(1e-5, h_max - h_min)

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
                v = ((h - h_min) * inv_span) * sv
                coords.append((u, v))

            if len(coords) >= 3 and half_u > 1e-6:
                u_vals = [c[0] for c in coords]
                if max(u_vals) - min(u_vals) > half_u:
                    mid_u = (max(u_vals) + min(u_vals)) * 0.5
                    coords = [(u + su if u < mid_u else u, v) for u, v in coords]

            for loop, uv in zip(face.loops, coords):
                loop[uv_layer].uv = uv

        bm.to_mesh(obj.data)
    finally:
        bm.free()
    obj.data.update()
    return obj


def smooth_mesh_organic(
    obj: Any,
    subdiv: int = 0,
    bevel_width: float = 0.0,
    crease_angle_deg: float = 42.0,
) -> Any:
    """Apply optional bevel & Catmull-Clark subdiv (baked headlessly) + smooth crease normals.

    Works identically for static AND animated (`exportAnimations: true`) models because
    modifiers are baked directly into `obj.data` via depsgraph evaluation, and sharp creases
    are written to the mesh's `sharp_edge` attribute for glTF 2.0 export.
    """
    import bpy

    if obj is None or getattr(obj, "type", None) != "MESH" or obj.data is None:
        return obj
    if len(obj.data.polygons) == 0:
        return obj

    crease_rad = math.radians(max(0.0, min(180.0, float(crease_angle_deg))))
    sub_levels = max(0, int(subdiv))
    bev_w = max(0.0, float(bevel_width))

    if bev_w > 1e-6 or sub_levels > 0:
        orig_mesh = obj.data
        orig_name = orig_mesh.name
        orig_mats = list(orig_mesh.materials)
        added_mods: list[Any] = []

        if bev_w > 1e-6:
            bev = obj.modifiers.new(name="_ARK_Bevel", type="BEVEL")
            bev.width = bev_w
            bev.segments = 2
            bev.limit_method = "ANGLE"
            bev.angle_limit = crease_rad
            if hasattr(bev, "use_clamp_overlap"):
                bev.use_clamp_overlap = True
            added_mods.append(bev)

        if sub_levels > 0:
            sub = obj.modifiers.new(name="_ARK_Subsurf", type="SUBSURF")
            sub.subdivision_type = "CATMULL_CLARK"
            sub.levels = sub_levels
            sub.render_levels = sub_levels
            added_mods.append(sub)

        bpy.context.view_layer.update()
        depsgraph = bpy.context.evaluated_depsgraph_get()
        eval_obj = obj.evaluated_get(depsgraph)
        baked_mesh = bpy.data.meshes.new_from_object(eval_obj)

        for mod in added_mods:
            obj.modifiers.remove(mod)

        if len(baked_mesh.vertices) > 0:
            if len(baked_mesh.materials) == 0 and orig_mats:
                for mat in orig_mats:
                    baked_mesh.materials.append(mat)
            obj.data = baked_mesh
            if orig_mesh.users == 0:
                bpy.data.meshes.remove(orig_mesh)
            baked_mesh.name = orig_name
        else:
            bpy.data.meshes.remove(baked_mesh)

    # Set smooth shading across all faces & mark edges sharper than crease_angle_deg
    bm = bmesh.new()
    try:
        bm.from_mesh(obj.data)
        bm.normal_update()
        for face in bm.faces:
            face.smooth = True
        for edge in bm.edges:
            if len(edge.link_faces) == 2:
                edge.smooth = edge.calc_face_angle(0.0) <= crease_rad
            else:
                edge.smooth = True
        bm.to_mesh(obj.data)
    finally:
        bm.free()
    obj.data.update()
    return obj


def add_surface_displacement(
    obj: Any,
    amplitude: float = 0.02,
    freq: float = 4.0,
    seed: int = 1,
) -> Any:
    """Gentle deterministic 3D vertex noise displacement along normals (seam-safe)."""
    if obj is None or getattr(obj, "type", None) != "MESH" or obj.data is None:
        return obj
    mesh = obj.data
    n_verts = len(mesh.vertices)
    amp = float(amplitude)
    if n_verts == 0 or abs(amp) <= 1e-7:
        return obj

    mesh.update()
    coords = np.empty(n_verts * 3, dtype=np.float32)
    normals = np.empty(n_verts * 3, dtype=np.float32)
    mesh.vertices.foreach_get("co", coords)
    mesh.vertices.foreach_get("normal", normals)
    p = coords.reshape((n_verts, 3))
    n = normals.reshape((n_verts, 3))

    # Deterministic 3-octave 3D spatial wave-noise (pure function of 3D pos -> zero seam tears)
    rng = np.random.default_rng(int(seed))
    disp = np.zeros(n_verts, dtype=np.float32)
    weight = 1.0
    total_w = 0.0
    f = max(0.05, float(freq))

    for _ in range(3):
        dirs = rng.normal(0.0, 1.0, size=(3, 3)).astype(np.float32)
        norms = np.linalg.norm(dirs, axis=1, keepdims=True)
        dirs /= np.maximum(norms, 1e-6)
        phases = rng.uniform(0.0, 2.0 * math.pi, size=(3,)).astype(np.float32)
        proj = (p @ dirs.T) * (f * 2.0 * math.pi) + phases[None, :]
        oct_val = (np.sin(proj[:, 0]) * np.cos(proj[:, 1]) + np.sin(proj[:, 2])) * 0.5
        disp += oct_val * weight
        total_w += weight
        weight *= 0.5
        f *= 2.03

    disp = (disp / max(1e-6, total_w)) * amp
    new_p = p + n * disp[:, None]
    mesh.vertices.foreach_set("co", new_p.ravel())
    mesh.update()
    return obj
