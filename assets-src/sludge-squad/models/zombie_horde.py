"""High-fidelity organic sculpted Blender generator for Sludge Squad zombie horde.

Produces 4 articulated, smooth-shaded horror-infected archetypes with clean
anatomical joint pivots for Babylon.js runtime animation and lifted twilight-readable
UV-PBR materials:
  - "zombie-roamer"   (~1.76 m): Hunched weathered mustard-olive plaid & washed bloody denim
                                 civilian infected with exposed bloody ribs, gaunt sculpted
                                 skull/jaw, glossy obsidian shoulder sludge crust, glowing
                                 arterial crimson collar veins, and molten amber eyes.
  - "zombie-sprinter" (~1.68 m): Lean feral blood-drenched runner in ripped charcoal-slate
                                 hoodie rags with predatory hunch, wet obsidian sludge spine
                                 ridge, glowing crimson collar veins, elongated bloody claws,
                                 and blazing molten amber-orange eyes.
  - "zombie-nuker"    (~1.88 m): Hunched mutated bio-bomber with ruptured ribcage, glowing
                                 crimson neck veins, and an oversized tendril-caged glowing
                                 crimson/pink-white bio-orb (`NukerSac` node) towering over
                                 its shoulders and bursting out of its chest.
  - "zombie-spitter"  (~1.74 m): Unmistakable Skunk-inspired infected in a torn mud-stained
                                 hazard-yellow hazmat suit (`#C2A754`), twin dark-charcoal
                                 pressurized back canisters + hose, obsidian sludge crust,
                                 and a swollen veined glowing red-orange acid throat/chest
                                 sac (`SpitterSac` node).

Coordinate conventions (Blender author space):
  - Faces -Y (front), +X right (ArmR/LegR/EyeR), -X left (ArmL/LegL/EyeL), +Z up.
  - Boot soles sit flat at z = 0.0.
"""

from __future__ import annotations

import math
import os
import sys
from typing import Any, Callable

import bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector

_MODELS_DIR = os.path.dirname(os.path.abspath(__file__))
if _MODELS_DIR not in sys.path:
    sys.path.insert(0, _MODELS_DIR)

import _pbr_textures as pbr

# ---------------------------------------------------------------------------
# Color & Material Helpers
# ---------------------------------------------------------------------------


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_srgb(hex_str: str) -> tuple[float, float, float]:
    h = hex_str.lstrip("#")
    return (
        int(h[0:2], 16) / 255.0,
        int(h[2:4], 16) / 255.0,
        int(h[4:6], 16) / 255.0,
    )


def hex_color(hex_str: str) -> tuple[float, float, float]:
    r, g, b = hex_srgb(hex_str)
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b))


def make_material(
    bpy: Any,
    name: str,
    hex_str: str,
    *,
    roughness: float = 0.6,
    metallic: float = 0.0,
    emission_hex: str | None = None,
    emission_strength: float = 0.0,
) -> Any:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        r, g, b = hex_color(hex_str)
        bsdf.inputs["Base Color"].default_value = (r, g, b, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if emission_hex is not None and "Emission Color" in bsdf.inputs:
            er, eg, eb = hex_color(emission_hex)
            bsdf.inputs["Emission Color"].default_value = (er, eg, eb, 1.0)
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


# ---------------------------------------------------------------------------
# Local Procedural NumPy Texture Helpers (kept strictly inside zombie_horde.py)
# ---------------------------------------------------------------------------


def _smoothstep_np(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / max(1e-6, edge1 - edge0), 0.0, 1.0)
    return (t * t * (3.0 - 2.0 * t)).astype(np.float32)


def _lift_albedo(rgb: np.ndarray, gain: float = 1.35, lift: float = 0.035) -> np.ndarray:
    """Lift diffuse albedo (~35%) so zombie skin & workwear stay crisp in twilight combat."""
    arr = np.asarray(rgb, dtype=np.float32)
    return np.clip(arr * float(gain) + float(lift), 0.0, 1.0).astype(np.float32)


def _tint_rgb(rgb: np.ndarray, mult: tuple[float, float, float]) -> np.ndarray:
    m = np.array(mult, dtype=np.float32)[None, None, :]
    return np.clip(rgb * m, 0.0, 1.0).astype(np.float32)


def _overlay_blood_or_slime(
    albedo: np.ndarray,
    seed: int,
    color: tuple[float, float, float],
    amount: float,
) -> np.ndarray:
    n = pbr.gen_fbm(albedo.shape[0], seed, octaves=4, base_freq=6)
    thresh = max(0.24, 0.88 - amount * 0.55)
    t = np.clip((n - thresh) / 0.16, 0.0, 1.0)
    mask = (t * t * (3.0 - 2.0 * t))[..., None]
    ov = np.array(color, dtype=np.float32)[None, None, :]
    return np.clip(albedo * (1.0 - mask * 0.88) + ov * (mask * 0.88), 0.0, 1.0).astype(np.float32)


def _gen_wet_obsidian_sludge_maps(
    size: int = 256,
    seed: int = 61,
    vein_color: tuple[float, float, float] = (0.86, 0.10, 0.14),
) -> tuple[np.ndarray, np.ndarray]:
    """Organic glossy obsidian-black tar (#10161C-#241C22) with domain-warped crimson veins."""
    n_flow = pbr.gen_fbm(size, seed, octaves=4, base_freq=4)
    n_warp_x = pbr.gen_fbm(size, seed + 1, octaves=3, base_freq=5)
    n_warp_y = pbr.gen_fbm(size, seed + 2, octaves=3, base_freq=5)
    n_fine = pbr.gen_fbm(size, seed + 3, octaves=3, base_freq=14)

    # Domain-warp coordinate indices to produce sinewy tar striations (zero Voronoi grid!)
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32)
    wx = (xv + (n_warp_x - 0.5) * (size * 0.18)).astype(np.int32) % size
    wy = (yv + (n_warp_y - 0.5) * (size * 0.18)).astype(np.int32) % size
    warped = n_flow[wy, wx]

    # Striated wet obsidian tar ridges (#10161C -> #241C22 with cold slate rim sheen)
    ridge = 1.0 - np.abs(2.0 * warped - 1.0)
    base_lo = np.array([0.063, 0.086, 0.110], dtype=np.float32)[None, None, :]  # #10161C
    base_hi = np.array([0.141, 0.110, 0.133], dtype=np.float32)[None, None, :]  # #241C22
    sheen = np.clip(ridge * 0.68 + n_fine * 0.32, 0.0, 1.0)[..., None]
    albedo = base_lo + (base_hi - base_lo) * sheen

    # Narrow organic volcanic-crimson arterial fissures running through deep valleys
    vein_field = 1.0 - np.abs(2.0 * n_warp_x[wy, wx] - 1.0)
    vein_mask = _smoothstep_np(0.84, 0.96, vein_field) * _smoothstep_np(0.32, 0.72, n_flow)
    vc = np.array(vein_color, dtype=np.float32)[None, None, :]
    albedo = albedo * (1.0 - vein_mask[..., None] * 0.82) + vc * (vein_mask[..., None] * 0.82)

    bump = np.clip(0.38 + ridge * 0.44 + (n_fine - 0.5) * 0.16 - vein_mask * 0.24, 0.0, 1.0).astype(
        np.float32
    )
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), bump


def _gen_hazmat_suit_maps(size: int = 256, seed: int = 43) -> tuple[np.ndarray, np.ndarray]:
    """Weathered hazard-yellow Tyvek hazmat suit (#C2A754-#D8C228) with taped seams & mud grime."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_fold = pbr.gen_fbm(size, seed, octaves=4, base_freq=5)
    n_grime = pbr.gen_fbm(size, seed + 1, octaves=4, base_freq=8)
    n_fine = pbr.gen_fbm(size, seed + 2, octaves=3, base_freq=18)

    # Bright weathered hazard-yellow base (#B89B42 -> #E0C946)
    c_lo = np.array([0.66, 0.55, 0.22], dtype=np.float32)[None, None, :]
    c_hi = np.array([0.88, 0.79, 0.28], dtype=np.float32)[None, None, :]
    t_fold = np.clip(n_fold * 0.72 + n_fine * 0.28, 0.0, 1.0)[..., None]
    albedo = c_lo + (c_hi - c_lo) * t_fold

    # Dark heat-welded rubberized hazmat seam tape stripes (gives crisp chemical-suit read)
    u2 = (xv * 2.0) % 1.0
    v2 = (yv * 2.0) % 1.0
    seam = ((np.abs(u2 - 0.50) < 0.022) | (np.abs(v2 - 0.50) < 0.018)).astype(np.float32)
    tape_col = np.array([0.16, 0.17, 0.16], dtype=np.float32)[None, None, :]
    albedo = albedo * (1.0 - seam[..., None] * 0.72) + tape_col * (seam[..., None] * 0.72)

    # Swamp mud & grime splatters near lower edges and folds
    mud_field = np.clip(1.0 - yv * 1.35, 0.0, 1.0) * 0.45 + n_grime * 0.65
    mud_mask = _smoothstep_np(0.62, 0.82, mud_field)
    mud_col = np.array([0.22, 0.17, 0.11], dtype=np.float32)[None, None, :]
    albedo = albedo * (1.0 - mud_mask[..., None] * 0.74) + mud_col * (mud_mask[..., None] * 0.74)

    # Subtle dark crimson-rust bio-splatter near collar/chest tears
    stain = _smoothstep_np(0.74, 0.90, n_grime * 0.6 + n_fold * 0.4) * 0.55
    stain_col = np.array([0.36, 0.09, 0.06], dtype=np.float32)[None, None, :]
    albedo = albedo * (1.0 - stain[..., None]) + stain_col * stain[..., None]

    bump = np.clip(0.48 + (n_fold - 0.5) * 0.42 + seam * 0.18 + mud_mask * 0.16, 0.0, 1.0).astype(
        np.float32
    )
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), bump


def _gen_crimson_bio_orb_maps(size: int = 256, seed: int = 81) -> tuple[np.ndarray, np.ndarray]:
    """Glowing taut crimson/pink-white Nuker bio-orb (#D73536 / #E4AEA7) with capillary webs."""
    n_core = pbr.gen_fbm(size, seed, octaves=4, base_freq=4)
    n_vein1 = 1.0 - np.abs(2.0 * pbr.gen_fbm(size, seed + 1, octaves=4, base_freq=7) - 1.0)
    n_vein2 = 1.0 - np.abs(2.0 * pbr.gen_fbm(size, seed + 2, octaves=3, base_freq=14) - 1.0)

    c_deep = np.array([0.40, 0.03, 0.06], dtype=np.float32)[None, None, :]
    c_mid = np.array([0.82, 0.12, 0.14], dtype=np.float32)[None, None, :]  # deep arterial crimson
    c_hot = np.array([0.94, 0.40, 0.36], dtype=np.float32)[None, None, :]  # taut glowing crimson core

    albedo = c_deep + (c_mid - c_deep) * _smoothstep_np(0.18, 0.62, n_core)[..., None]
    hot_mask = _smoothstep_np(0.56, 0.88, n_core)[..., None]
    albedo = albedo * (1.0 - hot_mask * 0.78) + c_hot * (hot_mask * 0.78)

    # Dark stretched organic capillary web across taut glowing membrane
    cap = np.clip(
        _smoothstep_np(0.78, 0.94, n_vein1) * 0.72 + _smoothstep_np(0.84, 0.96, n_vein2) * 0.42,
        0.0,
        1.0,
    )
    vein_col = np.array([0.22, 0.025, 0.04], dtype=np.float32)[None, None, :]
    albedo = albedo * (1.0 - cap[..., None] * 0.76) + vein_col * (cap[..., None] * 0.76)

    bump = np.clip(0.54 + (n_core - 0.5) * 0.34 + cap * 0.24, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), bump


def _gen_spitter_sac_maps(size: int = 256, seed: int = 83) -> tuple[np.ndarray, np.ndarray]:
    """Swollen veined glowing red-orange acid/gas throat sac for Skunk-inspired Spitter."""
    pust_a, _pust_r, pust_b = pbr.gen_organic_pustule_maps(
        size=size,
        seed=seed,
        core=(0.98, 0.30, 0.10),
        dark=(0.28, 0.04, 0.03),
    )
    n_hot = pbr.gen_fbm(size, seed + 5, octaves=3, base_freq=6)
    hot_mask = _smoothstep_np(0.60, 0.90, n_hot)[..., None] * 0.55
    hot_col = np.array([1.0, 0.62, 0.22], dtype=np.float32)[None, None, :]
    albedo = np.clip(pust_a * (1.0 - hot_mask) + hot_col * hot_mask, 0.0, 1.0).astype(np.float32)
    return albedo, pust_b


# ---------------------------------------------------------------------------
# Deterministic Organic Noise Helpers
# ---------------------------------------------------------------------------


def organic_hash(x: float, y: float, z: float, seed: float = 0.0) -> float:
    """Smooth deterministic pseudo-noise in [-1, 1] for organic flesh/cloth variation."""
    v1 = math.sin(x * 13.7 + y * 9.3 + z * 11.1 + seed * 3.17)
    v2 = math.cos(x * 7.1 - y * 15.9 + z * 6.7 + seed * 5.41)
    v3 = math.sin((x + z) * 19.3 - y * 12.1 + seed * 1.93)
    return v1 * 0.48 + v2 * 0.34 + v3 * 0.18


# ---------------------------------------------------------------------------
# UV-Atlas Packing Helpers & Single-Mesh Multi-Tile BMesh Builder
# ---------------------------------------------------------------------------


def _feather_bump_border(bump: np.ndarray, margin: int = 4) -> np.ndarray:
    """Blend outer border pixels of a height tile toward 0.5 to prevent Sobel edge bleed."""
    out = np.array(bump, dtype=np.float32, copy=True)
    h, w = out.shape
    for i in range(margin):
        alpha = float(i) / float(max(1, margin))
        out[i, :] = 0.5 + (out[i, :] - 0.5) * alpha
        out[h - 1 - i, :] = 0.5 + (out[h - 1 - i, :] - 0.5) * alpha
        out[:, i] = 0.5 + (out[:, i] - 0.5) * alpha
        out[:, w - 1 - i] = 0.5 + (out[:, w - 1 - i] - 0.5) * alpha
    return out


def _pad_emissive_tile(emit_rgb: np.ndarray, margin: int = 4) -> np.ndarray:
    """Zero outer pixels of an emissive tile so JPEG 8x8 DCT blocks never bleed glow across seams."""
    out = np.array(emit_rgb, dtype=np.float32, copy=True)
    if margin <= 0:
        return out
    out[:margin, :, :] = 0.0
    out[-margin:, :, :] = 0.0
    out[:, :margin, :] = 0.0
    out[:, -margin:, :] = 0.0
    return out


def _downsample_2x(arr: np.ndarray) -> np.ndarray:
    """Box-filter 2x downsample for matching high-res & atlas-tile textures cleanly."""
    h, w = arr.shape[0], arr.shape[1]
    h2, w2 = h // 2, w // 2
    if arr.ndim == 3:
        return arr[: h2 * 2, : w2 * 2, :].reshape(h2, 2, w2, 2, arr.shape[2]).mean(axis=(1, 3)).astype(np.float32)
    return arr[: h2 * 2, : w2 * 2].reshape(h2, 2, w2, 2).mean(axis=(1, 3)).astype(np.float32)


def _attach_emissive_map(
    mat: Any,
    tex_name: str,
    emissive_srgb: np.ndarray,
    *,
    strength: float,
    jpeg_quality: int = 72,
) -> None:
    """Attach an sRGB emissive texture + emission strength to a Principled BSDF material."""
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None or "Emission Color" not in bsdf.inputs:
        return
    emit_img = pbr.pack_numpy_texture(
        tex_name,
        emissive_srgb,
        jpeg_quality=jpeg_quality,
        colorspace="sRGB",
    )
    emit_node = nt.nodes.new("ShaderNodeTexImage")
    emit_node.image = emit_img
    emit_node.location = (-520, -600)
    nt.links.new(emit_node.outputs["Color"], bsdf.inputs["Emission Color"])
    if "Emission Strength" in bsdf.inputs:
        bsdf.inputs["Emission Strength"].default_value = float(strength)


class AtlasBuilder:
    """Packs multiple procedural PBR + emissive tiles into one POT UV atlas material."""

    def __init__(self, width: int, height: int) -> None:
        self.width = width
        self.height = height
        self.albedo = np.zeros((height, width, 3), dtype=np.float32)
        self.rough = np.full((height, width), 0.60, dtype=np.float32)
        self.metal = np.zeros((height, width), dtype=np.float32)
        self.bump = np.full((height, width), 0.5, dtype=np.float32)
        self.emit = np.zeros((height, width, 3), dtype=np.float32)
        self.rects: dict[str, tuple[float, float, float, float]] = {}

    def place_tile(
        self,
        slot: str,
        y0: int,
        x0: int,
        h: int,
        w: int,
        albedo: np.ndarray | tuple[float, float, float],
        *,
        roughness: float | np.ndarray = 0.60,
        metallic: float | np.ndarray = 0.0,
        bump: np.ndarray | None = None,
        emit: np.ndarray | tuple[float, float, float] | None = None,
        pad_px: int = 8,
    ) -> None:
        if isinstance(albedo, tuple):
            tile_a = np.broadcast_to(
                np.array(albedo, dtype=np.float32)[None, None, :], (h, w, 3)
            )
        else:
            tile_a = np.asarray(albedo, dtype=np.float32)
        self.albedo[y0 : y0 + h, x0 : x0 + w, :] = tile_a
        self.rough[y0 : y0 + h, x0 : x0 + w] = roughness
        self.metal[y0 : y0 + h, x0 : x0 + w] = metallic
        if bump is not None:
            self.bump[y0 : y0 + h, x0 : x0 + w] = _feather_bump_border(bump, margin=4)
        if emit is not None:
            if isinstance(emit, tuple):
                tile_e = np.broadcast_to(
                    np.array(emit, dtype=np.float32)[None, None, :], (h, w, 3)
                )
            else:
                tile_e = np.asarray(emit, dtype=np.float32)
            self.emit[y0 : y0 + h, x0 : x0 + w, :] = _pad_emissive_tile(tile_e, margin=4)
        self.rects[slot] = (
            (x0 + pad_px) / float(self.width),
            (y0 + pad_px) / float(self.height),
            (x0 + w - pad_px) / float(self.width),
            (y0 + h - pad_px) / float(self.height),
        )

    def alias(self, new_slot: str, existing_slot: str) -> None:
        self.rects[new_slot] = self.rects[existing_slot]

    def build(
        self,
        name: str,
        *,
        bump_strength: float = 0.38,
        emit_strength: float = 0.0,
        jpeg_quality: int = 76,
    ) -> tuple[Any, dict[str, tuple[float, float, float, float]]]:
        mat = pbr.make_pbr_textured_material(
            name,
            self.albedo,
            roughness_map=self.rough,
            metallic=self.metal,
            bump_map=self.bump,
            bump_strength=bump_strength,
            jpeg_quality=jpeg_quality,
        )
        if emit_strength > 0.0 and bool(np.any(self.emit > 0.001)):
            _attach_emissive_map(mat, f"{name}_emit", self.emit, strength=emit_strength, jpeg_quality=72)
        return mat, dict(self.rects)


def _apply_unit_uvs(tmp: bmesh.types.BMesh, *, smooth: bool) -> None:
    """Assign strictly [0..1]x[0..1] UVs to a closed primitive with zero wrap-seam spillover."""
    uv_layer = tmp.loops.layers.uv.verify()
    if len(tmp.verts) == 0 or len(tmp.faces) == 0:
        return

    zs = [v.co.z for v in tmp.verts]
    z_min = min(zs)
    z_max = max(zs)
    z_span = z_max - z_min

    if smooth and z_span > 0.03:
        inv_n = 1.0 / float(len(tmp.verts))
        cx = sum(v.co.x for v in tmp.verts) * inv_n
        cy = sum(v.co.y for v in tmp.verts) * inv_n
        inv_pi = 1.0 / math.pi
        inv_z = 1.0 / max(1e-5, z_span)
        for face in tmp.faces:
            for loop in face.loops:
                co = loop.vert.co
                u = abs(math.atan2(co.y - cy, co.x - cx)) * inv_pi
                v = (co.z - z_min) * inv_z
                loop[uv_layer].uv = (max(0.0, min(1.0, u)), max(0.0, min(1.0, v)))
        return

    pbr.apply_box_uvs(tmp, scale=1.0)
    u_min = float("inf")
    u_max = float("-inf")
    v_min = float("inf")
    v_max = float("-inf")
    for face in tmp.faces:
        for loop in face.loops:
            u, v = loop[uv_layer].uv
            if u < u_min:
                u_min = u
            if u > u_max:
                u_max = u
            if v < v_min:
                v_min = v
            if v > v_max:
                v_max = v
    span = max(1e-5, u_max - u_min, v_max - v_min)
    inv_span = 1.0 / span
    u_pad = 0.5 * (1.0 - (u_max - u_min) * inv_span)
    v_pad = 0.5 * (1.0 - (v_max - v_min) * inv_span)
    for face in tmp.faces:
        for loop in face.loops:
            u, v = loop[uv_layer].uv
            nu = (u - u_min) * inv_span + u_pad
            nv = (v - v_min) * inv_span + v_pad
            loop[uv_layer].uv = (max(0.0, min(1.0, nu)), max(0.0, min(1.0, nv)))


class MultiMatBMesh:
    """Packs primitives into UV-atlas material slots (+ optional dedicated tiling material)."""

    def __init__(
        self,
        mats: dict[str, Any],
        *,
        atlas: str = "body",
        tiling_uv_scale: float = 1.65,
    ) -> None:
        self.bm: bmesh.types.BMesh = bmesh.new()
        self._uv = self.bm.loops.layers.uv.verify()
        self._atlas_mat: Any = mats["_glow_mat"] if atlas == "glow" else mats["_body_mat"]
        self._rects: dict[str, tuple[float, float, float, float]] = (
            mats["_glow_rects"] if atlas == "glow" else mats["_body_rects"]
        )
        self._tiling_uv_scale = float(tiling_uv_scale)
        self.materials: list[Any] = []
        self._mat_map: dict[int, int] = {}

    def _mat_index(self, mat_obj: Any) -> int:
        key = id(mat_obj)
        idx = self._mat_map.get(key)
        if idx is None:
            idx = len(self.materials)
            self.materials.append(mat_obj)
            self._mat_map[key] = idx
        return idx

    def merge_closed(
        self,
        tmp: bmesh.types.BMesh,
        mat: Any,
        *,
        smooth: bool = True,
    ) -> None:
        """Recalculate outward normals on `tmp`, map UVs to atlas tile or tiling mat, and merge."""
        bmesh.ops.remove_doubles(tmp, verts=tmp.verts, dist=1e-4)
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)

        if isinstance(mat, str):
            _apply_unit_uvs(tmp, smooth=smooth)
            tmp_uv = tmp.loops.layers.uv.verify()
            rect = self._rects.get(mat)
            if rect is None:
                rect = next(iter(self._rects.values()), (0.02, 0.02, 0.98, 0.98))
            u0, v0, u1, v1 = rect
            du = u1 - u0
            dv = v1 - v0
            m_idx = self._mat_index(self._atlas_mat)
            tmp.verts.index_update()
            vert_map = {v.index: self.bm.verts.new(v.co) for v in tmp.verts}
            for f in tmp.faces:
                try:
                    nf = self.bm.faces.new([vert_map[v.index] for v in f.verts])
                    nf.material_index = m_idx
                    nf.smooth = smooth
                    for src_loop, dst_loop in zip(f.loops, nf.loops):
                        su, sv = src_loop[tmp_uv].uv
                        dst_loop[self._uv].uv = (u0 + su * du, v0 + sv * dv)
                except ValueError:
                    pass
        else:
            pbr.apply_box_uvs(tmp, scale=self._tiling_uv_scale)
            tmp_uv = tmp.loops.layers.uv.verify()
            m_idx = self._mat_index(mat)
            tmp.verts.index_update()
            vert_map = {v.index: self.bm.verts.new(v.co) for v in tmp.verts}
            for f in tmp.faces:
                try:
                    nf = self.bm.faces.new([vert_map[v.index] for v in f.verts])
                    nf.material_index = m_idx
                    nf.smooth = smooth
                    for src_loop, dst_loop in zip(f.loops, nf.loops):
                        su, sv = src_loop[tmp_uv].uv
                        dst_loop[self._uv].uv = (su, sv)
                except ValueError:
                    pass
        tmp.free()

    def build_mesh(self, bpy: Any, mesh_name: str) -> Any:
        mesh = bpy.data.meshes.new(mesh_name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for mat in self.materials:
            mesh.materials.append(mat)
        mesh.update()
        return mesh

    def build_object(
        self,
        bpy: Any,
        name: str,
        *,
        location: tuple[float, float, float] = (0.0, 0.0, 0.0),
        parent: Any = None,
    ) -> Any:
        mesh = self.build_mesh(bpy, name)
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        if parent is not None:
            obj.parent = parent
            obj.matrix_parent_inverse = Matrix.Identity(4)
        obj.location = Vector(location)
        return obj


# ---------------------------------------------------------------------------
# Organic Sculpting Primitives
# ---------------------------------------------------------------------------


def _compute_ring_frames(
    centers: list[Vector],
    ref_hint: Vector = Vector((0.0, -1.0, 0.0)),
) -> list[tuple[Vector, Vector, Vector]]:
    """Compute twist-free (right, forward, tangent) orthonormal frames along a polyline."""
    n = len(centers)
    frames: list[tuple[Vector, Vector, Vector]] = []
    prev_fwd = ref_hint.normalized()
    for i in range(n):
        if i == 0:
            tang = (centers[1] - centers[0]).normalized()
        elif i == n - 1:
            tang = (centers[-1] - centers[-2]).normalized()
        else:
            t1 = (centers[i] - centers[i - 1]).normalized()
            t2 = (centers[i + 1] - centers[i]).normalized()
            tang = t1 + t2
            tang = tang.normalized() if tang.length > 1e-6 else t2

        fwd = prev_fwd - tang * prev_fwd.dot(tang)
        if fwd.length < 1e-5:
            alt = Vector((1.0, 0.0, 0.0)) if abs(tang.x) < 0.8 else Vector((0.0, 0.0, 1.0))
            fwd = alt - tang * alt.dot(tang)
        fwd.normalize()
        right = fwd.cross(tang).normalized()
        fwd = tang.cross(right).normalized()
        frames.append((right, fwd, tang))
        prev_fwd = fwd
    return frames


def add_lofted_tube(
    builder: MultiMatBMesh,
    rings: list[tuple[Vector, float, float]],
    mat: Any,
    *,
    segments: int = 10,
    cap_start: bool = True,
    cap_end: bool = True,
    cap_dome_start: float = 0.0,
    cap_dome_end: float = 0.0,
    smooth: bool = True,
    ref_hint: Vector = Vector((0.0, -1.0, 0.0)),
    profile_fn: Callable[[float, float, int], tuple[float, float]] | None = None,
    noise_amp: float = 0.0,
    noise_seed: float = 0.0,
) -> None:
    """Loft a smooth organic multi-ring tubular mesh along a 3D spine curve."""
    if len(rings) < 2:
        return

    centers = [r[0] for r in rings]
    frames = _compute_ring_frames(centers, ref_hint=ref_hint)
    tmp = bmesh.new()
    vert_rings: list[list[bmesh.types.BMVert]] = []
    n_rings = len(rings)

    for r_idx, ((center, rx, ry), (right, fwd, _tang)) in enumerate(zip(rings, frames)):
        t = r_idx / max(1, n_rings - 1)
        ring_verts: list[bmesh.types.BMVert] = []
        for s in range(segments):
            theta = (2.0 * math.pi * s) / segments
            mx, my = 1.0, 1.0
            if profile_fn is not None:
                mx, my = profile_fn(theta, t, r_idx)
            c = math.cos(theta)
            sn = math.sin(theta)
            pos = center + right * (c * rx * mx) + fwd * (sn * ry * my)
            if noise_amp > 0.0:
                n_val = organic_hash(pos.x * 3.5, pos.y * 3.5, pos.z * 3.5, noise_seed)
                radial = (right * c + fwd * sn).normalized()
                pos = pos + radial * (n_val * noise_amp)
            ring_verts.append(tmp.verts.new(pos))
        vert_rings.append(ring_verts)

    for r_idx in range(n_rings - 1):
        r0 = vert_rings[r_idx]
        r1 = vert_rings[r_idx + 1]
        for s in range(segments):
            sn = (s + 1) % segments
            try:
                tmp.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            except ValueError:
                pass

    if cap_start:
        c0, rx0, ry0 = rings[0]
        right0, fwd0, t0 = frames[0]
        if cap_dome_start > 1e-5:
            apex = tmp.verts.new(c0 - t0 * cap_dome_start)
            r_mid: list[bmesh.types.BMVert] = []
            for s in range(segments):
                theta = (2.0 * math.pi * s) / segments
                pos = (
                    c0
                    - t0 * (cap_dome_start * 0.55)
                    + right0 * (math.cos(theta) * rx0 * 0.58)
                    + fwd0 * (math.sin(theta) * ry0 * 0.58)
                )
                r_mid.append(tmp.verts.new(pos))
            r0 = vert_rings[0]
            for s in range(segments):
                sn = (s + 1) % segments
                tmp.faces.new((r0[sn], r0[s], r_mid[s], r_mid[sn]))
                tmp.faces.new((r_mid[sn], r_mid[s], apex))
        else:
            apex = tmp.verts.new(c0)
            r0 = vert_rings[0]
            for s in range(segments):
                sn = (s + 1) % segments
                tmp.faces.new((r0[sn], r0[s], apex))

    if cap_end:
        c1, rx1, ry1 = rings[-1]
        right1, fwd1, t1 = frames[-1]
        if cap_dome_end > 1e-5:
            apex = tmp.verts.new(c1 + t1 * cap_dome_end)
            r_mid = []
            for s in range(segments):
                theta = (2.0 * math.pi * s) / segments
                pos = (
                    c1
                    + t1 * (cap_dome_end * 0.55)
                    + right1 * (math.cos(theta) * rx1 * 0.58)
                    + fwd1 * (math.sin(theta) * ry1 * 0.58)
                )
                r_mid.append(tmp.verts.new(pos))
            rl = vert_rings[-1]
            for s in range(segments):
                sn = (s + 1) % segments
                tmp.faces.new((rl[s], rl[sn], r_mid[sn], r_mid[s]))
                tmp.faces.new((r_mid[s], r_mid[sn], apex))
        else:
            apex = tmp.verts.new(c1)
            rl = vert_rings[-1]
            for s in range(segments):
                sn = (s + 1) % segments
                tmp.faces.new((rl[s], rl[sn], apex))

    builder.merge_closed(tmp, mat, smooth=smooth)


def add_smooth_lobe(
    builder: MultiMatBMesh,
    center: tuple[float, float, float],
    scale: tuple[float, float, float],
    mat: Any,
    *,
    seg_u: int = 8,
    seg_v: int = 5,
    noise_amp: float = 0.09,
    noise_seed: float = 1.0,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    smooth: bool = True,
) -> None:
    """Budget-friendly smooth organic lobe/pustule/gore ellipsoid (`seg_u*(seg_v-1)*2` tris)."""
    tmp = bmesh.new()
    rot_m = Euler(rot, "XYZ").to_matrix()
    ctr = Vector(center)
    sc = Vector(scale)

    def place(nx: float, ny: float, nz: float) -> bmesh.types.BMVert:
        n = organic_hash(nx * 2.2, ny * 2.2, nz * 2.2, noise_seed) if noise_amp > 0.0 else 0.0
        r = 1.0 + n * noise_amp
        p = Vector((nx * sc.x * r, ny * sc.y * r, nz * sc.z * r))
        return tmp.verts.new(ctr + (rot_m @ p))

    top_v = place(0.0, 0.0, 1.0)
    bot_v = place(0.0, 0.0, -1.0)
    grid: list[list[bmesh.types.BMVert]] = []
    for iv in range(1, seg_v):
        phi = (math.pi * iv) / seg_v
        sp = math.sin(phi)
        cp = math.cos(phi)
        row: list[bmesh.types.BMVert] = []
        for iu in range(seg_u):
            th = (2.0 * math.pi * iu) / seg_u
            row.append(place(sp * math.cos(th), sp * math.sin(th), cp))
        grid.append(row)

    for iu in range(seg_u):
        ni = (iu + 1) % seg_u
        tmp.faces.new((top_v, grid[0][iu], grid[0][ni]))
        tmp.faces.new((bot_v, grid[-1][ni], grid[-1][iu]))

    for iv in range(len(grid) - 1):
        for iu in range(seg_u):
            ni = (iu + 1) % seg_u
            tmp.faces.new((grid[iv][iu], grid[iv + 1][iu], grid[iv + 1][ni], grid[iv][ni]))

    builder.merge_closed(tmp, mat, smooth=smooth)


def add_crystal_shard(
    builder: MultiMatBMesh,
    base: tuple[float, float, float],
    direction: tuple[float, float, float],
    length: float,
    radius: float,
    mat: Any,
    *,
    sides: int = 4,
    seed: float = 0.0,
) -> None:
    """Add a sharp organic obsidian sludge spike/thorn erupting from flesh/cloth."""
    d = Vector(direction).normalized()
    b_pos = Vector(base)
    alt = Vector((0.0, 0.0, 1.0)) if abs(d.z) < 0.85 else Vector((1.0, 0.0, 0.0))
    u = d.cross(alt).normalized()
    v = d.cross(u).normalized()

    tmp = bmesh.new()
    r_root: list[bmesh.types.BMVert] = []
    r_mid: list[bmesh.types.BMVert] = []
    for i in range(sides):
        ang = (2.0 * math.pi * i) / sides + seed * 0.7
        asym = 0.78 + 0.36 * abs(math.sin(ang * 2.3 + seed * 2.1))
        rad_dir = u * math.cos(ang) + v * math.sin(ang)
        r_root.append(tmp.verts.new(b_pos - d * (length * 0.14) + rad_dir * (radius * 0.90 * asym)))
        skew = u * (0.14 * radius * math.sin(seed * 3.1)) + v * (0.12 * radius * math.cos(seed * 2.7))
        r_mid.append(
            tmp.verts.new(b_pos + d * (length * 0.38) + rad_dir * (radius * 0.96 * asym) + skew)
        )

    tip_offset = u * (0.18 * radius * math.sin(seed * 4.3)) + v * (0.15 * radius * math.cos(seed * 1.7))
    tip = tmp.verts.new(b_pos + d * length + tip_offset)
    base_cap = tmp.verts.new(b_pos - d * (length * 0.18))

    for i in range(sides):
        ni = (i + 1) % sides
        tmp.faces.new((r_root[ni], r_root[i], base_cap))
        tmp.faces.new((r_root[i], r_root[ni], r_mid[ni], r_mid[i]))
        tmp.faces.new((r_mid[i], r_mid[ni], tip))

    builder.merge_closed(tmp, mat, smooth=False)


def add_rib_arch(
    builder: MultiMatBMesh,
    side: float,
    z_height: float,
    y_front: float,
    half_width: float,
    y_back: float,
    thickness: float,
    mat: Any,
    *,
    broken_gap: float = 0.0,
) -> None:
    """Sculpt a curved anatomical bone rib wrapping out of the bloody chest cavity."""
    pts: list[tuple[Vector, float, float]] = []
    steps = 4
    max_t = 1.0 - broken_gap
    for i in range(steps):
        t = (i / (steps - 1)) * max_t
        ang = t * math.pi * 0.80
        x = side * (half_width * (0.20 + 0.80 * math.sin(ang)))
        y = y_back + (y_front - y_back) * (0.5 - 0.5 * math.cos(ang * 1.15))
        z = z_height - 0.016 * math.sin(ang) - 0.010 * t
        r_mult = 0.72 if i in (0, steps - 1) else 1.0
        pts.append((Vector((x, y, z)), thickness * r_mult, thickness * 1.38 * r_mult))
    add_lofted_tube(
        builder,
        pts,
        mat,
        segments=4,
        cap_start=True,
        cap_end=True,
        smooth=True,
        ref_hint=Vector((0.0, 0.0, 1.0)),
    )


# ---------------------------------------------------------------------------
# Sculpted Anatomical Head Builder
# ---------------------------------------------------------------------------


def build_head_assembly(
    bpy: Any,
    body_pivot: Any,
    head_pivot_local: tuple[float, float, float],
    mats: dict[str, Any],
    *,
    variant: str,
    head_scale: tuple[float, float, float] = (1.12, 1.12, 1.10),
    jaw_open: float = 0.036,
    head_pitch: float = 0.14,
    head_roll: float = 0.0,
) -> tuple[Any, Any, Any, Any | None]:
    """Build sculpted anatomical skull/brow/jaw, ivory fangs, glowing crimson neck veins, and eyes.

    Local origin `(0, 0, 0)` is the neck joint pivot.
    Returns `(head_obj, eye_l_obj, eye_r_obj, spitter_sac_obj)`.
    """
    hb = MultiMatBMesh(mats)
    sx, sy, sz = head_scale
    pitch_m = Euler((head_pitch, head_roll, 0.0), "XYZ").to_matrix()

    def xf(pt: Vector) -> Vector:
        return pitch_m @ Vector((pt.x * sx, pt.y * sy, pt.z * sz))

    # 1. Sinewy muscular neck column (anchored deeply into torso so rotations never show gaps)
    neck_r = 0.056 if variant != "zombie-nuker" else 0.072
    if variant == "zombie-spitter":
        neck_r = 0.050
    neck_rings: list[tuple[Vector, float, float]] = [
        (xf(Vector((0.0, 0.020, -0.064))), neck_r * 1.26, neck_r * 1.20),
        (xf(Vector((0.0, 0.004, 0.016))), neck_r * 0.94, neck_r * 0.92),
        (xf(Vector((0.0, -0.008, 0.092))), neck_r * 0.96, neck_r * 0.98),
    ]

    def neck_profile(theta: float, _t: float, _idx: int) -> tuple[float, float]:
        tendon = 1.0 + 0.11 * math.cos(2.0 * theta) + 0.06 * math.sin(3.0 * theta)
        return (tendon, tendon)

    add_lofted_tube(
        hb,
        neck_rings,
        mats["flesh"],
        segments=7,
        cap_start=True,
        cap_end=True,
        smooth=True,
        profile_fn=neck_profile,
        noise_amp=0.003,
        noise_seed=11.0,
    )

    # Signature glowing arterial crimson jugular/neck veins climbing from collar toward jaw (Ref Panel 6!)
    for side in (-1.0, 1.0):
        vein_pts = [
            (xf(Vector((side * (neck_r * 0.88), -neck_r * 0.62, -0.048))), 0.0115 * sx, 0.0095 * sy),
            (xf(Vector((side * (neck_r * 0.78), -neck_r * 0.82, 0.012))), 0.0105 * sx, 0.0085 * sy),
            (xf(Vector((side * (neck_r * 0.64), -neck_r * 0.70, 0.068))), 0.0085 * sx, 0.0075 * sy),
        ]
        add_lofted_tube(
            hb,
            vein_pts,
            mats["collar_vein"],
            segments=4,
            cap_start=True,
            cap_end=True,
            smooth=True,
            ref_hint=Vector((0.0, -1.0, 0.0)),
        )

    # Torn bloody neck slash wound
    add_smooth_lobe(
        hb,
        tuple(xf(Vector((-0.020, -0.038, 0.022)))),
        (0.028 * sx, 0.020 * sy, 0.036 * sz),
        mats["gore_wet"],
        seg_u=5,
        seg_v=3,
        noise_amp=0.14,
        noise_seed=12.4,
    )

    # 2. High-contour sculpted anatomical skull & upper face (12 x 9 UV-sphere sculpt)
    cranium_center = Vector((0.0, -0.012, 0.148))
    tmp = bmesh.new()
    seg_u = 12
    seg_v = 9
    grid: list[list[bmesh.types.BMVert]] = []

    for iv in range(1, seg_v):
        phi = (math.pi * iv) / seg_v
        sp = math.sin(phi)
        cp = math.cos(phi)
        row: list[bmesh.types.BMVert] = []
        for iu in range(seg_u):
            # theta=0 -> +X, pi/2 -> -Y (front face!), pi -> -X, 3pi/2 -> +Y (occiput)
            theta = (2.0 * math.pi * iu) / seg_u
            ct = math.cos(theta)
            st = math.sin(theta)

            rx = 0.082
            ry = 0.100
            rz = 0.106

            if cp > 0.18:
                rx *= 0.97 - 0.10 * cp
                ry *= 1.05
            else:
                taper = max(0.54, 1.0 + cp * 0.46)
                rx *= taper
                ry *= 0.91 + 0.12 * max(0.0, st)

            front_w = max(0.0, st)
            # Prominent snarling supraorbital brow ridge overhanging sunken sockets
            brow_band = math.exp(-((cp - 0.30) / 0.12) ** 2)
            brow_push = 0.026 * brow_band * (front_w ** 1.35)

            # Deep sunken dark orbital eye sockets
            eye_l_d = ((ct + 0.42) / 0.25) ** 2 + ((cp - 0.07) / 0.17) ** 2
            eye_r_d = ((ct - 0.42) / 0.25) ** 2 + ((cp - 0.07) / 0.17) ** 2
            socket_in = (math.exp(-eye_l_d) + math.exp(-eye_r_d)) * 0.036 * (front_w ** 1.15)

            # Hollow gaunt temples
            temple_l = ((ct + 0.85) / 0.22) ** 2 + ((cp - 0.24) / 0.20) ** 2
            temple_r = ((ct - 0.85) / 0.22) ** 2 + ((cp - 0.24) / 0.20) ** 2
            temple_in = (math.exp(-temple_l) + math.exp(-temple_r)) * 0.014

            # Sharp skeletal zygomatic cheekbones
            cheek_l = ((ct + 0.64) / 0.24) ** 2 + ((cp + 0.14) / 0.15) ** 2
            cheek_r = ((ct - 0.64) / 0.24) ** 2 + ((cp + 0.14) / 0.15) ** 2
            cheek_out = (math.exp(-cheek_l) + math.exp(-cheek_r)) * 0.022 * (front_w ** 0.75)

            # Gaunt caved-in cheeks beneath zygomatic arch
            hollow_l = ((ct + 0.56) / 0.24) ** 2 + ((cp + 0.40) / 0.18) ** 2
            hollow_r = ((ct - 0.56) / 0.24) ** 2 + ((cp + 0.40) / 0.18) ** 2
            hollow_in = (math.exp(-hollow_l) + math.exp(-hollow_r)) * 0.024 * (front_w ** 0.7)

            # Bony nasal bridge & dark sunken piriform nasal cavity
            nose_bridge = (
                math.exp(-((ct / 0.15) ** 2))
                * math.exp(-((cp - 0.04) / 0.14) ** 2)
                * 0.017
                * (front_w ** 2)
            )
            nose_pit = (
                math.exp(-((ct / 0.15) ** 2))
                * math.exp(-((cp + 0.20) / 0.11) ** 2)
                * 0.020
                * (front_w ** 2)
            )

            # Protruding snarling upper maxilla
            maxilla_push = (
                math.exp(-((ct / 0.44) ** 2))
                * math.exp(-((cp + 0.48) / 0.17) ** 2)
                * 0.021
                * (front_w ** 1.45)
            )

            asym = organic_hash(
                ct * 2.4, st * 2.4, cp * 2.4, 21.0 if variant != "zombie-nuker" else 55.0
            )
            asym_amp = 0.0055 if variant != "zombie-nuker" else 0.009

            px = sp * ct * (rx + cheek_out - hollow_in - temple_in + asym * asym_amp)
            py = -sp * st * (
                ry + brow_push - socket_in + nose_bridge - nose_pit + maxilla_push + asym * asym_amp
            )
            pz = cp * (rz + asym * asym_amp * 0.6)

            if pz < -0.060:
                pz = -0.060 + (pz + 0.060) * 0.44

            pt = xf(cranium_center + Vector((px, py, pz)))
            row.append(tmp.verts.new(pt))
        grid.append(row)

    top_v = tmp.verts.new(xf(cranium_center + Vector((0.0, 0.004, 0.106))))
    bot_v = tmp.verts.new(xf(cranium_center + Vector((0.0, 0.002, -0.078))))

    for iu in range(seg_u):
        ni = (iu + 1) % seg_u
        tmp.faces.new((top_v, grid[0][iu], grid[0][ni]))
        tmp.faces.new((bot_v, grid[-1][ni], grid[-1][iu]))

    for iv in range(len(grid) - 1):
        for iu in range(seg_u):
            ni = (iu + 1) % seg_u
            tmp.faces.new((grid[iv][iu], grid[iv + 1][iu], grid[iv + 1][ni], grid[iv][ni]))

    hb.merge_closed(tmp, mats["flesh"], smooth=True)

    # Dark bloody orbital socket linings for intense high-contrast glowing eyes
    for side in (-1.0, 1.0):
        add_smooth_lobe(
            hb,
            tuple(xf(Vector((side * 0.035, -0.080, 0.152)))),
            (0.025 * sx, 0.015 * sy, 0.019 * sz),
            mats["gore_wet"],
            seg_u=5,
            seg_v=3,
            noise_amp=0.06,
            noise_seed=30.0 + side,
        )

    # Dark bloody oral cavity behind teeth
    add_smooth_lobe(
        hb,
        tuple(xf(Vector((0.0, -0.074, 0.084 - jaw_open * 0.35)))),
        (0.038 * sx, 0.036 * sy, (0.028 + jaw_open * 0.45) * sz),
        mats["gore_wet"],
        seg_u=5,
        seg_v=3,
        noise_amp=0.08,
        noise_seed=33.0,
    )

    # 3. Anatomically anchored hinged lower mandible (ascending rami into skull + strong chin)
    jaw_z_front = 0.066 - jaw_open
    jaw_rings: list[tuple[Vector, float, float]] = [
        (xf(Vector((-0.058, -0.018, 0.132))), 0.017 * sx, 0.022 * sy),
        (xf(Vector((-0.056, -0.038, 0.094 - jaw_open * 0.25))), 0.020 * sx, 0.024 * sy),
        (xf(Vector((-0.036, -0.080, 0.070 - jaw_open * 0.72))), 0.019 * sx, 0.022 * sy),
        (xf(Vector((0.0, -0.106, jaw_z_front - 0.005))), 0.022 * sx, 0.023 * sy),
        (xf(Vector((0.036, -0.080, 0.070 - jaw_open * 0.72))), 0.019 * sx, 0.022 * sy),
        (xf(Vector((0.056, -0.038, 0.094 - jaw_open * 0.25))), 0.020 * sx, 0.024 * sy),
        (xf(Vector((0.058, -0.018, 0.132))), 0.017 * sx, 0.022 * sy),
    ]
    add_lofted_tube(
        hb,
        jaw_rings,
        mats["flesh"],
        segments=6,
        cap_start=True,
        cap_end=True,
        smooth=True,
        ref_hint=Vector((0.0, 0.0, 1.0)),
        noise_amp=0.003,
        noise_seed=41.0,
    )

    # Wet crimson gore smearing snarling mouth & chin
    add_smooth_lobe(
        hb,
        tuple(xf(Vector((0.0, -0.098, jaw_z_front + 0.003)))),
        (0.034 * sx, 0.016 * sy, 0.022 * sz),
        mats["gore_wet"],
        seg_u=5,
        seg_v=3,
        noise_amp=0.16,
        noise_seed=44.0,
    )

    # Crisp jagged ivory teeth along upper maxilla (5) and lower mandible (4)
    for idx_t, tx in enumerate((-0.028, -0.014, 0.0, 0.014, 0.028)):
        ty = -0.100 + abs(tx) * 0.42
        tooth_len = 0.018 if abs(tx) > 0.020 else 0.015
        add_crystal_shard(
            hb,
            tuple(xf(Vector((tx, ty, 0.099)))),
            tuple((pitch_m @ Vector((0.0, -0.14, -1.0))).normalized()),
            tooth_len * sz,
            0.0052 * sx,
            mats["bone"],
            sides=3,
            seed=100.0 + idx_t,
        )
    for idx_t, tx in enumerate((-0.022, -0.008, 0.008, 0.022)):
        ty = -0.098 + abs(tx) * 0.42
        add_crystal_shard(
            hb,
            tuple(xf(Vector((tx, ty, jaw_z_front + 0.010)))),
            tuple((pitch_m @ Vector((0.0, -0.18, 1.0))).normalized()),
            0.015 * sz,
            0.0048 * sx,
            mats["bone"],
            sides=3,
            seed=120.0 + idx_t,
        )

    # Variant-specific organic glossy obsidian sludge head crust & horror scars
    if variant == "zombie-roamer":
        # Organic wet obsidian-black sludge crust gripping back/crown & left temple
        add_smooth_lobe(
            hb,
            tuple(xf(Vector((-0.012, 0.022, 0.194)))),
            (0.072 * sx, 0.076 * sy, 0.044 * sz),
            mats["obsidian"],
            seg_u=7,
            seg_v=4,
            noise_amp=0.18,
            noise_seed=5.2,
            smooth=True,
        )
        add_smooth_lobe(
            hb,
            tuple(xf(Vector((-0.056, -0.028, 0.132)))),
            (0.032 * sx, 0.044 * sy, 0.040 * sz),
            mats["obsidian"],
            seg_u=6,
            seg_v=3,
            noise_amp=0.20,
            noise_seed=5.9,
            smooth=True,
        )
        # Subtle erupted obsidian cheek/brow shards
        add_crystal_shard(
            hb,
            tuple(xf(Vector((-0.056, -0.048, 0.112)))),
            tuple((pitch_m @ Vector((-0.82, -0.40, -0.10))).normalized()),
            0.056,
            0.013,
            mats["obsidian"],
            sides=4,
            seed=4.1,
        )
        add_crystal_shard(
            hb,
            tuple(xf(Vector((0.062, -0.018, 0.174)))),
            tuple((pitch_m @ Vector((0.88, -0.18, 0.36))).normalized()),
            0.052,
            0.012,
            mats["obsidian"],
            sides=4,
            seed=2.9,
        )
        # Bloody scarred forehead gash
        add_smooth_lobe(
            hb,
            tuple(xf(Vector((-0.020, -0.088, 0.198)))),
            (0.026 * sx, 0.013 * sy, 0.020 * sz),
            mats["gore_wet"],
            seg_u=5,
            seg_v=3,
            noise_amp=0.16,
            noise_seed=6.1,
        )

    elif variant == "zombie-sprinter":
        # Glossy obsidian sludge crown crust + predatory swept-back skull spikes
        add_smooth_lobe(
            hb,
            tuple(xf(Vector((0.008, 0.030, 0.186)))),
            (0.070 * sx, 0.076 * sy, 0.048 * sz),
            mats["obsidian"],
            seg_u=7,
            seg_v=4,
            noise_amp=0.18,
            noise_seed=8.3,
            smooth=True,
        )
        add_crystal_shard(
            hb,
            tuple(xf(Vector((0.056, -0.044, 0.125)))),
            tuple((pitch_m @ Vector((0.82, -0.35, 0.10))).normalized()),
            0.064,
            0.013,
            mats["obsidian"],
            sides=4,
            seed=9.1,
        )
        add_crystal_shard(
            hb,
            tuple(xf(Vector((-0.032, 0.058, 0.184)))),
            tuple((pitch_m @ Vector((-0.38, 0.85, 0.32))).normalized()),
            0.086,
            0.015,
            mats["obsidian"],
            sides=4,
            seed=7.4,
        )
        add_crystal_shard(
            hb,
            tuple(xf(Vector((0.015, 0.066, 0.162)))),
            tuple((pitch_m @ Vector((0.18, 0.92, 0.22))).normalized()),
            0.074,
            0.014,
            mats["obsidian"],
            sides=4,
            seed=8.6,
        )
        # Blood-drenched snout/jaw
        add_smooth_lobe(
            hb,
            tuple(xf(Vector((0.0, -0.092, 0.114)))),
            (0.042 * sx, 0.018 * sy, 0.028 * sz),
            mats["gore_wet"],
            seg_u=5,
            seg_v=3,
            noise_amp=0.16,
            noise_seed=14.2,
        )

    elif variant == "zombie-nuker":
        # Glossy obsidian sludge crust hugging side of cranium & bloody temple rupture
        add_smooth_lobe(
            hb,
            tuple(xf(Vector((-0.044, 0.018, 0.184)))),
            (0.058 * sx, 0.068 * sy, 0.058 * sz),
            mats["obsidian"],
            seg_u=7,
            seg_v=4,
            noise_amp=0.20,
            noise_seed=19.3,
            smooth=True,
        )
        add_smooth_lobe(
            hb,
            tuple(xf(Vector((0.056, -0.028, 0.162)))),
            (0.034 * sx, 0.028 * sy, 0.034 * sz),
            mats["gore_wet"],
            seg_u=5,
            seg_v=3,
            noise_amp=0.14,
            noise_seed=22.7,
        )

    elif variant == "zombie-spitter":
        # Torn weathered yellow hazmat hood collar peeled back around skull + ruptured respirator rim
        add_smooth_lobe(
            hb,
            tuple(xf(Vector((0.0, 0.032, 0.180)))),
            (0.078 * sx, 0.082 * sy, 0.054 * sz),
            mats["cloth"],
            seg_u=7,
            seg_v=4,
            noise_amp=0.14,
            noise_seed=27.1,
            smooth=True,
        )
        # Glossy obsidian sludge crust gripping left temple
        add_smooth_lobe(
            hb,
            tuple(xf(Vector((-0.058, -0.008, 0.155)))),
            (0.030 * sx, 0.042 * sy, 0.038 * sz),
            mats["obsidian"],
            seg_u=6,
            seg_v=3,
            noise_amp=0.18,
            noise_seed=28.5,
            smooth=True,
        )
        # Stretched necrotic neck tendons cradling the swollen red-orange acid throat sac
        sac_base = xf(Vector((0.0, -0.048, 0.014)))
        for side in (-1.0, 1.0):
            vein_pts = [
                (sac_base + Vector((side * 0.058, 0.010, 0.032)), 0.014, 0.012),
                (sac_base + Vector((side * 0.058, -0.030, -0.042)), 0.012, 0.011),
                (sac_base + Vector((side * 0.030, -0.046, -0.108)), 0.010, 0.010),
            ]
            add_lofted_tube(hb, vein_pts, mats["flesh"], segments=4, smooth=True)

    head_obj = hb.build_object(bpy, "Head", location=head_pivot_local, parent=body_pivot)

    # 4. Blazing Molten Amber Emissive EyeL (-X) & EyeR (+X) sharing 1 EyeMesh datablock!
    eye_r = 0.0168 if variant != "zombie-spitter" else 0.0176
    eye_l_pos = xf(Vector((-0.035, -0.090, 0.152)))
    eye_r_pos = xf(Vector((0.035, -0.090, 0.152)))

    eb = MultiMatBMesh(mats, atlas="glow")
    add_smooth_lobe(
        eb,
        (0.0, 0.0, 0.0),
        (eye_r * sx, eye_r * 0.85 * sy, eye_r * 0.92 * sz),
        mats["eye_glow"],
        seg_u=6,
        seg_v=4,
        noise_amp=0.0,
        smooth=True,
    )
    eye_mesh_name = f"{variant.split('-')[-1].capitalize()}EyeMesh"
    eye_mesh = eb.build_mesh(bpy, eye_mesh_name)

    def make_eye(name: str, pos: Vector) -> Any:
        eye_obj = bpy.data.objects.new(name, eye_mesh)
        bpy.context.scene.collection.objects.link(eye_obj)
        eye_obj.parent = head_obj
        eye_obj.matrix_parent_inverse = Matrix.Identity(4)
        eye_obj.location = pos
        return eye_obj

    eye_l_obj = make_eye("EyeL", eye_l_pos)
    eye_r_obj = make_eye("EyeR", eye_r_pos)

    # 5. SpitterSac (parented to Head — distended swollen red-orange acid/gas throat & chest sac!)
    spitter_sac_obj = None
    if variant == "zombie-spitter":
        sb = MultiMatBMesh(mats, atlas="glow")
        lobes = [
            ((0.0, -0.034, -0.048), (0.092, 0.092, 0.102), 1.1),
            ((-0.056, -0.018, -0.028), (0.062, 0.062, 0.068), 2.3),
            ((0.056, -0.018, -0.028), (0.062, 0.062, 0.068), 3.7),
            ((0.0, -0.072, -0.076), (0.072, 0.072, 0.074), 4.9),
            ((0.0, -0.036, -0.124), (0.072, 0.068, 0.068), 8.8),
            ((-0.042, -0.042, -0.104), (0.052, 0.052, 0.056), 11.2),
            ((0.042, -0.042, -0.104), (0.052, 0.052, 0.056), 12.6),
        ]
        for loc_l, sc_l, sd in lobes:
            add_smooth_lobe(
                sb,
                loc_l,
                sc_l,
                mats["acid_sac_glow"],
                seg_u=6,
                seg_v=4,
                noise_amp=0.14,
                noise_seed=sd,
                smooth=True,
            )
        sac_pivot = tuple(xf(Vector((0.0, -0.052, 0.014))))
        spitter_sac_obj = sb.build_object(bpy, "SpitterSac", location=sac_pivot, parent=head_obj)

    return head_obj, eye_l_obj, eye_r_obj, spitter_sac_obj


# ---------------------------------------------------------------------------
# Sculpted Anatomical Arm & Gnarled Clawed Hand Builder
# ---------------------------------------------------------------------------


def build_arm_object(
    bpy: Any,
    name: str,
    side: float,
    body_pivot: Any,
    shoulder_pivot: tuple[float, float, float],
    mats: dict[str, Any],
    *,
    variant: str,
    arm_length: float = 0.64,
    thickness: float = 1.0,
    reach_fwd: float = 0.26,
    elbow_back: float = 0.04,
    sleeve_ratio: float = 0.62,
    asymmetry: float = 0.0,
) -> Any:
    """Build articulated anatomical arm with deltoid/bicep/elbow, tattered cuff, and clawed hand.

    Local origin `(0, 0, 0)` is the exact shoulder joint pivot.
    `side = -1.0` for `ArmL`, `+1.0` for `ArmR`.
    """
    ab = MultiMatBMesh(mats)

    upper_len = arm_length * 0.48
    fore_len = arm_length * 0.43
    dz_asym = asymmetry * 0.045
    dy_asym = asymmetry * 0.055

    p_root = Vector((-side * 0.046, 0.006, -0.004))
    p_delt = Vector((side * 0.012, -0.004, -0.026))
    p_bicep = Vector(
        (side * 0.040, elbow_back * 0.55 - dy_asym * 0.15, -upper_len * 0.54 + dz_asym * 0.25)
    )
    p_elbow = Vector((side * 0.050, elbow_back - dy_asym * 0.25, -upper_len + dz_asym * 0.5))
    p_fore1 = Vector(
        (
            side * 0.036,
            elbow_back - reach_fwd * 0.48 - dy_asym * 0.60,
            -upper_len - fore_len * 0.40 + dz_asym * 0.85,
        )
    )
    p_wrist = Vector(
        (
            side * 0.010,
            elbow_back - reach_fwd - dy_asym,
            -upper_len - fore_len * 0.78 + dz_asym * 1.15,
        )
    )

    r_delt = 0.068 * thickness
    r_bicep = 0.054 * thickness
    r_elbow = 0.044 * thickness
    r_fore = 0.046 * thickness
    r_wrist = 0.031 * thickness

    # 1. Articulated muscular flesh arm (deltoid -> bicep -> bony elbow -> brachioradialis -> wrist)
    flesh_rings: list[tuple[Vector, float, float]] = [
        (p_root, r_delt * 0.88, r_delt * 0.86),
        (p_delt, r_delt * 1.04, r_delt * 1.00),
        (p_bicep, r_bicep * 1.08, r_bicep * 0.98),
        (p_elbow, r_elbow * 0.94, r_elbow * 1.08),
        (p_fore1, r_fore * 1.04, r_fore * 0.96),
        (p_wrist, r_wrist * 1.04, r_wrist * 0.84),
    ]

    def arm_profile(theta: float, _t: float, idx: int) -> tuple[float, float]:
        sn = math.sin(theta)
        # Subtle anatomical bicep bulge on front (idx=2) & knobby olecranon elbow on back (idx=3)
        if idx == 2 and sn > 0.0:
            return (1.0, 1.0 + 0.14 * sn)
        if idx == 3 and sn < 0.0:
            return (0.96, 1.0 + 0.18 * (-sn))
        return (1.0, 1.0)

    add_lofted_tube(
        ab,
        flesh_rings,
        mats["flesh"],
        segments=8,
        cap_start=True,
        cap_end=True,
        cap_dome_start=0.024,
        smooth=True,
        ref_hint=Vector((0.0, -1.0, 0.0)),
        profile_fn=arm_profile,
        noise_amp=0.0038,
        noise_seed=51.0 + side * 7.0,
    )

    # 2. Tattered outer cloth / hazmat sleeve with sculpted ragged cuff
    if variant in ("zombie-roamer", "zombie-sprinter", "zombie-spitter") and sleeve_ratio > 0.08:
        sleeve_pts: list[tuple[Vector, float, float]] = [
            (p_root, r_delt * 0.98, r_delt * 0.96),
            (p_delt, r_delt * 1.15, r_delt * 1.12),
            (p_bicep, r_bicep * 1.24, r_bicep * 1.18),
        ]
        if sleeve_ratio > 0.42:
            sleeve_pts.append((p_elbow, r_elbow * 1.26, r_elbow * 1.22))
        if sleeve_ratio > 0.70:
            sleeve_pts.append((p_fore1, r_fore * 1.24, r_fore * 1.20))
        if variant == "zombie-spitter":
            # Full-length torn hazard-yellow hazmat sleeve down near wrist!
            sleeve_pts.append((p_wrist + (p_fore1 - p_wrist) * 0.22, r_wrist * 1.26, r_wrist * 1.22))
        last_c, last_rx, last_ry = sleeve_pts[-1]
        prev_c = sleeve_pts[-2][0]
        cuff_dir = (last_c - prev_c).normalized()
        sleeve_pts.append((last_c + cuff_dir * 0.036, last_rx * 1.16, last_ry * 1.14))

        def ragged_cuff(theta: float, t: float, _idx: int) -> tuple[float, float]:
            if t > 0.78:
                jag = 1.0 + 0.16 * math.sin(theta * 3.0 + side * 1.4) + 0.07 * math.cos(theta * 5.0)
                return (jag, jag)
            wrinkle = 1.0 + 0.06 * math.sin(theta * 2.0 + t * 9.0)
            return (wrinkle, wrinkle)

        add_lofted_tube(
            ab,
            sleeve_pts,
            mats["cloth"],
            segments=8,
            cap_start=True,
            cap_end=True,
            cap_dome_start=0.018,
            smooth=True,
            ref_hint=Vector((0.0, -1.0, 0.0)),
            profile_fn=ragged_cuff,
            noise_amp=0.0045,
            noise_seed=63.0 + side * 5.0,
        )

    # Organic glossy obsidian sludge shoulder grip / variant mutations
    if variant == "zombie-nuker":
        add_smooth_lobe(
            ab,
            tuple(p_delt + Vector((side * 0.030, 0.008, 0.022))),
            (0.072 * thickness, 0.066 * thickness, 0.056 * thickness),
            mats["obsidian"],
            seg_u=6,
            seg_v=4,
            noise_amp=0.22,
            noise_seed=77.0 + side,
            smooth=True,
        )
        for k, (pt_s, d_s, ln_s, rd_s) in enumerate(
            [
                (p_delt + Vector((side * 0.050, 0.012, 0.028)), (side * 0.72, 0.15, 0.68), 0.13, 0.030),
                (p_bicep + Vector((side * 0.046, 0.020, 0.0)), (side * 0.85, 0.35, 0.38), 0.10, 0.025),
                (p_elbow + Vector((side * 0.034, 0.036, 0.005)), (side * 0.65, 0.72, 0.22), 0.09, 0.022),
            ]
        ):
            add_crystal_shard(
                ab,
                tuple(pt_s),
                d_s,
                ln_s,
                rd_s,
                mats["obsidian"],
                sides=4,
                seed=80.0 + k * 3.1 + side,
            )
    elif variant == "zombie-spitter":
        # Dark rubberized hazmat wrist cuff tape + glossy obsidian sludge splash on left deltoid
        if side < 0.0:
            add_smooth_lobe(
                ab,
                tuple(p_delt + Vector((side * 0.036, 0.008, 0.024))),
                (0.052, 0.048, 0.040),
                mats["obsidian"],
                seg_u=6,
                seg_v=3,
                noise_amp=0.20,
                noise_seed=99.0 + side,
                smooth=True,
            )
    else:
        # Organic glossy obsidian-black sludge gripping deltoid/upper arm on Roamer & Sprinter
        if side < 0.0 or variant == "zombie-sprinter":
            add_smooth_lobe(
                ab,
                tuple(p_delt + Vector((side * 0.032, 0.006, 0.026))),
                (0.056 * thickness, 0.052 * thickness, 0.044 * thickness),
                mats["obsidian"],
                seg_u=6,
                seg_v=3,
                noise_amp=0.20,
                noise_seed=91.0 + side,
                smooth=True,
            )

    # 3. Sculpted Clawed Hand (tapered palm + 3 curled claw fingers + opposable thumb)
    hand_dir = (p_wrist - p_fore1).normalized()
    palm_fwd = (hand_dir + Vector((0.0, -0.30, -0.14))).normalized()
    palm_side = Vector((side, 0.0, 0.0))
    palm_in = palm_fwd.cross(palm_side).normalized()
    if palm_in.z > 0.0:
        palm_in = -palm_in

    palm_len = 0.090 * (1.12 if variant in ("zombie-sprinter", "zombie-spitter") else thickness * 0.96)
    palm_w = 0.047 * thickness
    palm_thick = 0.021 * thickness

    palm_mid = p_wrist + palm_fwd * (palm_len * 0.55)
    palm_knuckle = p_wrist + palm_fwd * palm_len + palm_in * 0.010

    palm_rings: list[tuple[Vector, float, float]] = [
        (p_wrist - palm_fwd * 0.008, r_wrist * 0.98, r_wrist * 0.78),
        (palm_mid, palm_w * 0.98, palm_thick * 1.15),
        (palm_knuckle, palm_w * 1.08, palm_thick * 0.92),
    ]
    if variant == "zombie-sprinter":
        hand_mat = mats["gore_wet"]
    elif variant == "zombie-spitter":
        hand_mat = mats["leather"]  # dark rubberized hazmat gloves!
    else:
        hand_mat = mats["flesh"]

    add_lofted_tube(
        ab,
        palm_rings,
        hand_mat,
        segments=6,
        cap_start=True,
        cap_end=True,
        cap_dome_end=0.012,
        smooth=True,
        ref_hint=palm_in,
    )

    claw_scale = 1.24 if variant in ("zombie-sprinter", "zombie-spitter") else 1.04
    if variant == "zombie-sprinter":
        claw_mat = mats["gore_wet"]
    elif variant == "zombie-spitter":
        claw_mat = mats["leather"]
    else:
        claw_mat = mats["flesh"]

    finger_specs = [
        (-0.026 * thickness, 0.084 * claw_scale, 0.0108 * thickness, 0.55),
        (0.0, 0.094 * claw_scale, 0.0114 * thickness, 0.65),
        (0.026 * thickness, 0.080 * claw_scale, 0.0102 * thickness, 0.72),
    ]
    for f_lat, f_len, f_rad, f_curl in finger_specs:
        f_base = palm_knuckle + palm_side * (f_lat * side)
        f_mid = f_base + palm_fwd * (f_len * 0.50) + palm_in * (f_len * 0.28 * f_curl)
        f_tip = f_mid + palm_fwd * (f_len * 0.34) + palm_in * (f_len * 0.58 * f_curl)
        add_lofted_tube(
            ab,
            [
                (f_base, f_rad, f_rad * 0.95),
                (f_mid, f_rad * 0.80, f_rad * 0.76),
                (f_tip, f_rad * 0.36, f_rad * 0.34),
            ],
            claw_mat,
            segments=3,
            cap_start=True,
            cap_end=True,
            smooth=True,
            ref_hint=palm_in,
        )

    th_base = palm_mid - palm_side * (palm_w * 0.78) + palm_in * 0.012
    th_mid = th_base + palm_fwd * 0.034 - palm_side * 0.024 + palm_in * 0.022
    th_tip = th_mid + palm_fwd * 0.022 - palm_side * 0.006 + palm_in * 0.032
    add_lofted_tube(
        ab,
        [
            (th_base, 0.012 * thickness, 0.011 * thickness),
            (th_mid, 0.0095 * thickness, 0.009 * thickness),
            (th_tip, 0.0045 * thickness, 0.0042 * thickness),
        ],
        claw_mat,
        segments=3,
        cap_start=True,
        cap_end=True,
        smooth=True,
        ref_hint=palm_in,
    )

    return ab.build_object(bpy, name, location=shoulder_pivot, parent=body_pivot)


# ---------------------------------------------------------------------------
# Sculpted Leg & Heavy Grounded Boot Builder
# ---------------------------------------------------------------------------


def build_leg_object(
    bpy: Any,
    name: str,
    side: float,
    hip_pivot: tuple[float, float, float],
    mats: dict[str, Any],
    *,
    variant: str,
    thickness: float = 1.0,
    knee_fwd: float = 0.055,
    stance_splay: float = 0.024,
    torn_knee: bool = False,
) -> Any:
    """Build contoured thigh, knee, calf, frayed trouser cuff, and heavy grounded boot at z=0."""
    lb = MultiMatBMesh(mats)
    hip_z = hip_pivot[2]
    sole_z = -hip_z

    z_hip_top = 0.050
    z_upper_thigh = -hip_z * 0.16
    z_mid_thigh = -hip_z * 0.34
    z_knee = -hip_z * 0.49
    z_calf = -hip_z * 0.67
    z_ankle = -hip_z * 0.84
    z_boot_top = -hip_z * 0.79
    z_sole_top = sole_z + 0.040

    x_knee = side * (stance_splay * 0.5)
    x_foot = side * stance_splay

    r_hip = 0.098 * thickness
    r_thigh = 0.090 * thickness
    r_knee = 0.068 * thickness
    r_calf = 0.068 * thickness
    r_ankle = 0.049 * thickness

    leg_rings: list[tuple[Vector, float, float]] = [
        (Vector((-side * 0.010, 0.0, z_hip_top)), r_hip * 0.96, r_hip * 0.94),
        (Vector((0.0, -0.008, z_upper_thigh)), r_thigh * 1.04, r_thigh * 1.08),
        (Vector((x_knee * 0.6, -knee_fwd * 0.65, z_mid_thigh)), r_thigh * 0.92, r_thigh * 0.96),
        (Vector((x_knee, -knee_fwd, z_knee)), r_knee * 0.96, r_knee * 1.04),
        (Vector((x_foot * 0.85, -knee_fwd * 0.22, z_calf)), r_calf * 0.98, r_calf * 1.15),
        (Vector((x_foot, 0.010, z_boot_top)), r_ankle * 1.22, r_ankle * 1.20),
        (Vector((x_foot, 0.010, z_ankle)), r_ankle * 0.94, r_ankle * 0.96),
    ]

    def leg_profile(theta: float, t: float, idx: int) -> tuple[float, float]:
        sn = math.sin(theta)
        wrinkle = 1.0 + 0.052 * math.sin(theta * 3.0 + t * 11.0 + side)
        if idx == 4 and sn < 0.0:
            return (wrinkle, wrinkle * (1.0 + 0.18 * (-sn)))
        if idx == 3 and sn > 0.0:
            return (wrinkle * 0.96, wrinkle * (1.0 + 0.12 * sn))
        if idx == 5:
            # Baggy creased pant cuff resting over boot collar
            cuff = wrinkle * (1.0 + 0.08 * math.cos(theta * 4.0))
            return (cuff, cuff)
        return (wrinkle, wrinkle)

    add_lofted_tube(
        lb,
        leg_rings,
        mats["pants"],
        segments=8,
        cap_start=True,
        cap_end=True,
        cap_dome_start=0.032,
        smooth=True,
        ref_hint=Vector((0.0, -1.0, 0.0)),
        profile_fn=leg_profile,
        noise_amp=0.0045,
        noise_seed=111.0 + side * 9.0,
    )

    # Exposed bloody knee wound tearing through trouser leg (Ref Panel 1!)
    if torn_knee and variant in ("zombie-roamer", "zombie-sprinter"):
        add_smooth_lobe(
            lb,
            (x_knee, -knee_fwd - r_knee * 0.88, z_knee),
            (r_knee * 0.56, r_knee * 0.34, r_knee * 0.72),
            mats["gore_wet"],
            seg_u=5,
            seg_v=3,
            noise_amp=0.14,
            noise_seed=119.0 + side,
            smooth=True,
        )

    # Rugged Sculpted Work/Combat/Hazmat Boot
    boot_w = 0.060 * max(0.95, thickness * 0.96)
    boot_ankle_rings: list[tuple[Vector, float, float]] = [
        (Vector((x_foot, 0.010, z_boot_top + 0.014)), r_ankle * 1.20, r_ankle * 1.20),
        (Vector((x_foot, 0.006, z_ankle)), r_ankle * 1.08, r_ankle * 1.12),
        (
            Vector((x_foot, -0.018, z_sole_top + 0.036)),
            boot_w * 0.96,
            0.070 * max(0.95, thickness * 0.95),
        ),
    ]
    add_lofted_tube(
        lb,
        boot_ankle_rings,
        mats["leather"],
        segments=8,
        cap_start=True,
        cap_end=True,
        smooth=True,
        ref_hint=Vector((0.0, -1.0, 0.0)),
    )

    foot_len_fwd = 0.172 * max(0.95, thickness * 0.94)
    heel_y = 0.070 * max(0.95, thickness * 0.94)
    vamp_z = z_sole_top + 0.026
    vamp_rings: list[tuple[Vector, float, float]] = [
        (Vector((x_foot, heel_y, vamp_z + 0.012)), boot_w * 0.86, 0.042),
        (Vector((x_foot, 0.005, vamp_z + 0.024)), boot_w * 0.98, 0.050),
        (Vector((x_foot, -foot_len_fwd * 0.54, vamp_z + 0.009)), boot_w * 1.02, 0.038),
        (Vector((x_foot, -foot_len_fwd, vamp_z - 0.007)), boot_w * 0.58, 0.019),
    ]
    add_lofted_tube(
        lb,
        vamp_rings,
        mats["leather"],
        segments=8,
        cap_start=True,
        cap_end=True,
        cap_dome_end=0.018,
        smooth=True,
        ref_hint=Vector((0.0, 0.0, 1.0)),
    )

    # Thick flat boot sole sitting DEAD FLAT at local z = sole_z (world z = 0.0!)
    sole_pts_xy = [
        (x_foot - boot_w * 0.74, heel_y + 0.010),
        (x_foot + boot_w * 0.74, heel_y + 0.010),
        (x_foot + boot_w * 1.06, -foot_len_fwd * 0.48),
        (x_foot + boot_w * 0.86, -foot_len_fwd * 0.96),
        (x_foot, -foot_len_fwd * 1.09),
        (x_foot - boot_w * 0.86, -foot_len_fwd * 0.96),
        (x_foot - boot_w * 1.06, -foot_len_fwd * 0.48),
    ]
    tmp_s = bmesh.new()
    bot_verts = [tmp_s.verts.new((px, py, sole_z)) for px, py in sole_pts_xy]
    top_verts = [
        tmp_s.verts.new((px * 0.99 + x_foot * 0.01, py * 0.99, z_sole_top)) for px, py in sole_pts_xy
    ]
    n_p = len(sole_pts_xy)
    bc = tmp_s.verts.new((x_foot, -foot_len_fwd * 0.35, sole_z))
    tc = tmp_s.verts.new((x_foot, -foot_len_fwd * 0.35, z_sole_top))
    for i in range(n_p):
        ni = (i + 1) % n_p
        tmp_s.faces.new((bot_verts[ni], bot_verts[i], bc))
        tmp_s.faces.new((top_verts[i], top_verts[ni], tc))
        tmp_s.faces.new((bot_verts[i], bot_verts[ni], top_verts[ni], top_verts[i]))
    lb.merge_closed(tmp_s, mats["leather"], smooth=False)

    return lb.build_object(
        bpy,
        name,
        location=hip_pivot,
        parent=None,
    )


# ---------------------------------------------------------------------------
# Sculpted Anatomical Torso, Collar Veins, Obsidian Sludge & Special Gear
# ---------------------------------------------------------------------------


def build_torso_object(
    bpy: Any,
    body_pivot: Any,
    mats: dict[str, Any],
    *,
    variant: str,
    torso_height: float = 0.66,
    hunch_fwd: float = 0.075,
    chest_w: float = 0.215,
    chest_d: float = 0.145,
    waist_w: float = 0.158,
    waist_d: float = 0.120,
    belly_bulge: float = 0.0,
) -> Any:
    """Build seamless hunched torso, tattered clothing/hazmat, glowing collar veins & mutations.

    Local origin `(0, 0, 0)` is `BodyPivot` (pelvis/hip center).
    """
    tb = MultiMatBMesh(mats, tiling_uv_scale=1.65)

    def torso_y(t: float) -> float:
        return -hunch_fwd * (t ** 1.45)

    # 1. Seamless Outer Draped Tattered Shirt/Hoodie/Hazmat Torso Shell
    shirt_rings: list[tuple[Vector, float, float]] = [
        (
            Vector((0.0, 0.008, -0.044 if variant != "zombie-nuker" else -0.064)),
            waist_w * (1.16 if variant != "zombie-nuker" else 1.06),
            waist_d * (1.14 if variant != "zombie-nuker" else 1.06),
        ),
        (Vector((0.0, 0.004, 0.048)), waist_w * 1.14, waist_d * 1.14),
        (
            Vector((0.0, torso_y(0.24) - belly_bulge * 0.45, torso_height * 0.24)),
            waist_w * (1.06 + belly_bulge * 1.9),
            waist_d * (1.06 + belly_bulge * 2.5),
        ),
        (
            Vector((0.0, torso_y(0.48) - belly_bulge * 0.28, torso_height * 0.48)),
            chest_w * (0.98 + belly_bulge * 1.05),
            chest_d * (1.06 + belly_bulge * 1.8),
        ),
        (Vector((0.0, torso_y(0.72), torso_height * 0.72)), chest_w * 1.14, chest_d * 1.15),
        (Vector((0.0, torso_y(0.90), torso_height * 0.90)), chest_w * 0.96, chest_d * 0.94),
        (Vector((0.0, torso_y(1.00), torso_height * 1.01)), 0.072, 0.072),
    ]

    def shirt_profile(theta: float, t: float, idx: int) -> tuple[float, float]:
        st = math.sin(theta)
        ct = math.cos(theta)
        wrinkle = 1.0 + 0.040 * math.sin(theta * 3.0 + t * 9.0)
        mx = wrinkle
        my = wrinkle
        if idx == 0:
            hem = 1.0 + 0.09 * math.sin(theta * 5.0 + 0.7)
            return (hem, hem)
        if 0.48 < t < 0.92 and st < -0.25:
            hump = 0.26 if variant in ("zombie-nuker", "zombie-spitter") else 0.15
            my += hump * (-st)
        if 0.30 < t < 0.88 and st > 0.40:
            chest_win = math.exp(-((t - 0.60) / 0.24) ** 2) * ((st - 0.40) / 0.60)
            my -= 0.14 * chest_win
        if 0.75 < t < 0.94 and abs(ct) > 0.5:
            mx += 0.06 * abs(ct)
        return (mx, my)

    torso_cloth_mat = mats.get("cloth_torso", mats.get("cloth", mats["flesh"]))
    torso_base_mat = mats["flesh"] if variant == "zombie-nuker" else torso_cloth_mat
    add_lofted_tube(
        tb,
        shirt_rings,
        torso_base_mat,
        segments=12,
        cap_start=True,
        cap_end=True,
        cap_dome_start=0.0 if variant != "zombie-nuker" else 0.024,
        smooth=True,
        ref_hint=Vector((0.0, -1.0, 0.0)),
        profile_fn=shirt_profile,
        noise_amp=0.006 if variant != "zombie-nuker" else 0.010,
        noise_seed=201.0,
    )

    if variant in ("zombie-roamer", "zombie-sprinter"):
        belt_rings: list[tuple[Vector, float, float]] = [
            (Vector((0.0, -0.002, 0.074)), waist_w * 1.16, waist_d * 1.15),
            (Vector((0.0, -0.006, 0.114)), waist_w * 1.15, waist_d * 1.14),
        ]
        add_lofted_tube(tb, belt_rings, mats["leather"], segments=8, smooth=False)

    # 2. Torn Collar / Hood Framing the Open Chest Cavity
    collar_z = torso_height * 0.92
    collar_y = torso_y(0.92)
    if variant == "zombie-sprinter":
        hood_pts = [
            (Vector((-0.118, collar_y - 0.052, collar_z - 0.018)), 0.034, 0.028),
            (Vector((-0.128, collar_y + 0.044, collar_z + 0.020)), 0.044, 0.036),
            (Vector((0.0, collar_y + 0.118, collar_z + 0.034)), 0.054, 0.044),
            (Vector((0.128, collar_y + 0.044, collar_z + 0.020)), 0.044, 0.036),
            (Vector((0.118, collar_y - 0.052, collar_z - 0.018)), 0.034, 0.028),
        ]
        add_lofted_tube(
            tb, hood_pts, torso_cloth_mat, segments=6, smooth=True, ref_hint=Vector((0.0, 0.0, 1.0))
        )
    elif variant in ("zombie-roamer", "zombie-spitter"):
        collar_pts = [
            (Vector((-0.104, collar_y - 0.058, collar_z - 0.012)), 0.026, 0.018),
            (Vector((-0.108, collar_y + 0.034, collar_z + 0.018)), 0.030, 0.022),
            (Vector((0.0, collar_y + 0.095, collar_z + 0.024)), 0.032, 0.024),
            (Vector((0.108, collar_y + 0.034, collar_z + 0.018)), 0.030, 0.022),
            (Vector((0.104, collar_y - 0.058, collar_z - 0.012)), 0.026, 0.018),
        ]
        add_lofted_tube(
            tb, collar_pts, torso_cloth_mat, segments=6, smooth=True, ref_hint=Vector((0.0, 0.0, 1.0))
        )

    if variant != "zombie-nuker":
        for side in (-1.0, 1.0):
            lapel_pts = [
                (
                    Vector((side * (chest_w * 0.42), torso_y(0.86) - chest_d * 0.90, torso_height * 0.86)),
                    0.023,
                    0.015,
                ),
                (
                    Vector((side * (chest_w * 0.56), torso_y(0.66) - chest_d * 1.04, torso_height * 0.66)),
                    0.027,
                    0.016,
                ),
                (
                    Vector((side * (chest_w * 0.30), torso_y(0.24) - chest_d * 0.94, torso_height * 0.24)),
                    0.019,
                    0.013,
                ),
            ]
            add_lofted_tube(tb, lapel_pts, torso_cloth_mat, segments=5, smooth=True)

    # 3. Signature Glowing Arterial Crimson Collar / Clavicle Sludge Veins (ALL 4 ARCHETYPES!)
    #    Matches ref-horde-specials.png Panel 6 bright red V-neck/collar arterial glow!
    chest_y_top = torso_y(0.88) - chest_d * (0.98 + belly_bulge * 0.85)
    for side in (-1.0, 1.0):
        clav_pts = [
            (Vector((side * 0.028, chest_y_top - 0.008, torso_height * 0.78)), 0.014, 0.011),
            (
                Vector(
                    (
                        side * (chest_w * 0.42),
                        torso_y(0.88) - chest_d * 0.88,
                        torso_height * 0.88,
                    )
                ),
                0.016,
                0.012,
            ),
            (
                Vector(
                    (
                        side * (chest_w * 0.74),
                        torso_y(0.90) - chest_d * 0.35,
                        torso_height * 0.91,
                    )
                ),
                0.014,
                0.011,
            ),
            (
                Vector((side * (chest_w * 0.52), torso_y(0.92) + chest_d * 0.48, torso_height * 0.93)),
                0.011,
                0.009,
            ),
        ]
        add_lofted_tube(
            tb,
            clav_pts,
            mats["collar_vein"],
            segments=5,
            cap_start=True,
            cap_end=True,
            smooth=True,
            ref_hint=Vector((0.0, 0.0, 1.0)),
        )
        # Branching arterial fissure running down upper sternum edge
        branch_pts = [
            (Vector((side * 0.032, chest_y_top - 0.006, torso_height * 0.79)), 0.012, 0.009),
            (
                Vector(
                    (
                        side * (chest_w * 0.32),
                        torso_y(0.68) - chest_d * (1.06 + belly_bulge * 1.15),
                        torso_height * 0.68,
                    )
                ),
                0.011,
                0.008,
            ),
        ]
        add_lofted_tube(tb, branch_pts, mats["collar_vein"], segments=4, smooth=True)

    # 4. Ruptured Bloody Chest Cavity + Exposed Anatomical Ribcage Arches
    chest_z_mid = torso_height * 0.58
    chest_y_front = torso_y(0.58) - chest_d * (0.98 + belly_bulge * 1.35)

    add_smooth_lobe(
        tb,
        (0.0, chest_y_front + 0.022, chest_z_mid),
        (chest_w * 0.56, 0.048, torso_height * 0.27),
        mats["gore_wet"],
        seg_u=6,
        seg_v=4,
        noise_amp=0.14,
        noise_seed=210.0,
    )
    add_smooth_lobe(
        tb,
        (-0.024, chest_y_front + 0.008, chest_z_mid - 0.048),
        (chest_w * 0.36, 0.032, 0.072),
        mats["gore_wet"],
        seg_u=5,
        seg_v=3,
        noise_amp=0.18,
        noise_seed=215.0,
    )

    num_ribs = 4
    rib_span_w = chest_w * (0.96 if variant == "zombie-nuker" else 0.66)
    for ir in range(num_ribs):
        t_r = ir / max(1, num_ribs - 1)
        rz = torso_height * (0.40 + t_r * 0.36)
        ry_f = torso_y(0.40 + t_r * 0.36) - chest_d * (1.14 + belly_bulge * 1.35)
        ry_b = torso_y(0.40 + t_r * 0.36) - chest_d * 0.25
        r_width = rib_span_w * (0.86 + 0.16 * math.sin(t_r * math.pi))
        r_thick = 0.014 if variant == "zombie-nuker" else 0.0115
        for side in (-1.0, 1.0):
            gap = 0.30 if variant == "zombie-nuker" else (0.16 if (ir == 1 and side > 0) else 0.08)
            add_rib_arch(
                tb,
                side,
                rz,
                ry_f,
                r_width,
                ry_b,
                r_thick,
                mats["bone"],
                broken_gap=gap,
            )

    if variant != "zombie-nuker":
        sternum_pts = [
            (Vector((0.0, chest_y_front + 0.004, torso_height * 0.54)), 0.015, 0.011),
            (Vector((0.0, torso_y(0.84) - chest_d * 0.86, torso_height * 0.84)), 0.024, 0.013),
        ]
        add_lofted_tube(tb, sternum_pts, mats["bone"], segments=4, smooth=True)

    # 5. Organic Glossy Obsidian-Black Sludge Crust Gripping Shoulders/Chest + Variant Gear
    if variant == "zombie-roamer":
        # Dripping glossy obsidian sludge crust gripping left shoulder & upper chest (Ref Panel 1)
        for loc_c, sc_c, sd_c in (
            ((-0.145, torso_y(0.84) + 0.015, torso_height * 0.86), (0.092, 0.082, 0.068), 11.2),
            ((0.130, torso_y(0.82) + 0.045, torso_height * 0.82), (0.076, 0.072, 0.062), 12.6),
            ((-0.075, chest_y_front + 0.006, torso_height * 0.74), (0.064, 0.036, 0.068), 14.1),
            ((0.045, torso_y(0.76) + chest_d * 0.90, torso_height * 0.76), (0.086, 0.054, 0.092), 15.5),
        ):
            add_smooth_lobe(
                tb,
                loc_c,
                sc_c,
                mats["obsidian"],
                seg_u=6,
                seg_v=4,
                noise_amp=0.22,
                noise_seed=sd_c,
                smooth=True,
            )
        # Accent erupted sludge spikes
        for b_p, d_p, ln_p, rd_p, sd_p in (
            ((-0.155, torso_y(0.84) + 0.02, torso_height * 0.87), (-0.52, 0.18, 0.84), 0.125, 0.022, 1.2),
            ((-0.200, torso_y(0.80) + 0.02, torso_height * 0.82), (-0.78, 0.22, 0.58), 0.100, 0.018, 2.4),
            ((0.120, torso_y(0.76) + chest_d * 0.88, torso_height * 0.76), (0.42, 0.78, 0.46), 0.105, 0.019, 6.0),
        ):
            add_crystal_shard(tb, b_p, d_p, ln_p, rd_p, mats["obsidian"], sides=4, seed=sd_p)

    elif variant == "zombie-sprinter":
        # Wet obsidian sludge mantle gripping trapezius & fierce jagged dorsal spine ridge
        add_smooth_lobe(
            tb,
            (0.0, torso_y(0.76) + chest_d * 0.86, torso_height * 0.76),
            (chest_w * 0.72, 0.062, 0.145),
            mats["obsidian"],
            seg_u=7,
            seg_v=4,
            noise_amp=0.22,
            noise_seed=29.2,
            smooth=True,
        )
        for k in range(5):
            tz = 0.48 + k * 0.095
            zy = torso_y(tz) + chest_d * 0.96
            zz = torso_height * tz
            ln = 0.145 + 0.035 * math.sin(k * 0.9)
            add_crystal_shard(
                tb,
                (0.016 * math.sin(k * 2.1), zy, zz),
                (0.10 * math.sin(k * 1.9), 0.78, 0.62),
                ln,
                0.022,
                mats["obsidian"],
                sides=4,
                seed=30.0 + k * 1.7,
            )
        for side in (-1.0, 1.0):
            add_crystal_shard(
                tb,
                (side * 0.155, torso_y(0.82) + 0.03, torso_height * 0.84),
                (side * 0.52, 0.48, 0.70),
                0.150,
                0.022,
                mats["obsidian"],
                sides=4,
                seed=45.0 + side,
            )

    elif variant == "zombie-nuker":
        # Organic obsidian shoulder armor & ruptured visceral nest cradling the giant NukerSac orb
        for side in (-1.0, 1.0):
            add_smooth_lobe(
                tb,
                (side * 0.21, torso_y(0.84) + 0.02, torso_height * 0.84),
                (0.115, 0.105, 0.088),
                mats["obsidian"],
                seg_u=6,
                seg_v=4,
                noise_amp=0.22,
                noise_seed=50.0 + side,
                smooth=True,
            )
        nuker_carapace = [
            ((-0.24, torso_y(0.84) + 0.04, torso_height * 0.84), (-0.52, 0.22, 0.82), 0.22, 0.044, 51.0),
            ((0.25, torso_y(0.84) + 0.04, torso_height * 0.84), (0.55, 0.24, 0.80), 0.24, 0.046, 53.7),
            ((0.28, torso_y(0.74) + 0.06, torso_height * 0.74), (0.82, 0.32, 0.48), 0.18, 0.036, 55.1),
            ((-0.27, torso_y(0.74) + 0.06, torso_height * 0.74), (-0.80, 0.34, 0.48), 0.17, 0.035, 52.3),
        ]
        for b_p, d_p, ln_p, rd_p, sd_p in nuker_carapace:
            add_crystal_shard(tb, b_p, d_p, ln_p, rd_p, mats["obsidian"], sides=4, seed=sd_p)

        # Visceral crimson nest tissue behind the towering bio-orb
        add_smooth_lobe(
            tb,
            (0.0, torso_y(0.74) + chest_d * 0.92, torso_height * 0.76),
            (chest_w * 0.68, 0.090, 0.165),
            mats["gore_wet"],
            seg_u=6,
            seg_v=4,
            noise_amp=0.18,
            noise_seed=61.0,
            smooth=True,
        )

    elif variant == "zombie-spitter":
        # SKUNK-INSPIRED HAZMAT GEAR: Twin pressurized dark-charcoal back canisters + straps + hose!
        can_mat = mats["canister"]
        back_y = torso_y(0.62) + chest_d * 1.18

        # Backpack mounting plate hugging upper hazmat back
        plate_rings = [
            (Vector((0.0, back_y - 0.036, torso_height * 0.32)), 0.138, 0.028),
            (Vector((0.0, back_y - 0.024, torso_height * 0.82)), 0.145, 0.028),
        ]
        add_lofted_tube(tb, plate_rings, can_mat, segments=6, smooth=False)

        # Twin pressurized vertical chemical canisters (+ domed ends + top valve collars)
        for side in (-1.0, 1.0):
            cx = side * 0.084
            cy = back_y + 0.036
            tank_rings = [
                (Vector((cx, cy, torso_height * 0.30)), 0.064, 0.064),
                (Vector((cx, cy + 0.008, torso_height * 0.56)), 0.068, 0.068),
                (Vector((cx, cy + 0.016, torso_height * 0.84)), 0.066, 0.066),
            ]
            add_lofted_tube(
                tb,
                tank_rings,
                can_mat,
                segments=10,
                cap_start=True,
                cap_end=True,
                cap_dome_start=0.044,
                cap_dome_end=0.048,
                smooth=True,
                ref_hint=Vector((0.0, -1.0, 0.0)),
            )
            # Valve neck & pressure regulator cap atop each canister
            valve_rings = [
                (Vector((cx, cy + 0.018, torso_height * 0.89)), 0.028, 0.028),
                (Vector((cx, cy + 0.020, torso_height * 0.99)), 0.024, 0.024),
            ]
            add_lofted_tube(tb, valve_rings, can_mat, segments=8, smooth=False)

            # Dark harness shoulder strap wrapping over yellow hazmat shoulders (strong contrast!)
            strap_pts = [
                (Vector((side * 0.088, back_y - 0.010, torso_height * 0.82)), 0.024, 0.014),
                (Vector((side * 0.118, torso_y(0.92) + 0.010, torso_height * 0.95)), 0.024, 0.014),
                (Vector((side * 0.114, torso_y(0.76) - chest_d * 1.12, torso_height * 0.74)), 0.022, 0.013),
                (Vector((side * 0.098, torso_y(0.32) - waist_d * 1.14, torso_height * 0.30)), 0.022, 0.013),
            ]
            add_lofted_tube(
                tb, strap_pts, can_mat, segments=5, smooth=True, ref_hint=Vector((0.0, 0.0, 1.0))
            )

        # Horizontal waist harness belt clamping the hazmat suit & canister rig
        belt_rings = [
            (Vector((0.0, torso_y(0.24), torso_height * 0.22)), waist_w * 1.18, waist_d * 1.18),
            (Vector((0.0, torso_y(0.28), torso_height * 0.29)), waist_w * 1.17, waist_d * 1.17),
        ]
        add_lofted_tube(tb, belt_rings, can_mat, segments=10, smooth=False)

        # Curved pressurized feed hose looping from right tank valve over shoulder into glowing chest sac!
        hose_pts = [
            (Vector((0.084, back_y + 0.020, torso_height * 0.96)), 0.019, 0.019),
            (Vector((0.150, back_y - 0.025, torso_height * 1.04)), 0.018, 0.018),
            (Vector((0.165, torso_y(0.90) - 0.030, torso_height * 0.96)), 0.018, 0.018),
            (Vector((0.115, torso_y(0.84) - chest_d * 1.10, torso_height * 0.84)), 0.018, 0.018),
            (Vector((0.045, chest_y_front - 0.012, torso_height * 0.76)), 0.017, 0.017),
        ]
        add_lofted_tube(tb, hose_pts, can_mat, segments=6, smooth=True, ref_hint=Vector((0.0, 0.0, 1.0)))

        # Glossy obsidian sludge crust gripping shoulders + glowing ruptured chest acid sac bulge
        add_smooth_lobe(
            tb,
            (-0.140, torso_y(0.82) + 0.015, torso_height * 0.86),
            (0.072, 0.064, 0.056),
            mats["obsidian"],
            seg_u=6,
            seg_v=4,
            noise_amp=0.20,
            noise_seed=74.2,
            smooth=True,
        )
        add_smooth_lobe(
            tb,
            (0.0, chest_y_front - 0.018, torso_height * 0.66),
            (0.076, 0.068, 0.078),
            mats["acid_sac"],
            seg_u=6,
            seg_v=4,
            noise_amp=0.14,
            noise_seed=78.9,
            smooth=True,
        )

    return tb.build_object(bpy, "Torso", location=(0.0, 0.0, 0.0), parent=body_pivot)


# ---------------------------------------------------------------------------
# Dedicated NukerSac Oversized Tendril-Caged Crimson Bio-Orb Builder
# ---------------------------------------------------------------------------


def build_nuker_sac(
    bpy: Any,
    body_pivot: Any,
    sac_pivot: tuple[float, float, float],
    mats: dict[str, Any],
) -> Any:
    """Build Ref Panel 2 oversized tendril-caged glowing crimson bio-orb (`NukerSac`).

    Local origin `(0, 0, 0)` is centered on the ruptured chest (`(0, -0.18, 0.34)` in BodyPivot).
    Features:
      1. A towering oversized spherical crimson/pink-white bio-orb swelling high over the
         hunched shoulders/upper-back (unmistakable silhouette from 40m in all 360 degrees!).
      2. A bulging secondary ruptured chest bio-orb erupting through the front ribcage.
      3. Glossy obsidian-black curved tendril cage ribs & thorny filaments gripping both orbs!
    """
    nb = MultiMatBMesh(mats, atlas="glow")

    # 1. Proportionally refined glowing crimson bio-orb nestled over hunched shoulders/upper-back
    #    Trimmed from hero_r = 0.295 down to 0.215 so the Nuker's hunched head, jaw, and broken
    #    ribcage read menacingly alongside the tendril-caged bio-orb (Ref Panel 2!)
    hero_c = Vector((-0.02, 0.22, 0.34))
    hero_r = 0.215
    add_smooth_lobe(
        nb,
        tuple(hero_c),
        (hero_r * 1.05, hero_r * 0.98, hero_r * 1.02),
        mats["magma_sac"],
        seg_u=14,
        seg_v=10,
        noise_amp=0.055,
        noise_seed=1.7,
        smooth=True,
    )
    # Subsidiary volatile blister lobes hugging the refined bio-orb equator
    for dx, dy, dz, sr, sd in (
        (-0.145, -0.045, 0.058, 0.084, 2.4),
        (0.152, -0.038, 0.044, 0.080, 3.8),
        (0.015, 0.138, 0.030, 0.090, 5.1),
        (-0.088, 0.116, -0.088, 0.074, 6.5),
    ):
        add_smooth_lobe(
            nb,
            (hero_c.x + dx, hero_c.y + dy, hero_c.z + dz),
            (sr, sr * 0.95, sr * 0.98),
            mats["magma_sac"],
            seg_u=7,
            seg_v=5,
            noise_amp=0.10,
            noise_seed=sd,
            smooth=True,
        )

    # 2. Refined (~0.82x) front chest bio-orb erupting forward between broken ribs!
    chest_c = Vector((0.0, -0.050, 0.016))
    add_smooth_lobe(
        nb,
        tuple(chest_c),
        (0.144, 0.118, 0.140),
        mats["magma_sac"],
        seg_u=10,
        seg_v=7,
        noise_amp=0.08,
        noise_seed=9.3,
        smooth=True,
    )
    for loc_l, sc_l, sd_l in (
        ((-0.090, -0.030, 0.056), (0.075, 0.068, 0.076), 11.1),
        ((0.092, -0.032, 0.055), (0.076, 0.070, 0.078), 12.7),
        ((0.0, -0.080, -0.072), (0.086, 0.075, 0.072), 14.3),
    ):
        add_smooth_lobe(
            nb,
            loc_l,
            sc_l,
            mats["magma_sac"],
            seg_u=6,
            seg_v=4,
            noise_amp=0.11,
            noise_seed=sd_l,
            smooth=True,
        )

    # 3. Glossy Obsidian-Black Curved Tendril Cage Ribs Wrapping Both Bio-Orbs (Ref Panel 2!)
    #    8 meridian/oblique organic ribs + 2 equatorial strangle-tendrils + thorny spikes
    rib_angles = [
        (0.0, 0.15),
        (0.78, -0.18),
        (1.57, 0.22),
        (2.35, -0.14),
        (3.14, 0.16),
        (3.92, -0.20),
        (4.71, 0.18),
        (5.50, -0.16),
    ]
    for idx_r, (az, skew) in enumerate(rib_angles):
        pts: list[tuple[Vector, float, float]] = []
        steps = 6
        for k in range(steps):
            u = k / (steps - 1)
            phi = -0.36 * math.pi + u * (0.78 * math.pi)  # bottom anchor -> crest crown
            ang = az + math.sin(u * math.pi) * skew
            rad = hero_r * (1.035 + 0.025 * math.sin(u * math.pi * 2.0 + idx_r))
            px = hero_c.x + rad * math.cos(phi) * math.cos(ang) * 1.05
            py = hero_c.y + rad * math.cos(phi) * math.sin(ang) * 0.98
            pz = hero_c.z + rad * math.sin(phi) * 1.02
            thick = 0.016 * (1.15 - 0.50 * abs(u - 0.45))
            pts.append((Vector((px, py, pz)), thick, thick * 0.78))
        add_lofted_tube(
            nb,
            pts,
            mats["obsidian_glow"],
            segments=4,
            cap_start=True,
            cap_end=True,
            smooth=True,
            ref_hint=Vector((0.0, 0.0, 1.0)),
        )
        # Sharp obsidian thorn sprouting outward off alternating cage ribs
        if idx_r % 2 == 0:
            mid_pt = pts[3][0]
            out_dir = (mid_pt - hero_c).normalized()
            add_crystal_shard(
                nb,
                tuple(mid_pt),
                tuple(out_dir),
                0.068,
                0.012,
                mats["obsidian_glow"],
                sides=4,
                seed=150.0 + idx_r * 2.3,
            )

    # 2 oblique equatorial obsidian tendril bands strapping the towering bio-orb
    for tilt_x, tilt_y, z_off in ((0.28, -0.22, 0.03), (-0.24, 0.30, -0.04)):
        band_rot = Euler((tilt_x, tilt_y, 0.0), "XYZ").to_matrix()
        band_pts: list[tuple[Vector, float, float]] = []
        n_seg = 10
        for k in range(n_seg + 1):
            th = (2.0 * math.pi * k) / n_seg
            local_p = Vector(
                (
                    math.cos(th) * hero_r * 1.06,
                    math.sin(th) * hero_r * 1.01,
                    z_off + 0.016 * math.sin(th * 3.0),
                )
            )
            world_p = hero_c + (band_rot @ local_p)
            thick = 0.014 + 0.003 * math.sin(th * 2.0)
            band_pts.append((world_p, thick, thick * 0.80))
        add_lofted_tube(
            nb,
            band_pts,
            mats["obsidian_glow"],
            segments=4,
            cap_start=False,
            cap_end=False,
            smooth=True,
            ref_hint=Vector((0.0, 0.0, 1.0)),
        )

    # 3 curving obsidian cage tendrils clasping the refined front chest bio-orb
    for side in (-1.0, 0.0, 1.0):
        c_pts = [
            (Vector((side * 0.115, 0.015, -0.115)), 0.014, 0.011),
            (Vector((side * 0.082, -0.152, -0.016)), 0.015, 0.012),
            (Vector((side * 0.066, -0.136, 0.098)), 0.013, 0.010),
            (Vector((side * 0.042, -0.016, 0.148)), 0.011, 0.009),
        ]
        add_lofted_tube(
            nb,
            c_pts,
            mats["obsidian_glow"],
            segments=4,
            cap_start=True,
            cap_end=True,
            smooth=True,
            ref_hint=Vector((0.0, -1.0, 0.0)),
        )

    return nb.build_object(bpy, "NukerSac", location=sac_pivot, parent=body_pivot)


# ---------------------------------------------------------------------------
# Variant Material Palettes (2-3 UV-Atlas PBR Materials per Species!)
# ---------------------------------------------------------------------------


def build_palette(bpy: Any, variant: str) -> dict[str, Any]:
    """Pack each zombie archetype into 1 crisp UV-atlas PBR material + 1 emissive glow material.

    `zombie-roamer` additionally preserves its dedicated tiling `TatteredFlannel` material on
    `Torso` so `entities3d.ts` can swap olive/crimson/denim plaid shirts with zero visual bleed.
    """
    vein_srgb = hex_srgb("#E61E2A")

    if variant == "zombie-roamer":
        # 3 materials: RoamerAtlas (512x512), TatteredFlannel (256x256 Torso), RoamerGlow (Eyes)
        skin_a, _skin_r, skin_b = pbr.gen_zombie_skin_maps(size=256, seed=11, blood_amount=0.44)
        skin_a = _lift_albedo(_tint_rgb(skin_a, (1.04, 1.00, 0.96)), gain=1.36, lift=0.05)

        flannel_a, _flannel_r, flannel_b = pbr.gen_plaid_flannel_maps(
            size=256,
            seed=21,
            primary=(0.64, 0.56, 0.28),
            secondary=(0.30, 0.25, 0.18),
            blood=0.36,
        )
        flannel_a = _lift_albedo(flannel_a, gain=1.32, lift=0.04)

        denim_a, _denim_r, denim_b = pbr.gen_fabric_denim_maps(
            size=256, seed=31, base=(0.32, 0.44, 0.58), mud=0.44
        )
        denim_a = _lift_albedo(denim_a, gain=1.34, lift=0.04)
        denim_a = _overlay_blood_or_slime(denim_a, 32, (0.52, 0.05, 0.06), 0.34)

        obs_a, obs_b = _gen_wet_obsidian_sludge_maps(size=128, seed=61, vein_color=(0.86, 0.10, 0.14))
        bone_a, _bone_r, _bone_b = pbr.gen_stained_bone_maps(size=128, seed=71, blood=0.42)
        bone_a = _lift_albedo(bone_a, gain=1.18, lift=0.04)
        gore_a, _gore_r, _gore_b = pbr.gen_organic_pustule_maps(
            size=128, seed=87, core=(0.74, 0.06, 0.08), dark=(0.20, 0.02, 0.025)
        )
        boot_a, _boot_r, _boot_b = pbr.gen_fabric_denim_maps(
            size=128, seed=49, base=(0.28, 0.21, 0.16), mud=0.52
        )
        boot_a = _lift_albedo(boot_a, gain=1.30, lift=0.03)

        atlas = AtlasBuilder(512, 512)
        atlas.place_tile("flesh", 0, 0, 256, 256, skin_a, roughness=0.58, bump=skin_b, pad_px=10)
        atlas.place_tile("pants", 0, 256, 256, 256, denim_a, roughness=0.84, bump=denim_b, pad_px=10)
        atlas.place_tile(
            "cloth",
            256,
            0,
            128,
            128,
            _downsample_2x(flannel_a),
            roughness=0.82,
            bump=_downsample_2x(flannel_b),
            pad_px=8,
        )
        atlas.place_tile(
            "obsidian", 256, 128, 128, 128, obs_a, roughness=0.16, metallic=0.12, bump=obs_b, pad_px=8
        )
        atlas.place_tile("bone", 384, 0, 128, 128, bone_a, roughness=0.44, pad_px=8)
        atlas.place_tile("leather", 384, 128, 128, 128, boot_a, roughness=0.68, pad_px=8)
        atlas.place_tile("gore_wet", 256, 256, 128, 128, gore_a, roughness=0.14, pad_px=8)
        atlas.place_tile(
            "collar_vein", 256, 384, 128, 128, vein_srgb, roughness=0.18, emit=vein_srgb, pad_px=10
        )

        body_mat, body_rects = atlas.build(
            "RoamerAtlas", bump_strength=0.38, emit_strength=2.6, jpeg_quality=76
        )
        torso_flannel_mat = pbr.make_pbr_textured_material(
            "TatteredFlannel",
            flannel_a,
            bump_map=flannel_b,
            bump_strength=0.35,
            roughness=0.82,
            jpeg_quality=78,
        )
        glow_mat = make_material(
            bpy,
            "RoamerGlow",
            "#F9AB06",
            roughness=0.10,
            emission_hex="#FF7A00",
            emission_strength=6.5,
        )

        return {
            "_body_mat": body_mat,
            "_body_rects": body_rects,
            "_glow_mat": glow_mat,
            "_glow_rects": {},
            "flesh": "flesh",
            "gore_wet": "gore_wet",
            "bone": "bone",
            "cloth": "cloth",
            "cloth_torso": torso_flannel_mat,
            "pants": "pants",
            "leather": "leather",
            "obsidian": "obsidian",
            "collar_vein": "collar_vein",
            "eye_glow": glow_mat,
        }

    if variant == "zombie-sprinter":
        # 2 materials: SprinterAtlas (512x512), SprinterGlow (Eyes)
        skin_a, _skin_r, skin_b = pbr.gen_zombie_skin_maps(size=256, seed=13, blood_amount=0.60)
        skin_a = _lift_albedo(_tint_rgb(skin_a, (1.02, 0.94, 0.92)), gain=1.38, lift=0.05)

        hoodie_a, _hoodie_r, hoodie_b = pbr.gen_fabric_denim_maps(
            size=256, seed=33, base=(0.30, 0.24, 0.26), mud=0.28
        )
        hoodie_a = _lift_albedo(hoodie_a, gain=1.32, lift=0.035)
        hoodie_a = _overlay_blood_or_slime(hoodie_a, 34, (0.62, 0.05, 0.07), 0.54)

        pants_a, _pants_r, _pants_b = pbr.gen_fabric_denim_maps(
            size=128, seed=35, base=(0.24, 0.27, 0.32), mud=0.44
        )
        pants_a = _lift_albedo(pants_a, gain=1.34, lift=0.035)

        obs_a, obs_b = _gen_wet_obsidian_sludge_maps(size=128, seed=63, vein_color=(0.90, 0.12, 0.14))
        bone_a, _bone_r, _bone_b = pbr.gen_stained_bone_maps(size=128, seed=73, blood=0.50)
        bone_a = _lift_albedo(bone_a, gain=1.18, lift=0.04)
        gore_a, _gore_r, _gore_b = pbr.gen_organic_pustule_maps(
            size=128, seed=88, core=(0.78, 0.06, 0.08), dark=(0.22, 0.02, 0.025)
        )
        boot_a, _boot_r, _boot_b = pbr.gen_fabric_denim_maps(
            size=128, seed=50, base=(0.24, 0.19, 0.17), mud=0.48
        )
        boot_a = _lift_albedo(boot_a, gain=1.28, lift=0.03)

        atlas = AtlasBuilder(512, 512)
        atlas.place_tile("flesh", 0, 0, 256, 256, skin_a, roughness=0.54, bump=skin_b, pad_px=10)
        atlas.place_tile("cloth", 0, 256, 256, 256, hoodie_a, roughness=0.78, bump=hoodie_b, pad_px=10)
        atlas.place_tile("pants", 256, 0, 128, 128, pants_a, roughness=0.84, pad_px=8)
        atlas.place_tile(
            "obsidian", 256, 128, 128, 128, obs_a, roughness=0.15, metallic=0.14, bump=obs_b, pad_px=8
        )
        atlas.place_tile("bone", 384, 0, 128, 128, bone_a, roughness=0.44, pad_px=8)
        atlas.place_tile("leather", 384, 128, 128, 128, boot_a, roughness=0.68, pad_px=8)
        atlas.place_tile("gore_wet", 256, 256, 128, 128, gore_a, roughness=0.14, pad_px=8)
        atlas.place_tile(
            "collar_vein", 256, 384, 128, 128, vein_srgb, roughness=0.18, emit=vein_srgb, pad_px=10
        )

        body_mat, body_rects = atlas.build(
            "SprinterAtlas", bump_strength=0.38, emit_strength=2.6, jpeg_quality=76
        )
        glow_mat = make_material(
            bpy,
            "SprinterGlow",
            "#F9AB06",
            roughness=0.10,
            emission_hex="#FF5A0A",
            emission_strength=6.8,
        )

        return {
            "_body_mat": body_mat,
            "_body_rects": body_rects,
            "_glow_mat": glow_mat,
            "_glow_rects": {},
            "flesh": "flesh",
            "gore_wet": "gore_wet",
            "bone": "bone",
            "cloth": "cloth",
            "pants": "pants",
            "leather": "leather",
            "obsidian": "obsidian",
            "collar_vein": "collar_vein",
            "eye_glow": glow_mat,
        }

    if variant == "zombie-nuker":
        # 2 materials: NukerAtlas (512x512 body), NukerGlow (512x256 NukerSac + Eyes)
        skin_a, _skin_r, skin_b = pbr.gen_zombie_skin_maps(size=256, seed=15, blood_amount=0.56)
        skin_a = _lift_albedo(_tint_rgb(skin_a, (1.02, 0.90, 0.88)), gain=1.38, lift=0.05)

        pants_a, _pants_r, _pants_b = pbr.gen_fabric_denim_maps(
            size=256, seed=36, base=(0.26, 0.25, 0.24), mud=0.46
        )
        pants_a = _lift_albedo(pants_a, gain=1.34, lift=0.035)

        obs_a, obs_b = _gen_wet_obsidian_sludge_maps(size=256, seed=65, vein_color=(0.90, 0.12, 0.16))
        bone_a, _bone_r, _bone_b = pbr.gen_stained_bone_maps(size=128, seed=75, blood=0.48)
        bone_a = _lift_albedo(bone_a, gain=1.18, lift=0.04)
        gore_a, _gore_r, _gore_b = pbr.gen_organic_pustule_maps(
            size=128, seed=89, core=(0.74, 0.06, 0.08), dark=(0.20, 0.02, 0.025)
        )
        boot_a, _boot_r, _boot_b = pbr.gen_fabric_denim_maps(
            size=128, seed=51, base=(0.24, 0.20, 0.17), mud=0.48
        )
        boot_a = _lift_albedo(boot_a, gain=1.28, lift=0.03)

        body_atlas = AtlasBuilder(512, 512)
        body_atlas.place_tile("flesh", 0, 0, 256, 256, skin_a, roughness=0.56, bump=skin_b, pad_px=10)
        body_atlas.place_tile("pants", 0, 256, 256, 256, pants_a, roughness=0.84, pad_px=10)
        body_atlas.place_tile(
            "obsidian", 256, 0, 256, 256, obs_a, roughness=0.16, metallic=0.14, bump=obs_b, pad_px=10
        )
        body_atlas.place_tile("bone", 256, 256, 128, 128, bone_a, roughness=0.46, pad_px=8)
        body_atlas.place_tile("gore_wet", 256, 384, 128, 128, gore_a, roughness=0.14, pad_px=8)
        body_atlas.place_tile("leather", 384, 256, 128, 128, boot_a, roughness=0.68, pad_px=8)
        body_atlas.place_tile(
            "collar_vein", 384, 384, 128, 128, vein_srgb, roughness=0.18, emit=vein_srgb, pad_px=10
        )
        body_mat, body_rects = body_atlas.build(
            "NukerAtlas", bump_strength=0.40, emit_strength=2.6, jpeg_quality=76
        )

        sac_a, sac_b = _gen_crimson_bio_orb_maps(size=256, seed=81)
        obs_128_a = _downsample_2x(obs_a)
        obs_128_b = _downsample_2x(obs_b)
        sac_heat = np.clip(0.35 + 0.65 * sac_a[:, :, 0:1], 0.0, 1.0)
        sac_emit = np.clip(
            np.array([0.78, 0.10, 0.11], dtype=np.float32)[None, None, :] * sac_heat,
            0.0,
            1.0,
        )

        glow_atlas = AtlasBuilder(512, 256)
        glow_atlas.place_tile(
            "magma_sac", 0, 0, 256, 256, sac_a, roughness=0.14, bump=sac_b, emit=sac_emit, pad_px=10
        )
        glow_atlas.place_tile(
            "obsidian",
            0,
            256,
            128,
            128,
            obs_128_a,
            roughness=0.16,
            metallic=0.14,
            bump=obs_128_b,
            pad_px=8,
        )
        # Mirror dark obsidian tile into [0:128, 384:512] so bottom-right stays uniformly dark
        glow_atlas.albedo[0:128, 384:512, :] = obs_128_a
        glow_atlas.rough[0:128, 384:512] = 0.16
        glow_atlas.metal[0:128, 384:512] = 0.14
        glow_atlas.place_tile(
            "eye_glow",
            128,
            256,
            128,
            256,
            hex_srgb("#F9AB06"),
            roughness=0.10,
            emit=hex_srgb("#FF6A08"),
            pad_px=12,
        )
        glow_mat, glow_rects = glow_atlas.build(
            "NukerGlow", bump_strength=0.38, emit_strength=2.8, jpeg_quality=76
        )

        return {
            "_body_mat": body_mat,
            "_body_rects": body_rects,
            "_glow_mat": glow_mat,
            "_glow_rects": glow_rects,
            "flesh": "flesh",
            "gore_wet": "gore_wet",
            "bone": "bone",
            "pants": "pants",
            "leather": "leather",
            "obsidian": "obsidian",
            "collar_vein": "collar_vein",
            "magma_sac": "magma_sac",
            "obsidian_glow": "obsidian",
            "eye_glow": "eye_glow",
        }

    # "zombie-spitter" — 2 materials: SpitterAtlas (512x512 body), SpitterGlow (256x128 SpitterSac + Eyes)
    skin_a, _skin_r, skin_b = pbr.gen_zombie_skin_maps(size=256, seed=19, blood_amount=0.32)
    skin_a = _lift_albedo(_tint_rgb(skin_a, (1.00, 1.04, 0.90)), gain=1.36, lift=0.05)

    hazmat_a, hazmat_b = _gen_hazmat_suit_maps(size=256, seed=43)
    can_a, _can_r, _can_b = pbr.gen_brushed_metal_maps(
        size=128, seed=57, base=(0.22, 0.26, 0.24), wear=0.42, rust=0.14
    )
    can_a = _lift_albedo(can_a, gain=1.22, lift=0.025)
    obs_a, obs_b = _gen_wet_obsidian_sludge_maps(size=128, seed=67, vein_color=(0.86, 0.14, 0.12))
    bone_a, _bone_r, _bone_b = pbr.gen_stained_bone_maps(size=128, seed=79, blood=0.34)
    bone_a = _lift_albedo(bone_a, gain=1.18, lift=0.04)
    gore_a, _gore_r, _gore_b = pbr.gen_organic_pustule_maps(
        size=128, seed=90, core=(0.72, 0.12, 0.08), dark=(0.20, 0.03, 0.02)
    )
    boot_a, _boot_r, _boot_b = pbr.gen_fabric_denim_maps(
        size=128, seed=52, base=(0.22, 0.23, 0.22), mud=0.46
    )
    boot_a = _lift_albedo(boot_a, gain=1.26, lift=0.03)
    sac_a, sac_b = _gen_spitter_sac_maps(size=128, seed=83)
    sac_heat = np.clip(0.45 + 0.55 * sac_a[:, :, 0:1], 0.0, 1.0)
    sac_emit = np.clip(
        np.array([0.86, 0.26, 0.09], dtype=np.float32)[None, None, :] * sac_heat,
        0.0,
        1.0,
    )

    body_atlas = AtlasBuilder(512, 512)
    body_atlas.place_tile("cloth", 0, 0, 256, 256, hazmat_a, roughness=0.58, bump=hazmat_b, pad_px=10)
    body_atlas.alias("pants", "cloth")
    body_atlas.place_tile("flesh", 0, 256, 256, 256, skin_a, roughness=0.52, bump=skin_b, pad_px=10)
    body_atlas.place_tile("canister", 256, 0, 128, 128, can_a, roughness=0.38, metallic=0.55, pad_px=8)
    body_atlas.place_tile(
        "obsidian", 256, 128, 128, 128, obs_a, roughness=0.16, metallic=0.12, bump=obs_b, pad_px=8
    )
    body_atlas.place_tile("leather", 384, 0, 128, 128, boot_a, roughness=0.52, pad_px=8)
    body_atlas.place_tile("bone", 384, 128, 128, 128, bone_a, roughness=0.48, pad_px=8)
    body_atlas.place_tile("gore_wet", 256, 256, 128, 128, gore_a, roughness=0.16, pad_px=8)
    body_atlas.place_tile(
        "collar_vein", 256, 384, 128, 128, vein_srgb, roughness=0.18, emit=vein_srgb, pad_px=10
    )
    body_atlas.place_tile(
        "acid_sac", 384, 256, 128, 128, sac_a, roughness=0.14, bump=sac_b, emit=sac_emit, pad_px=8
    )
    body_mat, body_rects = body_atlas.build(
        "SpitterAtlas", bump_strength=0.38, emit_strength=2.4, jpeg_quality=76
    )

    glow_atlas = AtlasBuilder(256, 128)
    glow_atlas.place_tile(
        "acid_sac", 0, 0, 128, 128, sac_a, roughness=0.14, bump=sac_b, emit=sac_emit, pad_px=8
    )
    glow_atlas.place_tile(
        "eye_glow",
        0,
        128,
        128,
        128,
        hex_srgb("#F9AB06"),
        roughness=0.10,
        emit=hex_srgb("#FF7A00"),
        pad_px=10,
    )
    glow_mat, glow_rects = glow_atlas.build(
        "SpitterGlow", bump_strength=0.40, emit_strength=2.6, jpeg_quality=76
    )

    return {
        "_body_mat": body_mat,
        "_body_rects": body_rects,
        "_glow_mat": glow_mat,
        "_glow_rects": glow_rects,
        "flesh": "flesh",
        "gore_wet": "gore_wet",
        "bone": "bone",
        "cloth": "cloth",
        "pants": "pants",
        "leather": "leather",
        "canister": "canister",
        "obsidian": "obsidian",
        "collar_vein": "collar_vein",
        "acid_sac": "acid_sac",
        "acid_sac_glow": "acid_sac",
        "eye_glow": "eye_glow",
    }


# ---------------------------------------------------------------------------
# Entrypoint: build_model(bpy, params)
# ---------------------------------------------------------------------------


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "zombie-roamer"))
    if variant not in ("zombie-roamer", "zombie-sprinter", "zombie-nuker", "zombie-spitter"):
        raise ValueError(f"Unsupported zombie variant: {variant}")

    mats = build_palette(bpy, variant)

    if variant == "zombie-roamer":
        hip_z = 0.86
        hip_x = 0.11
        torso_h = 0.65
        head_pivot = (0.0, -0.05, 0.65)
        arm_l_pivot = (-0.24, -0.02, 0.54)
        arm_r_pivot = (0.24, -0.02, 0.54)
        torso_cfg = dict(
            torso_height=torso_h,
            hunch_fwd=0.075,
            chest_w=0.215,
            chest_d=0.145,
            waist_w=0.158,
            waist_d=0.120,
            belly_bulge=0.0,
        )
        head_cfg = dict(head_scale=(1.12, 1.12, 1.10), jaw_open=0.034, head_pitch=0.12, head_roll=0.06)
        arm_cfg = dict(
            arm_length=0.64,
            thickness=1.02,
            reach_fwd=0.27,
            elbow_back=0.045,
            sleeve_ratio=0.64,
        )
        leg_cfg = dict(thickness=1.0, knee_fwd=0.055, stance_splay=0.024)

    elif variant == "zombie-sprinter":
        hip_z = 0.84
        hip_x = 0.105
        torso_h = 0.58
        head_pivot = (0.0, -0.11, 0.58)
        arm_l_pivot = (-0.215, -0.06, 0.48)
        arm_r_pivot = (0.215, -0.06, 0.48)
        torso_cfg = dict(
            torso_height=torso_h,
            hunch_fwd=0.135,
            chest_w=0.195,
            chest_d=0.132,
            waist_w=0.138,
            waist_d=0.105,
            belly_bulge=0.0,
        )
        head_cfg = dict(head_scale=(1.06, 1.14, 1.06), jaw_open=0.048, head_pitch=0.18, head_roll=-0.06)
        arm_cfg = dict(
            arm_length=0.64,
            thickness=0.92,
            reach_fwd=0.31,
            elbow_back=0.055,
            sleeve_ratio=0.40,
        )
        leg_cfg = dict(thickness=0.90, knee_fwd=0.080, stance_splay=0.028)

    elif variant == "zombie-nuker":
        hip_z = 0.86
        hip_x = 0.14
        torso_h = 0.66
        head_pivot = (0.0, -0.11, 0.64)
        arm_l_pivot = (-0.30, -0.04, 0.54)
        arm_r_pivot = (0.30, -0.04, 0.54)
        torso_cfg = dict(
            torso_height=torso_h,
            hunch_fwd=0.125,
            chest_w=0.275,
            chest_d=0.192,
            waist_w=0.215,
            waist_d=0.172,
            belly_bulge=0.075,
        )
        head_cfg = dict(head_scale=(1.18, 1.16, 1.14), jaw_open=0.040, head_pitch=0.18, head_roll=0.06)
        arm_cfg = dict(
            arm_length=0.70,
            thickness=1.20,
            reach_fwd=0.27,
            elbow_back=0.042,
            sleeve_ratio=0.0,
        )
        leg_cfg = dict(thickness=1.18, knee_fwd=0.062, stance_splay=0.032)

    else:  # "zombie-spitter"
        hip_z = 0.86
        hip_x = 0.105
        torso_h = 0.62
        head_pivot = (0.0, -0.10, 0.62)
        arm_l_pivot = (-0.215, -0.03, 0.51)
        arm_r_pivot = (0.215, -0.03, 0.51)
        torso_cfg = dict(
            torso_height=torso_h,
            hunch_fwd=0.115,
            chest_w=0.194,
            chest_d=0.138,
            waist_w=0.142,
            waist_d=0.112,
            belly_bulge=0.0,
        )
        head_cfg = dict(head_scale=(1.08, 1.16, 1.12), jaw_open=0.054, head_pitch=0.14, head_roll=-0.04)
        arm_cfg = dict(
            arm_length=0.66,
            thickness=0.90,
            reach_fwd=0.28,
            elbow_back=0.050,
            sleeve_ratio=0.82,
        )
        leg_cfg = dict(thickness=0.90, knee_fwd=0.060, stance_splay=0.022)

    # Root Empty: BodyPivot (all upper-body parts rotate cleanly around hip/waist pivot)
    body_pivot = bpy.data.objects.new("BodyPivot", None)
    bpy.context.scene.collection.objects.link(body_pivot)
    body_pivot.location = Vector((0.0, 0.0, hip_z))

    # Upper body children of BodyPivot
    build_torso_object(bpy, body_pivot, mats, variant=variant, **torso_cfg)
    build_head_assembly(bpy, body_pivot, head_pivot, mats, variant=variant, **head_cfg)

    build_arm_object(
        bpy,
        "ArmL",
        -1.0,
        body_pivot,
        arm_l_pivot,
        mats,
        variant=variant,
        asymmetry=0.75,
        **arm_cfg,
    )
    build_arm_object(
        bpy,
        "ArmR",
        1.0,
        body_pivot,
        arm_r_pivot,
        mats,
        variant=variant,
        asymmetry=-0.45,
        **arm_cfg,
    )

    if variant == "zombie-nuker":
        build_nuker_sac(bpy, body_pivot, (0.0, -0.18, 0.34), mats)

    # Root-level Legs (exact hip pivot origins, flat boot soles at z = 0.0)
    build_leg_object(
        bpy,
        "LegL",
        -1.0,
        (-hip_x, 0.0, hip_z),
        mats,
        variant=variant,
        torn_knee=True,
        **leg_cfg,
    )
    build_leg_object(
        bpy,
        "LegR",
        1.0,
        (hip_x, 0.0, hip_z),
        mats,
        variant=variant,
        torn_knee=False,
        **leg_cfg,
    )
