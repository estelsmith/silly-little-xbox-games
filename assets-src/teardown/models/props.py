"""Procedural Blender generators for Teardown interactive heist props.

Variants (via params["variant"]):
  - "propane-tank" : Explosive red cylindrical propane tank with hazard stripes & brass valve (1.15m)
  - "heist-target" : Industrial heist target server/login terminal with glowing yellow CRT (1.05m)
  - "alarm-box"    : Wall-mounted security alarm transponder box with glowing red strobe dome (0.52m)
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


def add_lofted_rings(
    bm: bmesh.types.BMesh,
    rings: list[tuple[float, float, float, float, float]],
    *,
    segments: int = 14,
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


def build_propane_tank(bpy: Any) -> None:
    """Explosive industrial red cylindrical propane tank seated flush on z = 0 (height 1.15m)."""
    mat_red = make_material(bpy, "PropaneRed", "#d62828", roughness=0.38, metallic=0.22)
    mat_white = make_material(bpy, "HazardWhite", "#f1f5f9", roughness=0.45)
    mat_yellow = make_material(bpy, "HazardYellow", "#f5c518", roughness=0.40)
    mat_collar = make_material(bpy, "TankCollarDark", "#262c36", roughness=0.62, metallic=0.55)
    mat_brass = make_material(bpy, "ValveBrass", "#d49b27", roughness=0.28, metallic=0.88)

    # --- Domed Red Pressure Vessel Cylinder ---
    bm_red = bmesh.new()
    add_lofted_rings(
        bm_red,
        [
            (0.0, 0.0, 0.08, 0.16, 0.16),
            (0.0, 0.0, 0.14, 0.23, 0.23),
            (0.0, 0.0, 0.22, 0.255, 0.255),
            (0.0, 0.0, 0.80, 0.255, 0.255),
            (0.0, 0.0, 0.89, 0.225, 0.225),
            (0.0, 0.0, 0.96, 0.145, 0.145),
            (0.0, 0.0, 0.99, 0.065, 0.065),
        ],
        segments=14,
        cap_bottom=True,
        cap_top=True,
    )
    # Center weld seam bead
    add_lofted_rings(
        bm_red,
        [
            (0.0, 0.0, 0.495, 0.264, 0.264),
            (0.0, 0.0, 0.515, 0.264, 0.264),
        ],
        segments=14,
        cap_bottom=True,
        cap_top=True,
    )
    new_mesh_object(bpy, "PropaneBody", bm_red, mat_red)

    # --- Crisp White Hazard Stripe Band ---
    bm_white = bmesh.new()
    add_lofted_rings(
        bm_white,
        [
            (0.0, 0.0, 0.56, 0.261, 0.261),
            (0.0, 0.0, 0.72, 0.261, 0.261),
        ],
        segments=14,
        cap_bottom=True,
        cap_top=True,
    )
    new_mesh_object(bpy, "PropaneWhiteStripe", bm_white, mat_white)

    # --- High-Vis Yellow Flammable Hazard Diamonds & Trim Band ---
    bm_yellow = bmesh.new()
    add_lofted_rings(
        bm_yellow,
        [
            (0.0, 0.0, 0.525, 0.262, 0.262),
            (0.0, 0.0, 0.560, 0.262, 0.262),
        ],
        segments=14,
        cap_bottom=True,
        cap_top=True,
    )
    # 4 rotated hazard diamond placards around tank circumference
    for ang in (0.0, math.pi * 0.5, math.pi, math.pi * 1.5):
        px = math.sin(ang) * 0.260
        py = -math.cos(ang) * 0.260
        add_box(bm_yellow, (0.11, 0.02, 0.11), (px, py, 0.64), (0.0, math.pi * 0.25, ang))
    new_mesh_object(bpy, "PropaneHazardMarks", bm_yellow, mat_yellow)

    # --- Heavy Dark-Steel Foot Ring (flush on z=0) & Protective Top Carry Shroud ---
    bm_collar = bmesh.new()
    # Base foot-ring resting cleanly at z = 0
    add_lofted_rings(
        bm_collar,
        [
            (0.0, 0.0, 0.00, 0.242, 0.242),
            (0.0, 0.0, 0.12, 0.240, 0.240),
            (0.0, 0.0, 0.12, 0.212, 0.212),
            (0.0, 0.0, 0.00, 0.212, 0.212),
        ],
        segments=14,
        cap_bottom=False,
        cap_top=False,
    )
    # Protective top collar posts + upper guard ring around valve
    add_lofted_rings(
        bm_collar,
        [
            (0.0, 0.0, 1.09, 0.150, 0.150),
            (0.0, 0.0, 1.15, 0.150, 0.150),
            (0.0, 0.0, 1.15, 0.126, 0.126),
            (0.0, 0.0, 1.09, 0.126, 0.126),
        ],
        segments=12,
        cap_bottom=False,
        cap_top=False,
    )
    for sx in (-0.132, 0.132):
        add_box(bm_collar, (0.032, 0.11, 0.17), (sx, 0.0, 1.02))
    new_mesh_object(bpy, "PropaneSteelCollars", bm_collar, mat_collar)

    # --- Brass Top Shutoff Valve & Handwheel ---
    bm_brass = bmesh.new()
    add_cylinder_between(bm_brass, (0.0, 0.0, 0.97), (0.0, 0.0, 1.08), 0.032, 0.028, segments=8)
    # Side outlet nozzle
    add_cylinder_between(bm_brass, (0.0, 0.0, 1.04), (0.0, -0.095, 1.04), 0.020, 0.018, segments=8)
    # Handwheel spokes & outer rim
    add_cylinder_between(bm_brass, (0.0, 0.0, 1.08), (0.0, 0.0, 1.125), 0.016, 0.016, segments=8)
    add_box(bm_brass, (0.14, 0.022, 0.018), (0.0, 0.0, 1.12))
    add_box(bm_brass, (0.022, 0.14, 0.018), (0.0, 0.0, 1.12))
    add_lofted_rings(
        bm_brass,
        [
            (0.0, 0.0, 1.108, 0.082, 0.082),
            (0.0, 0.0, 1.132, 0.082, 0.082),
            (0.0, 0.0, 1.132, 0.062, 0.062),
            (0.0, 0.0, 1.108, 0.062, 0.062),
        ],
        segments=10,
        cap_bottom=False,
        cap_top=False,
    )
    new_mesh_object(bpy, "PropaneBrassValve", bm_brass, mat_brass)


def build_heist_target(bpy: Any) -> None:
    """Industrial Teardown heist target server/login terminal seated flush on z = 0 (height 1.05m)."""
    mat_chassis = make_material(bpy, "TargetChassis", "#232b36", roughness=0.52, metallic=0.52)
    mat_yellow = make_material(bpy, "TargetYellow", "#f5c518", roughness=0.36, metallic=0.16)
    mat_steel = make_material(bpy, "SteelTrim", "#94a3b8", roughness=0.32, metallic=0.84)
    mat_screen = make_material(
        bpy, "ScreenGlow", "#fde047", roughness=0.18, emission_hex="#facc15", emission_strength=1.45
    )
    mat_cyan = make_material(
        bpy, "LedCyan", "#38bdf8", roughness=0.20, emission_hex="#38bdf8", emission_strength=1.35
    )
    mat_cable = make_material(bpy, "CableRed", "#e63946", roughness=0.45)

    # Front faces -Y. Total height ~1.05m.
    # --- Dark-Slate Armored Server Pedestal & Sloped CRT Monitor Housing ---
    bm_cab = bmesh.new()
    # 4 heavy rubber corner bumper feet flush on z = 0
    for fx in (-0.31, 0.31):
        for fy in (-0.23, 0.23):
            add_box(bm_cab, (0.10, 0.10, 0.06), (fx, fy, 0.03))
    # Lower server rack base cabinet
    add_box(bm_cab, (0.72, 0.56, 0.56), (0.0, 0.0, 0.34))
    # Angled control deck lip protruding forward (-Y)
    add_box(bm_cab, (0.68, 0.24, 0.12), (0.0, -0.26, 0.62), (0.28, 0.0, 0.0))
    # Upper CRT / data terminal hood
    add_box(bm_cab, (0.66, 0.44, 0.36), (0.0, 0.04, 0.80))
    # Recessed screen bezel shroud facing -Y
    add_box(bm_cab, (0.66, 0.10, 0.05), (0.0, -0.20, 0.96))
    add_box(bm_cab, (0.66, 0.10, 0.05), (0.0, -0.20, 0.66))
    add_box(bm_cab, (0.05, 0.10, 0.35), (-0.305, -0.20, 0.81))
    add_box(bm_cab, (0.05, 0.10, 0.35), (0.305, -0.20, 0.81))
    new_mesh_object(bpy, "TargetChassis", bm_cab, mat_chassis)

    # --- High-Vis Safety-Yellow Armored Frame & Heavy Carry Handles ---
    bm_yellow = bmesh.new()
    # Corner bumper guards
    for sx in (-0.36, 0.36):
        add_box(bm_yellow, (0.06, 0.60, 0.09), (sx, 0.0, 0.09))
        add_box(bm_yellow, (0.06, 0.60, 0.09), (sx, 0.0, 0.58))
        # Chunky side carry handles so it looks stealable!
        add_box(bm_yellow, (0.06, 0.32, 0.05), (sx * 1.14, 0.0, 0.46))
        add_box(bm_yellow, (0.08, 0.05, 0.05), (sx * 1.06, -0.14, 0.46))
        add_box(bm_yellow, (0.08, 0.05, 0.05), (sx * 1.06, 0.14, 0.46))
    # Top yellow highlight stripe crown
    add_box(bm_yellow, (0.70, 0.48, 0.055), (0.0, 0.04, 0.995))
    new_mesh_object(bpy, "TargetYellowFrame", bm_yellow, mat_yellow)

    # --- Brushed Steel Server Rack Louvers, Keypad & Antenna Mast ---
    bm_steel = bmesh.new()
    # Lower front server drive bay rails
    for gz in (0.18, 0.28, 0.38, 0.48):
        add_box(bm_steel, (0.56, 0.04, 0.05), (0.0, -0.285, gz))
    # Tactile keypad block on angled deck
    add_box(bm_steel, (0.48, 0.14, 0.03), (0.0, -0.27, 0.68), (0.28, 0.0, 0.0))
    # Top data transceiver stub mast
    add_cylinder_between(bm_steel, (0.22, 0.10, 1.00), (0.22, 0.10, 1.05), 0.032, 0.026, segments=8)
    add_cylinder_between(bm_steel, (-0.22, 0.10, 1.00), (-0.22, 0.10, 1.05), 0.032, 0.026, segments=8)
    new_mesh_object(bpy, "TargetSteelTrim", bm_steel, mat_steel)

    # --- Glowing Amber-Yellow CRT Terminal Screen ---
    bm_screen = bmesh.new()
    add_box(bm_screen, (0.54, 0.04, 0.25), (0.0, -0.175, 0.81))
    # Top beacon strip so target reads clearly even from rear/side!
    add_box(bm_screen, (0.42, 0.12, 0.04), (0.0, 0.04, 1.03))
    new_mesh_object(bpy, "TargetScreenGlow", bm_screen, mat_screen)

    # --- Glowing Cyan Server Status LEDs ---
    bm_cyan = bmesh.new()
    for sx in (-0.22, -0.14, -0.06):
        add_box(bm_cyan, (0.04, 0.04, 0.024), (sx, -0.30, 0.48))
    add_box(bm_cyan, (0.42, 0.04, 0.03), (0.0, 0.27, 0.82))
    new_mesh_object(bpy, "TargetStatusLeds", bm_cyan, mat_cyan)

    # --- Red Security Alarm Wire Terminal Port ---
    bm_cable = bmesh.new()
    add_cylinder_between(bm_cable, (0.24, -0.26, 0.48), (0.24, -0.31, 0.48), 0.026, 0.024, segments=8)
    add_box(bm_cable, (0.09, 0.06, 0.06), (0.28, 0.27, 0.56))
    new_mesh_object(bpy, "TargetAlarmPort", bm_cable, mat_cable)


def build_alarm_box(bpy: Any) -> None:
    """Wall-mounted security alarm transponder box centered at origin, front strobe facing -Y (0.52m)."""
    mat_housing = make_material(bpy, "AlarmHousing", "#252d38", roughness=0.50, metallic=0.55)
    mat_yellow = make_material(bpy, "AlarmTrimYellow", "#f5c518", roughness=0.40)
    mat_metal = make_material(bpy, "AlarmMetal", "#94a3b8", roughness=0.32, metallic=0.84)
    mat_strobe = make_material(
        bpy, "StrobeRedGlow", "#ef4444", roughness=0.16, emission_hex="#ff2626", emission_strength=2.0
    )
    mat_wire = make_material(bpy, "WireDark", "#151920", roughness=0.82)

    # Centered cleanly around (0, 0, 0), height ~0.52m (z from -0.26 to +0.26).
    # --- Dark-Slate Junction Box Housing & Mounting Plate ---
    bm_house = bmesh.new()
    # Main steel enclosure
    add_box(bm_house, (0.38, 0.18, 0.40), (0.0, 0.0, 0.0))
    # Rear wall-mounting plate flanges (+Y)
    add_box(bm_house, (0.46, 0.04, 0.44), (0.0, 0.09, 0.0))
    # Strobe lamp collar base on front (-Y)
    add_cylinder_between(bm_house, (0.0, -0.08, 0.07), (0.0, -0.125, 0.07), 0.095, 0.088, segments=10)
    new_mesh_object(bpy, "AlarmBoxHousing", bm_house, mat_housing)

    # --- Safety-Yellow Hazard Perimeter Bezel ---
    bm_yellow = bmesh.new()
    add_box(bm_yellow, (0.40, 0.04, 0.045), (0.0, -0.09, 0.185))
    add_box(bm_yellow, (0.40, 0.04, 0.045), (0.0, -0.09, -0.185))
    add_box(bm_yellow, (0.04, 0.04, 0.40), (-0.18, -0.09, 0.0))
    add_box(bm_yellow, (0.04, 0.04, 0.40), (0.18, -0.09, 0.0))
    new_mesh_object(bpy, "AlarmHazardBezel", bm_yellow, mat_yellow)

    # --- Metallic Siren Speaker Louvers, Top Antenna & Conduit Stubs ---
    bm_metal = bmesh.new()
    # Klaxon speaker louvers below strobe dome
    for lz in (-0.06, -0.10, -0.14):
        add_box(bm_metal, (0.24, 0.035, 0.022), (0.0, -0.095, lz))
    # Top short radio transponder antenna (brings total Z height to ~0.52m)
    add_cylinder_between(bm_metal, (0.11, 0.02, 0.20), (0.11, 0.02, 0.26), 0.016, 0.012, segments=8)
    # 4 corner mounting bolts
    for bx in (-0.20, 0.20):
        for bz in (-0.18, 0.18):
            add_cylinder_between(bm_metal, (bx, 0.06, bz), (bx, 0.11, bz), 0.016, 0.016, segments=6)
    new_mesh_object(bpy, "AlarmMetalParts", bm_metal, mat_metal)

    # --- Glowing Faceted Crimson Strobe Beacon Dome (Front -Y) ---
    bm_strobe = bmesh.new()
    add_cylinder_between(bm_strobe, (0.0, -0.12, 0.07), (0.0, -0.20, 0.07), 0.082, 0.066, segments=10)
    add_cylinder_between(bm_strobe, (0.0, -0.20, 0.07), (0.0, -0.23, 0.07), 0.066, 0.036, segments=10)
    new_mesh_object(bpy, "AlarmStrobeDome", bm_strobe, mat_strobe)

    # --- Dark Conduit Wire Stubs Exiting Bottom ---
    bm_wire = bmesh.new()
    add_cylinder_between(bm_wire, (-0.09, 0.0, -0.20), (-0.09, 0.0, -0.26), 0.020, 0.020, segments=8)
    add_cylinder_between(bm_wire, (0.09, 0.0, -0.20), (0.09, 0.0, -0.26), 0.020, 0.020, segments=8)
    new_mesh_object(bpy, "AlarmConduits", bm_wire, mat_wire)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "propane-tank")
    if variant == "propane-tank":
        build_propane_tank(bpy)
    elif variant == "heist-target":
        build_heist_target(bpy)
    elif variant == "alarm-box":
        build_alarm_box(bpy)
    else:
        raise ValueError(f"Unknown props variant: {variant!r}")
