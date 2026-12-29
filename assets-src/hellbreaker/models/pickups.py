"""Procedural sculpted Blender generators for Hellbreaker's 9 Gothic Dark-Medieval Pickups.

Variants (via params["variant"]):
  - "pickup-health"      : Hexagonal dark-iron & bronze reliquary cage enclosing a glowing cobalt-blue
                           plasma canister with raised glowing medical cross crests on front & back.
  - "pickup-armor"       : Sculpted Praetor gothic heater-plate armor shard (olive-iron + riveted
                           aged-bronze chevron border + recessed glowing emerald energy seams).
  - "pickup-shells"      : Fanned trio of heavy 12-gauge gothic buckshot shells (crimson ribbed hulls,
                           forged brass rims, glowing amber primer cores) in a riveted iron clasp.
  - "pickup-ammo"        : Iron-bound Sentinel munitions coffer (chamfered dark-iron war crate,
                           bronze corner brackets & latches, arched carry handle, cyan core strip).
  - "pickup-gold"        : Stacked hammered Sentinel gold bullion bars in an iron cradle crowned by
                           an upright embossed glowing triangular Sentinel Crest.
  - "pickup-ruby"        : Faceted asymmetric double-terminated Blood Ruby spire gripped by four
                           curved blackened-bronze gothic talons on an octagonal iron pedestal.
  - "pickup-wraithstone" : Tall faceted Arcane Violet Wraithstone prism encircled by a tilted notched
                           aged-bronze runic astrolabe collar with twisted iron base prongs.
  - "pickup-essence"     : Caged Hell-Heart relic — jagged obsidian-iron thorny meridian rib-cage
                           enclosing a blazing molten-orange hellfire core sphere.
  - "pickup-sigil"       : Ornate winged dark-bronze Extra-Life medallion featuring a sculpted glowing
                           emerald horned gothic skull relief & halo crown.

Coordinate convention (Blender Z-up, -Y forward -> glTF Y-up, +Z forward):
  - pivot="center": normalized around origin by models.json; every model is sculpted for 360-degree
    readability as pickups rotate continuously in-game.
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
# BMesh Sculpting Helpers
# ---------------------------------------------------------------------------
def add_edge_split(obj: Any, angle_deg: float = 52.0) -> Any:
    """Split sharp bevel seams while preserving smooth shading across curved surfaces."""
    mod = obj.modifiers.new(name="AutoEdgeSplit", type="EDGE_SPLIT")
    mod.use_edge_angle = True
    mod.split_angle = math.radians(angle_deg)
    mod.use_edge_sharp = False
    return obj


def merge_tmp(
    bm: bmesh.types.BMesh,
    tmp: bmesh.types.BMesh,
    mat_index: int = 0,
) -> None:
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
    segments: int = 8,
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
    segments: int = 6,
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


def add_sphere(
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
    segments: int = 12,
    loc: Vec3Tuple = (0.0, 0.0, 0.0),
    rot: Vec3Tuple = (0.0, 0.0, 0.0),
    scale_xy: tuple[float, float] = (1.0, 1.0),
    angle_offset: float = 0.0,
    cap_bottom: bool = True,
    cap_top: bool = True,
    r_mod: Callable[[float, float], float] | None = None,
    mat_index: int = 0,
) -> None:
    if len(profile) < 2:
        return
    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    sx, sy = scale_xy
    for r_base, z in profile:
        ring: list[bmesh.types.BMVert] = []
        for s in range(segments):
            ang = angle_offset + (2.0 * math.pi * s) / segments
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


def add_tube_along_points(
    bm: bmesh.types.BMesh,
    points: list[Vec3Tuple],
    radii: list[float],
    *,
    sides: int = 6,
    closed_loop: bool = False,
    cap_ends: bool = True,
    mat_index: int = 0,
) -> None:
    """Sweep a polygonal cross-section smoothly along a 3D curve."""
    n_pts = len(points)
    if n_pts < 2:
        return
    vecs = [Vector(p) for p in points]
    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []

    prev_up = Vector((0.0, 0.0, 1.0))
    for i, p in enumerate(vecs):
        if closed_loop:
            tang = vecs[(i + 1) % n_pts] - vecs[(i - 1) % n_pts]
        elif i == 0:
            tang = vecs[1] - vecs[0]
        elif i == n_pts - 1:
            tang = vecs[-1] - vecs[-2]
        else:
            tang = vecs[i + 1] - vecs[i - 1]
        if tang.length < 1e-6:
            tang = Vector((0.0, 0.0, 1.0))
        else:
            tang = tang.normalized()

        # Parallel transport frame to avoid twist artifacts
        if abs(tang.dot(prev_up)) > 0.96:
            ref = Vector((1.0, 0.0, 0.0)) if abs(tang.x) < 0.8 else Vector((0.0, 1.0, 0.0))
        else:
            ref = prev_up
        side_x = tang.cross(ref).normalized()
        side_y = side_x.cross(tang).normalized()
        prev_up = side_y

        rad = radii[i]
        ring: list[bmesh.types.BMVert] = []
        for s in range(sides):
            ang = (2.0 * math.pi * s) / sides
            offset = (side_x * math.cos(ang) + side_y * math.sin(ang)) * rad
            ring.append(tmp.verts.new(p + offset))
        rings.append(ring)

    ring_pairs = n_pts if closed_loop else n_pts - 1
    for i in range(ring_pairs):
        r0 = rings[i]
        r1 = rings[(i + 1) % n_pts]
        for s in range(sides):
            sn = (s + 1) % sides
            try:
                tmp.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            except ValueError:
                pass

    if not closed_loop and cap_ends:
        if radii[0] > 1e-4:
            try:
                tmp.faces.new(list(reversed(rings[0])))
            except ValueError:
                pass
        if radii[-1] > 1e-4:
            try:
                tmp.faces.new(rings[-1])
            except ValueError:
                pass

    merge_tmp(bm, tmp, mat_index=mat_index)


def add_extruded_polygon(
    bm: bmesh.types.BMesh,
    pts_xz: list[tuple[float, float]],
    thickness_y: float,
    *,
    bevel_inset: float = 0.0,
    bevel_depth: float = 0.0,
    y_center: float = 0.0,
    curve_x_to_y: Callable[[float, float], float] | None = None,
    mat_index: int = 0,
) -> None:
    """Extrude a 2D (x, z) silhouette symmetrically along Y with optional front/back chamfer."""
    n = len(pts_xz)
    if n < 3:
        return
    cx = sum(p[0] for p in pts_xz) / n
    cz = sum(p[1] for p in pts_xz) / n
    hy = thickness_y * 0.5
    bd = min(bevel_depth, hy * 0.75)

    def make_ring(scale_in: float, y_off: float) -> list[bmesh.types.BMVert]:
        ring: list[bmesh.types.BMVert] = []
        for x, z in pts_xz:
            nx = cx + (x - cx) * (1.0 - scale_in)
            nz = cz + (z - cz) * (1.0 - scale_in)
            cy = y_center + (curve_x_to_y(nx, nz) if curve_x_to_y is not None else 0.0)
            ring.append(tmp.verts.new((nx, cy + y_off, nz)))
        return ring

    tmp = bmesh.new()
    if bevel_inset > 1e-4 and bd > 1e-4:
        r_front_cap = make_ring(bevel_inset, -hy)
        r_front_mid = make_ring(0.0, -(hy - bd))
        r_back_mid = make_ring(0.0, hy - bd)
        r_back_cap = make_ring(bevel_inset, hy)
        ring_list = [r_front_cap, r_front_mid, r_back_mid, r_back_cap]
    else:
        ring_list = [make_ring(0.0, -hy), make_ring(0.0, hy)]

    for ri in range(len(ring_list) - 1):
        ra = ring_list[ri]
        rb = ring_list[ri + 1]
        for s in range(n):
            sn = (s + 1) % n
            try:
                tmp.faces.new((ra[s], ra[sn], rb[sn], rb[s]))
            except ValueError:
                pass

    try:
        tmp.faces.new(list(reversed(ring_list[0])))
    except ValueError:
        pass
    try:
        tmp.faces.new(ring_list[-1])
    except ValueError:
        pass

    merge_tmp(bm, tmp, mat_index=mat_index)


def add_trapezoid_ingot(
    bm: bmesh.types.BMesh,
    bottom_xy: tuple[float, float],
    top_xy: tuple[float, float],
    height: float,
    *,
    loc: Vec3Tuple = (0.0, 0.0, 0.0),
    rot: Vec3Tuple = (0.0, 0.0, 0.0),
    bevel: float = 0.012,
    mat_index: int = 0,
) -> None:
    """Create a chamfered trapezoidal bullion bar."""
    bx, by = bottom_xy[0] * 0.5, bottom_xy[1] * 0.5
    tx, ty = top_xy[0] * 0.5, top_xy[1] * 0.5
    hz = height * 0.5
    tmp = bmesh.new()
    v0 = tmp.verts.new((-bx, -by, -hz))
    v1 = tmp.verts.new((bx, -by, -hz))
    v2 = tmp.verts.new((bx, by, -hz))
    v3 = tmp.verts.new((-bx, by, -hz))
    v4 = tmp.verts.new((-tx, -ty, hz))
    v5 = tmp.verts.new((tx, -ty, hz))
    v6 = tmp.verts.new((tx, ty, hz))
    v7 = tmp.verts.new((-tx, ty, hz))
    tmp.faces.new((v3, v2, v1, v0))
    tmp.faces.new((v4, v5, v6, v7))
    tmp.faces.new((v0, v1, v5, v4))
    tmp.faces.new((v1, v2, v6, v5))
    tmp.faces.new((v2, v3, v7, v6))
    tmp.faces.new((v3, v0, v4, v7))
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


def add_crystal_prism(
    bm: bmesh.types.BMesh,
    radius: float,
    half_height: float,
    *,
    sides: int = 6,
    tip_top: float = 0.24,
    tip_bot: float = 0.16,
    waist_taper: float = 0.88,
    scale_xy: tuple[float, float] = (1.0, 0.82),
    loc: Vec3Tuple = (0.0, 0.0, 0.0),
    rot: Vec3Tuple = (0.0, 0.0, 0.0),
    asymmetry: float = 0.08,
    mat_index: int = 0,
) -> None:
    """Create a sharp faceted double-terminated crystal prism with subtle organic asymmetry."""
    tmp = bmesh.new()
    sx, sy = scale_xy
    z_top = half_height
    z_shoulder = half_height - tip_top
    z_waist = -half_height + tip_bot
    z_bot = -half_height

    v_top = tmp.verts.new((asymmetry * radius, -0.4 * asymmetry * radius, z_top))
    v_bot = tmp.verts.new((-0.5 * asymmetry * radius, 0.3 * asymmetry * radius, z_bot))

    r_upper: list[bmesh.types.BMVert] = []
    r_lower: list[bmesh.types.BMVert] = []
    for s in range(sides):
        ang = (2.0 * math.pi * s) / sides + math.pi / sides
        wobble = 1.0 + asymmetry * math.sin(ang * 2.0 + 0.6)
        ru = radius * wobble
        rl = radius * waist_taper * (1.0 - 0.5 * asymmetry * math.cos(ang * 2.0))
        z_u = z_shoulder + 0.05 * half_height * math.cos(ang + 0.4)
        z_l = z_waist - 0.04 * half_height * math.sin(ang)
        r_upper.append(tmp.verts.new((math.cos(ang) * ru * sx, math.sin(ang) * ru * sy, z_u)))
        r_lower.append(tmp.verts.new((math.cos(ang) * rl * sx, math.sin(ang) * rl * sy, z_l)))

    for s in range(sides):
        sn = (s + 1) % sides
        tmp.faces.new((r_upper[s], r_upper[sn], v_top))
        tmp.faces.new((r_lower[s], r_lower[sn], r_upper[sn], r_upper[s]))
        tmp.faces.new((v_bot, r_lower[sn], r_lower[s]))

    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp, mat_index=mat_index)


# ---------------------------------------------------------------------------
# 1. pickup-health — Hexagonal Reliquary Cobalt Plasma Canister + Medical Cross
# ---------------------------------------------------------------------------
def build_pickup_health(bpy: Any) -> None:
    mat_iron = pbr.make_pbr_material(
        bpy, "HealthDarkIron", "hammered_dark_iron", tint_hex="#262C35", tex_size=128, seed=101, metallic=0.86
    )
    mat_bronze = pbr.make_pbr_material(
        bpy, "HealthAgedBronze", "aged_bronze_filigree", tint_hex="#946C3B", tex_size=128, seed=102, metallic=0.88
    )
    mat_plasma = pbr.make_pbr_material(
        bpy,
        "HealthCobaltPlasma",
        "glowing_plasma_acid",
        tint_hex="#2E9CFF",
        emission_hex="#2E9CFF",
        emission_strength=2.5,
        tex_size=128,
        seed=103,
        metallic=0.1,
    )
    mat_cross = pbr.make_pbr_material(
        bpy,
        "HealthCrossGlow",
        "glowing_plasma_acid",
        tint_hex="#A6DCFF",
        emission_hex="#B8E6FF",
        emission_strength=3.0,
        tex_size=128,
        seed=104,
        metallic=0.05,
    )

    bm = bmesh.new()

    # Central hexagonal glowing cobalt plasma canister
    add_lathe(
        bm,
        [
            (0.085, -0.175),
            (0.118, -0.155),
            (0.125, -0.105),
            (0.125, 0.105),
            (0.118, 0.155),
            (0.085, 0.175),
        ],
        segments=6,
        angle_offset=math.pi / 6.0,
        mat_index=2,
    )

    # Heavy tapered hexagonal dark-iron bottom & top reliquary caps
    add_lathe(
        bm,
        [
            (0.092, -0.255),
            (0.138, -0.232),
            (0.158, -0.195),
            (0.152, -0.152),
            (0.130, -0.145),
        ],
        segments=6,
        angle_offset=math.pi / 6.0,
        mat_index=0,
    )
    add_lathe(
        bm,
        [
            (0.130, 0.145),
            (0.152, 0.152),
            (0.158, 0.195),
            (0.138, 0.232),
            (0.072, 0.258),
            (0.018, 0.280),
        ],
        segments=6,
        angle_offset=math.pi / 6.0,
        mat_index=0,
    )

    # Aged-bronze stepped collar rings at top & bottom of canister + top crown finial ring
    for z_ring in (-0.154, 0.154):
        add_lathe(
            bm,
            [
                (0.136, z_ring - 0.015),
                (0.158, z_ring - 0.008),
                (0.158, z_ring + 0.008),
                (0.136, z_ring + 0.015),
            ],
            segments=6,
            angle_offset=math.pi / 6.0,
            mat_index=1,
        )
    add_lathe(
        bm,
        [(0.078, 0.230), (0.095, 0.242), (0.075, 0.254)],
        segments=6,
        angle_offset=math.pi / 6.0,
        mat_index=1,
    )

    # 4 heavy diagonal dark-iron cage buttress ribs (leaving front -Y and back +Y wide open!)
    for deg in (42.0, 138.0, 222.0, 318.0):
        ang = math.radians(deg)
        ca, sa = math.cos(ang), math.sin(ang)
        add_cylinder_between(
            bm,
            (ca * 0.145, sa * 0.145, -0.185),
            (ca * 0.145, sa * 0.145, 0.185),
            0.018,
            0.018,
            segments=5,
            mat_index=0,
        )
        # Mid-rib bronze clamp flange & rivet
        add_box(
            bm,
            (0.036, 0.036, 0.056),
            loc=(ca * 0.148, sa * 0.148, 0.0),
            rot=(0.0, 0.0, ang),
            bevel=0.006,
            mat_index=1,
        )

    # Twin side carry-flanges along +-X for gothic silhouette breadth
    for sx in (-1.0, 1.0):
        add_box(
            bm,
            (0.044, 0.056, 0.215),
            loc=(sx * 0.158, 0.0, 0.0),
            bevel=0.008,
            mat_index=0,
        )
        add_box(
            bm,
            (0.054, 0.036, 0.064),
            loc=(sx * 0.168, 0.0, 0.0),
            bevel=0.006,
            mat_index=1,
        )

    # Raised beveled bronze bezel + blazing white-cyan medical cross crest on BOTH front (-Y) and back (+Y)
    for sy in (-1.0, 1.0):
        # Octagonal bronze cross frame bezel
        add_box(
            bm,
            (0.132, 0.022, 0.132),
            loc=(0.0, sy * 0.126, 0.0),
            rot=(0.0, math.pi * 0.25, 0.0),
            bevel=0.006,
            mat_index=1,
        )
        # Recessed dark-iron backing behind cross for razor-sharp contrast
        add_box(
            bm,
            (0.106, 0.016, 0.106),
            loc=(0.0, sy * 0.134, 0.0),
            rot=(0.0, math.pi * 0.25, 0.0),
            bevel=0.004,
            mat_index=0,
        )
        # Glowing vertical & horizontal bars of the medical cross
        add_box(
            bm,
            (0.034, 0.024, 0.114),
            loc=(0.0, sy * 0.144, 0.0),
            bevel=0.005,
            mat_index=3,
        )
        add_box(
            bm,
            (0.114, 0.024, 0.034),
            loc=(0.0, sy * 0.144, 0.0),
            bevel=0.005,
            mat_index=3,
        )

    obj = pbr.new_sculpted_object(
        bpy,
        "PickupHealthCanister",
        bm,
        [mat_iron, mat_bronze, mat_plasma, mat_cross],
        smooth=True,
        uv_scale=2.2,
    )
    add_edge_split(obj, 50.0)


# ---------------------------------------------------------------------------
# 2. pickup-armor — Sculpted Praetor Gothic Heater-Plate Armor Shard
# ---------------------------------------------------------------------------
def build_pickup_armor(bpy: Any) -> None:
    mat_olive = pbr.make_pbr_material(
        bpy,
        "ArmorPraetorOlive",
        "weathered_olive_armor",
        tint_hex="#4A5D47",
        tex_size=128,
        seed=201,
        metallic=0.68,
        roughness_scale=0.90,
    )
    mat_bronze = pbr.make_pbr_material(
        bpy, "ArmorBronzeTrim", "aged_bronze_filigree", tint_hex="#9A723E", tex_size=128, seed=202, metallic=0.86
    )
    mat_iron = pbr.make_pbr_material(
        bpy, "ArmorDarkIron", "hammered_dark_iron", tint_hex="#24292F", tex_size=128, seed=203, metallic=0.85
    )
    mat_emerald = pbr.make_pbr_material(
        bpy,
        "ArmorEmeraldCore",
        "glowing_plasma_acid",
        tint_hex="#18C84E",
        emission_hex="#20E85C",
        emission_strength=2.6,
        tex_size=128,
        seed=204,
        metallic=0.08,
    )

    bm = bmesh.new()

    # Subtle forward convex curvature like a real forged cuirass breastplate
    def cuirass_curve(x: float, z: float) -> float:
        return 0.22 * (x * x) + 0.06 * (z * z)

    # Outer dark-iron armored backing chassis (heater-cuirass silhouette)
    chassis_pts = [
        (-0.225, 0.205),
        (-0.110, 0.248),
        (0.000, 0.215),
        (0.110, 0.248),
        (0.225, 0.205),
        (0.200, 0.035),
        (0.140, -0.135),
        (0.000, -0.265),
        (-0.140, -0.135),
        (-0.200, 0.035),
    ]
    add_extruded_polygon(
        bm,
        chassis_pts,
        thickness_y=0.084,
        bevel_inset=0.08,
        bevel_depth=0.018,
        y_center=0.012,
        curve_x_to_y=cuirass_curve,
        mat_index=2,
    )

    # Sculpted olive-iron front chest armor plate (layered over backing)
    plate_pts = [
        (-0.205, 0.190),
        (-0.100, 0.226),
        (0.000, 0.188),
        (0.100, 0.226),
        (0.205, 0.190),
        (0.178, 0.032),
        (0.122, -0.122),
        (0.000, -0.236),
        (-0.122, -0.122),
        (-0.178, 0.032),
    ]
    add_extruded_polygon(
        bm,
        plate_pts,
        thickness_y=0.064,
        bevel_inset=0.10,
        bevel_depth=0.018,
        y_center=-0.022,
        curve_x_to_y=cuirass_curve,
        mat_index=0,
    )

    # Rear contoured olive armor plate (for crisp 360-degree spin appeal)
    add_extruded_polygon(
        bm,
        [(x * 0.88, z * 0.88) for (x, z) in plate_pts],
        thickness_y=0.044,
        bevel_inset=0.10,
        bevel_depth=0.012,
        y_center=0.044,
        curve_x_to_y=cuirass_curve,
        mat_index=0,
    )

    # Raised bronze gothic shoulder pauldron flanges & lower V-chevron border rails
    for sx in (-1.0, 1.0):
        # Upper shoulder flange
        add_box(
            bm,
            (0.140, 0.092, 0.044),
            loc=(sx * 0.148, -0.006 + cuirass_curve(sx * 0.148, 0.21), 0.216),
            rot=(0.0, sx * 0.28, -sx * 0.14),
            bevel=0.008,
            mat_index=1,
        )
        # Diagonal lower bronze chevron border rails (tightly hugging outer heater edge)
        add_cylinder_between(
            bm,
            (sx * 0.196, -0.008 + cuirass_curve(sx * 0.196, 0.05), 0.045),
            (sx * 0.132, -0.014 + cuirass_curve(sx * 0.132, -0.135), -0.135),
            0.022,
            0.022,
            segments=6,
            mat_index=1,
        )
        add_cylinder_between(
            bm,
            (sx * 0.132, -0.014 + cuirass_curve(sx * 0.132, -0.135), -0.135),
            (0.0, -0.018 + cuirass_curve(0.0, -0.258), -0.258),
            0.022,
            0.024,
            segments=6,
            mat_index=1,
        )
        # Riveted bronze studs along pectoral border
        for rx, rz in ((0.165, 0.155), (0.142, 0.025), (0.088, -0.105)):
            add_sphere(
                bm,
                (sx * rx, -0.055 + cuirass_curve(sx * rx, rz), rz),
                (0.014, 0.010, 0.014),
                subdivisions=1,
                mat_index=1,
            )

    # Central sculpted bronze collar gorget keystone at top center
    add_box(
        bm,
        (0.095, 0.094, 0.055),
        loc=(0.0, -0.006, 0.190),
        bevel=0.009,
        mat_index=1,
    )

    # Recessed glowing emerald sternum core & twin angled pectoral energy seams (front & back!)
    for sy in (-1.0, 1.0):
        y_off = -0.053 if sy < 0.0 else 0.065
        # Central vertical emerald energy spine
        add_box(
            bm,
            (0.032, 0.018, 0.295),
            loc=(0.0, y_off, -0.018),
            bevel=0.005,
            mat_index=3,
        )
        # Upper & lower glowing emerald V-chevrons
        for sx in (-1.0, 1.0):
            add_cylinder_between(
                bm,
                (0.0, y_off - sy * 0.002, 0.088),
                (sx * 0.136, y_off + cuirass_curve(sx * 0.136, 0.142), 0.142),
                0.014,
                0.011,
                segments=6,
                mat_index=3,
            )
            add_cylinder_between(
                bm,
                (0.0, y_off - sy * 0.002, -0.030),
                (sx * 0.118, y_off + cuirass_curve(sx * 0.118, 0.032), 0.032),
                0.014,
                0.010,
                segments=6,
                mat_index=3,
            )
            add_cylinder_between(
                bm,
                (0.0, y_off - sy * 0.002, -0.145),
                (sx * 0.082, y_off + cuirass_curve(sx * 0.082, -0.082), -0.082),
                0.012,
                0.009,
                segments=6,
                mat_index=3,
            )

    # Clean sculpted side bronze flank ribs + recessed emerald vent slot
    for sx in (-1.0, 1.0):
        add_box(
            bm,
            (0.024, 0.056, 0.125),
            loc=(sx * 0.214, 0.016, 0.105),
            rot=(0.0, sx * 0.12, 0.0),
            bevel=0.005,
            mat_index=1,
        )

    obj = pbr.new_sculpted_object(
        bpy,
        "PickupArmorPlate",
        bm,
        [mat_olive, mat_bronze, mat_iron, mat_emerald],
        smooth=True,
        uv_scale=2.2,
    )
    add_edge_split(obj, 50.0)


# ---------------------------------------------------------------------------
# 3. pickup-shells — Three 12-Gauge Gothic Buckshot Shells in Iron Clasp
# ---------------------------------------------------------------------------
def build_pickup_shells(bpy: Any) -> None:
    mat_crimson = pbr.make_pbr_material(
        bpy,
        "ShellCrimsonHull",
        "weathered_olive_armor",
        tint_hex="#B42218",
        tex_size=128,
        seed=301,
        metallic=0.22,
        roughness_scale=0.86,
    )
    mat_brass = pbr.make_pbr_material(
        bpy,
        "ShellForgedBrass",
        "aged_bronze_filigree",
        tint_hex="#CFA03E",
        tex_size=128,
        seed=302,
        metallic=0.92,
        roughness_scale=0.66,
    )
    mat_iron = pbr.make_pbr_material(
        bpy, "ShellIronClasp", "hammered_dark_iron", tint_hex="#242930", tex_size=128, seed=303, metallic=0.86
    )
    mat_amber = pbr.make_pbr_material(
        bpy,
        "ShellAmberPrimer",
        "glowing_plasma_acid",
        tint_hex="#FF9A1F",
        emission_hex="#FFA82B",
        emission_strength=2.5,
        tex_size=128,
        seed=304,
        metallic=0.08,
    )

    bm = bmesh.new()

    # 3 heavy 12-gauge shells fanned heroically (-14 deg, 0 deg, +14 deg)
    shell_specs = [
        (-0.140, 0.0, -0.015, 0.24),
        (0.000, 0.0, 0.016, 0.00),
        (0.140, 0.0, -0.015, -0.24),
    ]
    for sx, sy, sz, tilt_y in shell_specs:
        rot = (0.0, tilt_y, 0.0)
        # Forged brass flanged rim & high-brass base cup
        add_lathe(
            bm,
            [
                (0.068, -0.220),
                (0.068, -0.204),
                (0.059, -0.198),
                (0.060, -0.072),
            ],
            segments=8,
            loc=(sx, sy, sz),
            rot=rot,
            mat_index=1,
        )
        # Ribbed crimson hull cylinder with beveled crimp muzzle
        add_lathe(
            bm,
            [
                (0.056, -0.074),
                (0.057, 0.040),
                (0.052, 0.052),
                (0.057, 0.064),
                (0.056, 0.198),
                (0.042, 0.218),
            ],
            segments=8,
            loc=(sx, sy, sz),
            rot=rot,
            mat_index=0,
        )
        # Glowing amber energy charge collar band + glowing top crimp core & bottom primer cap
        add_lathe(
            bm,
            [
                (0.059, 0.128),
                (0.061, 0.145),
                (0.059, 0.160),
            ],
            segments=8,
            loc=(sx, sy, sz),
            rot=rot,
            mat_index=3,
        )
        rot_mat = Euler(rot, "XYZ").to_matrix()
        top_p = Vector((sx, sy, sz)) + rot_mat @ Vector((0.0, 0.0, 0.216))
        bot_p = Vector((sx, sy, sz)) + rot_mat @ Vector((0.0, 0.0, -0.222))
        add_cone(bm, 0.028, 0.024, 0.018, segments=6, loc=tuple(top_p), rot=rot, mat_index=3)
        add_cone(bm, 0.026, 0.026, 0.012, segments=6, loc=tuple(bot_p), rot=rot, mat_index=3)

    # Riveted dark-iron gothic bandolier clasp binding all 3 shells
    add_box(bm, (0.370, 0.152, 0.088), loc=(0.0, 0.0, -0.028), bevel=0.012, mat_index=2)
    # Raised horizontal gothic iron clamp ribs + side belt-loop brackets
    add_box(bm, (0.392, 0.168, 0.024), loc=(0.0, 0.0, -0.060), bevel=0.005, mat_index=2)
    add_box(bm, (0.392, 0.168, 0.024), loc=(0.0, 0.0, 0.004), bevel=0.005, mat_index=2)
    for sx in (-1.0, 1.0):
        add_box(bm, (0.044, 0.118, 0.115), loc=(sx * 0.200, 0.0, -0.028), bevel=0.008, mat_index=2)
    # Brass clasp bolts on front & back
    for sy in (-1.0, 1.0):
        for bx in (-0.138, 0.0, 0.138):
            add_box(
                bm,
                (0.032, 0.022, 0.038),
                loc=(bx, sy * 0.082, -0.028),
                bevel=0.004,
                mat_index=1,
            )

    obj = pbr.new_sculpted_object(
        bpy,
        "PickupShotgunShells",
        bm,
        [mat_crimson, mat_brass, mat_iron, mat_amber],
        smooth=True,
        uv_scale=2.4,
    )
    add_edge_split(obj, 50.0)


# ---------------------------------------------------------------------------
# 4. pickup-ammo — Iron-Bound Sentinel Munitions Coffer
# ---------------------------------------------------------------------------
def build_pickup_ammo(bpy: Any) -> None:
    mat_iron = pbr.make_pbr_material(
        bpy, "AmmoDarkIron", "hammered_dark_iron", tint_hex="#252B33", tex_size=128, seed=401, metallic=0.86
    )
    mat_bronze = pbr.make_pbr_material(
        bpy, "AmmoAgedBronze", "aged_bronze_filigree", tint_hex="#98703D", tex_size=128, seed=402, metallic=0.88
    )
    mat_cyan = pbr.make_pbr_material(
        bpy,
        "AmmoSentinelCyan",
        "glowing_plasma_acid",
        tint_hex="#2CCCE8",
        emission_hex="#36DDF8",
        emission_strength=2.5,
        tex_size=128,
        seed=403,
        metallic=0.08,
    )

    bm = bmesh.new()

    # Main chamfered dark-iron munitions chest body (horizontal rectangular war-coffer)
    add_box(bm, (0.520, 0.310, 0.250), loc=(0.0, 0.0, -0.035), bevel=0.020, mat_index=0)
    # Stepped beveled heavy iron lid overhanging slightly
    add_box(bm, (0.552, 0.340, 0.078), loc=(0.0, 0.0, 0.112), bevel=0.016, mat_index=0)
    # Heavy armor reinforcement ribs across top lid
    for rx in (-0.185, 0.0, 0.185):
        add_box(bm, (0.046, 0.352, 0.024), loc=(rx, 0.0, 0.156), bevel=0.005, mat_index=0)
    # Heavy beveled dark-iron base plinth feet
    add_box(bm, (0.536, 0.324, 0.034), loc=(0.0, 0.0, -0.165), bevel=0.008, mat_index=0)

    # Recessed glowing Sentinel-cyan energy core strip wrapping all 4 walls
    add_box(bm, (0.530, 0.320, 0.074), loc=(0.0, 0.0, 0.008), bevel=0.006, mat_index=2)
    # Glowing cyan top status indicator strip on lid
    add_box(bm, (0.220, 0.046, 0.020), loc=(0.0, 0.0, 0.154), bevel=0.004, mat_index=2)

    # 4 heavy aged-bronze corner armor brackets (top & bottom) + vertical iron grate bars across glow band
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            # Vertical corner guard post
            add_box(
                bm,
                (0.068, 0.068, 0.295),
                loc=(sx * 0.242, sy * 0.138, -0.010),
                bevel=0.010,
                mat_index=1,
            )
            # Corner lid cap bracket
            add_box(
                bm,
                (0.082, 0.082, 0.068),
                loc=(sx * 0.248, sy * 0.144, 0.122),
                bevel=0.010,
                mat_index=1,
            )
        # Side bronze carry rings/plates
        add_box(bm, (0.026, 0.120, 0.095), loc=(sx * 0.268, 0.0, -0.020), bevel=0.006, mat_index=1)

    # Front (-Y) and Back (+Y) twin bronze clasp latches & center Sentinel escutcheon
    for sy in (-1.0, 1.0):
        for lx in (-0.125, 0.125):
            add_box(
                bm,
                (0.044, 0.036, 0.160),
                loc=(lx, sy * 0.166, 0.038),
                bevel=0.006,
                mat_index=1,
            )
            # Vertical iron rib grate across glow window
            add_box(
                bm,
                (0.022, 0.026, 0.096),
                loc=(lx * 0.5, sy * 0.164, 0.008),
                bevel=0.004,
                mat_index=0,
            )
        # Center gothic diamond lock plate
        add_box(
            bm,
            (0.072, 0.032, 0.072),
            loc=(0.0, sy * 0.168, 0.015),
            rot=(0.0, math.pi * 0.25, 0.0),
            bevel=0.006,
            mat_index=1,
        )

    # Arched forged-iron top carry handle bolted into twin bronze lid lugs
    handle_pts = [
        (-0.145, 0.0, 0.150),
        (-0.142, 0.0, 0.228),
        (-0.088, 0.0, 0.262),
        (0.000, 0.0, 0.270),
        (0.088, 0.0, 0.262),
        (0.142, 0.0, 0.228),
        (0.145, 0.0, 0.150),
    ]
    add_tube_along_points(
        bm,
        handle_pts,
        [0.018, 0.018, 0.021, 0.023, 0.021, 0.018, 0.018],
        sides=6,
        mat_index=0,
    )
    for sx in (-1.0, 1.0):
        add_box(bm, (0.048, 0.068, 0.040), loc=(sx * 0.145, 0.0, 0.162), bevel=0.006, mat_index=1)

    obj = pbr.new_sculpted_object(
        bpy,
        "PickupAmmoCoffer",
        bm,
        [mat_iron, mat_bronze, mat_cyan],
        smooth=True,
        uv_scale=2.0,
    )
    add_edge_split(obj, 50.0)


# ---------------------------------------------------------------------------
# 5. pickup-gold — Stacked Sentinel Gold Bullion & Glowing Triangular Crest
# ---------------------------------------------------------------------------
def build_pickup_gold(bpy: Any) -> None:
    mat_gold = pbr.make_pbr_material(
        bpy,
        "SentinelGoldBullion",
        "aged_bronze_filigree",
        tint_hex="#F5B935",
        tex_size=128,
        seed=501,
        metallic=0.92,
        roughness_scale=0.62,
    )
    mat_iron = pbr.make_pbr_material(
        bpy, "GoldIronCradle", "hammered_dark_iron", tint_hex="#24272E", tex_size=128, seed=502, metallic=0.86
    )
    mat_crest = pbr.make_pbr_material(
        bpy,
        "GoldSentinelGlow",
        "glowing_plasma_acid",
        tint_hex="#FFB41E",
        emission_hex="#FFC42E",
        emission_strength=2.6,
        tex_size=128,
        seed=503,
        metallic=0.18,
    )

    bm = bmesh.new()

    # Heavy riveted dark-iron gothic ingot tray cradle at base
    add_box(bm, (0.450, 0.280, 0.042), loc=(0.0, 0.0, -0.175), bevel=0.010, mat_index=1)
    for sx in (-1.0, 1.0):
        add_box(bm, (0.042, 0.296, 0.072), loc=(sx * 0.218, 0.0, -0.155), bevel=0.008, mat_index=1)
        for sy in (-0.095, 0.095):
            add_sphere(bm, (sx * 0.238, sy, -0.155), (0.014, 0.014, 0.014), subdivisions=1, mat_index=0)

    # Bottom pair of hammered Sentinel gold bullion bars (side-by-side)
    for sy in (-0.068, 0.068):
        add_trapezoid_ingot(
            bm,
            bottom_xy=(0.410, 0.118),
            top_xy=(0.355, 0.088),
            height=0.082,
            loc=(0.0, sy, -0.115),
            bevel=0.010,
            mat_index=0,
        )

    # Top central stacked gold bullion bar (slight heroic yaw for dynamic 3D silhouette)
    add_trapezoid_ingot(
        bm,
        bottom_xy=(0.375, 0.125),
        top_xy=(0.320, 0.092),
        height=0.084,
        loc=(0.0, 0.0, -0.032),
        rot=(0.0, 0.0, 0.12),
        bevel=0.010,
        mat_index=0,
    )

    # Upright iconic DOOM: The Dark Ages Triangular Sentinel Gold Crest rising from the top bar
    # Outer beveled gold triangle frame
    outer_tri = [
        (0.000, 0.265),
        (0.195, -0.018),
        (0.165, -0.048),
        (-0.165, -0.048),
        (-0.195, -0.018),
    ]
    add_extruded_polygon(
        bm,
        outer_tri,
        thickness_y=0.056,
        bevel_inset=0.10,
        bevel_depth=0.012,
        y_center=0.0,
        mat_index=0,
    )
    # Dark-iron gothic triangle inset backing (front & back framing the glowing rune seal)
    mid_tri = [
        (0.000, 0.215),
        (0.145, -0.010),
        (-0.145, -0.010),
    ]
    add_extruded_polygon(
        bm,
        mid_tri,
        thickness_y=0.068,
        bevel_inset=0.08,
        bevel_depth=0.008,
        y_center=0.0,
        mat_index=1,
    )
    # Blazing warm-gold glowing triangular Sentinel core (protruding cleanly on front & back!)
    inner_tri = [
        (0.000, 0.180),
        (0.112, 0.006),
        (-0.112, 0.006),
    ]
    add_extruded_polygon(
        bm,
        inner_tri,
        thickness_y=0.082,
        bevel_inset=0.12,
        bevel_depth=0.010,
        y_center=0.0,
        mat_index=2,
    )
    # Raised metallic gold Sentinel rune sigil bars over both glowing triangle faces
    for sy in (-1.0, 1.0):
        add_box(bm, (0.018, 0.018, 0.105), loc=(0.0, sy * 0.042, 0.078), bevel=0.003, mat_index=0)
        add_box(bm, (0.078, 0.018, 0.018), loc=(0.0, sy * 0.042, 0.088), bevel=0.003, mat_index=0)
        add_box(bm, (0.056, 0.018, 0.016), loc=(0.0, sy * 0.042, 0.050), bevel=0.003, mat_index=0)

    obj = pbr.new_sculpted_object(
        bpy,
        "PickupSentinelGold",
        bm,
        [mat_gold, mat_iron, mat_crest],
        smooth=True,
        uv_scale=2.2,
    )
    add_edge_split(obj, 48.0)


# ---------------------------------------------------------------------------
# 6. pickup-ruby — Faceted Blood Ruby Spire in Blackened-Bronze Gothic Talons
# ---------------------------------------------------------------------------
def build_pickup_ruby(bpy: Any) -> None:
    mat_iron = pbr.make_pbr_material(
        bpy, "RubyIronPedestal", "hammered_dark_iron", tint_hex="#23262E", tex_size=128, seed=601, metallic=0.86
    )
    mat_bronze = pbr.make_pbr_material(
        bpy,
        "RubyBlackenedBronze",
        "aged_bronze_filigree",
        tint_hex="#6E4E2E",
        tex_size=128,
        seed=602,
        metallic=0.88,
        roughness_scale=0.86,
    )
    mat_ruby = pbr.make_pbr_material(
        bpy,
        "RubyBloodCrystal",
        "glowing_plasma_acid",
        tint_hex="#C8141A",
        emission_hex="#E81E24",
        emission_strength=2.5,
        tex_size=128,
        seed=603,
        metallic=0.14,
        roughness_scale=0.52,
    )

    bm = bmesh.new()

    # Stepped octagonal dark-iron gothic chalice pedestal
    add_lathe(
        bm,
        [
            (0.148, -0.255),
            (0.158, -0.232),
            (0.124, -0.205),
            (0.074, -0.178),
            (0.068, -0.132),
            (0.120, -0.095),
            (0.136, -0.068),
            (0.105, -0.055),
        ],
        segments=8,
        mat_index=0,
    )
    # Ornate blackened-bronze chalice collar, base ring & octagonal crown band
    add_lathe(
        bm,
        [
            (0.118, -0.108),
            (0.148, -0.082),
            (0.140, -0.058),
            (0.108, -0.055),
        ],
        segments=8,
        mat_index=1,
    )
    add_lathe(
        bm,
        [(0.145, -0.242), (0.162, -0.232), (0.148, -0.220)],
        segments=8,
        mat_index=1,
    )
    # 4 ornate gothic bronze buttress lugs on pedestal foot
    for i in range(4):
        ang = (math.pi * 0.5) * i
        ca, sa = math.cos(ang), math.sin(ang)
        add_box(
            bm,
            (0.044, 0.032, 0.064),
            loc=(ca * 0.138, sa * 0.138, -0.222),
            rot=(0.0, 0.0, ang),
            bevel=0.006,
            mat_index=1,
        )

    # 4 sweeping curved blackened-bronze gothic claw talons gripping the Blood Ruby
    for i in range(4):
        ang = (math.pi * 0.5) * i + math.pi * 0.25
        ca, sa = math.cos(ang), math.sin(ang)
        pts = [
            (ca * 0.115, sa * 0.115, -0.092),
            (ca * 0.168, sa * 0.168, -0.015),
            (ca * 0.176, sa * 0.176, 0.085),
            (ca * 0.132, sa * 0.132, 0.165),
            (ca * 0.095, sa * 0.095, 0.195),
        ]
        add_tube_along_points(
            bm,
            pts,
            [0.028, 0.025, 0.022, 0.014, 0.004],
            sides=6,
            mat_index=1,
        )
        # Small outer iron spur barb at claw elbow
        add_cylinder_between(
            bm,
            (ca * 0.164, sa * 0.164, 0.025),
            (ca * 0.218, sa * 0.218, 0.055),
            0.016,
            0.003,
            segments=5,
            mat_index=0,
        )

    # Hero asymmetric faceted double-terminated Blood Ruby crystal spire
    add_crystal_prism(
        bm,
        radius=0.132,
        half_height=0.225,
        sides=7,
        tip_top=0.145,
        tip_bot=0.115,
        waist_taper=0.84,
        scale_xy=(1.0, 0.86),
        loc=(0.0, 0.0, 0.082),
        asymmetry=0.10,
        mat_index=2,
    )
    # 2 secondary angled crystal shards erupting asymmetrically from the gem cluster
    add_crystal_prism(
        bm,
        radius=0.068,
        half_height=0.140,
        sides=5,
        tip_top=0.090,
        tip_bot=0.060,
        loc=(0.092, -0.028, 0.032),
        rot=(0.14, 0.42, 0.30),
        asymmetry=0.08,
        mat_index=2,
    )
    add_crystal_prism(
        bm,
        radius=0.060,
        half_height=0.125,
        sides=5,
        tip_top=0.082,
        tip_bot=0.055,
        loc=(-0.088, 0.034, 0.018),
        rot=(-0.18, -0.46, -0.25),
        asymmetry=0.08,
        mat_index=2,
    )

    obj = pbr.new_sculpted_object(
        bpy,
        "PickupBloodRuby",
        bm,
        [mat_iron, mat_bronze, mat_ruby],
        smooth=True,
        uv_scale=2.2,
    )
    # Tighter edge split so ruby crystal facets flash crisp gem highlights!
    add_edge_split(obj, 36.0)


# ---------------------------------------------------------------------------
# 7. pickup-wraithstone — Tall Arcane Violet Crystal + Tilted Runic Astrolabe
# ---------------------------------------------------------------------------
def build_pickup_wraithstone(bpy: Any) -> None:
    mat_violet = pbr.make_pbr_material(
        bpy,
        "WraithstoneCrystal",
        "glowing_plasma_acid",
        tint_hex="#7A3CFF",
        emission_hex="#8E4CFF",
        emission_strength=2.6,
        tex_size=128,
        seed=701,
        metallic=0.12,
        roughness_scale=0.50,
    )
    mat_bronze = pbr.make_pbr_material(
        bpy, "WraithstoneAstrolabe", "aged_bronze_filigree", tint_hex="#987442", tex_size=128, seed=702, metallic=0.88
    )
    mat_iron = pbr.make_pbr_material(
        bpy, "WraithstoneProngs", "hammered_dark_iron", tint_hex="#252936", tex_size=128, seed=703, metallic=0.86
    )

    bm = bmesh.new()

    # Tall slender 6-sided double-pointed Arcane Violet Wraithstone obelisk
    add_crystal_prism(
        bm,
        radius=0.098,
        half_height=0.285,
        sides=6,
        tip_top=0.145,
        tip_bot=0.125,
        waist_taper=0.76,
        scale_xy=(1.0, 0.80),
        loc=(0.0, 0.0, 0.010),
        asymmetry=0.09,
        mat_index=0,
    )
    # Twin slender crystalline splinters hugging the main monolith
    add_crystal_prism(
        bm,
        radius=0.044,
        half_height=0.155,
        sides=5,
        tip_top=0.085,
        tip_bot=0.060,
        loc=(-0.072, -0.020, -0.020),
        rot=(0.08, -0.18, 0.25),
        mat_index=0,
    )
    add_crystal_prism(
        bm,
        radius=0.040,
        half_height=0.135,
        sides=5,
        tip_top=0.075,
        tip_bot=0.055,
        loc=(0.068, 0.024, 0.032),
        rot=(-0.10, 0.20, -0.30),
        mat_index=0,
    )

    # Tilted notched aged-bronze runic astrolabe collar encircling the crystal waist
    ring_rot = Euler((0.46, 0.28, 0.0), "XYZ").to_matrix()
    ring_r = 0.194
    n_ring = 24
    ring_pts: list[Vec3Tuple] = []
    ring_rads: list[float] = []
    for i in range(n_ring):
        ang = (2.0 * math.pi * i) / n_ring
        local_p = Vector((math.cos(ang) * ring_r, math.sin(ang) * ring_r, 0.0))
        wp = ring_rot @ local_p
        ring_pts.append((wp.x, wp.y, wp.z))
        # Notched runic thickness pulse around the ring
        ring_rads.append(0.023 if (i % 4 == 0) else 0.014)
    add_tube_along_points(bm, ring_pts, ring_rads, sides=6, closed_loop=True, mat_index=1)

    # 4 radial bronze astrolabe needle struts + beveled diamond cardinal nodes
    for i in range(4):
        ang = (math.pi * 0.5) * i + math.pi * 0.25
        dir_local = Vector((math.cos(ang), math.sin(ang), 0.0))
        p_in = ring_rot @ (dir_local * 0.068)
        p_mid = ring_rot @ (dir_local * ring_r)
        p_out = ring_rot @ (dir_local * (ring_r + 0.060))
        add_cylinder_between(bm, tuple(p_in), tuple(p_mid), 0.012, 0.012, segments=6, mat_index=1)
        add_cylinder_between(bm, tuple(p_mid), tuple(p_out), 0.019, 0.003, segments=6, mat_index=1)
        add_sphere(bm, tuple(p_mid), (0.025, 0.025, 0.025), subdivisions=1, mat_index=1)

    # Twisted dark-iron gothic crown socket gripping the lower tip of the monolith
    add_lathe(
        bm,
        [(0.024, -0.285), (0.068, -0.232), (0.090, -0.175), (0.072, -0.155)],
        segments=6,
        mat_index=2,
    )
    for i in range(3):
        ang = (2.0 * math.pi * i) / 3.0 + 0.4
        pts = [
            (math.cos(ang) * 0.068, math.sin(ang) * 0.068, -0.215),
            (math.cos(ang + 0.22) * 0.120, math.sin(ang + 0.22) * 0.120, -0.135),
            (math.cos(ang + 0.38) * 0.096, math.sin(ang + 0.38) * 0.096, -0.055),
        ]
        add_tube_along_points(bm, pts, [0.018, 0.015, 0.005], sides=6, mat_index=2)

    obj = pbr.new_sculpted_object(
        bpy,
        "PickupWraithstone",
        bm,
        [mat_violet, mat_bronze, mat_iron],
        smooth=True,
        uv_scale=2.2,
    )
    add_edge_split(obj, 36.0)


# ---------------------------------------------------------------------------
# 8. pickup-essence — Caged Hell-Heart Relic (Spiked Meridian Rib-Cage + Molten Orb)
# ---------------------------------------------------------------------------
def build_pickup_essence(bpy: Any) -> None:
    mat_obsidian = pbr.make_pbr_material(
        bpy,
        "EssenceObsidianCage",
        "cracked_obsidian_lava",
        tint_hex="#1E1B20",
        emission_hex="#FF5A1A",
        emission_strength=1.4,
        tex_size=128,
        seed=801,
        metallic=0.35,
    )
    mat_iron = pbr.make_pbr_material(
        bpy, "EssenceThornsIron", "hammered_dark_iron", tint_hex="#272329", tex_size=128, seed=802, metallic=0.86
    )
    mat_core = pbr.make_pbr_material(
        bpy,
        "EssenceMoltenHeart",
        "glowing_plasma_acid",
        tint_hex="#E83A08",
        emission_hex="#FF4A08",
        emission_strength=2.8,
        tex_size=128,
        seed=803,
        metallic=0.06,
    )

    bm = bmesh.new()

    # Blazing molten-orange hell-heart core orb (icosphere slightly tapered like a beating heart)
    add_sphere(bm, (0.0, 0.0, 0.0), (0.148, 0.148, 0.162), subdivisions=2, mat_index=2)

    # Heavy spiked obsidian-iron polar crowns at top & bottom
    add_lathe(
        bm,
        [(0.025, 0.278), (0.072, 0.232), (0.118, 0.192), (0.095, 0.168)],
        segments=6,
        mat_index=0,
    )
    add_lathe(
        bm,
        [(0.095, -0.168), (0.118, -0.192), (0.072, -0.232), (0.025, -0.278)],
        segments=6,
        mat_index=0,
    )

    # 6 jagged thorny obsidian-iron meridian rib-bars arching around the glowing core
    for i in range(6):
        ang = (2.0 * math.pi * i) / 6.0
        ca, sa = math.cos(ang), math.sin(ang)
        pts = [
            (ca * 0.085, sa * 0.085, -0.205),
            (ca * 0.185, sa * 0.185, -0.132),
            (ca * 0.222, sa * 0.222, -0.042),
            (ca * 0.228, sa * 0.228, 0.042),
            (ca * 0.185, sa * 0.185, 0.132),
            (ca * 0.085, sa * 0.085, 0.205),
        ]
        add_tube_along_points(
            bm,
            pts,
            [0.020, 0.022, 0.024, 0.024, 0.022, 0.020],
            sides=5,
            mat_index=0,
        )
        # Sharp forged-iron thorn spikes jutting radially from each rib at upper, mid, and lower latitudes
        for z_sp, r_in, r_out in ((0.125, 0.180, 0.268), (0.0, 0.222, 0.295), (-0.125, 0.180, 0.268)):
            add_cylinder_between(
                bm,
                (ca * r_in, sa * r_in, z_sp),
                (ca * r_out, sa * r_out, z_sp * 1.15),
                0.018,
                0.003,
                segments=4,
                mat_index=1,
            )

    # Equatorial iron rib collar connecting all 6 meridian bars
    eq_pts: list[Vec3Tuple] = []
    for i in range(12):
        ang = (2.0 * math.pi * i) / 12.0
        eq_pts.append((math.cos(ang) * 0.215, math.sin(ang) * 0.215, 0.0))
    add_tube_along_points(bm, eq_pts, [0.017] * 12, sides=5, closed_loop=True, mat_index=1)

    obj = pbr.new_sculpted_object(
        bpy,
        "PickupDemonicEssence",
        bm,
        [mat_obsidian, mat_iron, mat_core],
        smooth=True,
        uv_scale=2.2,
    )
    add_edge_split(obj, 50.0)


# ---------------------------------------------------------------------------
# 9. pickup-sigil — Horned Emerald Skull-Shield Extra-Life Medallion
# ---------------------------------------------------------------------------
def build_pickup_sigil(bpy: Any) -> None:
    mat_bronze = pbr.make_pbr_material(
        bpy, "SigilWingedBronze", "aged_bronze_filigree", tint_hex="#926A38", tex_size=128, seed=901, metallic=0.88
    )
    mat_iron = pbr.make_pbr_material(
        bpy, "SigilDarkIron", "hammered_dark_iron", tint_hex="#232830", tex_size=128, seed=902, metallic=0.86
    )
    mat_emerald = pbr.make_pbr_material(
        bpy,
        "SigilEmeraldSkull",
        "glowing_plasma_acid",
        tint_hex="#18D84C",
        emission_hex="#24F05A",
        emission_strength=2.6,
        tex_size=128,
        seed=903,
        metallic=0.10,
    )

    bm = bmesh.new()

    # Ornate winged gothic heater-shield medallion outer bronze body
    medallion_pts = [
        (0.000, 0.218),
        (0.118, 0.195),
        (0.245, 0.238),
        (0.278, 0.145),
        (0.210, 0.088),
        (0.242, 0.025),
        (0.172, -0.045),
        (0.130, -0.155),
        (0.000, -0.275),
        (-0.130, -0.155),
        (-0.172, -0.045),
        (-0.242, 0.025),
        (-0.210, 0.088),
        (-0.278, 0.145),
        (-0.245, 0.238),
        (-0.118, 0.195),
    ]
    add_extruded_polygon(
        bm,
        medallion_pts,
        thickness_y=0.056,
        bevel_inset=0.08,
        bevel_depth=0.012,
        y_center=0.0,
        mat_index=0,
    )

    # Recessed dark-iron inner shield backing plate (front & back framing the glowing skull)
    inner_shield = [
        (0.000, 0.175),
        (0.138, 0.142),
        (0.142, -0.032),
        (0.095, -0.142),
        (0.000, -0.215),
        (-0.095, -0.142),
        (-0.142, -0.032),
        (-0.138, 0.142),
    ]
    add_extruded_polygon(
        bm,
        inner_shield,
        thickness_y=0.072,
        bevel_inset=0.06,
        bevel_depth=0.008,
        y_center=0.0,
        mat_index=1,
    )

    # Sculpted glowing emerald horned gothic skull relief on BOTH front (-Y) and back (+Y)
    for sy in (-1.0, 1.0):
        # Skull cranium dome
        add_sphere(
            bm,
            (0.0, sy * 0.044, 0.052),
            (0.098, 0.046, 0.096),
            subdivisions=2,
            mat_index=2,
        )
        # Sculpted brow ridge + cheekbone flanges
        add_box(bm, (0.172, 0.044, 0.036), loc=(0.0, sy * 0.060, 0.048), bevel=0.008, mat_index=2)
        for sx in (-1.0, 1.0):
            add_box(
                bm,
                (0.052, 0.040, 0.058),
                loc=(sx * 0.066, sy * 0.056, -0.006),
                rot=(0.0, sx * 0.22, 0.0),
                bevel=0.008,
                mat_index=2,
            )
            # Deep dark-iron eye sockets for instant skull readability at 10-foot distance!
            add_box(
                bm,
                (0.042, 0.022, 0.030),
                loc=(sx * 0.042, sy * 0.078, 0.022),
                rot=(0.0, -sx * 0.24, 0.0),
                bevel=0.004,
                mat_index=1,
            )
        # Dark-iron nasal cavity triangle
        add_cone(
            bm,
            0.022,
            0.004,
            0.034,
            segments=3,
            loc=(0.0, sy * 0.082, -0.014),
            rot=(0.0, 0.0, 0.0 if sy < 0.0 else math.pi),
            mat_index=1,
        )
        # Glowing emerald armored jaw & chin keel
        add_box(bm, (0.096, 0.046, 0.068), loc=(0.0, sy * 0.052, -0.072), bevel=0.010, mat_index=2)
        # Dark-iron jaw tooth vertical slits
        for tx in (-0.024, 0.0, 0.024):
            add_box(bm, (0.009, 0.018, 0.040), loc=(tx, sy * 0.074, -0.076), mat_index=1)

    # Twin sweeping curved emerald-glowing gothic horns rising dramatically above the medallion crown
    for sx in (-1.0, 1.0):
        horn_pts = [
            (sx * 0.072, 0.0, 0.145),
            (sx * 0.142, 0.0, 0.195),
            (sx * 0.165, 0.0, 0.258),
            (sx * 0.118, 0.0, 0.305),
        ]
        add_tube_along_points(bm, horn_pts, [0.028, 0.024, 0.015, 0.004], sides=6, mat_index=2)
        # Bronze horn base collar ring
        add_sphere(bm, (sx * 0.078, 0.0, 0.152), (0.036, 0.036, 0.026), subdivisions=1, mat_index=0)

    # Ornate bronze halo arch crowning between the horns
    halo_pts: list[Vec3Tuple] = []
    for i in range(9):
        t = i / 8.0
        ang = math.radians(150.0 - t * 120.0)
        halo_pts.append((math.cos(ang) * 0.142, 0.0, 0.145 + math.sin(ang) * 0.142))
    add_tube_along_points(bm, halo_pts, [0.012] * 9, sides=5, mat_index=0)

    obj = pbr.new_sculpted_object(
        bpy,
        "PickupLifeSigil",
        bm,
        [mat_bronze, mat_iron, mat_emerald],
        smooth=True,
        uv_scale=2.2,
    )
    add_edge_split(obj, 50.0)


# ---------------------------------------------------------------------------
# Entry Point
# ---------------------------------------------------------------------------
def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "pickup-health"))
    builders = {
        "pickup-health": build_pickup_health,
        "pickup-armor": build_pickup_armor,
        "pickup-shells": build_pickup_shells,
        "pickup-ammo": build_pickup_ammo,
        "pickup-gold": build_pickup_gold,
        "pickup-ruby": build_pickup_ruby,
        "pickup-wraithstone": build_pickup_wraithstone,
        "pickup-essence": build_pickup_essence,
        "pickup-sigil": build_pickup_sigil,
    }
    fn = builders.get(variant)
    if fn is None:
        raise ValueError(f"Unknown pickup variant: {variant}")
    fn(bpy)
