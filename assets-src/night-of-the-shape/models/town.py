"""Procedural Blender generators for Night of the Shape suburban houses & vehicles.

Variants (via params["variant"]):
  - "house-colonial"  : Two-story 1978 colonial suburban house with warm glowing windows & front porch
  - "house-craftsman" : One-and-a-half-story craftsman house with gable dormer, porch & glowing windows
  - "house-open"      : Enterable 1978 suburban house with walk-in front/back doorways, see-through windows & lit living room interior
  - "retro-sedan"     : Boxy late-1970s suburban station wagon / sedan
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
    roughness: float = 0.72,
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


def add_gable_prism(
    bm: bmesh.types.BMesh,
    width_x: float,
    depth_y: float,
    ridge_h: float,
    base_z: float,
    center_y: float = 0.0,
) -> None:
    """Create a triangular gable prism along the X axis (ridge running along X)."""
    hx = width_x * 0.5
    hy = depth_y * 0.5
    tmp = bmesh.new()
    v0 = tmp.verts.new((-hx, center_y - hy, base_z))
    v1 = tmp.verts.new((hx, center_y - hy, base_z))
    v2 = tmp.verts.new((hx, center_y + hy, base_z))
    v3 = tmp.verts.new((-hx, center_y + hy, base_z))
    v4 = tmp.verts.new((-hx, center_y, base_z + ridge_h))
    v5 = tmp.verts.new((hx, center_y, base_z + ridge_h))
    tmp.faces.new([v0, v1, v5, v4])
    tmp.faces.new([v1, v2, v5])
    tmp.faces.new([v2, v3, v4, v5])
    tmp.faces.new([v3, v0, v4])
    tmp.faces.new([v0, v3, v2, v1])
    merge_tmp(bm, tmp)


def add_window(
    bm_trim: bmesh.types.BMesh,
    bm_glass: bmesh.types.BMesh,
    bm_shutter: bmesh.types.BMesh,
    loc: tuple[float, float, float],
    width: float = 1.05,
    height: float = 1.32,
    facing: str = "-Y",
) -> None:
    x, y, z = loc
    frame_t = 0.08
    if facing in ("-Y", "+Y"):
        sign = -1.0 if facing == "-Y" else 1.0
        # Glowing / dark glass pane sitting cleanly outside wall surface
        add_box(bm_glass, (width, 0.06, height), loc=(x, y + sign * 0.04, z))
        # Perimeter frame bars (top, bottom, left, right) + sill
        add_box(bm_trim, (width + 0.16, 0.10, frame_t), loc=(x, y + sign * 0.06, z + height * 0.5 + 0.03))
        add_box(bm_trim, (width + 0.24, 0.16, 0.09), loc=(x, y + sign * 0.08, z - height * 0.5 - 0.04))
        add_box(bm_trim, (frame_t, 0.10, height + 0.08), loc=(x - width * 0.5 - 0.03, y + sign * 0.06, z))
        add_box(bm_trim, (frame_t, 0.10, height + 0.08), loc=(x + width * 0.5 + 0.03, y + sign * 0.06, z))
        # Crisp cross mullions in front of glass
        add_box(bm_trim, (0.055, 0.05, height), loc=(x, y + sign * 0.085, z))
        add_box(bm_trim, (width, 0.05, 0.055), loc=(x, y + sign * 0.085, z))
        # Shutters flanking the frame
        add_box(bm_shutter, (0.34, 0.06, height + 0.06), loc=(x - width * 0.5 - 0.26, y + sign * 0.045, z))
        add_box(bm_shutter, (0.34, 0.06, height + 0.06), loc=(x + width * 0.5 + 0.26, y + sign * 0.045, z))
    else:
        sign = -1.0 if facing == "-X" else 1.0
        add_box(bm_glass, (0.06, width, height), loc=(x + sign * 0.04, y, z))
        add_box(bm_trim, (0.10, width + 0.16, frame_t), loc=(x + sign * 0.06, y, z + height * 0.5 + 0.03))
        add_box(bm_trim, (0.16, width + 0.24, 0.09), loc=(x + sign * 0.08, y, z - height * 0.5 - 0.04))
        add_box(bm_trim, (0.10, frame_t, height + 0.08), loc=(x + sign * 0.06, y - width * 0.5 - 0.03, z))
        add_box(bm_trim, (0.10, frame_t, height + 0.08), loc=(x + sign * 0.06, y + width * 0.5 + 0.03, z))
        add_box(bm_trim, (0.05, 0.055, height), loc=(x + sign * 0.085, y, z))
        add_box(bm_trim, (0.05, width, 0.055), loc=(x + sign * 0.085, y, z))


def build_house_colonial(bpy: Any) -> None:
    """Two-story 1978 colonial house facing -Y, ~9.0m wide x 7.4m deep x 6.9m tall."""
    mat_siding = make_material(bpy, "ColonialSiding", (0.28, 0.33, 0.40), roughness=0.78)
    mat_trim = make_material(bpy, "HouseTrim", (0.76, 0.75, 0.72), roughness=0.68)
    mat_roof = make_material(bpy, "ShingleRoof", (0.12, 0.13, 0.16), roughness=0.88)
    mat_shutter = make_material(bpy, "DarkShutter", (0.11, 0.14, 0.18), roughness=0.75)
    mat_brick = make_material(bpy, "ChimneyBrick", (0.36, 0.17, 0.14), roughness=0.86)
    mat_door = make_material(bpy, "FrontDoor", (0.28, 0.12, 0.10), roughness=0.62)
    mat_lit = make_material(
        bpy,
        "WarmWindowLit",
        (0.98, 0.74, 0.36),
        roughness=0.25,
        emission=(1.0, 0.68, 0.24),
        emission_strength=2.2,
    )
    mat_dark_glass = make_material(bpy, "WindowDark", (0.08, 0.12, 0.18), roughness=0.2)

    bm_siding = bmesh.new()
    bm_trim = bmesh.new()
    bm_roof = bmesh.new()
    bm_shutter = bmesh.new()
    bm_brick = bmesh.new()
    bm_door = bmesh.new()
    bm_lit = bmesh.new()
    bm_dark = bmesh.new()

    # Stone/brick foundation
    add_box(bm_brick, (8.8, 6.2, 0.50), loc=(0.0, 0.4, 0.25))
    # Main two-story box
    add_box(bm_siding, (8.6, 6.0, 4.70), loc=(0.0, 0.4, 2.85))
    # Gable triangle end walls
    add_gable_prism(bm_siding, 8.6, 6.0, 1.95, 5.20, center_y=0.4)
    # Pitched overhanging roof planes
    slope_len = math.hypot(3.35, 2.15)
    slope_ang = math.atan2(2.15, 3.35)
    add_box(
        bm_roof,
        (9.1, slope_len, 0.18),
        loc=(0.0, 0.4 - 1.65, 6.18),
        rot=(slope_ang, 0.0, 0.0),
    )
    add_box(
        bm_roof,
        (9.1, slope_len, 0.18),
        loc=(0.0, 0.4 + 1.65, 6.18),
        rot=(-slope_ang, 0.0, 0.0),
    )
    # Corner trim boards & eaves
    for sx in (-4.28, 4.28):
        for sy in (-2.58, 3.38):
            add_box(bm_trim, (0.18, 0.18, 4.72), loc=(sx, sy, 2.85))
    add_box(bm_trim, (8.9, 0.16, 0.18), loc=(0.0, -2.65, 5.18))
    add_box(bm_trim, (8.9, 0.16, 0.18), loc=(0.0, 3.45, 5.18))

    # Front porch deck, steps, columns & sloped awning
    add_box(bm_brick, (6.4, 1.8, 0.46), loc=(0.0, -3.45, 0.23))
    add_box(bm_trim, (6.5, 1.9, 0.10), loc=(0.0, -3.45, 0.50))
    add_box(bm_trim, (1.8, 0.48, 0.16), loc=(0.0, -4.55, 0.28))
    add_box(bm_trim, (1.8, 0.48, 0.14), loc=(0.0, -4.90, 0.10))
    for cx in (-2.95, -1.05, 1.05, 2.95):
        add_box(bm_trim, (0.18, 0.18, 2.45), loc=(cx, -4.22, 1.74))
    # Porch railings
    add_box(bm_trim, (1.85, 0.10, 0.72), loc=(-2.0, -4.22, 0.90))
    add_box(bm_trim, (1.85, 0.10, 0.72), loc=(2.0, -4.22, 0.90))
    # Porch roof
    add_box(bm_roof, (6.8, 2.15, 0.14), loc=(0.0, -3.48, 3.06), rot=(0.24, 0.0, 0.0))

    # Front door
    add_box(bm_trim, (1.28, 0.16, 2.28), loc=(0.0, -2.62, 1.66))
    add_box(bm_door, (1.06, 0.12, 2.14), loc=(0.0, -2.65, 1.62))
    # Small warm transom window above door
    add_box(bm_lit, (0.76, 0.08, 0.34), loc=(0.0, -2.67, 2.42))

    # Chimney on right side
    add_box(bm_brick, (0.95, 1.15, 7.2), loc=(4.45, 0.75, 3.6))
    add_box(bm_trim, (1.10, 1.30, 0.16), loc=(4.45, 0.75, 7.22))

    # Front windows (mix of warm glowing & dark upstairs)
    add_window(bm_trim, bm_lit, bm_shutter, (-2.6, -2.60, 1.85), facing="-Y")
    add_window(bm_trim, bm_lit, bm_shutter, (2.6, -2.60, 1.85), facing="-Y")
    add_window(bm_trim, bm_dark, bm_shutter, (-2.6, -2.60, 4.05), facing="-Y")
    add_window(bm_trim, bm_lit, bm_shutter, (0.0, -2.60, 4.05), facing="-Y")
    add_window(bm_trim, bm_dark, bm_shutter, (2.6, -2.60, 4.05), facing="-Y")
    # Side & back windows for 360-degree town viewing
    add_window(bm_trim, bm_lit, bm_shutter, (-4.30, 0.4, 1.85), facing="-X")
    add_window(bm_trim, bm_dark, bm_shutter, (-4.30, 0.4, 4.05), facing="-X")
    add_window(bm_trim, bm_lit, bm_shutter, (4.30, -0.8, 1.85), facing="+X")
    add_window(bm_trim, bm_lit, bm_shutter, (-2.2, 3.40, 1.85), facing="+Y")
    add_window(bm_trim, bm_dark, bm_shutter, (2.2, 3.40, 1.85), facing="+Y")

    new_mesh_object(bpy, "ColonialSiding", bm_siding, mat_siding)
    new_mesh_object(bpy, "ColonialTrim", bm_trim, mat_trim)
    new_mesh_object(bpy, "ColonialRoof", bm_roof, mat_roof)
    new_mesh_object(bpy, "ColonialShutters", bm_shutter, mat_shutter)
    new_mesh_object(bpy, "ColonialBrick", bm_brick, mat_brick)
    new_mesh_object(bpy, "ColonialDoor", bm_door, mat_door)
    new_mesh_object(bpy, "ColonialLitWindows", bm_lit, mat_lit)
    new_mesh_object(bpy, "ColonialDarkWindows", bm_dark, mat_dark_glass)


def build_house_craftsman(bpy: Any) -> None:
    """1.5-story autumn craftsman house facing -Y, ~8.2m wide x 7.0m deep x 5.8m tall."""
    mat_siding = make_material(bpy, "CraftSiding", (0.48, 0.45, 0.37), roughness=0.80)
    mat_trim = make_material(bpy, "CraftTrim", (0.20, 0.16, 0.13), roughness=0.72)
    mat_roof = make_material(bpy, "CraftRoof", (0.18, 0.14, 0.12), roughness=0.86)
    mat_shutter = make_material(bpy, "CraftShutter", (0.14, 0.22, 0.17), roughness=0.76)
    mat_stone = make_material(bpy, "CraftStone", (0.30, 0.29, 0.27), roughness=0.90)
    mat_door = make_material(bpy, "CraftDoor", (0.34, 0.20, 0.10), roughness=0.65)
    mat_lit = make_material(
        bpy,
        "CraftWindowLit",
        (0.98, 0.72, 0.34),
        roughness=0.25,
        emission=(1.0, 0.65, 0.22),
        emission_strength=2.2,
    )
    mat_dark = make_material(bpy, "CraftWindowDark", (0.08, 0.11, 0.16), roughness=0.2)

    bm_siding = bmesh.new()
    bm_trim = bmesh.new()
    bm_roof = bmesh.new()
    bm_shutter = bmesh.new()
    bm_stone = bmesh.new()
    bm_door = bmesh.new()
    bm_lit = bmesh.new()
    bm_dark = bmesh.new()

    # Foundation + main single-story body
    add_box(bm_stone, (8.2, 6.2, 0.52), loc=(0.0, 0.3, 0.26))
    add_box(bm_siding, (8.0, 6.0, 3.05), loc=(0.0, 0.3, 2.02))
    add_gable_prism(bm_siding, 8.0, 6.0, 2.15, 3.54, center_y=0.3)

    # Steep roof covering main house + porch overhang
    slope_f = math.hypot(4.35, 2.55)
    ang_f = math.atan2(2.55, 4.35)
    add_box(bm_roof, (8.6, slope_f, 0.18), loc=(0.0, -1.75, 4.55), rot=(ang_f, 0.0, 0.0))
    slope_b = math.hypot(3.45, 2.30)
    ang_b = math.atan2(2.30, 3.45)
    add_box(bm_roof, (8.6, slope_b, 0.18), loc=(0.0, 1.98, 4.65), rot=(-ang_b, 0.0, 0.0))

    # Front dormer
    add_box(bm_siding, (2.4, 2.0, 1.35), loc=(0.0, -2.0, 4.35))
    add_box(bm_roof, (2.75, 2.25, 0.14), loc=(0.0, -2.05, 5.10), rot=(0.18, 0.0, 0.0))
    add_window(bm_trim, bm_lit, bm_shutter, (0.0, -3.00, 4.35), width=1.15, height=0.88, facing="-Y")

    # Deep front porch with tapered stone piers
    add_box(bm_stone, (7.8, 1.9, 0.48), loc=(0.0, -3.55, 0.24))
    add_box(bm_stone, (1.8, 0.55, 0.24), loc=(-1.35, -4.72, 0.12))
    for px in (-3.55, -0.35, 3.55):
        add_box(bm_stone, (0.50, 0.50, 1.15), loc=(px, -4.22, 1.05))
        add_box(bm_trim, (0.24, 0.24, 1.58), loc=(px, -4.22, 2.40))
    add_box(bm_trim, (8.0, 0.20, 0.24), loc=(0.0, -4.22, 3.22))

    # Door (offset left) + wide living-room window (right)
    add_box(bm_trim, (1.24, 0.16, 2.24), loc=(-1.35, -2.70, 1.62))
    add_box(bm_door, (1.04, 0.12, 2.10), loc=(-1.35, -2.73, 1.58))
    add_window(bm_trim, bm_lit, bm_shutter, (1.75, -2.70, 1.85), width=1.85, height=1.28, facing="-Y")
    # Side & rear windows
    add_window(bm_trim, bm_lit, bm_shutter, (-4.00, 0.4, 1.85), facing="-X")
    add_window(bm_trim, bm_dark, bm_shutter, (4.00, 0.4, 1.85), facing="+X")
    add_window(bm_trim, bm_lit, bm_shutter, (0.0, 3.30, 1.85), width=1.55, facing="+Y")

    # Stone chimney
    add_box(bm_stone, (0.95, 0.95, 6.0), loc=(-4.15, -0.6, 3.0))

    new_mesh_object(bpy, "CraftSiding", bm_siding, mat_siding)
    new_mesh_object(bpy, "CraftTrim", bm_trim, mat_trim)
    new_mesh_object(bpy, "CraftRoof", bm_roof, mat_roof)
    new_mesh_object(bpy, "CraftShutters", bm_shutter, mat_shutter)
    new_mesh_object(bpy, "CraftStone", bm_stone, mat_stone)
    new_mesh_object(bpy, "CraftDoor", bm_door, mat_door)
    new_mesh_object(bpy, "CraftLitWindows", bm_lit, mat_lit)
    new_mesh_object(bpy, "CraftDarkWindows", bm_dark, mat_dark)


def build_retro_sedan(bpy: Any) -> None:
    """Boxy late-1970s suburban station wagon facing -Y (~4.4m long x 1.85m wide x 1.48m tall)."""
    mat_body = make_material(bpy, "WagonBody", (0.14, 0.24, 0.18), roughness=0.45, metallic=0.18)
    mat_wood = make_material(bpy, "WoodgrainPanel", (0.34, 0.20, 0.10), roughness=0.68)
    mat_chrome = make_material(bpy, "ChromeTrim", (0.78, 0.80, 0.84), roughness=0.20, metallic=0.90)
    mat_glass = make_material(bpy, "TintedGlass", (0.06, 0.09, 0.13), roughness=0.15)
    mat_tire = make_material(bpy, "RubberTire", (0.06, 0.06, 0.07), roughness=0.90)
    mat_head = make_material(
        bpy,
        "HeadlightLens",
        (0.92, 0.88, 0.72),
        roughness=0.25,
        emission=(0.85, 0.78, 0.55),
        emission_strength=0.4,
    )
    mat_tail = make_material(
        bpy,
        "TaillightLens",
        (0.75, 0.12, 0.10),
        roughness=0.28,
        emission=(0.75, 0.10, 0.08),
        emission_strength=0.5,
    )

    bm_body = bmesh.new()
    bm_wood = bmesh.new()
    bm_chrome = bmesh.new()
    bm_glass = bmesh.new()
    bm_tire = bmesh.new()
    bm_head = bmesh.new()
    bm_tail = bmesh.new()

    # Main lower chassis
    add_box(bm_body, (1.82, 4.32, 0.62), loc=(0.0, 0.0, 0.58), bevel=0.05)
    # Hood slightly sloped
    add_box(bm_body, (1.76, 1.38, 0.20), loc=(0.0, -1.42, 0.90), rot=(0.04, 0.0, 0.0), bevel=0.04)
    # Station wagon cabin roof & pillars
    add_box(bm_body, (1.66, 2.55, 0.56), loc=(0.0, 0.58, 1.15), bevel=0.05)
    # Classic woodgrain side panels
    add_box(bm_wood, (0.04, 3.65, 0.34), loc=(-0.915, 0.05, 0.60), bevel=0.008)
    add_box(bm_wood, (0.04, 3.65, 0.34), loc=(0.915, 0.05, 0.60), bevel=0.008)

    # Recessed glass windows
    add_box(bm_glass, (1.52, 0.14, 0.44), loc=(0.0, -0.68, 1.14), rot=(-0.28, 0.0, 0.0))
    add_box(bm_glass, (1.50, 0.12, 0.42), loc=(0.0, 1.84, 1.14), rot=(0.15, 0.0, 0.0))
    add_box(bm_glass, (1.70, 2.22, 0.40), loc=(0.0, 0.60, 1.15))

    # Chrome bumpers, grille & roof rack rails
    add_box(bm_chrome, (1.88, 0.18, 0.16), loc=(0.0, -2.20, 0.38), bevel=0.025)
    add_box(bm_chrome, (1.88, 0.18, 0.16), loc=(0.0, 2.20, 0.38), bevel=0.025)
    add_box(bm_chrome, (1.10, 0.06, 0.24), loc=(0.0, -2.16, 0.64))
    add_box(bm_chrome, (0.05, 1.75, 0.06), loc=(-0.62, 0.72, 1.46))
    add_box(bm_chrome, (0.05, 1.75, 0.06), loc=(0.62, 0.72, 1.46))

    # Headlights & taillights
    add_box(bm_head, (0.28, 0.08, 0.18), loc=(-0.68, -2.15, 0.66))
    add_box(bm_head, (0.28, 0.08, 0.18), loc=(0.68, -2.15, 0.66))
    add_box(bm_tail, (0.30, 0.08, 0.18), loc=(-0.68, 2.15, 0.66))
    add_box(bm_tail, (0.30, 0.08, 0.18), loc=(0.68, 2.15, 0.66))

    # Four wheels + hubcaps
    for wx in (-0.86, 0.86):
        for wy in (-1.35, 1.32):
            add_cylinder(
                bm_tire, 0.33, 0.33, 0.22, segments=12, loc=(wx, wy, 0.33), rot=(0.0, math.pi / 2, 0.0)
            )
            hub_x = wx + (-0.115 if wx < 0 else 0.115)
            add_cylinder(
                bm_chrome,
                0.18,
                0.18,
                0.03,
                segments=10,
                loc=(hub_x, wy, 0.33),
                rot=(0.0, math.pi / 2, 0.0),
            )

    new_mesh_object(bpy, "WagonBody", bm_body, mat_body)
    new_mesh_object(bpy, "WagonWood", bm_wood, mat_wood)
    new_mesh_object(bpy, "WagonChrome", bm_chrome, mat_chrome)
    new_mesh_object(bpy, "WagonGlass", bm_glass, mat_glass)
    new_mesh_object(bpy, "WagonTires", bm_tire, mat_tire)
    new_mesh_object(bpy, "WagonHeadlights", bm_head, mat_head)
    new_mesh_object(bpy, "WagonTaillights", bm_tail, mat_tail)


def build_house_open(bpy: Any) -> None:
    """Enterable 1978 suburban house centered at (0,0), facing -Y.

    Footprint: X in [-4.2, +4.2] (8.4m), Y in [-3.2, +3.2] (6.4m), wall thickness 0.32m,
    ceiling z = 3.15m. Symmetric 1.8m wide front & back walk-in doorways (X in [-0.9, +0.9])
    and open see-through front & side windows for peeking & stalking.
    """
    mat_siding = make_material(bpy, "OpenHouseSiding", (0.30, 0.36, 0.42), roughness=0.78)
    mat_plaster = make_material(bpy, "OpenHousePlaster", (0.70, 0.63, 0.50), roughness=0.82)
    mat_wood = make_material(bpy, "OpenHouseWood", (0.32, 0.20, 0.12), roughness=0.66)
    mat_trim = make_material(bpy, "OpenHouseTrim", (0.78, 0.76, 0.72), roughness=0.68)
    mat_roof = make_material(bpy, "OpenHouseRoof", (0.13, 0.14, 0.17), roughness=0.88)
    mat_brick = make_material(bpy, "OpenHouseBrick", (0.38, 0.18, 0.14), roughness=0.86)
    mat_fabric = make_material(bpy, "OpenHouseFabric", (0.44, 0.15, 0.14), roughness=0.85)
    mat_lamp = make_material(
        bpy,
        "OpenHouseLamp",
        (1.0, 0.78, 0.42),
        roughness=0.25,
        emission=(1.0, 0.72, 0.28),
        emission_strength=2.6,
    )

    bm_siding = bmesh.new()
    bm_plaster = bmesh.new()
    bm_wood = bmesh.new()
    bm_trim = bmesh.new()
    bm_roof = bmesh.new()
    bm_brick = bmesh.new()
    bm_fabric = bmesh.new()
    bm_lamp = bmesh.new()

    wall_h = 3.18
    wall_t = 0.32

    def add_dual_wall_block(
        size: tuple[float, float, float],
        loc: tuple[float, float, float],
        axis: str,
        exterior_sign: float,
    ) -> None:
        """Split a wall segment into outer siding half and inner warm plaster half."""
        sx, sy, sz = size
        lx, ly, lz = loc
        if axis == "Y":
            half = sy * 0.5
            add_box(bm_siding, (sx, half, sz), loc=(lx, ly + exterior_sign * half * 0.5, lz))
            add_box(bm_plaster, (sx, half, sz), loc=(lx, ly - exterior_sign * half * 0.5, lz))
        else:
            half = sx * 0.5
            add_box(bm_siding, (half, sy, sz), loc=(lx + exterior_sign * half * 0.5, ly, lz))
            add_box(bm_plaster, (half, sy, sz), loc=(lx - exterior_sign * half * 0.5, ly, lz))

    # --- Hardwood floor (flush walk-in threshold) & living room rug ---
    add_box(bm_wood, (8.34, 6.34, 0.06), loc=(0.0, 0.0, 0.03))
    add_box(bm_fabric, (2.90, 2.10, 0.025), loc=(0.0, 0.05, 0.072))
    add_box(bm_trim, (3.08, 2.28, 0.018), loc=(0.0, 0.05, 0.068))

    # --- Ceiling slab ---
    add_box(bm_plaster, (8.34, 6.34, 0.14), loc=(0.0, 0.0, wall_h + 0.07))

    # --- Front Wall (y = -3.04): wide open center doorway X in [-0.9, +0.9] + 2 open peeking windows ---
    fy = -3.04
    # Doorway header above z = 2.44
    add_dual_wall_block((1.84, wall_t, wall_h - 2.44), (0.0, fy, 2.44 + (wall_h - 2.44) * 0.5), "Y", -1.0)
    # Left & Right front wall piers around open windows (window X in [1.65, 3.25], Z in [0.96, 2.26])
    for sign in (-1.0, 1.0):
        # Inner pier between doorway (0.90) and window (1.65)
        add_dual_wall_block((0.75, wall_t, wall_h), (sign * 1.275, fy, wall_h * 0.5), "Y", -1.0)
        # Outer corner pier between window (3.25) and corner (4.20)
        add_dual_wall_block((0.95, wall_t, wall_h), (sign * 3.725, fy, wall_h * 0.5), "Y", -1.0)
        # Knee wall below window (z = 0..0.96)
        add_dual_wall_block((1.60, wall_t, 0.96), (sign * 2.45, fy, 0.48), "Y", -1.0)
        # Header above window (z = 2.26..3.18)
        add_dual_wall_block((1.60, wall_t, wall_h - 2.26), (sign * 2.45, fy, 2.26 + (wall_h - 2.26) * 0.5), "Y", -1.0)
        # Crisp window frame & thin crossbars (NO opaque glass so players can stalk straight inside!)
        wx = sign * 2.45
        add_box(bm_trim, (1.76, 0.38, 0.08), loc=(wx, fy, 0.94))
        add_box(bm_trim, (1.76, 0.38, 0.08), loc=(wx, fy, 2.28))
        add_box(bm_trim, (0.08, 0.38, 1.38), loc=(wx - 0.82, fy, 1.61))
        add_box(bm_trim, (0.08, 0.38, 1.38), loc=(wx + 0.82, fy, 1.61))
        add_box(bm_trim, (0.04, 0.06, 1.30), loc=(wx, fy, 1.61))
        add_box(bm_trim, (1.60, 0.06, 0.04), loc=(wx, fy, 1.61))

    # Front door frame & ajar wooden door swung inward to the left
    add_box(bm_trim, (0.10, 0.38, 2.46), loc=(-0.92, fy, 1.23))
    add_box(bm_trim, (0.10, 0.38, 2.46), loc=(0.92, fy, 1.23))
    add_box(bm_trim, (1.96, 0.38, 0.12), loc=(0.0, fy, 2.46))
    # Swung-open door panel tucked back into left entryway
    add_box(bm_wood, (0.08, 1.05, 2.34), loc=(-0.82, fy + 0.62, 1.20), rot=(0.0, 0.0, 0.22))
    # Warm glowing porch sconce beside front door
    add_box(bm_lamp, (0.20, 0.18, 0.30), loc=(1.18, fy - 0.22, 2.05))
    add_box(bm_trim, (0.24, 0.10, 0.08), loc=(1.18, fy - 0.22, 2.22))

    # --- Back Wall (y = +3.04): wide open center doorway X in [-0.9, +0.9] ---
    by = 3.04
    add_dual_wall_block((1.84, wall_t, wall_h - 2.44), (0.0, by, 2.44 + (wall_h - 2.44) * 0.5), "Y", 1.0)
    add_dual_wall_block((3.30, wall_t, wall_h), (-2.55, by, wall_h * 0.5), "Y", 1.0)
    add_dual_wall_block((3.30, wall_t, wall_h), (2.55, by, wall_h * 0.5), "Y", 1.0)
    add_box(bm_trim, (0.10, 0.38, 2.46), loc=(-0.92, by, 1.23))
    add_box(bm_trim, (0.10, 0.38, 2.46), loc=(0.92, by, 1.23))
    add_box(bm_trim, (1.96, 0.38, 0.12), loc=(0.0, by, 2.46))
    add_box(bm_wood, (0.08, 1.02, 2.34), loc=(0.82, by - 0.60, 1.20), rot=(0.0, 0.0, -0.22))

    # --- Left & Right Side Walls (x = +-4.04) with centered open side windows (Y in [-0.85, +0.85]) ---
    for sign in (-1.0, 1.0):
        sx = sign * 4.04
        add_dual_wall_block((wall_t, 2.35, wall_h), (sx, -2.025, wall_h * 0.5), "X", sign)
        add_dual_wall_block((wall_t, 2.35, wall_h), (sx, 2.025, wall_h * 0.5), "X", sign)
        add_dual_wall_block((wall_t, 1.70, 0.96), (sx, 0.0, 0.48), "X", sign)
        add_dual_wall_block((wall_t, 1.70, wall_h - 2.26), (sx, 0.0, 2.26 + (wall_h - 2.26) * 0.5), "X", sign)
        add_box(bm_trim, (0.38, 1.84, 0.08), loc=(sx, 0.0, 0.94))
        add_box(bm_trim, (0.38, 1.84, 0.08), loc=(sx, 0.0, 2.28))
        add_box(bm_trim, (0.38, 0.08, 1.38), loc=(sx, -0.88, 1.61))
        add_box(bm_trim, (0.38, 0.08, 1.38), loc=(sx, 0.88, 1.61))
        add_box(bm_trim, (0.06, 0.04, 1.30), loc=(sx, 0.0, 1.61))
        add_box(bm_trim, (0.06, 1.70, 0.04), loc=(sx, 0.0, 1.61))

    # Exterior corner trim boards & eaves
    for cx in (-4.18, 4.18):
        for cy in (-3.18, 3.18):
            add_box(bm_trim, (0.18, 0.18, wall_h + 0.08), loc=(cx, cy, wall_h * 0.5))
    add_box(bm_trim, (8.70, 0.16, 0.18), loc=(0.0, -3.25, wall_h + 0.05))
    add_box(bm_trim, (8.70, 0.16, 0.18), loc=(0.0, 3.25, wall_h + 0.05))

    # --- Pitched gable roof & chimney ---
    add_gable_prism(bm_siding, 8.4, 6.4, 2.05, wall_h + 0.12, center_y=0.0)
    slope_len = math.hypot(3.55, 2.25)
    slope_ang = math.atan2(2.25, 3.55)
    add_box(bm_roof, (8.95, slope_len, 0.18), loc=(0.0, -1.72, wall_h + 1.15), rot=(slope_ang, 0.0, 0.0))
    add_box(bm_roof, (8.95, slope_len, 0.18), loc=(0.0, 1.72, wall_h + 1.15), rot=(-slope_ang, 0.0, 0.0))
    add_box(bm_brick, (0.90, 1.05, 5.85), loc=(4.45, 1.10, 2.92))
    add_box(bm_trim, (1.04, 1.18, 0.16), loc=(4.45, 1.10, 5.88))

    # --- Covered front porch (flush walk-in walkway, open center X in [-1.35, +1.35]) ---
    add_box(bm_wood, (7.6, 1.45, 0.06), loc=(0.0, -3.90, 0.03))
    for px in (-3.65, -1.45, 1.45, 3.65):
        add_box(bm_trim, (0.18, 0.18, 2.75), loc=(px, -4.48, 1.42))
    add_box(bm_trim, (2.15, 0.10, 0.68), loc=(-2.55, -4.48, 0.56))
    add_box(bm_trim, (2.15, 0.10, 0.68), loc=(2.55, -4.48, 0.56))
    add_box(bm_roof, (8.0, 1.95, 0.14), loc=(0.0, -3.95, 2.95), rot=(0.20, 0.0, 0.0))

    # --- Cozy 1970s interior furniture tucked cleanly around outer walls (wide open center floor) ---
    # Kitchen counter & wood table along back-left wall
    add_box(bm_wood, (2.25, 0.68, 0.88), loc=(-2.65, 2.52, 0.48), bevel=0.02)
    add_box(bm_trim, (2.30, 0.72, 0.06), loc=(-2.65, 2.52, 0.94))
    # Classic 1970s sofa tucked against right wall
    add_box(bm_fabric, (0.82, 2.15, 0.42), loc=(3.42, 0.10, 0.26), bevel=0.04)
    add_box(bm_fabric, (0.24, 2.15, 0.76), loc=(3.72, 0.10, 0.56), bevel=0.04)
    add_box(bm_fabric, (0.82, 0.22, 0.58), loc=(3.42, -0.88, 0.36), bevel=0.03)
    add_box(bm_fabric, (0.82, 0.22, 0.58), loc=(3.42, 1.08, 0.36), bevel=0.03)
    # Warm glowing standing floor lamp in front-left corner
    add_cylinder(bm_wood, 0.20, 0.16, 0.08, segments=10, loc=(-3.42, -2.30, 0.08))
    add_cylinder(bm_wood, 0.035, 0.035, 1.52, segments=8, loc=(-3.42, -2.30, 0.84))
    add_cylinder(bm_lamp, 0.28, 0.18, 0.38, segments=12, loc=(-3.42, -2.30, 1.72))
    # Glowing ceiling fixture dome in center of living room
    add_cylinder(bm_lamp, 0.32, 0.22, 0.16, segments=12, loc=(0.0, 0.0, wall_h - 0.08))

    new_mesh_object(bpy, "OpenHouseSiding", bm_siding, mat_siding)
    new_mesh_object(bpy, "OpenHousePlaster", bm_plaster, mat_plaster)
    new_mesh_object(bpy, "OpenHouseWood", bm_wood, mat_wood)
    new_mesh_object(bpy, "OpenHouseTrim", bm_trim, mat_trim)
    new_mesh_object(bpy, "OpenHouseRoof", bm_roof, mat_roof)
    new_mesh_object(bpy, "OpenHouseBrick", bm_brick, mat_brick)
    new_mesh_object(bpy, "OpenHouseFabric", bm_fabric, mat_fabric)
    new_mesh_object(bpy, "OpenHouseLamp", bm_lamp, mat_lamp)


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "house-colonial"))
    if variant == "house-colonial":
        build_house_colonial(bpy)
    elif variant == "house-craftsman":
        build_house_craftsman(bpy)
    elif variant == "house-open":
        build_house_open(bpy)
    elif variant == "retro-sedan":
        build_retro_sedan(bpy)
    else:
        raise ValueError(f"Unknown town model variant: {variant}")
