"""Sculpted & PBR-textured Blender generators for all 7 Hellbreaker Gothic Firearm Viewmodels.

Variants (via params["variant"]):
  - "vm-combat-shotgun" : Cast-iron tactical gothic shotgun w/ fluted barrel, cooling shroud & walnut stock
  - "vm-super-shotgun"  : Baroque side-by-side double-barrel w/ vaulted silver breech, winged gold hammers & amber runes
  - "vm-accelerator"    : Gothic plasma rifle w/ curved serrated twin prongs, copper coils & glowing cyan cylinder
  - "vm-chainshot"      : Iron launcher cradle w/ cracked-lava spiked obsidian chain-sphere, forged chain & bronze winch
  - "vm-shredder"       : Skullcrusher rapid spike-grinder w/ sculpted bone skull hopper, rotating GrinderDrum & brass chains
  - "vm-impaler"        : Heavy riveted rail-spike cannon w/ arched gothic rails, fluted brass rotary drum & railway spike
  - "vm-bfc"            : Ballistic Force Crossbow superweapon w/ curved horned quad limbs, plasma cables & emerald-gold bolt

Coordinate convention (Blender Z-up, -Y forward -> glTF Y-up, +Z forward):
  - pivot="preserve": grip centered near (0, 0, 0), muzzle pointing cleanly along -Y.
  - Every weapon exports a named MuzzlePivot mesh ring at the exact muzzle bore tip.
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
    uv_scale: float = 3.4,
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
            segments=1,
            affect="EDGES",
            clamp_overlap=True,
        )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_arched_hull(
    bm: bmesh.types.BMesh,
    back_wh: tuple[float, float],
    front_wh: tuple[float, float],
    length: float,
    *,
    arch_z: float = 0.012,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.005,
    mat_index: int = 0,
) -> None:
    """Create a sculpted chamfered gothic receiver/stock body with arched crown along Y."""
    tmp = bmesh.new()
    hy = length * 0.5
    bw, bh = back_wh[0] * 0.5, back_wh[1] * 0.5
    fw, fh = front_wh[0] * 0.5, front_wh[1] * 0.5

    def make_ring(y: float, hw: float, hh: float) -> list[Any]:
        return [
            tmp.verts.new((-hw * 0.84, y, -hh)),
            tmp.verts.new((hw * 0.84, y, -hh)),
            tmp.verts.new((hw, y, -hh * 0.35)),
            tmp.verts.new((hw * 0.92, y, hh * 0.65)),
            tmp.verts.new((0.0, y, hh + arch_z)),
            tmp.verts.new((-hw * 0.92, y, hh * 0.65)),
            tmp.verts.new((-hw, y, -hh * 0.35)),
        ]

    rb = make_ring(hy, bw, bh)
    rf = make_ring(-hy, fw, fh)
    tmp.faces.new(rb)
    tmp.faces.new(list(reversed(rf)))
    n = len(rb)
    for i in range(n):
        j = (i + 1) % n
        tmp.faces.new([rf[i], rf[j], rb[j], rb[i]])
    if bevel > 0.0:
        bmesh.ops.bevel(
            tmp, geom=list(tmp.edges), offset=bevel, segments=1, affect="EDGES", clamp_overlap=True
        )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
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
    segments: int = 12,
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


def add_hollow_barrel(
    bm: bmesh.types.BMesh,
    p_rear: tuple[float, float, float],
    p_muzzle: tuple[float, float, float],
    r_outer_rear: float,
    r_outer_muzzle: float,
    r_bore: float,
    *,
    segments: int = 16,
    bore_depth: float = 0.055,
    mat_index: int = 0,
) -> None:
    """Create a realistic hollow-bore cylindrical barrel with crisp muzzle lip."""
    v0 = Vector(p_rear)
    v1 = Vector(p_muzzle)
    delta = v1 - v0
    length = delta.length
    if length < 1e-4:
        return
    quat = delta.normalized().to_track_quat("Z", "Y")
    xform = Matrix.Translation(v0) @ quat.to_matrix().to_4x4()

    tmp = bmesh.new()
    o0, o1, i1, i0 = [], [], [], []
    bd = min(bore_depth, length * 0.45)
    for k in range(segments):
        a = (2.0 * math.pi * k) / segments
        ca, sa = math.cos(a), math.sin(a)
        o0.append(tmp.verts.new((r_outer_rear * ca, r_outer_rear * sa, 0.0)))
        o1.append(tmp.verts.new((r_outer_muzzle * ca, r_outer_muzzle * sa, length)))
        i1.append(tmp.verts.new((r_bore * ca, r_bore * sa, length)))
        i0.append(tmp.verts.new((r_bore * ca, r_bore * sa, length - bd)))
    for k in range(segments):
        n = (k + 1) % segments
        tmp.faces.new([o0[k], o0[n], o1[n], o1[k]])
        tmp.faces.new([o1[k], o1[n], i1[n], i1[k]])
        tmp.faces.new([i1[k], i1[n], i0[n], i0[k]])
    tmp.faces.new(list(reversed(o0)))
    tmp.faces.new(i0)
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_curved_trigger_guard(
    bm: bmesh.types.BMesh,
    y_front: float,
    y_back: float,
    z_top: float,
    z_drop: float,
    *,
    width: float = 0.022,
    thickness: float = 0.009,
    mat_index: int = 0,
    trigger_mat: int | None = None,
) -> None:
    """Create a swept curved baroque trigger guard + curved trigger blade."""
    pts = [
        (0.0, y_front, z_top),
        (0.0, y_front + (y_back - y_front) * 0.18, z_top - z_drop * 0.88),
        (0.0, (y_front + y_back) * 0.5, z_top - z_drop),
        (0.0, y_back - (y_back - y_front) * 0.16, z_top - z_drop * 0.78),
        (0.0, y_back, z_top),
    ]
    for i in range(len(pts) - 1):
        p0, p1 = Vector(pts[i]), Vector(pts[i + 1])
        mid = (p0 + p1) * 0.5
        d = p1 - p0
        ang_x = math.atan2(d.z, d.y)
        add_box(bm, (width, d.length + 0.004, thickness), loc=tuple(mid), rot=(ang_x, 0.0, 0.0), bevel=0.002, mat_index=mat_index)
    # Curved trigger blade inside guard
    ty = (y_front + y_back) * 0.5 + 0.006
    add_box(
        bm,
        (0.009, 0.011, z_drop * 0.62),
        loc=(0.0, ty, z_top - z_drop * 0.36),
        rot=(0.38, 0.0, 0.0),
        bevel=0.0015,
        mat_index=mat_index if trigger_mat is None else trigger_mat,
    )


def add_curved_shroud_arc(
    bm: bmesh.types.BMesh,
    center_z: float,
    radius_inner: float,
    radius_outer: float,
    y_back: float,
    y_front: float,
    arc_start_deg: float,
    arc_end_deg: float,
    *,
    arc_segs: int = 10,
    mat_index: int = 0,
) -> None:
    """Create a curved ventilated barrel shroud / heat shield wrapping over a barrel along Y."""
    tmp = bmesh.new()
    bi, bo, fi, fo = [], [], [], []
    for i in range(arc_segs + 1):
        t = i / arc_segs
        a = math.radians(arc_start_deg + (arc_end_deg - arc_start_deg) * t)
        ca, sa = math.cos(a), math.sin(a)
        bi.append(tmp.verts.new((radius_inner * ca, y_back, center_z + radius_inner * sa)))
        bo.append(tmp.verts.new((radius_outer * ca, y_back, center_z + radius_outer * sa)))
        fi.append(tmp.verts.new((radius_inner * ca, y_front, center_z + radius_inner * sa)))
        fo.append(tmp.verts.new((radius_outer * ca, y_front, center_z + radius_outer * sa)))
    for i in range(arc_segs):
        tmp.faces.new([bo[i], bo[i + 1], fo[i + 1], fo[i]])
        tmp.faces.new([fi[i], fi[i + 1], bi[i + 1], bi[i]])
        tmp.faces.new([bi[i], bi[i + 1], bo[i + 1], bo[i]])
        tmp.faces.new([fo[i], fo[i + 1], fi[i + 1], fi[i]])
    tmp.faces.new([bi[0], bo[0], fo[0], fi[0]])
    tmp.faces.new([bo[-1], bi[-1], fi[-1], fo[-1]])
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_blob(
    bm: bmesh.types.BMesh,
    loc: tuple[float, float, float],
    scale: tuple[float, float, float],
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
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


def add_torus_link(
    bm: bmesh.types.BMesh,
    center: tuple[float, float, float],
    rot: tuple[float, float, float],
    rx: float,
    rz: float,
    tube_r: float,
    seg_ring: int = 10,
    seg_tube: int = 6,
    mat_index: int = 0,
) -> None:
    tmp = bmesh.new()
    rings: list[list[Any]] = []
    for i in range(seg_ring):
        t = (2.0 * math.pi * i) / seg_ring
        ct, st = math.cos(t), math.sin(t)
        cx, cz = rx * ct, rz * st
        tx, tz = -rx * st, rz * ct
        tlen = math.hypot(tx, tz) or 1.0
        nx, nz = tz / tlen, -tx / tlen
        ring = []
        for k in range(seg_tube):
            u = (2.0 * math.pi * k) / seg_tube
            cu, su = math.cos(u), math.sin(u)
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


def add_muzzle_pivot(bpy: Any, loc: tuple[float, float, float], radius: float, mat: Any) -> None:
    """Export MuzzlePivot with geometry centered at exact bore tip (pivot_local=(0,0,0) preserves boundingBox.center)."""
    bm = bmesh.new()
    add_cone(
        bm,
        radius,
        radius * 0.90,
        0.012,
        segments=10,
        loc=loc,
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    finalize_sculpt(bpy, "MuzzlePivot", bm, mat, uv_scale=4.0, pivot_local=(0.0, 0.0, 0.0))


# ---------------------------------------------------------------------------
# 1. vm-combat-shotgun (Max 3800 tris, 5 materials, 400 KB)
# ---------------------------------------------------------------------------
def build_vm_combat_shotgun(bpy: Any) -> None:
    mat_iron = pbr.make_pbr_material(
        bpy, "ShotgunCastIron", "hammered_dark_iron", tint_hex="#282E34", tex_size=64, seed=101, metallic=0.84, normal_strength=0.25
    )
    mat_gunmetal = pbr.make_pbr_material(
        bpy, "ShotgunGunmetal", "hammered_dark_iron", tint_hex="#434C55", tex_size=64, seed=101, metallic=0.80, normal_strength=0.25
    )
    mat_steel = pbr.make_pbr_material(
        bpy,
        "ShotgunSteelTrim",
        "hammered_dark_iron",
        tint_hex="#A8B2BA",
        tex_size=64,
        seed=101,
        metallic=0.94,
        normal_strength=0.20,
    )
    mat_walnut = pbr.make_pbr_material(
        bpy, "ShotgunWalnut", "oiled_walnut_leather", tint_hex="#523420", tex_size=64, seed=102, normal_strength=0.36
    )
    mat_brass = pbr.make_pbr_material(
        bpy, "ShotgunBrassGlyph", "aged_bronze_filigree", tint_hex="#BC8C40", tex_size=64, seed=103, normal_strength=0.28
    )

    # 1) BarrelShroud: hollow-bore fluted barrel + curved ventilated heat shield + gothic muzzle brake
    bm_bar = bmesh.new()
    add_hollow_barrel(bm_bar, (0.0, -0.09, 0.082), (0.0, -0.665, 0.082), 0.030, 0.028, 0.020, segments=16, mat_index=0)
    # Under-barrel tubular magazine with knurled end cap
    add_cylinder_between(bm_bar, (0.0, -0.09, 0.026), (0.0, -0.585, 0.026), 0.022, 0.021, 14, mat_index=0)
    add_cone(bm_bar, 0.025, 0.018, 0.028, segments=10, loc=(0.0, -0.595, 0.026), rot=(math.pi * 0.5, 0.0, 0.0), mat_index=1)
    # Curved gothic arched ventilated heat-shroud wrapping over barrel (ref-03)
    add_curved_shroud_arc(bm_bar, 0.082, 0.033, 0.044, -0.14, -0.56, 10.0, 170.0, arc_segs=10, mat_index=0)
    # 7 beveled steel cooling rib bands spanning the curved shroud
    for i in range(7):
        ry = -0.17 - i * 0.060
        add_curved_shroud_arc(bm_bar, 0.082, 0.042, 0.050, ry + 0.011, ry - 0.011, 4.0, 176.0, arc_segs=10, mat_index=1)
    # Chamfered slotted gothic muzzle brake crown
    add_arched_hull(bm_bar, (0.072, 0.068), (0.078, 0.072), 0.084, arch_z=0.008, loc=(0.0, -0.630, 0.082), bevel=0.006, mat_index=0)
    # Front iron winged gothic sight post
    add_box(bm_bar, (0.010, 0.034, 0.036), loc=(0.0, -0.636, 0.132), bevel=0.002, mat_index=1)
    for sx in (-0.020, 0.020):
        add_box(bm_bar, (0.008, 0.026, 0.028), loc=(sx, -0.630, 0.124), rot=(0.0, sx * 12.0, 0.0), bevel=0.002, mat_index=0)
    # Bolted barrel-to-mag-tube clamp lug
    add_arched_hull(bm_bar, (0.064, 0.084), (0.064, 0.084), 0.038, arch_z=0.004, loc=(0.0, -0.545, 0.054), bevel=0.005, mat_index=0)
    finalize_sculpt(bpy, "BarrelShroud", bm_bar, [mat_iron, mat_steel], uv_scale=3.8)

    # 2) PumpForend: ergonomic contoured ribbed pump slide + twin steel action rods
    bm_pump = bmesh.new()
    add_arched_hull(bm_pump, (0.084, 0.062), (0.080, 0.058), 0.245, arch_z=0.006, loc=(0.0, -0.36, 0.025), bevel=0.009, mat_index=0)
    for i in range(7):
        ry = -0.260 - i * 0.032
        add_curved_shroud_arc(bm_pump, 0.026, 0.036, 0.048, ry + 0.008, ry - 0.008, 175.0, 365.0, arc_segs=8, mat_index=1)
    for sx in (-0.042, 0.042):
        add_cylinder_between(bm_pump, (sx, -0.06, 0.038), (sx, -0.26, 0.038), 0.007, 0.007, 8, mat_index=2)
    finalize_sculpt(bpy, "PumpForend", bm_pump, [mat_gunmetal, mat_iron, mat_steel], uv_scale=4.2)

    # 3) ReceiverBody: vaulted chamfered iron breech, side bronze crest, bolt handle & curved baroque trigger guard
    bm_rec = bmesh.new()
    add_arched_hull(bm_rec, (0.088, 0.116), (0.084, 0.112), 0.255, arch_z=0.018, loc=(0.0, -0.020, 0.058), bevel=0.008, mat_index=0)
    # Sculpted top gothic rail spine & rear peep sight ears
    add_arched_hull(bm_rec, (0.054, 0.022), (0.050, 0.020), 0.225, arch_z=0.006, loc=(0.0, -0.022, 0.128), bevel=0.003, mat_index=1)
    for sx in (-0.018, 0.018):
        add_box(bm_rec, (0.010, 0.026, 0.028), loc=(sx, 0.078, 0.144), bevel=0.002, mat_index=1)
    # Engraved aged-bronze Sentinel side filigree plates
    for sx in (-0.046, 0.046):
        add_box(bm_rec, (0.010, 0.082, 0.034), loc=(sx, -0.042, 0.072), bevel=0.003, mat_index=2)
    # Knurled steel bolt handle on right side
    add_cylinder_between(bm_rec, (0.042, -0.038, 0.074), (0.078, -0.038, 0.074), 0.009, 0.013, 10, mat_index=1)
    # Curved baroque trigger guard & trigger
    add_curved_trigger_guard(bm_rec, -0.082, 0.012, 0.004, 0.042, width=0.022, mat_index=0, trigger_mat=1)
    finalize_sculpt(bpy, "ReceiverBody", bm_rec, [mat_gunmetal, mat_steel, mat_brass], uv_scale=3.8)

    # 4) WalnutStock: contoured oiled walnut ergonomic grip & cheek-rest buttstock
    bm_stock = bmesh.new()
    add_arched_hull(bm_stock, (0.058, 0.082), (0.064, 0.086), 0.145, arch_z=0.010, loc=(0.0, 0.132, 0.014), rot=(-0.44, 0.0, 0.0), bevel=0.009, mat_index=0)
    add_arched_hull(bm_stock, (0.054, 0.112), (0.058, 0.094), 0.165, arch_z=0.012, loc=(0.0, 0.218, -0.026), rot=(-0.18, 0.0, 0.0), bevel=0.009, mat_index=0)
    add_arched_hull(bm_stock, (0.058, 0.118), (0.058, 0.118), 0.022, arch_z=0.006, loc=(0.0, 0.298, -0.038), bevel=0.004, mat_index=1)
    finalize_sculpt(bpy, "WalnutStock", bm_stock, [mat_walnut, mat_iron], uv_scale=3.6)

    add_muzzle_pivot(bpy, (0.0, -0.680, 0.082), 0.022, mat_iron)


# ---------------------------------------------------------------------------
# 2. vm-super-shotgun (Max 4600 tris, 6 materials, 448 KB)
# ---------------------------------------------------------------------------
def build_vm_super_shotgun(bpy: Any) -> None:
    mat_barrel = pbr.make_pbr_material(
        bpy, "SSGBluedSteel", "hammered_dark_iron", tint_hex="#38414A", tex_size=64, seed=111, metallic=0.88, normal_strength=0.24
    )
    mat_dark = pbr.make_pbr_material(
        bpy, "SSGDarkIron", "hammered_dark_iron", tint_hex="#23282E", tex_size=64, seed=111, metallic=0.84, normal_strength=0.24
    )
    mat_silver = pbr.make_pbr_material(
        bpy,
        "SSGEngravedSilver",
        "hammered_dark_iron",
        tint_hex="#C0C6CC",
        tex_size=64,
        seed=111,
        metallic=0.94,
        normal_strength=0.22,
    )
    mat_gold = pbr.make_pbr_material(
        bpy, "SSGGoldFiligree", "aged_bronze_filigree", tint_hex="#D4A644", tex_size=64, seed=112, metallic=0.92, normal_strength=0.26
    )
    mat_rune = pbr.make_pbr_material(
        bpy,
        "SSGAmberRunes",
        "glowing_plasma_acid",
        tint_hex="#FFB84D",
        emission_hex="#FFB644",
        emission_strength=2.4,
        tex_size=48,
        seed=113,
        normal_strength=0.18,
    )
    mat_wood = pbr.make_pbr_material(
        bpy, "SSGDarkGrip", "oiled_walnut_leather", tint_hex="#40281A", tex_size=64, seed=114, normal_strength=0.35
    )

    # 1) TwinBarrels: hollow wide side-by-side heavy barrels + flared gothic muzzle crowns + center rib (ref-06!)
    bm_bar = bmesh.new()
    for sx in (-0.044, 0.044):
        add_hollow_barrel(bm_bar, (sx, -0.055, 0.065), (sx, -0.648, 0.065), 0.041, 0.039, 0.028, segments=16, mat_index=0)
        # Stepped flared muzzle collar ring
        add_cone(bm_bar, 0.046, 0.043, 0.052, segments=14, loc=(sx, -0.620, 0.065), rot=(math.pi * 0.5, 0.0, 0.0), mat_index=1)
        # Fluted barrel rib bands
        for ry in (-0.22, -0.44):
            add_cone(bm_bar, 0.043, 0.043, 0.022, segments=14, loc=(sx, ry, 0.065), rot=(math.pi * 0.5, 0.0, 0.0), mat_index=1)
    # Sculpted gothic central spine bridge between twin barrels
    add_arched_hull(bm_bar, (0.040, 0.066), (0.036, 0.062), 0.565, arch_z=0.010, loc=(0.0, -0.350, 0.068), bevel=0.005, mat_index=0)
    # Heavy sculpted under-lug & forward meat-hook bracket
    add_arched_hull(bm_bar, (0.118, 0.048), (0.106, 0.044), 0.360, arch_z=0.006, loc=(0.0, -0.310, 0.014), bevel=0.007, mat_index=1)
    add_arched_hull(bm_bar, (0.136, 0.082), (0.128, 0.078), 0.048, arch_z=0.008, loc=(0.0, -0.500, 0.058), bevel=0.006, mat_index=1)
    # Front iron blade sight
    add_box(bm_bar, (0.012, 0.044, 0.034), loc=(0.0, -0.620, 0.114), bevel=0.002, mat_index=1)
    finalize_sculpt(bpy, "TwinBarrels", bm_bar, [mat_barrel, mat_dark], uv_scale=3.4)

    # 2) EngravedBreech: baroque vaulted brushed-silver receiver dome w/ sculpted gothic chevron arches (ref-06!)
    bm_breech = bmesh.new()
    add_arched_hull(bm_breech, (0.154, 0.112), (0.148, 0.110), 0.225, arch_z=0.026, loc=(0.0, 0.042, 0.056), bevel=0.012, mat_index=0)
    # Vaulted gothic twin-arch upper breech crown
    add_arched_hull(bm_breech, (0.126, 0.046), (0.116, 0.042), 0.185, arch_z=0.024, loc=(0.0, 0.022, 0.114), bevel=0.009, mat_index=0)
    for sx in (-1.0, 1.0):
        # Swept baroque silver flank arches
        add_arched_hull(bm_breech, (0.018, 0.058), (0.014, 0.048), 0.155, arch_z=0.008, loc=(sx * 0.078, 0.032, 0.062), bevel=0.004, mat_index=0)
        add_box(bm_breech, (0.020, 0.046, 0.068), loc=(sx * 0.078, -0.058, 0.058), bevel=0.004, mat_index=1)
    finalize_sculpt(bpy, "EngravedBreech", bm_breech, [mat_silver, mat_dark], uv_scale=3.8)

    # 3) GoldFiligree: twin sweeping curved winged baroque hammers, spine trim, clasps & curved trigger guard (ref-06!)
    bm_gold = bmesh.new()
    for sx in (-1.0, 1.0):
        # Curved multi-segment winged baroque hammer body
        add_arched_hull(
            bm_gold,
            (0.026, 0.064),
            (0.020, 0.054),
            0.078,
            arch_z=0.008,
            loc=(sx * 0.088, 0.086, 0.112),
            rot=(-0.48, sx * 0.22, 0.0),
            bevel=0.004,
        )
        # Swept-back golden wing crest spur cleanly joined into hammer body
        add_arched_hull(
            bm_gold,
            (0.032, 0.024),
            (0.016, 0.016),
            0.072,
            arch_z=0.006,
            loc=(sx * 0.094, 0.114, 0.138),
            rot=(-0.64, sx * 0.28, 0.0),
            bevel=0.003,
        )
        # Ornate gold barrel flank clasps & breech framing ribs
        add_box(bm_gold, (0.014, 0.135, 0.024), loc=(sx * 0.086, -0.185, 0.066), bevel=0.003)
        add_cylinder_between(
            bm_gold, (sx * 0.046, 0.095, 0.134), (sx * 0.054, -0.055, 0.122), 0.008, 0.007, 8
        )
    # Ornate gold spine inlay channel & break-action thumb lever
    add_box(bm_gold, (0.030, 0.440, 0.014), loc=(0.0, -0.345, 0.105), bevel=0.003)
    add_arched_hull(bm_gold, (0.040, 0.020), (0.028, 0.016), 0.092, arch_z=0.006, loc=(0.0, 0.106, 0.142), rot=(-0.18, 0.0, 0.0), bevel=0.003)
    # Swept baroque gold trigger guard
    add_curved_trigger_guard(bm_gold, -0.038, 0.078, 0.006, 0.044, width=0.034)
    finalize_sculpt(bpy, "GoldFiligree", bm_gold, mat_gold, uv_scale=4.2)

    # 4) RuneInlay: glowing forged-amber runes along central spine & breech crest (ref-06!)
    bm_rune = bmesh.new()
    for i in range(6):
        ry = -0.115 - i * 0.078
        add_box(bm_rune, (0.018, 0.036, 0.010), loc=(0.0, ry, 0.113), bevel=0.0015)
    add_box(bm_rune, (0.024, 0.064, 0.012), loc=(0.0, 0.018, 0.156), bevel=0.002)
    finalize_sculpt(bpy, "RuneInlay", bm_rune, mat_rune, uv_scale=5.0)

    # 5) DarkGrip: contoured oiled-wood pistol grip & curved wooden forend
    bm_grip = bmesh.new()
    add_arched_hull(bm_grip, (0.068, 0.086), (0.074, 0.090), 0.155, arch_z=0.010, loc=(0.0, 0.175, 0.004), rot=(-0.54, 0.0, 0.0), bevel=0.010)
    add_arched_hull(bm_grip, (0.064, 0.080), (0.068, 0.084), 0.125, arch_z=0.008, loc=(0.0, 0.238, -0.062), rot=(-0.38, 0.0, 0.0), bevel=0.010)
    add_arched_hull(bm_grip, (0.106, 0.046), (0.098, 0.042), 0.215, arch_z=0.006, loc=(0.0, -0.265, 0.004), bevel=0.008)
    finalize_sculpt(bpy, "DarkGrip", bm_grip, mat_wood, uv_scale=3.8)

    add_muzzle_pivot(bpy, (0.0, -0.660, 0.065), 0.028, mat_dark)


# ---------------------------------------------------------------------------
# 3. vm-accelerator (Max 4400 tris, 6 materials, 420 KB)
# ---------------------------------------------------------------------------
def build_vm_accelerator(bpy: Any) -> None:
    mat_prong = pbr.make_pbr_material(
        bpy, "AccelDarkIron", "hammered_dark_iron", tint_hex="#2B3239", tex_size=64, seed=121, metallic=0.86, normal_strength=0.25
    )
    mat_casing = pbr.make_pbr_material(
        bpy, "AccelSteelBody", "hammered_dark_iron", tint_hex="#48525B", tex_size=64, seed=121, metallic=0.82, normal_strength=0.25
    )
    mat_steel = pbr.make_pbr_material(
        bpy,
        "AccelChromeTrim",
        "hammered_dark_iron",
        tint_hex="#AAB6C0",
        tex_size=64,
        seed=121,
        metallic=0.94,
        normal_strength=0.20,
    )
    mat_copper = pbr.make_pbr_material(
        bpy, "AccelCopperCoils", "aged_bronze_filigree", tint_hex="#A45E36", tex_size=64, seed=122, metallic=0.88, normal_strength=0.28
    )
    mat_plasma = pbr.make_pbr_material(
        bpy,
        "AccelPlasmaCyan",
        "glowing_plasma_acid",
        tint_hex="#5CD2EB",
        emission_hex="#7EE8FF",
        emission_strength=3.0,
        tex_size=64,
        seed=123,
        normal_strength=0.18,
    )
    mat_ember = pbr.make_pbr_material(
        bpy,
        "AccelHeatEmber",
        "glowing_plasma_acid",
        tint_hex="#FF5A1A",
        emission_hex="#FF5A1A",
        emission_strength=2.5,
        tex_size=64,
        seed=123,
        normal_strength=0.18,
    )

    # 1) TwinProngs: menacing curved serrated twin emitter jaws flanking plasma bore (ref-04!)
    bm_prongs = bmesh.new()
    for sx in (-1.0, 1.0):
        px = sx * 0.074
        add_arched_hull(bm_prongs, (0.040, 0.118), (0.032, 0.092), 0.345, arch_z=0.014, loc=(px, -0.480, 0.078), bevel=0.006, mat_index=0)
        # Swept forward curved emitter fang blade pointing cleanly along -Y
        add_cylinder_between(bm_prongs, (px, -0.620, 0.088), (px * 0.94, -0.705, 0.098), 0.032, 0.018, 6, mat_index=1)
        add_cylinder_between(bm_prongs, (px * 0.94, -0.705, 0.098), (px * 0.86, -0.772, 0.112), 0.018, 0.003, 6, mat_index=1)
        # 3 swept dorsal shark-fin serrations (ref-04 silhouette!)
        for k in range(3):
            add_cone(
                bm_prongs,
                0.020,
                0.003,
                0.056,
                segments=4,
                loc=(px, -0.39 - k * 0.078, 0.152),
                rot=(math.radians(-24), 0.0, math.pi * 0.25),
                mat_index=0,
            )
    # Lower jaw bridge connecting both prongs
    add_arched_hull(bm_prongs, (0.168, 0.044), (0.156, 0.038), 0.270, arch_z=0.006, loc=(0.0, -0.460, 0.012), bevel=0.006, mat_index=0)
    finalize_sculpt(bpy, "TwinProngs", bm_prongs, [mat_prong, mat_steel], uv_scale=3.4)

    # 2) RibbedCasing: heavy ribbed cylindrical body, chamfered upper shroud, curved grip & trigger guard
    bm_case = bmesh.new()
    add_cylinder_between(bm_case, (0.0, 0.145, 0.065), (0.0, -0.445, 0.065), 0.088, 0.082, 18, mat_index=0)
    add_arched_hull(bm_case, (0.158, 0.138), (0.148, 0.128), 0.385, arch_z=0.018, loc=(0.0, -0.075, 0.068), bevel=0.012, mat_index=0)
    # 5 heavy beveled heat-sink fin collars
    for i in range(5):
        ry = -0.175 - i * 0.056
        add_cone(bm_case, 0.098, 0.098, 0.020, segments=16, loc=(0.0, ry, 0.065), rot=(math.pi * 0.5, 0.0, 0.0), mat_index=1)
    # Ergonomic contoured pistol grip, curved trigger guard & heavy shoulder stock
    add_arched_hull(bm_case, (0.052, 0.072), (0.056, 0.074), 0.142, arch_z=0.006, loc=(0.0, 0.052, -0.056), rot=(-0.28, 0.0, 0.0), bevel=0.007, mat_index=1)
    add_curved_trigger_guard(bm_case, -0.075, 0.028, -0.004, 0.044, width=0.024, mat_index=1)
    add_arched_hull(bm_case, (0.096, 0.118), (0.104, 0.122), 0.155, arch_z=0.012, loc=(0.0, 0.182, 0.042), bevel=0.010, mat_index=0)
    finalize_sculpt(bpy, "RibbedCasing", bm_case, [mat_casing, mat_prong], uv_scale=3.2)

    # 3) CopperCoils: recessed aged-copper induction coils & curved side coolant conduits
    bm_cu = bmesh.new()
    for i in range(4):
        ry = -0.205 - i * 0.056
        add_cone(bm_cu, 0.093, 0.093, 0.020, segments=16, loc=(0.0, ry, 0.065), rot=(math.pi * 0.5, 0.0, 0.0))
    for cz in (0.050, 0.092):
        add_cylinder_between(bm_cu, (-0.088, 0.065, cz), (-0.088, -0.405, cz), 0.013, 0.013, 10)
        add_cylinder_between(bm_cu, (-0.088, -0.405, cz), (-0.058, -0.455, cz), 0.013, 0.011, 8)
    finalize_sculpt(bpy, "CopperCoils", bm_cu, mat_copper, uv_scale=4.2)

    # 4) PlasmaCylinder: prominent glowing cyan containment canister upper-right w/ cage bars (ref-04!)
    bm_pl = bmesh.new()
    add_cylinder_between(bm_pl, (0.080, 0.025, 0.128), (0.080, -0.265, 0.128), 0.045, 0.045, 18, mat_index=0)
    # Metallic flanged end-caps & 4 protective steel cage bars around canister
    for cy in (0.028, -0.268):
        add_cone(bm_pl, 0.054, 0.052, 0.032, segments=14, loc=(0.080, cy, 0.128), rot=(math.pi * 0.5, 0.0, 0.0), mat_index=1)
    for k in range(4):
        a = (2.0 * math.pi * k) / 4.0 + math.pi * 0.25
        bx = 0.080 + math.cos(a) * 0.049
        bz = 0.128 + math.sin(a) * 0.049
        add_cylinder_between(bm_pl, (bx, 0.020, bz), (bx, -0.260, bz), 0.0055, 0.0055, 6, mat_index=1)
    # Central glowing plasma accelerator core between TwinProngs
    add_cylinder_between(bm_pl, (0.0, -0.415, 0.076), (0.0, -0.605, 0.076), 0.030, 0.022, 14, mat_index=0)
    finalize_sculpt(bpy, "PlasmaCylinder", bm_pl, [mat_plasma, mat_steel], uv_scale=4.0)

    # 5) HeatVentEmber: glowing ember rear heat gauge slits
    bm_heat = bmesh.new()
    for i in range(4):
        add_box(bm_heat, (0.062, 0.015, 0.016), loc=(-0.024, 0.088 - i * 0.032, 0.146), bevel=0.002)
    add_box(bm_heat, (0.014, 0.102, 0.018), loc=(-0.084, -0.082, 0.114), bevel=0.002)
    finalize_sculpt(bpy, "HeatVentEmber", bm_heat, mat_ember, uv_scale=5.0)

    add_muzzle_pivot(bpy, (0.0, -0.665, 0.076), 0.024, mat_prong)


# ---------------------------------------------------------------------------
# 4. vm-chainshot (Max 4400 tris, 6 materials, 420 KB)
# ---------------------------------------------------------------------------
def build_vm_chainshot(bpy: Any) -> None:
    mat_iron = pbr.make_pbr_material(
        bpy, "ChainshotIron", "hammered_dark_iron", tint_hex="#2C3239", tex_size=64, seed=131, metallic=0.84, normal_strength=0.26
    )
    mat_steel = pbr.make_pbr_material(
        bpy,
        "ChainshotSpikes",
        "hammered_dark_iron",
        tint_hex="#B4C0C8",
        tex_size=64,
        seed=131,
        metallic=0.94,
        normal_strength=0.20,
    )
    mat_obsidian = pbr.make_pbr_material(
        bpy,
        "ChainSphereObsidian",
        "cracked_obsidian_lava",
        tint_hex="#181518",
        emission_hex="#FF6E1A",
        emission_strength=3.0,
        tex_size=64,
        seed=132,
        normal_strength=0.45,
    )
    mat_brass = pbr.make_pbr_material(
        bpy, "ChainshotBrass", "aged_bronze_filigree", tint_hex="#C49642", tex_size=64, seed=133, metallic=0.90, normal_strength=0.28
    )
    mat_bronze = pbr.make_pbr_material(
        bpy, "ChainshotBronze", "aged_bronze_filigree", tint_hex="#825C2E", tex_size=64, seed=133, metallic=0.84, normal_strength=0.28
    )
    mat_leather = pbr.make_pbr_material(
        bpy, "ChainshotGrip", "oiled_walnut_leather", tint_hex="#3E261A", tex_size=64, seed=134, normal_strength=0.36
    )

    # 1) LauncherCradle: sculpted open-top gothic iron trough, swept claw rails & curved trigger guard
    bm_cradle = bmesh.new()
    add_arched_hull(bm_cradle, (0.205, 0.068), (0.188, 0.062), 0.645, arch_z=0.008, loc=(0.0, -0.220, 0.012), bevel=0.009, mat_index=0)
    add_arched_hull(bm_cradle, (0.195, 0.156), (0.186, 0.148), 0.245, arch_z=0.018, loc=(0.0, 0.062, 0.074), bevel=0.012, mat_index=0)
    for sx in (-1.0, 1.0):
        px = sx * 0.106
        add_arched_hull(bm_cradle, (0.044, 0.118), (0.036, 0.102), 0.565, arch_z=0.010, loc=(px, -0.282, 0.088), bevel=0.007, mat_index=0)
        # Forward swept claw spike tips
        add_cylinder_between(bm_cradle, (px, -0.545, 0.095), (px * 0.96, -0.618, 0.098), 0.026, 0.014, 6, mat_index=1)
        add_cylinder_between(bm_cradle, (px * 0.96, -0.618, 0.098), (px * 0.88, -0.672, 0.104), 0.014, 0.003, 6, mat_index=1)
        # Upper serrated ridge fangs
        for k in range(3):
            add_cone(
                bm_cradle,
                0.016,
                0.003,
                0.042,
                segments=4,
                loc=(px, -0.175 - k * 0.125, 0.162),
                rot=(math.radians(-16), 0.0, math.pi * 0.25),
                mat_index=1,
            )
    # Oiled leather grip & curved baroque trigger guard
    add_arched_hull(bm_cradle, (0.056, 0.082), (0.058, 0.082), 0.148, arch_z=0.006, loc=(0.0, 0.082, -0.056), rot=(-0.28, 0.0, 0.0), bevel=0.008, mat_index=2)
    add_curved_trigger_guard(bm_cradle, -0.052, 0.055, -0.006, 0.045, width=0.026, mat_index=0)
    finalize_sculpt(bpy, "LauncherCradle", bm_cradle, [mat_iron, mat_steel, mat_leather], uv_scale=3.2)

    # 2) ChainSphere: cracked-lava obsidian cannonball w/ iron collar & 10 tapered steel spikes (centered pivot!)
    bm_ball = bmesh.new()
    bc = Vector((0.0, -0.360, 0.128))
    add_blob(bm_ball, tuple(bc), (0.088, 0.088, 0.088), subdivisions=2, mat_index=0)
    # Forged iron reinforcing equatorial collar band
    add_torus_link(bm_ball, tuple(bc), (0.0, 0.0, 0.0), 0.089, 0.089, 0.012, seg_ring=14, seg_tube=6, mat_index=2)
    spike_angles = [
        (0.0, -1.0, 0.0),
        (0.85, -0.5, 0.2),
        (-0.85, -0.5, 0.2),
        (0.0, -0.5, 0.85),
        (0.0, -0.5, -0.85),
        (0.7, 0.3, 0.65),
        (-0.7, 0.3, 0.65),
        (0.7, 0.3, -0.65),
        (-0.7, 0.3, -0.65),
        (0.0, 0.6, 0.8),
    ]
    for dx, dy, dz in spike_angles:
        d = Vector((dx, dy, dz)).normalized()
        p0 = bc + d * 0.078
        p1 = bc + d * 0.142
        add_cylinder_between(bm_ball, tuple(p0), tuple(p1), 0.019, 0.002, segments=6, mat_index=1)
    finalize_sculpt(
        bpy, "ChainSphere", bm_ball, [mat_obsidian, mat_steel, mat_iron], uv_scale=4.2, pivot_local=tuple(bc)
    )

    # 3) TetherChain: true forged interlocking brass torus links running from sphere to winch
    bm_chain = bmesh.new()
    for i in range(6):
        cy = -0.255 + i * 0.048
        cz = 0.126 + math.sin(i * 0.5) * 0.010
        rot = (math.pi * 0.5, 0.0, 0.0) if i % 2 == 0 else (math.pi * 0.5, math.pi * 0.5, 0.0)
        add_torus_link(bm_chain, (0.0, cy, cz), rot, 0.026, 0.018, 0.008, seg_ring=10, seg_tube=5)
    finalize_sculpt(bpy, "TetherChain", bm_chain, mat_brass, uv_scale=4.8)

    # 4) BronzeWinch: heavy side-mounted bronze ratchet drums, bevel ratchet teeth & crank arm
    bm_winch = bmesh.new()
    add_cylinder_between(bm_winch, (0.095, 0.042, 0.088), (0.168, 0.042, 0.088), 0.070, 0.068, 16, mat_index=0)
    add_cylinder_between(bm_winch, (-0.158, 0.042, 0.088), (-0.095, 0.042, 0.088), 0.058, 0.058, 14, mat_index=0)
    for i in range(10):
        a = (2.0 * math.pi * i) / 10.0
        add_box(
            bm_winch,
            (0.022, 0.022, 0.026),
            loc=(0.145, 0.042 + math.cos(a) * 0.074, 0.088 + math.sin(a) * 0.074),
            rot=(a + 0.25, 0.0, 0.0),
            bevel=0.003,
            mat_index=1,
        )
    # Crank handle on right drum
    add_cylinder_between(bm_winch, (0.168, 0.042, 0.088), (0.185, 0.098, 0.125), 0.012, 0.010, 8, mat_index=1)
    add_cylinder_between(bm_winch, (0.185, 0.098, 0.125), (0.228, 0.098, 0.125), 0.011, 0.011, 8, mat_index=0)
    finalize_sculpt(bpy, "BronzeWinch", bm_winch, [mat_bronze, mat_brass], uv_scale=4.0)

    add_muzzle_pivot(bpy, (0.0, -0.590, 0.115), 0.026, mat_iron)


# ---------------------------------------------------------------------------
# 5. vm-shredder (Skullcrusher — Max 4800 tris, 6 materials, 448 KB)
# ---------------------------------------------------------------------------
def build_vm_shredder(bpy: Any) -> None:
    mat_iron = pbr.make_pbr_material(
        bpy, "ShredderIron", "hammered_dark_iron", tint_hex="#313840", tex_size=64, seed=141, metallic=0.84, normal_strength=0.26
    )
    mat_drum = pbr.make_pbr_material(
        bpy, "ShredderGrinderSteel", "hammered_dark_iron", tint_hex="#707A84", tex_size=64, seed=141, metallic=0.92, normal_strength=0.24
    )
    mat_spike = pbr.make_pbr_material(
        bpy,
        "ShredderMuzzleSteel",
        "hammered_dark_iron",
        tint_hex="#B0BAC4",
        tex_size=64,
        seed=141,
        metallic=0.95,
        normal_strength=0.20,
    )
    mat_brass = pbr.make_pbr_material(
        bpy, "ShredderBrassChain", "aged_bronze_filigree", tint_hex="#CC9C4A", tex_size=64, seed=142, metallic=0.88, normal_strength=0.28
    )
    mat_bone = pbr.make_pbr_material(
        bpy, "ShredderHopperBone", "scarred_demon_skin", tint_hex="#A48A70", tex_size=80, seed=143, normal_strength=0.38
    )
    mat_socket = pbr.make_pbr_material(
        bpy, "ShredderBoneDark", "oiled_walnut_leather", tint_hex="#2A1813", tex_size=64, seed=144, normal_strength=0.30
    )

    # 1) ChuteBody: industrial-gothic crusher frame, ribbed barrel hood & 3 sculpted left-rail mini-skulls (ref-08/09!)
    bm_body = bmesh.new()
    add_arched_hull(bm_body, (0.215, 0.116), (0.205, 0.112), 0.625, arch_z=0.010, loc=(0.0, -0.180, 0.048), bevel=0.009, mat_index=0)
    for sx in (-1.0, 1.0):
        add_arched_hull(bm_body, (0.040, 0.098), (0.036, 0.092), 0.445, arch_z=0.008, loc=(sx * 0.098, -0.120, 0.116), bevel=0.006, mat_index=0)
    # Sculpted broad ribbed muzzle hood (ref-08/09!)
    add_arched_hull(bm_body, (0.172, 0.122), (0.162, 0.112), 0.250, arch_z=0.014, loc=(0.0, -0.545, 0.088), bevel=0.009, mat_index=0)
    for k in range(3):
        add_box(bm_body, (0.178, 0.018, 0.022), loc=(0.0, -0.460 - k * 0.056, 0.152), bevel=0.003, mat_index=0)
    # Row of 3 sculpted mini-skulls mounted along left flank rail (iconic ref-08/09 detail!)
    for sy in (-0.06, -0.145, -0.23):
        add_blob(bm_body, (-0.124, sy, 0.112), (0.024, 0.030, 0.030), subdivisions=1, mat_index=1)
        add_box(bm_body, (0.018, 0.024, 0.020), loc=(-0.124, sy, 0.084), bevel=0.003, mat_index=1)
    # Contoured grip & curved trigger guard
    add_arched_hull(bm_body, (0.056, 0.082), (0.058, 0.082), 0.148, arch_z=0.006, loc=(0.0, 0.082, -0.056), rot=(-0.28, 0.0, 0.0), bevel=0.008, mat_index=0)
    add_curved_trigger_guard(bm_body, -0.048, 0.056, -0.006, 0.044, width=0.024, mat_index=0)
    finalize_sculpt(bpy, "ChuteBody", bm_body, [mat_iron, mat_bone], uv_scale=3.4)

    # 2) GrinderDrum: rotating multi-disc spiked iron crusher cylinder (EXACT axle pivot for Babylon rotation.x!)
    bm_drum = bmesh.new()
    drum_pivot = (0.0, -0.300, 0.155)
    add_cylinder_between(bm_drum, (-0.108, -0.300, 0.155), (0.108, -0.300, 0.155), 0.066, 0.066, 16)
    for dx in (-0.072, -0.024, 0.024, 0.072):
        add_cylinder_between(bm_drum, (dx - 0.010, -0.300, 0.155), (dx + 0.010, -0.300, 0.155), 0.080, 0.080, 14)
        for k in range(8):
            a = (2.0 * math.pi * k) / 8.0 + dx * 6.5
            ca, sa = math.cos(a), math.sin(a)
            p0 = (dx, -0.300 + ca * 0.074, 0.155 + sa * 0.074)
            p1 = (dx, -0.300 + ca * 0.104 - sa * 0.012, 0.155 + sa * 0.104 + ca * 0.012)
            add_cylinder_between(bm_drum, p0, p1, 0.011, 0.002, segments=4)
    finalize_sculpt(bpy, "GrinderDrum", bm_drum, mat_drum, uv_scale=4.2, pivot_local=drum_pivot)

    # 3) BrassChains: twin visible toothed brass drive sprockets & articulated chain tracks (ref-08/09!)
    bm_ch = bmesh.new()
    for sx in (-0.118, 0.118):
        add_cylinder_between(bm_ch, (sx - 0.014, -0.300, 0.155), (sx + 0.014, -0.300, 0.155), 0.046, 0.046, 12)
        add_cylinder_between(bm_ch, (sx - 0.014, -0.018, 0.126), (sx + 0.014, -0.018, 0.126), 0.038, 0.038, 12)
        for i in range(7):
            t = i / 6.0
            cy = -0.300 + t * 0.282
            add_box(bm_ch, (0.018, 0.028, 0.014), loc=(sx, cy, 0.196 - t * 0.034), bevel=0.002)
            add_box(bm_ch, (0.018, 0.028, 0.014), loc=(sx, cy, 0.112 - t * 0.022), bevel=0.002)
    finalize_sculpt(bpy, "BrassChains", bm_ch, mat_brass, uv_scale=4.8)

    # 4) HopperSkull: sculpted weathered bone cranium seated in open hopper (ref-08/09 focal point!)
    bm_sk = bmesh.new()
    add_blob(bm_sk, (0.0, -0.088, 0.162), (0.074, 0.094, 0.080), subdivisions=2, mat_index=0)
    # Pronounced supraorbital brow ridge & sculpted zygomatic cheekbones
    add_arched_hull(bm_sk, (0.118, 0.026), (0.104, 0.022), 0.038, arch_z=0.008, loc=(0.0, -0.166, 0.172), bevel=0.005, mat_index=0)
    add_arched_hull(bm_sk, (0.098, 0.044), (0.082, 0.038), 0.058, arch_z=0.004, loc=(0.0, -0.156, 0.122), bevel=0.007, mat_index=0)
    # Recessed dark eye sockets, nasal cavity & temple hollows
    for sx in (-0.028, 0.028):
        add_blob(bm_sk, (sx, -0.178, 0.154), (0.021, 0.016, 0.019), subdivisions=1, mat_index=1)
    add_cone(bm_sk, 0.014, 0.004, 0.024, segments=4, loc=(0.0, -0.186, 0.132), rot=(math.pi * 0.5, 0.0, 0.0), mat_index=1)
    finalize_sculpt(bpy, "HopperSkull", bm_sk, [mat_bone, mat_socket], uv_scale=4.4)

    # 5) MuzzleSpikes: 4 swept forged deflector fangs pointing along -Y
    bm_sp = bmesh.new()
    for sx in (-0.078, 0.078):
        for sz in (0.046, 0.128):
            add_cylinder_between(bm_sp, (sx, -0.648, sz), (sx * 0.94, -0.748, sz), 0.019, 0.003, segments=6)
    finalize_sculpt(bpy, "MuzzleSpikes", bm_sp, mat_spike, uv_scale=4.5)

    add_muzzle_pivot(bpy, (0.0, -0.680, 0.088), 0.032, mat_iron)


# ---------------------------------------------------------------------------
# 6. vm-impaler (Max 4200 tris, 5 materials, 400 KB)
# ---------------------------------------------------------------------------
def build_vm_impaler(bpy: Any) -> None:
    mat_barrel = pbr.make_pbr_material(
        bpy, "ImpalerBrushedIron", "hammered_dark_iron", tint_hex="#5A626A", tex_size=64, seed=151, metallic=0.88, normal_strength=0.25
    )
    mat_dark = pbr.make_pbr_material(
        bpy, "ImpalerGothicRail", "hammered_dark_iron", tint_hex="#2E343B", tex_size=64, seed=151, metallic=0.84, normal_strength=0.25
    )
    mat_spike = pbr.make_pbr_material(
        bpy,
        "ImpalerRailSpike",
        "hammered_dark_iron",
        tint_hex="#B8C2CA",
        tex_size=64,
        seed=151,
        metallic=0.95,
        normal_strength=0.20,
    )
    mat_brass = pbr.make_pbr_material(
        bpy, "ImpalerBrassDrum", "aged_bronze_filigree", tint_hex="#C29E5E", tex_size=64, seed=152, metallic=0.88, normal_strength=0.28
    )
    mat_blood = pbr.make_pbr_material(
        bpy, "ImpalerBattleSplatter", "scarred_demon_skin", tint_hex="#4D1512", tex_size=64, seed=153, metallic=0.18, normal_strength=0.30
    )

    # 1) RivetedBarrel: heavy battle-scarred hollow iron barrel w/ stepped riveted collars (ref-07!)
    bm_bar = bmesh.new()
    add_hollow_barrel(bm_bar, (0.0, -0.05, 0.078), (0.0, -0.725, 0.078), 0.060, 0.054, 0.032, segments=18, mat_index=0)
    for cy, rad in [(-0.18, 0.070), (-0.38, 0.066), (-0.56, 0.064), (-0.69, 0.068)]:
        add_cone(bm_bar, rad, rad, 0.038, segments=16, loc=(0.0, cy, 0.078), rot=(math.pi * 0.5, 0.0, 0.0), mat_index=1)
        for k in range(8):
            a = (2.0 * math.pi * k) / 8.0 + math.pi / 8.0
            add_cone(
                bm_bar,
                0.008,
                0.005,
                0.012,
                segments=6,
                loc=(math.cos(a) * (rad + 0.004), cy, 0.078 + math.sin(a) * (rad + 0.004)),
                rot=(0.0, math.pi * 0.5 - a, 0.0),
                mat_index=0,
            )
    # Battle-stained crimson patina sleeve near muzzle (ref-07!)
    add_cone(bm_bar, 0.058, 0.057, 0.090, segments=16, loc=(0.0, -0.625, 0.078), rot=(math.pi * 0.5, 0.0, 0.0), mat_index=2)
    finalize_sculpt(bpy, "RivetedBarrel", bm_bar, [mat_barrel, mat_dark, mat_blood], uv_scale=3.2)

    # 2) GothicRails: arched twin top iron guide rails, vaulted breech chassis & curved trigger guard
    bm_rail = bmesh.new()
    add_arched_hull(bm_rail, (0.146, 0.138), (0.142, 0.132), 0.305, arch_z=0.016, loc=(0.0, 0.062, 0.065), bevel=0.010)
    for sx in (-0.058, 0.058):
        add_arched_hull(bm_rail, (0.024, 0.032), (0.020, 0.028), 0.625, arch_z=0.006, loc=(sx, -0.342, 0.146), bevel=0.004)
        for ry in (-0.12, -0.34, -0.58):
            add_box(bm_rail, (0.024, 0.038, 0.056), loc=(sx, ry, 0.118), bevel=0.004)
    # Front gothic iron sight arch
    add_curved_shroud_arc(bm_rail, 0.140, 0.036, 0.048, -0.668, -0.692, 0.0, 180.0, arc_segs=10)
    # Grip, curved trigger guard & heavy rear buttstock
    add_arched_hull(bm_rail, (0.054, 0.078), (0.056, 0.078), 0.148, arch_z=0.006, loc=(0.0, 0.082, -0.056), rot=(-0.26, 0.0, 0.0), bevel=0.008)
    add_curved_trigger_guard(bm_rail, -0.048, 0.058, -0.004, 0.044, width=0.024)
    add_arched_hull(bm_rail, (0.078, 0.098), (0.084, 0.102), 0.165, arch_z=0.010, loc=(0.0, 0.222, 0.038), bevel=0.009)
    finalize_sculpt(bpy, "GothicRails", bm_rail, mat_dark, uv_scale=3.4)

    # 3) BrassDrum: weathered fluted brass rotary spike magazine centered on its rotary axis (ref-07!)
    bm_drum = bmesh.new()
    drum_pivot = (0.0, 0.005, 0.092)
    add_cylinder_between(bm_drum, (0.0, 0.112, 0.092), (0.0, -0.102, 0.092), 0.075, 0.075, 16, mat_index=0)
    for k in range(8):
        a = (2.0 * math.pi * k) / 8.0
        add_cylinder_between(
            bm_drum,
            (math.cos(a) * 0.077, 0.102, 0.092 + math.sin(a) * 0.077),
            (math.cos(a) * 0.077, -0.092, 0.092 + math.sin(a) * 0.077),
            0.015,
            0.015,
            8,
            mat_index=1,
        )
    finalize_sculpt(bpy, "BrassDrum", bm_drum, [mat_brass, mat_dark], uv_scale=4.0, pivot_local=drum_pivot)

    # 4) LoadedSpike: heavy flanged steel railway spike protruding cleanly along -Y
    bm_sp = bmesh.new()
    add_cylinder_between(bm_sp, (0.0, -0.600, 0.078), (0.0, -0.825, 0.078), 0.023, 0.017, 6)
    add_cylinder_between(bm_sp, (0.0, -0.825, 0.078), (0.0, -0.935, 0.078), 0.019, 0.002, 4)
    finalize_sculpt(bpy, "LoadedSpike", bm_sp, mat_spike, uv_scale=4.4)

    add_muzzle_pivot(bpy, (0.0, -0.735, 0.078), 0.028, mat_dark)


# ---------------------------------------------------------------------------
# 7. vm-bfc (Ballistic Force Crossbow — Max 5200 tris, 6 materials, 480 KB)
# ---------------------------------------------------------------------------
def build_vm_bfc(bpy: Any) -> None:
    mat_iron = pbr.make_pbr_material(
        bpy, "BfcDarkIron", "hammered_dark_iron", tint_hex="#2A3037", tex_size=64, seed=161, metallic=0.86, normal_strength=0.25
    )
    mat_steel = pbr.make_pbr_material(
        bpy, "BfcLimbSteel", "hammered_dark_iron", tint_hex="#46505A", tex_size=64, seed=161, metallic=0.90, normal_strength=0.24
    )
    mat_bronze = pbr.make_pbr_material(
        bpy, "BfcBronzeFiligree", "aged_bronze_filigree", tint_hex="#CEA040", tex_size=64, seed=162, metallic=0.92, normal_strength=0.28
    )
    mat_cable = pbr.make_pbr_material(
        bpy,
        "BfcPlasmaCable",
        "glowing_plasma_acid",
        tint_hex="#7EE6F2",
        emission_hex="#7EE6F2",
        emission_strength=2.4,
        tex_size=48,
        seed=163,
        normal_strength=0.18,
    )
    mat_bolt_core = pbr.make_pbr_material(
        bpy,
        "BfcEmeraldCore",
        "glowing_plasma_acid",
        tint_hex="#7CFF9E",
        emission_hex="#7CFF9E",
        emission_strength=3.2,
        tex_size=48,
        seed=163,
        normal_strength=0.18,
    )
    mat_bolt_gold = pbr.make_pbr_material(
        bpy,
        "BfcGoldEdge",
        "aged_bronze_filigree",
        tint_hex="#FFE080",
        emission_hex="#FFE080",
        emission_strength=1.2,
        tex_size=64,
        seed=162,
        metallic=0.85,
        normal_strength=0.22,
    )

    # 1) CrossbowStock: ornate vaulted dark-iron & aged-bronze gothic spine, stirrup & curved trigger guard
    bm_st = bmesh.new()
    add_arched_hull(bm_st, (0.118, 0.094), (0.112, 0.088), 0.785, arch_z=0.012, loc=(0.0, -0.220, 0.048), bevel=0.010, mat_index=0)
    for sx in (-0.052, 0.052):
        add_arched_hull(bm_st, (0.026, 0.036), (0.022, 0.032), 0.725, arch_z=0.006, loc=(sx, -0.240, 0.102), bevel=0.004, mat_index=1)
    # Heavy gothic prod-riser head & forged foot-stirrup hoop
    add_arched_hull(bm_st, (0.228, 0.138), (0.212, 0.128), 0.145, arch_z=0.018, loc=(0.0, -0.580, 0.068), bevel=0.010, mat_index=0)
    add_arched_hull(bm_st, (0.176, 0.116), (0.162, 0.106), 0.062, arch_z=0.012, loc=(0.0, -0.662, 0.062), bevel=0.007, mat_index=1)
    # Grip, curved trigger guard & heavy arbalest stock butt
    add_arched_hull(bm_st, (0.058, 0.088), (0.060, 0.088), 0.148, arch_z=0.006, loc=(0.0, 0.082, -0.056), rot=(-0.28, 0.0, 0.0), bevel=0.008, mat_index=0)
    add_curved_trigger_guard(bm_st, -0.052, 0.056, -0.004, 0.045, width=0.028, mat_index=1)
    add_arched_hull(bm_st, (0.086, 0.122), (0.092, 0.118), 0.165, arch_z=0.012, loc=(0.0, 0.212, 0.028), bevel=0.010, mat_index=0)
    finalize_sculpt(bpy, "CrossbowStock", bm_st, [mat_iron, mat_bronze], uv_scale=3.2)

    # 2) BowLimbs: sweeping 3-segment curved horned quad torsion limbs w/ ornate bronze pulley cams & horns
    bm_limbs = bmesh.new()
    for side in (-1.0, 1.0):
        # Upper curved sweeping limb (3 smooth segments)
        u_pts = [
            (side * 0.095, -0.580, 0.088),
            (side * 0.235, -0.545, 0.102),
            (side * 0.375, -0.465, 0.118),
            (side * 0.495, -0.340, 0.130),
        ]
        u_rads = [0.044, 0.036, 0.028, 0.020]
        for i in range(3):
            add_cylinder_between(bm_limbs, u_pts[i], u_pts[i + 1], u_rads[i], u_rads[i + 1], 10, mat_index=0)
        # Lower curved sweeping prod limb
        l_pts = [
            (side * 0.095, -0.580, 0.044),
            (side * 0.225, -0.550, 0.036),
            (side * 0.355, -0.472, 0.042),
            (side * 0.468, -0.350, 0.052),
        ]
        l_rads = [0.032, 0.026, 0.020, 0.015]
        for i in range(3):
            add_cylinder_between(bm_limbs, l_pts[i], l_pts[i + 1], l_rads[i], l_rads[i + 1], 10, mat_index=0)
        # Mid-limb bronze reinforcing collar
        add_cylinder_between(bm_limbs, u_pts[1], l_pts[1], 0.016, 0.016, 8, mat_index=1)
        # Bronze filigree pulley cam drum & curved demonic horn finial
        add_cylinder_between(
            bm_limbs, (side * 0.482, -0.340, 0.042), (side * 0.482, -0.340, 0.148), 0.034, 0.034, 12, mat_index=1
        )
        add_cylinder_between(
            bm_limbs, (side * 0.492, -0.335, 0.132), (side * 0.548, -0.295, 0.185), 0.022, 0.003, 6, mat_index=1
        )
    finalize_sculpt(bpy, "BowLimbs", bm_limbs, [mat_steel, mat_bronze], uv_scale=3.2)

    # 3) TensionCables: taut glowing plasma-steel bowstrings from pulley cams to bolt nock
    bm_cab = bmesh.new()
    for side in (-1.0, 1.0):
        add_cylinder_between(bm_cab, (side * 0.475, -0.340, 0.118), (0.0, -0.038, 0.115), 0.0075, 0.0075, 8)
        add_cylinder_between(bm_cab, (side * 0.475, -0.340, 0.062), (0.0, -0.038, 0.095), 0.0065, 0.0065, 8)
    finalize_sculpt(bpy, "TensionCables", bm_cab, mat_cable, uv_scale=5.0)

    # 4) ColossalBolt: massive winged emerald-gold quarrel bolt w/ crystal broadhead & swept golden wings
    bm_bolt = bmesh.new()
    add_cylinder_between(bm_bolt, (0.0, -0.030, 0.112), (0.0, -0.680, 0.112), 0.022, 0.028, 12, mat_index=0)
    add_cylinder_between(bm_bolt, (0.0, -0.680, 0.112), (0.0, -0.865, 0.112), 0.046, 0.003, 6, mat_index=0)
    # Golden-edge collar rings & swept broadhead wings + rear fletching fins
    add_cone(bm_bolt, 0.034, 0.034, 0.026, segments=10, loc=(0.0, -0.665, 0.112), rot=(math.pi * 0.5, 0.0, 0.0), mat_index=1)
    for sx in (-1.0, 1.0):
        add_arched_hull(
            bm_bolt,
            (0.088, 0.012),
            (0.024, 0.008),
            0.125,
            arch_z=0.003,
            loc=(sx * 0.048, -0.685, 0.112),
            rot=(0.0, 0.0, sx * 0.46),
            bevel=0.002,
            mat_index=1,
        )
        add_arched_hull(
            bm_bolt,
            (0.060, 0.010),
            (0.020, 0.008),
            0.105,
            arch_z=0.002,
            loc=(sx * 0.036, -0.112, 0.112),
            rot=(0.0, 0.0, sx * 0.30),
            bevel=0.002,
            mat_index=1,
        )
    finalize_sculpt(bpy, "ColossalBolt", bm_bolt, [mat_bolt_core, mat_bolt_gold], uv_scale=4.0)

    add_muzzle_pivot(bpy, (0.0, -0.665, 0.068), 0.022, mat_iron)


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "vm-combat-shotgun"))
    builders = {
        "vm-combat-shotgun": build_vm_combat_shotgun,
        "vm-super-shotgun": build_vm_super_shotgun,
        "vm-accelerator": build_vm_accelerator,
        "vm-chainshot": build_vm_chainshot,
        "vm-shredder": build_vm_shredder,
        "vm-impaler": build_vm_impaler,
        "vm-bfc": build_vm_bfc,
    }
    fn = builders.get(variant)
    if fn is None:
        raise ValueError(f"Unknown weapon viewmodel variant: {variant}")
    fn(bpy)
