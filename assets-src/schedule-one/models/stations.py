"""Procedural Blender generators for Schedule I motel/sweatshop crafting stations.

Variants (via params["variant"]):
  - "mixing-station"    : Stainless steel worktable on charcoal legs with countertop heavy-duty
                          blender, tinted mixing pitcher, glowing green LED readout, red power
                          button, and side ingredient bowl
  - "packaging-station" : White enamel steel packaging desk with upper jar shelf holding red-lid
                          glass jars, dark bud sorting tray with green buds, silver digital scale,
                          and baggie heat-sealer bar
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


def add_icosphere(
    bm: bmesh.types.BMesh,
    radius: float,
    loc: tuple[float, float, float],
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=1, radius=radius)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0)), verts=tmp.verts
    )
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(loc)), verts=tmp.verts)
    merge_tmp(bm, tmp)


def build_mixing_station(bpy: Any) -> None:
    """Stainless steel worktable on charcoal legs with heavy-duty countertop blender,
    translucent-tinted mixing pitcher, glowing green LED readout, red power button, and
    side ingredient bowl."""
    mat_steel = make_material(bpy, "StainlessSteel", "#94a3b8", roughness=0.34, metallic=0.78)
    mat_charcoal = make_material(bpy, "StationCharcoal", "#272b33", roughness=0.58, metallic=0.35)
    mat_pitcher = make_material(bpy, "TintedPitcher", "#bae6fd", roughness=0.18, metallic=0.05)
    mat_led = make_material(
        bpy,
        "MixerGreenLed",
        "#22c55e",
        roughness=0.25,
        emission_hex="#22c55e",
        emission_strength=2.6,
    )
    mat_red = make_material(bpy, "MixerRedButton", "#dc2626", roughness=0.38)
    mat_mix_bowl = make_material(bpy, "IngredientAccent", "#f59e0b", roughness=0.48)

    table_w = 1.24
    table_d = 0.68
    top_z = 0.80

    # --- Charcoal Steel Legs, Crossbars, Blender Motor Housing & Lid ---
    bm_dark = bmesh.new()
    for lx in (-0.54, 0.54):
        for ly in (-0.26, 0.26):
            add_box(bm_dark, (0.055, 0.055, top_z - 0.02), (lx, ly, (top_z - 0.02) * 0.5))
            add_box(bm_dark, (0.075, 0.075, 0.022), (lx, ly, 0.011))
    # Lower frame stretchers
    add_box(bm_dark, (1.06, 0.036, 0.036), (0.0, -0.26, 0.20))
    add_box(bm_dark, (1.06, 0.036, 0.036), (0.0, 0.26, 0.20))
    add_box(bm_dark, (0.036, 0.50, 0.036), (-0.54, 0.0, 0.20))
    add_box(bm_dark, (0.036, 0.50, 0.036), (0.54, 0.0, 0.20))

    # Heavy-duty blender motor base (center-left)
    bx = -0.14
    by = 0.04
    add_box(bm_dark, (0.28, 0.26, 0.16), (bx, by, top_z + 0.10))
    # Sloped front control console on blender base facing -Y
    add_box(bm_dark, (0.26, 0.10, 0.11), (bx, by - 0.13, top_z + 0.08), (-0.42, 0.0, 0.0))
    # Rubber pitcher coupler & black blender lid + handle
    add_lofted_rings(
        bm_dark,
        [
            (bx, by, top_z + 0.18, 0.115, 0.115),
            (bx, by, top_z + 0.20, 0.105, 0.105),
        ],
        segments=10,
    )
    add_lofted_rings(
        bm_dark,
        [
            (bx, by, top_z + 0.44, 0.125, 0.125),
            (bx, by, top_z + 0.475, 0.118, 0.118),
            (bx, by, top_z + 0.495, 0.055, 0.055),
        ],
        segments=10,
    )
    # Pitcher side handle
    add_box(bm_dark, (0.028, 0.036, 0.18), (bx + 0.145, by, top_z + 0.33))
    add_box(bm_dark, (0.055, 0.036, 0.026), (bx + 0.120, by, top_z + 0.41))
    add_box(bm_dark, (0.055, 0.036, 0.026), (bx + 0.120, by, top_z + 0.25))
    # Control console side box & dial
    add_box(bm_dark, (0.16, 0.22, 0.05), (0.36, 0.16, top_z + 0.045))
    new_mesh_object(bpy, "MixerCharcoalParts", bm_dark, mat_charcoal)

    # --- Stainless Steel Tabletop, Lower Shelf, Backsplash & Ingredient Bowl ---
    bm_steel = bmesh.new()
    # Main tabletop
    add_box(bm_steel, (table_w, table_d, 0.046), (0.0, 0.0, top_z))
    # Rear stainless backsplash lip
    add_box(bm_steel, (table_w, 0.032, 0.14), (0.0, table_d * 0.5 - 0.016, top_z + 0.09))
    # Lower storage shelf
    add_box(bm_steel, (1.06, 0.52, 0.028), (0.0, 0.0, 0.22))
    # Stainless side mixing bowl (right side of desk)
    bowl_x = 0.34
    bowl_y = -0.06
    add_lofted_rings(
        bm_steel,
        [
            (bowl_x, bowl_y, top_z + 0.023, 0.095, 0.095),
            (bowl_x, bowl_y, top_z + 0.075, 0.145, 0.145),
            (bowl_x, bowl_y, top_z + 0.125, 0.160, 0.160),
            (bowl_x, bowl_y, top_z + 0.125, 0.142, 0.142),
            (bowl_x, bowl_y, top_z + 0.045, 0.092, 0.092),
        ],
        segments=12,
    )
    # Spare stainless canisters on lower shelf
    for cx in (-0.32, -0.10, 0.28):
        add_lofted_rings(
            bm_steel,
            [
                (cx, 0.0, 0.234, 0.075, 0.075),
                (cx, 0.0, 0.41, 0.075, 0.075),
            ],
            segments=10,
        )
    new_mesh_object(bpy, "MixerStainlessParts", bm_steel, mat_steel)

    # --- Translucent-Tinted Tall Mixing Pitcher ---
    bm_pitcher = bmesh.new()
    add_lofted_rings(
        bm_pitcher,
        [
            (bx, by, top_z + 0.20, 0.092, 0.092),
            (bx, by, top_z + 0.32, 0.108, 0.108),
            (bx, by, top_z + 0.44, 0.118, 0.118),
        ],
        segments=10,
    )
    new_mesh_object(bpy, "MixingPitcher", bm_pitcher, mat_pitcher)

    # --- Glowing Green LED Readout Screen & Status Bar ---
    bm_led = bmesh.new()
    add_box(bm_led, (0.12, 0.018, 0.044), (bx - 0.04, by - 0.172, top_z + 0.092), (-0.42, 0.0, 0.0))
    # Bright green blended botanical glow visible inside pitcher core? Keep subtle indicator strip on side box
    add_box(bm_led, (0.09, 0.014, 0.022), (0.36, 0.05, top_z + 0.050))
    new_mesh_object(bpy, "MixerLedReadout", bm_led, mat_led)

    # --- Red Power Button & Emergency Stop ---
    bm_red = bmesh.new()
    add_box(bm_red, (0.044, 0.026, 0.036), (bx + 0.075, by - 0.168, top_z + 0.088), (-0.42, 0.0, 0.0))
    # Red lid on lower canister
    add_lofted_rings(
        bm_red,
        [
            (-0.32, 0.0, 0.41, 0.080, 0.080),
            (-0.32, 0.0, 0.435, 0.080, 0.080),
        ],
        segments=10,
    )
    new_mesh_object(bpy, "MixerRedControls", bm_red, mat_red)

    # --- Colorful Mixed Ingredients in Side Bowl ---
    bm_ing = bmesh.new()
    add_icosphere(bm_ing, 0.055, (bowl_x - 0.03, bowl_y + 0.02, top_z + 0.095), (1.1, 1.0, 0.8))
    add_icosphere(bm_ing, 0.050, (bowl_x + 0.04, bowl_y - 0.02, top_z + 0.092), (1.0, 1.1, 0.8))
    add_icosphere(bm_ing, 0.048, (bowl_x, bowl_y + 0.01, top_z + 0.125), (1.2, 0.9, 0.75))
    new_mesh_object(bpy, "IngredientHeap", bm_ing, mat_mix_bowl)


def build_packaging_station(bpy: Any) -> None:
    """White enamel steel packaging desk with upper shelf holding red-lid glass jars,
    dark bud sorting tray with green buds, silver digital scale, and baggie heat-sealer bar."""
    mat_enamel = make_material(bpy, "WhiteEnamelSteel", "#e2e8f0", roughness=0.42, metallic=0.22)
    mat_dark = make_material(bpy, "TrayAndSealerDark", "#1e293b", roughness=0.55, metallic=0.25)
    mat_silver = make_material(bpy, "ScaleSilver", "#94a3b8", roughness=0.28, metallic=0.82)
    mat_jar_glass = make_material(bpy, "JarGlassTint", "#cbd5e1", roughness=0.16, metallic=0.05)
    mat_red_lid = make_material(bpy, "JarRedLid", "#dc2626", roughness=0.38)
    mat_buds = make_material(bpy, "GreenBuds", "#4ade80", roughness=0.62)

    table_w = 1.26
    table_d = 0.68
    top_z = 0.78

    # --- White Enamel Desk, Legs, Apron & Overhead Jar Shelf Gantry (matching 02-grow-room.jpg) ---
    bm_enamel = bmesh.new()
    # 4 legs
    for lx in (-0.56, 0.56):
        for ly in (-0.27, 0.27):
            add_box(bm_enamel, (0.052, 0.052, top_z - 0.02), (lx, ly, (top_z - 0.02) * 0.5))
    # Table apron & lower rail
    add_box(bm_enamel, (1.08, 0.032, 0.075), (0.0, -0.26, top_z - 0.065))
    add_box(bm_enamel, (1.08, 0.032, 0.075), (0.0, 0.26, top_z - 0.065))
    add_box(bm_enamel, (0.032, 0.52, 0.075), (-0.56, 0.0, top_z - 0.065))
    add_box(bm_enamel, (0.032, 0.52, 0.075), (0.56, 0.0, top_z - 0.065))
    add_box(bm_enamel, (1.08, 0.50, 0.025), (0.0, 0.0, 0.22))
    # Thick enamel tabletop
    add_box(bm_enamel, (table_w, table_d, 0.052), (0.0, 0.0, top_z))
    # Rear upright gantry posts & upper shelf + top light header bar
    for gx in (-0.56, 0.56):
        add_box(bm_enamel, (0.044, 0.044, 0.62), (gx, 0.25, top_z + 0.33))
        add_box(bm_enamel, (0.040, 0.24, 0.036), (gx, 0.16, top_z + 0.63))
    # Mid jar shelf
    shelf_z = top_z + 0.28
    add_box(bm_enamel, (1.16, 0.24, 0.028), (0.0, 0.20, shelf_z))
    # Top canopy rail
    add_box(bm_enamel, (1.18, 0.12, 0.038), (0.0, 0.08, top_z + 0.63))
    new_mesh_object(bpy, "PackagingDesk", bm_enamel, mat_enamel)

    # --- Dark Bud Sorting Tray & Baggie Heat-Sealer Bar ---
    bm_dark = bmesh.new()
    # Rectangular bud sorting tray (left-center on desk)
    tray_x = -0.22
    tray_y = -0.06
    add_box(bm_dark, (0.46, 0.30, 0.016), (tray_x, tray_y, top_z + 0.034))
    add_box(bm_dark, (0.46, 0.022, 0.038), (tray_x, tray_y - 0.145, top_z + 0.045))
    add_box(bm_dark, (0.46, 0.022, 0.038), (tray_x, tray_y + 0.145, top_z + 0.045))
    add_box(bm_dark, (0.022, 0.30, 0.038), (tray_x - 0.225, tray_y, top_z + 0.045))
    add_box(bm_dark, (0.022, 0.30, 0.038), (tray_x + 0.225, tray_y, top_z + 0.045))

    # Impulse baggie heat-sealer (right-rear on desk)
    sx = 0.32
    sy = 0.08
    add_box(bm_dark, (0.34, 0.11, 0.056), (sx, sy, top_z + 0.054))
    # Hinged sealer pressing arm slightly lifted
    add_box(bm_dark, (0.32, 0.042, 0.032), (sx, sy, top_z + 0.105), (0.0, -0.14, 0.0))
    # Sealer handle knob
    add_box(bm_dark, (0.044, 0.052, 0.036), (sx - 0.14, sy, top_z + 0.138))
    new_mesh_object(bpy, "TrayAndSealer", bm_dark, mat_dark)

    # --- Silver Digital Scale (right-front) & Under-Canopy Light Bar ---
    bm_silver = bmesh.new()
    sc_x = 0.30
    sc_y = -0.14
    add_box(bm_silver, (0.22, 0.22, 0.032), (sc_x, sc_y, top_z + 0.042))
    # Raised stainless weighing platter
    add_box(bm_silver, (0.16, 0.15, 0.014), (sc_x, sc_y + 0.02, top_z + 0.064))
    # Baggie dispenser roll holder
    add_box(bm_silver, (0.14, 0.09, 0.032), (0.04, 0.16, top_z + 0.042))
    # Stack of flat baggies next to scale
    add_box(bm_silver, (0.11, 0.13, 0.018), (0.12, -0.16, top_z + 0.035))
    new_mesh_object(bpy, "DigitalScale", bm_silver, mat_silver)

    # --- Glass Jars on Upper Shelf (3 tall jars) + 1 Jar on Tabletop ---
    bm_jar = bmesh.new()
    bm_lid = bmesh.new()
    jar_positions = [
        (-0.34, 0.20, shelf_z + 0.014),
        (-0.08, 0.20, shelf_z + 0.014),
        (0.18, 0.20, shelf_z + 0.014),
        (0.42, 0.20, shelf_z + 0.014),
    ]
    for jx, jy, jz in jar_positions:
        add_lofted_rings(
            bm_jar,
            [
                (jx, jy, jz + 0.00, 0.062, 0.062),
                (jx, jy, jz + 0.145, 0.062, 0.062),
                (jx, jy, jz + 0.165, 0.048, 0.048),
            ],
            segments=10,
        )
        add_lofted_rings(
            bm_lid,
            [
                (jx, jy, jz + 0.162, 0.054, 0.054),
                (jx, jy, jz + 0.192, 0.054, 0.054),
            ],
            segments=10,
        )
    # Red power switch on left upright (matching 02-grow-room.jpg)
    add_box(bm_lid, (0.024, 0.032, 0.048), (-0.56, 0.22, top_z + 0.12))
    new_mesh_object(bpy, "GlassJars", bm_jar, mat_jar_glass)
    new_mesh_object(bpy, "RedJarLids", bm_lid, mat_red_lid)

    # --- Vibrant Green Harvested Buds in Sorting Tray & on Scale ---
    bm_buds = bmesh.new()
    bud_spots = [
        (tray_x - 0.12, tray_y - 0.04, top_z + 0.062, 0.040),
        (tray_x - 0.03, tray_y + 0.03, top_z + 0.066, 0.044),
        (tray_x + 0.06, tray_y - 0.03, top_z + 0.062, 0.042),
        (tray_x + 0.13, tray_y + 0.04, top_z + 0.058, 0.036),
        (tray_x - 0.05, tray_y - 0.05, top_z + 0.058, 0.035),
        (tray_x + 0.03, tray_y + 0.05, top_z + 0.060, 0.038),
        # Fresh bud sitting on digital scale platter
        (sc_x, sc_y + 0.02, top_z + 0.092, 0.034),
    ]
    for bx, by, bz, br in bud_spots:
        add_icosphere(bm_buds, br, (bx, by, bz), (1.15, 0.95, 0.72))
    new_mesh_object(bpy, "HarvestedBuds", bm_buds, mat_buds)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "mixing-station")
    if variant == "mixing-station":
        build_mixing_station(bpy)
    elif variant == "packaging-station":
        build_packaging_station(bpy)
    else:
        raise ValueError(f"Unknown stations variant: {variant!r}")
