"""Procedural Blender generators for I'm Diggin' Your Hole underground consumables.

Variants (via params["variant"]):
  - "glow-lamp"       : Caged mining work-lantern with magnetic wall/floor base (pivot="bottom-center", +Z outward)
  - "dynamite-bundle" : 3-stick strapped red TNT bundle with end caps & sparking curved fuse (pivot="center")
"""

from __future__ import annotations

import math
from typing import Any

import bmesh
from mathutils import Euler, Matrix, Vector


def make_material(
    bpy: Any,
    name: str,
    color: tuple[float, float, float],
    *,
    roughness: float = 0.55,
    metallic: float = 0.0,
    emission: tuple[float, float, float] | None = None,
    emission_strength: float = 0.0,
) -> Any:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        bsdf.inputs["Base Color"].default_value = (color[0], color[1], color[2], 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if emission is not None and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (
                emission[0],
                emission[1],
                emission[2],
                1.0,
            )
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def new_mesh_object(bpy: Any, name: str, bm: bmesh.types.BMesh, mat: Any) -> Any:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def merge_tmp(bm: bmesh.types.BMesh, tmp: bmesh.types.BMesh) -> None:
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
    bevel: float = 0.0,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    bmesh.ops.transform(tmp, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)), verts=tmp.verts)
    if bevel > 0.0:
        bmesh.ops.bevel(
            tmp, geom=list(tmp.edges), offset=bevel, segments=1, affect="EDGES", clamp_overlap=True
        )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_cylinder(
    bm: bmesh.types.BMesh,
    radius1: float,
    radius2: float,
    depth: float,
    segments: int = 12,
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


def add_icosphere(
    bm: bmesh.types.BMesh,
    radius: float,
    subdivisions: int = 2,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivisions, radius=radius)
    xform = Matrix.Translation(Vector(loc)) @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def build_glow_lamp(bpy: Any) -> None:
    """Chunky caged work-lamp with magnetic mounting base at z=0 and lantern extending along +Z."""
    body_mat = make_material(bpy, "LampYellowBody", (0.94, 0.64, 0.10), roughness=0.45, metallic=0.12)
    cage_mat = make_material(bpy, "LampDarkCage", (0.18, 0.22, 0.27), roughness=0.48, metallic=0.35)
    bulb_mat = make_material(
        bpy,
        "LampWarmBulb",
        (1.0, 0.92, 0.65),
        roughness=0.15,
        emission=(1.0, 0.88, 0.50),
        emission_strength=3.0,
    )

    # Flared rubber/metal magnetic mounting base + top cap
    cage_bm = bmesh.new()
    # Wide foot flange (sits flush on wall/floor at z=0)
    add_cylinder(cage_bm, 0.11, 0.095, 0.036, segments=10, loc=(0.0, 0.0, 0.018))
    # Socket collar
    add_cylinder(cage_bm, 0.072, 0.068, 0.04, segments=10, loc=(0.0, 0.0, 0.088))
    # Protective cage bars (4 vertical struts tucked cleanly between collar and yellow reflector hood)
    for i in range(4):
        ang = i * (math.pi * 0.5) + math.pi * 0.25
        cx = math.cos(ang) * 0.086
        cy = math.sin(ang) * 0.086
        add_cylinder(cage_bm, 0.011, 0.011, 0.185, segments=6, loc=(cx, cy, 0.19))
    # Mid cage guard ring (8-sided)
    ring_segs = 8
    for s in range(ring_segs):
        a = (s / ring_segs) * math.pi * 2.0
        rx = math.cos(a) * 0.088
        ry = math.sin(a) * 0.088
        add_box(cage_bm, (0.016, 0.072, 0.016), loc=(rx, ry, 0.195), rot=(0.0, 0.0, a))
    # Top bail hook arch
    for side in (-1.0, 1.0):
        add_cylinder(cage_bm, 0.009, 0.009, 0.055, segments=6, loc=(side * 0.042, 0.0, 0.345))
    add_cylinder(
        cage_bm,
        0.009,
        0.009,
        0.096,
        segments=6,
        loc=(0.0, 0.0, 0.372),
        rot=(0.0, math.pi / 2.0, 0.0),
    )
    new_mesh_object(bpy, "LampCage", cage_bm, cage_mat)

    # Safety-yellow housing body + hooded top reflector cap
    body_bm = bmesh.new()
    add_cylinder(body_bm, 0.092, 0.084, 0.052, segments=10, loc=(0.0, 0.0, 0.058))
    # Top reflector hat
    add_cylinder(body_bm, 0.105, 0.062, 0.052, segments=10, loc=(0.0, 0.0, 0.305))
    new_mesh_object(bpy, "LampBody", body_bm, body_mat)

    # Warm glowing lantern glass globe inside the cage
    bulb_bm = bmesh.new()
    add_cylinder(bulb_bm, 0.062, 0.066, 0.175, segments=10, loc=(0.0, 0.0, 0.195))
    add_icosphere(bulb_bm, 0.064, subdivisions=1, loc=(0.0, 0.0, 0.195), scale=(1.0, 1.0, 1.35))
    new_mesh_object(bpy, "LampBulb", bulb_bm, bulb_mat)


def build_dynamite_bundle(bpy: Any) -> None:
    """Classic 3-stick strapped red TNT bundle with tape bands and glowing fuse."""
    stick_mat = make_material(bpy, "DynamiteRed", (0.86, 0.14, 0.12), roughness=0.52)
    tape_mat = make_material(bpy, "DynamiteTape", (0.14, 0.15, 0.18), roughness=0.72)
    cap_mat = make_material(bpy, "DynamiteCap", (0.76, 0.62, 0.42), roughness=0.78)
    fuse_mat = make_material(bpy, "DynamiteFuse", (0.78, 0.72, 0.56), roughness=0.85)
    spark_mat = make_material(
        bpy,
        "DynamiteSpark",
        (1.0, 0.78, 0.22),
        roughness=0.15,
        emission=(1.0, 0.65, 0.12),
        emission_strength=3.5,
    )

    # 3 triangularly packed red sticks
    stick_offsets = [
        (0.0, 0.042),
        (-0.037, -0.022),
        (0.037, -0.022),
    ]
    sticks_bm = bmesh.new()
    caps_bm = bmesh.new()
    for sx, sy in stick_offsets:
        add_cylinder(sticks_bm, 0.035, 0.035, 0.30, segments=10, loc=(sx, sy, 0.0))
        add_cylinder(caps_bm, 0.033, 0.033, 0.016, segments=10, loc=(sx, sy, 0.154))
        add_cylinder(caps_bm, 0.033, 0.033, 0.016, segments=10, loc=(sx, sy, -0.154))
    new_mesh_object(bpy, "DynamiteSticks", sticks_bm, stick_mat)
    new_mesh_object(bpy, "DynamiteCaps", caps_bm, cap_mat)

    # Two black electrical tape bands cinching the 3 sticks together
    tape_bm = bmesh.new()
    for tz in (-0.075, 0.075):
        add_cylinder(tape_bm, 0.082, 0.082, 0.036, segments=12, loc=(0.0, 0.005, tz))
    new_mesh_object(bpy, "DynamiteTape", tape_bm, tape_mat)

    # Curved rope fuse rising from top center
    fuse_bm = bmesh.new()
    fuse_pts = [
        (0.0, 0.005, 0.155),
        (0.008, 0.01, 0.195),
        (0.028, 0.018, 0.225),
        (0.056, 0.022, 0.238),
    ]
    for i in range(len(fuse_pts) - 1):
        p0 = Vector(fuse_pts[i])
        p1 = Vector(fuse_pts[i + 1])
        mid = (p0 + p1) * 0.5
        diff = p1 - p0
        seg_len = diff.length
        quat = Vector((0.0, 0.0, 1.0)).rotation_difference(diff.normalized())
        add_cylinder(
            fuse_bm,
            0.007,
            0.007,
            seg_len + 0.004,
            segments=6,
            loc=(mid.x, mid.y, mid.z),
            rot=tuple(quat.to_euler("XYZ")),
        )
    new_mesh_object(bpy, "DynamiteFuse", fuse_bm, fuse_mat)

    # Glowing fuse spark tip
    spark_bm = bmesh.new()
    end_p = fuse_pts[-1]
    add_icosphere(spark_bm, 0.022, subdivisions=1, loc=end_p)
    new_mesh_object(bpy, "DynamiteSpark", spark_bm, spark_mat)


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "glow-lamp"))
    if variant == "glow-lamp":
        build_glow_lamp(bpy)
    elif variant == "dynamite-bundle":
        build_dynamite_bundle(bpy)
    else:
        raise ValueError(f"Unknown consumable variant: {variant}")
