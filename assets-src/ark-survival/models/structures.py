"""Procedural Blender generators for ARK survival structures & island foliage/props.

Variants (via params["variant"]):
  - "campfire"       : Stone-ring beach campfire with crossed charred logs, embers & layered flames
  - "thatch-hut"     : Raised timber-and-thatch beach shelter with warm muted straw & shaggy eaves
  - "wood-shelter"   : Notched horizontal log timber cabin with porch deck, plank door & pitched roof
  - "palm-tree"      : Curved segmented tropical palm trunk, 3 coconuts & 9 arching serrated fronds
  - "jungle-tree"    : Twisted mossy tropical trunk with buttress roots & multi-tier emerald canopy
  - "island-boulder" : Faceted weathered coastal slate rock boulder with flint/ochre strata
  - "berry-bush"     : Layered dark/sunlit tropical shrub foliage studded with colorful berry clusters
  - "storage-box"    : Notched wooden plank storage chest with forged iron straps & brass clasp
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
    roughness: float = 0.76,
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
        if emission_hex is not None and emission_strength > 0.0:
            er, eg, eb = hex_color(emission_hex)
            if "Emission Color" in bsdf.inputs:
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
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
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


def add_blob(
    bm: bmesh.types.BMesh,
    loc: tuple[float, float, float],
    scale: tuple[float, float, float],
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    subdivisions: int = 1,
    flatten_bottom_z: float | None = None,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivisions, radius=1.0)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0)), verts=tmp.verts
    )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    if flatten_bottom_z is not None:
        for v in tmp.verts:
            if v.co.z < flatten_bottom_z:
                v.co.z = flatten_bottom_z
    merge_tmp(bm, tmp)


def add_cylinder_between(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float,
    segments: int = 7,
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


# ---------------------------------------------------------------------------
# 1. CAMPFIRE (pivot: bottom-center, targetHeight: 0.72, maxTri: 1100, maxMat: 5)
# ---------------------------------------------------------------------------
def build_campfire(bpy: Any) -> None:
    """Ring of 10 rugged beach stones, crossed charred timber logs, glowing embers & layered flames."""
    mat_stone = make_material(bpy, "CampfireStone", "#6C757D", roughness=0.80)
    mat_log = make_material(bpy, "CampfireLogChar", "#5A3E2B", roughness=0.82)
    mat_ember = make_material(
        bpy,
        "CampfireEmbers",
        "#D43A12",
        roughness=0.52,
        emission_hex="#E04014",
        emission_strength=1.25,
    )
    mat_flame_outer = make_material(
        bpy,
        "CampfireFlameOrange",
        "#FA640D",
        roughness=0.30,
        emission_hex="#FA680C",
        emission_strength=1.6,
    )
    mat_flame_inner = make_material(
        bpy,
        "CampfireFlameGold",
        "#FFE452",
        roughness=0.20,
        emission_hex="#FFE65E",
        emission_strength=2.4,
    )

    bm_stone = bmesh.new()
    bm_log = bmesh.new()
    bm_ember = bmesh.new()
    bm_outer = bmesh.new()
    bm_inner = bmesh.new()

    # Ring of 10 faceted beach stones seated flush at z=0
    for i in range(10):
        ang = (i / 10.0) * math.tau
        rad = 0.44 + 0.025 * math.sin(i * 2.3)
        sx = 0.13 + 0.02 * math.cos(i * 1.7)
        sy = 0.11 + 0.015 * math.sin(i * 3.1)
        sz = 0.095 + 0.018 * math.cos(i * 2.1)
        add_blob(
            bm_stone,
            (math.cos(ang) * rad, math.sin(ang) * rad, sz * 0.85),
            (sx, sy, sz),
            rot=(0.08 * math.sin(i), 0.08 * math.cos(i), ang + 0.4),
            subdivisions=1,
            flatten_bottom_z=0.0,
        )

    # Glowing coal & ember mound at base
    add_cylinder_between(bm_ember, (0.0, 0.0, 0.0), (0.0, 0.0, 0.10), 0.35, 0.25, segments=9)
    for i in range(6):
        ang = (i / 6.0) * math.tau + 0.3
        add_blob(
            bm_ember,
            (math.cos(ang) * 0.16, math.sin(ang) * 0.16, 0.09),
            (0.06, 0.05, 0.045),
            subdivisions=1,
        )

    # 5 crossed teepee-stacked timber logs resting over the stone ring
    for i in range(5):
        ang = (i / 5.0) * math.tau + 0.2
        ca, sa = math.cos(ang), math.sin(ang)
        add_cylinder_between(
            bm_log,
            (ca * 0.38, sa * 0.38, 0.06),
            (-ca * 0.07, -sa * 0.07, 0.36 + (i % 2) * 0.04),
            0.052,
            0.042,
            segments=6,
        )

    # Stylized layered flame tongues (exact mesh names CampfireFlameOuter / CampfireFlameInner)
    for i in range(4):
        ang = (i / 4.0) * math.tau + 0.35
        tip_h = 0.64 if i % 2 == 0 else 0.52
        add_cylinder_between(
            bm_outer,
            (math.cos(ang) * 0.10, math.sin(ang) * 0.10, 0.12),
            (math.cos(ang) * 0.14, math.sin(ang) * 0.14, tip_h),
            0.105,
            0.012,
            segments=5,
        )
    add_cylinder_between(bm_inner, (0.0, 0.0, 0.14), (0.01, -0.01, 0.72), 0.12, 0.014, segments=6)
    for i in range(3):
        ang = (i / 3.0) * math.tau + 0.95
        add_cylinder_between(
            bm_inner,
            (math.cos(ang) * 0.11, math.sin(ang) * 0.11, 0.13),
            (math.cos(ang) * 0.15, math.sin(ang) * 0.15, 0.44 + i * 0.04),
            0.075,
            0.010,
            segments=5,
        )

    new_mesh_object(bpy, "CampfireStones", bm_stone, mat_stone)
    new_mesh_object(bpy, "CampfireLogs", bm_log, mat_log)
    new_mesh_object(bpy, "CampfireEmbers", bm_ember, mat_ember)
    new_mesh_object(bpy, "CampfireFlameOuter", bm_outer, mat_flame_outer)
    new_mesh_object(bpy, "CampfireFlameInner", bm_inner, mat_flame_inner)


# ---------------------------------------------------------------------------
# 2. THATCH HUT (pivot: bottom-center, targetHeight: 3.3, maxTri: 2000, maxMat: 5)
# ---------------------------------------------------------------------------
def build_thatch_hut(bpy: Any) -> None:
    """Classic ARK beach shelter with warm muted straw thatch, shaggy layered eaves & timber frame."""
    mat_timber = make_material(bpy, "HutTimberFrame", "#7E5636", roughness=0.78)
    mat_thatch = make_material(bpy, "HutThatchGold", "#B8985A", roughness=0.82)
    mat_thatch_dark = make_material(bpy, "HutThatchTrim", "#9D8048", roughness=0.84)
    mat_lash = make_material(bpy, "HutFiberLash", "#9A7D54", roughness=0.84)
    mat_bedroll = make_material(bpy, "HutBedrollHide", "#B85C40", roughness=0.76)

    bm_timber = bmesh.new()
    bm_thatch = bmesh.new()
    bm_dark = bmesh.new()
    bm_lash = bmesh.new()
    bm_bed = bmesh.new()

    hw = 1.48
    hd = 1.48
    floor_z = 0.28
    wall_top = 2.18
    ridge_z = 3.30

    # 1. Raised Lashed Timber Foundation resting flush at z=0
    for px in (-hw + 0.10, 0.0, hw - 0.10):
        for py in (-hd + 0.10, hd - 0.10):
            add_cylinder_between(
                bm_timber, (px, py, 0.0), (px, py, floor_z + 0.02), 0.125, 0.115, segments=6
            )
    add_box(bm_timber, (hw * 2.06, hd * 2.06, 0.14), (0.0, 0.0, floor_z - 0.05))
    for k in range(-3, 4):
        add_box(bm_dark, (hw * 1.94, 0.34, 0.04), (0.0, k * 0.40, floor_z + 0.02))
    # Front doorstep log facing -Y
    add_cylinder_between(
        bm_timber, (-0.70, -hd - 0.20, 0.10), (0.70, -hd - 0.20, 0.10), 0.105, 0.105, segments=7
    )

    # 2. Stout Timber Corner Beams, Doorway Jambs, Cross-Braces & Fiber Lashings
    posts = [
        (-hw + 0.08, -hd + 0.08),
        (hw - 0.08, -hd + 0.08),
        (-hw + 0.08, hd - 0.08),
        (hw - 0.08, hd - 0.08),
        (-0.56, -hd + 0.08),
        (0.56, -hd + 0.08),
    ]
    for px, py in posts:
        add_cylinder_between(
            bm_timber, (px, py, floor_z), (px, py, wall_top + 0.10), 0.105, 0.095, segments=6
        )
        add_cylinder_between(
            bm_lash, (px, py, wall_top - 0.14), (px, py, wall_top + 0.04), 0.118, 0.118, segments=6
        )

    # Diagonal corner timber braces on front eaves for sturdy silhouette
    for sx in (-1.0, 1.0):
        add_cylinder_between(
            bm_timber,
            (sx * (hw - 0.08), -hd + 0.08, wall_top - 0.48),
            (sx * (hw - 0.56), -hd + 0.08, wall_top - 0.02),
            0.055,
            0.055,
            segments=5,
        )

    # Horizontal top timber wall plates & doorway lintel
    add_cylinder_between(
        bm_timber, (-hw - 0.10, -hd + 0.08, wall_top), (hw + 0.10, -hd + 0.08, wall_top), 0.09, 0.09, segments=6
    )
    add_cylinder_between(
        bm_timber, (-hw - 0.10, hd - 0.08, wall_top), (hw + 0.10, hd - 0.08, wall_top), 0.09, 0.09, segments=6
    )
    add_cylinder_between(
        bm_timber, (-hw + 0.08, -hd - 0.10, wall_top), (-hw + 0.08, hd + 0.10, wall_top), 0.09, 0.09, segments=6
    )
    add_cylinder_between(
        bm_timber, (hw - 0.08, -hd - 0.10, wall_top), (hw - 0.08, hd + 0.10, wall_top), 0.09, 0.09, segments=6
    )
    add_cylinder_between(
        bm_timber, (-0.64, -hd + 0.08, 1.92), (0.64, -hd + 0.08, 1.92), 0.08, 0.08, segments=6
    )

    # 3. Woven Straw-Gold Thatch Walls
    wall_h = wall_top - floor_z
    wall_cz = floor_z + wall_h * 0.5
    add_box(bm_thatch, (hw * 1.90, 0.14, wall_h), (0.0, hd - 0.10, wall_cz))
    add_box(bm_thatch, (0.14, hd * 1.90, wall_h), (-hw + 0.10, 0.0, wall_cz))
    # Right wall (+X) with open side window
    add_box(bm_thatch, (0.14, 0.90, wall_h), (hw - 0.10, -0.96, wall_cz))
    add_box(bm_thatch, (0.14, 0.90, wall_h), (hw - 0.10, 0.96, wall_cz))
    add_box(bm_thatch, (0.14, 1.10, 0.72), (hw - 0.10, 0.0, floor_z + 0.36))
    add_box(bm_thatch, (0.14, 1.10, 0.42), (hw - 0.10, 0.0, wall_top - 0.21))
    add_box(bm_timber, (0.20, 1.12, 0.08), (hw - 0.10, 0.0, floor_z + 0.74))
    add_box(bm_timber, (0.20, 1.12, 0.08), (hw - 0.10, 0.0, wall_top - 0.44))

    # Front wall (-Y) flanking open doorway
    add_box(bm_thatch, (0.86, 0.14, wall_h), (-0.99, -hd + 0.10, wall_cz))
    add_box(bm_thatch, (0.86, 0.14, wall_h), (0.99, -hd + 0.10, wall_cz))
    add_box(bm_thatch, (1.16, 0.14, 0.28), (0.0, -hd + 0.10, wall_top - 0.14))

    # Horizontal woven reed lash bands across exterior walls
    for tz in (floor_z + 0.58, floor_z + 1.28):
        add_box(bm_lash, (hw * 1.96, 0.17, 0.075), (0.0, hd - 0.10, tz))
        add_box(bm_lash, (0.17, hd * 1.96, 0.075), (-hw + 0.10, 0.0, tz))

    # Front & Back triangular gable infill walls under pitched roof
    for gy in (-hd + 0.10, hd - 0.10):
        add_box(bm_thatch, (2.34, 0.13, 0.36), (0.0, gy, wall_top + 0.18))
        add_box(bm_thatch, (1.52, 0.13, 0.34), (0.0, gy, wall_top + 0.52))
        add_box(bm_thatch, (0.74, 0.13, 0.30), (0.0, gy, wall_top + 0.82))

    # 4. Layered Overhanging Shaggy Thatch Roof Eaves + Exposed Rafters
    slope_angle = math.atan2(ridge_z - wall_top, hw + 0.34)
    slope_len = math.hypot(ridge_z - wall_top, hw + 0.46)
    roof_depth = hd * 2.0 + 0.78
    for sx in (-1.0, 1.0):
        cx = sx * (hw * 0.54 + 0.12)
        cz = (wall_top + ridge_z) * 0.5 - 0.05
        # Main thick woven thatch roof deck
        add_box(
            bm_thatch,
            (slope_len, roof_depth, 0.18),
            (cx, 0.0, cz),
            (0.0, sx * slope_angle, 0.0),
        )
        # 3 overlapping stepped thatch shingle courses for rich layered roof volume
        courses = [
            (0.86, wall_top + 0.16, 0.36, 0.11, bm_dark),
            (0.56, wall_top + 0.54, 0.34, 0.10, bm_thatch),
            (0.26, wall_top + 0.90, 0.32, 0.10, bm_dark),
        ]
        for x_frac, cz_c, len_frac, thick_c, bm_c in courses:
            add_box(
                bm_c,
                (slope_len * len_frac, roof_depth + 0.08, thick_c),
                (sx * (hw * x_frac + 0.18), 0.0, cz_c),
                (0.0, sx * (slope_angle + 0.05), 0.0),
            )
        # Shaggy overhanging thatch eave fringe tufts along the lower roof drip-edge
        for k in range(7):
            fy = -roof_depth * 0.42 + k * (roof_depth * 0.84 / 6.0)
            tuft_len = 0.32 + (0.08 if k % 2 == 0 else -0.04)
            add_box(
                bm_thatch if k % 2 == 0 else bm_dark,
                (tuft_len, 0.42, 0.09),
                (sx * (hw + 0.42), fy, wall_top - 0.09 - (0.02 if k % 2 == 0 else 0.0)),
                (0.0, sx * (slope_angle + 0.14), 0.0),
            )
        # Exposed front & back roof rafters
        for ry in (-hd - 0.24, hd + 0.24):
            add_cylinder_between(
                bm_timber,
                (0.0, ry, ridge_z - 0.08),
                (sx * (hw + 0.38), ry, wall_top - 0.16),
                0.072,
                0.072,
                segments=6,
            )

    # Ridge pole & overhanging woven thatch ridge cap
    add_cylinder_between(
        bm_timber, (0.0, -hd - 0.48, ridge_z - 0.04), (0.0, hd + 0.48, ridge_z - 0.04), 0.095, 0.095, segments=7
    )
    add_box(bm_dark, (0.40, roof_depth + 0.12, 0.16), (0.0, 0.0, ridge_z + 0.05))

    # 5. Cozy Hide Bedroll + Rolled Pillow inside on the floor
    add_box(bm_bed, (0.76, 1.48, 0.10), (-0.56, 0.42, floor_z + 0.09))
    add_cylinder_between(
        bm_lash, (-0.88, 1.02, floor_z + 0.16), (-0.24, 1.02, floor_z + 0.16), 0.11, 0.11, segments=7
    )

    new_mesh_object(bpy, "HutTimber", bm_timber, mat_timber)
    new_mesh_object(bpy, "HutThatch", bm_thatch, mat_thatch)
    new_mesh_object(bpy, "HutThatchTrim", bm_dark, mat_thatch_dark)
    new_mesh_object(bpy, "HutLashing", bm_lash, mat_lash)
    new_mesh_object(bpy, "HutBedroll", bm_bed, mat_bedroll)


# ---------------------------------------------------------------------------
# 3. PALM TREE (pivot: bottom-center, targetHeight: 7.4, maxTri: 1200, maxMat: 4)
# ---------------------------------------------------------------------------
def build_palm_tree(bpy: Any) -> None:
    """Curved segmented tropical palm trunk, 3 coconuts & 9 arching serrated emerald fronds."""
    mat_trunk = make_material(bpy, "PalmTrunkWarm", "#8A6340", roughness=0.78)
    mat_coconut = make_material(bpy, "PalmCoconutBrown", "#5E3E28", roughness=0.72)
    mat_frond_dark = make_material(bpy, "PalmFrondDeep", "#3D8430", roughness=0.66)
    mat_frond_light = make_material(bpy, "PalmFrondSunlit", "#5AA642", roughness=0.62)

    bm_trunk = bmesh.new()
    bm_coconut = bmesh.new()
    bm_dark = bmesh.new()
    bm_light = bmesh.new()

    # 1. Gently curved 8-segment ringed tropical trunk (resting flush at z=0)
    trunk_pts = [
        (0.00, 0.00, 0.00, 0.35),
        (0.06, -0.04, 0.80, 0.27),
        (0.16, -0.10, 1.66, 0.24),
        (0.28, -0.15, 2.54, 0.215),
        (0.38, -0.19, 3.44, 0.195),
        (0.44, -0.19, 4.38, 0.18),
        (0.44, -0.16, 5.34, 0.16),
        (0.39, -0.12, 6.26, 0.145),
    ]
    for i in range(len(trunk_pts) - 1):
        x0, y0, z0, r0 = trunk_pts[i]
        x1, y1, z1, r1 = trunk_pts[i + 1]
        add_cylinder_between(bm_trunk, (x0, y0, z0), (x1, y1, z1), r0, r1 * 1.09, segments=6)

    crown = Vector((0.39, -0.12, 6.28))
    add_blob(bm_trunk, (crown.x, crown.y, crown.z), (0.22, 0.22, 0.22), subdivisions=1)

    # 2. Three chunky coconuts clustered cleanly beneath the palm crown
    for i in range(3):
        ang = (i / 3.0) * math.tau + 0.5
        add_blob(
            bm_coconut,
            (crown.x + math.cos(ang) * 0.21, crown.y + math.sin(ang) * 0.21, crown.z - 0.22),
            (0.14, 0.14, 0.16),
            subdivisions=1,
        )

    # 3. Nine arching serrated tropical fronds (5 upper sunlit + 4 lower deep-emerald tier)
    frond_specs = [
        # (azimuth_deg, length, arch_lift, droop_end, is_light)
        (12, 2.75, 1.05, -0.25, True),
        (84, 2.65, 0.98, -0.30, True),
        (156, 2.78, 1.08, -0.22, True),
        (228, 2.68, 0.96, -0.28, True),
        (300, 2.72, 1.02, -0.24, True),
        (48, 2.55, 0.58, -0.68, False),
        (138, 2.48, 0.52, -0.72, False),
        (228 + 36, 2.58, 0.56, -0.70, False),
        (342, 2.46, 0.54, -0.66, False),
    ]
    for az_deg, frond_len, arch_lift, droop_end, is_light in frond_specs:
        az = math.radians(az_deg)
        bm_leaf = bm_light if is_light else bm_dark
        ca, sa = math.cos(az), math.sin(az)
        px_dir, py_dir = -sa, ca
        # Serrated alternating wide/narrow stations along the frond spine for notched palm silhouette
        steps = [
            (0.00, 0.02, 0.10, 0.055),
            (0.18, arch_lift * 0.68, 0.36, 0.060),
            (0.30, arch_lift * 0.88, 0.22, 0.055),
            (0.46, arch_lift * 0.98, 0.48, 0.058),
            (0.58, arch_lift * 0.86, 0.26, 0.052),
            (0.74, arch_lift * 0.45, 0.40, 0.048),
            (0.86, arch_lift * 0.05, 0.18, 0.040),
            (1.00, droop_end, 0.04, 0.028),
        ]
        tmp = bmesh.new()
        rings: list[list[Any]] = []
        for t, dz, hw_leaf, thick in steps:
            r_dist = t * frond_len
            cx = crown.x + ca * r_dist
            cy = crown.y + sa * r_dist
            cz = crown.z + dz
            v_top = tmp.verts.new((cx, cy, cz + thick * 0.65))
            v_right = tmp.verts.new((cx + px_dir * hw_leaf, cy + py_dir * hw_leaf, cz - thick * 0.55))
            v_bot = tmp.verts.new((cx, cy, cz - thick * 0.80))
            v_left = tmp.verts.new((cx - px_dir * hw_leaf, cy - py_dir * hw_leaf, cz - thick * 0.55))
            rings.append([v_top, v_right, v_bot, v_left])
        for s in range(len(rings) - 1):
            r0, r1 = rings[s], rings[s + 1]
            for k in range(4):
                kn = (k + 1) % 4
                tmp.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
        tmp.faces.new(list(reversed(rings[0])))
        tmp.faces.new(rings[-1])
        merge_tmp(bm_leaf, tmp)

    new_mesh_object(bpy, "PalmTrunk", bm_trunk, mat_trunk)
    new_mesh_object(bpy, "PalmCoconuts", bm_coconut, mat_coconut)
    new_mesh_object(bpy, "PalmFrondsDark", bm_dark, mat_frond_dark)
    new_mesh_object(bpy, "PalmFrondsLight", bm_light, mat_frond_light)


# ---------------------------------------------------------------------------
# 4. JUNGLE TREE (pivot: bottom-center, targetHeight: 9.2, maxTri: 1200, maxMat: 4)
# ---------------------------------------------------------------------------
def build_jungle_tree(bpy: Any) -> None:
    """Twisted mossy tropical jungle tree with buttress roots & lush multi-tier emerald canopy."""
    mat_bark = make_material(bpy, "JungleBarkMossy", "#6B523B", roughness=0.80)
    mat_deep = make_material(bpy, "JungleCanopyDeep", "#2B622D", roughness=0.72)
    mat_mid = make_material(bpy, "JungleCanopyMid", "#3F8436", roughness=0.68)
    mat_sun = make_material(bpy, "JungleCanopySun", "#5EA645", roughness=0.64)

    bm_bark = bmesh.new()
    bm_deep = bmesh.new()
    bm_mid = bmesh.new()
    bm_sun = bmesh.new()

    # 1. Flared tropical buttress roots merging seamlessly into a thick grounded trunk base at z=0
    add_cylinder_between(bm_bark, (0.0, 0.0, 0.0), (0.0, 0.0, 1.35), 0.84, 0.56, segments=6)
    for i in range(4):
        ang = (i / 4.0) * math.tau + 0.35
        ca, sa = math.cos(ang), math.sin(ang)
        add_cylinder_between(
            bm_bark,
            (ca * 1.12, sa * 1.12, 0.0),
            (ca * 0.22, sa * 0.22, 1.55),
            0.34,
            0.24,
            segments=5,
        )

    # 2. Twisted organic gnarled main trunk
    trunk_pts = [
        (0.00, 0.00, 1.20, 0.56),
        (0.12, -0.08, 2.25, 0.46),
        (-0.08, 0.10, 3.45, 0.39),
        (0.10, 0.14, 4.65, 0.33),
        (0.04, 0.06, 5.75, 0.24),
    ]
    for i in range(len(trunk_pts) - 1):
        x0, y0, z0, r0 = trunk_pts[i]
        x1, y1, z1, r1 = trunk_pts[i + 1]
        add_cylinder_between(bm_bark, (x0, y0, z0), (x1, y1, z1), r0, r1, segments=6)

    # 3. Four spreading upper boughs supporting broad canopy tiers
    boughs = [
        ((0.08, 0.12, 4.35), (1.75, -0.95, 6.25), 0.25, 0.12),
        ((0.08, 0.12, 4.50), (-1.85, -0.65, 6.45), 0.24, 0.11),
        ((0.06, 0.10, 4.65), (-0.45, 1.85, 6.65), 0.24, 0.11),
        ((0.06, 0.08, 5.10), (1.15, 1.35, 7.20), 0.20, 0.10),
    ]
    for p0, p1, r0, r1 in boughs:
        add_cylinder_between(bm_bark, p0, p1, r0, r1, segments=5)

    # 4. Lush multi-tier broadleaf emerald canopy mounds (faceted icospheres, subd=1)
    # Lower deep-green shaded canopy ring
    deep_mounds = [
        ((1.85, -1.05, 6.15), (1.75, 1.55, 1.05), (0.1, 0.15, 0.4)),
        ((-1.95, -0.70, 6.25), (1.70, 1.50, 1.05), (-0.1, 0.12, 1.2)),
        ((-0.55, 1.95, 6.45), (1.80, 1.55, 1.08), (0.12, -0.1, 2.1)),
        ((1.25, 1.45, 6.85), (1.60, 1.45, 1.00), (-0.08, -0.12, 0.7)),
    ]
    for loc, sc, rot in deep_mounds:
        add_blob(bm_deep, loc, sc, rot=rot, subdivisions=1)

    # Mid-tier vibrant emerald canopy volume
    mid_mounds = [
        ((0.15, -1.35, 7.15), (1.85, 1.65, 1.15), (0.05, 0.08, 0.9)),
        ((-1.25, 0.75, 7.35), (1.75, 1.60, 1.15), (-0.06, 0.10, 1.8)),
        ((1.35, 0.35, 7.45), (1.70, 1.55, 1.12), (0.08, -0.05, 2.5)),
        ((0.05, 0.25, 7.65), (1.95, 1.85, 1.25), (0.0, 0.0, 0.3)),
    ]
    for loc, sc, rot in mid_mounds:
        add_blob(bm_mid, loc, sc, rot=rot, subdivisions=1)

    # Upper sunlit emerald crown clusters peaking at z=9.2
    sun_mounds = [
        ((0.45, -0.45, 8.25), (1.45, 1.35, 0.95), (0.1, -0.08, 0.5)),
        ((-0.75, 0.45, 8.35), (1.35, 1.25, 0.90), (-0.08, 0.1, 1.6)),
        ((0.05, 0.05, 8.62), (1.15, 1.08, 0.65), (0.04, 0.06, 2.2)),
    ]
    for loc, sc, rot in sun_mounds:
        add_blob(bm_sun, loc, sc, rot=rot, subdivisions=1)

    new_mesh_object(bpy, "JungleTreeTrunk", bm_bark, mat_bark)
    new_mesh_object(bpy, "JungleCanopyDeep", bm_deep, mat_deep)
    new_mesh_object(bpy, "JungleCanopyMid", bm_mid, mat_mid)
    new_mesh_object(bpy, "JungleCanopySun", bm_sun, mat_sun)


# ---------------------------------------------------------------------------
# 5. ISLAND BOULDER (pivot: bottom-center, targetHeight: 2.1, maxTri: 900, maxMat: 3)
# ---------------------------------------------------------------------------
def build_island_boulder(bpy: Any) -> None:
    """Chunky faceted weathered coastal slate rock boulder with limestone & ochre flint strata."""
    mat_slate = make_material(bpy, "BoulderSlateMain", "#6B747C", roughness=0.78)
    mat_light = make_material(bpy, "BoulderLimestone", "#929082", roughness=0.76)
    mat_ochre = make_material(bpy, "BoulderOchreStrata", "#9C7E5A", roughness=0.74)

    bm_slate = bmesh.new()
    bm_light = bmesh.new()
    bm_ochre = bmesh.new()

    # Primary interlocking craggy coastal boulder seated solidly at z=0
    add_blob(
        bm_slate,
        (0.0, 0.0, 0.90),
        (1.38, 1.16, 1.12),
        rot=(0.12, -0.16, 0.30),
        subdivisions=2,
        flatten_bottom_z=0.0,
    )
    # Interlocking slate shoulder crags hugging the main mass
    add_blob(
        bm_slate,
        (-0.82, -0.36, 0.58),
        (0.84, 0.78, 0.72),
        rot=(-0.14, 0.22, 1.10),
        subdivisions=1,
        flatten_bottom_z=0.0,
    )
    add_blob(
        bm_slate,
        (0.76, 0.42, 0.52),
        (0.82, 0.76, 0.66),
        rot=(0.18, 0.14, 2.20),
        subdivisions=1,
        flatten_bottom_z=0.0,
    )

    # Bold weathered lighter limestone crown cap & side shelf cleanly emerging above the slate
    add_blob(
        bm_light,
        (0.24, -0.18, 1.38),
        (0.92, 0.78, 0.72),
        rot=(-0.10, 0.22, 0.72),
        subdivisions=1,
        flatten_bottom_z=0.0,
    )
    add_blob(
        bm_light,
        (-0.56, 0.36, 0.96),
        (0.74, 0.68, 0.62),
        rot=(0.16, -0.18, 1.85),
        subdivisions=1,
        flatten_bottom_z=0.0,
    )

    # Embedded warm flint-ochre mineral ledges integrated into the lower boulder flanks
    add_blob(
        bm_ochre,
        (0.62, -0.44, 0.48),
        (0.74, 0.62, 0.54),
        rot=(0.14, -0.20, 0.50),
        subdivisions=1,
        flatten_bottom_z=0.0,
    )
    add_blob(
        bm_ochre,
        (-0.58, 0.48, 0.42),
        (0.66, 0.58, 0.48),
        rot=(-0.16, 0.18, 2.65),
        subdivisions=1,
        flatten_bottom_z=0.0,
    )

    new_mesh_object(bpy, "BoulderSlate", bm_slate, mat_slate)
    new_mesh_object(bpy, "BoulderLimestone", bm_light, mat_light)
    new_mesh_object(bpy, "BoulderOchreStrata", bm_ochre, mat_ochre)


# ---------------------------------------------------------------------------
# 6. BERRY BUSH (pivot: bottom-center, targetHeight: 1.15, maxTri: 1100, maxMat: 5)
# ---------------------------------------------------------------------------
def build_berry_bush(bpy: Any) -> None:
    """Lush layered tropical island shrub studded with crisp Tintoberry & Azulberry clusters."""
    mat_stem = make_material(bpy, "BushWoodyStem", "#5E452F", roughness=0.82)
    mat_dark = make_material(bpy, "BushLeafDeep", "#2D6B2C", roughness=0.70)
    mat_light = make_material(bpy, "BushLeafSunlit", "#4C963A", roughness=0.66)
    mat_red = make_material(bpy, "BushTintoberry", "#E03A4A", roughness=0.36)
    mat_blue = make_material(bpy, "BushAzulberry", "#4A6DF0", roughness=0.36)

    bm_stem = bmesh.new()
    bm_dark = bmesh.new()
    bm_light = bmesh.new()
    bm_red = bmesh.new()
    bm_blue = bmesh.new()

    # 1. Short gnarled woody shrub base stems rooted flush at z=0
    add_cylinder_between(bm_stem, (0.0, 0.0, 0.0), (0.0, 0.0, 0.34), 0.14, 0.09, segments=5)
    for i in range(4):
        ang = (i / 4.0) * math.tau + 0.4
        add_cylinder_between(
            bm_stem,
            (0.0, 0.0, 0.06),
            (math.cos(ang) * 0.34, math.sin(ang) * 0.34, 0.38),
            0.065,
            0.035,
            segments=5,
        )

    # 2. Lower deep-green dense shrub foliage lobes seated cleanly near ground
    lower_lobes = [
        ((0.44, 0.12, 0.38), (0.48, 0.42, 0.36), (0.12, -0.15, 0.2)),
        ((-0.42, 0.20, 0.36), (0.46, 0.42, 0.34), (-0.10, 0.18, 1.3)),
        ((0.06, -0.44, 0.36), (0.46, 0.40, 0.34), (0.16, 0.08, 2.1)),
        ((-0.10, 0.44, 0.40), (0.48, 0.42, 0.36), (-0.14, -0.10, 0.8)),
        ((0.0, 0.0, 0.56), (0.52, 0.50, 0.46), (0.05, 0.04, 0.5)),
    ]
    for loc, sc, rot in lower_lobes:
        add_blob(bm_dark, loc, sc, rot=rot, subdivisions=1, flatten_bottom_z=0.04)

    # 3. Upper sunlit fern/broadleaf crown clusters
    upper_lobes = [
        ((0.30, -0.26, 0.66), (0.38, 0.34, 0.30), (0.14, -0.18, 0.6)),
        ((-0.32, -0.22, 0.64), (0.36, 0.34, 0.29), (-0.12, 0.16, 1.7)),
        ((0.24, 0.30, 0.70), (0.36, 0.34, 0.30), (-0.10, -0.14, 2.4)),
        ((-0.24, 0.26, 0.72), (0.36, 0.32, 0.29), (0.12, 0.12, 0.9)),
        ((0.02, -0.02, 0.88), (0.38, 0.36, 0.27), (0.06, -0.05, 1.2)),
    ]
    for loc, sc, rot in upper_lobes:
        add_blob(bm_light, loc, sc, rot=rot, subdivisions=1)

    # 4. Crisp small multi-color berry clusters nestled visibly on outer foliage surfaces (zero floating!)
    red_clusters = [
        (0.56, -0.34, 0.70),
        (0.64, -0.24, 0.62),
        (-0.56, 0.18, 0.68),
        (-0.52, 0.28, 0.74),
        (0.18, -0.62, 0.58),
        (0.08, -0.64, 0.50),
        (0.22, 0.16, 1.07),
        (0.30, 0.08, 1.01),
        (-0.42, -0.46, 0.64),
        (0.68, 0.16, 0.56),
    ]
    for bx, by, bz in red_clusters:
        add_blob(bm_red, (bx, by, bz), (0.064, 0.064, 0.064), subdivisions=1)

    blue_clusters = [
        (-0.36, -0.50, 0.72),
        (-0.26, -0.54, 0.64),
        (0.40, 0.50, 0.72),
        (0.30, 0.56, 0.64),
        (-0.20, 0.10, 1.08),
        (-0.28, 0.18, 1.01),
        (0.58, 0.34, 0.66),
        (-0.62, -0.14, 0.56),
    ]
    for bx, by, bz in blue_clusters:
        add_blob(bm_blue, (bx, by, bz), (0.062, 0.062, 0.062), subdivisions=1)

    new_mesh_object(bpy, "BushStems", bm_stem, mat_stem)
    new_mesh_object(bpy, "BushLeavesDark", bm_dark, mat_dark)
    new_mesh_object(bpy, "BushLeavesLight", bm_light, mat_light)
    new_mesh_object(bpy, "BushRedBerries", bm_red, mat_red)
    new_mesh_object(bpy, "BushBlueBerries", bm_blue, mat_blue)


# ---------------------------------------------------------------------------
# 7. STORAGE BOX (pivot: bottom-center, targetHeight: 0.85, maxTri: 1100, maxMat: 4)
# ---------------------------------------------------------------------------
def build_storage_box(bpy: Any) -> None:
    """Notched ARK wooden plank storage chest with dark forged iron straps & brass clasp facing -Y."""
    mat_plank = make_material(bpy, "BoxTimberPlank", "#926740", roughness=0.76)
    mat_frame = make_material(bpy, "BoxTimberFrame", "#6B4628", roughness=0.78)
    mat_iron = make_material(bpy, "BoxForgedIron", "#3F4852", roughness=0.44, metallic=0.46)
    mat_clasp = make_material(bpy, "BoxBrassClasp", "#D6AE4A", roughness=0.36, metallic=0.48)

    bm_plank = bmesh.new()
    bm_frame = bmesh.new()
    bm_iron = bmesh.new()
    bm_clasp = bmesh.new()

    # Dimensions: 1.24m wide (X), 0.78m deep (Y), 0.85m tall (Z)
    # 1. Two sturdy timber skid feet resting flush at z=0
    for sx in (-0.48, 0.48):
        add_box(bm_frame, (0.16, 0.74, 0.09), (sx, 0.0, 0.045))

    # 2. Main plank chest body (z=0.09 .. 0.64)
    add_box(bm_plank, (1.14, 0.68, 0.54), (0.0, 0.0, 0.36))
    # Horizontal plank groove relief bands on front, back & sides
    for pz in (0.20, 0.36, 0.52):
        add_box(bm_plank, (1.17, 0.70, 0.125), (0.0, 0.0, pz))

    # 4 notched timber corner posts & top/bottom frame rails
    for sx in (-0.56, 0.56):
        for sy in (-0.33, 0.33):
            add_box(bm_frame, (0.11, 0.11, 0.56), (sx, sy, 0.37))
    add_box(bm_frame, (1.22, 0.74, 0.07), (0.0, 0.0, 0.12))
    add_box(bm_frame, (1.22, 0.74, 0.07), (0.0, 0.0, 0.62))

    # 3. Overhanging slightly crowned plank lid (z=0.65 .. 0.85)
    add_box(bm_plank, (1.24, 0.78, 0.13), (0.0, 0.0, 0.72))
    add_box(bm_plank, (1.18, 0.64, 0.07), (0.0, 0.0, 0.815))
    # Lid end-cap timber trim ribs
    for sx in (-0.59, 0.59):
        add_box(bm_frame, (0.08, 0.80, 0.16), (sx, 0.0, 0.73))

    # 4. Dark forged iron straps wrapping chest body & lid + rear hinges
    for sx in (-0.36, 0.36):
        # Vertical front & back body straps
        add_box(bm_iron, (0.075, 0.76, 0.54), (sx, 0.0, 0.37))
        # Over-the-lid iron arch strap
        add_box(bm_iron, (0.08, 0.81, 0.14), (sx, 0.0, 0.73))
        add_box(bm_iron, (0.08, 0.68, 0.08), (sx, 0.0, 0.82))
        # Rear hinge barrel (+Y)
        add_cylinder_between(
            bm_iron, (sx - 0.05, 0.39, 0.65), (sx + 0.05, 0.39, 0.65), 0.032, 0.032, segments=6
        )

    # Forged iron side carry handles (±X)
    for sx in (-1.0, 1.0):
        add_box(bm_iron, (0.04, 0.24, 0.05), (sx * 0.61, 0.0, 0.45))
        add_box(bm_iron, (0.07, 0.18, 0.04), (sx * 0.635, 0.0, 0.40))

    # 5. Front brass/iron lock plate, hasp & ring facing -Y
    add_box(bm_iron, (0.20, 0.05, 0.22), (0.0, -0.375, 0.58))
    add_box(bm_clasp, (0.11, 0.06, 0.18), (0.0, -0.395, 0.61))
    add_box(bm_clasp, (0.08, 0.07, 0.07), (0.0, -0.41, 0.54))

    new_mesh_object(bpy, "StorageBoxPlanks", bm_plank, mat_plank)
    new_mesh_object(bpy, "StorageBoxFrame", bm_frame, mat_frame)
    new_mesh_object(bpy, "StorageBoxIron", bm_iron, mat_iron)
    new_mesh_object(bpy, "StorageBoxClasp", bm_clasp, mat_clasp)


# ---------------------------------------------------------------------------
# 8. WOOD SHELTER (pivot: bottom-center, targetHeight: 3.45, maxTri: 2000, maxMat: 5)
# ---------------------------------------------------------------------------
def build_wood_shelter(bpy: Any) -> None:
    """Detailed notched-log ARK timber cabin with elevated porch deck, plank door & pitched roof."""
    mat_log = make_material(bpy, "WoodShelterLog", "#7D5636", roughness=0.78)
    mat_beam = make_material(bpy, "WoodShelterBeam", "#5A3C23", roughness=0.82)
    mat_plank = make_material(bpy, "WoodShelterPlank", "#9E7044", roughness=0.76)
    mat_roof = make_material(bpy, "WoodShelterShingle", "#64442A", roughness=0.80)
    mat_iron = make_material(bpy, "WoodShelterIron", "#404952", roughness=0.46, metallic=0.48)

    bm_log = bmesh.new()
    bm_beam = bmesh.new()
    bm_plank = bmesh.new()
    bm_roof = bmesh.new()
    bm_iron = bmesh.new()

    hw = 1.60
    hd = 1.62
    floor_z = 0.34
    wall_top = 2.34
    ridge_z = 3.45

    # 1. Elevated timber foundation stilts, perimeter joists & front porch deck (y = -hd - 0.56 .. +hd)
    for px in (-hw + 0.12, 0.0, hw - 0.12):
        for py in (-hd - 0.46, -hd + 0.12, hd - 0.12):
            add_cylinder_between(bm_beam, (px, py, 0.0), (px, py, floor_z + 0.02), 0.13, 0.12, segments=6)
    add_box(bm_beam, (hw * 2.12, hd * 2.08 + 0.60, 0.16), (0.0, -0.26, floor_z - 0.06))
    # Deck planks running cleanly across cabin floor + front porch
    for k in range(10):
        py = -hd - 0.46 + k * ((hd * 2.0 + 0.42) / 9.0)
        add_box(bm_plank, (hw * 2.04, 0.30, 0.05), (0.0, py, floor_z + 0.025))
    # Front timber step leading onto porch (-Y)
    add_box(bm_beam, (1.28, 0.30, 0.16), (0.0, -hd - 0.66, 0.08))
    add_box(bm_plank, (1.32, 0.32, 0.05), (0.0, -hd - 0.66, 0.17))

    # Porch corner rails flanking entrance
    for sx in (-1.0, 1.0):
        rx = sx * (hw - 0.12)
        add_cylinder_between(bm_beam, (rx, -hd - 0.46, floor_z), (rx, -hd - 0.46, floor_z + 0.88), 0.075, 0.07, segments=6)
        add_cylinder_between(bm_beam, (rx, -hd - 0.46, floor_z + 0.80), (rx, -hd + 0.08, floor_z + 0.80), 0.06, 0.06, segments=6)
        add_cylinder_between(bm_beam, (rx, -hd - 0.46, floor_z + 0.80), (sx * 0.64, -hd - 0.46, floor_z + 0.80), 0.06, 0.06, segments=6)
        add_cylinder_between(bm_beam, (sx * 0.64, -hd - 0.46, floor_z), (sx * 0.64, -hd - 0.46, floor_z + 0.86), 0.068, 0.064, segments=6)

    # 2. Notched horizontal cabin log courses (7 stacked courses with protruding corner saddle notches!)
    num_courses = 7
    course_h = (wall_top - floor_z) / num_courses
    for c in range(num_courses):
        lz = floor_z + course_h * (c + 0.5)
        r_log = course_h * 0.54
        # Back wall (+Y) full notched log
        add_cylinder_between(bm_log, (-hw - 0.16, hd - 0.10, lz), (hw + 0.16, hd - 0.10, lz), r_log, r_log, segments=6)
        # Left wall (-X) full notched log
        add_cylinder_between(bm_log, (-hw + 0.10, -hd - 0.12, lz), (-hw + 0.10, hd + 0.14, lz), r_log, r_log, segments=6)
        # Right wall (+X) with framed side window gap on middle 3 courses
        if 2 <= c <= 4:
            add_cylinder_between(bm_log, (hw - 0.10, -hd - 0.12, lz), (hw - 0.10, -0.52, lz), r_log, r_log, segments=6)
            add_cylinder_between(bm_log, (hw - 0.10, 0.52, lz), (hw - 0.10, hd + 0.14, lz), r_log, r_log, segments=6)
        else:
            add_cylinder_between(bm_log, (hw - 0.10, -hd - 0.12, lz), (hw - 0.10, hd + 0.14, lz), r_log, r_log, segments=6)
        # Front wall (-Y) flanking enterable doorway on courses 0..5, continuous lintel log on top course
        if c < 6:
            add_cylinder_between(bm_log, (-hw - 0.16, -hd + 0.10, lz), (-0.56, -hd + 0.10, lz), r_log, r_log, segments=6)
            add_cylinder_between(bm_log, (0.56, -hd + 0.10, lz), (hw + 0.16, -hd + 0.10, lz), r_log, r_log, segments=6)
        else:
            add_cylinder_between(bm_log, (-hw - 0.16, -hd + 0.10, lz), (hw + 0.16, -hd + 0.10, lz), r_log, r_log, segments=6)

    # Corner vertical timber reinforcements, doorway jambs, window sill/frame & iron corner brackets
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            add_box(bm_beam, (0.15, 0.15, wall_top - floor_z + 0.08), (sx * (hw - 0.10), sy * (hd - 0.10), (floor_z + wall_top) * 0.5))
            add_box(bm_iron, (0.19, 0.19, 0.10), (sx * (hw - 0.10), sy * (hd - 0.10), wall_top - 0.16))
        # Doorway vertical jambs
        add_box(bm_beam, (0.12, 0.22, 1.78), (sx * 0.58, -hd + 0.10, floor_z + 0.89))
    add_box(bm_beam, (1.30, 0.24, 0.12), (0.0, -hd + 0.10, floor_z + 1.78))
    # Window frame on right wall (+X)
    add_box(bm_beam, (0.24, 1.12, 0.10), (hw - 0.10, 0.0, floor_z + course_h * 2.0))
    add_box(bm_beam, (0.24, 1.12, 0.10), (hw - 0.10, 0.0, floor_z + course_h * 5.0))
    add_box(bm_beam, (0.22, 0.10, course_h * 3.1), (hw - 0.10, -0.52, floor_z + course_h * 3.5))
    add_box(bm_beam, (0.22, 0.10, course_h * 3.1), (hw - 0.10, 0.52, floor_z + course_h * 3.5))

    # Warm hinged plank door swung invitingly half-open to the left so shelter is clearly enterable!
    door_rot_z = -1.05
    door_w = 0.94
    hinge_x, hinge_y = -0.52, -hd + 0.04
    door_cx = hinge_x + math.cos(door_rot_z) * (door_w * 0.5)
    door_cy = hinge_y + math.sin(door_rot_z) * (door_w * 0.5)
    add_box(bm_plank, (door_w, 0.09, 1.66), (door_cx, door_cy, floor_z + 0.86), (0.0, 0.0, door_rot_z))
    for hz in (floor_z + 0.44, floor_z + 1.28):
        add_box(bm_iron, (door_w * 0.86, 0.12, 0.09), (door_cx, door_cy, hz), (0.0, 0.0, door_rot_z))

    # 3. Gable timber infill triangles (front & back)
    for gy in (-hd + 0.10, hd - 0.10):
        add_box(bm_plank, (2.48, 0.14, 0.36), (0.0, gy, wall_top + 0.18))
        add_box(bm_plank, (1.62, 0.14, 0.34), (0.0, gy, wall_top + 0.52))
        add_box(bm_plank, (0.78, 0.14, 0.30), (0.0, gy, wall_top + 0.84))

    # 4. Overhanging Pitched Heavy Timber Shingle Roof + Exposed Ridge Beam & Rafters
    slope_angle = math.atan2(ridge_z - wall_top, hw + 0.34)
    slope_len = math.hypot(ridge_z - wall_top, hw + 0.46)
    roof_depth = hd * 2.0 + 1.04
    roof_cy = -0.14
    for sx in (-1.0, 1.0):
        cx = sx * (hw * 0.54 + 0.10)
        cz = (wall_top + ridge_z) * 0.5 - 0.04
        add_box(bm_roof, (slope_len, roof_depth, 0.16), (cx, roof_cy, cz), (0.0, sx * slope_angle, 0.0))
        # Stepped wooden roof shake trim battens
        for x_frac, cz_c in ((0.84, wall_top + 0.18), (0.50, wall_top + 0.58), (0.18, wall_top + 0.94)):
            add_box(
                bm_beam,
                (0.24, roof_depth + 0.06, 0.075),
                (sx * (hw * x_frac + 0.14), roof_cy, cz_c),
                (0.0, sx * slope_angle, 0.0),
            )
        # Exposed front & back roof rafters
        for ry in (-hd - 0.48, hd + 0.24):
            add_cylinder_between(
                bm_beam,
                (0.0, ry, ridge_z - 0.06),
                (sx * (hw + 0.36), ry, wall_top - 0.14),
                0.08,
                0.075,
                segments=6,
            )

    # Heavy ridge log & iron ridge cap plates
    add_cylinder_between(
        bm_beam, (0.0, -hd - 0.68, ridge_z - 0.02), (0.0, hd + 0.42, ridge_z - 0.02), 0.105, 0.105, segments=7
    )
    add_box(bm_iron, (0.34, roof_depth + 0.08, 0.10), (0.0, roof_cy, ridge_z + 0.06))

    new_mesh_object(bpy, "WoodShelterLogs", bm_log, mat_log)
    new_mesh_object(bpy, "WoodShelterBeams", bm_beam, mat_beam)
    new_mesh_object(bpy, "WoodShelterPlanks", bm_plank, mat_plank)
    new_mesh_object(bpy, "WoodShelterRoof", bm_roof, mat_roof)
    new_mesh_object(bpy, "WoodShelterIron", bm_iron, mat_iron)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "campfire")
    if variant == "campfire":
        build_campfire(bpy)
    elif variant == "thatch-hut":
        build_thatch_hut(bpy)
    elif variant == "wood-shelter":
        build_wood_shelter(bpy)
    elif variant == "palm-tree":
        build_palm_tree(bpy)
    elif variant == "jungle-tree":
        build_jungle_tree(bpy)
    elif variant == "island-boulder":
        build_island_boulder(bpy)
    elif variant == "berry-bush":
        build_berry_bush(bpy)
    elif variant == "storage-box":
        build_storage_box(bpy)
    else:
        raise ValueError(f"Unknown structures variant: {variant!r}")
