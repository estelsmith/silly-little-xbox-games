"""Procedural Blender generators for Paint the Bar Red bar props & landmarks.

Chunky, flat-shaded voxel/faceted roadhouse furniture and iconic biker bar landmarks
inspired by Paint the Town Red.

Variants (via params["variant"]):
  - "bar-stool"    : Crimson-vinyl padded octagonal seat, 4 splayed oak legs, brass foot ring
  - "wooden-chair" : Roadhouse dark-stained timber chair with 3-slat backrest & braced legs
  - "pool-table"   : 2.60m x 1.45m mahogany billiard table, emerald felt, 6 pockets, racked balls
  - "moose-head"   : Dark walnut shield plaque with blocky brown voxel moose head & wide antlers
  - "stage-amp"    : Stacked roadhouse guitar amplifier with glowing red LED & leaning crimson guitar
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
    roughness: float = 0.65,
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


def new_mesh_object(bpy: Any, name: str, bm: bmesh.types.BMesh, mat: Any) -> Any:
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
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)), verts=tmp.verts
    )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_beam(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    width: float,
    thickness: float | None = None,
) -> None:
    """Add a square/rectangular beam connecting p0 to p1 cleanly."""
    v0 = Vector(p0)
    v1 = Vector(p1)
    delta = v1 - v0
    length = delta.length
    if length < 1e-6:
        return
    t = thickness if thickness is not None else width
    mid = (v0 + v1) * 0.5
    quat = Vector((0.0, 0.0, 1.0)).rotation_difference(delta.normalized())
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    bmesh.ops.transform(tmp, matrix=Matrix.Diagonal((width, t, length, 1.0)), verts=tmp.verts)
    xform = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_lofted_rings(
    bm: bmesh.types.BMesh,
    rings: list[tuple[float, float, float, float, float]],
    *,
    segments: int = 8,
    cap_bottom: bool = True,
    cap_top: bool = True,
    angle_offset: float = 0.0,
) -> None:
    tmp = bmesh.new()
    vert_rings: list[list[Any]] = []
    for cx, cy, cz, rx, ry in rings:
        ring_verts: list[Any] = []
        for i in range(segments):
            ang = angle_offset + (2.0 * math.pi * i) / segments
            ring_verts.append(tmp.verts.new((cx + math.cos(ang) * rx, cy + math.sin(ang) * ry, cz)))
        vert_rings.append(ring_verts)

    for idx in range(len(vert_rings) - 1):
        ra = vert_rings[idx]
        rb = vert_rings[idx + 1]
        for i in range(segments):
            ni = (i + 1) % segments
            tmp.faces.new([ra[i], ra[ni], rb[ni], rb[i]])

    if cap_bottom and vert_rings:
        first = rings[0]
        c_bot = tmp.verts.new((first[0], first[1], first[2]))
        ra = vert_rings[0]
        for i in range(segments):
            ni = (i + 1) % segments
            tmp.faces.new([ra[ni], ra[i], c_bot])

    if cap_top and vert_rings:
        last = rings[-1]
        c_top = tmp.verts.new((last[0], last[1], last[2]))
        rn = vert_rings[-1]
        for i in range(segments):
            ni = (i + 1) % segments
            tmp.faces.new([rn[i], rn[ni], c_top])

    merge_tmp(bm, tmp)


def add_icosphere(
    bm: bmesh.types.BMesh,
    radius: float,
    loc: tuple[float, float, float],
    subdivisions: int = 1,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivisions, radius=radius)
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(loc)), verts=tmp.verts)
    merge_tmp(bm, tmp)


def build_bar_stool(bpy: Any) -> None:
    """Chunky biker bar stool (0.78m tall): crimson octagonal cushion, 4 oak legs, brass ring."""
    mat_vinyl = make_material(bpy, "StoolCrimsonVinyl", "#B81D24", roughness=0.38)
    mat_trim = make_material(bpy, "StoolDarkTrim", "#241816", roughness=0.62)
    mat_oak = make_material(bpy, "StoolDarkOak", "#4B2E1A", roughness=0.66)
    mat_brass = make_material(bpy, "StoolBrassRing", "#D6A744", roughness=0.26, metallic=0.88)

    # Thick octagonal crimson-vinyl padded cushion (z: 0.66 .. 0.78)
    bm_seat = bmesh.new()
    add_lofted_rings(
        bm_seat,
        [
            (0.0, 0.0, 0.665, 0.206, 0.206),
            (0.0, 0.0, 0.680, 0.214, 0.214),
            (0.0, 0.0, 0.760, 0.214, 0.214),
            (0.0, 0.0, 0.778, 0.194, 0.194),
            (0.0, 0.0, 0.780, 0.150, 0.150),
        ],
        segments=8,
        angle_offset=math.pi / 8.0,
    )
    new_mesh_object(bpy, "BarStoolCushion", bm_seat, mat_vinyl)

    # Dark vinyl piping ring & under-seat swivel mounting plate
    bm_trim = bmesh.new()
    add_lofted_rings(
        bm_trim,
        [
            (0.0, 0.0, 0.656, 0.217, 0.217),
            (0.0, 0.0, 0.674, 0.217, 0.217),
        ],
        segments=8,
        angle_offset=math.pi / 8.0,
    )
    add_box(bm_trim, (0.26, 0.26, 0.036), loc=(0.0, 0.0, 0.640))
    new_mesh_object(bpy, "BarStoolTrim", bm_trim, mat_trim)

    # Four sturdy splayed dark-oak legs + upper cross-braces resting flush at z=0
    bm_oak = bmesh.new()
    leg_angles = [math.pi * 0.25, math.pi * 0.75, math.pi * 1.25, math.pi * 1.75]
    r_top = 0.145
    r_bot = 0.228
    for ang in leg_angles:
        ca, sa = math.cos(ang), math.sin(ang)
        p_bot = (ca * r_bot, sa * r_bot, 0.014)
        p_top = (ca * r_top, sa * r_top, 0.642)
        add_beam(bm_oak, p_bot, p_top, 0.044, 0.044)
        # Flat grounded foot pad at z=0
        add_box(bm_oak, (0.052, 0.052, 0.028), loc=(ca * r_bot, sa * r_bot, 0.014))

    # Upper apron beams between legs
    for i in range(4):
        a0 = leg_angles[i]
        a1 = leg_angles[(i + 1) % 4]
        add_beam(
            bm_oak,
            (math.cos(a0) * 0.154, math.sin(a0) * 0.154, 0.560),
            (math.cos(a1) * 0.154, math.sin(a1) * 0.154, 0.560),
            0.030,
            0.042,
        )
    new_mesh_object(bpy, "BarStoolLegs", bm_oak, mat_oak)

    # Gleaming brass octagonal foot ring & inner spoke braces at z=0.235
    bm_brass = bmesh.new()
    ring_segs = 8
    r_ring = 0.204
    z_ring = 0.235
    for i in range(ring_segs):
        a0 = (2.0 * math.pi * i) / ring_segs
        a1 = (2.0 * math.pi * (i + 1)) / ring_segs
        add_beam(
            bm_brass,
            (math.cos(a0) * r_ring, math.sin(a0) * r_ring, z_ring),
            (math.cos(a1) * r_ring, math.sin(a1) * r_ring, z_ring),
            0.024,
            0.024,
        )
    # Four short brass mounting collars where legs meet ring
    for ang in leg_angles:
        r_leg_at_ring = r_bot + (r_top - r_bot) * (z_ring / 0.642)
        add_box(
            bm_brass,
            (0.054, 0.054, 0.032),
            loc=(math.cos(ang) * r_leg_at_ring, math.sin(ang) * r_leg_at_ring, z_ring),
            rot=(0.0, 0.0, ang),
        )
    new_mesh_object(bpy, "BarStoolBrassRing", bm_brass, mat_brass)


def build_wooden_chair(bpy: Any) -> None:
    """Classic roadhouse dark-stained timber chair (0.94m tall), facing -Y (glTF +Z)."""
    mat_frame = make_material(bpy, "ChairDarkTimber", "#4D2E1B", roughness=0.68)
    mat_plank = make_material(bpy, "ChairSeatWood", "#6B4126", roughness=0.62)
    mat_trim = make_material(bpy, "ChairEdgeWood", "#382012", roughness=0.72)
    mat_iron = make_material(bpy, "ChairIronBolts", "#26282C", roughness=0.45, metallic=0.80)

    # Chunky 4-plank seat (z: 0.435 .. 0.478)
    bm_seat = bmesh.new()
    for i in range(4):
        py = -0.165 + i * 0.110
        add_box(bm_seat, (0.460, 0.102, 0.042), loc=(0.0, py, 0.456))
    new_mesh_object(bpy, "ChairSeatPlanks", bm_seat, mat_plank)

    # Sturdy square legs, apron frame, lower H-stretchers, and tall rear backrest posts
    bm_frame = bmesh.new()
    # Front legs (z: 0.00 .. 0.44)
    for sx in (-0.195, 0.195):
        add_box(bm_frame, (0.048, 0.048, 0.440), loc=(sx, -0.185, 0.220))
        # Rear legs rising continuously up to backrest top (z: 0.00 .. 0.94)
        add_box(bm_frame, (0.048, 0.050, 0.940), loc=(sx, 0.195, 0.470))

    # Under-seat apron rails
    add_box(bm_frame, (0.390, 0.032, 0.062), loc=(0.0, -0.185, 0.408))
    add_box(bm_frame, (0.390, 0.032, 0.062), loc=(0.0, 0.195, 0.408))
    for sx in (-0.195, 0.195):
        add_box(bm_frame, (0.032, 0.380, 0.062), loc=(sx, 0.005, 0.408))

    # Lower side & center H-stretchers for roadhouse durability
    for sx in (-0.195, 0.195):
        add_box(bm_frame, (0.030, 0.380, 0.032), loc=(sx, 0.005, 0.165))
    add_box(bm_frame, (0.390, 0.032, 0.032), loc=(0.0, 0.005, 0.165))
    add_box(bm_frame, (0.390, 0.030, 0.030), loc=(0.0, 0.195, 0.240))

    # Top chunky crest rail (z: 0.865 .. 0.935)
    add_box(bm_frame, (0.456, 0.046, 0.072), loc=(0.0, 0.195, 0.900))
    new_mesh_object(bpy, "ChairTimberFrame", bm_frame, mat_frame)

    # Three distinct horizontal backrest slats in richer darker stain
    bm_slats = bmesh.new()
    for sz in (0.560, 0.675, 0.790):
        add_box(bm_slats, (0.365, 0.026, 0.066), loc=(0.0, 0.195, sz))
    new_mesh_object(bpy, "ChairBackSlats", bm_slats, mat_trim)

    # Dark iron corner bracket bolts on backrest & apron
    bm_iron = bmesh.new()
    for sx in (-0.195, 0.195):
        for sz in (0.560, 0.675, 0.790, 0.900):
            add_box(bm_iron, (0.018, 0.056, 0.018), loc=(sx, 0.195, sz))
        add_box(bm_iron, (0.056, 0.056, 0.024), loc=(sx, -0.185, 0.012))
        add_box(bm_iron, (0.056, 0.056, 0.024), loc=(sx, 0.195, 0.012))
    new_mesh_object(bpy, "ChairIronHardware", bm_iron, mat_iron)


def build_pool_table(bpy: Any) -> None:
    """2.60m x 1.45m x 0.86m mahogany roadhouse billiard table with emerald felt & racked balls."""
    mat_mahogany = make_material(bpy, "PoolMahoganyWood", "#542716", roughness=0.52)
    mat_felt = make_material(bpy, "PoolEmeraldFelt", "#1D7A3C", roughness=0.86)
    mat_pocket = make_material(bpy, "PoolPocketBlack", "#141518", roughness=0.72)
    mat_brass = make_material(bpy, "PoolBrassAccent", "#DDA93E", roughness=0.25, metallic=0.88)
    mat_white = make_material(bpy, "PoolBallWhite", "#F4F2E8", roughness=0.18)
    mat_red = make_material(bpy, "PoolBallRed", "#D42024", roughness=0.18)
    mat_blue = make_material(bpy, "PoolBallBlue", "#2264D4", roughness=0.18)

    table_len = 2.60
    table_wid = 1.45
    half_x = table_len * 0.5  # 1.30
    half_y = table_wid * 0.5  # 0.725
    felt_z = 0.795
    rail_top_z = 0.860

    # Mahogany pedestal legs, apron cabinet, and outer rails
    bm_wood = bmesh.new()
    # Four chunky stepped pedestal legs resting at z=0
    for sx in (-1.02, 1.02):
        for sy in (-0.49, 0.49):
            add_box(bm_wood, (0.20, 0.20, 0.06), loc=(sx, sy, 0.03))
            add_box(bm_wood, (0.15, 0.15, 0.48), loc=(sx, sy, 0.30))
            add_box(bm_wood, (0.21, 0.21, 0.08), loc=(sx, sy, 0.57))

    # Main under-table mahogany apron box (z: 0.56 .. 0.79)
    add_box(bm_wood, (2.40, 1.25, 0.23), loc=(0.0, 0.0, 0.675))

    # Outer mahogany rail frames (leaving crisp pocket gaps at corners and sides)
    # Long rails along +-Y split into left & right halves around center side pockets
    for sy_sign in (-1.0, 1.0):
        ry = sy_sign * (half_y - 0.065)
        add_box(bm_wood, (1.02, 0.130, 0.072), loc=(-0.61, ry, rail_top_z - 0.036))
        add_box(bm_wood, (1.02, 0.130, 0.072), loc=(0.61, ry, rail_top_z - 0.036))
    # Short end rails along +-X
    for sx_sign in (-1.0, 1.0):
        rx = sx_sign * (half_x - 0.065)
        add_box(bm_wood, (0.130, 1.15, 0.072), loc=(rx, 0.0, rail_top_z - 0.036))
    new_mesh_object(bpy, "PoolTableMahogany", bm_wood, mat_mahogany)

    # Bright emerald felt playing bed & raised inner cushion bumpers
    bm_felt = bmesh.new()
    add_box(bm_felt, (2.36, 1.21, 0.024), loc=(0.0, 0.0, felt_z - 0.012))
    # Cushion strips bordering the playing surface
    for sy_sign in (-1.0, 1.0):
        cy = sy_sign * (half_y - 0.145)
        add_box(bm_felt, (1.00, 0.048, 0.046), loc=(-0.61, cy, felt_z + 0.023))
        add_box(bm_felt, (1.00, 0.048, 0.046), loc=(0.61, cy, felt_z + 0.023))
    for sx_sign in (-1.0, 1.0):
        cx = sx_sign * (half_x - 0.145)
        add_box(bm_felt, (0.048, 1.13, 0.046), loc=(cx, 0.0, felt_z + 0.023))
    new_mesh_object(bpy, "PoolTableEmeraldFelt", bm_felt, mat_felt)

    # 6 dark recessed pocket cups + 8-ball in rack center!
    bm_pocket = bmesh.new()
    pocket_coords = [
        (-1.14, -0.565),
        (1.14, -0.565),
        (-1.14, 0.565),
        (1.14, 0.565),
        (0.0, -0.595),
        (0.0, 0.595),
    ]
    for px, py in pocket_coords:
        add_lofted_rings(
            bm_pocket,
            [
                (px, py, 0.720, 0.072, 0.072),
                (px, py, 0.802, 0.072, 0.072),
            ],
            segments=8,
        )
    # Dark leather pocket drop bags underneath
    for px, py in pocket_coords:
        add_box(bm_pocket, (0.14, 0.14, 0.12), loc=(px, py, 0.66))

    # Brass corner guards, side pocket plates, diamond sights, and gold racked balls
    bm_brass = bmesh.new()
    for sx_sign in (-1.0, 1.0):
        for sy_sign in (-1.0, 1.0):
            add_box(
                bm_brass,
                (0.16, 0.16, 0.080),
                loc=(sx_sign * (half_x - 0.07), sy_sign * (half_y - 0.07), rail_top_z - 0.040),
            )
    for sy_sign in (-1.0, 1.0):
        add_box(bm_brass, (0.20, 0.14, 0.078), loc=(0.0, sy_sign * (half_y - 0.065), rail_top_z - 0.039))
        # Rail diamond sights
        for dx in (-0.90, -0.61, -0.32, 0.32, 0.61, 0.90):
            add_box(
                bm_brass,
                (0.022, 0.022, 0.008),
                loc=(dx, sy_sign * (half_y - 0.065), rail_top_z + 0.002),
                rot=(0.0, 0.0, math.pi / 4.0),
            )

    # Racked billiard balls (10-ball crisp low-poly triangle + white cue ball at opposite end)
    ball_r = 0.032
    ball_z = felt_z + ball_r
    rack_x0 = 0.44
    dx_row = ball_r * 1.82
    dy_step = ball_r * 2.12

    bm_white = bmesh.new()
    bm_red = bmesh.new()
    bm_blue = bmesh.new()

    # Cue ball at break spot (-X end)
    add_icosphere(bm_white, ball_r, (-0.64, 0.02, ball_z), subdivisions=1)

    # 10 racked balls in 4 rows with vibrant color variety
    rack_palette = [
        (0, 0, "gold"),
        (1, -0.5, "red"),
        (1, 0.5, "blue"),
        (2, -1.0, "blue"),
        (2, 0.0, "black"),
        (2, 1.0, "red"),
        (3, -1.5, "red"),
        (3, -0.5, "gold"),
        (3, 0.5, "red"),
        (3, 1.5, "blue"),
    ]
    for row, col_off, color_key in rack_palette:
        bx = rack_x0 + row * dx_row
        by = col_off * dy_step
        if color_key == "black":
            add_icosphere(bm_pocket, ball_r, (bx, by, ball_z), subdivisions=1)
        elif color_key == "gold":
            add_icosphere(bm_brass, ball_r, (bx, by, ball_z), subdivisions=1)
        elif color_key == "red":
            add_icosphere(bm_red, ball_r, (bx, by, ball_z), subdivisions=1)
        else:
            add_icosphere(bm_blue, ball_r, (bx, by, ball_z), subdivisions=1)

    new_mesh_object(bpy, "PoolTablePocketsAndEightBall", bm_pocket, mat_pocket)
    new_mesh_object(bpy, "PoolTableBrassAndGoldBalls", bm_brass, mat_brass)
    new_mesh_object(bpy, "PoolTableCueBall", bm_white, mat_white)
    new_mesh_object(bpy, "PoolTableRedBalls", bm_red, mat_red)
    new_mesh_object(bpy, "PoolTableBlueBalls", bm_blue, mat_blue)


def build_moose_head(bpy: Any) -> None:
    """Wall-mounted voxel Moose Head trophy plaque (1.15m tall), facing -Y (glTF +Z)."""
    mat_walnut = make_material(bpy, "MoosePlaqueWalnut", "#3E2212", roughness=0.52)
    mat_fur = make_material(bpy, "MooseFurBrown", "#5A3820", roughness=0.82)
    mat_snout = make_material(bpy, "MooseSnoutTan", "#855A39", roughness=0.76)
    mat_antler = make_material(bpy, "MooseAntlerBone", "#DEC79E", roughness=0.58)
    mat_eye = make_material(bpy, "MooseEyeDark", "#141212", roughness=0.16)

    # Dark walnut heraldic shield plaque (flat back at y = +0.26, protruding forward to y = +0.18)
    bm_plaque = bmesh.new()
    # Wide stepped voxel shield silhouette framing the head proudly from front & side
    add_box(bm_plaque, (0.68, 0.06, 0.50), loc=(0.0, 0.23, 0.05))
    add_box(bm_plaque, (0.56, 0.06, 0.16), loc=(0.0, 0.23, -0.24))
    add_box(bm_plaque, (0.38, 0.06, 0.14), loc=(0.0, 0.23, -0.36))
    add_box(bm_plaque, (0.18, 0.06, 0.10), loc=(0.0, 0.23, -0.45))
    # Beveled inner trophy rim
    add_box(bm_plaque, (0.58, 0.04, 0.42), loc=(0.0, 0.19, 0.04))
    add_box(bm_plaque, (0.44, 0.04, 0.16), loc=(0.0, 0.19, -0.22))
    new_mesh_object(bpy, "MoosePlaqueShield", bm_plaque, mat_walnut)

    # Chunky blocky brown voxel moose neck, skull, brow, ears, and hanging dewlap bell
    bm_fur = bmesh.new()
    # Thick shoulder mount & neck jutting forward (-Y)
    add_box(bm_fur, (0.34, 0.34, 0.36), loc=(0.0, 0.04, -0.04))
    add_box(bm_fur, (0.30, 0.26, 0.32), loc=(0.0, -0.14, 0.06))
    # Cranium / upper head block
    add_box(bm_fur, (0.30, 0.30, 0.26), loc=(0.0, -0.24, 0.14))
    # Prominent brow ridges
    add_box(bm_fur, (0.33, 0.12, 0.07), loc=(0.0, -0.31, 0.21))
    # Hanging throat beard / dewlap bell (iconic moose silhouette!)
    add_box(bm_fur, (0.11, 0.12, 0.22), loc=(0.0, -0.16, -0.18))
    add_box(bm_fur, (0.08, 0.08, 0.10), loc=(0.0, -0.16, -0.30))
    # Upright flared blocky ears
    for sx in (-1.0, 1.0):
        add_box(
            bm_fur,
            (0.08, 0.09, 0.20),
            loc=(sx * 0.20, -0.17, 0.28),
            rot=(-0.18, sx * 0.42, 0.0),
        )
    new_mesh_object(bpy, "MooseHeadFur", bm_fur, mat_fur)

    # Lighter tan bulbous drooping moose muzzle, upper lip & inner ear patches
    bm_snout = bmesh.new()
    add_box(bm_snout, (0.24, 0.28, 0.20), loc=(0.0, -0.44, 0.05))
    # Iconic bulbous drooping moose nose tip
    add_box(bm_snout, (0.26, 0.16, 0.21), loc=(0.0, -0.58, 0.01))
    add_box(bm_snout, (0.20, 0.14, 0.09), loc=(0.0, -0.48, -0.07))  # lower jaw
    # Inner ear tan strips
    for sx in (-1.0, 1.0):
        add_box(
            bm_snout,
            (0.05, 0.04, 0.14),
            loc=(sx * 0.19, -0.20, 0.28),
            rot=(-0.18, sx * 0.42, 0.0),
        )
    new_mesh_object(bpy, "MooseSnout", bm_snout, mat_snout)

    # Glossy dark voxel eyes & recessed nostrils
    bm_eye = bmesh.new()
    for sx in (-1.0, 1.0):
        add_box(bm_eye, (0.045, 0.065, 0.065), loc=(sx * 0.155, -0.32, 0.145))
        # Nostrils on front of bulbous snout
        add_box(bm_eye, (0.045, 0.035, 0.048), loc=(sx * 0.075, -0.655, 0.035))
    new_mesh_object(bpy, "MooseEyesAndNostrils", bm_eye, mat_eye)

    # Wide dramatic sweeping palmated bone-tan antlers with blocky tines (symmetric left & right)
    bm_antler = bmesh.new()
    for sx in (-1.0, 1.0):
        # Pedicle & sweeping main beam going outward (+-X), slightly forward (-Y), and upward (+Z)
        add_beam(bm_antler, (sx * 0.12, -0.22, 0.24), (sx * 0.34, -0.20, 0.34), 0.072, 0.068)
        add_beam(bm_antler, (sx * 0.34, -0.20, 0.34), (sx * 0.56, -0.24, 0.46), 0.088, 0.062)
        # Broad blocky palm (shovel) slabs
        add_box(
            bm_antler,
            (0.28, 0.18, 0.075),
            loc=(sx * 0.54, -0.26, 0.46),
            rot=(-0.38, sx * -0.45, sx * 0.15),
        )
        add_box(
            bm_antler,
            (0.22, 0.16, 0.070),
            loc=(sx * 0.68, -0.22, 0.56),
            rot=(-0.32, sx * -0.58, sx * 0.12),
        )
        # Five bold upward/outward voxel tines per antler
        tine_specs = [
            ((sx * 0.36, -0.28, 0.35), (sx * 0.42, -0.44, 0.50), 0.046),
            ((sx * 0.48, -0.30, 0.43), (sx * 0.54, -0.44, 0.64), 0.048),
            ((sx * 0.60, -0.28, 0.50), (sx * 0.68, -0.34, 0.72), 0.048),
            ((sx * 0.70, -0.24, 0.57), (sx * 0.80, -0.26, 0.74), 0.046),
            ((sx * 0.74, -0.18, 0.58), (sx * 0.88, -0.12, 0.66), 0.044),
        ]
        for p0, p1, w in tine_specs:
            add_beam(bm_antler, p0, p1, w, w)
    new_mesh_object(bpy, "MooseAntlers", bm_antler, mat_antler)


def build_stage_amp(bpy: Any) -> None:
    """Stacked roadhouse guitar half-stack amp (1.35m tall) + leaning crimson voxel electric guitar."""
    mat_tolex = make_material(bpy, "AmpTolexBlack", "#1A1B1F", roughness=0.72)
    mat_grille = make_material(bpy, "AmpGrilleCharcoal", "#32353B", roughness=0.88)
    mat_chrome = make_material(bpy, "AmpChromeHardware", "#E2E8F0", roughness=0.22, metallic=0.58)
    mat_guitar = make_material(bpy, "GuitarCrimsonGloss", "#D41C26", roughness=0.26, metallic=0.10)
    mat_led = make_material(
        bpy,
        "AmpPowerRedLed",
        "#FF2424",
        roughness=0.15,
        emission_hex="#FF2020",
        emission_strength=3.2,
    )

    # Bottom 4x12 speaker cabinet (x: -0.44..+0.34, y: -0.18..+0.20, z: 0.00..0.824)
    # Offset slightly left (-0.05) so leaning guitar on right balances silhouette cleanly
    cx = -0.05
    bm_tolex = bmesh.new()
    # 4 rubber feet resting strictly at z=0
    for fx in (-0.34, 0.34):
        for fy in (-0.14, 0.14):
            add_box(bm_tolex, (0.06, 0.06, 0.024), loc=(cx + fx, fy, 0.012))
    # Main cabinet shell
    add_box(bm_tolex, (0.78, 0.38, 0.80), loc=(cx, 0.0, 0.424))
    # Top amplifier head unit sitting flush on cabinet (z: 0.824 .. 1.154)
    add_box(bm_tolex, (0.72, 0.32, 0.31), loc=(cx, 0.01, 0.980))
    # Top carrying strap handle
    add_box(bm_tolex, (0.24, 0.04, 0.036), loc=(cx, 0.01, 1.154))
    # Guitar resting flush on floor at z=0.00 and leaning cleanly back against front-right cab corner
    # Local bottom face (z=0.04, y=+0.028) after -0.19 rad X tilt sits at local_z=+0.034 -> g_base.z=-0.034 => world_z=0.000
    g_base = Vector((0.37, -0.29, -0.034))
    g_rot = Euler((-0.19, 0.0, -0.18), "XYZ").to_matrix().to_4x4()
    g_xform = Matrix.Translation(g_base) @ g_rot

    def add_guitar_box(bm: bmesh.types.BMesh, size: tuple[float, float, float], local_loc: tuple[float, float, float]) -> None:
        tmp = bmesh.new()
        bmesh.ops.create_cube(tmp, size=1.0)
        bmesh.ops.transform(tmp, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)), verts=tmp.verts)
        bmesh.ops.transform(tmp, matrix=g_xform @ Matrix.Translation(Vector(local_loc)), verts=tmp.verts)
        merge_tmp(bm, tmp)

    # Dark fretboard neck & headstock
    add_guitar_box(bm_tolex, (0.062, 0.032, 0.62), (0.0, 0.0, 0.72))
    add_guitar_box(bm_tolex, (0.095, 0.030, 0.21), (0.014, 0.0, 1.12))
    new_mesh_object(bpy, "StageAmpTolexAndNeck", bm_tolex, mat_tolex)

    # Charcoal speaker grille cloth + amp head control knobs
    bm_grille = bmesh.new()
    add_box(bm_grille, (0.68, 0.03, 0.70), loc=(cx, -0.185, 0.424))
    # Subtle 4-speaker relief rings on grille cloth
    for sx in (-0.16, 0.16):
        for sz in (0.26, 0.59):
            add_box(bm_grille, (0.24, 0.018, 0.24), loc=(cx + sx, -0.198, sz))
    # Six chunky rotary amp knobs on head faceplate
    for i in range(6):
        kx = cx - 0.24 + i * 0.072
        add_box(bm_grille, (0.034, 0.032, 0.034), loc=(kx, -0.168, 0.955))
    new_mesh_object(bpy, "StageAmpGrilleAndKnobs", bm_grille, mat_grille)

    # Chrome corner guards, gold/chrome amp faceplate, speaker piping, guitar pickguard/pickups/frets
    bm_chrome = bmesh.new()
    # 8 cabinet corner guards
    for sx in (-0.37, 0.37):
        for sy in (-0.17, 0.17):
            for sz in (0.045, 0.80):
                add_box(bm_chrome, (0.07, 0.07, 0.07), loc=(cx + sx, sy, sz))
    # Amp head control faceplate
    add_box(bm_chrome, (0.64, 0.022, 0.14), loc=(cx, -0.152, 0.955))
    # Bold horizontal roadhouse logo nameplate on cabinet grille
    add_box(bm_chrome, (0.24, 0.024, 0.065), loc=(cx, -0.202, 0.70))
    # Cabinet front frame trim strips
    add_box(bm_chrome, (0.72, 0.018, 0.020), loc=(cx, -0.196, 0.785))
    add_box(bm_chrome, (0.72, 0.018, 0.020), loc=(cx, -0.196, 0.065))

    # Guitar metallic pickguard, twin humbucker pickups, bridge, and tuning pegs
    add_guitar_box(bm_chrome, (0.14, 0.014, 0.22), (0.03, -0.034, 0.28))
    add_guitar_box(bm_chrome, (0.11, 0.022, 0.042), (0.0, -0.038, 0.32))
    add_guitar_box(bm_chrome, (0.11, 0.022, 0.042), (0.0, -0.038, 0.21))
    add_guitar_box(bm_chrome, (0.12, 0.024, 0.036), (0.0, -0.038, 0.13))
    # Tuning pegs along headstock
    for i in range(3):
        tz = 1.05 + i * 0.055
        add_guitar_box(bm_chrome, (0.032, 0.016, 0.022), (-0.046, 0.0, tz))
        add_guitar_box(bm_chrome, (0.032, 0.016, 0.022), (0.072, 0.0, tz))
    new_mesh_object(bpy, "StageAmpChromeAndHardware", bm_chrome, mat_chrome)

    # Chunky blocky double-cutaway crimson electric guitar body
    bm_guitar = bmesh.new()
    # Lower main body slab
    add_guitar_box(bm_guitar, (0.33, 0.056, 0.24), (0.0, 0.0, 0.16))
    # Mid waist
    add_guitar_box(bm_guitar, (0.25, 0.056, 0.14), (0.0, 0.0, 0.32))
    # Left & right rock-and-roll cutaway horns
    add_guitar_box(bm_guitar, (0.09, 0.056, 0.14), (-0.115, 0.0, 0.41))
    add_guitar_box(bm_guitar, (0.085, 0.056, 0.11), (0.112, 0.0, 0.39))
    new_mesh_object(bpy, "StageAmpCrimsonGuitar", bm_guitar, mat_guitar)

    # Glowing red amp power LED indicator + rocker switch
    bm_led = bmesh.new()
    add_box(bm_led, (0.032, 0.032, 0.032), loc=(cx + 0.24, -0.168, 0.955))
    new_mesh_object(bpy, "StageAmpPowerLed", bm_led, mat_led)


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "bar-stool"))
    builders = {
        "bar-stool": build_bar_stool,
        "wooden-chair": build_wooden_chair,
        "pool-table": build_pool_table,
        "moose-head": build_moose_head,
        "stage-amp": build_stage_amp,
    }
    builder = builders.get(variant)
    if builder is None:
        raise RuntimeError(f"Unknown bar prop variant: {variant}")
    builder(bpy)
