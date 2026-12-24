"""Procedural Blender generator for Meccha Chameleon Backrooms Lounge props.

Variants (via params["variant"]):
  - "coat-rack": Vintage bentwood mahogany hall tree coat rack (Ref #04) with 4 splayed curved
                 feet seated flush at z=0, umbrella ring brace, turned central pole, and 6
                 S-curved bentwood hooks with antique brass finials.
"""

from __future__ import annotations

import math
from typing import Any

import bmesh
from mathutils import Matrix, Vector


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
    roughness: float = 0.48,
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
    tmp.verts.index_update()
    vert_map = {v.index: bm.verts.new(v.co) for v in tmp.verts}
    for f in tmp.faces:
        try:
            bm.faces.new([vert_map[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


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


def add_polyline_tube(
    bm: bmesh.types.BMesh,
    points: list[tuple[float, float, float]],
    radii: list[float],
    segments: int = 6,
) -> None:
    for i in range(len(points) - 1):
        add_cylinder_between(
            bm,
            points[i],
            points[i + 1],
            radii[i],
            radii[i + 1],
            segments=segments,
            cap_ends=(i == 0 or i == len(points) - 2),
        )


def build_coat_rack(bpy: Any) -> None:
    """Vintage bentwood hall tree coat rack (Ref #04)."""
    mat_wood = make_material(bpy, "CoatRackMahogany", "#6E3E1F", roughness=0.45)
    mat_dark = make_material(bpy, "CoatRackWalnutRings", "#442310", roughness=0.50)
    mat_brass = make_material(bpy, "CoatRackBrassFinials", "#C99A2E", roughness=0.26, metallic=0.84)

    bm_wood = bmesh.new()
    bm_dark = bmesh.new()
    bm_brass = bmesh.new()

    # Turned central vertical pole (z=0.14 to z=1.82)
    add_cylinder_between(bm_wood, (0.0, 0.0, 0.14), (0.0, 0.0, 0.65), 0.036, 0.034, segments=8)
    add_cylinder_between(bm_wood, (0.0, 0.0, 0.65), (0.0, 0.0, 1.48), 0.034, 0.028, segments=8)
    add_cylinder_between(bm_wood, (0.0, 0.0, 1.48), (0.0, 0.0, 1.80), 0.030, 0.024, segments=8)

    # Turned dark walnut accent collars along pole
    for cz, cr in ((0.18, 0.050), (0.52, 0.048), (1.02, 0.044), (1.48, 0.048), (1.74, 0.042)):
        add_cylinder_between(bm_dark, (0.0, 0.0, cz - 0.03), (0.0, 0.0, cz + 0.03), cr, cr * 0.88, segments=8)

    # Top brass acorn finial (up to z=1.88)
    add_cylinder_between(bm_brass, (0.0, 0.0, 1.80), (0.0, 0.0, 1.85), 0.030, 0.034, segments=8)
    add_cylinder_between(bm_brass, (0.0, 0.0, 1.85), (0.0, 0.0, 1.90), 0.032, 0.008, segments=8)

    # 4 iconic bentwood S-curved legs splayed gracefully to z=0.0
    for i in range(4):
        ang = (i / 4.0) * math.tau + math.pi / 4.0
        c, s = math.cos(ang), math.sin(ang)
        leg_pts = [
            (c * 0.03, s * 0.03, 0.52),
            (c * 0.13, s * 0.13, 0.42),
            (c * 0.24, s * 0.24, 0.21),
            (c * 0.34, s * 0.34, 0.018),
        ]
        add_polyline_tube(bm_wood, leg_pts, [0.022, 0.021, 0.019, 0.018], segments=5)
        # Foot pad seated cleanly at z=0
        add_cylinder_between(
            bm_dark, (c * 0.34, s * 0.34, 0.0), (c * 0.34, s * 0.34, 0.026), 0.025, 0.020, segments=6
        )

    # Lower circular bentwood umbrella holder ring at z=0.45
    ring_segs = 10
    ring_r = 0.175
    for k in range(ring_segs):
        a0 = (k / ring_segs) * math.tau
        a1 = ((k + 1) / ring_segs) * math.tau
        add_cylinder_between(
            bm_dark,
            (math.cos(a0) * ring_r, math.sin(a0) * ring_r, 0.44),
            (math.cos(a1) * ring_r, math.sin(a1) * ring_r, 0.44),
            0.015,
            0.015,
            segments=4,
            cap_ends=False,
        )

    # 6 sweeping S-curved bentwood coat hooks at the crown + 3 lower accessory pegs
    for i in range(6):
        ang = (i / 6.0) * math.tau
        c, s = math.cos(ang), math.sin(ang)
        hook_pts = [
            (c * 0.025, s * 0.025, 1.50),
            (c * 0.14, s * 0.14, 1.60),
            (c * 0.26, s * 0.26, 1.77),
            (c * 0.22, s * 0.22, 1.84),
        ]
        add_polyline_tube(bm_wood, hook_pts, [0.017, 0.016, 0.014, 0.012], segments=5)
        # Small antique brass tip knob on each bentwood hook
        add_cylinder_between(
            bm_brass,
            (c * 0.22, s * 0.22, 1.83),
            (c * 0.20, s * 0.20, 1.86),
            0.018,
            0.012,
            segments=5,
        )

    # 3 lower curved pegs at z=1.35 for layered hall-tree detail
    for i in range(3):
        ang = (i / 3.0) * math.tau + math.pi / 6.0
        c, s = math.cos(ang), math.sin(ang)
        peg_pts = [
            (c * 0.025, s * 0.025, 1.32),
            (c * 0.11, s * 0.11, 1.35),
            (c * 0.16, s * 0.16, 1.42),
        ]
        add_polyline_tube(bm_dark, peg_pts, [0.014, 0.013, 0.011], segments=4)
        add_cylinder_between(
            bm_brass,
            (c * 0.155, s * 0.155, 1.415),
            (c * 0.168, s * 0.168, 1.44),
            0.015,
            0.010,
            segments=4,
        )

    new_mesh_object(bpy, "CoatRackBentwood", bm_wood, mat_wood)
    new_mesh_object(bpy, "CoatRackWalnutAccent", bm_dark, mat_dark)
    new_mesh_object(bpy, "CoatRackBrassTips", bm_brass, mat_brass)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "coat-rack")
    if variant == "coat-rack":
        build_coat_rack(bpy)
    else:
        raise ValueError(f"Unknown lounge_props variant: {variant!r}")
