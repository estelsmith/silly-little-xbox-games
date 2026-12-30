"""High-craft sculpted UV-Atlas PBR Blender generator for Sludge Squad Wave 2 FPS Viewmodels.

Produces 5 hero first-person weapon viewmodels using smooth-shaded geometry with deterministic
hard-edge splitting (`bmesh.ops.split_edges` at 34-36 deg), 2-segment chamfers/bevels, and
full 512x512 POT baked PBR Albedo + ORM (per-pixel Roughness & Metallic) + Tangent-Space
Normal maps (`<= 3` Principled BSDF materials per weapon):

  Firearms (pointing -Y in Blender / +Z forward in glTF, grip near origin `(0, 0, 0)`):
  - `vm-smg`     (0.54 m): `Keris V10` compact tactical SMG — sculpted KRISS-style chamfered
                           drop-bolt receiver, recessed ejection port, slotted Picatinny rails,
                           angled contoured magwell & ribbed extended stick magazine, vented
                           barrel shroud + slotted flash hider, stippled grip & angled foregrip,
                           folding skeleton stock, and hollow framed holographic reflex sight
                           with recessed blue-tinted lens glass.
  - `vm-sniper`  (0.96 m): `MK110` scoped DMR/sniper rifle — machined beveled upper/lower
                           receiver, notched Picatinny rail, octagonal vented M-LOK handguard,
                           fluted heavy stainless barrel + 3-baffle CNC muzzle brake, chamfered
                           scope rings & multi-step variable-zoom tactical scope with knurled
                           turrets and recessed sapphire lenses, folded bipod, cheek-riser stock.
  - `vm-sidearm` (0.34 m): `Casull 6` heavy big-bore tactical revolver — sculpted stainless
                           frame, true deeply fluted 6-chamber cylinder with 6 individual brass
                           cartridge rims & star extractor, vented top-rib slab barrel + full
                           underlug, checkered walnut/rubber grip panels, and hollow micro red-dot
                           reflex sight with recessed blue-tinted lens glass.

  Melee (matching `wonderboy-bat` upright `-0.26 rad` X-tilt with grip at `(0, 0, 0)`):
  - `vm-katana`   (0.92 m): Gracefully curved 22-step shinogi-zukuri steel blade with sculpted
                            fuller/spine bevel and etched wavy hamon roughness contrast (0.14
                            edge vs 0.32 spine), ornate pierced iron tsuba guard, grooved brass
                            habaki, braided diamond tsuka-ito hilt wrap, and bronze pommel cap.
  - `vm-fire-axe` (0.78 m): Sculpted convex-cheek curved bearded steel fire-axe head with
                            mirror-honed curved cutting edge & tapered back rescue pick spike,
                            chipped crimson fire-enamel over bare worn steel, organically curved
                            hickory haft with authentic wood grain normal map, molded yellow
                            overstrike collar, and helical ribbed rubber grip tape.
"""

from __future__ import annotations

import math
import os
import sys
from typing import Any

import bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector

_MODELS_DIR = os.path.dirname(os.path.abspath(__file__))
if _MODELS_DIR not in sys.path:
    sys.path.insert(0, _MODELS_DIR)

import _pbr_textures as pbr


# ---------------------------------------------------------------------------
# Color, Material & Procedural Micro-Tile PBR Helpers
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


def make_solid_material(
    bpy: Any,
    name: str,
    hex_str: str,
    *,
    roughness: float = 0.20,
    metallic: float = 0.0,
    emission_hex: str | None = None,
    emission_strength: float = 0.0,
    alpha: float = 1.0,
) -> Any:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        r, g, b = hex_color(hex_str)
        bsdf.inputs["Base Color"].default_value = (r, g, b, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if alpha < 0.999 and "Alpha" in bsdf.inputs:
            bsdf.inputs["Alpha"].default_value = max(0.02, min(1.0, float(alpha)))
            if hasattr(mat, "blend_method"):
                mat.blend_method = "BLEND"
        if emission_hex is not None and "Emission Color" in bsdf.inputs:
            er, eg, eb = hex_color(emission_hex)
            bsdf.inputs["Emission Color"].default_value = (er, eg, eb, 1.0)
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def _feather_bump_border(bump: np.ndarray, margin: int = 3) -> np.ndarray:
    out = np.array(bump, dtype=np.float32, copy=True)
    h, w = out.shape
    m = min(margin, h // 4, w // 4)
    for i in range(m):
        alpha = float(i) / float(max(1, m))
        out[i, :] = 0.5 + (out[i, :] - 0.5) * alpha
        out[h - 1 - i, :] = 0.5 + (out[h - 1 - i, :] - 0.5) * alpha
        out[:, i] = 0.5 + (out[:, i] - 0.5) * alpha
        out[:, w - 1 - i] = 0.5 + (out[:, w - 1 - i] - 0.5) * alpha
    return out


def _crop_tile(arr: np.ndarray, h: int, w: int) -> np.ndarray:
    if arr.ndim == 3:
        return arr[:h, :w, :].copy()
    return arr[:h, :w].copy()


def _gen_tile_brushed_steel(
    h: int,
    w: int,
    seed: int,
    base_hex: str,
    rough_base: float,
    metal_base: float,
    wear: float = 0.36,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    sz = max(h, w)
    a, r, b = pbr.gen_brushed_metal_maps(size=sz, seed=seed, base=hex_srgb(base_hex), wear=wear)
    a = _crop_tile(a, h, w)
    r = _crop_tile(r, h, w)
    b = _crop_tile(b, h, w)
    # Calibrate roughness around rough_base while keeping micro-scratch contrast
    r_cal = np.clip(rough_base + (r - float(np.mean(r))) * 0.95, 0.12, 0.72).astype(np.float32)
    m_map = np.clip(metal_base + (0.34 - r) * 0.18, 0.55, 0.98).astype(np.float32)
    return a, r_cal, m_map, b


def _gen_tile_knurled_grip(
    h: int,
    w: int,
    seed: int,
    base_hex: str,
    rough_base: float,
    metal_base: float,
    *,
    style: str = "diamond",
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    sz = max(h, w)
    yv, xv = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xv / float(w)
    v = yv / float(h)
    n_grit = _crop_tile(pbr.gen_fbm(sz, seed, octaves=3, base_freq=18), h, w)
    n_wear = _crop_tile(pbr.gen_fbm(sz, seed + 1, octaves=4, base_freq=5), h, w)

    base = np.array(hex_srgb(base_hex), dtype=np.float32)
    if style == "walnut":
        # Rich checkered walnut wood grain with carved diamond checkering
        grain = _crop_tile(pbr.gen_fbm(sz, seed + 2, octaves=4, base_freq=4), h, w)
        rings = 0.5 + 0.5 * np.sin((u * 9.0 + grain * 2.2) * 2.0 * math.pi)
        d1 = np.abs(np.sin((u * 10.0 + v * 20.0) * math.pi))
        d2 = np.abs(np.sin((u * 10.0 - v * 20.0) * math.pi))
        knurl = np.power(np.clip(d1 * d2, 0.0, 1.0), 0.55)
        lo = np.clip(base * 0.58, 0.0, 1.0)
        hi = np.clip(base * 1.48 + 0.03, 0.0, 1.0)
        albedo = lo[None, None, :] + (hi - lo)[None, None, :] * (rings * 0.55 + n_wear * 0.45)[..., None]
        albedo *= (0.72 + 0.36 * knurl)[..., None]
        r_map = np.clip(rough_base + (1.0 - knurl) * 0.16 - n_wear * 0.10, 0.42, 0.92).astype(np.float32)
        b_map = np.clip(0.24 + knurl * 0.62 + (rings - 0.5) * 0.12, 0.0, 1.0).astype(np.float32)
    elif style == "ribbed":
        # Ribbed black athletic rubber grip tape
        ribs = 0.5 + 0.5 * np.sin((v * 22.0 + u * 3.0) * 2.0 * math.pi)
        rib_prof = np.power(ribs, 0.65)
        albedo = base[None, None, :] * (0.72 + 0.38 * rib_prof + (n_grit - 0.5) * 0.18)[..., None]
        r_map = np.clip(rough_base + (1.0 - rib_prof) * 0.12 + (n_grit - 0.5) * 0.08, 0.58, 0.94).astype(np.float32)
        b_map = np.clip(0.22 + rib_prof * 0.62 + (n_grit - 0.5) * 0.14, 0.0, 1.0).astype(np.float32)
    else:
        # Tactical diamond-stippled polymer / rubber knurling
        d1 = np.abs(np.sin((u * 12.0 + v * 24.0) * math.pi))
        d2 = np.abs(np.sin((u * 12.0 - v * 24.0) * math.pi))
        knurl = np.power(np.clip(d1 * d2, 0.0, 1.0), 0.50)
        albedo = base[None, None, :] * (0.76 + 0.36 * knurl + (n_wear - 0.5) * 0.22)[..., None]
        r_map = np.clip(rough_base + (1.0 - knurl) * 0.14 + (n_grit - 0.5) * 0.10, 0.54, 0.94).astype(np.float32)
        b_map = np.clip(0.20 + knurl * 0.64 + (n_grit - 0.5) * 0.14, 0.0, 1.0).astype(np.float32)

    m_map = np.full((h, w), metal_base, dtype=np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), r_map, m_map, b_map


def _gen_tile_worn_accent(
    h: int,
    w: int,
    seed: int,
    base_hex: str,
    rough_base: float,
    metal_base: float,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    sz = max(h, w)
    a, r, b = pbr.gen_painted_armor_maps(
        size=sz, seed=seed, base=hex_srgb(base_hex), mud_bottom=0.04, scratches=0.38
    )
    a = _crop_tile(a, h, w)
    r = _crop_tile(r, h, w)
    b = _crop_tile(b, h, w)
    # Chipped bare-steel spots get lower roughness & higher metallic
    chip = np.clip((0.36 - r) * 4.0, 0.0, 1.0)
    r_cal = np.clip(rough_base + (r - 0.50) * 0.65 - chip * 0.14, 0.16, 0.80).astype(np.float32)
    m_map = np.clip(metal_base + chip * 0.58, 0.02, 0.90).astype(np.float32)
    return a, r_cal, m_map, b


def _gen_tile_turned_brass(
    h: int,
    w: int,
    seed: int,
    base_hex: str,
    rough_base: float,
    metal_base: float,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    sz = max(h, w)
    n_pat = _crop_tile(pbr.gen_fbm(sz, seed, octaves=4, base_freq=7), h, w)
    yv, _xv = np.mgrid[0:h, 0:w].astype(np.float32) / float(h)
    lathe = 0.5 + 0.5 * np.sin(yv * 46.0 * math.pi + n_pat * 1.4)
    base = np.array(hex_srgb(base_hex), dtype=np.float32)
    tarnish = np.clip((n_pat - 0.56) * 2.4, 0.0, 1.0)
    albedo = base[None, None, :] * (0.82 + 0.28 * lathe)[..., None]
    albedo = albedo * (1.0 - tarnish[..., None] * 0.42) + (base * 0.35)[None, None, :] * (tarnish[..., None] * 0.42)
    r_map = np.clip(rough_base + tarnish * 0.30 - lathe * 0.06, 0.16, 0.78).astype(np.float32)
    m_map = np.clip(metal_base - tarnish * 0.26, 0.35, 0.96).astype(np.float32)
    b_map = np.clip(0.42 + lathe * 0.32 - tarnish * 0.14, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), r_map, m_map, b_map


def _gen_katana_blade_maps(size: int = 256, seed: int = 731) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Folded tamahagane steel with wavy gunome hamon polish contrast (0.14 edge vs 0.32 spine)."""
    steel_a, steel_r, steel_b = pbr.gen_brushed_metal_maps(
        size=size, seed=seed, base=(0.70, 0.74, 0.80), wear=0.28
    )
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_wave = pbr.gen_fbm(size, seed + 3, octaves=3, base_freq=6)
    # Wavy gunome hamon temper boundary running along blade length
    hamon_x = 0.30 + 0.06 * np.sin(yv * 14.0 * math.pi) + (n_wave - 0.5) * 0.08
    edge_zone = np.clip((hamon_x - xv) * 14.0 + 0.5, 0.0, 1.0)
    hamon_crest = np.exp(-np.square((xv - hamon_x) / 0.045)).astype(np.float32)

    # Mirror-honed pale silver edge vs slightly darker folded steel spine + frosted hamon mist
    albedo = steel_a * (0.88 + 0.16 * edge_zone[..., None]) + hamon_crest[..., None] * 0.14
    # Subtle wet arterial crimson splatter near upper third of blade
    n_sp = pbr.gen_fbm(size, seed + 5, octaves=4, base_freq=8)
    blood_m = np.clip((n_sp - 0.70) / 0.14, 0.0, 1.0) * np.clip((yv - 0.54) * 2.5, 0.0, 1.0)
    albedo = albedo * (1.0 - blood_m[..., None] * 0.78) + np.array([0.46, 0.035, 0.045], dtype=np.float32)[None, None, :] * (blood_m[..., None] * 0.78)

    # Explicit hamon roughness contrast: 0.14 honed cutting edge vs 0.32 satin spine!
    rough = 0.32 - edge_zone * 0.18 + hamon_crest * 0.05 + (steel_r - 0.34) * 0.25
    rough = rough * (1.0 - blood_m * 0.7) + 0.15 * (blood_m * 0.7)
    rough = np.clip(rough, 0.12, 0.48).astype(np.float32)
    metal = np.clip(0.95 - blood_m * 0.82, 0.08, 0.96).astype(np.float32)
    bump = np.clip(steel_b * 0.75 + 0.12 + hamon_crest * 0.08, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough, metal, bump


def _gen_tsuka_ito_maps(size: int = 256, seed: int = 732) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Diamond-braided silk tsuka-ito hilt wrap over pebbled dark stingray samegawa."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_cloth = pbr.gen_fbm(size, seed, octaves=3, base_freq=18)
    n_ray = pbr.gen_fbm(size, seed + 1, octaves=4, base_freq=28)

    # Crisscrossing diamond silk cord straps
    s1 = np.abs(np.sin((xv * 4.0 + yv * 8.0) * math.pi))
    s2 = np.abs(np.sin((xv * 4.0 - yv * 8.0) * math.pi))
    cord_a = np.clip((s1 - 0.34) / 0.16, 0.0, 1.0)
    cord_b = np.clip((s2 - 0.34) / 0.16, 0.0, 1.0)
    cord_mask = np.maximum(cord_a, cord_b)
    # Fine woven silk threads along cord
    weave = 0.5 + 0.5 * np.sin((xv * 52.0 + yv * 52.0) * math.pi)

    # Dark indigo-charcoal silk cord vs pale-charcoal pebbled stingray diamond windows
    silk_col = np.array([0.09, 0.11, 0.15], dtype=np.float32)[None, None, :] * (0.78 + 0.34 * weave + (n_cloth - 0.5) * 0.18)[..., None]
    ray_pebble = np.clip((n_ray - 0.42) * 2.4, 0.0, 1.0)
    ray_col = np.array([0.28, 0.27, 0.25], dtype=np.float32)[None, None, :] * (0.62 + 0.55 * ray_pebble)[..., None]

    albedo = ray_col * (1.0 - cord_mask[..., None]) + silk_col * cord_mask[..., None]
    rough = np.clip(0.56 + cord_mask * 0.28 - ray_pebble * (1.0 - cord_mask) * 0.14, 0.38, 0.92).astype(np.float32)
    metal = np.full((size, size), 0.04, dtype=np.float32)
    bump = np.clip(0.18 + ray_pebble * 0.22 * (1.0 - cord_mask) + cord_mask * (0.56 + 0.18 * weave), 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough, metal, bump


def _gen_hickory_wood_maps(size: int = 256, seed: int = 742) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Authentic golden-brown weathered hickory wood grain (zero painted bat stripes)."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_warp = pbr.gen_fbm(size, seed, octaves=4, base_freq=4)
    n_fiber = pbr.gen_fbm(size, seed + 1, octaves=3, base_freq=18)
    n_grime = pbr.gen_fbm(size, seed + 2, octaves=4, base_freq=6)

    # Longitudinal cathedral wood grain rings along V (shaft axis)
    cathedral = 0.5 + 0.5 * np.sin((xv * 10.0 + n_warp * 2.6 + 0.35 * np.sin(yv * 4.0 * math.pi)) * 2.0 * math.pi)
    fine_pore = 0.5 + 0.5 * np.sin((xv * 44.0 + n_fiber * 3.0) * math.pi)
    grain = np.clip(cathedral * 0.65 + fine_pore * 0.20 + n_fiber * 0.15, 0.0, 1.0)

    lo = np.array([0.28, 0.17, 0.09], dtype=np.float32)[None, None, :]
    hi = np.array([0.62, 0.44, 0.26], dtype=np.float32)[None, None, :]
    albedo = lo + (hi - lo) * grain[..., None]
    # Hand-oil & soot darkening smudges
    soot = np.clip((n_grime - 0.58) * 2.1, 0.0, 1.0) * 0.42
    albedo = albedo * (1.0 - soot[..., None]) + np.array([0.14, 0.10, 0.07], dtype=np.float32)[None, None, :] * soot[..., None]

    rough = np.clip(0.62 + (1.0 - grain) * 0.16 - soot * 0.10, 0.46, 0.86).astype(np.float32)
    metal = np.full((size, size), 0.02, dtype=np.float32)
    bump = np.clip(0.32 + cathedral * 0.38 + fine_pore * 0.22, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough, metal, bump


def _gen_fire_enamel_maps(size: int = 256, seed: int = 741) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Chipped crimson fire-enamel paint over bare worn forged steel with soot scorches."""
    n_chip = pbr.gen_fbm(size, seed, octaves=4, base_freq=10)
    n_wear = pbr.gen_fbm(size, seed + 1, octaves=4, base_freq=5)
    n_scuff = pbr.gen_fbm(size, seed + 2, octaves=3, base_freq=22)

    enamel_lo = np.array([0.48, 0.06, 0.06], dtype=np.float32)[None, None, :]
    enamel_hi = np.array([0.78, 0.12, 0.10], dtype=np.float32)[None, None, :]
    albedo = enamel_lo + (enamel_hi - enamel_lo) * n_wear[..., None]

    # Soot & charred fire-grime mottling
    soot = np.clip((n_wear - 0.64) * 2.5, 0.0, 1.0) * 0.52
    albedo = albedo * (1.0 - soot[..., None]) + np.array([0.10, 0.09, 0.09], dtype=np.float32)[None, None, :] * soot[..., None]

    # Chipped enamel flaking off to reveal gleaming bare forged steel underneath
    bare_steel = np.clip((n_chip - 0.63) / 0.10, 0.0, 1.0)
    steel_col = np.array([0.62, 0.66, 0.72], dtype=np.float32)[None, None, :] * (0.85 + 0.25 * n_scuff[..., None])
    albedo = albedo * (1.0 - bare_steel[..., None]) + steel_col * bare_steel[..., None]

    rough = np.clip(0.36 + soot * 0.34 - bare_steel * 0.16 + (n_scuff - 0.5) * 0.08, 0.16, 0.80).astype(np.float32)
    metal = np.clip(0.16 + bare_steel * 0.74 - soot * 0.10, 0.04, 0.92).astype(np.float32)
    bump = np.clip(0.56 - bare_steel * 0.28 + (n_scuff - 0.5) * 0.22, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough, metal, bump


# ---------------------------------------------------------------------------
# UV-Atlas Mapping & Smooth + Hard-Edge Split Part Builder
# ---------------------------------------------------------------------------


def _apply_unit_uvs(tmp: bmesh.types.BMesh, *, smooth: bool) -> None:
    uv_layer = tmp.loops.layers.uv.verify()
    if len(tmp.verts) == 0 or len(tmp.faces) == 0:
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


_ATLAS_RECTS: dict[str, tuple[float, float, float, float]] = {
    "primary": (0.018, 0.018, 0.482, 0.482),    # [0:256,   0:256]
    "secondary": (0.518, 0.018, 0.982, 0.482),  # [0:256, 256:512]
    "steel": (0.040, 0.555, 0.210, 0.945),      # [256:512, 0:128]
    "grip": (0.290, 0.555, 0.460, 0.945),       # [256:512, 128:256]
    "accent": (0.540, 0.555, 0.710, 0.945),     # [256:512, 256:384]
    "brass": (0.790, 0.555, 0.960, 0.945),      # [256:512, 384:512]
}


class SplitPartBuilder:
    """Packs sculpted parts into 1 UV-atlas mesh with smooth shading + crisp hard-edge splits."""

    def __init__(self, *, default_split_deg: float = 48.0) -> None:
        self._bm = bmesh.new()
        self._uv = self._bm.loops.layers.uv.verify()
        self._default_split_deg = float(default_split_deg)

    def merge_closed(
        self,
        tmp: bmesh.types.BMesh,
        slot: str,
        *,
        smooth: bool = True,
        split_angle_deg: float | None = None,
    ) -> None:
        bmesh.ops.remove_doubles(tmp, verts=tmp.verts, dist=1e-4)
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        angle = self._default_split_deg if split_angle_deg is None else split_angle_deg
        if smooth and angle > 0.0:
            tmp.normal_update()
            thresh = math.radians(angle)
            sharp = [
                e for e in tmp.edges if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > thresh
            ]
            if sharp:
                bmesh.ops.split_edges(tmp, edges=sharp)

        _apply_unit_uvs(tmp, smooth=smooth)
        tmp_uv = tmp.loops.layers.uv.verify()
        u0, v0, u1, v1 = _ATLAS_RECTS.get(slot, _ATLAS_RECTS["primary"])
        du = u1 - u0
        dv = v1 - v0
        tmp.verts.index_update()
        vert_map = {v.index: self._bm.verts.new(v.co) for v in tmp.verts}
        for f in tmp.faces:
            try:
                nf = self._bm.faces.new([vert_map[v.index] for v in f.verts])
                nf.smooth = smooth
                for src_l, dst_l in zip(f.loops, nf.loops):
                    su, sv = src_l[tmp_uv].uv
                    dst_l[self._uv].uv = (u0 + su * du, v0 + sv * dv)
            except ValueError:
                pass
        tmp.free()

    def build_object(self, bpy: Any, name: str, mat: Any) -> Any:
        mesh = bpy.data.meshes.new(name)
        self._bm.to_mesh(mesh)
        self._bm.free()
        mesh.materials.append(mat)
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj


def _build_weapon_atlas(
    name: str,
    *,
    primary_albedo: np.ndarray,
    primary_bump: np.ndarray,
    primary_rough: float | np.ndarray,
    primary_metal: float | np.ndarray,
    secondary_albedo: np.ndarray,
    secondary_bump: np.ndarray,
    secondary_rough: float | np.ndarray,
    secondary_metal: float | np.ndarray,
    steel_hex: str = "#92A0AE",
    steel_rough: float = 0.22,
    steel_metal: float = 0.92,
    grip_hex: str = "#1C2026",
    grip_rough: float = 0.78,
    grip_metal: float = 0.04,
    grip_style: str = "diamond",
    accent_hex: str = "#C93224",
    accent_rough: float = 0.36,
    accent_metal: float = 0.24,
    brass_hex: str = "#C69D48",
    brass_rough: float = 0.26,
    brass_metal: float = 0.88,
    bump_strength: float = 0.38,
    seed: int = 700,
    jpeg_quality: int = 78,
) -> Any:
    albedo = np.zeros((512, 512, 3), dtype=np.float32)
    rough = np.full((512, 512), 0.50, dtype=np.float32)
    metal = np.zeros((512, 512), dtype=np.float32)
    bump = np.full((512, 512), 0.5, dtype=np.float32)

    # Bottom-left: primary (256x256)
    albedo[0:256, 0:256, :] = primary_albedo
    rough[0:256, 0:256] = primary_rough
    metal[0:256, 0:256] = primary_metal
    bump[0:256, 0:256] = _feather_bump_border(primary_bump, margin=3)

    # Bottom-right: secondary (256x256)
    albedo[0:256, 256:512, :] = secondary_albedo
    rough[0:256, 256:512] = secondary_rough
    metal[0:256, 256:512] = secondary_metal
    bump[0:256, 256:512] = _feather_bump_border(secondary_bump, margin=3)

    # Top row: 4 procedural PBR micro-textures (256h x 128w each, zero flat solid tiles!)
    st_a, st_r, st_m, st_b = _gen_tile_brushed_steel(256, 128, seed + 10, steel_hex, steel_rough, steel_metal)
    gr_a, gr_r, gr_m, gr_b = _gen_tile_knurled_grip(256, 128, seed + 20, grip_hex, grip_rough, grip_metal, style=grip_style)
    ac_a, ac_r, ac_m, ac_b = _gen_tile_worn_accent(256, 128, seed + 30, accent_hex, accent_rough, accent_metal)
    br_a, br_r, br_m, br_b = _gen_tile_turned_brass(256, 128, seed + 40, brass_hex, brass_rough, brass_metal)

    top_tiles = [
        (0, 128, st_a, st_r, st_m, st_b),
        (128, 256, gr_a, gr_r, gr_m, gr_b),
        (256, 384, ac_a, ac_r, ac_m, ac_b),
        (384, 512, br_a, br_r, br_m, br_b),
    ]
    for x0, x1, ta, tr, tm, tb in top_tiles:
        albedo[256:512, x0:x1, :] = ta
        rough[256:512, x0:x1] = tr
        metal[256:512, x0:x1] = tm
        bump[256:512, x0:x1] = _feather_bump_border(tb, margin=3)

    return pbr.make_pbr_textured_material(
        name,
        albedo,
        roughness_map=rough[::2, ::2].copy(),
        metallic=metal[::2, ::2].copy(),
        bump_map=bump[::2, ::2].copy(),
        bump_strength=bump_strength,
        jpeg_quality=jpeg_quality,
    )


# ---------------------------------------------------------------------------
# Sculpted BMesh Primitives (Beveled, Smooth + Edge-Split)
# ---------------------------------------------------------------------------


def _add_box(
    pb: SplitPartBuilder,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    slot: str,
    *,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
    bevel_segs: int = 1,
    smooth: bool = True,
    split_angle_deg: float | None = None,
    xform: Matrix | None = None,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    sx, sy, sz = size
    for v in tmp.verts:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z *= sz
    if bevel > 1e-5:
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=bevel,
            segments=bevel_segs,
            affect="EDGES",
            clamp_overlap=True,
        )
    xf = Matrix.Translation(Vector(center)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    if xform is not None:
        xf = xform @ xf
    bmesh.ops.transform(tmp, matrix=xf, verts=tmp.verts)
    pb.merge_closed(tmp, slot, smooth=smooth, split_angle_deg=split_angle_deg)


def _add_cyl(
    pb: SplitPartBuilder,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float,
    slot: str,
    *,
    segments: int = 14,
    smooth: bool = True,
    split_angle_deg: float | None = None,
    xform: Matrix | None = None,
) -> None:
    v0 = Vector(p0)
    v1 = Vector(p1)
    delta = v1 - v0
    length = delta.length
    if length < 1e-5:
        return
    tmp = bmesh.new()
    bmesh.ops.create_cone(
        tmp,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=r0,
        radius2=r1,
        depth=length,
    )
    rot_q = Vector((0.0, 0.0, 1.0)).rotation_difference(delta.normalized())
    mid = (v0 + v1) * 0.5
    xf = Matrix.Translation(mid) @ rot_q.to_matrix().to_4x4()
    if xform is not None:
        xf = xform @ xf
    bmesh.ops.transform(tmp, matrix=xf, verts=tmp.verts)
    pb.merge_closed(tmp, slot, smooth=smooth, split_angle_deg=split_angle_deg)


def _add_extruded_yz(
    pb: SplitPartBuilder,
    yz_pts: list[tuple[float, float]],
    thickness_x: float,
    slot: str,
    *,
    bevel: float = 0.0,
    bevel_segs: int = 1,
    smooth: bool = True,
    split_angle_deg: float | None = None,
    xform: Matrix | None = None,
) -> None:
    tmp = bmesh.new()
    hx = thickness_x * 0.5
    vl = [tmp.verts.new((-hx, y, z)) for (y, z) in yz_pts]
    vr = [tmp.verts.new((hx, y, z)) for (y, z) in yz_pts]
    n = len(yz_pts)
    try:
        tmp.faces.new(vl)
    except ValueError:
        pass
    try:
        tmp.faces.new(list(reversed(vr)))
    except ValueError:
        pass
    for i in range(n):
        j = (i + 1) % n
        try:
            tmp.faces.new((vl[j], vl[i], vr[i], vr[j]))
        except ValueError:
            pass
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    if bevel > 1e-5:
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=bevel,
            segments=bevel_segs,
            affect="EDGES",
            clamp_overlap=True,
        )
    if xform is not None:
        bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    pb.merge_closed(tmp, slot, smooth=smooth, split_angle_deg=split_angle_deg)


def _add_extruded_xz_y(
    pb: SplitPartBuilder,
    xz_pts: list[tuple[float, float]],
    y0: float,
    y1: float,
    slot: str,
    *,
    bevel: float = 0.0,
    bevel_segs: int = 1,
    smooth: bool = True,
    split_angle_deg: float | None = None,
    xform: Matrix | None = None,
) -> None:
    """Extrude a closed 2D (x, z) cross-section along Y from y0 to y1."""
    tmp = bmesh.new()
    v0 = [tmp.verts.new((x, y0, z)) for (x, z) in xz_pts]
    v1 = [tmp.verts.new((x, y1, z)) for (x, z) in xz_pts]
    n = len(xz_pts)
    try:
        tmp.faces.new(v0)
    except ValueError:
        pass
    try:
        tmp.faces.new(list(reversed(v1)))
    except ValueError:
        pass
    for i in range(n):
        j = (i + 1) % n
        try:
            tmp.faces.new((v0[i], v0[j], v1[j], v1[i]))
        except ValueError:
            pass
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    if bevel > 1e-5:
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=bevel,
            segments=bevel_segs,
            affect="EDGES",
            clamp_overlap=True,
        )
    if xform is not None:
        bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    pb.merge_closed(tmp, slot, smooth=smooth, split_angle_deg=split_angle_deg)


def _attach_part(bpy: Any, pb: SplitPartBuilder, name: str, mat: Any, parent: Any, pivot: tuple[float, float, float]) -> Any:
    """Build a moving part modelled in weapon space as a child node with its origin at `pivot`."""
    obj = pb.build_object(bpy, name, mat)
    obj.data.transform(Matrix.Translation(-Vector(pivot)))
    obj.parent = parent
    obj.location = Vector(pivot)
    return obj


def _add_picatinny_rail(
    pb: SplitPartBuilder,
    y_back: float,
    y_front: float,
    z_base: float,
    width: float,
    height: float,
    teeth: int,
    slot: str,
) -> None:
    """Sculpt a genuine slotted Picatinny rail with beveled spine and discrete cross-slot lugs."""
    length = abs(y_back - y_front)
    y_mid = (y_back + y_front) * 0.5
    # Dovetail rail spine
    spine_h = height * 0.48
    _add_box(pb, (0.0, y_mid, z_base + spine_h * 0.5), (width * 0.74, length, spine_h), slot, bevel=0.0008)
    # Discrete Picatinny cross-lugs
    n = max(2, int(teeth))
    step = length / float(n)
    tooth_len = step * 0.56
    tooth_h = height * 0.55
    for i in range(n):
        ty = y_back - (i + 0.5) * step
        _add_box(
            pb,
            (0.0, ty, z_base + spine_h + tooth_h * 0.45),
            (width, tooth_len, tooth_h),
            slot,
            bevel=0.0009,
        )


def _add_chamfered_hollow_optic(
    pb: SplitPartBuilder,
    *,
    y_center: float,
    z_center: float,
    inner_w: float,
    inner_h: float,
    depth: float,
    wall: float,
    slot_body: str,
    slot_accent: str = "steel",
    is_compact: bool = False,
) -> None:
    """Build a sculpted angled, chamfered 100% open see-through holographic reflex sight frame."""
    hw = inner_w * 0.5
    hh = inner_h * 0.5
    # Base rail clamp & QD mount block
    base_z = z_center - hh - wall * 0.85
    _add_box(pb, (0.0, y_center, base_z), (inner_w + wall * 2.1, depth * 1.12, wall * 1.7), slot_body, bevel=0.0020, bevel_segs=1)
    # Quick-detach side throw lever
    _add_box(pb, (-hw - wall * 1.25, y_center + depth * 0.08, base_z), (0.004, depth * 0.52, wall * 1.1), slot_accent, bevel=0.001)

    # Slanted chamfered left & right hood uprights (slight inward taper toward top like EOTech/RMR)
    for sx in (-1.0, 1.0):
        # Lower upright post
        _add_box(
            pb,
            (sx * (hw + wall * 0.52), y_center, z_center - hh * 0.12),
            (wall * 1.05, depth, inner_h * 0.72),
            slot_body,
            bevel=0.0016,
        )
        # Upper angled chamfered corner shoulder connecting upright to roof bridge
        _add_box(
            pb,
            (sx * (hw + wall * 0.20), y_center, z_center + hh * 0.78),
            (wall * 1.05, depth * 0.96, inner_h * 0.46),
            slot_body,
            rot=(0.0, sx * 0.48, 0.0),
            bevel=0.0015,
        )
        # Protective outer reinforcement ribs on side hood
        if not is_compact:
            _add_box(
                pb,
                (sx * (hw + wall * 1.08), y_center + depth * 0.06, z_center - hh * 0.35),
                (wall * 0.45, depth * 0.74, inner_h * 0.52),
                slot_body,
                bevel=0.0012,
            )

    # Chamfered top hood visor bridge (overhangs slightly forward for sun glare shade)
    _add_box(
        pb,
        (0.0, y_center - depth * 0.04, z_center + hh + wall * 0.48),
        (inner_w + wall * 0.95, depth * 1.04, wall * 0.92),
        slot_body,
        bevel=0.0018,
        bevel_segs=1,
    )
    # Side windage & elevation micro adjustment dials
    _add_cyl(
        pb,
        (hw + wall * 0.95, y_center + depth * 0.14, base_z + wall * 0.65),
        (hw + wall * 1.55, y_center + depth * 0.14, base_z + wall * 0.65),
        0.0042 if not is_compact else 0.0032,
        0.0038 if not is_compact else 0.0028,
        slot_accent,
        segments=10,
    )
    if not is_compact:
        # Rear battery housing bulge sitting cleanly below the sightline
        _add_box(
            pb,
            (0.0, y_center - depth * 0.55, base_z + wall * 0.35),
            (inner_w + wall * 1.4, depth * 0.38, wall * 1.5),
            slot_body,
            bevel=0.002,
        )


# ---------------------------------------------------------------------------
# 1. VM-SMG — `Keris V10` Compact Tactical SMG (0.54 m, facing -Y)
# ---------------------------------------------------------------------------


def build_vm_smg(bpy: Any) -> None:
    gun_a, gun_r, gun_b = pbr.gen_brushed_metal_maps(size=256, seed=701, base=(0.24, 0.27, 0.32), wear=0.50)
    poly_a, poly_r, poly_b = pbr.gen_painted_armor_maps(
        size=256, seed=702, base=(0.18, 0.21, 0.25), mud_bottom=0.05, scratches=0.30
    )
    # Calibrate real per-pixel roughness & metallic arrays (zero discarded maps!)
    gun_r_cal = np.clip(gun_r * 0.85 + 0.04, 0.16, 0.52).astype(np.float32)
    gun_m_cal = np.clip(0.82 - (gun_r - 0.30) * 0.40, 0.58, 0.92).astype(np.float32)
    poly_r_cal = np.clip(poly_r * 1.10 + 0.08, 0.42, 0.84).astype(np.float32)
    poly_m_cal = np.clip(0.14 + np.clip((0.36 - poly_r) * 2.4, 0.0, 1.0) * 0.42, 0.08, 0.62).astype(np.float32)

    mat_atlas = _build_weapon_atlas(
        "KerisSmgAtlas",
        primary_albedo=gun_a,
        primary_bump=gun_b,
        primary_rough=gun_r_cal,
        primary_metal=gun_m_cal,
        secondary_albedo=poly_a,
        secondary_bump=poly_b,
        secondary_rough=poly_r_cal,
        secondary_metal=poly_m_cal,
        steel_hex="#9AA8B6",
        steel_rough=0.22,
        steel_metal=0.92,
        grip_hex="#181C22",
        grip_rough=0.80,
        grip_style="diamond",
        accent_hex="#D9531E",
        accent_rough=0.36,
        accent_metal=0.26,
        brass_hex="#C69C48",
        bump_strength=0.40,
        seed=701,
        jpeg_quality=74,
    )
    mat_glass = make_solid_material(
        bpy,
        "KerisOpticGlass",
        "#2A92D8",
        roughness=0.05,
        metallic=0.18,
        emission_hex="#1C6EA8",
        emission_strength=0.35,
        alpha=0.18,
    )
    mat_optic = make_solid_material(
        bpy, "KerisOpticGlow", "#22F0B8", emission_hex="#22F0B8", emission_strength=4.4
    )

    pb = SplitPartBuilder(default_split_deg=48.0)

    # 1. Signature KRISS Vector-style chamfered drop-bolt lower receiver housing (y: -0.246 .. +0.062)
    lower_prof = [
        (0.062, 0.072),
        (-0.244, 0.072),
        (-0.244, 0.036),
        (-0.204, -0.002),
        (-0.156, -0.034),
        (-0.078, -0.030),
        (-0.052, 0.022),
        (0.062, 0.030),
    ]
    _add_extruded_yz(pb, lower_prof, 0.048, "secondary", bevel=0.0055, bevel_segs=2)

    # Angled flared tactical magwell collar & side relief cutouts
    _add_box(pb, (0.0, -0.118, -0.022), (0.044, 0.062, 0.036), "secondary", rot=(-0.22, 0.0, 0.0), bevel=0.004, bevel_segs=1)
    for sx in (-1.0, 1.0):
        # Bolted upper/lower receiver junction plates
        _add_box(pb, (sx * 0.0255, -0.132, 0.034), (0.006, 0.148, 0.032), "primary", bevel=0.002)
        # Slanted recoil-housing vent ribs along drop-bolt front cheeks
        for vy, vz in ((-0.192, 0.028), (-0.172, 0.018), (-0.152, 0.008)):
            _add_box(pb, (sx * 0.0265, vy, vz), (0.004, 0.012, 0.026), "grip", rot=(-0.28, 0.0, 0.0))
        # Takedown hex pins
        for py, pz in ((0.038, 0.052), (-0.062, 0.052), (-0.214, 0.052)):
            _add_cyl(pb, (sx * 0.023, py, pz), (sx * 0.028, py, pz), 0.0042, 0.0042, "steel", segments=6)

    # 2. Machined Chamfered Upper Receiver with Recessed Ejection Port & Bolt Carrier
    upper_xz = [
        (-0.024, 0.068),
        (-0.024, 0.084),
        (-0.018, 0.092),
        (0.018, 0.092),
        (0.024, 0.084),
        (0.024, 0.068),
    ]
    _add_extruded_xz_y(pb, upper_xz, 0.062, -0.244, "primary", bevel=0.0024, bevel_segs=1)
    # Recessed ejection port cavity (+X right side) + silver bolt face + brass deflector bump
    _add_box(pb, (0.0235, -0.108, 0.076), (0.005, 0.056, 0.016), "grip")
    _add_box(pb, (0.0225, -0.104, 0.076), (0.004, 0.036, 0.011), "steel")
    _add_box(pb, (0.0275, -0.074, 0.076), (0.007, 0.012, 0.015), "primary", rot=(0.0, 0.0, 0.35), bevel=0.0015)
    # Folding left-side charging handle & safety accent badge
    _add_box(pb, (-0.033, -0.172, 0.074), (0.022, 0.018, 0.012), "steel", bevel=0.002)
    _add_cyl(pb, (-0.042, -0.172, 0.074), (-0.042, -0.156, 0.074), 0.0055, 0.0045, "grip", segments=8)
    _add_box(pb, (0.0, -0.194, 0.058), (0.053, 0.032, 0.008), "accent", bevel=0.0012)
    # Ambidextrous fire selector paddle
    for sx in (-1.0, 1.0):
        _add_box(pb, (sx * 0.0265, 0.008, 0.048), (0.005, 0.018, 0.007), "accent", rot=(0.35, 0.0, 0.0))

    # 3. Slotted Picatinny Top Rail + Side Accessory Rail Panels + Flip-Up Front Sight
    _add_picatinny_rail(pb, y_back=0.052, y_front=-0.236, z_base=0.091, width=0.022, height=0.009, teeth=10, slot="primary")
    for sx in (-1.0, 1.0):
        _add_box(pb, (sx * 0.027, -0.205, 0.056), (0.006, 0.068, 0.014), "primary", bevel=0.0012)
    # Protective winged flip-up front iron post
    _add_box(pb, (0.0, -0.228, 0.104), (0.018, 0.016, 0.009), "primary", bevel=0.0015)
    for sx in (-1.0, 1.0):
        _add_box(pb, (sx * 0.008, -0.228, 0.114), (0.0032, 0.013, 0.016), "primary", rot=(0.0, sx * 0.14, 0.0))
    _add_box(pb, (0.0, -0.228, 0.114), (0.0026, 0.003, 0.014), "steel")

    # 4. Ergonomic Stippled Pistol Grip centered at (0, 0, 0) + Curved Trigger Guard & Skeleton Trigger
    grip_prof = [
        (0.038, 0.034),
        (-0.006, 0.034),
        (-0.016, 0.002),
        (-0.012, -0.026),
        (0.006, -0.086),
        (0.048, -0.076),
        (0.052, -0.018),
        (0.044, 0.016),
    ]
    _add_extruded_yz(pb, grip_prof, 0.032, "grip", bevel=0.0055, bevel_segs=1)
    _add_box(pb, (0.0, 0.026, -0.084), (0.034, 0.044, 0.010), "primary", rot=(-0.22, 0.0, 0.0), bevel=0.002)
    # Curved guard bow + skeletonized trigger
    _add_box(pb, (0.0, -0.032, -0.017), (0.014, 0.052, 0.0065), "secondary", bevel=0.0015)
    _add_box(pb, (0.0, -0.056, -0.002), (0.014, 0.007, 0.030), "secondary", rot=(-0.25, 0.0, 0.0), bevel=0.0015)
    _add_box(pb, (0.0, -0.024, 0.004), (0.0055, 0.008, 0.022), "steel", rot=(0.28, 0.0, 0.0), bevel=0.001)

    # 5. Ribbed Extended Angled Stick Magazine with Witness Holes & Bumper Basepad
    mag_rot = (-0.22, 0.0, 0.0)
    _add_box(pb, (0.0, -0.128, -0.102), (0.026, 0.038, 0.184), "grip", rot=mag_rot, bevel=0.0035, bevel_segs=1)
    # Vertical grip ribs along magazine spine + side brass witness dots
    for rz in (-0.055, -0.095, -0.135):
        dy = (rz + 0.102) * math.sin(-0.22)
        _add_box(pb, (0.0, -0.128 - dy, rz), (0.029, 0.010, 0.007), "primary", rot=mag_rot)
        for sx in (-1.0, 1.0):
            _add_cyl(pb, (sx * 0.0125, -0.128 - dy, rz), (sx * 0.0145, -0.128 - dy, rz), 0.0026, 0.0026, "brass", segments=6)
    _add_box(pb, (0.0, -0.150, -0.194), (0.033, 0.047, 0.022), "accent", rot=mag_rot, bevel=0.003, bevel_segs=1)

    # 6. Contoured Angled Tactical Foregrip + Handstop under front shroud
    _add_box(pb, (0.0, -0.214, -0.004), (0.024, 0.054, 0.012), "primary", bevel=0.002)
    _add_cyl(pb, (0.0, -0.214, -0.008), (0.0, -0.226, -0.082), 0.0145, 0.013, "grip", segments=10)
    for rz in (-0.026, -0.044, -0.062):
        t = (-0.008 - rz) / 0.074
        cy = -0.214 - 0.012 * t
        _add_cyl(pb, (0.0, cy, rz - 0.003), (0.0, cy, rz + 0.003), 0.0158, 0.0158, "primary", segments=10)
    _add_cyl(pb, (0.0, -0.226, -0.080), (0.0, -0.228, -0.091), 0.0165, 0.0145, "primary", segments=10)

    # 7. Vented Octagonal Barrel Shroud + Exposed Steel Barrel + Slotted 4-Prong Flash Hider (muzzle y=-0.358)
    shroud_xz = [
        (-0.021, 0.036),
        (-0.021, 0.062),
        (-0.013, 0.070),
        (0.013, 0.070),
        (0.021, 0.062),
        (0.021, 0.036),
        (0.013, 0.028),
        (-0.013, 0.028),
    ]
    _add_extruded_xz_y(pb, shroud_xz, -0.236, -0.324, "primary", bevel=0.002, bevel_segs=1)
    # Recessed dark cooling vents on shroud sides & top
    for vy in (-0.256, -0.282, -0.306):
        for sx in (-1.0, 1.0):
            _add_box(pb, (sx * 0.0212, vy, 0.049), (0.003, 0.016, 0.010), "grip")
        _add_box(pb, (0.0, vy, 0.0702), (0.012, 0.016, 0.003), "grip")
    # Inner steel barrel & 4-prong slotted tactical flash hider
    _add_cyl(pb, (0.0, -0.318, 0.049), (0.0, -0.342, 0.049), 0.0135, 0.0135, "steel", segments=12)
    _add_cyl(pb, (0.0, -0.340, 0.049), (0.0, -0.358, 0.049), 0.0150, 0.0142, "primary", segments=10)
    for ang_deg in (0.0, 90.0):
        rad = math.radians(ang_deg)
        _add_box(pb, (0.0, -0.350, 0.049), (0.031, 0.012, 0.0055), "grip", rot=(0.0, rad, 0.0))
    _add_cyl(pb, (0.0, -0.354, 0.049), (0.0, -0.359, 0.049), 0.0085, 0.0085, "grip", segments=8)

    # 8. Sculpted Folding Skeleton Stock (+Y rear, y_max = +0.182 -> total Y span = 0.540 m)
    _add_box(pb, (0.0, 0.070, 0.066), (0.038, 0.022, 0.046), "primary", bevel=0.0035, bevel_segs=1)
    _add_cyl(pb, (0.019, 0.072, 0.042), (0.019, 0.072, 0.090), 0.0065, 0.0065, "steel", segments=8)
    _add_box(pb, (0.0, 0.125, 0.078), (0.016, 0.106, 0.015), "primary", bevel=0.0025)
    _add_box(pb, (0.0, 0.125, 0.032), (0.014, 0.106, 0.013), "primary", rot=(0.24, 0.0, 0.0), bevel=0.002)
    _add_box(pb, (0.0, 0.174, 0.048), (0.032, 0.016, 0.092), "grip", bevel=0.0035, bevel_segs=1)

    # 9. Sculpted Hollow Chamfered Holographic Reflex Sight (window centered at y=-0.056, z=0.126!)
    _add_chamfered_hollow_optic(
        pb,
        y_center=-0.056,
        z_center=0.126,
        inner_w=0.029,
        inner_h=0.025,
        depth=0.052,
        wall=0.0044,
        slot_body="primary",
        slot_accent="steel",
        is_compact=False,
    )

    pb.build_object(bpy, "KerisSmgBody", mat_atlas)

    # Recessed blue-tinted semi-transparent glass lens inside reflex frame
    gl = SplitPartBuilder()
    _add_box(gl, (0.0, -0.064, 0.126), (0.0265, 0.0020, 0.0225), "primary", smooth=False)
    gl.build_object(bpy, "KerisOpticLens", mat_glass)

    # Crisp glowing emerald-cyan holographic reticle dot + bracket ticks
    opt = SplitPartBuilder()
    _add_box(opt, (0.0, -0.056, 0.126), (0.0028, 0.0022, 0.0028), "primary", smooth=False)
    for sx in (-0.0085, 0.0085):
        _add_box(opt, (sx, -0.056, 0.126), (0.0032, 0.0018, 0.0012), "primary", smooth=False)
    _add_box(opt, (0.0, -0.056, 0.1185), (0.0012, 0.0018, 0.0032), "primary", smooth=False)
    opt.build_object(bpy, "KerisOpticReticle", mat_optic)


# ---------------------------------------------------------------------------
# 2. VM-SNIPER — `MK110` Long-Barrel Scoped DMR / Sniper Rifle (0.96 m, facing -Y)
# ---------------------------------------------------------------------------


def build_vm_sniper(bpy: Any) -> None:
    gun_a, gun_r, gun_b = pbr.gen_brushed_metal_maps(size=256, seed=711, base=(0.22, 0.24, 0.28), wear=0.46)
    tan_a, tan_r, tan_b = pbr.gen_painted_armor_maps(
        size=256, seed=712, base=(0.48, 0.43, 0.34), mud_bottom=0.06, scratches=0.34
    )
    gun_r_cal = np.clip(gun_r * 0.85 + 0.04, 0.16, 0.50).astype(np.float32)
    gun_m_cal = np.clip(0.84 - (gun_r - 0.30) * 0.35, 0.62, 0.94).astype(np.float32)
    tan_r_cal = np.clip(tan_r * 0.95 + 0.04, 0.32, 0.76).astype(np.float32)
    tan_m_cal = np.clip(0.24 + np.clip((0.36 - tan_r) * 2.5, 0.0, 1.0) * 0.48, 0.14, 0.78).astype(np.float32)

    mat_atlas = _build_weapon_atlas(
        "Mk110SniperAtlas",
        primary_albedo=gun_a,
        primary_bump=gun_b,
        primary_rough=gun_r_cal,
        primary_metal=gun_m_cal,
        secondary_albedo=tan_a,
        secondary_bump=tan_b,
        secondary_rough=tan_r_cal,
        secondary_metal=tan_m_cal,
        steel_hex="#A4B0BE",
        steel_rough=0.20,
        steel_metal=0.94,
        grip_hex="#1A1E24",
        grip_rough=0.80,
        grip_style="diamond",
        accent_hex="#D94B1E",
        accent_rough=0.34,
        accent_metal=0.28,
        brass_hex="#C8A04C",
        bump_strength=0.40,
        seed=711,
        jpeg_quality=74,
    )
    mat_glass = make_solid_material(
        bpy, "Mk110ScopeGlass", "#0C1B2B", roughness=0.05, metallic=0.40
    )
    mat_led = make_solid_material(
        bpy, "Mk110RangeLed", "#FF3424", emission_hex="#FF2A18", emission_strength=3.8
    )

    pb = SplitPartBuilder(default_split_deg=48.0)

    # 1. Machined Beveled Billet DMR Upper + Lower Receiver (y: -0.142 .. +0.102)
    upper_xz = [
        (-0.023, 0.052),
        (-0.023, 0.080),
        (-0.016, 0.090),
        (0.016, 0.090),
        (0.023, 0.080),
        (0.023, 0.052),
    ]
    _add_extruded_xz_y(pb, upper_xz, 0.100, -0.142, "primary", bevel=0.0025, bevel_segs=1)
    _add_box(pb, (0.0, -0.026, 0.036), (0.042, 0.212, 0.036), "secondary", bevel=0.004, bevel_segs=1)
    # Recessed ejection port, dust cover, brass deflector, forward assist & T-charging handle
    _add_box(pb, (0.0228, -0.046, 0.070), (0.005, 0.072, 0.017), "grip")
    # Dark raceway behind the deflector for the reciprocating bolt handle
    _add_box(pb, (0.0221, 0.036, 0.0735), (0.003, 0.068, 0.0075), "grip")
    _add_box(pb, (0.027, -0.002, 0.070), (0.008, 0.016, 0.016), "primary", rot=(0.0, 0.0, 0.42), bevel=0.0018)
    _add_cyl(pb, (0.022, 0.034, 0.062), (0.034, 0.056, 0.060), 0.0075, 0.009, "steel", segments=8)
    _add_box(pb, (0.0, 0.108, 0.082), (0.042, 0.016, 0.011), "steel", bevel=0.002)
    # Flared 7.62 magwell + ribbed 20-round DMR magazine with floorplate
    _add_box(pb, (0.0, -0.104, 0.020), (0.047, 0.078, 0.044), "secondary", bevel=0.004, bevel_segs=1)
    _add_box(pb, (0.0, -0.106, -0.0022), (0.033, 0.064, 0.0015), "grip")  # dark well mouth, seen with the magazine out

    # 2. Ergonomic Checkered Pistol Grip at (0, 0, 0) + Trigger Guard & Match Trigger
    grip_prof = [
        (0.042, 0.026),
        (-0.006, 0.026),
        (-0.016, -0.020),
        (0.012, -0.090),
        (0.056, -0.080),
        (0.056, -0.016),
    ]
    _add_extruded_yz(pb, grip_prof, 0.033, "grip", bevel=0.005, bevel_segs=1)
    _add_box(pb, (0.0, -0.034, -0.018), (0.015, 0.062, 0.0065), "primary", bevel=0.0015)
    _add_box(pb, (0.0, -0.026, 0.003), (0.0055, 0.008, 0.024), "steel", rot=(0.24, 0.0, 0.0), bevel=0.001)

    # 3. Precision Tactical DMR Stock with Adjustable Cheek Riser, Thumbwheel & Monopod Stub (+Y to +0.295)
    _add_cyl(pb, (0.0, 0.096, 0.068), (0.0, 0.280, 0.068), 0.0185, 0.0185, "primary", segments=10)
    _add_box(pb, (0.0, 0.194, 0.064), (0.036, 0.188, 0.032), "secondary", bevel=0.004, bevel_segs=1)
    # Contoured raised cheek rest + vertical adjustment posts + thumbwheel dial
    _add_box(pb, (0.0, 0.212, 0.095), (0.042, 0.128, 0.022), "grip", bevel=0.005, bevel_segs=1)
    for py in (0.178, 0.244):
        _add_cyl(pb, (0.0, py, 0.076), (0.0, py, 0.092), 0.006, 0.006, "steel", segments=8)
    _add_cyl(pb, (0.0, 0.214, 0.034), (0.0, 0.214, 0.052), 0.014, 0.014, "steel", segments=10)
    # Lower skeleton strut + monopod foot + ribbed rubber recoil buttpad
    _add_box(pb, (0.0, 0.208, 0.008), (0.024, 0.158, 0.022), "secondary", rot=(0.14, 0.0, 0.0), bevel=0.003)
    _add_cyl(pb, (0.0, 0.264, -0.022), (0.0, 0.264, 0.004), 0.0085, 0.0075, "steel", segments=8)
    _add_box(pb, (0.0, 0.286, 0.036), (0.042, 0.018, 0.118), "grip", bevel=0.004, bevel_segs=1)

    # 4. Sculpted Octagonal Free-Float M-LOK Handguard (y: -0.442 .. -0.142) + Notched Picatinny Rail
    hg_xz = [
        (-0.023, 0.048),
        (-0.023, 0.076),
        (-0.014, 0.088),
        (0.014, 0.088),
        (0.023, 0.076),
        (0.023, 0.048),
        (0.014, 0.036),
        (-0.014, 0.036),
    ]
    _add_extruded_xz_y(pb, hg_xz, -0.142, -0.440, "secondary", bevel=0.0022, bevel_segs=1)
    # Barrel nut clamp collar + screws
    _add_box(pb, (0.0, -0.156, 0.062), (0.050, 0.030, 0.054), "primary", bevel=0.003)
    # Ribbed M-LOK cooling vent slots along sides & 45-deg upper chamfers
    for vy in (-0.194, -0.252, -0.310, -0.368, -0.416):
        for sx in (-1.0, 1.0):
            _add_box(pb, (sx * 0.0234, vy, 0.062), (0.0035, 0.038, 0.012), "grip")
            _add_box(pb, (sx * 0.0190, vy, 0.082), (0.0035, 0.034, 0.008), "grip", rot=(0.0, sx * 0.78, 0.0))
    # Continuous slotted Picatinny top rail from receiver over handguard
    _add_picatinny_rail(pb, y_back=0.090, y_front=-0.434, z_base=0.089, width=0.023, height=0.009, teeth=14, slot="primary")

    # 5. Fluted Heavy Stainless Barrel + Gas Block + 3-Baffle CNC Sniper Muzzle Brake (muzzle y=-0.665)
    _add_cyl(pb, (0.0, -0.434, 0.064), (0.0, -0.604, 0.064), 0.0158, 0.0138, "steel", segments=14)
    # 6 sculpted longitudinal barrel flutes for genuine machined rifle craft
    for k in range(6):
        ang = (2.0 * math.pi * k) / 6.0 + math.pi / 6.0
        fx = math.cos(ang) * 0.0142
        fz = 0.064 + math.sin(ang) * 0.0142
        _add_cyl(pb, (fx, -0.478, fz), (fx * 0.92, -0.592, 0.064 + math.sin(ang) * 0.0130), 0.0024, 0.0020, "primary", segments=6)
    # Low-profile pinned gas block & stainless gas tube peeking forward
    _add_box(pb, (0.0, -0.456, 0.060), (0.024, 0.034, 0.038), "primary", bevel=0.003, bevel_segs=1)
    _add_cyl(pb, (0.0, -0.436, 0.081), (0.0, -0.456, 0.081), 0.0035, 0.0035, "steel", segments=6)
    # Sculpted 3-chamber slotted CNC sniper muzzle brake (y: -0.603 .. -0.665)
    _add_cyl(pb, (0.0, -0.600, 0.064), (0.0, -0.610, 0.064), 0.0155, 0.0155, "steel", segments=10)
    _add_box(pb, (0.0, -0.636, 0.064), (0.032, 0.058, 0.026), "primary", bevel=0.0032, bevel_segs=1)
    for by in (-0.618, -0.635, -0.652):
        _add_box(pb, (0.0, by, 0.064), (0.035, 0.008, 0.014), "grip", rot=(0.0, 0.0, 0.14))
    _add_cyl(pb, (0.0, -0.661, 0.064), (0.0, -0.666, 0.064), 0.0078, 0.0078, "grip", segments=8)

    # 6. Articulated Folded Tactical Bipod Legs + Springs + Rubber Feet
    _add_box(pb, (0.0, -0.414, 0.026), (0.042, 0.044, 0.022), "primary", bevel=0.003)
    for sx in (-1.0, 1.0):
        # Hinge lug & tension spring
        _add_cyl(pb, (sx * 0.024, -0.412, 0.022), (sx * 0.032, -0.340, 0.018), 0.0092, 0.0088, "primary", segments=8)
        _add_cyl(pb, (sx * 0.032, -0.340, 0.018), (sx * 0.034, -0.256, 0.018), 0.0074, 0.0074, "steel", segments=8)
        _add_cyl(pb, (sx * 0.022, -0.398, 0.030), (sx * 0.026, -0.354, 0.025), 0.0042, 0.0042, "steel", segments=6)
        # Flared ribbed rubber footpad
        _add_cyl(pb, (sx * 0.034, -0.256, 0.018), (sx * 0.034, -0.240, 0.018), 0.0135, 0.0115, "grip", segments=8)

    # 7. Precision Multi-Step Variable-Zoom Tactical Scope (tube centered at z = 0.140!)
    # Cantilever monolithic mount base + chamfered twin rings with cap screws
    _add_box(pb, (0.0, -0.062, 0.104), (0.028, 0.132, 0.014), "primary", bevel=0.0025)
    for ry in (-0.010, -0.115):
        _add_box(pb, (0.0, ry, 0.116), (0.030, 0.022, 0.028), "primary", bevel=0.0025)
        _add_cyl(pb, (0.0, ry + 0.012, 0.140), (0.0, ry - 0.012, 0.140), 0.0245, 0.0245, "primary", segments=14)
        for sx in (-0.023, 0.023):
            _add_box(pb, (sx, ry, 0.140), (0.007, 0.022, 0.010), "steel")
    # Multi-step scope body: ocular diopter bell -> magnification ring + throw lever -> 34mm tube -> turret saddle -> flared objective bell & sunshade
    _add_cyl(pb, (0.0, 0.090, 0.140), (0.0, 0.034, 0.140), 0.0255, 0.0245, "primary", segments=14)
    _add_cyl(pb, (0.0, 0.034, 0.140), (0.0, 0.014, 0.140), 0.0235, 0.0200, "grip", segments=14)
    # Magnification zoom throw lever
    _add_cyl(pb, (-0.016, 0.024, 0.154), (-0.032, 0.024, 0.172), 0.0038, 0.0028, "steel", segments=6)
    _add_cyl(pb, (0.0, 0.016, 0.140), (0.0, -0.150, 0.140), 0.0188, 0.0188, "primary", segments=14)
    # Central turret saddle block
    _add_box(pb, (0.0, -0.062, 0.140), (0.042, 0.044, 0.042), "primary", bevel=0.004, bevel_segs=1)
    # Flared objective bell + threaded front sunshade lip
    _add_cyl(pb, (0.0, -0.148, 0.140), (0.0, -0.220, 0.140), 0.0205, 0.0315, "primary", segments=16)
    _add_cyl(pb, (0.0, -0.218, 0.140), (0.0, -0.268, 0.140), 0.0325, 0.0325, "primary", segments=16)
    # Tall knurled elevation, windage & parallax turrets
    _add_cyl(pb, (0.0, -0.062, 0.158), (0.0, -0.062, 0.184), 0.0138, 0.0128, "steel", segments=12)
    _add_cyl(pb, (0.0, -0.062, 0.183), (0.0, -0.062, 0.187), 0.0110, 0.0110, "brass", segments=10)
    _add_cyl(pb, (0.018, -0.062, 0.140), (0.040, -0.062, 0.140), 0.0125, 0.0115, "steel", segments=12)
    _add_cyl(pb, (-0.018, -0.062, 0.140), (-0.036, -0.062, 0.140), 0.0118, 0.0108, "accent", segments=12)

    body = pb.build_object(bpy, "Mk110SniperBody", mat_atlas)

    # Detachable magazine: the neck reaches into the well, so it slides out without a gap
    mag = SplitPartBuilder(default_split_deg=48.0)
    _add_box(mag, (0.0, -0.106, -0.054), (0.031, 0.062, 0.126), "primary", bevel=0.003, bevel_segs=1)
    for ry in (-0.088, -0.106, -0.124):
        _add_box(mag, (0.0, ry, -0.054), (0.034, 0.007, 0.108), "primary")
    _add_box(mag, (0.0, -0.106, -0.118), (0.035, 0.068, 0.012), "grip", bevel=0.002)
    for sx in (-1.0, 1.0):
        _add_box(mag, (sx * 0.0125, -0.108, 0.013), (0.003, 0.050, 0.010), "primary")
    _add_cyl(mag, (0.0, -0.084, 0.010), (0.0, -0.118, 0.010), 0.0060, 0.0060, "brass", segments=10)
    _add_cyl(mag, (0.0, -0.118, 0.010), (0.0, -0.136, 0.010), 0.0042, 0.0012, "steel", segments=10)
    _attach_part(bpy, mag, "Mk110Magazine", mat_atlas, body, (0.0, -0.106, 0.0))

    # Straight-pull bolt: carrier in the ejection port, slide block and knob behind the deflector
    bolt = SplitPartBuilder(default_split_deg=48.0)
    _add_box(bolt, (0.0244, -0.043, 0.0715), (0.0036, 0.058, 0.0095), "steel", bevel=0.0008)
    _add_box(bolt, (0.0236, 0.016, 0.0735), (0.0050, 0.022, 0.0065), "steel", bevel=0.0010)
    _add_cyl(bolt, (0.0240, 0.017, 0.0740), (0.0470, 0.020, 0.0690), 0.0036, 0.0032, "steel", segments=8)
    _add_cyl(bolt, (0.0450, 0.020, 0.0694), (0.0510, 0.0205, 0.0682), 0.0058, 0.0082, "grip", segments=12)
    _add_cyl(bolt, (0.0510, 0.0205, 0.0682), (0.0570, 0.0210, 0.0670), 0.0082, 0.0060, "grip", segments=12)
    _attach_part(bpy, bolt, "Mk110Bolt", mat_atlas, body, (0.0, 0.016, 0.0720))

    # Recessed blue-coated sapphire objective & ocular glass lenses
    gl = SplitPartBuilder()
    _add_cyl(gl, (0.0, -0.262, 0.140), (0.0, -0.269, 0.140), 0.0285, 0.0285, "primary", segments=18)
    _add_cyl(gl, (0.0, 0.087, 0.140), (0.0, 0.092, 0.140), 0.0215, 0.0215, "primary", segments=18)
    gl.build_object(bpy, "Mk110ScopeGlassMesh", mat_glass)

    # Rangefinder status LED on scope ocular housing
    ld = SplitPartBuilder()
    _add_box(ld, (-0.020, 0.068, 0.156), (0.0048, 0.0048, 0.0048), "primary", smooth=False)
    ld.build_object(bpy, "Mk110RangeLedMesh", mat_led)


# ---------------------------------------------------------------------------
# 3. VM-SIDEARM — `Casull 6` Heavy Big-Bore Tactical Revolver (0.34 m, facing -Y)
# ---------------------------------------------------------------------------


def _add_fluted_revolver_cylinder(
    pb: SplitPartBuilder,
    y_back: float,
    y_front: float,
    z_center: float,
    radius: float,
    flute_depth: float,
    slot: str,
) -> None:
    """Sculpt a genuine 6-fluted revolver cylinder with real recessed concave longitudinal flutes."""
    n_seg = 36
    pts_outer: list[tuple[float, float]] = []
    pts_fluted: list[tuple[float, float]] = []
    for k in range(n_seg):
        ang = (2.0 * math.pi * k) / float(n_seg)
        # 6 concave flute lobes centered between chambers
        wave = max(0.0, math.cos(6.0 * ang))
        flute_cut = flute_depth * (wave ** 1.45)
        pts_outer.append((math.cos(ang) * radius, z_center + math.sin(ang) * radius))
        rf = radius - flute_cut
        pts_fluted.append((math.cos(ang) * rf, z_center + math.sin(ang) * rf))

    # Build 4-ring lofted cylinder: rear rim -> rear flute body -> front flute body -> front bevel
    length = abs(y_back - y_front)
    y_rings = [
        (y_back, pts_outer, 0.96),
        (y_back - length * 0.16, pts_fluted, 1.0),
        (y_front + length * 0.14, pts_fluted, 1.0),
        (y_front, pts_outer, 0.94),
    ]
    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for y_pos, pts, scale_r in y_rings:
        ring: list[bmesh.types.BMVert] = []
        for x, z in pts:
            rx = x * scale_r
            rz = z_center + (z - z_center) * scale_r
            ring.append(tmp.verts.new((rx, y_pos, rz)))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for k in range(n_seg):
            nk = (k + 1) % n_seg
            tmp.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
    tmp.faces.new(list(reversed(rings[0])))
    tmp.faces.new(rings[-1])
    pb.merge_closed(tmp, slot, smooth=True, split_angle_deg=48.0)


# Hinge axis of the crane (parallel to Y) at the frame's lower left edge; the shooter's left is +X
CASULL_CRANE = (0.0150, -0.0415, 0.0310)


def build_vm_sidearm(bpy: Any) -> None:
    steel_a, steel_r, steel_b = pbr.gen_brushed_metal_maps(size=256, seed=721, base=(0.66, 0.70, 0.75), wear=0.38)
    matte_a, matte_r, matte_b = pbr.gen_brushed_metal_maps(size=256, seed=722, base=(0.16, 0.18, 0.22), wear=0.44)
    steel_r_cal = np.clip(steel_r * 0.72 + 0.04, 0.14, 0.42).astype(np.float32)
    steel_m_cal = np.clip(0.92 - (steel_r - 0.30) * 0.25, 0.76, 0.96).astype(np.float32)
    matte_r_cal = np.clip(matte_r * 0.95 + 0.08, 0.26, 0.62).astype(np.float32)
    matte_m_cal = np.clip(0.74 - (matte_r - 0.34) * 0.35, 0.50, 0.86).astype(np.float32)

    mat_atlas = _build_weapon_atlas(
        "CasullRevolverAtlas",
        primary_albedo=steel_a,
        primary_bump=steel_b,
        primary_rough=steel_r_cal,
        primary_metal=steel_m_cal,
        secondary_albedo=matte_a,
        secondary_bump=matte_b,
        secondary_rough=matte_r_cal,
        secondary_metal=matte_m_cal,
        steel_hex="#B4C0CC",
        steel_rough=0.18,
        steel_metal=0.94,
        grip_hex="#342318",
        grip_rough=0.72,
        grip_style="walnut",
        accent_hex="#D82C1E",
        accent_rough=0.28,
        accent_metal=0.20,
        brass_hex="#D8AA42",
        brass_rough=0.22,
        brass_metal=0.92,
        bump_strength=0.38,
        seed=721,
        jpeg_quality=72,
    )
    mat_glass = make_solid_material(
        bpy,
        "CasullOpticGlass",
        "#2A92D8",
        roughness=0.05,
        metallic=0.18,
        emission_hex="#1C6EA8",
        emission_strength=0.32,
        alpha=0.18,
    )
    mat_optic = make_solid_material(
        bpy, "CasullOpticGlow", "#FF381E", emission_hex="#FF381E", emission_strength=4.2
    )

    pb = SplitPartBuilder(default_split_deg=48.0)

    # 1. Sculpted Heavy Chamfered Stainless Revolver Frame + Recoil Shield + Top Strap
    frame_prof = [
        (0.052, 0.086),
        (0.022, 0.090),
        (0.005, 0.088),
        (0.004, 0.028),
        (-0.082, 0.028),
        (-0.094, 0.044),
        (-0.094, 0.086),
        (-0.080, 0.086),
        (-0.080, 0.036),
        (0.002, 0.036),
        (0.008, 0.024),
        (0.054, 0.032),
        (0.062, 0.066),
    ]
    _add_extruded_yz(pb, frame_prof, 0.032, "primary", bevel=0.0038, bevel_segs=1)
    # Chamfered top strap bridging over the cylinder window
    _add_box(pb, (0.0, -0.040, 0.089), (0.025, 0.128, 0.013), "primary", bevel=0.0025, bevel_segs=1)
    # Sculpted rounded rear recoil shield (flared around cylinder rear, leaving clean sightline to brass rims)
    _add_cyl(pb, (0.0, 0.005, 0.058), (0.0, 0.028, 0.058), 0.0245, 0.0210, "primary", segments=14)
    # Side cylinder-release thumb latch (-X left side) + frame pins
    _add_box(pb, (-0.0185, 0.028, 0.062), (0.006, 0.022, 0.011), "secondary", bevel=0.0018)
    for sx in (-1.0, 1.0):
        _add_cyl(pb, (sx * 0.015, 0.028, 0.044), (sx * 0.0175, 0.028, 0.044), 0.0026, 0.0026, "secondary", segments=6)

    # Checkered exposed hammer spur curving back
    hammer_prof = [
        (0.044, 0.080),
        (0.066, 0.094),
        (0.078, 0.088),
        (0.068, 0.074),
        (0.046, 0.064),
    ]
    _add_extruded_yz(pb, hammer_prof, 0.010, "secondary", bevel=0.0018, bevel_segs=1)

    # 3. Sculpted Heavy Slab-Sided Barrel + True Vented Top Rib + Full Underlug (muzzle y=-0.258, z=0.072)
    barrel_xz = [
        (-0.0135, 0.042),
        (-0.0145, 0.080),
        (-0.0100, 0.088),
        (0.0100, 0.088),
        (0.0145, 0.080),
        (0.0135, 0.042),
        (0.0095, 0.038),
        (-0.0095, 0.038),
    ]
    _add_extruded_xz_y(pb, barrel_xz, -0.086, -0.254, "primary", bevel=0.0020, bevel_segs=1)
    # Recessed dark rifled muzzle bore & gleaming 11-deg target crown
    _add_cyl(pb, (0.0, -0.250, 0.072), (0.0, -0.258, 0.072), 0.0115, 0.0105, "steel", segments=12)
    _add_cyl(pb, (0.0, -0.255, 0.072), (0.0, -0.259, 0.072), 0.0068, 0.0068, "grip", segments=10)
    # Underlug ejector rod shroud & knurled front lock stud
    _add_cyl(pb, (0.0, -0.084, 0.046), (0.0, -0.228, 0.046), 0.0072, 0.0065, "secondary", segments=10)
    _add_cyl(pb, (0.0, -0.228, 0.046), (0.0, -0.238, 0.046), 0.0052, 0.0052, "steel", segments=8)
    # True ventilated top rib: upper rail bridge supported by 5 discrete pillars (real open vent slots!)
    _add_box(pb, (0.0, -0.172, 0.095), (0.0155, 0.160, 0.0055), "secondary", bevel=0.0012)
    for py in (-0.098, -0.135, -0.172, -0.209, -0.244):
        _add_box(pb, (0.0, py, 0.090), (0.014, 0.012, 0.008), "secondary")
    # Sleek ramped front blade sight with crimson fiber-optic rod
    front_sight = [
        (-0.226, 0.097),
        (-0.250, 0.097),
        (-0.250, 0.106),
        (-0.242, 0.106),
    ]
    _add_extruded_yz(pb, front_sight, 0.0055, "secondary", bevel=0.0008)
    _add_cyl(pb, (0.0, -0.236, 0.1045), (0.0, -0.250, 0.1045), 0.0022, 0.0022, "accent", segments=6)

    # 4. Contoured Ergonomic Checkered Walnut Grip Panels (centered at 0,0,0) + Rounded Trigger Guard
    grip_prof = [
        (0.056, 0.034),
        (0.014, 0.030),
        (0.004, 0.006),
        (0.012, -0.022),
        (0.028, -0.052),
        (0.036, -0.078),
        (0.080, -0.064),
        (0.072, -0.018),
        (0.064, 0.010),
    ]
    # Exposed stainless backstrap & grip frame spine
    _add_extruded_yz(pb, grip_prof, 0.022, "primary", bevel=0.003, bevel_segs=1)
    # Contoured checkered walnut side grip scales with palm swell & brass escutcheon screws
    for sx in (-1.0, 1.0):
        _add_extruded_yz(
            pb,
            [(y, z) for (y, z) in grip_prof],
            0.012,
            "grip",
            bevel=0.0035,
            bevel_segs=1,
            xform=Matrix.Translation(Vector((sx * 0.0115, 0.0, 0.0))),
        )
        _add_cyl(pb, (sx * 0.016, 0.044, -0.028), (sx * 0.0185, 0.044, -0.028), 0.0042, 0.0042, "brass", segments=6)
    # Rounded trigger guard bow & curved serrated trigger
    _add_box(pb, (0.0, -0.016, 0.001), (0.013, 0.048, 0.006), "primary", bevel=0.0018)
    _add_box(pb, (0.0, -0.041, 0.014), (0.013, 0.0065, 0.026), "primary", rot=(-0.22, 0.0, 0.0), bevel=0.0018)
    _add_box(pb, (0.0, 0.008, 0.012), (0.013, 0.0065, 0.024), "primary", rot=(0.24, 0.0, 0.0), bevel=0.0018)
    _add_box(pb, (0.0, -0.012, 0.020), (0.0052, 0.007, 0.020), "secondary", rot=(0.26, 0.0, 0.0), bevel=0.001)

    # 5. Low-Profile Slotted Mount & Hollow Chamfered Micro Red-Dot Sight (centered at y=-0.046, z=0.114!)
    _add_picatinny_rail(pb, y_back=-0.018, y_front=-0.074, z_base=0.095, width=0.019, height=0.006, teeth=3, slot="secondary")
    _add_chamfered_hollow_optic(
        pb,
        y_center=-0.046,
        z_center=0.114,
        inner_w=0.022,
        inner_h=0.018,
        depth=0.042,
        wall=0.0038,
        slot_body="secondary",
        slot_accent="steel",
        is_compact=True,
    )

    body = pb.build_object(bpy, "CasullRevolverBody", mat_atlas)

    cyl = SplitPartBuilder(default_split_deg=48.0)
    # 2. True Deeply Fluted 6-Chamber Heavy Revolver Cylinder + 6 Individual Brass Cartridge Rims!
    _add_fluted_revolver_cylinder(cyl, y_back=-0.004, y_front=-0.079, z_center=0.058, radius=0.0268, flute_depth=0.0048, slot="secondary")
    # Central crane axle & star extractor
    _add_cyl(cyl, (0.0, 0.002, 0.058), (0.0, -0.084, 0.058), 0.0055, 0.0055, "steel", segments=8)
    # 6 visible .454 Casull brass cartridge rims protruding slightly at rear cylinder face!
    for k in range(6):
        ang = (2.0 * math.pi * k) / 6.0 + math.pi / 6.0
        cx = math.cos(ang) * 0.0170
        cz = 0.058 + math.sin(ang) * 0.0170
        _add_cyl(cyl, (cx, 0.002, cz), (cx, -0.008, cz), 0.0066, 0.0066, "brass", segments=8)
    # Crane yoke from the hinge to the axle, hidden inside the frame's front post while closed
    _add_extruded_xz_y(
        cyl, [(0.0190, 0.027), (0.0190, 0.036), (0.0055, 0.064), (-0.0055, 0.064), (-0.0055, 0.054), (0.0100, 0.027)], -0.0805, -0.0845, "primary"
    )
    _add_cyl(cyl, (CASULL_CRANE[0], -0.0800, CASULL_CRANE[2]), (CASULL_CRANE[0], -0.0900, CASULL_CRANE[2]), 0.0042, 0.0042, "steel", segments=10)
    _attach_part(bpy, cyl, "CasullCylinder", mat_atlas, body, CASULL_CRANE)

    # Recessed blue-tinted semi-transparent lens glass inside micro reflex frame
    gl = SplitPartBuilder()
    _add_box(gl, (0.0, -0.052, 0.114), (0.0205, 0.0018, 0.0168), "primary", smooth=False)
    gl.build_object(bpy, "CasullOpticLens", mat_glass)

    # Glowing crimson pinpoint red-dot reticle
    opt = SplitPartBuilder()
    _add_box(opt, (0.0, -0.046, 0.114), (0.0024, 0.0020, 0.0024), "primary", smooth=False)
    opt.build_object(bpy, "CasullOpticReticle", mat_optic)


# ---------------------------------------------------------------------------
# 4. VM-KATANA — Sculpted Tactical Combat Katana (0.92 m, upright -0.26 rad tilt)
# ---------------------------------------------------------------------------


def build_vm_katana(bpy: Any) -> None:
    """Oriented identically to wonderboy-bat (grip at 0,0,0, upright -0.26 rad tilt)."""
    steel_a, steel_r, steel_m, steel_b = _gen_katana_blade_maps(size=256, seed=731)
    wrap_a, wrap_r, wrap_m, wrap_b = _gen_tsuka_ito_maps(size=256, seed=732)

    mat_atlas = _build_weapon_atlas(
        "KatanaAtlas",
        primary_albedo=steel_a,
        primary_bump=steel_b,
        primary_rough=steel_r,
        primary_metal=steel_m,
        secondary_albedo=wrap_a,
        secondary_bump=wrap_b,
        secondary_rough=wrap_r,
        secondary_metal=wrap_m,
        steel_hex="#262C34",   # forged blackened iron tsuba
        steel_rough=0.38,
        steel_metal=0.84,
        grip_hex="#181D24",
        grip_rough=0.84,
        grip_style="diamond",
        accent_hex="#7A0F14",  # dried crimson blood accent
        accent_rough=0.16,
        accent_metal=0.06,
        brass_hex="#C69A44",   # antique bronze/brass habaki, seppa, fuchi, kashira
        brass_rough=0.28,
        brass_metal=0.88,
        bump_strength=0.42,
        seed=731,
        jpeg_quality=72,
    )

    tilt = Euler((-0.26, 0.0, 0.0), "XYZ").to_matrix().to_4x4()
    pb = SplitPartBuilder(default_split_deg=48.0)

    # 1. Gracefully Waisted Oval Tsuka Hilt centered around (0, 0, 0) (z: -0.115 .. +0.120)
    hilt_tmp = bmesh.new()
    h_steps = 8
    h_segs = 14
    h_rings: list[list[bmesh.types.BMVert]] = []
    for i in range(h_steps + 1):
        t = i / float(h_steps)
        z = -0.104 + t * 0.220
        # Traditional subtle rikko hourglass waist + gentle backward curve
        waist = 1.0 - 0.10 * math.sin(t * math.pi)
        cy = 0.005 * ((t - 0.5) ** 2)
        rx = 0.0132 * waist
        ry = 0.0185 * waist
        ring = []
        for k in range(h_segs):
            a = (2.0 * math.pi * k) / float(h_segs)
            ring.append(hilt_tmp.verts.new(tilt @ Vector((math.cos(a) * rx, cy + math.sin(a) * ry, z))))
        h_rings.append(ring)
    for i in range(h_steps):
        for k in range(h_segs):
            nk = (k + 1) % h_segs
            hilt_tmp.faces.new((h_rings[i][k], h_rings[i][nk], h_rings[i + 1][nk], h_rings[i + 1][k]))
    hilt_tmp.faces.new(list(reversed(h_rings[0])))
    hilt_tmp.faces.new(h_rings[-1])
    pb.merge_closed(hilt_tmp, "secondary", smooth=True)

    # Sleek flush sculpted diamond tsuka-ito cord bands hugging the waisted tsuka
    for i in range(8):
        gz = -0.082 + i * 0.024
        sgn = 1.0 if (i % 2 == 0) else -1.0
        _add_box(pb, (0.0, 0.0, gz), (0.0252, 0.0365, 0.0090), "secondary", rot=(sgn * 0.14, 0.0, 0.0), bevel=0.0024, xform=tilt)

    # Sculpted Bronze Kashira pommel cap, Fuchi hilt collar, and Twin Brass Menuki palm ornaments
    _add_box(pb, (0.0, 0.002, -0.112), (0.026, 0.037, 0.020), "brass", bevel=0.0040, bevel_segs=1, xform=tilt)
    _add_box(pb, (0.0, 0.002, -0.120), (0.021, 0.031, 0.007), "steel", bevel=0.002, xform=tilt)
    _add_box(pb, (0.0, 0.0, 0.113), (0.027, 0.038, 0.015), "brass", bevel=0.0032, bevel_segs=1, xform=tilt)
    for sx, mz in ((-0.0140, 0.022), (0.0140, -0.018)):
        _add_box(pb, (sx, 0.0, mz), (0.0040, 0.013, 0.024), "brass", bevel=0.0014, xform=tilt)

    # 2. Ornate Pierced Iron Tsuba Handguard (true open pierced cutouts!) + Stepped Brass Seppa Washers
    tsuba_tmp = bmesh.new()
    t_segs = 14
    r_out_x, r_out_y = 0.040, 0.048
    r_in_x, r_in_y = 0.029, 0.036
    z_bot, z_top = 0.123, 0.133
    v_ob, v_ot, v_ib, v_it = [], [], [], []
    for k in range(t_segs):
        a = (2.0 * math.pi * k) / float(t_segs)
        ca, sa = math.cos(a), math.sin(a)
        v_ob.append(tsuba_tmp.verts.new(tilt @ Vector((ca * r_out_x, sa * r_out_y, z_bot))))
        v_ot.append(tsuba_tmp.verts.new(tilt @ Vector((ca * r_out_x, sa * r_out_y, z_top))))
        v_ib.append(tsuba_tmp.verts.new(tilt @ Vector((ca * r_in_x, sa * r_in_y, z_bot))))
        v_it.append(tsuba_tmp.verts.new(tilt @ Vector((ca * r_in_x, sa * r_in_y, z_top))))
    for k in range(t_segs):
        nk = (k + 1) % t_segs
        tsuba_tmp.faces.new((v_ob[k], v_ob[nk], v_ot[nk], v_ot[k]))
        tsuba_tmp.faces.new((v_it[k], v_it[nk], v_ib[nk], v_ib[k]))
        tsuba_tmp.faces.new((v_ot[k], v_ot[nk], v_it[nk], v_it[k]))
        tsuba_tmp.faces.new((v_ib[k], v_ib[nk], v_ob[nk], v_ob[k]))
    bmesh.ops.bevel(tsuba_tmp, geom=list(tsuba_tmp.edges), offset=0.0016, segments=1, affect="EDGES", clamp_overlap=True)
    pb.merge_closed(tsuba_tmp, "steel", smooth=True, split_angle_deg=48.0)

    # Central tsuba seppa-dai plate + 4 ornate radial iron spokes (leaving 4 crisp open pierced crescent windows!)
    _add_cyl(pb, (0.0, 0.0, 0.1235), (0.0, 0.0, 0.1325), 0.020, 0.020, "steel", segments=12, xform=tilt)
    for ang in (0.0, math.pi * 0.5, math.pi, math.pi * 1.5):
        cx = math.cos(ang) * 0.024
        cy = math.sin(ang) * 0.029
        _add_box(pb, (cx, cy, 0.128), (0.0085, 0.018, 0.007), "steel", rot=(0.0, 0.0, ang), bevel=0.0012, xform=tilt)
    # Stepped brass Seppa washers flanking Tsuba + trapezoidal grooved brass Habaki collar
    _add_cyl(pb, (0.0, 0.0, 0.1195), (0.0, 0.0, 0.1235), 0.021, 0.021, "brass", segments=12, xform=tilt)
    _add_cyl(pb, (0.0, 0.0, 0.1325), (0.0, 0.0, 0.1365), 0.021, 0.021, "brass", segments=12, xform=tilt)
    hab_prof = [
        (-0.019, 0.136),
        (0.015, 0.136),
        (0.013, 0.168),
        (-0.017, 0.168),
    ]
    _add_extruded_yz(pb, hab_prof, 0.0135, "brass", bevel=0.0018, bevel_segs=1, xform=tilt)

    # 3. Gracefully Curved 18-Step Shinogi-Zukuri Blade with Recessed Bo-Hi Fuller & Faceted Kissaki Tip!
    tmp = bmesh.new()
    steps = 18
    rings: list[list[bmesh.types.BMVert]] = []
    for i in range(steps + 1):
        t = i / float(steps)
        z = 0.164 + t * 0.640  # z_max = 0.804 -> total extent ~0.92 m
        # Traditional graceful sori curvature toward +Y
        curve_y = 0.042 * (t ** 1.85)
        if t < 0.85:
            chord = 0.032 - 0.0055 * t
            half_t = 0.0044 - 0.0013 * t
            fuller_in = 0.0011 * (1.0 - 0.4 * t) if t > 0.05 else 0.0
        else:
            kt = (t - 0.85) / 0.15
            # Curved fukura kissaki point taper
            chord = 0.0265 * (1.0 - (kt ** 1.45) * 0.96)
            half_t = 0.0031 * (1.0 - kt * 0.88)
            fuller_in = 0.0

        y_edge = curve_y - chord * 0.56
        y_hamon = curve_y - chord * 0.14
        y_ridge = curve_y + chord * 0.16
        y_fuller = curve_y + chord * 0.30
        y_spine = curve_y + chord * 0.44

        # 9-point cross-section: razor edge -> subtle convex hira-ji -> crisp shinogi ridge -> bo-hi fuller groove -> peaked mune spine!
        pts = [
            Vector((0.0, y_edge, z)),
            Vector((half_t * 0.58, y_hamon, z)),
            Vector((half_t, y_ridge, z)),
            Vector((max(0.0005, half_t * 0.86 - fuller_in), y_fuller, z)),
            Vector((half_t * 0.72, y_spine, z)),
            Vector((0.0, y_spine + half_t * 0.42, z)),
            Vector((-half_t * 0.72, y_spine, z)),
            Vector((-max(0.0005, half_t * 0.86 - fuller_in), y_fuller, z)),
            Vector((-half_t, y_ridge, z)),
            Vector((-half_t * 0.58, y_hamon, z)),
        ]
        rings.append([tmp.verts.new(tilt @ p) for p in pts])

    n_ring = len(rings[0])
    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for k in range(n_ring):
            nk = (k + 1) % n_ring
            tmp.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
    tmp.faces.new(list(reversed(rings[0])))
    tmp.faces.new(rings[-1])
    # Smooth curvature along blade length, razor-crisp hard edge split on spine/shinogi/edge (> 34 deg)!
    pb.merge_closed(tmp, "primary", smooth=True, split_angle_deg=34.0)

    pb.build_object(bpy, "KatanaBody", mat_atlas)


# ---------------------------------------------------------------------------
# 5. VM-FIRE-AXE — Sculpted Rescue Fire Axe (0.78 m, upright -0.26 rad tilt)
# ---------------------------------------------------------------------------


def build_vm_fire_axe(bpy: Any) -> None:
    """Oriented identically to wonderboy-bat (grip at 0,0,0, upright -0.26 rad tilt)."""
    red_a, red_r, red_m, red_b = _gen_fire_enamel_maps(size=256, seed=741)
    wood_a, wood_r, wood_m, wood_b = _gen_hickory_wood_maps(size=256, seed=742)

    mat_atlas = _build_weapon_atlas(
        "FireAxeAtlas",
        primary_albedo=red_a,
        primary_bump=red_b,
        primary_rough=red_r,
        primary_metal=red_m,
        secondary_albedo=wood_a,
        secondary_bump=wood_b,
        secondary_rough=wood_r,
        secondary_metal=wood_m,
        steel_hex="#C6D0DA",   # mirror-honed gleaming curved cutting edge & pick tip
        steel_rough=0.16,
        steel_metal=0.95,
        grip_hex="#181B20",    # helical ribbed black rubber athletic grip tape
        grip_rough=0.84,
        grip_style="ribbed",
        accent_hex="#D89A1E",  # rescue yellow molded rubber overstrike collar
        accent_rough=0.58,
        accent_metal=0.06,
        brass_hex="#3A4048",   # blackened forged steel rivets & pry-bar pommel
        brass_rough=0.34,
        brass_metal=0.86,
        bump_strength=0.42,
        seed=741,
        jpeg_quality=72,
    )

    tilt = Euler((-0.26, 0.0, 0.0), "XYZ").to_matrix().to_4x4()
    pb = SplitPartBuilder(default_split_deg=48.0)

    # 1. Organically Curved 18-Segment Ergonomic S-Curved Hickory Haft with Fawn's-Foot Swell (z: -0.105 .. +0.668)
    shaft_pts = [
        (0.0, 0.022, -0.100, 0.0195, 0.0275),  # flared fawn's-foot palm swell
        (0.0, 0.011, -0.055, 0.0170, 0.0225),
        (0.0, 0.000, 0.000, 0.0155, 0.0205),   # grip origin (0, 0, 0)
        (0.0, -0.007, 0.085, 0.0150, 0.0205),
        (0.0, -0.009, 0.180, 0.0152, 0.0212),
        (0.0, -0.002, 0.285, 0.0158, 0.0222),
        (0.0, 0.007, 0.395, 0.0165, 0.0235),
        (0.0, 0.011, 0.505, 0.0175, 0.0252),
        (0.0, 0.007, 0.590, 0.0182, 0.0265),
        (0.0, 0.003, 0.664, 0.0178, 0.0260),
    ]
    shaft_tmp = bmesh.new()
    s_rings: list[list[bmesh.types.BMVert]] = []
    s_segs = 18
    for cx, cy, cz, rx, ry in shaft_pts:
        ring = []
        for k in range(s_segs):
            a = (2.0 * math.pi * k) / float(s_segs)
            ring.append(shaft_tmp.verts.new(tilt @ Vector((cx + math.cos(a) * rx, cy + math.sin(a) * ry, cz))))
        s_rings.append(ring)
    for i in range(len(s_rings) - 1):
        for k in range(s_segs):
            nk = (k + 1) % s_segs
            shaft_tmp.faces.new((s_rings[i][k], s_rings[i][nk], s_rings[i + 1][nk], s_rings[i + 1][k]))
    shaft_tmp.faces.new(list(reversed(s_rings[0])))
    shaft_tmp.faces.new(s_rings[-1])
    pb.merge_closed(shaft_tmp, "secondary", smooth=True, split_angle_deg=44.0)

    # Helical overlapping ribbed black rubber athletic grip tape wraps around (0, 0, 0)
    for i in range(9):
        gz = -0.068 + i * 0.022
        cy = 0.014 * max(0.0, (-0.01 - gz) / 0.07) - 0.006 * max(0.0, (gz - 0.01) / 0.11)
        _add_cyl(
            pb,
            (0.0, cy - 0.001, gz - 0.011),
            (0.0, cy + 0.001, gz + 0.011),
            0.0218,
            0.0226,
            "grip",
            segments=12,
            xform=tilt,
        )
    # Forged steel pry-bar pommel cap at handle base
    _add_box(pb, (0.0, 0.023, -0.108), (0.028, 0.052, 0.022), "brass", bevel=0.0045, bevel_segs=2, xform=tilt)
    # Contoured oval molded rescue-yellow rubber overstrike guard collar (hugs shaft curve — zero square cube!)
    collar_tmp = bmesh.new()
    c_specs = [
        (0.010, 0.514, 0.0195, 0.0278),
        (0.009, 0.530, 0.0215, 0.0305),
        (0.008, 0.556, 0.0218, 0.0310),
        (0.007, 0.574, 0.0205, 0.0292),
    ]
    c_rings: list[list[bmesh.types.BMVert]] = []
    for cy, cz, rx, ry in c_specs:
        c_rings.append([
            collar_tmp.verts.new(tilt @ Vector((math.cos(2.0 * math.pi * k / 14.0) * rx, cy + math.sin(2.0 * math.pi * k / 14.0) * ry, cz)))
            for k in range(14)
        ])
    for i in range(len(c_rings) - 1):
        for k in range(14):
            nk = (k + 1) % 14
            collar_tmp.faces.new((c_rings[i][k], c_rings[i][nk], c_rings[i + 1][nk], c_rings[i + 1][k]))
    collar_tmp.faces.new(list(reversed(c_rings[0])))
    collar_tmp.faces.new(c_rings[-1])
    pb.merge_closed(collar_tmp, "accent", smooth=True, split_angle_deg=38.0)
    # Collar retaining bolts & upper steel eye-seating ferrule band
    for sx in (-1.0, 1.0):
        _add_cyl(pb, (sx * 0.020, 0.009, 0.544), (sx * 0.024, 0.009, 0.544), 0.0038, 0.0038, "brass", segments=8, xform=tilt)
    _add_cyl(pb, (0.0, 0.006, 0.574), (0.0, 0.005, 0.584), 0.022, 0.024, "brass", segments=14, xform=tilt)

    # 2. Sculpted Forged Bearded Fire-Axe Head with Convex Cheek Swells (Lofted 3D Forging — zero flat brick!)
    # Proud steel wedge seated in top of haft eye
    _add_box(pb, (0.0, 0.003, 0.666), (0.016, 0.036, 0.010), "steel", bevel=0.002, xform=tilt)

    # Lofted sculpted crimson head body along Y from rear eye (+0.052) forward to blade bevel shoulder (-0.146)
    axe_stations = [
        (0.048, 0.650, 0.580, 0.0185),   # rear poll shoulder
        (0.022, 0.654, 0.576, 0.0245),   # thick oval eye swell
        (-0.014, 0.652, 0.576, 0.0240),  # front eye lug
        (-0.048, 0.658, 0.574, 0.0165),  # forged hollow waist
        (-0.072, 0.665, 0.566, 0.0158),  # sculpted cheek transition
        (-0.100, 0.675, 0.552, 0.0140),  # convex bearded cheek swell
        (-0.128, 0.684, 0.538, 0.0105),  # front shoulder meeting gleaming steel edge
    ]
    head_tmp = bmesh.new()
    ax_rings: list[list[bmesh.types.BMVert]] = []
    for y, zt, zb, hx in axe_stations:
        zm = (zt + zb) * 0.5
        zh = (zt - zb) * 0.5
        # 10-point convex oval-diamond cross-section
        pts = [
            Vector((0.0, y, zt)),
            Vector((hx * 0.52, y, zm + zh * 0.80)),
            Vector((hx * 0.90, y, zm + zh * 0.36)),
            Vector((hx, y, zm)),
            Vector((hx * 0.90, y, zm - zh * 0.36)),
            Vector((hx * 0.52, y, zm - zh * 0.80)),
            Vector((0.0, y, zb)),
            Vector((-hx * 0.52, y, zm - zh * 0.80)),
            Vector((-hx * 0.90, y, zm - zh * 0.36)),
            Vector((-hx, y, zm)),
            Vector((-hx * 0.90, y, zm + zh * 0.36)),
            Vector((-hx * 0.52, y, zm + zh * 0.80)),
        ]
        ax_rings.append([head_tmp.verts.new(tilt @ p) for p in pts])
    for i in range(len(ax_rings) - 1):
        r0 = ax_rings[i]
        r1 = ax_rings[i + 1]
        for k in range(12):
            nk = (k + 1) % 12
            head_tmp.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
    head_tmp.faces.new(list(reversed(ax_rings[0])))
    head_tmp.faces.new(ax_rings[-1])
    pb.merge_closed(head_tmp, "primary", smooth=True, split_angle_deg=44.0)

    # 3. Gleaming Mirror-Honed Curved Cutting Edge Bevel (-Y front, 10 smooth curved stations!)
    edge_tmp = bmesh.new()
    n_arc = 10
    v_bl, v_br, v_tip = [], [], []
    for i in range(n_arc + 1):
        u = i / float(n_arc)  # 0 (top horn) .. 1 (bearded heel)
        z = 0.684 - u * 0.146
        curve = math.sin(u * math.pi)
        yb = -0.126 - 0.016 * curve
        yt = -0.158 - 0.024 * curve
        hw = 0.0095 * (0.72 + 0.28 * curve)
        v_bl.append(edge_tmp.verts.new(tilt @ Vector((-hw, yb, z))))
        v_br.append(edge_tmp.verts.new(tilt @ Vector((hw, yb, z))))
        v_tip.append(edge_tmp.verts.new(tilt @ Vector((0.0, yt, z))))
    for i in range(n_arc):
        edge_tmp.faces.new((v_bl[i], v_bl[i + 1], v_tip[i + 1], v_tip[i]))
        edge_tmp.faces.new((v_br[i + 1], v_br[i], v_tip[i], v_tip[i + 1]))
        edge_tmp.faces.new((v_bl[i + 1], v_bl[i], v_br[i], v_br[i + 1]))
    edge_tmp.faces.new((v_bl[0], v_tip[0], v_br[0]))
    edge_tmp.faces.new((v_br[-1], v_tip[-1], v_bl[-1]))
    pb.merge_closed(edge_tmp, "steel", smooth=True, split_angle_deg=34.0)

    # 4. Sculpted Curved Tapered Back Rescue Pick Spike (+Y rear, beveled diamond section + honed tip!)
    pick_stations = [
        (0.044, 0.622, 0.012, 0.024),
        (0.082, 0.620, 0.010, 0.018),
        (0.120, 0.612, 0.008, 0.013),
        (0.150, 0.598, 0.0055, 0.0085),
    ]
    pick_tmp = bmesh.new()
    pk_rings: list[list[bmesh.types.BMVert]] = []
    for y, zc, hx, hz in pick_stations:
        pts = [
            Vector((0.0, y, zc + hz)),
            Vector((hx, y, zc)),
            Vector((0.0, y, zc - hz)),
            Vector((-hx, y, zc)),
        ]
        pk_rings.append([pick_tmp.verts.new(tilt @ p) for p in pts])
    for i in range(len(pk_rings) - 1):
        for k in range(4):
            nk = (k + 1) % 4
            pick_tmp.faces.new((pk_rings[i][k], pk_rings[i][nk], pk_rings[i + 1][nk], pk_rings[i + 1][k]))
    pick_tmp.faces.new(list(reversed(pk_rings[0])))
    pick_tmp.faces.new(pk_rings[-1])
    pb.merge_closed(pick_tmp, "primary", smooth=True, split_angle_deg=36.0)

    # Honed gleaming steel pick spike tip
    _add_cyl(pb, (0.0, 0.146, 0.599), (0.0, 0.194, 0.576), 0.0075, 0.0014, "steel", segments=6, smooth=True, split_angle_deg=34.0, xform=tilt)

    pb.build_object(bpy, "FireAxeBody", mat_atlas)


# ---------------------------------------------------------------------------
# Entrypoint: build_model(bpy, params)
# ---------------------------------------------------------------------------


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "vm-smg"))
    if variant == "vm-smg":
        build_vm_smg(bpy)
    elif variant == "vm-sniper":
        build_vm_sniper(bpy)
    elif variant == "vm-sidearm":
        build_vm_sidearm(bpy)
    elif variant == "vm-katana":
        build_vm_katana(bpy)
    elif variant == "vm-fire-axe":
        build_vm_fire_axe(bpy)
    else:
        raise ValueError(f"Unsupported wave 2 weapon variant: {variant}")
