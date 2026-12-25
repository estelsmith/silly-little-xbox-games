"""Procedural Blender generator for primitive ARK survival hand tools.

Variants (via params["variant"]):
  - "stone-pick" : Primitive ARK Stone Pick centered at grip near origin (pivot: preserve),
                   curved driftwood handle, rawhide fiber cross-lashing, and sharp chipped
                   flint-slate pick blade pointing forward (-Y Blender / +Z glTF).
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
) -> Any:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        r, g, b = hex_color(hex_str)
        bsdf.inputs["Base Color"].default_value = (r, g, b, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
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


def add_cylinder_between(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float,
    segments: int = 8,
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
# 1. STONE PICK (pivot: preserve, targetHeight: 0.56, maxTri: 900, maxMat: 4)
# ---------------------------------------------------------------------------
def build_stone_pick(bpy: Any) -> None:
    """Primitive ARK Stone Pick: grip near (0,0,0), total height 0.56m, flint blade pointing -Y."""
    mat_wood = make_material(bpy, "PickHandleWood", "#6E4B2F", roughness=0.84)
    mat_lash = make_material(bpy, "PickRawhideLash", "#C4A672", roughness=0.86)
    mat_flint = make_material(bpy, "PickFlintSlate", "#6B747C", roughness=0.68, metallic=0.08)
    mat_edge = make_material(bpy, "PickFlintEdge", "#929CA6", roughness=0.52, metallic=0.14)

    bm_wood = bmesh.new()
    bm_lash = bmesh.new()
    bm_flint = bmesh.new()
    bm_edge = bmesh.new()

    # 1. Curved gnarled driftwood handle (grip right around z = 0, pommel at z = -0.14, head at z = +0.42)
    handle_pts = [
        ((0.0, 0.015, -0.14), 0.028),
        ((0.0, 0.005, -0.02), 0.022),
        ((0.0, 0.000, 0.12), 0.023),
        ((0.0, -0.010, 0.26), 0.026),
        ((0.0, -0.004, 0.415), 0.031),
    ]
    for i in range(len(handle_pts) - 1):
        p0, r0 = handle_pts[i]
        p1, r1 = handle_pts[i + 1]
        add_cylinder_between(bm_wood, p0, p1, r0, r1, segments=8)

    # Rawhide hand-grip wrap around z = -0.06 .. +0.06
    for k in range(4):
        gz = -0.055 + k * 0.036
        add_cylinder_between(bm_lash, (0.0, 0.004, gz), (0.0, 0.002, gz + 0.028), 0.026, 0.026, segments=8)

    # 2. Chipped Flint-Slate Pick Blade seated through top of handle, pointing forward (-Y) & tapering sharply!
    # Built as a solid faceted flint wedge + chipped beveled cutting point
    tmp_blade = bmesh.new()
    # Cross-sections along Y (back counterweight butt at +0.10 to sharp forward point at -0.28)
    sections = [
        (0.11, 0.355, 0.020, 0.024),   # rear blunt poll
        (0.05, 0.360, 0.034, 0.044),   # rear collar
        (-0.02, 0.360, 0.038, 0.048),  # thick socket center
        (-0.11, 0.348, 0.030, 0.038),  # mid blade
        (-0.20, 0.324, 0.018, 0.024),  # tapering pick tine
        (-0.28, 0.296, 0.005, 0.007),  # sharp chipped tip
    ]
    diamond = [
        (0.0, 1.0),
        (1.0, 0.0),
        (0.0, -1.0),
        (-1.0, 0.0),
    ]
    rings: list[list[Any]] = []
    for y, cz, rx, rz in sections:
        rings.append([tmp_blade.verts.new((px * rx, y, cz + pz * rz)) for px, pz in diamond])
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for k in range(4):
            kn = (k + 1) % 4
            tmp_blade.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
    tmp_blade.faces.new(list(reversed(rings[0])))
    tmp_blade.faces.new(rings[-1])
    merge_tmp(bm_flint, tmp_blade)

    # Lighter chipped knapped flint highlight facet along the forward pick point
    add_box(bm_edge, (0.026, 0.13, 0.024), (0.0, -0.17, 0.334), (0.28, 0.0, 0.0))
    add_box(bm_edge, (0.036, 0.06, 0.042), (0.0, 0.08, 0.358), (0.08, 0.0, 0.0))

    # 3. Thick Crossed Rawhide Fiber Lashing securing stone blade to driftwood head
    # Diagonal X-wraps + horizontal binding collar
    add_box(bm_lash, (0.088, 0.036, 0.118), (0.0, -0.004, 0.358), (0.58, 0.0, 0.0))
    add_box(bm_lash, (0.088, 0.036, 0.118), (0.0, -0.004, 0.358), (-0.58, 0.0, 0.0))
    add_cylinder_between(bm_lash, (0.0, -0.006, 0.275), (0.0, -0.005, 0.320), 0.034, 0.038, segments=8)
    # Little tied cord knot on left side
    add_box(bm_lash, (0.024, 0.028, 0.028), (-0.046, -0.004, 0.358), (0.2, 0.3, 0.2))

    new_mesh_object(bpy, "PickHandle", bm_wood, mat_wood)
    new_mesh_object(bpy, "PickLashing", bm_lash, mat_lash)
    new_mesh_object(bpy, "PickFlintBlade", bm_flint, mat_flint)
    new_mesh_object(bpy, "PickFlintEdge", bm_edge, mat_edge)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "stone-pick")
    if variant == "stone-pick":
        build_stone_pick(bpy)
    else:
        raise ValueError(f"Unknown tools variant: {variant!r}")
