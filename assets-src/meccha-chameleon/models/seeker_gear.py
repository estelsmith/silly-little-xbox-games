"""Procedural Blender generator for Meccha Chameleon Seeker gear.

Variants (via params["variant"]):
  - "painted-shotgun": Iconic paint-splattered pump shotgun pointing forward (-Y in Blender /
                       +Z in glTF) with grip centered near origin (pivot: preserve).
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
    roughness: float = 0.45,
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
    segments: int = 10,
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


def add_lofted_stock(
    bm: bmesh.types.BMesh,
    sections: list[tuple[float, float, float, float]],
) -> None:
    """Loft rectangular-octagon stock cross sections along Y: (y, center_z, half_w, half_h)."""
    tmp = bmesh.new()
    rings: list[list[Any]] = []
    # 8-point chamfered rectangle profile in XZ
    profile = [
        (-0.65, 1.0),
        (0.65, 1.0),
        (1.0, 0.55),
        (1.0, -0.55),
        (0.65, -1.0),
        (-0.65, -1.0),
        (-1.0, -0.55),
        (-1.0, 0.55),
    ]
    for y, cz, hw, hh in sections:
        ring = [tmp.verts.new((px * hw, y, cz + pz * hh)) for px, pz in profile]
        rings.append(ring)

    n = len(profile)
    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for k in range(n):
            kn = (k + 1) % n
            try:
                tmp.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            except ValueError:
                pass
    tmp.faces.new(list(reversed(rings[0])))
    tmp.faces.new(rings[-1])
    merge_tmp(bm, tmp)


def add_paint_band(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float,
    segments: int = 10,
) -> None:
    """Sleek painted camo wrap sleeve hugging barrel or pump forend cleanly."""
    add_cylinder_between(bm, p0, p1, r0, r1, segments=segments, cap_ends=True)


def add_paint_patch(
    bm: bmesh.types.BMesh,
    size: tuple[float, float, float],
    loc: tuple[float, float, float],
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    """Thin flush stylized paint camo patch hugging flat stock/receiver faces."""
    add_box(bm, size, loc, rot)


def build_painted_shotgun(bpy: Any) -> None:
    """Build iconic paint-splattered pump shotgun pointing along -Y, grip near (0,0,0)."""
    # 7 materials max (exact budget: 7)
    mat_metal = make_material(bpy, "ShotgunGunmetal", "#232730", roughness=0.32, metallic=0.82)
    mat_orange_wood = make_material(bpy, "ShotgunCamoOrange", "#B84B1E", roughness=0.45, metallic=0.05)
    mat_lime = make_material(bpy, "SplatNeonLime", "#3EE635", roughness=0.28, metallic=0.0)
    mat_cyan = make_material(bpy, "SplatElectricCyan", "#26E6DC", roughness=0.25, metallic=0.0)
    mat_crimson = make_material(bpy, "SplatCrimsonRed", "#E8342A", roughness=0.30, metallic=0.0)
    mat_yellow = make_material(bpy, "SplatBrightYellow", "#FFE22E", roughness=0.26, metallic=0.0)
    mat_magenta = make_material(bpy, "SplatHotMagenta", "#E826A4", roughness=0.28, metallic=0.0)

    # 1. Gunmetal barrel, magazine tube, trigger guard, sights, and rubber buttpad
    bm_metal = bmesh.new()
    # Main upper barrel (receiver front y=-0.12 to muzzle y=-0.62)
    add_cylinder_between(bm_metal, (0.0, -0.06, 0.056), (0.0, -0.62, 0.056), 0.017, 0.0155, segments=10)
    # Recessed dark muzzle bore cap collar
    add_cylinder_between(bm_metal, (0.0, -0.612, 0.056), (0.0, -0.624, 0.056), 0.0185, 0.0175, segments=10)
    # Lower tubular magazine under barrel
    add_cylinder_between(bm_metal, (0.0, -0.10, 0.022), (0.0, -0.52, 0.022), 0.0145, 0.0145, segments=10)
    # Barrel clamp & magazine cap
    add_box(bm_metal, (0.036, 0.026, 0.054), (0.0, -0.505, 0.039))
    add_cylinder_between(bm_metal, (0.0, -0.518, 0.022), (0.0, -0.538, 0.022), 0.016, 0.014, segments=8)
    # Front sight bead ramp
    add_box(bm_metal, (0.010, 0.026, 0.015), (0.0, -0.602, 0.074))
    # Rear sight rib along receiver top
    add_box(bm_metal, (0.020, 0.16, 0.008), (0.0, -0.01, 0.075))
    # Ejection port recess plate on right (+X) side of receiver
    add_box(bm_metal, (0.008, 0.075, 0.022), (0.024, -0.02, 0.044))
    # Trigger guard loop + trigger blade near origin
    add_box(bm_metal, (0.016, 0.070, 0.008), (0.0, 0.015, -0.042))
    add_box(bm_metal, (0.016, 0.010, 0.040), (0.0, -0.018, -0.022))
    add_box(bm_metal, (0.016, 0.010, 0.040), (0.0, 0.048, -0.022))
    add_box(bm_metal, (0.007, 0.010, 0.026), (0.0, 0.016, -0.016), (0.35, 0.0, 0.0))
    # Buttpad at rear of stock (+Y)
    add_box(bm_metal, (0.038, 0.018, 0.118), (0.0, 0.295, -0.032))
    new_mesh_object(bpy, "ShotgunMetal", bm_metal, mat_metal)

    # 2. Burnt-orange base painted stock, receiver & ribbed pump forend
    bm_body = bmesh.new()
    # Receiver block
    add_lofted_stock(
        bm_body,
        [
            (-0.12, 0.036, 0.024, 0.036),
            (0.06, 0.034, 0.025, 0.038),
            (0.11, 0.010, 0.021, 0.027),
            (0.155, -0.008, 0.020, 0.034),
            (0.286, -0.032, 0.020, 0.058),
        ],
    )
    # Chunky ergonomic pump forend around magazine tube
    add_cylinder_between(bm_body, (0.0, -0.22, 0.024), (0.0, -0.44, 0.024), 0.027, 0.025, segments=10)
    # Tactile pump grip ridges
    for idx in range(5):
        ry = -0.255 - idx * 0.038
        add_cylinder_between(bm_body, (0.0, ry, 0.024), (0.0, ry - 0.014, 0.024), 0.030, 0.030, segments=10)
    new_mesh_object(bpy, "ShotgunCamoBody", bm_body, mat_orange_wood)

    # 3. Neon Lime flush camo bands & diagonal stripes (receiver, forend, barrel, stock)
    bm_lime = bmesh.new()
    add_paint_band(bm_lime, (0.0, -0.31, 0.024), (0.0, -0.37, 0.024), 0.0295, 0.0295, segments=10)
    add_paint_band(bm_lime, (0.0, -0.44, 0.056), (0.0, -0.50, 0.056), 0.0185, 0.018, segments=10)
    add_paint_patch(bm_lime, (0.052, 0.058, 0.034), (0.0, -0.04, 0.038), (0.28, 0.0, 0.0))
    add_paint_patch(bm_lime, (0.043, 0.064, 0.038), (0.0, 0.19, -0.018), (-0.32, 0.0, 0.0))
    new_mesh_object(bpy, "ShotgunSplatLime", bm_lime, mat_lime)

    # 4. Electric Cyan/Teal flush camo bands & stripes
    bm_cyan = bmesh.new()
    add_paint_band(bm_cyan, (0.0, -0.22, 0.024), (0.0, -0.27, 0.024), 0.0292, 0.0292, segments=10)
    add_paint_band(bm_cyan, (0.0, -0.535, 0.056), (0.0, -0.585, 0.056), 0.0178, 0.0175, segments=10)
    add_paint_patch(bm_cyan, (0.045, 0.052, 0.034), (0.0, 0.135, -0.004), (0.35, 0.0, 0.0))
    add_paint_patch(bm_cyan, (0.053, 0.046, 0.032), (0.0, 0.03, 0.032), (-0.25, 0.0, 0.0))
    new_mesh_object(bpy, "ShotgunSplatCyan", bm_cyan, mat_cyan)

    # 5. Crimson Red flush camo wraps & stock slash
    bm_crimson = bmesh.new()
    add_paint_band(bm_crimson, (0.0, -0.375, 0.024), (0.0, -0.43, 0.024), 0.0285, 0.0282, segments=10)
    add_paint_band(bm_crimson, (0.0, -0.24, 0.056), (0.0, -0.30, 0.056), 0.0188, 0.0185, segments=10)
    add_paint_patch(bm_crimson, (0.052, 0.048, 0.042), (0.0, -0.095, 0.036), (-0.22, 0.0, 0.0))
    add_paint_patch(bm_crimson, (0.043, 0.056, 0.044), (0.0, 0.24, -0.026), (0.28, 0.0, 0.0))
    new_mesh_object(bpy, "ShotgunSplatCrimson", bm_crimson, mat_crimson)

    # 6. Bright Yellow accent camo stripes & glowing front sight bead
    bm_yellow = bmesh.new()
    add_paint_band(bm_yellow, (0.0, -0.16, 0.056), (0.0, -0.21, 0.056), 0.019, 0.0188, segments=10)
    add_paint_band(bm_yellow, (0.0, -0.28, 0.024), (0.0, -0.305, 0.024), 0.0308, 0.0308, segments=10)
    add_paint_patch(bm_yellow, (0.046, 0.042, 0.028), (0.0, 0.082, 0.022), (0.22, 0.0, 0.0))
    add_box(bm_yellow, (0.009, 0.010, 0.009), (0.0, -0.606, 0.083))
    new_mesh_object(bpy, "ShotgunSplatYellow", bm_yellow, mat_yellow)

    # 7. Hot Magenta neon camo stripes
    bm_magenta = bmesh.new()
    add_paint_band(bm_magenta, (0.0, -0.35, 0.056), (0.0, -0.405, 0.056), 0.0186, 0.0184, segments=10)
    add_paint_patch(bm_magenta, (0.044, 0.042, 0.034), (0.0, 0.245, -0.054), (-0.24, 0.0, 0.0))
    add_paint_patch(bm_magenta, (0.052, 0.040, 0.026), (0.0, -0.005, 0.016), (0.30, 0.0, 0.0))
    new_mesh_object(bpy, "ShotgunSplatMagenta", bm_magenta, mat_magenta)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "painted-shotgun")
    if variant == "painted-shotgun":
        build_painted_shotgun(bpy)
    else:
        raise ValueError(f"Unknown seeker_gear variant: {variant!r}")
