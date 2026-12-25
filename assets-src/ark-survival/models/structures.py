"""Procedural Blender generators for ARK survival structures & island foliage.

Variants (via params["variant"]):
  - "campfire"   : Stone-ring beach campfire with crossed charred logs, ember bed & layered flames
  - "thatch-hut" : Raised timber-and-thatch beach shelter with open -Y doorway, side window & bedroll
  - "palm-tree"  : Gently curved segmented tropical palm trunk, 3 coconuts & 7 arching serrated fronds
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
    roughness: float = 0.78,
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
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivisions, radius=1.0)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0)), verts=tmp.verts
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
    mat_stone = make_material(bpy, "CampfireStone", "#5B6268", roughness=0.88)
    mat_log = make_material(bpy, "CampfireLogChar", "#4A3322", roughness=0.86)
    mat_ember = make_material(
        bpy,
        "CampfireEmbers",
        "#C83210",
        roughness=0.55,
        emission_hex="#D93B12",
        emission_strength=1.1,
    )
    mat_flame_outer = make_material(
        bpy,
        "CampfireFlameOrange",
        "#F55E0B",
        roughness=0.35,
        emission_hex="#F5620A",
        emission_strength=1.35,
    )
    mat_flame_inner = make_material(
        bpy,
        "CampfireFlameGold",
        "#FFE047",
        roughness=0.22,
        emission_hex="#FFE255",
        emission_strength=2.1,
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
        )

    # Glowing coal & ember mound at base
    add_cylinder_between(bm_ember, (0.0, 0.0, 0.0), (0.0, 0.0, 0.10), 0.35, 0.25, segments=9)
    for i in range(6):
        ang = (i / 6.0) * math.tau + 0.3
        add_blob(bm_ember, (math.cos(ang) * 0.16, math.sin(ang) * 0.16, 0.09), (0.06, 0.05, 0.045), subdivisions=1)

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

    # Stylized layered flame tongues (vivid fiery orange outer petals + bright golden-yellow inner tongues)
    # 4 outer fiery orange flame tongues arranged slightly outward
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
    # Central tall golden-yellow flame spire + 3 staggered gold tongues peeking clearly between outer petals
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
    """Classic ARK beach shelter: timber foundation, thatch walls, open -Y door, pitched roof & bedroll."""
    mat_timber = make_material(bpy, "HutTimberFrame", "#6E4B2F", roughness=0.84)
    mat_thatch = make_material(bpy, "HutThatchGold", "#D8C382", roughness=0.90)
    mat_thatch_dark = make_material(bpy, "HutThatchTrim", "#B39652", roughness=0.92)
    mat_lash = make_material(bpy, "HutFiberLash", "#8C6D46", roughness=0.88)
    mat_bedroll = make_material(bpy, "HutBedrollHide", "#A8563A", roughness=0.82)

    bm_timber = bmesh.new()
    bm_thatch = bmesh.new()
    bm_dark = bmesh.new()
    bm_lash = bmesh.new()
    bm_bed = bmesh.new()

    # Dimensions: 3.0m wide (X), 3.0m deep (Y), ~3.3m tall (Z)
    hw = 1.48  # half-width
    hd = 1.48  # half-depth
    floor_z = 0.28
    wall_top = 2.18
    ridge_z = 3.28

    # 1. Raised Lashed Timber Foundation resting flush at z=0
    # 4 corner foundation pilings + 2 mid supports
    for px in (-hw + 0.10, 0.0, hw - 0.10):
        for py in (-hd + 0.10, hd - 0.10):
            add_cylinder_between(bm_timber, (px, py, 0.0), (px, py, floor_z + 0.02), 0.12, 0.11, segments=6)
    # Foundation deck planks
    add_box(bm_timber, (hw * 2.04, hd * 2.04, 0.14), (0.0, 0.0, floor_z - 0.05))
    # Subtle plank ribbing across floor
    for k in range(-3, 4):
        add_box(bm_dark, (hw * 1.94, 0.34, 0.04), (0.0, k * 0.40, floor_z + 0.02))
    # Front doorstep log facing -Y
    add_cylinder_between(bm_timber, (-0.65, -hd - 0.18, 0.10), (0.65, -hd - 0.18, 0.10), 0.10, 0.10, segments=7)

    # 2. Sturdy Corner & Doorway Timber Posts + Fiber Lashings
    posts = [
        (-hw + 0.10, -hd + 0.10),
        (hw - 0.10, -hd + 0.10),
        (-hw + 0.10, hd - 0.10),
        (hw - 0.10, hd - 0.10),
        (-0.56, -hd + 0.10),  # Left door jamb
        (0.56, -hd + 0.10),   # Right door jamb
    ]
    for px, py in posts:
        add_cylinder_between(bm_timber, (px, py, floor_z), (px, py, wall_top + 0.08), 0.095, 0.085, segments=6)
        add_cylinder_between(bm_lash, (px, py, wall_top - 0.12), (px, py, wall_top + 0.04), 0.108, 0.108, segments=6)

    # Horizontal top timber wall plates & doorway lintel
    add_cylinder_between(bm_timber, (-hw - 0.06, -hd + 0.10, wall_top), (hw + 0.06, -hd + 0.10, wall_top), 0.085, 0.085, segments=6)
    add_cylinder_between(bm_timber, (-hw - 0.06, hd - 0.10, wall_top), (hw + 0.06, hd - 0.10, wall_top), 0.085, 0.085, segments=6)
    add_cylinder_between(bm_timber, (-hw + 0.10, -hd - 0.06, wall_top), (-hw + 0.10, hd + 0.06, wall_top), 0.085, 0.085, segments=6)
    add_cylinder_between(bm_timber, (hw - 0.10, -hd - 0.06, wall_top), (hw - 0.10, hd + 0.06, wall_top), 0.085, 0.085, segments=6)
    # Doorway lintel at z=1.92
    add_cylinder_between(bm_timber, (-0.62, -hd + 0.10, 1.92), (0.62, -hd + 0.10, 1.92), 0.075, 0.075, segments=6)

    # 3. Woven Straw-Gold Thatch Walls
    wall_h = wall_top - floor_z
    wall_cz = floor_z + wall_h * 0.5
    # Back wall (+Y)
    add_box(bm_thatch, (hw * 1.90, 0.14, wall_h), (0.0, hd - 0.10, wall_cz))
    # Left wall (-X, solid with bamboo slats)
    add_box(bm_thatch, (0.14, hd * 1.90, wall_h), (-hw + 0.10, 0.0, wall_cz))
    # Right wall (+X) with open side window!
    add_box(bm_thatch, (0.14, 0.90, wall_h), (hw - 0.10, -0.96, wall_cz))
    add_box(bm_thatch, (0.14, 0.90, wall_h), (hw - 0.10, 0.96, wall_cz))
    add_box(bm_thatch, (0.14, 1.10, 0.72), (hw - 0.10, 0.0, floor_z + 0.36))
    add_box(bm_thatch, (0.14, 1.10, 0.42), (hw - 0.10, 0.0, wall_top - 0.21))
    # Window timber sill & header
    add_box(bm_timber, (0.20, 1.10, 0.08), (hw - 0.10, 0.0, floor_z + 0.74))
    add_box(bm_timber, (0.20, 1.10, 0.08), (hw - 0.10, 0.0, wall_top - 0.44))

    # Front wall (-Y) flanking the open doorway (doorway X in [-0.54, +0.54], Z up to 1.92)
    add_box(bm_thatch, (0.86, 0.14, wall_h), (-0.99, -hd + 0.10, wall_cz))
    add_box(bm_thatch, (0.86, 0.14, wall_h), (0.99, -hd + 0.10, wall_cz))
    add_box(bm_thatch, (1.16, 0.14, 0.28), (0.0, -hd + 0.10, wall_top - 0.14))

    # Horizontal woven reed trim bands across exterior walls
    for tz in (floor_z + 0.55, floor_z + 1.25):
        add_box(bm_dark, (hw * 1.96, 0.17, 0.08), (0.0, hd - 0.10, tz))
        add_box(bm_dark, (0.17, hd * 1.96, 0.08), (-hw + 0.10, 0.0, tz))

    # Front & Back triangular gable infill walls under pitched roof
    for gy in (-hd + 0.10, hd - 0.10):
        # Stepped triangular gable fill
        add_box(bm_thatch, (2.30, 0.13, 0.34), (0.0, gy, wall_top + 0.17))
        add_box(bm_thatch, (1.50, 0.13, 0.34), (0.0, gy, wall_top + 0.50))
        add_box(bm_thatch, (0.72, 0.13, 0.30), (0.0, gy, wall_top + 0.80))

    # 4. Pitched Overhanging Layered Thatch Roof + Ridge Pole
    slope_angle = math.atan2(ridge_z - wall_top, hw + 0.28)
    slope_len = math.hypot(ridge_z - wall_top, hw + 0.36)
    roof_depth = hd * 2.0 + 0.68
    for sx in (-1.0, 1.0):
        cx = sx * (hw * 0.52 + 0.10)
        cz = (wall_top + ridge_z) * 0.5 - 0.04
        # Main thick thatch roof slab
        add_box(
            bm_thatch,
            (slope_len, roof_depth, 0.18),
            (cx, 0.0, cz),
            (0.0, sx * slope_angle, 0.0),
        )
        # Stepped thatched eave shingles layers proud of main roof for crisp layered straw silhouette
        add_box(
            bm_dark,
            (slope_len * 0.34, roof_depth + 0.06, 0.10),
            (sx * (hw * 0.84 + 0.14), 0.0, wall_top + 0.22),
            (0.0, sx * slope_angle, 0.0),
        )
        add_box(
            bm_dark,
            (slope_len * 0.28, roof_depth + 0.04, 0.09),
            (sx * (hw * 0.48 + 0.08), 0.0, (wall_top + ridge_z) * 0.5 + 0.14),
            (0.0, sx * slope_angle, 0.0),
        )
        # Exposed front & back roof rafters
        for ry in (-hd - 0.22, hd + 0.22):
            add_cylinder_between(
                bm_timber,
                (0.0, ry, ridge_z - 0.08),
                (sx * (hw + 0.32), ry, wall_top - 0.14),
                0.068,
                0.068,
                segments=6,
            )
    # Ridge pole & woven ridge cap
    add_cylinder_between(bm_timber, (0.0, -hd - 0.42, ridge_z - 0.04), (0.0, hd + 0.42, ridge_z - 0.04), 0.095, 0.095, segments=7)
    add_box(bm_dark, (0.36, roof_depth + 0.08, 0.15), (0.0, 0.0, ridge_z + 0.04))

    # 5. Cozy Hide Bedroll + Rolled Pillow inside on the floor!
    add_box(bm_bed, (0.76, 1.48, 0.10), (-0.56, 0.42, floor_z + 0.09))
    add_cylinder_between(bm_lash, (-0.88, 1.02, floor_z + 0.16), (-0.24, 1.02, floor_z + 0.16), 0.11, 0.11, segments=7)

    new_mesh_object(bpy, "HutTimber", bm_timber, mat_timber)
    new_mesh_object(bpy, "HutThatch", bm_thatch, mat_thatch)
    new_mesh_object(bpy, "HutThatchTrim", bm_dark, mat_thatch_dark)
    new_mesh_object(bpy, "HutLashing", bm_lash, mat_lash)
    new_mesh_object(bpy, "HutBedroll", bm_bed, mat_bedroll)


# ---------------------------------------------------------------------------
# 3. PALM TREE (pivot: bottom-center, targetHeight: 7.4, maxTri: 1100, maxMat: 4)
# ---------------------------------------------------------------------------
def build_palm_tree(bpy: Any) -> None:
    """Curved segmented tropical palm trunk, 3 coconuts & 7 arching solid serrated emerald fronds."""
    mat_trunk = make_material(bpy, "PalmTrunkWarm", "#7B5838", roughness=0.86)
    mat_coconut = make_material(bpy, "PalmCoconutBrown", "#523522", roughness=0.78)
    mat_frond_dark = make_material(bpy, "PalmFrondDeep", "#36752A", roughness=0.72)
    mat_frond_light = make_material(bpy, "PalmFrondSunlit", "#4E9438", roughness=0.68)

    bm_trunk = bmesh.new()
    bm_coconut = bmesh.new()
    bm_dark = bmesh.new()
    bm_light = bmesh.new()

    # 1. Gently curved 9-segment tapered palm trunk (resting flush at z=0)
    trunk_pts = [
        (0.00, 0.00, 0.00, 0.34),
        (0.05, -0.04, 0.72, 0.27),
        (0.14, -0.09, 1.50, 0.24),
        (0.24, -0.14, 2.30, 0.22),
        (0.34, -0.18, 3.12, 0.20),
        (0.41, -0.20, 3.96, 0.185),
        (0.45, -0.19, 4.80, 0.17),
        (0.44, -0.16, 5.62, 0.155),
        (0.39, -0.12, 6.38, 0.145),
    ]
    for i in range(len(trunk_pts) - 1):
        x0, y0, z0, r0 = trunk_pts[i]
        x1, y1, z1, r1 = trunk_pts[i + 1]
        # Slight flared ring lip at top of each segment for authentic ringed palm bark
        add_cylinder_between(bm_trunk, (x0, y0, z0), (x1, y1, z1), r0, r1 * 1.07, segments=7)

    crown = Vector((0.39, -0.12, 6.40))
    # Crown heart hub
    add_blob(bm_trunk, (crown.x, crown.y, crown.z), (0.22, 0.22, 0.22), subdivisions=1)

    # 2. Three chunky coconuts clustered beneath the palm crown
    for i in range(3):
        ang = (i / 3.0) * math.tau + 0.5
        add_blob(
            bm_coconut,
            (crown.x + math.cos(ang) * 0.22, crown.y + math.sin(ang) * 0.22, crown.z - 0.24),
            (0.14, 0.14, 0.16),
            subdivisions=1,
        )

    # 3. Seven arching solid serrated tropical palm fronds radiating from crown
    num_fronds = 7
    for idx in range(num_fronds):
        az = (idx / num_fronds) * math.tau + 0.2
        bm_leaf = bm_light if idx % 2 == 0 else bm_dark
        ca, sa = math.cos(az), math.sin(az)
        # Arch profile: rise up to z+0.95 then droop gracefully out to r=2.65
        frond_len = 2.55 + (0.20 if idx % 2 == 0 else -0.12)
        arch_lift = 0.88 if idx % 2 == 0 else 0.56
        steps = [
            (0.00, 0.02, 0.14, 0.06),
            (0.24, arch_lift * 0.76, 0.36, 0.065),
            (0.52, arch_lift * 0.96, 0.44, 0.060),
            (0.78, arch_lift * 0.48, 0.34, 0.050),
            (1.00, -0.34, 0.05, 0.032),
        ]
        # Build each frond as a closed 3D V-ribbed solid leaf blade (4 cross-section verts per station)
        tmp = bmesh.new()
        rings: list[list[Any]] = []
        # Tangent perpendicular in XY
        px_dir, py_dir = -sa, ca
        for t, dz, hw_leaf, thick in steps:
            r_dist = t * frond_len
            cx = crown.x + ca * r_dist
            cy = crown.y + sa * r_dist
            cz = crown.z + dz
            # Diamond/V cross-section so frond has real 3D thickness (solid for backface culling!)
            v_top = tmp.verts.new((cx, cy, cz + thick * 0.65))
            v_right = tmp.verts.new((cx + px_dir * hw_leaf, cy + py_dir * hw_leaf, cz - thick * 0.55))
            v_bot = tmp.verts.new((cx, cy, cz - thick * 0.85))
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


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "campfire")
    if variant == "campfire":
        build_campfire(bpy)
    elif variant == "thatch-hut":
        build_thatch_hut(bpy)
    elif variant == "palm-tree":
        build_palm_tree(bpy)
    else:
        raise ValueError(f"Unknown structures variant: {variant!r}")
