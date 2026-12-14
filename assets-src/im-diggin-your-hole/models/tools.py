"""Procedural Blender generators for I'm Diggin' Your Hole first-person digging tools.

Variants (via params["variant"]):
  - "rusty-shovel"    : Tier 1 curved backyard shovel with wooden shaft & D-grip
  - "steel-spade"     : Tier 2 contractor pointed trenching spade with fiberglass shaft
  - "pneumatic-drill" : Tier 3 yellow rotary hammer drill with named "SpinBit" spiral auger
  - "plasma-bore"     : Tier 4 sci-fi backyard plasma cutter with named "SpinCore" emitter

Coordinate convention (Blender Z-up):
  - Tool points forward along -Y (tip at negative Y, handle/grip at positive Y)
  - Top of tool is +Z, right is +X
  - Origin (0, 0, 0) sits near the player's grip anchor so pivot="preserve" drops cleanly
    into Babylon's first-person toolRoot.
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
    roughness: float = 0.55,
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


def add_box(
    bm: bmesh.types.BMesh,
    size: tuple[float, float, float],
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    scale_m = Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    bmesh.ops.transform(tmp, matrix=scale_m, verts=tmp.verts)
    if bevel > 0.0:
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=bevel,
            segments=1,
            affect="EDGES",
            clamp_overlap=True,
        )
    rot_m = Euler(rot, "XYZ").to_matrix().to_4x4()
    trans_m = Matrix.Translation(Vector(loc))
    bmesh.ops.transform(tmp, matrix=trans_m @ rot_m, verts=tmp.verts)
    mesh_tmp = bmesh.new()
    # Merge tmp into bm cleanly
    vert_map = {}
    for v in tmp.verts:
        vert_map[v.index] = bm.verts.new(v.co)
    for f in tmp.faces:
        try:
            bm.faces.new([vert_map[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()
    mesh_tmp.free()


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
    rot_m = Euler(rot, "XYZ").to_matrix().to_4x4()
    trans_m = Matrix.Translation(Vector(loc))
    bmesh.ops.transform(tmp, matrix=trans_m @ rot_m, verts=tmp.verts)
    vert_map = {v.index: bm.verts.new(v.co) for v in tmp.verts}
    for f in tmp.faces:
        try:
            bm.faces.new([vert_map[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


def add_d_grip(
    bm: bmesh.types.BMesh,
    y_start: float,
    width: float = 0.11,
    length: float = 0.11,
    thickness: float = 0.02,
    z_offset: float = 0.0,
) -> None:
    """Build a chunky D-handle extending from y_start toward +Y."""
    # Yoke arms
    for side in (-1.0, 1.0):
        add_box(
            bm,
            (thickness * 0.9, length * 0.85, thickness * 1.1),
            loc=(side * (width * 0.5 - thickness * 0.45), y_start + length * 0.45, z_offset),
            rot=(0.0, 0.0, -side * 0.14),
            bevel=0.004,
        )
    # Crossbar grip
    add_cylinder(
        bm,
        thickness * 0.65,
        thickness * 0.65,
        width + thickness * 0.4,
        segments=10,
        loc=(0.0, y_start + length * 0.92, z_offset),
        rot=(0.0, math.pi / 2.0, 0.0),
    )
    # Neck ferrule
    add_cylinder(
        bm,
        thickness * 1.1,
        thickness * 0.95,
        0.045,
        segments=10,
        loc=(0.0, y_start, z_offset),
        rot=(math.pi / 2.0, 0.0, 0.0),
    )


def build_curved_shovel_blade(
    width: float,
    length: float,
    thickness: float,
    pointed: bool,
    y_collar: float,
    z_collar: float,
    pitch_rad: float,
) -> bmesh.types.BMesh:
    """Build a dished/curved spade blade with rolled top foot-steps and beveled tip."""
    bm = bmesh.new()
    cols = 6  # across X
    rows = 7  # along -Y from collar to tip

    top_grid: list[list[Any]] = []
    bot_grid: list[list[Any]] = []

    rot_m = Euler((pitch_rad, 0.0, 0.0), "XYZ").to_matrix().to_4x4()
    trans_m = Matrix.Translation(Vector((0.0, y_collar, z_collar)))
    xform = trans_m @ rot_m

    for r in range(rows):
        v_t = r / (rows - 1)  # 0 at collar, 1 at tip
        # Width profile
        if pointed:
            if v_t < 0.48:
                w_scale = 0.96 + 0.08 * math.sin((v_t / 0.48) * math.pi * 0.5)
            else:
                t_tip = (v_t - 0.48) / 0.52
                w_scale = max(0.08, 1.04 * (1.0 - t_tip * t_tip))
        else:
            if v_t < 0.62:
                w_scale = 0.94 + 0.08 * math.sin((v_t / 0.62) * math.pi * 0.5)
            else:
                t_tip = (v_t - 0.62) / 0.38
                w_scale = max(0.28, 1.02 * math.cos(t_tip * math.pi * 0.46))

        half_w = width * 0.5 * w_scale
        y_local = -v_t * length
        # Subtle downward scoop curve along blade length
        z_curve = -0.022 * math.sin(v_t * math.pi)
        # Taper blade thickness slightly toward cutting edge
        local_t = thickness * (1.0 - 0.45 * v_t)

        row_top = []
        row_bot = []
        for c in range(cols):
            u_t = (c / (cols - 1)) * 2.0 - 1.0  # -1..+1
            x_local = u_t * half_w
            # Dish cross-section: edges curl slightly up (+Z) to hold dirt
            dish = (0.022 if not pointed else 0.017) * (u_t * u_t) * (1.0 - 0.55 * v_t)
            # Small central spine ridge near collar
            spine = 0.008 * math.exp(-u_t * u_t * 6.0) * max(0.0, 1.0 - v_t * 1.9)

            p_top = xform @ Vector((x_local, y_local, z_curve + dish + spine + local_t * 0.5))
            p_bot = xform @ Vector((x_local, y_local, z_curve + dish - local_t * 0.5))
            row_top.append(bm.verts.new(p_top))
            row_bot.append(bm.verts.new(p_bot))
        top_grid.append(row_top)
        bot_grid.append(row_bot)

    # Top and bottom faces
    for r in range(rows - 1):
        for c in range(cols - 1):
            bm.faces.new([top_grid[r][c], top_grid[r][c + 1], top_grid[r + 1][c + 1], top_grid[r + 1][c]])
            bm.faces.new([bot_grid[r][c], bot_grid[r + 1][c], bot_grid[r + 1][c + 1], bot_grid[r][c + 1]])

    # Perimeter side walls
    for c in range(cols - 1):
        # Back edge (r = 0)
        bm.faces.new([top_grid[0][c + 1], top_grid[0][c], bot_grid[0][c], bot_grid[0][c + 1]])
        # Front cutting edge (r = rows - 1)
        bm.faces.new(
            [
                top_grid[rows - 1][c],
                top_grid[rows - 1][c + 1],
                bot_grid[rows - 1][c + 1],
                bot_grid[rows - 1][c],
            ]
        )
    for r in range(rows - 1):
        # Left edge (c = 0)
        bm.faces.new([top_grid[r][0], top_grid[r + 1][0], bot_grid[r + 1][0], bot_grid[r][0]])
        # Right edge (c = cols - 1)
        bm.faces.new(
            [
                top_grid[r + 1][cols - 1],
                top_grid[r][cols - 1],
                bot_grid[r][cols - 1],
                bot_grid[r + 1][cols - 1],
            ]
        )

    # Rolled foot-step flanges at top corners of the blade
    for side in (-1.0, 1.0):
        foot_pos = xform @ Vector((side * width * 0.3, -0.008, 0.022))
        add_box(
            bm,
            (width * 0.34, 0.024, 0.016),
            loc=(foot_pos.x, foot_pos.y, foot_pos.z),
            rot=(pitch_rad, 0.0, 0.0),
            bevel=0.003,
        )

    return bm


def build_rusty_shovel(bpy: Any) -> None:
    wood_mat = make_material(bpy, "ShovelWood", (0.52, 0.32, 0.16), roughness=0.78)
    grip_mat = make_material(bpy, "ShovelGripWood", (0.38, 0.22, 0.11), roughness=0.82)
    rust_mat = make_material(bpy, "RustyIron", (0.48, 0.27, 0.18), roughness=0.72, metallic=0.28)
    edge_mat = make_material(bpy, "WornSteelEdge", (0.64, 0.58, 0.52), roughness=0.45, metallic=0.38)

    # Wooden shaft angled subtly downward toward the blade
    shaft_bm = bmesh.new()
    add_cylinder(
        shaft_bm,
        0.021,
        0.019,
        0.66,
        segments=10,
        loc=(0.0, 0.05, 0.0),
        rot=(math.pi / 2.0 + 0.12, 0.0, 0.0),
    )
    new_mesh_object(bpy, "Shaft", shaft_bm, wood_mat)

    # D-grip at back (+Y)
    grip_bm = bmesh.new()
    add_d_grip(grip_bm, y_start=0.35, width=0.11, length=0.1, thickness=0.021, z_offset=0.04)
    new_mesh_object(bpy, "Grip", grip_bm, grip_mat)

    # Metal socket collar + rivets
    socket_bm = bmesh.new()
    add_cylinder(
        socket_bm,
        0.028,
        0.023,
        0.13,
        segments=10,
        loc=(0.0, -0.27, -0.038),
        rot=(math.pi / 2.0 + 0.12, 0.0, 0.0),
    )
    # Rivet pins through collar
    for ry in (-0.23, -0.28):
        add_cylinder(
            socket_bm,
            0.005,
            0.005,
            0.056,
            segments=6,
            loc=(0.0, ry, -0.034 - (ry + 0.25) * 0.12),
            rot=(0.0, math.pi / 2.0, 0.0),
        )
    new_mesh_object(bpy, "Socket", socket_bm, edge_mat)

    # Curved rusty spade blade
    blade_bm = build_curved_shovel_blade(
        width=0.22,
        length=0.29,
        thickness=0.014,
        pointed=False,
        y_collar=-0.30,
        z_collar=-0.052,
        pitch_rad=-0.16,
    )
    new_mesh_object(bpy, "Blade", blade_bm, rust_mat)


def build_steel_spade(bpy: Any) -> None:
    shaft_mat = make_material(bpy, "FiberglassShaft", (0.16, 0.22, 0.30), roughness=0.52, metallic=0.1)
    grip_mat = make_material(bpy, "RubberGrip", (0.88, 0.38, 0.12), roughness=0.72)
    steel_mat = make_material(bpy, "ContractorSteel", (0.76, 0.82, 0.88), roughness=0.34, metallic=0.42)
    collar_mat = make_material(bpy, "DarkSteelCollar", (0.24, 0.28, 0.34), roughness=0.46, metallic=0.36)

    # Reinforced fiberglass/steel shaft with ergonomic grip bands
    shaft_bm = bmesh.new()
    add_cylinder(
        shaft_bm,
        0.022,
        0.021,
        0.68,
        segments=12,
        loc=(0.0, 0.05, 0.0),
        rot=(math.pi / 2.0 + 0.11, 0.0, 0.0),
    )
    new_mesh_object(bpy, "Shaft", shaft_bm, shaft_mat)

    # High-vis orange ergonomic D-grip & mid-shaft hand guard
    grip_bm = bmesh.new()
    add_d_grip(grip_bm, y_start=0.36, width=0.125, length=0.11, thickness=0.023, z_offset=0.038)
    add_cylinder(
        grip_bm,
        0.026,
        0.026,
        0.11,
        segments=12,
        loc=(0.0, 0.06, 0.002),
        rot=(math.pi / 2.0 + 0.11, 0.0, 0.0),
    )
    new_mesh_object(bpy, "Grip", grip_bm, grip_mat)

    # Heavy riveted socket + reinforcing rib
    collar_bm = bmesh.new()
    add_cylinder(
        collar_bm,
        0.031,
        0.025,
        0.15,
        segments=12,
        loc=(0.0, -0.28, -0.037),
        rot=(math.pi / 2.0 + 0.11, 0.0, 0.0),
    )
    add_box(
        collar_bm,
        (0.032, 0.11, 0.022),
        loc=(0.0, -0.35, -0.052),
        rot=(-0.14, 0.0, 0.0),
        bevel=0.004,
    )
    new_mesh_object(bpy, "Collar", collar_bm, collar_mat)

    # Pointed trenching steel blade
    blade_bm = build_curved_shovel_blade(
        width=0.25,
        length=0.33,
        thickness=0.016,
        pointed=True,
        y_collar=-0.31,
        z_collar=-0.052,
        pitch_rad=-0.15,
    )
    new_mesh_object(bpy, "Blade", blade_bm, steel_mat)


def build_spiral_auger(
    length: float = 0.34,
    base_radius: float = 0.052,
    tip_radius: float = 0.009,
    turns: float = 2.6,
) -> bmesh.types.BMesh:
    """Create a chunky low-poly spiral-fluted drill bit centered on the local Y axis (pointing -Y)."""
    bm = bmesh.new()
    # Central tapered core cone along -Y (0 to -length): +Z rotates to -Y so radius2 is the front tip
    add_cylinder(
        bm,
        base_radius * 0.68,
        tip_radius,
        length,
        segments=8,
        loc=(0.0, -length * 0.5, 0.0),
        rot=(math.pi / 2.0, 0.0, 0.0),
    )

    # Two helical flute blades spiraling from y=0 to y=-length*0.92
    steps = 22
    flute_len = length * 0.92
    for flute_idx in range(2):
        phase = flute_idx * math.pi
        rings: list[tuple[Any, Any, Any, Any]] = []
        for s in range(steps + 1):
            t = s / steps
            y = -t * flute_len
            angle = phase + t * turns * math.pi * 2.0
            r_in = (base_radius * 0.55) * (1.0 - t * 0.78)
            r_out = base_radius * (1.0 - t * 0.74)
            thick = 0.012 * (1.0 - t * 0.5)
            ca, sa = math.cos(angle), math.sin(angle)
            v0 = bm.verts.new((ca * r_in, y + thick, sa * r_in))
            v1 = bm.verts.new((ca * r_out, y + thick * 0.65, sa * r_out))
            v2 = bm.verts.new((ca * r_out, y - thick * 0.65, sa * r_out))
            v3 = bm.verts.new((ca * r_in, y - thick, sa * r_in))
            rings.append((v0, v1, v2, v3))

        for s in range(steps):
            a0, a1, a2, a3 = rings[s]
            b0, b1, b2, b3 = rings[s + 1]
            bm.faces.new([a0, a1, b1, b0])
            bm.faces.new([a1, a2, b2, b1])
            bm.faces.new([a2, a3, b3, b2])
            bm.faces.new([a3, a0, b0, b3])
        # Cap ends
        bm.faces.new([rings[0][3], rings[0][2], rings[0][1], rings[0][0]])
        bm.faces.new([rings[-1][0], rings[-1][1], rings[-1][2], rings[-1][3]])

    return bm


def build_pneumatic_drill(bpy: Any) -> None:
    yellow_mat = make_material(bpy, "DrillYellow", (0.95, 0.68, 0.10), roughness=0.42, metallic=0.08)
    dark_mat = make_material(bpy, "DrillCharcoal", (0.18, 0.21, 0.26), roughness=0.58, metallic=0.22)
    steel_mat = make_material(bpy, "AugerSteel", (0.76, 0.80, 0.85), roughness=0.32, metallic=0.44)
    accent_mat = make_material(bpy, "DrillRedAccent", (0.86, 0.20, 0.16), roughness=0.45)

    # Main yellow housing
    body_bm = bmesh.new()
    add_box(body_bm, (0.135, 0.27, 0.14), loc=(0.0, 0.04, 0.015), bevel=0.016)
    # Upper pneumatic piston bump
    add_cylinder(
        body_bm,
        0.048,
        0.048,
        0.22,
        segments=10,
        loc=(0.0, 0.03, 0.075),
        rot=(math.pi / 2.0, 0.0, 0.0),
    )
    # Rear battery pack under handle
    add_box(body_bm, (0.105, 0.13, 0.065), loc=(0.0, 0.16, -0.14), bevel=0.01)
    new_mesh_object(bpy, "DrillHousing", body_bm, yellow_mat)

    # Dark charcoal nose cone, cooling vents, pistol grip & side stabilize handle
    dark_bm = bmesh.new()
    # Gearbox nose (tapers narrower toward -Y front)
    add_cylinder(
        dark_bm,
        0.058,
        0.042,
        0.11,
        segments=10,
        loc=(0.0, -0.135, 0.015),
        rot=(math.pi / 2.0, 0.0, 0.0),
    )
    # Chuck ring (tapers narrower toward -Y front)
    add_cylinder(
        dark_bm,
        0.044,
        0.034,
        0.055,
        segments=10,
        loc=(0.0, -0.20, 0.015),
        rot=(math.pi / 2.0, 0.0, 0.0),
    )
    # Rear pistol grip
    add_box(dark_bm, (0.052, 0.075, 0.15), loc=(0.0, 0.155, -0.065), rot=(0.24, 0.0, 0.0), bevel=0.008)
    # Left side auxiliary handle
    add_cylinder(
        dark_bm,
        0.018,
        0.02,
        0.14,
        segments=8,
        loc=(-0.105, -0.08, -0.015),
        rot=(0.0, math.pi / 2.0 + 0.25, 0.0),
    )
    # Side vent louver blocks
    for side in (-1.0, 1.0):
        for vy in (-0.02, 0.02, 0.06):
            add_box(dark_bm, (0.016, 0.018, 0.068), loc=(side * 0.068, vy, 0.015))
    new_mesh_object(bpy, "DrillHardware", dark_bm, dark_mat)

    # Trigger + pressure gauge cap
    acc_bm = bmesh.new()
    add_box(acc_bm, (0.024, 0.036, 0.038), loc=(0.0, 0.105, -0.055), bevel=0.004)
    add_cylinder(
        acc_bm,
        0.024,
        0.024,
        0.02,
        segments=10,
        loc=(0.0, 0.145, 0.075),
        rot=(math.pi / 2.0, 0.0, 0.0),
    )
    new_mesh_object(bpy, "DrillAccents", acc_bm, accent_mat)

    # Named spinning spiral auger bit centered on (0, -0.22, 0.015)
    auger_bm = build_spiral_auger(length=0.33, base_radius=0.048, tip_radius=0.009, turns=2.5)
    spin_obj = new_mesh_object(bpy, "SpinBit", auger_bm, steel_mat)
    spin_obj.location = (0.0, -0.22, 0.015)


def build_plasma_bore(bpy: Any) -> None:
    chassis_mat = make_material(bpy, "PlasmaChassis", (0.16, 0.20, 0.27), roughness=0.40, metallic=0.34)
    armor_mat = make_material(bpy, "PlasmaWhiteTrim", (0.82, 0.86, 0.90), roughness=0.45, metallic=0.14)
    copper_mat = make_material(bpy, "PlasmaCopperCoil", (0.86, 0.48, 0.20), roughness=0.35, metallic=0.45)
    glow_mat = make_material(
        bpy,
        "PlasmaGlow",
        (0.18, 0.98, 0.68),
        roughness=0.20,
        emission=(0.15, 0.98, 0.66),
        emission_strength=2.2,
    )

    # Armored sci-fi bore chassis
    chassis_bm = bmesh.new()
    add_box(chassis_bm, (0.145, 0.30, 0.135), loc=(0.0, 0.05, 0.015), bevel=0.018)
    # Grip + under-rail
    add_box(chassis_bm, (0.052, 0.08, 0.15), loc=(0.0, 0.165, -0.07), rot=(0.25, 0.0, 0.0), bevel=0.008)
    add_box(chassis_bm, (0.075, 0.22, 0.045), loc=(0.0, -0.05, -0.068), bevel=0.006)
    # Three armored emitter prongs framing the spinning plasma core
    for idx in range(3):
        ang = idx * (2.0 * math.pi / 3.0) + math.pi / 2.0
        px = math.cos(ang) * 0.078
        pz = 0.02 + math.sin(ang) * 0.078
        add_box(
            chassis_bm,
            (0.026, 0.24, 0.028),
            loc=(px, -0.21, pz),
            rot=(0.0, -ang + math.pi / 2.0, 0.0),
            bevel=0.004,
        )
    new_mesh_object(bpy, "BoreChassis", chassis_bm, chassis_mat)

    # White industrial shroud plates & top sight rail
    armor_bm = bmesh.new()
    add_box(armor_bm, (0.16, 0.19, 0.072), loc=(0.0, 0.04, 0.062), bevel=0.012)
    for side in (-1.0, 1.0):
        add_box(armor_bm, (0.024, 0.17, 0.092), loc=(side * 0.078, 0.05, 0.012), bevel=0.006)
    new_mesh_object(bpy, "BoreArmor", armor_bm, armor_mat)

    # Copper induction coils + radiator fins
    coil_bm = bmesh.new()
    for cy in (-0.11, -0.17, -0.23):
        add_cylinder(
            coil_bm,
            0.062,
            0.062,
            0.022,
            segments=12,
            loc=(0.0, cy, 0.02),
            rot=(math.pi / 2.0, 0.0, 0.0),
        )
    # Side cooling canisters
    for side in (-1.0, 1.0):
        add_cylinder(
            coil_bm,
            0.022,
            0.022,
            0.14,
            segments=10,
            loc=(side * 0.088, -0.02, -0.02),
            rot=(math.pi / 2.0, 0.0, 0.0),
        )
    new_mesh_object(bpy, "BoreCoils", coil_bm, copper_mat)

    # Named spinning glowing plasma emitter core + energy rings centered at (0, -0.21, 0.02)
    core_bm = bmesh.new()
    # Tapered glowing plasma spear core (+Z rotates to -Y so radius2 is the sharp front tip)
    add_cylinder(
        core_bm,
        0.038,
        0.012,
        0.28,
        segments=8,
        loc=(0.0, -0.08, 0.0),
        rot=(math.pi / 2.0, 0.0, 0.0),
    )
    # 3 orbiting energy fins around the core so spinning is unmistakable
    for idx in range(3):
        ang = idx * (2.0 * math.pi / 3.0)
        fx = math.cos(ang) * 0.044
        fz = math.sin(ang) * 0.044
        add_box(
            core_bm,
            (0.012, 0.18, 0.024),
            loc=(fx, -0.07, fz),
            rot=(0.0, -ang, 0.0),
            bevel=0.002,
        )
    # Front plasma halo ring (faceted octagon ring)
    ring_segs = 8
    ring_r = 0.062
    for s in range(ring_segs):
        a = (s / ring_segs) * math.pi * 2.0
        rx = math.cos(a) * ring_r
        rz = math.sin(a) * ring_r
        add_box(
            core_bm,
            (0.016, 0.018, 0.052),
            loc=(rx, -0.21, rz),
            rot=(0.0, -a, 0.0),
            bevel=0.002,
        )
    spin_obj = new_mesh_object(bpy, "SpinCore", core_bm, glow_mat)
    spin_obj.location = (0.0, -0.19, 0.02)


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "rusty-shovel"))
    if variant == "rusty-shovel":
        build_rusty_shovel(bpy)
    elif variant == "steel-spade":
        build_steel_spade(bpy)
    elif variant == "pneumatic-drill":
        build_pneumatic_drill(bpy)
    elif variant == "plasma-bore":
        build_plasma_bore(bpy)
    else:
        raise ValueError(f"Unknown tool variant: {variant}")
