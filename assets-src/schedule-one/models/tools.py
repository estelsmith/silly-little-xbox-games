"""Procedural Blender generators for Schedule I handheld tools & street gear.

Variants (via params["variant"]):
  - "watering-can" : Sky-blue plastic watering can with dark-blue rim & sprinkler rose,
                     angled forward spout (-Y in Blender / +Z in glTF), grip near origin
  - "trim-shears"  : Red-vinyl grip spring-loaded pruning shears with crossed brushed-steel
                     blades pointing forward (-Y) and brass pivot rivet
  - "skateboard"   : Chunky kicktail street skateboard with charcoal grip tape, maple deck,
                     teal/amber racing underside, silver trucks, and 4 orange wheels at z=0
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
    roughness: float = 0.55,
    metallic: float = 0.0,
) -> Any:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        r, g, b = hex_color(hex_str)
        bsdf.inputs["Base Color"].default_value = (r, g, b, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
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


def add_lofted_rings(
    bm: bmesh.types.BMesh,
    rings: list[tuple[float, float, float, float, float]],
    *,
    segments: int = 10,
    cap_bottom: bool = True,
    cap_top: bool = True,
) -> None:
    tmp = bmesh.new()
    vert_rings: list[list[Any]] = []
    for cx, cy, cz, rx, ry in rings:
        ring_verts: list[Any] = []
        for i in range(segments):
            ang = (2.0 * math.pi * i) / segments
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
        rb = vert_rings[-1]
        for i in range(segments):
            ni = (i + 1) % segments
            tmp.faces.new([rb[i], rb[ni], c_top])

    merge_tmp(bm, tmp)


def build_watering_can(bpy: Any) -> None:
    """Sky-blue plastic watering can with dark-blue rim & sprinkler rose,
    angled forward spout (-Y), and curved rear/top grip centered near origin."""
    mat_body = make_material(bpy, "CanSkyBlue", "#38bdf8", roughness=0.38)
    mat_trim = make_material(bpy, "CanDarkBlue", "#1d4ed8", roughness=0.45)
    mat_rose_face = make_material(bpy, "CanRoseFace", "#cbd5e1", roughness=0.35, metallic=0.65)
    mat_interior = make_material(bpy, "CanInteriorDark", "#0c4a6e", roughness=0.65)

    # Rear/top grip centered near origin (0, 0, 0) so first-person hand holds the grip cleanly;
    # Main tank sits slightly forward (-Y) and below grip.
    tank_y = -0.14
    tank_z0 = -0.17

    # --- Sky-Blue Body & Forward Spout ---
    bm_body = bmesh.new()
    # Oval-section stylized watering can tank
    add_lofted_rings(
        bm_body,
        [
            (0.0, tank_y, tank_z0 + 0.00, 0.088, 0.105),
            (0.0, tank_y, tank_z0 + 0.03, 0.098, 0.116),
            (0.0, tank_y, tank_z0 + 0.21, 0.095, 0.112),
            (0.0, tank_y, tank_z0 + 0.24, 0.084, 0.100),
        ],
        segments=12,
        cap_bottom=True,
        cap_top=True,
    )
    # Tapered forward spout pointing along -Y and up (+Z)
    add_cylinder_between(
        bm_body,
        (0.0, tank_y - 0.08, tank_z0 + 0.055),
        (0.0, tank_y - 0.29, tank_z0 + 0.215),
        0.028,
        0.017,
        segments=10,
    )
    # Curved wrap-around top/rear handle anchored cleanly to front rim & passing through origin
    handle_pts = [
        (0.0, tank_y - 0.095, tank_z0 + 0.246),
        (0.0, tank_y - 0.01, tank_z0 + 0.308),
        (0.0, tank_y + 0.135, tank_z0 + 0.288),
        (0.0, 0.025, 0.055),
        (0.0, 0.028, -0.045),
        (0.0, tank_y + 0.10, tank_z0 + 0.045),
    ]
    for i in range(len(handle_pts) - 1):
        p0 = Vector(handle_pts[i])
        p1 = Vector(handle_pts[i + 1])
        d = (p1 - p0).normalized()
        add_beam(bm_body, tuple(p0 - d * 0.008), tuple(p1 + d * 0.008), 0.026, 0.024)
    new_mesh_object(bpy, "CanBody", bm_body, mat_body)

    # --- Dark-Blue Top Fill Collar, Base Rim & Sprinkler Rose ---
    bm_trim = bmesh.new()
    # Bottom bumper ring
    add_lofted_rings(
        bm_trim,
        [
            (0.0, tank_y, tank_z0 - 0.008, 0.092, 0.108),
            (0.0, tank_y, tank_z0 + 0.018, 0.100, 0.118),
        ],
        segments=12,
        cap_bottom=True,
        cap_top=False,
    )
    # Top splash-guard hood (front half) + collar rim
    add_lofted_rings(
        bm_trim,
        [
            (0.0, tank_y, tank_z0 + 0.235, 0.088, 0.104),
            (0.0, tank_y, tank_z0 + 0.258, 0.088, 0.104),
            (0.0, tank_y, tank_z0 + 0.258, 0.068, 0.082),
            (0.0, tank_y, tank_z0 + 0.238, 0.068, 0.082),
        ],
        segments=12,
        cap_bottom=False,
        cap_top=False,
    )
    # Flared dark-blue sprinkler rosette head at spout tip
    spout_tip = Vector((0.0, tank_y - 0.29, tank_z0 + 0.215))
    spout_dir = Vector((0.0, -0.21, 0.16)).normalized()
    rose_end = spout_tip + spout_dir * 0.052
    add_cylinder_between(bm_trim, tuple(spout_tip), tuple(rose_end), 0.020, 0.048, segments=10)
    # Handle thumb-grip cuff around origin
    add_box(bm_trim, (0.032, 0.034, 0.085), (0.0, 0.025, 0.005), (-0.12, 0.0, 0.0))
    new_mesh_object(bpy, "CanTrim", bm_trim, mat_trim)

    # --- Metallic Perforated Sprinkler Rose Face ---
    bm_face = bmesh.new()
    face_end = rose_end + spout_dir * 0.008
    add_cylinder_between(bm_face, tuple(rose_end), tuple(face_end), 0.045, 0.043, segments=10)
    new_mesh_object(bpy, "RoseFace", bm_face, mat_rose_face)

    # --- Dark Water Fill Recess ---
    bm_inner = bmesh.new()
    add_lofted_rings(
        bm_inner,
        [
            (0.0, tank_y, tank_z0 + 0.238, 0.066, 0.080),
            (0.0, tank_y, tank_z0 + 0.244, 0.066, 0.080),
        ],
        segments=10,
        cap_bottom=True,
        cap_top=True,
    )
    new_mesh_object(bpy, "CanInterior", bm_inner, mat_interior)


def build_trim_shears(bpy: Any) -> None:
    """Crisp red-vinyl grip spring-loaded pruning shears with crossed brushed-steel
    scissor blades pointing forward (-Y) and brass pivot rivet."""
    mat_grip = make_material(bpy, "ShearsRedVinyl", "#dc2626", roughness=0.45)
    mat_steel = make_material(bpy, "ShearsBrushedSteel", "#cbd5e1", roughness=0.28, metallic=0.85)
    mat_brass = make_material(bpy, "ShearsBrassRivet", "#d97706", roughness=0.32, metallic=0.88)
    mat_spring = make_material(bpy, "ShearsDarkSteel", "#334155", roughness=0.42, metallic=0.8)

    # Oriented horizontally pointing forward along -Y, grip centered near origin (0, 0, 0),
    # with vertical height spread (~0.10m) and length ~0.28m so it reads cleanly in FP view.
    # Let's tilt shears slightly upward/diagonal in Z? Wait: targetHeight is 0.28 (height = Z extent)!
    # CAREFUL: targetHeight scales the model uniformly so Z extent == 0.28!
    # If shears lie flat in XY with tiny Z thickness (0.02m), targetHeight=0.28 would blow them up 14x!
    # Let's orient shears upright-angled (handles spaced in Z, blades pointing forward along -Y and
    # splayed in Z like open pruning shears held in a fist) so Z height is naturally ~0.18-0.24m
    # relative to ~0.28m Y length — chunky, proportional, and super readable!

    pivot = (0.0, -0.055, 0.0)

    # --- Red Vinyl Ergonomic Handles (upper + lower splayed along +Y and ±Z) ---
    bm_grip = bmesh.new()
    # Upper handle arm (overlapped joints for smooth continuous curve)
    upper_pts = [
        (0.008, -0.038, 0.016),
        (0.008, 0.020, 0.068),
        (0.008, 0.085, 0.088),
        (0.008, 0.148, 0.070),
    ]
    for i in range(len(upper_pts) - 1):
        p0 = Vector(upper_pts[i])
        p1 = Vector(upper_pts[i + 1])
        d = (p1 - p0).normalized()
        add_beam(bm_grip, tuple(p0 - d * 0.010), tuple(p1 + d * 0.010), 0.024, 0.028)
    # Lower handle arm
    lower_pts = [
        (-0.008, -0.038, -0.016),
        (-0.008, 0.020, -0.068),
        (-0.008, 0.085, -0.088),
        (-0.008, 0.148, -0.070),
    ]
    for i in range(len(lower_pts) - 1):
        p0 = Vector(lower_pts[i])
        p1 = Vector(lower_pts[i + 1])
        d = (p1 - p0).normalized()
        add_beam(bm_grip, tuple(p0 - d * 0.010), tuple(p1 + d * 0.010), 0.024, 0.028)
    # Grip end caps & thumb stop ridges
    add_box(bm_grip, (0.028, 0.026, 0.032), (0.008, 0.012, 0.064), (0.4, 0.0, 0.0))
    add_box(bm_grip, (0.028, 0.026, 0.032), (-0.008, 0.012, -0.064), (-0.4, 0.0, 0.0))
    new_mesh_object(bpy, "RedHandles", bm_grip, mat_grip)

    # --- Crossed Brushed-Steel Scissor Blades Pointing Forward (-Y) ---
    bm_steel = bmesh.new()
    # Blade 1 (angled slightly upward forward from pivot)
    blade1_tmp = bmesh.new()
    b1_verts = [
        blade1_tmp.verts.new((0.001, -0.020, -0.014)),
        blade1_tmp.verts.new((0.001, -0.085, -0.020)),
        blade1_tmp.verts.new((0.001, -0.195, 0.062)),
        blade1_tmp.verts.new((0.001, -0.130, 0.048)),
        blade1_tmp.verts.new((0.001, -0.040, 0.024)),
        blade1_tmp.verts.new((0.010, -0.020, -0.014)),
        blade1_tmp.verts.new((0.010, -0.085, -0.020)),
        blade1_tmp.verts.new((0.010, -0.195, 0.062)),
        blade1_tmp.verts.new((0.010, -0.130, 0.048)),
        blade1_tmp.verts.new((0.010, -0.040, 0.024)),
    ]
    blade1_tmp.faces.new(b1_verts[0:5])
    blade1_tmp.faces.new(list(reversed(b1_verts[5:10])))
    for i in range(5):
        ni = (i + 1) % 5
        blade1_tmp.faces.new([b1_verts[i], b1_verts[ni], b1_verts[5 + ni], b1_verts[5 + i]])
    merge_tmp(bm_steel, blade1_tmp)

    # Blade 2 (angled slightly downward forward from pivot, offset in -X)
    blade2_tmp = bmesh.new()
    b2_verts = [
        blade2_tmp.verts.new((-0.010, -0.020, 0.014)),
        blade2_tmp.verts.new((-0.010, -0.085, 0.020)),
        blade2_tmp.verts.new((-0.010, -0.195, -0.062)),
        blade2_tmp.verts.new((-0.010, -0.130, -0.048)),
        blade2_tmp.verts.new((-0.010, -0.040, -0.024)),
        blade2_tmp.verts.new((-0.001, -0.020, 0.014)),
        blade2_tmp.verts.new((-0.001, -0.085, 0.020)),
        blade2_tmp.verts.new((-0.001, -0.195, -0.062)),
        blade2_tmp.verts.new((-0.001, -0.130, -0.048)),
        blade2_tmp.verts.new((-0.001, -0.040, -0.024)),
    ]
    blade2_tmp.faces.new(b2_verts[0:5])
    blade2_tmp.faces.new(list(reversed(b2_verts[5:10])))
    for i in range(5):
        ni = (i + 1) % 5
        blade2_tmp.faces.new([b2_verts[i], b2_verts[ni], b2_verts[5 + ni], b2_verts[5 + i]])
    merge_tmp(bm_steel, blade2_tmp)

    new_mesh_object(bpy, "SteelBlades", bm_steel, mat_steel)

    # --- Brass Pivot Rivet & Washer ---
    bm_brass = bmesh.new()
    add_cylinder_between(
        bm_brass,
        (-0.016, pivot[1], pivot[2]),
        (0.016, pivot[1], pivot[2]),
        0.014,
        0.014,
        segments=10,
    )
    add_cylinder_between(
        bm_brass,
        (-0.020, pivot[1], pivot[2]),
        (0.020, pivot[1], pivot[2]),
        0.009,
        0.009,
        segments=8,
    )
    new_mesh_object(bpy, "BrassRivet", bm_brass, mat_brass)

    # --- Coiled Compression Spring & Safety Latch ---
    bm_spring = bmesh.new()
    # Stacked flat spring rings between upper & lower handles
    for k in range(5):
        z = -0.044 + k * 0.022
        add_box(bm_spring, (0.016, 0.016, 0.010), (0.0, 0.055, z), (0.0, 0.18 if k % 2 == 0 else -0.18, 0.0))
    # Spring guide pins
    add_cylinder_between(bm_spring, (0.0, 0.055, -0.070), (0.0, 0.055, 0.070), 0.005, 0.005, segments=6)
    # Rear locking clasp
    add_box(bm_spring, (0.012, 0.024, 0.036), (0.0, 0.135, 0.052))
    new_mesh_object(bpy, "SpringMechanism", bm_spring, mat_spring)


def add_deck_layer(
    bm: bmesh.types.BMesh,
    width: float,
    z_center: float,
    thickness: float,
    inset: float = 0.0,
) -> None:
    """Create a smooth rounded-nose/kicktail street skateboard deck layer."""
    hw = width * 0.5 - inset
    # Profile cross-sections along Y from nose (-0.42) to tail (+0.42): (y, z_offset, x_scale)
    sections = [
        (-0.42 + inset, 0.056, 0.42),
        (-0.375 + inset * 0.5, 0.042, 0.80),
        (-0.31, 0.022, 0.96),
        (-0.245, 0.000, 1.00),
        (0.245, 0.000, 1.00),
        (0.31, 0.022, 0.96),
        (0.375 - inset * 0.5, 0.042, 0.80),
        (0.42 - inset, 0.056, 0.42),
    ]
    ht = thickness * 0.5
    tmp = bmesh.new()
    top_l: list[Any] = []
    top_r: list[Any] = []
    bot_l: list[Any] = []
    bot_r: list[Any] = []
    for y, dz, xs in sections:
        x = hw * xs
        z = z_center + dz
        top_l.append(tmp.verts.new((-x, y, z + ht)))
        top_r.append(tmp.verts.new((x, y, z + ht)))
        bot_l.append(tmp.verts.new((-x, y, z - ht)))
        bot_r.append(tmp.verts.new((x, y, z - ht)))

    n = len(sections)
    for i in range(n - 1):
        tmp.faces.new([top_l[i], top_r[i], top_r[i + 1], top_l[i + 1]])
        tmp.faces.new([bot_r[i], bot_l[i], bot_l[i + 1], bot_r[i + 1]])
        tmp.faces.new([top_l[i + 1], bot_l[i + 1], bot_l[i], top_l[i]])
        tmp.faces.new([top_r[i], bot_r[i], bot_r[i + 1], top_r[i + 1]])
    # Front nose cap & rear tail cap
    tmp.faces.new([top_l[0], bot_l[0], bot_r[0], top_r[0]])
    tmp.faces.new([top_r[-1], bot_r[-1], bot_l[-1], top_l[-1]])
    merge_tmp(bm, tmp)


def build_skateboard(bpy: Any) -> None:
    """Chunky kicktail street skateboard: matte charcoal grip tape top, warm maple ply
    deck edge, teal/amber racing stripe underside, silver trucks, 4 bright orange wheels at z=0."""
    mat_grip = make_material(bpy, "DeckGripTape", "#1f2328", roughness=0.92)
    mat_maple = make_material(bpy, "DeckMaplePly", "#d4a373", roughness=0.58)
    mat_stripe = make_material(bpy, "DeckTealGraphic", "#0d9488", roughness=0.42)
    mat_truck = make_material(bpy, "TruckSilver", "#cbd5e1", roughness=0.28, metallic=0.88)
    mat_wheel = make_material(bpy, "WheelOrangeUrethane", "#f97316", roughness=0.38)

    wheel_r = 0.030
    wheel_z = wheel_r  # wheels sit flush on z = 0
    deck_z = 0.095
    deck_w = 0.215
    truck_y = 0.235

    # --- Smooth Chamfered Maple Wood Deck Core ---
    bm_maple = bmesh.new()
    add_deck_layer(bm_maple, deck_w, deck_z, 0.015, inset=0.0)
    new_mesh_object(bpy, "MapleDeck", bm_maple, mat_maple)

    # --- Charcoal Grip Tape Top Layer ---
    bm_grip = bmesh.new()
    add_deck_layer(bm_grip, deck_w, deck_z + 0.009, 0.005, inset=0.006)
    new_mesh_object(bpy, "GripTape", bm_grip, mat_grip)

    # --- Underside Teal Graphic Panel ---
    bm_stripe = bmesh.new()
    add_deck_layer(bm_stripe, deck_w, deck_z - 0.009, 0.004, inset=0.008)
    new_mesh_object(bpy, "DeckGraphic", bm_stripe, mat_stripe)

    # --- Silver Alloy Trucks (Baseplates, Kingpins, Hangers, Axles) ---
    bm_truck = bmesh.new()
    for ty in (-truck_y, truck_y):
        # Baseplate bolted to underside
        add_box(bm_truck, (0.064, 0.084, 0.012), (0.0, ty, deck_z - 0.015))
        # Pivot riser & kingpin housing
        add_box(bm_truck, (0.036, 0.044, 0.044), (0.0, ty, deck_z - 0.042))
        # Hanger bar
        add_box(bm_truck, (0.142, 0.022, 0.022), (0.0, ty, wheel_z))
        # Axle rod extending through wheels
        add_cylinder_between(
            bm_truck, (-0.116, ty, wheel_z), (0.116, ty, wheel_z), 0.007, 0.007, segments=8
        )
        # 4 top deck mounting bolt heads
        for bx in (-0.022, 0.022):
            for by in (-0.028, 0.028):
                add_box(bm_truck, (0.007, 0.007, 0.004), (bx, ty + by, deck_z + 0.013))
    new_mesh_object(bpy, "SkateTrucks", bm_truck, mat_truck)

    # --- 4 Bright Orange Urethane Wheels Seated Flush on z=0 ---
    bm_wheel = bmesh.new()
    for ty in (-truck_y, truck_y):
        for wx in (-0.088, 0.088):
            add_cylinder_between(
                bm_wheel,
                (wx - 0.020, ty, wheel_z),
                (wx + 0.020, ty, wheel_z),
                wheel_r,
                wheel_r,
                segments=12,
            )
    # Matching orange racing stripe inlay on deck bottom
    add_box(bm_wheel, (0.048, 0.44, 0.003), (0.0, 0.0, deck_z - 0.011))
    new_mesh_object(bpy, "SkateWheels", bm_wheel, mat_wheel)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "watering-can")
    if variant == "watering-can":
        build_watering_can(bpy)
    elif variant == "trim-shears":
        build_trim_shears(bpy)
    elif variant == "skateboard":
        build_skateboard(bpy)
    else:
        raise ValueError(f"Unknown tools variant: {variant!r}")
