"""UV-Atlas PBR Blender generator for Sludge Squad Wave 2 FPS Viewmodels.

Produces 5 crisp, silhouette-distinct FPS weapon viewmodels using a 512x512 POT
packed texture atlas (<= 2-3 Principled BSDF materials, <= 3 meshes/primitives):

  Firearms (pointing -Y in Blender / +Z forward in glTF, grip near origin `(0, 0, 0)`):
  - `vm-smg`     (0.54 m): `Keris V10` compact tactical SMG — angular drop-bolt chassis,
                           vertical foregrip, extended angled stick mag, shrouded barrel,
                           folding skeleton stock, and hollow see-through reflex sight.
  - `vm-sniper`  (0.96 m): `MK110` scoped DMR/sniper rifle — fluted steel barrel, baffled
                           brake/suppressor, vented M-LOK handguard, folded bipod legs,
                           precision cheek-riser stock, and large tactical scope tube.
  - `vm-sidearm` (0.34 m): `Casull 6` heavy big-bore stainless/matte-black revolver —
                           vented-rib underlug barrel, 6-chamber fluted cylinder, brass
                           rims, checkered tactical grip, and compact rail micro-reflex.

  Melee (matching `wonderboy-bat` upright `-0.26 rad` X-tilt with grip at `(0, 0, 0)`):
  - `vm-katana`   (0.92 m): Curved brushed-steel tactical katana blade with bright hamon
                            edge & crimson tip splatter, octagonal iron tsuba, diamond
                            tsuka-ito wrapped hilt.
  - `vm-fire-axe` (0.78 m): Crimson-painted curved bearded steel fire axe head with honed
                            silver edge & back pick spike, weathered hickory/composite
                            haft with ribbed black grip tape & steel pry-bar pommel.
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
# Color, Texture & 512x512 POT UV-Atlas Helpers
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
    "primary": (0.018, 0.018, 0.482, 0.482),    # [0:256,   0:256]
    "secondary": (0.518, 0.018, 0.982, 0.482),  # [0:256, 256:512]
    "steel": (0.040, 0.555, 0.210, 0.945),      # [256:512, 0:128]
    "grip": (0.290, 0.555, 0.460, 0.945),       # [256:512, 128:256]
    "accent": (0.540, 0.555, 0.710, 0.945),     # [256:512, 256:384]
    "brass": (0.790, 0.555, 0.960, 0.945),      # [256:512, 384:512]
}


class SplitPartBuilder:
    def __init__(self) -> None:
        self._bm = bmesh.new()
        self._uv = self._bm.loops.layers.uv.verify()

    def merge_closed(self, tmp: bmesh.types.BMesh, slot: str, *, smooth: bool = False) -> None:
        bmesh.ops.remove_doubles(tmp, verts=tmp.verts, dist=1e-4)
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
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
    primary_rough: float,
    primary_metal: float,
    secondary_albedo: np.ndarray,
    secondary_bump: np.ndarray,
    secondary_rough: float,
    secondary_metal: float,
    steel_hex: str = "#8C98A6",
    steel_rough: float = 0.24,
    steel_metal: float = 0.90,
    grip_hex: str = "#1C2026",
    grip_rough: float = 0.78,
    grip_metal: float = 0.04,
    accent_hex: str = "#C93224",
    accent_rough: float = 0.36,
    accent_metal: float = 0.22,
    brass_hex: str = "#C49A48",
    brass_rough: float = 0.28,
    brass_metal: float = 0.86,
    bump_strength: float = 0.32,
) -> Any:
    albedo = np.zeros((512, 512, 3), dtype=np.float32)
    rough = np.full((512, 512), 0.50, dtype=np.float32)
    metal = np.zeros((512, 512), dtype=np.float32)
    bump = np.full((512, 512), 0.5, dtype=np.float32)

    albedo[0:256, 0:256, :] = primary_albedo
    rough[0:256, 0:256] = primary_rough
    metal[0:256, 0:256] = primary_metal
    bump[0:256, 0:256] = _feather_bump_border(primary_bump, margin=3)

    albedo[0:256, 256:512, :] = secondary_albedo
    rough[0:256, 256:512] = secondary_rough
    metal[0:256, 256:512] = secondary_metal
    bump[0:256, 256:512] = _feather_bump_border(secondary_bump, margin=3)

    top_specs = [
        (0, 128, steel_hex, steel_rough, steel_metal),
        (128, 256, grip_hex, grip_rough, grip_metal),
        (256, 384, accent_hex, accent_rough, accent_metal),
        (384, 512, brass_hex, brass_rough, brass_metal),
    ]
    for x0, x1, h_col, r_val, m_val in top_specs:
        albedo[256:512, x0:x1, :] = np.array(hex_srgb(h_col), dtype=np.float32)[None, None, :]
        rough[256:512, x0:x1] = r_val
        metal[256:512, x0:x1] = m_val

    return pbr.make_pbr_textured_material(
        name,
        albedo,
        roughness_map=rough,
        metallic=metal,
        bump_map=bump,
        bump_strength=bump_strength,
        jpeg_quality=80,
    )


# ---------------------------------------------------------------------------
# Compact BMesh Primitives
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
            segments=1,
            affect="EDGES",
            clamp_overlap=True,
        )
    xf = Matrix.Translation(Vector(center)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    if xform is not None:
        xf = xform @ xf
    bmesh.ops.transform(tmp, matrix=xf, verts=tmp.verts)
    pb.merge_closed(tmp, slot, smooth=smooth)


def _add_cyl(
    pb: SplitPartBuilder,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float,
    slot: str,
    *,
    segments: int = 12,
    smooth: bool = True,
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
    pb.merge_closed(tmp, slot, smooth=smooth)


def _add_extruded_yz(
    pb: SplitPartBuilder,
    yz_pts: list[tuple[float, float]],
    thickness_x: float,
    slot: str,
    *,
    bevel: float = 0.0,
    smooth: bool = False,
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
            segments=1,
            affect="EDGES",
            clamp_overlap=True,
        )
    if xform is not None:
        bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    pb.merge_closed(tmp, slot, smooth=smooth)


def _add_hollow_optic_frame(
    pb: SplitPartBuilder,
    y_center: float,
    z_center: float,
    w: float,
    h: float,
    depth: float,
    wall: float,
    slot: str,
) -> None:
    """Create a 100% open see-through rectangular reflex sight window."""
    # Base rail clamp
    _add_box(pb, (0.0, y_center, z_center - h * 0.5 - wall * 0.6), (w + wall * 0.6, depth * 1.05, wall * 1.4), slot, bevel=0.002)
    # Left & right vertical window posts
    for sx in (-1.0, 1.0):
        _add_box(pb, (sx * (w * 0.5 + wall * 0.45), y_center, z_center), (wall, depth, h + wall), slot, bevel=0.0018)
    # Top hood bridge
    _add_box(pb, (0.0, y_center, z_center + h * 0.5 + wall * 0.45), (w + wall * 1.8, depth, wall), slot, bevel=0.0018)


# ---------------------------------------------------------------------------
# 1. VM-SMG — `Keris V10` Compact Tactical SMG (0.54 m, facing -Y)
# ---------------------------------------------------------------------------


def build_vm_smg(bpy: Any) -> None:
    gun_a, _gun_r, gun_b = pbr.gen_brushed_metal_maps(size=256, seed=701, base=(0.24, 0.27, 0.31), wear=0.46)
    poly_a, _poly_r, poly_b = pbr.gen_painted_armor_maps(
        size=256, seed=702, base=(0.18, 0.21, 0.24), mud_bottom=0.06, scratches=0.26
    )
    mat_atlas = _build_weapon_atlas(
        "KerisSmgAtlas",
        primary_albedo=gun_a,
        primary_bump=gun_b,
        primary_rough=0.34,
        primary_metal=0.76,
        secondary_albedo=poly_a,
        secondary_bump=poly_b,
        secondary_rough=0.58,
        secondary_metal=0.14,
        steel_hex="#92A0AE",
        grip_hex="#181C22",
        accent_hex="#D9531E",
        brass_hex="#C49A48",
    )
    mat_optic = make_solid_material(
        bpy, "KerisOpticGlow", "#22F0B8", emission_hex="#22F0B8", emission_strength=4.2
    )

    pb = SplitPartBuilder()

    # Signature KRISS-style deep drop-bolt angular receiver housing (y: -0.25 .. +0.06)
    body_prof = [
        (0.062, 0.088),
        (-0.245, 0.088),
        (-0.245, 0.046),
        (-0.205, 0.004),
        (-0.145, -0.024),
        (-0.068, -0.022),
        (-0.048, 0.028),
        (0.062, 0.036),
    ]
    _add_extruded_yz(pb, body_prof, 0.050, "secondary", bevel=0.0045)

    # Brushed gunmetal upper receiver cap + side bolt rails
    _add_box(pb, (0.0, -0.092, 0.080), (0.048, 0.305, 0.026), "primary", bevel=0.003)
    for sx in (-1.0, 1.0):
        _add_box(pb, (sx * 0.027, -0.145, 0.034), (0.007, 0.140, 0.034), "primary", bevel=0.002)
    # Charging handle (-X side) & safety accent stripe
    _add_box(pb, (-0.034, -0.168, 0.072), (0.022, 0.026, 0.014), "steel", bevel=0.002)
    _add_box(pb, (0.0, -0.185, 0.056), (0.054, 0.038, 0.010), "accent")

    # Ergonomic pistol grip centered at (0, 0, 0) + trigger guard
    grip_prof = [
        (0.036, 0.036),
        (-0.008, 0.036),
        (-0.018, -0.018),
        (0.006, -0.084),
        (0.048, -0.074),
        (0.048, -0.012),
    ]
    _add_extruded_yz(pb, grip_prof, 0.034, "grip", bevel=0.004)
    _add_box(pb, (0.0, -0.034, -0.016), (0.016, 0.058, 0.008), "secondary")
    _add_box(pb, (0.0, -0.026, 0.004), (0.007, 0.009, 0.022), "steel", rot=(0.24, 0.0, 0.0))

    # Extended high-capacity angled stick magazine (jutting forward-down from drop housing)
    _add_box(pb, (0.0, -0.128, -0.098), (0.028, 0.040, 0.190), "grip", rot=(-0.22, 0.0, 0.0), bevel=0.003)
    _add_box(pb, (0.0, -0.152, -0.190), (0.034, 0.048, 0.022), "accent", rot=(-0.22, 0.0, 0.0), bevel=0.002)

    # Compact vertical tactical foregrip under front rail
    _add_cyl(pb, (0.0, -0.214, 0.004), (0.0, -0.222, -0.084), 0.015, 0.013, "grip", segments=10)
    _add_cyl(pb, (0.0, -0.222, -0.080), (0.0, -0.224, -0.092), 0.017, 0.016, "primary", segments=10)

    # Short shrouded barrel + tactical compensator/suppressor stub (muzzle at y = -0.358)
    _add_cyl(pb, (0.0, -0.238, 0.048), (0.0, -0.335, 0.048), 0.019, 0.019, "primary", segments=14)
    _add_cyl(pb, (0.0, -0.332, 0.048), (0.0, -0.358, 0.048), 0.015, 0.014, "steel", segments=12)
    # Side muzzle vents
    _add_box(pb, (0.0, -0.346, 0.048), (0.032, 0.014, 0.010), "grip")

    # Compact folding skeleton stock (+Y rear, y_max = +0.182 -> total Y span 0.540 m)
    _add_box(pb, (0.0, 0.070, 0.068), (0.038, 0.022, 0.046), "primary", bevel=0.003)
    _add_box(pb, (0.0, 0.125, 0.078), (0.018, 0.105, 0.016), "primary", bevel=0.002)
    _add_box(pb, (0.0, 0.125, 0.032), (0.016, 0.105, 0.014), "primary", rot=(0.24, 0.0, 0.0), bevel=0.002)
    _add_box(pb, (0.0, 0.175, 0.048), (0.034, 0.016, 0.094), "grip", bevel=0.003)

    # Top Picatinny rail + 100% hollow holographic micro-reflex sight (seated flush on rail)
    _add_box(pb, (0.0, -0.090, 0.096), (0.024, 0.280, 0.008), "primary")
    _add_box(pb, (0.0, -0.056, 0.104), (0.026, 0.056, 0.016), "primary", bevel=0.002)
    _add_hollow_optic_frame(pb, y_center=-0.056, z_center=0.126, w=0.028, h=0.024, depth=0.056, wall=0.0055, slot="primary")
    # Front iron post
    _add_box(pb, (0.0, -0.228, 0.108), (0.010, 0.014, 0.020), "steel")

    pb.build_object(bpy, "KerisSmgBody", mat_atlas)

    # Glowing emerald-cyan holo reticle dot inside open optic window
    opt = SplitPartBuilder()
    _add_box(opt, (0.0, -0.056, 0.126), (0.0032, 0.0032, 0.0032), "primary")
    opt.build_object(bpy, "KerisOpticReticle", mat_optic)


# ---------------------------------------------------------------------------
# 2. VM-SNIPER — `MK110` Long-Barrel Scoped DMR / Sniper Rifle (0.96 m, facing -Y)
# ---------------------------------------------------------------------------


def build_vm_sniper(bpy: Any) -> None:
    gun_a, _gun_r, gun_b = pbr.gen_brushed_metal_maps(size=256, seed=711, base=(0.22, 0.24, 0.27), wear=0.44)
    tan_a, _tan_r, tan_b = pbr.gen_painted_armor_maps(
        size=256, seed=712, base=(0.48, 0.43, 0.34), mud_bottom=0.08, scratches=0.30
    )
    mat_atlas = _build_weapon_atlas(
        "Mk110SniperAtlas",
        primary_albedo=gun_a,
        primary_bump=gun_b,
        primary_rough=0.32,
        primary_metal=0.78,
        secondary_albedo=tan_a,
        secondary_bump=tan_b,
        secondary_rough=0.52,
        secondary_metal=0.20,
        steel_hex="#9AA6B4",
        grip_hex="#1B1F24",
        accent_hex="#D94B1E",
        brass_hex="#C69D4A",
    )
    mat_glass = make_solid_material(
        bpy, "Mk110ScopeGlass", "#1C5C88", roughness=0.08, metallic=0.25, emission_hex="#2688C4", emission_strength=0.9
    )
    mat_led = make_solid_material(
        bpy, "Mk110RangeLed", "#FF3424", emission_hex="#FF2A18", emission_strength=3.6
    )

    pb = SplitPartBuilder()

    # Sculpted DMR Upper + Lower Receiver (y: -0.14 .. +0.10)
    _add_box(pb, (0.0, -0.025, 0.068), (0.046, 0.240, 0.044), "primary", bevel=0.004)
    _add_box(pb, (0.0, -0.032, 0.034), (0.042, 0.205, 0.038), "secondary", bevel=0.004)
    # Flared 7.62 magwell & 20-round straight box magazine
    _add_box(pb, (0.0, -0.105, 0.022), (0.046, 0.074, 0.044), "secondary", bevel=0.003)
    _add_box(pb, (0.0, -0.106, -0.054), (0.032, 0.062, 0.130), "primary", bevel=0.003)
    # Ejection port & charging handle
    _add_box(pb, (0.024, -0.044, 0.070), (0.008, 0.076, 0.018), "steel")
    _add_box(pb, (0.0, 0.106, 0.082), (0.038, 0.018, 0.012), "steel", bevel=0.002)

    # Ergonomic pistol grip at (0, 0, 0) + trigger guard
    grip_prof = [
        (0.042, 0.026),
        (-0.006, 0.026),
        (-0.016, -0.022),
        (0.012, -0.090),
        (0.056, -0.080),
        (0.054, -0.018),
    ]
    _add_extruded_yz(pb, grip_prof, 0.034, "grip", bevel=0.004)
    _add_box(pb, (0.0, -0.034, -0.018), (0.016, 0.064, 0.008), "primary")
    _add_box(pb, (0.0, -0.026, 0.002), (0.006, 0.009, 0.024), "steel", rot=(0.22, 0.0, 0.0))

    # Precision sniper stock with adjustable cheek riser & buttpad (+Y to +0.295)
    _add_box(pb, (0.0, 0.195, 0.066), (0.036, 0.195, 0.034), "secondary", bevel=0.004)
    _add_box(pb, (0.0, 0.212, 0.094), (0.042, 0.132, 0.022), "grip", bevel=0.004)  # cheek riser
    _add_box(pb, (0.0, 0.210, 0.006), (0.026, 0.165, 0.024), "secondary", rot=(0.14, 0.0, 0.0), bevel=0.003)
    _add_box(pb, (0.0, 0.286, 0.034), (0.042, 0.022, 0.118), "grip", bevel=0.004)  # recoil pad

    # Long free-float M-LOK ventilated handguard (y: -0.44 .. -0.14)
    _add_box(pb, (0.0, -0.292, 0.062), (0.046, 0.300, 0.052), "secondary", bevel=0.005)
    # Continuous full-length top Picatinny rail
    _add_box(pb, (0.0, -0.168, 0.094), (0.026, 0.540, 0.009), "primary")
    # Side ventilation slots (dark recessed plates)
    for vy in (-0.19, -0.26, -0.33, -0.40):
        for sx in (-1.0, 1.0):
            _add_box(pb, (sx * 0.024, vy, 0.062), (0.004, 0.042, 0.014), "grip")

    # Heavy fluted stainless barrel + multi-chamber tactical muzzle brake (muzzle at y = -0.665)
    _add_cyl(pb, (0.0, -0.435, 0.064), (0.0, -0.605, 0.064), 0.0155, 0.0135, "steel", segments=14)
    _add_box(pb, (0.0, -0.455, 0.058), (0.024, 0.034, 0.036), "primary", bevel=0.003)  # gas block
    # Baffled sniper muzzle brake
    _add_box(pb, (0.0, -0.635, 0.064), (0.032, 0.062, 0.028), "primary", bevel=0.003)
    for by in (-0.618, -0.635, -0.652):
        _add_box(pb, (0.0, by, 0.064), (0.036, 0.008, 0.014), "grip")

    # Folded tactical bipod lugs under front handguard
    _add_box(pb, (0.0, -0.415, 0.026), (0.042, 0.044, 0.022), "primary", bevel=0.003)
    for sx in (-0.028, 0.028):
        _add_cyl(pb, (sx, -0.412, 0.022), (sx * 1.15, -0.255, 0.018), 0.0085, 0.0085, "primary", segments=8)
        _add_cyl(pb, (sx * 1.15, -0.255, 0.018), (sx * 1.15, -0.240, 0.018), 0.013, 0.013, "grip", segments=8)

    # Large Tactical High-Mag Sniper Scope Tube centered at z = 0.140
    # Cantilever mount rings
    for ry in (-0.010, -0.115):
        _add_box(pb, (0.0, ry, 0.112), (0.030, 0.022, 0.036), "primary", bevel=0.002)
        _add_cyl(pb, (0.0, ry + 0.012, 0.140), (0.0, ry - 0.012, 0.140), 0.024, 0.024, "primary", segments=14)
    # Main scope tube, flared ocular bell (+Y), flared objective bell (-Y)
    _add_cyl(pb, (0.0, 0.088, 0.140), (0.0, 0.022, 0.140), 0.025, 0.023, "primary", segments=16)
    _add_cyl(pb, (0.0, 0.024, 0.140), (0.0, -0.155, 0.140), 0.019, 0.019, "primary", segments=16)
    _add_cyl(pb, (0.0, -0.152, 0.140), (0.0, -0.265, 0.140), 0.022, 0.032, "primary", segments=16)
    # Elevation, windage & parallax adjustment turrets + throw lever
    _add_cyl(pb, (0.0, -0.062, 0.156), (0.0, -0.062, 0.180), 0.013, 0.012, "steel", segments=12)
    _add_cyl(pb, (0.016, -0.062, 0.140), (0.036, -0.062, 0.140), 0.012, 0.011, "steel", segments=12)
    _add_cyl(pb, (-0.016, -0.062, 0.140), (-0.034, -0.062, 0.140), 0.011, 0.010, "accent", segments=12)

    pb.build_object(bpy, "Mk110SniperBody", mat_atlas)

    # Sapphire-coated scope lenses (front objective + rear ocular)
    gl = SplitPartBuilder()
    _add_cyl(gl, (0.0, -0.262, 0.140), (0.0, -0.268, 0.140), 0.028, 0.028, "primary", segments=16)
    _add_cyl(gl, (0.0, 0.086, 0.140), (0.0, 0.091, 0.140), 0.021, 0.021, "primary", segments=16)
    gl.build_object(bpy, "Mk110ScopeGlassMesh", mat_glass)

    # Tiny rangefinder status LED on scope turret
    ld = SplitPartBuilder()
    _add_box(ld, (-0.020, 0.068, 0.154), (0.005, 0.005, 0.005), "primary")
    ld.build_object(bpy, "Mk110RangeLedMesh", mat_led)


# ---------------------------------------------------------------------------
# 3. VM-SIDEARM — `Casull 6` Heavy Tactical Revolver (0.34 m, facing -Y)
# ---------------------------------------------------------------------------


def build_vm_sidearm(bpy: Any) -> None:
    steel_a, _steel_r, steel_b = pbr.gen_brushed_metal_maps(size=256, seed=721, base=(0.64, 0.68, 0.72), wear=0.34)
    matte_a, _matte_r, matte_b = pbr.gen_brushed_metal_maps(size=256, seed=722, base=(0.17, 0.19, 0.22), wear=0.40)
    mat_atlas = _build_weapon_atlas(
        "CasullRevolverAtlas",
        primary_albedo=steel_a,
        primary_bump=steel_b,
        primary_rough=0.26,
        primary_metal=0.88,
        secondary_albedo=matte_a,
        secondary_bump=matte_b,
        secondary_rough=0.44,
        secondary_metal=0.62,
        steel_hex="#A4B0BC",
        grip_hex="#261D17",
        grip_rough=0.72,
        accent_hex="#D03622",
        brass_hex="#D4A642",
    )
    mat_optic = make_solid_material(
        bpy, "CasullOpticGlow", "#FF381E", emission_hex="#FF381E", emission_strength=4.0
    )

    pb = SplitPartBuilder()

    # Heavy stainless revolver frame & top strap (y: -0.095 .. +0.062)
    _add_box(pb, (0.0, -0.015, 0.042), (0.032, 0.125, 0.044), "primary", bevel=0.003)
    _add_box(pb, (0.0, -0.036, 0.088), (0.026, 0.130, 0.014), "primary", bevel=0.002)  # top strap
    # Rear recoil shield & exposed serrated hammer spur
    _add_box(pb, (0.0, 0.038, 0.056), (0.034, 0.028, 0.064), "primary", bevel=0.003)
    _add_box(pb, (0.0, 0.062, 0.078), (0.012, 0.030, 0.022), "secondary", rot=(-0.45, 0.0, 0.0), bevel=0.002)

    # Chunky 6-chamber fluted revolver cylinder (centered at y=-0.042, z=0.058)
    _add_cyl(pb, (0.0, -0.006, 0.058), (0.0, -0.078, 0.058), 0.0265, 0.0265, "secondary", segments=18)
    # 6 flute ribs & 6 visible brass cartridge rims at the rear of the cylinder
    for k in range(6):
        ang = (2.0 * math.pi * k) / 6.0 + math.pi / 6.0
        cx = math.cos(ang) * 0.0165
        cz = 0.058 + math.sin(ang) * 0.0165
        _add_cyl(pb, (cx, -0.002, cz), (cx, -0.010, cz), 0.0062, 0.0062, "brass", segments=8)
        fx = math.cos(ang + math.pi / 6.0) * 0.0255
        fz = 0.058 + math.sin(ang + math.pi / 6.0) * 0.0255
        _add_cyl(pb, (fx, -0.012, fz), (fx, -0.072, fz), 0.0035, 0.0035, "primary", segments=6)

    # Heavy slab-sided vented-rib underlug barrel (y: -0.088 .. -0.254 -> total span ~0.34 m)
    _add_box(pb, (0.0, -0.170, 0.064), (0.028, 0.168, 0.046), "primary", bevel=0.0035)
    # Recessed matte-black barrel bore & muzzle crown
    _add_cyl(pb, (0.0, -0.246, 0.072), (0.0, -0.258, 0.072), 0.011, 0.011, "secondary", segments=12)
    # Ejector rod shroud along bottom of barrel
    _add_cyl(pb, (0.0, -0.084, 0.046), (0.0, -0.228, 0.046), 0.008, 0.007, "secondary", segments=10)
    # Top ventilated rib with 4 dark vent cutouts
    _add_box(pb, (0.0, -0.166, 0.092), (0.018, 0.156, 0.010), "secondary", bevel=0.0015)
    for vy in (-0.112, -0.146, -0.180, -0.214):
        _add_box(pb, (0.0, vy, 0.086), (0.022, 0.018, 0.007), "grip")
    # High-visibility front ramp sight with crimson fiber tip
    _add_box(pb, (0.0, -0.242, 0.102), (0.008, 0.022, 0.014), "accent")

    # Checkered heavy revolver grip centered at (0, 0, 0) + trigger guard
    grip_prof = [
        (0.056, 0.036),
        (0.012, 0.032),
        (0.006, -0.014),
        (0.034, -0.078),
        (0.080, -0.064),
        (0.068, -0.004),
    ]
    _add_extruded_yz(pb, grip_prof, 0.034, "grip", bevel=0.005)
    _add_box(pb, (0.0, -0.016, 0.002), (0.014, 0.054, 0.007), "primary")
    _add_box(pb, (0.0, -0.040, 0.014), (0.014, 0.008, 0.026), "primary")
    _add_box(pb, (0.0, -0.012, 0.020), (0.006, 0.008, 0.020), "secondary", rot=(0.24, 0.0, 0.0))

    # Compact raised top rail + hollow micro red-dot reflex sight seated flush on top strap
    _add_box(pb, (0.0, -0.046, 0.097), (0.020, 0.056, 0.012), "secondary", bevel=0.0015)
    _add_hollow_optic_frame(pb, y_center=-0.046, z_center=0.114, w=0.022, h=0.019, depth=0.044, wall=0.0042, slot="secondary")

    pb.build_object(bpy, "CasullRevolverBody", mat_atlas)

    opt = SplitPartBuilder()
    _add_box(opt, (0.0, -0.046, 0.114), (0.0026, 0.0026, 0.0026), "primary")
    opt.build_object(bpy, "CasullOpticReticle", mat_optic)


# ---------------------------------------------------------------------------
# 4. VM-KATANA — Sleek Tactical Combat Katana (0.92 m, upright -0.26 rad tilt)
# ---------------------------------------------------------------------------


def build_vm_katana(bpy: Any) -> None:
    """Oriented identically to wonderboy-bat (grip at 0,0,0, upright -0.26 rad tilt)."""
    steel_a, _steel_r, steel_b = pbr.gen_brushed_metal_maps(size=256, seed=731, base=(0.74, 0.78, 0.83), wear=0.30)
    # Add tempered bright hamon edge + subtle dried crimson splatter along upper blade
    yv, xv = np.mgrid[0:256, 0:256].astype(np.float32) / 256.0
    hamon = np.clip(1.0 - np.abs(xv - 0.18) * 6.0, 0.0, 1.0)
    steel_a = np.clip(steel_a + hamon[..., None] * 0.14, 0.0, 1.0)
    n_sp = pbr.gen_fbm(256, 735, octaves=4, base_freq=8)
    blood_m = np.clip((n_sp - 0.72) / 0.14, 0.0, 1.0) * np.clip((yv - 0.52) * 2.4, 0.0, 1.0)
    steel_a = np.clip(steel_a * (1.0 - blood_m[..., None] * 0.72) + np.array([0.48, 0.05, 0.06], dtype=np.float32)[None, None, :] * (blood_m[..., None] * 0.72), 0.0, 1.0)

    wrap_a, _wrap_r, wrap_b = pbr.gen_fabric_denim_maps(size=256, seed=732, base=(0.11, 0.14, 0.20), mud=0.06)
    mat_atlas = _build_weapon_atlas(
        "KatanaAtlas",
        primary_albedo=steel_a,
        primary_bump=steel_b,
        primary_rough=0.18,
        primary_metal=0.92,
        secondary_albedo=wrap_a,
        secondary_bump=wrap_b,
        secondary_rough=0.78,
        secondary_metal=0.04,
        steel_hex="#262C34",   # blackened iron tsuba
        steel_rough=0.38,
        steel_metal=0.82,
        grip_hex="#181D24",
        accent_hex="#7A0F14",  # dried crimson blood smear
        accent_rough=0.18,
        accent_metal=0.06,
        brass_hex="#C69D48",   # habaki collar & menuki
    )

    tilt = Euler((-0.26, 0.0, 0.0), "XYZ").to_matrix().to_4x4()
    pb = SplitPartBuilder()

    # Tsuka hilt centered around (0, 0, 0) (z: -0.115 .. +0.125)
    _add_cyl(pb, (0.0, 0.0, -0.105), (0.0, 0.0, 0.120), 0.0155, 0.0165, "secondary", segments=12, xform=tilt)
    # Diamond tsuka-ito wrap ridges
    for i in range(9):
        gz = -0.088 + i * 0.023
        _add_box(pb, (0.0, 0.0, gz), (0.028, 0.036, 0.014), "secondary", rot=(0.0, 0.0, 0.0), bevel=0.003, xform=tilt)
    # Brass menuki ornament & iron kashira pommel cap
    _add_box(pb, (0.0, 0.0, -0.112), (0.026, 0.035, 0.022), "steel", bevel=0.004, xform=tilt)
    for sx in (-0.015, 0.015):
        _add_box(pb, (sx, 0.0, 0.015), (0.005, 0.018, 0.028), "brass", bevel=0.001, xform=tilt)

    # Industrial octagonal iron Tsuba handguard at z = 0.128
    _add_cyl(pb, (0.0, 0.0, 0.122), (0.0, 0.0, 0.134), 0.046, 0.046, "steel", segments=8, smooth=False, xform=tilt)
    # Brass Habaki blade collar
    _add_box(pb, (0.0, -0.002, 0.150), (0.014, 0.034, 0.032), "brass", bevel=0.002, xform=tilt)

    # Swept gently-curved katana blade (cutting edge toward -Y, subtle +Y sori curve)
    # Built as a clean watertight lofted wedge mesh from z = 0.162 to z = 0.805 (total ~0.92 m)
    tmp = bmesh.new()
    steps = 14
    rings: list[list[bmesh.types.BMVert]] = []
    for i in range(steps + 1):
        t = i / float(steps)
        z = 0.162 + t * 0.640
        # Gentle sori curve backward (+Y)
        curve_y = 0.034 * (t * t)
        # Blade width tapers smoothly toward kissaki point
        if t < 0.86:
            chord = 0.032 - 0.005 * t
            half_t = 0.0042 - 0.0012 * t
        else:
            kt = (t - 0.86) / 0.14
            chord = 0.027 * (1.0 - kt * 0.92)
            half_t = 0.0030 * (1.0 - kt * 0.85)
        y_edge = curve_y - chord * 0.56
        y_spine = curve_y + chord * 0.44
        y_ridge = curve_y + chord * 0.14

        pts = [
            Vector((0.0, y_edge, z)),
            Vector((half_t, y_ridge, z)),
            Vector((half_t * 0.72, y_spine, z)),
            Vector((-half_t * 0.72, y_spine, z)),
            Vector((-half_t, y_ridge, z)),
        ]
        rings.append([tmp.verts.new(tilt @ p) for p in pts])

    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for k in range(5):
            nk = (k + 1) % 5
            tmp.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
    tmp.faces.new(list(reversed(rings[0])))
    tmp.faces.new(rings[-1])
    pb.merge_closed(tmp, "primary", smooth=False)

    pb.build_object(bpy, "KatanaBody", mat_atlas)


# ---------------------------------------------------------------------------
# 5. VM-FIRE-AXE — Heavy Rescue Fire Axe (0.78 m, upright -0.26 rad tilt)
# ---------------------------------------------------------------------------


def build_vm_fire_axe(bpy: Any) -> None:
    """Oriented identically to wonderboy-bat (grip at 0,0,0, upright -0.26 rad tilt)."""
    red_a, _red_r, red_b = pbr.gen_painted_armor_maps(
        size=256, seed=741, base=(0.76, 0.13, 0.13), mud_bottom=0.08, scratches=0.42
    )
    wood_a, _wood_r, wood_b = pbr.gen_wood_bat_maps(size=256, seed=742, blood_tip=0.22)
    # Warm hickory tint for axe handle
    wood_a = np.clip(wood_a * np.array([1.55, 1.18, 0.85], dtype=np.float32)[None, None, :] + 0.12, 0.0, 1.0)

    mat_atlas = _build_weapon_atlas(
        "FireAxeAtlas",
        primary_albedo=red_a,
        primary_bump=red_b,
        primary_rough=0.38,
        primary_metal=0.45,
        secondary_albedo=wood_a,
        secondary_bump=wood_b,
        secondary_rough=0.64,
        secondary_metal=0.04,
        steel_hex="#BAC4CE",   # honed silver cutting edge & back pick tip
        steel_rough=0.20,
        steel_metal=0.92,
        grip_hex="#181B20",    # ribbed black athletic grip tape
        grip_rough=0.82,
        accent_hex="#D89A1E",  # rescue yellow collar band
        brass_hex="#363C44",   # dark steel rivets & pry-bar pommel
        brass_rough=0.36,
        brass_metal=0.84,
    )

    tilt = Euler((-0.26, 0.0, 0.0), "XYZ").to_matrix().to_4x4()
    pb = SplitPartBuilder()

    # Ergonomic slightly S-curved hickory/composite haft (z: -0.10 .. +0.66)
    shaft_pts = [
        (0.0, 0.008, -0.095, 0.018, 0.022),
        (0.0, 0.000, 0.000, 0.016, 0.021),
        (0.0, -0.006, 0.140, 0.0155, 0.021),
        (0.0, 0.004, 0.340, 0.016, 0.023),
        (0.0, 0.010, 0.520, 0.017, 0.025),
        (0.0, 0.004, 0.665, 0.018, 0.026),
    ]
    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    segs = 10
    for (cx, cy, cz, rx, ry) in shaft_pts:
        ring: list[bmesh.types.BMVert] = []
        for k in range(segs):
            a = (2.0 * math.pi * k) / segs
            p = Vector((cx + math.cos(a) * rx, cy + math.sin(a) * ry, cz))
            ring.append(tmp.verts.new(tilt @ p))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for k in range(segs):
            nk = (k + 1) % segs
            tmp.faces.new((rings[i][k], rings[i][nk], rings[i + 1][nk], rings[i + 1][k]))
    tmp.faces.new(list(reversed(rings[0])))
    tmp.faces.new(rings[-1])
    pb.merge_closed(tmp, "secondary", smooth=True)

    # Black ribbed grip tape wraps around (0, 0, 0) + steel pry-bar pommel at bottom
    for i in range(7):
        gz = -0.055 + i * 0.025
        _add_cyl(pb, (0.0, 0.0, gz - 0.010), (0.0, 0.0, gz + 0.010), 0.0225, 0.0225, "grip", segments=10, xform=tilt)
    _add_box(pb, (0.0, 0.010, -0.105), (0.028, 0.044, 0.030), "brass", bevel=0.004, xform=tilt)
    # Rescue yellow neck overstrike guard collar
    _add_box(pb, (0.0, 0.006, 0.540), (0.038, 0.054, 0.048), "accent", bevel=0.004, xform=tilt)

    # Crimson-painted heavy Fire Axe head eye + cheeks (centered at z = 0.615)
    head_prof = [
        (-0.040, 0.648),
        (0.046, 0.648),
        (0.052, 0.580),
        (-0.040, 0.580),
    ]
    _add_extruded_yz(pb, head_prof, 0.044, "primary", bevel=0.004, xform=tilt)

    # Flared crimson bearded axe blade body (extending forward toward -Y)
    blade_prof = [
        (-0.032, 0.646),
        (-0.126, 0.680),
        (-0.146, 0.616),
        (-0.128, 0.542),
        (-0.032, 0.582),
    ]
    _add_extruded_yz(pb, blade_prof, 0.022, "primary", bevel=0.003, xform=tilt)

    # Gleaming honed silver forward cutting edge bevel (-Y front)
    edge_tmp = bmesh.new()
    back_z = [0.680, 0.648, 0.616, 0.578, 0.542]
    back_y = [-0.124, -0.138, -0.144, -0.138, -0.126]
    tip_y = [-0.156, -0.172, -0.178, -0.172, -0.158]
    v_bl = [edge_tmp.verts.new(tilt @ Vector((-0.009, y, z))) for y, z in zip(back_y, back_z)]
    v_br = [edge_tmp.verts.new(tilt @ Vector((0.009, y, z))) for y, z in zip(back_y, back_z)]
    v_tip = [edge_tmp.verts.new(tilt @ Vector((0.0, y, z))) for y, z in zip(tip_y, back_z)]
    for i in range(len(back_z) - 1):
        edge_tmp.faces.new((v_bl[i], v_bl[i + 1], v_tip[i + 1], v_tip[i]))
        edge_tmp.faces.new((v_br[i + 1], v_br[i], v_tip[i], v_tip[i + 1]))
        edge_tmp.faces.new((v_bl[i + 1], v_bl[i], v_br[i], v_br[i + 1]))
    edge_tmp.faces.new((v_bl[0], v_tip[0], v_br[0]))
    edge_tmp.faces.new((v_br[-1], v_tip[-1], v_bl[-1]))
    pb.merge_closed(edge_tmp, "steel", smooth=False)

    # Wicked curved back rescue pick spike (+Y rear)
    pick_prof = [
        (0.044, 0.642),
        (0.118, 0.630),
        (0.168, 0.594),
        (0.112, 0.602),
        (0.044, 0.596),
    ]
    _add_extruded_yz(pb, pick_prof, 0.016, "primary", bevel=0.0025, xform=tilt)
    # Honed steel pick point
    _add_cyl(pb, (0.0, 0.140, 0.608), (0.0, 0.186, 0.580), 0.009, 0.002, "steel", segments=6, smooth=False, xform=tilt)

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
