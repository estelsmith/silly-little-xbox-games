"""Procedural sculpted Blender generators for Hellbreaker World Props & Title Slayer Diorama.

Variants (via params["variant"]):
  - "prop-sentinel-shrine" : 3.40m carved gothic stone stepped altar, trefoil buttress arch,
                             bronze skull/sigil reliefs, cyan rune core & rotating FloatingEmblem
  - "prop-gothic-arch"     : 7.50m fluted gothic ribbed stone archway w/ sculpted voussoirs,
                             corbelled viaduct cornice, iron spike finials & bronze crests
  - "prop-brazier"         : 1.65m forged hammered-iron S-claw tripod cauldron w/ riveted bronze
                             bands & cracked incandescent coal bed
  - "prop-war-banner"      : 4.20m forged horned iron pike w/ wind-rippled tattered crimson-ochre
                             swallowtail banner & raised gold Sentinel emblem (zero pole clipping)
  - "slayer-diorama"       : 2.35m heroic sculpted Praetor Slayer statue on skull-strewn jagged
                             basalt crag w/ draped fur mantle & war-cape, Shield Saw & spiked Flail

Coordinate convention (Blender Z-up, -Y forward -> glTF Y-up, +Z forward):
  - pivot="bottom-center": base planted flush at z=0 in Blender -> y=0 in glTF.
"""

from __future__ import annotations

import math
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

import bmesh
from mathutils import Euler, Matrix, Vector

_MODELS_DIR = str(Path(__file__).resolve().parent)
if _MODELS_DIR not in sys.path:
    sys.path.insert(0, _MODELS_DIR)

import pbr_textures as pbr  # noqa: E402

Vec3Tuple = tuple[float, float, float]


# ---------------------------------------------------------------------------
# Sculpting & BMesh Geometry Helpers
# ---------------------------------------------------------------------------
def add_edge_split(obj: Any, angle_deg: float = 55.0) -> Any:
    """Add crisp auto-smooth crease splitting on sharp angles while keeping curves silky smooth."""
    mod = obj.modifiers.new(name="AutoEdgeSplit", type="EDGE_SPLIT")
    mod.use_edge_angle = True
    mod.split_angle = math.radians(angle_deg)
    mod.use_edge_sharp = False
    return obj


def merge_tmp(
    bm: bmesh.types.BMesh,
    tmp: bmesh.types.BMesh,
    mat_index: int | None = 0,
) -> None:
    """Merge a temporary BMesh into `bm`, preserving face materials if `mat_index is None`."""
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    tmp.verts.index_update()
    vert_map = {v.index: bm.verts.new(v.co) for v in tmp.verts}
    for f in tmp.faces:
        try:
            nf = bm.faces.new([vert_map[v.index] for v in f.verts])
            nf.material_index = f.material_index if mat_index is None else mat_index
        except ValueError:
            pass
    tmp.free()


def add_box(
    bm: bmesh.types.BMesh,
    size: Vec3Tuple,
    loc: Vec3Tuple = (0.0, 0.0, 0.0),
    rot: Vec3Tuple = (0.0, 0.0, 0.0),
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


def add_cone(
    bm: bmesh.types.BMesh,
    r1: float,
    r2: float,
    depth: float,
    segments: int = 10,
    loc: Vec3Tuple = (0.0, 0.0, 0.0),
    rot: Vec3Tuple = (0.0, 0.0, 0.0),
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
    p0: Vec3Tuple,
    p1: Vec3Tuple,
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


def add_blob(
    bm: bmesh.types.BMesh,
    loc: Vec3Tuple,
    scale: Vec3Tuple,
    rot: Vec3Tuple = (0.0, 0.0, 0.0),
    subdivisions: int = 2,
    mat_index: int = 0,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivisions, radius=1.0)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0)), verts=tmp.verts
    )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_lathe(
    bm: bmesh.types.BMesh,
    profile: list[tuple[float, float]],
    *,
    segments: int = 16,
    loc: Vec3Tuple = (0.0, 0.0, 0.0),
    rot: Vec3Tuple = (0.0, 0.0, 0.0),
    scale_xy: tuple[float, float] = (1.0, 1.0),
    cap_bottom: bool = True,
    cap_top: bool = True,
    r_mod: Callable[[float, float], float] | None = None,
    mat_index: int = 0,
) -> None:
    """Revolve a list of `(radius, z)` pairs around Z into a closed sculpted solid."""
    if len(profile) < 2:
        return
    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    sx, sy = scale_xy
    for r_base, z in profile:
        ring: list[bmesh.types.BMVert] = []
        for s in range(segments):
            ang = (2.0 * math.pi * s) / segments
            r = r_base * (r_mod(ang, z) if r_mod is not None else 1.0)
            ring.append(tmp.verts.new((math.cos(ang) * r * sx, math.sin(ang) * r * sy, z)))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for s in range(segments):
            sn = (s + 1) % segments
            try:
                tmp.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            except ValueError:
                pass

    if cap_bottom and profile[0][0] > 1e-4:
        try:
            tmp.faces.new(list(reversed(rings[0])))
        except ValueError:
            pass
    if cap_top and profile[-1][0] > 1e-4:
        try:
            tmp.faces.new(rings[-1])
        except ValueError:
            pass

    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_loft_rings(
    bm: bmesh.types.BMesh,
    rings_co: list[list[Vector]],
    *,
    cap_start: bool = True,
    cap_end: bool = True,
    mat_index: int = 0,
) -> None:
    """Loft a smooth closed tubular/sculpted shell through a list of equal-sized 3D vertex rings."""
    if len(rings_co) < 2:
        return
    n = len(rings_co[0])
    if n < 3:
        return
    tmp = bmesh.new()
    rings = [[tmp.verts.new(p) for p in ring] for ring in rings_co]
    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for s in range(n):
            sn = (s + 1) % n
            try:
                tmp.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            except ValueError:
                pass
    if cap_start:
        try:
            tmp.faces.new(list(reversed(rings[0])))
        except ValueError:
            pass
    if cap_end:
        try:
            tmp.faces.new(rings[-1])
        except ValueError:
            pass
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_swept_tube(
    bm: bmesh.types.BMesh,
    points: list[Vec3Tuple],
    radii: list[float] | list[tuple[float, float]],
    *,
    segments: int = 8,
    cap_start: bool = True,
    cap_end: bool = True,
    mat_index: int = 0,
) -> None:
    """Sweep an elliptical/circular cross-section smoothly along a 3D polyline."""
    if len(points) < 2:
        return
    pts = [Vector(p) for p in points]
    rings: list[list[Vector]] = []
    for i, p in enumerate(pts):
        if i == 0:
            tan = (pts[1] - pts[0]).normalized()
        elif i == len(pts) - 1:
            tan = (pts[-1] - pts[-2]).normalized()
        else:
            tan = (pts[i + 1] - pts[i - 1]).normalized()
        if tan.length < 1e-6:
            tan = Vector((0.0, 0.0, 1.0))
        ref = Vector((0.0, 1.0, 0.0)) if abs(tan.y) < 0.88 else Vector((1.0, 0.0, 0.0))
        side = tan.cross(ref).normalized()
        up = side.cross(tan).normalized()
        rad = radii[i]
        rx, ry = rad if isinstance(rad, tuple) else (rad, rad)
        ring: list[Vector] = []
        for s in range(segments):
            ang = (2.0 * math.pi * s) / segments
            offset = side * (math.cos(ang) * rx) + up * (math.sin(ang) * ry)
            ring.append(p + offset)
        rings.append(ring)
    add_loft_rings(bm, rings, cap_start=cap_start, cap_end=cap_end, mat_index=mat_index)


def add_sculpted_rock(
    bm: bmesh.types.BMesh,
    loc: Vec3Tuple,
    scale: Vec3Tuple,
    rot: Vec3Tuple = (0.0, 0.0, 0.0),
    *,
    subdivisions: int = 2,
    crag_amp: float = 0.24,
    seed: int = 1,
    flatten_bottom_z: float | None = None,
    mat_index: int = 0,
) -> None:
    """Generate a jagged displaced basalt rock or glowing coal chunk."""
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivisions, radius=1.0)
    sx, sy, sz = scale
    ph1 = seed * 1.73
    ph2 = seed * 2.91
    for v in tmp.verts:
        p = v.co
        n1 = math.sin(p.x * 3.2 + ph1) * math.cos(p.y * 2.8 - ph2) * math.sin(p.z * 3.5 + ph1 * 0.5)
        n2 = math.cos(p.x * 5.7 - p.y * 4.3 + ph2) * math.sin(p.z * 4.9 + ph1)
        ridge = 1.0 - abs(n1)
        disp = 1.0 + crag_amp * (0.65 * n1 + 0.35 * n2) + crag_amp * 0.32 * (ridge - 0.5)
        v.co = Vector((p.x * sx * disp, p.y * sy * disp, p.z * sz * disp))
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    if flatten_bottom_z is not None:
        for v in tmp.verts:
            if v.co.z < flatten_bottom_z:
                v.co.z = flatten_bottom_z
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_sculpted_skull(
    bm: bmesh.types.BMesh,
    loc: Vec3Tuple,
    scale: float = 1.0,
    rot: Vec3Tuple = (0.0, 0.0, 0.0),
    mat_index: int = 0,
) -> None:
    """Sculpt a compact menacing human/demon skull with brow ridge, eye recesses & jaw (~88 tris)."""
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=2, radius=1.0)
    for v in tmp.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        # Elongated cranium (front faces -Y)
        nx = x * 0.082
        ny = y * 0.098
        nz = z * 0.088
        # Narrow temples & jaw
        if z < -0.15:
            t = min(1.0, (-z - 0.15) / 0.85)
            nx *= 1.0 - 0.34 * t
            if y < 0.0:
                ny -= 0.022 * t
                nz -= 0.032 * t
        # Prominent supraorbital brow ridge on front (-Y)
        if y < -0.35 and 0.08 < z < 0.42:
            ny -= 0.020 * math.cos(x * 1.4)
        # Recessed orbital eye sockets on front (-Y)
        for sx_eye in (-0.36, 0.36):
            d_eye = math.hypot((x - sx_eye) * 2.4, (z + 0.05) * 2.7)
            if y < -0.30 and d_eye < 0.85:
                indent = (1.0 - d_eye / 0.85) ** 1.6
                ny += 0.036 * indent
        # Zygomatic cheekbones
        if y < -0.15 and abs(x) > 0.48 and -0.32 < z < 0.08:
            nx *= 1.16
            ny -= 0.012
        # Nasal cavity depression
        if y < -0.55 and abs(x) < 0.18 and -0.34 < z < -0.05:
            ny += 0.020
        v.co = Vector((nx * scale, ny * scale, nz * scale))

    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_ring_link(
    bm: bmesh.types.BMesh,
    center: Vec3Tuple,
    major_rx: float,
    major_rz: float,
    minor_r: float,
    rot: Vec3Tuple = (0.0, 0.0, 0.0),
    seg_u: int = 10,
    seg_v: int = 5,
    mat_index: int = 0,
) -> None:
    """Build an oval forged-iron chain link."""
    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for u in range(seg_u):
        tu = (2.0 * math.pi * u) / seg_u
        cx = math.cos(tu) * major_rx
        cz = math.sin(tu) * major_rz
        # Tangent in XZ plane
        tx = -math.sin(tu) * major_rx
        tz = math.cos(tu) * major_rz
        tlen = max(1e-6, math.hypot(tx, tz))
        nx_out = tz / tlen
        nz_out = -tx / tlen
        ring: list[bmesh.types.BMVert] = []
        for v in range(seg_v):
            tv = (2.0 * math.pi * v) / seg_v
            cv, sv = math.cos(tv), math.sin(tv)
            px = cx + nx_out * minor_r * cv
            py = minor_r * sv
            pz = cz + nz_out * minor_r * cv
            ring.append(tmp.verts.new((px, py, pz)))
        rings.append(ring)

    for u in range(seg_u):
        un = (u + 1) % seg_u
        r0 = rings[u]
        r1 = rings[un]
        for v in range(seg_v):
            vn = (v + 1) % seg_v
            try:
                tmp.faces.new((r0[v], r1[v], r1[vn], r0[vn]))
            except ValueError:
                pass

    xform = Matrix.Translation(Vector(center)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_curved_saw_tooth(
    bm: bmesh.types.BMesh,
    inner_r: float,
    outer_r: float,
    angle: float,
    angular_base: float,
    hook_sweep: float,
    half_thick: float,
    mat_index: int = 0,
) -> None:
    """Build a hooked curved steel saw-blade tooth in the XZ plane (shield facing -Y)."""
    a0 = angle - angular_base * 0.5
    a1 = angle + angular_base * 0.5
    am_in = angle + hook_sweep * 0.42
    am_out = angle + hook_sweep * 0.55
    r_mid = inner_r + (outer_r - inner_r) * 0.54
    tip_a = angle + hook_sweep

    # 2D silhouette points in XZ plane
    p_base_l = (math.cos(a0) * inner_r, math.sin(a0) * inner_r)
    p_base_r = (math.cos(a1) * inner_r, math.sin(a1) * inner_r)
    p_mid_l = (math.cos(am_in - angular_base * 0.24) * r_mid, math.sin(am_in - angular_base * 0.24) * r_mid)
    p_mid_r = (math.cos(am_out + angular_base * 0.20) * r_mid, math.sin(am_out + angular_base * 0.20) * r_mid)
    p_tip = (math.cos(tip_a) * outer_r, math.sin(tip_a) * outer_r)

    tmp = bmesh.new()
    # Front/back thickness narrows toward razor outer tip
    v_bl_f = tmp.verts.new((p_base_l[0], -half_thick, p_base_l[1]))
    v_bl_b = tmp.verts.new((p_base_l[0], half_thick, p_base_l[1]))
    v_br_f = tmp.verts.new((p_base_r[0], -half_thick, p_base_r[1]))
    v_br_b = tmp.verts.new((p_base_r[0], half_thick, p_base_r[1]))

    mt = half_thick * 0.62
    v_ml_f = tmp.verts.new((p_mid_l[0], -mt, p_mid_l[1]))
    v_ml_b = tmp.verts.new((p_mid_l[0], mt, p_mid_l[1]))
    v_mr_f = tmp.verts.new((p_mid_r[0], -mt, p_mid_r[1]))
    v_mr_b = tmp.verts.new((p_mid_r[0], mt, p_mid_r[1]))

    tt = half_thick * 0.14
    v_tip_f = tmp.verts.new((p_tip[0], -tt, p_tip[1]))
    v_tip_b = tmp.verts.new((p_tip[0], tt, p_tip[1]))

    faces = [
        # Front (-Y)
        (v_bl_f, v_br_f, v_mr_f, v_ml_f),
        (v_ml_f, v_mr_f, v_tip_f),
        # Back (+Y)
        (v_br_b, v_bl_b, v_ml_b, v_mr_b),
        (v_mr_b, v_ml_b, v_tip_b),
        # Leading edge
        (v_br_f, v_br_b, v_mr_b, v_mr_f),
        (v_mr_f, v_mr_b, v_tip_b, v_tip_f),
        # Trailing hook edge
        (v_bl_b, v_bl_f, v_ml_f, v_ml_b),
        (v_ml_b, v_ml_f, v_tip_f, v_tip_b),
        # Base cap
        (v_bl_b, v_br_b, v_br_f, v_bl_f),
    ]
    for verts in faces:
        try:
            tmp.faces.new(verts)
        except ValueError:
            pass
    merge_tmp(bm, tmp, mat_index=mat_index)


# ---------------------------------------------------------------------------
# 1. prop-sentinel-shrine (3.40m — ref-05!)
#    Mandatory sub-meshes: BasaltPlinth, GothicArchFrame, RuneArchGlow, FloatingEmblem
# ---------------------------------------------------------------------------
def build_prop_sentinel_shrine(bpy: Any) -> None:
    mat_plinth = pbr.make_pbr_material(
        bpy,
        "ShrineBasaltPlinth",
        "gothic_stone",
        tint_hex="#2B2F36",
        tex_size=96,
        seed=101,
        roughness_scale=1.02,
    )
    mat_arch = pbr.make_pbr_material(
        bpy,
        "ShrineCarvedStone",
        "gothic_stone",
        tint_hex="#3E434B",
        tex_size=96,
        seed=101,
        roughness_scale=1.02,
    )
    mat_bronze = pbr.make_pbr_material(
        bpy,
        "ShrineAgedBronze",
        "aged_bronze_filigree",
        tint_hex="#8E6635",
        tex_size=96,
        seed=107,
    )
    mat_cyan_rune = pbr.make_pbr_material(
        bpy,
        "ShrineCyanRuneCore",
        "glowing_plasma_acid",
        tint_hex="#4CE0F5",
        emission_hex="#5CE8FF",
        emission_strength=3.0,
        tex_size=64,
        seed=113,
    )
    mat_gold_emblem = pbr.make_pbr_material(
        bpy,
        "ShrineGoldEmblem",
        "glowing_plasma_acid",
        tint_hex="#FFD55A",
        emission_hex="#FFE37A",
        emission_strength=3.4,
        tex_size=64,
        seed=119,
    )

    # 1) BasaltPlinth: stepped octagonal carved stone altar flush on z = 0 w/ bronze skull reliefs
    bm_pl = bmesh.new()
    # Stepped octagonal dais with beveled mouldings
    add_lathe(
        bm_pl,
        [
            (1.20, 0.00),
            (1.18, 0.14),
            (1.10, 0.22),
            (1.00, 0.24),
            (0.98, 0.38),
            (0.90, 0.44),
        ],
        segments=8,
        rot=(0.0, 0.0, math.pi / 8.0),
        mat_index=0,
    )
    # 4 corner stone bumper buttresses around base
    for a_deg in (45, 135, 225, 315):
        a = math.radians(a_deg)
        add_box(
            bm_pl,
            (0.24, 0.28, 0.34),
            loc=(math.cos(a) * 0.94, math.sin(a) * 0.94, 0.17),
            rot=(0.0, 0.0, a),
            bevel=0.025,
            mat_index=0,
        )
    # Carved stepped altar pedestal (centered cleanly at y = 0)
    add_box(bm_pl, (1.16, 0.80, 0.56), loc=(0.0, 0.0, 0.70), bevel=0.045, mat_index=0)
    # Flanked inclined stone knee brackets
    for s in (-1.0, 1.0):
        add_box(
            bm_pl,
            (0.18, 0.66, 0.48),
            loc=(s * 0.64, 0.0, 0.66),
            rot=(0.0, s * -0.18, 0.0),
            bevel=0.025,
            mat_index=0,
        )
    # Beveled bronze altar table crown slab
    add_box(bm_pl, (1.30, 0.92, 0.12), loc=(0.0, 0.0, 1.02), bevel=0.028, mat_index=1)
    add_box(bm_pl, (1.12, 0.74, 0.06), loc=(0.0, 0.0, 1.09), bevel=0.015, mat_index=0)
    # Bronze altar hearth collar ring cradling the cyan rune core
    add_lathe(
        bm_pl,
        [(0.34, 1.11), (0.36, 1.16), (0.28, 1.18), (0.24, 1.13)],
        segments=8,
        rot=(0.0, 0.0, math.pi / 8.0),
        mat_index=1,
    )
    # Front (-Y) and rear (+Y) bronze Sentinel relief plaques with sculpted bronze skull reliefs
    for sy_sign in (-1.0, 1.0):
        py = sy_sign * 0.405
        add_box(bm_pl, (0.72, 0.055, 0.38), loc=(0.0, py, 0.72), bevel=0.014, mat_index=1)
        # Molded bronze border bars
        add_box(bm_pl, (0.76, 0.070, 0.045), loc=(0.0, py, 0.90), bevel=0.01, mat_index=1)
        add_box(bm_pl, (0.76, 0.070, 0.045), loc=(0.0, py, 0.54), bevel=0.01, mat_index=1)
        # Sculpted bronze skull emblem at center of front/rear altar plaque
        add_sculpted_skull(
            bm_pl,
            (0.0, py + sy_sign * 0.048, 0.72),
            scale=1.15,
            rot=(0.0, 0.0, 0.0 if sy_sign < 0 else math.pi),
            mat_index=1,
        )
        # Flanking Sentinel sigil bars
        for sx in (-0.23, 0.23):
            add_box(bm_pl, (0.045, 0.04, 0.24), loc=(sx, py + sy_sign * 0.02, 0.72), bevel=0.008, mat_index=1)
    obj_pl = pbr.new_sculpted_object(bpy, "BasaltPlinth", bm_pl, [mat_plinth, mat_bronze], smooth=True, uv_scale=0.85)
    add_edge_split(obj_pl, 52.0)

    # 2) GothicArchFrame: fluted pilasters, pointed trefoil buttress arch, bronze trim & spire
    bm_arch = bmesh.new()
    for s in (-1.0, 1.0):
        px = s * 0.86
        # Fluted octagonal pilaster shaft with engaged half-columns
        add_box(bm_arch, (0.34, 0.48, 1.84), loc=(px, 0.0, 1.36), bevel=0.035, mat_index=0)
        for fy in (-0.20, 0.20):
            add_cylinder_between(bm_arch, (px - s * 0.14, fy, 0.44), (px - s * 0.14, fy, 2.26), 0.072, 0.068, 8, 0)
            add_cylinder_between(bm_arch, (px + s * 0.14, fy, 0.44), (px + s * 0.14, fy, 2.26), 0.065, 0.060, 8, 0)
        # Stepped pilaster base & flared gothic capital
        add_box(bm_arch, (0.44, 0.56, 0.18), loc=(px, 0.0, 0.48), bevel=0.025, mat_index=0)
        add_box(bm_arch, (0.44, 0.56, 0.16), loc=(px, 0.0, 2.30), bevel=0.025, mat_index=1)
        # Bronze pilaster clamp bands
        for bz in (1.02, 1.56, 2.02):
            add_box(bm_arch, (0.39, 0.52, 0.068), loc=(px, 0.0, bz), bevel=0.012, mat_index=1)
        # Outer gothic flying buttress wing + pinnacle spirelet
        add_box(
            bm_arch,
            (0.20, 0.34, 1.38),
            loc=(s * 1.10, 0.0, 1.06),
            rot=(0.0, s * -0.14, 0.0),
            bevel=0.025,
            mat_index=0,
        )
        add_cone(bm_arch, 0.10, 0.012, 0.44, segments=6, loc=(s * 1.06, 0.0, 2.58), mat_index=1)
        # Swept pointed gothic arch rib (smooth curved path to apex z = 3.12)
        arch_pts: list[Vec3Tuple] = []
        arch_rads: list[tuple[float, float]] = []
        for k in range(7):
            t = k / 6.0
            # Pointed lancet curve
            ax = s * (0.86 * (1.0 - t) ** 1.18)
            az = 2.34 + 0.78 * math.sin(t * math.pi * 0.5) ** 0.85
            arch_pts.append((ax, 0.0, az))
            arch_rads.append((0.18 - 0.03 * t, 0.22 - 0.03 * t))
        add_swept_tube(bm_arch, arch_pts, arch_rads, segments=8, mat_index=0)
        # Outer bronze rib molding tracing the pointed arch
        bronze_pts = [(p[0] + s * 0.09, 0.0, p[2] + 0.08) for p in arch_pts]
        add_swept_tube(bm_arch, bronze_pts, [(0.048, 0.062)] * len(bronze_pts), segments=6, mat_index=1)
        # Pointed trefoil inner stone cusp lobe (defining gothic trefoil silhouette!)
        add_cone(
            bm_arch,
            0.095,
            0.025,
            0.22,
            segments=6,
            loc=(s * 0.62, 0.0, 2.52),
            rot=(0.0, s * -1.10, 0.0),
            mat_index=0,
        )
        add_cone(
            bm_arch,
            0.068,
            0.015,
            0.16,
            segments=6,
            loc=(s * 0.34, 0.0, 2.84),
            rot=(0.0, s * -1.35, 0.0),
            mat_index=1,
        )
    # Sculpted bronze keystone & gothic crown finial spire reaching z = 3.40
    add_box(bm_arch, (0.28, 0.42, 0.26), loc=(0.0, 0.0, 3.10), bevel=0.03, mat_index=1)
    add_lathe(
        bm_arch,
        [(0.13, 3.16), (0.09, 3.24), (0.11, 3.27), (0.012, 3.40)],
        segments=6,
        mat_index=1,
    )
    obj_arch = pbr.new_sculpted_object(bpy, "GothicArchFrame", bm_arch, [mat_arch, mat_bronze], smooth=True, uv_scale=0.80)
    add_edge_split(obj_arch, 52.0)

    # 3) RuneArchGlow: recessed glowing cyan rune core & inner arch conduits
    bm_rune = bmesh.new()
    # Central recessed cyan energy basin core atop the altar hearth
    add_lathe(
        bm_rune,
        [(0.24, 1.12), (0.25, 1.17), (0.14, 1.21), (0.02, 1.23)],
        segments=12,
        mat_index=0,
    )
    # Glowing cyan front/back altar sigil strips
    for sy_sign in (-1.0, 1.0):
        add_box(bm_rune, (0.62, 0.04, 0.048), loc=(0.0, sy_sign * 0.43, 0.96), bevel=0.008)
        add_box(bm_rune, (0.44, 0.04, 0.036), loc=(0.0, sy_sign * 0.43, 0.49), bevel=0.006)
    # Vertical inner pilaster cyan rune strips & swept inner pointed arch rune conduits
    for s in (-1.0, 1.0):
        add_box(bm_rune, (0.048, 0.10, 1.14), loc=(s * 0.67, 0.0, 1.72), bevel=0.01)
        rune_pts: list[Vec3Tuple] = []
        for k in range(6):
            t = k / 5.0
            rx = s * (0.67 * (1.0 - t) ** 1.15)
            rz = 2.28 + 0.68 * math.sin(t * math.pi * 0.5) ** 0.85
            rune_pts.append((rx, 0.0, rz))
        add_swept_tube(bm_rune, rune_pts, [(0.036, 0.048)] * len(rune_pts), segments=6, mat_index=0)
    obj_rune = pbr.new_sculpted_object(bpy, "RuneArchGlow", bm_rune, mat_cyan_rune, smooth=True, uv_scale=1.2)
    add_edge_split(obj_rune, 55.0)

    # 4) FloatingEmblem: cleanly separated rotating Sentinel gold delta + cyan crystal core
    #    Centered at exact pivot_local = (0.0, 0.0, 2.02) so arenaBuilder rotates it cleanly on axis!
    ez = 2.02
    bm_emb = bmesh.new()
    # Outer Sentinel golden triangular ring (matching ref-05 gold triangle emblem!)
    tri_top = (0.0, 0.0, ez + 0.44)
    tri_bl = (-0.36, 0.0, ez - 0.24)
    tri_br = (0.36, 0.0, ez - 0.24)
    add_cylinder_between(bm_emb, tri_top, tri_bl, 0.044, 0.044, 6, mat_index=0)
    add_cylinder_between(bm_emb, tri_top, tri_br, 0.044, 0.044, 6, mat_index=0)
    add_cylinder_between(bm_emb, tri_bl, tri_br, 0.044, 0.044, 6, mat_index=0)
    # Corner faceted bronze-gold finials on triangle vertices
    for vx, vy, vz in (tri_top, tri_bl, tri_br):
        add_blob(bm_emb, (vx, vy, vz), (0.062, 0.052, 0.062), subdivisions=1, mat_index=1)
    # Inner golden Sentinel cross-sigil bars
    add_box(bm_emb, (0.042, 0.042, 0.42), loc=(0.0, 0.0, ez + 0.04), bevel=0.008, mat_index=0)
    add_box(bm_emb, (0.28, 0.042, 0.042), loc=(0.0, 0.0, ez + 0.08), bevel=0.008, mat_index=0)
    # Central faceted glowing cyan crystal octahedron suspended inside the golden frame
    add_cone(bm_emb, 0.12, 0.006, 0.22, segments=6, loc=(0.0, 0.0, ez + 0.11), mat_index=2)
    add_cone(bm_emb, 0.12, 0.006, 0.22, segments=6, loc=(0.0, 0.0, ez - 0.11), rot=(math.pi, 0.0, 0.0), mat_index=2)
    obj_emb = pbr.new_sculpted_object(
        bpy,
        "FloatingEmblem",
        bm_emb,
        [mat_gold_emblem, mat_bronze, mat_cyan_rune],
        smooth=True,
        uv_scale=1.5,
        pivot_local=(0.0, 0.0, ez),
    )
    add_edge_split(obj_emb, 48.0)


# ---------------------------------------------------------------------------
# 2. prop-gothic-arch (7.50m — ref-01 / ref-10 viaduct & courtyard!)
#    Mandatory sub-meshes: StonePillars, PointedVoussoirs, SpireFinials, BronzeReliefTrim
# ---------------------------------------------------------------------------
def build_prop_gothic_arch(bpy: Any) -> None:
    mat_pillar = pbr.make_pbr_material(
        bpy,
        "ArchWetBasalt",
        "gothic_stone",
        tint_hex="#3A3E45",
        tex_size=128,
        seed=201,
        roughness_scale=0.96,
    )
    mat_voussoir = pbr.make_pbr_material(
        bpy,
        "ArchVoussoirBasalt",
        "gothic_stone",
        tint_hex="#2B2E34",
        tex_size=128,
        seed=201,
        roughness_scale=0.96,
    )
    mat_iron = pbr.make_pbr_material(
        bpy,
        "ArchForgedIron",
        "hammered_dark_iron",
        tint_hex="#24282E",
        tex_size=96,
        seed=209,
    )
    mat_bronze = pbr.make_pbr_material(
        bpy,
        "ArchBronzeRelief",
        "aged_bronze_filigree",
        tint_hex="#7D582E",
        tex_size=96,
        seed=215,
    )

    # 1) StonePillars: chamfered fluted piers, stepped octagonal plinths, buttresses & iron bands
    bm_pil = bmesh.new()
    for s in (-1.0, 1.0):
        px = s * 2.45
        # Stepped beveled ground plinth flush on z = 0
        add_box(bm_pil, (1.68, 2.08, 0.48), loc=(px, 0.0, 0.24), bevel=0.07, mat_index=0)
        add_box(bm_pil, (1.44, 1.82, 0.40), loc=(px, 0.0, 0.66), bevel=0.06, mat_index=0)
        # Main chamfered pier core
        add_box(bm_pil, (1.06, 1.44, 3.62), loc=(px, 0.0, 2.66), bevel=0.08, mat_index=0)
        # 4 engaged fluted gothic colonnettes along pier corners
        for cx_off in (-0.48, 0.48):
            for cy_off in (-0.64, 0.64):
                add_cylinder_between(
                    bm_pil,
                    (px + cx_off, cy_off, 0.84),
                    (px + cx_off, cy_off, 4.46),
                    0.16,
                    0.15,
                    10,
                    mat_index=0,
                )
        # Outer stepped gothic buttress pier with sloped stone weathering cap
        add_box(bm_pil, (0.54, 1.24, 2.95), loc=(px + s * 0.74, 0.0, 1.98), bevel=0.06, mat_index=0)
        add_box(
            bm_pil,
            (0.56, 1.26, 0.36),
            loc=(px + s * 0.72, 0.0, 3.56),
            rot=(0.0, s * 0.32, 0.0),
            bevel=0.04,
            mat_index=0,
        )
        # Multi-tiered flared gothic capital cornice
        add_box(bm_pil, (1.36, 1.72, 0.22), loc=(px, 0.0, 4.52), bevel=0.04, mat_index=0)
        add_box(bm_pil, (1.54, 1.92, 0.26), loc=(px, 0.0, 4.74), bevel=0.05, mat_index=0)
        # Forged-iron strapping bands with corner bolt bosses
        for cz in (1.68, 2.98, 4.14):
            add_box(bm_pil, (1.28, 1.66, 0.14), loc=(px, 0.0, cz), bevel=0.025, mat_index=1)
    obj_pil = pbr.new_sculpted_object(bpy, "StonePillars", bm_pil, [mat_pillar, mat_iron], smooth=True, uv_scale=0.36)
    add_edge_split(obj_pil, 50.0)

    # 2) PointedVoussoirs: sculpted pointed ribbed arch w/ interlocking voussoir wedges, keystone & corbels
    bm_v = bmesh.new()
    for s in (-1.0, 1.0):
        # 5 interlocking beveled stone voussoir blocks per side curving to pointed apex
        pts = [
            (s * 2.34, 4.82),
            (s * 2.08, 5.42),
            (s * 1.62, 5.96),
            (s * 1.02, 6.38),
            (s * 0.34, 6.64),
        ]
        for i in range(len(pts) - 1):
            x0, z0 = pts[i]
            x1, z1 = pts[i + 1]
            mx, mz = (x0 + x1) * 0.5, (z0 + z1) * 0.5
            ang = math.atan2(z1 - z0, x1 - x0)
            seg_len = math.hypot(x1 - x0, z1 - z0) + 0.12
            # Alternating proud/recessed stepped voussoirs for true gothic masonry silhouette
            depth_y = 1.54 if (i % 2 == 0) else 1.44
            height_z = 0.78 if (i % 2 == 0) else 0.70
            add_box(
                bm_v,
                (seg_len, depth_y, height_z),
                loc=(mx, 0.0, mz),
                rot=(0.0, -ang, 0.0),
                bevel=0.055,
                mat_index=0,
            )
        # Inner molded gothic arch soffit rib (swept smoothly underneath voussoirs)
        rib_pts = [(p[0] - s * 0.12, 0.0, p[1] - 0.32) for p in pts] + [(0.0, 0.0, 6.36)]
        add_swept_tube(bm_v, rib_pts, [(0.14, 0.42)] * len(rib_pts), segments=8, mat_index=0)
        # Spandrel wall masonry filling between arch curve and viaduct cornice
        add_box(bm_v, (1.10, 1.18, 1.15), loc=(s * 2.25, 0.0, 6.26), bevel=0.05, mat_index=0)
        add_box(bm_v, (0.95, 1.18, 0.62), loc=(s * 1.32, 0.0, 6.56), bevel=0.05, mat_index=0)

    # Massive sculpted projecting central pointed keystone
    add_box(bm_v, (0.64, 1.72, 1.14), loc=(0.0, 0.0, 6.62), bevel=0.06, mat_index=0)
    add_box(bm_v, (0.74, 1.78, 0.16), loc=(0.0, 0.0, 6.74), bevel=0.025, mat_index=1)
    # Heavy corbelled viaduct entablature / cornice bridge (ref-01!)
    add_box(bm_v, (6.05, 1.54, 0.42), loc=(0.0, 0.0, 7.02), bevel=0.05, mat_index=0)
    # Machicolation stone corbel brackets under cornice front & back
    for cx in (-2.55, -1.70, -0.85, 0.85, 1.70, 2.55):
        for sy in (-0.72, 0.72):
            add_box(bm_v, (0.24, 0.28, 0.34), loc=(cx, sy, 6.76), bevel=0.03, mat_index=0)
    # Broken gothic parapet battlements atop the viaduct lintel
    for bx, bh in [(-2.48, 0.48), (-1.28, 0.38), (0.0, 0.54), (1.28, 0.42), (2.48, 0.48)]:
        add_box(bm_v, (0.72, 1.46, bh), loc=(bx, 0.0, 7.22 + bh * 0.5), bevel=0.04, mat_index=0)
    obj_v = pbr.new_sculpted_object(bpy, "PointedVoussoirs", bm_v, [mat_voussoir, mat_iron], smooth=True, uv_scale=0.36)
    add_edge_split(obj_v, 50.0)

    # 3) SpireFinials: horned forged-iron gothic spire finials & iron crest spikes
    bm_sp = bmesh.new()
    for s in (-1.0, 1.0):
        sx = s * 2.48
        # Stepped iron finial pedestal + tall horned spire
        add_box(bm_sp, (0.36, 0.36, 0.16), loc=(sx, 0.0, 7.72), bevel=0.025)
        add_cone(bm_sp, 0.20, 0.014, 1.18, segments=6, loc=(sx, 0.0, 8.34))
        # Twin sweeping forged-iron barbs flanking each spire
        for bside in (-1.0, 1.0):
            add_swept_tube(
                bm_sp,
                [(sx, 0.0, 7.80), (sx + bside * 0.22, 0.0, 8.02), (sx + bside * 0.30, 0.0, 8.42)],
                [0.065, 0.042, 0.008],
                segments=6,
            )
    # Central iron keystone crest finial + viaduct railing spikes (ref-01 silhouette!)
    add_cone(bm_sp, 0.14, 0.012, 0.88, segments=6, loc=(0.0, 0.0, 8.16))
    for rx in (-1.88, -0.64, 0.64, 1.88):
        add_cone(bm_sp, 0.055, 0.008, 0.48, segments=5, loc=(rx, 0.0, 7.46))
    obj_sp = pbr.new_sculpted_object(bpy, "SpireFinials", bm_sp, mat_iron, smooth=True, uv_scale=0.65)
    add_edge_split(obj_sp, 50.0)

    # 4) BronzeReliefTrim: weathered bronze Sentinel shield plaques & cornice medallions
    bm_br = bmesh.new()
    for sy_sign in (-1.0, 1.0):
        sy = sy_sign * 0.90
        # Pointed heraldic bronze shield plaque on keystone
        add_box(bm_br, (0.56, 0.08, 0.72), loc=(0.0, sy, 6.72), bevel=0.025)
        add_cone(
            bm_br,
            0.28,
            0.02,
            0.34,
            segments=4,
            loc=(0.0, sy, 6.24),
            rot=(math.pi, 0.0, math.pi * 0.25),
        )
        # Raised Sentinel sword relief on plaque face
        fy = sy + sy_sign * 0.045
        add_box(bm_br, (0.075, 0.045, 0.62), loc=(0.0, fy, 6.66), bevel=0.01)
        add_box(bm_br, (0.34, 0.045, 0.075), loc=(0.0, fy, 6.80), bevel=0.01)
        # Flanking bronze pier capital roundels
        for s in (-1.0, 1.0):
            add_cone(
                bm_br,
                0.24,
                0.20,
                0.08,
                segments=8,
                loc=(s * 2.45, sy_sign * 0.96, 4.74),
                rot=(math.pi * 0.5, 0.0, 0.0),
            )
    obj_br = pbr.new_sculpted_object(bpy, "BronzeReliefTrim", bm_br, mat_bronze, smooth=True, uv_scale=0.75)
    add_edge_split(obj_br, 50.0)


# ---------------------------------------------------------------------------
# 3. prop-brazier (1.65m)
#    Mandatory sub-meshes: IronTripod, BronzeBowl, EmberBed
# ---------------------------------------------------------------------------
def build_prop_brazier(bpy: Any) -> None:
    mat_iron = pbr.make_pbr_material(
        bpy,
        "BrazierHammeredIron",
        "hammered_dark_iron",
        tint_hex="#262B31",
        tex_size=80,
        seed=301,
        normal_strength=0.52,
    )
    mat_bronze = pbr.make_pbr_material(
        bpy,
        "BrazierBronzeBand",
        "aged_bronze_filigree",
        tint_hex="#825B32",
        tex_size=80,
        seed=307,
        normal_strength=0.62,
    )
    mat_coal = pbr.make_pbr_material(
        bpy,
        "BrazierCrackedCoal",
        "cracked_obsidian_lava",
        tint_hex="#1D1819",
        emission_hex="#FF5A1A",
        emission_strength=3.2,
        tex_size=80,
        seed=313,
    )
    mat_peak = pbr.make_pbr_material(
        bpy,
        "BrazierEmberPeak",
        "glowing_plasma_acid",
        tint_hex="#FFE07D",
        emission_hex="#FFD862",
        emission_strength=3.6,
        tex_size=64,
        seed=319,
    )

    # 1) IronTripod: 3 sculpted S-curved gothic claw legs + lower brace ring & spiked guard ring
    bm_tri = bmesh.new()
    # Forged stabilizing rings (lower waist ring + upper cauldron cradle ring)
    for rz, r_ring, tube_r in [(0.44, 0.31, 0.028), (1.06, 0.45, 0.032)]:
        ring_pts = [
            (r_ring * math.cos(2.0 * math.pi * i / 16), r_ring * math.sin(2.0 * math.pi * i / 16), rz)
            for i in range(17)
        ]
        add_swept_tube(bm_tri, ring_pts, [tube_r] * 17, segments=6, cap_start=False, cap_end=False)

    # 3 curved S-profile gothic tripod legs w/ clawed feet & curled upper horns
    for i in range(3):
        a = (2.0 * math.pi * i) / 3.0 + math.pi / 6.0
        ca, sa = math.cos(a), math.sin(a)
        leg_pts = [
            (ca * 0.50, sa * 0.50, 0.04),
            (ca * 0.44, sa * 0.44, 0.20),
            (ca * 0.30, sa * 0.30, 0.48),
            (ca * 0.36, sa * 0.36, 0.84),
            (ca * 0.49, sa * 0.49, 1.18),
            (ca * 0.55, sa * 0.55, 1.40),
            (ca * 0.60, sa * 0.60, 1.56),
        ]
        leg_rads = [0.056, 0.048, 0.044, 0.044, 0.046, 0.032, 0.008]
        add_swept_tube(bm_tri, leg_pts, leg_rads, segments=8)
        # Forged gothic 3-toe claw foot planted flush on z = 0
        for spread in (-0.32, 0.0, 0.32):
            fa = a + spread
            add_swept_tube(
                bm_tri,
                [
                    (ca * 0.48, sa * 0.48, 0.07),
                    (ca * 0.50 + math.cos(fa) * 0.08, sa * 0.50 + math.sin(fa) * 0.08, 0.04),
                    (ca * 0.50 + math.cos(fa) * 0.14, sa * 0.50 + math.sin(fa) * 0.14, 0.015),
                ],
                [0.032, 0.026, 0.014],
                segments=6,
            )
    # 6 angled gothic guard spikes around upper cradle ring
    for i in range(6):
        a = (2.0 * math.pi * i) / 6.0
        ca, sa = math.cos(a), math.sin(a)
        add_cylinder_between(
            bm_tri,
            (ca * 0.44, sa * 0.44, 1.07),
            (ca * 0.60, sa * 0.60, 1.16),
            0.030,
            0.004,
            5,
        )
    obj_tri = pbr.new_sculpted_object(bpy, "IronTripod", bm_tri, mat_iron, smooth=True, uv_scale=1.4)
    add_edge_split(obj_tri, 56.0)

    # 2) BronzeBowl: lathed hammered-iron cauldron bowl w/ decorative riveted bronze bands & handles
    bm_bowl = bmesh.new()
    # Curved cauldron bowl body (hammered iron mat_index=0)
    add_lathe(
        bm_bowl,
        [
            (0.08, 0.94),
            (0.24, 0.98),
            (0.38, 1.08),
            (0.47, 1.22),
            (0.51, 1.36),
            (0.54, 1.42),
            (0.46, 1.42),
            (0.42, 1.32),
            (0.32, 1.20),
        ],
        segments=16,
        cap_bottom=True,
        cap_top=True,
        mat_index=0,
    )
    # Decorative upper & mid aged-bronze collar bands (mat_index=1)
    add_lathe(
        bm_bowl,
        [(0.495, 1.29), (0.528, 1.31), (0.535, 1.37), (0.505, 1.39)],
        segments=16,
        cap_bottom=True,
        cap_top=True,
        mat_index=1,
    )
    add_lathe(
        bm_bowl,
        [(0.395, 1.09), (0.425, 1.11), (0.435, 1.16), (0.410, 1.18)],
        segments=16,
        cap_bottom=True,
        cap_top=True,
        mat_index=1,
    )
    # 12 forged bronze rivets studding the upper decorative band
    for i in range(12):
        a = (2.0 * math.pi * i) / 12.0
        add_blob(
            bm_bowl,
            (math.cos(a) * 0.536, math.sin(a) * 0.536, 1.34),
            (0.022, 0.022, 0.022),
            subdivisions=1,
            mat_index=1,
        )
    # 3 forged bronze drop-ring handles between tripod legs
    for i in range(3):
        a = (2.0 * math.pi * i) / 3.0 + math.pi * 0.5
        ca, sa = math.cos(a), math.sin(a)
        add_ring_link(
            bm_bowl,
            (ca * 0.54, sa * 0.54, 1.24),
            0.055,
            0.055,
            0.013,
            rot=(0.0, 0.0, a + math.pi * 0.5),
            seg_u=10,
            seg_v=5,
            mat_index=1,
        )
    obj_bowl = pbr.new_sculpted_object(bpy, "BronzeBowl", bm_bowl, [mat_iron, mat_bronze], smooth=True, uv_scale=1.3)
    add_edge_split(obj_bowl, 52.0)

    # 3) EmberBed: glowing cracked obsidian-lava coal mound + angular coal chunks & bright ember peaks
    bm_em = bmesh.new()
    add_sculpted_rock(
        bm_em,
        (0.0, 0.0, 1.36),
        (0.41, 0.41, 0.16),
        subdivisions=2,
        crag_amp=0.18,
        seed=31,
        mat_index=0,
    )
    chunks = [
        (-0.20, -0.10, 1.46, (0.14, 0.11, 0.10), 33),
        (0.19, -0.09, 1.47, (0.13, 0.12, 0.09), 35),
        (0.04, 0.20, 1.46, (0.15, 0.11, 0.10), 37),
        (-0.14, 0.15, 1.45, (0.11, 0.10, 0.09), 39),
        (0.02, -0.19, 1.45, (0.12, 0.10, 0.09), 41),
        (0.14, 0.13, 1.45, (0.11, 0.09, 0.08), 43),
    ]
    for cx, cy, cz, csc, cseed in chunks:
        add_sculpted_rock(bm_em, (cx, cy, cz), csc, subdivisions=1, crag_amp=0.26, seed=cseed, mat_index=0)
    # Incandescent white-gold central ember core & jagged flame licks peaking at 1.65m
    add_cone(bm_em, 0.14, 0.015, 0.34, segments=6, loc=(0.0, 0.0, 1.54), mat_index=1)
    add_cone(bm_em, 0.09, 0.010, 0.25, segments=5, loc=(-0.10, -0.06, 1.51), rot=(0.14, -0.18, 0.3), mat_index=1)
    add_cone(bm_em, 0.09, 0.010, 0.24, segments=5, loc=(0.11, 0.05, 1.50), rot=(-0.12, 0.18, -0.4), mat_index=1)
    pbr.new_sculpted_object(bpy, "EmberBed", bm_em, [mat_coal, mat_peak], smooth=True, uv_scale=1.6)


# ---------------------------------------------------------------------------
# 4. prop-war-banner (4.20m)
#    Mandatory sub-meshes: IronPike, TatteredCloth, BannerCrest
# ---------------------------------------------------------------------------
def _banner_surface_y(x: float, z: float) -> float:
    """Deterministic wind-rippled cloth surface Y(x, z), strictly forward of pike (Y <= -0.065)."""
    # t = 0 at crossbar (z = 3.40), t = 1 at ragged tips (z = 0.86)
    t = max(0.0, min(1.0, (3.40 - z) / 2.54))
    # Gentle forward billow curve + diagonal wind ripple + vertical cloth drape folds
    billow = -0.072 - 0.115 * math.sin(t * math.pi * 0.85) - 0.045 * t
    ripple = 0.036 * t * math.sin(t * 7.2 + x * 3.1)
    fold = 0.018 * (0.25 + 0.75 * t) * math.cos(x * 13.5)
    return billow + ripple + fold


def build_prop_war_banner(bpy: Any) -> None:
    mat_iron = pbr.make_pbr_material(
        bpy,
        "BannerForgedIron",
        "hammered_dark_iron",
        tint_hex="#2E343A",
        tex_size=80,
        seed=401,
        normal_strength=0.52,
    )
    mat_cloth = pbr.make_pbr_material(
        bpy,
        "BannerCrimsonCloth",
        "oiled_walnut_leather",
        tint_hex="#84241A",
        tex_size=80,
        seed=407,
        roughness_scale=1.22,
        normal_strength=0.32,
    )
    mat_ochre = pbr.make_pbr_material(
        bpy,
        "BannerOchreTrim",
        "oiled_walnut_leather",
        tint_hex="#A86426",
        tex_size=80,
        seed=407,
        roughness_scale=1.22,
        normal_strength=0.32,
    )
    mat_gold = pbr.make_pbr_material(
        bpy,
        "BannerGoldCrest",
        "aged_bronze_filigree",
        tint_hex="#CCA03E",
        tex_size=64,
        seed=413,
        metallic=0.68,
        normal_strength=0.50,
    )

    # 1) IronPike: grounded hexagonal socket, collared shaft, crossbar w/ hanging rings & horned spearhead
    bm_pike = bmesh.new()
    # Heavy hexagonal ground anchor socket flush on z = 0
    add_lathe(
        bm_pike,
        [(0.23, 0.00), (0.21, 0.09), (0.14, 0.16), (0.09, 0.24), (0.055, 0.28)],
        segments=6,
        mat_index=0,
    )
    # Tapered forged-iron pike shaft
    add_cylinder_between(bm_pike, (0.0, 0.0, 0.24), (0.0, 0.0, 3.70), 0.044, 0.036, 10, 0)
    # Forged grip & decorative shaft collars
    for cz in (1.25, 2.35, 3.38):
        add_lathe(
            bm_pike,
            [(0.044, cz - 0.05), (0.062, cz), (0.044, cz + 0.05)],
            segments=8,
            mat_index=0,
        )
    # Heavy horizontal banner crossbar + spear finials
    add_cylinder_between(bm_pike, (-0.60, 0.0, 3.44), (0.60, 0.0, 3.44), 0.030, 0.030, 8, 0)
    for sx in (-1.0, 1.0):
        add_cone(
            bm_pike,
            0.050,
            0.006,
            0.18,
            segments=6,
            loc=(sx * 0.64, 0.0, 3.44),
            rot=(0.0, sx * math.pi * 0.5, 0.0),
        )
    # 4 iron hanging rings suspending the cloth forward of the crossbar (zero clipping!)
    for rx in (-0.42, -0.15, 0.15, 0.42):
        add_ring_link(bm_pike, (rx, -0.035, 3.41), 0.042, 0.042, 0.010, rot=(0.0, 0.0, math.pi * 0.5), seg_u=8, seg_v=5)
    # Horned gothic spearhead finial reaching z = 4.20
    add_lathe(
        bm_pike,
        [(0.045, 3.64), (0.092, 3.74), (0.072, 3.88), (0.006, 4.20)],
        segments=4,
        rot=(0.0, 0.0, math.pi * 0.25),
        scale_xy=(1.25, 0.55),
    )
    for sx in (-1.0, 1.0):
        add_swept_tube(
            bm_pike,
            [(sx * 0.04, 0.0, 3.66), (sx * 0.18, 0.0, 3.78), (sx * 0.26, 0.0, 4.02)],
            [0.034, 0.024, 0.006],
            segments=6,
        )
    obj_pike = pbr.new_sculpted_object(bpy, "IronPike", bm_pike, mat_iron, smooth=True, uv_scale=1.2)
    add_edge_split(obj_pike, 52.0)

    # 2) TatteredCloth: sculpted solid wind-rippled crimson banner w/ ochre border & forked tattered hem
    bm_cl = bmesh.new()
    # Grid of x-columns across [-1, +1] normalized width, with dense border columns for ochre trim!
    u_cols = [-1.0, -0.82, -0.58, -0.34, -0.14, 0.0, 0.14, 0.34, 0.58, 0.82, 1.0]
    n_u = len(u_cols)
    # Main body rows down to the deep fork notch (z = 3.40 -> 1.88)
    body_z = [3.40, 3.12, 2.82, 2.50, 2.18, 1.88]
    thick = 0.018

    def add_cloth_patch(
        grid_u: list[float],
        z_rows_fn: Callable[[float], list[float]],
        half_w_fn: Callable[[float], float],
        ochre_outer: bool = True,
    ) -> None:
        nu = len(grid_u)
        nz = len(z_rows_fn(grid_u[0]))
        tmp = bmesh.new()
        front: list[list[bmesh.types.BMVert]] = []
        back: list[list[bmesh.types.BMVert]] = []
        for r in range(nz):
            f_row: list[bmesh.types.BMVert] = []
            b_row: list[bmesh.types.BMVert] = []
            for c, u in enumerate(grid_u):
                zs = z_rows_fn(u)
                z = zs[r]
                x = u * half_w_fn(z)
                yc = _banner_surface_y(x, z)
                f_row.append(tmp.verts.new((x, yc - thick * 0.5, z)))
                b_row.append(tmp.verts.new((x, yc + thick * 0.5, z)))
            front.append(f_row)
            back.append(b_row)

        for r in range(nz - 1):
            for c in range(nu - 1):
                is_trim = ochre_outer and (c == 0 or c == nu - 2)
                mi = 1 if is_trim else 0
                try:
                    f1 = tmp.faces.new((front[r][c], front[r][c + 1], front[r + 1][c + 1], front[r + 1][c]))
                    f1.material_index = mi
                except ValueError:
                    pass
                try:
                    f2 = tmp.faces.new((back[r][c + 1], back[r][c], back[r + 1][c], back[r + 1][c + 1]))
                    f2.material_index = mi
                except ValueError:
                    pass
        # Seal perimeter edges (top, bottom, left, right) so solid mesh has zero backface holes
        for c in range(nu - 1):
            is_trim = ochre_outer and (c == 0 or c == nu - 2)
            mi = 1 if is_trim else 0
            for pair in [
                (back[0][c], back[0][c + 1], front[0][c + 1], front[0][c]),
                (front[-1][c], front[-1][c + 1], back[-1][c + 1], back[-1][c]),
            ]:
                try:
                    fe = tmp.faces.new(pair)
                    fe.material_index = mi
                except ValueError:
                    pass
        for r in range(nz - 1):
            for pair, mi in [
                ((front[r][0], front[r + 1][0], back[r + 1][0], back[r][0]), 1 if ochre_outer else 0),
                ((back[r][-1], back[r + 1][-1], front[r + 1][-1], front[r][-1]), 1 if ochre_outer else 0),
            ]:
                try:
                    fe = tmp.faces.new(pair)
                    fe.material_index = mi
                except ValueError:
                    pass
        merge_tmp(bm_cl, tmp, mat_index=None)

    def body_half_w(z: float) -> float:
        t = max(0.0, min(1.0, (3.40 - z) / 2.54))
        return 0.49 - 0.07 * t

    # Upper banner body
    add_cloth_patch(u_cols, lambda _u: body_z, body_half_w, ochre_outer=True)

    # Forked tattered swallowtail wings (left & right separate ragged tails below z = 1.88!)
    for side in (-1.0, 1.0):
        tail_u = [0.16, 0.38, 0.62, 0.82, 1.0] if side > 0 else [-1.0, -0.82, -0.62, -0.38, -0.16]

        def tail_z_fn(u: float, _side: float = side) -> list[float]:
            au = abs(u)
            # Jagged torn dagger swallowtail profile peaking around |u| = 0.68
            tip_z = 0.88 + 0.56 * abs(au - 0.66) + (0.10 if (au > 0.30 and au < 0.48) else 0.0)
            return [
                1.90,
                1.90 - (1.90 - tip_z) * 0.34,
                1.90 - (1.90 - tip_z) * 0.68,
                tip_z,
            ]

        add_cloth_patch(tail_u, tail_z_fn, body_half_w, ochre_outer=False)

    # Top leather/ochre suspension hem bar
    for i in range(n_u - 1):
        x0 = u_cols[i] * 0.49
        x1 = u_cols[i + 1] * 0.49
        y0 = _banner_surface_y(x0, 3.39)
        y1 = _banner_surface_y(x1, 3.39)
        add_cylinder_between(bm_cl, (x0, y0, 3.39), (x1, y1, 3.39), 0.020, 0.020, 6, mat_index=1)

    pbr.new_sculpted_object(bpy, "TatteredCloth", bm_cl, [mat_cloth, mat_ochre], smooth=True, uv_scale=0.52)

    # 3) BannerCrest: raised sculpted gold Sentinel emblem conforming cleanly to both sides of rippled cloth
    bm_cr = bmesh.new()
    for face_sign in (-1.0, 1.0):
        y_off = face_sign * (thick * 0.5 + 0.011)

        def crest_pt(x: float, z: float, _off: float = y_off) -> Vec3Tuple:
            return (x, _banner_surface_y(x, z) + _off, z)

        # Central Sentinel blade spine (segmented to follow cloth wave!)
        spine_zs = [2.26, 2.48, 2.70, 2.92, 3.12]
        add_swept_tube(
            bm_cr,
            [crest_pt(0.0, z) for z in spine_zs],
            [0.012, 0.032, 0.036, 0.038, 0.016],
            segments=6,
        )
        # Upper crossbar & angled Sentinel wings
        add_swept_tube(
            bm_cr,
            [crest_pt(-0.23, 2.86), crest_pt(-0.11, 2.88), crest_pt(0.0, 2.89), crest_pt(0.11, 2.88), crest_pt(0.23, 2.86)],
            [0.014, 0.028, 0.032, 0.028, 0.014],
            segments=6,
        )
        add_swept_tube(
            bm_cr,
            [crest_pt(-0.16, 2.58), crest_pt(0.0, 2.60), crest_pt(0.16, 2.58)],
            [0.014, 0.026, 0.014],
            segments=6,
        )
        for sx in (-1.0, 1.0):
            add_swept_tube(
                bm_cr,
                [crest_pt(sx * 0.08, 2.94), crest_pt(sx * 0.21, 2.78), crest_pt(sx * 0.14, 2.52)],
                [0.022, 0.026, 0.014],
                segments=6,
            )
    obj_cr = pbr.new_sculpted_object(bpy, "BannerCrest", bm_cr, mat_gold, smooth=True, uv_scale=1.5)
    add_edge_split(obj_cr, 55.0)


# ---------------------------------------------------------------------------
# 5. slayer-diorama (2.35m — Heroic Title Screen Centerpiece, ref-01 & ref-02!)
#    Mandatory sub-meshes: MudSkullPlinth, PraetorArmor, SlayerHelmet,
#                          FurCape, DioramaShield, DioramaFlail
# ---------------------------------------------------------------------------
def build_slayer_diorama(bpy: Any) -> None:
    # 8 PBR materials (sharing normal/roughness maps cleanly to keep .glb crisp & well <= 500 KB)
    mat_olive = pbr.make_pbr_material(
        bpy,
        "SlayerPraetorOlive",
        "weathered_olive_armor",
        tint_hex="#4A5832",
        tex_size=80,
        seed=501,
        normal_strength=0.38,
    )
    mat_gunmetal = pbr.make_pbr_material(
        bpy,
        "SlayerGunmetal",
        "hammered_dark_iron",
        tint_hex="#4B535E",
        tex_size=64,
        seed=507,
        metallic=0.84,
        normal_strength=0.42,
    )
    mat_steel = pbr.make_pbr_material(
        bpy,
        "SlayerSteelSpikes",
        "hammered_dark_iron",
        tint_hex="#A2ACB6",
        tex_size=64,
        seed=507,
        metallic=0.94,
        roughness_scale=0.68,
        normal_strength=0.36,
    )
    mat_bronze = pbr.make_pbr_material(
        bpy,
        "SlayerBronzeTrim",
        "aged_bronze_filigree",
        tint_hex="#8E6636",
        tex_size=64,
        seed=513,
        normal_strength=0.55,
    )
    mat_crimson = pbr.make_pbr_material(
        bpy,
        "SlayerCrimsonCore",
        "glowing_plasma_acid",
        tint_hex="#C92A1D",
        emission_hex="#E63522",
        emission_strength=2.4,
        tex_size=64,
        seed=519,
    )
    mat_fur = pbr.make_pbr_material(
        bpy,
        "SlayerFurCape",
        "oiled_walnut_leather",
        tint_hex="#181617",
        tex_size=80,
        seed=523,
        roughness_scale=1.22,
        normal_strength=0.78,
    )
    mat_crag = pbr.make_pbr_material(
        bpy,
        "DioramaBasaltCrag",
        "scarred_demon_skin",
        tint_hex="#2A2728",
        tex_size=64,
        seed=529,
        roughness_scale=0.96,
        normal_strength=0.85,
    )
    mat_skull = pbr.make_pbr_material(
        bpy,
        "DioramaBoneSkull",
        "scarred_demon_skin",
        tint_hex="#AFA08A",
        tex_size=64,
        seed=529,
        roughness_scale=0.96,
        normal_strength=0.55,
    )

    # 1) MudSkullPlinth: jagged dark wet basalt rock crag flush on z = 0 studded with 4 sculpted skulls
    bm_pl = bmesh.new()
    # Main tiered rocky crag platform (higher step under left boot +X, lower shelf under right boot -X)
    add_sculpted_rock(
        bm_pl,
        (0.0, 0.02, 0.14),
        (0.84, 0.72, 0.22),
        subdivisions=2,
        crag_amp=0.18,
        seed=51,
        flatten_bottom_z=0.0,
        mat_index=0,
    )
    # Raised rock step under Slayer's left boot (+X) matching ref-01 conquering stance
    add_sculpted_rock(
        bm_pl,
        (0.28, -0.06, 0.21),
        (0.38, 0.34, 0.16),
        rot=(0.0, 0.0, 0.3),
        subdivisions=1,
        crag_amp=0.22,
        seed=53,
        flatten_bottom_z=0.0,
        mat_index=0,
    )
    # Surrounding jagged basalt outcrops (faceted subdivisions=1 reads as chiseled volcanic rock!)
    outcrops = [
        (-0.54, -0.24, 0.14, (0.34, 0.28, 0.18), (0.0, 0.12, -0.4), 55),
        (0.56, -0.22, 0.16, (0.32, 0.26, 0.19), (0.0, -0.14, 0.5), 57),
        (0.04, 0.42, 0.19, (0.50, 0.30, 0.21), (0.10, 0.0, 0.1), 59),
        (-0.38, 0.34, 0.16, (0.32, 0.26, 0.17), (0.0, 0.0, -0.6), 61),
    ]
    for rx, ry, rz, rsc, rrot, rseed in outcrops:
        add_sculpted_rock(
            bm_pl, (rx, ry, rz), rsc, rrot, subdivisions=1, crag_amp=0.26, seed=rseed, flatten_bottom_z=0.0, mat_index=0
        )
    # 4 sculpted bone skulls embedded dramatically around the crag foreground (ref-01!)
    skulls = [
        (0.16, -0.54, 0.23, 1.15, (0.14, 0.08, -0.18)),  # Hero foreground skull near left boot!
        (-0.34, -0.50, 0.20, 0.96, (0.22, -0.14, 0.42)),
        (0.50, -0.36, 0.23, 0.92, (0.10, 0.18, -0.78)),
        (-0.62, -0.02, 0.20, 0.88, (0.18, -0.20, 0.95)),
    ]
    for sx, sy, sz, ssc, srot in skulls:
        add_sculpted_skull(bm_pl, (sx, sy, sz), scale=ssc, rot=srot, mat_index=1)
    obj_pl = pbr.new_sculpted_object(bpy, "MudSkullPlinth", bm_pl, [mat_crag, mat_skull], smooth=True, uv_scale=1.1)
    add_edge_split(obj_pl, 50.0)

    # Stance base reference
    z0 = 0.24

    # 2) PraetorArmor: heroic sculpted olive-iron armor, anatomical torso, layered spiked pauldrons & greaves
    bm_arm = bmesh.new()
    # Materials for PraetorArmor: 0=olive, 1=gunmetal, 2=steel, 3=bronze, 4=crimson, 5=fur(dark under/tasset)

    # --- A. Wide conquering legs, muscular greaves, winged knee guards & armored sabatons ---
    # Right leg (-X, planted slightly lower on z0) & Left leg (+X, stepped higher on rock ledge z0 + 0.05)
    leg_specs = [
        (-1.0, -0.24, -0.04, z0 + 0.00, 0.16),   # Right leg (-X)
        (1.0, 0.25, -0.09, z0 + 0.05, -0.18),    # Left leg (+X, stepped up & out)
    ]
    for side, fx, fy, fz, toe_yaw in leg_specs:
        # Sculpted armored sabaton boot (lofted multi-section toe-cap + ankle collar + lugged sole)
        boot_rings: list[list[Vector]] = []
        boot_sections = [
            (0.02, -0.19, 0.072, 0.036, 0.038),
            (0.05, -0.12, 0.092, 0.064, 0.066),
            (0.06, -0.02, 0.098, 0.078, 0.080),
            (0.05, 0.08, 0.088, 0.072, 0.074),
            (0.04, 0.13, 0.068, 0.052, 0.054),
        ]
        cy_rot = Matrix.Rotation(toe_yaw, 4, "Z")
        for _bz_off, by, bw, bh_top, _unused in boot_sections:
            ring: list[Vector] = []
            for k in range(8):
                a = (2.0 * math.pi * k) / 8.0
                px_l = math.cos(a) * bw
                pz_l = max(0.0, math.sin(a) * bh_top + bh_top * 0.55)
                p = cy_rot @ Vector((px_l, by, pz_l)) + Vector((fx, fy, fz))
                ring.append(p)
            boot_rings.append(ring)
        add_loft_rings(bm_arm, boot_rings, mat_index=1)
        # Toe armor cap ridge (olive)
        add_blob(bm_arm, (fx, fy - 0.11, fz + 0.07), (0.078, 0.088, 0.048), rot=(0.15, 0.0, toe_yaw), subdivisions=1, mat_index=0)

        # Muscular flared greave (lofted anatomical shin & calf armor)
        knee_x = fx + side * 0.03
        knee_y = fy - 0.05
        knee_z = fz + 0.50
        hip_x = side * 0.165
        hip_y = 0.0
        hip_z = z0 + 0.94

        add_swept_tube(
            bm_arm,
            [
                (fx, fy, fz + 0.09),
                (fx + side * 0.01, fy - 0.02, fz + 0.24),
                (fx + side * 0.02, fy - 0.03, fz + 0.39),
                (knee_x, knee_y, knee_z),
            ],
            [(0.092, 0.100), (0.116, 0.128), (0.124, 0.138), (0.112, 0.120)],
            segments=10,
            mat_index=0,
        )
        # Raised front shin armor ridge & 3 outer greave spikes (ref-01!)
        add_swept_tube(
            bm_arm,
            [(fx, fy - 0.10, fz + 0.14), (knee_x, knee_y - 0.12, knee_z - 0.04)],
            [(0.046, 0.036), (0.058, 0.042)],
            segments=6,
            mat_index=1,
        )
        for sp_i in range(3):
            sp_z = fz + 0.22 + sp_i * 0.095
            add_cone(
                bm_arm,
                0.018,
                0.003,
                0.082,
                segments=5,
                loc=(fx + side * 0.135, fy - 0.02, sp_z),
                rot=(0.0, side * 1.15, 0.0),
                mat_index=2,
            )
        # Sculpted beveled knee-cop guard
        add_blob(
            bm_arm,
            (knee_x, knee_y - 0.105, knee_z + 0.01),
            (0.096, 0.068, 0.108),
            rot=(0.12, 0.0, toe_yaw * 0.5),
            subdivisions=2,
            mat_index=1,
        )
        # Thick armored thigh cuisse tapering powerfully into hip
        add_swept_tube(
            bm_arm,
            [
                (knee_x, knee_y, knee_z + 0.02),
                ((knee_x + hip_x) * 0.5 + side * 0.02, knee_y * 0.5 - 0.02, (knee_z + hip_z) * 0.5),
                (hip_x, hip_y, hip_z),
            ],
            [(0.114, 0.122), (0.134, 0.144), (0.138, 0.142)],
            segments=10,
            mat_index=0,
        )

    # --- B. Heavy war-belt, bronze buckle, hip armor plates & draped tattered loin tasset ---
    # Pelvis / armored under-suit core
    add_lathe(
        bm_arm,
        [
            (0.22, z0 + 0.88),
            (0.25, z0 + 0.96),
            (0.24, z0 + 1.06),
            (0.21, z0 + 1.12),
        ],
        segments=12,
        scale_xy=(1.08, 0.72),
        mat_index=1,
    )
    # Chunky segmented leather/iron belt pouches + bronze centerpiece buckle
    add_lathe(
        bm_arm,
        [(0.255, z0 + 0.97), (0.268, z0 + 1.01), (0.268, z0 + 1.06), (0.252, z0 + 1.08)],
        segments=12,
        scale_xy=(1.08, 0.76),
        mat_index=1,
    )
    add_box(bm_arm, (0.12, 0.075, 0.10), loc=(0.0, -0.20, z0 + 1.03), bevel=0.018, mat_index=3)
    for sx in (-1.0, 1.0):
        add_box(bm_arm, (0.10, 0.09, 0.11), loc=(sx * 0.19, -0.14, z0 + 1.02), rot=(0.0, 0.0, sx * -0.45), bevel=0.015, mat_index=5)
    # Tattered loincloth tasset hanging between the muscular thighs (ref-01!)
    tasset_rings: list[list[Vector]] = []
    for k, (tz, tw, ty) in enumerate([
        (z0 + 0.98, 0.11, -0.19),
        (z0 + 0.84, 0.125, -0.205),
        (z0 + 0.68, 0.115, -0.195),
        (z0 + 0.52, 0.075, -0.180),
    ]):
        tasset_rings.append([
            Vector((-tw, ty - 0.018, tz)),
            Vector((0.0, ty - 0.028, tz)),
            Vector((tw, ty - 0.018, tz)),
            Vector((tw, ty + 0.014, tz)),
            Vector((-tw, ty + 0.014, tz)),
        ])
    add_loft_rings(bm_arm, tasset_rings, mat_index=5)

    # --- C. Sculpted anatomical V-taper ribbed abdomen & layered olive-iron chestplate ---
    # Ribbed dark-iron armored abdomen
    for ab_i, abz in enumerate((z0 + 1.10, z0 + 1.18, z0 + 1.26)):
        w_ab = 0.21 + ab_i * 0.022
        add_lathe(
            bm_arm,
            [(w_ab * 0.94, abz - 0.036), (w_ab, abz), (w_ab * 0.96, abz + 0.036)],
            segments=12,
            scale_xy=(1.12, 0.72),
            mat_index=1,
        )
    # Anatomical sculpted olive-drab breastplate (lofted broad-shouldered V-taper cuirass!)
    chest_rings: list[list[Vector]] = []
    chest_levels = [
        (z0 + 1.24, 0.25, 0.17, -0.01),
        (z0 + 1.36, 0.31, 0.21, -0.025),
        (z0 + 1.50, 0.34, 0.22, -0.020),
        (z0 + 1.63, 0.31, 0.19, 0.00),
        (z0 + 1.70, 0.21, 0.15, 0.01),
    ]
    for cz, rx, ry, cy in chest_levels:
        ring: list[Vector] = []
        for s in range(14):
            a = (2.0 * math.pi * s) / 14.0
            ca, sa = math.cos(a), math.sin(a)
            # Sculpted pectoral ridge bulge on front (-Y) and broad trapezius back (+Y)
            pect_push = 0.025 * max(0.0, -sa) * (1.0 - 0.45 * abs(ca)) if cz > z0 + 1.34 else 0.0
            ring.append(Vector((ca * rx, cy + sa * ry - pect_push, cz)))
        chest_rings.append(ring)
    add_loft_rings(bm_arm, chest_rings, mat_index=0)

    # Sculpted overlapping olive-iron pectoral armor plates + central sternum bridge
    for side in (-1.0, 1.0):
        add_blob(
            bm_arm,
            (side * 0.145, -0.185, z0 + 1.48),
            (0.145, 0.075, 0.125),
            rot=(0.14, side * -0.10, side * 0.20),
            subdivisions=2,
            mat_index=0,
        )
        # Diagonal gunmetal shoulder harness straps crossing chest (ref-02!)
        add_swept_tube(
            bm_arm,
            [(side * 0.18, -0.20, z0 + 1.62), (side * 0.24, -0.14, z0 + 1.46), (side * 0.22, -0.12, z0 + 1.26)],
            [(0.028, 0.022)] * 3,
            segments=6,
            mat_index=1,
        )
    # Bolted steel U-shaped collar gorget framing the neck (ref-02!)
    add_lathe(
        bm_arm,
        [(0.185, z0 + 1.63), (0.205, z0 + 1.67), (0.195, z0 + 1.72), (0.150, z0 + 1.72)],
        segments=14,
        loc=(0.0, -0.02, 0.0),
        scale_xy=(1.08, 0.94),
        mat_index=1,
    )
    # Iconic recessed glowing crimson chest core on left pectoral (+X, ref-02!)
    add_cone(
        bm_arm,
        0.056,
        0.048,
        0.050,
        segments=12,
        loc=(0.145, -0.238, z0 + 1.47),
        rot=(math.pi * 0.5, 0.0, -0.20),
        mat_index=1,
    )
    add_blob(bm_arm, (0.148, -0.256, z0 + 1.47), (0.036, 0.024, 0.036), subdivisions=2, mat_index=4)

    # --- D. Massive Tiered Spiked Heavy Pauldrons (ref-01 & ref-02!) ---
    for side in (-1.0, 1.0):
        px = side * 0.40
        pz = z0 + 1.58
        # Curved main olive pauldron dome
        add_blob(
            bm_arm,
            (px, -0.02, pz),
            (0.205, 0.205, 0.175),
            rot=(0.0, side * 0.22, 0.0),
            subdivisions=2,
            mat_index=0,
        )
        # Second lower tiered olive pauldron lames overlapping upper arm
        add_blob(
            bm_arm,
            (px + side * 0.045, -0.02, pz - 0.105),
            (0.168, 0.175, 0.088),
            rot=(0.0, side * 0.28, 0.0),
            subdivisions=2,
            mat_index=0,
        )
        # Fluted raised steel collar crest guard along inner shoulder rim (iconic ref-02 left/right detail!)
        crest_h = 0.095 if side > 0 else 0.068
        add_swept_tube(
            bm_arm,
            [
                (px - side * 0.06, -0.15, pz + 0.08),
                (px - side * 0.08, -0.02, pz + 0.15 + crest_h * 0.4),
                (px - side * 0.06, 0.13, pz + 0.08),
            ],
            [(0.038, crest_h * 0.55), (0.044, crest_h * 0.72), (0.038, crest_h * 0.52)],
            segments=6,
            mat_index=1,
        )
        # Lower riveted gunmetal rim strip
        add_swept_tube(
            bm_arm,
            [
                (px + side * 0.10, -0.15, pz - 0.13),
                (px + side * 0.18, -0.02, pz - 0.15),
                (px + side * 0.10, 0.13, pz - 0.13),
            ],
            [0.026, 0.030, 0.026],
            segments=6,
            mat_index=1,
        )
        # 6 bold steel spikes studding each rounded pauldron dome in 2 rows (ref-02!)
        for row_y in (-0.075, 0.070):
            for col in range(3):
                ang = 0.24 + col * 0.40
                sx_sp = px + side * (0.145 + col * 0.032)
                sz_sp = pz + 0.125 - col * 0.062
                add_cone(
                    bm_arm,
                    0.021,
                    0.002,
                    0.098,
                    segments=5,
                    loc=(sx_sp, row_y, sz_sp),
                    rot=(0.0, side * ang, 0.0),
                    mat_index=2,
                )

    # --- E. Muscular Armored Arms & Spiked Forearm Gauntlets ---
    # Right arm (-X, viewer's left): angled powerfully outward gripping the Flail
    add_swept_tube(
        bm_arm,
        [(-0.40, -0.02, z0 + 1.48), (-0.49, -0.05, z0 + 1.24), (-0.54, -0.10, z0 + 1.06)],
        [(0.102, 0.098), (0.098, 0.094), (0.088, 0.086)],
        segments=10,
        mat_index=1,
    )
    # Heavy flared spiked gunmetal right vambrace/gauntlet (ref-01!)
    add_swept_tube(
        bm_arm,
        [(-0.54, -0.10, z0 + 1.06), (-0.58, -0.15, z0 + 0.91), (-0.57, -0.18, z0 + 0.78)],
        [(0.100, 0.096), (0.094, 0.092), (0.076, 0.076)],
        segments=10,
        mat_index=1,
    )
    for g_i in range(3):
        add_cone(
            bm_arm,
            0.016,
            0.002,
            0.075,
            segments=5,
            loc=(-0.66, -0.13 - g_i * 0.02, z0 + 1.02 - g_i * 0.085),
            rot=(0.0, -1.25, 0.0),
            mat_index=2,
        )
    # Clenched armored right fist gripping flail haft
    add_blob(bm_arm, (-0.56, -0.19, z0 + 0.75), (0.072, 0.078, 0.072), subdivisions=2, mat_index=1)

    # Left arm (+X, viewer's right): raised forward-outward carrying the Shield Saw
    add_swept_tube(
        bm_arm,
        [(0.40, -0.02, z0 + 1.48), (0.50, -0.06, z0 + 1.24), (0.48, -0.22, z0 + 1.15)],
        [(0.102, 0.098), (0.098, 0.094), (0.090, 0.086)],
        segments=10,
        mat_index=1,
    )
    add_blob(bm_arm, (0.46, -0.25, z0 + 1.15), (0.072, 0.076, 0.072), subdivisions=1, mat_index=1)

    obj_arm = pbr.new_sculpted_object(
        bpy,
        "PraetorArmor",
        bm_arm,
        [mat_olive, mat_gunmetal, mat_steel, mat_bronze, mat_crimson, mat_fur],
        smooth=True,
        uv_scale=2.2,
    )
    add_edge_split(obj_arm, 58.0)

    # 3) SlayerHelmet: sculpted visored Praetor-medieval helm w/ olive dome, toothed gunmetal brow,
    #    curved obsidian T-visor, ribbed respirator chin-guard & 3 dorsal crest spikes (ref-02!)
    bm_hlm = bmesh.new()
    hz = z0 + 1.84
    # Tapered olive-drab skullcap cranium (mat_index=0)
    add_lathe(
        bm_hlm,
        [
            (0.118, hz - 0.12),
            (0.154, hz - 0.02),
            (0.158, hz + 0.07),
            (0.132, hz + 0.145),
            (0.072, hz + 0.178),
            (0.015, hz + 0.184),
        ],
        segments=14,
        loc=(0.0, -0.03, 0.0),
        scale_xy=(0.98, 1.14),
        mat_index=0,
    )
    # Raised dorsal spine crest ridge + forehead air intake vent
    add_box(bm_hlm, (0.078, 0.24, 0.045), loc=(0.0, -0.01, hz + 0.165), bevel=0.012, mat_index=0)
    add_box(bm_hlm, (0.086, 0.052, 0.038), loc=(0.0, -0.158, hz + 0.128), rot=(0.35, 0.0, 0.0), bevel=0.008, mat_index=1)
    # Forged gunmetal brow-crown arching menacingly over visor (mat_index=1)
    add_swept_tube(
        bm_hlm,
        [
            (-0.145, -0.09, hz + 0.055),
            (-0.085, -0.175, hz + 0.078),
            (0.0, -0.198, hz + 0.062),
            (0.085, -0.175, hz + 0.078),
            (0.145, -0.09, hz + 0.055),
        ],
        [0.028, 0.036, 0.042, 0.036, 0.028],
        segments=6,
        mat_index=1,
    )
    # Sculpted cheek armor mandibles & ribbed respirator chin-guard (ref-02!)
    for side in (-1.0, 1.0):
        add_swept_tube(
            bm_hlm,
            [
                (side * 0.138, -0.09, hz + 0.04),
                (side * 0.128, -0.155, hz - 0.04),
                (side * 0.068, -0.185, hz - 0.115),
            ],
            [0.034, 0.040, 0.036],
            segments=6,
            mat_index=1,
        )
    add_blob(bm_hlm, (0.0, -0.175, hz - 0.088), (0.082, 0.062, 0.064), rot=(0.20, 0.0, 0.0), subdivisions=2, mat_index=1)
    # 3 horizontal steel respirator grille slats on chin-guard
    for rz_off in (-0.110, -0.086, -0.062):
        add_box(bm_hlm, (0.105, 0.032, 0.013), loc=(0.0, -0.214, hz + rz_off), bevel=0.003, mat_index=2)
    # Curved dark obsidian T-visor recessed cleanly beneath the brow-crown (mat_index=3)
    add_swept_tube(
        bm_hlm,
        [
            (-0.125, -0.11, hz + 0.010),
            (-0.065, -0.176, hz + 0.012),
            (0.0, -0.190, hz + 0.002),
            (0.065, -0.176, hz + 0.012),
            (0.125, -0.11, hz + 0.010),
        ],
        [0.026, 0.034, 0.032, 0.034, 0.026],
        segments=6,
        mat_index=3,
    )
    # 3 iconic helmet crest spikes along dorsal spine (ref-02!)
    for sy, sz, sp_rot in [(-0.075, hz + 0.205, 0.18), (0.012, hz + 0.214, 0.05), (0.095, hz + 0.192, -0.18)]:
        add_cone(
            bm_hlm,
            0.017,
            0.002,
            0.068,
            segments=5,
            loc=(0.0, sy, sz),
            rot=(sp_rot, 0.0, 0.0),
            mat_index=2,
        )
    # Slight menacing hero head pitch (+7 deg down-forward, -6 deg turn)
    hlm_pivot = Vector((0.0, -0.03, hz))
    hlm_xform = (
        Matrix.Translation(hlm_pivot)
        @ Euler((math.radians(-7.0), 0.0, math.radians(-6.0)), "XYZ").to_matrix().to_4x4()
        @ Matrix.Translation(-hlm_pivot)
    )
    bmesh.ops.transform(bm_hlm, matrix=hlm_xform, verts=bm_hlm.verts)
    obj_hlm = pbr.new_sculpted_object(
        bpy, "SlayerHelmet", bm_hlm, [mat_olive, mat_gunmetal, mat_steel, mat_fur], smooth=True, uv_scale=2.0
    )
    add_edge_split(obj_hlm, 54.0)

    # 4) FurCape: voluminous shaggy dark fur shoulder mantle + flowing sculpted cloth-fold war-cape (ref-01/02!)
    bm_cape = bmesh.new()
    # Shaggy beast-fur mantle curving thickly behind neck and cascading over both shoulders
    mantle_pts = [
        (-0.46, 0.06, z0 + 1.60),
        (-0.30, 0.13, z0 + 1.72),
        (-0.10, 0.18, z0 + 1.77),
        (0.12, 0.18, z0 + 1.78),
        (0.32, 0.12, z0 + 1.74),
        (0.46, 0.05, z0 + 1.62),
    ]
    add_swept_tube(
        bm_cape,
        mantle_pts,
        [(0.11, 0.10), (0.14, 0.13), (0.16, 0.15), (0.17, 0.16), (0.15, 0.14), (0.11, 0.10)],
        segments=10,
        mat_index=0,
    )
    # 11 sculpted shaggy fur-tuft locks flaring up behind the neck & pauldrons (ref-02 iconic fur silhouette!)
    for i in range(11):
        t = i / 10.0
        ang_m = lerp_f(-1.25, 1.25, t)
        fx_t = math.sin(ang_m) * 0.44
        fy_t = 0.09 + math.cos(ang_m) * 0.14
        fz_t = z0 + 1.67 + 0.14 * math.cos(ang_m * 0.9) + (0.04 if i > 5 else 0.0)
        add_cone(
            bm_cape,
            0.068,
            0.008,
            0.22 + 0.05 * ((i * 3) % 3),
            segments=5,
            loc=(fx_t, fy_t, fz_t),
            rot=(-0.48, ang_m * 0.65, 0.0),
            mat_index=0,
        )

    # Flowing sculpted ragged war-cape (solid double-sided lofted cloth mesh w/ deep sinusoidal folds!)
    cape_u = [-1.0, -0.78, -0.55, -0.32, -0.10, 0.10, 0.32, 0.55, 0.78, 1.0]
    cape_v = [0.0, 0.16, 0.34, 0.52, 0.70, 0.86, 1.0]
    n_cu = len(cape_u)
    n_cv = len(cape_v)
    cape_thick = 0.032

    tmp_c = bmesh.new()
    c_front: list[list[bmesh.types.BMVert]] = []
    c_back: list[list[bmesh.types.BMVert]] = []
    for r, v in enumerate(cape_v):
        f_row: list[bmesh.types.BMVert] = []
        b_row: list[bmesh.types.BMVert] = []
        # Cape flares wider as it falls from shoulders (0.34m) to boots (0.54m), gentle sweep toward -X
        half_w = 0.34 + 0.21 * (v**0.85)
        wind_x = -0.08 * (v**1.3)
        for c, u in enumerate(cape_u):
            # Ragged jagged torn hem height variation at bottom (v -> 1.0)
            hem_jag = 0.14 * abs(math.sin(u * 4.7 + 0.6)) + 0.06 * math.cos(u * 8.2)
            z_bottom = z0 + 0.06 + hem_jag
            z = (z0 + 1.64) * (1.0 - v) + z_bottom * v
            x = u * half_w + wind_x
            # Wrap slightly around outer shoulders/flanks + deep vertical sculpted cloth folds!
            wrap_y = -0.12 * (u * u) * (1.0 - 0.55 * v)
            fold_y = (0.015 + 0.058 * v) * math.cos(u * math.pi * 3.5 + v * 1.1)
            base_y = 0.21 + 0.22 * v + wrap_y + fold_y
            f_row.append(tmp_c.verts.new((x, base_y - cape_thick * 0.5, z)))
            b_row.append(tmp_c.verts.new((x, base_y + cape_thick * 0.5, z)))
        c_front.append(f_row)
        c_back.append(b_row)

    for r in range(n_cv - 1):
        for c in range(n_cu - 1):
            try:
                tmp_c.faces.new((c_front[r][c], c_front[r][c + 1], c_front[r + 1][c + 1], c_front[r + 1][c]))
            except ValueError:
                pass
            try:
                tmp_c.faces.new((c_back[r][c + 1], c_back[r][c], c_back[r + 1][c], c_back[r + 1][c + 1]))
            except ValueError:
                pass
    # Seal cape perimeter edges cleanly
    for c in range(n_cu - 1):
        for pair in [
            (c_back[0][c], c_back[0][c + 1], c_front[0][c + 1], c_front[0][c]),
            (c_front[-1][c], c_front[-1][c + 1], c_back[-1][c + 1], c_back[-1][c]),
        ]:
            try:
                tmp_c.faces.new(pair)
            except ValueError:
                pass
    for r in range(n_cv - 1):
        for pair in [
            (c_front[r][0], c_front[r + 1][0], c_back[r + 1][0], c_back[r][0]),
            (c_back[r][-1], c_back[r + 1][-1], c_front[r + 1][-1], c_front[r][-1]),
        ]:
            try:
                tmp_c.faces.new(pair)
            except ValueError:
                pass
    merge_tmp(bm_cape, tmp_c, mat_index=0)
    pbr.new_sculpted_object(bpy, "FurCape", bm_cape, mat_fur, smooth=True, uv_scale=1.6)

    # 5) DioramaShield: sculpted curved serrated Shield Saw on left arm (+X) w/ crimson Slayer's Mark & hooked teeth
    tmp_sh = bmesh.new()
    # Smooth convex olive-iron steel shield dome facing -Y (lathed around Y by rotating -90 deg X!)
    # Profile in (r, z_local) rotated +90 deg around X so +Z -> -Y (front face!)
    dome_profile = [
        (0.01, 0.105),
        (0.11, 0.098),
        (0.22, 0.080),
        (0.32, 0.052),
        (0.375, 0.024),
        (0.382, 0.002),
        (0.355, -0.022),
        (0.18, -0.025),
        (0.01, -0.020),
    ]
    add_lathe(tmp_sh, dome_profile, segments=20, rot=(math.pi * 0.5, 0.0, 0.0), mat_index=0)
    # Beveled aged-bronze & gunmetal outer collar rim
    add_lathe(
        tmp_sh,
        [
            (0.352, 0.036),
            (0.395, 0.026),
            (0.415, 0.005),
            (0.405, -0.024),
            (0.360, -0.028),
        ],
        segments=20,
        rot=(math.pi * 0.5, 0.0, 0.0),
        mat_index=1,
    )
    # 4 radial steel clasp brackets gripping the beveled rim + 8 rivet studs (ref-01 & ref-05!)
    for i in range(4):
        a = (math.pi * 0.5 * i) + math.pi * 0.25
        ca, sa = math.cos(a), math.sin(a)
        add_box(
            tmp_sh,
            (0.11, 0.052, 0.044),
            loc=(ca * 0.365, -0.026, sa * 0.365),
            rot=(0.0, -a, 0.0),
            bevel=0.008,
            mat_index=2,
        )
    for i in range(8):
        a = (2.0 * math.pi * i) / 8.0
        add_blob(
            tmp_sh,
            (math.cos(a) * 0.382, -0.032, math.sin(a) * 0.382),
            (0.015, 0.014, 0.015),
            subdivisions=1,
            mat_index=2,
        )
    # Embossed glowing crimson Slayer's Mark relief centered on the convex dome front (-Y)
    add_box(tmp_sh, (0.028, 0.032, 0.22), loc=(0.0, -0.102, 0.0), bevel=0.005, mat_index=3)
    add_box(tmp_sh, (0.165, 0.032, 0.026), loc=(0.0, -0.100, 0.050), bevel=0.005, mat_index=3)
    add_box(tmp_sh, (0.024, 0.032, 0.115), loc=(-0.072, -0.098, 0.010), rot=(0.0, 0.44, 0.0), bevel=0.004, mat_index=3)
    add_box(tmp_sh, (0.024, 0.032, 0.115), loc=(0.072, -0.098, 0.010), rot=(0.0, -0.44, 0.0), bevel=0.004, mat_index=3)
    add_box(tmp_sh, (0.088, 0.030, 0.022), loc=(0.0, -0.098, -0.046), bevel=0.004, mat_index=3)
    # 10 hooked curved steel saw-blade teeth arrayed around perimeter (ref-01 & ref-05!)
    for i in range(10):
        a = (2.0 * math.pi * i) / 10.0
        add_curved_saw_tooth(
            tmp_sh,
            inner_r=0.398,
            outer_r=0.505,
            angle=a,
            angular_base=0.22,
            hook_sweep=0.30,
            half_thick=0.013,
            mat_index=2,
        )
    # Rear dark-iron forearm harness straps
    add_box(tmp_sh, (0.24, 0.06, 0.09), loc=(0.0, 0.035, 0.0), bevel=0.012, mat_index=4)

    # Pose angled heroically ~36 deg toward viewer on Slayer's left forearm (+X, matching ref-01!)
    sh_xform = (
        Matrix.Translation(Vector((0.52, -0.23, z0 + 1.24)))
        @ Euler((math.radians(8.0), math.radians(-10.0), math.radians(38.0)), "XYZ").to_matrix().to_4x4()
    )
    bmesh.ops.transform(tmp_sh, matrix=sh_xform, verts=tmp_sh.verts)
    bm_sh = bmesh.new()
    merge_tmp(bm_sh, tmp_sh, mat_index=None)
    obj_sh = pbr.new_sculpted_object(
        bpy,
        "DioramaShield",
        bm_sh,
        [mat_olive, mat_bronze, mat_steel, mat_crimson, mat_gunmetal],
        smooth=True,
        uv_scale=2.3,
    )
    add_edge_split(obj_sh, 50.0)

    # 6) DioramaFlail: heavy spiked iron Flail hanging menacingly from right gauntlet (-X) onto crag (ref-01!)
    bm_fl = bmesh.new()
    # Forged ribbed iron haft gripped in right fist + pommel spike
    add_cylinder_between(bm_fl, (-0.50, -0.14, z0 + 0.87), (-0.66, -0.24, z0 + 0.62), 0.025, 0.029, 10, mat_index=0)
    add_cone(
        bm_fl,
        0.036,
        0.005,
        0.09,
        segments=6,
        loc=(-0.47, -0.12, z0 + 0.91),
        rot=(-0.55, 0.45, 0.0),
        mat_index=1,
    )
    add_blob(bm_fl, (-0.66, -0.24, z0 + 0.61), (0.044, 0.044, 0.044), subdivisions=1, mat_index=2)
    # 6 interlocking oval forged-iron chain links hanging straight down to the basalt rock crag
    for i in range(6):
        cz = z0 + 0.56 - i * 0.070
        add_ring_link(
            bm_fl,
            (-0.66 + i * 0.006, -0.24, cz),
            0.024,
            0.044,
            0.009,
            rot=(0.0, 0.0, 0.0 if (i % 2 == 0) else math.pi * 0.5),
            seg_u=10,
            seg_v=5,
            mat_index=0,
        )
    # Heavy spiked iron morningstar sphere resting beside right boot on the basalt crag
    fc = Vector((-0.62, -0.24, z0 + 0.14))
    add_blob(bm_fl, tuple(fc), (0.120, 0.120, 0.120), subdivisions=2, mat_index=0)
    # Bronze equatorial band around morningstar head
    add_lathe(
        bm_fl,
        [(0.122, -0.020), (0.130, 0.0), (0.122, 0.020)],
        segments=12,
        loc=tuple(fc),
        mat_index=2,
    )
    # 12 sharp flanged steel spikes radiating from morningstar head
    spike_dirs = [
        (1.0, 0.0, 0.0),
        (-1.0, 0.0, 0.0),
        (0.0, -1.0, 0.0),
        (0.0, 1.0, 0.0),
        (0.0, 0.0, 1.0),
        (0.7, -0.7, 0.55),
        (-0.7, -0.7, 0.55),
        (0.7, 0.7, 0.55),
        (-0.7, 0.7, 0.55),
        (0.65, -0.65, -0.35),
        (-0.65, -0.65, -0.35),
        (0.0, -0.85, 0.52),
    ]
    for dx, dy, dz in spike_dirs:
        d = Vector((dx, dy, dz)).normalized()
        add_cylinder_between(bm_fl, tuple(fc + d * 0.105), tuple(fc + d * 0.215), 0.024, 0.003, 5, mat_index=1)
    obj_fl = pbr.new_sculpted_object(
        bpy, "DioramaFlail", bm_fl, [mat_gunmetal, mat_steel, mat_bronze], smooth=True, uv_scale=1.6
    )
    add_edge_split(obj_fl, 54.0)


def lerp_f(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "prop-sentinel-shrine"))
    builders = {
        "prop-sentinel-shrine": build_prop_sentinel_shrine,
        "prop-gothic-arch": build_prop_gothic_arch,
        "prop-brazier": build_prop_brazier,
        "prop-war-banner": build_prop_war_banner,
        "slayer-diorama": build_slayer_diorama,
    }
    fn = builders.get(variant)
    if fn is None:
        raise ValueError(f"Unknown world prop/diorama variant: {variant}")
    fn(bpy)
