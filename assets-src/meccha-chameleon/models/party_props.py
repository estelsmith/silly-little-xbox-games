"""Procedural Blender generator for Meccha Chameleon party props.

Variants (via params["variant"]):
  - "balloon-cluster": Smooth glossy latex party balloon cluster resting on floor (mint,
                       magenta, neon yellow, royal blue, primary red + crisp white ribbon tails).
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
    roughness: float = 0.09,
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


def new_mesh_object(
    bpy: Any, name: str, bm: bmesh.types.BMesh, mat: Any, *, smooth: bool = True
) -> Any:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if len(mesh.polygons) > 0:
        mesh.polygons.foreach_set("use_smooth", [smooth] * len(mesh.polygons))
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


def add_balloon(
    bm: bmesh.types.BMesh,
    loc: tuple[float, float, float],
    radius: float,
    elongation: float,
    rot: tuple[float, float, float],
) -> tuple[float, float, float]:
    """Create a plump smooth egg-shaped latex balloon with a pinched knot nipple.

    Returns the world position of the knot tip so a ribbon can attach cleanly.
    """
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=14, v_segments=10, radius=1.0)

    # Subtle pear/balloon taper: slightly wider on top (+Z), narrower toward knot (-Z)
    for v in tmp.verts:
        z = v.co.z
        taper = 1.0 + 0.14 * z - 0.08 * (z * z)
        v.co.x *= radius * taper
        v.co.y *= radius * taper
        v.co.z *= radius * elongation

    # Pinched rubber knot cone at bottom (-Z)
    knot = bmesh.new()
    knot_len = radius * 0.22
    bmesh.ops.create_cone(
        knot,
        cap_ends=True,
        cap_tris=False,
        segments=7,
        radius1=radius * 0.14,
        radius2=radius * 0.04,
        depth=knot_len,
    )
    bmesh.ops.transform(
        knot,
        matrix=Matrix.Translation(Vector((0.0, 0.0, -radius * elongation - knot_len * 0.42))),
        verts=knot.verts,
    )
    merge_tmp(tmp, knot)

    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)

    knot_local = Vector((0.0, 0.0, -radius * elongation - knot_len * 0.85))
    knot_world = xform @ knot_local
    return (knot_world.x, knot_world.y, knot_world.z)


def add_ribbon(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    width: float = 0.012,
) -> None:
    """Short curled ribbon tail between two points."""
    v0 = Vector(p0)
    v1 = Vector(p1)
    steps = 4
    pts: list[Vector] = []
    for i in range(steps + 1):
        t = i / steps
        pt = v0.lerp(v1, t)
        pt.x += math.sin(t * math.pi * 1.5) * 0.025
        pt.y += math.cos(t * math.pi * 1.5) * 0.020
        pts.append(pt)

    for i in range(steps):
        a = pts[i]
        b = pts[i + 1]
        delta = b - a
        length = delta.length
        if length < 1e-5:
            continue
        mid = (a + b) * 0.5
        quat = Vector((0.0, 0.0, 1.0)).rotation_difference(delta.normalized())
        tmp = bmesh.new()
        bmesh.ops.create_cone(
            tmp,
            cap_ends=True,
            cap_tris=False,
            segments=5,
            radius1=width * 0.5,
            radius2=width * 0.45,
            depth=length,
        )
        bmesh.ops.transform(
            tmp, matrix=Matrix.Translation(mid) @ quat.to_matrix().to_4x4(), verts=tmp.verts
        )
        merge_tmp(bm, tmp)


def build_balloon_cluster(bpy: Any) -> None:
    """Build 6 nestled glossy neon latex balloons (5 vivid colors + crisp white ribbons = 6 mats)."""
    mat_mint = make_material(bpy, "BalloonMint", "#3EFFD3", roughness=0.07)
    mat_magenta = make_material(bpy, "BalloonMagenta", "#E821A5", roughness=0.07)
    mat_yellow = make_material(bpy, "BalloonYellow", "#E6EC1C", roughness=0.08)
    mat_blue = make_material(bpy, "BalloonRoyalBlue", "#2B4FD9", roughness=0.08)
    mat_red = make_material(bpy, "BalloonRed", "#D92B2B", roughness=0.08)
    mat_ribbon = make_material(bpy, "BalloonRibbonWhite", "#EEF2F7", roughness=0.45)

    bm_ribbon = bmesh.new()
    tie_center = (0.0, 0.0, 0.04)

    # 1. Mint balloon (front-left hero — matches Ref #08!)
    bm_mint = bmesh.new()
    k1 = add_balloon(bm_mint, (-0.34, -0.26, 0.30), 0.28, 1.18, (0.45, 0.38, -0.4))
    add_ribbon(bm_ribbon, k1, tie_center)
    # Second smaller mint topper peeking in the cluster
    k1b = add_balloon(bm_mint, (0.14, 0.05, 0.84), 0.25, 1.16, (-0.22, -0.18, 0.6))
    add_ribbon(bm_ribbon, k1b, (0.04, 0.02, 0.32))
    new_mesh_object(bpy, "BalloonsMint", bm_mint, mat_mint, smooth=True)

    # 2. Hot Magenta balloon (front-center hero — matches Ref #08!)
    bm_magenta = bmesh.new()
    k2 = add_balloon(bm_magenta, (0.14, -0.34, 0.31), 0.30, 1.20, (-0.62, 0.25, 0.3))
    add_ribbon(bm_ribbon, k2, tie_center)
    new_mesh_object(bpy, "BalloonsMagenta", bm_magenta, mat_magenta, smooth=True)

    # 3. Neon Yellow balloon (right side, plump & bright)
    bm_yellow = bmesh.new()
    k3 = add_balloon(bm_yellow, (0.44, 0.08, 0.32), 0.29, 1.15, (0.35, -0.58, 0.9))
    add_ribbon(bm_ribbon, k3, tie_center)
    new_mesh_object(bpy, "BalloonsYellow", bm_yellow, mat_yellow, smooth=True)

    # 4. Royal Blue balloon (mid-left raised)
    bm_blue = bmesh.new()
    k4 = add_balloon(bm_blue, (-0.28, 0.24, 0.62), 0.28, 1.18, (0.28, -0.32, -0.7))
    add_ribbon(bm_ribbon, k4, (0.0, 0.05, 0.24))
    new_mesh_object(bpy, "BalloonsBlue", bm_blue, mat_blue, smooth=True)

    # 5. Primary Red balloon (rear-center / right raised)
    bm_red = bmesh.new()
    k5 = add_balloon(bm_red, (0.06, 0.38, 0.34), 0.29, 1.17, (-0.42, -0.35, 1.2))
    add_ribbon(bm_ribbon, k5, tie_center)
    new_mesh_object(bpy, "BalloonsRed", bm_red, mat_red, smooth=True)

    # Small ribbon weight/knot disk on floor
    tmp_knot = bmesh.new()
    bmesh.ops.create_cone(
        tmp_knot, cap_ends=True, cap_tris=False, segments=8, radius1=0.045, radius2=0.032, depth=0.025
    )
    bmesh.ops.transform(
        tmp_knot, matrix=Matrix.Translation(Vector((0.0, 0.0, 0.015))), verts=tmp_knot.verts
    )
    merge_tmp(bm_ribbon, tmp_knot)
    new_mesh_object(bpy, "BalloonRibbons", bm_ribbon, mat_ribbon, smooth=False)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "balloon-cluster")
    if variant == "balloon-cluster":
        build_balloon_cluster(bpy)
    else:
        raise ValueError(f"Unknown party_props variant: {variant!r}")
