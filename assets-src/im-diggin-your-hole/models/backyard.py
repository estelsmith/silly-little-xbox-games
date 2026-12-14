"""Procedural Blender generators for the backyard surface environment props.

Variants (via params["variant"]):
  - "backyard-house"       : Suburban house facade with pitched gable roof, brick chimney, shuttered windows, porch & door
  - "backyard-shed"        : Red gabled backyard shed with white X-brace trim, double doors & contractor shop kiosk
  - "solar-charger"        : Ribbed battery charging pad dock + framed solar panel array & conduit
  - "lawn-flamingo"        : Sculpted hot-pink plastic suburban lawn flamingo with wire legs
  - "backyard-oak"         : Chunky low-poly suburban oak tree with branched trunk & multi-cluster canopy
  - "backyard-pine"        : Stylized tiered conifer pine tree
  - "fluffy-cloud"         : Multi-puff low-poly cumulus cloud
  - "picket-fence-section" : Modular 2.0m tileable white pointed picket fence bay with capped post
  - "marking-flag"         : Wire 811 utility marking stake with rippled orange pennant
"""

from __future__ import annotations

import math
from typing import Any

import bmesh
from mathutils import Euler, Matrix, Vector


def make_material(
    bpy: Any,
    name: str,
    color: tuple[float, float, float],
    *,
    roughness: float = 0.62,
    metallic: float = 0.0,
    emission: tuple[float, float, float] | None = None,
    emission_strength: float = 0.0,
) -> Any:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        bsdf.inputs["Base Color"].default_value = (color[0], color[1], color[2], 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if emission is not None and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (
                emission[0],
                emission[1],
                emission[2],
                1.0,
            )
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def new_mesh_object(bpy: Any, name: str, bm: bmesh.types.BMesh, mat: Any) -> Any:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def merge_tmp(bm: bmesh.types.BMesh, tmp: bmesh.types.BMesh) -> None:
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
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    bmesh.ops.transform(tmp, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)), verts=tmp.verts)
    if bevel > 0.0:
        bmesh.ops.bevel(
            tmp, geom=list(tmp.edges), offset=bevel, segments=1, affect="EDGES", clamp_overlap=True
        )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_cylinder(
    bm: bmesh.types.BMesh,
    radius1: float,
    radius2: float,
    depth: float,
    segments: int = 12,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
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
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_icosphere(
    bm: bmesh.types.BMesh,
    radius: float,
    subdivisions: int = 2,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
    jitter: float = 0.0,
    seed: int = 1,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivisions, radius=radius)
    if jitter > 0.0:
        for idx, v in enumerate(tmp.verts):
            h = math.sin((idx + 1) * 12.9898 + seed * 78.233) * 43758.5453
            frac = h - math.floor(h)
            v.co *= 1.0 + (frac - 0.5) * 2.0 * jitter
    xform = (
        Matrix.Translation(Vector(loc))
        @ Euler(rot, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
    )
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_triangular_prism(
    bm: bmesh.types.BMesh,
    width_x: float,
    depth_y: float,
    height_z: float,
    z_base: float,
    *,
    ridge_along_x: bool = True,
    y_center: float = 0.0,
) -> None:
    """Add a pitched gable prism (ridge along X or Y) resting at z_base."""
    hx = width_x * 0.5
    hy = depth_y * 0.5
    y0 = y_center - hy
    y1 = y_center + hy
    if ridge_along_x:
        # Triangular cross-section in Y-Z extruded along X
        v0 = bm.verts.new((-hx, y0, z_base))
        v1 = bm.verts.new((-hx, y1, z_base))
        v2 = bm.verts.new((-hx, y_center, z_base + height_z))
        v3 = bm.verts.new((hx, y0, z_base))
        v4 = bm.verts.new((hx, y1, z_base))
        v5 = bm.verts.new((hx, y_center, z_base + height_z))
    else:
        # Triangular cross-section in X-Z extruded along Y
        v0 = bm.verts.new((-hx, y0, z_base))
        v1 = bm.verts.new((hx, y0, z_base))
        v2 = bm.verts.new((0.0, y0, z_base + height_z))
        v3 = bm.verts.new((-hx, y1, z_base))
        v4 = bm.verts.new((hx, y1, z_base))
        v5 = bm.verts.new((0.0, y1, z_base + height_z))
    bm.faces.new([v0, v1, v2])
    bm.faces.new([v4, v3, v5])
    bm.faces.new([v0, v3, v4, v1])
    bm.faces.new([v1, v4, v5, v2])
    bm.faces.new([v2, v5, v3, v0])


def add_tube_path(
    bm: bmesh.types.BMesh,
    points: list[tuple[float, float, float]],
    radii: list[float],
    segments: int = 8,
) -> None:
    for i in range(len(points) - 1):
        p0 = Vector(points[i])
        p1 = Vector(points[i + 1])
        diff = p1 - p0
        seg_len = diff.length
        if seg_len < 1e-5:
            continue
        mid = (p0 + p1) * 0.5
        quat = Vector((0.0, 0.0, 1.0)).rotation_difference(diff.normalized())
        add_cylinder(
            bm,
            radii[i],
            radii[i + 1],
            seg_len * 1.08,
            segments=segments,
            loc=(mid.x, mid.y, mid.z),
            rot=tuple(quat.to_euler("XYZ")),
        )


# ---------------------------------------------------------------------------
# Backyard Environment Builders
# ---------------------------------------------------------------------------


def build_backyard_house(bpy: Any) -> None:
    """Suburban house facade (front faces -Y in Blender; rotate Y=PI in Babylon to face South)."""
    wall_mat = make_material(bpy, "HouseSidingCream", (0.92, 0.88, 0.79), roughness=0.72)
    trim_mat = make_material(bpy, "HouseWhiteTrim", (0.96, 0.96, 0.95), roughness=0.58)
    roof_mat = make_material(bpy, "HouseSlateRoof", (0.24, 0.27, 0.34), roughness=0.76)
    brick_mat = make_material(bpy, "HouseBrick", (0.62, 0.26, 0.20), roughness=0.82)
    accent_mat = make_material(bpy, "HouseBlueDoorShutter", (0.18, 0.38, 0.62), roughness=0.52)
    glass_mat = make_material(
        bpy,
        "HouseWindowGlass",
        (0.46, 0.76, 0.95),
        roughness=0.18,
        emission=(0.10, 0.20, 0.30),
        emission_strength=0.45,
    )
    stone_mat = make_material(bpy, "HouseFoundationStone", (0.48, 0.50, 0.52), roughness=0.85)

    # Main cream siding hull + subtle clapboard ledges + front dormer gable
    wall_bm = bmesh.new()
    add_box(wall_bm, (16.4, 6.4, 4.9), loc=(0.0, 0.0, 2.85))
    # Gable end triangles tucked cleanly beneath main roof ridge
    add_triangular_prism(wall_bm, 16.4, 6.4, 2.28, z_base=5.30, ridge_along_x=True)
    # Central decorative front gable dormer
    add_box(wall_bm, (4.2, 1.4, 1.5), loc=(0.0, -2.9, 5.75))
    add_triangular_prism(wall_bm, 4.2, 1.4, 1.15, z_base=6.5, ridge_along_x=False, y_center=-2.9)
    new_mesh_object(bpy, "HouseWalls", wall_bm, wall_mat)

    # Concrete foundation plinth & rear patio steps
    stone_bm = bmesh.new()
    add_box(stone_bm, (16.7, 6.7, 0.45), loc=(0.0, 0.0, 0.225))
    # Back porch landing + 2 steps
    add_box(stone_bm, (3.2, 1.4, 0.36), loc=(0.0, -3.9, 0.18), bevel=0.02)
    add_box(stone_bm, (2.6, 0.55, 0.18), loc=(0.0, -4.8, 0.09), bevel=0.02)
    new_mesh_object(bpy, "HouseFoundation", stone_bm, stone_mat)

    # Crisp white corner boards, roofline fascia, window frames/mullions, porch posts
    trim_bm = bmesh.new()
    for sx in (-8.2, 8.2):
        for sy in (-3.2, 3.2):
            add_box(trim_bm, (0.28, 0.28, 5.0), loc=(sx, sy, 2.85))
    # Eave fascia front & back
    add_box(trim_bm, (17.5, 0.24, 0.24), loc=(0.0, -3.72, 5.18))
    add_box(trim_bm, (17.5, 0.24, 0.24), loc=(0.0, 3.72, 5.18))
    # Door frame + porch canopy support posts
    add_box(trim_bm, (1.82, 0.18, 2.75), loc=(0.0, -3.22, 1.72))
    for px in (-1.35, 1.35):
        add_box(trim_bm, (0.18, 0.18, 2.85), loc=(px, -4.35, 1.78))
    # Window frames, sills, and cross mullions for both main windows + upper dormer window
    for wx in (-4.8, 4.8):
        add_box(trim_bm, (2.46, 0.20, 1.82), loc=(wx, -3.22, 3.05))
        add_box(trim_bm, (2.68, 0.32, 0.16), loc=(wx, -3.28, 2.08))
        # Mullion crossbars
        add_box(trim_bm, (0.11, 0.26, 1.66), loc=(wx, -3.25, 3.05))
        add_box(trim_bm, (2.30, 0.26, 0.11), loc=(wx, -3.25, 3.05))
    # Dormer attic window frame
    add_box(trim_bm, (1.42, 0.20, 1.15), loc=(0.0, -3.62, 6.15))
    add_box(trim_bm, (0.10, 0.24, 1.05), loc=(0.0, -3.65, 6.15))
    new_mesh_object(bpy, "HouseTrim", trim_bm, trim_mat)

    # Overhanging pitched gable roof slabs + porch awning + dormer roof
    roof_bm = bmesh.new()
    slope_angle = math.atan2(2.6, 3.9)
    slope_len = math.hypot(2.6, 3.9) + 0.35
    for side in (-1.0, 1.0):
        add_box(
            roof_bm,
            (17.7, slope_len, 0.28),
            loc=(0.0, side * 1.92, 6.48),
            rot=(-side * slope_angle, 0.0, 0.0),
        )
    # Ridge cap beam
    add_box(roof_bm, (17.75, 0.42, 0.28), loc=(0.0, 0.0, 7.82))
    # Front dormer pitched roof slabs
    d_angle = math.atan2(1.35, 2.35)
    d_len = math.hypot(1.35, 2.35) + 0.2
    for side in (-1.0, 1.0):
        add_box(
            roof_bm,
            (d_len, 2.1, 0.22),
            loc=(side * 1.15, -2.9, 7.12),
            rot=(0.0, side * d_angle, 0.0),
        )
    # Porch pitched awning roof
    add_box(roof_bm, (3.6, 1.75, 0.22), loc=(0.0, -3.95, 3.35), rot=(0.24, 0.0, 0.0))
    new_mesh_object(bpy, "HouseRoof", roof_bm, roof_mat)

    # Brick chimney rising from right roof slope
    brick_bm = bmesh.new()
    add_box(brick_bm, (1.15, 1.15, 2.4), loc=(5.4, 0.75, 7.5))
    add_box(brick_bm, (1.35, 1.35, 0.24), loc=(5.4, 0.75, 8.75))
    new_mesh_object(bpy, "HouseChimney", brick_bm, brick_mat)

    # Blue back door + decorative shutters framing both main windows
    accent_bm = bmesh.new()
    add_box(accent_bm, (1.46, 0.16, 2.52), loc=(0.0, -3.27, 1.62))
    for wx in (-4.8, 4.8):
        for side in (-1.0, 1.0):
            add_box(accent_bm, (0.56, 0.14, 1.78), loc=(wx + side * 1.56, -3.26, 3.05))
    new_mesh_object(bpy, "HouseAccents", accent_bm, accent_mat)

    # Window glass panes (inset just proud of white frame depth so glass never z-fights)
    glass_bm = bmesh.new()
    for wx in (-4.8, 4.8):
        add_box(glass_bm, (2.18, 0.12, 1.54), loc=(wx, -3.28, 3.05))
    add_box(glass_bm, (1.18, 0.14, 0.92), loc=(0.0, -3.68, 6.15))
    # Upper door window pane
    add_box(glass_bm, (0.96, 0.10, 0.90), loc=(0.0, -3.32, 2.12))
    new_mesh_object(bpy, "HouseGlass", glass_bm, glass_mat)


def build_backyard_shed(bpy: Any) -> None:
    """Red gabled backyard shed + contractor shop kiosk terminal (front faces -Y in Blender)."""
    red_mat = make_material(bpy, "ShedRedSiding", (0.74, 0.16, 0.15), roughness=0.68)
    trim_mat = make_material(bpy, "ShedWhiteTrim", (0.95, 0.95, 0.93), roughness=0.55)
    roof_mat = make_material(bpy, "ShedRoofSlate", (0.22, 0.25, 0.32), roughness=0.75)
    kiosk_mat = make_material(bpy, "KioskSteelDark", (0.16, 0.21, 0.28), roughness=0.46, metallic=0.30)
    screen_mat = make_material(
        bpy,
        "KioskScreenGlow",
        (0.16, 0.92, 0.44),
        roughness=0.18,
        emission=(0.14, 0.88, 0.40),
        emission_strength=1.4,
    )
    wood_mat = make_material(bpy, "ShedDeckWood", (0.44, 0.30, 0.18), roughness=0.80)

    # Shed main red walls (4.2m wide along X, 3.4m deep along Y)
    wall_bm = bmesh.new()
    add_box(wall_bm, (4.2, 3.4, 2.85), loc=(0.0, 0.0, 1.55))
    add_triangular_prism(wall_bm, 4.2, 3.4, 1.15, z_base=2.975, ridge_along_x=False)
    new_mesh_object(bpy, "ShedWalls", wall_bm, red_mat)

    # Wooden threshold deck under shed
    wood_bm = bmesh.new()
    add_box(wood_bm, (4.5, 4.1, 0.16), loc=(0.0, -0.25, 0.08), bevel=0.02)
    new_mesh_object(bpy, "ShedDeck", wood_bm, wood_mat)

    # White corner trim + barn door frames + X-braces on left double shed door
    trim_bm = bmesh.new()
    for sx in (-2.1, 2.1):
        for sy in (-1.7, 1.7):
            add_box(trim_bm, (0.18, 0.18, 2.9), loc=(sx, sy, 1.56))
    # Front gable bargeboards
    gable_angle = math.atan2(1.22, 2.32)
    gable_len = math.hypot(1.22, 2.32)
    for side in (-1.0, 1.0):
        add_box(
            trim_bm,
            (gable_len, 0.16, 0.18),
            loc=(side * 1.12, -1.96, 3.55),
            rot=(0.0, side * gable_angle, 0.0),
        )
    # Left barn door trim frame + X-brace
    door_x = -0.95
    add_box(trim_bm, (1.42, 0.12, 0.12), loc=(door_x, -1.73, 2.15))
    add_box(trim_bm, (1.42, 0.12, 0.12), loc=(door_x, -1.73, 0.24))
    for side in (-1.0, 1.0):
        add_box(trim_bm, (0.12, 0.12, 1.95), loc=(door_x + side * 0.65, -1.73, 1.20))
    add_box(trim_bm, (0.10, 0.10, 2.15), loc=(door_x, -1.74, 1.20), rot=(0.0, 0.58, 0.0))
    add_box(trim_bm, (0.10, 0.10, 2.15), loc=(door_x, -1.74, 1.20), rot=(0.0, -0.58, 0.0))
    new_mesh_object(bpy, "ShedTrim", trim_bm, trim_mat)

    # Pitched overhanging shed roof slabs
    roof_bm = bmesh.new()
    r_angle = math.atan2(1.25, 2.45)
    r_len = math.hypot(1.25, 2.45) + 0.18
    for side in (-1.0, 1.0):
        add_box(
            roof_bm,
            (r_len, 4.1, 0.20),
            loc=(side * 1.18, 0.0, 3.60),
            rot=(0.0, side * r_angle, 0.0),
        )
    add_box(roof_bm, (0.34, 4.15, 0.22), loc=(0.0, 0.0, 4.22))
    new_mesh_object(bpy, "ShedRoof", roof_bm, roof_mat)

    # Contractor Shop Kiosk terminal mounted at front-center/right (y ~ -2.1)
    kiosk_bm = bmesh.new()
    kx = 0.0
    ky = -2.10
    # Base pedestal + angled console body + rain hood
    add_box(kiosk_bm, (0.98, 0.66, 0.92), loc=(kx, ky, 0.54), bevel=0.03)
    add_box(kiosk_bm, (1.02, 0.60, 0.72), loc=(kx, ky + 0.06, 1.32), bevel=0.03)
    # Protective rain visor hood over screen
    add_box(kiosk_bm, (1.10, 0.44, 0.10), loc=(kx, ky - 0.14, 1.66), rot=(0.18, 0.0, 0.0), bevel=0.015)
    # Keypad / coin slot shelf
    add_box(kiosk_bm, (0.92, 0.30, 0.10), loc=(kx, ky - 0.36, 0.95), rot=(0.24, 0.0, 0.0), bevel=0.015)
    # Side antenna mast
    add_cylinder(kiosk_bm, 0.02, 0.014, 0.55, segments=6, loc=(kx + 0.46, ky + 0.14, 1.88))
    new_mesh_object(bpy, "ShopKioskHousing", kiosk_bm, kiosk_mat)

    # Glowing emerald terminal CRT screen + status light strip
    screen_bm = bmesh.new()
    add_box(screen_bm, (0.78, 0.08, 0.52), loc=(kx, ky - 0.24, 1.30), rot=(-0.12, 0.0, 0.0))
    add_box(screen_bm, (0.72, 0.06, 0.055), loc=(kx, ky - 0.34, 0.62))
    new_mesh_object(bpy, "ShopKioskScreen", screen_bm, screen_mat)


def build_solar_charger(bpy: Any) -> None:
    """Ribbed rubber charging pad centered at origin + angled solar array standing behind (+Y)."""
    pad_mat = make_material(bpy, "ChargerPadSlate", (0.14, 0.19, 0.25), roughness=0.68, metallic=0.18)
    frame_mat = make_material(bpy, "SolarAluminumFrame", (0.80, 0.84, 0.88), roughness=0.38, metallic=0.40)
    cell_mat = make_material(bpy, "SolarBlueCells", (0.08, 0.24, 0.58), roughness=0.22, metallic=0.25)
    glow_mat = make_material(
        bpy,
        "ChargerStatusGlow",
        (0.22, 0.96, 0.52),
        roughness=0.20,
        emission=(0.20, 0.95, 0.48),
        emission_strength=1.8,
    )

    # Chamfered octagonal charging pad centered at (0, 0, 0)
    pad_bm = bmesh.new()
    add_cylinder(pad_bm, 1.24, 1.15, 0.12, segments=12, loc=(0.0, 0.0, 0.06))
    # Rear power junction housing + cable bridge to pole
    add_box(pad_bm, (0.62, 0.68, 0.24), loc=(0.0, 1.35, 0.12), bevel=0.025)
    add_box(pad_bm, (0.24, 0.55, 0.10), loc=(0.0, 1.05, 0.06), bevel=0.015)
    # Inverter box on back of solar mast
    add_box(pad_bm, (0.44, 0.26, 0.38), loc=(0.0, 1.56, 0.62), bevel=0.02)
    new_mesh_object(bpy, "ChargerPadBody", pad_bm, pad_mat)

    # Support pole, angled panel frame, and photovoltaic grid bars
    frame_bm = bmesh.new()
    add_cylinder(frame_bm, 0.09, 0.075, 1.12, segments=10, loc=(0.0, 1.52, 0.58))
    # Tilted solar panel outer frame
    panel_loc = (0.0, 1.48, 1.22)
    panel_rot = (0.54, 0.0, 0.0)
    add_box(frame_bm, (1.82, 1.36, 0.09), loc=panel_loc, rot=panel_rot, bevel=0.015)
    # Grid divider strips across panel face
    rot_m = Euler(panel_rot, "XYZ").to_matrix().to_4x4()
    trans_m = Matrix.Translation(Vector(panel_loc))
    xform = trans_m @ rot_m
    for gx in (-0.45, 0.0, 0.45):
        p = xform @ Vector((gx, 0.0, 0.052))
        add_box(frame_bm, (0.032, 1.24, 0.018), loc=(p.x, p.y, p.z), rot=panel_rot)
    for gy in (-0.32, 0.0, 0.32):
        p = xform @ Vector((0.0, gy, 0.052))
        add_box(frame_bm, (1.70, 0.032, 0.018), loc=(p.x, p.y, p.z), rot=panel_rot)
    new_mesh_object(bpy, "SolarFrame", frame_bm, frame_mat)

    # Deep-blue solar cell face plate
    cell_bm = bmesh.new()
    p_cell = xform @ Vector((0.0, 0.0, 0.038))
    add_box(cell_bm, (1.70, 1.24, 0.03), loc=(p_cell.x, p_cell.y, p_cell.z), rot=panel_rot)
    new_mesh_object(bpy, "SolarCells", cell_bm, cell_mat)

    # Glowing green battery charge bars embedded in the pad & inverter LED
    glow_bm = bmesh.new()
    for sx in (-0.36, 0.0, 0.36):
        add_box(glow_bm, (0.14, 0.44, 0.03), loc=(sx, 0.0, 0.125), bevel=0.005)
    add_box(glow_bm, (0.28, 0.06, 0.08), loc=(0.0, 1.42, 0.68))
    new_mesh_object(bpy, "ChargerGlowStrips", glow_bm, glow_mat)


def build_lawn_flamingo(bpy: Any) -> None:
    pink_mat = make_material(bpy, "FlamingoPink", (0.98, 0.34, 0.60), roughness=0.38)
    beak_white_mat = make_material(bpy, "FlamingoBeakWhite", (0.96, 0.94, 0.92), roughness=0.45)
    beak_tip_mat = make_material(bpy, "FlamingoBeakBlack", (0.10, 0.10, 0.12), roughness=0.45)
    wire_mat = make_material(bpy, "FlamingoWireSteel", (0.76, 0.80, 0.84), roughness=0.36, metallic=0.42)

    body_bm = bmesh.new()
    # Teardrop plastic body
    add_icosphere(body_bm, 0.21, subdivisions=2, loc=(0.0, 0.0, 0.80), scale=(1.38, 0.82, 0.88))
    # Tail tuft
    add_cylinder(body_bm, 0.13, 0.03, 0.22, segments=6, loc=(0.28, 0.0, 0.78), rot=(0.0, 1.38, 0.0))
    # Folded wing bumps
    for side in (-1.0, 1.0):
        add_icosphere(
            body_bm, 0.14, subdivisions=1, loc=(0.04, side * 0.135, 0.83), scale=(1.35, 0.36, 0.72)
        )
    # Graceful S-curved neck
    neck_pts = [
        (-0.20, 0.0, 0.84),
        (-0.29, 0.0, 0.96),
        (-0.23, 0.0, 1.14),
        (-0.29, 0.0, 1.28),
    ]
    add_tube_path(body_bm, neck_pts, [0.072, 0.056, 0.050, 0.052], segments=8)
    # Head
    add_icosphere(body_bm, 0.092, subdivisions=2, loc=(-0.31, 0.0, 1.31), scale=(1.15, 0.92, 0.95))
    new_mesh_object(bpy, "FlamingoBody", body_bm, pink_mat)

    # White upper beak base
    bw_bm = bmesh.new()
    add_tube_path(bw_bm, [(-0.37, 0.0, 1.31), (-0.45, 0.0, 1.29)], [0.046, 0.036], segments=6)
    new_mesh_object(bpy, "FlamingoBeakBase", bw_bm, beak_white_mat)

    # Black hooked beak tip + little eyes
    bt_bm = bmesh.new()
    add_tube_path(bt_bm, [(-0.45, 0.0, 1.29), (-0.495, 0.0, 1.21)], [0.035, 0.012], segments=6)
    for side in (-1.0, 1.0):
        add_icosphere(bt_bm, 0.018, subdivisions=1, loc=(-0.34, side * 0.072, 1.33))
    new_mesh_object(bpy, "FlamingoBeakTip", bt_bm, beak_tip_mat)

    # Thin silver wire legs (classic one-leg-tucked lawn flamingo stance)
    wire_bm = bmesh.new()
    add_cylinder(wire_bm, 0.018, 0.018, 0.72, segments=6, loc=(0.0, 0.04, 0.36))
    add_tube_path(
        wire_bm,
        [(0.02, -0.04, 0.68), (-0.10, -0.04, 0.50), (0.04, -0.04, 0.36)],
        [0.018, 0.018, 0.016],
        segments=6,
    )
    new_mesh_object(bpy, "FlamingoWireLegs", wire_bm, wire_mat)


def build_backyard_oak(bpy: Any) -> None:
    trunk_mat = make_material(bpy, "OakBarkBrown", (0.40, 0.25, 0.14), roughness=0.86)
    leaf_dark_mat = make_material(bpy, "OakLeafDeep", (0.15, 0.42, 0.16), roughness=0.76)
    leaf_bright_mat = make_material(bpy, "OakLeafSun", (0.24, 0.54, 0.20), roughness=0.74)

    # Flared trunk + 3 chunky branches
    trunk_bm = bmesh.new()
    add_cylinder(trunk_bm, 0.52, 0.32, 1.8, segments=8, loc=(0.0, 0.0, 0.9))
    add_cylinder(trunk_bm, 0.34, 0.24, 1.6, segments=7, loc=(0.06, -0.04, 2.3), rot=(0.06, 0.08, 0.0))
    # 3 spreading limbs
    add_cylinder(trunk_bm, 0.20, 0.12, 1.4, segments=6, loc=(0.55, 0.25, 3.1), rot=(-0.25, 0.62, 0.0))
    add_cylinder(trunk_bm, 0.19, 0.11, 1.35, segments=6, loc=(-0.55, -0.25, 3.05), rot=(0.25, -0.60, 0.0))
    add_cylinder(trunk_bm, 0.18, 0.10, 1.25, segments=6, loc=(-0.15, 0.50, 3.15), rot=(-0.55, -0.15, 0.0))
    new_mesh_object(bpy, "OakTrunk", trunk_bm, trunk_mat)

    # Lower shaded foliage clusters
    dark_bm = bmesh.new()
    for pos, rad, sc, sd in [
        ((0.95, 0.38, 3.75), 1.25, (1.15, 1.05, 0.85), 1),
        ((-0.95, -0.35, 3.65), 1.30, (1.1, 1.15, 0.85), 2),
        ((-0.20, 0.95, 3.85), 1.20, (1.1, 1.0, 0.88), 3),
        ((0.25, -0.90, 3.70), 1.18, (1.05, 1.1, 0.84), 4),
    ]:
        add_icosphere(dark_bm, rad, subdivisions=2, loc=pos, scale=sc, jitter=0.14, seed=sd)
    new_mesh_object(bpy, "OakCanopyBase", dark_bm, leaf_dark_mat)

    # Upper sunlit foliage crown puffs
    bright_bm = bmesh.new()
    for pos, rad, sc, sd in [
        ((0.0, 0.0, 4.95), 1.45, (1.15, 1.1, 0.90), 5),
        ((0.65, -0.40, 4.55), 1.08, (1.1, 1.05, 0.85), 6),
        ((-0.60, 0.45, 4.65), 1.12, (1.05, 1.1, 0.88), 7),
    ]:
        add_icosphere(bright_bm, rad, subdivisions=2, loc=pos, scale=sc, jitter=0.14, seed=sd)
    new_mesh_object(bpy, "OakCanopyCrown", bright_bm, leaf_bright_mat)


def build_backyard_pine(bpy: Any) -> None:
    trunk_mat = make_material(bpy, "PineBark", (0.36, 0.22, 0.13), roughness=0.86)
    needle_dark = make_material(bpy, "PineNeedleDark", (0.11, 0.34, 0.17), roughness=0.78)
    needle_mid = make_material(bpy, "PineNeedleMid", (0.16, 0.44, 0.22), roughness=0.75)

    trunk_bm = bmesh.new()
    add_cylinder(trunk_bm, 0.38, 0.20, 2.2, segments=7, loc=(0.0, 0.0, 1.1))
    new_mesh_object(bpy, "PineTrunk", trunk_bm, trunk_mat)

    # Alternating stacked tiered bough cones
    dark_bm = bmesh.new()
    add_cylinder(dark_bm, 2.05, 0.35, 2.1, segments=8, loc=(0.0, 0.0, 2.55), rot=(0.0, 0.0, 0.15))
    add_cylinder(dark_bm, 1.38, 0.22, 1.75, segments=8, loc=(0.0, 0.0, 4.55), rot=(0.0, 0.0, 0.55))
    new_mesh_object(bpy, "PineBoughsDark", dark_bm, needle_dark)

    mid_bm = bmesh.new()
    add_cylinder(mid_bm, 1.72, 0.28, 1.95, segments=8, loc=(0.0, 0.0, 3.60), rot=(0.0, 0.0, 0.35))
    add_cylinder(mid_bm, 0.98, 0.04, 1.65, segments=8, loc=(0.0, 0.0, 5.65), rot=(0.0, 0.0, 0.78))
    new_mesh_object(bpy, "PineBoughsMid", mid_bm, needle_mid)


def build_fluffy_cloud(bpy: Any) -> None:
    cloud_mat = make_material(
        bpy,
        "CloudWhite",
        (0.98, 0.99, 1.0),
        roughness=0.90,
        emission=(0.88, 0.92, 0.98),
        emission_strength=0.9,
    )
    bm = bmesh.new()
    puffs = [
        ((0.0, 0.0, 0.25), 1.35, (1.35, 1.0, 0.85)),
        ((-1.45, 0.12, 0.0), 1.08, (1.2, 0.95, 0.80)),
        ((1.50, -0.10, 0.05), 1.12, (1.25, 0.92, 0.82)),
        ((-2.45, -0.05, -0.18), 0.78, (1.15, 0.9, 0.72)),
        ((2.55, 0.08, -0.15), 0.82, (1.15, 0.9, 0.74)),
        ((-0.55, -0.55, 0.10), 0.95, (1.1, 0.9, 0.80)),
        ((0.68, 0.55, 0.12), 0.92, (1.1, 0.9, 0.80)),
    ]
    for idx, (pos, rad, sc) in enumerate(puffs):
        add_icosphere(bm, rad, subdivisions=2, loc=pos, scale=sc, jitter=0.06, seed=idx + 10)
    # Softly flatten cloud underside
    for v in bm.verts:
        if v.co.z < -0.45:
            v.co.z = -0.45 + (v.co.z + 0.45) * 0.25
    new_mesh_object(bpy, "FluffyCloud", bm, cloud_mat)


def build_picket_fence_section(bpy: Any) -> None:
    """Tileable 2.0m white pointed picket fence bay along Blender X (-1.0 to +1.0)."""
    white_mat = make_material(bpy, "FenceWhitePaint", (0.94, 0.95, 0.93), roughness=0.60)
    cap_mat = make_material(bpy, "FencePostCap", (0.86, 0.88, 0.87), roughness=0.55)

    bm = bmesh.new()
    # Two horizontal stringer rails spanning exact 2.0m
    add_box(bm, (2.0, 0.065, 0.095), loc=(0.0, 0.02, 0.40))
    add_box(bm, (2.0, 0.065, 0.095), loc=(0.0, 0.02, 1.12))

    # 8 pointed-top vertical pickets evenly spaced across 2.0m
    picket_count = 8
    step = 2.0 / picket_count
    for i in range(picket_count):
        px = -1.0 + step * (i + 0.5)
        add_box(bm, (0.14, 0.036, 1.32), loc=(px, -0.025, 0.68))
        # Pointed triangular picket tip
        tmp = bmesh.new()
        hx, hy, hz = 0.07, 0.018, 0.16
        z0 = 1.34
        v0 = tmp.verts.new((px - hx, -0.025 - hy, z0))
        v1 = tmp.verts.new((px + hx, -0.025 - hy, z0))
        v2 = tmp.verts.new((px + hx, -0.025 + hy, z0))
        v3 = tmp.verts.new((px - hx, -0.025 + hy, z0))
        v4 = tmp.verts.new((px, -0.025 - hy, z0 + hz))
        v5 = tmp.verts.new((px, -0.025 + hy, z0 + hz))
        tmp.faces.new([v0, v3, v2, v1])
        tmp.faces.new([v0, v1, v4])
        tmp.faces.new([v2, v3, v5])
        tmp.faces.new([v1, v2, v5, v4])
        tmp.faces.new([v3, v0, v4, v5])
        merge_tmp(bm, tmp)

    # Sturdy main fence post at x = -1.0 (joins seamlessly with next bay!)
    add_box(bm, (0.15, 0.15, 1.56), loc=(-1.0, 0.02, 0.78))
    new_mesh_object(bpy, "FencePickets", bm, white_mat)

    # Decorative pyramid post cap at x = -1.0
    cap_bm = bmesh.new()
    add_box(cap_bm, (0.19, 0.19, 0.05), loc=(-1.0, 0.02, 1.585))
    add_cylinder(cap_bm, 0.125, 0.01, 0.08, segments=4, loc=(-1.0, 0.02, 1.65), rot=(0.0, 0.0, math.pi * 0.25))
    new_mesh_object(bpy, "FencePostCap", cap_bm, cap_mat)


def build_marking_flag(bpy: Any) -> None:
    wire_mat = make_material(bpy, "FlagWireMetal", (0.76, 0.80, 0.84), roughness=0.38, metallic=0.42)
    flag_mat = make_material(
        bpy,
        "FlagOrange811",
        (0.98, 0.46, 0.10),
        roughness=0.45,
        emission=(0.30, 0.12, 0.02),
        emission_strength=0.45,
    )

    wire_bm = bmesh.new()
    add_cylinder(wire_bm, 0.012, 0.012, 0.72, segments=6, loc=(0.0, 0.0, 0.36))
    new_mesh_object(bpy, "FlagStake", wire_bm, wire_mat)

    # Slightly wavy orange utility flag sleeve + pennant
    flag_bm = bmesh.new()
    add_cylinder(flag_bm, 0.018, 0.018, 0.20, segments=6, loc=(0.0, 0.0, 0.61))
    add_box(flag_bm, (0.15, 0.018, 0.19), loc=(0.08, 0.01, 0.61), rot=(0.0, 0.0, 0.12))
    add_box(flag_bm, (0.16, 0.016, 0.18), loc=(0.22, -0.008, 0.61), rot=(0.0, 0.0, -0.16))
    new_mesh_object(bpy, "FlagPennant", flag_bm, flag_mat)


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "backyard-house"))
    if variant == "backyard-house":
        build_backyard_house(bpy)
    elif variant == "backyard-shed":
        build_backyard_shed(bpy)
    elif variant == "solar-charger":
        build_solar_charger(bpy)
    elif variant == "lawn-flamingo":
        build_lawn_flamingo(bpy)
    elif variant == "backyard-oak":
        build_backyard_oak(bpy)
    elif variant == "backyard-pine":
        build_backyard_pine(bpy)
    elif variant == "fluffy-cloud":
        build_fluffy_cloud(bpy)
    elif variant == "picket-fence-section":
        build_picket_fence_section(bpy)
    elif variant == "marking-flag":
        build_marking_flag(bpy)
    else:
        raise ValueError(f"Unknown backyard variant: {variant}")
