"""Procedural Blender generators for Schedule I Hyland Point town props & patrol vehicle.

Variants (via params["variant"]):
  - "cuke-machine"   : Glowing orange-and-white Cuke vending machine in dark-charcoal cabinet
                       with embossed soda-can silhouette panel, button strip, and pickup chute
  - "atm-kiosk"      : Street ATM terminal in slate housing topped with glowing royal-blue ATM
                       awning, cyan display, silver keypad, green card LED, and cash dispenser
  - "police-cruiser" : Stylized low-poly Hyland Point POLICE patrol SUV: matte-black body with
                       white doors/roof, front push-bar, twin red/blue roof lightbar, headlights,
                       tinted windows, and 4 dark wheels flush on z=0
  - "dumpster"       : Forest-green steel commercial alley dumpster with ribbed side walls,
                       forklift pockets, and sloped black dual flip lids
  - "pine-tree"      : Pacific Northwest stylized conifer: tapered bark-brown trunk + 4 tiered
                       jagged low-poly dark evergreen cone skirts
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


def add_cylinder_between(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float,
    segments: int = 10,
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


def build_cuke_machine(bpy: Any) -> None:
    """Iconic glowing orange-and-white Cuke vending machine in dark-charcoal cabinet
    with embossed soda-can silhouette panel, button strip, and recessed black pickup chute."""
    mat_cabinet = make_material(bpy, "CukeCabinetDark", "#1c2026", roughness=0.52, metallic=0.35)
    mat_orange = make_material(
        bpy,
        "CukeOrangeGlow",
        "#f97316",
        roughness=0.28,
        emission_hex="#ea580c",
        emission_strength=0.75,
    )
    mat_white = make_material(
        bpy,
        "CukeCreamWhite",
        "#fff7ed",
        roughness=0.30,
        emission_hex="#fff7ed",
        emission_strength=0.75,
    )
    mat_can = make_material(
        bpy,
        "CukeCanGold",
        "#c2410c",
        roughness=0.25,
        metallic=0.38,
        emission_hex="#ea580c",
        emission_strength=0.35,
    )
    mat_chute = make_material(bpy, "CukeBlackChute", "#0b0d10", roughness=0.75, metallic=0.2)

    w = 1.02
    d = 0.78
    h = 1.92

    # --- Dark Charcoal Vending Cabinet + Base Feet ---
    bm_cab = bmesh.new()
    # 4 short leveling feet flush at z = 0
    for fx in (-0.42, 0.42):
        for fy in (-0.30, 0.30):
            add_box(bm_cab, (0.09, 0.09, 0.05), (fx, fy, 0.025))
    # Main cabinet shell
    add_box(bm_cab, (w, d, h - 0.05), (0.0, 0.0, 0.05 + (h - 0.05) * 0.5))
    # Front bezel molding frame around front face (-Y)
    fy_front = -d * 0.5
    add_box(bm_cab, (w + 0.03, 0.04, 0.05), (0.0, fy_front - 0.01, h - 0.025))
    add_box(bm_cab, (w + 0.03, 0.04, 0.05), (0.0, fy_front - 0.01, 0.075))
    add_box(bm_cab, (0.05, 0.04, h - 0.05), (-w * 0.5 + 0.01, fy_front - 0.01, 0.05 + (h - 0.05) * 0.5))
    add_box(bm_cab, (0.05, 0.04, h - 0.05), (w * 0.5 - 0.01, fy_front - 0.01, 0.05 + (h - 0.05) * 0.5))
    # Right-side coin/button recessed panel frame
    add_box(bm_cab, (0.22, 0.05, 0.92), (0.32, fy_front - 0.015, 1.18))
    new_mesh_object(bpy, "CukeCabinet", bm_cab, mat_cabinet)

    # --- Glowing Orange Marquee Backlit Front Panel ---
    bm_orange = bmesh.new()
    # Tall backlit marquee panel (left 70% of front face)
    add_box(bm_orange, (0.64, 0.028, 1.66), (-0.12, fy_front - 0.012, 1.02))
    # Right top header strip above buttons
    add_box(bm_orange, (0.20, 0.024, 0.24), (0.32, fy_front - 0.012, 1.74))
    new_mesh_object(bpy, "CukeBacklight", bm_orange, mat_orange)

    # --- Embossed Giant Cylindrical Soda-Can Silhouette on Front Panel ---
    bm_can = bmesh.new()
    can_x = -0.14
    can_y = fy_front - 0.022
    # Sculpted flattened soda can with tapered shoulders & rims
    add_lofted_rings(
        bm_can,
        [
            (can_x, can_y, 0.64, 0.145, 0.030),
            (can_x, can_y, 0.70, 0.178, 0.044),
            (can_x, can_y, 1.32, 0.178, 0.044),
            (can_x, can_y, 1.38, 0.142, 0.030),
            (can_x, can_y, 1.40, 0.150, 0.032),
        ],
        segments=10,
        cap_bottom=True,
        cap_top=True,
    )
    new_mesh_object(bpy, "CukeCanEmblem", bm_can, mat_can)

    # --- Crisp Cream-White Brand Bars & Glowing Selection Buttons ---
    bm_white = bmesh.new()
    # Top bold "CUKE" stylized horizontal logo bar
    add_box(bm_white, (0.50, 0.022, 0.12), (-0.12, fy_front - 0.030, 1.66))
    # Metallic/white can top rim & diagonal label ribbon across embossed can
    add_box(bm_white, (0.38, 0.018, 0.095), (can_x, can_y - 0.044, 1.02), (0.0, -0.32, 0.0))
    add_box(bm_white, (0.24, 0.016, 0.028), (can_x, can_y - 0.028, 1.40))
    # Bottom tagline strip
    add_box(bm_white, (0.48, 0.018, 0.045), (-0.12, fy_front - 0.028, 0.28))
    # 5 illuminated flavor selection buttons down the right column
    for i in range(5):
        bz = 1.48 - i * 0.11
        add_box(bm_white, (0.14, 0.024, 0.064), (0.32, fy_front - 0.042, bz))
    # Bill acceptor illuminated slot
    add_box(bm_white, (0.12, 0.022, 0.036), (0.32, fy_front - 0.042, 0.86))
    new_mesh_object(bpy, "CukeBrandDetails", bm_white, mat_white)

    # --- Recessed Black Pickup Chute & Coin Return ---
    bm_chute = bmesh.new()
    add_box(bm_chute, (0.52, 0.04, 0.24), (-0.10, fy_front - 0.025, 0.44))
    # Recessed push flap inside chute
    add_box(bm_chute, (0.46, 0.02, 0.14), (-0.10, fy_front - 0.038, 0.48), (0.20, 0.0, 0.0))
    # Coin return box
    add_box(bm_chute, (0.08, 0.03, 0.08), (0.32, fy_front - 0.042, 0.64))
    new_mesh_object(bpy, "CukePickupChute", bm_chute, mat_chute)


def build_atm_kiosk(bpy: Any) -> None:
    """Street ATM terminal in slate housing topped with glowing royal-blue ATM awning,
    bright cyan display, silver keypad, green card slot LED, and cash dispenser."""
    mat_slate = make_material(bpy, "AtmSlateHousing", "#334155", roughness=0.48, metallic=0.35)
    mat_blue = make_material(
        bpy,
        "AtmRoyalBlueAwning",
        "#1e64c8",
        roughness=0.30,
        emission_hex="#2563eb",
        emission_strength=1.25,
    )
    mat_screen = make_material(
        bpy,
        "AtmCyanScreen",
        "#38bdf8",
        roughness=0.18,
        emission_hex="#38bdf8",
        emission_strength=2.2,
    )
    mat_silver = make_material(bpy, "AtmSilverKeypad", "#cbd5e1", roughness=0.28, metallic=0.82)
    mat_green = make_material(
        bpy,
        "AtmGreenCardLed",
        "#22c55e",
        roughness=0.25,
        emission_hex="#22c55e",
        emission_strength=2.6,
    )

    # --- Slate Body Pedestal, Recessed Hood & Cash Dispenser Housing ---
    bm_slate = bmesh.new()
    # Heavy plinth base seated at z=0
    add_box(bm_slate, (0.84, 0.72, 0.12), (0.0, 0.0, 0.06))
    # Lower safe vault cabinet
    add_box(bm_slate, (0.76, 0.64, 0.78), (0.0, 0.02, 0.51))
    # Upper recessed console body
    add_box(bm_slate, (0.76, 0.54, 0.56), (0.0, 0.07, 1.18))
    # Privacy side wings flanking screen
    add_box(bm_slate, (0.06, 0.24, 0.52), (-0.35, -0.22, 1.18))
    add_box(bm_slate, (0.06, 0.24, 0.52), (0.35, -0.22, 1.18))
    # Angled keypad deck shelf sticking forward (-Y)
    add_box(bm_slate, (0.72, 0.24, 0.08), (0.0, -0.22, 0.90), (-0.28, 0.0, 0.0))
    # Cash dispenser slot bezel
    add_box(bm_slate, (0.36, 0.04, 0.09), (-0.08, -0.31, 0.68))
    new_mesh_object(bpy, "AtmHousing", bm_slate, mat_slate)

    # --- Glowing Royal-Blue ATM Top Awning & Front Accent ---
    bm_blue = bmesh.new()
    add_box(bm_blue, (0.82, 0.68, 0.24), (0.0, -0.02, 1.56))
    # Slanted forward visor overhang
    add_box(bm_blue, (0.82, 0.18, 0.20), (0.0, -0.34, 1.54), (-0.22, 0.0, 0.0))
    # Lower vertical accent stripe
    add_box(bm_blue, (0.66, 0.02, 0.34), (0.0, -0.305, 0.34))
    new_mesh_object(bpy, "AtmBlueAwning", bm_blue, mat_blue)

    # --- Bright Cyan Illuminated Display Screen ---
    bm_screen = bmesh.new()
    add_box(bm_screen, (0.44, 0.026, 0.32), (-0.06, -0.205, 1.20), (-0.12, 0.0, 0.0))
    # Glowing "ATM" emblem bar on blue awning front
    add_box(bm_screen, (0.48, 0.024, 0.085), (0.0, -0.435, 1.55), (-0.22, 0.0, 0.0))
    new_mesh_object(bpy, "AtmScreen", bm_screen, mat_screen)

    # --- Silver Metallic Keypad, Function Keys & Receipt/Cash Plates ---
    bm_silver = bmesh.new()
    # Angled numeric keypad grid plate
    add_box(bm_silver, (0.28, 0.16, 0.024), (-0.06, -0.24, 0.945), (-0.28, 0.0, 0.0))
    # Tactile key rows
    for row in range(3):
        for col in range(3):
            add_box(
                bm_silver,
                (0.045, 0.032, 0.016),
                (-0.14 + col * 0.08, -0.28 + row * 0.044, 0.952 + row * 0.012),
                (-0.28, 0.0, 0.0),
            )
    # Screen side selection buttons
    for bz in (1.10, 1.18, 1.26):
        add_box(bm_silver, (0.032, 0.024, 0.034), (-0.31, -0.21, bz))
        add_box(bm_silver, (0.032, 0.024, 0.034), (0.19, -0.21, bz))
    # Cash slot metal lip & receipt slot
    add_box(bm_silver, (0.30, 0.028, 0.032), (-0.08, -0.33, 0.68))
    add_box(bm_silver, (0.12, 0.024, 0.026), (0.24, -0.21, 1.24))
    new_mesh_object(bpy, "AtmSilverHardware", bm_silver, mat_silver)

    # --- Glowing Green Card Slot Bezel & Confirm Key ---
    bm_green = bmesh.new()
    add_box(bm_green, (0.10, 0.036, 0.068), (0.24, -0.215, 1.12))
    add_box(bm_green, (0.065, 0.042, 0.020), (0.16, -0.24, 0.955), (-0.28, 0.0, 0.0))
    new_mesh_object(bpy, "AtmGreenCardLed", bm_green, mat_green)


def build_police_cruiser(bpy: Any) -> None:
    """Stylized low-poly Hyland Point POLICE patrol SUV: matte-black body with white
    doors/roof, heavy front push-bar, roof twin red/blue lightbar, warm headlights,
    tinted windows, and 4 dark wheels flush on z=0. Front faces -Y."""
    mat_black = make_material(bpy, "CruiserMatteBlack", "#181c22", roughness=0.45, metallic=0.25)
    mat_white = make_material(bpy, "CruiserWhitePanels", "#f1f5f9", roughness=0.35, metallic=0.15)
    mat_glass = make_material(bpy, "CruiserTintedGlass", "#1e293b", roughness=0.12, metallic=0.35)
    mat_tire = make_material(bpy, "CruiserTireRubber", "#111317", roughness=0.88)
    mat_red = make_material(
        bpy,
        "CruiserRedBeacon",
        "#ef4444",
        roughness=0.2,
        emission_hex="#ef4444",
        emission_strength=3.2,
    )
    mat_blue = make_material(
        bpy,
        "CruiserBlueBeacon",
        "#3b82f6",
        roughness=0.2,
        emission_hex="#3b82f6",
        emission_strength=3.2,
    )
    mat_headlight = make_material(
        bpy,
        "CruiserHeadlights",
        "#fef08a",
        roughness=0.18,
        emission_hex="#fef08a",
        emission_strength=2.6,
    )

    wheel_r = 0.38
    wheel_z = wheel_r  # flush on z = 0
    front_y = -1.42
    rear_y = 1.38

    # --- Matte-Black SUV Body (Front Clip, Rear Quarter, Bumpers, Push-Bar, Mirrors) ---
    bm_black = bmesh.new()
    # Lower chassis floor pan
    add_box(bm_black, (1.84, 4.24, 0.24), (0.0, 0.0, 0.48))
    # Front hood & engine bay (-Y)
    add_box(bm_black, (1.88, 1.36, 0.56), (0.0, -1.42, 0.84))
    # Sloped front hood cap
    add_box(bm_black, (1.76, 1.18, 0.12), (0.0, -1.36, 1.13), (0.07, 0.0, 0.0))
    # Rear cargo quarter panels & tailgate (+Y)
    add_box(bm_black, (1.88, 1.38, 0.62), (0.0, 1.42, 0.87))
    # Upper rear pillar framing
    add_box(bm_black, (1.72, 1.12, 0.56), (0.0, 1.38, 1.44))
    # Heavy front bumper + signature Police Push-Bar ramming guard (-Y)
    add_box(bm_black, (1.96, 0.24, 0.28), (0.0, -2.14, 0.54))
    # Push-bar vertical uprights
    for px in (-0.42, 0.42):
        add_box(bm_black, (0.08, 0.14, 0.62), (px, -2.26, 0.78), (-0.12, 0.0, 0.0))
    # Push-bar horizontal cross-rails
    add_box(bm_black, (0.94, 0.08, 0.08), (0.0, -2.30, 0.96))
    add_box(bm_black, (0.94, 0.08, 0.08), (0.0, -2.28, 0.68))
    # Rear bumper
    add_box(bm_black, (1.94, 0.20, 0.26), (0.0, 2.12, 0.54))
    # Flared wheel arch eyebrows
    for wy in (front_y, rear_y):
        for sx in (-0.95, 0.95):
            add_box(bm_black, (0.12, 0.88, 0.12), (sx, wy, 0.84))
    # Side mirrors
    for sx in (-1.02, 1.02):
        add_box(bm_black, (0.18, 0.12, 0.12), (sx, -0.68, 1.24))
    # Roof lightbar central housing mount
    add_box(bm_black, (0.28, 0.28, 0.14), (0.0, -0.08, 1.84))
    new_mesh_object(bpy, "CruiserBlackBody", bm_black, mat_black)

    # --- Crisp White Police Doors, Roof Cap & Side Stripes ---
    bm_white = bmesh.new()
    # Center cabin white doors section (both sides)
    add_box(bm_white, (1.90, 1.62, 0.62), (0.0, -0.02, 0.87))
    # Cabin A/B/C roof pillars & full white roof panel
    add_box(bm_white, (1.70, 2.68, 0.12), (0.0, 0.46, 1.72))
    # White pillar strips flanking cabin doors
    for sx in (-0.82, 0.82):
        add_box(bm_white, (0.08, 0.12, 0.56), (sx, -0.76, 1.42), (-0.28, 0.0, 0.0))
        add_box(bm_white, (0.08, 0.12, 0.56), (sx, 0.04, 1.44))
        add_box(bm_white, (0.08, 0.12, 0.56), (sx, 0.78, 1.44))
    # Crisp white "POLICE" accent stripe along rear fender sides
    add_box(bm_white, (1.92, 1.10, 0.10), (0.0, 1.42, 0.86))
    # Silver/white grille badge, license plate & steel wheel hubcaps
    add_box(bm_white, (0.36, 0.04, 0.16), (0.0, 2.22, 0.76))
    add_box(bm_white, (0.64, 0.04, 0.14), (0.0, -2.11, 0.94))
    for wy in (front_y, rear_y):
        for sx in (-1.045, 1.045):
            add_cylinder_between(
                bm_white,
                (sx - 0.015, wy, wheel_z),
                (sx + 0.015, wy, wheel_z),
                0.18,
                0.18,
                segments=8,
            )
    new_mesh_object(bpy, "CruiserWhiteDoors", bm_white, mat_white)

    # --- Tinted Windshield, Side & Rear Windows ---
    bm_glass = bmesh.new()
    # Raked front windshield (-Y)
    add_box(bm_glass, (1.58, 0.12, 0.56), (0.0, -0.78, 1.41), (-0.34, 0.0, 0.0))
    # Cabin side windows block
    add_box(bm_glass, (1.66, 2.38, 0.46), (0.0, 0.42, 1.44))
    # Rear tailgate glass (+Y)
    add_box(bm_glass, (1.48, 0.10, 0.44), (0.0, 1.96, 1.44), (0.16, 0.0, 0.0))
    new_mesh_object(bpy, "CruiserWindows", bm_glass, mat_glass)

    # --- 4 Chunky Dark Rubber Wheels Seated Flush on z=0 ---
    bm_tire = bmesh.new()
    for wy in (front_y, rear_y):
        for wx in (-0.90, 0.90):
            add_cylinder_between(
                bm_tire,
                (wx - 0.14, wy, wheel_z),
                (wx + 0.14, wy, wheel_z),
                wheel_r,
                wheel_r,
                segments=12,
            )
    new_mesh_object(bpy, "CruiserWheels", bm_tire, mat_tire)

    # --- Twin Red/Blue Roof Lightbar + Red Taillights ---
    bm_red = bmesh.new()
    # Left roof lightbar pod (Red)
    add_box(bm_red, (0.52, 0.24, 0.13), (-0.38, -0.08, 1.85))
    # Rear taillights (+Y)
    for sx in (-0.72, 0.72):
        add_box(bm_red, (0.34, 0.08, 0.18), (sx, 2.12, 0.94))
    new_mesh_object(bpy, "CruiserRedLights", bm_red, mat_red)

    bm_blue = bmesh.new()
    # Right roof lightbar pod (Blue)
    add_box(bm_blue, (0.52, 0.24, 0.13), (0.38, -0.08, 1.85))
    # Front grille interceptor blue strobes
    add_box(bm_blue, (0.16, 0.06, 0.08), (0.24, -2.14, 0.88))
    add_box(bm_blue, (0.16, 0.06, 0.08), (-0.24, -2.14, 0.88))
    new_mesh_object(bpy, "CruiserBlueLights", bm_blue, mat_blue)

    # --- Warm Headlights ---
    bm_head = bmesh.new()
    for sx in (-0.68, 0.68):
        add_box(bm_head, (0.38, 0.08, 0.18), (sx, -2.11, 0.92))
    new_mesh_object(bpy, "CruiserHeadlights", bm_head, mat_headlight)


def build_dumpster(bpy: Any) -> None:
    """Forest-green steel commercial alley dumpster with ribbed side walls,
    side forklift pockets, and sloped black dual flip lids."""
    mat_green = make_material(bpy, "DumpsterForestGreen", "#1e4d2b", roughness=0.62, metallic=0.25)
    mat_lid = make_material(bpy, "DumpsterBlackLid", "#1c1f24", roughness=0.58, metallic=0.12)
    mat_trim = make_material(bpy, "DumpsterDarkSteel", "#14331d", roughness=0.68, metallic=0.35)

    w = 1.92
    d = 1.24

    # --- Sloped Trapezoidal Forest-Green Steel Bin ---
    bm_green = bmesh.new()
    # Build sloped-top body manually (front -Y lower at 0.96m, rear +Y higher at 1.20m)
    tmp = bmesh.new()
    hw = w * 0.5
    hd = d * 0.5
    z0 = 0.08
    zf = 0.96
    zr = 1.18
    # Bottom ring slightly narrower than top rim
    v = [
        tmp.verts.new((-hw * 0.94, -hd * 0.92, z0)),
        tmp.verts.new((hw * 0.94, -hd * 0.92, z0)),
        tmp.verts.new((hw * 0.94, hd * 0.92, z0)),
        tmp.verts.new((-hw * 0.94, hd * 0.92, z0)),
        tmp.verts.new((-hw, -hd, zf)),
        tmp.verts.new((hw, -hd, zf)),
        tmp.verts.new((hw, hd, zr)),
        tmp.verts.new((-hw, hd, zr)),
    ]
    tmp.faces.new([v[3], v[2], v[1], v[0]])
    tmp.faces.new([v[4], v[5], v[6], v[7]])
    tmp.faces.new([v[0], v[1], v[5], v[4]])
    tmp.faces.new([v[1], v[2], v[6], v[5]])
    tmp.faces.new([v[2], v[3], v[7], v[6]])
    tmp.faces.new([v[3], v[0], v[4], v[7]])
    merge_tmp(bm_green, tmp)

    # Ribbed vertical reinforcement gussets on front & back walls
    for rx in (-0.64, -0.22, 0.22, 0.64):
        add_box(bm_green, (0.075, 0.055, 0.80), (rx, -hd + 0.01, 0.52))
        add_box(bm_green, (0.075, 0.055, 0.98), (rx, hd - 0.01, 0.62))
    # Horizontal top bumper rail around perimeter
    add_box(bm_green, (w + 0.08, 0.07, 0.07), (0.0, -hd, zf - 0.02))
    add_box(bm_green, (w + 0.08, 0.07, 0.07), (0.0, hd, zr - 0.02))
    new_mesh_object(bpy, "DumpsterBody", bm_green, mat_green)

    # --- Forklift Side Sleeves & Heavy Skids (seated flush at z=0) ---
    bm_trim = bmesh.new()
    # Bottom steel runners
    for sx in (-0.72, 0.72):
        add_box(bm_trim, (0.14, d * 0.86, 0.08), (sx, 0.0, 0.04))
    # Side forklift pocket channels
    for sx in (-hw - 0.06, hw + 0.06):
        add_box(bm_trim, (0.12, 0.92, 0.16), (sx, 0.02, 0.56))
        # Side corner vertical bumpers
        add_box(bm_trim, (0.06, 0.08, 0.86), (sx * 0.96, -hd + 0.06, 0.52))
        add_box(bm_trim, (0.06, 0.08, 1.04), (sx * 0.96, hd - 0.06, 0.62))
    new_mesh_object(bpy, "DumpsterForkliftPockets", bm_trim, mat_trim)

    # --- Dual Sloped Black Plastic Flip Lids ---
    bm_lid = bmesh.new()
    slope_angle = math.atan2(zr - zf, d)
    lid_z = (zf + zr) * 0.5 + 0.042
    lid_len = math.hypot(d + 0.08, zr - zf)
    for lx in (-0.48, 0.48):
        add_box(bm_lid, (0.90, lid_len, 0.055), (lx, 0.0, lid_z), (slope_angle, 0.0, 0.0))
        # Molded lid strengthening ridges
        for rx in (-0.24, 0.0, 0.24):
            add_box(
                bm_lid,
                (0.08, lid_len * 0.82, 0.025),
                (lx + rx, 0.0, lid_z + 0.032),
                (slope_angle, 0.0, 0.0),
            )
    # Rear hinge rod
    add_box(bm_lid, (w + 0.06, 0.06, 0.06), (0.0, hd + 0.02, zr + 0.02))
    new_mesh_object(bpy, "DumpsterLids", bm_lid, mat_lid)


def add_jagged_pine_tier(
    bm: bmesh.types.BMesh,
    z_bot: float,
    z_top: float,
    r_bot: float,
    r_top: float,
    segments: int = 10,
    angle_offset: float = 0.0,
    jag: float = 0.22,
) -> None:
    """Create a stylized alternating-tooth conifer skirt cone."""
    tmp = bmesh.new()
    bot_verts: list[Any] = []
    top_verts: list[Any] = []
    for i in range(segments):
        ang = angle_offset + (2.0 * math.pi * i) / segments
        rad_scale = 1.0 + jag if i % 2 == 0 else 1.0 - jag * 0.65
        z_drop = -0.14 if i % 2 == 0 else 0.10
        bot_verts.append(
            tmp.verts.new(
                (math.cos(ang) * r_bot * rad_scale, math.sin(ang) * r_bot * rad_scale, z_bot + z_drop)
            )
        )
        if r_top > 0.01:
            top_verts.append(
                tmp.verts.new((math.cos(ang) * r_top, math.sin(ang) * r_top, z_top))
            )

    if r_top <= 0.01:
        apex = tmp.verts.new((0.0, 0.0, z_top))
        for i in range(segments):
            ni = (i + 1) % segments
            tmp.faces.new([bot_verts[i], bot_verts[ni], apex])
    else:
        for i in range(segments):
            ni = (i + 1) % segments
            tmp.faces.new([bot_verts[i], bot_verts[ni], top_verts[ni], top_verts[i]])
        c_top = tmp.verts.new((0.0, 0.0, z_top))
        for i in range(segments):
            ni = (i + 1) % segments
            tmp.faces.new([top_verts[i], top_verts[ni], c_top])

    c_bot = tmp.verts.new((0.0, 0.0, z_bot + 0.12))
    for i in range(segments):
        ni = (i + 1) % segments
        tmp.faces.new([bot_verts[ni], bot_verts[i], c_bot])

    merge_tmp(bm, tmp)


def build_pine_tree(bpy: Any) -> None:
    """Pacific Northwest stylized conifer: tapered bark-brown trunk + 4 tiered jagged
    low-poly dark evergreen cone skirts."""
    mat_trunk = make_material(bpy, "PineBarkBrown", "#4a3222", roughness=0.86)
    mat_dark = make_material(bpy, "PineEvergreenDark", "#1f4d2c", roughness=0.72)
    mat_mid = make_material(bpy, "PineEvergreenMid", "#2c6338", roughness=0.68)

    # --- Tapered Bark-Brown Trunk with Root Flare ---
    bm_trunk = bmesh.new()
    add_lofted_rings(
        bm_trunk,
        [
            (0.0, 0.0, 0.00, 0.36, 0.36),
            (0.0, 0.0, 0.45, 0.26, 0.26),
            (0.0, 0.0, 2.20, 0.20, 0.20),
            (0.0, 0.0, 4.40, 0.12, 0.12),
            (0.0, 0.0, 5.60, 0.05, 0.05),
        ],
        segments=7,
        cap_bottom=True,
        cap_top=True,
    )
    new_mesh_object(bpy, "PineTrunk", bm_trunk, mat_trunk)

    # --- 4 Tiered Jagged Evergreen Cone Skirts (alternating rich Pacific NW greens) ---
    bm_dark = bmesh.new()
    bm_mid = bmesh.new()

    # Tier 1 (Bottom broad skirt)
    add_jagged_pine_tier(bm_dark, 1.35, 3.05, 1.85, 0.58, segments=12, angle_offset=0.0, jag=0.22)
    # Tier 2
    add_jagged_pine_tier(bm_mid, 2.55, 4.25, 1.48, 0.44, segments=12, angle_offset=0.26, jag=0.22)
    # Tier 3
    add_jagged_pine_tier(bm_dark, 3.70, 5.30, 1.12, 0.28, segments=10, angle_offset=0.52, jag=0.24)
    # Tier 4 (Sharp conifer crown spire)
    add_jagged_pine_tier(bm_mid, 4.75, 6.40, 0.74, 0.0, segments=10, angle_offset=0.15, jag=0.22)

    new_mesh_object(bpy, "PineFoliageDark", bm_dark, mat_dark)
    new_mesh_object(bpy, "PineFoliageMid", bm_mid, mat_mid)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "cuke-machine")
    if variant == "cuke-machine":
        build_cuke_machine(bpy)
    elif variant == "atm-kiosk":
        build_atm_kiosk(bpy)
    elif variant == "police-cruiser":
        build_police_cruiser(bpy)
    elif variant == "dumpster":
        build_dumpster(bpy)
    elif variant == "pine-tree":
        build_pine_tree(bpy)
    else:
        raise ValueError(f"Unknown town_props variant: {variant!r}")
