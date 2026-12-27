"""Deterministic procedural UV-PBR texture library for Sludge Squad 3D assets.

Pure NumPy + Blender API (zero external pip dependencies). Packs compact JPEG
images directly into Blender datablocks so glTF 2.0 (.glb) exports embed small
`image/jpeg` buffers (~8-18 KB @ 256x256) with crisp PS3-era surface wear,
normal detail, and metallic/roughness variation.
"""

from __future__ import annotations

import math
import os
import re
import tempfile
from typing import Any

import bpy
import numpy as np

# ---------------------------------------------------------------------------
# Color & Image Helpers
# ---------------------------------------------------------------------------


def _srgb_to_linear_scalar(c: float) -> float:
    c = max(0.0, min(1.0, float(c)))
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _safe_filename(name: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_.-]+", "_", name).strip("_")
    return cleaned or "tex"


def _height_to_normal_rgb(height_hw: np.ndarray, strength: float = 2.4) -> np.ndarray:
    """Convert a periodic 2D float32 heightmap [0..1] into a tangent-space normal map [0..1]."""
    h = np.asarray(height_hw, dtype=np.float32)
    # Periodic Sobel derivatives for clean tileable normals
    gx = (
        (np.roll(np.roll(h, -1, axis=1), -1, axis=0) - np.roll(np.roll(h, 1, axis=1), -1, axis=0))
        + 2.0 * (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1))
        + (np.roll(np.roll(h, -1, axis=1), 1, axis=0) - np.roll(np.roll(h, 1, axis=1), 1, axis=0))
    ) * (0.25 * strength)
    gy = (
        (np.roll(np.roll(h, -1, axis=0), -1, axis=1) - np.roll(np.roll(h, 1, axis=0), -1, axis=1))
        + 2.0 * (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0))
        + (np.roll(np.roll(h, -1, axis=0), 1, axis=1) - np.roll(np.roll(h, 1, axis=0), 1, axis=1))
    ) * (0.25 * strength)
    nz = np.ones_like(h, dtype=np.float32)
    inv_len = 1.0 / np.sqrt(gx * gx + gy * gy + nz * nz + 1e-8)
    nx = -gx * inv_len
    ny = -gy * inv_len
    nz = nz * inv_len
    nrm = np.stack([nx * 0.5 + 0.5, ny * 0.5 + 0.5, nz * 0.5 + 0.5], axis=-1)
    return np.clip(nrm, 0.0, 1.0).astype(np.float32)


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
# Blender Image Packing & Principled BSDF Material Factory
# ---------------------------------------------------------------------------


def pack_numpy_texture(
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
    img.pixels.foreach_set(rgba.ravel())

    quality = max(40, min(98, int(jpeg_quality)))
    safe = _safe_filename(name)
    with tempfile.TemporaryDirectory(prefix="slxg_pbr_") as tmpdir:
        tmp_path = os.path.join(tmpdir, f"{safe}.jpg")
        img.filepath_raw = tmp_path
        img.file_format = "JPEG"
        img.save(filepath=tmp_path, quality=quality)
        img.pack()

    img.colorspace_settings.name = colorspace
    return img


def make_pbr_textured_material(
    name: str,
    albedo_rgb: np.ndarray,
    *,
    roughness_map: np.ndarray | None = None,
    bump_map: np.ndarray | None = None,
    bump_strength: float = 0.35,
    metallic: float = 0.0,
    roughness: float = 0.65,
    emission_color: tuple[float, float, float] | tuple[float, float, float, float] | None = None,
    emission_strength: float = 0.0,
    jpeg_quality: int = 84,
) -> Any:
    """Create a Principled BSDF material with JPEG-packed UV PBR textures."""
    mat = bpy.data.materials.new(name=name)
    if not getattr(mat, "use_nodes", True):
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    # 1. Albedo (sRGB JPEG)
    albedo_img = pack_numpy_texture(
        f"{name}_albedo",
        albedo_rgb,
        jpeg_quality=jpeg_quality,
        colorspace="sRGB",
    )
    albedo_node = nt.nodes.new("ShaderNodeTexImage")
    albedo_node.image = albedo_img
    albedo_node.location = (-480, 260)
    nt.links.new(albedo_node.outputs["Color"], bsdf.inputs["Base Color"])

    # 2. Optional Roughness/Metallic ORM map (Non-Color JPEG -> G=Roughness, B=Metallic)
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
        bsdf.inputs["Metallic"].default_value = max(0.0, min(1.0, float(metallic)))

    # 3. Optional Bump -> Tangent-Space Normal Map (compact Non-Color JPEG)
    if bump_map is not None and bump_strength > 1e-4:
        nrm_rgb = _height_to_normal_rgb(bump_map, strength=2.6)
        nrm_img = pack_numpy_texture(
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

    # 4. Optional Emission
    if emission_color is not None and emission_strength > 0.0:
        er = _srgb_to_linear_scalar(emission_color[0])
        eg = _srgb_to_linear_scalar(emission_color[1])
        eb = _srgb_to_linear_scalar(emission_color[2])
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (er, eg, eb, 1.0)
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = float(emission_strength)

    return mat


# ---------------------------------------------------------------------------
# Fast Vectorized Periodic Noise Primitives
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


def gen_fbm(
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
    """Anisotropic periodic fBm for streaks, wood grain, bark, and brushed metal."""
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


def _gen_worley(size: int, seed: int, cells: int = 8) -> tuple[np.ndarray, np.ndarray]:
    """Fast vectorized periodic Worley cellular distances (f1, edge = f2 - f1) in [0..1]."""
    rng = np.random.default_rng(int(seed))
    c = max(2, int(cells))
    px = rng.random((c, c), dtype=np.float32)
    py = rng.random((c, c), dtype=np.float32)

    # Pixel coordinates in cell space [0, c)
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


def _smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / max(1e-6, edge1 - edge0), 0.0, 1.0)
    return (t * t * (3.0 - 2.0 * t)).astype(np.float32)


def _lerp_rgb(c0: tuple[float, float, float], c1: tuple[float, float, float], t: np.ndarray) -> np.ndarray:
    tt = np.clip(t, 0.0, 1.0)[..., None]
    a = np.array(c0, dtype=np.float32)[None, None, :]
    b = np.array(c1, dtype=np.float32)[None, None, :]
    return (a + (b - a) * tt).astype(np.float32)


def _mix_rgb(base_rgb: np.ndarray, overlay: tuple[float, float, float] | np.ndarray, mask: np.ndarray) -> np.ndarray:
    m = np.clip(mask, 0.0, 1.0)[..., None]
    if isinstance(overlay, np.ndarray):
        ov = overlay
    else:
        ov = np.array(overlay, dtype=np.float32)[None, None, :]
    return (base_rgb * (1.0 - m) + ov * m).astype(np.float32)


# ---------------------------------------------------------------------------
# 14 Deterministic PS3-Era PBR Texture Generators (§2.1 Contract)
# ---------------------------------------------------------------------------


def gen_zombie_skin_maps(
    size: int = 256,
    seed: int = 11,
    blood_amount: float = 0.45,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Mottled necrotic decaying flesh with veins, grime, lesions, and wet blood smears."""
    n_base = gen_fbm(size, seed, octaves=4, base_freq=4)
    n_vein = 1.0 - np.abs(2.0 * gen_fbm(size, seed + 1, octaves=4, base_freq=7) - 1.0)
    n_pores = gen_fbm(size, seed + 2, octaves=3, base_freq=18)
    n_drip = _gen_aniso_fbm(size, seed + 3, freq_y=3, freq_x=11, octaves=3)
    f1, edge = _gen_worley(size, seed + 4, cells=9)

    # Mottled pale grey-green necrotic flesh
    albedo = _lerp_rgb((0.33, 0.36, 0.30), (0.54, 0.51, 0.43), n_base)
    # Bluish-purple necrotic bruising & veins
    vein_mask = _smoothstep(0.76, 0.94, n_vein) * 0.65
    albedo = _mix_rgb(albedo, (0.20, 0.17, 0.24), vein_mask)
    # Dark grime crevices and pockmarked lesions
    lesion_mask = _smoothstep(0.68, 0.88, 1.0 - f1) * _smoothstep(0.42, 0.72, n_pores)
    albedo = _mix_rgb(albedo, (0.14, 0.12, 0.10), lesion_mask * 0.65)
    # Irregular wet dark-crimson blood smears + dried brown crust
    blood_field = n_drip * 0.62 + n_base * 0.38
    b_thresh = max(0.18, 0.86 - float(blood_amount) * 0.52)
    dried_blood = _smoothstep(b_thresh - 0.08, b_thresh + 0.06, blood_field)
    wet_blood = _smoothstep(b_thresh + 0.03, b_thresh + 0.16, blood_field)
    albedo = _mix_rgb(albedo, (0.20, 0.05, 0.04), dried_blood * 0.82)
    albedo = _mix_rgb(albedo, (0.38, 0.025, 0.035), wet_blood * 0.92)

    rough = 0.78 + n_pores * 0.10 - wet_blood * 0.56 - dried_blood * 0.14
    rough = np.clip(rough, 0.16, 0.92).astype(np.float32)

    bump = np.clip(0.50 + (n_pores - 0.5) * 0.36 - lesion_mask * 0.28 + vein_mask * 0.18 + (edge - 0.5) * 0.16, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0), rough, bump


def gen_plaid_flannel_maps(
    size: int = 256,
    seed: int = 21,
    primary: tuple[float, float, float] = (0.42, 0.13, 0.11),
    secondary: tuple[float, float, float] = (0.14, 0.11, 0.11),
    blood: float = 0.35,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Woven buffalo/lumberjack plaid flannel with diagonal twill weave, mud, and wet blood."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_wear = gen_fbm(size, seed, octaves=4, base_freq=4)
    n_blood = _gen_aniso_fbm(size, seed + 1, freq_y=4, freq_x=6, octaves=4)
    n_fine = gen_fbm(size, seed + 2, octaves=2, base_freq=24)

    # Bold 3-repeat buffalo plaid pattern
    tiles = 3.0
    u = (xv * tiles) % 1.0
    v = (yv * tiles) % 1.0

    band_x = ((u > 0.16) & (u < 0.54)).astype(np.float32)
    band_y = ((v > 0.16) & (v < 0.54)).astype(np.float32)
    pin_x = ((np.abs(u - 0.78) < 0.032) | (np.abs(u - 0.35) < 0.022)).astype(np.float32)
    pin_y = ((np.abs(v - 0.78) < 0.032) | (np.abs(v - 0.35) < 0.022)).astype(np.float32)

    p = np.array(primary, dtype=np.float32)
    s = np.array(secondary, dtype=np.float32)
    mid = (p * 0.55 + s * 0.45)
    accent = np.clip(p * 1.15 + np.array([0.16, 0.15, 0.04], dtype=np.float32), 0.0, 1.0)

    # Diagonal 2x2 twill weave micro-pattern
    iy, ix = np.mgrid[0:size, 0:size]
    twill = (((ix + iy) % 4) < 2).astype(np.float32)
    weave_mod = 0.90 + 0.18 * twill

    overlap = band_x * band_y
    single = np.clip(band_x + band_y - 2.0 * overlap, 0.0, 1.0)
    albedo = np.zeros((size, size, 3), dtype=np.float32)
    albedo += p[None, None, :] * (1.0 - single - overlap)[..., None]
    albedo += mid[None, None, :] * single[..., None]
    albedo += s[None, None, :] * overlap[..., None]
    pin_mask = np.clip(pin_x + pin_y, 0.0, 1.0) * 0.58
    albedo = _mix_rgb(albedo, accent, pin_mask)
    albedo *= weave_mod[..., None] * (0.82 + 0.30 * n_wear[..., None])

    # Dark grime & damp mud mottling
    grime = _smoothstep(0.56, 0.86, n_wear * 0.7 + n_fine * 0.3)
    albedo = _mix_rgb(albedo, (0.12, 0.10, 0.08), grime * 0.52)

    # Soaked dark-crimson blood stains
    b_thresh = max(0.24, 0.88 - float(blood) * 0.55)
    blood_mask = _smoothstep(b_thresh, b_thresh + 0.16, n_blood)
    albedo = _mix_rgb(albedo, (0.28, 0.025, 0.03), blood_mask * 0.88)

    rough = np.clip(0.86 - blood_mask * 0.50 + (n_fine - 0.5) * 0.08, 0.28, 0.94).astype(np.float32)
    bump = np.clip(0.46 + twill * 0.22 + (n_wear - 0.5) * 0.30, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0), rough, bump


def gen_fabric_denim_maps(
    size: int = 256,
    seed: int = 31,
    base: tuple[float, float, float] = (0.20, 0.27, 0.35),
    mud: float = 0.4,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Weathered twill denim / heavy workwear cloth with worn fades and mud crusting."""
    yv, _xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_fade = gen_fbm(size, seed, octaves=4, base_freq=4)
    n_slub = _gen_aniso_fbm(size, seed + 1, freq_y=6, freq_x=28, octaves=2)
    n_mud = gen_fbm(size, seed + 2, octaves=4, base_freq=6)
    iy, ix = np.mgrid[0:size, 0:size]
    twill = (((ix + iy * 2) % 4) < 2).astype(np.float32)

    b = np.array(base, dtype=np.float32)
    worn = np.clip(b * 1.42 + 0.04, 0.0, 1.0)
    dark = np.clip(b * 0.62, 0.0, 1.0)

    albedo = _lerp_rgb(tuple(dark.tolist()), tuple(worn.tolist()), n_fade * 0.72 + n_slub * 0.28)
    albedo *= (0.91 + 0.16 * twill)[..., None]

    # Bottom-heavy + splattered mud crusting
    mud_height = np.clip(1.0 - yv * 1.25, 0.0, 1.0) * 0.55 + n_mud * 0.65
    m_thresh = max(0.25, 0.92 - float(mud) * 0.58)
    mud_mask = _smoothstep(m_thresh, m_thresh + 0.18, mud_height)
    mud_col = _lerp_rgb((0.14, 0.10, 0.07), (0.26, 0.20, 0.13), n_mud)
    albedo = _mix_rgb(albedo, mud_col, mud_mask * 0.88)

    rough = np.clip(0.84 - mud_mask * 0.34 + (n_slub - 0.5) * 0.08, 0.36, 0.94).astype(np.float32)
    bump = np.clip(0.45 + twill * 0.20 + n_slub * 0.12 + mud_mask * 0.22, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0), rough, bump


def gen_brushed_metal_maps(
    size: int = 256,
    seed: int = 41,
    base: tuple[float, float, float] = (0.15, 0.17, 0.20),
    wear: float = 0.35,
    rust: float = 0.0,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Anisotropic brushed gunmetal / carbon-steel with edge scratches and optional rust."""
    n_brush = _gen_aniso_fbm(size, seed, freq_y=40, freq_x=4, octaves=3)
    n_mottle = gen_fbm(size, seed + 1, octaves=4, base_freq=5)
    n_scratch = _gen_aniso_fbm(size, seed + 2, freq_y=28, freq_x=3, octaves=3)
    n_rust = gen_fbm(size, seed + 3, octaves=4, base_freq=6)

    b = np.array(base, dtype=np.float32)
    lo = np.clip(b * 0.72, 0.0, 1.0)
    hi = np.clip(b * 1.34 + 0.03, 0.0, 1.0)
    albedo = _lerp_rgb(tuple(lo.tolist()), tuple(hi.tolist()), n_brush * 0.62 + n_mottle * 0.38)

    # Bright silver edge/impact wear scratches
    w_thresh = max(0.38, 0.88 - float(wear) * 0.42)
    scratch_mask = _smoothstep(w_thresh, w_thresh + 0.10, n_scratch) * _smoothstep(0.35, 0.75, n_mottle)
    albedo = _mix_rgb(albedo, (0.64, 0.68, 0.73), scratch_mask * min(0.9, 0.45 + float(wear) * 0.6))

    # Optional burnt-sienna rust blooms
    rust_mask = np.zeros((size, size), dtype=np.float32)
    if rust > 1e-3:
        r_thresh = max(0.24, 0.86 - float(rust) * 0.56)
        rust_mask = _smoothstep(r_thresh, r_thresh + 0.16, n_rust)
        rust_col = _lerp_rgb((0.24, 0.09, 0.05), (0.48, 0.21, 0.09), n_mottle)
        albedo = _mix_rgb(albedo, rust_col, rust_mask * 0.90)

    rough = np.clip(0.34 + (n_mottle - 0.5) * 0.16 - scratch_mask * 0.16 + rust_mask * 0.48, 0.14, 0.90).astype(np.float32)
    bump = np.clip(0.48 + (n_brush - 0.5) * 0.24 - scratch_mask * 0.24 + rust_mask * 0.28, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0), rough, bump


def gen_painted_armor_maps(
    size: int = 512,
    seed: int = 51,
    base: tuple[float, float, float] = (0.24, 0.28, 0.17),
    mud_bottom: float = 0.55,
    scratches: float = 0.35,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Weathered military olive armor with riveted panels, steel chips, rain streaks, and mud splatter."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_paint = gen_fbm(size, seed, octaves=4, base_freq=5)
    n_streak = _gen_aniso_fbm(size, seed + 1, freq_y=4, freq_x=22, octaves=3)
    n_mud = gen_fbm(size, seed + 2, octaves=4, base_freq=8)
    n_chip = gen_fbm(size, seed + 3, octaves=4, base_freq=14)

    b = np.array(base, dtype=np.float32)
    albedo = _lerp_rgb(tuple(np.clip(b * 0.74, 0.0, 1.0).tolist()), tuple(np.clip(b * 1.24, 0.0, 1.0).tolist()), n_paint)
    # Subtle vertical rain-grime streaks
    albedo = _mix_rgb(albedo, tuple(np.clip(b * 0.55, 0.0, 1.0).tolist()), _smoothstep(0.55, 0.85, n_streak) * 0.32)

    # Recessed armor panel seams (2x2 grid) & riveted bolt heads
    px = (xv * 2.0) % 1.0
    py = (yv * 2.0) % 1.0
    seam = ((px < 0.016) | (px > 0.984) | (py < 0.016) | (py > 0.984)).astype(np.float32)
    seam_edge = ((px < 0.042) | (px > 0.958) | (py < 0.042) | (py > 0.958)).astype(np.float32)
    albedo = _mix_rgb(albedo, (0.07, 0.08, 0.06), seam * 0.82)

    # Rivets along panel borders
    rx = np.minimum(px, 1.0 - px)
    ry = np.minimum(py, 1.0 - py)
    rivet_grid_x = ((xv * 16.0) % 1.0) - 0.5
    rivet_grid_y = ((yv * 16.0) % 1.0) - 0.5
    rivet_d = np.sqrt(rivet_grid_x * rivet_grid_x + rivet_grid_y * rivet_grid_y)
    near_border = ((rx > 0.03) & (rx < 0.09)) | ((ry > 0.03) & (ry < 0.09))
    rivets = (near_border & (rivet_d < 0.16)).astype(np.float32)
    albedo = _mix_rgb(albedo, tuple(np.clip(b * 1.35 + 0.06, 0.0, 1.0).tolist()), rivets * 0.55)

    # Chipped bare-steel edge wear & impact scratches
    s_thresh = max(0.32, 0.86 - float(scratches) * 0.48)
    chip_mask = _smoothstep(s_thresh, s_thresh + 0.10, n_chip + seam_edge * 0.28)
    albedo = _mix_rgb(albedo, (0.56, 0.60, 0.64), chip_mask * 0.78)

    # Heavy Z/V bottom-up mud splatter gradient (spraying up from wheel arches!)
    mud_field = np.clip(1.0 - yv * 1.65, 0.0, 1.0) * 0.72 + n_mud * 0.58 + (n_chip - 0.5) * 0.22
    m_thresh = max(0.24, 0.92 - float(mud_bottom) * 0.62)
    mud_mask = _smoothstep(m_thresh, m_thresh + 0.14, mud_field)
    mud_col = _lerp_rgb((0.14, 0.10, 0.07), (0.27, 0.20, 0.13), n_mud)
    albedo = _mix_rgb(albedo, mud_col, mud_mask * 0.92)

    wet_mud = mud_mask * _smoothstep(0.45, 0.78, n_paint)
    rough = 0.50 + (n_paint - 0.5) * 0.18 - chip_mask * 0.26 + mud_mask * 0.34 - wet_mud * 0.44
    rough = np.clip(rough, 0.18, 0.90).astype(np.float32)

    bump = np.clip(0.50 - seam * 0.34 + rivets * 0.28 + (n_chip - 0.5) * 0.16 + mud_mask * 0.24, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0), rough, bump


def gen_obsidian_vein_maps(
    size: int = 256,
    seed: int = 61,
    vein_color: tuple[float, float, float] = (0.75, 0.09, 0.10),
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Wet fractured volcanic obsidian crystal with glowing magma/sludge fissure veins."""
    f1, edge = _gen_worley(size, seed, cells=7)
    f1_fine, edge_fine = _gen_worley(size, seed + 1, cells=15)
    n_sheen = gen_fbm(size, seed + 2, octaves=4, base_freq=5)

    # Pitch glossy obsidian facets with cold blue-slate highlights
    facet = np.clip(f1 * 0.65 + n_sheen * 0.35, 0.0, 1.0)
    albedo = _lerp_rgb((0.05, 0.06, 0.085), (0.16, 0.19, 0.25), facet)

    # Sharp glowing fissure cracks along primary & secondary Voronoi cell seams
    vein_primary = 1.0 - _smoothstep(0.02, 0.14, edge)
    vein_secondary = (1.0 - _smoothstep(0.015, 0.09, edge_fine)) * 0.55
    vein_mask = np.clip(vein_primary + vein_secondary * _smoothstep(0.35, 0.75, n_sheen), 0.0, 1.0)
    hot_core = 1.0 - _smoothstep(0.005, 0.055, edge)

    vc = np.array(vein_color, dtype=np.float32)
    hot = np.clip(vc * 1.35 + 0.12, 0.0, 1.0)
    albedo = _mix_rgb(albedo, vc, vein_mask * 0.88)
    albedo = _mix_rgb(albedo, hot, hot_core * 0.72)

    rough = np.clip(0.18 + f1_fine * 0.14 + vein_mask * 0.28, 0.12, 0.68).astype(np.float32)
    bump = np.clip(0.62 - vein_primary * 0.48 - vein_secondary * 0.22 + (f1 - 0.5) * 0.32, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0), rough, bump


def gen_stained_bone_maps(
    size: int = 256,
    seed: int = 71,
    blood: float = 0.45,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Weathered aged ivory bone with fibrous grain, marrow cracks, and arterial blood stains."""
    yv, _xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_grain = _gen_aniso_fbm(size, seed, freq_y=4, freq_x=26, octaves=3)
    n_age = gen_fbm(size, seed + 1, octaves=4, base_freq=5)
    _f1, edge = _gen_worley(size, seed + 2, cells=10)
    n_blood = gen_fbm(size, seed + 3, octaves=4, base_freq=6)

    albedo = _lerp_rgb((0.62, 0.55, 0.45), (0.88, 0.83, 0.73), n_age * 0.65 + n_grain * 0.35)
    # Dark hairline marrow cracks
    cracks = (1.0 - _smoothstep(0.015, 0.075, edge)) * 0.55
    albedo = _mix_rgb(albedo, (0.24, 0.16, 0.12), cracks)

    # Heavy arterial blood staining concentrated near roots/ends & crevices
    end_bias = np.maximum(1.0 - yv * 2.2, (yv - 0.55) * 2.0)
    blood_field = n_blood * 0.68 + np.clip(end_bias, 0.0, 1.0) * 0.42
    b_thresh = max(0.22, 0.88 - float(blood) * 0.56)
    dried = _smoothstep(b_thresh - 0.06, b_thresh + 0.08, blood_field)
    fresh = _smoothstep(b_thresh + 0.05, b_thresh + 0.18, blood_field)
    albedo = _mix_rgb(albedo, (0.24, 0.045, 0.045), dried * 0.80)
    albedo = _mix_rgb(albedo, (0.48, 0.03, 0.045), fresh * 0.90)

    rough = np.clip(0.48 + (n_grain - 0.5) * 0.14 - fresh * 0.28, 0.18, 0.72).astype(np.float32)
    bump = np.clip(0.54 + (n_grain - 0.5) * 0.28 - cracks * 0.36, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0), rough, bump


def gen_organic_pustule_maps(
    size: int = 256,
    seed: int = 81,
    core: tuple[float, float, float] = (0.92, 0.12, 0.16),
    dark: tuple[float, float, float] = (0.24, 0.02, 0.04),
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Glossy multi-lobe bioluminescent berry pustule membrane with dark maroon crevices."""
    f1, edge = _gen_worley(size, seed, cells=7)
    n_vein = 1.0 - np.abs(2.0 * gen_fbm(size, seed + 1, octaves=4, base_freq=8) - 1.0)
    n_sub = gen_fbm(size, seed + 2, octaves=3, base_freq=6)

    # Cell centers glow bright `core`; borders drop deep into `dark` crevices
    dome = np.clip(1.0 - f1 * 1.15, 0.0, 1.0)
    crevice = 1.0 - _smoothstep(0.02, 0.20, edge)

    c_core = np.array(core, dtype=np.float32)
    c_dark = np.array(dark, dtype=np.float32)
    c_mid = c_core * 0.62 + c_dark * 0.38

    albedo = _lerp_rgb(tuple(c_mid.tolist()), tuple(c_core.tolist()), _smoothstep(0.22, 0.85, dome))
    albedo = _mix_rgb(albedo, c_dark, np.clip(crevice * 0.88 + (1.0 - dome) * 0.35, 0.0, 1.0))
    # Fine stretched capillary veins across stretched membrane
    capillary = _smoothstep(0.80, 0.95, n_vein) * 0.55
    albedo = _mix_rgb(albedo, tuple(np.clip(c_dark * 0.65, 0.0, 1.0).tolist()), capillary)

    rough = np.clip(0.13 + crevice * 0.24 + (n_sub - 0.5) * 0.06, 0.10, 0.45).astype(np.float32)
    bump = np.clip(0.25 + dome * 0.65 - crevice * 0.30 + capillary * 0.10, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0), rough, bump


def gen_wood_bat_maps(
    size: int = 256,
    seed: int = 91,
    blood_tip: float = 0.5,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Black-lacquered ash baseball bat with wood grain, crimson stripes, raw wood scuffs, and bloody tip."""
    yv, _xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_grain = _gen_aniso_fbm(size, seed, freq_y=3, freq_x=24, octaves=3)
    n_scuff = gen_fbm(size, seed + 1, octaves=4, base_freq=10)
    n_blood = _gen_aniso_fbm(size, seed + 2, freq_y=5, freq_x=9, octaves=3)

    # Matte black ash lacquer with subtle grain highlight
    albedo = _lerp_rgb((0.07, 0.075, 0.09), (0.16, 0.15, 0.14), n_grain)

    # Painted crimson crown & barrel accent rings
    ring_band = ((yv > 0.32) & (yv < 0.37)) | ((yv > 0.56) & (yv < 0.63))
    albedo = _mix_rgb(albedo, (0.64, 0.09, 0.09), ring_band.astype(np.float32) * 0.92)

    # Chipped scuff patches revealing raw pale ash wood
    scuff_mask = _smoothstep(0.68, 0.84, n_scuff) * _smoothstep(0.25, 0.90, yv)
    raw_wood = _lerp_rgb((0.46, 0.36, 0.24), (0.64, 0.52, 0.36), n_grain)
    albedo = _mix_rgb(albedo, raw_wood, scuff_mask * 0.85)

    # Glossy arterial blood streaks coating striking barrel tip
    tip_field = _smoothstep(0.55, 0.92, yv) * 0.72 + n_blood * 0.52
    b_thresh = max(0.30, 0.98 - float(blood_tip) * 0.60)
    blood_mask = _smoothstep(b_thresh, b_thresh + 0.16, tip_field)
    albedo = _mix_rgb(albedo, (0.36, 0.025, 0.03), blood_mask * 0.94)

    rough = np.clip(0.42 + scuff_mask * 0.34 - blood_mask * 0.26, 0.14, 0.86).astype(np.float32)
    bump = np.clip(0.48 + (n_grain - 0.5) * 0.32 - scuff_mask * 0.22, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0), rough, bump


def gen_bark_maps(
    size: int = 256,
    seed: int = 101,
    moss: float = 0.35,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Deeply furrowed wet Pacific Northwest conifer bark with forest moss patches."""
    n_ridge = 1.0 - np.abs(2.0 * _gen_aniso_fbm(size, seed, freq_y=3, freq_x=18, octaves=4) - 1.0)
    n_chunk = _gen_aniso_fbm(size, seed + 1, freq_y=6, freq_x=12, octaves=3)
    n_moss = gen_fbm(size, seed + 2, octaves=4, base_freq=5)

    furrow = np.clip(n_ridge * 0.68 + n_chunk * 0.32, 0.0, 1.0)
    albedo = _lerp_rgb((0.08, 0.06, 0.045), (0.25, 0.18, 0.13), furrow)

    # Damp Pacific Northwest moss in bark grooves
    m_thresh = max(0.24, 0.88 - float(moss) * 0.55)
    moss_mask = _smoothstep(m_thresh, m_thresh + 0.18, n_moss) * (1.0 - furrow * 0.42)
    moss_col = _lerp_rgb((0.12, 0.21, 0.09), (0.24, 0.36, 0.16), n_chunk)
    albedo = _mix_rgb(albedo, moss_col, moss_mask * 0.86)

    rough = np.clip(0.76 + (1.0 - furrow) * 0.12 + moss_mask * 0.08, 0.58, 0.94).astype(np.float32)
    bump = np.clip(furrow * 0.85 + 0.10, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0), rough, bump


def gen_concrete_grime_maps(
    size: int = 256,
    seed: int = 111,
    mud_base: float = 0.4,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Cracked weathered industrial concrete with aggregate grit, rain stains, and base mud."""
    yv, _xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_base = gen_fbm(size, seed, octaves=4, base_freq=5)
    n_grit = gen_fbm(size, seed + 1, octaves=3, base_freq=22)
    n_streak = _gen_aniso_fbm(size, seed + 2, freq_y=3, freq_x=16, octaves=3)
    _f1, edge = _gen_worley(size, seed + 3, cells=6)

    albedo = _lerp_rgb((0.30, 0.32, 0.31), (0.50, 0.52, 0.50), n_base * 0.7 + n_grit * 0.3)
    # Vertical rain-water grime stains
    albedo = _mix_rgb(albedo, (0.16, 0.18, 0.17), _smoothstep(0.58, 0.86, n_streak) * 0.42)
    # Hairline structural cracks
    cracks = (1.0 - _smoothstep(0.012, 0.065, edge)) * 0.72
    albedo = _mix_rgb(albedo, (0.11, 0.12, 0.11), cracks)

    # Bottom damp mud splash
    mud_field = np.clip(1.0 - yv * 1.85, 0.0, 1.0) * 0.70 + n_base * 0.50
    m_thresh = max(0.24, 0.92 - float(mud_base) * 0.60)
    mud_mask = _smoothstep(m_thresh, m_thresh + 0.16, mud_field)
    albedo = _mix_rgb(albedo, (0.17, 0.13, 0.09), mud_mask * 0.88)

    rough = np.clip(0.84 - mud_mask * 0.32 - _smoothstep(0.60, 0.85, n_streak) * 0.16, 0.38, 0.94).astype(np.float32)
    bump = np.clip(0.54 + (n_grit - 0.5) * 0.30 - cracks * 0.44 + mud_mask * 0.12, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0), rough, bump


def gen_burlap_sandbag_maps(
    size: int = 256,
    seed: int = 121,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Coarse cross-hatched military burlap sandbag fabric with damp mud staining."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_cloth = gen_fbm(size, seed, octaves=4, base_freq=5)
    n_mud = gen_fbm(size, seed + 1, octaves=4, base_freq=7)

    # Bold coarse hessian weave grid
    wx = np.sin(xv * (size * 0.55) * math.pi)
    wy = np.sin(yv * (size * 0.55) * math.pi)
    weave = 0.5 + 0.25 * (wx * wx + wy * wy)

    albedo = _lerp_rgb((0.30, 0.25, 0.18), (0.49, 0.42, 0.31), n_cloth)
    albedo *= (0.84 + 0.28 * weave)[..., None]

    mud_mask = _smoothstep(0.52, 0.80, n_mud * 0.65 + np.clip(1.0 - yv * 1.4, 0.0, 1.0) * 0.45)
    albedo = _mix_rgb(albedo, (0.18, 0.14, 0.10), mud_mask * 0.72)

    rough = np.clip(0.90 - mud_mask * 0.32, 0.46, 0.96).astype(np.float32)
    bump = np.clip(0.32 + weave * 0.48 + (n_cloth - 0.5) * 0.18, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0), rough, bump


def gen_tire_tread_maps(
    size: int = 256,
    seed: int = 131,
    mud: float = 0.55,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Deep-lugged off-road mud-terrain tire rubber with mud packed into tread grooves."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_rub = gen_fbm(size, seed, octaves=3, base_freq=14)
    n_mud = gen_fbm(size, seed + 1, octaves=4, base_freq=7)

    # Repeating chevron mud-terrain lugs
    chevron = (yv * 10.0 + np.abs(xv - 0.5) * 5.0) % 1.0
    center_rib = (np.abs(xv - 0.5) > 0.055).astype(np.float32)
    lug = ((chevron > 0.24) & (chevron < 0.78)).astype(np.float32) * center_rib
    groove = 1.0 - lug

    albedo = _lerp_rgb((0.06, 0.065, 0.075), (0.14, 0.15, 0.16), lug * 0.7 + n_rub * 0.3)

    # Heavy mud packed inside grooves + splattered on edges
    mud_field = groove * 0.78 + n_mud * 0.48
    m_thresh = max(0.24, 0.95 - float(mud) * 0.65)
    mud_mask = _smoothstep(m_thresh, m_thresh + 0.16, mud_field)
    mud_col = _lerp_rgb((0.15, 0.11, 0.08), (0.27, 0.20, 0.13), n_mud)
    albedo = _mix_rgb(albedo, mud_col, mud_mask * 0.92)

    rough = np.clip(0.76 - mud_mask * 0.42 + (n_rub - 0.5) * 0.08, 0.26, 0.88).astype(np.float32)
    bump = np.clip(0.20 + lug * 0.68 + (n_rub - 0.5) * 0.12, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0), rough, bump


def gen_tactical_skin_tattoo_maps(
    size: int = 256,
    seed: int = 141,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Tanned tactical forearm skin with subtle pores, grime, and 80s dark tribal tattoo linework."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_skin = gen_fbm(size, seed, octaves=4, base_freq=5)
    n_pore = gen_fbm(size, seed + 1, octaves=3, base_freq=24)
    n_warp = gen_fbm(size, seed + 2, octaves=3, base_freq=4)

    albedo = _lerp_rgb((0.50, 0.35, 0.26), (0.68, 0.50, 0.38), n_skin * 0.75 + n_pore * 0.25)

    # Swirling 80s dark blue-black tribal/biomech tattoo bands
    swirl = np.sin((xv * 3.0 + n_warp * 1.15) * 2.0 * math.pi) + np.cos((yv * 2.0 - n_warp * 0.95) * 2.0 * math.pi)
    ink_band = _smoothstep(0.18, 0.04, np.abs(swirl))
    ink_bar = _smoothstep(0.14, 0.03, np.abs(np.sin((yv * 4.0 + n_warp * 0.5) * math.pi))) * _smoothstep(0.25, 0.65, n_skin)
    tattoo_mask = np.clip(ink_band * 0.85 + ink_bar * 0.55, 0.0, 1.0)
    albedo = _mix_rgb(albedo, (0.10, 0.15, 0.20), tattoo_mask * 0.74)

    # Subtle battlefield soot/grime smudges
    grime = _smoothstep(0.68, 0.88, n_warp) * 0.28
    albedo = _mix_rgb(albedo, (0.20, 0.16, 0.13), grime)

    rough = np.clip(0.58 + (n_pore - 0.5) * 0.12 - grime * 0.08, 0.42, 0.74).astype(np.float32)
    bump = np.clip(0.50 + (n_pore - 0.5) * 0.26 + (n_skin - 0.5) * 0.14, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0), rough, bump


def gen_flowing_sludge_tar_maps(
    size: int = 256,
    seed: int = 66,
    vein_color: tuple[float, float, float] = (0.92, 0.09, 0.10),
    amber_accent: tuple[float, float, float] = (1.0, 0.35, 0.12),
    vein_density: float = 0.46,
    roughness_min: float = 0.10,
    roughness_max: float = 0.18,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Glossy wet striated obsidian-black flowing tar with domain-warped volcanic crimson
    and amber-orange arterial subsurface veins (zero artificial Voronoi grid lines)."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)

    # Periodic domain-warp fields for organic swirling tar sinew flow
    wx = gen_fbm(size, seed, octaves=3, base_freq=3)
    wy = gen_fbm(size, seed + 1, octaves=3, base_freq=3)
    n_flow = _gen_aniso_fbm(size, seed + 2, freq_y=3, freq_x=14, octaves=4)
    n_fine = gen_fbm(size, seed + 3, octaves=3, base_freq=10)

    u_warp = xv + (wx - 0.5) * 0.26 + 0.055 * np.sin(yv * 2.0 * math.pi + wy * 3.1)
    v_warp = yv + (wy - 0.5) * 0.18

    # Ropy organic striated sinew bundles (zero polygonal cell grids)
    strand_a = 0.5 + 0.5 * np.sin((u_warp * 6.0 + wy * 1.35) * 2.0 * math.pi)
    strand_b = 0.5 + 0.5 * np.sin((u_warp * 13.0 - wx * 1.9 + v_warp * 2.0) * 2.0 * math.pi)
    sinew = np.clip(strand_a * 0.40 + strand_b * 0.24 + n_flow * 0.36, 0.0, 1.0)

    # Wet obsidian-black base (#10161C in deep troughs -> #261D22 on wet striated ridges)
    albedo = _lerp_rgb((0.063, 0.086, 0.110), (0.152, 0.116, 0.136), sinew)
    # Subtle wet charcoal-slate highlight along prominent fibrous sinew crests
    crest = _smoothstep(0.68, 0.94, sinew) * (0.45 + 0.55 * n_fine)
    albedo = _mix_rgb(albedo, (0.21, 0.22, 0.25), crest * 0.35)

    # Domain-warped arterial volcanic crimson & amber-orange subsurface veins nestled in troughs
    ridge_a = 1.0 - np.abs(2.0 * _gen_aniso_fbm(size, seed + 4, freq_y=3, freq_x=7, octaves=4) - 1.0)
    ridge_b = 1.0 - np.abs(2.0 * gen_fbm(size, seed + 5, octaves=4, base_freq=4) - 1.0)
    trough_bias = 1.0 - sinew * 0.62
    vein_field = np.clip((ridge_a * 0.58 + ridge_b * 0.42) * (0.64 + 0.52 * trough_bias), 0.0, 1.0)

    vd = max(0.10, min(0.85, float(vein_density)))
    subsurface_halo = _smoothstep(0.66 - vd * 0.16, 0.84 - vd * 0.10, vein_field)
    arterial_core = _smoothstep(0.79 - vd * 0.13, 0.93 - vd * 0.06, vein_field)
    amber_hot = _smoothstep(0.89 - vd * 0.07, 0.985, vein_field) * _smoothstep(0.42, 0.80, n_fine)

    # Deep subsurface venous crimson (#9A001F) -> volcanic crimson (#EB1618) -> molten amber (#FF5A1E)
    albedo = _mix_rgb(albedo, (0.60, 0.015, 0.12), subsurface_halo * 0.72)
    albedo = _mix_rgb(albedo, vein_color, arterial_core * 0.92)
    albedo = _mix_rgb(albedo, amber_accent, amber_hot * 0.86)

    r_lo = max(0.06, min(0.45, float(roughness_min)))
    r_hi = max(r_lo + 0.02, min(0.60, float(roughness_max)))
    rough = r_lo + (r_hi - r_lo) * (1.0 - sinew * 0.72 + (n_fine - 0.5) * 0.25)
    rough = np.clip(rough - arterial_core * 0.02, r_lo, r_hi).astype(np.float32)

    bump = np.clip(
        0.22 + sinew * 0.62 + (n_fine - 0.5) * 0.18 - arterial_core * 0.26, 0.0, 1.0
    ).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0), rough, bump
