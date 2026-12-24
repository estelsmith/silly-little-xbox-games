"""Procedural Blender generators for Paint the Bar Red multi-level landmark props.

Chunky, flat-shaded voxel/faceted environment props for The Disco (1978) and The Prison (1994)
inspired by Paint the Town Red.

All props are authored in Blender Z-up (exported to glTF Y-up) with front facing -Y (glTF +Z).

Variants (via params["variant"]):
  - "disco-ball"      : Faceted mirror-tile voxel disco sphere with top suspension rod & bright glints
  - "dj-booth"        : 1978 nightclub DJ console cabinet, twin vinyl turntables, neon VU & speaker towers
  - "cafeteria-table" : Institutional prison cafeteria table on bolted pedestals with 4 cantilevered seats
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
    roughness: float = 0.62,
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


def add_cylinder(
    bm: bmesh.types.BMesh,
    radius1: float,
    radius2: float,
    depth: float,
    segments: int = 8,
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


def add_mirror_tile_cap(
    bm: bmesh.types.BMesh,
    center: Vector,
    normal: Vector,
    tile_w: float,
    tile_h: float,
    thickness: float,
) -> None:
    """Add a crisp 5-face outward mirror tile (10 tris) oriented to `normal`."""
    n = normal.normalized()
    up_ref = Vector((0.0, 0.0, 1.0)) if abs(n.z) < 0.94 else Vector((1.0, 0.0, 0.0))
    tx = up_ref.cross(n).normalized()
    ty = n.cross(tx).normalized()

    hw = tile_w * 0.5
    hh = tile_h * 0.5
    # Subtle outward bevel on outer face for crisp faceted specular catches
    hw_out = hw * 0.88
    hh_out = hh * 0.88

    c_in = center - n * (thickness * 0.35)
    c_out = center + n * (thickness * 0.65)

    corners_in = [
        c_in - tx * hw - ty * hh,
        c_in + tx * hw - ty * hh,
        c_in + tx * hw + ty * hh,
        c_in - tx * hw + ty * hh,
    ]
    corners_out = [
        c_out - tx * hw_out - ty * hh_out,
        c_out + tx * hw_out - ty * hh_out,
        c_out + tx * hw_out + ty * hh_out,
        c_out - tx * hw_out + ty * hh_out,
    ]

    tmp = bmesh.new()
    vi = [tmp.verts.new(p) for p in corners_in]
    vo = [tmp.verts.new(p) for p in corners_out]
    # Outward mirror face
    tmp.faces.new([vo[0], vo[1], vo[2], vo[3]])
    # Four beveled side faces
    for k in range(4):
        nk = (k + 1) % 4
        tmp.faces.new([vi[k], vi[nk], vo[nk], vo[k]])
    merge_tmp(bm, tmp)


def build_disco_ball(bpy: Any) -> None:
    """Faceted voxel mirror-tile disco ball (~0.85m sphere + top suspension rod, pivot center)."""
    mat_core = make_material(bpy, "DiscoBallSteelCore", "#3B4452", roughness=0.34, metallic=0.56)
    mat_silver = make_material(
        bpy,
        "DiscoMirrorSilver",
        "#EEF5FC",
        roughness=0.08,
        metallic=0.60,
        emission_hex="#CFE2F6",
        emission_strength=0.28,
    )
    mat_cyan = make_material(
        bpy,
        "DiscoMirrorCyan",
        "#3CEEFF",
        roughness=0.10,
        metallic=0.48,
        emission_hex="#18DCFF",
        emission_strength=0.95,
    )
    mat_violet = make_material(
        bpy,
        "DiscoMirrorViolet",
        "#B46CFF",
        roughness=0.12,
        metallic=0.46,
        emission_hex="#9A4CFF",
        emission_strength=0.65,
    )
    mat_gold = make_material(
        bpy,
        "DiscoMirrorGold",
        "#FFE664",
        roughness=0.12,
        metallic=0.52,
        emission_hex="#FFD43B",
        emission_strength=0.65,
    )

    radius = 0.425

    # Dark steel faceted inner core so crisp grout seams separate the mirror tiles
    bm_core = bmesh.new()
    tmp_ico = bmesh.new()
    bmesh.ops.create_icosphere(tmp_ico, subdivisions=2, radius=radius * 0.945)
    merge_tmp(bm_core, tmp_ico)
    # Dark collar seat right on top pole
    add_cylinder(bm_core, 0.115, 0.095, 0.036, segments=8, loc=(0.0, 0.0, radius - 0.014))
    new_mesh_object(bpy, "DiscoBallCore", bm_core, mat_core)

    # Chunky square mirror tiles arranged across 9 latitude bands + bright chrome suspension rod!
    bm_silver = bmesh.new()
    bm_cyan = bmesh.new()
    bm_violet = bmesh.new()
    bm_gold = bmesh.new()

    # Gleaming brushed-silver top suspension shaft & truss mounting eyelet (z: +0.41 -> +0.545)
    add_cylinder(bm_silver, 0.048, 0.042, 0.038, segments=8, loc=(0.0, 0.0, radius + 0.016))
    add_cylinder(bm_silver, 0.018, 0.018, 0.068, segments=8, loc=(0.0, 0.0, radius + 0.062))
    add_box(bm_silver, (0.068, 0.022, 0.015), loc=(0.0, 0.0, radius + 0.096))
    add_box(bm_silver, (0.068, 0.022, 0.015), loc=(0.0, 0.0, radius + 0.136))
    add_box(bm_silver, (0.015, 0.022, 0.048), loc=(-0.026, 0.0, radius + 0.116))
    add_box(bm_silver, (0.015, 0.022, 0.048), loc=(0.026, 0.0, radius + 0.116))

    # (latitude_deg, tile_count_in_ring) -> 108 tiles * 10 tris = 1080 tris!
    ring_specs = [
        (-70.0, 6),
        (-52.5, 10),
        (-35.0, 14),
        (-17.5, 16),
        (0.0, 16),
        (17.5, 16),
        (35.0, 14),
        (52.5, 10),
        (70.0, 6),
    ]

    band_height = (math.radians(17.5) * radius) * 0.86
    tile_thickness = 0.026

    for ring_idx, (lat_deg, count) in enumerate(ring_specs):
        lat = math.radians(lat_deg)
        cos_lat = math.cos(lat)
        sin_lat = math.sin(lat)
        ring_circ = 2.0 * math.pi * radius * cos_lat
        tile_w = min(band_height * 1.12, (ring_circ / count) * 0.84)
        lon_offset = (math.pi / count) if (ring_idx % 2 == 1) else 0.0

        for i in range(count):
            lon = lon_offset + (2.0 * math.pi * i) / count
            normal = Vector((cos_lat * math.cos(lon), cos_lat * math.sin(lon), sin_lat))
            pos = normal * (radius * 0.995)

            # High-contrast silver-cyan dominant disco sparkle with electric violet & gold accents
            key = (ring_idx * 7 + i * 5) % 16
            if key in (1, 4, 8, 12):
                target_bm = bm_cyan
            elif key in (3, 11):
                target_bm = bm_violet
            elif key in (7, 14):
                target_bm = bm_gold
            else:
                target_bm = bm_silver

            add_mirror_tile_cap(target_bm, pos, normal, tile_w, band_height, tile_thickness)

    # Bottom cap mirror tile so looking straight up from the dance floor gleams cleanly
    add_mirror_tile_cap(
        bm_cyan,
        Vector((0.0, 0.0, -radius * 0.99)),
        Vector((0.0, 0.0, -1.0)),
        0.135,
        0.135,
        tile_thickness,
    )

    new_mesh_object(bpy, "DiscoBallSilverTiles", bm_silver, mat_silver)
    new_mesh_object(bpy, "DiscoBallCyanTiles", bm_cyan, mat_cyan)
    new_mesh_object(bpy, "DiscoBallVioletTiles", bm_violet, mat_violet)
    new_mesh_object(bpy, "DiscoBallGoldTiles", bm_gold, mat_gold)


def build_dj_booth(bpy: Any) -> None:
    """Retro 1978 nightclub DJ console cabinet + twin turntables + neon VU + dual speaker towers (~2.42m wide)."""
    mat_cab = make_material(bpy, "DjCabinetBlack", "#1D2027", roughness=0.62)
    mat_chrome = make_material(bpy, "DjChromeTrim", "#DDE6F0", roughness=0.22, metallic=0.58)
    mat_vinyl = make_material(bpy, "DjVinylDark", "#121318", roughness=0.22, metallic=0.10)
    mat_cyan = make_material(
        bpy,
        "DjNeonCyan",
        "#00EAFF",
        roughness=0.16,
        emission_hex="#00E8FF",
        emission_strength=2.8,
    )
    mat_emerald = make_material(
        bpy,
        "DjNeonEmerald",
        "#00FF88",
        roughness=0.16,
        emission_hex="#00FF84",
        emission_strength=2.8,
    )
    mat_red = make_material(
        bpy,
        "DjNeonRed",
        "#FF2A44",
        roughness=0.16,
        emission_hex="#FF2440",
        emission_strength=2.8,
    )

    bm_cab = bmesh.new()
    bm_chrome = bmesh.new()
    bm_vinyl = bmesh.new()
    bm_cyan = bmesh.new()
    bm_emerald = bmesh.new()
    bm_red = bmesh.new()

    # 1. Central Retro 1978 DJ Console Desk (x: -0.76..+0.76, y: -0.40..+0.36, z: 0.00..1.04)
    # Recessed black plinth kickplate resting flush at z=0
    add_box(bm_cab, (1.46, 0.62, 0.10), loc=(0.0, 0.02, 0.05))
    # Main lower console body (with open rear DJ legroom alcove on +Y side!)
    add_box(bm_cab, (1.52, 0.44, 0.90), loc=(0.0, -0.10, 0.55))
    for sx in (-0.67, 0.67):
        add_box(bm_cab, (0.18, 0.30, 0.90), loc=(sx, 0.21, 0.55))
    # Rear DJ record shelf & stacked vinyl sleeves inside alcove (+Y side)
    add_box(bm_cab, (1.18, 0.24, 0.045), loc=(0.0, 0.20, 0.48))
    add_box(bm_vinyl, (0.34, 0.20, 0.28), loc=(-0.34, 0.20, 0.64))
    add_box(bm_vinyl, (0.28, 0.20, 0.26), loc=(0.36, 0.20, 0.63))
    add_box(bm_chrome, (0.44, 0.18, 0.10), loc=(0.0, 0.20, 0.55))

    # Angled raked retro front fascia slab facing -Y:
    # Center (0, -0.34, 0.58), thickness 0.12 -> front surface at z passes through y_surf(z):
    # Note: Euler((-0.10, 0, 0)) tilts top (+z) toward +y by +sin(0.10)*dz and front (-y) normal is (0, -cos(0.10), sin(0.10)).
    # For outward raked top (top leans toward -Y audience), use rot=(+0.10, 0, 0):
    # local (0, -0.06, dz) -> world y = -0.34 - 0.06*cos(0.10) - dz*sin(0.10)!
    rake = 0.10
    cos_r = math.cos(rake)
    sin_r = math.sin(rake)

    def fascia_y(z: float, proud: float = 0.016) -> float:
        return -0.34 - (0.06 + proud) * cos_r - (z - 0.58) * sin_r

    add_box(bm_cab, (1.50, 0.12, 0.92), loc=(0.0, -0.34, 0.58), rot=(rake, 0.0, 0.0))
    # Wide flat DJ equipment tabletop deck (z: 0.99..1.04)
    add_box(bm_cab, (1.56, 0.80, 0.05), loc=(0.0, -0.04, 1.015))
    # Front raised booth lip/shield protecting turntables on -Y edge (z: 1.04..1.18)
    add_box(bm_cab, (1.56, 0.08, 0.14), loc=(0.0, -0.40, 1.11))
    # Side cheeks framing the deck cleanly
    for sx in (-0.75, 0.75):
        add_box(bm_cab, (0.06, 0.80, 0.14), loc=(sx, -0.04, 1.11))

    # Brushed chrome fascia frame trim strips strictly proud of sloped front face!
    add_box(bm_chrome, (1.54, 0.028, 0.036), loc=(0.0, fascia_y(1.00, 0.016), 1.00), rot=(rake, 0.0, 0.0))
    add_box(bm_chrome, (1.50, 0.028, 0.036), loc=(0.0, fascia_y(0.16, 0.016), 0.16), rot=(rake, 0.0, 0.0))
    for sx in (-0.72, 0.72):
        add_box(bm_chrome, (0.038, 0.028, 0.88), loc=(sx, fascia_y(0.58, 0.016), 0.58), rot=(rake, 0.0, 0.0))

    # Glowing Neon Front Fascia Bars (1978 Cyan + Emerald retro club strips facing -Y!)
    add_box(bm_cyan, (1.44, 0.028, 0.036), loc=(0.0, -0.445, 1.13))
    add_box(bm_cyan, (1.36, 0.026, 0.034), loc=(0.0, fascia_y(0.90, 0.018), 0.90), rot=(rake, 0.0, 0.0))
    add_box(bm_emerald, (1.36, 0.026, 0.034), loc=(0.0, fascia_y(0.24, 0.018), 0.24), rot=(rake, 0.0, 0.0))
    # Front-fascia retro graphic equalizer LED bars (7 crisp columns cleanly mounted on fascia!)
    eq_heights = [0.22, 0.36, 0.46, 0.30, 0.50, 0.40, 0.26]
    for idx, eq_h in enumerate(eq_heights):
        ex = -0.45 + idx * 0.15
        z_bot = 0.31
        # Lower emerald segment
        g_h = eq_h * 0.56
        z_g = z_bot + g_h * 0.5
        add_box(bm_emerald, (0.082, 0.024, g_h), loc=(ex, fascia_y(z_g, 0.016), z_g), rot=(rake, 0.0, 0.0))
        # Mid cyan segment
        c_h = eq_h * 0.26
        z_c = z_bot + g_h + c_h * 0.5 + 0.016
        add_box(bm_cyan, (0.082, 0.024, c_h), loc=(ex, fascia_y(z_c, 0.016), z_c), rot=(rake, 0.0, 0.0))
        # Top red peak LED cap
        r_h = eq_h * 0.14
        z_r = z_bot + g_h + c_h + r_h * 0.5 + 0.032
        add_box(bm_red, (0.082, 0.024, r_h), loc=(ex, fascia_y(z_r, 0.016), z_r), rot=(rake, 0.0, 0.0))

    # 2. Twin Retro Vinyl Turntables on Console Deck (x = +-0.46, y = +0.02, z = 1.04)
    deck_z = 1.040
    for sx in (-1.0, 1.0):
        tx = sx * 0.46
        ty = 0.02
        # Turntable plinth box
        add_box(bm_cab, (0.44, 0.38, 0.052), loc=(tx, ty, deck_z + 0.026))
        # Chrome strobe platter rim
        add_cylinder(bm_chrome, 0.168, 0.162, 0.020, segments=10, loc=(tx - sx * 0.03, ty, deck_z + 0.060))
        # Glossy 12-inch vinyl LP record
        add_cylinder(bm_vinyl, 0.156, 0.156, 0.010, segments=10, loc=(tx - sx * 0.03, ty, deck_z + 0.074))
        # Glowing red vinyl center label + chrome spindle pin
        add_cylinder(bm_red, 0.052, 0.052, 0.012, segments=8, loc=(tx - sx * 0.03, ty, deck_z + 0.077))
        add_cylinder(bm_chrome, 0.010, 0.010, 0.024, segments=6, loc=(tx - sx * 0.03, ty, deck_z + 0.086))
        # Chrome tonearm gimbal, arm rod & cartridge angled over vinyl
        arm_base = (tx + sx * 0.155, ty - 0.125, deck_z + 0.080)
        arm_tip = (tx + sx * 0.055, ty + 0.075, deck_z + 0.084)
        add_cylinder(bm_chrome, 0.026, 0.026, 0.030, segments=6, loc=(arm_base[0], arm_base[1], deck_z + 0.068))
        add_beam(bm_chrome, arm_base, arm_tip, 0.012, 0.012)
        add_box(bm_vinyl, (0.026, 0.044, 0.018), loc=(arm_tip[0], arm_tip[1], deck_z + 0.084), rot=(0.0, 0.0, sx * 0.4))
        # Glowing cyan strobe dot + pitch slider track
        add_box(bm_cyan, (0.022, 0.022, 0.016), loc=(tx - sx * 0.18, ty + 0.14, deck_z + 0.058))
        add_box(bm_chrome, (0.024, 0.120, 0.012), loc=(tx + sx * 0.175, ty + 0.06, deck_z + 0.056))
        add_box(bm_vinyl, (0.030, 0.024, 0.022), loc=(tx + sx * 0.175, ty + 0.08, deck_z + 0.066))

    # 3. Central DJ Mixer Console (x = 0.0, y = +0.02, z = 1.04)
    add_box(bm_cab, (0.36, 0.40, 0.066), loc=(0.0, 0.02, deck_z + 0.033))
    add_box(bm_chrome, (0.32, 0.36, 0.012), loc=(0.0, 0.02, deck_z + 0.068))
    # 4 vertical channel fader caps + horizontal crossfader
    for i in range(4):
        fx = -0.105 + i * 0.070
        fy = 0.06 + (0.035 if i % 2 == 0 else -0.025)
        add_box(bm_vinyl, (0.030, 0.022, 0.026), loc=(fx, fy, deck_z + 0.084))
        # Rotary EQ knobs above faders
        add_cylinder(bm_vinyl, 0.015, 0.013, 0.022, segments=6, loc=(fx, -0.055, deck_z + 0.082))
        add_cylinder(bm_chrome, 0.014, 0.012, 0.022, segments=6, loc=(fx, -0.110, deck_z + 0.082))
    # Crossfader near DJ edge (+Y)
    add_box(bm_vinyl, (0.14, 0.018, 0.014), loc=(0.0, 0.155, deck_z + 0.076))
    add_box(bm_cyan, (0.028, 0.032, 0.026), loc=(0.015, 0.155, deck_z + 0.088))
    # Glowing dual VU level strips on top of mixer
    for vx in (-0.026, 0.026):
        add_box(bm_emerald, (0.018, 0.068, 0.012), loc=(vx, 0.085, deck_z + 0.076))
        add_box(bm_red, (0.018, 0.028, 0.012), loc=(vx, 0.032, deck_z + 0.076))

    # 4. Dual Flanking Tall Nightclub Speaker Towers (x = +-1.00, z: 0.00..1.52 -> total width 2.42m!)
    # Matches pttr_ref_04.jpg background right: tall stacked black PA speakers with glowing green/red LEDs!
    for sx in (-1.0, 1.0):
        tx = sx * 1.00
        ty = -0.04
        # Rubber feet resting strictly flush on z=0
        for fx in (-0.16, 0.16):
            for fy in (-0.18, 0.18):
                add_box(bm_vinyl, (0.06, 0.06, 0.024), loc=(tx + fx, ty + fy, 0.012))
        # Lower subwoofer cabinet (z: 0.024..0.804)
        add_box(bm_cab, (0.42, 0.46, 0.78), loc=(tx, ty, 0.414))
        # Upper mid-high speaker cabinet (z: 0.804..1.520)
        add_box(bm_cab, (0.40, 0.42, 0.716), loc=(tx, ty + 0.01, 1.162))

        # Front dark speaker cones facing -Y: 2 big 12-inch woofers + top horn tweeter
        for wz, wr in ((0.26, 0.145), (0.60, 0.145), (1.04, 0.125)):
            add_cylinder(
                bm_vinyl,
                wr,
                wr * 0.78,
                0.032,
                segments=8,
                loc=(tx, ty - 0.228, wz),
                rot=(math.pi * 0.5, 0.0, 0.0),
            )
            # Chrome speaker surround ring & center dust cap
            add_cylinder(
                bm_chrome,
                wr * 0.34,
                wr * 0.26,
                0.024,
                segments=8,
                loc=(tx, ty - 0.240, wz),
                rot=(math.pi * 0.5, 0.0, 0.0),
            )
        # Wide horn tweeter slot near top of upper cabinet
        add_box(bm_vinyl, (0.28, 0.036, 0.11), loc=(tx, ty - 0.206, 1.29))
        add_box(bm_chrome, (0.31, 0.020, 0.018), loc=(tx, ty - 0.214, 1.355))
        add_box(bm_chrome, (0.31, 0.020, 0.018), loc=(tx, ty - 0.214, 1.225))

        # Iconic glowing RED & GREEN PA level/power LEDs at top of each speaker tower (pttr_ref_04.jpg!)
        add_box(bm_emerald, (0.068, 0.028, 0.048), loc=(tx - 0.065, ty - 0.216, 1.435))
        add_box(bm_red, (0.068, 0.028, 0.048), loc=(tx + 0.065, ty - 0.216, 1.435))
        # Vertical cyan accent trim strip along outer edge of speaker tower
        add_box(bm_cyan, (0.024, 0.024, 1.42), loc=(tx + sx * 0.205, ty - 0.212, 0.77))

        # Chrome protective corner guards on speaker towers
        for cx in (-0.195, 0.195):
            for cz in (0.045, 0.785, 1.495):
                add_box(bm_chrome, (0.055, 0.055, 0.055), loc=(tx + cx, ty - 0.210, cz))

    new_mesh_object(bpy, "DjBoothCabinets", bm_cab, mat_cab)
    new_mesh_object(bpy, "DjBoothChromeTrim", bm_chrome, mat_chrome)
    new_mesh_object(bpy, "DjBoothVinylAndCones", bm_vinyl, mat_vinyl)
    new_mesh_object(bpy, "DjBoothNeonCyan", bm_cyan, mat_cyan)
    new_mesh_object(bpy, "DjBoothNeonEmerald", bm_emerald, mat_emerald)
    new_mesh_object(bpy, "DjBoothNeonRed", bm_red, mat_red)


def build_cafeteria_table(bpy: Any) -> None:
    """Institutional prison cafeteria table matching pttr_ref_07.jpg (~2.04 x 1.56 x 0.78m, bottom-center)."""
    mat_top = make_material(bpy, "CafeTableLightGray", "#A9ADA8", roughness=0.44, metallic=0.14)
    mat_trim = make_material(bpy, "CafeSteelEdgeTrim", "#6C737A", roughness=0.34, metallic=0.46)
    mat_steel = make_material(bpy, "CafePedestalCharcoal", "#252930", roughness=0.54, metallic=0.38)
    mat_seat = make_material(bpy, "CafeSwivelSeatGray", "#5B6168", roughness=0.48, metallic=0.14)

    table_w = 2.04
    table_d = 1.02
    table_h = 0.780
    top_t = 0.058

    # 1. Rectangular institutional light-gray laminate/steel tabletop (top strictly at z = 0.780)
    bm_top = bmesh.new()
    add_box(bm_top, (table_w - 0.024, table_d - 0.024, top_t), loc=(0.0, 0.0, table_h - top_t * 0.5))
    new_mesh_object(bpy, "CafeteriaTableTop", bm_top, mat_top)

    # 2. Brushed medium-steel outer tabletop edge bumper trim + floor anchor bolts
    bm_trim = bmesh.new()
    trim_z = table_h - top_t * 0.5 - 0.002
    add_box(bm_trim, (table_w, 0.020, top_t - 0.004), loc=(0.0, -table_d * 0.5 + 0.010, trim_z))
    add_box(bm_trim, (table_w, 0.020, top_t - 0.004), loc=(0.0, table_d * 0.5 - 0.010, trim_z))
    add_box(bm_trim, (0.020, table_d, top_t - 0.004), loc=(-table_w * 0.5 + 0.010, 0.0, trim_z))
    add_box(bm_trim, (0.020, table_d, top_t - 0.004), loc=(table_w * 0.5 - 0.010, 0.0, trim_z))

    # Brushed steel anchor bolts on floor mounting plates
    for px in (-0.56, 0.56):
        for bx in (-0.11, 0.11):
            for by in (-0.11, 0.11):
                add_box(bm_trim, (0.028, 0.028, 0.016), loc=(px + bx, by, 0.024))
    new_mesh_object(bpy, "CafeteriaTableEdgeTrim", bm_trim, mat_trim)

    # 3. Heavy dark-charcoal bolted pedestal legs, central steel spine, under-table apron & cantilevered seat arms
    bm_steel = bmesh.new()
    # Twin bolted square floor mounting plates & central pedestal columns resting flush at z=0
    for px in (-0.56, 0.56):
        # Bolted steel floor anchor plate (z: 0.000..0.020)
        add_box(bm_steel, (0.28, 0.28, 0.020), loc=(px, 0.0, 0.010))
        # Heavy square steel pedestal column (z: 0.020..0.722)
        add_box(bm_steel, (0.11, 0.11, 0.702), loc=(px, 0.0, 0.371))
        # Diagonal gusset braces supporting under-table frame
        add_beam(bm_steel, (px, 0.0, 0.50), (px, -0.34, 0.70), 0.044, 0.044)
        add_beam(bm_steel, (px, 0.0, 0.50), (px, 0.34, 0.70), 0.044, 0.044)

    # Longitudinal heavy center spine connecting both pedestals (ankle height & under-table height)
    add_box(bm_steel, (1.26, 0.085, 0.075), loc=(0.0, 0.0, 0.155))
    add_box(bm_steel, (1.76, 0.075, 0.068), loc=(0.0, 0.0, 0.692))
    # Perimeter under-table steel apron frame
    add_box(bm_steel, (1.76, 0.055, 0.058), loc=(0.0, -0.37, 0.695))
    add_box(bm_steel, (1.76, 0.055, 0.058), loc=(0.0, 0.37, 0.695))
    for px in (-0.85, 0.85):
        add_box(bm_steel, (0.055, 0.78, 0.058), loc=(px, 0.0, 0.695))

    # 4 Cantilevered steel seat arms extending out from pedestal crossbars (matches pttr_ref_07.jpg!)
    seat_x_positions = (-0.56, 0.56)
    seat_y_offset = 0.610  # outer edge of 0.34m seat reaches +-0.780 -> total depth 1.56m!
    seat_z = 0.456
    for sx in seat_x_positions:
        for sy_sign in (-1.0, 1.0):
            sy = sy_sign * seat_y_offset
            # Horizontal cantilever arm from center pedestal column out to seat post (z = 0.155)
            add_box(bm_steel, (0.075, seat_y_offset, 0.068), loc=(sx, sy_sign * (seat_y_offset * 0.5), 0.155))
            # Vertical swivel seat riser post (z: 0.155..0.436)
            add_box(bm_steel, (0.072, 0.072, 0.285), loc=(sx, sy, 0.296))
            # Angled knee brace under cantilever elbow
            add_beam(bm_steel, (sx, sy_sign * 0.24, 0.155), (sx, sy, 0.365), 0.046, 0.046)
            # Under-seat swivel mounting spider plate
            add_box(bm_steel, (0.24, 0.22, 0.024), loc=(sx, sy, seat_z - 0.032))
    new_mesh_object(bpy, "CafeteriaTablePedestalFrame", bm_steel, mat_steel)

    # 4. Four attached dark-gray institutional swivel/bench seats (2 per long side)
    bm_seat = bmesh.new()
    for sx in seat_x_positions:
        for sy_sign in (-1.0, 1.0):
            sy = sy_sign * seat_y_offset
            # Chunky contoured flat institutional seat pad (0.44 x 0.34 x 0.044m)
            add_box(bm_seat, (0.44, 0.34, 0.042), loc=(sx, sy, seat_z))
            # Subtle beveled top cushion rim
            add_box(bm_seat, (0.40, 0.30, 0.010), loc=(sx, sy, seat_z + 0.022))
    new_mesh_object(bpy, "CafeteriaTableSeats", bm_seat, mat_seat)


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "disco-ball"))
    builders = {
        "disco-ball": build_disco_ball,
        "dj-booth": build_dj_booth,
        "cafeteria-table": build_cafeteria_table,
    }
    builder = builders.get(variant)
    if builder is None:
        raise RuntimeError(f"Unknown level prop variant: {variant}")
    builder(bpy)
