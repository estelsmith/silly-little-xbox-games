"""Procedural Blender generator for Toxic Commando 3D Environment Props.

Variants (via params["variant"]):
  - "sludge-nest": Twisted arching obsidian tendrils erupting from dark crater mound around
                   a blazing toxic-green & crimson bioluminescent core (pivot: bottom-center, 4.8m).
  - "winch-pylon": Industrial concrete-footed steel winch bollard with hazard amber collar,
                   tow hook loop, and glowing amber beacon lamp (pivot: bottom-center, 2.4m).
  - "dead-pine":   Weathered dark Pacific Northwest twilight conifer with gnarled trunk and
                   layered jagged dark-green needle boughs (pivot: bottom-center, 7.2m).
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
    roughness: float = 0.5,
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
    segments: int = 8,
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


def add_icosphere(
    bm: bmesh.types.BMesh,
    radius: float,
    loc: tuple[float, float, float],
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
    subdivisions: int = 1,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivisions, radius=radius)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0)), verts=tmp.verts
    )
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(loc)), verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_tube_chain(
    bm: bmesh.types.BMesh,
    points: list[tuple[float, float, float]],
    radii: list[float],
    segments: int = 7,
) -> None:
    for i in range(len(points) - 1):
        add_cylinder_between(bm, points[i], points[i + 1], radii[i], radii[i + 1], segments=segments)


def build_sludge_nest(bpy: Any) -> None:
    """Colossal twisted arching obsidian tendrils cradling a blazing toxic-green/crimson core."""
    # 4 materials (<= 5 budget)
    mat_mound = make_material(bpy, "SludgeCraterMound", "#181A1D", roughness=0.25, metallic=0.18)
    mat_tendril = make_material(bpy, "SludgeObsidianTendril", "#3B464F", roughness=0.42, metallic=0.26)
    mat_toxic = make_material(
        bpy,
        "SludgeToxicCore",
        "#2EE61A",
        roughness=0.22,
        metallic=0.0,
        emission_hex="#3CFF26",
        emission_strength=1.9,
    )
    mat_crimson = make_material(
        bpy,
        "SludgeCrimsonVein",
        "#CC1430",
        roughness=0.22,
        metallic=0.0,
        emission_hex="#FF1E3C",
        emission_strength=1.85,
    )

    # 1. Glossy black toxic sludge crater mound seated flush at z=0
    bm_mound = bmesh.new()
    add_cylinder_between(bm_mound, (0.0, 0.0, 0.0), (0.0, 0.0, 0.55), 2.35, 1.75, segments=12)
    add_cylinder_between(bm_mound, (0.0, 0.0, 0.52), (0.0, 0.0, 1.02), 1.75, 1.18, segments=10)
    # Jagged sludge crater rim rocks
    for i in range(8):
        ang = (2.0 * math.pi * i) / 8.0
        rx, ry = math.cos(ang) * 1.55, math.sin(ang) * 1.55
        add_icosphere(bm_mound, 0.55, (rx, ry, 0.36), scale=(1.1, 0.9, 0.72), subdivisions=1)
    new_mesh_object(bpy, "SludgeCraterMound", bm_mound, mat_mound)

    # 2. Five colossal twisting arching obsidian tendrils curling dramatically overhead
    bm_tendril = bmesh.new()
    for i in range(5):
        base_ang = (2.0 * math.pi * i) / 5.0 + 0.25
        twist = 0.28 if i % 2 == 0 else -0.24
        height_scale = 1.0 + (0.14 if i % 2 == 0 else -0.06)
        pts: list[tuple[float, float, float]] = []
        rads = [0.40, 0.33, 0.27, 0.22, 0.16, 0.09, 0.03]
        radial_curve = [1.45, 1.85, 2.05, 1.65, 0.92, 0.36, 0.14]
        z_curve = [0.22, 1.20, 2.35, 3.45, 4.35, 4.78, 4.48]
        for step in range(len(radial_curve)):
            a = base_ang + twist * (step / 6.0)
            r = radial_curve[step]
            z = z_curve[step] * height_scale
            pts.append((math.cos(a) * r, math.sin(a) * r, z))
        add_tube_chain(bm_tendril, pts, rads, segments=7)
        # Secondary thorny offshoot barb near mid-arch
        mid_a = base_ang + twist * 0.45
        p_branch0 = pts[2]
        p_branch1 = (math.cos(mid_a) * 2.65, math.sin(mid_a) * 2.65, z_curve[2] * height_scale + 0.55)
        add_cylinder_between(bm_tendril, p_branch0, p_branch1, 0.16, 0.03, segments=6)
    new_mesh_object(bpy, "SludgeTendrils", bm_tendril, mat_tendril)

    # 3. Blazing Toxic-Green Central Egg Core & Glowing Base Veins
    bm_toxic = bmesh.new()
    add_icosphere(bm_toxic, 0.92, (0.0, 0.0, 1.72), scale=(0.95, 0.95, 1.32), subdivisions=2)
    # Floating upper toxic spore sac suspended inside tendril claw cage
    add_icosphere(bm_toxic, 0.48, (0.0, 0.0, 3.18), scale=(0.90, 0.90, 1.12), subdivisions=1)
    # Glowing base sludge puddles oozing around crater rim
    for i in range(5):
        ang = (2.0 * math.pi * i) / 5.0 + 0.6
        add_cylinder_between(
            bm_toxic,
            (math.cos(ang) * 1.1, math.sin(ang) * 1.1, 0.42),
            (math.cos(ang) * 1.95, math.sin(ang) * 1.95, 0.16),
            0.18,
            0.08,
            segments=6,
        )
    new_mesh_object(bpy, "SludgeToxicCore", bm_toxic, mat_toxic)

    # 4. Crimson Corruption Pustule Nodes Gripping the Core & Tendrils
    bm_crimson = bmesh.new()
    for i in range(6):
        ang = (2.0 * math.pi * i) / 6.0
        cz = 1.48 + (i % 3) * 0.34
        add_icosphere(
            bm_crimson,
            0.24,
            (math.cos(ang) * 0.88, math.sin(ang) * 0.88, cz),
            subdivisions=1,
        )
    # Crimson corruption veins pulsing along upper tendril arches
    for i in range(5):
        ang = (2.0 * math.pi * i) / 5.0 + 0.25
        add_icosphere(
            bm_crimson,
            0.20,
            (math.cos(ang) * 1.78, math.sin(ang) * 1.78, 2.60),
            subdivisions=1,
        )
    new_mesh_object(bpy, "SludgeCrimsonNodes", bm_crimson, mat_crimson)


def build_winch_pylon(bpy: Any) -> None:
    """Heavy industrial steel winch anchor bollard with hazard-amber collar & glowing top beacon."""
    # 4 materials (exact budget: 4)
    mat_concrete = make_material(bpy, "PylonConcrete", "#56606A", roughness=0.86, metallic=0.04)
    mat_steel = make_material(bpy, "PylonSteel", "#394450", roughness=0.40, metallic=0.76)
    mat_amber = make_material(bpy, "PylonHazardAmber", "#F59E20", roughness=0.35, metallic=0.14)
    mat_beacon = make_material(
        bpy,
        "PylonBeaconGlow",
        "#FFCC55",
        roughness=0.14,
        metallic=0.0,
        emission_hex="#FFBB33",
        emission_strength=4.0,
    )

    # 1. Heavy octagonal concrete base footing seated flush at z=0
    bm_conc = bmesh.new()
    add_cylinder_between(bm_conc, (0.0, 0.0, 0.0), (0.0, 0.0, 0.36), 0.62, 0.52, segments=8)
    add_cylinder_between(bm_conc, (0.0, 0.0, 0.36), (0.0, 0.0, 0.48), 0.52, 0.42, segments=8)
    new_mesh_object(bpy, "WinchPylonConcrete", bm_conc, mat_concrete)

    # 2. Reinforced steel bollard column, gusset ribs, heavy steel winch shackle ring & beacon cage
    bm_steel = bmesh.new()
    add_cylinder_between(bm_steel, (0.0, 0.0, 0.46), (0.0, 0.0, 1.96), 0.25, 0.22, segments=10)
    # 4 heavy steel gusset fins anchoring bollard to concrete
    for i in range(4):
        ang = math.radians(45.0 + i * 90.0)
        cx, cy = math.cos(ang), math.sin(ang)
        add_box(bm_steel, (0.08, 0.34, 0.48), (cx * 0.28, cy * 0.28, 0.62), (0.0, 0.0, ang + math.pi * 0.5))
    # Heavy flared winch cable spool flanges around mid-post
    add_cylinder_between(bm_steel, (0.0, 0.0, 1.02), (0.0, 0.0, 1.10), 0.34, 0.34, segments=10)
    add_cylinder_between(bm_steel, (0.0, 0.0, 1.38), (0.0, 0.0, 1.46), 0.34, 0.34, segments=10)
    # Heavy protruding tow-hook anchor loop on -Y front & +Y rear
    for sy in (-1.0, 1.0):
        add_box(bm_steel, (0.14, 0.22, 0.08), (0.0, sy * 0.32, 1.34))
        add_box(bm_steel, (0.14, 0.22, 0.08), (0.0, sy * 0.32, 1.12))
        add_box(bm_steel, (0.14, 0.08, 0.30), (0.0, sy * 0.41, 1.23))
    # Top beacon cap plate & 4 protective cage bars
    add_cylinder_between(bm_steel, (0.0, 0.0, 1.94), (0.0, 0.0, 2.04), 0.29, 0.27, segments=10)
    add_cylinder_between(bm_steel, (0.0, 0.0, 2.34), (0.0, 0.0, 2.42), 0.26, 0.16, segments=10)
    for i in range(4):
        ang = math.radians(i * 90.0)
        add_cylinder_between(
            bm_steel,
            (math.cos(ang) * 0.23, math.sin(ang) * 0.23, 2.02),
            (math.cos(ang) * 0.21, math.sin(ang) * 0.21, 2.36),
            0.024,
            0.024,
            segments=6,
        )
    new_mesh_object(bpy, "WinchPylonSteel", bm_steel, mat_steel)

    # 3. High-Visibility Hazard Amber Warning Collar & Spool Core
    bm_amber = bmesh.new()
    add_cylinder_between(bm_amber, (0.0, 0.0, 1.10), (0.0, 0.0, 1.38), 0.28, 0.28, segments=10)
    add_cylinder_between(bm_amber, (0.0, 0.0, 1.66), (0.0, 0.0, 1.92), 0.255, 0.25, segments=10)
    new_mesh_object(bpy, "WinchPylonAmber", bm_amber, mat_amber)

    # 4. Blazing Warm-Amber Top Beacon Lamp (unmissable through exponential marsh fog!)
    bm_beacon = bmesh.new()
    add_cylinder_between(bm_beacon, (0.0, 0.0, 2.04), (0.0, 0.0, 2.34), 0.175, 0.165, segments=10)
    new_mesh_object(bpy, "WinchPylonBeacon", bm_beacon, mat_beacon)


def build_dead_pine(bpy: Any) -> None:
    """Weathered cold twilight conifer with gnarled dark trunk & layered jagged pine boughs (7.2m)."""
    # 3 materials (exact budget: 3)
    mat_trunk = make_material(bpy, "DeadPineTrunk", "#2E2620", roughness=0.88, metallic=0.02)
    mat_dark_pine = make_material(bpy, "DeadPineDeepBough", "#1F332B", roughness=0.78, metallic=0.02)
    mat_frost_pine = make_material(bpy, "DeadPineUpperBough", "#2C473C", roughness=0.74, metallic=0.02)

    # 1. Slightly gnarled tapered trunk with flared roots & bare lower dead snags
    bm_trunk = bmesh.new()
    trunk_pts = [
        (0.0, 0.0, 0.0),
        (0.06, -0.04, 1.6),
        (-0.05, 0.06, 3.4),
        (0.04, -0.03, 5.2),
        (0.0, 0.0, 6.75),
    ]
    trunk_rads = [0.34, 0.25, 0.19, 0.12, 0.04]
    add_tube_chain(bm_trunk, trunk_pts, trunk_rads, segments=7)
    # 4 buttress roots seated flush at z=0
    for i in range(4):
        ang = math.radians(25.0 + i * 90.0)
        add_cylinder_between(
            bm_trunk,
            (math.cos(ang) * 0.14, math.sin(ang) * 0.14, 0.52),
            (math.cos(ang) * 0.62, math.sin(ang) * 0.62, 0.02),
            0.14,
            0.06,
            segments=5,
        )
    # Jagged bare dead lower limbs (horror forest silhouette clearly visible below canopy!)
    dead_limbs = [
        ((0.05, -0.03, 1.28), (1.18, -0.46, 1.62), 0.095, 0.024),
        ((0.68, -0.26, 1.46), (1.02, -0.82, 1.88), 0.050, 0.014),
        ((0.02, 0.02, 1.72), (-1.22, 0.40, 2.06), 0.090, 0.022),
        ((-0.66, 0.22, 1.90), (-1.10, 0.04, 2.32), 0.048, 0.014),
        ((-0.02, 0.04, 2.12), (0.28, 1.15, 2.42), 0.080, 0.020),
        ((0.02, -0.02, 2.38), (-0.48, -1.08, 2.58), 0.075, 0.018),
    ]
    for p0, p1, r0, r1 in dead_limbs:
        add_cylinder_between(bm_trunk, p0, p1, r0, r1, segments=5)
    new_mesh_object(bpy, "DeadPineTrunk", bm_trunk, mat_trunk)

    # 2. Lower & Mid Dark-Green Jagged Conifer Bough Tiers
    bm_dark = bmesh.new()
    lower_tiers = [
        (2.85, 4.35, 1.72, 0.42, 7, 0.10),
        (3.85, 5.25, 1.44, 0.34, 7, 0.55),
    ]
    for z0, z1, r0, r1, segs, rot_z in lower_tiers:
        tmp = bmesh.new()
        bmesh.ops.create_cone(
            tmp,
            cap_ends=True,
            cap_tris=False,
            segments=segs,
            radius1=r0,
            radius2=r1,
            depth=(z1 - z0),
        )
        # Slightly ragged asymmetric droop on alternate bottom rim vertices
        for v in tmp.verts:
            if v.co.z < 0.0:
                ang = math.atan2(v.co.y, v.co.x)
                jagged = 1.0 + 0.16 * math.sin(ang * 3.0 + rot_z)
                v.co.x *= jagged
                v.co.y *= jagged
                v.co.z -= 0.14 * (0.5 + 0.5 * math.cos(ang * 2.0))
        xform = Matrix.Translation(Vector((0.0, 0.0, (z0 + z1) * 0.5))) @ Euler(
            (0.0, 0.0, rot_z), "XYZ"
        ).to_matrix().to_4x4()
        bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
        merge_tmp(bm_dark, tmp)
    new_mesh_object(bpy, "DeadPineLowerBoughs", bm_dark, mat_dark_pine)

    # 3. Upper Frosted Twilight-Pine Bough Tiers & Spire Crown
    bm_frost = bmesh.new()
    upper_tiers = [
        (4.80, 6.10, 1.12, 0.24, 7, 1.05),
        (5.70, 7.20, 0.76, 0.03, 7, 1.60),
    ]
    for z0, z1, r0, r1, segs, rot_z in upper_tiers:
        tmp = bmesh.new()
        bmesh.ops.create_cone(
            tmp,
            cap_ends=True,
            cap_tris=False,
            segments=segs,
            radius1=r0,
            radius2=r1,
            depth=(z1 - z0),
        )
        for v in tmp.verts:
            if v.co.z < 0.0:
                ang = math.atan2(v.co.y, v.co.x)
                jagged = 1.0 + 0.14 * math.cos(ang * 3.0 + rot_z)
                v.co.x *= jagged
                v.co.y *= jagged
        xform = Matrix.Translation(Vector((0.0, 0.0, (z0 + z1) * 0.5))) @ Euler(
            (0.0, 0.0, rot_z), "XYZ"
        ).to_matrix().to_4x4()
        bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
        merge_tmp(bm_frost, tmp)
    new_mesh_object(bpy, "DeadPineUpperBoughs", bm_frost, mat_frost_pine)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "sludge-nest")
    if variant == "sludge-nest":
        build_sludge_nest(bpy)
    elif variant == "winch-pylon":
        build_winch_pylon(bpy)
    elif variant == "dead-pine":
        build_dead_pine(bpy)
    else:
        raise ValueError(f"Unknown world_props variant: {variant!r}")
