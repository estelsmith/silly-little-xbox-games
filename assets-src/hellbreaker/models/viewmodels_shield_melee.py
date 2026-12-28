"""Sculpted & PBR-textured Blender generators for Hellbreaker Shield Saw, Melee & Atlan Gauntlet Viewmodels.

Variants (via params["variant"]):
  - "vm-shield-saw"     : Curved domed olive-iron Shield Saw w/ bronze bezel, embossed SlayerMark,
                          12 curved steel blades on rotatable SawTeethRing, and curved forearm brace
  - "vm-melee-flail"    : Ornate bronze-and-iron morningstar flail w/ interlocking chain & leather haft
  - "vm-melee-gauntlet" : Sculpted gothic Praetor power-fist w/ curved lames, knuckle spikes & ember slits
  - "vm-atlan-gauntlet" : Colossal Atlan Mech hydraulic war-fist w/ chrome pistons, cyan reactor vents,
                          amber warning runes, articulated spiked knuckles & rocket-punch thrusters

Coordinate convention (Blender Z-up, -Y forward -> glTF Y-up, +Z forward):
  - pivot="preserve": primary grip/hub centered at (0, 0, 0), front/aiming along -Y.
  - On vm-shield-saw, SawTeethRing lies in the X-Z plane centered at (0, 0, 0) around Y so
    rotating SawTeethRing.rotation.z in Babylon.js spins all 12 blades cleanly around the dome normal.
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Any

import bmesh
from mathutils import Euler, Matrix, Vector

_MODELS_DIR = str(Path(__file__).resolve().parent)
if _MODELS_DIR not in sys.path:
    sys.path.insert(0, _MODELS_DIR)

import pbr_textures as pbr


# ---------------------------------------------------------------------------
# Sculpting & Hard-Surface BMesh Helpers
# ---------------------------------------------------------------------------
def finalize_sculpt(
    bpy: Any,
    name: str,
    bm: bmesh.types.BMesh,
    materials: Any,
    *,
    uv_scale: float = 3.2,
    pivot_local: tuple[float, float, float] = (0.0, 0.0, 0.0),
    sharp_angle_deg: float = 42.0,
    smooth: bool = True,
) -> Any:
    obj = pbr.new_sculpted_object(
        bpy,
        name,
        bm,
        materials,
        smooth=smooth,
        uv_scale=uv_scale,
        pivot_local=pivot_local,
    )
    if smooth and sharp_angle_deg > 0.0:
        mod = obj.modifiers.new(name="EdgeSplit", type="EDGE_SPLIT")
        mod.use_edge_angle = True
        mod.split_angle = math.radians(sharp_angle_deg)
    return obj


def merge_tmp(bm: bmesh.types.BMesh, tmp: bmesh.types.BMesh, mat_index: int = 0) -> None:
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    tmp.verts.index_update()
    vert_map = {v.index: bm.verts.new(v.co) for v in tmp.verts}
    for f in tmp.faces:
        try:
            nf = bm.faces.new([vert_map[v.index] for v in f.verts])
            nf.material_index = mat_index
        except ValueError:
            pass
    tmp.free()


def add_box(
    bm: bmesh.types.BMesh,
    size: tuple[float, float, float],
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
    bevel_segments: int = 1,
    mat_index: int = 0,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)), verts=tmp.verts
    )
    if bevel > 0.0:
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=bevel,
            segments=bevel_segments,
            affect="EDGES",
            clamp_overlap=True,
        )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_tapered_plate(
    bm: bmesh.types.BMesh,
    bottom_wh: tuple[float, float],
    top_wh: tuple[float, float],
    length: float,
    *,
    arch_z: float = 0.0,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
    mat_index: int = 0,
) -> None:
    """Create a tapered trapezoidal/arched armor plate extending along Y (-length/2..+length/2)."""
    tmp = bmesh.new()
    hy = length * 0.5
    bw, bh = bottom_wh[0] * 0.5, bottom_wh[1] * 0.5
    tw, th = top_wh[0] * 0.5, top_wh[1] * 0.5

    # 6-point arched cross section on both ends (back +Y uses bottom_wh, front -Y uses top_wh)
    def make_ring(y: float, hw: float, hh: float) -> list[Any]:
        return [
            tmp.verts.new((-hw, y, -hh)),
            tmp.verts.new((hw, y, -hh)),
            tmp.verts.new((hw * 0.92, y, hh * 0.65)),
            tmp.verts.new((0.0, y, hh + arch_z)),
            tmp.verts.new((-hw * 0.92, y, hh * 0.65)),
        ]

    r_back = make_ring(hy, bw, bh)
    r_front = make_ring(-hy, tw, th)
    tmp.faces.new(r_back)
    tmp.faces.new(list(reversed(r_front)))
    n = len(r_back)
    for i in range(n):
        j = (i + 1) % n
        tmp.faces.new([r_front[i], r_front[j], r_back[j], r_back[i]])

    if bevel > 0.0:
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=bevel,
            segments=1,
            affect="EDGES",
            clamp_overlap=True,
        )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_curved_lame(
    bm: bmesh.types.BMesh,
    radius_inner: float,
    radius_outer: float,
    y_back: float,
    y_front: float,
    arc_start_deg: float,
    arc_end_deg: float,
    *,
    arc_segs: int = 8,
    flare_front: float = 0.0,
    z_offset: float = 0.0,
    mat_index: int = 0,
) -> None:
    """Create a curved cylindrical-shell gothic armor lame wrapping around the forearm (Y axis)."""
    tmp = bmesh.new()
    bi, bo, fi, fo = [], [], [], []
    for i in range(arc_segs + 1):
        t = i / arc_segs
        a = math.radians(arc_start_deg + (arc_end_deg - arc_start_deg) * t)
        ca = math.cos(a)
        sa = math.sin(a)
        # Subtle dorsal ridge peaking near top (a = 90 deg)
        ridge = max(0.0, sa) ** 3 * 0.008
        r_fi = radius_inner + flare_front
        r_fo = radius_outer + flare_front + ridge
        bi.append(tmp.verts.new((radius_inner * ca, y_back, radius_inner * sa + z_offset)))
        bo.append(tmp.verts.new(((radius_outer + ridge) * ca, y_back, (radius_outer + ridge) * sa + z_offset)))
        fi.append(tmp.verts.new((r_fi * ca, y_front, r_fi * sa + z_offset)))
        fo.append(tmp.verts.new((r_fo * ca, y_front, r_fo * sa + z_offset)))

    for i in range(arc_segs):
        tmp.faces.new([bo[i], bo[i + 1], fo[i + 1], fo[i]])
        tmp.faces.new([fi[i], fi[i + 1], bi[i + 1], bi[i]])
        tmp.faces.new([bi[i], bi[i + 1], bo[i + 1], bo[i]])
        tmp.faces.new([fo[i], fo[i + 1], fi[i + 1], fi[i]])
    # End caps at arc start & end
    tmp.faces.new([bi[0], bo[0], fo[0], fi[0]])
    tmp.faces.new([bo[-1], bi[-1], fi[-1], fo[-1]])
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_cone(
    bm: bmesh.types.BMesh,
    r1: float,
    r2: float,
    depth: float,
    segments: int = 12,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    mat_index: int = 0,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cone(
        tmp,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=r1,
        radius2=r2,
        depth=depth,
    )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_cylinder_between(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float | None = None,
    segments: int = 10,
    mat_index: int = 0,
) -> None:
    v0 = Vector(p0)
    v1 = Vector(p1)
    delta = v1 - v0
    length = delta.length
    if length < 1e-5:
        return
    mid = (v0 + v1) * 0.5
    quat = delta.normalized().to_track_quat("Z", "Y")
    tmp = bmesh.new()
    bmesh.ops.create_cone(
        tmp,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=r0,
        radius2=r0 if r1 is None else r1,
        depth=length,
    )
    xform = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_curved_spike(
    bm: bmesh.types.BMesh,
    base: tuple[float, float, float],
    direction: tuple[float, float, float],
    length: float,
    base_radius: float,
    *,
    curve_dir: tuple[float, float, float] = (0.0, 0.0, 0.0),
    curve_amount: float = 0.0,
    segments: int = 6,
    mat_index: int = 0,
) -> None:
    """Build a 2-segment tapered gothic spike with optional predatory curve."""
    b = Vector(base)
    d = Vector(direction).normalized()
    cd = Vector(curve_dir)
    if cd.length > 1e-5:
        cd = cd.normalized()
    mid = b + d * (length * 0.52) + cd * (curve_amount * 0.35)
    tip = b + d * length + cd * curve_amount
    add_cylinder_between(bm, tuple(b), tuple(mid), base_radius, base_radius * 0.50, segments, mat_index)
    add_cylinder_between(bm, tuple(mid), tuple(tip), base_radius * 0.50, 0.002, segments, mat_index)


def add_hollow_nozzle(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r_outer0: float,
    r_outer1: float,
    r_inner: float,
    *,
    segments: int = 12,
    mat_outer: int = 0,
    mat_core: int = 1,
) -> None:
    """Hollow thruster nozzle cone with recessed glowing core plate inside."""
    v0 = Vector(p0)
    v1 = Vector(p1)
    delta = v1 - v0
    length = delta.length
    if length < 1e-5:
        return
    quat = delta.normalized().to_track_quat("Z", "Y")
    xform = Matrix.Translation(v0) @ quat.to_matrix().to_4x4()

    tmp = bmesh.new()
    o0, o1, i1, i0 = [], [], [], []
    for k in range(segments):
        a = (2.0 * math.pi * k) / segments
        ca, sa = math.cos(a), math.sin(a)
        o0.append(tmp.verts.new((r_outer0 * ca, r_outer0 * sa, 0.0)))
        o1.append(tmp.verts.new((r_outer1 * ca, r_outer1 * sa, length)))
        i1.append(tmp.verts.new((r_inner * ca, r_inner * sa, length)))
        i0.append(tmp.verts.new((r_inner * 0.72 * ca, r_inner * 0.72 * sa, length * 0.30)))
    for k in range(segments):
        n = (k + 1) % segments
        f_out = tmp.faces.new([o0[k], o0[n], o1[n], o1[k]])
        f_out.material_index = mat_outer
        f_lip = tmp.faces.new([o1[k], o1[n], i1[n], i1[k]])
        f_lip.material_index = mat_outer
        f_in = tmp.faces.new([i1[k], i1[n], i0[n], i0[k]])
        f_in.material_index = mat_outer
    f_back = tmp.faces.new(list(reversed(o0)))
    f_back.material_index = mat_outer
    f_core = tmp.faces.new(i0)
    f_core.material_index = mat_core

    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    # Preserve per-face material indices during merge
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    tmp.verts.index_update()
    vmap = {v.index: bm.verts.new(v.co) for v in tmp.verts}
    for f in tmp.faces:
        try:
            nf = bm.faces.new([vmap[v.index] for v in f.verts])
            nf.material_index = f.material_index
        except ValueError:
            pass
    tmp.free()


def add_chamfered_ring_xz(
    bm: bmesh.types.BMesh,
    profile_ry: list[tuple[float, float]],
    segments: int = 24,
    mat_index: int = 0,
) -> None:
    """Revolve a closed 2D (radius, y) profile around the Y axis in the X-Z plane."""
    tmp = bmesh.new()
    rings: list[list[Any]] = []
    for r, y in profile_ry:
        ring = []
        for i in range(segments):
            a = (2.0 * math.pi * i) / segments
            ring.append(tmp.verts.new((r * math.cos(a), y, r * math.sin(a))))
        rings.append(ring)
    m = len(profile_ry)
    for pi in range(m):
        pj = (pi + 1) % m
        r0, r1 = rings[pi], rings[pj]
        for i in range(segments):
            j = (i + 1) % segments
            tmp.faces.new([r0[i], r0[j], r1[j], r1[i]])
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_beveled_blade_xz(
    bm: bmesh.types.BMesh,
    outer_pts_xz: list[tuple[float, float]],
    inner_pts_xz: list[tuple[float, float]],
    y_front: float,
    y_back: float,
    edge_y_mid: float,
    mat_index: int = 0,
) -> None:
    """Create a knife-edged beveled blade in the X-Z plane (thick at inner_pts, razor-thin at outer_pts)."""
    tmp = bmesh.new()
    n = len(outer_pts_xz)
    f_in = [tmp.verts.new((x, y_front, z)) for x, z in inner_pts_xz]
    b_in = [tmp.verts.new((x, y_back, z)) for x, z in inner_pts_xz]
    edge = [tmp.verts.new((x, edge_y_mid, z)) for x, z in outer_pts_xz]
    for i in range(n - 1):
        tmp.faces.new([f_in[i], f_in[i + 1], edge[i + 1], edge[i]])
        tmp.faces.new([b_in[i + 1], b_in[i], edge[i], edge[i + 1]])
        tmp.faces.new([b_in[i], b_in[i + 1], f_in[i + 1], f_in[i]])
    # End caps
    tmp.faces.new([f_in[0], edge[0], b_in[0]])
    tmp.faces.new([b_in[-1], edge[-1], f_in[-1]])
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_extruded_polygon_xz(
    bm: bmesh.types.BMesh,
    pts_xz: list[tuple[float, float]],
    y_front: float,
    y_back: float,
    mat_index: int = 0,
) -> None:
    tmp = bmesh.new()
    front = [tmp.verts.new((x, y_front, z)) for x, z in pts_xz]
    back = [tmp.verts.new((x, y_back, z)) for x, z in pts_xz]
    tmp.faces.new(front)
    tmp.faces.new(list(reversed(back)))
    n = len(pts_xz)
    for i in range(n):
        j = (i + 1) % n
        tmp.faces.new([front[i], back[i], back[j], front[j]])
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_torus_link(
    bm: bmesh.types.BMesh,
    center: tuple[float, float, float],
    rot: tuple[float, float, float],
    rx: float,
    rz: float,
    tube_r: float,
    seg_ring: int = 12,
    seg_tube: int = 6,
    mat_index: int = 0,
) -> None:
    tmp = bmesh.new()
    rings: list[list[Any]] = []
    for i in range(seg_ring):
        t = (2.0 * math.pi * i) / seg_ring
        ct = math.cos(t)
        st = math.sin(t)
        cx = rx * ct
        cz = rz * st
        tx = -rx * st
        tz = rz * ct
        tlen = math.hypot(tx, tz) or 1.0
        nx = tz / tlen
        nz = -tx / tlen
        ring = []
        for k in range(seg_tube):
            u = (2.0 * math.pi * k) / seg_tube
            cu = math.cos(u)
            su = math.sin(u)
            ring.append(tmp.verts.new((cx + nx * tube_r * cu, tube_r * su, cz + nz * tube_r * cu)))
        rings.append(ring)
    for i in range(seg_ring):
        j = (i + 1) % seg_ring
        for k in range(seg_tube):
            l = (k + 1) % seg_tube
            tmp.faces.new([rings[i][k], rings[j][k], rings[j][l], rings[i][l]])
    xform = Matrix.Translation(Vector(center)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp, mat_index=mat_index)


# ---------------------------------------------------------------------------
# 1. vm-shield-saw (Max 4600 tris, 6 materials, 448 KB)
# ---------------------------------------------------------------------------
def _shield_dome_y(r: float) -> float:
    """Smooth convex spherical-dome surface height Y(r) along -Y (front) for r in [0, 0.355]."""
    t = min(1.0, max(0.0, r / 0.355))
    return -0.158 + 0.136 * (t * t)


def build_vm_shield_saw(bpy: Any) -> None:
    mat_olive = pbr.make_pbr_material(
        bpy, "ShieldOliveArmor", "weathered_olive_armor", tint_hex="#4A5739", tex_size=96, seed=11, normal_strength=0.28
    )
    mat_bronze = pbr.make_pbr_material(
        bpy, "ShieldBronzeFiligree", "aged_bronze_filigree", tint_hex="#9A6F3D", tex_size=64, seed=12, normal_strength=0.30
    )
    mat_crimson = pbr.make_pbr_material(
        bpy,
        "SlayerMarkCrimson",
        "glowing_plasma_acid",
        tint_hex="#B5221A",
        emission_hex="#DC2C1E",
        emission_strength=1.55,
        tex_size=64,
        seed=13,
        normal_strength=0.20,
    )
    mat_saw_iron = pbr.make_pbr_material(
        bpy, "SawDarkIron", "hammered_dark_iron", tint_hex="#2F363E", tex_size=64, seed=14, metallic=0.86, normal_strength=0.26
    )
    # Share rough/normal with mat_saw_iron by keeping same preset/seed/tex_size & roughness_scale!
    mat_saw_steel = pbr.make_pbr_material(
        bpy,
        "SawHonedSteel",
        "hammered_dark_iron",
        tint_hex="#BEC8D0",
        tex_size=64,
        seed=14,
        metallic=0.95,
        normal_strength=0.22,
    )
    mat_leather = pbr.make_pbr_material(
        bpy, "HarnessOiledLeather", "oiled_walnut_leather", tint_hex="#3E271A", tex_size=64, seed=15, normal_strength=0.35
    )

    # 1) ShieldDome: sculpted convex domed gothic war-shield w/ recessed armor plate segments
    bm_dome = bmesh.new()
    segs = 24
    front_radii = [0.355, 0.312, 0.250, 0.180, 0.112, 0.052]
    front_rings: list[list[Any]] = []
    for r in front_radii:
        y = _shield_dome_y(r)
        ring = []
        for i in range(segs):
            a = (2.0 * math.pi * i) / segs
            ring.append(bm_dome.verts.new((r * math.cos(a), y, r * math.sin(a))))
        front_rings.append(ring)
    apex_front = bm_dome.verts.new((0.0, _shield_dome_y(0.0) - 0.004, 0.0))

    back_profile = [
        (0.355, 0.012),
        (0.285, -0.022),
        (0.185, -0.056),
        (0.080, -0.078),
    ]
    back_rings: list[list[Any]] = []
    for r, y in back_profile:
        ring = []
        for i in range(segs):
            a = (2.0 * math.pi * i) / segs
            ring.append(bm_dome.verts.new((r * math.cos(a), y, r * math.sin(a))))
        back_rings.append(ring)
    apex_back = bm_dome.verts.new((0.0, -0.084, 0.0))

    for ri in range(len(front_rings) - 1):
        r0, r1 = front_rings[ri], front_rings[ri + 1]
        for i in range(segs):
            j = (i + 1) % segs
            f = bm_dome.faces.new([r0[i], r0[j], r1[j], r1[i]])
            f.material_index = 0
    for i in range(segs):
        j = (i + 1) % segs
        f = bm_dome.faces.new([front_rings[-1][i], front_rings[-1][j], apex_front])
        f.material_index = 0
    for i in range(segs):
        j = (i + 1) % segs
        f = bm_dome.faces.new([front_rings[0][i], back_rings[0][i], back_rings[0][j], front_rings[0][j]])
        f.material_index = 1
    for ri in range(len(back_rings) - 1):
        r0, r1 = back_rings[ri], back_rings[ri + 1]
        for i in range(segs):
            j = (i + 1) % segs
            f = bm_dome.faces.new([r0[j], r0[i], r1[i], r1[j]])
            f.material_index = 1
    for i in range(segs):
        j = (i + 1) % segs
        f = bm_dome.faces.new([back_rings[-1][j], back_rings[-1][i], apex_back])
        f.material_index = 1

    # 8 sculpted curved armored plate ribs radiating from central boss ring to rim
    add_chamfered_ring_xz(
        bm_dome,
        [(0.145, -0.132), (0.172, -0.132), (0.178, -0.122), (0.172, -0.110), (0.145, -0.110), (0.138, -0.122)],
        segments=24,
        mat_index=1,
    )
    for k in range(8):
        ang = (2.0 * math.pi * k) / 8.0 + math.radians(22.5)
        ca, sa = math.cos(ang), math.sin(ang)
        p0 = (ca * 0.168, _shield_dome_y(0.168) - 0.006, sa * 0.168)
        p1 = (ca * 0.322, _shield_dome_y(0.322) - 0.008, sa * 0.322)
        add_cylinder_between(bm_dome, p0, p1, 0.014, 0.018, segments=6, mat_index=1)
    finalize_sculpt(bpy, "ShieldDome", bm_dome, [mat_olive, mat_saw_iron], uv_scale=2.8)

    # 2) BronzeBevelRing: stepped chamfered aged-bronze rim collar + 16 hex rivets + 6 gothic lugs
    bm_bronze = bmesh.new()
    # Outer stepped chamfered bronze rim conforming to dome edge
    add_chamfered_ring_xz(
        bm_bronze,
        [
            (0.312, -0.048),
            (0.332, -0.062),
            (0.368, -0.056),
            (0.388, -0.032),
            (0.388, 0.016),
            (0.368, 0.024),
            (0.332, 0.018),
            (0.312, -0.018),
        ],
        segments=24,
        mat_index=0,
    )
    # Inner bronze filigree accent ring framing the Slayer's Mark
    add_chamfered_ring_xz(
        bm_bronze,
        [(0.174, -0.129), (0.186, -0.132), (0.194, -0.120), (0.186, -0.108), (0.174, -0.112)],
        segments=24,
        mat_index=0,
    )
    # 16 sculpted hexagonal rivets seated on the bronze bezel face
    for i in range(16):
        a = (2.0 * math.pi * i) / 16.0
        rx, rz = 0.348 * math.cos(a), 0.348 * math.sin(a)
        add_cone(
            bm_bronze,
            0.014,
            0.008,
            0.016,
            segments=6,
            loc=(rx, -0.064, rz),
            rot=(math.pi * 0.5, 0.0, 0.0),
            mat_index=0,
        )
    # 6 sculpted beveled gothic clamp brackets straddling the rim (as seen in ref-02 & ref-06)
    for i in range(6):
        a = (2.0 * math.pi * i) / 6.0 + math.radians(15.0)
        ca, sa = math.cos(a), math.sin(a)
        add_box(
            bm_bronze,
            (0.052, 0.082, 0.056),
            loc=(ca * 0.368, -0.020, sa * 0.368),
            rot=(0.0, -(a - math.pi * 0.5), 0.0),
            bevel=0.007,
            mat_index=0,
        )
        add_box(
            bm_bronze,
            (0.028, 0.032, 0.068),
            loc=(ca * 0.352, -0.058, sa * 0.352),
            rot=(0.0, -(a - math.pi * 0.5), 0.0),
            bevel=0.004,
            mat_index=1,
        )
    finalize_sculpt(bpy, "BronzeBevelRing", bm_bronze, [mat_bronze, mat_saw_iron], uv_scale=3.6)

    # 3) SlayerMark: raised sculpted crimson Slayer's Mark hugging dome curvature + rim heraldry pips
    bm_mark = bmesh.new()

    def mark_bar(p0_xz: tuple[float, float], p1_xz: tuple[float, float], r0: float, r1: float) -> None:
        x0, z0 = p0_xz
        x1, z1 = p1_xz
        y0 = _shield_dome_y(math.hypot(x0, z0)) - 0.012
        y1 = _shield_dome_y(math.hypot(x1, z1)) - 0.012
        add_cylinder_between(bm_mark, (x0, y0, z0), (x1, y1, z1), r0, r1, segments=6, mat_index=0)

    # Central sword blade spine (segmented to follow dome curve smoothly!)
    mark_bar((0.0, 0.125), (0.0, 0.045), 0.016, 0.017)
    mark_bar((0.0, 0.045), (0.0, -0.055), 0.017, 0.015)
    mark_bar((0.0, -0.055), (0.0, -0.145), 0.015, 0.003)
    # Upper horned crossbar
    mark_bar((-0.095, 0.058), (0.0, 0.050), 0.012, 0.014)
    mark_bar((0.0, 0.050), (0.095, 0.058), 0.014, 0.012)
    # Left & right jagged rune wings sweeping downward
    mark_bar((-0.092, 0.056), (-0.052, -0.042), 0.012, 0.010)
    mark_bar((0.092, 0.056), (0.052, -0.042), 0.012, 0.010)
    mark_bar((-0.052, -0.042), (-0.088, -0.088), 0.010, 0.004)
    mark_bar((0.052, -0.042), (0.088, -0.088), 0.010, 0.004)
    # Diagonal lower slash across blade
    mark_bar((-0.068, -0.048), (0.068, -0.022), 0.009, 0.009)
    # Subtle crimson heraldic rune inlays near upper/right dome edge so the mark reads even at sharp HUD angle
    for ang_deg in (72.0, 108.0, 12.0, -12.0):
        a = math.radians(ang_deg)
        ca, sa = math.cos(a), math.sin(a)
        mark_bar((ca * 0.215, sa * 0.215), (ca * 0.285, sa * 0.285), 0.009, 0.006)
    finalize_sculpt(bpy, "SlayerMark", bm_mark, mat_crimson, uv_scale=4.0)

    # 4) SawTeethRing: cleanly centered rotatable rotor track + 12 razor-curved backward-hooked steel blades
    bm_saw = bmesh.new()
    add_chamfered_ring_xz(
        bm_saw,
        [(0.354, -0.010), (0.398, -0.010), (0.404, 0.006), (0.398, 0.024), (0.354, 0.024)],
        segments=24,
        mat_index=0,
    )
    num_teeth = 12
    for i in range(num_teeth):
        base_a = (2.0 * math.pi * i) / num_teeth
        ca, sa = math.cos(base_a), math.sin(base_a)

        def pt(rad: float, tang: float) -> tuple[float, float]:
            return (rad * ca - tang * sa, rad * sa + tang * ca)

        # Heavy dark forged iron blade root carrier
        root_pts = [
            pt(0.368, -0.044),
            pt(0.418, -0.036),
            pt(0.436, 0.026),
            pt(0.406, 0.074),
            pt(0.376, 0.042),
            pt(0.368, 0.024),
        ]
        add_extruded_polygon_xz(bm_saw, root_pts, y_front=-0.010, y_back=0.020, mat_index=0)

        # Razor-beveled backward-hooked honed steel cutting talon (knife edge along outer curve!)
        inner_spine = [
            pt(0.412, -0.040),
            pt(0.432, 0.004),
            pt(0.438, 0.048),
            pt(0.412, 0.088),
            pt(0.394, 0.068),
        ]
        outer_edge = [
            pt(0.438, -0.032),
            pt(0.478, 0.012),
            pt(0.486, 0.072),
            pt(0.436, 0.146),
            pt(0.414, 0.102),
        ]
        add_beveled_blade_xz(
            bm_saw,
            outer_edge,
            inner_spine,
            y_front=-0.005,
            y_back=0.015,
            edge_y_mid=0.005,
            mat_index=1,
        )
    finalize_sculpt(bpy, "SawTeethRing", bm_saw, [mat_saw_iron, mat_saw_steel], uv_scale=3.4, pivot_local=(0.0, 0.0, 0.0))

    # 5) ForearmHarness: sleek curved rear gearbox hub + arched forearm brace & leather straps
    bm_har = bmesh.new()
    # Low-profile chamfered octagonal rotor gearbox hub
    add_cone(
        bm_har,
        0.132,
        0.112,
        0.036,
        segments=12,
        loc=(0.0, -0.008, 0.0),
        rot=(math.pi * 0.5, 0.0, 0.0),
        mat_index=0,
    )
    # 4 contoured tubular reinforcement ribs curving along inner bowl
    for k in range(4):
        a = (2.0 * math.pi * k) / 4.0 + math.pi * 0.25
        ca, sa = math.cos(a), math.sin(a)
        add_cylinder_between(
            bm_har,
            (ca * 0.095, -0.024, sa * 0.095),
            (ca * 0.285, 0.002, sa * 0.285),
            0.016,
            0.012,
            segments=8,
            mat_index=0,
        )
    # Sleek curved leather-padded forearm brace arcs (no clunky flat slab!)
    for sx in (-0.115, 0.115):
        add_cylinder_between(bm_har, (sx, 0.004, -0.055), (sx, 0.064, -0.055), 0.012, 0.010, 8, 0)
        add_cylinder_between(bm_har, (sx, 0.004, 0.055), (sx, 0.064, 0.055), 0.012, 0.010, 8, 0)
        # Curved leather strap & hand grip bar
        add_cylinder_between(bm_har, (sx, 0.066, -0.062), (sx, 0.066, 0.062), 0.017, 0.017, 10, 1)
    # Forearm curved leather pad across central hub
    add_curved_lame(
        bm_har,
        radius_inner=0.058,
        radius_outer=0.072,
        y_back=0.062,
        y_front=0.018,
        arc_start_deg=-65.0,
        arc_end_deg=65.0,
        arc_segs=8,
        z_offset=0.0,
        mat_index=1,
    )
    finalize_sculpt(bpy, "ForearmHarness", bm_har, [mat_saw_iron, mat_leather], uv_scale=3.8)


# ---------------------------------------------------------------------------
# 2. vm-melee-flail (Max 3800 tris, 5 materials, 380 KB)
# ---------------------------------------------------------------------------
def build_vm_melee_flail(bpy: Any) -> None:
    mat_iron = pbr.make_pbr_material(
        bpy, "FlailDarkIron", "hammered_dark_iron", tint_hex="#2F363E", tex_size=64, seed=21, metallic=0.86, normal_strength=0.28
    )
    mat_steel = pbr.make_pbr_material(
        bpy,
        "FlailHonedSteel",
        "hammered_dark_iron",
        tint_hex="#B4C0C8",
        tex_size=64,
        seed=21,
        metallic=0.95,
        normal_strength=0.22,
    )
    mat_bronze = pbr.make_pbr_material(
        bpy, "FlailBronze", "aged_bronze_filigree", tint_hex="#9A6E3B", tex_size=64, seed=22, normal_strength=0.30
    )
    mat_leather = pbr.make_pbr_material(
        bpy, "FlailLeatherWrap", "oiled_walnut_leather", tint_hex="#462B1C", tex_size=64, seed=23, normal_strength=0.38
    )
    mat_ember = pbr.make_pbr_material(
        bpy,
        "FlailEmberCore",
        "glowing_plasma_acid",
        tint_hex="#FF781C",
        emission_hex="#FF6A16",
        emission_strength=2.6,
        tex_size=64,
        seed=24,
        normal_strength=0.20,
    )

    # 1) IronHaft: fluted iron haft, ribbed oiled-leather grip, ornate bronze gothic cross-guard & pommel
    bm_haft = bmesh.new()
    add_cylinder_between(bm_haft, (0.0, 0.19, 0.0), (0.0, -0.34, 0.0), 0.023, 0.029, 12, mat_index=0)
    # Spiral-ribbed leather grip wrap rings
    for idx in range(7):
        y = 0.12 - idx * 0.036
        add_cone(
            bm_haft,
            0.032,
            0.028,
            0.028,
            segments=12,
            loc=(0.0, y, 0.0),
            rot=(math.pi * 0.5, 0.0, 0.0),
            mat_index=2,
        )
    # Ornate bronze flanged cross-guard wings
    for sx in (-1.0, 1.0):
        add_tapered_plate(
            bm_haft,
            (0.032, 0.044),
            (0.012, 0.022),
            0.068,
            arch_z=0.008,
            loc=(sx * 0.046, -0.175, 0.0),
            rot=(0.0, sx * 0.25, sx * math.pi * 0.5),
            bevel=0.004,
            mat_index=1,
        )
    # Flared bronze collar at top of haft + dark iron head mount
    add_cone(
        bm_haft,
        0.044,
        0.032,
        0.056,
        segments=10,
        loc=(0.0, -0.305, 0.0),
        rot=(math.pi * 0.5, 0.0, 0.0),
        mat_index=1,
    )
    add_cone(
        bm_haft,
        0.046,
        0.038,
        0.028,
        segments=8,
        loc=(0.0, -0.342, 0.0),
        rot=(math.pi * 0.5, 0.0, 0.0),
        mat_index=0,
    )
    # Ornate gothic spiked pommel
    add_cone(
        bm_haft,
        0.044,
        0.026,
        0.044,
        segments=10,
        loc=(0.0, 0.195, 0.0),
        rot=(math.pi * 0.5, 0.0, 0.0),
        mat_index=1,
    )
    add_curved_spike(bm_haft, (0.0, 0.215, 0.0), (0.0, 1.0, 0.0), 0.062, 0.020, segments=6, mat_index=3)
    # Forged iron shackle loop at tip
    add_torus_link(
        bm_haft, (0.0, -0.372, 0.0), (math.pi * 0.5, 0.0, 0.0), 0.034, 0.026, 0.0095, seg_ring=10, seg_tube=6, mat_index=0
    )
    finalize_sculpt(bpy, "IronHaft", bm_haft, [mat_iron, mat_bronze, mat_leather, mat_steel], uv_scale=4.2)

    # 2) ChainSegment: 5 heavy forged interlocking iron chain links curving naturally
    bm_chain = bmesh.new()
    link_positions = [
        (0.0, -0.418, -0.010, (math.pi * 0.5, 0.0, 0.0)),
        (0.0, -0.464, -0.036, (math.pi * 0.5, math.pi * 0.5, 0.22)),
        (0.0, -0.504, -0.072, (math.pi * 0.5, 0.0, 0.36)),
        (0.0, -0.538, -0.114, (math.pi * 0.5, math.pi * 0.5, 0.46)),
        (0.0, -0.566, -0.158, (math.pi * 0.5, 0.0, 0.54)),
    ]
    for lx, ly, lz, lrot in link_positions:
        add_torus_link(bm_chain, (lx, ly, lz), lrot, 0.032, 0.020, 0.009, seg_ring=10, seg_tube=6, mat_index=0)
    finalize_sculpt(bpy, "ChainSegment", bm_chain, mat_iron, uv_scale=5.0)

    # 3) FlailHead: sculpted iron-and-bronze banded morningstar orb + 12 curved steel spikes + ember furnace core
    bm_head = bmesh.new()
    hc = Vector((0.0, -0.600, -0.242))
    tmp_body = bmesh.new()
    bmesh.ops.create_icosphere(tmp_body, subdivisions=2, radius=0.096)
    bmesh.ops.transform(tmp_body, matrix=Matrix.Translation(hc), verts=tmp_body.verts)
    merge_tmp(bm_head, tmp_body, mat_index=0)

    # Ornate bronze reinforcing bands around sphere
    for rot_band in [(0.0, 0.0, 0.0), (math.pi * 0.5, 0.0, 0.0), (0.0, math.pi * 0.5, 0.0)]:
        add_torus_link(
            bm_head,
            (hc.x, hc.y, hc.z),
            rot_band,
            0.098,
            0.098,
            0.013,
            seg_ring=14,
            seg_tube=6,
            mat_index=1,
        )

    # Glowing molten ember slits between bands
    ember_dirs = [
        (0.7, 0.7, 0.0),
        (-0.7, 0.7, 0.0),
        (0.7, -0.7, 0.0),
        (-0.7, -0.7, 0.0),
        (0.0, 0.7, 0.7),
        (0.0, -0.7, -0.7),
        (0.0, -0.7, 0.7),
        (0.0, 0.7, -0.7),
    ]
    for dx, dy, dz in ember_dirs:
        d = Vector((dx, dy, dz)).normalized()
        p = hc + d * 0.093
        q = d.to_track_quat("Z", "Y").to_euler()
        add_box(bm_head, (0.032, 0.014, 0.018), loc=(p.x, p.y, p.z), rot=(q.x, q.y, q.z), bevel=0.002, mat_index=3)

    # 12 curved tapered honed-steel spikes seated in flanged bronze collars
    phi = (1.0 + math.sqrt(5.0)) * 0.5
    spike_dirs = [
        (0, 1, phi),
        (0, -1, phi),
        (0, 1, -phi),
        (0, -1, -phi),
        (1, phi, 0),
        (-1, phi, 0),
        (1, -phi, 0),
        (-1, -phi, 0),
        (phi, 0, 1),
        (-phi, 0, 1),
        (phi, 0, -1),
        (-phi, 0, -1),
    ]
    for dx, dy, dz in spike_dirs:
        d = Vector((dx, dy, dz)).normalized()
        # Subtle tangential curve perpendicular to radial direction
        tang = d.cross(Vector((0.0, 0.0, 1.0)))
        if tang.length < 1e-4:
            tang = Vector((1.0, 0.0, 0.0))
        collar_p0 = hc + d * 0.084
        collar_p1 = hc + d * 0.104
        add_cylinder_between(bm_head, tuple(collar_p0), tuple(collar_p1), 0.026, 0.021, segments=6, mat_index=1)
        add_curved_spike(
            bm_head,
            tuple(collar_p1),
            tuple(d),
            0.086,
            0.020,
            curve_dir=tuple(tang),
            curve_amount=0.014,
            segments=6,
            mat_index=2,
        )

    finalize_sculpt(
        bpy, "FlailHead", bm_head, [mat_iron, mat_bronze, mat_steel, mat_ember], uv_scale=4.0
    )


# ---------------------------------------------------------------------------
# 3. vm-melee-gauntlet (Max 4000 tris, 5 materials, 380 KB)
# ---------------------------------------------------------------------------
def build_vm_melee_gauntlet(bpy: Any) -> None:
    mat_plate = pbr.make_pbr_material(
        bpy, "PraetorGunmetal", "hammered_dark_iron", tint_hex="#3A424B", tex_size=64, seed=31, metallic=0.84, normal_strength=0.28
    )
    mat_steel = pbr.make_pbr_material(
        bpy,
        "PraetorSteelSpikes",
        "hammered_dark_iron",
        tint_hex="#B4C0C8",
        tex_size=64,
        seed=31,
        metallic=0.95,
        normal_strength=0.22,
    )
    mat_olive = pbr.make_pbr_material(
        bpy, "PraetorOlivePlates", "weathered_olive_armor", tint_hex="#495638", tex_size=64, seed=32, normal_strength=0.28
    )
    mat_mail = pbr.make_pbr_material(
        bpy, "PraetorLeatherMail", "oiled_walnut_leather", tint_hex="#282220", tex_size=64, seed=33, metallic=0.35, normal_strength=0.36
    )
    mat_slit = pbr.make_pbr_material(
        bpy,
        "PraetorEmberSlits",
        "glowing_plasma_acid",
        tint_hex="#E83224",
        emission_hex="#FF3822",
        emission_strength=2.6,
        tex_size=64,
        seed=34,
        normal_strength=0.20,
    )

    # 1) ChainmailUnder: contoured tapered forearm under-sleeve & inner fist core
    bm_mail = bmesh.new()
    add_cylinder_between(bm_mail, (0.0, 0.24, -0.008), (0.0, -0.075, 0.0), 0.070, 0.052, 14)
    add_tapered_plate(
        bm_mail, (0.104, 0.074), (0.112, 0.076), 0.120, arch_z=0.008, loc=(0.0, -0.140, -0.010), bevel=0.012
    )
    finalize_sculpt(bpy, "ChainmailUnder", bm_mail, mat_mail, uv_scale=4.5)

    # 2) VambracePlates: overlapping curved gothic forearm lames + arched hand shield + articulated clenched fist
    bm_plate = bmesh.new()
    # 3 tiered curved wrap-around gothic vambrace lames (NO rectangular bricks!)
    add_curved_lame(bm_plate, 0.068, 0.088, 0.245, 0.132, -35.0, 215.0, arc_segs=10, flare_front=-0.006, mat_index=1)
    add_curved_lame(bm_plate, 0.062, 0.082, 0.145, 0.040, -35.0, 215.0, arc_segs=10, flare_front=-0.005, mat_index=0)
    add_curved_lame(bm_plate, 0.056, 0.075, 0.052, -0.048, -35.0, 215.0, arc_segs=10, flare_front=-0.004, mat_index=1)
    # Lower forearm guard strap
    add_curved_lame(bm_plate, 0.062, 0.076, 0.220, -0.030, 215.0, 325.0, arc_segs=6, flare_front=-0.008, mat_index=0)

    # Swept gothic elbow fin flare at rear (+Y)
    add_tapered_plate(
        bm_plate,
        (0.058, 0.042),
        (0.022, 0.085),
        0.115,
        arch_z=0.012,
        loc=(0.0, 0.245, 0.064),
        rot=(-0.42, 0.0, 0.0),
        bevel=0.006,
        mat_index=0,
    )

    # Contoured domed metacarpal armor shield across back of hand
    add_tapered_plate(
        bm_plate,
        (0.128, 0.054),
        (0.142, 0.060),
        0.132,
        arch_z=0.018,
        loc=(0.0, -0.126, 0.028),
        rot=(0.08, 0.0, 0.0),
        bevel=0.009,
        mat_index=1,
    )
    # Heavy beveled knuckle-duster impact bar across front of fist
    add_tapered_plate(
        bm_plate,
        (0.146, 0.054),
        (0.138, 0.046),
        0.046,
        arch_z=0.010,
        loc=(0.0, -0.196, 0.018),
        bevel=0.007,
        mat_index=0,
    )

    # 4 curved articulated armored fingers curled tightly into fist
    for i in range(4):
        fx = -0.048 + i * 0.032
        # Knuckle hinge cylinder
        add_cylinder_between(
            bm_plate, (fx - 0.013, -0.205, 0.006), (fx + 0.013, -0.205, 0.006), 0.016, 0.016, 8, mat_index=0
        )
        # Proximal curved armor segment
        add_tapered_plate(
            bm_plate,
            (0.030, 0.034),
            (0.028, 0.030),
            0.062,
            arch_z=0.006,
            loc=(fx, -0.222, -0.018),
            rot=(-0.72, 0.0, 0.0),
            bevel=0.004,
            mat_index=0,
        )
        # Distal curled segment tucked into palm
        add_tapered_plate(
            bm_plate,
            (0.028, 0.030),
            (0.024, 0.026),
            0.056,
            arch_z=0.005,
            loc=(fx, -0.196, -0.056),
            rot=(-1.62, 0.0, 0.0),
            bevel=0.004,
            mat_index=1,
        )

    # Sculpted armored opposable thumb locked across knuckles on inner (-X) side
    add_tapered_plate(
        bm_plate,
        (0.046, 0.040),
        (0.042, 0.036),
        0.088,
        arch_z=0.008,
        loc=(-0.074, -0.146, -0.020),
        rot=(0.14, 0.34, -0.46),
        bevel=0.006,
        mat_index=1,
    )
    add_tapered_plate(
        bm_plate,
        (0.064, 0.036),
        (0.054, 0.032),
        0.046,
        arch_z=0.006,
        loc=(-0.040, -0.198, -0.048),
        rot=(0.10, 0.0, -0.18),
        bevel=0.005,
        mat_index=0,
    )
    finalize_sculpt(bpy, "VambracePlates", bm_plate, [mat_plate, mat_olive], uv_scale=3.8)

    # 3) KnuckleSpikes: 4 curved tapered steel knuckle spikes + 3 dorsal crest blades + hex rivets
    bm_spikes = bmesh.new()
    for i in range(4):
        fx = -0.048 + i * 0.032
        add_curved_spike(
            bm_spikes,
            (fx, -0.208, 0.022),
            (0.0, -0.98, 0.18),
            0.072,
            0.017,
            curve_dir=(0.0, 0.0, 1.0),
            curve_amount=0.010,
            segments=6,
        )
    for sy, sz in [(0.01, 0.076), (0.095, 0.084), (0.185, 0.092)]:
        add_curved_spike(
            bm_spikes,
            (0.0, sy, sz),
            (0.0, 0.25, 0.96),
            0.056,
            0.015,
            curve_dir=(0.0, 1.0, 0.0),
            curve_amount=0.012,
            segments=6,
        )
    for sx in (-0.078, 0.078):
        for sy in (-0.01, 0.085, 0.180):
            add_cone(
                bm_spikes,
                0.010,
                0.006,
                0.012,
                segments=6,
                loc=(sx, sy, 0.014),
                rot=(0.0, math.pi * 0.5 if sx > 0 else -math.pi * 0.5, 0.0),
            )
    finalize_sculpt(bpy, "KnuckleSpikes", bm_spikes, mat_steel, uv_scale=4.5)

    # 4) HydraulicSlits: glowing crimson-ember power core vents recessed between lames
    bm_slits = bmesh.new()
    for sy, sz in [(0.046, 0.074), (0.138, 0.080)]:
        add_curved_lame(bm_slits, 0.068, 0.078, sy + 0.010, sy - 0.010, 48.0, 132.0, arc_segs=6)
    add_box(bm_slits, (0.076, 0.018, 0.012), loc=(0.0, -0.058, 0.062), bevel=0.002)
    finalize_sculpt(bpy, "HydraulicSlits", bm_slits, mat_slit, uv_scale=5.0)


# ---------------------------------------------------------------------------
# 4. vm-atlan-gauntlet (NEW 22nd Model! Max 4800 tris, 7 materials, 448 KB)
# ---------------------------------------------------------------------------
def build_vm_atlan_gauntlet(bpy: Any) -> None:
    """Colossal Atlan Mech hydraulic war-fist inspired by ref-11-atlan-mech-cathedral.jpg.

    Zero flat rectangular boxes — sculpted curved multi-layered olive-iron forearm bracer,
    flared elbow guard, twin chrome hydraulic wrist pistons with bronze collars, articulated
    curved wrist cuff, sloped armored gauntlet backplate with glowing cyan reactor cooling vents
    + amber warning runes, twin ember rocket-punch thrusters, and 4 curved segmented mechanical
    fingers + opposable armored thumb curled into a spiked iron knuckle-duster fist.
    """
    mat_olive = pbr.make_pbr_material(
        bpy, "AtlanOliveArmor", "weathered_olive_armor", tint_hex="#435237", tex_size=96, seed=41, normal_strength=0.28
    )
    mat_iron = pbr.make_pbr_material(
        bpy, "AtlanDarkIron", "hammered_dark_iron", tint_hex="#2B323A", tex_size=64, seed=42, metallic=0.84, normal_strength=0.26
    )
    # Shares rough/normal map with mat_iron (same preset, seed, tex_size)!
    mat_chrome = pbr.make_pbr_material(
        bpy,
        "AtlanChromeSteel",
        "hammered_dark_iron",
        tint_hex="#C4CFD8",
        tex_size=64,
        seed=42,
        metallic=0.96,
        normal_strength=0.18,
    )
    mat_bronze = pbr.make_pbr_material(
        bpy, "AtlanBronzeTrim", "aged_bronze_filigree", tint_hex="#9A6F3E", tex_size=64, seed=43, normal_strength=0.30
    )
    mat_cyan = pbr.make_pbr_material(
        bpy,
        "AtlanReactorCyan",
        "glowing_plasma_acid",
        tint_hex="#5CD2EB",
        emission_hex="#68E4FF",
        emission_strength=3.0,
        tex_size=48,
        seed=44,
        normal_strength=0.18,
    )
    mat_amber = pbr.make_pbr_material(
        bpy,
        "AtlanWarningAmber",
        "glowing_plasma_acid",
        tint_hex="#FF9420",
        emission_hex="#FF9A28",
        emission_strength=2.5,
        tex_size=48,
        seed=44,
        normal_strength=0.18,
    )
    mat_ember = pbr.make_pbr_material(
        bpy,
        "AtlanThrusterEmber",
        "glowing_plasma_acid",
        tint_hex="#FF4E1A",
        emission_hex="#FF5A1A",
        emission_strength=3.2,
        tex_size=48,
        seed=44,
        normal_strength=0.18,
    )

    # 1) ForearmPlate: beveled heavy olive-iron forearm bracer, flared elbow guard & endoskeleton
    bm_arm = bmesh.new()
    # Dark-iron heavy hydraulic endoskeleton core running elbow (+Y) to wrist (0)
    add_cylinder_between(bm_arm, (0.0, 0.44, -0.015), (0.0, -0.08, 0.0), 0.135, 0.104, 14, mat_index=1)
    # 2 massive overlapping curved olive-iron dorsal armor cowlings wrapping the forearm
    add_curved_lame(
        bm_arm, 0.130, 0.168, 0.410, 0.175, -28.0, 208.0, arc_segs=12, flare_front=-0.010, mat_index=0
    )
    add_curved_lame(
        bm_arm, 0.118, 0.154, 0.210, -0.015, -24.0, 204.0, arc_segs=12, flare_front=-0.012, mat_index=0
    )
    # Lower dark-iron armored forearm cradle plate
    add_curved_lame(
        bm_arm, 0.116, 0.144, 0.380, -0.010, 206.0, 334.0, arc_segs=8, flare_front=-0.012, mat_index=1
    )
    # Raised central beveled dorsal spine rib + bronze collar accents
    add_tapered_plate(
        bm_arm,
        (0.082, 0.044),
        (0.068, 0.036),
        0.385,
        arch_z=0.014,
        loc=(0.0, 0.195, 0.164),
        bevel=0.008,
        mat_index=1,
    )
    # Flared curved gothic mech elbow guard cowling at +Y rear
    add_curved_lame(
        bm_arm, 0.158, 0.196, 0.495, 0.360, 12.0, 168.0, arc_segs=10, flare_front=-0.018, z_offset=0.012, mat_index=0
    )
    add_tapered_plate(
        bm_arm,
        (0.115, 0.056),
        (0.064, 0.095),
        0.175,
        arch_z=0.018,
        loc=(0.0, 0.465, 0.155),
        rot=(-0.44, 0.0, 0.0),
        bevel=0.010,
        mat_index=2,
    )
    # Heavy bolted side armor wing-plates flanking forearm
    for sx in (-1.0, 1.0):
        add_tapered_plate(
            bm_arm,
            (0.046, 0.135),
            (0.036, 0.112),
            0.340,
            arch_z=0.008,
            loc=(sx * 0.158, 0.170, 0.010),
            rot=(0.0, sx * 0.14, 0.0),
            bevel=0.008,
            mat_index=0,
        )
        # Bronze trim brackets & armor bolts
        for by in (0.04, 0.18, 0.32):
            add_cone(
                bm_arm,
                0.016,
                0.010,
                0.018,
                segments=6,
                loc=(sx * 0.182, by, 0.035),
                rot=(0.0, sx * math.pi * 0.5, 0.0),
                mat_index=2,
            )
    finalize_sculpt(bpy, "ForearmPlate", bm_arm, [mat_olive, mat_iron, mat_bronze], uv_scale=2.4)

    # 2) WristPistons: twin chrome hydraulic cylinders w/ brass collars + articulated curved wrist cuff
    bm_pist = bmesh.new()
    # Articulated curved mechanical wrist cuff collar bridging forearm to gauntlet
    add_chamfered_ring_xz(
        bm_pist,
        [
            (0.096, -0.008),
            (0.136, -0.018),
            (0.142, -0.052),
            (0.134, -0.088),
            (0.096, -0.096),
        ],
        segments=16,
        mat_index=2,
    )
    # Twin side chrome hydraulic piston cylinders + bronze collars + lower actuator rod
    piston_specs = [
        ((-0.142, 0.175, 0.045), (-0.132, -0.148, 0.025), 0.026, 0.016),
        ((0.142, 0.175, 0.045), (0.132, -0.148, 0.025), 0.026, 0.016),
        ((-0.072, 0.150, -0.115), (-0.068, -0.125, -0.095), 0.022, 0.013),
        ((0.072, 0.150, -0.115), (0.068, -0.125, -0.095), 0.022, 0.013),
    ]
    for p_rear, p_front, r_cyl, r_rod in piston_specs:
        v0, v1 = Vector(p_rear), Vector(p_front)
        v_mid = v0.lerp(v1, 0.54)
        # Outer dark-iron hydraulic barrel housing
        add_cylinder_between(bm_pist, tuple(v0), tuple(v_mid), r_cyl, r_cyl, 10, mat_index=2)
        # Bronze pressure collar & end clevis rings
        v_col0 = v0.lerp(v1, 0.48)
        v_col1 = v0.lerp(v1, 0.60)
        add_cylinder_between(bm_pist, tuple(v_col0), tuple(v_col1), r_cyl * 1.24, r_cyl * 1.24, 10, mat_index=1)
        # Exposed gleaming chrome piston shaft
        add_cylinder_between(bm_pist, tuple(v_mid), tuple(v1), r_rod, r_rod, 10, mat_index=0)
        # Clevis mount knuckles at ends
        add_cylinder_between(
            bm_pist, (v1.x, v1.y - 0.012, v1.z - 0.022), (v1.x, v1.y - 0.012, v1.z + 0.022), r_rod * 1.35, r_rod * 1.35, 8, mat_index=1
        )
    finalize_sculpt(bpy, "WristPistons", bm_pist, [mat_chrome, mat_bronze, mat_iron], uv_scale=3.4)

    # 3) FistKnuckles: sculpted armored backplate + 4 curved 3-segment mechanical fingers + spiked iron knuckles
    bm_fist = bmesh.new()
    # Inner dark-iron palm actuator chassis
    add_tapered_plate(
        bm_fist, (0.215, 0.145), (0.225, 0.135), 0.210, arch_z=0.014, loc=(0.0, -0.215, -0.015), bevel=0.016, mat_index=1
    )
    # Sculpted curved armored olive-iron gauntlet backplate (sloped hexagonal carapace)
    add_tapered_plate(
        bm_fist,
        (0.240, 0.095),
        (0.262, 0.105),
        0.228,
        arch_z=0.038,
        loc=(0.0, -0.205, 0.056),
        rot=(0.09, 0.0, 0.0),
        bevel=0.014,
        mat_index=0,
    )
    # Heavy chamfered iron knuckle-duster bridge across front impact ridge
    add_tapered_plate(
        bm_fist,
        (0.278, 0.098),
        (0.258, 0.084),
        0.078,
        arch_z=0.022,
        loc=(0.0, -0.328, 0.036),
        bevel=0.010,
        mat_index=1,
    )

    # 4 colossal curved 3-segment mechanical fingers curled into devastating fist
    for i in range(4):
        fx = -0.084 + i * 0.056
        # Cylindrical knuckle actuator hinge pin
        add_cylinder_between(
            bm_fist, (fx - 0.023, -0.336, 0.012), (fx + 0.023, -0.336, 0.012), 0.028, 0.028, 10, mat_index=3
        )
        # Segment 1: Proximal curved armored phalanx
        add_tapered_plate(
            bm_fist,
            (0.050, 0.058),
            (0.046, 0.052),
            0.108,
            arch_z=0.012,
            loc=(fx, -0.364, -0.032),
            rot=(-0.74, 0.0, 0.0),
            bevel=0.007,
            mat_index=0,
        )
        # Mid-finger mechanical cylinder pin
        add_cylinder_between(
            bm_fist, (fx - 0.021, -0.386, -0.072), (fx + 0.021, -0.386, -0.072), 0.022, 0.022, 8, mat_index=1
        )
        # Segment 2: Medial curled iron plate
        add_tapered_plate(
            bm_fist,
            (0.046, 0.050),
            (0.042, 0.044),
            0.095,
            arch_z=0.009,
            loc=(fx, -0.336, -0.105),
            rot=(-1.55, 0.0, 0.0),
            bevel=0.006,
            mat_index=1,
        )
        # Segment 3: Distal heavy armored fingertip tucked tightly into palm
        add_tapered_plate(
            bm_fist,
            (0.040, 0.042),
            (0.034, 0.036),
            0.072,
            arch_z=0.006,
            loc=(fx, -0.274, -0.104),
            rot=(-2.28, 0.0, 0.0),
            bevel=0.005,
            mat_index=0,
        )
        # Massive beveled chrome-steel knuckle-duster impact spike crowning each knuckle
        add_curved_spike(
            bm_fist,
            (fx, -0.354, 0.046),
            (0.0, -0.97, 0.22),
            0.096,
            0.025,
            curve_dir=(0.0, 0.0, 1.0),
            curve_amount=0.012,
            segments=6,
            mat_index=2,
        )
    finalize_sculpt(bpy, "FistKnuckles", bm_fist, [mat_olive, mat_iron, mat_chrome, mat_bronze], uv_scale=2.8)

    # 4) ThumbGuard: opposable armored mechanical thumb locking over inner (-X) knuckles
    bm_thumb = bmesh.new()
    # Heavy thumb metacarpal shield cowling
    add_tapered_plate(
        bm_thumb,
        (0.088, 0.086),
        (0.078, 0.076),
        0.138,
        arch_z=0.016,
        loc=(-0.145, -0.215, -0.025),
        rot=(0.16, 0.36, -0.42),
        bevel=0.010,
        mat_index=0,
    )
    # Mechanical thumb hinge cylinder
    add_cylinder_between(
        bm_thumb, (-0.155, -0.278, -0.078), (-0.118, -0.278, -0.036), 0.028, 0.028, 10, mat_index=2
    )
    # Armored thumb distal guard wrapping across front of curled fingers
    add_tapered_plate(
        bm_thumb,
        (0.118, 0.068),
        (0.096, 0.056),
        0.086,
        arch_z=0.014,
        loc=(-0.088, -0.324, -0.082),
        rot=(0.14, 0.08, -0.24),
        bevel=0.008,
        mat_index=1,
    )
    # Thumb iron ram stud
    add_curved_spike(
        bm_thumb,
        (-0.148, -0.285, -0.056),
        (-0.75, -0.66, 0.0),
        0.062,
        0.022,
        segments=6,
        mat_index=2,
    )
    finalize_sculpt(bpy, "ThumbGuard", bm_thumb, [mat_olive, mat_iron, mat_bronze], uv_scale=3.0)

    # 5) ReactorVents: glowing cyan #5CD2EB reactor cooling vents + amber warning runes on gauntlet/forearm
    bm_vents = bmesh.new()
    # 3 recessed cyan reactor cooling vent slats on armored gauntlet backplate
    for i in range(3):
        vy = -0.145 - i * 0.044
        vz = 0.118 - i * 0.004
        add_box(bm_vents, (0.148, 0.022, 0.016), loc=(0.0, vy, vz), bevel=0.003, mat_index=0)
    # Twin cyan dorsal forearm core gills flanking the central spine
    for sx in (-0.064, 0.064):
        for i in range(3):
            add_box(
                bm_vents,
                (0.028, 0.052, 0.018),
                loc=(sx, 0.06 + i * 0.095, 0.156),
                rot=(0.0, sx * 2.2, 0.0),
                bevel=0.003,
                mat_index=0,
            )
    # Amber warning rune strips & status beacons on outer/inner armored cheeks (ref-11 orange dots!)
    for sx in (-1.0, 1.0):
        add_box(
            bm_vents,
            (0.016, 0.092, 0.022),
            loc=(sx * 0.180, 0.110, 0.072),
            rot=(0.0, sx * 0.14, 0.0),
            bevel=0.002,
            mat_index=1,
        )
        for bi in range(2):
            add_cone(
                bm_vents,
                0.016,
                0.014,
                0.014,
                segments=8,
                loc=(sx * 0.182, 0.245 + bi * 0.048, 0.062 - bi * 0.022),
                rot=(0.0, sx * math.pi * 0.5, 0.0),
                mat_index=1,
            )
    finalize_sculpt(bpy, "ReactorVents", bm_vents, [mat_cyan, mat_amber], uv_scale=4.5)

    # 6) ThrusterPorts: twin angled rocket-punch exhaust thruster bells on rear forearm
    bm_thr = bmesh.new()
    for sx in (-0.115, 0.115):
        add_hollow_nozzle(
            bm_thr,
            (sx, 0.305, 0.135),
            (sx * 1.18, 0.455, 0.175),
            0.044,
            0.058,
            0.044,
            segments=12,
            mat_outer=0,
            mat_core=1,
        )
    finalize_sculpt(bpy, "ThrusterPorts", bm_thr, [mat_iron, mat_ember], uv_scale=4.0)


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "vm-shield-saw"))
    if variant == "vm-shield-saw":
        build_vm_shield_saw(bpy)
    elif variant == "vm-melee-flail":
        build_vm_melee_flail(bpy)
    elif variant == "vm-melee-gauntlet":
        build_vm_melee_gauntlet(bpy)
    elif variant == "vm-atlan-gauntlet":
        build_vm_atlan_gauntlet(bpy)
    else:
        raise ValueError(f"Unknown shield/melee viewmodel variant: {variant}")
