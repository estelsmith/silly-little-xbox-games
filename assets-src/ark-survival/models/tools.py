"""Procedural Blender generators for all 8 primitive ARK first-person survival tools.

All tools use pivot="preserve" with the primary hand grip centered near (0, 0, 0) and
the striking/aiming end oriented forward along -Y (Blender) -> +Z (glTF / Babylon camera space).

Variants (via params["variant"]):
  - "stone-pick"    : Curved driftwood handle, rawhide X-lashing & chipped flint pick blade
  - "stone-hatchet" : Split wood haft, rawhide lashing & broad chipped wedge flint axe head
  - "metal-pick"    : Polished hardwood shaft, leather grip & forged brushed-steel pickaxe head
  - "metal-hatchet" : Ergonomic hardwood haft, leather grip & forged brushed-steel bearded axe head
  - "wooden-spear"  : Debarked tapered hardwood shaft, cord binding & leaf-shaped flint spearhead
  - "wooden-club"   : Knotted hardwood bludgeon with rawhide grip wrap & bone stud band
  - "slingshot"     : Y-forked wooden frame, stretched leather bands, leather pouch & river stone
  - "tranq-bow"     : Curved cedar recurve bow, bowstring & knocked glowing-green narcotic arrow
  - "torch-item"    : Leather-wrapped wooden torch, flared ember cup & TorchFlameOuter/TorchFlameInner
  - "bola-item"     : Braided fiber cord handle & twin leather-wrapped weighted river stones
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
    roughness: float = 0.74,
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
    mat_wood = make_material(bpy, "PickHandleWood", "#7A5434", roughness=0.78)
    mat_lash = make_material(bpy, "PickRawhideLash", "#CCA974", roughness=0.80)
    mat_flint = make_material(bpy, "PickFlintSlate", "#76808A", roughness=0.60, metallic=0.10)
    mat_edge = make_material(bpy, "PickFlintEdge", "#A4AEB8", roughness=0.46, metallic=0.16)

    bm_wood = bmesh.new()
    bm_lash = bmesh.new()
    bm_flint = bmesh.new()
    bm_edge = bmesh.new()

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

    for k in range(4):
        gz = -0.055 + k * 0.036
        add_cylinder_between(bm_lash, (0.0, 0.004, gz), (0.0, 0.002, gz + 0.028), 0.026, 0.026, segments=8)

    tmp_blade = bmesh.new()
    sections = [
        (0.11, 0.355, 0.020, 0.024),
        (0.05, 0.360, 0.034, 0.044),
        (-0.02, 0.360, 0.038, 0.048),
        (-0.11, 0.348, 0.030, 0.038),
        (-0.20, 0.324, 0.018, 0.024),
        (-0.28, 0.296, 0.005, 0.007),
    ]
    diamond = [(0.0, 1.0), (1.0, 0.0), (0.0, -1.0), (-1.0, 0.0)]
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

    add_box(bm_edge, (0.026, 0.13, 0.024), (0.0, -0.17, 0.334), (0.28, 0.0, 0.0))
    add_box(bm_edge, (0.036, 0.06, 0.042), (0.0, 0.08, 0.358), (0.08, 0.0, 0.0))

    add_box(bm_lash, (0.088, 0.036, 0.118), (0.0, -0.004, 0.358), (0.58, 0.0, 0.0))
    add_box(bm_lash, (0.088, 0.036, 0.118), (0.0, -0.004, 0.358), (-0.58, 0.0, 0.0))
    add_cylinder_between(bm_lash, (0.0, -0.006, 0.275), (0.0, -0.005, 0.320), 0.034, 0.038, segments=8)
    add_box(bm_lash, (0.024, 0.028, 0.028), (-0.046, -0.004, 0.358), (0.2, 0.3, 0.2))

    new_mesh_object(bpy, "PickHandle", bm_wood, mat_wood)
    new_mesh_object(bpy, "PickLashing", bm_lash, mat_lash)
    new_mesh_object(bpy, "PickFlintBlade", bm_flint, mat_flint)
    new_mesh_object(bpy, "PickFlintEdge", bm_edge, mat_edge)


# ---------------------------------------------------------------------------
# 2. STONE HATCHET (pivot: preserve, targetHeight: 0.54, maxTri: 900, maxMat: 4)
# ---------------------------------------------------------------------------
def build_stone_hatchet(bpy: Any) -> None:
    """Chipped wedge stone axe blade lashed securely inside a split hardwood haft, facing -Y."""
    mat_wood = make_material(bpy, "HatchetWoodHaft", "#7E5634", roughness=0.78)
    mat_lash = make_material(bpy, "HatchetRawhide", "#CBA872", roughness=0.80)
    mat_stone = make_material(bpy, "HatchetFlintBody", "#727B84", roughness=0.62, metallic=0.08)
    mat_edge = make_material(bpy, "HatchetKnappedEdge", "#A7B0B9", roughness=0.46, metallic=0.14)

    bm_wood = bmesh.new()
    bm_lash = bmesh.new()
    bm_stone = bmesh.new()
    bm_edge = bmesh.new()

    # 1. Ergonomic curved haft with grip near (0,0,0) and split wooden fork clasping top blade
    haft_pts = [
        ((0.0, 0.022, -0.14), 0.030),
        ((0.0, 0.006, -0.02), 0.023),
        ((0.0, 0.000, 0.12), 0.025),
        ((0.0, -0.008, 0.25), 0.030),
    ]
    for i in range(len(haft_pts) - 1):
        p0, r0 = haft_pts[i]
        p1, r1 = haft_pts[i + 1]
        add_cylinder_between(bm_wood, p0, p1, r0, r1, segments=8)

    # Split wooden cheeks clasping left & right sides of the stone axe head
    for sx in (-1.0, 1.0):
        add_box(bm_wood, (0.022, 0.068, 0.165), (sx * 0.028, -0.006, 0.325), (0.0, sx * -0.06, 0.0))

    # Rawhide hand-grip wrap around z = -0.06 .. +0.06
    for k in range(4):
        gz = -0.055 + k * 0.034
        add_cylinder_between(bm_lash, (0.0, 0.004, gz), (0.0, 0.002, gz + 0.026), 0.027, 0.027, segments=8)

    # 2. Broad vertical wedge-shaped chipped flint axe head facing forward (-Y)
    tmp_head = bmesh.new()
    # Cross-sections along Y (blunt poll at +0.065 flaring out to wide keen chopping edge at -0.185)
    sections = [
        (0.065, 0.330, 0.020, 0.044),   # rear poll
        (0.010, 0.332, 0.028, 0.056),   # haft socket
        (-0.060, 0.332, 0.024, 0.074),  # mid cheek flare
        (-0.135, 0.330, 0.015, 0.094),  # wide axe belly
        (-0.180, 0.328, 0.004, 0.104),  # sharp vertical chopping bit
    ]
    hex_prof = [
        (0.0, 1.0),
        (0.85, 0.65),
        (1.0, 0.0),
        (0.85, -0.65),
        (0.0, -1.0),
        (-0.85, -0.65),
        (-1.0, 0.0),
        (-0.85, 0.65),
    ]
    rings: list[list[Any]] = []
    for y, cz, rx, rz in sections:
        rings.append([tmp_head.verts.new((px * rx, y, cz + pz * rz)) for px, pz in hex_prof])
    n = len(hex_prof)
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for k in range(n):
            kn = (k + 1) % n
            tmp_head.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
    tmp_head.faces.new(list(reversed(rings[0])))
    tmp_head.faces.new(rings[-1])
    bmesh.ops.triangulate(tmp_head, faces=[f for f in tmp_head.faces if len(f.verts) > 4])
    merge_tmp(bm_stone, tmp_head)

    # Bright knapped cutting edge bevel along the front bit
    add_box(bm_edge, (0.016, 0.044, 0.185), (0.0, -0.158, 0.328), (0.0, 0.0, 0.0))

    # 3. Heavy rawhide collar + X-lashing binding the split haft and stone blade
    add_cylinder_between(bm_lash, (0.0, -0.008, 0.225), (0.0, -0.007, 0.270), 0.036, 0.040, segments=8)
    add_box(bm_lash, (0.088, 0.034, 0.140), (0.0, -0.006, 0.332), (0.55, 0.0, 0.0))
    add_box(bm_lash, (0.088, 0.034, 0.140), (0.0, -0.006, 0.332), (-0.55, 0.0, 0.0))
    add_box(bm_lash, (0.090, 0.082, 0.026), (0.0, -0.006, 0.398))

    new_mesh_object(bpy, "HatchetHandle", bm_wood, mat_wood)
    new_mesh_object(bpy, "HatchetLashing", bm_lash, mat_lash)
    new_mesh_object(bpy, "HatchetFlintHead", bm_stone, mat_stone)
    new_mesh_object(bpy, "HatchetFlintEdge", bm_edge, mat_edge)


# ---------------------------------------------------------------------------
# 3. WOODEN SPEAR (pivot: preserve, targetMaxExtent: 1.38, maxTri: 900, maxMat: 4)
# ---------------------------------------------------------------------------
def build_wooden_spear(bpy: Any) -> None:
    """Debarked tapered hardwood spear pointing forward (-Y) with cord wrap & chipped flint head."""
    mat_shaft = make_material(bpy, "SpearShaftWood", "#855C38", roughness=0.76)
    mat_cord = make_material(bpy, "SpearCordWrap", "#CCA974", roughness=0.80)
    mat_flint = make_material(bpy, "SpearFlintHead", "#747E88", roughness=0.58, metallic=0.10)
    mat_edge = make_material(bpy, "SpearFlintEdge", "#AAB5C0", roughness=0.44, metallic=0.16)

    bm_shaft = bmesh.new()
    bm_cord = bmesh.new()
    bm_flint = bmesh.new()
    bm_edge = bmesh.new()

    # Tapered debarked wooden shaft oriented forward along -Y (grip right at (0,0,0), butt +0.46, tip -0.70)
    shaft_pts = [
        ((0.0, 0.46, 0.0), 0.017),
        ((0.0, 0.16, 0.0), 0.021),
        ((0.0, -0.14, 0.0), 0.021),
        ((0.0, -0.44, 0.0), 0.020),
        ((0.0, -0.68, 0.0), 0.018),
    ]
    for i in range(len(shaft_pts) - 1):
        p0, r0 = shaft_pts[i]
        p1, r1 = shaft_pts[i + 1]
        add_cylinder_between(bm_shaft, p0, p1, r0, r1, segments=8)

    # Hand-grip rawhide cord spiral around y = -0.08 .. +0.08
    for k in range(5):
        gy = -0.085 + k * 0.036
        add_cylinder_between(bm_cord, (0.0, gy, 0.0), (0.0, gy + 0.026, 0.0), 0.0245, 0.0245, segments=8)

    # Tight braided binding collar & crisscrossed lashings securing spearhead at y = -0.60 .. -0.71
    for k in range(4):
        cy = -0.60 - k * 0.028
        add_cylinder_between(bm_cord, (0.0, cy, 0.0), (0.0, cy - 0.022, 0.0), 0.025, 0.026, segments=8)
    add_box(bm_cord, (0.056, 0.058, 0.038), (0.0, -0.69, 0.0), (0.0, 0.55, 0.0))
    add_box(bm_cord, (0.056, 0.058, 0.038), (0.0, -0.69, 0.0), (0.0, -0.55, 0.0))

    # Sharp leaf-shaped chipped flint spearhead pointing along -Y (y = -0.68 .. -0.92)
    tmp_tip = bmesh.new()
    sections = [
        (-0.67, 0.018, 0.012),   # tang in shaft
        (-0.72, 0.044, 0.016),   # broad barbed shoulder
        (-0.79, 0.036, 0.013),   # mid blade
        (-0.86, 0.020, 0.008),   # tapering edge
        (-0.92, 0.003, 0.003),   # needle point
    ]
    diamond = [(1.0, 0.0), (0.0, 1.0), (-1.0, 0.0), (0.0, -1.0)]
    rings: list[list[Any]] = []
    for y, rx, rz in sections:
        rings.append([tmp_tip.verts.new((px * rx, y, pz * rz)) for px, pz in diamond])
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for k in range(4):
            kn = (k + 1) % 4
            tmp_tip.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
    tmp_tip.faces.new(list(reversed(rings[0])))
    tmp_tip.faces.new(rings[-1])
    merge_tmp(bm_flint, tmp_tip)

    # Knapped metallic-sheen centerline highlight along spearhead
    add_box(bm_edge, (0.028, 0.14, 0.018), (0.0, -0.80, 0.0))

    new_mesh_object(bpy, "SpearShaft", bm_shaft, mat_shaft)
    new_mesh_object(bpy, "SpearCordBinding", bm_cord, mat_cord)
    new_mesh_object(bpy, "SpearFlintHead", bm_flint, mat_flint)
    new_mesh_object(bpy, "SpearFlintEdge", bm_edge, mat_edge)


# ---------------------------------------------------------------------------
# 4. WOODEN CLUB (pivot: preserve, targetHeight: 0.56, maxTri: 900, maxMat: 4)
# ---------------------------------------------------------------------------
def build_wooden_club(bpy: Any) -> None:
    """Knotted hardwood ARK bludgeon with rawhide grip wrap & studded crown collar."""
    mat_wood = make_material(bpy, "ClubHardwood", "#7C5230", roughness=0.76)
    mat_knot = make_material(bpy, "ClubBarkKnot", "#5C3A20", roughness=0.82)
    mat_grip = make_material(bpy, "ClubRawhideGrip", "#C8A46E", roughness=0.80)
    mat_stud = make_material(bpy, "ClubBoneStuds", "#DCD0B4", roughness=0.50)

    bm_wood = bmesh.new()
    bm_knot = bmesh.new()
    bm_grip = bmesh.new()
    bm_stud = bmesh.new()

    # 1. Tapered swelling hardwood bludgeon profile (grip near z=0, heavy club head at z=+0.28..+0.42)
    club_pts = [
        ((0.0, 0.008, -0.14), 0.028),
        ((0.0, 0.002, -0.04), 0.022),
        ((0.0, 0.000, 0.08), 0.025),
        ((0.0, -0.006, 0.18), 0.038),
        ((0.0, -0.012, 0.30), 0.062),
        ((0.0, -0.014, 0.39), 0.056),
        ((0.0, -0.012, 0.43), 0.030),
    ]
    for i in range(len(club_pts) - 1):
        p0, r0 = club_pts[i]
        p1, r1 = club_pts[i + 1]
        add_cylinder_between(bm_wood, p0, p1, r0, r1, segments=8)

    # 2. Rawhide leather grip wraps around origin + wrist lanyard ring at pommel
    for k in range(5):
        gz = -0.075 + k * 0.032
        add_cylinder_between(bm_grip, (0.0, 0.003, gz), (0.0, 0.001, gz + 0.025), 0.026, 0.0265, segments=8)
    add_cylinder_between(bm_grip, (0.0, 0.008, -0.135), (0.0, 0.020, -0.155), 0.020, 0.014, segments=6)

    # 3. Gnarled wood knots protruding organically from the heavy club head
    knots = [
        ((0.046, -0.038, 0.32), (0.028, 0.028, 0.036)),
        ((-0.048, -0.026, 0.27), (0.026, 0.024, 0.032)),
        ((0.016, 0.038, 0.35), (0.026, 0.028, 0.034)),
        ((-0.022, -0.058, 0.37), (0.024, 0.026, 0.028)),
    ]
    for loc, sc in knots:
        add_blob(bm_knot, loc, sc, subdivisions=1)

    # 4. Rawhide binding band & bone/flint knockout studs ringing the impact zone
    add_cylinder_between(bm_grip, (0.0, -0.010, 0.235), (0.0, -0.012, 0.268), 0.052, 0.058, segments=8)
    for i in range(6):
        ang = (i / 6.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        add_cylinder_between(
            bm_stud,
            (ca * 0.052, -0.013 + sa * 0.052, 0.345),
            (ca * 0.074, -0.013 + sa * 0.074, 0.345),
            0.014,
            0.005,
            segments=5,
        )

    new_mesh_object(bpy, "ClubBody", bm_wood, mat_wood)
    new_mesh_object(bpy, "ClubKnots", bm_knot, mat_knot)
    new_mesh_object(bpy, "ClubGrip", bm_grip, mat_grip)
    new_mesh_object(bpy, "ClubStuds", bm_stud, mat_stud)


# ---------------------------------------------------------------------------
# 5. SLINGSHOT (pivot: preserve, targetHeight: 0.36, maxTri: 950, maxMat: 4)
# ---------------------------------------------------------------------------
def build_slingshot(bpy: Any) -> None:
    """Y-forked wooden ARK Slingshot with stretched leather bands, pouch & smooth river stone."""
    mat_wood = make_material(bpy, "SlingForkWood", "#805836", roughness=0.76)
    mat_leather = make_material(bpy, "SlingLeather", "#B88A52", roughness=0.72)
    mat_band = make_material(bpy, "SlingRubberHide", "#5B3D28", roughness=0.68)
    mat_stone = make_material(bpy, "SlingRiverStone", "#8B939A", roughness=0.62)

    bm_wood = bmesh.new()
    bm_leather = bmesh.new()
    bm_band = bmesh.new()
    bm_stone = bmesh.new()

    # 1. Forked branch grip (z = -0.12 .. +0.05, grip centered at z = 0)
    add_cylinder_between(bm_wood, (0.0, 0.006, -0.12), (0.0, 0.0, -0.02), 0.022, 0.020, segments=8)
    add_cylinder_between(bm_wood, (0.0, 0.0, -0.02), (0.0, 0.0, 0.065), 0.020, 0.025, segments=8)

    # Leather grip wrap around handle & fork junction
    for k in range(3):
        gz = -0.065 + k * 0.032
        add_cylinder_between(bm_leather, (0.0, 0.002, gz), (0.0, 0.001, gz + 0.024), 0.024, 0.024, segments=8)

    # 2. Twin graceful curved Y-fork prongs branching outward along ±X and rising to z = +0.23
    for sx in (-1.0, 1.0):
        add_cylinder_between(
            bm_wood, (0.0, 0.0, 0.055), (sx * 0.068, -0.008, 0.140), 0.020, 0.017, segments=7
        )
        add_cylinder_between(
            bm_wood, (sx * 0.068, -0.008, 0.140), (sx * 0.088, -0.012, 0.235), 0.017, 0.015, segments=7
        )
        # Rawhide collar tying each elastic band onto the fork tip
        add_cylinder_between(
            bm_leather,
            (sx * 0.085, -0.011, 0.205),
            (sx * 0.088, -0.012, 0.228),
            0.019,
            0.019,
            segments=7,
        )
        # Stretched leather elastic band pulling back (+Y) toward the loaded stone pouch
        add_cylinder_between(
            bm_band,
            (sx * 0.088, -0.005, 0.218),
            (sx * 0.024, 0.135, 0.202),
            0.0085,
            0.0075,
            segments=6,
        )

    # 3. Cupped leather pouch & loaded smooth river stone aimed forward (-Y)
    add_box(bm_leather, (0.056, 0.022, 0.052), (0.0, 0.150, 0.202), (0.12, 0.0, 0.0))
    add_blob(bm_stone, (0.0, 0.124, 0.204), (0.024, 0.026, 0.022), subdivisions=1)

    new_mesh_object(bpy, "SlingshotFrame", bm_wood, mat_wood)
    new_mesh_object(bpy, "SlingshotLeather", bm_leather, mat_leather)
    new_mesh_object(bpy, "SlingshotBands", bm_band, mat_band)
    new_mesh_object(bpy, "SlingshotStone", bm_stone, mat_stone)


# ---------------------------------------------------------------------------
# 6. TRANQ BOW (pivot: preserve, targetHeight: 0.86, maxTri: 1200, maxMat: 5)
# ---------------------------------------------------------------------------
def build_tranq_bow(bpy: Any) -> None:
    """Curved cedar recurve bow with leather grip, taut bowstring & knocked glowing-green tranq arrow."""
    mat_cedar = make_material(bpy, "BowCedarWood", "#8D5632", roughness=0.72)
    mat_grip = make_material(bpy, "BowLeatherGrip", "#C69F68", roughness=0.78)
    mat_string = make_material(bpy, "BowSinewString", "#DDD4BE", roughness=0.74)
    mat_fletch = make_material(bpy, "BowArrowFletch", "#D94B38", roughness=0.66)
    mat_tranq = make_material(
        bpy,
        "BowTranqTipGreen",
        "#48F058",
        roughness=0.22,
        emission_hex="#48F058",
        emission_strength=2.0,
    )

    bm_cedar = bmesh.new()
    bm_grip = bmesh.new()
    bm_string = bmesh.new()
    bm_fletch = bmesh.new()
    bm_tranq = bmesh.new()

    # 1. Curved recurve cedar bow limbs (center riser grip at (0, 0, 0), height z = -0.43 .. +0.43)
    upper_pts = [
        ((0.0, 0.000, 0.00), 0.020),
        ((0.0, 0.010, 0.10), 0.018),
        ((0.0, 0.055, 0.23), 0.015),
        ((0.0, 0.125, 0.35), 0.012),
        ((0.0, 0.108, 0.43), 0.009),  # recurve tip hook
    ]
    lower_pts = [
        ((0.0, 0.000, 0.00), 0.020),
        ((0.0, 0.010, -0.10), 0.018),
        ((0.0, 0.055, -0.23), 0.015),
        ((0.0, 0.125, -0.35), 0.012),
        ((0.0, 0.108, -0.43), 0.009),
    ]
    for pts in (upper_pts, lower_pts):
        for i in range(len(pts) - 1):
            p0, r0 = pts[i]
            p1, r1 = pts[i + 1]
            add_cylinder_between(bm_cedar, p0, p1, r0, r1, segments=7)

    # Leather handle grip wrap around z = -0.075 .. +0.075 + limb tip bindings
    for k in range(4):
        gz = -0.068 + k * 0.036
        add_cylinder_between(bm_grip, (0.0, 0.002, gz), (0.0, 0.002, gz + 0.028), 0.023, 0.023, segments=8)
    for sz in (-0.39, 0.39):
        add_cylinder_between(bm_grip, (0.0, 0.114, sz - 0.015), (0.0, 0.114, sz + 0.015), 0.013, 0.013, segments=6)

    # 2. Taut drawn bowstring pulled subtly back at the nock point (y = +0.20, z = +0.025)
    add_cylinder_between(bm_string, (0.0, 0.112, 0.422), (0.0, 0.195, 0.025), 0.0045, 0.0045, segments=5)
    add_cylinder_between(bm_string, (0.0, 0.195, 0.025), (0.0, 0.112, -0.422), 0.0045, 0.0045, segments=5)

    # 3. Knocked Narcotic Arrow resting slightly left of riser, pointing forward along -Y!
    arrow_x = -0.022
    arrow_z = 0.025
    add_cylinder_between(
        bm_cedar, (arrow_x, 0.200, arrow_z), (arrow_x, -0.340, arrow_z), 0.0075, 0.0070, segments=6
    )
    # 3 crisp crimson feather fletching vanes at rear of arrow
    for i in range(3):
        ang = (i / 3.0) * math.tau + 0.4
        fx = arrow_x + math.cos(ang) * 0.018
        fz = arrow_z + math.sin(ang) * 0.018
        add_box(bm_fletch, (0.004, 0.082, 0.026), (fx, 0.145, fz), (0.0, ang, 0.0))

    # Glowing toxic-green dipped narcotic arrowhead & binding collar
    add_cylinder_between(
        bm_grip, (arrow_x, -0.305, arrow_z), (arrow_x, -0.340, arrow_z), 0.011, 0.011, segments=6
    )
    add_cylinder_between(
        bm_tranq, (arrow_x, -0.335, arrow_z), (arrow_x, -0.425, arrow_z), 0.020, 0.003, segments=4
    )
    add_box(bm_tranq, (0.036, 0.056, 0.012), (arrow_x, -0.360, arrow_z))

    new_mesh_object(bpy, "BowLimbs", bm_cedar, mat_cedar)
    new_mesh_object(bpy, "BowGrip", bm_grip, mat_grip)
    new_mesh_object(bpy, "BowString", bm_string, mat_string)
    new_mesh_object(bpy, "BowFletching", bm_fletch, mat_fletch)
    new_mesh_object(bpy, "BowTranqTip", bm_tranq, mat_tranq)


# ---------------------------------------------------------------------------
# 7. TORCH ITEM (pivot: preserve, targetHeight: 0.62, maxTri: 1000, maxMat: 5)
# ---------------------------------------------------------------------------
def build_torch_item(bpy: Any) -> None:
    """Leather-wrapped wooden ARK Torch with flared cup & separately named TorchFlameOuter/Inner."""
    mat_wood = make_material(bpy, "TorchWoodShaft", "#7B5232", roughness=0.78)
    mat_wrap = make_material(bpy, "TorchLeatherWrap", "#BFA06C", roughness=0.80)
    mat_ember = make_material(
        bpy,
        "TorchEmberCoal",
        "#C83812",
        roughness=0.52,
        emission_hex="#E84612",
        emission_strength=1.5,
    )
    mat_flame_outer = make_material(
        bpy,
        "TorchFlameOrange",
        "#F55205",
        roughness=0.28,
        emission_hex="#F55606",
        emission_strength=1.45,
    )
    mat_flame_inner = make_material(
        bpy,
        "TorchFlameGold",
        "#FFE44C",
        roughness=0.18,
        emission_hex="#FFE654",
        emission_strength=2.3,
    )

    bm_wood = bmesh.new()
    bm_wrap = bmesh.new()
    bm_ember = bmesh.new()
    bm_outer = bmesh.new()
    bm_inner = bmesh.new()

    # 1. Sturdy wooden torch handle (grip near z=0, pommel z=-0.14, flared torch cup z=+0.22..+0.36)
    add_cylinder_between(bm_wood, (0.0, 0.0, -0.14), (0.0, 0.0, 0.22), 0.024, 0.027, segments=8)
    # Flared charred timber torch cup / basket
    add_cylinder_between(bm_wood, (0.0, 0.0, 0.21), (0.0, 0.0, 0.35), 0.032, 0.068, segments=8)
    # 4 vertical retaining wood prongs around the ember cup (matches ARK torch screenshot!)
    for i in range(4):
        ang = (i / 4.0) * math.tau + math.pi / 4.0
        ca, sa = math.cos(ang), math.sin(ang)
        add_cylinder_between(
            bm_wood,
            (ca * 0.035, sa * 0.035, 0.22),
            (ca * 0.068, sa * 0.068, 0.39 + (0.025 if i % 2 == 0 else 0.0)),
            0.012,
            0.008,
            segments=5,
        )

    # 2. Diagonal leather/cloth strips wrapping grip and upper torch cup
    for k in range(4):
        gz = -0.06 + k * 0.035
        add_cylinder_between(bm_wrap, (0.0, 0.0, gz), (0.0, 0.0, gz + 0.026), 0.028, 0.028, segments=8)
    for k in range(3):
        wz = 0.23 + k * 0.042
        r_band = 0.042 + k * 0.013
        add_cylinder_between(bm_wrap, (0.0, 0.0, wz), (0.0, 0.0, wz + 0.028), r_band, r_band + 0.006, segments=8)

    # 3. Glowing charred ember core nestled inside cup
    add_blob(bm_ember, (0.0, 0.0, 0.355), (0.056, 0.056, 0.042), subdivisions=1)

    # 4. Separately named layered flame cones for runtime flicker in Shard 5B
    for i in range(4):
        ang = (i / 4.0) * math.tau + 0.4
        tip_h = 0.56 if i % 2 == 0 else 0.50
        add_cylinder_between(
            bm_outer,
            (math.cos(ang) * 0.026, math.sin(ang) * 0.026, 0.36),
            (math.cos(ang) * 0.042, math.sin(ang) * 0.042, tip_h),
            0.040,
            0.007,
            segments=5,
        )
    add_cylinder_between(bm_inner, (0.0, 0.0, 0.365), (0.005, -0.005, 0.61), 0.044, 0.006, segments=6)

    new_mesh_object(bpy, "TorchShaft", bm_wood, mat_wood)
    new_mesh_object(bpy, "TorchLeatherWrap", bm_wrap, mat_wrap)
    new_mesh_object(bpy, "TorchEmbers", bm_ember, mat_ember)
    new_mesh_object(bpy, "TorchFlameOuter", bm_outer, mat_flame_outer)
    new_mesh_object(bpy, "TorchFlameInner", bm_inner, mat_flame_inner)


# ---------------------------------------------------------------------------
# 8. BOLA ITEM (pivot: preserve, targetHeight: 0.42, maxTri: 950, maxMat: 4)
# ---------------------------------------------------------------------------
def build_bola_item(bpy: Any) -> None:
    """Twin leather-wrapped weighted river stones linked by braided fiber cord with grip knot."""
    mat_cord = make_material(bpy, "BolaBraidedCord", "#C8A670", roughness=0.80)
    mat_pouch = make_material(bpy, "BolaLeatherPouch", "#7E4F2F", roughness=0.76)
    mat_stone = make_material(bpy, "BolaRiverStone", "#7D868E", roughness=0.62)
    mat_knot = make_material(bpy, "BolaHideTie", "#593822", roughness=0.80)

    bm_cord = bmesh.new()
    bm_pouch = bmesh.new()
    bm_stone = bmesh.new()
    bm_knot = bmesh.new()

    # 1. Central hand-grip braided cord ring & center knot near (0, 0, +0.02)
    add_blob(bm_knot, (0.0, 0.0, 0.02), (0.028, 0.028, 0.026), subdivisions=1)
    # Top thumb/grip loop (z = +0.02 .. +0.12)
    loop_pts = [
        (0.0, 0.0, 0.02),
        (-0.036, 0.0, 0.065),
        (-0.026, 0.0, 0.115),
        (0.026, 0.0, 0.115),
        (0.036, 0.0, 0.065),
        (0.0, 0.0, 0.02),
    ]
    for i in range(len(loop_pts) - 1):
        add_cylinder_between(bm_cord, loop_pts[i], loop_pts[i + 1], 0.011, 0.011, segments=6)

    # 2. Twin braided cords swinging downward & slightly forward/outward to weighted stones
    stone_specs = [
        ((-0.115, -0.045, -0.225), (-0.062, -0.022, -0.105)),
        ((0.115, 0.035, -0.205), (0.062, 0.018, -0.095)),
    ]
    for stone_pos, mid_pos in stone_specs:
        # Two-segment curved cord from center knot to weighted pouch
        add_cylinder_between(bm_cord, (0.0, 0.0, 0.015), mid_pos, 0.010, 0.0095, segments=6)
        add_cylinder_between(bm_cord, mid_pos, (stone_pos[0], stone_pos[1], stone_pos[2] + 0.055), 0.0095, 0.011, segments=6)
        # Neck tie knot above the stone pouch
        add_cylinder_between(
            bm_knot,
            (stone_pos[0], stone_pos[1], stone_pos[2] + 0.042),
            (stone_pos[0], stone_pos[1], stone_pos[2] + 0.066),
            0.024,
            0.020,
            segments=7,
        )
        # Smooth faceted river stone inside contoured leather sling cradle
        add_blob(bm_stone, stone_pos, (0.062, 0.060, 0.064), subdivisions=1)
        # Contoured octagonal leather sling bands hugging the rounded river stone tightly
        add_cylinder_between(
            bm_pouch,
            (stone_pos[0], stone_pos[1], stone_pos[2] - 0.016),
            (stone_pos[0], stone_pos[1], stone_pos[2] + 0.016),
            0.064,
            0.064,
            segments=8,
        )
        add_cylinder_between(
            bm_pouch,
            (stone_pos[0] - 0.015, stone_pos[1], stone_pos[2]),
            (stone_pos[0] + 0.015, stone_pos[1], stone_pos[2]),
            0.066,
            0.066,
            segments=8,
        )
        add_cylinder_between(
            bm_pouch,
            (stone_pos[0], stone_pos[1] - 0.015, stone_pos[2]),
            (stone_pos[0], stone_pos[1] + 0.015, stone_pos[2]),
            0.066,
            0.066,
            segments=8,
        )

    # Linking cross-cord swooping gently between the twin stone pouches
    add_cylinder_between(bm_cord, (-0.095, -0.036, -0.175), (0.0, -0.006, -0.225), 0.008, 0.008, segments=6)
    add_cylinder_between(bm_cord, (0.0, -0.006, -0.225), (0.095, 0.028, -0.160), 0.008, 0.008, segments=6)

    new_mesh_object(bpy, "BolaCords", bm_cord, mat_cord)
    new_mesh_object(bpy, "BolaLeatherPouches", bm_pouch, mat_pouch)
    new_mesh_object(bpy, "BolaRiverStones", bm_stone, mat_stone)
    new_mesh_object(bpy, "BolaKnots", bm_knot, mat_knot)


# ---------------------------------------------------------------------------
# 9. METAL PICK (pivot: preserve, targetHeight: 0.58, maxTri: 800, maxMat: 4)
# ---------------------------------------------------------------------------
def build_metal_pick(bpy: Any) -> None:
    """Forged ARK Metal Pick centered at grip near (0,0,0), brushed steel point facing -Y."""
    mat_wood = make_material(bpy, "MetalPickShaft", "#6D482A", roughness=0.70)
    mat_leather = make_material(bpy, "MetalPickLeather", "#4A311E", roughness=0.74)
    mat_steel = make_material(bpy, "MetalPickSteelBody", "#9AAAB8", roughness=0.34, metallic=0.62)
    mat_edge = make_material(bpy, "MetalPickSteelEdge", "#CEDAE4", roughness=0.26, metallic=0.68)

    bm_wood = bmesh.new()
    bm_leather = bmesh.new()
    bm_steel = bmesh.new()
    bm_edge = bmesh.new()

    # Ergonomic turned hardwood handle (matching stone-pick grip origin at z=0)
    handle_pts = [
        ((0.0, 0.012, -0.145), 0.027),
        ((0.0, 0.004, -0.02), 0.022),
        ((0.0, 0.000, 0.14), 0.023),
        ((0.0, -0.006, 0.28), 0.025),
        ((0.0, -0.004, 0.42), 0.028),
    ]
    for i in range(len(handle_pts) - 1):
        p0, r0 = handle_pts[i]
        p1, r1 = handle_pts[i + 1]
        add_cylinder_between(bm_wood, p0, p1, r0, r1, segments=8)

    # Stitched dark leather grip wraps + steel pommel cap
    for k in range(5):
        gz = -0.072 + k * 0.032
        add_cylinder_between(bm_leather, (0.0, 0.003, gz), (0.0, 0.001, gz + 0.025), 0.0255, 0.0255, segments=8)
    add_cylinder_between(bm_steel, (0.0, 0.012, -0.155), (0.0, 0.012, -0.132), 0.028, 0.028, segments=8)

    # Heavy forged iron-steel collar & eye socket gripping the handle top
    add_box(bm_steel, (0.068, 0.095, 0.092), (0.0, -0.004, 0.365))
    add_cylinder_between(bm_steel, (0.0, -0.004, 0.285), (0.0, -0.004, 0.325), 0.032, 0.036, segments=8)

    # Curved double-ended forged steel pickaxe head: keen pointed pick (-Y) + flat chisel adze (+Y)
    tmp_head = bmesh.new()
    sections = [
        (0.16, 0.335, 0.028, 0.010),    # rear flat chisel adze edge
        (0.09, 0.358, 0.030, 0.026),    # rear neck
        (0.02, 0.368, 0.034, 0.042),    # socket shoulder
        (-0.04, 0.368, 0.034, 0.042),   # front shoulder
        (-0.14, 0.354, 0.024, 0.032),   # mid pick curve
        (-0.24, 0.326, 0.014, 0.020),   # tapering pick spike
        (-0.32, 0.292, 0.004, 0.006),   # needle steel tip
    ]
    diamond = [(0.0, 1.0), (1.0, 0.0), (0.0, -1.0), (-1.0, 0.0)]
    rings: list[list[Any]] = []
    for y, cz, rx, rz in sections:
        rings.append([tmp_head.verts.new((px * rx, y, cz + pz * rz)) for px, pz in diamond])
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for k in range(4):
            kn = (k + 1) % 4
            tmp_head.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
    tmp_head.faces.new(list(reversed(rings[0])))
    tmp_head.faces.new(rings[-1])
    merge_tmp(bm_steel, tmp_head)

    # Honed mirror-bright steel pick spine & adze cutting bevel
    add_box(bm_edge, (0.022, 0.16, 0.022), (0.0, -0.20, 0.338), (0.28, 0.0, 0.0))
    add_box(bm_edge, (0.056, 0.045, 0.018), (0.0, 0.145, 0.340), (-0.28, 0.0, 0.0))

    new_mesh_object(bpy, "MetalPickHandle", bm_wood, mat_wood)
    new_mesh_object(bpy, "MetalPickLeather", bm_leather, mat_leather)
    new_mesh_object(bpy, "MetalPickSteelHead", bm_steel, mat_steel)
    new_mesh_object(bpy, "MetalPickEdge", bm_edge, mat_edge)


# ---------------------------------------------------------------------------
# 10. METAL HATCHET (pivot: preserve, targetHeight: 0.56, maxTri: 800, maxMat: 4)
# ---------------------------------------------------------------------------
def build_metal_hatchet(bpy: Any) -> None:
    """Forged ARK Metal Hatchet centered at grip near (0,0,0), bearded steel axe bit facing -Y."""
    mat_wood = make_material(bpy, "MetalHatchetShaft", "#6D482A", roughness=0.70)
    mat_leather = make_material(bpy, "MetalHatchetLeather", "#4A311E", roughness=0.74)
    mat_steel = make_material(bpy, "MetalHatchetSteel", "#9AAAB8", roughness=0.34, metallic=0.62)
    mat_edge = make_material(bpy, "MetalHatchetBit", "#D4E0EA", roughness=0.24, metallic=0.68)

    bm_wood = bmesh.new()
    bm_leather = bmesh.new()
    bm_steel = bmesh.new()
    bm_edge = bmesh.new()

    # Ergonomic S-curved hardwood axe haft (matching stone-hatchet grip origin at z=0)
    haft_pts = [
        ((0.0, 0.020, -0.14), 0.028),
        ((0.0, 0.005, -0.02), 0.022),
        ((0.0, 0.000, 0.12), 0.024),
        ((0.0, -0.006, 0.26), 0.026),
        ((0.0, -0.004, 0.41), 0.028),
    ]
    for i in range(len(haft_pts) - 1):
        p0, r0 = haft_pts[i]
        p1, r1 = haft_pts[i + 1]
        add_cylinder_between(bm_wood, p0, p1, r0, r1, segments=8)

    # Dark leather grip wraps + steel pommel ferrule
    for k in range(5):
        gz = -0.070 + k * 0.031
        add_cylinder_between(bm_leather, (0.0, 0.004, gz), (0.0, 0.002, gz + 0.024), 0.026, 0.026, segments=8)
    add_cylinder_between(bm_steel, (0.0, 0.020, -0.152), (0.0, 0.020, -0.130), 0.029, 0.029, segments=8)

    # Heavy forged steel axe socket + rear hammer poll (+Y) + flared bearded axe blade (-Y)
    add_box(bm_steel, (0.068, 0.090, 0.105), (0.0, -0.004, 0.345))
    add_box(bm_steel, (0.056, 0.048, 0.076), (0.0, 0.062, 0.348))  # rear hammer poll

    tmp_blade = bmesh.new()
    sections = [
        (0.03, 0.348, 0.026, 0.046),
        (-0.04, 0.345, 0.024, 0.062),
        (-0.11, 0.338, 0.016, 0.088),
        (-0.175, 0.332, 0.009, 0.112),
        (-0.205, 0.330, 0.003, 0.118),
    ]
    hex_prof = [
        (0.0, 1.0),
        (0.85, 0.65),
        (1.0, 0.0),
        (0.85, -0.65),
        (0.0, -1.0),
        (-0.85, -0.65),
        (-1.0, 0.0),
        (-0.85, 0.65),
    ]
    rings: list[list[Any]] = []
    for y, cz, rx, rz in sections:
        rings.append([tmp_blade.verts.new((px * rx, y, cz + pz * rz)) for px, pz in hex_prof])
    n = len(hex_prof)
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for k in range(n):
            kn = (k + 1) % n
            tmp_blade.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
    tmp_blade.faces.new(list(reversed(rings[0])))
    tmp_blade.faces.new(rings[-1])
    bmesh.ops.triangulate(tmp_blade, faces=[f for f in tmp_blade.faces if len(f.verts) > 4])
    merge_tmp(bm_steel, tmp_blade)

    # Honed razor steel cutting edge bevel along the bearded bit
    add_box(bm_edge, (0.012, 0.046, 0.215), (0.0, -0.184, 0.330))

    new_mesh_object(bpy, "MetalHatchetHandle", bm_wood, mat_wood)
    new_mesh_object(bpy, "MetalHatchetLeather", bm_leather, mat_leather)
    new_mesh_object(bpy, "MetalHatchetSteelHead", bm_steel, mat_steel)
    new_mesh_object(bpy, "MetalHatchetBit", bm_edge, mat_edge)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "stone-pick")
    if variant == "stone-pick":
        build_stone_pick(bpy)
    elif variant == "stone-hatchet":
        build_stone_hatchet(bpy)
    elif variant == "metal-pick":
        build_metal_pick(bpy)
    elif variant == "metal-hatchet":
        build_metal_hatchet(bpy)
    elif variant == "wooden-spear":
        build_wooden_spear(bpy)
    elif variant == "wooden-club":
        build_wooden_club(bpy)
    elif variant == "slingshot":
        build_slingshot(bpy)
    elif variant == "tranq-bow":
        build_tranq_bow(bpy)
    elif variant == "torch-item":
        build_torch_item(bpy)
    elif variant == "bola-item":
        build_bola_item(bpy)
    else:
        raise ValueError(f"Unknown tools variant: {variant!r}")
