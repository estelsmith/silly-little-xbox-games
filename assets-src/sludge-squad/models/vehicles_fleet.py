"""UV-Atlas PBR Blender generator for Sludge Squad Wave 2 Vehicle Fleet.

Produces 2 iconic playable 3D vehicles facing -Y (+X right, +Z up), grounded dead-flat
at z = 0.0 (`pivot: "bottom-center"`), using a 512x512 POT packed texture atlas with
<= 3 Principled BSDF materials and <= 6 meshes/primitives per vehicle:

  - `vehicle-thunder` (~5.4 m long):
      Lime-green (`#58B838`) lifted crew-cab off-road pickup with mud/gore splatter,
      front winch bullbar, roof/bed rollcage, chunky knobby mud tires, and an
      articulated rear-bed dual-tank Flamethrower Turret (`TurretYaw`, `TurretPitch`,
      `FlamerNozzle`) matching `ref-thunder-flamethrower-truck.jpg`.

  - `vehicle-ambulance` (~5.8 m long):
      Rescue Ambulance `#274` Type-I box medical truck with white/navy/crimson livery,
      raised 3D red-cross emblems, armored steel front bumper, rear double doors & step,
      dual rear wheels, and pulsing roof emergency lightbar (`StrobeBar`) matching
      `ref-ambulance-squad.jpg`.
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
# Color, Texture & 512x512 POT UV-Atlas Helpers (commandos.py pattern)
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


def make_emissive_material(
    bpy: Any,
    name: str,
    hex_str: str,
    *,
    emission_hex: str | None = None,
    emission_strength: float = 3.6,
    roughness: float = 0.16,
    metallic: float = 0.0,
) -> Any:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        r, g, b = hex_color(hex_str)
        bsdf.inputs["Base Color"].default_value = (r, g, b, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        er, eg, eb = hex_color(emission_hex or hex_str)
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (er, eg, eb, 1.0)
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def _feather_bump_border(bump: np.ndarray, margin: int = 3) -> np.ndarray:
    out = np.array(bump, dtype=np.float32, copy=True)
    h, w = out.shape
    for i in range(margin):
        alpha = float(i) / float(max(1, margin))
        out[i, :] = 0.5 + (out[i, :] - 0.5) * alpha
        out[h - 1 - i, :] = 0.5 + (out[h - 1 - i, :] - 0.5) * alpha
        out[:, i] = 0.5 + (out[:, i] - 0.5) * alpha
        out[:, w - 1 - i] = 0.5 + (out[:, w - 1 - i] - 0.5) * alpha
    return out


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
    "body": (0.018, 0.018, 0.482, 0.482),       # [0:256,   0:256]
    "chassis": (0.518, 0.018, 0.982, 0.482),    # [0:256, 256:512]
    "steel": (0.040, 0.555, 0.210, 0.945),      # [256:512, 0:128]
    "accent": (0.290, 0.555, 0.460, 0.945),     # [256:512, 128:256]
    "stripe": (0.540, 0.555, 0.710, 0.945),     # [256:512, 256:384]
    "glass": (0.790, 0.555, 0.960, 0.945),      # [256:512, 384:512]
}


class SplitPartBuilder:
    """Packs all opaque vehicle slots into 1 UV-atlas BMesh with clean per-tile UVs."""

    def __init__(self) -> None:
        self._bm = bmesh.new()
        self._uv = self._bm.loops.layers.uv.verify()

    def merge_closed(self, tmp: bmesh.types.BMesh, slot: str, *, smooth: bool = False) -> None:
        bmesh.ops.remove_doubles(tmp, verts=tmp.verts, dist=1e-4)
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        _apply_unit_uvs(tmp, smooth=smooth)
        tmp_uv = tmp.loops.layers.uv.verify()
        u0, v0, u1, v1 = _ATLAS_RECTS.get(slot, _ATLAS_RECTS["body"])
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

    def build_object(
        self,
        bpy: Any,
        name: str,
        mat: Any,
        *,
        location: tuple[float, float, float] = (0.0, 0.0, 0.0),
        parent: Any = None,
    ) -> Any:
        mesh = bpy.data.meshes.new(name)
        self._bm.to_mesh(mesh)
        self._bm.free()
        mesh.materials.append(mat)
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        if parent is not None:
            obj.parent = parent
            obj.matrix_parent_inverse = Matrix.Identity(4)
        obj.location = Vector(location)
        return obj


# ---------------------------------------------------------------------------
# Compact BMesh Primitive Helpers
# ---------------------------------------------------------------------------


def _add_box(
    pb: SplitPartBuilder,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    slot: str,
    *,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
    smooth: bool = False,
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
            segments=1,
            affect="EDGES",
            clamp_overlap=True,
        )
    xf = Matrix.Translation(Vector(center)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xf, verts=tmp.verts)
    pb.merge_closed(tmp, slot, smooth=smooth)


def _add_prism_x(
    pb: SplitPartBuilder,
    yz_profile: list[tuple[float, float]],
    width_x: float,
    x_center: float,
    slot: str,
    *,
    bevel: float = 0.0,
    smooth: bool = False,
) -> None:
    """Extrude a 2D (y, z) polygon along X centered at x_center."""
    tmp = bmesh.new()
    hx = width_x * 0.5
    v_l = [tmp.verts.new((x_center - hx, y, z)) for (y, z) in yz_profile]
    v_r = [tmp.verts.new((x_center + hx, y, z)) for (y, z) in yz_profile]
    n = len(yz_profile)
    try:
        tmp.faces.new(v_l)
    except ValueError:
        pass
    try:
        tmp.faces.new(list(reversed(v_r)))
    except ValueError:
        pass
    for i in range(n):
        j = (i + 1) % n
        try:
            tmp.faces.new((v_l[j], v_l[i], v_r[i], v_r[j]))
        except ValueError:
            pass
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    if bevel > 1e-5:
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=bevel,
            segments=1,
            affect="EDGES",
            clamp_overlap=True,
        )
    pb.merge_closed(tmp, slot, smooth=smooth)


def _add_cylinder_between(
    pb: SplitPartBuilder,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float,
    slot: str,
    *,
    segments: int = 10,
    smooth: bool = True,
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
    bmesh.ops.transform(tmp, matrix=xf, verts=tmp.verts)
    pb.merge_closed(tmp, slot, smooth=smooth)


def _add_wheel(
    pb: SplitPartBuilder,
    center: tuple[float, float, float],
    radius: float,
    width: float,
    *,
    is_left: bool,
    dual: bool = False,
    knobby: bool = True,
) -> None:
    """Build a low-poly chunky off-road/heavy-duty wheel grounded at center.z - radius."""
    cx, cy, cz = center
    offsets = [-width * 0.54, width * 0.54] if dual else [0.0]
    w_each = width * 0.92 if dual else width

    for dx in offsets:
        wx = cx + dx
        # Tire rubber carcass (14-seg beveled cylinder along X)
        _add_cylinder_between(
            pb,
            (wx - w_each * 0.5, cy, cz),
            (wx + w_each * 0.5, cy, cz),
            radius,
            radius,
            "chassis",
            segments=14,
            smooth=True,
        )
        # Sidewall shoulder bevel discs
        for side in (-1.0, 1.0):
            sx = wx + side * (w_each * 0.48)
            _add_cylinder_between(
                pb,
                (sx, cy, cz),
                (sx + side * 0.04, cy, cz),
                radius * 0.92,
                radius * 0.80,
                "chassis",
                segments=14,
                smooth=True,
            )

    # Outer steel rim & hubcap on exterior face
    sign = -1.0 if is_left else 1.0
    outer_x = cx + sign * (width * (1.02 if dual else 0.50))
    _add_cylinder_between(
        pb,
        (outer_x - sign * 0.06, cy, cz),
        (outer_x + sign * 0.03, cy, cz),
        radius * 0.56,
        radius * 0.52,
        "steel",
        segments=12,
        smooth=False,
    )
    _add_cylinder_between(
        pb,
        (outer_x + sign * 0.01, cy, cz),
        (outer_x + sign * 0.07, cy, cz),
        radius * 0.22,
        radius * 0.16,
        "chassis",
        segments=8,
        smooth=False,
    )

    if knobby:
        # 10 staggered chunky off-road tread lugs around perimeter
        lug_count = 10
        for k in range(lug_count):
            ang = (2.0 * math.pi * k) / lug_count
            ly = cy + math.cos(ang) * (radius * 0.985)
            lz = cz + math.sin(ang) * (radius * 0.985)
            _add_box(
                pb,
                (cx, ly, lz),
                (w_each * 0.86, 0.08, 0.045),
                "chassis",
                rot=(ang + math.pi * 0.5, 0.0, 0.0),
            )


# ---------------------------------------------------------------------------
# 1. VEHICLE-THUNDER (Lime-Green Flamethrower Pickup, ref-thunder-flamethrower-truck.jpg)
# ---------------------------------------------------------------------------


def _build_thunder_atlas() -> Any:
    # Lime green (#58B838) weathered pickup paint with subtle mud & gore splatters
    body_a, body_r, body_b = pbr.gen_painted_armor_maps(
        size=256,
        seed=611,
        base=(0.34, 0.74, 0.21),
        mud_bottom=0.22,
        scratches=0.28,
    )
    # Add subtle dried crimson roadkill splatter flecks near lower body
    n_gore = pbr.gen_fbm(256, 619, octaves=4, base_freq=7)
    yv, _xv = np.mgrid[0:256, 0:256].astype(np.float32) / 256.0
    gore_m = np.clip((n_gore - 0.76) / 0.14, 0.0, 1.0) * np.clip(0.95 - yv * 1.5, 0.0, 1.0)
    gore_col = np.array([0.42, 0.07, 0.06], dtype=np.float32)[None, None, :]
    body_a = np.clip(body_a * (1.0 - gore_m[..., None] * 0.65) + gore_col * (gore_m[..., None] * 0.65), 0.0, 1.0)

    # Dark mud-caked matte steel/rubber chassis & tires
    chas_a, chas_r, chas_b = pbr.gen_tire_tread_maps(size=256, seed=612, mud=0.42)

    albedo = np.zeros((512, 512, 3), dtype=np.float32)
    rough = np.full((512, 512), 0.55, dtype=np.float32)
    metal = np.zeros((512, 512), dtype=np.float32)
    bump = np.full((512, 512), 0.5, dtype=np.float32)

    albedo[0:256, 0:256, :] = body_a
    rough[0:256, 0:256] = np.clip(body_r * 0.85, 0.24, 0.75)
    metal[0:256, 0:256] = 0.22
    bump[0:256, 0:256] = _feather_bump_border(body_b, margin=3)

    albedo[0:256, 256:512, :] = chas_a
    rough[0:256, 256:512] = chas_r
    metal[0:256, 256:512] = 0.14
    bump[0:256, 256:512] = _feather_bump_border(chas_b, margin=3)

    # Top row tiles: steel (grille/rims/turret), accent (red fuel tanks), stripe (hazard amber), glass
    top_specs = [
        (0, 128, "#7D8790", 0.30, 0.78),
        (128, 256, "#C82820", 0.36, 0.28),
        (256, 384, "#E2981C", 0.34, 0.24),
        (384, 512, "#1A2630", 0.14, 0.35),
    ]
    for x0, x1, h_col, r_val, m_val in top_specs:
        albedo[256:512, x0:x1, :] = np.array(hex_srgb(h_col), dtype=np.float32)[None, None, :]
        rough[256:512, x0:x1] = r_val
        metal[256:512, x0:x1] = m_val

    return pbr.make_pbr_textured_material(
        "ThunderAtlas",
        albedo,
        roughness_map=rough,
        metallic=metal,
        bump_map=bump,
        bump_strength=0.34,
        jpeg_quality=78,
    )


def build_vehicle_thunder(bpy: Any) -> None:
    """Build Thunder lime-green lifted pickup + articulated rear-bed Flamethrower Turret."""
    mat_atlas = _build_thunder_atlas()
    mat_headlight = make_emissive_material(
        bpy, "ThunderHeadlights", "#F2FAFF", emission_hex="#E6F4FF", emission_strength=4.0
    )
    mat_flame = make_emissive_material(
        bpy, "ThunderFlamerGlow", "#FF6B1A", emission_hex="#FF5500", emission_strength=4.6
    )

    hull = SplitPartBuilder()

    # Wheel geometry: lifted 4x4 stance, tire radius 0.48m -> axle z = 0.48m
    wheel_r = 0.48
    wheel_w = 0.34
    front_y = -1.62
    rear_y = 1.56
    track_x = 0.96

    for wy in (front_y, rear_y):
        _add_wheel(hull, (-track_x, wy, wheel_r), wheel_r, wheel_w, is_left=True, knobby=True)
        _add_wheel(hull, (track_x, wy, wheel_r), wheel_r, wheel_w, is_left=False, knobby=True)
        # Solid axle housing + differential pumpkin
        _add_cylinder_between(hull, (-track_x, wy, wheel_r), (track_x, wy, wheel_r), 0.07, 0.07, "chassis", segments=8)
        _add_box(hull, (0.0, wy, wheel_r), (0.28, 0.24, 0.24), "chassis", bevel=0.04)

    # Ladder chassis frame rails & skid plates
    for sx in (-0.48, 0.48):
        _add_box(hull, (sx, 0.0, 0.64), (0.14, 4.70, 0.16), "chassis")
    _add_box(hull, (0.0, -1.95, 0.60), (1.16, 0.68, 0.10), "steel", rot=(0.24, 0.0, 0.0))

    # --- Main Lime-Green Pickup Body (Lower Beltline + Hood + Crew Cab + Pickup Bed) ---
    # Front hood & fenders (y: -2.42 .. -0.82)
    hood_prof = [
        (-2.42, 0.80),
        (-2.40, 1.30),
        (-2.22, 1.42),
        (-0.82, 1.48),
        (-0.82, 0.78),
    ]
    _add_prism_x(hull, hood_prof, 1.94, 0.0, "body", bevel=0.05)
    # Raised hood power bulge
    _add_box(hull, (0.0, -1.58, 1.48), (0.98, 1.18, 0.10), "body", bevel=0.03)

    # Wheel arch fender flares (front & rear, matte dark polymer)
    for wy in (front_y, rear_y):
        for sx in (-1.0, 1.0):
            _add_box(hull, (sx * 1.01, wy, 1.12), (0.16, 1.08, 0.12), "chassis", bevel=0.03)
            _add_box(hull, (sx * 1.01, wy - 0.56, 0.90), (0.15, 0.14, 0.42), "chassis", rot=(0.28, 0.0, 0.0))
            _add_box(hull, (sx * 1.01, wy + 0.56, 0.90), (0.15, 0.14, 0.42), "chassis", rot=(-0.28, 0.0, 0.0))

    # Crew cab lower tub (y: -0.86 .. +0.72)
    _add_box(hull, (0.0, -0.07, 1.12), (1.96, 1.62, 0.72), "body", bevel=0.04)

    # Crew cab greenhouse (raked windshield + roof + B/C pillars)
    cab_prof = [
        (-0.88, 1.46),
        (-0.46, 2.08),
        (0.68, 2.08),
        (0.76, 1.46),
    ]
    _add_prism_x(hull, cab_prof, 1.76, 0.0, "body", bevel=0.04)
    # Recessed dark windshield & rear window glass
    _add_box(hull, (0.0, -0.68, 1.78), (1.58, 0.08, 0.56), "glass", rot=(-0.56, 0.0, 0.0))
    _add_box(hull, (0.0, 0.73, 1.78), (1.54, 0.08, 0.48), "glass", rot=(0.12, 0.0, 0.0))
    # Recessed side cab windows (front + rear doors)
    for sx in (-1.0, 1.0):
        _add_box(hull, (sx * 0.89, -0.26, 1.78), (0.06, 0.62, 0.46), "glass")
        _add_box(hull, (sx * 0.89, 0.36, 1.78), (0.06, 0.52, 0.46), "glass")
        # Side mirrors
        _add_box(hull, (sx * 1.08, -0.64, 1.56), (0.16, 0.12, 0.20), "chassis", bevel=0.02)
        # Side rock-slider step bar
        _add_cylinder_between(hull, (sx * 1.02, -0.96, 0.68), (sx * 1.02, 0.84, 0.68), 0.045, 0.045, "chassis", segments=8)

    # Pickup rear cargo bed (open top walls + tailgate + dark bed liner)
    _add_box(hull, (0.0, 1.66, 0.90), (1.94, 1.88, 0.24), "chassis")  # bed floor
    for sx in (-1.0, 1.0):
        _add_box(hull, (sx * 0.91, 1.66, 1.24), (0.16, 1.88, 0.58), "body", bevel=0.03)
    # Rear tailgate
    _add_box(hull, (0.0, 2.54, 1.22), (1.92, 0.16, 0.56), "body", bevel=0.03)
    # Rear heavy steel bumper
    _add_box(hull, (0.0, 2.66, 0.82), (2.02, 0.20, 0.22), "chassis", bevel=0.03)

    # --- Front Grille, Winch Bullbar & Rollcage ---
    # Heavy matte-black grille surround + 3 horizontal steel grille bars
    _add_box(hull, (0.0, -2.44, 1.12), (1.42, 0.10, 0.48), "chassis", bevel=0.02)
    for gz in (0.98, 1.12, 1.26):
        _add_box(hull, (0.0, -2.47, gz), (1.10, 0.08, 0.055), "steel", bevel=0.01)

    # Heavy off-road steel front bumper + winch fairlead + tubular bullbar
    _add_box(hull, (0.0, -2.54, 0.82), (2.06, 0.28, 0.26), "chassis", bevel=0.03)
    # Winch drum & tow shackles
    _add_cylinder_between(hull, (-0.24, -2.62, 0.86), (0.24, -2.62, 0.86), 0.09, 0.09, "steel", segments=10)
    for sx in (-0.62, 0.62):
        _add_box(hull, (sx, -2.68, 0.80), (0.08, 0.12, 0.12), "steel")
    # Tubular bullbar arch
    _add_cylinder_between(hull, (-0.72, -2.64, 0.92), (-0.62, -2.64, 1.40), 0.04, 0.04, "chassis", segments=8)
    _add_cylinder_between(hull, (0.72, -2.64, 0.92), (0.62, -2.64, 1.40), 0.04, 0.04, "chassis", segments=8)
    _add_cylinder_between(hull, (-0.64, -2.64, 1.38), (0.64, -2.64, 1.38), 0.04, 0.04, "chassis", segments=8)
    _add_cylinder_between(hull, (-0.68, -2.64, 1.15), (0.68, -2.64, 1.15), 0.035, 0.035, "chassis", segments=8)

    # Rear-bed heavy tubular rollcage behind cab
    for sx in (-0.82, 0.82):
        _add_cylinder_between(hull, (sx, 0.86, 1.50), (sx, 0.92, 2.14), 0.045, 0.045, "chassis", segments=8)
        _add_cylinder_between(hull, (sx, 0.92, 2.14), (sx, 1.88, 1.50), 0.042, 0.042, "chassis", segments=8)
    _add_cylinder_between(hull, (-0.84, 0.92, 2.14), (0.84, 0.92, 2.14), 0.045, 0.045, "chassis", segments=8)

    hull_obj = hull.build_object(bpy, "ThunderHull", mat_atlas)

    # --- Emissive Headlights (1 mesh) ---
    lights = SplitPartBuilder()
    for sx in (-0.74, 0.74):
        _add_box(lights, (sx, -2.44, 1.16), (0.34, 0.08, 0.22), "body", bevel=0.015)
    # Auxiliary roof light pods on rollcage
    for lx in (-0.42, -0.14, 0.14, 0.42):
        _add_box(lights, (lx, 0.86, 2.22), (0.16, 0.08, 0.11), "body", bevel=0.015)
    lights.build_object(bpy, "ThunderHeadlightsMesh", mat_headlight)

    # --- Articulated Rear-Bed Flamethrower Turret (`TurretYaw` -> `TurretPitch` -> `FlamerNozzle`) ---
    yaw_origin = (0.0, 1.56, 1.02)
    ty = SplitPartBuilder()
    # Bolted steel bed turret base ring & tall pintle column (clears cab rollcage cleanly)
    _add_cylinder_between(ty, (0.0, 0.0, 0.0), (0.0, 0.0, 0.10), 0.34, 0.30, "chassis", segments=12)
    _add_cylinder_between(ty, (0.0, 0.0, 0.08), (0.0, 0.0, 1.10), 0.085, 0.075, "steel", segments=10)
    # U-shaped gun yoke at top of column
    _add_box(ty, (0.0, 0.0, 1.12), (0.36, 0.14, 0.08), "chassis", bevel=0.015)
    for sx in (-0.16, 0.16):
        _add_box(ty, (sx, 0.0, 1.24), (0.06, 0.14, 0.24), "chassis", bevel=0.015)
    # Dual pressurized red/amber napalm tanks mounted on turret pedestal flanks
    for sx in (-0.28, 0.28):
        _add_cylinder_between(ty, (sx, 0.12, 0.16), (sx, 0.12, 0.86), 0.135, 0.135, "accent", segments=12)
        _add_cylinder_between(ty, (sx, 0.12, 0.84), (sx, 0.12, 0.94), 0.135, 0.06, "accent", segments=12)
        _add_cylinder_between(ty, (sx, 0.12, 0.94), (sx, 0.12, 1.02), 0.04, 0.035, "stripe", segments=8)
        # Hazard band around tank
        _add_cylinder_between(ty, (sx, 0.12, 0.46), (sx, 0.12, 0.58), 0.142, 0.142, "stripe", segments=12)
    turret_yaw_obj = ty.build_object(bpy, "TurretYaw", mat_atlas, location=yaw_origin, parent=hull_obj)

    # TurretPitch (child of TurretYaw, pointing -Y forward above rollcage)
    tp = SplitPartBuilder()
    # Heavy industrial flamethrower receiver & heat-shield shroud
    _add_box(tp, (0.0, 0.04, 0.0), (0.24, 0.56, 0.22), "chassis", bevel=0.025)
    _add_cylinder_between(tp, (0.0, -0.22, 0.02), (0.0, -1.16, 0.02), 0.088, 0.072, "steel", segments=12)
    # Cooling collar rings along barrel
    for by in (-0.42, -0.68, -0.94):
        _add_cylinder_between(tp, (0.0, by + 0.04, 0.02), (0.0, by - 0.04, 0.02), 0.105, 0.105, "chassis", segments=12)
    # Hazard amber nose band & flared nozzle bell
    _add_cylinder_between(tp, (0.0, -1.06, 0.02), (0.0, -1.18, 0.02), 0.092, 0.108, "stripe", segments=12)
    # Underbarrel pressurized fuel feed pipe + rear twin spade grips
    _add_cylinder_between(tp, (0.0, -0.10, -0.10), (0.0, -1.04, -0.07), 0.038, 0.032, "accent", segments=8)
    for sx in (-0.16, 0.16):
        _add_cylinder_between(tp, (sx, 0.34, -0.08), (sx, 0.34, 0.10), 0.024, 0.024, "chassis", segments=8)
    turret_pitch_obj = tp.build_object(
        bpy, "TurretPitch", mat_atlas, location=(0.0, 0.0, 1.30), parent=turret_yaw_obj
    )

    # FlamerNozzle (emissive igniter tip + pilot flame child of TurretPitch)
    fn = SplitPartBuilder()
    _add_cylinder_between(fn, (0.0, 0.04, 0.0), (0.0, -0.10, 0.0), 0.068, 0.045, "body", segments=10)
    _add_cylinder_between(fn, (0.0, -0.08, -0.06), (0.0, -0.10, 0.06), 0.028, 0.010, "body", segments=8)
    fn.build_object(bpy, "FlamerNozzle", mat_flame, location=(0.0, -1.20, 0.02), parent=turret_pitch_obj)


# ---------------------------------------------------------------------------
# 2. VEHICLE-AMBULANCE (Rescue Ambulance #274, ref-ambulance-squad.jpg)
# ---------------------------------------------------------------------------


def _build_ambulance_atlas() -> Any:
    # Weathered arctic-white rescue paint (#D8DEE4) with subtle mud splatter near bottom
    body_a, body_r, body_b = pbr.gen_painted_armor_maps(
        size=256,
        seed=631,
        base=(0.84, 0.87, 0.90),
        mud_bottom=0.12,
        scratches=0.18,
    )
    chas_a, chas_r, chas_b = pbr.gen_tire_tread_maps(size=256, seed=632, mud=0.32)

    albedo = np.zeros((512, 512, 3), dtype=np.float32)
    rough = np.full((512, 512), 0.48, dtype=np.float32)
    metal = np.zeros((512, 512), dtype=np.float32)
    bump = np.full((512, 512), 0.5, dtype=np.float32)

    albedo[0:256, 0:256, :] = body_a
    rough[0:256, 0:256] = np.clip(body_r * 0.78, 0.22, 0.65)
    metal[0:256, 0:256] = 0.15
    bump[0:256, 0:256] = _feather_bump_border(body_b, margin=3)

    albedo[0:256, 256:512, :] = chas_a
    rough[0:256, 256:512] = chas_r
    metal[0:256, 256:512] = 0.18
    bump[0:256, 256:512] = _feather_bump_border(chas_b, margin=3)

    # Top row tiles: steel (grille/bumper trim/handles), accent (rescue crimson #D62424),
    # stripe (rescue navy #1D3C78), glass (dark tinted cab/rear glass)
    top_specs = [
        (0, 128, "#8A96A2", 0.28, 0.80),
        (128, 256, "#D62424", 0.34, 0.14),
        (256, 384, "#1D3C78", 0.36, 0.16),
        (384, 512, "#14202C", 0.12, 0.38),
    ]
    for x0, x1, h_col, r_val, m_val in top_specs:
        albedo[256:512, x0:x1, :] = np.array(hex_srgb(h_col), dtype=np.float32)[None, None, :]
        rough[256:512, x0:x1] = r_val
        metal[256:512, x0:x1] = m_val

    return pbr.make_pbr_textured_material(
        "AmbulanceAtlas",
        albedo,
        roughness_map=rough,
        metallic=metal,
        bump_map=bump,
        bump_strength=0.30,
        jpeg_quality=78,
    )


def _add_red_cross(
    pb: SplitPartBuilder,
    center: tuple[float, float, float],
    normal_axis: str,
    span: float,
    thickness: float,
    slot: str = "accent",
) -> None:
    """Add a crisp raised 3D rescue cross emblem on the ambulance box."""
    cx, cy, cz = center
    bar_w = span * 0.32
    if normal_axis == "X":
        _add_box(pb, (cx, cy, cz), (thickness, span, bar_w), slot)
        _add_box(pb, (cx, cy, cz), (thickness, bar_w, span), slot)
    elif normal_axis == "Y":
        _add_box(pb, (cx, cy, cz), (span, thickness, bar_w), slot)
        _add_box(pb, (cx, cy, cz), (bar_w, thickness, span), slot)
    else:
        _add_box(pb, (cx, cy, cz), (span, bar_w, thickness), slot)
        _add_box(pb, (cx, cy, cz), (bar_w, span, thickness), slot)


def build_vehicle_ambulance(bpy: Any) -> None:
    """Build Rescue Ambulance #274 Type-I box truck with roof StrobeBar."""
    mat_atlas = _build_ambulance_atlas()
    mat_headlight = make_emissive_material(
        bpy, "AmbulanceHeadlights", "#F2FAFF", emission_hex="#E8F6FF", emission_strength=3.8
    )
    mat_strobe = make_emissive_material(
        bpy, "AmbulanceStrobeGlow", "#FF2424", emission_hex="#FF2222", emission_strength=4.8
    )

    hull = SplitPartBuilder()

    # Heavy-duty ambulance wheel stance (dual rear wheels like ref-ambulance-squad.jpg!)
    wheel_r = 0.46
    front_y = -1.94
    rear_y = 1.46
    front_track_x = 0.96
    rear_track_x = 0.90

    _add_wheel(hull, (-front_track_x, front_y, wheel_r), wheel_r, 0.30, is_left=True, dual=False, knobby=False)
    _add_wheel(hull, (front_track_x, front_y, wheel_r), wheel_r, 0.30, is_left=False, dual=False, knobby=False)
    _add_wheel(hull, (-rear_track_x, rear_y, wheel_r), wheel_r, 0.28, is_left=True, dual=True, knobby=False)
    _add_wheel(hull, (rear_track_x, rear_y, wheel_r), wheel_r, 0.28, is_left=False, dual=True, knobby=False)

    # Frame & axles
    for wy in (front_y, rear_y):
        _add_cylinder_between(hull, (-0.92, wy, wheel_r), (0.92, wy, wheel_r), 0.07, 0.07, "chassis", segments=8)
    for sx in (-0.50, 0.50):
        _add_box(hull, (sx, 0.0, 0.62), (0.14, 5.10, 0.16), "chassis")

    # --- Heavy-Duty Front Commercial Truck Cab (y: -2.74 .. -0.68) ---
    hood_prof = [
        (-2.74, 0.78),
        (-2.72, 1.38),
        (-2.54, 1.48),
        (-1.46, 1.54),
        (-1.46, 0.76),
    ]
    _add_prism_x(hull, hood_prof, 1.98, 0.0, "body", bevel=0.05)
    # Hood racing/rescue crimson center stripe
    _add_box(hull, (0.0, -2.08, 1.515), (0.48, 1.12, 0.03), "accent")

    # Cab doors & lower body
    _add_box(hull, (0.0, -1.08, 1.16), (2.02, 0.92, 0.76), "body", bevel=0.04)
    # Cab upper greenhouse
    cab_prof = [
        (-1.52, 1.50),
        (-1.18, 2.22),
        (-0.62, 2.22),
        (-0.62, 1.50),
    ]
    _add_prism_x(hull, cab_prof, 1.88, 0.0, "body", bevel=0.04)
    # Cab windshield & side door windows
    _add_box(hull, (0.0, -1.36, 1.88), (1.66, 0.08, 0.58), "glass", rot=(-0.44, 0.0, 0.0))
    for sx in (-1.0, 1.0):
        _add_box(hull, (sx * 0.95, -1.04, 1.88), (0.06, 0.62, 0.48), "glass")
        # Heavy truck side mirrors
        _add_box(hull, (sx * 1.14, -1.38, 1.72), (0.14, 0.12, 0.28), "chassis", bevel=0.02)
        # Cab running board
        _add_box(hull, (sx * 1.06, -1.08, 0.64), (0.18, 0.96, 0.08), "steel")

    # Heavy grille & armored front steel bumper (ref-ambulance-squad.jpg)
    _add_box(hull, (0.0, -2.76, 1.14), (1.44, 0.10, 0.52), "chassis", bevel=0.02)
    for gz in (0.98, 1.14, 1.30):
        _add_box(hull, (0.0, -2.79, gz), (1.16, 0.08, 0.06), "steel")
    _add_box(hull, (0.0, -2.86, 0.78), (2.14, 0.30, 0.30), "chassis", bevel=0.04)
    _add_box(hull, (0.0, -2.92, 0.78), (1.36, 0.12, 0.14), "steel", bevel=0.02)
    # Front fender flares
    for sx in (-1.0, 1.0):
        _add_box(hull, (sx * 1.04, front_y, 1.10), (0.16, 1.04, 0.12), "chassis", bevel=0.03)

    # --- Tall Type-I Rescue Box Medical Module (y: -0.64 .. +2.78, z: 0.76 .. 2.74) ---
    _add_box(hull, (0.0, 1.07, 1.75), (2.26, 3.42, 1.98), "body", bevel=0.06)
    # Clean brushed-metal roof perimeter trim & top AC/HVAC pod
    _add_box(hull, (0.0, 1.07, 2.74), (2.18, 3.34, 0.06), "steel", bevel=0.02)
    _add_box(hull, (0.0, 1.56, 2.86), (1.10, 1.16, 0.22), "body", bevel=0.04)

    # Bold Rescue Livery Stripes (Navy + Crimson bands wrapped cleanly on both sides & rear)
    for sx in (-1.0, 1.0):
        # Wide navy lower-mid stripe + crisp crimson accent stripe above
        _add_box(hull, (sx * 1.135, 1.07, 1.38), (0.03, 3.34, 0.28), "stripe")
        _add_box(hull, (sx * 1.138, 1.07, 1.62), (0.03, 3.34, 0.12), "accent")
        # Lower dark rubber rub-rail skirt
        _add_box(hull, (sx * 1.14, 1.07, 0.86), (0.06, 3.36, 0.18), "chassis")
        # Side wheel arch flare
        _add_box(hull, (sx * 1.15, rear_y, 1.10), (0.12, 1.12, 0.12), "chassis", bevel=0.02)
        # Side compartment door recessed frames & chrome latches
        for cy in (-0.10, 0.64, 2.34):
            _add_box(hull, (sx * 1.135, cy, 1.04), (0.03, 0.56, 0.44), "steel")
        # Bold raised 3D Red Cross & Navy Star-of-Life badge on upper white panel
        _add_red_cross(hull, (sx * 1.142, 0.42, 2.18), "X", span=0.64, thickness=0.035, slot="accent")
        _add_red_cross(hull, (sx * 1.142, 1.96, 2.18), "X", span=0.52, thickness=0.035, slot="stripe")

    # Roof top Red Cross (readable from high/aerial angles)
    _add_red_cross(hull, (0.0, 0.24, 2.78), "Z", span=0.92, thickness=0.03, slot="accent")

    # Front upper box bulkhead overhang (above cab roof) with rescue cross
    _add_red_cross(hull, (-0.72, -0.65, 2.48), "Y", span=0.32, thickness=0.03, slot="stripe")
    _add_red_cross(hull, (0.72, -0.65, 2.48), "Y", span=0.32, thickness=0.03, slot="stripe")

    # Rear Double Medical Doors, Recessed Windows, Grab Handles & Diamond-Plate Rear Step Bumper
    _add_box(hull, (0.0, 2.79, 1.72), (0.05, 0.04, 1.74), "chassis")  # center door seam
    for sx in (-0.46, 0.46):
        _add_box(hull, (sx, 2.79, 2.16), (0.58, 0.05, 0.56), "glass")
        _add_box(hull, (sx, 2.79, 1.48), (0.76, 0.04, 0.22), "accent")
        _add_box(hull, (sx, 2.79, 1.24), (0.76, 0.04, 0.14), "stripe")
        _add_box(hull, (sx * 0.25, 2.82, 1.62), (0.06, 0.06, 0.18), "steel")
    # Heavy rear step bumper
    _add_box(hull, (0.0, 2.94, 0.72), (2.26, 0.30, 0.18), "steel", bevel=0.03)
    for sx in (-0.98, 0.98):
        _add_box(hull, (sx, 2.96, 0.72), (0.22, 0.34, 0.22), "chassis", bevel=0.02)

    hull_obj = hull.build_object(bpy, "AmbulanceHull", mat_atlas)

    # --- Emissive Headlights & Side Scene Floods (1 mesh) ---
    lights = SplitPartBuilder()
    for sx in (-0.78, 0.78):
        _add_box(lights, (sx, -2.76, 1.18), (0.34, 0.08, 0.22), "body", bevel=0.015)
    for sx in (-1.0, 1.0):
        for sy in (0.10, 2.10):
            _add_box(lights, (sx * 1.14, sy, 2.58), (0.04, 0.28, 0.12), "body")
    lights.build_object(bpy, "AmbulanceHeadlightsMesh", mat_headlight)

    # --- Named `StrobeBar` Roof Emergency Lightbar (emissive child for runtime pulse) ---
    sb = SplitPartBuilder()
    # Main wide emergency strobe bar across front top edge of ambulance box
    _add_box(sb, (0.0, -0.68, 2.52), (1.76, 0.18, 0.16), "body", bevel=0.025)
    # Cab roof secondary mini lightbar
    _add_box(sb, (0.0, -0.96, 2.30), (1.16, 0.22, 0.13), "body", bevel=0.025)
    # Rear upper warning strobe pods
    for sx in (-0.82, 0.82):
        _add_box(sb, (sx, 2.80, 2.58), (0.34, 0.08, 0.14), "body", bevel=0.015)
    sb.build_object(bpy, "StrobeBar", mat_strobe, location=(0.0, 0.0, 0.0), parent=hull_obj)


# ---------------------------------------------------------------------------
# Entrypoint: build_model(bpy, params)
# ---------------------------------------------------------------------------


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "vehicle-thunder"))
    if variant == "vehicle-thunder":
        build_vehicle_thunder(bpy)
    elif variant == "vehicle-ambulance":
        build_vehicle_ambulance(bpy)
    else:
        raise ValueError(f"Unsupported vehicle fleet variant: {variant}")
