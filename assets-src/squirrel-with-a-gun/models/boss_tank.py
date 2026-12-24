"""Procedural Blender generator for Father's Armored Tank Boss (boss-tank.glb).

Creates a chunky, menacing, flat-shaded low-poly military boss tank (~4.4m hull
length x 2.8m width x 2.25m turret height) facing -Y (exports to +Z forward in
glTF / Babylon.js) with tracks resting cleanly on z = 0.

Exported named TransformNode pivots (pivot: "preserve"):
  - HullPivot    : Root chassis pivot at (0.0, 0.0, 0.0)
  - TreadFL      : Child of HullPivot at (-1.32, -1.42, 0.48) — front-left glowing green weak-point pod
  - TreadFR      : Child of HullPivot at (+1.32, -1.42, 0.48) — front-right glowing green weak-point pod
  - TreadBL      : Child of HullPivot at (-1.32, +1.42, 0.48) — back-left glowing green weak-point pod
  - TreadBR      : Child of HullPivot at (+1.32, +1.42, 0.48) — back-right glowing green weak-point pod
  - TurretPivot  : Child of HullPivot at (0.0, 0.15, 1.55) — rotating armored turret + Father inside cupola
  - BarrelPivot  : Child of TurretPivot at (0.0, -1.05, 0.34) — mantlet, main cannon barrel & muzzle brake
  - HatchPivot   : Child of TurretPivot at (0.0, 0.55, 0.72) — rear-hinged cupola hatch lid
"""

from __future__ import annotations

import math
from typing import Any

import bmesh
from mathutils import Euler, Matrix, Vector


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_color(hex_str: str) -> tuple[float, float, float]:
    h = hex_str.lstrip("#")
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b))


def make_material(
    bpy: Any,
    name: str,
    hex_str: str,
    *,
    roughness: float = 0.60,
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


def make_empty(
    bpy: Any,
    name: str,
    location: tuple[float, float, float],
    parent: Any | None = None,
) -> Any:
    obj = bpy.data.objects.new(name, None)
    obj.empty_display_size = 0.2
    obj.location = Vector(location)
    bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def new_mesh_object(
    bpy: Any,
    name: str,
    bm: bmesh.types.BMesh,
    mat: Any,
    parent: Any | None = None,
) -> Any:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if len(mesh.polygons) > 0:
        mesh.polygons.foreach_set("use_smooth", [False] * len(mesh.polygons))
        mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    if parent is not None:
        obj.parent = parent
    return obj


def merge_tmp(bm: bmesh.types.BMesh, tmp: bmesh.types.BMesh) -> None:
    tmp.verts.index_update()
    vert_map = {v.index: bm.verts.new(v.co) for v in tmp.verts}
    for f in tmp.faces:
        try:
            bm.faces.new([vert_map[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


def add_box(
    bm: bmesh.types.BMesh,
    size: tuple[float, float, float],
    *,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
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
    merge_tmp(bm, tmp)


def add_cone(
    bm: bmesh.types.BMesh,
    radius1: float,
    radius2: float,
    depth: float,
    *,
    segments: int = 10,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cone(
        tmp,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius1,
        radius2=radius2,
        depth=depth,
    )
    xform = (
        Matrix.Translation(Vector(loc))
        @ Euler(rot, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
    )
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_ellipsoid(
    bm: bmesh.types.BMesh,
    radii: tuple[float, float, float],
    *,
    segments: int = 10,
    rings: int = 6,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=segments, v_segments=rings, radius=1.0)
    xform = (
        Matrix.Translation(Vector(loc))
        @ Euler(rot, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((radii[0], radii[1], radii[2], 1.0))
    )
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_extruded_yz_profile(
    bm: bmesh.types.BMesh,
    profile_yz: list[tuple[float, float]],
    x_min: float,
    x_max: float,
) -> None:
    """Extrude a closed 2D polygon in the YZ plane along X from x_min to x_max."""
    tmp = bmesh.new()
    left_verts = [tmp.verts.new((x_min, y, z)) for y, z in profile_yz]
    right_verts = [tmp.verts.new((x_max, y, z)) for y, z in profile_yz]
    n = len(profile_yz)
    tmp.faces.new(list(reversed(left_verts)))
    tmp.faces.new(right_verts)
    for i in range(n):
        ni = (i + 1) % n
        tmp.faces.new([left_verts[i], left_verts[ni], right_verts[ni], right_verts[i]])
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    merge_tmp(bm, tmp)


def add_lofted_polygon_z(
    bm: bmesh.types.BMesh,
    layers: list[tuple[float, list[tuple[float, float]]]],
    *,
    cap_bottom: bool = True,
    cap_top: bool = True,
) -> None:
    """Loft a convex/star polygon vertically through Z slices: [(z, [(x, y), ...]), ...]."""
    tmp = bmesh.new()
    rings = [[tmp.verts.new((x, y, z)) for x, y in pts] for z, pts in layers]
    n = len(rings[0])
    for idx in range(len(rings) - 1):
        ra = rings[idx]
        rb = rings[idx + 1]
        for i in range(n):
            ni = (i + 1) % n
            tmp.faces.new([ra[i], ra[ni], rb[ni], rb[i]])
    if cap_bottom:
        tmp.faces.new(list(reversed(rings[0])))
    if cap_top:
        tmp.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    merge_tmp(bm, tmp)


def add_hollow_ring(
    bm: bmesh.types.BMesh,
    center: tuple[float, float, float],
    inner_r: float,
    outer_r: float,
    height: float,
    *,
    segments: int = 12,
    top_inner_r: float | None = None,
    top_outer_r: float | None = None,
) -> None:
    """Create a true hollow cylindrical/beveled ring centered at `center` along Z."""
    cx, cy, cz = center
    z0 = cz - height * 0.5
    z1 = cz + height * 0.5
    ir_top = inner_r if top_inner_r is None else top_inner_r
    or_top = outer_r if top_outer_r is None else top_outer_r

    tmp = bmesh.new()
    bot_out: list[Any] = []
    bot_in: list[Any] = []
    top_out: list[Any] = []
    top_in: list[Any] = []

    for i in range(segments):
        ang = (2.0 * math.pi * i) / segments
        ca, sa = math.cos(ang), math.sin(ang)
        bot_out.append(tmp.verts.new((cx + ca * outer_r, cy + sa * outer_r, z0)))
        bot_in.append(tmp.verts.new((cx + ca * inner_r, cy + sa * inner_r, z0)))
        top_out.append(tmp.verts.new((cx + ca * or_top, cy + sa * or_top, z1)))
        top_in.append(tmp.verts.new((cx + ca * ir_top, cy + sa * ir_top, z1)))

    for i in range(segments):
        ni = (i + 1) % segments
        # Outer wall
        tmp.faces.new([bot_out[i], bot_out[ni], top_out[ni], top_out[i]])
        # Inner wall
        tmp.faces.new([bot_in[ni], bot_in[i], top_in[i], top_in[ni]])
        # Top cap ring
        tmp.faces.new([top_out[i], top_out[ni], top_in[ni], top_in[i]])
        # Bottom cap ring
        tmp.faces.new([bot_in[i], bot_in[ni], bot_out[ni], bot_out[i]])

    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    merge_tmp(bm, tmp)


def add_turret_shell_with_open_well(
    bm: bmesh.types.BMesh,
    bot_pts: list[tuple[float, float]],
    mid_pts: list[tuple[float, float]],
    top_pts: list[tuple[float, float]],
    well_center: tuple[float, float],
    well_radius: float,
    z_bot: float,
    z_mid: float,
    z_top: float,
    z_well_floor: float,
) -> None:
    """Loft an 8-sided sloped turret hull with a true open recessed cupola well in its roof."""
    tmp = bmesh.new()
    n = len(bot_pts)
    r_bot = [tmp.verts.new((x, y, z_bot)) for x, y in bot_pts]
    r_mid = [tmp.verts.new((x, y, z_mid)) for x, y in mid_pts]
    r_top = [tmp.verts.new((x, y, z_top)) for x, y in top_pts]

    # Align an 8-sided cupola opening to match the angular order of top_pts around well_center
    wcx, wcy = well_center
    r_well_top: list[Any] = []
    r_well_bot: list[Any] = []
    for tx, ty in top_pts:
        dx = tx - wcx
        dy = ty - wcy
        dist = max(1e-5, math.hypot(dx, dy))
        wx = wcx + (dx / dist) * well_radius
        wy = wcy + (dy / dist) * well_radius
        r_well_top.append(tmp.verts.new((wx, wy, z_top)))
        r_well_bot.append(tmp.verts.new((wx, wy, z_well_floor)))

    # Outer sloped armor walls (bot -> mid -> top)
    for i in range(n):
        ni = (i + 1) % n
        tmp.faces.new([r_bot[i], r_bot[ni], r_mid[ni], r_mid[i]])
        tmp.faces.new([r_mid[i], r_mid[ni], r_top[ni], r_top[i]])
        # Roof deck bridging outer rim to cupola well opening
        tmp.faces.new([r_top[i], r_top[ni], r_well_top[ni], r_well_top[i]])
        # Inner cupola shaft wall dropping down to z_well_floor
        tmp.faces.new([r_well_top[i], r_well_top[ni], r_well_bot[ni], r_well_bot[i]])

    # Bottom cap & recessed cupola well floor
    tmp.faces.new(list(reversed(r_bot)))
    tmp.faces.new(r_well_bot)
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    merge_tmp(bm, tmp)


def build_tread_weak_point(
    bpy: Any,
    name: str,
    pivot: Any,
    side_sign: float,
    mat_glow: Any,
    mat_gunmetal: Any,
    mat_yellow: Any,
) -> None:
    """Build an unmistakable glowing radioactive-green tread weak-point pod on a track corner."""
    # Glowing radioactive-green core drum + faceted outer energy lens protruding cleanly outward
    bm_glow = bmesh.new()
    # Main chunky octagonal glowing drive-core cylinder
    add_cone(
        bm_glow,
        0.29,
        0.27,
        0.24,
        segments=8,
        loc=(side_sign * 0.04, 0.0, 0.0),
        rot=(0.0, side_sign * (math.pi * 0.5), math.pi / 8.0),
    )
    # Bright faceted outer core dome cap so it pops from front, side, and 3/4 views
    add_cone(
        bm_glow,
        0.23,
        0.14,
        0.09,
        segments=8,
        loc=(side_sign * 0.19, 0.0, 0.0),
        rot=(0.0, side_sign * (math.pi * 0.5), math.pi / 8.0),
    )
    new_mesh_object(bpy, f"{name}GlowCore", bm_glow, mat_glow, parent=pivot)

    # Dark gunmetal protective armored bezel ring & 4 diagonal cross-clamps framing the green core
    bm_frame = bmesh.new()
    add_cone(
        bm_frame,
        0.34,
        0.32,
        0.13,
        segments=8,
        loc=(side_sign * -0.03, 0.0, 0.0),
        rot=(0.0, side_sign * (math.pi * 0.5), math.pi / 8.0),
    )
    for idx in range(4):
        ang = idx * (math.pi * 0.5) + math.pi * 0.25
        ry = math.cos(ang) * 0.28
        rz = math.sin(ang) * 0.28
        add_box(
            bm_frame,
            (0.22, 0.065, 0.065),
            loc=(side_sign * 0.06, ry, rz),
            rot=(ang, 0.0, 0.0),
        )
    new_mesh_object(bpy, f"{name}Cage", bm_frame, mat_gunmetal, parent=pivot)

    # Hazard yellow target-bracket corner bars framing the top & bottom of the glowing weak-point pod
    bm_trim = bmesh.new()
    for sz in (-1.0, 1.0):
        add_box(
            bm_trim,
            (0.14, 0.30, 0.055),
            loc=(side_sign * 0.08, 0.0, sz * 0.30),
        )
    new_mesh_object(bpy, f"{name}Trim", bm_trim, mat_yellow, parent=pivot)


def build_model(bpy: Any, _params: dict[str, Any]) -> None:
    """Build Father's Armored Tank Boss (~4.4m long x 2.8m wide x 2.25m turret height)."""
    # ------------------------------------------------------------------
    # Materials (8 flat-shaded Principled BSDF materials)
    # ------------------------------------------------------------------
    mat_olive = make_material(bpy, "TankArmorOlive", "#4a5946", roughness=0.62, metallic=0.20)
    mat_dark = make_material(bpy, "TankArmorDark", "#2b333d", roughness=0.55, metallic=0.35)
    mat_gunmetal = make_material(bpy, "TankGunmetal", "#1e242c", roughness=0.38, metallic=0.65)
    mat_yellow = make_material(bpy, "TankHazardYellow", "#facc15", roughness=0.45, metallic=0.05)
    mat_tread_glow = make_material(
        bpy,
        "TankTreadGlow",
        "#22ff66",
        roughness=0.25,
        metallic=0.05,
        emission_hex="#16e055",
        emission_strength=1.4,
    )
    mat_core_gold = make_material(
        bpy,
        "TankCoreGold",
        "#fbbf24",
        roughness=0.30,
        metallic=0.25,
        emission_hex="#f59e0b",
        emission_strength=1.2,
    )
    mat_skin = make_material(bpy, "FatherSkin", "#e0ac8c", roughness=0.75, metallic=0.0)
    mat_suit = make_material(bpy, "FatherSuit", "#181f2c", roughness=0.65, metallic=0.05)

    # ------------------------------------------------------------------
    # Exact Named Articulated Pivots (levels-plan.md Section 4)
    # ------------------------------------------------------------------
    hull_pivot = make_empty(bpy, "HullPivot", (0.0, 0.0, 0.0))

    tread_fl = make_empty(bpy, "TreadFL", (-1.32, -1.42, 0.48), parent=hull_pivot)
    tread_fr = make_empty(bpy, "TreadFR", (1.32, -1.42, 0.48), parent=hull_pivot)
    tread_bl = make_empty(bpy, "TreadBL", (-1.32, 1.42, 0.48), parent=hull_pivot)
    tread_br = make_empty(bpy, "TreadBR", (1.32, 1.42, 0.48), parent=hull_pivot)

    turret_pivot = make_empty(bpy, "TurretPivot", (0.0, 0.15, 1.55), parent=hull_pivot)
    barrel_pivot = make_empty(bpy, "BarrelPivot", (0.0, -1.05, 0.34), parent=turret_pivot)
    hatch_pivot = make_empty(bpy, "HatchPivot", (0.0, 0.55, 0.72), parent=turret_pivot)

    # ==================================================================
    # 1. ARMORED HULL CHASSIS (HullPivot)
    # ==================================================================
    bm_hull_olive = bmesh.new()

    # Main sloped armored hull body (YZ extruded profile across x = [-1.02, +1.02])
    # Front is -Y (-2.18m), Rear is +Y (+2.14m), top deck sits cleanly at z = 1.56m
    hull_profile = [
        (-1.68, 0.44),   # Lower front belly slope
        (-2.18, 0.86),   # Sharp prow nose
        (-2.06, 1.12),   # Upper glacis lip
        (-1.18, 1.56),   # Sloped glacis meets flat top deck
        (1.68, 1.56),    # Flat walkable rear engine deck
        (2.14, 1.38),    # Sloped rear tail bevel
        (2.10, 0.72),    # Rear lower hull wall
        (1.66, 0.44),    # Rear belly bevel
    ]
    add_extruded_yz_profile(bm_hull_olive, hull_profile, -1.00, 1.00)

    # Wide armored side sponsons overhanging the tracks (x = ±1.00 .. ±1.38)
    sponson_profile = [
        (-2.08, 0.96),
        (-1.82, 1.24),
        (-1.16, 1.52),
        (1.70, 1.52),
        (2.08, 1.26),
        (2.06, 0.96),
    ]
    add_extruded_yz_profile(bm_hull_olive, sponson_profile, -1.38, -0.96)
    add_extruded_yz_profile(bm_hull_olive, sponson_profile, 0.96, 1.38)

    # Driver's armored vision hood on the front sloped glacis
    add_box(bm_hull_olive, (0.64, 0.44, 0.16), loc=(0.0, -1.52, 1.44), rot=(0.36, 0.0, 0.0), bevel=0.03)

    # Reactive armor side-skirt tiles along the central bay (leaving clean cutaways at y = ±1.42 for tread weak points!)
    for sx in (-1.0, 1.0):
        for ty in (-0.64, 0.0, 0.64):
            add_box(
                bm_hull_olive,
                (0.10, 0.56, 0.48),
                loc=(sx * 1.40, ty, 0.78),
            )

    new_mesh_object(bpy, "TankHullArmor", bm_hull_olive, mat_olive, parent=hull_pivot)

    # Dark armor trim: lower belly armor, track fender skirts, mudguards, glacis ribs, rear bustle plate
    bm_hull_dark = bmesh.new()

    # Lower armored tub connecting left & right track sponsons
    add_box(bm_hull_dark, (1.68, 3.24, 0.54), loc=(0.0, 0.0, 0.60))

    # Heavy front armored ramming bumper & angled tow hooks
    add_box(bm_hull_dark, (2.74, 0.24, 0.30), loc=(0.0, -2.14, 0.88), bevel=0.03)
    # Heavy rear armored bumper
    add_box(bm_hull_dark, (2.74, 0.22, 0.30), loc=(0.0, 2.12, 0.90), bevel=0.03)

    # Armored side-skirt backing plates & front/rear angled mudguards framing the glowing tread pods
    for sx in (-1.0, 1.0):
        # Central skirt rail between front & rear weak-point pods
        add_box(bm_hull_dark, (0.09, 1.98, 0.56), loc=(sx * 1.36, 0.0, 0.79))
        # Upper fender brow over front & rear weak-point pods (leaves z < 0.88 wide open!)
        add_box(bm_hull_dark, (0.62, 4.18, 0.12), loc=(sx * 1.12, 0.0, 0.98))
        # Sloped front mudguard wing
        add_box(
            bm_hull_dark,
            (0.60, 0.34, 0.10),
            loc=(sx * 1.12, -2.06, 0.88),
            rot=(0.45, 0.0, 0.0),
        )
        # Sloped rear mudguard wing
        add_box(
            bm_hull_dark,
            (0.60, 0.34, 0.10),
            loc=(sx * 1.12, 2.04, 0.88),
            rot=(-0.45, 0.0, 0.0),
        )
        # Armored headlight shrouds on front fenders
        add_box(bm_hull_dark, (0.28, 0.26, 0.22), loc=(sx * 1.10, -1.96, 1.12))

    # Raised armored engine deck frame at rear
    add_box(bm_hull_dark, (1.56, 0.82, 0.10), loc=(0.0, 1.46, 1.58))

    # Driver's viewport dark slit
    add_box(bm_hull_dark, (0.48, 0.08, 0.07), loc=(0.0, -1.72, 1.42), rot=(0.36, 0.0, 0.0))

    new_mesh_object(bpy, "TankHullTrim", bm_hull_dark, mat_dark, parent=hull_pivot)

    # Hazard yellow front & rear bumper warning chevrons + fender stripes
    bm_hull_yellow = bmesh.new()
    for sx in (-1.0, 1.0):
        # 3 bold angled front bumper hazard blocks per side
        for idx, bx in enumerate((0.28, 0.68, 1.08)):
            add_box(
                bm_hull_yellow,
                (0.22, 0.07, 0.24),
                loc=(sx * bx, -2.24, 0.88),
                rot=(0.0, sx * 0.24, 0.0),
            )
            if idx < 2:
                add_box(
                    bm_hull_yellow,
                    (0.22, 0.07, 0.22),
                    loc=(sx * (bx + 0.14), 2.22, 0.90),
                    rot=(0.0, sx * -0.24, 0.0),
                )
        # Sponson side warning stripe on upper deck bevel
        add_box(bm_hull_yellow, (0.06, 1.88, 0.08), loc=(sx * 1.38, 0.0, 1.18))
    new_mesh_object(bpy, "TankHullHazardStripes", bm_hull_yellow, mat_yellow, parent=hull_pivot)

    # Glowing amber/gold front headlights & rear tail warning bars
    bm_hull_lights = bmesh.new()
    for sx in (-1.0, 1.0):
        add_cone(
            bm_hull_lights,
            0.09,
            0.085,
            0.06,
            segments=8,
            loc=(sx * 1.10, -2.08, 1.12),
            rot=(math.pi * 0.5, 0.0, 0.0),
        )
        add_box(bm_hull_lights, (0.26, 0.06, 0.10), loc=(sx * 1.08, 2.21, 1.08))
    new_mesh_object(bpy, "TankHullLights", bm_hull_lights, mat_core_gold, parent=hull_pivot)

    # ==================================================================
    # 2. RUGGED TRACKS, BOGIE WHEELS, SPROCKETS & EXHAUSTS (HullPivot)
    # ==================================================================
    # Continuous dark rubber/steel track belt resting flush at z = 0.0!
    bm_tracks = bmesh.new()
    track_profile = [
        (-1.60, 0.00),   # Flat bottom track run touching ground at z = 0.0!
        (-2.06, 0.44),   # Front climbing tread slope
        (-1.98, 0.80),   # Front upper sprocket turn
        (-1.62, 0.94),   # Upper track run front
        (1.62, 0.94),    # Upper track run rear
        (1.98, 0.80),    # Rear upper sprocket turn
        (2.06, 0.44),    # Rear climbing tread slope
        (1.60, 0.00),    # Rear bottom ground contact
    ]
    add_extruded_yz_profile(bm_tracks, track_profile, -1.33, -0.84)
    add_extruded_yz_profile(bm_tracks, track_profile, 0.84, 1.33)

    # Chunky raised track grouser cleats along the front/rear climbs & bottom edges for silhouette bite
    for sx in (-1.0, 1.0):
        cx = sx * 1.085
        for ty in (-1.40, -1.05, -0.70, -0.35, 0.0, 0.35, 0.70, 1.05, 1.40):
            add_box(bm_tracks, (0.52, 0.12, 0.04), loc=(cx, ty, 0.02))
        for step in range(3):
            frac = (step + 0.5) / 3.0
            fy = -1.62 - frac * 0.42
            fz = 0.04 + frac * 0.38
            add_box(bm_tracks, (0.52, 0.12, 0.05), loc=(cx, fy, fz), rot=(0.76, 0.0, 0.0))
            add_box(bm_tracks, (0.52, 0.12, 0.05), loc=(cx, -fy, fz), rot=(-0.76, 0.0, 0.0))
    new_mesh_object(bpy, "TankTrackBelts", bm_tracks, mat_suit, parent=hull_pivot)

    # Gunmetal road wheels, drive/idler sprockets, engine louvers & twin heavy exhaust stacks
    bm_hull_metal = bmesh.new()
    for sx in (-1.0, 1.0):
        # 5 lower bogie road wheels per side
        for wy in (-1.36, -0.68, 0.0, 0.68, 1.36):
            add_cone(
                bm_hull_metal,
                0.24,
                0.24,
                0.55,
                segments=8,
                loc=(sx * 1.09, wy, 0.30),
                rot=(0.0, math.pi * 0.5, 0.0),
            )
            # Outer wheel hub cap
            add_cone(
                bm_hull_metal,
                0.11,
                0.08,
                0.08,
                segments=6,
                loc=(sx * 1.36, wy, 0.30),
                rot=(0.0, sx * (math.pi * 0.5), 0.0),
            )
        # Raised front idler & rear drive sprockets
        for sy in (-1.82, 1.82):
            add_cone(
                bm_hull_metal,
                0.25,
                0.25,
                0.56,
                segments=8,
                loc=(sx * 1.09, sy, 0.58),
                rot=(0.0, math.pi * 0.5, 0.0),
            )
        # Twin angled rear exhaust stacks & perforated mufflers
        add_cone(
            bm_hull_metal,
            0.14,
            0.14,
            0.54,
            segments=8,
            loc=(sx * 0.62, 1.98, 1.24),
            rot=(-0.18, 0.0, 0.0),
        )
        add_cone(
            bm_hull_metal,
            0.095,
            0.11,
            0.34,
            segments=8,
            loc=(sx * 0.62, 2.08, 1.56),
            rot=(-0.48, 0.0, 0.0),
        )
        # Front heavy tow shackles
        add_box(bm_hull_metal, (0.12, 0.24, 0.12), loc=(sx * 0.72, -2.26, 0.72))

    # Rear engine radiator grille slats
    for gy in (1.20, 1.36, 1.52, 1.68):
        add_box(bm_hull_metal, (1.34, 0.09, 0.06), loc=(0.0, gy, 1.61))

    new_mesh_object(bpy, "TankChassisHardware", bm_hull_metal, mat_gunmetal, parent=hull_pivot)

    # ==================================================================
    # 3. FOUR GLOWING GREEN TREAD WEAK-POINT PODS (TreadFL/FR/BL/BR)
    # ==================================================================
    build_tread_weak_point(bpy, "TreadFL", tread_fl, -1.0, mat_tread_glow, mat_gunmetal, mat_yellow)
    build_tread_weak_point(bpy, "TreadFR", tread_fr, 1.0, mat_tread_glow, mat_gunmetal, mat_yellow)
    build_tread_weak_point(bpy, "TreadBL", tread_bl, -1.0, mat_tread_glow, mat_gunmetal, mat_yellow)
    build_tread_weak_point(bpy, "TreadBR", tread_br, 1.0, mat_tread_glow, mat_gunmetal, mat_yellow)

    # ==================================================================
    # 4. HEAVY ARMORED TURRET + CUPOLA WELL + FATHER (TurretPivot)
    # ==================================================================
    # Turret base sits at TurretPivot z = 0.0 (world z = 1.55m); roof reaches z = 0.66m (world 2.21m)
    bm_turret_olive = bmesh.new()

    # Angular sloped octagonal turret hull (wide menacing cheeks, long armored rear bustle)
    turret_bot = [
        (-0.56, -1.08),
        (0.56, -1.08),
        (1.06, -0.50),
        (1.04, 0.62),
        (0.84, 1.18),
        (-0.84, 1.18),
        (-1.04, 0.62),
        (-1.06, -0.50),
    ]
    turret_mid = [
        (-0.52, -1.02),
        (0.52, -1.02),
        (1.00, -0.44),
        (0.98, 0.60),
        (0.80, 1.14),
        (-0.80, 1.14),
        (-0.98, 0.60),
        (-1.00, -0.44),
    ]
    turret_top = [
        (-0.44, -0.82),
        (0.44, -0.82),
        (0.82, -0.34),
        (0.80, 0.56),
        (0.66, 1.04),
        (-0.66, 1.04),
        (-0.80, 0.56),
        (-0.82, -0.34),
    ]
    # Build main turret shell with a true open recessed cupola well down to z = 0.34 so Father sits unobstructed inside!
    add_turret_shell_with_open_well(
        bm_turret_olive,
        turret_bot,
        turret_mid,
        turret_top,
        well_center=(0.0, 0.10),
        well_radius=0.38,
        z_bot=0.08,
        z_mid=0.36,
        z_top=0.64,
        z_well_floor=0.34,
    )

    # Sloped cheek reactive armor plates on left/right front faces
    for sx in (-1.0, 1.0):
        add_box(
            bm_turret_olive,
            (0.14, 0.72, 0.34),
            loc=(sx * 0.98, 0.08, 0.36),
            rot=(0.0, sx * -0.22, 0.0),
            bevel=0.025,
        )
    new_mesh_object(bpy, "TankTurretArmor", bm_turret_olive, mat_olive, parent=turret_pivot)

    # Dark turret accents: armored cupola collar ring, rear stowage bustle rack, gun optic pod
    bm_turret_dark = bmesh.new()

    # True hollow armored cupola ring surrounding Father's open hatch well at (0.0, 0.10, 0.68)
    add_hollow_ring(
        bm_turret_dark,
        center=(0.0, 0.10, 0.685),
        inner_r=0.36,
        outer_r=0.51,
        height=0.11,
        segments=12,
        top_inner_r=0.36,
        top_outer_r=0.47,
    )
    # Recessed dark cockpit well floor disk at z = 0.35 (well below Father's shoulders!)
    add_cone(
        bm_turret_dark,
        0.37,
        0.37,
        0.04,
        segments=12,
        loc=(0.0, 0.10, 0.35),
    )

    # Commander's forward periscope sight box ahead of the cupola
    add_box(bm_turret_dark, (0.34, 0.24, 0.16), loc=(0.36, -0.58, 0.68))
    # Rear turret stowage bustle cage
    add_box(bm_turret_dark, (1.28, 0.30, 0.34), loc=(0.0, 1.24, 0.42), bevel=0.03)
    # Side turret cheek armor rails
    for sx in (-1.0, 1.0):
        add_box(
            bm_turret_dark,
            (0.12, 0.60, 0.12),
            loc=(sx * 0.88, -0.66, 0.44),
            rot=(0.0, sx * -0.24, sx * 0.62),
        )
    new_mesh_object(bpy, "TankTurretTrim", bm_turret_dark, mat_dark, parent=turret_pivot)

    # Gunmetal turret details: turret base ring, smoke-grenade tubes, grab rails, whip radio antenna
    bm_turret_metal = bmesh.new()
    # Heavy rotating turret collar ring sitting on hull deck
    add_cone(bm_turret_metal, 0.88, 0.86, 0.12, segments=12, loc=(0.0, 0.0, 0.04))

    # Triple smoke-grenade launcher tubes on each front turret cheek
    for sx in (-1.0, 1.0):
        for idx, offset in enumerate((-0.14, 0.0, 0.14)):
            add_cone(
                bm_turret_metal,
                0.045,
                0.048,
                0.24,
                segments=6,
                loc=(sx * (0.86 + idx * 0.04), -0.74 + offset * 0.85, 0.50 + idx * 0.02),
                rot=(0.92, sx * -0.42, sx * 0.38),
            )
        # Turret side grab bars
        add_box(bm_turret_metal, (0.04, 0.72, 0.04), loc=(sx * 0.90, 0.66, 0.58))

    # Compact armored radio antenna mount & stubby tactical whip on rear-left corner
    add_cone(bm_turret_metal, 0.055, 0.04, 0.12, segments=6, loc=(-0.56, 0.92, 0.67))
    add_cone(
        bm_turret_metal,
        0.018,
        0.008,
        0.34,
        segments=6,
        loc=(-0.57, 0.95, 0.85),
        rot=(-0.14, -0.06, 0.0),
    )
    new_mesh_object(bpy, "TankTurretHardware", bm_turret_metal, mat_gunmetal, parent=turret_pivot)

    # Hazard yellow turret accent bars
    bm_turret_yellow = bmesh.new()
    for sx in (-1.0, 1.0):
        add_box(
            bm_turret_yellow,
            (0.05, 0.54, 0.09),
            loc=(sx * 1.04, 0.08, 0.44),
            rot=(0.0, sx * -0.22, 0.0),
        )
    # Rear turret warning stripe
    add_box(bm_turret_yellow, (1.16, 0.06, 0.10), loc=(0.0, 1.38, 0.48))
    new_mesh_object(bpy, "TankTurretHazard", bm_turret_yellow, mat_yellow, parent=turret_pivot)

    # Bright glowing gold weak-point core ring lining the cupola interior (exposed when hatch opens!)
    bm_cupola_core = bmesh.new()
    add_hollow_ring(
        bm_cupola_core,
        center=(0.0, 0.10, 0.695),
        inner_r=0.305,
        outer_r=0.362,
        height=0.09,
        segments=12,
    )
    # Glowing optic lens on commander's forward sight
    add_box(bm_cupola_core, (0.24, 0.04, 0.08), loc=(0.36, -0.70, 0.69))
    new_mesh_object(bpy, "TankCupolaGoldCore", bm_cupola_core, mat_core_gold, parent=turret_pivot)

    # ------------------------------------------------------------------
    # Father's Stern Helmeted / Aviator-Sunglasses Head Inside Cupola!
    # Stylized chunky proportions seated cleanly inside the open cupola
    # well (TurretPivot-local z = 0.42..0.75) — zero clipping below the
    # domed hatch lid when closed (underside z = 0.76), and unmistakably
    # visible from 3/4 front and top views the moment HatchPivot opens!
    # ------------------------------------------------------------------
    # Father's broad Agency suit shoulders & crisp collar
    bm_father_suit = bmesh.new()
    add_box(bm_father_suit, (0.50, 0.28, 0.16), loc=(0.0, 0.10, 0.45))
    add_cone(bm_father_suit, 0.17, 0.13, 0.09, segments=8, loc=(0.0, 0.09, 0.54))
    new_mesh_object(bpy, "FatherShoulders", bm_father_suit, mat_suit, parent=turret_pivot)

    # Father's stern sculpted head, square jaw, prominent nose & ears
    bm_father_skin = bmesh.new()
    # Neck
    add_cone(bm_father_skin, 0.085, 0.078, 0.08, segments=6, loc=(0.0, 0.09, 0.56))
    # Chunky cranium & strong stern square jaw
    add_ellipsoid(bm_father_skin, (0.148, 0.152, 0.150), segments=8, rings=5, loc=(0.0, 0.08, 0.645))
    add_box(bm_father_skin, (0.205, 0.160, 0.090), loc=(0.0, 0.052, 0.585))
    # Prominent stern nose & furrowed brow ridge
    add_cone(
        bm_father_skin,
        0.028,
        0.012,
        0.065,
        segments=5,
        loc=(0.0, -0.072, 0.635),
        rot=(-1.25, 0.0, 0.0),
    )
    add_box(bm_father_skin, (0.225, 0.068, 0.032), loc=(0.0, -0.042, 0.680))
    # Ears
    for sx in (-1.0, 1.0):
        add_box(bm_father_skin, (0.034, 0.052, 0.066), loc=(sx * 0.150, 0.082, 0.642))
    new_mesh_object(bpy, "FatherHead", bm_father_skin, mat_skin, parent=turret_pivot)

    # Father's bold dark aviator sunglasses & stern mustache/scowl accent
    bm_father_shades = bmesh.new()
    for sx in (-1.0, 1.0):
        add_box(
            bm_father_shades,
            (0.096, 0.040, 0.058),
            loc=(sx * 0.062, -0.064, 0.656),
            rot=(0.0, 0.0, sx * -0.14),
        )
        # Temple arms
        add_box(bm_father_shades, (0.018, 0.155, 0.018), loc=(sx * 0.136, 0.018, 0.662))
    # Bridge bar
    add_box(bm_father_shades, (0.056, 0.026, 0.018), loc=(0.0, -0.070, 0.668))
    # Stern dark mustache / scowl bar
    add_box(bm_father_shades, (0.115, 0.028, 0.024), loc=(0.0, -0.060, 0.592))
    new_mesh_object(bpy, "FatherSunglasses", bm_father_shades, mat_gunmetal, parent=turret_pivot)

    # Father's armored tank-commander helmet & brim (topped at z = 0.752, cleanly under hatch dome!)
    bm_father_helmet = bmesh.new()
    add_ellipsoid(
        bm_father_helmet,
        (0.172, 0.180, 0.092),
        segments=8,
        rings=4,
        loc=(0.0, 0.092, 0.695),
    )
    # Chunky helmet visor bill facing -Y
    add_box(
        bm_father_helmet,
        (0.25, 0.105, 0.030),
        loc=(0.0, -0.052, 0.698),
        rot=(0.14, 0.0, 0.0),
    )
    # Armored headset ear-cups on sides of helmet
    for sx in (-1.0, 1.0):
        add_cone(
            bm_father_helmet,
            0.058,
            0.048,
            0.055,
            segments=6,
            loc=(sx * 0.168, 0.085, 0.652),
            rot=(0.0, sx * (math.pi * 0.5), 0.0),
        )
    new_mesh_object(bpy, "FatherHelmet", bm_father_helmet, mat_dark, parent=turret_pivot)

    # Bold golden officer's crest bar on Father's helmet brow
    bm_father_crest = bmesh.new()
    add_box(bm_father_crest, (0.105, 0.032, 0.036), loc=(0.0, -0.068, 0.728))
    new_mesh_object(bpy, "FatherHelmetCrest", bm_father_crest, mat_core_gold, parent=turret_pivot)

    # ==================================================================
    # 5. MAIN CANNON BARREL & MANTLET (BarrelPivot)
    #    Parented to TurretPivot at (0.0, -1.05, 0.34); extends along -Y!
    # ==================================================================
    bm_barrel_dark = bmesh.new()
    # Heavy beveled armored gun mantlet
    add_box(bm_barrel_dark, (0.86, 0.42, 0.42), loc=(0.0, 0.04, 0.0), bevel=0.055)
    # Armored mantlet trunnion cheeks
    for sx in (-1.0, 1.0):
        add_cone(
            bm_barrel_dark,
            0.14,
            0.14,
            0.10,
            segments=8,
            loc=(sx * 0.44, 0.04, 0.0),
            rot=(0.0, math.pi * 0.5, 0.0),
        )
    # Chunky cylindrical bore evacuator (fume extractor) mid-barrel
    add_cone(
        bm_barrel_dark,
        0.155,
        0.155,
        0.46,
        segments=10,
        loc=(0.0, -1.12, 0.0),
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    add_cone(
        bm_barrel_dark,
        0.115,
        0.155,
        0.10,
        segments=10,
        loc=(0.0, -0.84, 0.0),
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    add_cone(
        bm_barrel_dark,
        0.155,
        0.112,
        0.10,
        segments=10,
        loc=(0.0, -1.40, 0.0),
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    new_mesh_object(bpy, "TankGunMantlet", bm_barrel_dark, mat_dark, parent=barrel_pivot)

    # Olive armored breech sleeve at barrel root
    bm_barrel_olive = bmesh.new()
    add_cone(
        bm_barrel_olive,
        0.155,
        0.135,
        0.58,
        segments=10,
        loc=(0.0, -0.44, 0.0),
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    new_mesh_object(bpy, "TankBarrelSleeve", bm_barrel_olive, mat_olive, parent=barrel_pivot)

    # Heavy gunmetal main cannon tube, coaxial MG barrel & aggressive twin-baffle muzzle brake
    bm_barrel_metal = bmesh.new()
    # Main cannon barrel shaft extending out to y = -2.28
    add_cone(
        bm_barrel_metal,
        0.110,
        0.095,
        1.64,
        segments=10,
        loc=(0.0, -1.46, 0.0),
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    # Coaxial machine-gun stub on right side of mantlet
    add_cone(
        bm_barrel_metal,
        0.032,
        0.026,
        0.44,
        segments=6,
        loc=(0.28, -0.34, 0.04),
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    # Chunky flared muzzle brake housing with two armored baffle flanges
    add_box(bm_barrel_metal, (0.30, 0.14, 0.26), loc=(0.0, -2.26, 0.0))
    add_box(bm_barrel_metal, (0.32, 0.14, 0.28), loc=(0.0, -2.44, 0.0))
    # Side struts linking baffles
    for sx in (-1.0, 1.0):
        add_box(bm_barrel_metal, (0.06, 0.34, 0.24), loc=(sx * 0.13, -2.35, 0.0))
    # Dark barrel bore tip collar
    add_cone(
        bm_barrel_metal,
        0.125,
        0.115,
        0.10,
        segments=10,
        loc=(0.0, -2.53, 0.0),
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    new_mesh_object(bpy, "TankCannonBarrel", bm_barrel_metal, mat_gunmetal, parent=barrel_pivot)

    # Bright hazard-yellow warning ring near the cannon muzzle
    bm_barrel_yellow = bmesh.new()
    add_cone(
        bm_barrel_yellow,
        0.108,
        0.106,
        0.20,
        segments=10,
        loc=(0.0, -1.96, 0.0),
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    new_mesh_object(bpy, "TankBarrelBand", bm_barrel_yellow, mat_yellow, parent=barrel_pivot)

    # ==================================================================
    # 6. REAR-HINGED CUPOLA HATCH LID (HatchPivot)
    #    Parented to TurretPivot at (0.0, 0.55, 0.72).
    #    Lid extends forward (-Y) from hinge to center (0.0, -0.45, 0.08),
    #    sitting flush over the cupola well at TurretPivot-local (0.0, 0.10)
    #    with recessed interior clearance for Father's helmet!
    # ==================================================================
    bm_hatch_olive = bmesh.new()
    # Main domed circular armored hatch cap (top sits at z_local = 0.145 -> world 2.415)
    add_cone(
        bm_hatch_olive,
        0.47,
        0.39,
        0.095,
        segments=12,
        loc=(0.0, -0.45, 0.095),
    )
    new_mesh_object(bpy, "TankHatchLid", bm_hatch_olive, mat_olive, parent=hatch_pivot)

    bm_hatch_dark = bmesh.new()
    # Hollow lower hatch sealing collar ring so Father's helmet fits cleanly inside the dome!
    add_hollow_ring(
        bm_hatch_dark,
        center=(0.0, -0.45, 0.032),
        inner_r=0.38,
        outer_r=0.495,
        height=0.056,
        segments=12,
    )
    # Sturdy hinge bracket arms linking pivot (0, 0, 0) to the lid
    for sx in (-1.0, 1.0):
        add_box(bm_hatch_dark, (0.08, 0.24, 0.06), loc=(sx * 0.16, -0.10, 0.045))
    new_mesh_object(bpy, "TankHatchRim", bm_hatch_dark, mat_dark, parent=hatch_pivot)

    bm_hatch_metal = bmesh.new()
    # Hinge barrel pin along X axis at (0, 0, 0)
    add_cone(
        bm_hatch_metal,
        0.042,
        0.042,
        0.44,
        segments=8,
        loc=(0.0, 0.0, 0.015),
        rot=(0.0, math.pi * 0.5, 0.0),
    )
    # Central armored locking handwheel on top of the hatch lid
    add_cone(bm_hatch_metal, 0.055, 0.048, 0.065, segments=8, loc=(0.0, -0.45, 0.160))
    add_hollow_ring(
        bm_hatch_metal,
        center=(0.0, -0.45, 0.180),
        inner_r=0.145,
        outer_r=0.185,
        height=0.032,
        segments=8,
    )
    for ang in (0.0, math.pi / 3.0, 2.0 * math.pi / 3.0):
        add_box(
            bm_hatch_metal,
            (0.32, 0.028, 0.024),
            loc=(0.0, -0.45, 0.180),
            rot=(0.0, 0.0, ang),
        )
    new_mesh_object(bpy, "TankHatchWheel", bm_hatch_metal, mat_gunmetal, parent=hatch_pivot)

    bm_hatch_yellow = bmesh.new()
    # 4 yellow hazard locking clamps around the hatch perimeter
    for idx in range(4):
        ang = idx * (math.pi * 0.5) + math.pi * 0.25
        lx = math.cos(ang) * 0.43
        ly = -0.45 + math.sin(ang) * 0.43
        add_box(
            bm_hatch_yellow,
            (0.09, 0.12, 0.048),
            loc=(lx, ly, 0.088),
            rot=(0.0, 0.0, ang),
        )
    new_mesh_object(bpy, "TankHatchClamps", bm_hatch_yellow, mat_yellow, parent=hatch_pivot)

    # Glowing golden warning emblem tucked inside the underside of the hatch dome (shines when hatch flips open!)
    bm_hatch_core = bmesh.new()
    add_cone(
        bm_hatch_core,
        0.26,
        0.24,
        0.018,
        segments=8,
        loc=(0.0, -0.45, 0.042),
    )
    new_mesh_object(bpy, "TankHatchUndersideGlow", bm_hatch_core, mat_core_gold, parent=hatch_pivot)
