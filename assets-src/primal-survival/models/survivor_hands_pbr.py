"""AAA Sculpted Organic First-Person Survivor Hands for Primal Survival.

Upgrades the first-person viewmodel hands to match Primal Survival's photorealistic
dinosaur, tool, and world models while cutting GLB download weight by >50%:
  - Voxel-remeshed continuous watertight anatomical forearm + wrist + arched palm +
    dorsal extensor tendons + 4 prominent MCP knuckle domes + interdigital webbing +
    muscular thenar/thumb-index purlicue web + 5 smooth spline-sculpted multi-phalanx
    fingers & opposable thumb with realistic knuckle ridges and fleshy palmar pads.
  - Real BVH-raycast Ambient Occlusion & anatomical skin shading baked directly into
    glTF `COLOR_0` linear vertex colors (sun-tanned dorsal bronze, lighter warm palm,
    rosy knuckle & fingertip subsurface blush, subtle dorsal veins, contact shadows
    between fingers and under wraps/bracer/implant).
  - True 3D helical spiral-wound olive-tan linen cloth wrist wraps with layered fold
    thickness, beveled ribbon hems & tucked cloth tail.
  - Crafted stitched dark-brown rawhide forearm bracer with rolled leather welting,
    3D criss-cross rawhide lacing through aged-brass eyelets, and twin cinch straps
    with 3D metallic brass roller buckles, prongs & leather keepers.
  - Dermal-embedded multi-tier machined titanium-gunmetal Specimen Implant bezel on
    the inner-top left wrist + separate child mesh `CodexCrystal` (faceted glowing
    cyan diamond) for runtime pulse animation.

Coordinate & Node Contract (Babylon.js glTF `__root__` -> `x_B = -x_b, y_B = +z_b, z_B = -y_b`):
  - `SurvivorHandLeft` (local origin 1:1 with `entities3d.ts` `leftArmPivot`)
    - child `CodexCrystal` (local origin at diamond center on inner left wrist)
  - `SurvivorHandRightGrip` (local origin 1:1 with `entities3d.ts` `rightArmVisuals`,
    5-finger curled grip cavity wrapping tool handle axis `(x_B=-0.002, z_B=+0.056)`)
  - `SurvivorHandRightBow` (local origin 1:1 with `entities3d.ts` `rightArmVisuals`,
    2H Tranq Bow Mediterranean string-hook / nock-pinch draw pose)

In the .glb root scene, `SurvivorHandLeft` is placed at Blender `(+0.19, 0, 0)`,
`SurvivorHandRightGrip` at `(0, 0, 0)`, and `SurvivorHandRightBow` at `(-0.19, 0, 0)`
so all 3 sculpted hands are cleanly separated for 4-angle studio inspection while
maintaining an exact `0.65m` combined max extent (`scale_factor = 1.0`). At runtime,
zeroing each node's local position under its respective `__root__`-aligned pivot maps
every vertex 1:1 onto `leftArmPivot` / `rightArmVisuals`.
"""

from __future__ import annotations

import math
import os
import re
import tempfile
from typing import Any, Callable

import bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree


# ---------------------------------------------------------------------------
# Coordinate Conversion: Babylon Local (Right=+X, Up=+Y, Forward=+Z) -> Blender
# ---------------------------------------------------------------------------


def b2bl(x: float, y: float, z: float) -> tuple[float, float, float]:
    """Convert Babylon local point (under glTF __root__) into Blender authoring space."""
    return (-float(x), -float(z), float(y))


def b2bl_v(pt: tuple[float, float, float]) -> Vector:
    return Vector(b2bl(pt[0], pt[1], pt[2]))


def bl2b_v(v: Vector) -> Vector:
    """Inverse of b2bl_v: Blender local vector -> Babylon local vector."""
    return Vector((-float(v.x), float(v.z), -float(v.y)))


# ---------------------------------------------------------------------------
# Fast Vectorized Periodic Noise & Lean PBR Texture Generators
# ---------------------------------------------------------------------------


def _srgb_to_linear(c: float) -> float:
    c = max(0.0, min(1.0, float(c)))
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _safe_name(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9_.-]+", "_", name).strip("_") or "tex"


def _smoothstep(edge0: float | np.ndarray, edge1: float | np.ndarray, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / np.maximum(1e-6, edge1 - edge0), 0.0, 1.0)
    return (t * t * (3.0 - 2.0 * t)).astype(np.float32)


def _clamp01(x: float) -> float:
    return max(0.0, min(1.0, float(x)))


def _smoothstep_f(edge0: float, edge1: float, x: float) -> float:
    t = _clamp01((x - edge0) / max(1e-6, edge1 - edge0))
    return t * t * (3.0 - 2.0 * t)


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
    base: np.ndarray,
    overlay: tuple[float, float, float] | np.ndarray,
    mask: np.ndarray,
) -> np.ndarray:
    m = np.clip(mask, 0.0, 1.0)[..., None]
    ov = overlay if isinstance(overlay, np.ndarray) else np.array(overlay, dtype=np.float32)[None, None, :]
    return (base * (1.0 - m) + ov * m).astype(np.float32)


def _periodic_value_noise(size: int, freq_y: int, freq_x: int, rng: np.random.Generator) -> np.ndarray:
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


def _gen_fbm(size: int, seed: int, octaves: int = 4, base_freq: int = 4) -> np.ndarray:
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
    lo, hi = float(out.min()), float(out.max())
    if hi - lo > 1e-5:
        out = (out - lo) / (hi - lo)
    return out.astype(np.float32)


def _gen_aniso_fbm(size: int, seed: int, freq_y: int, freq_x: int, octaves: int = 3) -> np.ndarray:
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


def _gen_worley(size: int, seed: int, cells: int = 12) -> tuple[np.ndarray, np.ndarray]:
    rng = np.random.default_rng(int(seed))
    c = max(2, int(cells))
    px = rng.random((c, c), dtype=np.float32)
    py = rng.random((c, c), dtype=np.float32)
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32)
    yv = yv * (c / float(size))
    xv = xv * (c / float(size))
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
    return np.clip(d1 / 1.15, 0.0, 1.0).astype(np.float32), np.clip((d2 - d1) / 0.85, 0.0, 1.0).astype(np.float32)


def _height_to_normal(height: np.ndarray, strength: float = 2.6) -> np.ndarray:
    h = np.asarray(height, dtype=np.float32)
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
    nrm = np.stack([-gx * inv_len * 0.5 + 0.5, -gy * inv_len * 0.5 + 0.5, nz * inv_len * 0.5 + 0.5], axis=-1)
    return np.clip(nrm, 0.0, 1.0).astype(np.float32)


def _pack_image(
    bpy: Any,
    name: str,
    rgb: np.ndarray,
    *,
    colorspace: str = "sRGB",
    jpeg_quality: int = 86,
) -> Any:
    arr = np.asarray(rgb, dtype=np.float32)
    if arr.ndim == 2:
        arr = np.stack([arr, arr, arr], axis=-1)
    h, w = int(arr.shape[0]), int(arr.shape[1])
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(arr[:, :, :3], 0.0, 1.0)
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=False)
    img.colorspace_settings.name = colorspace
    img.pixels.foreach_set(rgba.ravel())
    with tempfile.TemporaryDirectory(prefix="slxg_hands_") as tmpdir:
        tmp_path = os.path.join(tmpdir, f"{_safe_name(name)}.jpg")
        img.filepath_raw = tmp_path
        img.file_format = "JPEG"
        img.save(filepath=tmp_path, quality=max(60, min(95, int(jpeg_quality))))
        img.pack()
    img.colorspace_settings.name = colorspace
    return img


def _make_pbr_material(
    bpy: Any,
    name: str,
    albedo: np.ndarray,
    *,
    roughness_map: np.ndarray | None = None,
    bump_map: np.ndarray | None = None,
    bump_strength: float = 0.42,
    normal_slope: float = 2.6,
    metallic: float | np.ndarray = 0.0,
    roughness: float = 0.65,
    emission_rgb: np.ndarray | None = None,
    emission_strength: float = 0.0,
    use_vertex_color: bool = True,
    jpeg_quality: int = 86,
) -> Any:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF") or nt.nodes.new("ShaderNodeBsdfPrincipled")

    alb_img = _pack_image(bpy, f"{name}_albedo", albedo, colorspace="sRGB", jpeg_quality=jpeg_quality)
    alb_node = nt.nodes.new("ShaderNodeTexImage")
    alb_node.image = alb_img

    if use_vertex_color:
        vc_node = nt.nodes.new("ShaderNodeVertexColor")
        vc_node.layer_name = "Col"
        mix_node = nt.nodes.new("ShaderNodeMix")
        mix_node.data_type = "RGBA"
        mix_node.blend_type = "MULTIPLY"
        mix_node.inputs["Factor"].default_value = 1.0
        nt.links.new(alb_node.outputs["Color"], mix_node.inputs["A"])
        nt.links.new(vc_node.outputs["Color"], mix_node.inputs["B"])
        nt.links.new(mix_node.outputs["Result"], bsdf.inputs["Base Color"])
    else:
        nt.links.new(alb_node.outputs["Color"], bsdf.inputs["Base Color"])

    if roughness_map is not None:
        rmap = np.clip(np.asarray(roughness_map, dtype=np.float32), 0.04, 1.0)
        h, w = rmap.shape
        if isinstance(metallic, np.ndarray):
            mmap = np.clip(metallic, 0.0, 1.0).astype(np.float32)
        else:
            mmap = np.full((h, w), max(0.0, min(1.0, float(metallic))), dtype=np.float32)
        orm = np.stack([np.ones((h, w), dtype=np.float32), rmap, mmap], axis=-1)
        orm_img = _pack_image(bpy, f"{name}_orm", orm, colorspace="Non-Color", jpeg_quality=jpeg_quality - 4)
        orm_node = nt.nodes.new("ShaderNodeTexImage")
        orm_node.image = orm_img
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(orm_node.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    else:
        bsdf.inputs["Roughness"].default_value = max(0.04, min(1.0, float(roughness)))
        bsdf.inputs["Metallic"].default_value = max(0.0, min(1.0, float(metallic)))

    if bump_map is not None and bump_strength > 1e-4:
        nrm_rgb = _height_to_normal(bump_map, strength=normal_slope)
        nrm_img = _pack_image(bpy, f"{name}_normal", nrm_rgb, colorspace="Non-Color", jpeg_quality=jpeg_quality - 2)
        nrm_tex = nt.nodes.new("ShaderNodeTexImage")
        nrm_tex.image = nrm_img
        nrm_node = nt.nodes.new("ShaderNodeNormalMap")
        nrm_node.inputs["Strength"].default_value = float(bump_strength)
        nt.links.new(nrm_tex.outputs["Color"], nrm_node.inputs["Color"])
        nt.links.new(nrm_node.outputs["Normal"], bsdf.inputs["Normal"])

    if emission_rgb is not None and emission_strength > 0.0:
        em_img = _pack_image(bpy, f"{name}_emissive", emission_rgb, colorspace="sRGB", jpeg_quality=jpeg_quality)
        em_tex = nt.nodes.new("ShaderNodeTexImage")
        em_tex.image = em_img
        if "Emission Color" in bsdf.inputs:
            nt.links.new(em_tex.outputs["Color"], bsdf.inputs["Emission Color"])
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = float(emission_strength)

    return mat


# ---------------------------------------------------------------------------
# High-Detail Micro-Surface PBR Maps (Compact 512px/256px for fast load)
# ---------------------------------------------------------------------------


def gen_survivor_skin_maps(size: int = 512, seed: int = 701) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """512px weathered survivor skin micro-detail (pores, fine hair follicles, creases, freckles).
    Paired with anatomical vertex-color AO + zone tinting so skin looks rich and sculpted."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)

    n_macro = _gen_fbm(size, seed, octaves=4, base_freq=5)
    n_subdermal = _gen_fbm(size, seed + 1, octaves=4, base_freq=10)
    n_pore = _gen_fbm(size, seed + 2, octaves=3, base_freq=48)
    n_micro = _gen_fbm(size, seed + 3, octaves=3, base_freq=96)
    n_crease = 1.0 - np.abs(2.0 * _gen_aniso_fbm(size, seed + 5, freq_y=26, freq_x=5, octaves=3) - 1.0)
    n_hair = 1.0 - np.abs(2.0 * _gen_aniso_fbm(size, seed + 8, freq_y=12, freq_x=52, octaves=3) - 1.0)
    f1_pore, edge_pore = _gen_worley(size, seed + 6, cells=44)

    # Natural sun-tanned golden-beige skin base matching survivor.png (vertex color adds subtle dorsal tan, blush & AO)
    albedo = _lerp_rgb(
        (0.76, 0.57, 0.44),
        (0.90, 0.72, 0.58),
        np.clip(n_macro * 0.62 + n_subdermal * 0.38, 0.0, 1.0),
    )

    # Subtle subdermal warm mottling
    flush = _smoothstep(0.48, 0.86, n_subdermal * 0.70 + n_macro * 0.30) * 0.14
    albedo = _mix_rgb(albedo, (0.86, 0.54, 0.42), flush)

    # Outdoor sun freckles & weathered skin specks
    freckle = _smoothstep(0.76, 0.91, n_pore * 0.60 + n_micro * 0.40) * _smoothstep(0.40, 0.85, n_macro) * 0.20
    albedo = _mix_rgb(albedo, (0.50, 0.34, 0.24), freckle)

    # Fine skin micro-creases & subtle dark forearm hairs
    crease_lines = _smoothstep(0.72, 0.94, n_crease) * (0.5 + 0.5 * np.sin(yv * 56.0 * math.pi + n_macro * 3.5))
    albedo = _mix_rgb(albedo, (0.48, 0.33, 0.24), crease_lines * 0.24)

    hair_mask = _smoothstep(0.84, 0.96, n_hair) * _smoothstep(0.45, 0.82, n_subdermal) * 0.12
    albedo = _mix_rgb(albedo, (0.34, 0.24, 0.17), hair_mask)

    # Natural skin oil roughness variation (slightly glossier on micro-ridges, matte in pores/creases)
    rough = np.clip(
        0.54 + (1.0 - f1_pore) * 0.10 + crease_lines * 0.12 - flush * 0.06,
        0.42,
        0.78,
    ).astype(np.float32)

    # Crisp micro-skin normal: cellular skin grain, pores, fine transverse wrinkles
    bump = np.clip(
        0.52
        - (1.0 - f1_pore) * 0.22
        + edge_pore * 0.12
        + (n_micro - 0.5) * 0.20
        - crease_lines * 0.30
        + (n_macro - 0.5) * 0.08,
        0.0,
        1.0,
    ).astype(np.float32)

    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough[::2, ::2].copy(), bump


def gen_fingernail_maps(size: int = 256, seed: int = 719) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """256px realistic keratin fingernails with pale lunula crescent, pink nail bed & ivory tip."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_ridge = _gen_aniso_fbm(size, seed, freq_y=4, freq_x=28, octaves=3)
    n_wear = _gen_fbm(size, seed + 1, octaves=3, base_freq=8)

    # Lunula crescent near cuticle (yv ~ 0..0.22), warm rosy-pink nailbed, ivory free tip
    dx = (xv - 0.5) * 2.0
    lunula_edge = 0.22 - 0.11 * (dx * dx)
    lunula = 1.0 - _smoothstep(lunula_edge - 0.05, lunula_edge + 0.05, yv)

    albedo = _lerp_rgb((0.76, 0.53, 0.44), (0.82, 0.65, 0.55), _smoothstep(0.16, 0.80, yv))
    albedo = _mix_rgb(albedo, (0.90, 0.83, 0.76), lunula * 0.55)
    tip_mask = _smoothstep(0.76, 0.92, yv)
    albedo = _mix_rgb(albedo, (0.86, 0.80, 0.70), tip_mask * 0.72)
    dirt = _smoothstep(0.58, 0.86, n_wear) * tip_mask * 0.34
    albedo = _mix_rgb(albedo, (0.30, 0.22, 0.16), dirt)

    rough = np.clip(0.32 + (n_ridge - 0.5) * 0.08 + dirt * 0.30, 0.22, 0.70).astype(np.float32)
    bump = np.clip(0.50 + (n_ridge - 0.5) * 0.24, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough[::2, ::2].copy(), bump[::2, ::2].copy()


def gen_linen_wrap_maps(size: int = 512, seed: int = 733) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """512px weathered olive-tan coarse basket-weave primitive linen bandage strip."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_macro = _gen_fbm(size, seed, octaves=4, base_freq=5)
    n_slub = _gen_aniso_fbm(size, seed + 1, freq_y=10, freq_x=44, octaves=3)
    n_stain = _gen_fbm(size, seed + 2, octaves=4, base_freq=8)

    uw = xv + (n_macro - 0.5) * 0.016
    vw = yv + (n_macro - 0.5) * 0.016

    # Tactile coarse burlap/linen weave
    warp = 0.5 + 0.5 * np.sin(uw * 96.0 * math.pi)
    weft = 0.5 + 0.5 * np.sin(vw * 96.0 * math.pi)
    checker = (((np.floor(uw * 96.0) + np.floor(vw * 96.0)) % 2.0) < 1.0).astype(np.float32)
    weave = checker * warp + (1.0 - checker) * weft

    # Frayed hem edge darkening along top & bottom strip borders (v near 0.08 / 0.92)
    hem_groove = np.clip(
        np.exp(-(((yv - 0.07) / 0.025) ** 2)) + np.exp(-(((yv - 0.93) / 0.025) ** 2)),
        0.0,
        1.0,
    ).astype(np.float32)

    albedo = _lerp_rgb(
        (0.46, 0.43, 0.31),
        (0.68, 0.62, 0.46),
        np.clip(n_macro * 0.52 + n_slub * 0.26 + weave * 0.22, 0.0, 1.0),
    )
    albedo *= (0.84 + 0.26 * weave)[..., None]
    albedo = _mix_rgb(albedo, (0.24, 0.21, 0.14), hem_groove * 0.48)
    grime = _smoothstep(0.56, 0.85, n_stain * 0.70 + n_macro * 0.30) * 0.34
    albedo = _mix_rgb(albedo, (0.26, 0.21, 0.15), grime)

    rough = np.clip(0.88 - weave * 0.06 + hem_groove * 0.06 + (n_slub - 0.5) * 0.06, 0.76, 0.97).astype(np.float32)
    bump = np.clip(0.44 + weave * 0.34 - hem_groove * 0.28 + (n_slub - 0.5) * 0.14, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough[::2, ::2].copy(), bump


def gen_rawhide_bracer_maps(size: int = 512, seed: int = 751) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """512px stitched dark-brown oiled rawhide leather with pebble grain, pull-up scuffs & saddle stitch."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_macro = _gen_fbm(size, seed, octaves=4, base_freq=5)
    n_grain = _gen_fbm(size, seed + 1, octaves=4, base_freq=34)
    f1_peb, edge_peb = _gen_worley(size, seed + 2, cells=30)
    n_scratch = _gen_aniso_fbm(size, seed + 3, freq_y=30, freq_x=5, octaves=3)

    # Recessed saddle-stitch rows along cuff borders
    stitch_a = np.exp(-(((yv - 0.11) / 0.013) ** 2)).astype(np.float32)
    stitch_b = np.exp(-(((yv - 0.89) / 0.013) ** 2)).astype(np.float32)
    dash = (np.sin(xv * 64.0 * math.pi) > 0.12).astype(np.float32)
    stitches = np.clip((stitch_a + stitch_b) * dash, 0.0, 1.0)
    groove = np.clip(
        np.exp(-(((yv - 0.08) / 0.016) ** 2)) + np.exp(-(((yv - 0.92) / 0.016) ** 2)),
        0.0,
        1.0,
    ).astype(np.float32)

    pebble = np.clip((1.0 - f1_peb) * 0.56 + n_grain * 0.44, 0.0, 1.0)
    albedo = _lerp_rgb(
        (0.22, 0.135, 0.082),
        (0.42, 0.260, 0.155),
        np.clip(n_macro * 0.56 + pebble * 0.44, 0.0, 1.0),
    )
    albedo = _mix_rgb(albedo, (0.74, 0.63, 0.46), stitches * 0.88)
    albedo = _mix_rgb(albedo, (0.09, 0.055, 0.032), groove * 0.64)
    scuff = _smoothstep(0.66, 0.88, n_scratch * 0.64 + n_macro * 0.36) * 0.36
    albedo = _mix_rgb(albedo, (0.56, 0.39, 0.24), scuff)

    rough = np.clip(
        0.58 - pebble * 0.12 + groove * 0.18 + stitches * 0.20 - scuff * 0.08,
        0.40,
        0.88,
    ).astype(np.float32)
    bump = np.clip(
        0.46 + pebble * 0.26 - (1.0 - edge_peb) * 0.14 - groove * 0.28 + stitches * 0.32 - scuff * 0.10,
        0.0,
        1.0,
    ).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough[::2, ::2].copy(), bump


def gen_hardware_metal_maps(size: int = 256, seed: int = 769) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """256px brushed neutral-silver machined metal (vertex-tinted to titanium bezel OR aged brass buckles!)."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_brush = _gen_aniso_fbm(size, seed, freq_y=48, freq_x=6, octaves=3)
    n_wear = _gen_fbm(size, seed + 1, octaves=4, base_freq=8)
    etch = np.exp(-(((np.abs(xv - 0.5) - 0.28) / 0.018) ** 2)).astype(np.float32) * (
        0.5 + 0.5 * np.sin(yv * 28.0 * math.pi)
    )

    # Neutral bright brushed alloy so linear vertex color cleanly tints it into dark gunmetal OR warm brass
    albedo = _lerp_rgb((0.60, 0.62, 0.64), (0.92, 0.93, 0.95), np.clip(n_brush * 0.58 + n_wear * 0.42, 0.0, 1.0))
    albedo = _mix_rgb(albedo, (0.30, 0.32, 0.34), etch * 0.52)

    rough = np.clip(0.32 + (n_wear - 0.5) * 0.16 + etch * 0.20, 0.18, 0.58).astype(np.float32)
    metallic = np.clip(0.88 - etch * 0.22, 0.60, 0.96).astype(np.float32)
    bump = np.clip(0.50 + (n_brush - 0.5) * 0.26 - etch * 0.34, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough[::2, ::2].copy(), metallic[::2, ::2].copy(), bump


def gen_codex_crystal_maps(size: int = 256, seed: int = 787) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """256px glowing cyan holographic Specimen Implant diamond crystal with internal tech filaments."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_facet = _gen_fbm(size, seed, octaves=3, base_freq=8)
    dist_c = np.sqrt((xv - 0.5) ** 2 + (yv - 0.5) ** 2) * 2.0
    core = np.clip(1.0 - dist_c * 0.85, 0.0, 1.0)
    circuit = np.exp(-(((np.abs(xv - 0.5) - 0.13) / 0.020) ** 2)).astype(np.float32) * _smoothstep(0.14, 0.86, core)
    cross_bar = np.exp(-(((np.abs(yv - 0.5) - 0.18) / 0.022) ** 2)).astype(np.float32) * _smoothstep(0.18, 0.82, core)

    albedo = _lerp_rgb((0.10, 0.72, 0.94), (0.78, 0.98, 1.0), np.clip(core * 0.75 + n_facet * 0.25, 0.0, 1.0))
    albedo = _mix_rgb(albedo, (0.96, 1.0, 1.0), np.clip(circuit + cross_bar * 0.6, 0.0, 1.0) * 0.75)
    emissive = np.clip(albedo * (0.75 + 0.52 * core[..., None]), 0.0, 1.0).astype(np.float32)
    bump = np.clip(0.50 + (n_facet - 0.5) * 0.20 + circuit * 0.18, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), emissive, bump


# ---------------------------------------------------------------------------
# Geometry Utilities: Splines, Organic Capsules, Sculpted Tubes & Remesh
# ---------------------------------------------------------------------------


def _catmull_rom_chain(points: list[Vector], subdivisions: int = 3) -> list[Vector]:
    """Smoothly subdivide a joint polyline via centripetal Catmull-Rom interpolation."""
    if len(points) < 2 or subdivisions <= 1:
        return list(points)
    ext = [points[0] + (points[0] - points[1])] + list(points) + [points[-1] + (points[-1] - points[-2])]
    out: list[Vector] = []
    n = len(points) - 1
    for i in range(n):
        p0, p1, p2, p3 = ext[i], ext[i + 1], ext[i + 2], ext[i + 3]
        steps = subdivisions if i < n - 1 else subdivisions + 1
        for k in range(steps):
            t = k / float(subdivisions)
            t2 = t * t
            t3 = t2 * t
            pt = 0.5 * (
                (2.0 * p1)
                + (-p0 + p2) * t
                + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
                + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
            )
            out.append(pt)
    return out


def _merge_tmp(bm: bmesh.types.BMesh, tmp: bmesh.types.BMesh) -> None:
    tmp.verts.index_update()
    vmap = {v.index: bm.verts.new(v.co) for v in tmp.verts}
    for f in tmp.faces:
        try:
            bm.faces.new([vmap[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


def _add_ellipsoid(
    bm: bmesh.types.BMesh,
    center_bl: Vector,
    radii: tuple[float, float, float],
    *,
    rot_mat: Matrix | None = None,
    subdivisions: int = 2,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivisions, radius=1.0)
    scale_m = Matrix.Diagonal((float(radii[0]), float(radii[1]), float(radii[2]), 1.0))
    xf = Matrix.Translation(center_bl) @ (rot_mat if rot_mat is not None else Matrix.Identity(4)) @ scale_m
    bmesh.ops.transform(tmp, matrix=xf, verts=tmp.verts)
    _merge_tmp(bm, tmp)


def _add_swept_tube(
    bm: bmesh.types.BMesh,
    points: list[Vector],
    radii: list[float],
    *,
    segments: int = 18,
    aspect: float = 0.88,
    up_hint: Vector = Vector((0.0, 0.0, 1.0)),
    sculpt_fn: Callable[[float, float], tuple[float, float]] | None = None,
    cap_start: bool = True,
    cap_end: bool = True,
    round_end: bool = False,
) -> None:
    """Sweep an elliptical/sculpted organic closed tube along a 3D spine."""
    if len(points) < 2 or len(points) != len(radii):
        return
    tmp = bmesh.new()
    n_pts = len(points)
    rings: list[list[bmesh.types.BMVert]] = []

    prev_n: Vector | None = None
    for i, (pt, rad) in enumerate(zip(points, radii)):
        if i == 0:
            tangent = points[1] - points[0]
        elif i == n_pts - 1:
            tangent = points[-1] - points[-2]
        else:
            tangent = points[i + 1] - points[i - 1]
        if tangent.length < 1e-6:
            tangent = Vector((0.0, 1.0, 0.0))
        else:
            tangent.normalize()

        ref = up_hint if prev_n is None else prev_n
        normal = ref - tangent * ref.dot(tangent)
        if normal.length < 1e-5:
            alt = Vector((1.0, 0.0, 0.0)) if abs(tangent.x) < 0.85 else Vector((0.0, 0.0, 1.0))
            normal = alt - tangent * alt.dot(tangent)
        normal.normalize()
        binormal = tangent.cross(normal).normalized()
        prev_n = normal

        frac = i / float(max(1, n_pts - 1))
        ring: list[bmesh.types.BMVert] = []
        for s in range(segments):
            ang = (2.0 * math.pi * s) / float(segments)
            ca, sa = math.cos(ang), math.sin(ang)
            rx = rad
            ry = rad * aspect
            if sculpt_fn is not None:
                sx, sy = sculpt_fn(frac, ang)
                rx *= sx
                ry *= sy
            co = pt + binormal * (ca * rx) + normal * (sa * ry)
            ring.append(tmp.verts.new(co))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(segments):
            ns = (s + 1) % segments
            try:
                tmp.faces.new((r0[s], r0[ns], r1[ns], r1[s]))
            except ValueError:
                pass

    if cap_start:
        c0 = tmp.verts.new(points[0])
        r0 = rings[0]
        for s in range(segments):
            ns = (s + 1) % segments
            try:
                tmp.faces.new((r0[ns], r0[s], c0))
            except ValueError:
                pass

    if round_end:
        t_end = (points[-1] - points[-2]).normalized()
        r_end = radii[-1]
        prev_ring = rings[-1]
        for k, (af, rf) in enumerate(((0.46, 0.78), (0.86, 0.42))):
            ring_k: list[bmesh.types.BMVert] = []
            for v in rings[-1]:
                rel = v.co - points[-1]
                ring_k.append(tmp.verts.new(points[-1] + rel * rf + t_end * (r_end * af)))
            for s in range(segments):
                ns = (s + 1) % segments
                try:
                    tmp.faces.new((prev_ring[s], prev_ring[ns], ring_k[ns], ring_k[s]))
                except ValueError:
                    pass
            prev_ring = ring_k
            _ = k
        tip_v = tmp.verts.new(points[-1] + t_end * (r_end * 1.04))
        for s in range(segments):
            ns = (s + 1) % segments
            try:
                tmp.faces.new((prev_ring[s], prev_ring[ns], tip_v))
            except ValueError:
                pass
    elif cap_end:
        c1 = tmp.verts.new(points[-1])
        r1 = rings[-1]
        for s in range(segments):
            ns = (s + 1) % segments
            try:
                tmp.faces.new((r1[s], r1[ns], c1))
            except ValueError:
                pass

    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    _merge_tmp(bm, tmp)


def _add_organic_palm(
    bm: bmesh.types.BMesh,
    center_b: tuple[float, float, float],
    rot_b: tuple[float, float, float],
    *,
    width: float,
    length: float,
    thickness: float,
    thumb_side_sign: float,
    knuckle_arch: float = 0.008,
) -> None:
    """Sculpted metacarpal palm volume with cupped palmar arch, thenar/hypothenar pads & dorsal knuckle ridge."""
    tmp = bmesh.new()
    rot_mat = Euler(rot_b, "XYZ").to_matrix()
    center_v = Vector(center_b)

    n_v = 11
    n_u = 20
    rings: list[list[bmesh.types.BMVert]] = []
    for k in range(n_v):
        vf = k / float(n_v - 1)  # 0=wrist heel .. 1=MCP knuckles
        local_y = (vf - 0.48) * length

        # Narrow wrist -> flared wide metacarpal knuckle bar -> smooth knuckle cap
        w_env = 0.72 + 0.36 * math.sin(min(1.0, vf * 1.18) * (math.pi * 0.5))
        if vf > 0.84:
            w_env *= 1.0 - 0.24 * ((vf - 0.84) / 0.16) ** 2
        t_env = 0.84 + 0.24 * math.sin(vf * math.pi)
        if vf > 0.82:
            t_env *= 0.90

        ring: list[bmesh.types.BMVert] = []
        for s in range(n_u):
            ang = (2.0 * math.pi * s) / float(n_u)
            ca, sa = math.cos(ang), math.sin(ang)
            cx = math.copysign(abs(ca) ** 0.76, ca)
            cz = math.copysign(abs(sa) ** 0.86, sa)

            sx = cx * (0.5 * width * w_env)
            sz = cz * (0.5 * thickness * t_env)

            # Transverse dorsal knuckle arch & hollow cupped palm
            arch = (1.0 - cx * cx) * knuckle_arch * math.sin(vf * math.pi)
            sz += arch

            # Muscular thenar eminence (thumb mound on palmar side)
            if cx * thumb_side_sign > 0.05 and cz < 0.18 and vf < 0.72:
                thenar = math.sin(min(1.0, vf / 0.72) * math.pi) * (cx * thumb_side_sign) * max(0.0, 0.22 - cz)
                sz -= 0.0145 * thenar
                sx += thumb_side_sign * 0.0085 * thenar

            # Hypothenar fleshy outer heel pad (pinky edge)
            if cx * thumb_side_sign < -0.15 and cz < 0.10 and vf < 0.75:
                hypo = math.sin(min(1.0, vf / 0.75) * math.pi) * (-cx * thumb_side_sign) * max(0.0, 0.15 - cz)
                sz -= 0.0075 * hypo

            # Cupped palm center hollow
            if cz < -0.25 and abs(cx) < 0.55 and 0.22 < vf < 0.80:
                cup = (1.0 - (cx / 0.55) ** 2) * math.sin(((vf - 0.22) / 0.58) * math.pi)
                sz += 0.0065 * cup * (-cz)

            # 4 dorsal extensor tendon cords + pronounced knuckle bumps near vf ~ 0.85
            if cz > 0.25 and 0.16 < vf < 0.94:
                tendon = 0.5 + 0.5 * math.cos(cx * 3.8 * math.pi)
                sz += 0.0028 * tendon * math.sin(vf * math.pi) * cz
                if vf > 0.68:
                    knuck = math.sin(((vf - 0.68) / 0.26) * math.pi) * tendon
                    sz += 0.0038 * knuck * cz

            local_bab = Vector((sx, sz, local_y))
            world_bab = center_v + (rot_mat @ local_bab)
            ring.append(tmp.verts.new(b2bl_v((world_bab.x, world_bab.y, world_bab.z))))
        rings.append(ring)

    for k in range(len(rings) - 1):
        ra, rb = rings[k], rings[k + 1]
        for s in range(n_u):
            ns = (s + 1) % n_u
            try:
                tmp.faces.new((ra[s], ra[ns], rb[ns], rb[s]))
            except ValueError:
                pass

    wrist_c_bab = center_v + (rot_mat @ Vector((0.0, 0.0, -0.52 * length)))
    knuck_c_bab = center_v + (rot_mat @ Vector((0.0, 0.002, 0.54 * length)))
    v_w = tmp.verts.new(b2bl_v((wrist_c_bab.x, wrist_c_bab.y, wrist_c_bab.z)))
    v_k = tmp.verts.new(b2bl_v((knuck_c_bab.x, knuck_c_bab.y, knuck_c_bab.z)))
    for s in range(n_u):
        ns = (s + 1) % n_u
        try:
            tmp.faces.new((rings[0][ns], rings[0][s], v_w))
            tmp.faces.new((rings[-1][s], rings[-1][ns], v_k))
        except ValueError:
            pass

    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    _merge_tmp(bm, tmp)


def _add_sculpted_finger_and_nail(
    bm_skin: bmesh.types.BMesh,
    bm_nail: bmesh.types.BMesh,
    joints_bab: list[tuple[float, float, float]],
    base_radius: float,
    *,
    dorsal_hint_bab: tuple[float, float, float],
    knuckle_sites_bab: list[Vector],
    fingertip_sites_bab: list[Vector],
    is_thumb: bool = False,
) -> None:
    """Build a high-res smooth-splined anatomical finger with sculpted knuckle bulges,
    flatter palmar pad profile, and a curved keratin fingernail seated in the distal bed."""
    j_bl = [b2bl_v(p) for p in joints_bab]
    if len(j_bl) < 3:
        return

    # Record MCP / PIP / DIP knuckle & fingertip locations in Babylon space for anatomical shading
    for jp in joints_bab[:-1]:
        knuckle_sites_bab.append(Vector(jp))
    fingertip_sites_bab.append(Vector(joints_bab[-1]))

    # Smooth Catmull-Rom spline with anatomical phalanx radius modulation
    pts = _catmull_rom_chain(j_bl, subdivisions=4)
    n_seg = len(j_bl) - 1
    rads: list[float] = []
    for idx in range(len(pts)):
        u = idx / float(max(1, len(pts) - 1))  # 0..1 along full finger
        seg_pos = u * n_seg
        seg_i = min(n_seg - 1, int(math.floor(seg_pos)))
        seg_t = seg_pos - seg_i

        # Linear base taper from MCP -> fingertip
        r_base = base_radius * (1.0 - 0.28 * u)
        # Anatomical knuckle swellings at joints (seg_t near 0 and 1) and slim mid-phalanx waist
        joint_bulge = 1.0 + 0.095 * (math.cos(seg_t * 2.0 * math.pi) * 0.5 + 0.5)
        if u < 0.14:
            joint_bulge *= 1.12  # Fleshy MCP knuckle base
        elif u > 0.84:
            # Slightly bulbous fleshy distal fingertip pad before rounded tip
            pad_env = math.sin(((u - 0.84) / 0.16) * math.pi)
            joint_bulge *= 0.96 + 0.08 * pad_env
        rads.append(r_base * joint_bulge)

    up_bl = b2bl_v(dorsal_hint_bab)
    up_bl = up_bl.normalized() if up_bl.length > 1e-5 else Vector((0.0, 0.0, 1.0))

    # Cross-section sculpt: wider fleshy palmar pad (sa < 0) + slight dorsal knuckle crest (sa > 0)
    def _finger_xsec(frac: float, ang: float) -> tuple[float, float]:
        sa = math.sin(ang)
        # Dorsal (sa > 0) slightly narrower & bony; palmar (sa < 0) broader fleshy pad
        w_scale = 1.04 - 0.06 * sa
        # Knuckle dorsal ridge bumps at PIP (~0.35) and DIP (~0.68)
        pip_bump = math.exp(-(((frac - 0.34) / 0.09) ** 2))
        dip_bump = math.exp(-(((frac - 0.67) / 0.08) ** 2))
        dorsal_bump = max(0.0, sa) * (0.11 * pip_bump + 0.08 * dip_bump)
        # Subtle palmar pad fullness under distal phalanx
        tip_pad = max(0.0, -sa) * 0.12 * _smoothstep_f(0.70, 0.94, frac)
        # Flattened distal nail-bed shelf on top of tip
        nail_flat = -0.09 * max(0.0, sa) * _smoothstep_f(0.76, 0.96, frac)
        return (w_scale, 1.0 + dorsal_bump + tip_pad + nail_flat)

    _add_swept_tube(
        bm_skin,
        pts,
        rads,
        segments=14,
        aspect=0.88 if not is_thumb else 0.92,
        up_hint=up_bl,
        sculpt_fn=_finger_xsec,
        cap_start=True,
        cap_end=False,
        round_end=True,
    )

    # Prominent anatomical MCP knuckle dome on the dorsal base of each finger
    if not is_thumb:
        knuck_pos_bl = j_bl[0] + up_bl * (base_radius * 0.42)
        _add_ellipsoid(bm_skin, knuck_pos_bl, (base_radius * 0.95, base_radius * 0.95, base_radius * 0.80), subdivisions=2)

    # Curved dorsal keratin fingernail plate seated cleanly into distal phalanx
    p_dip = j_bl[-2]
    p_tip = j_bl[-1]
    t_dir = p_tip - p_dip
    seg_len = t_dir.length
    if seg_len > 1e-4:
        t_dir /= seg_len
        n_dir = up_bl - t_dir * up_bl.dot(t_dir)
        if n_dir.length < 1e-5:
            n_dir = Vector((0.0, 0.0, 1.0)) - t_dir * t_dir.z
        n_dir.normalize()
        b_dir = t_dir.cross(n_dir).normalized()

        tip_r = rads[-1]
        nail_len = min(seg_len * 0.72, tip_r * 1.72)
        nail_w = tip_r * 0.80
        nail_start = p_tip - t_dir * (nail_len * 0.70)

        tmp_n = bmesh.new()
        uv_layer = tmp_n.loops.layers.uv.verify()
        cols = 6
        rows = 5
        grid: list[list[bmesh.types.BMVert]] = []
        for ri in range(rows):
            vf = ri / float(rows - 1)
            w_env = math.sin(max(0.10, min(0.95, 0.16 + vf * 0.80)) * math.pi)
            row_v: list[bmesh.types.BMVert] = []
            for ci in range(cols):
                uf = (ci / float(cols - 1)) * 2.0 - 1.0
                curve_drop = (uf * uf) * tip_r * 0.30
                lift = tip_r * 0.82 + 0.0011 * math.sin(vf * math.pi) - curve_drop
                co = nail_start + t_dir * (vf * nail_len) + b_dir * (uf * nail_w * w_env) + n_dir * lift
                row_v.append(tmp_n.verts.new(co))
            grid.append(row_v)
        for ri in range(rows - 1):
            for ci in range(cols - 1):
                f = tmp_n.faces.new((grid[ri][ci], grid[ri][ci + 1], grid[ri + 1][ci + 1], grid[ri + 1][ci]))
                u0, u1 = ci / float(cols - 1), (ci + 1) / float(cols - 1)
                v0, v1 = ri / float(rows - 1), (ri + 1) / float(rows - 1)
                for loop, uv in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                    loop[uv_layer].uv = uv
        bmesh.ops.recalc_face_normals(tmp_n, faces=tmp_n.faces)
        if tmp_n.faces and tmp_n.faces[0].normal.dot(n_dir) < 0.0:
            bmesh.ops.reverse_faces(tmp_n, faces=tmp_n.faces)
        _merge_tmp(bm_nail, tmp_n)


def _add_interdigital_webbing(
    bm_skin: bmesh.types.BMesh,
    finger_bases_bab: list[tuple[float, float, float]],
    finger_pips_bab: list[tuple[float, float, float]],
    web_radius: float = 0.0095,
) -> None:
    """Add fleshy sloped interdigital skin webs between adjacent finger roots so voxel remesh
    blends fingers seamlessly out of the palm instead of looking like stuck-on sausages."""
    for i in range(len(finger_bases_bab) - 1):
        b0 = b2bl_v(finger_bases_bab[i])
        b1 = b2bl_v(finger_bases_bab[i + 1])
        p0 = b2bl_v(finger_pips_bab[i])
        p1 = b2bl_v(finger_pips_bab[i + 1])
        mid_base = b0.lerp(b1, 0.5)
        mid_web = mid_base.lerp(p0.lerp(p1, 0.5), 0.34)
        span = (b1 - b0).length * 0.62
        _add_ellipsoid(bm_skin, mid_base.lerp(mid_web, 0.5), (max(web_radius, span), web_radius * 1.15, web_radius * 0.85), subdivisions=2)


def _add_thumb_purlicue_web(
    bm_skin: bmesh.types.BMesh,
    thumb_pts_bab: list[tuple[float, float, float]],
    index_base_bab: tuple[float, float, float],
    index_pip_bab: tuple[float, float, float],
    palm_center_bab: tuple[float, float, float],
) -> None:
    """Sculpt the muscular first dorsal interosseous & purlicue skin fold between thumb and index."""
    t0 = b2bl_v(thumb_pts_bab[0])
    t1 = b2bl_v(thumb_pts_bab[1])
    t2 = b2bl_v(thumb_pts_bab[2])
    i0 = b2bl_v(index_base_bab)
    i1 = b2bl_v(index_pip_bab)
    pc = b2bl_v(palm_center_bab)

    # Thick muscular bridge from thumb metacarpal to palm/index
    _add_swept_tube(
        bm_skin,
        [pc.lerp(t0, 0.45), t0.lerp(i0, 0.42), t1.lerp(i0, 0.48)],
        [0.022, 0.017, 0.012],
        segments=12,
        aspect=0.72,
        cap_start=True,
        cap_end=True,
    )
    # Tapered web fold along the thumb-index saddle
    _add_swept_tube(
        bm_skin,
        [t1.lerp(t2, 0.25), t1.lerp(i0, 0.55), i0.lerp(i1, 0.22)],
        [0.010, 0.0085, 0.0095],
        segments=10,
        aspect=0.68,
        cap_start=True,
        cap_end=True,
    )


def _add_dorsal_tendon_cords(
    bm_skin: bmesh.types.BMesh,
    wrist_bab: tuple[float, float, float],
    knuckles_bab: list[tuple[float, float, float]],
    dorsal_offset_bab: Vector,
) -> None:
    """Sculpt subtle raised extensor tendon cords running across the back of the hand to each knuckle."""
    w_bl = b2bl_v(wrist_bab)
    d_bl = b2bl_v((dorsal_offset_bab.x, dorsal_offset_bab.y, dorsal_offset_bab.z))
    for kb in knuckles_bab:
        k_bl = b2bl_v(kb)
        p0 = w_bl + d_bl * 0.65
        p1 = w_bl.lerp(k_bl, 0.52) + d_bl * 1.05
        p2 = k_bl + d_bl * 0.72
        _add_swept_tube(
            bm_skin,
            [p0, p1, p2],
            [0.0042, 0.0052, 0.0048],
            segments=8,
            aspect=0.72,
            cap_start=True,
            cap_end=True,
        )


def _forearm_sculpt(frac: float, ang: float) -> tuple[float, float]:
    """Anatomical forearm musculature: fuller brachioradialis belly near elbow, sculpted ulna/radius ridge & wrist tendons."""
    muscle = 0.085 * math.sin(frac * math.pi) * math.cos(ang - 0.55)
    flexor = 0.055 * math.sin(min(1.0, frac * 1.25) * math.pi) * math.cos(ang + 1.85)
    ulna_ridge = 0.038 * math.sin(frac * math.pi * 0.92) * math.cos(2.0 * ang)
    # Subtle bony ulna styloid bump right near the wrist (frac ~ 0.88)
    styloid = 0.052 * math.exp(-(((frac - 0.88) / 0.065) ** 2)) * max(0.0, math.cos(ang + 0.35))
    return (1.0 + muscle + flexor - ulna_ridge * 0.4 + styloid, 1.0 + muscle * 0.75 + ulna_ridge)


def _voxel_remesh_and_decimate_skin(
    bpy: Any,
    bm_raw: bmesh.types.BMesh,
    *,
    name: str,
    voxel_size: float = 0.0022,
    smooth_iterations: int = 7,
    target_tris: int = 2900,
) -> bmesh.types.BMesh:
    """Fuse all organic forearm/palm/tendon/webbing/finger volumes into ONE seamless watertight
    sculpted hand mesh via Blender Voxel Remesh + Corrective Smooth + Clean Decimation."""
    mesh = bpy.data.meshes.new(f"_{name}_tmp_remesh")
    bm_raw.to_mesh(mesh)
    bm_raw.free()
    mesh.update()

    obj = bpy.data.objects.new(f"_{name}_tmp_obj", mesh)
    bpy.context.collection.objects.link(obj)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    # 1. Voxel remesh fuses forearm, wrist, palm, tendons, webbing & fingers with zero seams
    remesh = obj.modifiers.new(name="VoxelRemesh", type="REMESH")
    remesh.mode = "VOXEL"
    remesh.voxel_size = float(voxel_size)
    remesh.use_smooth_shade = True
    bpy.ops.object.modifier_apply(modifier=remesh.name)

    # 2. Gentle Laplacian/Taubin-like smooth eliminates voxel stair-stepping while preserving knuckle domes
    smooth = obj.modifiers.new(name="OrganicSmooth", type="SMOOTH")
    smooth.factor = 0.52
    smooth.iterations = int(smooth_iterations)
    bpy.ops.object.modifier_apply(modifier=smooth.name)

    # 3. Clean quad/tri decimation down to hero FPS triangle budget (~2.8k-3.1k tris per hand)
    cur_tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
    if cur_tris > target_tris:
        dec = obj.modifiers.new(name="HeroDecimate", type="DECIMATE")
        dec.decimate_type = "COLLAPSE"
        dec.ratio = max(0.02, min(0.95, float(target_tris) / float(cur_tris)))
        bpy.ops.object.modifier_apply(modifier=dec.name)

    bm_out = bmesh.new()
    bm_out.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm_out, faces=bm_out.faces)

    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.meshes.remove(mesh, do_unlink=True)
    return bm_out


# ---------------------------------------------------------------------------
# Crafted 3D Survival Gear: Spiral Linen Wraps, Laced & Buckled Rawhide Bracer
# ---------------------------------------------------------------------------


def _build_spiral_linen_wrap(
    bm_cloth: bmesh.types.BMesh,
    pt_fn: Callable[[float], Vector],
    rad_fn: Callable[[float], float],
    s_start: float,
    s_end: float,
    *,
    turns: float = 3.2,
    strip_width: float = 0.036,
    thickness: float = 0.0038,
    aspect: float = 0.87,
    up_hint_bl: Vector = Vector((0.0, 0.0, 1.0)),
    seed: float = 0.0,
) -> None:
    """Build a continuous 3D helical overlapping linen cloth bandage ribbon with real edge
    step thickness, diagonal tension folds, and UVs aligned along the fabric strip."""
    tmp = bmesh.new()
    uv_layer = tmp.loops.layers.uv.verify()

    steps = max(48, int(round(turns * 24)))
    # Cross-section profile across ribbon width: 6-point beveled thin cloth strap
    # (w_frac in [-0.5..+0.5], r_thick_offset in [0..1])
    prof = [
        (-0.50, 0.10),
        (-0.34, 0.92),
        (0.00, 1.00),
        (+0.34, 0.92),
        (+0.50, 0.10),
        (0.00, -0.15),
    ]
    n_p = len(prof)
    rings: list[list[bmesh.types.BMVert]] = []

    p0 = pt_fn(s_start)
    p1 = pt_fn(s_end)
    arm_dir = (p1 - p0).normalized()
    n_base = up_hint_bl - arm_dir * up_hint_bl.dot(arm_dir)
    if n_base.length < 1e-5:
        n_base = Vector((0.0, 0.0, 1.0))
    n_base.normalize()
    b_base = arm_dir.cross(n_base).normalized()

    for i in range(steps + 1):
        t = i / float(steps)
        s_center = s_start + (s_end - s_start) * t
        ang = t * turns * 2.0 * math.pi + seed
        ca, sa = math.cos(ang), math.sin(ang)

        # Slight progressive radial step so overlapping turns sit cleanly over each other
        layer_lift = 0.0014 * (t * 2.2) + 0.0010 * math.sin(ang * 3.0 + t * 9.0 + seed)
        # Taper ends neatly where cloth tucks under
        end_taper = _smoothstep_f(0.0, 0.07, t) * (1.0 - _smoothstep_f(0.93, 1.0, t))
        local_thick = thickness * (0.45 + 0.55 * end_taper)

        ring: list[bmesh.types.BMVert] = []
        for wf, rf in prof:
            s_here = s_center + wf * strip_width
            c_pt = pt_fn(s_here)
            r_arm = rad_fn(s_here)
            # Subtle fabric crease ripple across ribbon width
            crease = 0.0007 * math.sin(wf * 10.0 + ang * 2.0 + seed)
            r_tot = r_arm + 0.0015 + layer_lift + rf * local_thick + crease
            radial = b_base * (ca * r_tot) + n_base * (sa * r_tot * aspect)
            ring.append(tmp.verts.new(c_pt + radial))
        rings.append(ring)

    # Connect faces with strip-aligned UVs so weave runs along the bandage
    for i in range(steps):
        r0, r1 = rings[i], rings[i + 1]
        u0 = (i / float(steps)) * turns * 2.4
        u1 = ((i + 1) / float(steps)) * turns * 2.4
        for j in range(n_p):
            nj = (j + 1) % n_p
            try:
                f = tmp.faces.new((r0[j], r0[nj], r1[nj], r1[j]))
                v0 = j / float(n_p - 1)
                v1 = nj / float(n_p - 1)
                for loop, uv in zip(f.loops, ((u0, v0), (u0, v1), (u1, v1), (u1, v0))):
                    loop[uv_layer].uv = uv
            except ValueError:
                pass

    # Cap both ribbon ends cleanly
    try:
        tmp.faces.new(list(reversed(rings[0])))
        tmp.faces.new(rings[-1])
    except ValueError:
        pass

    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    _merge_tmp(bm_cloth, tmp)


def _add_buckle_assembly(
    bm_leather: bmesh.types.BMesh,
    bm_metal: bmesh.types.BMesh,
    center_bl: Vector,
    along_strap: Vector,
    along_arm: Vector,
    outward_n: Vector,
    *,
    buckle_len: float = 0.020,
    buckle_w: float = 0.017,
    bar_r: float = 0.0021,
) -> None:
    """Build a crisp 3D rectangular brass roller buckle, center prong & leather strap keeper."""
    t_s = along_strap.normalized()
    t_a = along_arm.normalized()
    n_o = outward_n.normalized()

    # 4 rectangular frame bars of brass buckle
    hl = buckle_len * 0.5
    hw = buckle_w * 0.5
    c0 = center_bl + n_o * (bar_r * 1.1)
    p_fl = c0 + t_s * hl + t_a * hw
    p_fr = c0 + t_s * hl - t_a * hw
    p_bl = c0 - t_s * hl + t_a * hw
    p_br = c0 - t_s * hl - t_a * hw

    for a, b in ((p_fl, p_fr), (p_fr, p_br), (p_br, p_bl), (p_bl, p_fl)):
        _add_swept_tube(bm_metal, [a, b], [bar_r, bar_r], segments=8, aspect=0.85, up_hint=n_o, cap_start=True, cap_end=True)

    # Center roller bar + tongue prong
    mid_l = c0 + t_a * hw
    mid_r = c0 - t_a * hw
    _add_swept_tube(bm_metal, [mid_l, mid_r], [bar_r * 0.85, bar_r * 0.85], segments=6, up_hint=n_o, cap_start=True, cap_end=True)
    _add_swept_tube(
        bm_metal,
        [c0 - t_s * (hl * 0.15) + n_o * (bar_r * 0.4), c0 + t_s * (hl * 0.95) + n_o * (bar_r * 0.5)],
        [bar_r * 0.65, bar_r * 0.52],
        segments=6,
        up_hint=n_o,
        cap_start=True,
        cap_end=True,
    )

    # Leather strap keeper loop right behind buckle
    keep_c = center_bl - t_s * (hl + 0.008)
    _add_swept_tube(
        bm_leather,
        [
            keep_c - t_a * (hw * 1.12) - n_o * 0.002,
            keep_c - t_a * (hw * 0.85) + n_o * (bar_r * 1.45),
            keep_c + t_a * (hw * 0.85) + n_o * (bar_r * 1.45),
            keep_c + t_a * (hw * 1.12) - n_o * 0.002,
        ],
        [0.0032, 0.0034, 0.0034, 0.0032],
        segments=8,
        aspect=0.58,
        up_hint=t_s,
        cap_start=True,
        cap_end=True,
    )


def _build_rawhide_bracer(
    bm_leather: bmesh.types.BMesh,
    bm_metal: bmesh.types.BMesh,
    pt_fn: Callable[[float], Vector],
    rad_fn: Callable[[float], float],
    s_start: float,
    s_end: float,
    *,
    aspect: float = 0.88,
    up_hint_bl: Vector = Vector((0.0, 0.0, 1.0)),
    buckle_angle: float = 0.55,
    lace_angle: float = -2.25,
) -> None:
    """Crafted survivalist rawhide forearm bracer with rolled leather welting, twin cinch straps,
    3D brass roller buckles, leather keepers, and criss-cross rawhide lacing with brass eyelets."""
    p0 = pt_fn(s_start)
    p1 = pt_fn(s_end)
    arm_dir = (p1 - p0).normalized()
    n_base = (up_hint_bl - arm_dir * up_hint_bl.dot(arm_dir)).normalized()
    b_base = arm_dir.cross(n_base).normalized()

    def _surface_pt(s: float, ang: float, extra_r: float = 0.0) -> tuple[Vector, Vector, Vector]:
        c = pt_fn(s)
        r = rad_fn(s) + extra_r
        ca, sa = math.cos(ang), math.sin(ang)
        rad_vec = b_base * (ca * r) + n_base * (sa * r * aspect)
        out_n = rad_vec.normalized()
        tan_circ = (-b_base * sa + n_base * ca * aspect).normalized()
        return c + rad_vec, out_n, tan_circ

    # 1. Main contoured leather cuff shell with rolled reinforced top & bottom trim welts
    fracs = [0.0, 0.08, 0.22, 0.50, 0.78, 0.92, 1.0]
    bracer_pts = [pt_fn(s_start + (s_end - s_start) * f) for f in fracs]
    bracer_rads = []
    for f in fracs:
        s = s_start + (s_end - s_start) * f
        base_r = rad_fn(s) + 0.0046
        # Rolled cuff lip flare near ends
        welt = 0.0022 if f in (0.08, 0.92) else (-0.0012 if f in (0.0, 1.0) else 0.0)
        bracer_rads.append(base_r + welt)
    _add_swept_tube(
        bm_leather,
        bracer_pts,
        bracer_rads,
        segments=22,
        aspect=aspect,
        up_hint=up_hint_bl,
        cap_start=True,
        cap_end=True,
    )

    # 2. Twin raised leather cinch straps + 3D brass roller buckles on visible dorsal-outer face
    for strap_f in (0.24, 0.74):
        s_mid = s_start + (s_end - s_start) * strap_f
        r_mid = rad_fn(s_mid) + 0.0074
        _add_swept_tube(
            bm_leather,
            [pt_fn(s_mid - 0.0095), pt_fn(s_mid - 0.005), pt_fn(s_mid + 0.005), pt_fn(s_mid + 0.0095)],
            [r_mid - 0.0018, r_mid + 0.0006, r_mid + 0.0006, r_mid - 0.0018],
            segments=22,
            aspect=aspect,
            up_hint=up_hint_bl,
            cap_start=True,
            cap_end=True,
        )
        pos, out_n, tan_c = _surface_pt(s_mid, buckle_angle, extra_r=0.0078)
        _add_buckle_assembly(bm_leather, bm_metal, pos, tan_c, arm_dir, out_n)

    # 3. Criss-cross rawhide lacing + 4 pairs of brass grommet eyelets along side seam
    lace_steps = 4
    lace_spread = 0.24  # radians on either side of lace_angle
    eyelet_left: list[Vector] = []
    eyelet_right: list[Vector] = []
    for k in range(lace_steps):
        f = 0.16 + 0.68 * (k / float(max(1, lace_steps - 1)))
        s_k = s_start + (s_end - s_start) * f
        for sign, store in ((-1.0, eyelet_left), (+1.0, eyelet_right)):
            p_e, n_e, _ = _surface_pt(s_k, lace_angle + sign * lace_spread, extra_r=0.0052)
            store.append(p_e + n_e * 0.0012)
            # Brass grommet eyelet stud
            _add_ellipsoid(bm_metal, p_e + n_e * 0.0008, (0.0032, 0.0032, 0.0032), subdivisions=1)

    for k in range(lace_steps - 1):
        # Criss-cross X rawhide laces between eyelet pairs
        for a, b in ((eyelet_left[k], eyelet_right[k + 1]), (eyelet_right[k], eyelet_left[k + 1])):
            mid = a.lerp(b, 0.5)
            # Lift crossing slightly outward so cords sit crisp above leather
            s_m = s_start + (s_end - s_start) * (0.16 + 0.68 * ((k + 0.5) / float(lace_steps - 1)))
            _, n_m, _ = _surface_pt(s_m, lace_angle, extra_r=0.0070)
            _add_swept_tube(
                bm_leather,
                [a, mid + n_m * 0.0018, b],
                [0.0018, 0.0019, 0.0018],
                segments=6,
                up_hint=n_m,
                cap_start=True,
                cap_end=True,
            )


# ---------------------------------------------------------------------------
# UV Projection & Real BVH-Raycast Ambient Occlusion + Anatomical Vertex Colors
# ---------------------------------------------------------------------------


def _apply_box_uvs(bm: bmesh.types.BMesh, scale: float = 6.0) -> None:
    bm.normal_update()
    uv_layer = bm.loops.layers.uv.verify()
    s = float(scale)
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        if az >= ax and az >= ay:
            for loop in face.loops:
                loop[uv_layer].uv = (loop.vert.co.x * s, loop.vert.co.y * s)
        elif ax >= ay:
            for loop in face.loops:
                loop[uv_layer].uv = (loop.vert.co.y * s, loop.vert.co.z * s)
        else:
            for loop in face.loops:
                loop[uv_layer].uv = (loop.vert.co.x * s, loop.vert.co.z * s)


def _apply_aligned_cylindrical_uvs(
    bm: bmesh.types.BMesh,
    p0: Vector,
    p1: Vector,
    *,
    scale_u: float = 1.0,
    scale_v: float = 1.0,
    up_hint: Vector = Vector((0.0, 0.0, 1.0)),
) -> None:
    if not bm.verts:
        return
    delta = p1 - p0
    length = delta.length
    if length < 1e-6:
        _apply_box_uvs(bm, scale=max(scale_u, scale_v) * 4.0)
        return
    z_axis = delta / length
    x_proj = up_hint - z_axis * up_hint.dot(z_axis)
    if x_proj.length < 1e-5:
        alt = Vector((1.0, 0.0, 0.0)) if abs(z_axis.x) < 0.9 else Vector((0.0, 1.0, 0.0))
        x_proj = alt - z_axis * alt.dot(z_axis)
    x_axis = x_proj.normalized()
    y_axis = z_axis.cross(x_axis).normalized()

    uv_layer = bm.loops.layers.uv.verify()
    inv_two_pi = 1.0 / (2.0 * math.pi)
    half_u = 0.5 * abs(scale_u)
    for face in bm.faces:
        coords: list[tuple[float, float]] = []
        for loop in face.loops:
            rel = loop.vert.co - p0
            lx = rel.dot(x_axis)
            ly = rel.dot(y_axis)
            lz = rel.dot(z_axis) / length
            u = (math.atan2(ly, lx) * inv_two_pi + 0.5) * scale_u
            v = lz * scale_v
            coords.append((u, v))
        if len(coords) >= 3 and half_u > 1e-6:
            us = [c[0] for c in coords]
            if max(us) - min(us) > half_u:
                mid_u = 0.5 * (max(us) + min(us))
                coords = [(u + scale_u if u < mid_u else u, v) for u, v in coords]
        for loop, uv in zip(face.loops, coords):
            loop[uv_layer].uv = uv


def _fibonacci_hemisphere_dirs(n_rays: int = 22) -> list[Vector]:
    """Deterministic cosine-weighted upper-hemisphere sample directions for smooth BVH AO."""
    dirs: list[Vector] = []
    golden = math.pi * (3.0 - math.sqrt(5.0))
    for i in range(n_rays):
        # Cosine-weighted elevation biased slightly above horizon to avoid self-grazing
        u = (i + 0.5) / float(n_rays)
        z = 0.14 + 0.84 * math.sqrt(u)
        r = math.sqrt(max(0.0, 1.0 - z * z))
        theta = golden * i
        dirs.append(Vector((math.cos(theta) * r, math.sin(theta) * r, z)).normalized())
    return dirs


_HEMI_RAYS = _fibonacci_hemisphere_dirs(22)


def _build_combined_bvh(bms: list[bmesh.types.BMesh]) -> BVHTree:
    """Build a single BVHTree across all sub-meshes of a hand so gear casts real contact AO onto skin."""
    verts: list[Vector] = []
    polys: list[tuple[int, int, int]] = []
    for bm in bms:
        bm.verts.index_update()
        base = len(verts)
        for v in bm.verts:
            verts.append(v.co.copy())
        for f in bm.faces:
            fv = f.verts
            if len(fv) == 3:
                polys.append((base + fv[0].index, base + fv[1].index, base + fv[2].index))
            elif len(fv) > 3:
                v0 = base + fv[0].index
                for k in range(1, len(fv) - 1):
                    polys.append((v0, base + fv[k].index, base + fv[k + 1].index))
    return BVHTree.FromPolygons(verts, polys, all_triangles=True)


def _compute_bvh_ao(
    bm: bmesh.types.BMesh,
    bvh: BVHTree,
    *,
    max_dist: float = 0.052,
    bias: float = 0.0014,
) -> list[float]:
    """Compute smooth per-vertex ambient occlusion [0..1] via hemisphere raycasting + 1-ring blur."""
    bm.normal_update()
    bm.verts.index_update()
    n_verts = len(bm.verts)
    raw_ao = [1.0] * n_verts
    inv_rays = 1.0 / float(len(_HEMI_RAYS))

    for v in bm.verts:
        n = v.normal
        if n.length < 1e-5:
            continue
        up = n.normalized()
        ref = Vector((1.0, 0.0, 0.0)) if abs(up.x) < 0.85 else Vector((0.0, 1.0, 0.0))
        tx = ref.cross(up).normalized()
        ty = up.cross(tx).normalized()
        origin = v.co + up * bias

        occ = 0.0
        for rd in _HEMI_RAYS:
            world_d = tx * rd.x + ty * rd.y + up * rd.z
            hit, _hn, _idx, dist = bvh.ray_cast(origin, world_d, max_dist)
            if hit is not None:
                # Smooth distance falloff: close crevices occlude strongly, distant hits softly
                occ += (1.0 - dist / max_dist) ** 0.72
        raw_ao[v.index] = _clamp01(1.0 - occ * inv_rays * 1.18)

    # 1-pass neighbor smoothing eliminates Monte-Carlo noise while preserving tight crevices
    smooth_ao = [1.0] * n_verts
    for v in bm.verts:
        acc = raw_ao[v.index] * 2.0
        w = 2.0
        for e in v.link_edges:
            ov = e.other_vert(v)
            acc += raw_ao[ov.index]
            w += 1.0
        smooth_ao[v.index] = acc / w
    return smooth_ao


def _paint_vertex_colors(
    bm: bmesh.types.BMesh,
    color_fn: Callable[[bmesh.types.BMVert, float], tuple[float, float, float]],
    ao_values: list[float],
) -> None:
    """Assign linear RGB vertex colors (`Col` -> glTF `COLOR_0`) to all face-corner loops."""
    bm.verts.index_update()
    col_layer = bm.loops.layers.color.get("Col") or bm.loops.layers.color.new("Col")
    v_cols: list[tuple[float, float, float, float]] = []
    for v in bm.verts:
        r, g, b = color_fn(v, ao_values[v.index])
        # Convert perceptual sRGB artistic tint into linear space for Blender/glTF COLOR_0
        v_cols.append((_srgb_to_linear(r), _srgb_to_linear(g), _srgb_to_linear(b), 1.0))
    for f in bm.faces:
        for loop in f.loops:
            loop[col_layer] = v_cols[loop.vert.index]


def _make_skin_color_fn(
    *,
    dorsal_dir_bab: Vector,
    knuckle_sites_bab: list[Vector],
    fingertip_sites_bab: list[Vector],
    implant_pos_bab: Vector | None = None,
) -> Callable[[bmesh.types.BMVert, float], tuple[float, float, float]]:
    """Anatomical skin shader baked into vertex colors: sun-tanned dorsal bronze, lighter warm
    palm, rosy SSS knuckle/fingertip blush, subtle dorsal veins, dermal implant ring & deep AO."""
    dorsal_n = dorsal_dir_bab.normalized()

    def _color(v: bmesh.types.BMVert, ao: float) -> tuple[float, float, float]:
        p_bab = bl2b_v(v.co)
        n_bab = bl2b_v(v.normal)
        if n_bab.length > 1e-5:
            n_bab.normalize()

        # 1. Dorsal sun-tan vs lighter warm palmar skin (kept near neutral-bright so skin stays natural tan)
        dorsal_dot = n_bab.dot(dorsal_n)  # +1 dorsal (sun-tanned), -1 palmar (lighter)
        tan_t = _smoothstep_f(-0.35, 0.55, dorsal_dot)
        r = 1.00 - 0.10 * tan_t
        g = 0.96 - 0.11 * tan_t
        b = 0.93 - 0.13 * tan_t

        # 2. Warm rosy subsurface scattering blush on knuckles & fingertips
        knuck_blush = 0.0
        for ks in knuckle_sites_bab:
            d = (p_bab - ks).length
            if d < 0.022:
                knuck_blush = max(knuck_blush, 1.0 - d / 0.022)
        tip_blush = 0.0
        for ts in fingertip_sites_bab:
            d = (p_bab - ts).length
            if d < 0.020:
                tip_blush = max(tip_blush, 1.0 - d / 0.020)
        sss = _clamp01(knuck_blush * 0.55 + tip_blush * 0.65)
        r = r * (1.0 - 0.10 * sss) + 0.99 * (0.10 * sss)
        g = g * (1.0 - 0.15 * sss) + 0.72 * (0.15 * sss)
        b = b * (1.0 - 0.16 * sss) + 0.64 * (0.16 * sss)

        # 3. Subtle cool subdermal dorsal veins along forearm & back of hand
        if dorsal_dot > 0.10:
            vein_wave = math.sin(p_bab.x * 135.0 + math.sin(p_bab.z * 32.0) * 1.4)
            vein = _smoothstep_f(0.86, 0.99, vein_wave) * _smoothstep_f(0.10, 0.55, dorsal_dot) * 0.12
            r -= vein * 0.14
            g -= vein * 0.06
            b += vein * 0.05

        # 4. Subtle dermal shadow/redness collar right around the left-wrist Specimen Implant
        if implant_pos_bab is not None:
            d_imp = (p_bab - implant_pos_bab).length
            if d_imp < 0.048:
                ring = math.exp(-(((d_imp - 0.028) / 0.011) ** 2))
                r = r * (1.0 - 0.18 * ring) + 0.74 * (0.18 * ring)
                g = g * (1.0 - 0.24 * ring) + 0.44 * (0.24 * ring)
                b = b * (1.0 - 0.24 * ring) + 0.36 * (0.24 * ring)

        # 5. Warm subsurface-tinted Ambient Occlusion (crisp crevices without turning mahogany)
        ao_warm = 0.50 + 0.50 * (ao ** 1.05)
        r *= ao_warm ** 0.90
        g *= ao_warm ** 1.02
        b *= ao_warm ** 1.08

        return (_clamp01(r), _clamp01(g), _clamp01(b))

    return _color


class MultiMatBuilder:
    """Collects UV-mapped & vertex-colored organic sub-meshes into a smooth-shaded Blender Mesh Object."""

    def __init__(self) -> None:
        self.bm: bmesh.types.BMesh = bmesh.new()
        self.materials: list[Any] = []
        self._mat_map: dict[int, int] = {}

    def mat_index(self, mat: Any) -> int:
        key = id(mat)
        idx = self._mat_map.get(key)
        if idx is None:
            idx = len(self.materials)
            self.materials.append(mat)
            self._mat_map[key] = idx
        return idx

    def merge(
        self,
        tmp: bmesh.types.BMesh,
        mat: Any,
        *,
        smooth: bool = True,
        fallback_uv_scale: float = 6.5,
    ) -> None:
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        if tmp.loops.layers.uv.active is None:
            _apply_box_uvs(tmp, scale=fallback_uv_scale)
        src_uv = tmp.loops.layers.uv.active
        src_col = tmp.loops.layers.color.active

        dst_uv = self.bm.loops.layers.uv.verify()
        dst_col = self.bm.loops.layers.color.get("Col") or self.bm.loops.layers.color.new("Col")

        m_idx = self.mat_index(mat)
        tmp.verts.index_update()
        vmap = {v.index: self.bm.verts.new(v.co) for v in tmp.verts}
        for f in tmp.faces:
            try:
                nf = self.bm.faces.new([vmap[v.index] for v in f.verts])
                nf.material_index = m_idx
                nf.smooth = smooth
                for dl, sl in zip(nf.loops, f.loops):
                    dl[dst_uv].uv = sl[src_uv].uv
                    dl[dst_col] = sl[src_col] if src_col is not None else (1.0, 1.0, 1.0, 1.0)
            except ValueError:
                pass
        tmp.free()

    def build_object(
        self,
        bpy: Any,
        name: str,
        *,
        location: tuple[float, float, float] = (0.0, 0.0, 0.0),
        sharp_angle_deg: float = 55.0,
    ) -> Any:
        mesh = bpy.data.meshes.new(name)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        self.bm.to_mesh(mesh)
        self.bm.free()

        for mat in self.materials:
            mesh.materials.append(mat)
        mesh.update()

        obj = bpy.data.objects.new(name, mesh)
        obj.location = Vector(location)
        bpy.context.collection.objects.link(obj)
        _ = sharp_angle_deg
        return obj


# ---------------------------------------------------------------------------
# Hand 1: SurvivorHandLeft + Child CodexCrystal
# ---------------------------------------------------------------------------


def _build_left_hand_and_codex(
    bpy: Any,
    mats: dict[str, Any],
    *,
    location: tuple[float, float, float],
) -> tuple[Any, Any]:
    """Sculpted continuous left forearm + spiral linen wrap + laced rawhide bracer +
    5-digit anatomical survivalist hand + dermal-embedded Specimen Implant & CodexCrystal."""
    bm_skin_raw = bmesh.new()
    bm_nail = bmesh.new()
    bm_cloth = bmesh.new()
    bm_leather = bmesh.new()
    bm_hardware = bmesh.new()

    knuckle_sites_bab: list[Vector] = []
    fingertip_sites_bab: list[Vector] = []

    # Forearm centerline matching entities3d.ts leftArmPivot:
    # dir_bab = (+0.218, +0.122, +0.968), passing through (0, 0, 0)
    axis_bab = Vector((0.218, 0.122, 0.968)).normalized()

    def arm_pt(s: float) -> Vector:
        p = axis_bab * s
        return b2bl_v((p.x, p.y, p.z))

    def arm_rad(s: float) -> float:
        t = _clamp01((s - (-0.245)) / (0.228 - (-0.245)))
        # Muscular brachioradialis taper from elbow -> slender oval wrist
        return 0.0565 + 0.0038 * math.sin(t * math.pi * 0.72) - 0.0205 * (t ** 0.92)

    # 1. Sculpted anatomical left forearm (elbow s=-0.245 -> carpal wrist s=+0.228)
    arm_ss = [-0.245 + (0.228 - (-0.245)) * (k / 13.0) for k in range(14)]
    arm_rs = [arm_rad(s) for s in arm_ss]
    _add_swept_tube(
        bm_skin_raw,
        [arm_pt(s) for s in arm_ss],
        arm_rs,
        segments=20,
        aspect=0.86,
        up_hint=b2bl_v((0.0, 1.0, 0.0)),
        sculpt_fn=_forearm_sculpt,
        cap_start=True,
        cap_end=True,
    )

    # 2. Sculpted Left Palm (Babylon center (+0.052, +0.028, +0.236))
    _add_organic_palm(
        bm_skin_raw,
        center_b=(0.052, 0.028, 0.236),
        rot_b=(0.14, 0.22, -0.18),
        width=0.092,
        length=0.098,
        thickness=0.041,
        thumb_side_sign=+1.0,
        knuckle_arch=0.0085,
    )

    # 3. 4 Individually Articulated Left Fingers (index +X -> pinky -X, sculpted athletic grace & crisp separation)
    left_fingers_spec = [
        # (x_offset, y_base, len_scale, curl_extra, radius, splay_x)
        (+0.032, +0.004, 1.04, 0.02, 0.0106, +0.0045),  # Index
        (+0.011, +0.006, 1.12, 0.07, 0.0110, +0.0010),  # Middle
        (-0.011, +0.003, 1.02, 0.13, 0.0102, -0.0020),  # Ring
        (-0.032, -0.003, 0.86, 0.19, 0.0090, -0.0055),  # Pinky
    ]
    left_bases: list[tuple[float, float, float]] = []
    left_pips: list[tuple[float, float, float]] = []
    for fx, fy, lscale, curl, frad, splay in left_fingers_spec:
        j0 = (0.055 + fx, 0.030 + fy, 0.268)
        j1 = (0.060 + fx + splay * 0.55, 0.026 + fy - 0.005 * curl, 0.268 + 0.036 * lscale)
        j2 = (0.060 + fx + splay * 0.88, 0.007 + fy - 0.012 * curl, 0.268 + 0.052 * lscale - 0.010 * curl)
        j3 = (0.057 + fx + splay * 1.00, -0.012 + fy - 0.010 * curl, 0.268 + 0.043 * lscale - 0.016 * curl)
        left_bases.append(j0)
        left_pips.append(j1)
        _add_sculpted_finger_and_nail(
            bm_skin_raw,
            bm_nail,
            [j0, j1, j2, j3],
            frad,
            dorsal_hint_bab=(0.0, 0.58, 0.82),
            knuckle_sites_bab=knuckle_sites_bab,
            fingertip_sites_bab=fingertip_sites_bab,
        )

    # Interdigital webbing + dorsal extensor tendons across back of left hand
    _add_interdigital_webbing(bm_skin_raw, left_bases, left_pips, web_radius=0.0080)
    _add_dorsal_tendon_cords(bm_skin_raw, (0.044, 0.024, 0.198), left_bases, Vector((0.0, 0.014, 0.003)))

    # Opposable Left Thumb + muscular purlicue thumb-index web
    left_thumb_pts = [
        (0.075, 0.021, 0.216),
        (0.097, 0.024, 0.250),
        (0.102, 0.017, 0.279),
        (0.094, 0.010, 0.300),
    ]
    _add_sculpted_finger_and_nail(
        bm_skin_raw,
        bm_nail,
        left_thumb_pts,
        0.0126,
        dorsal_hint_bab=(0.65, 0.65, 0.35),
        knuckle_sites_bab=knuckle_sites_bab,
        fingertip_sites_bab=fingertip_sites_bab,
        is_thumb=True,
    )
    _add_thumb_purlicue_web(bm_skin_raw, left_thumb_pts, left_bases[0], left_pips[0], (0.052, 0.028, 0.236))

    # Subtle raised dermal collar around the inner-top left wrist Specimen Implant socket
    codex_pos_bab = Vector((0.047, 0.048, 0.152))
    codex_pos_bl = b2bl_v((codex_pos_bab.x, codex_pos_bab.y, codex_pos_bab.z))
    t_arm_bl = b2bl_v((axis_bab.x, axis_bab.y, axis_bab.z)).normalized()
    n_wrist_bl = b2bl_v((0.40, 0.91, -0.10))
    n_wrist_bl = (n_wrist_bl - t_arm_bl * n_wrist_bl.dot(t_arm_bl)).normalized()
    w_side_bl = t_arm_bl.cross(n_wrist_bl).normalized()
    codex_rot = Matrix((w_side_bl, t_arm_bl, n_wrist_bl)).transposed().to_4x4()
    codex_xform = Matrix.Translation(codex_pos_bl) @ codex_rot

    # Sculpted dermal flange ridge fused into skin around implant
    _add_ellipsoid(bm_skin_raw, codex_pos_bl - n_wrist_bl * 0.004, (0.028, 0.049, 0.009), rot_mat=codex_rot, subdivisions=2)

    # Fuse entire left forearm + palm + tendons + webbing + 5 fingers into ONE continuous organic sculpt!
    bm_skin = _voxel_remesh_and_decimate_skin(
        bpy,
        bm_skin_raw,
        name="SurvivorHandLeftSkin",
        voxel_size=0.0017,
        smooth_iterations=6,
        target_tris=3300,
    )

    # 3b. Rugged fingerless rawhide palm-wrap strap across left hand (leaves wrist implant & knuckles bare!)
    _add_organic_palm(
        bm_leather,
        center_b=(0.052, 0.028, 0.232),
        rot_b=(0.14, 0.22, -0.18),
        width=0.097,
        length=0.054,
        thickness=0.0465,
        thumb_side_sign=+1.0,
        knuckle_arch=0.0085,
    )
    # 2 aged-brass reinforcement rivets on back of left leather hand-wrap
    for rx, rz in ((0.068, 0.234), (0.036, 0.230)):
        _add_ellipsoid(bm_hardware, b2bl_v((rx, 0.053, rz)), (0.0036, 0.0036, 0.0024), subdivisions=1)

    # 4. Crafted 3D Helical Spiral Linen Wraps (s=-0.032..+0.092) + Stitched Rawhide Forearm Cuff (s=-0.135..-0.022)
    _build_spiral_linen_wrap(
        bm_cloth,
        arm_pt,
        arm_rad,
        s_start=-0.032,
        s_end=0.092,
        turns=3.3,
        strip_width=0.037,
        thickness=0.0038,
        aspect=0.87,
        up_hint_bl=b2bl_v((0.0, 1.0, 0.0)),
        seed=0.4,
    )
    _build_rawhide_bracer(
        bm_leather,
        bm_hardware,
        arm_pt,
        arm_rad,
        s_start=-0.140,
        s_end=-0.026,
        aspect=0.88,
        up_hint_bl=b2bl_v((0.0, 1.0, 0.0)),
        buckle_angle=1.15,
        lace_angle=-1.75,
    )

    # 5. Dermal-Embedded Multi-Tier Machined Gunmetal Specimen Implant Bezel on Inner-Top Left Wrist
    bm_bezel = bmesh.new()

    def _add_diamond_ring(
        bm: bmesh.types.BMesh,
        rx_bot: float,
        ry_bot: float,
        rx_top: float,
        ry_top: float,
        z_bot: float,
        z_top: float,
        *,
        inner_rx: float | None = None,
        inner_ry: float | None = None,
    ) -> None:
        profile = [
            (0.0, 1.0),
            (0.46, 0.56),
            (1.0, 0.0),
            (0.46, -0.56),
            (0.0, -1.0),
            (-0.46, -0.56),
            (-1.0, 0.0),
            (-0.46, 0.56),
        ]
        tmp = bmesh.new()
        n = len(profile)
        ob = [tmp.verts.new(Vector((px * rx_bot, py * ry_bot, z_bot))) for px, py in profile]
        ot = [tmp.verts.new(Vector((px * rx_top, py * ry_top, z_top))) for px, py in profile]
        for i in range(n):
            ni = (i + 1) % n
            tmp.faces.new((ob[i], ob[ni], ot[ni], ot[i]))
        if inner_rx is not None and inner_ry is not None:
            it = [tmp.verts.new(Vector((px * inner_rx, py * inner_ry, z_top - 0.0014))) for px, py in profile]
            ib = [tmp.verts.new(Vector((px * inner_rx * 0.88, py * inner_ry * 0.88, z_bot + 0.002))) for px, py in profile]
            for i in range(n):
                ni = (i + 1) % n
                tmp.faces.new((ot[i], ot[ni], it[ni], it[i]))
                tmp.faces.new((it[i], it[ni], ib[ni], ib[i]))
            tmp.faces.new(list(reversed(ib)))
            tmp.faces.new(list(reversed(ob)))
        else:
            tmp.faces.new(ot)
            tmp.faces.new(list(reversed(ob)))
        bmesh.ops.transform(tmp, matrix=codex_xform, verts=tmp.verts)
        _merge_tmp(bm, tmp)

    # Outer recessed armor flange + upper chamfered bezel collar
    _add_diamond_ring(
        bm_bezel,
        rx_bot=0.0275,
        ry_bot=0.049,
        rx_top=0.0235,
        ry_top=0.043,
        z_bot=-0.0075,
        z_top=0.0032,
        inner_rx=0.0175,
        inner_ry=0.033,
    )
    _add_diamond_ring(
        bm_bezel,
        rx_bot=0.0225,
        ry_bot=0.041,
        rx_top=0.0205,
        ry_top=0.038,
        z_bot=0.0025,
        z_top=0.0052,
        inner_rx=0.0168,
        inner_ry=0.0315,
    )
    # 4 recessed corner titanium micro-bolts & top/bottom clamp tabs
    for sx, sy in ((0.0125, 0.0235), (-0.0125, 0.0235), (0.0125, -0.0235), (-0.0125, -0.0235)):
        stud = bmesh.new()
        bmesh.ops.create_icosphere(stud, subdivisions=1, radius=0.0024)
        bmesh.ops.transform(
            stud,
            matrix=codex_xform @ Matrix.Translation(Vector((sx, sy, 0.0050))) @ Matrix.Diagonal((1.0, 1.0, 0.55, 1.0)),
            verts=stud.verts,
        )
        _merge_tmp(bm_bezel, stud)

    # UV mapping
    _apply_aligned_cylindrical_uvs(bm_skin, arm_pt(-0.245), arm_pt(0.305), scale_u=2.0, scale_v=2.2)
    _apply_aligned_cylindrical_uvs(bm_leather, arm_pt(-0.145), arm_pt(-0.020), scale_u=1.6, scale_v=1.1)
    _apply_box_uvs(bm_hardware, scale=18.0)
    _apply_box_uvs(bm_bezel, scale=16.0)

    # Real BVH Raycast Ambient Occlusion + Anatomical Vertex Colors across ALL occluders!
    bvh = _build_combined_bvh([bm_skin, bm_cloth, bm_leather, bm_hardware, bm_bezel])
    _paint_vertex_colors(
        bm_skin,
        _make_skin_color_fn(
            dorsal_dir_bab=Vector((0.05, 0.96, -0.15)),
            knuckle_sites_bab=knuckle_sites_bab,
            fingertip_sites_bab=fingertip_sites_bab,
            implant_pos_bab=codex_pos_bab,
        ),
        _compute_bvh_ao(bm_skin, bvh, max_dist=0.055),
    )
    _paint_vertex_colors(
        bm_nail,
        lambda _v, ao: (0.65 + 0.35 * ao, 0.62 + 0.38 * ao, 0.60 + 0.40 * ao),
        _compute_bvh_ao(bm_nail, bvh, max_dist=0.028),
    )
    _paint_vertex_colors(
        bm_cloth,
        lambda _v, ao: (0.48 + 0.52 * ao, 0.46 + 0.54 * ao, 0.42 + 0.58 * ao),
        _compute_bvh_ao(bm_cloth, bvh, max_dist=0.040),
    )
    _paint_vertex_colors(
        bm_leather,
        lambda _v, ao: (0.45 + 0.55 * ao, 0.40 + 0.60 * ao, 0.36 + 0.64 * ao),
        _compute_bvh_ao(bm_leather, bvh, max_dist=0.042),
    )
    # Aged warm brass buckles & eyelets (tinted via vertex colors on shared hardware metal material)
    _paint_vertex_colors(
        bm_hardware,
        lambda _v, ao: ((0.52 + 0.48 * ao) * 0.86, (0.48 + 0.52 * ao) * 0.67, (0.42 + 0.58 * ao) * 0.34),
        _compute_bvh_ao(bm_hardware, bvh, max_dist=0.030),
    )
    # Machined dark titanium-gunmetal Specimen Implant bezel
    _paint_vertex_colors(
        bm_bezel,
        lambda _v, ao: ((0.55 + 0.45 * ao) * 0.32, (0.55 + 0.45 * ao) * 0.38, (0.58 + 0.42 * ao) * 0.45),
        _compute_bvh_ao(bm_bezel, bvh, max_dist=0.030),
    )

    builder = MultiMatBuilder()
    builder.merge(bm_skin, mats["skin"], smooth=True)
    builder.merge(bm_nail, mats["nail"], smooth=True)
    builder.merge(bm_cloth, mats["cloth"], smooth=True)
    builder.merge(bm_leather, mats["leather"], smooth=True)
    builder.merge(bm_hardware, mats["hardware"], smooth=True)
    builder.merge(bm_bezel, mats["hardware"], smooth=True)
    left_obj = builder.build_object(bpy, "SurvivorHandLeft", location=location, sharp_angle_deg=56.0)

    # 6. Separate Child Mesh `CodexCrystal` (faceted glowing cyan Specimen Implant diamond)
    bm_cry = bmesh.new()
    ring_base = [
        bm_cry.verts.new(Vector((0.0, 0.0315, -0.0005))),
        bm_cry.verts.new(Vector((0.0086, 0.0172, -0.0005))),
        bm_cry.verts.new(Vector((0.0165, 0.0, -0.0005))),
        bm_cry.verts.new(Vector((0.0086, -0.0172, -0.0005))),
        bm_cry.verts.new(Vector((0.0, -0.0315, -0.0005))),
        bm_cry.verts.new(Vector((-0.0086, -0.0172, -0.0005))),
        bm_cry.verts.new(Vector((-0.0165, 0.0, -0.0005))),
        bm_cry.verts.new(Vector((-0.0086, 0.0172, -0.0005))),
    ]
    ring_mid = [
        bm_cry.verts.new(Vector((0.0, 0.0255, 0.0062))),
        bm_cry.verts.new(Vector((0.0070, 0.0138, 0.0062))),
        bm_cry.verts.new(Vector((0.0134, 0.0, 0.0062))),
        bm_cry.verts.new(Vector((0.0070, -0.0138, 0.0062))),
        bm_cry.verts.new(Vector((0.0, -0.0255, 0.0062))),
        bm_cry.verts.new(Vector((-0.0070, -0.0138, 0.0062))),
        bm_cry.verts.new(Vector((-0.0134, 0.0, 0.0062))),
        bm_cry.verts.new(Vector((-0.0070, 0.0138, 0.0062))),
    ]
    v_apex = bm_cry.verts.new(Vector((0.0, 0.0, 0.0108)))
    v_bot = bm_cry.verts.new(Vector((0.0, 0.0, -0.0020)))
    n_c = len(ring_base)
    for i in range(n_c):
        ni = (i + 1) % n_c
        bm_cry.faces.new((ring_base[i], ring_base[ni], ring_mid[ni], ring_mid[i]))
        bm_cry.faces.new((ring_mid[i], ring_mid[ni], v_apex))
        bm_cry.faces.new((ring_base[ni], ring_base[i], v_bot))

    uv_l = bm_cry.loops.layers.uv.verify()
    for f in bm_cry.faces:
        for loop in f.loops:
            u = 0.5 + loop.vert.co.x / 0.032
            v = 0.5 + loop.vert.co.y / 0.060
            loop[uv_l].uv = (u, v)
    bmesh.ops.recalc_face_normals(bm_cry, faces=bm_cry.faces)

    cry_builder = MultiMatBuilder()
    cry_builder.merge(bm_cry, mats["crystal"], smooth=False)
    codex_obj = cry_builder.build_object(bpy, "CodexCrystal", location=(0.0, 0.0, 0.0), sharp_angle_deg=25.0)
    codex_obj.parent = left_obj
    codex_obj.matrix_basis = codex_xform
    return left_obj, codex_obj


# ---------------------------------------------------------------------------
# Hand 2 & 3: SurvivorHandRightGrip & SurvivorHandRightBow
# ---------------------------------------------------------------------------


def _make_right_arm_helpers() -> tuple[Callable[[float], Vector], Callable[[float], float]]:
    # Matches entities3d.ts rightArmVisuals: center (+0.06, -0.08, -0.14), axis (-0.218, +0.183, +0.958)
    center_bab = Vector((0.060, -0.080, -0.140))
    axis_bab = Vector((-0.218, 0.183, 0.958)).normalized()

    def r_pt(s: float) -> Vector:
        p = center_bab + axis_bab * s
        return b2bl_v((p.x, p.y, p.z))

    def r_rad(s: float) -> float:
        t = _clamp01((s - (-0.195)) / (0.196 - (-0.195)))
        return 0.0568 + 0.0038 * math.sin(t * math.pi * 0.72) - 0.0200 * (t ** 0.92)

    return r_pt, r_rad


def _build_right_forearm_skin_and_gear(
    bm_skin_raw: bmesh.types.BMesh,
    bm_cloth: bmesh.types.BMesh,
    bm_leather: bmesh.types.BMesh,
    bm_hardware: bmesh.types.BMesh,
) -> tuple[Vector, Vector]:
    r_pt, r_rad = _make_right_arm_helpers()

    arm_ss = [-0.195 + (0.196 - (-0.195)) * (k / 13.0) for k in range(14)]
    arm_rs = [r_rad(s) for s in arm_ss]
    _add_swept_tube(
        bm_skin_raw,
        [r_pt(s) for s in arm_ss],
        arm_rs,
        segments=20,
        aspect=0.87,
        up_hint=b2bl_v((0.0, 1.0, 0.0)),
        sculpt_fn=_forearm_sculpt,
        cap_start=True,
        cap_end=True,
    )

    # Crafted laced rawhide forearm bracer with brass buckles on visible dorsal-outer face
    _build_rawhide_bracer(
        bm_leather,
        bm_hardware,
        r_pt,
        r_rad,
        s_start=-0.022,
        s_end=0.092,
        aspect=0.88,
        up_hint_bl=b2bl_v((0.0, 1.0, 0.0)),
        buckle_angle=1.85,
        lace_angle=-1.15,
    )

    # Snug 3D helical olive-tan linen under-wrap peeking out at wrist edge (s=+0.086..+0.152)
    _build_spiral_linen_wrap(
        bm_cloth,
        r_pt,
        r_rad,
        s_start=0.086,
        s_end=0.152,
        turns=2.2,
        strip_width=0.032,
        thickness=0.0036,
        aspect=0.88,
        up_hint_bl=b2bl_v((0.0, 1.0, 0.0)),
        seed=1.7,
    )

    return r_pt(-0.225), r_pt(0.240)


def _finalize_right_hand(
    bpy: Any,
    name: str,
    mats: dict[str, Any],
    bm_skin_raw: bmesh.types.BMesh,
    bm_nail: bmesh.types.BMesh,
    bm_cloth: bmesh.types.BMesh,
    bm_leather: bmesh.types.BMesh,
    bm_hardware: bmesh.types.BMesh,
    p0_uv: Vector,
    p1_uv: Vector,
    knuckle_sites_bab: list[Vector],
    fingertip_sites_bab: list[Vector],
    dorsal_dir_bab: Vector,
    location: tuple[float, float, float],
    target_tris: int = 3000,
) -> Any:
    bm_skin = _voxel_remesh_and_decimate_skin(
        bpy,
        bm_skin_raw,
        name=f"{name}Skin",
        voxel_size=0.0017,
        smooth_iterations=6,
        target_tris=target_tris,
    )

    _apply_aligned_cylindrical_uvs(bm_skin, p0_uv, p1_uv, scale_u=2.0, scale_v=2.2)
    _apply_aligned_cylindrical_uvs(bm_leather, p0_uv, p1_uv, scale_u=1.6, scale_v=2.6)
    _apply_box_uvs(bm_hardware, scale=18.0)

    bvh = _build_combined_bvh([bm_skin, bm_cloth, bm_leather, bm_hardware])
    _paint_vertex_colors(
        bm_skin,
        _make_skin_color_fn(
            dorsal_dir_bab=dorsal_dir_bab,
            knuckle_sites_bab=knuckle_sites_bab,
            fingertip_sites_bab=fingertip_sites_bab,
        ),
        _compute_bvh_ao(bm_skin, bvh, max_dist=0.052),
    )
    _paint_vertex_colors(
        bm_nail,
        lambda _v, ao: (0.65 + 0.35 * ao, 0.62 + 0.38 * ao, 0.60 + 0.40 * ao),
        _compute_bvh_ao(bm_nail, bvh, max_dist=0.028),
    )
    _paint_vertex_colors(
        bm_cloth,
        lambda _v, ao: (0.48 + 0.52 * ao, 0.46 + 0.54 * ao, 0.42 + 0.58 * ao),
        _compute_bvh_ao(bm_cloth, bvh, max_dist=0.040),
    )
    _paint_vertex_colors(
        bm_leather,
        lambda _v, ao: (0.45 + 0.55 * ao, 0.40 + 0.60 * ao, 0.36 + 0.64 * ao),
        _compute_bvh_ao(bm_leather, bvh, max_dist=0.042),
    )
    _paint_vertex_colors(
        bm_hardware,
        lambda _v, ao: ((0.52 + 0.48 * ao) * 0.86, (0.48 + 0.52 * ao) * 0.67, (0.42 + 0.58 * ao) * 0.34),
        _compute_bvh_ao(bm_hardware, bvh, max_dist=0.030),
    )

    builder = MultiMatBuilder()
    builder.merge(bm_skin, mats["skin"], smooth=True)
    builder.merge(bm_nail, mats["nail"], smooth=True)
    builder.merge(bm_cloth, mats["cloth"], smooth=True)
    builder.merge(bm_leather, mats["leather"], smooth=True)
    builder.merge(bm_hardware, mats["hardware"], smooth=True)
    return builder.build_object(bpy, name, location=location, sharp_angle_deg=56.0)


def _build_right_hand_grip(
    bpy: Any,
    mats: dict[str, Any],
    *,
    location: tuple[float, float, float],
) -> Any:
    """Right forearm + buckled laced bracer + sculpted 5-finger curled grip around tool handle axis."""
    bm_skin_raw = bmesh.new()
    bm_nail = bmesh.new()
    bm_cloth = bmesh.new()
    bm_leather = bmesh.new()
    bm_hardware = bmesh.new()
    knuckle_sites_bab: list[Vector] = []
    fingertip_sites_bab: list[Vector] = []

    p0_uv, p1_uv = _build_right_forearm_skin_and_gear(bm_skin_raw, bm_cloth, bm_leather, bm_hardware)

    # Sculpted Right Palm on outer (+X_bab) side of tool handle cavity (x_B ≈ -0.002, z_B ≈ +0.056)
    _add_organic_palm(
        bm_skin_raw,
        center_b=(0.023, -0.008, 0.045),
        rot_b=(0.06, -0.18, -1.42),
        width=0.085,
        length=0.091,
        thickness=0.039,
        thumb_side_sign=+1.0,
        knuckle_arch=0.0085,
    )

    grip_fingers = [
        # (y_center, rad, z_fwd_boost, wrap_tightness)
        (+0.0215, 0.0124, +0.003, 1.00),  # Index (top)
        (+0.0060, 0.0128, +0.005, 1.02),  # Middle
        (-0.0095, 0.0120, +0.002, 0.98),  # Ring
        (-0.0245, 0.0108, -0.002, 0.94),  # Pinky (bottom)
    ]
    g_bases: list[tuple[float, float, float]] = []
    g_pips: list[tuple[float, float, float]] = []
    for fy, frad, zb, wt in grip_fingers:
        j0 = (0.023, fy, 0.062 + zb * 0.4)
        j1 = (0.006, fy + 0.0005, 0.086 + zb * 0.7)
        j2 = (-0.023 * wt, fy - 0.0005, 0.075 + zb * 0.4)
        j3 = (-0.021 * wt, fy - 0.0015, 0.049 + zb * 0.2)
        g_bases.append(j0)
        g_pips.append(j1)
        _add_sculpted_finger_and_nail(
            bm_skin_raw,
            bm_nail,
            [j0, j1, j2, j3],
            frad,
            dorsal_hint_bab=(-0.45, 0.15, 0.88),
            knuckle_sites_bab=knuckle_sites_bab,
            fingertip_sites_bab=fingertip_sites_bab,
        )

    _add_interdigital_webbing(bm_skin_raw, g_bases, g_pips, web_radius=0.0082)
    _add_dorsal_tendon_cords(bm_skin_raw, (0.032, -0.018, 0.018), g_bases, Vector((0.012, 0.003, 0.004)))

    # Opposable Right Thumb locking firmly over top of handle + index knuckle
    right_thumb_pts = [
        (0.010, 0.016, 0.028),
        (-0.010, 0.031, 0.048),
        (-0.020, 0.033, 0.068),
        (-0.005, 0.030, 0.083),
    ]
    _add_sculpted_finger_and_nail(
        bm_skin_raw,
        bm_nail,
        right_thumb_pts,
        0.0128,
        dorsal_hint_bab=(-0.25, 0.94, 0.25),
        knuckle_sites_bab=knuckle_sites_bab,
        fingertip_sites_bab=fingertip_sites_bab,
        is_thumb=True,
    )
    _add_thumb_purlicue_web(bm_skin_raw, right_thumb_pts, g_bases[0], g_pips[0], (0.023, -0.008, 0.045))

    # Rugged fingerless stitched rawhide palm-wrap + brass dorsal studs (matches left hand wrap!)
    _add_organic_palm(
        bm_leather,
        center_b=(0.023, -0.008, 0.041),
        rot_b=(0.06, -0.18, -1.42),
        width=0.090,
        length=0.052,
        thickness=0.0445,
        thumb_side_sign=+1.0,
        knuckle_arch=0.0085,
    )
    for ry, rz in ((0.012, 0.044), (-0.020, 0.040)):
        _add_ellipsoid(bm_hardware, b2bl_v((0.048, ry, rz)), (0.0026, 0.0036, 0.0036), subdivisions=1)

    return _finalize_right_hand(
        bpy,
        "SurvivorHandRightGrip",
        mats,
        bm_skin_raw,
        bm_nail,
        bm_cloth,
        bm_leather,
        bm_hardware,
        p0_uv,
        p1_uv,
        knuckle_sites_bab,
        fingertip_sites_bab,
        dorsal_dir_bab=Vector((0.72, 0.45, 0.52)),
        location=location,
        target_tris=3200,
    )


def _build_right_hand_bow(
    bpy: Any,
    mats: dict[str, Any],
    *,
    location: tuple[float, float, float],
) -> Any:
    """Right forearm + buckled bracer + 2H Tranq Bow Mediterranean string-hook draw pose."""
    bm_skin_raw = bmesh.new()
    bm_nail = bmesh.new()
    bm_cloth = bmesh.new()
    bm_leather = bmesh.new()
    bm_hardware = bmesh.new()
    knuckle_sites_bab: list[Vector] = []
    fingertip_sites_bab: list[Vector] = []

    p0_uv, p1_uv = _build_right_forearm_skin_and_gear(bm_skin_raw, bm_cloth, bm_leather, bm_hardware)

    # Vertical streamlined archery draw palm
    _add_organic_palm(
        bm_skin_raw,
        center_b=(0.012, -0.008, 0.044),
        rot_b=(0.04, -0.26, -1.52),
        width=0.085,
        length=0.089,
        thickness=0.037,
        thumb_side_sign=+1.0,
        knuckle_arch=0.0065,
    )

    bow_fingers = [
        (+0.021, 0.0106, -0.022, 0.094, 0.088),  # Index (above nock)
        (-0.004, 0.0110, -0.024, 0.097, 0.090),  # Middle (below nock)
        (-0.024, 0.0102, -0.022, 0.093, 0.086),  # Ring (below nock)
        (-0.041, 0.0090, -0.016, 0.082, 0.070),  # Pinky (tucked)
    ]
    b_bases: list[tuple[float, float, float]] = []
    b_pips: list[tuple[float, float, float]] = []
    for fy, frad, hook_x, z_pip, z_tip in bow_fingers:
        j0 = (0.010, fy, 0.068)
        j1 = (0.000, fy, z_pip)
        j2 = (hook_x * 0.72, fy - 0.001, z_tip + 0.004)
        j3 = (hook_x, fy - 0.002, z_tip - 0.010)
        b_bases.append(j0)
        b_pips.append(j1)
        _add_sculpted_finger_and_nail(
            bm_skin_raw,
            bm_nail,
            [j0, j1, j2, j3],
            frad,
            dorsal_hint_bab=(0.65, 0.15, 0.74),
            knuckle_sites_bab=knuckle_sites_bab,
            fingertip_sites_bab=fingertip_sites_bab,
        )

    _add_interdigital_webbing(bm_skin_raw, b_bases, b_pips, web_radius=0.0076)
    _add_dorsal_tendon_cords(bm_skin_raw, (0.024, -0.016, 0.018), b_bases, Vector((0.013, 0.002, 0.004)))

    bow_thumb_pts = [
        (0.004, 0.016, 0.030),
        (-0.008, 0.028, 0.052),
        (-0.016, 0.030, 0.072),
        (-0.018, 0.026, 0.086),
    ]
    _add_sculpted_finger_and_nail(
        bm_skin_raw,
        bm_nail,
        bow_thumb_pts,
        0.0120,
        dorsal_hint_bab=(0.20, 0.92, 0.30),
        knuckle_sites_bab=knuckle_sites_bab,
        fingertip_sites_bab=fingertip_sites_bab,
        is_thumb=True,
    )
    _add_thumb_purlicue_web(bm_skin_raw, bow_thumb_pts, b_bases[0], b_pips[0], (0.012, -0.008, 0.044))

    # Matching fingerless rawhide palm-wrap + brass studs on archery draw hand
    _add_organic_palm(
        bm_leather,
        center_b=(0.012, -0.008, 0.040),
        rot_b=(0.04, -0.26, -1.52),
        width=0.090,
        length=0.050,
        thickness=0.0425,
        thumb_side_sign=+1.0,
        knuckle_arch=0.0065,
    )
    for ry, rz in ((0.010, 0.042), (-0.022, 0.038)):
        _add_ellipsoid(bm_hardware, b2bl_v((0.037, ry, rz)), (0.0026, 0.0036, 0.0036), subdivisions=1)

    return _finalize_right_hand(
        bpy,
        "SurvivorHandRightBow",
        mats,
        bm_skin_raw,
        bm_nail,
        bm_cloth,
        bm_leather,
        bm_hardware,
        p0_uv,
        p1_uv,
        knuckle_sites_bab,
        fingertip_sites_bab,
        dorsal_dir_bab=Vector((0.76, 0.35, 0.54)),
        location=location,
        target_tris=3200,
    )


# ---------------------------------------------------------------------------
# Public Entrypoint (blender_runner.py)
# ---------------------------------------------------------------------------


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    _ = params

    skin_alb, skin_rough, skin_bump = gen_survivor_skin_maps(size=512, seed=701)
    mat_skin = _make_pbr_material(
        bpy,
        "SurvivorSkinMat",
        skin_alb,
        roughness_map=skin_rough,
        bump_map=skin_bump,
        bump_strength=0.46,
        normal_slope=2.9,
        metallic=0.0,
        use_vertex_color=True,
        jpeg_quality=86,
    )

    nail_alb, nail_rough, nail_bump = gen_fingernail_maps(size=256, seed=719)
    mat_nail = _make_pbr_material(
        bpy,
        "SurvivorNailMat",
        nail_alb,
        roughness_map=nail_rough,
        bump_map=nail_bump,
        bump_strength=0.24,
        normal_slope=2.0,
        metallic=0.0,
        use_vertex_color=True,
        jpeg_quality=84,
    )

    cloth_alb, cloth_rough, cloth_bump = gen_linen_wrap_maps(size=512, seed=733)
    mat_cloth = _make_pbr_material(
        bpy,
        "SurvivorClothWrapMat",
        cloth_alb,
        roughness_map=cloth_rough,
        bump_map=cloth_bump,
        bump_strength=0.58,
        normal_slope=3.2,
        metallic=0.0,
        use_vertex_color=True,
        jpeg_quality=84,
    )

    leather_alb, leather_rough, leather_bump = gen_rawhide_bracer_maps(size=512, seed=751)
    mat_leather = _make_pbr_material(
        bpy,
        "SurvivorLeatherBracerMat",
        leather_alb,
        roughness_map=leather_rough,
        bump_map=leather_bump,
        bump_strength=0.56,
        normal_slope=3.2,
        metallic=0.04,
        use_vertex_color=True,
        jpeg_quality=84,
    )

    hw_alb, hw_rough, hw_met, hw_bump = gen_hardware_metal_maps(size=256, seed=769)
    mat_hardware = _make_pbr_material(
        bpy,
        "SurvivorHardwareMat",
        hw_alb,
        roughness_map=hw_rough,
        bump_map=hw_bump,
        bump_strength=0.44,
        normal_slope=2.8,
        metallic=hw_met,
        use_vertex_color=True,
        jpeg_quality=85,
    )

    cry_alb, cry_em, cry_bump = gen_codex_crystal_maps(size=256, seed=787)
    mat_crystal = _make_pbr_material(
        bpy,
        "CodexCrystalMat",
        cry_alb,
        bump_map=cry_bump,
        bump_strength=0.24,
        normal_slope=2.2,
        metallic=0.10,
        roughness=0.14,
        emission_rgb=cry_em,
        emission_strength=3.6,
        use_vertex_color=False,
        jpeg_quality=86,
    )

    mats = {
        "skin": mat_skin,
        "nail": mat_nail,
        "cloth": mat_cloth,
        "leather": mat_leather,
        "hardware": mat_hardware,
        "crystal": mat_crystal,
    }

    # Lay the 3 sculpted hand assemblies side-by-side along Blender X while keeping combined
    # max extent == 0.65m (scale_factor == 1.000) and each hand's local origin 1:1.
    _build_left_hand_and_codex(bpy, mats, location=(+0.19, 0.0, 0.0))
    _build_right_hand_grip(bpy, mats, location=(0.0, 0.0, 0.0))
    _build_right_hand_bow(bpy, mats, location=(-0.19, 0.0, 0.0))
