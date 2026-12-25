"""Procedural Blender generator for Toxic Commando's Maverick 4x4 Armored Vehicle.

Faces -Y in Blender (+Z forward in glTF), Z-up, seated flush at z=0 (pivot: bottom-center).
Matches Ref 01: olive-drab armored Humvee, spiked charcoal bullbar & winch drum,
roof barbed-wire ring, circular roof turret hatch + twin-barrel HMG, red rear jerrycan,
bright emissive headlights, and 4 chunky mud tires.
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
    roughness: float = 0.5,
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


def add_cylinder_between(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float,
    segments: int = 10,
    cap_ends: bool = True,
) -> None:
    v0 = Vector(p0)
    v1 = Vector(p1)
    delta = v1 - v0
    length = delta.length
    if length < 1e-6:
        return
    mid = (v0 + v1) * 0.5
    quat = Vector((0.0, 0.0, 1.0)).rotation_difference(delta.normalized())
    tmp = bmesh.new()
    bmesh.ops.create_cone(
        tmp,
        cap_ends=cap_ends,
        cap_tris=False,
        segments=segments,
        radius1=r0,
        radius2=r1,
        depth=length,
    )
    xform = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_prism(
    bm: bmesh.types.BMesh,
    pts_yz: list[tuple[float, float]],
    x_min: float,
    x_max: float,
) -> None:
    """Extrude a 2D polygon in (Y, Z) along X from x_min to x_max."""
    tmp = bmesh.new()
    left = [tmp.verts.new((x_min, y, z)) for y, z in pts_yz]
    right = [tmp.verts.new((x_max, y, z)) for y, z in pts_yz]
    n = len(pts_yz)
    tmp.faces.new(list(reversed(left)))
    tmp.faces.new(right)
    for i in range(n):
        j = (i + 1) % n
        tmp.faces.new((left[i], left[j], right[j], right[i]))
    merge_tmp(bm, tmp)


def add_mud_tire(
    bm_tire: bmesh.types.BMesh,
    bm_rim: bmesh.types.BMesh,
    x_center: float,
    y_center: float,
    radius: float,
    width: float,
) -> None:
    """Build chunky off-road tire centered at (x_center, y_center, radius), resting flush at z=0."""
    half_w = width * 0.5
    sign = 1.0 if x_center >= 0.0 else -1.0
    # Main tire carcass
    add_cylinder_between(
        bm_tire,
        (x_center - half_w, y_center, radius),
        (x_center + half_w, y_center, radius),
        radius,
        radius,
        segments=14,
    )
    # Chunky mud tread lugs (10 around circumference)
    lug_count = 10
    for i in range(lug_count):
        ang = (2.0 * math.pi * i) / lug_count
        ly = y_center + math.cos(ang) * (radius - 0.015)
        lz = radius + math.sin(ang) * (radius - 0.015)
        add_box(
            bm_tire,
            (width * 0.92, 0.095, 0.065),
            (x_center, ly, lz),
            (ang + math.pi * 0.5, 0.0, 0.0),
        )
    # Heavy recessed wheel hub & beadlock ring
    outer_x = x_center + sign * (half_w + 0.015)
    inner_x = x_center - sign * (half_w + 0.01)
    add_cylinder_between(
        bm_rim,
        (inner_x, y_center, radius),
        (outer_x, y_center, radius),
        radius * 0.54,
        radius * 0.54,
        segments=10,
    )
    add_cylinder_between(
        bm_rim,
        (x_center + sign * (half_w - 0.02), y_center, radius),
        (x_center + sign * (half_w + 0.045), y_center, radius),
        radius * 0.25,
        radius * 0.20,
        segments=8,
    )


def build_maverick_truck(bpy: Any) -> None:
    # 7 materials (strictly <= 8 budget)
    mat_olive = make_material(bpy, "MaverickOliveArmor", "#444D2D", roughness=0.58, metallic=0.14)
    mat_steel = make_material(bpy, "MaverickCharcoalSteel", "#22262B", roughness=0.38, metallic=0.76)
    mat_tire = make_material(bpy, "MaverickMudTire", "#17191C", roughness=0.82, metallic=0.05)
    mat_glass = make_material(bpy, "MaverickArmoredGlass", "#14222E", roughness=0.14, metallic=0.35)
    mat_wire = make_material(bpy, "MaverickBarbedWire", "#6B7885", roughness=0.34, metallic=0.84)
    mat_red = make_material(
        bpy,
        "MaverickRedFuelAndTail",
        "#C92424",
        roughness=0.36,
        metallic=0.15,
        emission_hex="#B81D1D",
        emission_strength=0.35,
    )
    mat_light = make_material(
        bpy,
        "MaverickHeadlightGlow",
        "#F8FAFC",
        roughness=0.15,
        metallic=0.0,
        emission_hex="#E6F4FF",
        emission_strength=3.6,
    )

    wheel_r = 0.52
    wheel_w = 0.42
    wheel_x = 1.06
    front_y = -1.52
    rear_y = 1.48

    # 1. Olive Armor Chassis, Sloped Hood, Cab, Slantback & Flared Wheel Arches
    bm_olive = bmesh.new()
    # Lower hull tub
    add_box(bm_olive, (1.88, 4.15, 0.44), (0.0, 0.0, 0.72))
    # Wide flat military hood (-Y front)
    add_prism(
        bm_olive,
        [
            (-2.12, 0.74),
            (-2.10, 1.18),
            (-0.78, 1.32),
            (-0.78, 0.74),
        ],
        -1.02,
        1.02,
    )
    # Main armored cab & slantback cargo shell
    add_prism(
        bm_olive,
        [
            (-0.82, 0.74),
            (-0.56, 1.98),
            (1.18, 1.98),
            (2.08, 1.34),
            (2.12, 0.74),
        ],
        -0.98,
        0.98,
    )
    # Armored wheel arch flares (4 corners)
    for sx in (-1.0, 1.0):
        for wy in (front_y, rear_y):
            add_box(bm_olive, (0.36, 1.12, 0.14), (sx * 1.05, wy, 1.14))
            add_box(
                bm_olive,
                (0.34, 0.36, 0.12),
                (sx * 1.05, wy - 0.62, 0.96),
                (0.75, 0.0, 0.0),
            )
            add_box(
                bm_olive,
                (0.34, 0.36, 0.12),
                (sx * 1.05, wy + 0.62, 0.96),
                (-0.75, 0.0, 0.0),
            )
        # Side armored door panels & rocker steps
        add_box(bm_olive, (0.14, 1.65, 0.56), (sx * 1.01, 0.02, 1.02))
        # Armored window pillar frames
        add_box(bm_olive, (0.12, 0.14, 0.66), (sx * 0.96, 0.16, 1.62))
    # Rear bumper deck wing
    add_box(bm_olive, (2.14, 0.28, 0.34), (0.0, 2.12, 0.88))
    # Circular roof turret cupola collar
    add_cylinder_between(bm_olive, (0.0, 0.25, 1.96), (0.0, 0.25, 2.18), 0.56, 0.52, segments=14)
    # Turret gun shield plate facing -Y
    add_box(bm_olive, (0.58, 0.08, 0.42), (0.0, -0.18, 2.34), (-0.18, 0.0, 0.0))
    new_mesh_object(bpy, "MaverickOliveBody", bm_olive, mat_olive)

    # 2. Charcoal Steel: Spiked Bullbar, Winch Drum, Grille, Underbody, Axles, Roof Rack, Twin HMG
    bm_steel = bmesh.new()
    # Heavy chassis frame rails & solid axles
    add_box(bm_steel, (1.10, 4.05, 0.22), (0.0, 0.0, 0.48))
    add_cylinder_between(
        bm_steel, (-1.05, front_y, wheel_r), (1.05, front_y, wheel_r), 0.08, 0.08, segments=8
    )
    add_cylinder_between(
        bm_steel, (-1.05, rear_y, wheel_r), (1.05, rear_y, wheel_r), 0.08, 0.08, segments=8
    )
    # Side rocker skid rails
    for sx in (-1.0, 1.0):
        add_box(bm_steel, (0.16, 1.72, 0.12), (sx * 1.06, -0.02, 0.56))
    # Armored hood intake louver grill
    add_box(bm_steel, (0.98, 0.72, 0.09), (0.0, -1.45, 1.28), (0.10, 0.0, 0.0))
    for i in range(4):
        add_box(bm_steel, (0.86, 0.06, 0.07), (0.0, -1.72 + i * 0.18, 1.32))
    # Front recessed radiator grille slats
    add_box(bm_steel, (1.16, 0.12, 0.40), (0.0, -2.14, 0.96))

    # AGGRESSIVE SPIKED FRONT BULLBAR & WINCH ASSEMBLY (-Y front)
    # Main heavy steel front bumper beam
    add_box(bm_steel, (2.28, 0.30, 0.34), (0.0, -2.28, 0.76))
    # Central steel winch drum & fairlead roller
    add_cylinder_between(bm_steel, (-0.28, -2.44, 0.78), (0.28, -2.44, 0.78), 0.12, 0.12, segments=10)
    add_box(bm_steel, (0.68, 0.24, 0.24), (0.0, -2.38, 0.78))
    # Angled V-plow brushguard uprights & horizontal guard bars
    for sx in (-1.0, 1.0):
        add_box(bm_steel, (0.10, 0.14, 0.74), (sx * 0.46, -2.38, 1.06), (0.24, 0.0, 0.0))
        add_box(bm_steel, (0.10, 0.14, 0.62), (sx * 1.04, -2.26, 1.00), (0.18, 0.0, 0.0))
        # Diagonal fender-wrap brush bars
        add_cylinder_between(
            bm_steel, (sx * 0.46, -2.44, 1.32), (sx * 1.06, -2.28, 1.26), 0.042, 0.042, segments=8
        )
        add_cylinder_between(
            bm_steel, (sx * 0.46, -2.40, 1.02), (sx * 1.06, -2.26, 0.98), 0.042, 0.042, segments=8
        )
    # Center horizontal bullbar crossbars
    add_cylinder_between(bm_steel, (-0.50, -2.46, 1.34), (0.50, -2.46, 1.34), 0.048, 0.048, segments=8)
    add_cylinder_between(bm_steel, (-0.50, -2.42, 1.06), (0.50, -2.42, 1.06), 0.042, 0.042, segments=8)
    # Forward ram spikes along the bullbar!
    for ix in (-0.82, -0.46, 0.0, 0.46, 0.82):
        add_cylinder_between(
            bm_steel, (ix, -2.40, 0.76), (ix, -2.72, 0.72), 0.068, 0.010, segments=6
        )

    # Rear slantback armor cage & jerrycan rack
    add_box(bm_steel, (1.42, 0.72, 0.10), (0.0, 1.66, 1.62), (-0.54, 0.0, 0.0))
    for sx in (-0.64, 0.0, 0.64):
        add_cylinder_between(
            bm_steel, (sx, 1.26, 1.92), (sx, 2.04, 1.38), 0.036, 0.036, segments=6
        )
    # Heavy rear bumper + tow hooks
    add_box(bm_steel, (2.22, 0.24, 0.28), (0.0, 2.24, 0.72))

    # ROOF TURRET HATCH RING & TWIN-BARREL HMG (pointing -Y)
    add_cylinder_between(bm_steel, (0.0, 0.25, 2.16), (0.0, 0.25, 2.26), 0.58, 0.58, segments=14)
    # Turret cradle & receiver
    add_box(bm_steel, (0.28, 0.62, 0.26), (0.0, 0.16, 2.38))
    # Side ammo box
    add_box(bm_steel, (0.24, 0.34, 0.24), (0.28, 0.18, 2.34))
    # Twin heavy machine gun barrels + perforated cooling jackets + flash hiders
    for bx in (-0.075, 0.075):
        add_cylinder_between(
            bm_steel, (bx, -0.10, 2.41), (bx, -1.16, 2.41), 0.036, 0.030, segments=8
        )
        add_cylinder_between(
            bm_steel, (bx, -0.14, 2.41), (bx, -0.64, 2.41), 0.052, 0.048, segments=8
        )
        add_cylinder_between(
            bm_steel, (bx, -1.12, 2.41), (bx, -1.24, 2.41), 0.046, 0.034, segments=8
        )
    # Roof lightbar housing
    add_box(bm_steel, (1.42, 0.16, 0.12), (0.0, -0.48, 2.04))

    # 3. Mud Tires (seated flush at z=0)
    bm_tire = bmesh.new()
    for sx in (-1.0, 1.0):
        add_mud_tire(bm_tire, bm_steel, sx * wheel_x, front_y, wheel_r, wheel_w)
        add_mud_tire(bm_tire, bm_steel, sx * wheel_x, rear_y, wheel_r, wheel_w)
    new_mesh_object(bpy, "MaverickSteelHardware", bm_steel, mat_steel)
    new_mesh_object(bpy, "MaverickMudTires", bm_tire, mat_tire)

    # 4. Dark Armored Tinted Windshield & Side Slit Windows
    bm_glass = bmesh.new()
    # Front split armored windshield panes
    for sx in (-0.42, 0.42):
        add_box(bm_glass, (0.74, 0.06, 0.48), (sx, -0.71, 1.62), (0.38, 0.0, 0.0))
    # Side armored window panes (front & rear doors)
    for sx in (-1.0, 1.0):
        add_box(bm_glass, (0.06, 0.62, 0.42), (sx * 0.99, -0.24, 1.60))
        add_box(bm_glass, (0.06, 0.62, 0.42), (sx * 0.99, 0.58, 1.60))
    new_mesh_object(bpy, "MaverickArmoredGlass", bm_glass, mat_glass)

    # 5. Roof Razor/Barbed-Wire Perimeter Coil Ring (Signature Ref 01 silhouette!)
    bm_wire = bmesh.new()
    # Perimeter steel posts & jagged razor coils along left, right, and rear roof edges
    wire_points = [
        (-0.92, -0.48),
        (-0.92, 0.05),
        (-0.92, 0.60),
        (-0.92, 1.14),
        (-0.35, 1.16),
        (0.35, 1.16),
        (0.92, 1.14),
        (0.92, 0.60),
        (0.92, 0.05),
        (0.92, -0.48),
    ]
    for i in range(len(wire_points) - 1):
        x0, y0 = wire_points[i]
        x1, y1 = wire_points[i + 1]
        # Top and mid razor-wire rail strands
        add_cylinder_between(bm_wire, (x0, y0, 2.16), (x1, y1, 2.16), 0.022, 0.022, segments=6)
        # Diagonal concertina cross-coils
        mx, my = (x0 + x1) * 0.5, (y0 + y1) * 0.5
        add_cylinder_between(bm_wire, (x0, y0, 2.02), (mx, my, 2.24), 0.018, 0.018, segments=5)
        add_cylinder_between(bm_wire, (mx, my, 2.24), (x1, y1, 2.02), 0.018, 0.018, segments=5)
        # Sharp barb spikes jutting outward
        add_cylinder_between(bm_wire, (mx, my, 2.18), (mx * 1.16, my, 2.30), 0.024, 0.005, segments=5)
    # Corner mounting posts
    for px, py in [(-0.92, -0.48), (-0.92, 1.14), (0.92, 1.14), (0.92, -0.48)]:
        add_cylinder_between(bm_wire, (px, py, 1.96), (px, py, 2.22), 0.028, 0.024, segments=6)
    new_mesh_object(bpy, "MaverickBarbedWire", bm_wire, mat_wire)

    # 6. Red Rear Jerrycan Fuel Tank & Rear Taillights
    bm_red = bmesh.new()
    # Chunky military jerrycan mounted on rear-left (+X, +Y) rack
    add_box(bm_red, (0.42, 0.24, 0.58), (0.58, 2.22, 1.16))
    add_box(bm_red, (0.34, 0.10, 0.10), (0.58, 2.22, 1.50))  # handle
    add_cylinder_between(bm_red, (0.72, 2.22, 1.44), (0.76, 2.22, 1.55), 0.045, 0.038, segments=6)
    # Second red hazard canister on opposite rear flank
    add_box(bm_red, (0.38, 0.22, 0.52), (-0.58, 2.20, 1.14))
    # Rear brake/taillight lenses
    for sx in (-0.86, 0.86):
        add_box(bm_red, (0.24, 0.08, 0.14), (sx, 2.26, 0.94))
    new_mesh_object(bpy, "MaverickRedFuelAndTail", bm_red, mat_red)

    # 7. Bright Emissive Headlights & Roof Floodlight Pods
    bm_light = bmesh.new()
    for sx in (-0.74, 0.74):
        add_cylinder_between(
            bm_light, (sx, -2.10, 0.98), (sx, -2.19, 0.98), 0.135, 0.135, segments=10
        )
    # 4 roof floodlight lenses on front roof bar
    for lx in (-0.50, -0.18, 0.18, 0.50):
        add_box(bm_light, (0.22, 0.08, 0.10), (lx, -0.56, 2.06))
    new_mesh_object(bpy, "MaverickHeadlights", bm_light, mat_light)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "maverick-truck")
    if variant == "maverick-truck":
        build_maverick_truck(bpy)
    else:
        raise ValueError(f"Unknown maverick_truck variant: {variant!r}")
