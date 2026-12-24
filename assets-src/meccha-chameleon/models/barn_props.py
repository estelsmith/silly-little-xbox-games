"""Procedural Blender generators for Meccha Chameleon Indoor Barn Studio props.

Variants (via params["variant"]):
  - "hay-bale"   : Chunky standing cylindrical golden hay bale with tactile rings & baling twine
  - "studio-cow" : Charming stylized Holstein dairy cow facing -Y with black spots, pink muzzle,
                   cream curved horns, udder, dark hooves flush at z=0, and hanging tail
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
    roughness: float = 0.75,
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


def add_faceted_blob(
    bm: bmesh.types.BMesh,
    loc: tuple[float, float, float],
    scale: tuple[float, float, float],
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=1, radius=1.0)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0)), verts=tmp.verts
    )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


# ---------------------------------------------------------------------------
# 1. HAY BALE (pivot: bottom-center, targetHeight: 1.18, maxTri: 900, maxMat: 3)
# ---------------------------------------------------------------------------
def build_hay_bale(bpy: Any) -> None:
    """Standing cylindrical golden hay bale (Ref #02) with organic facets & twine bands."""
    mat_hay = make_material(bpy, "HayGoldenMain", "#C2A656", roughness=0.90)
    mat_straw_dark = make_material(bpy, "HayToastedSwirl", "#977B35", roughness=0.92)
    mat_twine = make_material(bpy, "HayBalingTwine", "#594423", roughness=0.88)

    bm_hay = bmesh.new()
    bm_dark = bmesh.new()
    bm_twine = bmesh.new()

    segs = 16
    h = 1.18
    r_base = 0.60

    # Organic lofted barrel rings (slightly bulged center + subtle uneven straw ripples)
    z_rings = [
        (0.0, 0.56),
        (0.08, 0.60),
        (0.32, 0.615),
        (0.59, 0.625),
        (0.86, 0.615),
        (1.10, 0.60),
        (1.18, 0.56),
    ]
    tmp = bmesh.new()
    rings: list[list[Any]] = []
    for r_idx, (z, rad) in enumerate(z_rings):
        ring = []
        for s_idx in range(segs):
            ang = (s_idx / segs) * math.tau
            # Gentle deterministic organic straw bumpiness
            ripple = 1.0 + 0.028 * math.sin(ang * 5.0 + r_idx * 1.1) + 0.018 * math.cos(ang * 3.0 - r_idx * 0.7)
            rr = rad * ripple
            ring.append(tmp.verts.new((math.cos(ang) * rr, math.sin(ang) * rr, z)))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for k in range(segs):
            kn = (k + 1) % segs
            tmp.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
    tmp.faces.new(list(reversed(rings[0])))
    tmp.faces.new(rings[-1])
    bmesh.ops.triangulate(tmp, faces=[f for f in tmp.faces if len(f.verts) > 4])
    merge_tmp(bm_hay, tmp)

    # Recessed concentric toasted-straw swirl rings on top cap for crisp overhead read
    add_cylinder_between(bm_dark, (0.0, 0.0, h - 0.01), (0.0, 0.0, h + 0.012), 0.43, 0.41, segments=12)
    add_cylinder_between(bm_hay, (0.0, 0.0, h + 0.008), (0.0, 0.0, h + 0.022), 0.27, 0.25, segments=10)
    add_cylinder_between(bm_dark, (0.0, 0.0, h + 0.018), (0.0, 0.0, h + 0.030), 0.12, 0.10, segments=8)

    # Tactile straw accent strips protruding subtly around sides
    for idx in range(6):
        ang = (idx / 6.0) * math.tau + 0.25
        sx = math.cos(ang) * 0.61
        sy = math.sin(ang) * 0.61
        sz = 0.24 + (idx % 3) * 0.34
        add_box(bm_dark, (0.04, 0.16, 0.06), (sx, sy, sz), (0.0, 0.0, ang))

    # Two taut dark hemp baling twine bands hugging the organic contour cleanly
    twine_rings = [(0.32, 0.615, 2), (0.86, 0.615, 4)]
    for tz, base_rad, r_idx in twine_rings:
        for k in range(segs):
            a0 = (k / segs) * math.tau
            a1 = ((k + 1) / segs) * math.tau
            rp0 = 1.0 + 0.028 * math.sin(a0 * 5.0 + r_idx * 1.1) + 0.018 * math.cos(a0 * 3.0 - r_idx * 0.7)
            rp1 = 1.0 + 0.028 * math.sin(a1 * 5.0 + r_idx * 1.1) + 0.018 * math.cos(a1 * 3.0 - r_idx * 0.7)
            rad0 = base_rad * rp0 + 0.008
            rad1 = base_rad * rp1 + 0.008
            add_cylinder_between(
                bm_twine,
                (math.cos(a0) * rad0, math.sin(a0) * rad0, tz),
                (math.cos(a1) * rad1, math.sin(a1) * rad1, tz),
                0.016,
                0.016,
                segments=5,
                cap_ends=False,
            )

    new_mesh_object(bpy, "HayBaleBody", bm_hay, mat_hay)
    new_mesh_object(bpy, "HayBaleSwirlStraw", bm_dark, mat_straw_dark)
    new_mesh_object(bpy, "HayBaleTwine", bm_twine, mat_twine)


# ---------------------------------------------------------------------------
# 2. STUDIO COW (pivot: bottom-center, targetHeight: 1.38, maxTri: 1500, maxMat: 5)
# ---------------------------------------------------------------------------
def build_studio_cow(bpy: Any) -> None:
    """Stylized Holstein dairy cow facing -Y (Ref #02)."""
    mat_white = make_material(bpy, "CowHideWhite", "#F2F1EC", roughness=0.72)
    mat_black = make_material(bpy, "CowSpotsBlack", "#1A1D22", roughness=0.76)
    mat_pink = make_material(bpy, "CowMuzzlePink", "#E898A8", roughness=0.62)
    mat_horn = make_material(bpy, "CowHornCream", "#DDD1B2", roughness=0.52)
    mat_eye = make_material(bpy, "CowEyeGloss", "#101216", roughness=0.14)

    bm_white = bmesh.new()
    bm_black = bmesh.new()
    bm_pink = bmesh.new()
    bm_horn = bmesh.new()
    bm_eye = bmesh.new()

    # Chunky lofted barrel torso along Y (front chest y=-0.68, rump y=+0.74)
    torso_tmp = bmesh.new()
    profile = [
        (-0.55, 1.0),
        (0.55, 1.0),
        (1.0, 0.45),
        (1.0, -0.50),
        (0.60, -1.0),
        (-0.60, -1.0),
        (-1.0, -0.50),
        (-1.0, 0.45),
    ]
    sections = [
        (-0.72, 0.88, 0.25, 0.26),
        (-0.54, 0.90, 0.34, 0.34),
        (-0.10, 0.91, 0.37, 0.36),
        (0.40, 0.92, 0.36, 0.35),
        (0.72, 0.91, 0.28, 0.29),
        (0.82, 0.92, 0.16, 0.18),
    ]
    rings: list[list[Any]] = []
    for y, cz, hw, hh in sections:
        rings.append([torso_tmp.verts.new((px * hw, y, cz + pz * hh)) for px, pz in profile])
    n = len(profile)
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for k in range(n):
            kn = (k + 1) % n
            torso_tmp.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
    torso_tmp.faces.new(list(reversed(rings[0])))
    torso_tmp.faces.new(rings[-1])
    bmesh.ops.triangulate(torso_tmp, faces=[f for f in torso_tmp.faces if len(f.verts) > 4])
    merge_tmp(bm_white, torso_tmp)

    # Neck + charming boxy cow head facing -Y
    add_cylinder_between(bm_white, (0.0, -0.62, 0.94), (0.0, -0.88, 1.08), 0.21, 0.17, segments=8)
    add_box(bm_white, (0.31, 0.34, 0.32), (0.0, -0.99, 1.12), (0.20, 0.0, 0.0))
    # Big cute pink muzzle snout + dark nostrils
    add_box(bm_pink, (0.28, 0.18, 0.20), (0.0, -1.19, 1.02), (0.20, 0.0, 0.0))
    add_box(bm_black, (0.045, 0.03, 0.038), (-0.068, -1.28, 1.04))
    add_box(bm_black, (0.045, 0.03, 0.038), (0.068, -1.28, 1.04))

    # Glossy dark eyes
    add_box(bm_eye, (0.045, 0.055, 0.055), (-0.15, -1.03, 1.16))
    add_box(bm_eye, (0.045, 0.055, 0.055), (0.15, -1.03, 1.16))

    # Floppy cow ears (white with black tips)
    for sx in (-1.0, 1.0):
        add_box(bm_white, (0.18, 0.07, 0.09), (sx * 0.22, -0.92, 1.19), (0.0, sx * -0.25, sx * 0.18))
        add_box(bm_black, (0.09, 0.075, 0.085), (sx * 0.28, -0.91, 1.17), (0.0, sx * -0.28, sx * 0.18))

    # Cute curved cream horns rising cleanly at top of skull
    for sx in (-1.0, 1.0):
        add_cylinder_between(
            bm_horn, (sx * 0.11, -0.92, 1.24), (sx * 0.20, -0.94, 1.33), 0.042, 0.028, segments=6
        )
        add_cylinder_between(
            bm_horn, (sx * 0.20, -0.94, 1.33), (sx * 0.18, -0.98, 1.42), 0.028, 0.010, segments=6
        )

    # 4 sturdy white legs with dark hooves seated flush at z=0
    legs = [(-0.22, -0.46), (0.22, -0.46), (-0.23, 0.50), (0.23, 0.50)]
    for lx, ly in legs:
        add_cylinder_between(bm_white, (lx, ly, 0.10), (lx, ly, 0.68), 0.068, 0.105, segments=7)
        add_cylinder_between(bm_black, (lx, ly, 0.0), (lx, ly, 0.11), 0.078, 0.070, segments=7)

    # Pink udder + teats underneath rear belly
    add_faceted_blob(bm_pink, (0.0, 0.32, 0.55), (0.16, 0.17, 0.11))
    for tx in (-0.06, 0.06):
        for ty in (0.26, 0.37):
            add_cylinder_between(bm_pink, (tx, ty, 0.40), (tx, ty, 0.49), 0.016, 0.022, segments=5)

    # Hanging cow tail + fluffy black tuft
    add_cylinder_between(bm_white, (0.0, 0.80, 0.96), (0.02, 0.89, 0.54), 0.032, 0.022, segments=6)
    add_faceted_blob(bm_black, (0.02, 0.90, 0.46), (0.055, 0.055, 0.10))

    # Bold flush Holstein black cow spots hugging flanks, back, shoulder & face!
    add_box(bm_black, (0.045, 0.44, 0.34), (-0.352, -0.14, 0.94), (0.14, 0.0, 0.0))
    add_box(bm_black, (0.045, 0.46, 0.36), (0.352, 0.16, 0.92), (-0.16, 0.0, 0.0))
    add_box(bm_black, (0.045, 0.28, 0.30), (0.338, -0.42, 0.94), (0.10, 0.0, 0.0))
    add_box(bm_black, (0.045, 0.30, 0.28), (-0.338, 0.44, 0.96), (-0.12, 0.0, 0.0))
    add_box(bm_black, (0.38, 0.42, 0.045), (0.02, 0.08, 1.255), (0.0, 0.0, 0.22))
    add_box(bm_black, (0.14, 0.16, 0.15), (-0.105, -0.97, 1.18), (0.20, 0.0, 0.0))

    new_mesh_object(bpy, "CowBodyWhite", bm_white, mat_white)
    new_mesh_object(bpy, "CowSpotsBlack", bm_black, mat_black)
    new_mesh_object(bpy, "CowMuzzleUdderPink", bm_pink, mat_pink)
    new_mesh_object(bpy, "CowHornsCream", bm_horn, mat_horn)
    new_mesh_object(bpy, "CowEyes", bm_eye, mat_eye)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "hay-bale")
    if variant == "hay-bale":
        build_hay_bale(bpy)
    elif variant == "studio-cow":
        build_studio_cow(bpy)
    else:
        raise ValueError(f"Unknown barn_props variant: {variant!r}")
