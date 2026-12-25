"""Procedural Blender generators for Teardown first-person demolition tools.

All tools are authored in Blender Z-up space with grip centered near (0, 0, 0)
and forward aim along -Y (which exports to glTF/Babylon +Z).

Variants (via params["variant"]):
  - "sledgehammer" : Heavy cast-iron demolition sledgehammer with yellow neck guard
  - "shotgun"      : Tactical pump-action demolition shotgun with side shell saddle
  - "blowtorch"    : Blue propane tank cutting torch with brass valve & cyan pilot flame
  - "spray-can"    : High-vis Teardown yellow route-marking aerosol spray paint can
  - "pipe-bomb"    : Galvanized steel pipe bomb with hex caps, tape, wires & red timer LED
  - "extinguisher" : Pressurized crimson fire extinguisher with forward black discharge horn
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
        rb = vert_rings[-1]
        for i in range(segments):
            ni = (i + 1) % segments
            tmp.faces.new([rb[i], rb[ni], c_top])

    merge_tmp(bm, tmp)


def build_sledgehammer(bpy: Any) -> None:
    """Heavy industrial demolition sledgehammer angled forward-upward from grip at (0,0,0)."""
    mat_wood = make_material(bpy, "HandleHickory", "#c98f52", roughness=0.66)
    mat_grip = make_material(bpy, "RubberGrip", "#1c2026", roughness=0.88)
    mat_collar = make_material(bpy, "SafetyCollarYellow", "#f5c518", roughness=0.40)
    mat_iron = make_material(bpy, "HammerIronHead", "#363e4a", roughness=0.46, metallic=0.78)
    mat_steel = make_material(bpy, "SteelStrikeFace", "#9fb0c4", roughness=0.28, metallic=0.90)

    # Shaft axis runs forward (-Y) and slightly upward (+Z) so head sits clearly in front of camera
    # while resting with strong silhouette from every angle. Total extent ~0.92m.
    tilt = math.radians(28.0)  # pitch forward-up along -Y / +Z
    shaft_dir = Vector((0.0, -math.cos(tilt), math.sin(tilt))).normalized()
    up_perp = Vector((0.0, math.sin(tilt), math.cos(tilt))).normalized()

    def along(t: float) -> Vector:
        return shaft_dir * t

    # --- Hickory Wooden Shaft ---
    bm_wood = bmesh.new()
    # Oval-cross-section shaft built as layered bevelled beams from rear butt (-0.18) to head (+0.68)
    p_butt = along(-0.18)
    p_mid = along(0.24)
    p_top = along(0.68)
    add_cylinder_between(bm_wood, tuple(p_butt), tuple(p_mid), 0.022, 0.021, segments=8)
    add_cylinder_between(bm_wood, tuple(p_mid), tuple(p_top), 0.021, 0.024, segments=8)
    # Tapered swell near head eye
    add_cylinder_between(bm_wood, tuple(along(0.56)), tuple(along(0.70)), 0.023, 0.028, segments=8)
    new_mesh_object(bpy, "SledgeHandle", bm_wood, mat_wood)

    # --- Textured Rubber Grip around Origin (-0.17 to +0.16) ---
    bm_grip = bmesh.new()
    add_cylinder_between(bm_grip, tuple(along(-0.17)), tuple(along(0.16)), 0.027, 0.025, segments=8)
    # Flared pommel cap at rear end so hand doesn't slip
    add_cylinder_between(bm_grip, tuple(along(-0.20)), tuple(along(-0.16)), 0.032, 0.028, segments=8)
    # Grip rib rings
    for t in (-0.11, -0.05, 0.01, 0.07, 0.13):
        add_cylinder_between(
            bm_grip, tuple(along(t - 0.010)), tuple(along(t + 0.010)), 0.029, 0.029, segments=8
        )
    new_mesh_object(bpy, "SledgeGrip", bm_grip, mat_grip)

    # --- High-Vis Safety-Yellow Overstrike Collar ---
    bm_collar = bmesh.new()
    add_cylinder_between(bm_collar, tuple(along(0.42)), tuple(along(0.58)), 0.028, 0.036, segments=8)
    # Collar reinforcement lip
    add_cylinder_between(bm_collar, tuple(along(0.56)), tuple(along(0.60)), 0.038, 0.040, segments=8)
    new_mesh_object(bpy, "SledgeCollar", bm_collar, mat_collar)

    # --- Heavy Cast-Iron Octagonal Sledgehammer Head (perpendicular to shaft along up_perp) ---
    head_center = along(0.65)
    bm_iron = bmesh.new()
    # Central iron body aligned with up_perp (striking axis perpendicular to handle!)
    p_h0 = head_center - up_perp * 0.115
    p_h1 = head_center + up_perp * 0.115
    add_cylinder_between(bm_iron, tuple(p_h0), tuple(p_h1), 0.068, 0.068, segments=8)
    # Bulged central eye boss around handle entry
    add_cylinder_between(
        bm_iron,
        tuple(head_center - up_perp * 0.048),
        tuple(head_center + up_perp * 0.048),
        0.074,
        0.074,
        segments=8,
    )
    # Chamfered shoulders before striking faces
    add_cylinder_between(
        bm_iron,
        tuple(head_center - up_perp * 0.135),
        tuple(p_h0),
        0.056,
        0.068,
        segments=8,
    )
    add_cylinder_between(
        bm_iron,
        tuple(p_h1),
        tuple(head_center + up_perp * 0.135),
        0.068,
        0.056,
        segments=8,
    )
    new_mesh_object(bpy, "SledgeHeadIron", bm_iron, mat_iron)

    # --- Bright Machined Steel Striking Faces & Top Handle Wedge ---
    bm_steel = bmesh.new()
    add_cylinder_between(
        bm_steel,
        tuple(head_center - up_perp * 0.146),
        tuple(head_center - up_perp * 0.132),
        0.052,
        0.056,
        segments=8,
    )
    add_cylinder_between(
        bm_steel,
        tuple(head_center + up_perp * 0.132),
        tuple(head_center + up_perp * 0.146),
        0.056,
        0.052,
        segments=8,
    )
    # Top steel locking wedge at end of shaft
    add_cylinder_between(bm_steel, tuple(along(0.69)), tuple(along(0.72)), 0.028, 0.025, segments=8)
    new_mesh_object(bpy, "SledgeStrikeFaces", bm_steel, mat_steel)


def build_shotgun(bpy: Any) -> None:
    """Tactical pump-action demolition shotgun pointing along -Y, grip centered at (0,0,0)."""
    mat_barrel = make_material(bpy, "GunmetalBarrel", "#262c35", roughness=0.36, metallic=0.84)
    mat_receiver = make_material(bpy, "ReceiverSteel", "#465261", roughness=0.42, metallic=0.74)
    mat_wood = make_material(bpy, "WalnutStock", "#6e4225", roughness=0.64)
    mat_shell = make_material(bpy, "ShellRed", "#dc2626", roughness=0.40)
    mat_brass = make_material(bpy, "BrassAccent", "#e5a91a", roughness=0.28, metallic=0.90)

    # Length along Y: buttstock at +0.28 to muzzle at -0.68 -> total 0.96m.
    # Pistol grip sits cleanly around (0, 0, 0).

    # --- Gunmetal Barrel, Magazine Tube, Clamp & Trigger Guard ---
    bm_barrel = bmesh.new()
    # Main upper barrel
    add_cylinder_between(bm_barrel, (0.0, -0.18, 0.095), (0.0, -0.68, 0.095), 0.017, 0.016, segments=10)
    # Muzzle choke crown
    add_cylinder_between(bm_barrel, (0.0, -0.65, 0.095), (0.0, -0.685, 0.095), 0.020, 0.019, segments=10)
    # Under-barrel tubular magazine
    add_cylinder_between(bm_barrel, (0.0, -0.18, 0.056), (0.0, -0.61, 0.056), 0.015, 0.015, segments=10)
    # Magazine end cap
    add_cylinder_between(bm_barrel, (0.0, -0.61, 0.056), (0.0, -0.635, 0.056), 0.017, 0.016, segments=8)
    # Barrel-to-magazine clamp bracket
    add_box(bm_barrel, (0.036, 0.032, 0.068), (0.0, -0.56, 0.076))
    # Rear rubber buttpad on stock
    add_box(bm_barrel, (0.044, 0.024, 0.132), (0.0, 0.275, -0.020))
    # Trigger guard loop
    add_box(bm_barrel, (0.020, 0.088, 0.010), (0.0, -0.060, -0.012))
    add_box(bm_barrel, (0.020, 0.010, 0.046), (0.0, -0.102, 0.008))
    add_box(bm_barrel, (0.020, 0.010, 0.046), (0.0, -0.018, 0.008))
    # Trigger blade
    add_beam(bm_barrel, (0.0, -0.048, 0.028), (0.0, -0.036, -0.004), 0.008, 0.010)
    # Side shell saddle backing plate (left side -X so visible in 3/4 view & FP tilt)
    add_box(bm_barrel, (0.010, 0.135, 0.048), (-0.027, -0.10, 0.072))
    new_mesh_object(bpy, "ShotgunBarrelAssembly", bm_barrel, mat_barrel)

    # --- Chunky Steel Receiver, Top Rail & Ejection Bolt ---
    bm_rec = bmesh.new()
    # Main receiver block
    add_box(bm_rec, (0.046, 0.225, 0.082), (0.0, -0.095, 0.072))
    # Tapered front barrel nut collar
    add_box(bm_rec, (0.042, 0.036, 0.074), (0.0, -0.215, 0.075))
    # Top ventilated sight rail
    add_box(bm_rec, (0.024, 0.20, 0.014), (0.0, -0.095, 0.118))
    for i in range(6):
        add_box(bm_rec, (0.028, 0.012, 0.008), (0.0, -0.18 + i * 0.032, 0.126))
    # Rear ghost-ring sight
    add_box(bm_rec, (0.028, 0.016, 0.024), (0.0, -0.015, 0.130))
    # Action slide bars connecting pump to receiver
    add_box(bm_rec, (0.044, 0.16, 0.014), (0.0, -0.29, 0.056))
    new_mesh_object(bpy, "ShotgunReceiver", bm_rec, mat_receiver)

    # --- Walnut Stock, Grip & Ribbed Pump Forend ---
    bm_wood = bmesh.new()
    # Angled grip neck through origin (0, 0, 0)
    add_beam(bm_wood, (0.0, -0.005, 0.058), (0.0, 0.068, 0.012), 0.040, 0.052)
    # Full shoulder stock tapering back to buttpad
    stock_tmp = bmesh.new()
    s_verts = [
        # Front at y=0.055
        stock_tmp.verts.new((-0.020, 0.055, 0.040)),
        stock_tmp.verts.new((0.020, 0.055, 0.040)),
        stock_tmp.verts.new((0.020, 0.055, -0.022)),
        stock_tmp.verts.new((-0.020, 0.055, -0.022)),
        # Rear at y=0.265
        stock_tmp.verts.new((-0.022, 0.265, 0.044)),
        stock_tmp.verts.new((0.022, 0.265, 0.044)),
        stock_tmp.verts.new((0.022, 0.265, -0.084)),
        stock_tmp.verts.new((-0.022, 0.265, -0.084)),
    ]
    stock_tmp.faces.new([s_verts[0], s_verts[1], s_verts[2], s_verts[3]])
    stock_tmp.faces.new([s_verts[7], s_verts[6], s_verts[5], s_verts[4]])
    stock_tmp.faces.new([s_verts[0], s_verts[4], s_verts[5], s_verts[1]])
    stock_tmp.faces.new([s_verts[3], s_verts[2], s_verts[6], s_verts[7]])
    stock_tmp.faces.new([s_verts[0], s_verts[3], s_verts[7], s_verts[4]])
    stock_tmp.faces.new([s_verts[1], s_verts[5], s_verts[6], s_verts[2]])
    merge_tmp(bm_wood, stock_tmp)

    # Chunky ribbed pump-action forend around magazine tube
    add_cylinder_between(bm_wood, (0.0, -0.31, 0.054), (0.0, -0.50, 0.054), 0.027, 0.027, segments=8)
    for i in range(5):
        ry = -0.335 - i * 0.036
        add_cylinder_between(
            bm_wood, (0.0, ry - 0.009, 0.054), (0.0, ry + 0.009, 0.054), 0.031, 0.031, segments=8
        )
    new_mesh_object(bpy, "ShotgunWood", bm_wood, mat_wood)

    # --- 4 Red 12-Gauge Shotgun Shells on Side Saddle ---
    bm_shells = bmesh.new()
    bm_brass = bmesh.new()
    for i in range(4):
        sy = -0.145 + i * 0.030
        add_cylinder_between(
            bm_shells, (-0.036, sy, 0.044), (-0.036, sy, 0.090), 0.0095, 0.0095, segments=8
        )
        add_cylinder_between(
            bm_brass, (-0.036, sy, 0.090), (-0.036, sy, 0.106), 0.0102, 0.0102, segments=8
        )
    # Brass front bead sight on muzzle + ejection bolt accent
    add_cylinder_between(bm_brass, (0.0, -0.665, 0.112), (0.0, -0.665, 0.128), 0.005, 0.005, segments=6)
    add_box(bm_brass, (0.006, 0.068, 0.024), (0.024, -0.105, 0.080))
    new_mesh_object(bpy, "ShotgunShells", bm_shells, mat_shell)
    new_mesh_object(bpy, "ShotgunBrass", bm_brass, mat_brass)


def build_blowtorch(bpy: Any) -> None:
    """Industrial propane cutting blowtorch: blue cylinder grip at (0,0,0), brass valve,
    angled steel burner nozzle along -Y, glowing cyan plasma flame tip."""
    mat_tank = make_material(bpy, "TorchTankBlue", "#1d6fa5", roughness=0.38, metallic=0.35)
    mat_brass = make_material(bpy, "TorchBrass", "#d49b27", roughness=0.30, metallic=0.88)
    mat_grip = make_material(bpy, "TorchGripDark", "#1f242b", roughness=0.82)
    mat_steel = make_material(bpy, "TorchSteelNozzle", "#94a3b8", roughness=0.32, metallic=0.86)
    mat_knob = make_material(bpy, "TorchKnobRed", "#dc2626", roughness=0.42)
    mat_flame = make_material(
        bpy,
        "TorchFlameCyan",
        "#38bdf8",
        roughness=0.18,
        emission_hex="#38bdf8",
        emission_strength=1.8,
    )

    # Tank hangs slightly tilted down-back from grip at (0,0,0), nozzle aims straight forward -Y.
    # --- Blue Pressurized Gas Cylinder ---
    bm_tank = bmesh.new()
    add_lofted_rings(
        bm_tank,
        [
            (0.0, 0.03, -0.25, 0.056, 0.056),
            (0.0, 0.025, -0.23, 0.064, 0.064),
            (0.0, 0.005, 0.02, 0.064, 0.064),
            (0.0, 0.000, 0.075, 0.052, 0.052),
            (0.0, -0.004, 0.115, 0.026, 0.026),
        ],
        segments=12,
        cap_bottom=True,
        cap_top=True,
    )
    new_mesh_object(bpy, "TorchTank", bm_tank, mat_tank)

    # --- Dark Rubber Tank Base Ring & Ergonomic Grip Sleeve ---
    bm_grip = bmesh.new()
    add_lofted_rings(
        bm_grip,
        [
            (0.0, 0.032, -0.262, 0.060, 0.060),
            (0.0, 0.028, -0.232, 0.066, 0.066),
        ],
        segments=12,
        cap_bottom=True,
        cap_top=False,
    )
    # Mid-tank rubber grip wrap centered around origin
    add_lofted_rings(
        bm_grip,
        [
            (0.0, 0.015, -0.09, 0.068, 0.068),
            (0.0, 0.006, 0.01, 0.068, 0.068),
        ],
        segments=12,
        cap_bottom=True,
        cap_top=True,
    )
    # Igniter trigger button on front of valve
    add_box(bm_grip, (0.024, 0.036, 0.044), (0.0, -0.050, 0.145), (0.25, 0.0, 0.0))
    new_mesh_object(bpy, "TorchGrip", bm_grip, mat_grip)

    # --- Brass Regulator Collar, Valve Block & Fuel Tube ---
    bm_brass = bmesh.new()
    # Threaded tank collar nut (hexagonal)
    add_cylinder_between(bm_brass, (0.0, -0.004, 0.110), (0.0, -0.004, 0.145), 0.032, 0.032, segments=6)
    # Valve manifold housing
    add_box(bm_brass, (0.046, 0.072, 0.054), (0.0, -0.012, 0.168))
    # Rear knob stem
    add_cylinder_between(bm_brass, (0.0, 0.020, 0.168), (0.0, 0.068, 0.168), 0.012, 0.012, segments=8)
    # Forward brass feeder pipe curving into burner tip
    add_cylinder_between(bm_brass, (0.0, -0.042, 0.172), (0.0, -0.215, 0.188), 0.012, 0.011, segments=8)
    new_mesh_object(bpy, "TorchBrassValve", bm_brass, mat_brass)

    # --- Red Pressure Control Knob ---
    bm_knob = bmesh.new()
    add_cylinder_between(bm_knob, (0.0, 0.064, 0.168), (0.0, 0.092, 0.168), 0.028, 0.025, segments=8)
    # Grip ridges on knob
    add_box(bm_knob, (0.062, 0.018, 0.014), (0.0, 0.078, 0.168))
    add_box(bm_knob, (0.014, 0.018, 0.062), (0.0, 0.078, 0.168))
    new_mesh_object(bpy, "TorchRedKnob", bm_knob, mat_knob)

    # --- Steel Burner Shroud & Venturi Collar ---
    bm_steel = bmesh.new()
    add_cylinder_between(bm_steel, (0.0, -0.205, 0.188), (0.0, -0.325, 0.194), 0.020, 0.026, segments=10)
    # Heat shield rings
    add_cylinder_between(bm_steel, (0.0, -0.235, 0.190), (0.0, -0.250, 0.190), 0.028, 0.028, segments=10)
    add_cylinder_between(bm_steel, (0.0, -0.295, 0.193), (0.0, -0.328, 0.194), 0.030, 0.029, segments=10)
    new_mesh_object(bpy, "TorchNozzleSteel", bm_steel, mat_steel)

    # --- Glowing Cyan Pilot Flame Cone at Nozzle Tip (-Y) ---
    bm_flame = bmesh.new()
    add_cylinder_between(bm_flame, (0.0, -0.325, 0.194), (0.0, -0.415, 0.198), 0.020, 0.002, segments=8)
    new_mesh_object(bpy, "TorchPilotFlame", bm_flame, mat_flame)


def build_spray_can(bpy: Any) -> None:
    """High-vis Teardown yellow route-marking aerosol spray paint can."""
    mat_silver = make_material(bpy, "CanSteelSilver", "#cbd5e1", roughness=0.28, metallic=0.84)
    mat_yellow = make_material(bpy, "SprayYellowLabel", "#f5c518", roughness=0.38)
    mat_black = make_material(bpy, "CanBlackTrim", "#181c22", roughness=0.65)
    mat_white = make_material(bpy, "NozzleWhite", "#f8fafc", roughness=0.38)

    # Upright can centered on (0,0,0) grip, height ~0.42m, nozzle jet dot facing -Y.
    # --- Metallic Silver Can Body, Domed Shoulder & Base Rim ---
    bm_silver = bmesh.new()
    add_lofted_rings(
        bm_silver,
        [
            (0.0, 0.0, -0.19, 0.072, 0.072),
            (0.0, 0.0, -0.175, 0.076, 0.076),
            (0.0, 0.0, 0.115, 0.076, 0.076),
            (0.0, 0.0, 0.155, 0.062, 0.062),
            (0.0, 0.0, 0.175, 0.032, 0.032),
            (0.0, 0.0, 0.185, 0.034, 0.034),
        ],
        segments=14,
        cap_bottom=True,
        cap_top=True,
    )
    new_mesh_object(bpy, "SprayCanMetal", bm_silver, mat_silver)

    # --- High-Vis Safety-Yellow Wrap Label & Nozzle Jet Tip ---
    bm_yellow = bmesh.new()
    add_lofted_rings(
        bm_yellow,
        [
            (0.0, 0.0, -0.145, 0.079, 0.079),
            (0.0, 0.0, 0.105, 0.079, 0.079),
        ],
        segments=14,
        cap_bottom=True,
        cap_top=True,
    )
    # Bright yellow paint nozzle jet dot on front (-Y) of white spray cap
    add_cylinder_between(bm_yellow, (0.0, -0.020, 0.212), (0.0, -0.032, 0.212), 0.008, 0.008, segments=8)
    new_mesh_object(bpy, "SprayCanYellowLabel", bm_yellow, mat_yellow)

    # --- Crisp Black Graphic Stripe Band & Arrow Emblem on Front (-Y) ---
    bm_black = bmesh.new()
    add_lofted_rings(
        bm_black,
        [
            (0.0, 0.0, -0.055, 0.0815, 0.0815),
            (0.0, 0.0, 0.035, 0.0815, 0.0815),
        ],
        segments=14,
        cap_bottom=True,
        cap_top=True,
    )
    # Protective crimped base bumper ring
    add_lofted_rings(
        bm_black,
        [
            (0.0, 0.0, -0.195, 0.076, 0.076),
            (0.0, 0.0, -0.172, 0.078, 0.078),
        ],
        segments=14,
        cap_bottom=True,
        cap_top=False,
    )
    new_mesh_object(bpy, "SprayCanBand", bm_black, mat_black)

    # --- Crisp White Press-Cap Spray Nozzle ---
    bm_white = bmesh.new()
    add_cylinder_between(bm_white, (0.0, 0.0, 0.185), (0.0, 0.0, 0.230), 0.024, 0.022, segments=10)
    # Slanted finger indentation bevel at top
    add_box(bm_white, (0.036, 0.036, 0.012), (0.0, 0.004, 0.228), (0.18, 0.0, 0.0))
    # Stylized yellow/white chevron bars on front label (-Y)
    add_box(bm_white, (0.058, 0.010, 0.018), (0.0, -0.081, 0.004))
    add_box(bm_white, (0.038, 0.010, 0.016), (0.0, -0.081, -0.024))
    new_mesh_object(bpy, "SprayCanNozzle", bm_white, mat_white)


def build_pipe_bomb(bpy: Any) -> None:
    """Gritty improvised demolition pipe bomb with hex caps, tape wraps, timer & glowing red LED."""
    mat_pipe = make_material(bpy, "PipeSteel", "#6b7788", roughness=0.40, metallic=0.82)
    mat_cap = make_material(bpy, "CapIronDark", "#334155", roughness=0.48, metallic=0.72)
    mat_tape = make_material(bpy, "TapeBlack", "#16191f", roughness=0.86)
    mat_wire = make_material(bpy, "WireYellow", "#f5c518", roughness=0.42)
    mat_led = make_material(
        bpy,
        "FuseLedRed",
        "#ef4444",
        roughness=0.20,
        emission_hex="#ff2626",
        emission_strength=2.0,
    )

    # Oriented horizontally along Y (-0.22 to +0.22 = 0.44m) centered cleanly at (0,0,0)
    # --- Galvanized Steel Pipe Barrel ---
    bm_pipe = bmesh.new()
    add_cylinder_between(bm_pipe, (0.0, -0.16, 0.0), (0.0, 0.16, 0.0), 0.054, 0.054, segments=12)
    # Threaded ridges near ends
    for y in (-0.155, -0.140, 0.140, 0.155):
        add_cylinder_between(bm_pipe, (0.0, y - 0.004, 0.0), (0.0, y + 0.004, 0.0), 0.058, 0.058, segments=12)
    new_mesh_object(bpy, "PipeBarrel", bm_pipe, mat_pipe)

    # --- Chunky Hexagonal Threaded Iron End Caps ---
    bm_cap = bmesh.new()
    add_cylinder_between(bm_cap, (0.0, -0.220, 0.0), (0.0, -0.160, 0.0), 0.068, 0.070, segments=6)
    add_cylinder_between(bm_cap, (0.0, 0.160, 0.0), (0.0, 0.220, 0.0), 0.070, 0.068, segments=6)
    # Detonator bushing plug on front cap (-Y)
    add_cylinder_between(bm_cap, (0.0, -0.240, 0.0), (0.0, -0.215, 0.0), 0.022, 0.024, segments=8)
    new_mesh_object(bpy, "PipeEndCaps", bm_cap, mat_cap)

    # --- Black Electrical Tape Wraps & Top Timer Casing ---
    bm_tape = bmesh.new()
    add_cylinder_between(bm_tape, (0.0, -0.095, 0.0), (0.0, -0.040, 0.0), 0.060, 0.060, segments=12)
    add_cylinder_between(bm_tape, (0.0, 0.040, 0.0), (0.0, 0.095, 0.0), 0.060, 0.060, segments=12)
    # Digital detonator module strapped on top (+Z)
    add_box(bm_tape, (0.068, 0.115, 0.036), (0.0, 0.0, 0.066))
    new_mesh_object(bpy, "PipeTapeAndTimer", bm_tape, mat_tape)

    # --- Yellow Detonator Wires Running From Timer Into Front Cap ---
    bm_wire = bmesh.new()
    wire_l = [
        (-0.020, -0.055, 0.072),
        (-0.026, -0.125, 0.088),
        (-0.018, -0.195, 0.052),
        (-0.008, -0.218, 0.008),
    ]
    wire_r = [
        (0.020, -0.055, 0.072),
        (0.024, -0.130, 0.080),
        (0.016, -0.195, 0.046),
        (0.008, -0.218, 0.006),
    ]
    for pts in (wire_l, wire_r):
        for i in range(len(pts) - 1):
            add_cylinder_between(bm_wire, pts[i], pts[i + 1], 0.007, 0.007, segments=6)
    # Hazard stripe accent on timer module
    add_box(bm_wire, (0.058, 0.018, 0.010), (0.0, 0.036, 0.084))
    new_mesh_object(bpy, "PipeWires", bm_wire, mat_wire)

    # --- Glowing Red Timer LED Beacon ---
    bm_led = bmesh.new()
    add_box(bm_led, (0.046, 0.036, 0.014), (0.0, -0.016, 0.086))
    add_cylinder_between(bm_led, (0.0, -0.038, 0.084), (0.0, -0.038, 0.104), 0.014, 0.010, segments=8)
    new_mesh_object(bpy, "PipeFuseLed", bm_led, mat_led)


def build_extinguisher(bpy: Any) -> None:
    """Pressurized crimson fire extinguisher with handle near origin and flared black horn aimed -Y."""
    mat_red = make_material(bpy, "ExtinguisherRed", "#d62828", roughness=0.34, metallic=0.24)
    mat_chrome = make_material(bpy, "ValveChrome", "#cbd5e1", roughness=0.26, metallic=0.88)
    mat_black = make_material(bpy, "HoseBlack", "#191d24", roughness=0.80)
    mat_white = make_material(bpy, "LabelWhite", "#f1f5f9", roughness=0.52)
    mat_yellow = make_material(bpy, "GaugeYellow", "#f5c518", roughness=0.38)

    # Cylinder sits slightly below grip (0,0,0), valve + squeeze lever at origin, horn aims straight -Y.
    # --- Pressurized Crimson Steel Cylinder ---
    bm_red = bmesh.new()
    add_lofted_rings(
        bm_red,
        [
            (0.0, 0.04, -0.44, 0.092, 0.092),
            (0.0, 0.04, -0.42, 0.104, 0.104),
            (0.0, 0.04, -0.06, 0.104, 0.104),
            (0.0, 0.04, 0.01, 0.086, 0.086),
            (0.0, 0.04, 0.048, 0.042, 0.042),
        ],
        segments=14,
        cap_bottom=True,
        cap_top=True,
    )
    new_mesh_object(bpy, "ExtinguisherTank", bm_red, mat_red)

    # --- Crisp White Instruction Label Band ---
    bm_white = bmesh.new()
    add_lofted_rings(
        bm_white,
        [
            (0.0, 0.04, -0.32, 0.1065, 0.1065),
            (0.0, 0.04, -0.14, 0.1065, 0.1065),
        ],
        segments=14,
        cap_bottom=True,
        cap_top=True,
    )
    new_mesh_object(bpy, "ExtinguisherLabel", bm_white, mat_white)

    # --- Chrome Valve Stem, Carry Handle & Squeeze Trigger ---
    bm_chrome = bmesh.new()
    add_cylinder_between(bm_chrome, (0.0, 0.04, 0.045), (0.0, 0.04, 0.115), 0.026, 0.024, segments=8)
    # Valve T-block
    add_box(bm_chrome, (0.042, 0.064, 0.038), (0.0, 0.032, 0.108))
    # Lower carry grip handle extending back (+Y)
    add_beam(bm_chrome, (0.0, 0.055, 0.094), (0.0, 0.175, 0.068), 0.022, 0.016)
    # Upper squeeze trigger lever
    add_beam(bm_chrome, (0.0, 0.045, 0.125), (0.0, 0.170, 0.158), 0.020, 0.014)
    # Safety pull-pin ring on side
    add_cylinder_between(bm_chrome, (0.022, 0.045, 0.112), (0.048, 0.045, 0.112), 0.012, 0.012, segments=8)
    new_mesh_object(bpy, "ExtinguisherValve", bm_chrome, mat_chrome)

    # --- Yellow Pressure Gauge Dial & Label Accent ---
    bm_yellow = bmesh.new()
    add_cylinder_between(bm_yellow, (-0.024, 0.035, 0.108), (-0.042, 0.035, 0.108), 0.020, 0.020, segments=10)
    add_lofted_rings(
        bm_yellow,
        [
            (0.0, 0.04, -0.155, 0.108, 0.108),
            (0.0, 0.04, -0.125, 0.108, 0.108),
        ],
        segments=14,
        cap_bottom=True,
        cap_top=True,
    )
    new_mesh_object(bpy, "ExtinguisherGauge", bm_yellow, mat_yellow)

    # --- Curved Black Discharge Hose, Base Bumper & Flared Cone Horn Aimed Forward (-Y) ---
    bm_black = bmesh.new()
    # Bottom plastic skirt
    add_lofted_rings(
        bm_black,
        [
            (0.0, 0.04, -0.455, 0.106, 0.106),
            (0.0, 0.04, -0.415, 0.108, 0.108),
        ],
        segments=14,
        cap_bottom=True,
        cap_top=False,
    )
    # Hose path curving forward from valve front to flared horn
    hose_pts = [
        (0.0, 0.002, 0.108),
        (0.0, -0.075, 0.102),
        (0.0, -0.150, 0.078),
        (0.0, -0.220, 0.068),
    ]
    for i in range(len(hose_pts) - 1):
        add_cylinder_between(bm_black, hose_pts[i], hose_pts[i + 1], 0.017, 0.017, segments=8)
    # Iconic flared conical discharge horn aimed straight along -Y
    add_cylinder_between(bm_black, (0.0, -0.215, 0.068), (0.0, -0.375, 0.068), 0.020, 0.054, segments=10)
    # Front rim collar on horn
    add_cylinder_between(bm_black, (0.0, -0.365, 0.068), (0.0, -0.380, 0.068), 0.056, 0.056, segments=10)
    new_mesh_object(bpy, "ExtinguisherHorn", bm_black, mat_black)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "sledgehammer")
    if variant == "sledgehammer":
        build_sledgehammer(bpy)
    elif variant == "shotgun":
        build_shotgun(bpy)
    elif variant == "blowtorch":
        build_blowtorch(bpy)
    elif variant == "spray-can":
        build_spray_can(bpy)
    elif variant == "pipe-bomb":
        build_pipe_bomb(bpy)
    elif variant == "extinguisher":
        build_extinguisher(bpy)
    else:
        raise ValueError(f"Unknown tools variant: {variant!r}")
