"""Procedural Blender generators for Night of the Shape suburban houses & vehicles.

Produces crisp hybrid flat/smooth-shaded 1978 Hollowbrook architecture and vehicles
with clapboard siding accents, spindled porches, louvered shutters, chimney flue pots,
contoured station wagons, and detailed enterable house interiors.

Variants (via params["variant"]):
  - "house-colonial"  : Two-story 1978 colonial suburban house with warm glowing windows & spindled porch
  - "house-craftsman" : One-and-a-half-story craftsman house with pitched gable dormer, stone piers & porch
  - "house-open"      : Enterable 1978 suburban house with walk-in front/back doorways, molding, wall art & furnished interior
  - "retro-sedan"     : Contoured late-1970s suburban woodgrain station wagon with framed window pillars & chrome trim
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


def new_mesh_object(
    bpy: Any,
    name: str,
    bm: bmesh.types.BMesh,
    mat: Any,
    *,
    smooth: bool = False,
) -> Any:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if len(mesh.polygons) > 0:
        mesh.polygons.foreach_set("use_smooth", [smooth] * len(mesh.polygons))
        mesh.update()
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
    bevel_segments: int = 1,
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
    merge_tmp(bm, tmp)


def add_cylinder(
    bm: bmesh.types.BMesh,
    radius1: float,
    radius2: float,
    depth: float,
    segments: int = 14,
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


def add_gable_prism_y(
    bm: bmesh.types.BMesh,
    width_x: float,
    depth_y: float,
    ridge_h: float,
    base_z: float,
    center_x: float = 0.0,
    center_y: float = 0.0,
) -> None:
    """Create a triangular gable prism with ridge running along the Y axis (for front dormers)."""
    hx = width_x * 0.5
    hy = depth_y * 0.5
    tmp = bmesh.new()
    v0 = tmp.verts.new((center_x - hx, center_y - hy, base_z))
    v1 = tmp.verts.new((center_x + hx, center_y - hy, base_z))
    v2 = tmp.verts.new((center_x + hx, center_y + hy, base_z))
    v3 = tmp.verts.new((center_x - hx, center_y + hy, base_z))
    v4 = tmp.verts.new((center_x, center_y - hy, base_z + ridge_h))
    v5 = tmp.verts.new((center_x, center_y + hy, base_z + ridge_h))
    tmp.faces.new([v0, v1, v4])
    tmp.faces.new([v1, v2, v5, v4])
    tmp.faces.new([v2, v3, v5])
    tmp.faces.new([v3, v0, v4, v5])
    tmp.faces.new([v0, v3, v2, v1])
    merge_tmp(bm, tmp)


def add_spindled_railing(
    bm_trim: bmesh.types.BMesh,
    x_start: float,
    x_end: float,
    y: float,
    base_z: float,
    height: float = 0.78,
    spindles: int = 7,
) -> None:
    """Crisp colonial/suburban porch railing with top/bottom rails and vertical balusters."""
    span = abs(x_end - x_start)
    cx = (x_start + x_end) * 0.5
    # Top handrail + bottom shoe rail
    add_box(bm_trim, (span, 0.11, 0.07), loc=(cx, y, base_z + height))
    add_box(bm_trim, (span, 0.08, 0.06), loc=(cx, y, base_z + 0.08))
    # Evenly spaced vertical spindles
    for i in range(1, spindles + 1):
        t = i / (spindles + 1)
        sx = x_start + (x_end - x_start) * t
        add_box(bm_trim, (0.045, 0.045, height - 0.10), loc=(sx, y, base_z + 0.08 + (height - 0.10) * 0.5))


def add_window(
    bm_trim: bmesh.types.BMesh,
    bm_glass: bmesh.types.BMesh,
    bm_shutter: bmesh.types.BMesh,
    loc: tuple[float, float, float],
    width: float = 1.05,
    height: float = 1.32,
    facing: str = "-Y",
    shutters: bool = True,
) -> None:
    x, y, z = loc
    frame_t = 0.08
    if facing in ("-Y", "+Y"):
        sign = -1.0 if facing == "-Y" else 1.0
        # Glowing / dark glass pane sitting cleanly outside wall surface
        add_box(bm_glass, (width, 0.06, height), loc=(x, y + sign * 0.04, z))
        # Molded top lintel, projecting sill, and side jambs
        add_box(bm_trim, (width + 0.24, 0.14, 0.10), loc=(x, y + sign * 0.075, z + height * 0.5 + 0.045))
        add_box(bm_trim, (width + 0.26, 0.18, 0.09), loc=(x, y + sign * 0.085, z - height * 0.5 - 0.045))
        add_box(bm_trim, (frame_t, 0.10, height + 0.08), loc=(x - width * 0.5 - 0.03, y + sign * 0.06, z))
        add_box(bm_trim, (frame_t, 0.10, height + 0.08), loc=(x + width * 0.5 + 0.03, y + sign * 0.06, z))
        # Six-over-six colonial muntin bars
        add_box(bm_trim, (0.05, 0.05, height), loc=(x, y + sign * 0.085, z))
        add_box(bm_trim, (width, 0.055, 0.065), loc=(x, y + sign * 0.085, z))
        add_box(bm_trim, (width, 0.04, 0.035), loc=(x, y + sign * 0.085, z + height * 0.25))
        add_box(bm_trim, (width, 0.04, 0.035), loc=(x, y + sign * 0.085, z - height * 0.25))
        # Louvered shutters flanking the frame
        if shutters:
            for side in (-1.0, 1.0):
                sx = x + side * (width * 0.5 + 0.27)
                add_box(bm_shutter, (0.34, 0.055, height + 0.06), loc=(sx, y + sign * 0.042, z))
                # Subtle horizontal louver rails
                for lz in (-0.34, 0.0, 0.34):
                    add_box(bm_shutter, (0.28, 0.03, 0.06), loc=(sx, y + sign * 0.075, z + height * lz))
    else:
        sign = -1.0 if facing == "-X" else 1.0
        add_box(bm_glass, (0.06, width, height), loc=(x + sign * 0.04, y, z))
        add_box(bm_trim, (0.14, width + 0.24, 0.10), loc=(x + sign * 0.075, y, z + height * 0.5 + 0.045))
        add_box(bm_trim, (0.18, width + 0.26, 0.09), loc=(x + sign * 0.085, y, z - height * 0.5 - 0.045))
        add_box(bm_trim, (0.10, frame_t, height + 0.08), loc=(x + sign * 0.06, y - width * 0.5 - 0.03, z))
        add_box(bm_trim, (0.10, frame_t, height + 0.08), loc=(x + sign * 0.06, y + width * 0.5 + 0.03, z))
        add_box(bm_trim, (0.05, 0.05, height), loc=(x + sign * 0.085, y, z))
        add_box(bm_trim, (0.055, width, 0.065), loc=(x + sign * 0.085, y, z))


def add_clapboard_bands(
    bm_siding: bmesh.types.BMesh,
    width_x: float,
    depth_y: float,
    center_y: float,
    z_start: float,
    z_end: float,
    step: float = 0.52,
) -> None:
    """Subtle horizontal clapboard shadow ribs wrapping the exterior facade."""
    z = z_start
    while z <= z_end:
        add_box(bm_siding, (width_x + 0.05, depth_y + 0.05, 0.045), loc=(0.0, center_y, z))
        z += step


def add_paneled_door(
    bm_trim: bmesh.types.BMesh,
    bm_door: bmesh.types.BMesh,
    x: float,
    y: float,
    base_z: float,
) -> None:
    """Classic 1970s 4-panel suburban front door with casing & raised panels."""
    add_box(bm_trim, (1.32, 0.16, 2.30), loc=(x, y, base_z + 1.15))
    add_box(bm_trim, (1.44, 0.18, 0.12), loc=(x, y - 0.02, base_z + 2.34))
    add_box(bm_door, (1.08, 0.12, 2.16), loc=(x, y - 0.03, base_z + 1.09))
    # Recessed decorative panel moldings
    for px in (-0.24, 0.24):
        add_box(bm_door, (0.34, 0.04, 0.68), loc=(x + px, y - 0.095, base_z + 1.54))
        add_box(bm_door, (0.34, 0.04, 0.56), loc=(x + px, y - 0.095, base_z + 0.64))
    # Brass doorknob accent
    add_box(bm_trim, (0.06, 0.08, 0.14), loc=(x + 0.40, y - 0.11, base_z + 1.04))


def build_house_colonial(bpy: Any) -> None:
    """Two-story 1978 colonial house facing -Y, ~9.0m wide x 7.4m deep x 6.9m tall."""
    mat_siding = make_material(bpy, "ColonialSiding", (0.28, 0.33, 0.40), roughness=0.78)
    mat_trim = make_material(bpy, "HouseTrim", (0.76, 0.75, 0.72), roughness=0.68)
    mat_roof = make_material(bpy, "ShingleRoof", (0.12, 0.13, 0.16), roughness=0.88)
    mat_shutter = make_material(bpy, "DarkShutter", (0.10, 0.13, 0.18), roughness=0.75)
    mat_brick = make_material(bpy, "ChimneyBrick", (0.37, 0.17, 0.14), roughness=0.86)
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

    # Stone/brick foundation + water table ledge
    add_box(bm_brick, (8.82, 6.22, 0.50), loc=(0.0, 0.4, 0.25))
    add_box(bm_trim, (8.88, 6.28, 0.08), loc=(0.0, 0.4, 0.52))
    # Main two-story box + clapboard shadow lines
    add_box(bm_siding, (8.6, 6.0, 4.70), loc=(0.0, 0.4, 2.85))
    add_clapboard_bands(bm_siding, 8.6, 6.0, 0.4, 1.0, 4.95, step=0.56)
    # Gable triangle end walls
    add_gable_prism(bm_siding, 8.6, 6.0, 1.95, 5.20, center_y=0.4)
    # Gable attic vents on side peaks
    for sx in (-4.32, 4.32):
        add_box(bm_trim, (0.08, 0.68, 0.48), loc=(sx, 0.4, 6.18))
        add_box(bm_shutter, (0.10, 0.54, 0.36), loc=(sx, 0.4, 6.18))

    # Pitched overhanging roof planes + ridge cap
    slope_len = math.hypot(3.38, 2.18)
    slope_ang = math.atan2(2.18, 3.38)
    add_box(
        bm_roof,
        (9.18, slope_len, 0.18),
        loc=(0.0, 0.4 - 1.65, 6.18),
        rot=(slope_ang, 0.0, 0.0),
    )
    add_box(
        bm_roof,
        (9.18, slope_len, 0.18),
        loc=(0.0, 0.4 + 1.65, 6.18),
        rot=(-slope_ang, 0.0, 0.0),
    )
    # Roof ridge cap beam
    add_box(bm_roof, (9.24, 0.26, 0.20), loc=(0.0, 0.4, 7.28))

    # Corner trim boards, fascia eaves & gutter downspouts
    for sx in (-4.28, 4.28):
        for sy in (-2.58, 3.38):
            add_box(bm_trim, (0.20, 0.20, 4.74), loc=(sx, sy, 2.86))
    add_box(bm_trim, (9.08, 0.18, 0.20), loc=(0.0, -2.68, 5.18))
    add_box(bm_trim, (9.08, 0.18, 0.20), loc=(0.0, 3.48, 5.18))
    # Gutter downspout on front-left corner
    add_box(bm_trim, (0.10, 0.10, 4.75), loc=(-4.36, -2.66, 2.75))

    # Front porch deck, steps, molded columns, spindled railings & sloped awning
    add_box(bm_brick, (6.4, 1.8, 0.46), loc=(0.0, -3.45, 0.23))
    add_box(bm_trim, (6.56, 1.94, 0.10), loc=(0.0, -3.45, 0.50))
    add_box(bm_trim, (1.88, 0.48, 0.16), loc=(0.0, -4.55, 0.28))
    add_box(bm_trim, (1.88, 0.48, 0.14), loc=(0.0, -4.90, 0.10))
    for cx in (-2.95, -1.05, 1.05, 2.95):
        add_box(bm_trim, (0.17, 0.17, 2.45), loc=(cx, -4.22, 1.74))
        add_box(bm_trim, (0.25, 0.25, 0.14), loc=(cx, -4.22, 0.62))
        add_box(bm_trim, (0.25, 0.25, 0.12), loc=(cx, -4.22, 2.92))
    # Spindled porch railings instead of solid walls
    add_spindled_railing(bm_trim, -2.86, -1.14, -4.22, 0.54, height=0.76, spindles=6)
    add_spindled_railing(bm_trim, 1.14, 2.86, -4.22, 0.54, height=0.76, spindles=6)
    # Porch fascia header + sloped awning roof
    add_box(bm_trim, (6.52, 0.20, 0.22), loc=(0.0, -4.22, 2.98))
    add_box(bm_roof, (6.9, 2.18, 0.14), loc=(0.0, -3.48, 3.12), rot=(0.24, 0.0, 0.0))

    # Paneled front door + transom + warm porch sconce
    add_paneled_door(bm_trim, bm_door, 0.0, -2.62, 0.52)
    add_box(bm_lit, (0.78, 0.08, 0.32), loc=(0.0, -2.67, 2.98))
    add_box(bm_lit, (0.16, 0.14, 0.24), loc=(0.94, -2.68, 2.10))
    add_box(bm_shutter, (0.20, 0.16, 0.07), loc=(0.94, -2.68, 2.25))

    # Stepped brick chimney on right side + crown & twin clay flue pots
    add_box(bm_brick, (1.02, 1.24, 3.2), loc=(4.46, 0.75, 1.6))
    add_box(bm_brick, (0.88, 1.06, 4.1), loc=(4.44, 0.75, 5.2))
    add_box(bm_trim, (1.04, 1.22, 0.16), loc=(4.44, 0.75, 7.26))
    add_cylinder(bm_brick, 0.14, 0.12, 0.36, segments=10, loc=(4.44, 0.52, 7.50))
    add_cylinder(bm_brick, 0.14, 0.12, 0.36, segments=10, loc=(4.44, 0.98, 7.50))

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

    new_mesh_object(bpy, "ColonialSiding", bm_siding, mat_siding, smooth=False)
    new_mesh_object(bpy, "ColonialTrim", bm_trim, mat_trim, smooth=False)
    new_mesh_object(bpy, "ColonialRoof", bm_roof, mat_roof, smooth=False)
    new_mesh_object(bpy, "ColonialShutters", bm_shutter, mat_shutter, smooth=False)
    new_mesh_object(bpy, "ColonialBrick", bm_brick, mat_brick, smooth=False)
    new_mesh_object(bpy, "ColonialDoor", bm_door, mat_door, smooth=False)
    new_mesh_object(bpy, "ColonialLitWindows", bm_lit, mat_lit, smooth=False)
    new_mesh_object(bpy, "ColonialDarkWindows", bm_dark, mat_dark_glass, smooth=False)


def build_house_craftsman(bpy: Any) -> None:
    """1.5-story autumn craftsman house facing -Y, ~8.2m wide x 7.0m deep x 5.8m tall."""
    mat_siding = make_material(bpy, "CraftSiding", (0.48, 0.45, 0.37), roughness=0.80)
    mat_trim = make_material(bpy, "CraftTrim", (0.20, 0.16, 0.13), roughness=0.72)
    mat_roof = make_material(bpy, "CraftRoof", (0.18, 0.14, 0.12), roughness=0.86)
    mat_shutter = make_material(bpy, "CraftShutter", (0.14, 0.22, 0.17), roughness=0.76)
    mat_stone = make_material(bpy, "CraftStone", (0.31, 0.30, 0.28), roughness=0.90)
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

    # Stone foundation + cap ledge + main body + clapboard lines
    add_box(bm_stone, (8.24, 6.24, 0.52), loc=(0.0, 0.3, 0.26))
    add_box(bm_trim, (8.30, 6.30, 0.08), loc=(0.0, 0.3, 0.54))
    add_box(bm_siding, (8.0, 6.0, 3.05), loc=(0.0, 0.3, 2.02))
    add_clapboard_bands(bm_siding, 8.0, 6.0, 0.3, 1.0, 3.25, step=0.52)
    add_gable_prism(bm_siding, 8.0, 6.0, 2.15, 3.54, center_y=0.3)

    # Corner trim boards & exposed craftsman rafter tails
    for sx in (-3.98, 3.98):
        for sy in (-2.68, 3.28):
            add_box(bm_trim, (0.18, 0.18, 3.08), loc=(sx, sy, 2.04))

    # Steep roof covering main house + porch overhang + ridge beam
    slope_f = math.hypot(4.38, 2.58)
    ang_f = math.atan2(2.58, 4.38)
    add_box(bm_roof, (8.70, slope_f, 0.18), loc=(0.0, -1.75, 4.55), rot=(ang_f, 0.0, 0.0))
    slope_b = math.hypot(3.48, 2.32)
    ang_b = math.atan2(2.32, 3.48)
    add_box(bm_roof, (8.70, slope_b, 0.18), loc=(0.0, 1.98, 4.65), rot=(-ang_b, 0.0, 0.0))
    add_box(bm_roof, (8.76, 0.26, 0.20), loc=(0.0, 0.30, 5.76))

    # Pitched gable front dormer (authentic craftsman silhouette!)
    add_box(bm_siding, (2.45, 2.05, 1.25), loc=(0.0, -2.02, 4.32))
    add_gable_prism_y(bm_siding, 2.45, 2.05, 0.72, 4.94, center_x=0.0, center_y=-2.02)
    d_slope = math.hypot(1.42, 0.78)
    d_ang = math.atan2(0.78, 1.42)
    add_box(bm_roof, (d_slope, 2.36, 0.12), loc=(-0.66, -2.06, 5.30), rot=(0.0, -d_ang, 0.0))
    add_box(bm_roof, (d_slope, 2.36, 0.12), loc=(0.66, -2.06, 5.30), rot=(0.0, d_ang, 0.0))
    add_window(bm_trim, bm_lit, bm_shutter, (0.0, -3.04, 4.32), width=1.18, height=0.86, facing="-Y", shutters=False)

    # Deep front porch with stepped stone piers, tapered posts & spindled railing
    add_box(bm_stone, (7.86, 1.94, 0.48), loc=(0.0, -3.55, 0.24))
    add_box(bm_trim, (7.94, 2.02, 0.08), loc=(0.0, -3.55, 0.50))
    add_box(bm_stone, (1.85, 0.56, 0.24), loc=(-1.35, -4.74, 0.12))
    for px in (-3.55, -0.35, 3.55):
        add_box(bm_stone, (0.56, 0.56, 1.12), loc=(px, -4.22, 1.06))
        add_box(bm_trim, (0.64, 0.64, 0.10), loc=(px, -4.22, 1.64))
        add_box(bm_trim, (0.24, 0.24, 1.56), loc=(px, -4.22, 2.44))
    add_spindled_railing(bm_trim, -0.05, 3.25, -4.22, 0.54, height=0.76, spindles=9)
    add_box(bm_trim, (8.10, 0.22, 0.26), loc=(0.0, -4.22, 3.24))
    # Craftsman porch knee brackets
    for bx in (-3.20, -0.70, 0.0, 3.20):
        add_box(bm_trim, (0.14, 0.14, 0.42), loc=(bx, -4.22, 3.00), rot=(0.0, 0.65 if bx < 0 else -0.65, 0.0))

    # Paneled craftsman door (offset left) + porch light + wide bay-style living-room window (right)
    add_paneled_door(bm_trim, bm_door, -1.35, -2.70, 0.52)
    add_box(bm_lit, (0.16, 0.14, 0.24), loc=(-0.50, -2.76, 2.12))
    add_window(bm_trim, bm_lit, bm_shutter, (1.75, -2.70, 1.85), width=1.88, height=1.28, facing="-Y")
    # Side & rear windows
    add_window(bm_trim, bm_lit, bm_shutter, (-4.00, 0.4, 1.85), facing="-X")
    add_window(bm_trim, bm_dark, bm_shutter, (4.00, 0.4, 1.85), facing="+X")
    add_window(bm_trim, bm_lit, bm_shutter, (0.0, 3.30, 1.85), width=1.55, facing="+Y")

    # Stepped stone chimney + cap + clay flue pot
    add_box(bm_stone, (1.06, 1.06, 2.6), loc=(-4.16, -0.6, 1.3))
    add_box(bm_stone, (0.86, 0.86, 3.5), loc=(-4.12, -0.6, 4.3))
    add_box(bm_trim, (1.02, 1.02, 0.14), loc=(-4.12, -0.6, 6.08))
    add_cylinder(bm_door, 0.15, 0.13, 0.34, segments=10, loc=(-4.12, -0.6, 6.30))

    new_mesh_object(bpy, "CraftSiding", bm_siding, mat_siding, smooth=False)
    new_mesh_object(bpy, "CraftTrim", bm_trim, mat_trim, smooth=False)
    new_mesh_object(bpy, "CraftRoof", bm_roof, mat_roof, smooth=False)
    new_mesh_object(bpy, "CraftShutters", bm_shutter, mat_shutter, smooth=False)
    new_mesh_object(bpy, "CraftStone", bm_stone, mat_stone, smooth=False)
    new_mesh_object(bpy, "CraftDoor", bm_door, mat_door, smooth=False)
    new_mesh_object(bpy, "CraftLitWindows", bm_lit, mat_lit, smooth=False)
    new_mesh_object(bpy, "CraftDarkWindows", bm_dark, mat_dark, smooth=False)


def build_retro_sedan(bpy: Any) -> None:
    """Contoured late-1970s suburban woodgrain station wagon facing -Y (~4.4m x 1.85m x 1.48m).

    Preserves exact outer footprint & front hood height (z = 0.98 at y = -1.42) so
    the sedan-slam environmental kill cam stays 100% locked onto the hood!
    """
    mat_body = make_material(bpy, "WagonBody", (0.14, 0.24, 0.18), roughness=0.38, metallic=0.22)
    mat_wood = make_material(bpy, "WoodgrainPanel", (0.35, 0.20, 0.10), roughness=0.64)
    mat_chrome = make_material(bpy, "ChromeTrim", (0.80, 0.82, 0.86), roughness=0.18, metallic=0.92)
    mat_glass = make_material(bpy, "TintedGlass", (0.05, 0.08, 0.12), roughness=0.12, metallic=0.15)
    mat_tire = make_material(bpy, "RubberTire", (0.06, 0.06, 0.07), roughness=0.88)
    mat_head = make_material(
        bpy,
        "HeadlightLens",
        (0.94, 0.90, 0.74),
        roughness=0.22,
        emission=(0.88, 0.80, 0.58),
        emission_strength=0.45,
    )
    mat_tail = make_material(
        bpy,
        "TaillightLens",
        (0.78, 0.12, 0.10),
        roughness=0.26,
        emission=(0.78, 0.10, 0.08),
        emission_strength=0.55,
    )

    bm_body = bmesh.new()
    bm_wood = bmesh.new()
    bm_chrome = bmesh.new()
    bm_glass = bmesh.new()
    bm_tire = bmesh.new()
    bm_head = bmesh.new()
    bm_tail = bmesh.new()

    # Main lower body beltline & contoured fenders
    add_box(bm_body, (1.82, 4.30, 0.56), loc=(0.0, 0.0, 0.62), bevel=0.07, bevel_segments=2)
    # Lower rocker skirts between front and rear wheel wells
    add_box(bm_body, (1.78, 1.90, 0.20), loc=(0.0, 0.0, 0.34), bevel=0.03)
    # Sculpted front hood with subtle central power bulge (top surface flush at z ~ 0.98)
    add_box(bm_body, (1.76, 1.44, 0.16), loc=(0.0, -1.42, 0.91), rot=(0.03, 0.0, 0.0), bevel=0.05, bevel_segments=2)
    add_box(bm_body, (0.94, 1.32, 0.06), loc=(0.0, -1.40, 0.97), rot=(0.03, 0.0, 0.0), bevel=0.025)
    # Wheel arch brow flares
    for wx in (-0.91, 0.91):
        for wy in (-1.35, 1.32):
            add_box(bm_body, (0.08, 0.76, 0.10), loc=(wx, wy, 0.74), bevel=0.025)
            add_box(bm_body, (0.08, 0.14, 0.36), loc=(wx, wy - 0.38, 0.54), bevel=0.02)
            add_box(bm_body, (0.08, 0.14, 0.36), loc=(wx, wy + 0.38, 0.54), bevel=0.02)

    # Station wagon roof cap + distinct framed A, B, C, D window pillars!
    add_box(bm_body, (1.60, 2.52, 0.12), loc=(0.0, 0.60, 1.41), bevel=0.045, bevel_segments=2)
    # Recessed dark cabin glass core
    add_box(bm_glass, (1.50, 2.38, 0.44), loc=(0.0, 0.60, 1.15), bevel=0.02)
    # Sloped windshield & tailgate glass
    add_box(bm_glass, (1.46, 0.12, 0.48), loc=(0.0, -0.66, 1.15), rot=(-0.34, 0.0, 0.0))
    add_box(bm_glass, (1.44, 0.12, 0.46), loc=(0.0, 1.82, 1.15), rot=(0.18, 0.0, 0.0))
    # Framed body pillars (A windshield, B door divider, C rear door, D tailgate)
    for sx in (-0.77, 0.77):
        add_box(bm_body, (0.09, 0.11, 0.52), loc=(sx, -0.62, 1.15), rot=(-0.34, 0.0, 0.0), bevel=0.015)
        add_box(bm_body, (0.08, 0.10, 0.48), loc=(sx, 0.12, 1.16), bevel=0.012)
        add_box(bm_body, (0.08, 0.12, 0.48), loc=(sx, 0.96, 1.16), bevel=0.012)
        add_box(bm_body, (0.10, 0.16, 0.50), loc=(sx, 1.80, 1.15), rot=(0.18, 0.0, 0.0), bevel=0.015)

    # Classic 1978 woodgrain side panels + chrome trim molding frames
    for sx in (-0.915, 0.915):
        add_box(bm_wood, (0.036, 3.68, 0.34), loc=(sx, 0.04, 0.60), bevel=0.008)
        # Upper & lower chrome woodgrain trim borders
        add_box(bm_chrome, (0.048, 3.74, 0.035), loc=(sx, 0.04, 0.78))
        add_box(bm_chrome, (0.048, 3.74, 0.035), loc=(sx, 0.04, 0.42))
        # Chrome side mirrors & door handles
        side_sign = -1.0 if sx < 0 else 1.0
        add_box(bm_chrome, (0.14, 0.07, 0.09), loc=(sx + side_sign * 0.09, -0.58, 0.96), bevel=0.015)
        add_box(bm_chrome, (0.05, 0.14, 0.035), loc=(sx + side_sign * 0.02, -0.04, 0.84))
        add_box(bm_chrome, (0.05, 0.14, 0.035), loc=(sx + side_sign * 0.02, 0.76, 0.84))

    # Slatted chrome front grille + wraparound bumpers with bumper guards + roof luggage rack
    add_box(bm_chrome, (1.90, 0.20, 0.17), loc=(0.0, -2.20, 0.39), bevel=0.035)
    add_box(bm_chrome, (1.90, 0.20, 0.17), loc=(0.0, 2.20, 0.39), bevel=0.035)
    for gx in (-0.42, 0.42):
        add_box(bm_chrome, (0.09, 0.12, 0.25), loc=(gx, -2.28, 0.42), bevel=0.015)
        add_box(bm_chrome, (0.09, 0.12, 0.25), loc=(gx, 2.28, 0.42), bevel=0.015)
    # Recessed grille surround & horizontal chrome bars
    add_box(bm_glass, (1.06, 0.05, 0.24), loc=(0.0, -2.14, 0.65))
    for gz in (0.58, 0.65, 0.72):
        add_box(bm_chrome, (1.08, 0.07, 0.026), loc=(0.0, -2.16, gz))
    # License plates (front & rear)
    add_box(bm_chrome, (0.34, 0.04, 0.17), loc=(0.0, -2.24, 0.38))
    add_box(bm_chrome, (0.34, 0.04, 0.17), loc=(0.0, 2.18, 0.62))
    # Roof rack rails + crossbars + exhaust tailpipe
    for rx in (-0.60, 0.60):
        add_box(bm_chrome, (0.045, 1.82, 0.05), loc=(rx, 0.70, 1.50))
    for ry in (-0.12, 0.68, 1.48):
        add_box(bm_chrome, (1.22, 0.045, 0.035), loc=(0.0, ry, 1.50))
    add_cylinder(bm_chrome, 0.04, 0.04, 0.32, segments=10, loc=(0.56, 2.18, 0.26), rot=(math.pi / 2, 0.0, 0.0))

    # Twin square/round chrome-bezeled headlights + taillights
    for hx in (-0.72, 0.72):
        add_box(bm_chrome, (0.38, 0.06, 0.23), loc=(hx, -2.14, 0.66))
        add_box(bm_head, (0.30, 0.08, 0.16), loc=(hx, -2.16, 0.66))
        add_box(bm_chrome, (0.34, 0.06, 0.24), loc=(hx, 2.14, 0.66))
        add_box(bm_tail, (0.28, 0.08, 0.18), loc=(hx, 2.16, 0.66))

    # Four smooth rounded tires + deep chrome dish hubcaps
    for wx in (-0.86, 0.86):
        for wy in (-1.35, 1.32):
            add_cylinder(
                bm_tire, 0.33, 0.33, 0.23, segments=18, loc=(wx, wy, 0.33), rot=(0.0, math.pi / 2, 0.0)
            )
            hub_x = wx + (-0.118 if wx < 0 else 0.118)
            add_cylinder(
                bm_chrome,
                0.19,
                0.17,
                0.04,
                segments=14,
                loc=(hub_x, wy, 0.33),
                rot=(0.0, math.pi / 2, 0.0),
            )

    new_mesh_object(bpy, "WagonBody", bm_body, mat_body, smooth=False)
    new_mesh_object(bpy, "WagonWood", bm_wood, mat_wood, smooth=False)
    new_mesh_object(bpy, "WagonChrome", bm_chrome, mat_chrome, smooth=False)
    new_mesh_object(bpy, "WagonGlass", bm_glass, mat_glass, smooth=False)
    new_mesh_object(bpy, "WagonTires", bm_tire, mat_tire, smooth=True)
    new_mesh_object(bpy, "WagonHeadlights", bm_head, mat_head, smooth=False)
    new_mesh_object(bpy, "WagonTaillights", bm_tail, mat_tail, smooth=False)


def build_house_open(bpy: Any) -> None:
    """Enterable 1978 suburban house centered at (0,0), facing -Y.

    Exact Footprint Preserved:
      X in [-4.2, +4.2] (8.4m), Y in [-3.2, +3.2] (6.4m), wall thickness 0.32m,
      ceiling z = 3.18m. Symmetric 1.8m wide front & back walk-in doorways (X in [-0.9, +0.9])
      and open see-through front & side windows for peeking & stalking.
    """
    mat_siding = make_material(bpy, "OpenHouseSiding", (0.30, 0.36, 0.42), roughness=0.78)
    mat_plaster = make_material(bpy, "OpenHousePlaster", (0.71, 0.64, 0.51), roughness=0.82)
    mat_wood = make_material(bpy, "OpenHouseWood", (0.31, 0.19, 0.11), roughness=0.64)
    mat_trim = make_material(bpy, "OpenHouseTrim", (0.80, 0.78, 0.74), roughness=0.66)
    mat_roof = make_material(bpy, "OpenHouseRoof", (0.13, 0.14, 0.17), roughness=0.88)
    mat_brick = make_material(bpy, "OpenHouseBrick", (0.38, 0.18, 0.14), roughness=0.86)
    mat_fabric = make_material(bpy, "OpenHouseFabric", (0.45, 0.15, 0.14), roughness=0.84)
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

    # --- Hardwood floor with plank strip accents & braided living room rug ---
    add_box(bm_wood, (8.34, 6.34, 0.06), loc=(0.0, 0.0, 0.03))
    add_box(bm_fabric, (2.86, 2.06, 0.026), loc=(0.0, 0.05, 0.072))
    add_box(bm_trim, (3.10, 2.30, 0.018), loc=(0.0, 0.05, 0.068))
    add_box(bm_brick, (2.40, 1.62, 0.030), loc=(0.0, 0.05, 0.074))

    # --- Ceiling slab ---
    add_box(bm_plaster, (8.34, 6.34, 0.14), loc=(0.0, 0.0, wall_h + 0.07))

    # --- Front Wall (y = -3.04): wide open center doorway X in [-0.9, +0.9] + 2 open peeking windows ---
    fy = -3.04
    add_dual_wall_block((1.84, wall_t, wall_h - 2.44), (0.0, fy, 2.44 + (wall_h - 2.44) * 0.5), "Y", -1.0)
    for sign in (-1.0, 1.0):
        add_dual_wall_block((0.75, wall_t, wall_h), (sign * 1.275, fy, wall_h * 0.5), "Y", -1.0)
        add_dual_wall_block((0.95, wall_t, wall_h), (sign * 3.725, fy, wall_h * 0.5), "Y", -1.0)
        add_dual_wall_block((1.60, wall_t, 0.96), (sign * 2.45, fy, 0.48), "Y", -1.0)
        add_dual_wall_block((1.60, wall_t, wall_h - 2.26), (sign * 2.45, fy, 2.26 + (wall_h - 2.26) * 0.5), "Y", -1.0)
        # Window casing, projecting sill & cross muntins (open see-through!)
        wx = sign * 2.45
        add_box(bm_trim, (1.84, 0.44, 0.09), loc=(wx, fy, 0.94))
        add_box(bm_trim, (1.84, 0.42, 0.10), loc=(wx, fy, 2.28))
        add_box(bm_trim, (0.09, 0.40, 1.40), loc=(wx - 0.82, fy, 1.61))
        add_box(bm_trim, (0.09, 0.40, 1.40), loc=(wx + 0.82, fy, 1.61))
        add_box(bm_trim, (0.04, 0.06, 1.30), loc=(wx, fy, 1.61))
        add_box(bm_trim, (1.60, 0.06, 0.04), loc=(wx, fy, 1.61))
        # Interior baseboard & crown molding flanking front doorway
        add_box(bm_trim, (2.94, 0.06, 0.16), loc=(sign * 2.45, fy + 0.19, 0.14))
        add_box(bm_trim, (2.94, 0.08, 0.12), loc=(sign * 2.45, fy + 0.19, wall_h - 0.06))

    # Front door frame & paneled ajar wooden door swung inward to the left
    add_box(bm_trim, (0.12, 0.40, 2.48), loc=(-0.92, fy, 1.24))
    add_box(bm_trim, (0.12, 0.40, 2.48), loc=(0.92, fy, 1.24))
    add_box(bm_trim, (2.00, 0.42, 0.14), loc=(0.0, fy, 2.48))
    add_box(bm_wood, (0.08, 1.05, 2.34), loc=(-0.82, fy + 0.62, 1.20), rot=(0.0, 0.0, 0.22))
    add_box(bm_trim, (0.14, 0.08, 0.12), loc=(-0.74, fy + 0.96, 1.08), rot=(0.0, 0.0, 0.22))
    # Warm glowing porch sconce beside front door
    add_box(bm_lamp, (0.20, 0.18, 0.30), loc=(1.18, fy - 0.22, 2.05))
    add_box(bm_trim, (0.24, 0.12, 0.08), loc=(1.18, fy - 0.22, 2.23))

    # --- Back Wall (y = +3.04): wide open center doorway X in [-0.9, +0.9] ---
    by = 3.04
    add_dual_wall_block((1.84, wall_t, wall_h - 2.44), (0.0, by, 2.44 + (wall_h - 2.44) * 0.5), "Y", 1.0)
    add_dual_wall_block((3.30, wall_t, wall_h), (-2.55, by, wall_h * 0.5), "Y", 1.0)
    add_dual_wall_block((3.30, wall_t, wall_h), (2.55, by, wall_h * 0.5), "Y", 1.0)
    add_box(bm_trim, (0.12, 0.40, 2.48), loc=(-0.92, by, 1.24))
    add_box(bm_trim, (0.12, 0.40, 2.48), loc=(0.92, by, 1.24))
    add_box(bm_trim, (2.00, 0.42, 0.14), loc=(0.0, by, 2.48))
    add_box(bm_wood, (0.08, 1.02, 2.34), loc=(0.82, by - 0.60, 1.20), rot=(0.0, 0.0, -0.22))
    add_box(bm_trim, (0.14, 0.08, 0.12), loc=(0.74, by - 0.92, 1.08), rot=(0.0, 0.0, -0.22))
    # Interior baseboard & crown molding along back wall
    for sign in (-1.0, 1.0):
        add_box(bm_trim, (2.94, 0.06, 0.16), loc=(sign * 2.45, by - 0.19, 0.14))
        add_box(bm_trim, (2.94, 0.08, 0.12), loc=(sign * 2.45, by - 0.19, wall_h - 0.06))

    # --- Left & Right Side Walls (x = +-4.04) with centered open side windows (Y in [-0.85, +0.85]) ---
    for sign in (-1.0, 1.0):
        sx = sign * 4.04
        add_dual_wall_block((wall_t, 2.35, wall_h), (sx, -2.025, wall_h * 0.5), "X", sign)
        add_dual_wall_block((wall_t, 2.35, wall_h), (sx, 2.025, wall_h * 0.5), "X", sign)
        add_dual_wall_block((wall_t, 1.70, 0.96), (sx, 0.0, 0.48), "X", sign)
        add_dual_wall_block((wall_t, 1.70, wall_h - 2.26), (sx, 0.0, 2.26 + (wall_h - 2.26) * 0.5), "X", sign)
        add_box(bm_trim, (0.44, 1.88, 0.09), loc=(sx, 0.0, 0.94))
        add_box(bm_trim, (0.42, 1.88, 0.10), loc=(sx, 0.0, 2.28))
        add_box(bm_trim, (0.40, 0.09, 1.40), loc=(sx, -0.88, 1.61))
        add_box(bm_trim, (0.40, 0.09, 1.40), loc=(sx, 0.88, 1.61))
        add_box(bm_trim, (0.06, 0.04, 1.30), loc=(sx, 0.0, 1.61))
        add_box(bm_trim, (0.06, 1.70, 0.04), loc=(sx, 0.0, 1.61))
        # Interior baseboard & crown molding along side walls
        in_x = sx - sign * 0.19
        add_box(bm_trim, (0.06, 5.76, 0.16), loc=(in_x, 0.0, 0.14))
        add_box(bm_trim, (0.08, 5.76, 0.12), loc=(in_x, 0.0, wall_h - 0.06))

    # --- Framed 1970s interior wall art & hallway mirror (tucked cleanly against inner plaster walls) ---
    # Back-right wall framed autumn painting
    add_box(bm_wood, (1.18, 0.06, 0.86), loc=(2.45, by - 0.19, 1.88))
    add_box(bm_brick, (1.00, 0.07, 0.68), loc=(2.45, by - 0.20, 1.88))
    # Back-left kitchen wall upper spice shelf + framed print
    add_box(bm_wood, (1.72, 0.24, 0.07), loc=(-2.65, by - 0.28, 1.82))
    add_box(bm_trim, (0.18, 0.16, 0.26), loc=(-3.10, by - 0.28, 1.98))
    add_box(bm_brick, (0.20, 0.16, 0.22), loc=(-2.65, by - 0.28, 1.96))
    # Left wall framed portrait next to window
    add_box(bm_wood, (0.06, 0.84, 1.02), loc=(-3.85, -1.92, 1.88))
    add_box(bm_siding, (0.07, 0.68, 0.84), loc=(-3.84, -1.92, 1.88))

    # Exterior corner trim boards, clapboard accents & eaves
    for cx in (-4.18, 4.18):
        for cy in (-3.18, 3.18):
            add_box(bm_trim, (0.20, 0.20, wall_h + 0.08), loc=(cx, cy, wall_h * 0.5))
    add_box(bm_trim, (8.76, 0.18, 0.20), loc=(0.0, -3.26, wall_h + 0.05))
    add_box(bm_trim, (8.76, 0.18, 0.20), loc=(0.0, 3.26, wall_h + 0.05))

    # --- Pitched gable roof, ridge cap & brick chimney with flue pots ---
    add_gable_prism(bm_siding, 8.4, 6.4, 2.05, wall_h + 0.12, center_y=0.0)
    slope_len = math.hypot(3.58, 2.28)
    slope_ang = math.atan2(2.28, 3.58)
    add_box(bm_roof, (9.02, slope_len, 0.18), loc=(0.0, -1.72, wall_h + 1.15), rot=(slope_ang, 0.0, 0.0))
    add_box(bm_roof, (9.02, slope_len, 0.18), loc=(0.0, 1.72, wall_h + 1.15), rot=(-slope_ang, 0.0, 0.0))
    add_box(bm_roof, (9.08, 0.26, 0.20), loc=(0.0, 0.0, wall_h + 2.24))
    add_box(bm_brick, (0.94, 1.08, 5.85), loc=(4.45, 1.10, 2.92))
    add_box(bm_trim, (1.08, 1.22, 0.16), loc=(4.45, 1.10, 5.88))
    add_cylinder(bm_brick, 0.13, 0.11, 0.34, segments=10, loc=(4.45, 0.90, 6.10))
    add_cylinder(bm_brick, 0.13, 0.11, 0.34, segments=10, loc=(4.45, 1.30, 6.10))

    # --- Covered front porch (flush walk-in walkway, open center X in [-1.35, +1.35]) ---
    add_box(bm_wood, (7.6, 1.45, 0.06), loc=(0.0, -3.90, 0.03))
    for px in (-3.65, -1.45, 1.45, 3.65):
        add_box(bm_trim, (0.17, 0.17, 2.75), loc=(px, -4.48, 1.42))
        add_box(bm_trim, (0.24, 0.24, 0.12), loc=(px, -4.48, 0.12))
        add_box(bm_trim, (0.24, 0.24, 0.12), loc=(px, -4.48, 2.74))
    add_spindled_railing(bm_trim, -3.55, -1.55, -4.48, 0.06, height=0.76, spindles=7)
    add_spindled_railing(bm_trim, 1.55, 3.55, -4.48, 0.06, height=0.76, spindles=7)
    add_box(bm_trim, (7.52, 0.20, 0.20), loc=(0.0, -4.48, 2.82))
    add_box(bm_roof, (8.06, 1.98, 0.14), loc=(0.0, -3.95, 2.98), rot=(0.20, 0.0, 0.0))

    # --- Detailed 1970s interior furniture (exact same collider bounds as before!) ---
    # Kitchen counter along back-left wall with cabinet doors, drawers, sink & kettle
    add_box(bm_wood, (2.25, 0.68, 0.86), loc=(-2.65, 2.52, 0.47), bevel=0.015)
    add_box(bm_trim, (2.32, 0.74, 0.06), loc=(-2.65, 2.52, 0.93), bevel=0.01)
    # Recessed cabinet doors & drawer pulls facing -Y
    for cx in (-3.32, -2.65, -1.98):
        add_box(bm_wood, (0.56, 0.04, 0.56), loc=(cx, 2.17, 0.42))
        add_box(bm_wood, (0.56, 0.04, 0.16), loc=(cx, 2.17, 0.80))
        add_box(bm_trim, (0.12, 0.04, 0.03), loc=(cx, 2.14, 0.80))
        add_box(bm_trim, (0.04, 0.04, 0.12), loc=(cx + 0.18, 2.14, 0.56))
    # Stainless sink basin & gooseneck faucet + warm red kettle
    add_box(bm_siding, (0.64, 0.46, 0.04), loc=(-2.65, 2.52, 0.965))
    add_cylinder(bm_trim, 0.02, 0.02, 0.22, segments=8, loc=(-2.65, 2.74, 1.07))
    add_box(bm_trim, (0.04, 0.14, 0.04), loc=(-2.65, 2.68, 1.18))
    add_cylinder(bm_fabric, 0.12, 0.08, 0.18, segments=12, loc=(-1.98, 2.50, 1.05))

    # Cushioned 1970s living room sofa tucked cleanly against right wall (x=3.42, y=0.10)
    add_box(bm_wood, (0.76, 2.08, 0.14), loc=(3.42, 0.10, 0.13))
    # 3 distinct plush seat cushions & 3 backrest cushions
    for sy in (-0.56, 0.10, 0.76):
        add_box(bm_fabric, (0.76, 0.62, 0.24), loc=(3.38, sy, 0.32), bevel=0.05, bevel_segments=2)
        add_box(bm_fabric, (0.26, 0.62, 0.54), loc=(3.70, sy, 0.66), rot=(0.0, -0.10, 0.0), bevel=0.05, bevel_segments=2)
    # Rolled armrests
    add_box(bm_fabric, (0.82, 0.24, 0.44), loc=(3.42, -0.92, 0.42), bevel=0.055, bevel_segments=2)
    add_box(bm_fabric, (0.82, 0.24, 0.44), loc=(3.42, 1.12, 0.42), bevel=0.055, bevel_segments=2)

    # Warm glowing standing floor lamp in front-left corner
    add_cylinder(bm_wood, 0.21, 0.16, 0.08, segments=14, loc=(-3.42, -2.30, 0.08))
    add_cylinder(bm_wood, 0.032, 0.028, 1.54, segments=10, loc=(-3.42, -2.30, 0.85))
    add_cylinder(bm_lamp, 0.29, 0.18, 0.40, segments=16, loc=(-3.42, -2.30, 1.74))
    # Overhead brass ring & glowing ceiling dome fixture
    add_cylinder(bm_wood, 0.36, 0.36, 0.05, segments=16, loc=(0.0, 0.0, wall_h - 0.025))
    add_cylinder(bm_lamp, 0.31, 0.20, 0.16, segments=16, loc=(0.0, 0.0, wall_h - 0.10))

    new_mesh_object(bpy, "OpenHouseSiding", bm_siding, mat_siding, smooth=False)
    new_mesh_object(bpy, "OpenHousePlaster", bm_plaster, mat_plaster, smooth=False)
    new_mesh_object(bpy, "OpenHouseWood", bm_wood, mat_wood, smooth=False)
    new_mesh_object(bpy, "OpenHouseTrim", bm_trim, mat_trim, smooth=False)
    new_mesh_object(bpy, "OpenHouseRoof", bm_roof, mat_roof, smooth=False)
    new_mesh_object(bpy, "OpenHouseBrick", bm_brick, mat_brick, smooth=False)
    new_mesh_object(bpy, "OpenHouseFabric", bm_fabric, mat_fabric, smooth=True)
    new_mesh_object(bpy, "OpenHouseLamp", bm_lamp, mat_lamp, smooth=True)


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
