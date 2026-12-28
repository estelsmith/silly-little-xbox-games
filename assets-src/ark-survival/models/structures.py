"""Procedural Blender UV-PBR generators for ARK survival structures & island flora/rocks.

All variants produce smooth-shaded, UV-mapped PBR meshes backed by packed Albedo, ORM
(AO/Roughness/Metallic), Tangent-Space Normal, and optional Emissive textures via `_pbr_ark.py`.

Variants (via params["variant"]):
  - "campfire"       : Mossy/charred river cobble ring, stacked split cedar logs, ember bed & swirling flames
  - "thatch-hut"     : Lashed cedar pole frame, layered muted straw-gold thatch walls/roof & hide bedroll
  - "wood-shelter"   : Hero notched-log Island cedar cabin with stilt porch, plank door, shutters & iron hinges
  - "palm-tree"      : Smooth curved slender coconut-palm trunk, compact flared roots, 3 coconuts & 12 arching fronds
  - "jungle-tree"    : Gnarled buttress-rooted mossy trunk, 5 crooked boughs & multi-tiered irregular leafy canopy
  - "island-boulder" : Crisp craggy stratified coastal limestone boulder with sculpted strata shelves & moss cap
  - "berry-bush"     : Lush rosette of 15 broad curving veined tropical leaves over twigs & glossy berry clusters
  - "storage-box"    : Cedar plank storage chest with forged iron straps, hinges & brass clasp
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

from _pbr_ark import (  # noqa: E402
    _build_pbr_material,
    _gen_aniso_fbm,
    _gen_fbm,
    _lerp_rgb,
    _parse_hex_srgb,
    add_surface_displacement,
    auto_uv_box_project,
    auto_uv_cylindrical_project,
    make_bark_pbr,
    make_emissive_crystal_pbr,
    make_foliage_pbr,
    make_leather_pbr,
    make_metal_pbr,
    make_rock_pbr,
    make_thatch_pbr,
    smooth_mesh_organic,
)

# ---------------------------------------------------------------------------
# Shared BMesh, Organic Lofting, Botanical Leaf & PBR Finalization Helpers
# ---------------------------------------------------------------------------


def make_flame_pbr(
    bpy: Any,
    name: str,
    base_hex: str,
    tip_hex: str,
    *,
    strength: float = 2.6,
    seed: int = 55,
    size: int = 128,
) -> Any:
    """Smooth wispy vertical-streaked fire/flame PBR material (zero cellular crystal cracks)."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    sz = int(size)
    c_base = _parse_hex_srgb(base_hex)
    c_tip = _parse_hex_srgb(tip_hex)
    yv, _xv = np.mgrid[0:sz, 0:sz].astype(np.float32) / float(sz)

    n_wisp = _gen_aniso_fbm(sz, seed, freq_y=3, freq_x=10, octaves=3)
    n_glow = _gen_fbm(sz, seed + 1, octaves=3, base_freq=4)
    grad = np.clip(yv * 0.65 + n_wisp * 0.25 + n_glow * 0.15, 0.0, 1.0)

    albedo = _lerp_rgb(c_base, c_tip, grad)
    emissive = np.clip(albedo * (0.92 + 0.18 * n_wisp[..., None]), 0.0, 1.0).astype(np.float32)
    rough = np.full((sz, sz), 0.24, dtype=np.float32)

    return _build_pbr_material(
        bpy,
        name,
        albedo,
        roughness_map=rough,
        height_map=None,
        normal_strength=0.0,
        metallic=0.0,
        emission_rgb=emissive,
        emission_strength=float(strength),
        jpeg_quality=82,
    )


def finalize_mesh(
    bpy: Any,
    name: str,
    bm: bmesh.types.BMesh,
    mat: Any,
    *,
    uv_mode: str = "box",
    uv_scale: float = 1.0,
    uv_axis: str = "Z",
    uv_scale_u: float = 1.0,
    uv_scale_v: float = 1.0,
    subdiv: int = 0,
    bevel_width: float = 0.0,
    crease_angle_deg: float = 55.0,
    disp_amp: float = 0.0,
    disp_freq: float = 3.0,
    disp_seed: int = 1,
    flatten_bottom_z: float | None = None,
) -> Any:
    """Convert BMesh to scene object, apply organic smoothing, displacement, grounding & UVs."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)

    smooth_mesh_organic(
        obj,
        subdiv=subdiv,
        bevel_width=bevel_width,
        crease_angle_deg=crease_angle_deg,
    )

    if abs(disp_amp) > 1e-6:
        add_surface_displacement(obj, amplitude=disp_amp, freq=disp_freq, seed=disp_seed)

    if flatten_bottom_z is not None:
        z_floor = float(flatten_bottom_z)
        for v in obj.data.vertices:
            if v.co.z < z_floor:
                v.co.z = z_floor
        obj.data.update()

    if uv_mode == "cylindrical":
        auto_uv_cylindrical_project(obj, axis=uv_axis, scale_u=uv_scale_u, scale_v=uv_scale_v)
    elif uv_mode == "box":
        auto_uv_box_project(obj, scale=uv_scale)
    # uv_mode == "preserve" retains explicitly authored BMesh UVs

    return obj


def merge_tmp(bm: bmesh.types.BMesh, tmp: bmesh.types.BMesh) -> None:
    """Merge a temporary BMesh into target BMesh, preserving UV coordinates if present."""
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    tmp.verts.index_update()
    src_uv = tmp.loops.layers.uv.active
    dst_uv = bm.loops.layers.uv.verify() if src_uv is not None else bm.loops.layers.uv.active

    vert_map = {v.index: bm.verts.new(v.co) for v in tmp.verts}
    for f in tmp.faces:
        try:
            new_face = bm.faces.new([vert_map[v.index] for v in f.verts])
            if src_uv is not None and dst_uv is not None:
                for src_loop, dst_loop in zip(f.loops, new_face.loops):
                    dst_loop[dst_uv].uv = src_loop[src_uv].uv
        except ValueError:
            pass
    tmp.free()


def add_box(
    bm: bmesh.types.BMesh,
    size: tuple[float, float, float],
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)), verts=tmp.verts
    )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_gable_prism(
    bm: bmesh.types.BMesh,
    width: float,
    thickness: float,
    height: float,
    loc: tuple[float, float, float],
) -> None:
    """Clean triangular gable wall prism centered in X/Y with base at loc.z and peak at loc.z + height."""
    cx, cy, bz = loc
    hw = width * 0.5
    ht = thickness * 0.5
    tmp = bmesh.new()
    f0 = tmp.verts.new((cx - hw, cy - ht, bz))
    f1 = tmp.verts.new((cx + hw, cy - ht, bz))
    f2 = tmp.verts.new((cx, cy - ht, bz + height))
    b0 = tmp.verts.new((cx - hw, cy + ht, bz))
    b1 = tmp.verts.new((cx + hw, cy + ht, bz))
    b2 = tmp.verts.new((cx, cy + ht, bz + height))

    tmp.faces.new((f0, f1, f2))
    tmp.faces.new((b1, b0, b2))
    tmp.faces.new((f0, b0, b1, f1))
    tmp.faces.new((f1, b1, b2, f2))
    tmp.faces.new((f2, b2, b0, f0))
    merge_tmp(bm, tmp)


def add_blob(
    bm: bmesh.types.BMesh,
    loc: tuple[float, float, float],
    scale: tuple[float, float, float],
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    subdivisions: int = 2,
    flatten_bottom_z: float | None = None,
    strata_steps: float = 0.0,
) -> None:
    """Create a smooth organic ellipsoid/rock lobe with optional sedimentary strata shaping."""
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivisions, radius=1.0)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0)), verts=tmp.verts
    )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    if strata_steps > 1e-4:
        for v in tmp.verts:
            # Organic stepped coastal limestone sedimentary ledges
            shelf = (
                math.sin(v.co.z * 5.6 + v.co.x * 0.9) * strata_steps
                + math.cos(v.co.z * 11.2 - v.co.y * 1.4) * (strata_steps * 0.42)
            )
            v.co.x += (v.co.x - loc[0]) * shelf
            v.co.y += (v.co.y - loc[1]) * shelf
    if flatten_bottom_z is not None:
        for v in tmp.verts:
            if v.co.z < flatten_bottom_z:
                v.co.z = flatten_bottom_z
    merge_tmp(bm, tmp)


def add_cylinder_between(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float,
    segments: int = 8,
    cap_ends: bool = True,
) -> None:
    v0 = Vector(p0)
    v1 = Vector(p1)
    delta = v1 - v0
    length = delta.length
    if length < 1e-6:
        return
    mid = (v0 + v1) * 0.5
    quat = Vector((0.0, 0.0, 1.0)).rotation_difference(delta.normalized())
    tmp = bmesh.new()
    bmesh.ops.create_cone(
        tmp,
        cap_ends=cap_ends,
        cap_tris=False,
        segments=segments,
        radius1=r0,
        radius2=r1,
        depth=length,
    )
    xform = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_curved_tube(
    bm: bmesh.types.BMesh,
    stations: list[tuple[float, float, float, float]],
    segments: int = 10,
    *,
    cap_start: bool = True,
    cap_end: bool = True,
    flatten_bottom_z: float | None = None,
    oval_x: float = 1.0,
    oval_y: float = 1.0,
    twist_rate: float = 0.0,
) -> None:
    """Build a continuous welded lofted organic tube along (x, y, z, radius) control stations."""
    if len(stations) < 2:
        return
    tmp = bmesh.new()
    pts = [Vector((s[0], s[1], s[2])) for s in stations]
    rads = [float(s[3]) for s in stations]

    t0 = (pts[1] - pts[0]).normalized()
    ref = Vector((0.0, 0.0, 1.0)) if abs(t0.z) < 0.92 else Vector((1.0, 0.0, 0.0))
    u_vec = t0.cross(ref).normalized()
    v_vec = t0.cross(u_vec).normalized()
    prev_t = t0

    rings: list[list[Any]] = []
    for idx, (pt, r) in enumerate(zip(pts, rads)):
        if idx == 0:
            tangent = (pts[1] - pts[0]).normalized()
        elif idx == len(pts) - 1:
            tangent = (pts[-1] - pts[-2]).normalized()
        else:
            tangent = (pts[idx + 1] - pts[idx - 1]).normalized()
            if tangent.length < 1e-6:
                tangent = prev_t

        rot_q = prev_t.rotation_difference(tangent)
        u_vec = (rot_q @ u_vec).normalized()
        v_vec = tangent.cross(u_vec).normalized()
        prev_t = tangent

        twist = twist_rate * idx
        ring: list[Any] = []
        for s in range(segments):
            ang = (s / float(segments)) * math.tau + twist
            ca = math.cos(ang) * oval_x
            sa = math.sin(ang) * oval_y
            co = pt + (u_vec * ca + v_vec * sa) * r
            if flatten_bottom_z is not None and co.z < flatten_bottom_z:
                co.z = flatten_bottom_z
            ring.append(tmp.verts.new(co))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0_ring = rings[i]
        r1_ring = rings[i + 1]
        for s in range(segments):
            sn = (s + 1) % segments
            tmp.faces.new((r0_ring[s], r0_ring[sn], r1_ring[sn], r1_ring[s]))

    if cap_start:
        tmp.faces.new(list(reversed(rings[0])))
    if cap_end:
        tmp.faces.new(rings[-1])

    merge_tmp(bm, tmp)


def add_torus_collar(
    bm: bmesh.types.BMesh,
    center: tuple[float, float, float],
    major_r: float,
    minor_r: float,
    axis: str = "Z",
    major_seg: int = 8,
    minor_seg: int = 4,
) -> None:
    """Build a compact smooth torus rope-lashing band around a timber joint."""
    cx, cy, cz = center
    tmp = bmesh.new()
    rings: list[list[Any]] = []
    for i in range(major_seg):
        theta = (i / float(major_seg)) * math.tau
        ct, st = math.cos(theta), math.sin(theta)
        ring: list[Any] = []
        for j in range(minor_seg):
            phi = (j / float(minor_seg)) * math.tau
            r_loc = major_r + minor_r * math.cos(phi)
            h_loc = minor_r * math.sin(phi)
            if axis == "X":
                co = (cx + h_loc, cy + r_loc * ct, cz + r_loc * st)
            elif axis == "Y":
                co = (cx + r_loc * ct, cy + h_loc, cz + r_loc * st)
            else:
                co = (cx + r_loc * ct, cy + r_loc * st, cz + h_loc)
            ring.append(tmp.verts.new(co))
        rings.append(ring)

    for i in range(major_seg):
        inext = (i + 1) % major_seg
        for j in range(minor_seg):
            jnext = (j + 1) % minor_seg
            tmp.faces.new((rings[i][j], rings[inext][j], rings[inext][jnext], rings[i][jnext]))
    merge_tmp(bm, tmp)


def add_foliage_cluster(
    bm: bmesh.types.BMesh,
    loc: tuple[float, float, float],
    scale: tuple[float, float, float],
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    *,
    segments: int = 8,
    phase: float = 0.0,
) -> None:
    """Watertight organically billowed broadleaf canopy cluster (~48 tris for segments=8)."""
    tmp = bmesh.new()
    rings_spec = (
        (-0.38, 0.82, 0.07),
        (0.06, 1.00, 0.09),
        (0.56, 0.70, 0.07),
    )
    rings: list[list[Any]] = []
    for z_base, r_base, lobe_amp in rings_spec:
        ring: list[Any] = []
        for s in range(segments):
            ang = (s / float(segments)) * math.tau
            lobe = (
                1.0
                + lobe_amp * math.sin(ang * 3.0 + phase)
                + (lobe_amp * 0.6) * math.cos(ang * 2.0 - phase * 1.3)
            )
            z_off = 0.06 * math.cos(ang * 3.0 + phase * 0.7)
            r = r_base * lobe
            ring.append(tmp.verts.new((math.cos(ang) * r, math.sin(ang) * r, z_base + z_off)))
        rings.append(ring)

    bot_pole = tmp.verts.new((0.0, 0.0, -0.74))
    top_pole = tmp.verts.new((0.0, 0.0, 0.94))

    for s in range(segments):
        sn = (s + 1) % segments
        tmp.faces.new((rings[0][sn], rings[0][s], bot_pole))
        tmp.faces.new((rings[0][s], rings[0][sn], rings[1][sn], rings[1][s]))
        tmp.faces.new((rings[1][s], rings[1][sn], rings[2][sn], rings[2][s]))
        tmp.faces.new((rings[2][s], rings[2][sn], top_pole))

    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0)), verts=tmp.verts
    )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_uv_orb(
    bm: bmesh.types.BMesh,
    loc: tuple[float, float, float],
    scale: tuple[float, float, float],
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    *,
    segments: int = 6,
    rings: int = 4,
) -> None:
    """Compact smooth-shaded ellipsoid (36 tris for segments=6, rings=4) ideal for coconuts."""
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=segments, v_segments=rings, radius=1.0)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0)), verts=tmp.verts
    )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_botanical_frond(
    bm: bmesh.types.BMesh,
    origin: Vector,
    az_rad: float,
    length: float,
    arch_lift: float,
    droop_end: float,
    max_half_width: float,
    *,
    roll_rad: float = 0.0,
    v_fold: float = 0.24,
    thickness: float = 0.032,
    serrate_notches: bool = True,
    serrate_depth: float = 0.56,
    uv_v_scale: float = 1.15,
    stations_count: int = 14,
    pointed_tip: bool = False,
) -> None:
    """Solid double-sided arching botanical frond/leaf with V-folded midrib & exact botanical UVs.

    UV mapping aligns u=0.5 directly on the central midrib, u=0.0/1.0 along left/right leaf edges,
    and v along frond length so `make_foliage_pbr(..., style="frond")` lines up midrib & veins 1:1.
    """
    tmp = bmesh.new()
    uv_layer = tmp.loops.layers.uv.verify()

    ca, sa = math.cos(az_rad), math.sin(az_rad)
    fwd = Vector((ca, sa, 0.0))
    side_flat = Vector((-sa, ca, 0.0))
    up_world = Vector((0.0, 0.0, 1.0))

    cr, sr = math.cos(roll_rad), math.sin(roll_rad)
    side_vec = side_flat * cr + up_world * sr
    up_vec = up_world * cr - side_flat * sr

    rings: list[list[Any]] = []
    ring_ts: list[float] = []
    ring_limit = stations_count if pointed_tip else stations_count + 1

    for i in range(ring_limit):
        t = i / float(stations_count)
        dz = arch_lift * (2.6 * t * (1.0 - t) ** 1.15) + droop_end * (t * t)
        env = math.sin(math.pi * (t ** 0.72))
        hw = max(0.016, max_half_width * (0.10 + 0.90 * env))

        if serrate_notches and 1 <= i <= stations_count - 2:
            if i % 2 == 0:
                hw *= serrate_depth
            else:
                hw *= 1.12

        th = thickness * (1.0 - 0.65 * t)
        droop_edge = hw * v_fold * (0.55 + 0.45 * t)

        center = origin + fwd * (t * length) + Vector((0.0, 0.0, dz))
        v_top = tmp.verts.new(center + up_vec * (th * 0.72))
        v_right = tmp.verts.new(center + side_vec * hw - up_vec * droop_edge)
        v_bot = tmp.verts.new(center - up_vec * (th * 0.78))
        v_left = tmp.verts.new(center - side_vec * hw - up_vec * droop_edge)

        rings.append([v_top, v_right, v_bot, v_left])
        ring_ts.append(t)

    u_coords = [0.5, 1.0, 0.5, 0.0]

    for s in range(len(rings) - 1):
        r0 = rings[s]
        r1 = rings[s + 1]
        v0 = ring_ts[s] * uv_v_scale
        v1 = ring_ts[s + 1] * uv_v_scale
        for k in range(4):
            kn = (k + 1) % 4
            f = tmp.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            uvs = [
                (u_coords[k], v0),
                (u_coords[kn], v0),
                (u_coords[kn], v1),
                (u_coords[k], v1),
            ]
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv

    f_base = tmp.faces.new((rings[0][3], rings[0][2], rings[0][1], rings[0][0]))
    for loop in f_base.loops:
        loop[uv_layer].uv = (0.5, 0.0)

    if pointed_tip:
        tip_center = origin + fwd * length + Vector((0.0, 0.0, droop_end))
        v_tip = tmp.verts.new(tip_center)
        r_last = rings[-1]
        v_last = ring_ts[-1] * uv_v_scale
        for k in range(4):
            kn = (k + 1) % 4
            f_t = tmp.faces.new((r_last[k], r_last[kn], v_tip))
            uvs_t = [(u_coords[k], v_last), (u_coords[kn], v_last), (0.5, uv_v_scale)]
            for loop, uv in zip(f_t.loops, uvs_t):
                loop[uv_layer].uv = uv
    else:
        f_tip = tmp.faces.new((rings[-1][0], rings[-1][1], rings[-1][2], rings[-1][3]))
        for loop in f_tip.loops:
            loop[uv_layer].uv = (0.5, uv_v_scale)

    merge_tmp(bm, tmp)


# ---------------------------------------------------------------------------
# 1. CAMPFIRE (pivot: bottom-center, targetHeight: 0.72, maxTri: 3400, maxMat: 5)
# ---------------------------------------------------------------------------
def build_campfire(bpy: Any) -> None:
    """Mossy/charred river cobble ring, stacked split cedar logs, ember bed & swirling flames."""
    mat_stone = make_rock_pbr(
        bpy,
        "CampfireRiverCobbles",
        base_hex="#5E666D",
        vein_hex="#8C8577",
        moss_hex="#4A5F3A",
        roughness=0.86,
        bump=0.88,
        seed=501,
        size=256,
    )
    mat_log = make_bark_pbr(
        bpy,
        "CampfireCedarLogs",
        base_hex="#5C3B24",
        dark_hex="#23160F",
        style="cedar",
        roughness=0.88,
        bump=0.92,
        seed=502,
        size=256,
    )
    mat_ember = make_emissive_crystal_pbr(
        bpy,
        "CampfireEmberBed",
        color_hex="#BA2404",
        strength=1.45,
        roughness=0.56,
        seed=503,
        size=256,
    )
    mat_flame_outer = make_flame_pbr(
        bpy,
        "CampfireFlameOrange",
        base_hex="#C82200",
        tip_hex="#FF6A00",
        strength=1.55,
        seed=504,
        size=128,
    )
    mat_flame_inner = make_flame_pbr(
        bpy,
        "CampfireFlameGold",
        base_hex="#FF8C00",
        tip_hex="#FFE230",
        strength=2.15,
        seed=505,
        size=128,
    )

    bm_stone = bmesh.new()
    bm_log = bmesh.new()
    bm_ember = bmesh.new()
    bm_outer = bmesh.new()
    bm_inner = bmesh.new()

    # 1. Interlocking ring of 12 smooth rounded river cobbles seated flush at z=0
    for i in range(12):
        ang = (i / 12.0) * math.tau + 0.08 * math.sin(i * 1.9)
        rad = 0.44 + 0.025 * math.sin(i * 2.5)
        sx = 0.132 + 0.022 * math.cos(i * 1.7)
        sy = 0.106 + 0.018 * math.sin(i * 3.1)
        sz = 0.092 + 0.018 * math.cos(i * 2.2)
        add_blob(
            bm_stone,
            (math.cos(ang) * rad, math.sin(ang) * rad, sz * 0.78),
            (sx, sy, sz),
            rot=(0.12 * math.sin(i * 1.3), 0.10 * math.cos(i * 2.1), ang + 0.35),
            subdivisions=2,
            flatten_bottom_z=0.0,
        )
    # 3 smaller nested accent pebbles wedged at outer base
    for ang_deg in (28.0, 154.0, 276.0):
        ang = math.radians(ang_deg)
        add_blob(
            bm_stone,
            (math.cos(ang) * 0.55, math.sin(ang) * 0.55, 0.042),
            (0.068, 0.056, 0.048),
            rot=(0.1, -0.1, ang),
            subdivisions=1,
            flatten_bottom_z=0.0,
        )

    # 2. Glowing charred coal & ember mound at base
    add_blob(
        bm_ember,
        (0.0, 0.0, 0.052),
        (0.35, 0.34, 0.092),
        subdivisions=2,
        flatten_bottom_z=0.0,
    )
    for i in range(8):
        ang = (i / 8.0) * math.tau + 0.25
        rr = 0.15 + 0.07 * ((i % 2) * 0.65)
        add_blob(
            bm_ember,
            (math.cos(ang) * rr, math.sin(ang) * rr, 0.082 + 0.014 * (i % 3)),
            (0.055, 0.044, 0.036),
            rot=(0.2 * i, -0.15 * i, ang),
            subdivisions=1,
        )

    # 3. Stacked split cedar firewood logs (5 teepee logs + 2 horizontal base logs)
    for i in range(5):
        ang = (i / 5.0) * math.tau + 0.22
        ca, sa = math.cos(ang), math.sin(ang)
        mid_bend = 0.022 * (1.0 if i % 2 == 0 else -1.0)
        p0 = (ca * 0.42, sa * 0.42, 0.072)
        p1 = (ca * 0.17 - sa * mid_bend, sa * 0.17 + ca * mid_bend, 0.225)
        p2 = (-ca * 0.08, -sa * 0.08, 0.365 + (i % 2) * 0.045)
        add_curved_tube(
            bm_log,
            [(*p0, 0.060), (*p1, 0.050), (*p2, 0.040)],
            segments=9,
            oval_x=1.12,
            oval_y=0.78,
        )
    for sgn in (-1.0, 1.0):
        add_curved_tube(
            bm_log,
            [(-0.30, sgn * 0.14, 0.072, 0.044), (0.0, sgn * 0.12, 0.086, 0.042), (0.30, sgn * 0.15, 0.068, 0.040)],
            segments=8,
            oval_x=1.08,
            oval_y=0.82,
        )

    # 4. Rich swirling multi-tongue campfire flames (exact names CampfireFlameOuter / CampfireFlameInner)
    # Central fuller orange flame body + 6 swirling perimeter flame tongues (no hollow back gaps)
    add_curved_tube(
        bm_outer,
        [
            (0.0, 0.0, 0.10, 0.185),
            (-0.02, 0.02, 0.28, 0.145),
            (0.025, -0.015, 0.48, 0.078),
            (-0.01, 0.01, 0.64, 0.012),
        ],
        segments=9,
    )
    for i in range(6):
        ang = (i / 6.0) * math.tau + 0.28
        ca, sa = math.cos(ang), math.sin(ang)
        tip_h = 0.58 if i % 2 == 0 else 0.46
        add_curved_tube(
            bm_outer,
            [
                (ca * 0.10, sa * 0.10, 0.11, 0.095),
                (ca * 0.13 - sa * 0.03, sa * 0.13 + ca * 0.03, tip_h * 0.48, 0.072),
                (ca * 0.08 + sa * 0.04, sa * 0.08 - ca * 0.04, tip_h * 0.80, 0.036),
                (ca * 0.05, sa * 0.05, tip_h, 0.008),
            ],
            segments=7,
        )

    # Bright golden-yellow inner flame core reaching targetHeight=0.72 + 4 dancing inner licks
    add_curved_tube(
        bm_inner,
        [
            (0.0, 0.0, 0.13, 0.125),
            (0.022, -0.018, 0.34, 0.090),
            (-0.018, 0.014, 0.55, 0.046),
            (0.008, -0.006, 0.72, 0.009),
        ],
        segments=8,
    )
    for i in range(4):
        ang = (i / 4.0) * math.tau + 0.65
        ca, sa = math.cos(ang), math.sin(ang)
        tip_h = 0.48 + (i % 2) * 0.09
        add_curved_tube(
            bm_inner,
            [
                (ca * 0.085, sa * 0.085, 0.13, 0.068),
                (ca * 0.11 + sa * 0.028, sa * 0.11 - ca * 0.028, tip_h * 0.58, 0.044),
                (ca * 0.07, sa * 0.07, tip_h, 0.008),
            ],
            segments=6,
        )

    finalize_mesh(
        bpy,
        "CampfireStones",
        bm_stone,
        mat_stone,
        uv_mode="box",
        uv_scale=1.05,
        crease_angle_deg=74.0,
        disp_amp=0.012,
        disp_freq=4.8,
        disp_seed=51,
        flatten_bottom_z=0.0,
    )
    finalize_mesh(
        bpy,
        "CampfireLogs",
        bm_log,
        mat_log,
        uv_mode="box",
        uv_scale=2.2,
        crease_angle_deg=54.0,
        disp_amp=0.006,
        disp_freq=8.5,
        disp_seed=52,
    )
    finalize_mesh(
        bpy,
        "CampfireEmbers",
        bm_ember,
        mat_ember,
        uv_mode="box",
        uv_scale=1.6,
        crease_angle_deg=68.0,
        disp_amp=0.012,
        disp_freq=7.0,
        disp_seed=53,
        flatten_bottom_z=0.0,
    )
    finalize_mesh(
        bpy,
        "CampfireFlameOuter",
        bm_outer,
        mat_flame_outer,
        uv_mode="cylindrical",
        uv_axis="Z",
        uv_scale_u=1.0,
        uv_scale_v=1.0,
        crease_angle_deg=80.0,
    )
    finalize_mesh(
        bpy,
        "CampfireFlameInner",
        bm_inner,
        mat_flame_inner,
        uv_mode="cylindrical",
        uv_axis="Z",
        uv_scale_u=1.0,
        uv_scale_v=1.0,
        crease_angle_deg=80.0,
    )


# ---------------------------------------------------------------------------
# 2. THATCH HUT (pivot: bottom-center, targetHeight: 3.3, maxTri: 6200, maxMat: 5)
# ---------------------------------------------------------------------------
def build_thatch_hut(bpy: Any) -> None:
    """Weathered timber pole frame, lashed corners, layered warm straw thatch & hide bedroll."""
    mat_timber = make_bark_pbr(
        bpy,
        "HutTimberCedar",
        base_hex="#7A5436",
        dark_hex="#432B19",
        style="cedar",
        roughness=0.84,
        bump=0.90,
        seed=601,
        size=512,
    )
    mat_thatch = make_thatch_pbr(
        bpy,
        "HutThatchStraw",
        base_hex="#B8985A",
        dark_hex="#73592E",
        roughness=0.88,
        bump=0.95,
        seed=602,
        size=512,
    )
    mat_thatch_dark = make_thatch_pbr(
        bpy,
        "HutThatchWeathered",
        base_hex="#9B7E47",
        dark_hex="#5E4723",
        roughness=0.90,
        bump=0.95,
        seed=603,
        size=256,
    )
    mat_lash = make_leather_pbr(
        bpy,
        "HutRopeLashing",
        base_hex="#9B7D52",
        stitch_hex="#684F2F",
        roughness=0.84,
        bump=0.78,
        seed=604,
        size=256,
    )
    mat_bedroll = make_leather_pbr(
        bpy,
        "HutBedrollHide",
        base_hex="#AD563C",
        stitch_hex="#D6BA90",
        roughness=0.76,
        bump=0.68,
        seed=605,
        size=256,
    )

    bm_timber = bmesh.new()
    bm_thatch = bmesh.new()
    bm_dark = bmesh.new()
    bm_lash = bmesh.new()
    bm_bed = bmesh.new()

    hw = 1.48
    hd = 1.48
    floor_z = 0.28
    wall_top = 2.18
    ridge_z = 3.30

    # 1. Raised Lashed Timber Foundation resting flush at z=0
    for px in (-hw + 0.10, 0.0, hw - 0.10):
        for py in (-hd + 0.10, 0.0, hd - 0.10):
            add_cylinder_between(
                bm_timber, (px, py, 0.0), (px, py, floor_z + 0.02), 0.125, 0.112, segments=8
            )
    add_cylinder_between(bm_timber, (-hw - 0.08, -hd + 0.10, floor_z - 0.05), (hw + 0.08, -hd + 0.10, floor_z - 0.05), 0.09, 0.09, segments=8)
    add_cylinder_between(bm_timber, (-hw - 0.08, hd - 0.10, floor_z - 0.05), (hw + 0.08, hd - 0.10, floor_z - 0.05), 0.09, 0.09, segments=8)
    add_cylinder_between(bm_timber, (-hw + 0.10, -hd - 0.08, floor_z - 0.05), (-hw + 0.10, hd + 0.08, floor_z - 0.05), 0.09, 0.09, segments=8)
    add_cylinder_between(bm_timber, (hw - 0.10, -hd - 0.08, floor_z - 0.05), (hw - 0.10, hd + 0.08, floor_z - 0.05), 0.09, 0.09, segments=8)
    add_box(bm_timber, (hw * 1.98, hd * 1.98, 0.10), (0.0, 0.0, floor_z - 0.05))
    for k in range(-3, 4):
        add_box(bm_dark, (hw * 1.90, 0.35, 0.045), (0.0, k * 0.40, floor_z + 0.022))
    # Front doorstep log facing -Y
    add_cylinder_between(
        bm_timber, (-0.74, -hd - 0.20, 0.105), (0.74, -hd - 0.20, 0.105), 0.108, 0.104, segments=8
    )

    # 2. Stout Rounded Timber Corner Poles, Doorway Jambs, Cross-Braces & Woven Rope Lashings
    posts = [
        (-hw + 0.08, -hd + 0.08),
        (hw - 0.08, -hd + 0.08),
        (-hw + 0.08, hd - 0.08),
        (hw - 0.08, hd - 0.08),
        (-0.56, -hd + 0.08),
        (0.56, -hd + 0.08),
    ]
    for px, py in posts:
        add_cylinder_between(
            bm_timber, (px, py, floor_z), (px, py, wall_top + 0.12), 0.105, 0.092, segments=8
        )
        # Compact double-wrap woven rope lashings at top & single wrap at base
        for lz in (wall_top - 0.10, wall_top - 0.02, floor_z + 0.12):
            add_torus_collar(bm_lash, (px, py, lz), 0.108, 0.025, axis="Z", major_seg=8, minor_seg=4)

    for sx in (-1.0, 1.0):
        add_cylinder_between(
            bm_timber,
            (sx * (hw - 0.08), -hd + 0.08, wall_top - 0.50),
            (sx * (hw - 0.58), -hd + 0.08, wall_top - 0.02),
            0.058,
            0.054,
            segments=7,
        )

    # Horizontal top timber wall plates & doorway lintel
    add_cylinder_between(bm_timber, (-hw - 0.14, -hd + 0.08, wall_top), (hw + 0.14, -hd + 0.08, wall_top), 0.090, 0.088, segments=8)
    add_cylinder_between(bm_timber, (-hw - 0.14, hd - 0.08, wall_top), (hw + 0.14, hd - 0.08, wall_top), 0.090, 0.088, segments=8)
    add_cylinder_between(bm_timber, (-hw + 0.08, -hd - 0.14, wall_top), (-hw + 0.08, hd + 0.14, wall_top), 0.090, 0.088, segments=8)
    add_cylinder_between(bm_timber, (hw - 0.08, -hd - 0.14, wall_top), (hw - 0.08, hd + 0.14, wall_top), 0.090, 0.088, segments=8)
    add_cylinder_between(bm_timber, (-0.66, -hd + 0.08, 1.92), (0.66, -hd + 0.08, 1.92), 0.082, 0.082, segments=8)

    # 3. Dense Woven Straw-Gold Thatch Walls + Horizontal Reed Lash Bands
    wall_h = wall_top - floor_z
    wall_cz = floor_z + wall_h * 0.5
    add_box(bm_thatch, (hw * 1.90, 0.16, wall_h), (0.0, hd - 0.10, wall_cz))
    add_box(bm_thatch, (0.16, hd * 1.90, wall_h), (-hw + 0.10, 0.0, wall_cz))
    # Right wall (+X) with framed open side window
    add_box(bm_thatch, (0.16, 0.90, wall_h), (hw - 0.10, -0.96, wall_cz))
    add_box(bm_thatch, (0.16, 0.90, wall_h), (hw - 0.10, 0.96, wall_cz))
    add_box(bm_thatch, (0.16, 1.10, 0.72), (hw - 0.10, 0.0, floor_z + 0.36))
    add_box(bm_thatch, (0.16, 1.10, 0.42), (hw - 0.10, 0.0, wall_top - 0.21))
    add_cylinder_between(bm_timber, (hw - 0.10, -0.56, floor_z + 0.74), (hw - 0.10, 0.56, floor_z + 0.74), 0.058, 0.058, segments=7)
    add_cylinder_between(bm_timber, (hw - 0.10, -0.56, wall_top - 0.44), (hw - 0.10, 0.56, wall_top - 0.44), 0.058, 0.058, segments=7)

    # Front wall (-Y) flanking open doorway
    add_box(bm_thatch, (0.86, 0.16, wall_h), (-0.99, -hd + 0.10, wall_cz))
    add_box(bm_thatch, (0.86, 0.16, wall_h), (0.99, -hd + 0.10, wall_cz))
    add_box(bm_thatch, (1.16, 0.16, 0.28), (0.0, -hd + 0.10, wall_top - 0.14))

    # Horizontal woven reed lash rails across exterior walls
    for tz in (floor_z + 0.56, floor_z + 1.24):
        add_cylinder_between(bm_lash, (-hw + 0.08, hd - 0.01, tz), (hw - 0.08, hd - 0.01, tz), 0.036, 0.036, segments=6)
        add_cylinder_between(bm_lash, (-hw + 0.01, -hd + 0.08, tz), (-hw + 0.01, hd - 0.08, tz), 0.036, 0.036, segments=6)
        add_cylinder_between(bm_lash, (-hw + 0.08, -hd + 0.01, tz), (-0.56, -hd + 0.01, tz), 0.036, 0.036, segments=6)
        add_cylinder_between(bm_lash, (0.56, -hd + 0.01, tz), (hw - 0.08, -hd + 0.01, tz), 0.036, 0.036, segments=6)

    # Clean sloped triangular gable thatch infills
    for gy in (-hd + 0.10, hd - 0.10):
        add_gable_prism(bm_thatch, hw * 1.92, 0.15, ridge_z - wall_top - 0.04, (0.0, gy, wall_top))

    # 4. Dense Multi-Course Overhanging Shaggy Thatch Roof + Exposed Rafters
    slope_angle = math.atan2(ridge_z - wall_top, hw + 0.36)
    slope_len = math.hypot(ridge_z - wall_top, hw + 0.48)
    roof_depth = hd * 2.0 + 0.84
    for sx in (-1.0, 1.0):
        cx = sx * (hw * 0.54 + 0.13)
        cz = (wall_top + ridge_z) * 0.5 - 0.05
        add_box(
            bm_thatch,
            (slope_len, roof_depth, 0.20),
            (cx, 0.0, cz),
            (0.0, sx * slope_angle, 0.0),
        )
        courses = [
            (0.92, wall_top + 0.12, 0.30, 0.12, bm_dark),
            (0.68, wall_top + 0.40, 0.30, 0.11, bm_thatch),
            (0.44, wall_top + 0.68, 0.28, 0.11, bm_dark),
            (0.20, wall_top + 0.96, 0.28, 0.10, bm_thatch),
        ]
        for x_frac, cz_c, len_frac, thick_c, bm_c in courses:
            add_box(
                bm_c,
                (slope_len * len_frac, roof_depth + 0.08, thick_c),
                (sx * (hw * x_frac + 0.18), 0.0, cz_c),
                (0.0, sx * (slope_angle + 0.055), 0.0),
            )
        # Shaggy overhanging eave straw tufts along the lower drip edge
        for k in range(9):
            fy = -roof_depth * 0.44 + k * (roof_depth * 0.88 / 8.0)
            tuft_len = 0.36 + (0.08 if k % 2 == 0 else -0.05)
            add_box(
                bm_thatch if k % 2 == 0 else bm_dark,
                (tuft_len, 0.38, 0.10),
                (sx * (hw + 0.44), fy, wall_top - 0.10 - (0.025 if k % 2 == 0 else 0.0)),
                (0.0, sx * (slope_angle + 0.16), 0.0),
            )
        for ry in (-hd - 0.26, 0.0, hd + 0.26):
            add_cylinder_between(
                bm_timber,
                (0.0, ry, ridge_z - 0.08),
                (sx * (hw + 0.42), ry, wall_top - 0.17),
                0.072,
                0.066,
                segments=7,
            )

    # Heavy ridge pole, bundled woven thatch ridge cap & rope ties
    add_cylinder_between(
        bm_timber, (0.0, -hd - 0.52, ridge_z - 0.04), (0.0, hd + 0.52, ridge_z - 0.04), 0.095, 0.095, segments=8
    )
    add_cylinder_between(
        bm_dark, (0.0, -roof_depth * 0.51, ridge_z + 0.06), (0.0, roof_depth * 0.51, ridge_z + 0.06), 0.20, 0.20, segments=8
    )
    for ry in (-hd - 0.26, 0.0, hd + 0.26):
        add_torus_collar(bm_lash, (0.0, ry, ridge_z - 0.04), 0.115, 0.024, axis="Y", major_seg=8, minor_seg=4)

    # 5. Cozy Hide Bedroll + Rolled Leather Pillow inside on the floor
    add_box(bm_bed, (0.78, 1.50, 0.11), (-0.56, 0.42, floor_z + 0.095))
    add_cylinder_between(
        bm_lash, (-0.90, 1.02, floor_z + 0.165), (-0.22, 1.02, floor_z + 0.165), 0.115, 0.112, segments=8
    )

    finalize_mesh(
        bpy,
        "HutTimber",
        bm_timber,
        mat_timber,
        uv_mode="box",
        uv_scale=0.80,
        crease_angle_deg=48.0,
        disp_amp=0.008,
        disp_freq=3.0,
        disp_seed=61,
        flatten_bottom_z=0.0,
    )
    finalize_mesh(
        bpy,
        "HutThatch",
        bm_thatch,
        mat_thatch,
        uv_mode="box",
        uv_scale=0.62,
        crease_angle_deg=44.0,
        disp_amp=0.016,
        disp_freq=3.4,
        disp_seed=62,
    )
    finalize_mesh(
        bpy,
        "HutThatchTrim",
        bm_dark,
        mat_thatch_dark,
        uv_mode="box",
        uv_scale=0.68,
        crease_angle_deg=46.0,
        disp_amp=0.018,
        disp_freq=3.8,
        disp_seed=63,
    )
    finalize_mesh(
        bpy,
        "HutLashing",
        bm_lash,
        mat_lash,
        uv_mode="box",
        uv_scale=2.2,
        crease_angle_deg=65.0,
    )
    finalize_mesh(
        bpy,
        "HutBedroll",
        bm_bed,
        mat_bedroll,
        uv_mode="box",
        uv_scale=1.1,
        bevel_width=0.022,
        crease_angle_deg=55.0,
    )


# ---------------------------------------------------------------------------
# 3. PALM TREE (pivot: bottom-center, targetHeight: 7.4, maxTri: 4200, maxMat: 4)
# ---------------------------------------------------------------------------
def build_palm_tree(bpy: Any) -> None:
    """Slender organic curved palm trunk, compact flared roots, 3 coconuts & 12 overarching fronds."""
    # Warm sun-bleached coastal palm bark with subtle fibrous rings (zero dark zebra stripes)
    mat_trunk = make_bark_pbr(
        bpy,
        "PalmTrunkBark",
        base_hex="#93795D",
        dark_hex="#7D654B",
        style="palm",
        roughness=0.88,
        bump=0.45,
        seed=101,
        size=256,
    )
    mat_coconut = make_bark_pbr(
        bpy,
        "PalmCoconutHusk",
        base_hex="#664328",
        dark_hex="#3A2313",
        style="palm",
        roughness=0.80,
        bump=0.70,
        seed=102,
        size=256,
    )
    mat_frond_light = make_foliage_pbr(
        bpy,
        "PalmFrondSunlit",
        base_hex="#478B34",
        vein_hex="#92BC54",
        style="frond",
        roughness=0.50,
        bump=0.74,
        seed=103,
        size=512,
    )
    mat_frond_dark = make_foliage_pbr(
        bpy,
        "PalmFrondDeep",
        base_hex="#2B6524",
        vein_hex="#63933D",
        style="frond",
        roughness=0.56,
        bump=0.74,
        seed=104,
        size=256,
    )

    bm_trunk = bmesh.new()
    bm_coconut = bmesh.new()
    bm_light = bmesh.new()
    bm_dark = bmesh.new()

    # 1. Smooth organic slender curved coconut-palm trunk (8-sided tapered loft, zero chunky rings)
    trunk_stations: list[tuple[float, float, float, float]] = []
    n_steps = 9
    for i in range(n_steps + 1):
        t = i / float(n_steps)
        z = t * 6.32
        x = 0.74 * math.sin(t * math.pi * 0.74) + 0.18 * t
        y = -0.28 * math.sin(t * math.pi * 0.82)
        # Authentic slender beach coconut-palm taper with modest root collar flare
        base_r = 0.105 * ((1.0 - t) ** 3.2) + 0.122 + 0.078 * (1.0 - t)
        trunk_stations.append((x, y, z, base_r))

    add_curved_tube(bm_trunk, trunk_stations, segments=8, flatten_bottom_z=0.0)

    # 4 compact flared coastal root buttresses gripping the sand cleanly at z=0
    for i in range(4):
        ang = (i / 4.0) * math.tau + 0.42
        ca, sa = math.cos(ang), math.sin(ang)
        add_curved_tube(
            bm_trunk,
            [
                (ca * 0.52, sa * 0.52, 0.0, 0.066),
                (ca * 0.29, sa * 0.29, 0.22, 0.100),
                (ca * 0.11, sa * 0.11, 0.68, 0.062),
            ],
            segments=5,
            cap_end=False,
            flatten_bottom_z=0.0,
        )

    # Compact fibrous crownshaft bulb at top of trunk
    crown_x, crown_y, crown_z, _ = trunk_stations[-1]
    crown = Vector((crown_x, crown_y, crown_z + 0.04))
    add_blob(bm_trunk, (crown.x, crown.y, crown.z - 0.04), (0.20, 0.20, 0.24), subdivisions=1)

    # 2. Cluster of 3 plump textured coconuts nestled right beneath the crown fronds
    for i in range(3):
        ang = (i / 3.0) * math.tau + 0.55
        tier_z = -0.24 if i != 1 else -0.32
        rad = 0.21
        add_uv_orb(
            bm_coconut,
            (crown.x + math.cos(ang) * rad, crown.y + math.sin(ang) * rad, crown.z + tier_z),
            (0.145, 0.138, 0.175),
            rot=(0.18 * math.sin(ang), -0.18 * math.cos(ang), ang),
            segments=6,
            rings=4,
        )

    # 3. Twelve graceful overarching feathered tropical palm fronds (3 natural tiers)
    #    Smooth 6-segment curved midrib + tapered pointed leaflets (zero sawtooth zig-zag!)
    frond_specs = [
        # Upper ascending sunlit crown fronds (4)
        (16.0, 2.75, 1.38, -0.06, 0.46, 10.0, True),
        (106.0, 2.68, 1.32, -0.10, 0.45, -9.0, True),
        (196.0, 2.80, 1.40, -0.04, 0.46, 9.0, True),
        (286.0, 2.72, 1.34, -0.08, 0.45, -10.0, True),
        # Mid-crown long sweeping sunlit fronds (4)
        (60.0, 3.45, 1.00, -0.96, 0.53, 12.0, True),
        (150.0, 3.38, 0.96, -1.02, 0.52, -11.0, True),
        (240.0, 3.48, 1.02, -0.94, 0.53, 11.0, True),
        (330.0, 3.36, 0.98, -1.00, 0.52, -12.0, True),
        # Lower mature drooping deep-emerald fronds (4)
        (36.0, 3.16, 0.44, -1.48, 0.50, -14.0, False),
        (126.0, 3.10, 0.42, -1.52, 0.49, 13.0, False),
        (216.0, 3.20, 0.46, -1.46, 0.50, -13.0, False),
        (306.0, 3.08, 0.42, -1.50, 0.49, 14.0, False),
    ]
    for az_deg, frond_len, arch_lift, droop_end, half_w, roll_deg, is_light in frond_specs:
        bm_leaf = bm_light if is_light else bm_dark
        z_off = 0.10 if is_light and arch_lift > 1.10 else (0.0 if is_light else -0.10)
        add_botanical_frond(
            bm_leaf,
            origin=crown + Vector((0.0, 0.0, z_off)),
            az_rad=math.radians(az_deg),
            length=frond_len,
            arch_lift=arch_lift,
            droop_end=droop_end,
            max_half_width=half_w,
            roll_rad=math.radians(roll_deg),
            v_fold=0.40,
            thickness=0.040,
            serrate_notches=False,
            uv_v_scale=1.30,
            stations_count=6,
            pointed_tip=True,
        )

    finalize_mesh(
        bpy,
        "PalmTrunk",
        bm_trunk,
        mat_trunk,
        uv_mode="cylindrical",
        uv_axis="Z",
        uv_scale_u=1.4,
        uv_scale_v=1.5,
        crease_angle_deg=82.0,
        disp_amp=0.007,
        disp_freq=3.2,
        disp_seed=11,
        flatten_bottom_z=0.0,
    )
    finalize_mesh(
        bpy,
        "PalmCoconuts",
        bm_coconut,
        mat_coconut,
        uv_mode="box",
        uv_scale=3.0,
        crease_angle_deg=80.0,
        disp_amp=0.005,
        disp_freq=9.0,
        disp_seed=12,
    )
    finalize_mesh(
        bpy,
        "PalmFrondsLight",
        bm_light,
        mat_frond_light,
        uv_mode="preserve",
        crease_angle_deg=85.0,
    )
    finalize_mesh(
        bpy,
        "PalmFrondsDark",
        bm_dark,
        mat_frond_dark,
        uv_mode="preserve",
        crease_angle_deg=85.0,
    )


# ---------------------------------------------------------------------------
# 4. JUNGLE TREE (pivot: bottom-center, targetHeight: 9.2, maxTri: 4800, maxMat: 4)
# ---------------------------------------------------------------------------
def build_jungle_tree(bpy: Any) -> None:
    """Gnarled buttress-rooted mossy trunk, 5 crooked boughs & multi-tiered irregular leafy canopy."""
    mat_bark = make_bark_pbr(
        bpy,
        "JungleBarkMossy",
        base_hex="#634B36",
        dark_hex="#332518",
        style="jungle",
        roughness=0.88,
        bump=0.98,
        seed=201,
        size=512,
    )
    mat_deep = make_foliage_pbr(
        bpy,
        "JungleCanopyDeep",
        base_hex="#255726",
        vein_hex="#4D8538",
        style="canopy",
        roughness=0.66,
        bump=0.76,
        seed=202,
        size=512,
    )
    mat_mid = make_foliage_pbr(
        bpy,
        "JungleCanopyMid",
        base_hex="#397930",
        vein_hex="#73AC4A",
        style="canopy",
        roughness=0.60,
        bump=0.72,
        seed=203,
        size=512,
    )
    mat_sun = make_foliage_pbr(
        bpy,
        "JungleCanopySun",
        base_hex="#52963D",
        vein_hex="#98C95B",
        style="canopy",
        roughness=0.54,
        bump=0.68,
        seed=204,
        size=256,
    )

    bm_bark = bmesh.new()
    bm_deep = bmesh.new()
    bm_mid = bmesh.new()
    bm_sun = bmesh.new()

    # 1. Gnarled twisting mossy hardwood trunk (8 sides) grounded flush at z=0
    trunk_stations = [
        (0.00, 0.00, 0.00, 0.76),
        (0.08, -0.06, 1.20, 0.52),
        (0.06, -0.02, 2.45, 0.43),
        (-0.08, 0.12, 3.70, 0.36),
        (0.08, 0.12, 4.90, 0.29),
        (0.04, 0.04, 5.95, 0.20),
    ]
    add_curved_tube(
        bm_bark,
        trunk_stations,
        segments=8,
        cap_end=False,
        flatten_bottom_z=0.0,
        twist_rate=0.18,
    )

    # 4 sweeping tropical buttress roots merging organically into the trunk base at z=0
    for i in range(4):
        ang = (i / 4.0) * math.tau + 0.36
        ca, sa = math.cos(ang), math.sin(ang)
        add_curved_tube(
            bm_bark,
            [
                (ca * 1.42, sa * 1.42, 0.0, 0.17),
                (ca * 0.78, sa * 0.78, 0.56, 0.26),
                (ca * 0.20, sa * 0.20, 1.72, 0.17),
            ],
            segments=5,
            cap_end=False,
            flatten_bottom_z=0.0,
            oval_x=0.78,
            oval_y=1.22,
        )

    # 2. Five crooked spreading primary boughs supporting rich irregular foliage tiers
    bough_paths = [
        [(0.04, 0.12, 4.30, 0.24), (1.05, -0.62, 5.38, 0.17), (2.22, -1.26, 6.26, 0.10)],
        [(0.02, 0.12, 4.46, 0.23), (-1.12, -0.48, 5.56, 0.16), (-2.26, -0.88, 6.38, 0.09)],
        [(0.06, 0.12, 4.68, 0.23), (-0.36, 1.18, 5.74, 0.16), (-0.76, 2.22, 6.56, 0.09)],
        [(0.08, 0.10, 5.05, 0.21), (0.92, 0.98, 6.22, 0.15), (1.72, 1.74, 7.02, 0.08)],
        [(0.06, 0.06, 5.48, 0.18), (-0.46, -0.82, 6.68, 0.13), (-0.68, -1.56, 7.48, 0.08)],
    ]
    for path in bough_paths:
        add_curved_tube(bm_bark, path, segments=5, cap_start=False, cap_end=False)

    # 3. Rich multi-tiered irregular overlapping fluted canopy volumes (12 clusters x 48 tris = 576 tris)
    deep_clusters = [
        ((2.15, -1.24, 6.26), (1.58, 1.32, 0.72), (0.12, 0.18, 0.42), 0.3),
        ((-2.18, -0.84, 6.32), (1.56, 1.30, 0.70), (-0.12, 0.16, 1.28), 1.4),
        ((-0.82, 2.08, 6.52), (1.62, 1.34, 0.72), (0.14, -0.10, 2.15), 2.5),
        ((1.76, 1.48, 6.84), (1.52, 1.28, 0.68), (-0.10, -0.12, 0.85), 3.7),
        ((-0.24, -1.56, 6.58), (1.48, 1.24, 0.66), (0.10, -0.14, 2.62), 4.9),
    ]
    for loc, sc, rot, phase in deep_clusters:
        add_foliage_cluster(bm_deep, loc, sc, rot=rot, segments=8, phase=phase)

    mid_clusters = [
        ((1.22, -0.92, 7.30), (1.54, 1.30, 0.74), (0.08, 0.12, 0.92), 0.8),
        ((-1.36, 0.56, 7.34), (1.56, 1.32, 0.74), (-0.08, 0.14, 1.84), 2.1),
        ((0.44, 1.32, 7.50), (1.54, 1.28, 0.72), (0.06, -0.10, 0.44), 3.4),
        ((-0.18, -0.12, 7.62), (1.68, 1.46, 0.82), (0.02, -0.04, 0.35), 4.6),
    ]
    for loc, sc, rot, phase in mid_clusters:
        add_foliage_cluster(bm_mid, loc, sc, rot=rot, segments=8, phase=phase)

    sun_clusters = [
        ((0.76, -0.52, 8.30), (1.36, 1.16, 0.64), (0.10, -0.08, 0.52), 1.1),
        ((-0.84, 0.58, 8.38), (1.34, 1.14, 0.62), (-0.08, 0.10, 1.62), 2.9),
        ((0.06, 0.12, 8.76), (1.38, 1.20, 0.58), (0.04, 0.06, 2.24), 4.3),
    ]
    for loc, sc, rot, phase in sun_clusters:
        add_foliage_cluster(bm_sun, loc, sc, rot=rot, segments=8, phase=phase)

    # 4. Ten gracefully draped leafy sprays breaking up canopy rim & crown silhouette (10 x 30 = 300 tris)
    for i in range(6):
        ang = (i / 6.0) * math.tau + 0.24
        ca, sa = math.cos(ang), math.sin(ang)
        bm_skirt = bm_deep if i % 2 == 0 else bm_mid
        rad = 1.98 + 0.34 * math.sin(i * 2.3)
        hz = 6.32 + 0.36 * math.cos(i * 1.7)
        add_botanical_frond(
            bm_skirt,
            origin=Vector((ca * (rad * 0.72), sa * (rad * 0.72), hz + 0.22)),
            az_rad=ang,
            length=1.68,
            arch_lift=0.22,
            droop_end=-1.18,
            max_half_width=0.68,
            roll_rad=math.radians(14.0 if i % 2 == 0 else -14.0),
            v_fold=0.30,
            thickness=0.072,
            serrate_notches=False,
            stations_count=4,
            pointed_tip=True,
        )
    for i in range(4):
        ang = (i / 4.0) * math.tau + 0.52
        ca, sa = math.cos(ang), math.sin(ang)
        add_botanical_frond(
            bm_sun,
            origin=Vector((ca * 0.58, sa * 0.58, 8.34 + (i % 2) * 0.16)),
            az_rad=ang,
            length=1.34,
            arch_lift=0.32,
            droop_end=-0.52,
            max_half_width=0.56,
            roll_rad=math.radians(-12.0 if i % 2 == 0 else 12.0),
            v_fold=0.26,
            thickness=0.062,
            serrate_notches=False,
            stations_count=3,
            pointed_tip=True,
        )

    finalize_mesh(
        bpy,
        "JungleTreeTrunk",
        bm_bark,
        mat_bark,
        uv_mode="box",
        uv_scale=0.65,
        crease_angle_deg=72.0,
        disp_amp=0.026,
        disp_freq=2.6,
        disp_seed=21,
        flatten_bottom_z=0.0,
    )
    finalize_mesh(
        bpy,
        "JungleCanopyDeep",
        bm_deep,
        mat_deep,
        uv_mode="box",
        uv_scale=0.88,
        crease_angle_deg=110.0,
        disp_amp=0.18,
        disp_freq=1.65,
        disp_seed=22,
    )
    finalize_mesh(
        bpy,
        "JungleCanopyMid",
        bm_mid,
        mat_mid,
        uv_mode="box",
        uv_scale=0.92,
        crease_angle_deg=110.0,
        disp_amp=0.17,
        disp_freq=1.75,
        disp_seed=23,
    )
    finalize_mesh(
        bpy,
        "JungleCanopySun",
        bm_sun,
        mat_sun,
        uv_mode="box",
        uv_scale=0.96,
        crease_angle_deg=110.0,
        disp_amp=0.15,
        disp_freq=1.85,
        disp_seed=24,
    )


# ---------------------------------------------------------------------------
# 5. ISLAND BOULDER (pivot: bottom-center, targetHeight: 2.1, maxTri: 3200, maxMat: 4)
# ---------------------------------------------------------------------------
def build_island_boulder(bpy: Any) -> None:
    """Crisp craggy stratified coastal limestone boulder with sculpted strata shelves & moss cap."""
    mat_limestone = make_rock_pbr(
        bpy,
        "BoulderLimestoneMain",
        base_hex="#6D747A",
        vein_hex="#A49B8A",
        moss_hex="#4C633A",
        roughness=0.88,
        bump=0.98,
        seed=301,
        size=512,
    )
    mat_strata = make_rock_pbr(
        bpy,
        "BoulderStrataLight",
        base_hex="#848278",
        vein_hex="#B4AC9A",
        moss_hex="#4C633A",
        roughness=0.85,
        bump=0.92,
        seed=302,
        size=256,
    )
    mat_flint = make_rock_pbr(
        bpy,
        "BoulderFlintSeam",
        base_hex="#585E64",
        vein_hex="#9B7E5B",
        moss_hex=None,
        roughness=0.78,
        bump=0.92,
        seed=303,
        size=256,
    )

    bm_main = bmesh.new()
    bm_strata = bmesh.new()
    bm_flint = bmesh.new()

    # 1. Primary sculpted stratified coastal limestone crag (subdiv=3 -> 320 tris) + shoulder buttress (80 tris)
    add_blob(
        bm_main,
        (0.0, 0.0, 0.90),
        (1.52, 1.20, 1.16),
        rot=(0.10, -0.18, 0.25),
        subdivisions=3,
        flatten_bottom_z=0.0,
        strata_steps=0.088,
    )
    add_blob(
        bm_main,
        (-0.86, -0.28, 0.56),
        (0.96, 0.84, 0.72),
        rot=(-0.12, 0.22, 1.05),
        subdivisions=2,
        flatten_bottom_z=0.0,
        strata_steps=0.075,
    )

    # 2. Integrated diagonal weathered limestone strata shelves & #4C633A moss cap (2 x 80 = 160 tris)
    add_blob(
        bm_strata,
        (0.32, -0.20, 1.22),
        (1.08, 0.88, 0.68),
        rot=(-0.14, 0.28, 0.62),
        subdivisions=2,
        flatten_bottom_z=0.0,
        strata_steps=0.082,
    )
    add_blob(
        bm_strata,
        (-0.48, 0.44, 0.92),
        (0.86, 0.76, 0.62),
        rot=(0.16, -0.18, 1.85),
        subdivisions=2,
        flatten_bottom_z=0.0,
        strata_steps=0.072,
    )

    # 3. Embedded dark flint & ochre mineral outcrop ledge on lower flank (80 tris)
    add_blob(
        bm_flint,
        (0.76, 0.28, 0.50),
        (0.88, 0.74, 0.60),
        rot=(0.16, -0.16, 1.65),
        subdivisions=2,
        flatten_bottom_z=0.0,
        strata_steps=0.070,
    )

    obj_main = finalize_mesh(
        bpy,
        "BoulderLimestone",
        bm_main,
        mat_limestone,
        uv_mode="box",
        uv_scale=0.30,
        crease_angle_deg=60.0,
        disp_amp=0.17,
        disp_freq=0.84,
        disp_seed=31,
        flatten_bottom_z=0.0,
    )
    add_surface_displacement(obj_main, amplitude=0.044, freq=2.4, seed=34)
    for v in obj_main.data.vertices:
        if v.co.z < 0.0:
            v.co.z = 0.0
    obj_main.data.update()

    obj_strata = finalize_mesh(
        bpy,
        "BoulderStrata",
        bm_strata,
        mat_strata,
        uv_mode="box",
        uv_scale=0.32,
        crease_angle_deg=60.0,
        disp_amp=0.13,
        disp_freq=0.95,
        disp_seed=32,
        flatten_bottom_z=0.0,
    )
    add_surface_displacement(obj_strata, amplitude=0.032, freq=2.8, seed=35)
    for v in obj_strata.data.vertices:
        if v.co.z < 0.0:
            v.co.z = 0.0
    obj_strata.data.update()

    finalize_mesh(
        bpy,
        "BoulderFlintOutcrop",
        bm_flint,
        mat_flint,
        uv_mode="box",
        uv_scale=0.38,
        crease_angle_deg=58.0,
        disp_amp=0.11,
        disp_freq=1.25,
        disp_seed=33,
        flatten_bottom_z=0.0,
    )


# ---------------------------------------------------------------------------
# 6. BERRY BUSH (pivot: bottom-center, targetHeight: 1.15, maxTri: 3600, maxMat: 5)
# ---------------------------------------------------------------------------
def build_berry_bush(bpy: Any) -> None:
    """Lush rosette of 15 broad curving veined tropical leaves over twigs & 7 glossy berry clusters."""
    mat_stem = make_bark_pbr(
        bpy,
        "BushWoodyStem",
        base_hex="#5C432D",
        dark_hex="#332316",
        style="jungle",
        roughness=0.88,
        bump=0.80,
        seed=401,
        size=128,
    )
    # Both lower and upper leaf tiers use crisp botanical veined frond PBR with exact leaf UVs!
    mat_dark = make_foliage_pbr(
        bpy,
        "BushFoliageDeep",
        base_hex="#266124",
        vein_hex="#5D9A40",
        style="frond",
        roughness=0.56,
        bump=0.74,
        seed=402,
        size=512,
    )
    mat_light = make_foliage_pbr(
        bpy,
        "BushFoliageSunlit",
        base_hex="#479036",
        vein_hex="#94C858",
        style="frond",
        roughness=0.50,
        bump=0.70,
        seed=403,
        size=256,
    )
    mat_red = make_foliage_pbr(
        bpy,
        "BushTintoberry",
        base_hex="#DC2B3D",
        vein_hex="#F7727E",
        style="bush",
        roughness=0.22,
        bump=0.18,
        seed=404,
        size=128,
    )
    mat_blue = make_foliage_pbr(
        bpy,
        "BushAzulMejoberry",
        base_hex="#4B50E0",
        vein_hex="#925CEB",
        style="bush",
        roughness=0.22,
        bump=0.18,
        seed=405,
        size=128,
    )

    bm_stem = bmesh.new()
    bm_dark = bmesh.new()
    bm_light = bmesh.new()
    bm_red = bmesh.new()
    bm_blue = bmesh.new()

    # 1. Central woody stem & 4 radiating twigs rooted cleanly at z=0 (~50 tris)
    add_curved_tube(
        bm_stem,
        [(0.0, 0.0, 0.0, 0.115), (0.01, 0.0, 0.36, 0.055)],
        segments=5,
        cap_end=False,
        flatten_bottom_z=0.0,
    )
    for i in range(4):
        ang = (i / 4.0) * math.tau + 0.38
        ca, sa = math.cos(ang), math.sin(ang)
        add_curved_tube(
            bm_stem,
            [
                (ca * 0.05, sa * 0.05, 0.06, 0.048),
                (ca * 0.34, sa * 0.34, 0.42 + (i % 2) * 0.06, 0.020),
            ],
            segments=4,
            cap_start=False,
        )

    # 2. Outer & lower rosette of 8 broad curving veined tropical leaves (deep emerald, 3 segments each)
    for i in range(8):
        ang = (i / 8.0) * math.tau + 0.14 * math.sin(i * 2.1)
        ca, sa = math.cos(ang), math.sin(ang)
        is_outer = i % 2 == 0
        origin = Vector((ca * 0.10, sa * 0.10, 0.22 if is_outer else 0.30))
        add_botanical_frond(
            bm_dark,
            origin=origin,
            az_rad=ang,
            length=0.84 if is_outer else 0.78,
            arch_lift=0.30 if is_outer else 0.38,
            droop_end=-0.08 if is_outer else 0.0,
            max_half_width=0.31 if is_outer else 0.28,
            roll_rad=math.radians(14.0 if i % 2 == 0 else -14.0),
            v_fold=0.22,
            thickness=0.024,
            serrate_notches=False,
            uv_v_scale=1.0,
            stations_count=3,
            pointed_tip=True,
        )

    # 3. Mid & upper sunlit rosette of 7 broad curving veined tropical leaves (3 segments each)
    for i in range(4):
        ang = (i / 4.0) * math.tau + 0.42
        ca, sa = math.cos(ang), math.sin(ang)
        add_botanical_frond(
            bm_light,
            origin=Vector((ca * 0.08, sa * 0.08, 0.40 + (i % 2) * 0.05)),
            az_rad=ang,
            length=0.72 + 0.05 * math.sin(i * 1.9),
            arch_lift=0.44 + 0.05 * math.cos(i * 2.3),
            droop_end=0.08,
            max_half_width=0.26,
            roll_rad=math.radians(-12.0 if i % 2 == 0 else 12.0),
            v_fold=0.24,
            thickness=0.020,
            serrate_notches=False,
            uv_v_scale=1.05,
            stations_count=3,
            pointed_tip=True,
        )
    for i in range(3):
        ang = (i / 3.0) * math.tau + 0.20
        ca, sa = math.cos(ang), math.sin(ang)
        add_botanical_frond(
            bm_light,
            origin=Vector((ca * 0.04, sa * 0.04, 0.48)),
            az_rad=ang,
            length=0.56,
            arch_lift=0.56,
            droop_end=0.30,
            max_half_width=0.22,
            roll_rad=math.radians(8.0 if i % 2 == 0 else -8.0),
            v_fold=0.26,
            thickness=0.018,
            serrate_notches=False,
            uv_v_scale=1.0,
            stations_count=3,
            pointed_tip=True,
        )

    # 4. Seven bright glossy twin-berry clusters (4 red Tintoberry + 3 blue-purple Azul/Mejoberry)
    #    Nestled visibly on leaf saddles across all 4 quadrants (14 plump berries x 20 tris = 280 tris)
    berry_pair = (
        (0.0, 0.0, 0.026),
        (0.062, -0.036, -0.016),
    )
    red_cluster_centers = [
        (0.50, -0.34, 0.54),
        (-0.54, 0.26, 0.52),
        (0.14, -0.58, 0.46),
        (0.32, 0.38, 0.72),
    ]
    for cx, cy, cz in red_cluster_centers:
        for ox, oy, oz in berry_pair:
            add_blob(bm_red, (cx + ox, cy + oy, cz + oz), (0.058, 0.056, 0.058), subdivisions=1)

    blue_cluster_centers = [
        (-0.38, -0.48, 0.52),
        (0.50, 0.34, 0.54),
        (-0.26, 0.38, 0.74),
    ]
    for cx, cy, cz in blue_cluster_centers:
        for ox, oy, oz in berry_pair:
            add_blob(bm_blue, (cx + ox, cy + oy, cz + oz), (0.056, 0.056, 0.058), subdivisions=1)

    finalize_mesh(
        bpy,
        "BushStems",
        bm_stem,
        mat_stem,
        uv_mode="box",
        uv_scale=2.5,
        crease_angle_deg=65.0,
        flatten_bottom_z=0.0,
    )
    finalize_mesh(
        bpy,
        "BushLeavesDark",
        bm_dark,
        mat_dark,
        uv_mode="preserve",
        crease_angle_deg=92.0,
        flatten_bottom_z=0.04,
    )
    finalize_mesh(
        bpy,
        "BushLeavesLight",
        bm_light,
        mat_light,
        uv_mode="preserve",
        crease_angle_deg=92.0,
    )
    finalize_mesh(
        bpy,
        "BushRedBerries",
        bm_red,
        mat_red,
        uv_mode="box",
        uv_scale=6.0,
        crease_angle_deg=85.0,
    )
    finalize_mesh(
        bpy,
        "BushBlueBerries",
        bm_blue,
        mat_blue,
        uv_mode="box",
        uv_scale=6.0,
        crease_angle_deg=85.0,
    )


# ---------------------------------------------------------------------------
# 7. STORAGE BOX (pivot: bottom-center, targetHeight: 0.85, maxTri: 3400, maxMat: 5)
# ---------------------------------------------------------------------------
def build_storage_box(bpy: Any) -> None:
    """Cedar plank storage chest with forged iron straps, hinges & brass clasp facing -Y."""
    mat_plank = make_bark_pbr(
        bpy,
        "BoxTimberPlank",
        base_hex="#926740",
        dark_hex="#55381E",
        style="cedar",
        roughness=0.78,
        bump=0.86,
        seed=801,
        size=512,
    )
    mat_frame = make_bark_pbr(
        bpy,
        "BoxTimberFrame",
        base_hex="#694527",
        dark_hex="#3A2312",
        style="cedar",
        roughness=0.82,
        bump=0.90,
        seed=802,
        size=256,
    )
    mat_iron = make_metal_pbr(
        bpy,
        "BoxForgedIron",
        base_hex="#3F4852",
        wear_hex="#8A96A2",
        metallic=0.78,
        roughness=0.40,
        style="forged",
        bump=0.72,
        seed=803,
        size=256,
    )
    mat_clasp = make_metal_pbr(
        bpy,
        "BoxBrassClasp",
        base_hex="#CFA442",
        wear_hex="#F0D88A",
        metallic=0.84,
        roughness=0.30,
        style="forged",
        bump=0.48,
        seed=804,
        size=256,
    )

    bm_plank = bmesh.new()
    bm_frame = bmesh.new()
    bm_iron = bmesh.new()
    bm_clasp = bmesh.new()

    for sx in (-0.48, 0.48):
        add_box(bm_frame, (0.16, 0.74, 0.09), (sx, 0.0, 0.045))

    add_box(bm_plank, (1.14, 0.68, 0.54), (0.0, 0.0, 0.36))
    for pz in (0.20, 0.36, 0.52):
        add_box(bm_plank, (1.17, 0.70, 0.125), (0.0, 0.0, pz))

    for sx in (-0.56, 0.56):
        for sy in (-0.33, 0.33):
            add_box(bm_frame, (0.11, 0.11, 0.56), (sx, sy, 0.37))
    add_box(bm_frame, (1.22, 0.74, 0.07), (0.0, 0.0, 0.12))
    add_box(bm_frame, (1.22, 0.74, 0.07), (0.0, 0.0, 0.62))

    add_box(bm_plank, (1.24, 0.78, 0.13), (0.0, 0.0, 0.72))
    add_box(bm_plank, (1.18, 0.64, 0.07), (0.0, 0.0, 0.815))
    for sx in (-0.59, 0.59):
        add_box(bm_frame, (0.08, 0.80, 0.16), (sx, 0.0, 0.73))

    for sx in (-0.36, 0.36):
        add_box(bm_iron, (0.075, 0.76, 0.54), (sx, 0.0, 0.37))
        add_box(bm_iron, (0.08, 0.81, 0.14), (sx, 0.0, 0.73))
        add_box(bm_iron, (0.08, 0.68, 0.08), (sx, 0.0, 0.82))
        add_cylinder_between(
            bm_iron, (sx - 0.055, 0.39, 0.65), (sx + 0.055, 0.39, 0.65), 0.032, 0.032, segments=8
        )

    for sx in (-1.0, 1.0):
        add_box(bm_iron, (0.04, 0.24, 0.05), (sx * 0.61, 0.0, 0.45))
        add_box(bm_iron, (0.07, 0.18, 0.04), (sx * 0.635, 0.0, 0.40))

    add_box(bm_iron, (0.20, 0.05, 0.22), (0.0, -0.375, 0.58))
    add_box(bm_clasp, (0.11, 0.06, 0.18), (0.0, -0.395, 0.61))
    add_torus_collar(bm_clasp, (0.0, -0.42, 0.53), 0.036, 0.012, axis="Y", major_seg=8, minor_seg=5)

    finalize_mesh(bpy, "StorageBoxPlanks", bm_plank, mat_plank, uv_mode="box", uv_scale=1.2, bevel_width=0.008, crease_angle_deg=42.0)
    finalize_mesh(bpy, "StorageBoxFrame", bm_frame, mat_frame, uv_mode="box", uv_scale=1.2, crease_angle_deg=42.0, flatten_bottom_z=0.0)
    finalize_mesh(bpy, "StorageBoxIron", bm_iron, mat_iron, uv_mode="box", uv_scale=2.2, crease_angle_deg=42.0)
    finalize_mesh(bpy, "StorageBoxClasp", bm_clasp, mat_clasp, uv_mode="box", uv_scale=2.8, crease_angle_deg=45.0)


# ---------------------------------------------------------------------------
# 8. WOOD SHELTER (pivot: bottom-center, targetHeight: 3.45, maxTri: 6500, maxMat: 5)
# ---------------------------------------------------------------------------
def build_wood_shelter(bpy: Any) -> None:
    """Hero notched-log Island timber cabin: cedar logs, stilt deck, gable roof, shutters & iron hinges."""
    mat_log = make_bark_pbr(
        bpy,
        "WoodCabinLogs",
        base_hex="#7D5636",
        dark_hex="#432B18",
        style="cedar",
        roughness=0.82,
        bump=0.95,
        seed=701,
        size=512,
    )
    mat_beam = make_bark_pbr(
        bpy,
        "WoodCabinBeams",
        base_hex="#593B22",
        dark_hex="#2D1B0F",
        style="cedar",
        roughness=0.86,
        bump=0.92,
        seed=702,
        size=256,
    )
    mat_plank = make_bark_pbr(
        bpy,
        "WoodCabinPlanks",
        base_hex="#9B6E43",
        dark_hex="#5A3C20",
        style="cedar",
        roughness=0.78,
        bump=0.86,
        seed=703,
        size=512,
    )
    mat_roof = make_bark_pbr(
        bpy,
        "WoodCabinRoof",
        base_hex="#66452B",
        dark_hex="#362112",
        style="cedar",
        roughness=0.84,
        bump=0.94,
        seed=704,
        size=256,
    )
    mat_iron = make_metal_pbr(
        bpy,
        "WoodCabinIron",
        base_hex="#3E4752",
        wear_hex="#8E9BA8",
        metallic=0.78,
        roughness=0.40,
        style="forged",
        bump=0.74,
        seed=705,
        size=256,
    )

    bm_log = bmesh.new()
    bm_beam = bmesh.new()
    bm_plank = bmesh.new()
    bm_roof = bmesh.new()
    bm_iron = bmesh.new()

    hw = 1.60
    hd = 1.62
    floor_z = 0.36
    wall_top = 2.36
    ridge_z = 3.45

    # 1. Elevated Timber Stilt Foundation, Joists & Extended Front Porch Deck
    for px in (-hw + 0.12, 0.0, hw - 0.12):
        for py in (-hd - 0.48, -hd + 0.12, 0.0, hd - 0.12):
            add_cylinder_between(bm_beam, (px, py, 0.0), (px, py, floor_z + 0.02), 0.135, 0.120, segments=8)
    add_box(bm_beam, (hw * 2.12, hd * 2.08 + 0.62, 0.15), (0.0, -0.27, floor_z - 0.06))
    for k in range(11):
        py = -hd - 0.48 + k * ((hd * 2.0 + 0.44) / 10.0)
        add_box(bm_plank, (hw * 2.04, 0.28, 0.055), (0.0, py, floor_z + 0.028))
    add_box(bm_beam, (1.32, 0.32, 0.16), (0.0, -hd - 0.70, 0.08))
    add_box(bm_plank, (1.38, 0.34, 0.055), (0.0, -hd - 0.70, 0.18))

    # Rustic round-log porch corner posts & side/front handrails flanking entrance
    for sx in (-1.0, 1.0):
        rx = sx * (hw - 0.12)
        add_cylinder_between(bm_beam, (rx, -hd - 0.48, floor_z), (rx, -hd - 0.48, floor_z + 0.92), 0.078, 0.072, segments=7)
        add_cylinder_between(bm_beam, (rx, -hd - 0.48, floor_z + 0.82), (rx, -hd + 0.08, floor_z + 0.82), 0.060, 0.060, segments=7)
        add_cylinder_between(bm_beam, (rx, -hd - 0.48, floor_z + 0.46), (rx, -hd + 0.08, floor_z + 0.46), 0.044, 0.044, segments=6)
        add_cylinder_between(bm_beam, (rx, -hd - 0.48, floor_z + 0.82), (sx * 0.66, -hd - 0.48, floor_z + 0.82), 0.060, 0.060, segments=7)
        add_cylinder_between(bm_beam, (sx * 0.66, -hd - 0.48, floor_z), (sx * 0.66, -hd - 0.48, floor_z + 0.88), 0.070, 0.065, segments=7)

    # 2. Smooth Rounded Cedar Logs with True Staggered Interlocking Corner Saddle Notches (8 courses)
    num_courses = 8
    course_h = (wall_top - floor_z) / num_courses
    r_log = course_h * 0.56
    for c in range(num_courses):
        lz_x = floor_z + course_h * (c + 0.5)
        lz_y = floor_z + course_h * (c + 0.85)
        if lz_y > wall_top - r_log * 0.4:
            lz_y = wall_top - r_log * 0.4

        add_cylinder_between(bm_log, (-hw - 0.24, hd - 0.10, lz_x), (hw + 0.24, hd - 0.10, lz_x), r_log, r_log, segments=8)

        if 2 <= c <= 4:
            add_cylinder_between(bm_log, (-hw + 0.10, -hd - 0.20, lz_y), (-hw + 0.10, -0.46, lz_y), r_log, r_log, segments=8)
            add_cylinder_between(bm_log, (-hw + 0.10, 0.46, lz_y), (-hw + 0.10, hd + 0.22, lz_y), r_log, r_log, segments=8)
        else:
            add_cylinder_between(bm_log, (-hw + 0.10, -hd - 0.20, lz_y), (-hw + 0.10, hd + 0.22, lz_y), r_log, r_log, segments=8)

        if 2 <= c <= 4:
            add_cylinder_between(bm_log, (hw - 0.10, -hd - 0.20, lz_y), (hw - 0.10, -0.52, lz_y), r_log, r_log, segments=8)
            add_cylinder_between(bm_log, (hw - 0.10, 0.52, lz_y), (hw - 0.10, hd + 0.22, lz_y), r_log, r_log, segments=8)
        else:
            add_cylinder_between(bm_log, (hw - 0.10, -hd - 0.20, lz_y), (hw - 0.10, hd + 0.22, lz_y), r_log, r_log, segments=8)

        if c < num_courses - 1:
            add_cylinder_between(bm_log, (-hw - 0.24, -hd + 0.10, lz_x), (-0.56, -hd + 0.10, lz_x), r_log, r_log, segments=8)
            add_cylinder_between(bm_log, (0.56, -hd + 0.10, lz_x), (hw + 0.24, -hd + 0.10, lz_x), r_log, r_log, segments=8)
        else:
            add_cylinder_between(bm_log, (-hw - 0.24, -hd + 0.10, lz_x), (hw + 0.24, -hd + 0.10, lz_x), r_log, r_log, segments=8)

    # 3. Framed Doorway, Iron Corner Braces, Hinged Plank Door & Shuttered Side Windows
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            add_box(bm_iron, (0.22, 0.22, 0.09), (sx * (hw - 0.10), sy * (hd - 0.10), wall_top - 0.14))
        add_box(bm_beam, (0.13, 0.26, 1.80), (sx * 0.58, -hd + 0.10, floor_z + 0.90))
    add_box(bm_beam, (1.32, 0.28, 0.13), (0.0, -hd + 0.10, floor_z + 1.80))

    # Multi-plank hinged wooden door swung half-open with forged iron strap hinges & latch
    door_rot_z = -1.05
    door_w = 0.96
    hinge_x, hinge_y = -0.52, -hd + 0.03
    cd, sd = math.cos(door_rot_z), math.sin(door_rot_z)
    for p_idx in range(4):
        frac = (p_idx + 0.5) / 4.0
        px = hinge_x + cd * (door_w * frac)
        py = hinge_y + sd * (door_w * frac)
        add_box(bm_plank, (door_w * 0.235, 0.075, 1.66), (px, py, floor_z + 0.87), (0.0, 0.0, door_rot_z))
    door_cx = hinge_x + cd * (door_w * 0.5)
    door_cy = hinge_y + sd * (door_w * 0.5)
    for hz in (floor_z + 0.42, floor_z + 1.32):
        add_box(bm_beam, (door_w * 0.92, 0.10, 0.11), (door_cx, door_cy, hz), (0.0, 0.0, door_rot_z))
        hx = hinge_x + cd * (door_w * 0.40)
        hy = hinge_y + sd * (door_w * 0.40)
        add_box(bm_iron, (door_w * 0.78, 0.125, 0.065), (hx, hy, hz), (0.0, 0.0, door_rot_z))
        add_cylinder_between(bm_iron, (hinge_x, hinge_y, hz - 0.05), (hinge_x, hinge_y, hz + 0.05), 0.032, 0.032, segments=6)
    handle_x = hinge_x + cd * (door_w * 0.86)
    handle_y = hinge_y + sd * (door_w * 0.86)
    add_box(bm_iron, (0.08, 0.14, 0.16), (handle_x, handle_y, floor_z + 0.88), (0.0, 0.0, door_rot_z))

    # Right (+X) and Left (-X) Framed Windows with Open Hinged Timber Shutters & Forged Iron Hinges
    win_bot = floor_z + course_h * 2.25
    win_top = floor_z + course_h * 5.25
    win_cz = (win_bot + win_top) * 0.5
    win_h = win_top - win_bot
    for side_x, half_span in ((1.0, 0.52), (-1.0, 0.46)):
        wx = side_x * (hw - 0.10)
        add_box(bm_beam, (0.28, half_span * 2.0 + 0.18, 0.11), (wx, 0.0, win_bot))
        add_box(bm_beam, (0.28, half_span * 2.0 + 0.18, 0.11), (wx, 0.0, win_top))
        add_box(bm_beam, (0.26, 0.11, win_h + 0.10), (wx, -half_span, win_cz))
        add_box(bm_beam, (0.26, 0.11, win_h + 0.10), (wx, half_span, win_cz))
        shutter_w = half_span * 0.92
        for sy_s in (-1.0, 1.0):
            sh_y = sy_s * (half_span + shutter_w * 0.52)
            sh_x = side_x * (hw + 0.06)
            add_box(bm_plank, (0.06, shutter_w, win_h - 0.08), (sh_x, sh_y, win_cz), (0.0, 0.0, side_x * sy_s * 0.18))
            for h_off in (-win_h * 0.28, win_h * 0.28):
                add_box(bm_iron, (0.085, shutter_w * 0.86, 0.055), (sh_x, sh_y, win_cz + h_off), (0.0, 0.0, side_x * sy_s * 0.18))

    # 4. Clean Triangular Gable Plank Walls
    for gy in (-hd + 0.10, hd - 0.10):
        add_gable_prism(bm_plank, hw * 1.98, 0.15, ridge_z - wall_top - 0.02, (0.0, gy, wall_top))

    # 5. Overhanging Plank Gable Roof with Exposed Heavy Ridge Beam, Rafters & Iron Hardware
    slope_angle = math.atan2(ridge_z - wall_top, hw + 0.36)
    slope_len = math.hypot(ridge_z - wall_top, hw + 0.50)
    roof_depth = hd * 2.0 + 1.12
    roof_cy = -0.18
    for sx in (-1.0, 1.0):
        cx = sx * (hw * 0.54 + 0.11)
        cz = (wall_top + ridge_z) * 0.5 - 0.04
        add_box(bm_roof, (slope_len, roof_depth, 0.15), (cx, roof_cy, cz), (0.0, sx * slope_angle, 0.0))
        for step_i, (x_frac, cz_c) in enumerate(
            ((0.92, wall_top + 0.12), (0.64, wall_top + 0.44), (0.36, wall_top + 0.76), (0.12, wall_top + 1.02))
        ):
            bm_target = bm_roof if step_i % 2 == 0 else bm_beam
            add_box(
                bm_target,
                (0.42 if step_i % 2 == 0 else 0.22, roof_depth + 0.06, 0.075),
                (sx * (hw * x_frac + 0.15), roof_cy, cz_c),
                (0.0, sx * (slope_angle + 0.03), 0.0),
            )
        for ry in (-hd - 0.54, 0.0, hd + 0.26):
            add_cylinder_between(
                bm_beam,
                (0.0, ry, ridge_z - 0.06),
                (sx * (hw + 0.42), ry, wall_top - 0.16),
                0.082,
                0.075,
                segments=7,
            )

    add_cylinder_between(
        bm_beam, (0.0, -hd - 0.76, ridge_z - 0.02), (0.0, hd + 0.44, ridge_z - 0.02), 0.11, 0.11, segments=8
    )
    add_box(bm_iron, (0.34, roof_depth + 0.08, 0.09), (0.0, roof_cy, ridge_z + 0.065))

    finalize_mesh(
        bpy,
        "WoodShelterLogs",
        bm_log,
        mat_log,
        uv_mode="box",
        uv_scale=0.62,
        crease_angle_deg=54.0,
        disp_amp=0.008,
        disp_freq=3.2,
        disp_seed=71,
    )
    finalize_mesh(
        bpy,
        "WoodShelterBeams",
        bm_beam,
        mat_beam,
        uv_mode="box",
        uv_scale=0.72,
        crease_angle_deg=44.0,
        flatten_bottom_z=0.0,
    )
    finalize_mesh(
        bpy,
        "WoodShelterPlanks",
        bm_plank,
        mat_plank,
        uv_mode="box",
        uv_scale=0.78,
        crease_angle_deg=40.0,
    )
    finalize_mesh(
        bpy,
        "WoodShelterRoof",
        bm_roof,
        mat_roof,
        uv_mode="box",
        uv_scale=0.68,
        crease_angle_deg=42.0,
    )
    finalize_mesh(
        bpy,
        "WoodShelterIron",
        bm_iron,
        mat_iron,
        uv_mode="box",
        uv_scale=2.2,
        crease_angle_deg=42.0,
    )


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "campfire")
    if variant == "campfire":
        build_campfire(bpy)
    elif variant == "thatch-hut":
        build_thatch_hut(bpy)
    elif variant == "wood-shelter":
        build_wood_shelter(bpy)
    elif variant == "palm-tree":
        build_palm_tree(bpy)
    elif variant == "jungle-tree":
        build_jungle_tree(bpy)
    elif variant == "island-boulder":
        build_island_boulder(bpy)
    elif variant == "berry-bush":
        build_berry_bush(bpy)
    elif variant == "storage-box":
        build_storage_box(bpy)
    else:
        raise ValueError(f"Unknown structures variant: {variant!r}")
