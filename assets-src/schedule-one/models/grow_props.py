"""Procedural Blender generators for Schedule I grow room props.

Variants (via params["variant"]):
  - "grow-pot-rack" : Black tapered pot on base tray inside dark 4-post tubular steel rack
                      with suspended blazing magenta-purple LED grow fixture overhead
  - "plant-mature"  : Stylized low-poly botanical plant with woody stem, 3 radiating tiers of
                      angled emerald fan leaves, and chunky purple-tinted bud colas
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


def add_icosphere(
    bm: bmesh.types.BMesh,
    radius: float,
    loc: tuple[float, float, float],
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    subdivisions: int = 1,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivisions, radius=radius)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0)), verts=tmp.verts
    )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def build_grow_pot_rack(bpy: Any) -> None:
    """Black tapered plastic grow pot on tray inside a 4-post tubular steel rack
    with suspended blazing magenta-purple LED grow fixture overhead."""
    mat_steel = make_material(bpy, "RackSteel", "#2b2f36", roughness=0.45, metallic=0.65)
    mat_pot = make_material(bpy, "BlackPotPlastic", "#1c1e22", roughness=0.55, metallic=0.05)
    mat_housing = make_material(bpy, "LedFixtureHousing", "#383e48", roughness=0.4, metallic=0.5)
    mat_led = make_material(
        bpy,
        "PurpleGrowLed",
        "#d946ef",
        roughness=0.2,
        metallic=0.0,
        emission_hex="#d946ef",
        emission_strength=3.2,
    )
    mat_wire = make_material(bpy, "SuspensionWire", "#94a3b8", roughness=0.35, metallic=0.8)

    # --- 4-Post Tubular Steel Grow Rack (1.06m wide x 0.96m deep x 1.95m tall) ---
    bm_rack = bmesh.new()
    rx = 0.50
    ry = 0.44
    h = 1.95
    post_w = 0.045

    corners = [(-rx, -ry), (rx, -ry), (rx, ry), (-rx, ry)]
    for cx, cy in corners:
        # Lower thickened sleeve matching reference 02-grow-room.jpg
        add_box(bm_rack, (0.058, 0.058, 0.62), (cx, cy, 0.31))
        # Upper tubular post
        add_box(bm_rack, (post_w, post_w, h - 0.60), (cx, cy, 0.60 + (h - 0.60) * 0.5))
        # Foot pad
        add_box(bm_rack, (0.08, 0.08, 0.02), (cx, cy, 0.01))
        # Top corner coupler bracket
        add_box(bm_rack, (0.072, 0.072, 0.065), (cx, cy, h - 0.032))

    # Top perimeter rails
    top_z = h - 0.025
    add_box(bm_rack, (rx * 2.0 + 0.04, 0.042, 0.042), (0.0, -ry, top_z))
    add_box(bm_rack, (rx * 2.0 + 0.04, 0.042, 0.042), (0.0, ry, top_z))
    add_box(bm_rack, (0.042, ry * 2.0 + 0.04, 0.042), (-rx, 0.0, top_z))
    add_box(bm_rack, (0.042, ry * 2.0 + 0.04, 0.042), (rx, 0.0, top_z))

    # Top inner crossbars for hanging the LED fixture
    add_box(bm_rack, (rx * 2.0, 0.032, 0.032), (0.0, -0.18, top_z))
    add_box(bm_rack, (rx * 2.0, 0.032, 0.032), (0.0, 0.18, top_z))
    add_box(bm_rack, (0.032, ry * 2.0, 0.032), (-0.20, 0.0, top_z))
    add_box(bm_rack, (0.032, ry * 2.0, 0.032), (0.20, 0.0, top_z))

    # Lower rear & side stabilizer bars (keep front open for clear pot access)
    add_box(bm_rack, (rx * 2.0, 0.032, 0.032), (0.0, ry, 0.08))
    add_box(bm_rack, (0.032, ry * 2.0, 0.032), (-rx, 0.0, 0.08))
    add_box(bm_rack, (0.032, ry * 2.0, 0.032), (rx, 0.0, 0.08))

    new_mesh_object(bpy, "RackFrame", bm_rack, mat_steel)

    # --- Black Tapered Plastic Grow Pot + Drip Saucer Tray ---
    bm_pot = bmesh.new()
    # Drip saucer base tray resting flush on z = 0
    add_lofted_rings(
        bm_pot,
        [
            (0.0, 0.0, 0.00, 0.30, 0.30),
            (0.0, 0.0, 0.04, 0.33, 0.33),
            (0.0, 0.0, 0.04, 0.30, 0.30),
            (0.0, 0.0, 0.018, 0.28, 0.28),
        ],
        segments=12,
        cap_bottom=True,
        cap_top=True,
    )
    # Tapered ribbed pot body with hollow top well & wide lip
    add_lofted_rings(
        bm_pot,
        [
            (0.0, 0.0, 0.02, 0.21, 0.21),
            (0.0, 0.0, 0.42, 0.29, 0.29),
            (0.0, 0.0, 0.44, 0.335, 0.335),
            (0.0, 0.0, 0.50, 0.335, 0.335),
            (0.0, 0.0, 0.50, 0.285, 0.285),
            (0.0, 0.0, 0.40, 0.270, 0.270),
        ],
        segments=12,
        cap_bottom=True,
        cap_top=True,
    )
    new_mesh_object(bpy, "GrowPot", bm_pot, mat_pot)

    # --- Suspended LED Light Fixture Housing ---
    bm_housing = bmesh.new()
    light_z = 1.62
    # Main chamfered rectangular chassis
    add_box(bm_housing, (0.64, 0.38, 0.068), (0.0, 0.0, light_z))
    # Top cooling heat-sink fins
    for fx in (-0.22, -0.11, 0.0, 0.11, 0.22):
        add_box(bm_housing, (0.04, 0.32, 0.025), (fx, 0.0, light_z + 0.044))
    # Side mounting brackets & power driver box
    add_box(bm_housing, (0.16, 0.18, 0.042), (0.0, 0.0, light_z + 0.055))
    # Rim surround around LED face
    add_box(bm_housing, (0.66, 0.03, 0.028), (0.0, -0.185, light_z - 0.038))
    add_box(bm_housing, (0.66, 0.03, 0.028), (0.0, 0.185, light_z - 0.038))
    add_box(bm_housing, (0.03, 0.40, 0.028), (-0.315, 0.0, light_z - 0.038))
    add_box(bm_housing, (0.03, 0.40, 0.028), (0.315, 0.0, light_z - 0.038))
    new_mesh_object(bpy, "LedHousing", bm_housing, mat_housing)

    # --- Blazing Magenta-Purple Emissive LED Panel ---
    bm_led = bmesh.new()
    # Main glowing diffuser plate
    add_box(bm_led, (0.58, 0.32, 0.018), (0.0, 0.0, light_z - 0.042))
    # Subtle glowing side slits for 360-degree visual pop
    add_box(bm_led, (0.48, 0.39, 0.014), (0.0, 0.0, light_z - 0.01))
    new_mesh_object(bpy, "LedPanel", bm_led, mat_led)

    # --- 4 Angled Steel Suspension Cables ---
    bm_wire = bmesh.new()
    for sx in (-0.26, 0.26):
        for sy in (-0.14, 0.14):
            add_beam(
                bm_wire,
                (sx, sy, light_z + 0.035),
                (sx * 0.78, sy * 1.25, top_z - 0.01),
                0.012,
                0.012,
            )
    new_mesh_object(bpy, "SuspensionWires", bm_wire, mat_wire)


def add_leaf_blade(
    bm: bmesh.types.BMesh,
    origin: Vector,
    yaw: float,
    pitch: float,
    length: float,
    width: float,
    thickness: float = 0.012,
) -> None:
    """Create a pointed diamond-profile stylized botanical leaf blade with subtle arch."""
    # Local coords: +Y along blade length, X across width, Z thickness
    pts_top = [
        Vector((0.0, 0.0, thickness * 0.5)),
        Vector((-width * 0.5, length * 0.38, thickness * 0.6 + 0.014)),
        Vector((0.0, length, -0.012)),
        Vector((width * 0.5, length * 0.38, thickness * 0.6 + 0.014)),
    ]
    pts_bot = [
        Vector((0.0, 0.0, -thickness * 0.5)),
        Vector((-width * 0.45, length * 0.38, -thickness * 0.5 + 0.010)),
        Vector((0.0, length, -0.018)),
        Vector((width * 0.45, length * 0.38, -thickness * 0.5 + 0.010)),
    ]
    rot_m = Euler((pitch, 0.0, yaw), "XYZ").to_matrix()
    tmp = bmesh.new()
    vt = [tmp.verts.new(origin + rot_m @ p) for p in pts_top]
    vb = [tmp.verts.new(origin + rot_m @ p) for p in pts_bot]
    # Top & bottom faces
    tmp.faces.new([vt[0], vt[1], vt[2], vt[3]])
    tmp.faces.new([vb[3], vb[2], vb[1], vb[0]])
    # Perimeter side faces
    for i in range(4):
        ni = (i + 1) % 4
        tmp.faces.new([vt[i], vb[i], vb[ni], vt[ni]])
    merge_tmp(bm, tmp)


def add_fan_leaf_cluster(
    bm: bmesh.types.BMesh,
    stem_pos: Vector,
    yaw: float,
    scale: float,
    droop: float = -0.18,
) -> None:
    """Create a classic 5-leaflet radiating stylized fan leaf."""
    # 5 leaflets fanned from -62 deg to +62 deg
    specs = [
        (0.0, 1.00, 0.24),
        (-0.48, 0.84, 0.20),
        (0.48, 0.84, 0.20),
        (-0.98, 0.56, 0.16),
        (0.98, 0.56, 0.16),
    ]
    # Short petiole offset outward from stem
    out_dir = Vector((-math.sin(yaw), math.cos(yaw), 0.0))
    hub = stem_pos + out_dir * (0.04 * scale)
    for dyaw, l_mult, w_mult in specs:
        add_leaf_blade(
            bm,
            hub,
            yaw + dyaw,
            droop,
            length=0.28 * scale * l_mult,
            width=0.11 * scale * w_mult * 2.2,
            thickness=0.011,
        )


def build_plant_mature(bpy: Any) -> None:
    """Lush stylized low-poly botanical plant with woody stem, 3 radiating tiers of
    emerald fan leaves, and chunky purple-tinted bud colas."""
    mat_stem = make_material(bpy, "PlantWoodyStem", "#4a3728", roughness=0.78)
    mat_leaf_dark = make_material(bpy, "EmeraldLeafDark", "#2d8a4e", roughness=0.55)
    mat_leaf_bright = make_material(bpy, "EmeraldLeafBright", "#3da35d", roughness=0.50)
    mat_bud = make_material(
        bpy,
        "PurpleBudCola",
        "#9333ea",
        roughness=0.46,
        emission_hex="#a855f7",
        emission_strength=0.18,
    )

    # --- Central Tapered Woody Stem + Side Branches ---
    bm_stem = bmesh.new()
    add_lofted_rings(
        bm_stem,
        [
            (0.0, 0.0, 0.00, 0.036, 0.036),
            (0.006, -0.004, 0.24, 0.028, 0.028),
            (-0.005, 0.005, 0.54, 0.021, 0.021),
            (0.004, -0.002, 0.82, 0.014, 0.014),
            (0.0, 0.0, 1.00, 0.007, 0.007),
        ],
        segments=7,
        cap_bottom=True,
        cap_top=True,
    )
    # 6 angled lateral branches supporting lower & mid colas
    branch_specs = [
        (0.24, 0.3, 0.22, 0.14),
        (0.28, 2.4, 0.22, 0.15),
        (0.32, 4.5, 0.20, 0.14),
        (0.52, 1.2, 0.18, 0.14),
        (0.56, 3.3, 0.18, 0.15),
        (0.60, 5.4, 0.17, 0.13),
    ]
    branch_tips: list[tuple[float, float, float]] = []
    for bz, bang, horiz, rise in branch_specs:
        tx = math.cos(bang) * horiz
        ty = math.sin(bang) * horiz
        tz = bz + rise
        add_beam(bm_stem, (0.0, 0.0, bz), (tx, ty, tz), 0.016, 0.016)
        branch_tips.append((tx, ty, tz))
    new_mesh_object(bpy, "PlantStem", bm_stem, mat_stem)

    # --- 3 Radiating Tiers of Emerald Fan Leaves (2 alternating shades) ---
    bm_leaf_dark = bmesh.new()
    bm_leaf_bright = bmesh.new()

    # Tier 1 (Lower broad canopy: 6 fan clusters)
    for i in range(6):
        yaw = i * (2.0 * math.pi / 6.0) + 0.15
        target_bm = bm_leaf_dark if i % 2 == 0 else bm_leaf_bright
        add_fan_leaf_cluster(target_bm, Vector((0.0, 0.0, 0.22 + (i % 2) * 0.04)), yaw, 1.18, -0.22)

    # Tier 2 (Middle lush canopy: 6 fan clusters offset in angle)
    for i in range(6):
        yaw = i * (2.0 * math.pi / 6.0) + 0.68
        target_bm = bm_leaf_bright if i % 2 == 0 else bm_leaf_dark
        add_fan_leaf_cluster(target_bm, Vector((0.0, 0.0, 0.48 + (i % 2) * 0.04)), yaw, 0.96, -0.14)

    # Tier 3 (Upper crown canopy: 5 crisp fan clusters)
    for i in range(5):
        yaw = i * (2.0 * math.pi / 5.0) + 0.35
        target_bm = bm_leaf_bright if i % 2 == 0 else bm_leaf_dark
        add_fan_leaf_cluster(target_bm, Vector((0.0, 0.0, 0.72 + (i % 2) * 0.03)), yaw, 0.68, -0.06)

    new_mesh_object(bpy, "FanLeavesDark", bm_leaf_dark, mat_leaf_dark)
    new_mesh_object(bpy, "FanLeavesBright", bm_leaf_bright, mat_leaf_bright)

    # --- Chunky Purple-Tinted Bud Colas (Main Crown + Lateral Branch Buds) ---
    bm_bud = bmesh.new()
    # Tall stacked main crown cola
    add_icosphere(bm_bud, 0.068, (0.0, 0.0, 0.84), (1.0, 1.0, 1.35), subdivisions=1)
    add_icosphere(bm_bud, 0.058, (0.015, -0.01, 0.93), (0.95, 0.95, 1.25), subdivisions=1)
    add_icosphere(bm_bud, 0.042, (-0.008, 0.008, 1.00), (0.85, 0.85, 1.15), subdivisions=1)

    # Mid-stem nodal buds
    for i in range(4):
        ang = i * (math.pi * 0.5) + 0.4
        add_icosphere(
            bm_bud,
            0.044,
            (math.cos(ang) * 0.055, math.sin(ang) * 0.055, 0.64 + (i % 2) * 0.05),
            (0.95, 0.95, 1.25),
            subdivisions=1,
        )

    # Lateral branch-tip chunky bud clusters
    for idx, (tx, ty, tz) in enumerate(branch_tips):
        r = 0.050 if idx < 3 else 0.044
        add_icosphere(bm_bud, r, (tx, ty, tz + 0.03), (0.95, 0.95, 1.3), subdivisions=1)
        add_icosphere(
            bm_bud, r * 0.72, (tx * 0.85, ty * 0.85, tz + 0.085), (0.88, 0.88, 1.15), subdivisions=1
        )

    new_mesh_object(bpy, "BudColas", bm_bud, mat_bud)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "grow-pot-rack")
    if variant == "grow-pot-rack":
        build_grow_pot_rack(bpy)
    elif variant == "plant-mature":
        build_plant_mature(bpy)
    else:
        raise ValueError(f"Unknown grow_props variant: {variant!r}")
