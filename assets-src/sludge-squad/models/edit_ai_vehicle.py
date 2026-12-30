"""Blender post-processing editScript for Sludge Squad articulated AI vehicles.

Processes monolithic Hunyuan3D-2.1-mlx vehicle scans (`maverick-truck`, `vehicle-thunder`,
`vehicle-ambulance`) into game-ready articulated Babylon.js glTF 2.0 vehicles:
  1. Runs `edit_ai_hero.py` normalization (texture downscale to 1024px, transform bake,
     `preRotationDeg`, UV-preserving weld & floater strip, and baked `bakeTargetMaxExtent`
     + `bottom-center` `z_min = 0` so `models.json` can use `pivot: "preserve"`).
  2. Surgically carves baked static Hunyuan3D wheel blobs out of all 4 wheel wells on the
     high-resolution mesh, retracts any protruding arch-edge scraps, and decimates the body
     cleanly to the configured triangle budget.
  3. Adds dark mud-coated inner wheel-well arch liners (`WheelWellLiners`) so spinning or
     hard-steered front wheels never expose hollow gaps into the chassis.
  4. Builds true-circular, sculpted PBR articulated wheels (`humvee`, `offroad`,
     `ambulance-front`, `ambulance-dually`) sharing ONE 512x512 UV-PBR material
     (`VehicleWheelPBR`, also reused by `WheelWellLiners`) so total materials stay <= 2.
  5. Repaints garbled AI texture areas in 3D space (Thunder's plaid windows, the Ambulance's
     fake lettering, emblems and rear doors) and splits the roof gun off the body:
       TurretYaw (swivel ring + yoke) > TurretPitch (gun, pivot on the trunnion) > Muzzle.
     The Thunder's flamethrower is cut out of the scan; the Ambulance gets a modelled SMG.
  6. Exports the exact frozen Sludge Squad wheel hierarchy:
       <Chassis Mesh>
       ├── WheelFLPivot (Empty at FL axle, scale 1,1,1) -> WheelFL (local 0,0,0, scale 1,1,1)
       ├── WheelFRPivot (Empty at FR axle, scale 1,1,1) -> WheelFR (local 0,0,0, scale 1,1,1)
       ├── WheelRL      (Mesh at RL axle, scale 1,1,1)
       ├── WheelRR      (Mesh at RR axle, scale 1,1,1)
       └── WheelWellLiners (Static inner arch shields, scale 1,1,1)
     Right-side wheels bake a 180° Z-rotation into mesh vertices (det = +1) instead of
     negative X scale so all 4 wheels have identity scale (1, 1, 1), outward normals, and
     spin cleanly forward under `wheel.rotation.x = +spinRad`.
"""

from __future__ import annotations

from collections import deque
import math
import os
import sys
from typing import Any

import bmesh
import numpy as np
from mathutils import Matrix, Vector

_THIS_DIR = os.path.dirname(os.path.abspath(__file__))
if _THIS_DIR not in sys.path:
    sys.path.insert(0, _THIS_DIR)

import _pbr_textures as pbr
import edit_ai_hero


# ---------------------------------------------------------------------------
# Calibrated Vehicle Presets (Blender Z-up meters: -Y front, +Z up, -X left)
# ---------------------------------------------------------------------------

VEHICLE_PRESETS: dict[str, dict[str, Any]] = {
    "maverick": {
        "preRotationDeg": [0, 0, 0],
        "bakeTargetMaxExtent": 5.2,
        "targetTriangles": 9400,
        "rimTheme": "humvee",
        "wheels": [
            {
                "name": "WheelFL",
                "pivotName": "WheelFLPivot",
                "axleX": -1.01,
                "axleY": -1.755,
                "axleZ": 0.54,
                "radius": 0.54,
                "width": 0.36,
                "style": "humvee",
            },
            {
                "name": "WheelFR",
                "pivotName": "WheelFRPivot",
                "axleX": 1.01,
                "axleY": -1.755,
                "axleZ": 0.54,
                "radius": 0.54,
                "width": 0.36,
                "style": "humvee",
            },
            {
                "name": "WheelRL",
                "axleX": -1.01,
                "axleY": 1.58,
                "axleZ": 0.54,
                "radius": 0.54,
                "width": 0.36,
                "style": "humvee",
            },
            {
                "name": "WheelRR",
                "axleX": 1.01,
                "axleY": 1.58,
                "axleZ": 0.54,
                "radius": 0.54,
                "width": 0.36,
                "style": "humvee",
            },
        ],
    },
    "thunder": {
        "preRotationDeg": [0, 0, 90],
        "bakeTargetMaxExtent": 5.4,
        "targetTriangles": 9400,
        "rimTheme": "offroad",
        "wheels": [
            {
                "name": "WheelFL",
                "pivotName": "WheelFLPivot",
                "axleX": -0.94,
                "axleY": -1.68,
                "axleZ": 0.495,
                "radius": 0.495,
                "width": 0.34,
                "style": "offroad",
            },
            {
                "name": "WheelFR",
                "pivotName": "WheelFRPivot",
                "axleX": 0.94,
                "axleY": -1.68,
                "axleZ": 0.495,
                "radius": 0.495,
                "width": 0.34,
                "style": "offroad",
            },
            {
                "name": "WheelRL",
                "axleX": -0.94,
                "axleY": 1.425,
                "axleZ": 0.495,
                "radius": 0.495,
                "width": 0.34,
                "style": "offroad",
            },
            {
                "name": "WheelRR",
                "axleX": 0.94,
                "axleY": 1.425,
                "axleZ": 0.495,
                "radius": 0.495,
                "width": 0.34,
                "style": "offroad",
            },
        ],
    },
    "ambulance": {
        "preRotationDeg": [0, 0, 0],
        "bakeTargetMaxExtent": 5.8,
        "targetTriangles": 9200,
        "rimTheme": "ambulance",
        "wheels": [
            {
                "name": "WheelFL",
                "pivotName": "WheelFLPivot",
                "axleX": -0.855,
                "axleY": -2.14,
                "axleZ": 0.435,
                "radius": 0.435,
                "width": 0.30,
                "style": "ambulance-front",
            },
            {
                "name": "WheelFR",
                "pivotName": "WheelFRPivot",
                "axleX": 0.855,
                "axleY": -2.14,
                "axleZ": 0.435,
                "radius": 0.435,
                "width": 0.30,
                "style": "ambulance-front",
            },
            {
                "name": "WheelRL",
                "axleX": -0.875,
                "axleY": 1.43,
                "axleZ": 0.445,
                "radius": 0.445,
                "width": 0.52,
                "style": "ambulance-dually",
            },
            {
                "name": "WheelRR",
                "axleX": 0.875,
                "axleY": 1.43,
                "axleZ": 0.445,
                "radius": 0.445,
                "width": 0.52,
                "style": "ambulance-dually",
            },
        ],
    },
}


# Vehicles whose GLB carries its own turret, and the paint colour of that turret's armour.
TURRET_PAINT_BY_RIM_THEME: dict[str, tuple[float, float, float]] = {
    "offroad": (0.40, 0.45, 0.24),
    "ambulance": (0.62, 0.61, 0.57),
}

# ---------------------------------------------------------------------------
# 1. Shared 512x512 UV-PBR Wheel + Wheel-Well Atlas Material
# ---------------------------------------------------------------------------
# UV Layout (Blender UV: u left->right [0..1], v bottom->top [0..1]):
#   TL (u: 0.02..0.48, v: 0.52..0.98): Tire tread band (u = around wheel, v = across width)
#   TR (u: 0.52..0.98, v: 0.52..0.98): Tire sidewall disc (center 0.75, 0.75; r_uv = 0.22)
#   BL (u: 0.02..0.48, v: 0.02..0.48): Rim / beadlock / spokes / hub disc (center 0.25, 0.25; r_uv = 0.22)
#   BR (u: 0.52..0.98, v: 0.02..0.48): Dark matte rubberized wheel-well liner & inner drum


def _build_wheel_atlas_material(bpy: Any, rim_theme: str, seed: int = 701) -> Any:
    """Generate a single crisp 512x512 PBR atlas material shared by all 4 wheels & arch liners."""
    size = 512
    half = size // 2

    albedo = np.zeros((size, size, 3), dtype=np.float32)
    rough = np.full((size, size), 0.88, dtype=np.float32)
    metal = np.zeros((size, size), dtype=np.float32)
    bump = np.full((size, size), 0.5, dtype=np.float32)

    n_coarse = pbr.gen_fbm(half, seed + 1, octaves=4, base_freq=5)
    n_fine = pbr.gen_fbm(half, seed + 2, octaves=4, base_freq=14)
    n_micro = pbr.gen_fbm(half, seed + 3, octaves=3, base_freq=28)

    mud_col = np.array([0.23, 0.175, 0.125], dtype=np.float32)
    mud_dry = np.array([0.34, 0.275, 0.205], dtype=np.float32)
    rubber_dark = np.array([0.075, 0.078, 0.080], dtype=np.float32)
    rubber_scuff = np.array([0.145, 0.142, 0.136], dtype=np.float32)
    rust_col = np.array([0.33, 0.165, 0.095], dtype=np.float32)

    # Row index 0 in image array is bottom (v = 0) in Blender's pack_numpy_texture!
    # Wait: pack_numpy_texture stores array row 0 at v = 0 (bottom) or v = 1 (top)?
    # Let's check: in _pbr_textures.py, img.pixels.foreach_set(rgba.ravel()) places row 0 at bottom (v=0)!
    # So:
    #   v in [0.0..0.5] -> rows [0:half]   (Bottom: BL = cols [0:half], BR = cols [half:size])
    #   v in [0.5..1.0] -> rows [half:size] (Top:    TL = cols [0:half], TR = cols [half:size])

    # ---- Quadrant TL (rows [half:size], cols [0:half]): Tire Tread Band ----
    ty, tx = np.mgrid[0:half, 0:half].astype(np.float32) / float(half)
    # tx = circumferential (0..1 around tire), ty = across tire width (0..1)
    lug_phase = tx * 16.0
    side_shift = np.where(ty > 0.5, 0.5, 0.0)
    center_groove = (np.abs(ty - 0.5) < 0.065).astype(np.float32)
    lat_groove = (np.abs(((lug_phase + side_shift) % 1.0) - 0.5) > 0.30).astype(np.float32)
    shoulder_groove = (np.abs(ty - 0.5) > 0.44).astype(np.float32)
    is_groove = np.clip(np.maximum(center_groove, np.maximum(lat_groove, shoulder_groove)), 0.0, 1.0)
    is_lug = 1.0 - is_groove

    # Asymmetric mud clumps baked into grooves + partial mud coating across 2 arcs so spin reads!
    spin_arc = np.clip(
        np.exp(-((tx - 0.22) / 0.12) ** 2) + 0.85 * np.exp(-((tx - 0.72) / 0.14) ** 2),
        0.0,
        1.0,
    )
    tread_mud = np.clip(is_groove * (0.55 + 0.45 * n_coarse) + spin_arc * 0.42 * n_fine, 0.0, 1.0)
    tread_alb = (
        rubber_dark[None, None, :] * (0.65 + 0.35 * n_micro[..., None]) * is_lug[..., None]
        + rubber_scuff[None, None, :] * (0.28 * n_fine[..., None] * is_lug[..., None])
        + mud_col[None, None, :] * (tread_mud[..., None] * 0.78)
        + mud_dry[None, None, :] * (spin_arc[..., None] * tread_mud[..., None] * 0.30)
    )
    tread_alb = np.clip(tread_alb, 0.03, 0.75)
    tread_r = np.clip(0.84 + 0.10 * tread_mud + 0.04 * (n_micro - 0.5), 0.76, 0.96)
    tread_b = np.clip(0.22 + 0.68 * is_lug + 0.08 * (n_micro - 0.5), 0.0, 1.0)

    albedo[half:size, 0:half] = tread_alb
    rough[half:size, 0:half] = tread_r
    metal[half:size, 0:half] = 0.02
    bump[half:size, 0:half] = tread_b

    # ---- Quadrant TR (rows [half:size], cols [half:size]): Tire Sidewall Disc ----
    sy, sx = np.mgrid[0:half, 0:half].astype(np.float32) / float(half)
    dx = (sx - 0.5) * 2.0
    dy = (sy - 0.5) * 2.0
    rad = np.sqrt(dx * dx + dy * dy)
    ang = np.arctan2(dy, dx)

    # Radial shoulder bite lugs near outer edge + concentric molded sidewall rib rings
    shoulder_ribs = np.clip(np.sin(ang * 24.0) * 0.5 + 0.5, 0.0, 1.0) * np.clip(
        (rad - 0.74) / 0.14, 0.0, 1.0
    )
    sidewall_ring = np.exp(-((rad - 0.66) / 0.022) ** 2) + 0.7 * np.exp(-((rad - 0.56) / 0.018) ** 2)
    # 3 distinct asymmetric mud arcs + splash streaks on sidewall for unmistakable spin readability!
    mud_arc1 = np.exp(-(((ang - 0.65 + math.pi) % (2 * math.pi) - math.pi) / 0.55) ** 2)
    mud_arc2 = 0.75 * np.exp(-(((ang + 1.85 + math.pi) % (2 * math.pi) - math.pi) / 0.42) ** 2)
    mud_arc3 = 0.55 * np.exp(-(((ang - 2.45 + math.pi) % (2 * math.pi) - math.pi) / 0.32) ** 2)
    radial_band = np.clip(1.0 - np.abs(rad - 0.76) * 2.4, 0.0, 1.0)
    sw_mud = np.clip(
        (mud_arc1 + mud_arc2 + mud_arc3) * radial_band * (0.48 + 0.55 * n_coarse)
        + 0.18 * n_fine * np.clip((rad - 0.52) / 0.35, 0.0, 1.0),
        0.0,
        0.92,
    )
    # Subtle chalky sidewall scuff letters/stamps near mid-sidewall on one half
    stamp_ring = np.exp(-((rad - 0.62) / 0.032) ** 2) * np.clip(np.sin(ang * 18.0), 0.0, 1.0)
    stamp_mask = stamp_ring * (np.cos(ang - 0.3) > 0.25).astype(np.float32) * 0.22

    sw_alb = (
        rubber_dark[None, None, :] * (0.78 + 0.28 * n_micro[..., None])
        + rubber_scuff[None, None, :] * (0.20 * shoulder_ribs[..., None] + stamp_mask[..., None])
    )
    sw_alb = sw_alb * (1.0 - sw_mud[..., None] * 0.78) + (
        mud_col[None, None, :] * 0.60 + mud_dry[None, None, :] * 0.40
    ) * (sw_mud[..., None] * 0.85)
    sw_alb = np.clip(sw_alb, 0.03, 0.72)
    sw_r = np.clip(0.80 + 0.14 * sw_mud + 0.04 * (n_micro - 0.5), 0.72, 0.96)
    sw_b = np.clip(0.45 + 0.32 * shoulder_ribs + 0.16 * sidewall_ring + 0.08 * (n_micro - 0.5), 0.0, 1.0)

    albedo[half:size, half:size] = sw_alb
    rough[half:size, half:size] = sw_r
    metal[half:size, half:size] = 0.02
    bump[half:size, half:size] = sw_b

    # ---- Quadrant BL (rows [0:half], cols [0:half]): Rim / Beadlock / Spokes / Hub ----
    ry, rx = np.mgrid[0:half, 0:half].astype(np.float32) / float(half)
    rdx = (rx - 0.5) * 2.0
    rdy = (ry - 0.5) * 2.0
    rr = np.sqrt(rdx * rdx + rdy * rdy)
    rang = np.arctan2(rdy, rdx)

    if rim_theme == "humvee":
        rim_base = np.array([0.30, 0.325, 0.225], dtype=np.float32)  # weathered military olive steel
        rim_hi = np.array([0.56, 0.55, 0.46], dtype=np.float32)
        rim_metal_val = 0.62
        rim_rough_val = 0.46
        bolt_count = 12
        lug_count = 8
    elif rim_theme == "ambulance":
        rim_base = np.array([0.48, 0.49, 0.48], dtype=np.float32)  # weathered commercial rescue steel
        rim_hi = np.array([0.68, 0.69, 0.67], dtype=np.float32)
        rim_metal_val = 0.74
        rim_rough_val = 0.42
        bolt_count = 8
        lug_count = 8
    else:  # "offroad" (Thunder)
        rim_base = np.array([0.34, 0.32, 0.27], dtype=np.float32)  # gunmetal-bronze offroad steel
        rim_hi = np.array([0.62, 0.58, 0.49], dtype=np.float32)
        rim_metal_val = 0.72
        rim_rough_val = 0.40
        bolt_count = 12
        lug_count = 6

    # Concentric rim lip, beadlock bolts, recessed ventilation slots, and central lug ring
    outer_lip = np.exp(-((rr - 0.84) / 0.055) ** 2)
    inner_dish_ao = np.clip(1.0 - 0.42 * np.exp(-((rr - 0.54) / 0.16) ** 2), 0.45, 1.0)
    bead_bolts = (
        np.exp(-((rr - 0.84) / 0.032) ** 2)
        * (np.cos(rang * bolt_count) > 0.72).astype(np.float32)
    )
    lug_nuts = (
        np.exp(-((rr - 0.30) / 0.048) ** 2)
        * (np.cos(rang * lug_count) > 0.62).astype(np.float32)
    )
    vent_holes = (
        np.exp(-((rr - 0.56) / 0.085) ** 2)
        * (np.cos(rang * lug_count + math.pi / lug_count) > 0.48).astype(np.float32)
    )
    hub_cap = (rr < 0.20).astype(np.float32)

    # Asymmetric rust & mud splash across the rim so rotation is crisp at any distance!
    rim_mud_arc = np.clip(
        0.90 * np.exp(-(((rang - 0.55 + math.pi) % (2 * math.pi) - math.pi) / 0.65) ** 2)
        + 0.55 * np.exp(-(((rang + 2.15 + math.pi) % (2 * math.pi) - math.pi) / 0.48) ** 2),
        0.0,
        1.0,
    )
    rim_mud = np.clip(
        rim_mud_arc * (0.35 + 0.55 * n_coarse) * np.clip(rr * 1.15, 0.15, 1.0)
        + 0.16 * np.exp(-((rr - 0.68) / 0.12) ** 2) * n_fine,
        0.0,
        0.82,
    )
    rim_rust = np.clip(
        (0.40 * np.exp(-((rr - 0.74) / 0.10) ** 2) + 0.25 * hub_cap) * np.clip(n_fine - 0.35, 0.0, 1.0) * 2.0,
        0.0,
        0.55,
    )

    rim_alb = rim_base[None, None, :] * (0.85 + 0.24 * n_micro[..., None]) * inner_dish_ao[..., None]
    # Bright metallic highlight on lug nuts, beadlock bolts, and lip scratches
    bright_metal = np.clip(lug_nuts * 0.92 + bead_bolts * 0.78 + outer_lip * 0.38 * (0.45 + 0.55 * n_fine), 0.0, 1.0)
    rim_alb = rim_alb * (1.0 - bright_metal[..., None]) + rim_hi[None, None, :] * bright_metal[..., None]
    # Darken recessed ventilation holes for crisp spoke/window contrast
    rim_alb *= 1.0 - 0.78 * vent_holes[..., None]
    # Blend rust and warm dried mud streaks so rotation reads clearly from chase cam
    rim_alb = rim_alb * (1.0 - rim_rust[..., None] * 0.7) + rust_col[None, None, :] * (rim_rust[..., None] * 0.7)
    rim_alb = rim_alb * (1.0 - rim_mud[..., None] * 0.75) + (
        mud_col[None, None, :] * 0.45 + mud_dry[None, None, :] * 0.55
    ) * (rim_mud[..., None] * 0.85)
    rim_alb = np.clip(rim_alb, 0.03, 0.86)

    rim_r = np.clip(
        rim_rough_val + 0.38 * rim_mud + 0.26 * rim_rust - 0.16 * bright_metal + 0.06 * (n_micro - 0.5),
        0.24,
        0.95,
    )
    rim_m = np.clip(
        rim_metal_val * (1.0 - rim_mud * 0.90) * (1.0 - rim_rust * 0.65) + 0.22 * bright_metal,
        0.02,
        0.92,
    )
    rim_b = np.clip(
        0.50
        + 0.26 * outer_lip
        + 0.28 * bead_bolts
        + 0.32 * lug_nuts
        - 0.34 * vent_holes
        + 0.14 * hub_cap
        + 0.06 * (n_micro - 0.5),
        0.0,
        1.0,
    )

    albedo[0:half, 0:half] = rim_alb
    rough[0:half, 0:half] = rim_r
    metal[0:half, 0:half] = rim_m
    bump[0:half, 0:half] = rim_b

    # ---- Quadrant BR (rows [0:half], cols [half:size]): Dark Rubberized Wheel-Well Liner ----
    ww_base = np.array([0.055, 0.052, 0.048], dtype=np.float32)
    ww_mud = np.clip(n_coarse * 0.55 + n_fine * 0.25 - 0.20, 0.0, 0.65)
    ww_alb = np.clip(
        ww_base[None, None, :] * (0.75 + 0.40 * n_micro[..., None]) * (1.0 - ww_mud[..., None] * 0.5)
        + mud_col[None, None, :] * (ww_mud[..., None] * 0.45),
        0.02,
        0.28,
    )
    albedo[0:half, half:size] = ww_alb
    rough[0:half, half:size] = np.clip(0.90 + 0.06 * (n_micro - 0.5), 0.82, 0.97)
    metal[0:half, half:size] = 0.04
    bump[0:half, half:size] = np.clip(0.42 + 0.22 * n_fine + 0.10 * n_micro, 0.0, 1.0)

    # Turret steel: the liner only samples v 0.08-0.42, so on trucks with a built-in turret the
    # liner is squeezed into the lower half (see _build_wheel_well_liners) and the upper half of
    # this quadrant holds brushed gunmetal (left) and scuffed paint (right).
    if rim_theme in TURRET_PAINT_BY_RIM_THEME:
        r0, r1 = half // 2, half
        c1 = half + half // 2
        gm_a, gm_r, gm_b = pbr.gen_brushed_metal_maps(size=half, seed=seed + 31, base=(0.20, 0.215, 0.235), wear=0.42)
        pt_a, pt_r, pt_b = pbr.gen_painted_armor_maps(
            size=half, seed=seed + 32, base=TURRET_PAINT_BY_RIM_THEME[rim_theme], mud_bottom=0.10, scratches=0.34
        )
        h2 = half // 2
        albedo[r0:r1, half:c1] = gm_a[:h2, :h2]
        rough[r0:r1, half:c1] = np.clip(gm_r[:h2, :h2] + 0.06, 0.30, 0.70)
        metal[r0:r1, half:c1] = 0.80
        bump[r0:r1, half:c1] = gm_b[:h2, :h2]
        albedo[r0:r1, c1:size] = pt_a[:h2, :h2]
        rough[r0:r1, c1:size] = np.clip(pt_r[:h2, :h2], 0.40, 0.85)
        metal[r0:r1, c1:size] = 0.18
        bump[r0:r1, c1:size] = pt_b[:h2, :h2]

    return pbr.make_pbr_textured_material(
        "VehicleWheelPBR",
        albedo,
        roughness_map=rough,
        bump_map=bump,
        bump_strength=0.58,
        metallic=metal,
        jpeg_quality=82,
    )


# ---------------------------------------------------------------------------
# 2. Surgical Wheel-Well Carving & Clean Body Decimation
# ---------------------------------------------------------------------------


def _strip_small_components(bm: bmesh.types.BMesh, min_face_fraction: float = 0.005) -> int:
    """Remove disconnected small floating islands left after wheel carving."""
    bm.faces.ensure_lookup_table()
    total = len(bm.faces)
    if total < 64:
        return 0
    min_faces = max(24, int(total * min_face_fraction))
    visited: set[int] = set()
    components: list[list[Any]] = []
    for face in bm.faces:
        if face.index in visited:
            continue
        comp: list[Any] = []
        queue: deque[Any] = deque([face])
        visited.add(face.index)
        while queue:
            cur = queue.popleft()
            comp.append(cur)
            for edge in cur.edges:
                for linked in edge.link_faces:
                    if linked.index not in visited:
                        visited.add(linked.index)
                        queue.append(linked)
        components.append(comp)
    if len(components) <= 1:
        return 0
    largest = max(len(c) for c in components)
    to_delete: list[Any] = []
    for comp in components:
        if len(comp) < min_faces and len(comp) < largest:
            to_delete.extend(comp)
    if to_delete:
        bmesh.ops.delete(bm, geom=to_delete, context="FACES")
        loose_verts = [v for v in bm.verts if len(v.link_faces) == 0]
        if loose_verts:
            bmesh.ops.delete(bm, geom=loose_verts, context="VERTS")
    return len(to_delete)


def _carve_wheel_wells(chassis_obj: Any, wheels: list[dict[str, Any]]) -> int:
    """Surgically remove baked static Hunyuan3D tire blobs from all 4 wheel wells."""
    mesh = chassis_obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()

    faces_to_delete: set[Any] = set()

    for w in wheels:
        ax = float(w["axleX"])
        ay = float(w["axleY"])
        az = float(w["axleZ"])
        r = float(w["radius"])
        width = float(w["width"])
        side = -1.0 if ax < 0.0 else 1.0
        abs_ax = abs(ax)

        carve_r = float(w.get("carveRadius", r * 1.045))
        # Inner X cuts deep enough to eliminate the baked tire + inner bridge, staying clear of
        # central chassis floor / axles.
        inner_x = float(w.get("carveInnerX", max(0.38, abs_ax - width * 0.66)))
        outer_x = float(w.get("carveOuterX", abs_ax + width * 0.78))
        low_inner_x = max(0.30, inner_x - 0.10)
        low_z_thresh = min(0.32, az * 0.68)

        for face in bm.faces:
            c = face.calc_center_median()
            sx = c.x * side
            is_low = c.z < low_z_thresh
            eff_in = low_inner_x if is_low else inner_x
            eff_out = (outer_x + 0.08) if is_low else outer_x
            if sx < eff_in or sx > eff_out:
                continue
            dy = c.y - ay
            dz = c.z - az
            dist = math.hypot(dy, dz)
            # Widen carve in lower tire contact zone so zero static rubber/pedestal scraps remain
            eff_r = carve_r * 1.15 if is_low else carve_r
            if dist < eff_r:
                faces_to_delete.add(face)
                continue
            # Also catch straddling tire-rim triangles where >= 2 verts are firmly inside tire
            in_count = 0
            for v in face.verts:
                vsx = v.co.x * side
                v_low = v.co.z < low_z_thresh
                v_in = low_inner_x if v_low else inner_x
                if v_in <= vsx <= eff_out:
                    vdist = math.hypot(v.co.y - ay, v.co.z - az)
                    veff = carve_r * 1.12 if v_low else carve_r * 0.995
                    if vdist < veff:
                        in_count += 1
            if in_count >= 2:
                faces_to_delete.add(face)

    deleted_count = len(faces_to_delete)
    if faces_to_delete:
        bmesh.ops.delete(bm, geom=list(faces_to_delete), context="FACES")
        loose_verts = [v for v in bm.verts if len(v.link_faces) == 0]
        if loose_verts:
            bmesh.ops.delete(bm, geom=loose_verts, context="VERTS")

    _strip_small_components(bm, min_face_fraction=0.004)

    # Gently pull upper-arch boundary vertices that still encroach inside the spinning tire
    # envelope radially outward (NEVER push downward below ground!). Delete any straggling
    # lower tire faces that still poke inside the lower half of the wheel cylinder.
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    stray_low_faces: set[Any] = set()
    for w in wheels:
        ax = float(w["axleX"])
        ay = float(w["axleY"])
        az = float(w["axleZ"])
        r = float(w["radius"])
        width = float(w["width"])
        side = -1.0 if ax < 0.0 else 1.0
        abs_ax = abs(ax)
        inner_x = float(w.get("carveInnerX", max(0.38, abs_ax - width * 0.66)))
        outer_x = float(w.get("carveOuterX", abs_ax + width * 0.78))
        clear_r = float(w.get("carveRadius", r * 1.045))

        for v in bm.verts:
            vsx = v.co.x * side
            if vsx < inner_x - 0.04 or vsx > outer_x + 0.04:
                continue
            dy = v.co.y - ay
            dz = v.co.z - az
            dist = math.hypot(dy, dz)
            if 1e-4 < dist < clear_r:
                if dz >= -0.02:
                    # Upper wheel arch: snap cleanly outward to clear spinning tire
                    scale = (clear_r + 0.008) / dist
                    v.co.y = ay + dy * scale
                    v.co.z = az + dz * scale
                elif v.co.z < az * 0.72:
                    for lf in v.link_faces:
                        stray_low_faces.add(lf)

    if stray_low_faces:
        bmesh.ops.delete(bm, geom=list(stray_low_faces), context="FACES")
        loose_verts = [v for v in bm.verts if len(v.link_faces) == 0]
        if loose_verts:
            bmesh.ops.delete(bm, geom=loose_verts, context="VERTS")
        _strip_small_components(bm, min_face_fraction=0.004)

    bm.normal_update()
    bm.to_mesh(mesh)
    mesh.update()
    bm.free()
    return deleted_count


def _carve_maverick_static_turret(chassis_obj: Any) -> int:
    """Surgically remove Hunyuan3D's baked static roof turret & seat so maverick-hmg-turret.glb rotates cleanly."""
    mesh = chassis_obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()

    # In Blender Z-up (-Y front, +Y rear):
    # - Cab roof sits at Z ≈ 2.08-2.13m across Y ∈ [-0.95, +1.05]
    # - Rear cargo pack sits at Y ∈ [+1.15, +2.40], Z <= 2.25m (keep intact!)
    # - Baked static roof turret + gunner seat + forward barrel occupy Z > 2.13m for Y < +1.10m
    turret_faces = [
        f
        for f in bm.faces
        if (
            max(v.co.z for v in f.verts) > 2.15
            and min(v.co.y for v in f.verts) < 1.09
        )
        or (
            f.calc_center_median().z > 2.13
            and f.calc_center_median().y < 1.09
        )
    ]
    deleted = len(turret_faces)
    if turret_faces:
        bmesh.ops.delete(bm, geom=turret_faces, context="FACES")
        loose_verts = [v for v in bm.verts if len(v.link_faces) == 0]
        if loose_verts:
            bmesh.ops.delete(bm, geom=loose_verts, context="VERTS")
        _strip_small_components(bm, min_face_fraction=0.004)

    # Clamp any leftover roof-hatch rim vertices above 2.13m forward of the rear cargo pack
    for v in bm.verts:
        if v.co.y < 1.08 and v.co.z > 2.13:
            v.co.z = 2.125

    bm.normal_update()
    bm.to_mesh(mesh)
    mesh.update()
    bm.free()
    return deleted


def _apply_body_decimation(bpy: Any, chassis_obj: Any, target_triangles: int) -> int:
    """Apply Collapse Decimate directly onto chassis_obj while preserving UVs and smooth shading."""
    mesh = chassis_obj.data
    cur_tris = sum(max(1, len(p.vertices) - 2) for p in mesh.polygons)
    if target_triangles <= 0 or cur_tris <= target_triangles:
        return cur_tris

    ratio = max(0.05, min(0.99, float(target_triangles) / float(cur_tris)))
    mod = chassis_obj.modifiers.new(name="_SLXG_VehicleDecimate", type="DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = ratio
    if hasattr(mod, "use_collapse_triangulate"):
        mod.use_collapse_triangulate = True

    bpy.ops.object.select_all(action="DESELECT")
    chassis_obj.select_set(True)
    bpy.context.view_layer.objects.active = chassis_obj
    bpy.ops.object.modifier_apply(modifier=mod.name)

    mesh = chassis_obj.data
    poly_count = len(mesh.polygons)
    if poly_count > 0:
        mesh.polygons.foreach_set("use_smooth", [True] * poly_count)
        mesh.update()
    return sum(max(1, len(p.vertices) - 2) for p in mesh.polygons)


# ---------------------------------------------------------------------------
# 3. Dark Inner Wheel-Well Arch Backing Liners (Reuses VehicleWheelPBR BR UV)
# ---------------------------------------------------------------------------


def _build_wheel_well_liners(
    bpy: Any,
    chassis_obj: Any,
    wheels: list[dict[str, Any]],
    wheel_mat: Any,
    v_scale: float = 1.0,
) -> Any:
    """Create dark rubberized inner wheel-well arch drums + vertical backing plates."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()

    for w in wheels:
        ax = float(w["axleX"])
        ay = float(w["axleY"])
        az = float(w["axleZ"])
        r = float(w["radius"])
        width = float(w["width"])
        side = -1.0 if ax < 0.0 else 1.0
        abs_ax = abs(ax)
        carve_r = float(w.get("carveRadius", r * 1.045))

        # Upper arch drum sits cleanly outside spinning wheel & tucked strictly inside the
        # upper fender opening (24°..156°) so it NEVER pokes out in front/behind the fenders!
        liner_r = max(carve_r + 0.012, r + 0.044)
        inner_x = side * max(0.42, abs_ax - width * 0.56 - 0.04)
        outer_x = side * (abs_ax + width * 0.24)

        arc_steps = 8
        start_ang = math.radians(24.0)
        end_ang = math.radians(156.0)

        inner_ring: list[Any] = []
        outer_ring: list[Any] = []
        for i in range(arc_steps + 1):
            t = i / float(arc_steps)
            ang = start_ang + (end_ang - start_ang) * t
            py = ay + math.cos(ang) * liner_r
            pz = az + math.sin(ang) * liner_r
            inner_ring.append(bm.verts.new((inner_x, py, pz)))
            outer_ring.append(bm.verts.new((outer_x, py, pz)))

        # Inward-facing upper arch ceiling/drum (visible looking into wheel well under fender)
        for i in range(arc_steps):
            a0, a1 = inner_ring[i], inner_ring[i + 1]
            b0, b1 = outer_ring[i], outer_ring[i + 1]
            verts_quad = (a0, b0, b1, a1) if side < 0.0 else (a0, a1, b1, b0)
            try:
                f = bm.faces.new(verts_quad)
                f.smooth = True
            except ValueError:
                pass

        # Recessed vertical inner backing disc at inner_x (smaller radius r * 0.88 so it stays
        # completely concealed behind the tire profile while blocking hollow gaps when steering!)
        back_r = r * 0.88
        min_back_z = max(0.24, az * 0.56)
        back_segs = 12
        back_ring: list[Any] = []
        for i in range(back_segs):
            ang = (2.0 * math.pi * i) / float(back_segs)
            py = ay + math.cos(ang) * back_r
            pz = max(min_back_z, az + math.sin(ang) * back_r)
            back_ring.append(bm.verts.new((inner_x, py, pz)))
        hub_vert = bm.verts.new((inner_x, ay, max(min_back_z + 0.06, az)))
        for i in range(back_segs):
            v0, v1 = back_ring[i], back_ring[(i + 1) % back_segs]
            verts_tri = (hub_vert, v0, v1) if side < 0.0 else (hub_vert, v1, v0)
            try:
                f = bm.faces.new(verts_tri)
                f.smooth = False
            except ValueError:
                pass

    # Map all liner UVs into BR quadrant (u: 0.56..0.94, v: 0.06..0.44)
    for face in bm.faces:
        for loop in face.loops:
            co = loop.vert.co
            u = 0.58 + (abs(co.y * 0.25) % 0.34)
            v = (0.08 + (abs(co.z * 0.35) % 0.34)) * v_scale
            loop[uv_layer].uv = (u, v)

    mesh = bpy.data.meshes.new("WheelWellLinersMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(wheel_mat)
    mesh.update()

    liner_obj = bpy.data.objects.new("WheelWellLiners", mesh)
    bpy.context.scene.collection.objects.link(liner_obj)
    liner_obj.parent = chassis_obj
    liner_obj.location = Vector((0.0, 0.0, 0.0))
    liner_obj.rotation_euler = (0.0, 0.0, 0.0)
    liner_obj.scale = Vector((1.0, 1.0, 1.0))
    return liner_obj


# ---------------------------------------------------------------------------
# 4. High-Craft True-Circular Articulated Wheel Geometry
# ---------------------------------------------------------------------------


def _map_quadrant_uv(
    face: Any,
    uv_layer: Any,
    region: str,
    radius: float,
    width: float,
    rim_r: float,
) -> None:
    """Assign clean atlas UVs into TL (tread), TR (sidewall), BL (rim), or BR (inner)."""
    if region == "tread":
        # u in [0.02..0.48] along circumference, v in [0.54..0.96] across width
        inv_two_pi = 1.0 / (2.0 * math.pi)
        raw_us: list[float] = []
        raw_vs: list[float] = []
        for loop in face.loops:
            co = loop.vert.co
            ang_t = (math.atan2(co.z, co.y) * inv_two_pi) % 1.0
            raw_us.append(ang_t)
            w_t = max(0.0, min(1.0, (co.x / max(1e-4, width)) + 0.5))
            raw_vs.append(0.54 + w_t * 0.42)
        # Seam fix across atan2 wrap
        if max(raw_us) - min(raw_us) > 0.5:
            raw_us = [u + 1.0 if u < 0.5 else u for u in raw_us]
        for loop, u_val, v_val in zip(face.loops, raw_us, raw_vs):
            # Clamp cleanly into TL quadrant
            u_mapped = 0.02 + (u_val % 1.0) * 0.46
            loop[uv_layer].uv = (u_mapped, v_val)
    elif region == "sidewall":
        # Circular planar UV centered at (0.75, 0.75), radius 0.22
        inv_r = 0.22 / max(1e-4, radius)
        for loop in face.loops:
            co = loop.vert.co
            u = max(0.52, min(0.98, 0.75 + co.y * inv_r))
            v = max(0.52, min(0.98, 0.75 + co.z * inv_r))
            loop[uv_layer].uv = (u, v)
    elif region == "rim":
        # Circular planar UV centered at (0.25, 0.25), radius 0.22
        inv_r = 0.22 / max(1e-4, rim_r)
        for loop in face.loops:
            co = loop.vert.co
            u = max(0.02, min(0.48, 0.25 + co.y * inv_r))
            v = max(0.02, min(0.48, 0.25 + co.z * inv_r))
            loop[uv_layer].uv = (u, v)
    else:  # "inner" dark backing (BR quadrant)
        inv_r = 0.18 / max(1e-4, radius)
        for loop in face.loops:
            co = loop.vert.co
            u = max(0.54, min(0.96, 0.75 + co.y * inv_r))
            v = max(0.04, min(0.46, 0.25 + co.z * inv_r))
            loop[uv_layer].uv = (u, v)


def _add_local_box(
    bm: bmesh.types.BMesh,
    size: tuple[float, float, float],
    center: tuple[float, float, float],
    rot_x: float = 0.0,
) -> list[Any]:
    """Add an oriented box into bm and return its newly created faces."""
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    scale_m = Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    rot_m = Matrix.Rotation(rot_x, 4, "X")
    trans_m = Matrix.Translation(center)
    bmesh.ops.transform(tmp, matrix=trans_m @ rot_m @ scale_m, verts=tmp.verts)
    tmp.normal_update()

    vert_map = {v: bm.verts.new(v.co) for v in tmp.verts}
    new_faces: list[Any] = []
    for f in tmp.faces:
        try:
            nf = bm.faces.new([vert_map[v] for v in f.verts])
            nf.smooth = False
            new_faces.append(nf)
        except ValueError:
            pass
    tmp.free()
    return new_faces


def _build_wheel_mesh(
    bpy: Any,
    name: str,
    side_sign: float,
    radius: float,
    width: float,
    style: str,
    wheel_mat: Any,
) -> Any:
    """Build a crisp, true-circular local (0,0,0) wheel mesh with identity scale (1,1,1).

    Authored first with outer rim face on -X (left side of vehicle). For right-side wheels
    (`side_sign > 0`), bakes a 180-degree Z-rotation directly into mesh vertices (det = +1,
    zero negative scale, outward normals preserved!).
    """
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()

    is_dually = style == "ambulance-dually"
    is_ambulance = style.startswith("ambulance")
    is_offroad = style == "offroad"

    lug_h = 0.0 if is_ambulance else (radius * 0.022)
    carcass_r = radius - lug_h
    rim_r = carcass_r * (0.60 if is_ambulance else 0.54)
    half_w = width * 0.5
    segs = 24

    # Streamlined high-roundness lathe profile (24 segs x 10-12 rings -> crisp & compact!)
    # Outer face is at -half_w (left side); inner face is at +half_w (chassis side).
    if is_dually:
        # Authentic twin rear tires with crisp center split gap + deep concave dually dish!
        dish_x = -half_w * 0.20
        outer_rim_x = -half_w * 0.88
        gap_half = width * 0.045
        profile: list[tuple[float, float, str]] = [
            (half_w * 0.72, rim_r * 0.90, "inner"),
            (half_w * 0.94, carcass_r * 0.82, "sidewall"),
            (half_w * 0.90, carcass_r * 0.98, "tread"),
            (gap_half * 1.45, carcass_r, "tread"),
            (gap_half, carcass_r * 0.84, "inner"),
            (-gap_half, carcass_r * 0.84, "inner"),
            (-gap_half * 1.45, carcass_r, "tread"),
            (-half_w * 0.90, carcass_r * 0.98, "tread"),
            (-half_w * 1.00, carcass_r * 0.80, "sidewall"),
            (outer_rim_x, rim_r, "rim"),
            (dish_x, rim_r * 0.74, "rim"),
            (dish_x - width * 0.12, rim_r * 0.28, "rim"),
        ]
    else:
        dish_depth = half_w * (0.40 if is_offroad else (0.30 if is_ambulance else 0.24))
        rim_face_x = -half_w * 0.86
        dish_x = rim_face_x + dish_depth
        hub_tip_x = dish_x - width * (0.16 if is_offroad else 0.12)
        profile = [
            (half_w * 0.72, rim_r * 0.90, "inner"),
            (half_w * 0.96, carcass_r * 0.80, "sidewall"),
            (half_w * 0.86, carcass_r * 0.98, "tread"),
            (-half_w * 0.86, carcass_r * 0.98, "tread"),
            (-half_w * 1.00, carcass_r * 0.78, "sidewall"),
            (rim_face_x, rim_r, "rim"),
            (rim_face_x + width * 0.04, rim_r * 0.86, "rim"),
            (dish_x, rim_r * 0.74, "rim"),
            (dish_x - width * 0.03, rim_r * 0.32, "rim"),
            (hub_tip_x, rim_r * 0.24, "rim"),
        ]

    rings: list[list[Any]] = []
    for px, pr, _region in profile:
        ring: list[Any] = []
        for s in range(segs):
            ang = (2.0 * math.pi * s) / float(segs)
            ring.append(bm.verts.new((px, math.cos(ang) * pr, math.sin(ang) * pr)))
        rings.append(ring)

    # Connect lathe rings
    for r_idx in range(len(profile) - 1):
        ring_a = rings[r_idx]
        ring_b = rings[r_idx + 1]
        reg_a = profile[r_idx][2]
        reg_b = profile[r_idx + 1][2]
        # Prefer tread on tread bands, rim on rim bands, sidewall on sidewalls
        strip_reg = "tread" if (reg_a == "tread" and reg_b == "tread") else (
            "rim" if (reg_a == "rim" or reg_b == "rim") else (
                "sidewall" if (reg_a == "sidewall" or reg_b == "sidewall") else "inner"
            )
        )
        for s in range(segs):
            sn = (s + 1) % segs
            try:
                f = bm.faces.new((ring_a[s], ring_a[sn], ring_b[sn], ring_b[s]))
                f.smooth = True
                _map_quadrant_uv(f, uv_layer, strip_reg, radius, width, rim_r)
            except ValueError:
                pass

    # Cap inner center and outer hub tip
    try:
        f_in = bm.faces.new(list(reversed(rings[0])))
        f_in.smooth = False
        _map_quadrant_uv(f_in, uv_layer, "inner", radius, width, rim_r)
    except ValueError:
        pass
    try:
        f_out = bm.faces.new(rings[-1])
        f_out.smooth = False
        _map_quadrant_uv(f_out, uv_layer, "rim", radius, width, rim_r)
    except ValueError:
        pass

    # ---- Sculpted Low-Profile Mud-Terrain Tread Blocks (Off-Road / Humvee Only) ----
    # Low-profile 18-block wide mud lugs keep the wheel silhouette genuinely round (never cog-like)
    # while still catching bold rim light on mud-terrain tires! Commercial ambulance tires stay
    # smooth rounded rubber + rich normal-mapped highway/rescue tread.
    if not is_ambulance:
        lug_count = 18
        lug_arc_len = (2.0 * math.pi * carcass_r / float(lug_count)) * 0.66
        lug_radial_center = carcass_r + lug_h * 0.46
        lug_thickness = lug_h * 1.04
        lug_w = width * 0.84
        for k in range(lug_count):
            ang = (2.0 * math.pi * k) / float(lug_count)
            cy = math.cos(ang) * lug_radial_center
            cz = math.sin(ang) * lug_radial_center
            new_fs = _add_local_box(
                bm, (lug_w, lug_thickness, lug_arc_len), (0.0, cy, cz), rot_x=ang
            )
            for nf in new_fs:
                _map_quadrant_uv(nf, uv_layer, "tread", radius, width, rim_r)

    # ---- Style-Specific 3D Sculpted Rim Spokes / Lug Nuts / Beadlock Bolts ----
    if style == "humvee":
        # 8 chunky military lug nuts around portal hub (unmistakable spin readability!)
        rim_x = -half_w * 0.66
        for k in range(8):
            ang = (2.0 * math.pi * k) / 8.0
            r_lug = rim_r * 0.46
            new_fs = _add_local_box(
                bm,
                (0.034, 0.034, 0.034),
                (rim_x, math.cos(ang) * r_lug, math.sin(ang) * r_lug),
                rot_x=ang,
            )
            for nf in new_fs:
                _map_quadrant_uv(nf, uv_layer, "rim", radius, width, rim_r)
    elif style == "offroad":
        # 6 sculpted heavy off-road spokes recessed cleanly in the deep dish
        spoke_x = -half_w * 0.60
        spoke_len = rim_r * 0.58
        spoke_r = rim_r * 0.54
        for k in range(6):
            ang = (2.0 * math.pi * k) / 6.0
            new_fs = _add_local_box(
                bm,
                (0.042, spoke_len, rim_r * 0.17),
                (spoke_x, math.cos(ang) * spoke_r, math.sin(ang) * spoke_r),
                rot_x=ang,
            )
            for nf in new_fs:
                _map_quadrant_uv(nf, uv_layer, "rim", radius, width, rim_r)
    else:
        # Ambulance commercial heavy-duty lug nuts (6 visible protruding studs around center hub)
        lug_x = -half_w * (0.26 if is_dually else 0.60)
        for k in range(6):
            ang = (2.0 * math.pi * k) / 6.0
            r_lug = rim_r * 0.46
            new_fs = _add_local_box(
                bm,
                (0.030, 0.026, 0.026),
                (lug_x, math.cos(ang) * r_lug, math.sin(ang) * r_lug),
                rot_x=ang,
            )
            for nf in new_fs:
                _map_quadrant_uv(nf, uv_layer, "rim", radius, width, rim_r)

    # Recalculate outward normals BEFORE right-side rigid rotation
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    # CRITICAL Scale & Sign Rule: bake 180° Z-rotation into right-side wheel vertices
    # (det = +1 -> outward normals intact, identity scale (1, 1, 1) on every wheel node!)
    if side_sign > 0.0:
        bmesh.ops.transform(bm, matrix=Matrix.Rotation(math.pi, 4, "Z"), verts=bm.verts)

    # Exact radial clamp safety: ensure lowest Z vertex is strictly >= -radius (touches z = 0 cleanly)
    bm.verts.ensure_lookup_table()
    min_z = min((v.co.z for v in bm.verts), default=-radius)
    max_z = max((v.co.z for v in bm.verts), default=radius)
    max_ext_yz = max(abs(min_z), abs(max_z))
    if max_ext_yz > 1e-5 and abs(max_ext_yz - radius) > 1e-4:
        yz_scale = radius / max_ext_yz
        for v in bm.verts:
            v.co.y *= yz_scale
            v.co.z *= yz_scale

    bm.normal_update()

    mesh = bpy.data.meshes.new(f"{name}Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(wheel_mat)
    mesh.update()

    wheel_obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(wheel_obj)

    # Crisp edge split for sharp tread/rim creases while keeping tire sidewalls smooth
    mod = wheel_obj.modifiers.new(name="_SLXG_EdgeSplit", type="EDGE_SPLIT")
    mod.use_edge_angle = True
    mod.split_angle = math.radians(38.0)
    bpy.ops.object.select_all(action="DESELECT")
    wheel_obj.select_set(True)
    bpy.context.view_layer.objects.active = wheel_obj
    bpy.ops.object.modifier_apply(modifier=mod.name)

    return wheel_obj


# ---------------------------------------------------------------------------
# 5. Entry Point: edit_model(bpy, params)
# ---------------------------------------------------------------------------


# ---------------------------------------------------------------------------
# 5b. Texture repaint in 3D space (fixes garbled AI lettering and plaid glass)
# ---------------------------------------------------------------------------


def _texel_maps(mesh: Any, size: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Rasterize the UV charts: per-texel position and face normal, plus a 3 px gutter."""
    pos = np.zeros((size, size, 3), dtype=np.float32)
    nrm = np.zeros((size, size, 3), dtype=np.float32)
    valid = np.zeros((size, size), dtype=bool)
    mesh.calc_loop_triangles()
    uv = np.empty(len(mesh.loops) * 2, dtype=np.float32)
    mesh.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2) * size - 0.5
    co = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
    mesh.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    for tri in mesh.loop_triangles:
        a, b, c = uv[tri.loops[0]], uv[tri.loops[1]], uv[tri.loops[2]]
        x0 = max(0, int(math.floor(min(a[0], b[0], c[0]))))
        x1 = min(size - 1, int(math.ceil(max(a[0], b[0], c[0]))))
        y0 = max(0, int(math.floor(min(a[1], b[1], c[1]))))
        y1 = min(size - 1, int(math.ceil(max(a[1], b[1], c[1]))))
        den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if x1 < x0 or y1 < y0 or abs(den) < 1e-9:
            continue
        gy, gx = np.mgrid[y0 : y1 + 1, x0 : x1 + 1]
        wa = ((b[1] - c[1]) * (gx - c[0]) + (c[0] - b[0]) * (gy - c[1])) / den
        wb = ((c[1] - a[1]) * (gx - c[0]) + (a[0] - c[0]) * (gy - c[1])) / den
        wc = 1.0 - wa - wb
        inside = (wa >= -0.02) & (wb >= -0.02) & (wc >= -0.02)
        if not inside.any():
            continue
        ys, xs = gy[inside], gx[inside]
        p = (
            wa[inside][:, None] * co[tri.vertices[0]]
            + wb[inside][:, None] * co[tri.vertices[1]]
            + wc[inside][:, None] * co[tri.vertices[2]]
        )
        pos[ys, xs] = p
        nrm[ys, xs] = tri.normal
        valid[ys, xs] = True
    for _ in range(3):
        for axis, step in ((0, 1), (0, -1), (1, 1), (1, -1)):
            src = np.roll(valid, step, axis=axis) & ~valid
            if src.any():
                pos[src] = np.roll(pos, step, axis=axis)[src]
                nrm[src] = np.roll(nrm, step, axis=axis)[src]
                valid = valid | src
    return pos, nrm, valid


class _BodyPainter:
    """Edits the scan's albedo and occlusion/roughness/metallic images through 3D masks."""

    def __init__(self, bpy: Any, chassis_obj: Any) -> None:
        self.albedo_img: Any = None
        self.orm_img: Any = None
        for node in chassis_obj.data.materials[0].node_tree.nodes:
            if node.type == "TEX_IMAGE" and node.image is not None:
                if node.image.colorspace_settings.name == "sRGB":
                    self.albedo_img = node.image
                else:
                    self.orm_img = node.image
        if self.albedo_img is None or self.orm_img is None:
            raise RuntimeError("edit_ai_vehicle.py: body material needs albedo and ORM images")
        self.size = int(self.albedo_img.size[0])
        self.albedo = self._read(self.albedo_img)
        self.orm = self._read(self.orm_img)
        self.pos, self.nrm, self.valid = _texel_maps(chassis_obj.data, self.size)

    def _read(self, img: Any) -> np.ndarray:
        px = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        return px.reshape(img.size[1], img.size[0], 4)

    def fill(self, alpha: np.ndarray, rgb: Any, rough: float | None, metal: float | None) -> None:
        a = np.clip(alpha, 0.0, 1.0) * self.valid
        self.albedo[..., :3] += (np.asarray(rgb, dtype=np.float32) - self.albedo[..., :3]) * a[..., None]
        if rough is not None:
            self.orm[..., 1] += (rough - self.orm[..., 1]) * a
        if metal is not None:
            self.orm[..., 2] += (metal - self.orm[..., 2]) * a

    def commit(self) -> None:
        for img, arr in ((self.albedo_img, self.albedo), (self.orm_img, self.orm)):
            img.pixels.foreach_set(np.clip(arr, 0.0, 1.0).ravel())
            img.update()
            img.pack()


def _polygon_sdf(u: np.ndarray, v: np.ndarray, pts: list[tuple[float, float]]) -> np.ndarray:
    """Signed distance to a closed polygon (negative inside)."""
    best = np.full(u.shape, 1e9, dtype=np.float32)
    inside = np.zeros(u.shape, dtype=bool)
    n = len(pts)
    for i in range(n):
        ax, ay = pts[i]
        bx, by = pts[(i + 1) % n]
        ex, ey = bx - ax, by - ay
        t = np.clip(((u - ax) * ex + (v - ay) * ey) / (ex * ex + ey * ey), 0.0, 1.0)
        best = np.minimum(best, np.hypot(u - ax - t * ex, v - ay - t * ey))
        if abs(ey) > 1e-9:
            inside ^= ((ay > v) != (by > v)) & (u < ex * (v - ay) / ey + ax)
    return np.where(inside, -best, best)


_AA_M = 0.007  # about one texel on the body, in metres


def _cover(sdf: np.ndarray) -> np.ndarray:
    return np.clip(0.5 - sdf / _AA_M, 0.0, 1.0)


_GLYPHS: dict[str, list[list[tuple[float, float]]]] = {
    "R": [
        [(0, 0), (0, 1), (0.42, 1), (0.56, 0.88), (0.56, 0.62), (0.42, 0.5), (0, 0.5)],
        [(0.28, 0.5), (0.56, 0)],
    ],
    "E": [[(0.54, 1), (0, 1), (0, 0), (0.54, 0)], [(0, 0.5), (0.46, 0.5)]],
    "S": [
        [
            (0.56, 0.86), (0.44, 1), (0.12, 1), (0, 0.88), (0, 0.64), (0.12, 0.53),
            (0.44, 0.47), (0.56, 0.36), (0.56, 0.12), (0.44, 0), (0.12, 0), (0, 0.14),
        ]
    ],
    "C": [[(0.56, 0.84), (0.44, 1), (0.12, 1), (0, 0.86), (0, 0.14), (0.12, 0), (0.44, 0), (0.56, 0.16)]],
    "U": [[(0, 1), (0, 0.14), (0.12, 0), (0.44, 0), (0.56, 0.14), (0.56, 1)]],
    "2": [[(0, 0.84), (0.12, 1), (0.44, 1), (0.56, 0.86), (0.56, 0.64), (0, 0), (0.56, 0)]],
    "7": [[(0, 1), (0.56, 1), (0.2, 0)]],
    "4": [[(0.44, 0), (0.44, 1), (0, 0.32), (0.6, 0.32)]],
}


def _text_sdf(
    u: np.ndarray, v: np.ndarray, text: str, u0: float, v0: float, height: float, advance: float, stroke: float
) -> np.ndarray:
    """Signed distance to stroked block letters whose baseline starts at (u0, v0)."""
    best = np.full(u.shape, 1e9, dtype=np.float32)
    for i, ch in enumerate(text):
        for line in _GLYPHS[ch]:
            for (ax, ay), (bx, by) in zip(line, line[1:]):
                px, py = u0 + i * advance + ax * height, v0 + ay * height
                ex, ey = (bx - ax) * height, (by - ay) * height
                t = np.clip(((u - px) * ex + (v - py) * ey) / (ex * ex + ey * ey), 0.0, 1.0)
                best = np.minimum(best, np.hypot(u - px - t * ex, v - py - t * ey))
    return best - stroke * 0.5


def _flatten_window(chassis_obj: Any, axes: tuple[int, int], poly: list[tuple[float, float]], accept: Any) -> None:
    """Project the crumpled scan vertices of one window onto their best-fit plane."""
    mesh = chassis_obj.data
    n = len(mesh.vertices)
    co = np.empty(n * 3, dtype=np.float32)
    mesh.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    no = np.empty(n * 3, dtype=np.float32)
    mesh.vertices.foreach_get("normal", no)
    no = no.reshape(-1, 3)
    sdf = _polygon_sdf(co[:, axes[0]], co[:, axes[1]], poly)
    sel = (sdf < 0.0) & accept(co, no)
    if sel.sum() < 12:
        raise RuntimeError("edit_ai_vehicle.py: window region matched too few vertices")
    pts = co[sel]
    for _ in range(3):  # refit without outliers such as mirror stalks
        centre = pts.mean(axis=0)
        normal = np.linalg.svd(pts - centre, full_matrices=False)[2][2]
        d = np.abs((pts - centre) @ normal)
        pts = pts[d <= max(0.006, float(np.quantile(d, 0.85)))]
    d_all = (co - centre) @ normal
    w = np.clip(-sdf / 0.015, 0.0, 1.0) * sel * (np.abs(d_all) < 0.07)
    co -= (w * d_all)[:, None] * normal[None, :]
    mesh.vertices.foreach_set("co", co.ravel())
    mesh.update()


def _thunder_windows() -> list[tuple[tuple[int, int], list[tuple[float, float]], Any]]:
    """Window outlines as (projection axes, polygon, which points belong to that window)."""

    def screen_y(z: np.ndarray) -> np.ndarray:
        return -1.25 + (z - 1.6) * 0.95

    windows: list[tuple[tuple[int, int], list[tuple[float, float]], Any]] = []
    for sx in (-1.0, 1.0):
        screen = [(sx * 0.045, 1.655), (sx * 0.80, 1.655), (sx * 0.655, 2.045), (sx * 0.045, 2.075)]
        windows.append(((0, 2), screen, lambda p, n: (n[..., 1] < 0.25) & (np.abs(p[..., 1] - screen_y(p[..., 2])) < 0.17)))
        roof = [(sx * 0.065, -0.60), (sx * 0.665, -0.60), (sx * 0.665, 0.20), (sx * 0.065, 0.20)]
        windows.append(((0, 1), roof, lambda p, n: (n[..., 2] > 0.6) & (p[..., 2] > 2.02)))
        side = [(-0.86, 1.60), (-0.84, 1.69), (-0.56, 1.985), (0.06, 1.995), (0.135, 1.60)]
        windows.append(
            (
                (1, 2),
                side,
                lambda p, n, s=sx: (n[..., 0] * s > 0.05) & (p[..., 0] * s > 0.55) & (p[..., 0] * s < 1.0),
            )
        )

    return windows


def _set_thunder_glass_normals(chassis_obj: Any) -> None:
    """Give each pane its own nearly flat normals so frame creases do not smear into the glass."""
    mesh = chassis_obj.data
    normals = [Vector(c.vector) for c in mesh.corner_normals]
    for axes, poly, accept in _thunder_windows():
        faces = []
        for f in mesh.polygons:
            c = np.array(f.center, dtype=np.float32)
            if accept(c, np.array(f.normal, dtype=np.float32)) and (
                _polygon_sdf(c[axes[0]], c[axes[1]], poly) < 0.0
            ):
                faces.append(f)
        plane = Vector((0.0, 0.0, 0.0))
        for f in faces:
            plane += f.normal * f.area
        plane.normalize()
        cu = sum(q[0] for q in poly) / len(poly)
        cv = sum(q[1] for q in poly) / len(poly)
        for f in faces:
            for li in f.loop_indices:
                co = mesh.vertices[mesh.loops[li].vertex_index].co
                bend = Vector((0.0, 0.0, 0.0))
                bend[axes[0]] = (co[axes[0]] - cu) * 0.22
                bend[axes[1]] = (co[axes[1]] - cv) * 0.22
                normals[li] = (plane + bend).normalized()
    mesh.normals_split_custom_set([tuple(v) for v in normals])
    mesh.update()


def _repaint_thunder_windows(bpy: Any, chassis_obj: Any) -> None:
    """Replace the plaid windscreen, side glass and roof panels with plain smoked glass."""
    windows = _thunder_windows()
    painter = _BodyPainter(bpy, chassis_obj)
    for axes, poly, accept in windows:
        u, v = painter.pos[..., axes[0]], painter.pos[..., axes[1]]
        near = accept(painter.pos, painter.nrm)
        sdf = _polygon_sdf(u, v, poly)
        painter.fill(_cover(sdf - 0.045) * near, (0.055, 0.056, 0.058), 0.82, 0.0)
        lo = min(q[1] for q in poly)
        hi = max(q[1] for q in poly)
        t = np.clip((v - lo) / (hi - lo), 0.0, 1.0)[..., None]
        glass = np.array([0.150, 0.185, 0.195], dtype=np.float32) * (1.0 - t) + np.array(
            [0.070, 0.090, 0.100], dtype=np.float32
        ) * t
        painter.fill(_cover(sdf) * near, glass, 0.20, 0.0)
    # Stray body-green slivers inside the load bed and on the cab's back wall
    x, y, z = painter.pos[..., 0], painter.pos[..., 1], painter.pos[..., 2]
    rgb = painter.albedo[..., :3]
    green = (rgb[..., 1] > 0.16) & (rgb[..., 1] > rgb[..., 0] * 0.98) & (rgb[..., 1] > rgb[..., 2] * 1.18)
    bed = (np.abs(x) < 0.72) & (y > 0.08) & (y < 2.42) & (z > 1.15) & (z < 2.12)
    painter.fill((green & bed).astype(np.float32), (0.13, 0.13, 0.125), 0.7, 0.3)
    painter.commit()


def _repaint_ambulance_markings(bpy: Any, chassis_obj: Any) -> None:
    """Paint out the garbled lettering and emblems, then add one clean livery."""
    painter = _BodyPainter(bpy, chassis_obj)
    pos, nrm = painter.pos, painter.nrm
    x, y, z = pos[..., 0], pos[..., 1], pos[..., 2]
    noise = pbr.gen_fbm(256, 911, octaves=4, base_freq=4)
    # Match the surrounding weathered white
    bright = (np.abs(nrm[..., 0]) > 0.8) & (y > 0.3) & (y < 1.6) & (z > 1.45) & (z < 2.25)
    bright &= painter.albedo[..., :3].min(axis=-1) > 0.55
    tone = np.median(painter.albedo[bright][:, :3], axis=0)

    def white(u: np.ndarray, v: np.ndarray) -> np.ndarray:
        n = noise[(v * 150.0).astype(int) % 256, (u * 150.0).astype(int) % 256]
        return tone * (0.965 + 0.07 * n[..., None])

    def rect(u: np.ndarray, v: np.ndarray, u0: float, u1: float, v0: float, v1: float, r: float) -> np.ndarray:
        du = np.abs(u - (u0 + u1) * 0.5) - (u1 - u0) * 0.5 + r
        dv = np.abs(v - (v0 + v1) * 0.5) - (v1 - v0) * 0.5 + r
        return np.hypot(np.maximum(du, 0.0), np.maximum(dv, 0.0)) + np.minimum(np.maximum(du, dv), 0.0) - r

    red = (0.560, 0.075, 0.060)
    ink = (0.120, 0.125, 0.135)

    def emblem(u: np.ndarray, v: np.ndarray, near: np.ndarray, cu: float, cv: float, r: float) -> None:
        dist = np.hypot(u - cu, v - cv)
        painter.fill(_cover(dist - r) * near, red, 0.45, 0.0)
        star = np.full(u.shape, 1e9, dtype=np.float32)
        for k in range(3):
            a = math.pi * k / 3.0 + math.pi * 0.5
            along = (u - cu) * math.cos(a) + (v - cv) * math.sin(a)
            across = -(u - cu) * math.sin(a) + (v - cv) * math.cos(a)
            star = np.minimum(star, np.maximum(np.abs(along) - r * 0.74, np.abs(across) - r * 0.17))
        painter.fill(_cover(star) * near, (0.86, 0.85, 0.82), 0.45, 0.0)

    for s in (-1.0, 1.0):
        side = (nrm[..., 0] * s > 0.55) & (x * s > 0.80)
        u = y * s  # reads left to right from outside
        paint = white(y, z)
        # Box side: garbled lettering, the stray window shape and smudges between the lamps
        lo, hi = sorted((0.36 * s, 1.93 * s))
        feather = np.clip(-rect(u, z, lo, hi, 1.435, 2.08, 0.04) / 0.045, 0.0, 1.0)
        painter.fill(feather * side, paint, 0.52, 0.0)
        mid = 1.09 * s
        painter.fill(
            _cover(_text_sdf(u, z, "RESCUE", mid - 0.585, 1.575, 0.210, 0.211, 0.042)) * side, red, 0.45, 0.0
        )
        painter.fill(
            _cover(_text_sdf(u, z, "274", mid - 0.165, 1.880, 0.110, 0.125, 0.023)) * side, ink, 0.50, 0.0
        )
        # Box door and cab door emblems
        for cy, cz, r in ((-0.365, 1.695, 0.160), (-1.215, 0.875, 0.150)):
            painter.fill(_cover(np.hypot(y - cy, z - cz) - (r + 0.035)) * side, paint, 0.52, 0.0)
            emblem(u, z, side, cy * s, cz, r)

    # Rear doors: flat white, dark windows, the red band carried round from the sides
    rear = (nrm[..., 1] > -0.35) & (y > 2.52)
    painter.fill(_cover(rect(x, z, -1.13, 1.13, 1.00, 2.03, 0.02)) * rear, white(x, z), 0.52, 0.0)
    painter.fill(_cover(rect(x, z, -1.20, 1.20, 1.085, 1.335, 0.0)) * rear, red, 0.45, 0.0)
    painter.fill(_cover(rect(x, z, -1.20, 1.20, 1.120, 1.140, 0.0)) * rear, (0.80, 0.78, 0.74), 0.5, 0.0)
    painter.fill(_cover(np.abs(x) - 0.007) * rear * (z > 0.85) * (z < 2.05), ink, 0.8, 0.0)
    for s in (-1.0, 1.0):
        w0, w1 = sorted((0.27 * s, 0.90 * s))
        painter.fill(_cover(rect(x, z, w0 - 0.03, w1 + 0.03, 1.47, 1.93, 0.07)) * rear, (0.055, 0.056, 0.058), 0.82, 0.0)
        painter.fill(_cover(rect(x, z, w0, w1, 1.50, 1.90, 0.05)) * rear, (0.085, 0.108, 0.118), 0.14, 0.0)
    painter.commit()


# ---------------------------------------------------------------------------
# 5c. Roof guns
# ---------------------------------------------------------------------------

# Thunder: the scan is cut on this plane, between the cab roof (2.19 m) and the gun housing.
THUNDER_CUT_Z = 2.24
# The gun sits on a 7 cm riser so the barrel clears the cab at full depression.
THUNDER_YAW = (0.0, 1.42, THUNDER_CUT_Z + 0.07)
THUNDER_PITCH_LIFT = 0.23
AMBULANCE_YAW = (0.0, 0.05, 2.455)
AMBULANCE_PITCH_LIFT = 0.27

# Gunmetal and scuffed-paint patches of VehicleWheelPBR (u0, v0, u1, v1)
_UV_STEEL = (0.515, 0.265, 0.735, 0.485)
_UV_PAINT = (0.765, 0.265, 0.985, 0.485)


def _split_thunder_gun(bpy: Any, chassis_obj: Any) -> Any:
    """Cut the baked flamethrower off the body and cap both sides of the cut."""
    mesh = chassis_obj.data
    dark_uv = _darkest_steel_uv(chassis_obj)
    result: list[Any] = []
    for keep_top in (True, False):
        bm = bmesh.new()
        bm.from_mesh(mesh)
        uv = bm.loops.layers.uv.active
        cut = bmesh.ops.bisect_plane(
            bm,
            geom=list(bm.verts) + list(bm.edges) + list(bm.faces),
            dist=1e-5,
            plane_co=(0.0, 0.0, THUNDER_CUT_Z),
            plane_no=(0.0, 0.0, 1.0),
            clear_outer=not keep_top,
            clear_inner=keep_top,
        )
        rim = [e for e in cut["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
        caps = bmesh.ops.holes_fill(bm, edges=rim, sides=0)["faces"]
        for face in caps:
            face.smooth = False
            for loop in face.loops:
                loop[uv].uv = dark_uv
        bmesh.ops.recalc_face_normals(bm, faces=caps)
        if keep_top:
            _strip_small_components(bm, min_face_fraction=0.03)
        for face in caps:
            if face.is_valid:
                face.normal_flip() if (face.normal.z > 0.0) == keep_top else None
        result.append(bm)

    gun_mesh = bpy.data.meshes.new("TurretPitch")
    result[0].to_mesh(gun_mesh)
    result[1].to_mesh(mesh)
    for bm in result:
        bm.free()
    mesh.update()
    gun_mesh.materials.append(mesh.materials[0])
    gun_obj = bpy.data.objects.new("TurretPitch", gun_mesh)
    bpy.context.scene.collection.objects.link(gun_obj)
    lo, hi = edit_ai_hero._compute_mesh_bounds([gun_obj])
    if hi.x - lo.x > 1.0 or hi.y - lo.y > 2.2:
        raise RuntimeError(f"edit_ai_vehicle.py: gun cut caught body geometry {lo} {hi}")
    return gun_obj


def _darkest_steel_uv(chassis_obj: Any) -> tuple[float, float]:
    """UV of a dark texel on the gun pedestal, used to colour the cut caps."""
    mesh = chassis_obj.data
    img = next(
        n.image
        for n in mesh.materials[0].node_tree.nodes
        if n.type == "TEX_IMAGE" and n.image is not None and n.image.colorspace_settings.name == "sRGB"
    )
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    uv = mesh.uv_layers.active.data
    best = (9.0, 0.5, 0.5)
    for poly in mesh.polygons:
        c = poly.center
        if abs(c.x) < 0.25 and 1.2 < c.y < 1.6 and 2.05 < c.z < 2.3:
            u = sum(uv[i].uv[0] for i in poly.loop_indices) / poly.loop_total
            v = sum(uv[i].uv[1] for i in poly.loop_indices) / poly.loop_total
            lum = float(px[min(h - 1, int(v * h)), min(w - 1, int(u * w)), :3].sum())
            if 0.25 < lum < best[0]:
                best = (lum, u, v)
    return best[1], best[2]


class _TurretBuilder:
    """Beveled boxes and cylinders mapped onto the turret patches of VehicleWheelPBR."""

    def __init__(self) -> None:
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.verify()

    def _merge(self, tmp: Any, rect: tuple[float, float, float, float], split_deg: float) -> None:
        tmp.normal_update()
        sharp = [e for e in tmp.edges if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > math.radians(split_deg)]
        bmesh.ops.split_edges(tmp, edges=sharp)
        pbr.apply_box_uvs(tmp, scale=2.2)
        src = tmp.loops.layers.uv.verify()
        u0, v0, u1, v1 = rect
        verts = {v: self.bm.verts.new(v.co) for v in tmp.verts}
        for f in tmp.faces:
            nf = self.bm.faces.new([verts[v] for v in f.verts])
            nf.smooth = True
            us = [l[src].uv[0] for l in f.loops]
            vs = [l[src].uv[1] for l in f.loops]
            # Slide each face into the patch as a whole so no triangle wraps across its edge
            du, dv = math.floor(min(us)), math.floor(min(vs))
            span = max(max(us) - du, max(vs) - dv, 1.0)
            for l, nl in zip(f.loops, nf.loops):
                a, b = (l[src].uv[0] - du) / span, (l[src].uv[1] - dv) / span
                nl[self.uv].uv = (u0 + (u1 - u0) * a, v0 + (v1 - v0) * b)
        tmp.free()

    def box(self, c: Any, s: Any, rect: Any = _UV_STEEL, rot_x: float = 0.0, rot_z: float = 0.0, bevel: float = 0.008) -> None:
        tmp = bmesh.new()
        bmesh.ops.create_cube(tmp, size=1.0)
        bmesh.ops.scale(tmp, vec=s, verts=tmp.verts)
        if bevel > 0.0:
            bmesh.ops.bevel(tmp, geom=list(tmp.edges), offset=bevel, segments=1, affect="EDGES", clamp_overlap=True)
        m = Matrix.Translation(Vector(c)) @ Matrix.Rotation(rot_z, 4, "Z") @ Matrix.Rotation(rot_x, 4, "X")
        bmesh.ops.transform(tmp, matrix=m, verts=tmp.verts)
        self._merge(tmp, rect, 60.0)

    def cyl(self, p0: Any, p1: Any, r0: float, r1: float, rect: Any = _UV_STEEL, segs: int = 12) -> None:
        a, b = Vector(p0), Vector(p1)
        tmp = bmesh.new()
        bmesh.ops.create_cone(tmp, cap_ends=True, segments=segs, radius1=r0, radius2=r1, depth=(b - a).length)
        q = Vector((0.0, 0.0, 1.0)).rotation_difference((b - a).normalized())
        bmesh.ops.transform(tmp, matrix=Matrix.Translation((a + b) * 0.5) @ q.to_matrix().to_4x4(), verts=tmp.verts)
        self._merge(tmp, rect, 50.0)

    def build(self, bpy: Any, name: str, mat: Any) -> Any:
        mesh = bpy.data.meshes.new(name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        mesh.materials.append(mat)
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj


def _link_turret(bpy: Any, chassis_obj: Any, yaw: Any, pitch: Any, yaw_at: Any, lift: float, muzzle: Any) -> None:
    yaw.parent = chassis_obj
    yaw.location = Vector(yaw_at)
    pitch.parent = yaw
    pitch.location = Vector((0.0, 0.0, lift))
    # A mesh with no vertices exports as a plain glTF node; the runner drops leaf empties.
    tip = bpy.data.objects.new("Muzzle", bpy.data.meshes.new("Muzzle"))
    bpy.context.scene.collection.objects.link(tip)
    tip.parent = pitch
    tip.location = Vector(muzzle)


def _attach_thunder_turret(bpy: Any, chassis_obj: Any, gun_obj: Any, steel_mat: Any) -> None:
    """Hang the cut-out flamethrower on a swivel ring and yoke."""
    yx, yy, _ = THUNDER_YAW
    gun_obj.data.transform(Matrix.Translation(Vector((-yx, -yy, -(THUNDER_CUT_Z + THUNDER_PITCH_LIFT)))))
    gun_obj.data.update()
    tip = min((v.co for v in gun_obj.data.vertices), key=lambda co: co.y)

    ring = _TurretBuilder()
    # Swivel drum hides the cut; its skirt reaches 5 cm below the plane, over the pedestal
    ring.cyl((0, 0, -0.125), (0, 0, -0.030), 0.185, 0.185, segs=20)
    ring.cyl((0, 0, -0.030), (0, 0, 0.012), 0.205, 0.205, segs=20)
    for s in (-1.0, 1.0):
        ring.box((s * 0.265, 0.0, -0.008), (0.250, 0.130, 0.032))
        ring.box((s * 0.372, 0.0, 0.120), (0.028, 0.110, 0.285))
        ring.cyl((s * 0.300, 0, THUNDER_PITCH_LIFT), (s * 0.402, 0, THUNDER_PITCH_LIFT), 0.042, 0.038, segs=12)
    yaw = ring.build(bpy, "TurretYaw", steel_mat)
    _link_turret(bpy, chassis_obj, yaw, gun_obj, THUNDER_YAW, THUNDER_PITCH_LIFT, (0.0, tip.y - 0.01, tip.z))


def _attach_ambulance_turret(bpy: Any, chassis_obj: Any, steel_mat: Any) -> None:
    """Small pintle-mounted SMG on the box roof, sized to sit behind the light bar."""
    base = _TurretBuilder()
    base.cyl((0, 0, -0.02), (0, 0, 0.035), 0.24, 0.24, _UV_PAINT, segs=20)
    base.cyl((0, 0, 0.035), (0, 0, 0.060), 0.19, 0.17, segs=20)
    for k in range(6):
        a = math.pi * k / 3.0
        base.cyl((math.cos(a) * 0.215, math.sin(a) * 0.215, 0.03), (math.cos(a) * 0.215, math.sin(a) * 0.215, 0.048), 0.014, 0.012, segs=6)
    base.cyl((0, 0, 0.05), (0, 0, 0.150), 0.055, 0.042, segs=12)
    base.box((0, 0, 0.160), (0.190, 0.085, 0.028))
    lift = AMBULANCE_PITCH_LIFT
    for s in (-1.0, 1.0):
        base.box((s * 0.084, 0, 0.222), (0.020, 0.075, 0.130))
        base.cyl((s * 0.074, 0, lift), (s * 0.108, 0, lift), 0.026, 0.023, segs=10)
    yaw = base.build(bpy, "TurretYaw", steel_mat)

    gun = _TurretBuilder()
    # Receiver, top cover, ejection port and bolt handle
    gun.box((0, 0.02, 0.0), (0.110, 0.400, 0.115), bevel=0.012)
    gun.box((0, 0.03, 0.068), (0.082, 0.330, 0.030), _UV_PAINT, bevel=0.010)
    gun.box((0.056, -0.03, 0.018), (0.010, 0.110, 0.045), bevel=0.003)
    gun.cyl((0.050, 0.10, 0.02), (0.100, 0.10, 0.02), 0.010, 0.012, segs=8)
    # Barrel, perforated-look shroud rings and flash hider
    gun.cyl((0, -0.17, 0.010), (0, -0.50, 0.010), 0.040, 0.037, segs=12)
    for k in range(4):
        gun.cyl((0, -0.215 - k * 0.075, 0.010), (0, -0.240 - k * 0.075, 0.010), 0.047, 0.047, segs=12)
    gun.cyl((0, -0.49, 0.010), (0, -0.66, 0.010), 0.020, 0.019, segs=10)
    gun.cyl((0, -0.64, 0.010), (0, -0.735, 0.010), 0.027, 0.031, segs=10)
    # Drum magazine under the receiver
    gun.box((0, -0.055, -0.085), (0.060, 0.080, 0.075), bevel=0.006)
    gun.cyl((-0.050, -0.055, -0.155), (0.050, -0.055, -0.155), 0.082, 0.082, segs=18)
    gun.cyl((-0.058, -0.055, -0.155), (0.058, -0.055, -0.155), 0.030, 0.030, segs=10)
    # Split armour shield with a centre gap for the sights
    for s in (-1.0, 1.0):
        gun.box((s * 0.165, -0.165, 0.055), (0.190, 0.016, 0.270), _UV_PAINT, rot_x=0.16, rot_z=s * 0.24, bevel=0.004)
        gun.box((s * 0.070, -0.150, 0.000), (0.060, 0.030, 0.030), bevel=0.004)
        # Spade grips
        gun.cyl((s * 0.055, 0.265, -0.050), (s * 0.055, 0.265, 0.060), 0.016, 0.016, segs=8)
    gun.box((0, 0.262, 0.064), (0.145, 0.026, 0.018), bevel=0.004)
    gun.box((0, 0.262, -0.054), (0.145, 0.026, 0.018), bevel=0.004)
    gun.box((0, 0.235, 0.0), (0.040, 0.060, 0.036), bevel=0.005)
    # Ring sight and post
    gun.box((0, 0.13, 0.100), (0.012, 0.014, 0.045), bevel=0.0)
    gun.box((0, -0.46, 0.070), (0.008, 0.012, 0.060), bevel=0.0)
    pitch = gun.build(bpy, "TurretPitch", steel_mat)
    _link_turret(bpy, chassis_obj, yaw, pitch, AMBULANCE_YAW, lift, (0.0, -0.74, 0.010))


def _resolve_vehicle_config(params: dict[str, Any]) -> tuple[dict[str, Any], list[dict[str, Any]], str]:
    preset_key = str(params.get("vehiclePreset") or params.get("preset") or "").strip().lower()
    preset = VEHICLE_PRESETS.get(preset_key, {})

    hero_params: dict[str, Any] = {
        "maxTextureSize": int(params.get("maxTextureSize", 1024)),
        "minIslandFraction": float(params.get("minIslandFraction", 0.005)),
        "preRotationDeg": params.get("preRotationDeg", preset.get("preRotationDeg", [0, 0, 0])),
        "bakeTargetMaxExtent": float(
            params.get("bakeTargetMaxExtent", preset.get("bakeTargetMaxExtent", 5.2))
        ),
        "bakePivot": str(params.get("bakePivot", "bottom-center")),
        "targetTriangles": 0,  # Applied cleanly after high-res wheel-well carving
    }
    for passthrough in ("roughnessScale", "metallicScale", "emissiveStrength", "emissiveColor", "primaryMeshName"):
        if passthrough in params:
            hero_params[passthrough] = params[passthrough]

    raw_wheels = params.get("wheels")
    if isinstance(raw_wheels, list) and len(raw_wheels) > 0:
        wheels = [dict(w) for w in raw_wheels]
    elif "wheels" in preset:
        wheels = [dict(w) for w in preset["wheels"]]
    else:
        raise ValueError(
            "edit_ai_vehicle.py requires either params['vehiclePreset'] "
            "('maverick' | 'thunder' | 'ambulance') or params['wheels']"
        )

    rim_theme = str(params.get("rimTheme") or preset.get("rimTheme") or "")
    if not rim_theme:
        first_style = str(wheels[0].get("style", "humvee")).lower()
        if first_style.startswith("ambulance"):
            rim_theme = "ambulance"
        elif first_style == "offroad":
            rim_theme = "offroad"
        else:
            rim_theme = "humvee"

    return hero_params, wheels, rim_theme


def edit_model(bpy: Any, params: dict[str, Any]) -> None:
    """Normalize a raw AI vehicle GLB, carve static tires, and attach articulated PBR wheels."""
    hero_params, wheels, rim_theme = _resolve_vehicle_config(params)
    preset_key = str(params.get("vehiclePreset") or params.get("preset") or "").strip().lower()
    preset = VEHICLE_PRESETS.get(preset_key, {})
    target_body_tris = int(params.get("targetTriangles", preset.get("targetTriangles", 9400)))

    # 1. Normalize raw Hunyuan3D vehicle to exact real-world meters & z_min = 0
    edit_ai_hero.edit_model(bpy, hero_params)

    mesh_objs = [o for o in bpy.context.scene.objects if o.type == "MESH" and o.data is not None]
    if not mesh_objs:
        raise RuntimeError("edit_ai_vehicle.py: no mesh object found after normalization")
    chassis_obj = max(mesh_objs, key=lambda o: len(o.data.polygons))

    # 2. Surgically carve static baked tires out of the high-res chassis mesh
    _carve_wheel_wells(chassis_obj, wheels)

    # 2b. For Maverick Humvee, also carve off the baked static roof turret & seat so
    # the articulated maverick-hmg-turret.glb rotates freely 360° with zero static ghost mesh!
    if preset_key == "maverick":
        _carve_maverick_static_turret(chassis_obj)

    # 2c. Level the crumpled window panes and split off the gun while the mesh is still dense
    gun_obj = None
    if preset_key == "thunder":
        for axes, poly, accept in _thunder_windows():
            _flatten_window(chassis_obj, axes, poly, accept)
        gun_obj = _split_thunder_gun(bpy, chassis_obj)
        _apply_body_decimation(bpy, gun_obj, int(params.get("gunTriangles", 1700)))

    # 3. Decimate carved body cleanly to target triangle budget (preserving UVs + smooth shading)
    _apply_body_decimation(bpy, chassis_obj, target_body_tris)
    # Paint after decimation: the reduced triangles no longer follow the original UV chart edges
    if preset_key == "thunder":
        _set_thunder_glass_normals(chassis_obj)
        _repaint_thunder_windows(bpy, chassis_obj)
    elif preset_key == "ambulance":
        _repaint_ambulance_markings(bpy, chassis_obj)

    # 3b. Re-lock exact bakeTargetMaxExtent on chassis_obj after decimation so blender_runner.py
    # sees scale_factor == 1.000000 and keeps exact identity scale (1, 1, 1) on every node!
    bake_ext = float(hero_params["bakeTargetMaxExtent"])
    min_c, max_c = edit_ai_hero._compute_mesh_bounds([chassis_obj])
    dims_c = max_c - min_c
    max_dim_c = max(dims_c.x, dims_c.y, dims_c.z)
    if max_dim_c > 1e-6 and abs(max_dim_c - bake_ext) > 1e-6:
        fix_sf = bake_ext / max_dim_c
        # Scale around ground center (0, 0, 0) so wheel arch height & grounding stay exact
        chassis_obj.data.transform(Matrix.Scale(fix_sf, 4))
        chassis_obj.data.update()

    # 4. Build single shared 512x512 wheel + wheel-well PBR material (total mats <= 2!)
    seed_map = {"humvee": 701, "offroad": 719, "ambulance": 737}
    wheel_mat = _build_wheel_atlas_material(bpy, rim_theme, seed=seed_map.get(rim_theme, 701))

    # 5. Add dark mud-coated inner wheel-well arch liners (parented to chassis, static)
    liner_obj = _build_wheel_well_liners(
        bpy,
        chassis_obj,
        wheels,
        wheel_mat,
        v_scale=0.52 if rim_theme in TURRET_PAINT_BY_RIM_THEME else 1.0,
    )

    # 5b. For Maverick, weld a sealed flat dark-gunmetal roof turret cupola collar onto the liner mesh
    # (zero extra materials; covers the carved roof turret opening cleanly at Z = 2.02..2.135m).
    if preset_key == "maverick" and liner_obj is not None:
        bm_cap = bmesh.new()
        bm_cap.from_mesh(liner_obj.data)
        uv_cap = bm_cap.loops.layers.uv.verify()
        # Solid armored roof deck plate + raised circular cupola swivel collar (centered at X=0, Y=0.10 -> glTF Z=-0.10)
        plate_geom = bmesh.ops.create_cube(bm_cap, size=1.0)
        bmesh.ops.scale(bm_cap, vec=(1.68, 1.88, 0.14), verts=plate_geom["verts"])
        bmesh.ops.translate(bm_cap, vec=(0.0, 0.06, 2.055), verts=plate_geom["verts"])
        ring_geom = bmesh.ops.create_cone(
            bm_cap,
            cap_ends=True,
            cap_tris=False,
            segments=24,
            radius1=0.62,
            radius2=0.58,
            depth=0.11,
        )
        bmesh.ops.translate(bm_cap, vec=(0.0, 0.10, 2.105), verts=ring_geom["verts"])
        for f in bm_cap.faces:
            for loop in f.loops:
                u, v_uv = loop[uv_cap].uv
                if u == 0.0 and v_uv == 0.0:
                    loop[uv_cap].uv = (0.75, 0.25)
        bmesh.ops.recalc_face_normals(bm_cap, faces=bm_cap.faces)
        bm_cap.normal_update()
        bm_cap.to_mesh(liner_obj.data)
        liner_obj.data.update()
        bm_cap.free()

    # 6. Build & parent all 4 articulated wheels using the exact frozen Section 3.2 hierarchy
    for w in wheels:
        name = str(w["name"])
        pivot_name = w.get("pivotName")
        ax = float(w["axleX"])
        ay = float(w["axleY"])
        radius = float(w["radius"])
        # Default axleZ == radius so tire bottom touches exact z = 0.000
        az = float(w.get("axleZ", radius))
        width = float(w["width"])
        style = str(w.get("style", "humvee"))
        side_sign = -1.0 if ax < 0.0 else 1.0

        wheel_obj = _build_wheel_mesh(bpy, name, side_sign, radius, width, style, wheel_mat)

        if isinstance(pivot_name, str) and pivot_name:
            pivot_obj = bpy.data.objects.new(pivot_name, None)
            bpy.context.scene.collection.objects.link(pivot_obj)
            pivot_obj.parent = chassis_obj
            pivot_obj.location = Vector((ax, ay, az))
            pivot_obj.rotation_euler = (0.0, 0.0, 0.0)
            pivot_obj.scale = Vector((1.0, 1.0, 1.0))

            wheel_obj.parent = pivot_obj
            wheel_obj.location = Vector((0.0, 0.0, 0.0))
            wheel_obj.rotation_euler = (0.0, 0.0, 0.0)
            wheel_obj.scale = Vector((1.0, 1.0, 1.0))
        else:
            wheel_obj.parent = chassis_obj
            wheel_obj.location = Vector((ax, ay, az))
            wheel_obj.rotation_euler = (0.0, 0.0, 0.0)
            wheel_obj.scale = Vector((1.0, 1.0, 1.0))

    # 6b. Roof gun hierarchy
    if preset_key == "thunder" and gun_obj is not None:
        _attach_thunder_turret(bpy, chassis_obj, gun_obj, wheel_mat)
    elif preset_key == "ambulance":
        _attach_ambulance_turret(bpy, chassis_obj, wheel_mat)

    # 7. Guarantee chassis does not droop below z = 0.000 anywhere (wheels rest flush on ground)
    bpy.context.view_layer.update()
    all_scene_mats = {
        m
        for o in bpy.context.scene.objects
        if o.type == "MESH" and o.data is not None
        for m in o.data.materials
        if m is not None
    }
    if len(all_scene_mats) > 2:
        raise RuntimeError(
            f"edit_ai_vehicle.py exceeded 2-material budget: {[m.name for m in all_scene_mats]}"
        )
