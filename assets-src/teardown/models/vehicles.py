"""Procedural Blender generators for Teardown drivable & extraction vehicles.

All vehicles face -Y in Blender (+Z forward in Babylon.js) with tires seated flush on z = 0
and pivot normalized to "bottom-center".

Variants (via params["variant"]):
  - "dump-truck" : 6-wheel Scandinavian safety-yellow heavy demolition dump truck (5.8m)
  - "sports-car" : Crimson-red Villa Gordon rally/sports coupe with white stripes & GT wing (4.3m)
  - "escape-van" : Slate-navy & emissive-cyan getaway extraction panel van with roof beacon (5.0m)
"""

from __future__ import annotations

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
    roughness: float = 0.50,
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
    segments: int = 12,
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
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=r0,
        radius2=r1,
        depth=length,
    )
    xform = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_trapezoid_prism_x(
    bm: bmesh.types.BMesh,
    half_w: float,
    profile_yz: list[tuple[float, float]],
) -> None:
    """Extrude a convex 2D (y, z) polygon symmetrically across [-half_w, +half_w]."""
    tmp = bmesh.new()
    n = len(profile_yz)
    left_v = [tmp.verts.new((-half_w, y, z)) for y, z in profile_yz]
    right_v = [tmp.verts.new((half_w, y, z)) for y, z in profile_yz]
    tmp.faces.new(left_v)
    tmp.faces.new(list(reversed(right_v)))
    for i in range(n):
        ni = (i + 1) % n
        tmp.faces.new([left_v[ni], left_v[i], right_v[i], right_v[ni]])
    merge_tmp(bm, tmp)


def add_wheel(
    bm_tire: bmesh.types.BMesh,
    bm_rim: bmesh.types.BMesh,
    x_center: float,
    y_center: float,
    radius: float,
    width: float,
    *,
    segments: int = 12,
) -> None:
    """Build a chunky flat-shaded tire + recessed alloy/steel hubcap seated flush at z = 0."""
    hw = width * 0.5
    z = radius
    # Outer tire cylinder
    add_cylinder_between(
        bm_tire, (x_center - hw, y_center, z), (x_center + hw, y_center, z), radius, radius, segments=segments
    )
    # Recessed rim hub protruding slightly outside tire faces
    rim_r = radius * 0.56
    rim_hw = hw + 0.022
    add_cylinder_between(
        bm_rim, (x_center - rim_hw, y_center, z), (x_center + rim_hw, y_center, z), rim_r, rim_r, segments=8
    )
    # Center lug cap
    cap_hw = hw + 0.036
    add_cylinder_between(
        bm_tire,
        (x_center - cap_hw, y_center, z),
        (x_center + cap_hw, y_center, z),
        radius * 0.22,
        radius * 0.22,
        segments=6,
    )


def build_dump_truck(bpy: Any) -> None:
    """6-wheel Scandinavian safety-yellow heavy industrial dump truck (~5.8m long, facing -Y)."""
    mat_yellow = make_material(bpy, "TruckYellow", "#e6a817", roughness=0.45, metallic=0.14)
    mat_chassis = make_material(bpy, "ChassisCharcoal", "#242932", roughness=0.68, metallic=0.42)
    mat_tire = make_material(bpy, "TireRubber", "#15181d", roughness=0.90)
    mat_glass = make_material(bpy, "CabGlass", "#223847", roughness=0.16, metallic=0.28)
    mat_chrome = make_material(bpy, "ChromeMetal", "#b8c5d2", roughness=0.28, metallic=0.86)
    mat_head = make_material(
        bpy, "HeadlightGlow", "#fff4c2", roughness=0.2, emission_hex="#ffe89e", emission_strength=1.2
    )
    mat_red = make_material(
        bpy, "TailBeaconRed", "#e63946", roughness=0.28, emission_hex="#e63946", emission_strength=0.9
    )

    # Length: y from -2.90 (front bumper) to +2.90 (rear tailgate) = 5.80m.
    # Width: ~2.45m, Height: ~2.75m.
    wheel_r = 0.52
    wheel_w = 0.36
    axle_ys = (-1.78, 0.85, 2.02)

    # --- Safety-Yellow Cab & Heavy Ribbed Dump Bed ---
    bm_yellow = bmesh.new()
    # Front engine hood (stepped blocky nose)
    add_box(bm_yellow, (1.88, 1.08, 0.86), (0.0, -2.14, 1.24))
    # Front wheel fenders/arches
    for sx in (-1.05, 1.05):
        add_box(bm_yellow, (0.38, 1.28, 0.22), (sx, -1.78, 1.20))
        add_box(bm_yellow, (0.36, 0.18, 0.42), (sx, -2.36, 0.96))
        add_box(bm_yellow, (0.36, 0.18, 0.42), (sx, -1.20, 0.96))
    # Tall blocky cab house behind hood
    add_box(bm_yellow, (2.10, 1.38, 1.56), (0.0, -1.04, 1.76))
    # Cab roof visor over windshield
    add_box(bm_yellow, (2.16, 0.28, 0.10), (0.0, -1.78, 2.50), (0.14, 0.0, 0.0))

    # Heavy Dump Bed (floor, front bulkhead, cab protector canopy, ribbed side walls, rear tailgate)
    bed_z0 = 1.08
    bed_h = 1.18
    bed_y_front = -0.18
    bed_y_rear = 2.78
    bed_len = bed_y_rear - bed_y_front
    bed_yc = (bed_y_front + bed_y_rear) * 0.5
    # Bed floor
    add_box(bm_yellow, (2.36, bed_len, 0.18), (0.0, bed_yc, bed_z0 + 0.09))
    # Left & right thick side walls
    for sx in (-1.12, 1.12):
        add_box(bm_yellow, (0.14, bed_len, bed_h), (sx, bed_yc, bed_z0 + bed_h * 0.5 + 0.12))
        # Top lip rail
        add_box(bm_yellow, (0.20, bed_len + 0.04, 0.10), (sx, bed_yc, bed_z0 + bed_h + 0.14))
        # 5 vertical structural stiffening ribs along each side wall (signature Teardown dump truck!)
        for i in range(5):
            ry = bed_y_front + 0.26 + i * 0.61
            add_box(bm_yellow, (0.10, 0.14, bed_h - 0.06), (sx * 1.08, ry, bed_z0 + bed_h * 0.5 + 0.12))
    # Front bulkhead & overhanging protective cab canopy
    add_box(bm_yellow, (2.36, 0.16, bed_h + 0.34), (0.0, bed_y_front + 0.08, bed_z0 + (bed_h + 0.34) * 0.5 + 0.12))
    add_box(bm_yellow, (2.28, 0.96, 0.12), (0.0, bed_y_front - 0.38, 2.72))
    # Rear hinged tailgate
    add_box(bm_yellow, (2.24, 0.14, bed_h - 0.04), (0.0, bed_y_rear - 0.06, bed_z0 + bed_h * 0.5 + 0.10))
    # Wheel hub centers in yellow accents? Let's keep yellow hubs for rugged construction look!
    new_mesh_object(bpy, "DumpTruckBody", bm_yellow, mat_yellow)

    # --- Heavy Dark-Steel Chassis Frame, Ram Bumper, Grille & Fuel Tanks ---
    bm_chassis = bmesh.new()
    # Twin longitudinal frame I-beams
    for sx in (-0.54, 0.54):
        add_box(bm_chassis, (0.18, 5.45, 0.26), (sx, 0.02, 0.78))
    # Heavy front steel demolition ram bumper with vertical bull-bar guards
    add_box(bm_chassis, (2.38, 0.34, 0.44), (0.0, -2.73, 0.76))
    for sx in (-0.64, 0.64):
        add_box(bm_chassis, (0.12, 0.16, 0.72), (sx, -2.84, 1.06))
    add_box(bm_chassis, (1.42, 0.10, 0.10), (0.0, -2.84, 1.32))
    # Front slatted radiator grille recess
    add_box(bm_chassis, (1.36, 0.10, 0.66), (0.0, -2.68, 1.24))
    # Side step ladders & cylindrical fuel tanks between front and rear axles
    for sx in (-0.98, 0.98):
        add_cylinder_between(bm_chassis, (sx, -0.82, 0.72), (sx, 0.08, 0.72), 0.22, 0.22, segments=10)
        # Side mirror brackets
        add_box(bm_chassis, (0.12, 0.08, 0.34), (sx * 1.20, -1.52, 2.02))
        add_box(bm_chassis, (0.28, 0.06, 0.06), (sx * 1.12, -1.52, 2.16))
        add_box(bm_chassis, (0.28, 0.06, 0.06), (sx * 1.12, -1.52, 1.88))
    # Rear bumper & mud flaps
    add_box(bm_chassis, (2.26, 0.22, 0.26), (0.0, 2.82, 0.74))
    # Axles connecting left & right wheels
    for ay in axle_ys:
        add_cylinder_between(bm_chassis, (-1.02, ay, wheel_r), (1.02, ay, wheel_r), 0.11, 0.11, segments=8)
    # Dark cargo bed gravel floor inset for rich depth inside bed
    add_box(bm_chassis, (2.08, bed_len - 0.34, 0.14), (0.0, bed_yc, bed_z0 + 0.20))
    new_mesh_object(bpy, "DumpTruckChassis", bm_chassis, mat_chassis)

    # --- Dark Tinted Windshield & Side Cab Windows ---
    bm_glass = bmesh.new()
    # Front windshield
    add_box(bm_glass, (1.84, 0.08, 0.62), (0.0, -1.72, 2.08))
    # Side door windows
    for sx in (-1.05, 1.05):
        add_box(bm_glass, (0.08, 0.88, 0.56), (sx, -1.06, 2.06))
    # Rear cab window
    add_box(bm_glass, (1.56, 0.08, 0.46), (0.0, -0.34, 2.06))
    new_mesh_object(bpy, "DumpTruckGlass", bm_glass, mat_glass)

    # --- Twin Chrome Exhaust Stacks, Grille Slats & Wheel Rims ---
    bm_chrome = bmesh.new()
    for sx in (-1.08, 1.08):
        add_cylinder_between(bm_chrome, (sx, -0.32, 0.96), (sx, -0.32, 2.74), 0.068, 0.068, segments=8)
        # Angled exhaust tips
        add_cylinder_between(bm_chrome, (sx, -0.32, 2.70), (sx, -0.22, 2.84), 0.064, 0.060, segments=8)
    # Radiator grille chrome bars
    for gz in (1.04, 1.18, 1.32, 1.46):
        add_box(bm_chrome, (1.26, 0.06, 0.045), (0.0, -2.72, gz))

    # --- 6 Chunky Off-Road Tires Seated Flush on z = 0 ---
    bm_tire = bmesh.new()
    for ay in axle_ys:
        for sx in (-1.06, 1.06):
            add_wheel(bm_tire, bm_chrome, sx, ay, wheel_r, wheel_w, segments=12)
    new_mesh_object(bpy, "DumpTruckTires", bm_tire, mat_tire)
    new_mesh_object(bpy, "DumpTruckChrome", bm_chrome, mat_chrome)

    # --- Warm Headlights & Roof Work Lights ---
    bm_head = bmesh.new()
    for sx in (-0.82, 0.82):
        add_box(bm_head, (0.28, 0.08, 0.18), (sx, -2.69, 1.04))
    # Amber/white roof marker lights
    for sx in (-0.55, 0.0, 0.55):
        add_box(bm_head, (0.14, 0.12, 0.08), (sx, -1.48, 2.58))
    new_mesh_object(bpy, "DumpTruckHeadlights", bm_head, mat_head)

    # --- Red Taillights & Warning Beacon ---
    bm_red = bmesh.new()
    for sx in (-0.90, 0.90):
        add_box(bm_red, (0.30, 0.08, 0.16), (sx, 2.91, 0.80))
    # Beacon dome on cab roof
    add_cylinder_between(bm_red, (0.0, -1.04, 2.54), (0.0, -1.04, 2.72), 0.11, 0.09, segments=8)
    new_mesh_object(bpy, "DumpTruckTaillights", bm_red, mat_red)


def build_sports_car(bpy: Any) -> None:
    """Villa Gordon crimson-red rally sports coupe (~4.3m long, facing -Y)."""
    mat_red = make_material(bpy, "SportsRed", "#d62828", roughness=0.30, metallic=0.22)
    mat_white = make_material(bpy, "StripeWhite", "#f1f5f9", roughness=0.36)
    mat_dark = make_material(bpy, "DarkTrimRubber", "#171b22", roughness=0.86)
    mat_glass = make_material(bpy, "WindshieldTint", "#1c3140", roughness=0.14, metallic=0.32)
    mat_rim = make_material(bpy, "AlloyRim", "#cbd5e1", roughness=0.26, metallic=0.88)
    mat_head = make_material(
        bpy, "HeadlightGlow", "#fff4c2", roughness=0.18, emission_hex="#ffe89e", emission_strength=1.2
    )
    mat_tail = make_material(
        bpy, "TaillightRed", "#ff2a3c", roughness=0.22, emission_hex="#ff2a3c", emission_strength=1.1
    )

    # Length: y from -2.15 (front splitter) to +2.15 (rear diffuser/wing) = 4.30m.
    # Width: ~1.96m, Height: ~1.30m.
    wheel_r = 0.34
    wheel_w = 0.28
    axle_ys = (-1.28, 1.24)

    # --- Sculpted Low-Poly Crimson Sports Coupe Body ---
    bm_red = bmesh.new()
    # Sleek wedged lower fuselage profile (y, z)
    add_trapezoid_prism_x(
        bm_red,
        0.92,
        [
            (-2.08, 0.28),
            (-2.06, 0.56),
            (-1.58, 0.74),
            (-0.85, 0.84),
            (1.68, 0.88),
            (2.06, 0.82),
            (2.08, 0.34),
        ],
    )
    # Flared muscular wheel-arch fenders
    for sx in (-0.95, 0.95):
        for ay in axle_ys:
            add_box(bm_red, (0.14, 0.84, 0.36), (sx, ay, 0.58))
    # Cabin roof & pillars
    add_trapezoid_prism_x(
        bm_red,
        0.74,
        [
            (-0.78, 0.82),
            (-0.30, 1.24),
            (0.62, 1.24),
            (1.22, 0.86),
        ],
    )
    # Side mirrors
    for sx in (-0.94, 0.94):
        add_box(bm_red, (0.18, 0.14, 0.10), (sx, -0.52, 0.92))
    new_mesh_object(bpy, "SportsCarBody", bm_red, mat_red)

    # --- Iconic White Twin Racing Stripes & Lower Rocker Panels ---
    bm_white = bmesh.new()
    # Twin hood, nose, roof & trunk racing stripes seated flush on body slopes
    for sx in (-0.16, 0.16):
        # Front nose slope (-2.06, 0.56) -> (-1.58, 0.74), angle +0.359 rad
        add_box(bm_white, (0.16, 0.48, 0.03), (sx, -1.82, 0.655), (0.359, 0.0, 0.0))
        # Main upper hood (-1.58, 0.74) -> (-0.85, 0.84), angle +0.136 rad
        add_box(bm_white, (0.16, 0.76, 0.03), (sx, -1.21, 0.795), (0.136, 0.0, 0.0))
        # Roof stripe (-0.30..0.62, z=1.24)
        add_box(bm_white, (0.16, 0.90, 0.03), (sx, 0.16, 1.245))
        # Rear deck stripe (1.22..1.94, z=0.87)
        add_box(bm_white, (0.16, 0.68, 0.03), (sx, 1.58, 0.875), (-0.05, 0.0, 0.0))
    # White lower rocker skirt trim between wheels (matches 06-teardown-ref.jpg!)
    for sx in (-0.93, 0.93):
        add_box(bm_white, (0.06, 1.72, 0.18), (sx, -0.02, 0.36))
    new_mesh_object(bpy, "SportsCarStripes", bm_white, mat_white)

    # --- Swept Dark Tinted Windshield, Side & Rear Glass ---
    bm_glass = bmesh.new()
    # Front windshield flush along (-0.78, 0.82) -> (-0.30, 1.24), angle +0.719 rad
    add_box(bm_glass, (1.36, 0.58, 0.04), (0.0, -0.555, 1.042), (0.719, 0.0, 0.0))
    # Rear fastback glass flush along (0.62, 1.24) -> (1.22, 0.86), angle -0.565 rad
    add_box(bm_glass, (1.32, 0.64, 0.04), (0.0, 0.935, 1.062), (-0.565, 0.0, 0.0))
    # Side greenhouse windows
    for sx in (-0.75, 0.75):
        add_box(bm_glass, (0.04, 1.18, 0.30), (sx, 0.14, 1.03))
    new_mesh_object(bpy, "SportsCarGlass", bm_glass, mat_glass)

    # --- Black Aero Splitter, Grille, Rear GT Wing, Diffuser & 4 Wide Tires ---
    bm_dark = bmesh.new()
    bm_rim = bmesh.new()
    # Front aero chin splitter & intake grille
    add_box(bm_dark, (1.92, 0.24, 0.08), (0.0, -2.04, 0.24))
    add_box(bm_dark, (1.24, 0.10, 0.20), (0.0, -2.08, 0.40))
    # Rear diffuser & undertray
    add_box(bm_dark, (1.84, 0.30, 0.18), (0.0, 1.98, 0.28))
    add_box(bm_dark, (1.64, 3.60, 0.10), (0.0, 0.0, 0.26))
    # High-mounted black GT rear wing spoiler
    add_box(bm_dark, (1.88, 0.30, 0.06), (0.0, 1.92, 1.18), (0.12, 0.0, 0.0))
    for sx in (-0.54, 0.54):
        add_box(bm_dark, (0.07, 0.22, 0.34), (sx, 1.88, 1.00))
    for sx in (-0.94, 0.94):
        # Wing endplates
        add_box(bm_dark, (0.04, 0.36, 0.22), (sx, 1.92, 1.18))
    # Dual silver exhaust tips
    for sx in (-0.42, 0.42):
        add_cylinder_between(bm_rim, (sx, 1.96, 0.30), (sx, 2.15, 0.30), 0.065, 0.065, segments=8)

    # 4 Wide Sport Tires seated flush on z = 0
    for ay in axle_ys:
        for sx in (-0.88, 0.88):
            add_wheel(bm_dark, bm_rim, sx, ay, wheel_r, wheel_w, segments=12)
    new_mesh_object(bpy, "SportsCarTrimAndTires", bm_dark, mat_dark)
    new_mesh_object(bpy, "SportsCarAlloyRims", bm_rim, mat_rim)

    # --- Sleek Angular Headlights ---
    bm_head = bmesh.new()
    for sx in (-0.64, 0.64):
        add_box(bm_head, (0.38, 0.12, 0.12), (sx, -2.02, 0.58), (-0.18, 0.0, 0.0))
    new_mesh_object(bpy, "SportsCarHeadlights", bm_head, mat_head)

    # --- Glowing Full-Width Rear Taillight Strip ---
    bm_tail = bmesh.new()
    add_box(bm_tail, (1.72, 0.08, 0.14), (0.0, 2.08, 0.66))
    new_mesh_object(bpy, "SportsCarTaillights", bm_tail, mat_tail)


def build_escape_van(bpy: Any) -> None:
    """Heist extraction utility panel van (~5.0m long, facing -Y) with glowing cyan stripe & roof beacon."""
    mat_slate = make_material(bpy, "VanSlate", "#2c3e50", roughness=0.44, metallic=0.20)
    mat_cyan = make_material(
        bpy, "EscapeCyan", "#2ec4b6", roughness=0.30, emission_hex="#2ec4b6", emission_strength=0.95
    )
    mat_dark = make_material(bpy, "DarkTrimRubber", "#181c23", roughness=0.86)
    mat_glass = make_material(bpy, "VanGlass", "#1b2e3d", roughness=0.16, metallic=0.28)
    mat_steel = make_material(bpy, "SteelRack", "#9fb0c4", roughness=0.32, metallic=0.84)
    mat_head = make_material(
        bpy, "HeadlightGlow", "#fff4c2", roughness=0.2, emission_hex="#ffe89e", emission_strength=1.2
    )
    mat_tail = make_material(
        bpy, "TaillightRed", "#e63946", roughness=0.26, emission_hex="#e63946", emission_strength=1.0
    )

    # Length: y from -2.50 (front bumper) to +2.50 (rear bumper) = 5.00m.
    # Width: ~2.08m, Height: ~2.25m.
    wheel_r = 0.40
    wheel_w = 0.30
    axle_ys = (-1.42, 1.46)

    # --- Slate-Navy European Panel Van Body ---
    bm_slate = bmesh.new()
    # Main blocky van fuselage with sloped nose
    add_trapezoid_prism_x(
        bm_slate,
        0.98,
        [
            (-2.40, 0.36),
            (-2.38, 1.06),
            (-1.92, 1.24),
            (-1.42, 2.04),
            (2.38, 2.04),
            (2.42, 0.36),
        ],
    )
    # Recessed side body crease & fender arches
    for sx in (-1.00, 1.00):
        for ay in axle_ys:
            add_box(bm_slate, (0.10, 0.94, 0.24), (sx, ay, 0.84))
    new_mesh_object(bpy, "EscapeVanBody", bm_slate, mat_slate)

    # --- High-Contrast Emissive Cyan Extraction Stripe & Roof Beacon Bar ---
    bm_cyan = bmesh.new()
    # Bold cyan stripe wrapping both sides and rear doors
    for sx in (-1.00, 1.00):
        add_box(bm_cyan, (0.04, 4.42, 0.24), (sx, 0.14, 1.08))
    add_box(bm_cyan, (1.88, 0.04, 0.24), (0.0, 2.43, 1.08))
    # Front cyan hood accent chevron flush along (-2.38, 1.06) -> (-1.92, 1.24), angle +0.373 rad
    add_box(bm_cyan, (1.42, 0.24, 0.04), (0.0, -2.155, 1.162), (0.373, 0.0, 0.0))
    # Glowing cyan extraction lightbar mounted on front of roof so player sees van across the yard!
    add_box(bm_cyan, (1.28, 0.26, 0.16), (0.0, -1.04, 2.16))
    new_mesh_object(bpy, "EscapeVanCyanBeacon", bm_cyan, mat_cyan)

    # --- Windshield, Cab Door Windows & Rear Cargo Door Windows ---
    bm_glass = bmesh.new()
    # Sloped front windshield flush along (-1.92, 1.24) -> (-1.42, 2.04), angle +1.012 rad
    add_box(bm_glass, (1.76, 0.78, 0.05), (0.0, -1.688, 1.652), (1.012, 0.0, 0.0))
    # Left & right cab door windows
    for sx in (-0.99, 0.99):
        add_box(bm_glass, (0.04, 0.96, 0.56), (sx, -1.16, 1.62))
    # Twin rear cargo door windows
    for sx in (-0.44, 0.44):
        add_box(bm_glass, (0.68, 0.05, 0.52), (sx, 2.42, 1.62))
    new_mesh_object(bpy, "EscapeVanGlass", bm_glass, mat_glass)

    # --- Steel Utility Roof Rack, Ladder & Alloy Wheel Rims ---
    bm_steel = bmesh.new()
    # Roof rack rails
    for sx in (-0.82, 0.82):
        add_box(bm_steel, (0.06, 2.86, 0.06), (sx, 0.78, 2.18))
        for ry in (-0.48, 0.78, 2.04):
            add_box(bm_steel, (0.06, 0.06, 0.16), (sx, ry, 2.10))
    # Roof rack crossbars
    for ry in (-0.52, 0.12, 0.78, 1.44, 2.08):
        add_box(bm_steel, (1.68, 0.06, 0.05), (0.0, ry, 2.18))
    # Rear door handles & center seam trim
    add_box(bm_steel, (0.04, 0.05, 1.56), (0.0, 2.43, 1.22))
    add_box(bm_steel, (0.14, 0.08, 0.06), (0.18, 2.45, 1.18))

    # --- Dark Bumpers, Grille, Side Mirrors, Underbody & 4 Van Wheels ---
    bm_dark = bmesh.new()
    # Front heavy bumper & radiator grille
    add_box(bm_dark, (2.06, 0.24, 0.28), (0.0, -2.38, 0.46))
    add_box(bm_dark, (1.26, 0.08, 0.32), (0.0, -2.41, 0.82))
    # Rear step bumper
    add_box(bm_dark, (2.06, 0.22, 0.26), (0.0, 2.40, 0.46))
    # Side lower trim cladding & side mirrors
    for sx in (-0.99, 0.99):
        add_box(bm_dark, (0.05, 4.48, 0.18), (sx, 0.0, 0.48))
        add_box(bm_dark, (0.18, 0.12, 0.28), (sx * 1.12, -1.50, 1.50))
    # Chassis undertray
    add_box(bm_dark, (1.66, 4.20, 0.14), (0.0, 0.0, 0.34))

    for ay in axle_ys:
        for sx in (-0.92, 0.92):
            add_wheel(bm_dark, bm_steel, sx, ay, wheel_r, wheel_w, segments=12)
    new_mesh_object(bpy, "EscapeVanTrimAndTires", bm_dark, mat_dark)
    new_mesh_object(bpy, "EscapeVanSteel", bm_steel, mat_steel)

    # --- Warm Headlights ---
    bm_head = bmesh.new()
    for sx in (-0.76, 0.76):
        add_box(bm_head, (0.30, 0.08, 0.22), (sx, -2.41, 0.84))
    new_mesh_object(bpy, "EscapeVanHeadlights", bm_head, mat_head)

    # --- Vertical Red Rear Taillights ---
    bm_tail = bmesh.new()
    for sx in (-0.84, 0.84):
        add_box(bm_tail, (0.18, 0.08, 0.44), (sx, 2.43, 0.86))
    new_mesh_object(bpy, "EscapeVanTaillights", bm_tail, mat_tail)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "dump-truck")
    if variant == "dump-truck":
        build_dump_truck(bpy)
    elif variant == "sports-car":
        build_sports_car(bpy)
    elif variant == "escape-van":
        build_escape_van(bpy)
    else:
        raise ValueError(f"Unknown vehicles variant: {variant!r}")
