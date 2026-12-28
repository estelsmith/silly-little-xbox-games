"""Procedural UV-PBR Blender generators for Primal Survival crafting stations & storage chest.

Variants (via params["variant"]):
  - "storage-box"    : Beveled heavy cedar plank chest with riveted forged-iron bands, hinges,
                       brass padlock clasp & stitched leather side straps
  - "mortar-pestle"  : Smooth organically carved thick speckled granite stone bowl, weathered
                       hardwood-and-stone pestle & crushed dark-green/purple herb paste
  - "refining-forge" : Artisanal terracotta clay-and-riverstone conical chimney smelter with
                       riveted forged-iron reinforcing hoops, leather bellows & molten coal hearth
  - "smithy"         : Heavy notched-timber craftsman workbench with sculpted hammered dark-steel
                       horn anvil, glowing ingot, rear tool rack & draped stitched leather apron
"""

from __future__ import annotations

import math
import os
import sys
from typing import Any

import bmesh
from mathutils import Euler, Matrix, Vector

_MODELS_DIR = os.path.dirname(os.path.abspath(__file__))
if _MODELS_DIR not in sys.path:
    sys.path.insert(0, _MODELS_DIR)

from _pbr_primal import (  # noqa: E402
    add_surface_displacement,
    auto_uv_box_project,
    auto_uv_cylindrical_project,
    make_bark_pbr,
    make_emissive_crystal_pbr,
    make_leather_pbr,
    make_metal_pbr,
    make_rock_pbr,
    smooth_mesh_organic,
)

# ---------------------------------------------------------------------------
# Geometry & UV-PBR Mesh Helpers
# ---------------------------------------------------------------------------


def merge_tmp(bm: bmesh.types.BMesh, tmp: bmesh.types.BMesh) -> None:
    if len(tmp.verts) == 0:
        tmp.free()
        return
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    tmp.verts.index_update()
    vert_map = {v.index: bm.verts.new(v.co) for v in tmp.verts}
    for f in tmp.faces:
        try:
            bm.faces.new([vert_map[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


def finalize_pbr_object(
    bpy: Any,
    name: str,
    bm: bmesh.types.BMesh,
    mat: Any,
    *,
    uv_mode: str = "box",
    uv_scale: float = 1.6,
    uv_axis: str = "Z",
    uv_scale_u: float = 2.0,
    uv_scale_v: float = 1.5,
    subdiv: int = 0,
    bevel_width: float = 0.0,
    crease_angle_deg: float = 44.0,
    disp_amp: float = 0.0,
    disp_freq: float = 4.0,
    disp_seed: int = 1,
    clamp_bottom_z: float | None = None,
) -> Any:
    """Convert BMesh to Blender object with organic smoothing, optional displacement & UVs."""
    if len(bm.verts) > 0:
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)

    smooth_mesh_organic(
        obj,
        subdiv=subdiv,
        bevel_width=bevel_width,
        crease_angle_deg=crease_angle_deg,
    )

    if abs(disp_amp) > 1e-6:
        add_surface_displacement(obj, amplitude=disp_amp, freq=disp_freq, seed=disp_seed)
        if clamp_bottom_z is not None:
            for v in obj.data.vertices:
                if v.co.z < clamp_bottom_z:
                    v.co.z = clamp_bottom_z
            obj.data.update()
        # Re-apply smooth shading after vertex displacement so normals match displaced silhouette
        smooth_mesh_organic(obj, subdiv=0, bevel_width=0.0, crease_angle_deg=crease_angle_deg)

    if uv_mode == "cylindrical":
        auto_uv_cylindrical_project(obj, axis=uv_axis, scale_u=uv_scale_u, scale_v=uv_scale_v)
    else:
        auto_uv_box_project(obj, scale=uv_scale)

    return obj


def add_box(
    bm: bmesh.types.BMesh,
    size: tuple[float, float, float],
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    *,
    bevel: float = 0.0,
    bevel_segments: int = 1,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)), verts=tmp.verts
    )
    if bevel > 1e-5:
        max_bev = min(size[0], size[1], size[2]) * 0.34
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=min(bevel, max_bev),
            segments=max(1, int(bevel_segments)),
            affect="EDGES",
            clamp_overlap=True,
        )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_blob(
    bm: bmesh.types.BMesh,
    loc: tuple[float, float, float],
    scale: tuple[float, float, float],
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    subdivisions: int = 2,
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
    segments: int = 12,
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


def add_rivet(
    bm: bmesh.types.BMesh,
    loc: tuple[float, float, float],
    radius: float = 0.015,
    normal: tuple[float, float, float] = (0.0, -1.0, 0.0),
) -> None:
    """Compact low-poly forged iron dome rivet (18 tris) oriented along outward surface normal."""
    n = Vector(normal)
    if n.length < 1e-5:
        n = Vector((0.0, 0.0, 1.0))
    else:
        n.normalize()
    quat = Vector((0.0, 0.0, 1.0)).rotation_difference(n)
    tmp = bmesh.new()
    segs = 6
    base_ring = []
    cap_ring = []
    for i in range(segs):
        ang = (i / segs) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        base_ring.append(tmp.verts.new((ca * radius, sa * radius, -radius * 0.12)))
        cap_ring.append(tmp.verts.new((ca * radius * 0.62, sa * radius * 0.62, radius * 0.42)))
    apex = tmp.verts.new((0.0, 0.0, radius * 0.62))
    for i in range(segs):
        j = (i + 1) % segs
        tmp.faces.new((base_ring[i], base_ring[j], cap_ring[j], cap_ring[i]))
        tmp.faces.new((cap_ring[i], cap_ring[j], apex))
    xform = Matrix.Translation(Vector(loc)) @ quat.to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_lathe_profile(
    bm: bmesh.types.BMesh,
    profile_rz: list[tuple[float, float]],
    *,
    segments: int = 20,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    close_bottom: bool = True,
    close_top: bool = True,
) -> None:
    """Revolve an ordered (radius, z) profile around local +Z to build smooth bowls, kilns & tools."""
    if len(profile_rz) < 2:
        return
    tmp = bmesh.new()
    rings: list[list[Any]] = []
    for r, z in profile_rz:
        rr = max(1e-4, float(r))
        ring = []
        for i in range(segments):
            ang = (i / segments) * math.tau
            ring.append(tmp.verts.new((math.cos(ang) * rr, math.sin(ang) * rr, float(z))))
        rings.append(ring)

    for k in range(len(rings) - 1):
        r0 = rings[k]
        r1 = rings[k + 1]
        for i in range(segments):
            j = (i + 1) % segments
            tmp.faces.new((r0[i], r0[j], r1[j], r1[i]))

    if close_bottom:
        tmp.faces.new(list(reversed(rings[0])))
    if close_top:
        tmp.faces.new(rings[-1])

    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_hollow_ring(
    bm: bmesh.types.BMesh,
    z0: float,
    z1: float,
    r_in0: float,
    r_out0: float,
    r_in1: float,
    r_out1: float,
    segments: int = 16,
) -> None:
    """Closed hollow thick-walled cylinder/hoop segment."""
    tmp = bmesh.new()
    rings: list[tuple[Any, Any, Any, Any]] = []
    for i in range(segments):
        ang = (i / segments) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        v_ib = tmp.verts.new((ca * r_in0, sa * r_in0, z0))
        v_ob = tmp.verts.new((ca * r_out0, sa * r_out0, z0))
        v_ot = tmp.verts.new((ca * r_out1, sa * r_out1, z1))
        v_it = tmp.verts.new((ca * r_in1, sa * r_in1, z1))
        rings.append((v_ib, v_ob, v_ot, v_it))
    for i in range(segments):
        j = (i + 1) % segments
        a_ib, a_ob, a_ot, a_it = rings[i]
        b_ib, b_ob, b_ot, b_it = rings[j]
        tmp.faces.new((a_ib, b_ib, b_ob, a_ob))
        tmp.faces.new((a_ot, b_ot, b_it, a_it))
        tmp.faces.new((a_ob, b_ob, b_ot, a_ot))
        tmp.faces.new((b_ib, a_ib, a_it, b_it))
    merge_tmp(bm, tmp)


def add_loft_sections(
    bm: bmesh.types.BMesh,
    sections: list[list[tuple[float, float, float]]],
    *,
    cap_start: bool = True,
    cap_end: bool = True,
) -> None:
    """Loft a clean closed quad mesh across ordered equal-length vertex rings."""
    if len(sections) < 2:
        return
    n = len(sections[0])
    tmp = bmesh.new()
    rings = [[tmp.verts.new(pt) for pt in sec] for sec in sections]
    for k in range(len(rings) - 1):
        r0, r1 = rings[k], rings[k + 1]
        for i in range(n):
            j = (i + 1) % n
            tmp.faces.new((r0[i], r0[j], r1[j], r1[i]))
    if cap_start:
        tmp.faces.new(list(reversed(rings[0])))
    if cap_end:
        tmp.faces.new(rings[-1])
    merge_tmp(bm, tmp)


def add_tube_path(
    bm: bmesh.types.BMesh,
    points: list[tuple[float, float, float]],
    radius: float,
    *,
    segments: int = 8,
    cap_ends: bool = True,
) -> None:
    """Sweep a circular tube along a 3D polyline (great for shackles, handles & loops)."""
    if len(points) < 2:
        return
    pts = [Vector(p) for p in points]
    sections: list[list[tuple[float, float, float]]] = []
    up_hint = Vector((0.0, 0.0, 1.0))

    for idx, p in enumerate(pts):
        if idx == 0:
            tangent = (pts[1] - pts[0]).normalized()
        elif idx == len(pts) - 1:
            tangent = (pts[-1] - pts[-2]).normalized()
        else:
            tangent = (pts[idx + 1] - pts[idx - 1]).normalized()
        if tangent.length < 1e-5:
            tangent = Vector((0.0, 0.0, 1.0))
        ref = up_hint if abs(tangent.dot(up_hint)) < 0.92 else Vector((1.0, 0.0, 0.0))
        side_a = tangent.cross(ref).normalized()
        side_b = tangent.cross(side_a).normalized()
        ring: list[tuple[float, float, float]] = []
        for i in range(segments):
            ang = (i / segments) * math.tau
            v = p + (side_a * math.cos(ang) + side_b * math.sin(ang)) * radius
            ring.append((v.x, v.y, v.z))
        sections.append(ring)

    add_loft_sections(bm, sections, cap_start=cap_ends, cap_end=cap_ends)


# ---------------------------------------------------------------------------
# 1. STORAGE BOX (pivot: bottom-center, targetHeight: 0.85, maxTri: 3400, maxMat: 5)
# ---------------------------------------------------------------------------
def build_storage_box(bpy: Any) -> None:
    """Beveled heavy cedar plank chest with riveted forged-iron bands, hinges, padlock & leather straps."""
    mat_plank = make_bark_pbr(
        bpy,
        "BoxCedarPlanks",
        "#9A6B40",
        "#57361A",
        style="cedar",
        roughness=0.78,
        bump=0.88,
        seed=601,
        size=512,
    )
    mat_frame = make_bark_pbr(
        bpy,
        "BoxCedarFrame",
        "#6B4526",
        "#3B2210",
        style="cedar",
        roughness=0.82,
        bump=0.90,
        seed=602,
        size=256,
    )
    mat_iron = make_metal_pbr(
        bpy,
        "BoxForgedIron",
        "#3A424C",
        "#84909D",
        metallic=0.78,
        roughness=0.38,
        style="forged",
        bump=0.74,
        seed=603,
        size=256,
    )
    mat_clasp = make_metal_pbr(
        bpy,
        "BoxBrassPadlock",
        "#CFA243",
        "#F5DA82",
        metallic=0.84,
        roughness=0.30,
        style="forged",
        bump=0.55,
        seed=604,
        size=256,
    )
    mat_leather = make_leather_pbr(
        bpy,
        "BoxLeatherStraps",
        "#6E4325",
        "#D2AE78",
        roughness=0.68,
        bump=0.68,
        seed=605,
        size=256,
    )

    bm_plank = bmesh.new()
    bm_frame = bmesh.new()
    bm_iron = bmesh.new()
    bm_clasp = bmesh.new()
    bm_leather = bmesh.new()

    # Dimensions: ~1.24m wide (X), ~0.78m deep (Y), 0.85m tall (Z), front facing -Y
    # 1. Chamfered timber sled skid feet flush at z=0
    for sx in (-0.46, 0.46):
        add_box(bm_frame, (0.16, 0.74, 0.085), (sx, 0.0, 0.0425), bevel=0.012)
        for sy in (-0.37, 0.37):
            add_box(bm_frame, (0.15, 0.05, 0.06), (sx, sy, 0.03))

    # 2. Recessed core & individually beveled horizontal cedar plank siding (z=0.085..0.63)
    add_box(bm_plank, (1.10, 0.64, 0.53), (0.0, 0.0, 0.355))
    for pz in (0.18, 0.355, 0.53):
        # Front & rear horizontal beveled planks
        add_box(bm_plank, (1.14, 0.045, 0.155), (0.0, -0.335, pz), bevel=0.010)
        add_box(bm_plank, (1.14, 0.045, 0.155), (0.0, 0.335, pz), bevel=0.010)
        # Left & right side horizontal beveled planks
        add_box(bm_plank, (0.045, 0.66, 0.155), (-0.565, 0.0, pz), bevel=0.010)
        add_box(bm_plank, (0.045, 0.66, 0.155), (0.565, 0.0, pz), bevel=0.010)

    # 4 notched timber corner posts + lower/upper perimeter trim rails
    for sx in (-0.56, 0.56):
        for sy in (-0.33, 0.33):
            add_box(bm_frame, (0.105, 0.105, 0.565), (sx, sy, 0.365), bevel=0.012)
    add_box(bm_frame, (1.22, 0.74, 0.068), (0.0, 0.0, 0.112), bevel=0.010)
    add_box(bm_frame, (1.22, 0.74, 0.065), (0.0, 0.0, 0.618), bevel=0.010)

    # 3. Gently arched/crowned beveled cedar plank lid (z=0.645..0.85)
    # Build a smooth 5-facet arched lid cross-section extruded along X
    lid_half_x = 0.60
    lid_profile_yz = [
        (-0.39, 0.65),
        (0.39, 0.65),
        (0.39, 0.72),
        (0.32, 0.795),
        (0.16, 0.838),
        (0.0, 0.85),
        (-0.16, 0.838),
        (-0.32, 0.795),
        (-0.39, 0.72),
    ]
    add_loft_sections(
        bm_plank,
        [
            [(-lid_half_x, y, z) for (y, z) in lid_profile_yz],
            [(lid_half_x, y, z) for (y, z) in lid_profile_yz],
        ],
    )
    # Beveled lid crown timber trim battens & end-cap arch ribs
    for sx in (-0.59, 0.59):
        rib_yz = [(y * 1.025, z + (0.008 if z > 0.66 else -0.004)) for (y, z) in lid_profile_yz]
        add_loft_sections(
            bm_frame,
            [
                [(sx - 0.038, y, z) for (y, z) in rib_yz],
                [(sx + 0.038, y, z) for (y, z) in rib_yz],
            ],
        )

    # 4. Riveted Dark Forged-Iron Corner Bands, Straps & Rear Barrel Hinges
    # Corner L-brackets at top and bottom of all 4 chest posts
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            for bz in (0.14, 0.58):
                add_box(bm_iron, (0.145, 0.032, 0.072), (sx * 0.555, sy * 0.378, bz))
                add_box(bm_iron, (0.032, 0.145, 0.072), (sx * 0.612, sy * 0.325, bz))
                add_rivet(bm_iron, (sx * 0.52, sy * 0.395, bz), 0.013, (0.0, sy, 0.0))
                add_rivet(bm_iron, (sx * 0.628, sy * 0.295, bz), 0.013, (sx, 0.0, 0.0))

    # Twin forged-iron chest bands wrapping body + arched lid + rear barrel hinges
    for sx in (-0.34, 0.34):
        # Front & back vertical iron bands
        for sy in (-1.0, 1.0):
            add_box(bm_iron, (0.072, 0.026, 0.535), (sx, sy * 0.372, 0.365))
            for rz in (0.18, 0.54):
                add_rivet(bm_iron, (sx, sy * 0.386, rz), 0.013, (0.0, sy, 0.0))
        # Arched over-the-lid iron strap following crown profile
        strap_yz = [
            (-0.402, 0.655),
            (-0.402, 0.728),
            (-0.328, 0.806),
            (-0.165, 0.850),
            (0.0, 0.862),
            (0.165, 0.850),
            (0.328, 0.806),
            (0.402, 0.728),
            (0.402, 0.655),
            (0.378, 0.655),
            (0.378, 0.718),
            (0.312, 0.788),
            (0.155, 0.830),
            (0.0, 0.842),
            (-0.155, 0.830),
            (-0.312, 0.788),
            (-0.378, 0.718),
            (-0.378, 0.655),
        ]
        add_loft_sections(
            bm_iron,
            [
                [(sx - 0.036, y, z) for (y, z) in strap_yz],
                [(sx + 0.036, y, z) for (y, z) in strap_yz],
            ],
        )
        # Crown rivets on top of lid straps
        for ry, rz in ((-0.24, 0.832), (0.0, 0.862), (0.24, 0.832)):
            add_rivet(bm_iron, (sx, ry, rz), 0.013, (0.0, ry * 0.4, 1.0))

        # Rear forged barrel hinge with knuckle & pin (+Y)
        add_cylinder_between(
            bm_iron, (sx - 0.065, 0.398, 0.648), (sx + 0.065, 0.398, 0.648), 0.028, 0.028, segments=8
        )
        add_cylinder_between(
            bm_iron, (sx - 0.082, 0.398, 0.648), (sx + 0.082, 0.398, 0.648), 0.016, 0.016, segments=6
        )

    # Side forged-iron carry handle mounts & hanging U-ring loops (±X)
    for sx in (-1.0, 1.0):
        add_box(bm_iron, (0.028, 0.24, 0.075), (sx * 0.605, 0.0, 0.455))
        add_rivet(bm_iron, (sx * 0.620, -0.09, 0.455), 0.012, (sx, 0.0, 0.0))
        add_rivet(bm_iron, (sx * 0.620, 0.09, 0.455), 0.012, (sx, 0.0, 0.0))
        handle_pts = [
            (sx * 0.618, -0.065, 0.450),
            (sx * 0.652, -0.078, 0.405),
            (sx * 0.660, -0.048, 0.365),
            (sx * 0.660, 0.048, 0.365),
            (sx * 0.652, 0.078, 0.405),
            (sx * 0.618, 0.065, 0.450),
        ]
        add_tube_path(bm_iron, handle_pts, radius=0.016, segments=6)

    # 5. Stitched Leather Side Straps & Lid Retaining Belts
    for sx in (-1.0, 1.0):
        # Twin vertical stitched leather side belts hugging the cedar flanks
        for sy in (-0.175, 0.175):
            add_box(bm_leather, (0.028, 0.068, 0.48), (sx * 0.598, sy, 0.36))
            # Small leather cinch keeper loop & buckle stud
            add_box(bm_leather, (0.042, 0.078, 0.038), (sx * 0.606, sy, 0.25))
            add_box(bm_iron, (0.036, 0.078, 0.046), (sx * 0.608, sy, 0.52))
        # Padded leather wrap sleeve over the side iron carry handle
        add_cylinder_between(
            bm_leather, (sx * 0.660, -0.042, 0.365), (sx * 0.660, 0.042, 0.365), 0.024, 0.024, segments=8
        )

    # 6. Front Forged Lock Plate, Hinged Hasp & Heavy Brass Padlock facing -Y
    add_box(bm_iron, (0.21, 0.028, 0.23), (0.0, -0.376, 0.565))
    for rx in (-0.075, 0.075):
        for rz in (0.48, 0.65):
            add_rivet(bm_iron, (rx, -0.391, rz), 0.011, (0.0, -1.0, 0.0))
    # Hinged brass hasp strap descending from lid front
    add_box(bm_clasp, (0.072, 0.032, 0.13), (0.0, -0.402, 0.648), bevel=0.007)
    add_cylinder_between(bm_clasp, (-0.045, -0.404, 0.708), (0.045, -0.404, 0.708), 0.016, 0.016, segments=8)
    # Heavy rounded brass padlock body + curved shackle loop + keyhole recess
    add_box(bm_clasp, (0.095, 0.046, 0.105), (0.0, -0.415, 0.515), bevel=0.014, bevel_segments=1)
    shackle_pts = [
        (-0.026, -0.415, 0.560),
        (-0.028, -0.415, 0.602),
        (-0.012, -0.415, 0.620),
        (0.012, -0.415, 0.620),
        (0.028, -0.415, 0.602),
        (0.026, -0.415, 0.560),
    ]
    add_tube_path(bm_iron, shackle_pts, radius=0.010, segments=6)
    add_box(bm_iron, (0.016, 0.012, 0.036), (0.0, -0.436, 0.510))

    finalize_pbr_object(bpy, "StorageBoxPlanks", bm_plank, mat_plank, uv_scale=1.35, crease_angle_deg=42.0)
    finalize_pbr_object(bpy, "StorageBoxFrame", bm_frame, mat_frame, uv_scale=1.55, crease_angle_deg=42.0)
    finalize_pbr_object(bpy, "StorageBoxIron", bm_iron, mat_iron, uv_scale=2.2, crease_angle_deg=45.0)
    finalize_pbr_object(bpy, "StorageBoxClasp", bm_clasp, mat_clasp, uv_scale=3.0, crease_angle_deg=48.0)
    finalize_pbr_object(bpy, "StorageBoxLeather", bm_leather, mat_leather, uv_scale=2.6, crease_angle_deg=48.0)


# ---------------------------------------------------------------------------
# 2. MORTAR & PESTLE (pivot: bottom-center, targetHeight: 0.56, maxTri: 2600, maxMat: 4)
# ---------------------------------------------------------------------------
def build_mortar_pestle(bpy: Any) -> None:
    """Smooth organically carved thick speckled granite stone bowl, hardwood pestle & herb paste."""
    mat_granite = make_rock_pbr(
        bpy,
        "MortarGraniteBowl",
        "#687078",
        "#B6BCC2",
        roughness=0.78,
        bump=0.86,
        seed=611,
        size=512,
    )
    mat_rim = make_rock_pbr(
        bpy,
        "MortarHonedGranite",
        "#858D94",
        "#C8CDD2",
        roughness=0.66,
        bump=0.70,
        seed=612,
        size=256,
    )
    mat_pestle = make_bark_pbr(
        bpy,
        "MortarPestleCedar",
        "#8E5E36",
        "#4E2F18",
        style="cedar",
        roughness=0.72,
        bump=0.82,
        seed=613,
        size=256,
    )
    mat_herb = make_rock_pbr(
        bpy,
        "MortarHerbPaste",
        "#25562C",
        "#8636B2",
        moss_hex="#5A287A",
        roughness=0.40,
        bump=0.72,
        seed=614,
        size=256,
    )

    bm_bowl = bmesh.new()
    bm_trim = bmesh.new()
    bm_pestle = bmesh.new()
    bm_herb = bmesh.new()

    # 1. Single continuous organically curved thick-walled granite mortar bowl (lathed 22 segs)
    # Profile traces outer foot -> pinched waist -> bulbous belly -> rolled rim -> concave basin
    bowl_profile = [
        (0.215, 0.000),
        (0.228, 0.018),
        (0.222, 0.052),
        (0.198, 0.088),
        (0.225, 0.132),
        (0.275, 0.190),
        (0.312, 0.258),
        (0.326, 0.320),
        (0.318, 0.362),
        (0.292, 0.382),
        (0.258, 0.380),
        (0.236, 0.355),
        (0.224, 0.298),
        (0.196, 0.228),
        (0.142, 0.172),
        (0.068, 0.146),
        (0.010, 0.140),
    ]
    add_lathe_profile(bm_bowl, bowl_profile, segments=22, close_bottom=True, close_top=True)

    # 2. Carved granite exterior rim band, 4 ergonomic chiseled side lug grips & front spout lip
    for i in range(4):
        ang = (i / 4.0) * math.tau + math.pi / 4.0
        ca, sa = math.cos(ang), math.sin(ang)
        add_blob(
            bm_trim,
            (ca * 0.315, sa * 0.315, 0.282),
            (0.052, 0.068, 0.046),
            rot=(0.0, 0.14, ang),
            subdivisions=2,
        )
    # Subtle carved pouring spout lip blended smoothly into -Y front rim
    add_blob(
        bm_trim,
        (0.0, -0.305, 0.354),
        (0.068, 0.048, 0.032),
        rot=(-0.18, 0.0, 0.0),
        subdivisions=2,
    )

    # 3. Crushed dark-green & Sedative herb paste nestled inside the bowl cavity
    paste_profile = [
        (0.020, 0.142),
        (0.155, 0.152),
        (0.205, 0.196),
        (0.214, 0.234),
        (0.172, 0.250),
        (0.092, 0.244),
        (0.015, 0.238),
    ]
    add_lathe_profile(bm_herb, paste_profile, segments=16, close_bottom=True, close_top=True)
    # Organic mashed herb & crushed berry mounds around the pestle grinding pocket
    mash_mounds = [
        ((-0.095, 0.065, 0.248), (0.064, 0.055, 0.034)),
        ((0.088, -0.060, 0.245), (0.058, 0.052, 0.032)),
        ((0.025, 0.105, 0.242), (0.056, 0.048, 0.030)),
        ((-0.038, -0.108, 0.240), (0.052, 0.046, 0.028)),
        ((0.105, 0.042, 0.238), (0.046, 0.044, 0.026)),
    ]
    for loc, sc in mash_mounds:
        add_blob(bm_herb, loc, sc, subdivisions=2)

    # 4. Sculpted Ergonomic Pestle resting naturally in the paste & leaning over the bowl rim
    # Build in local Z-axis lathe, then tilt cleanly into resting pose
    p_base = Vector((-0.068, -0.042, 0.200))
    p_top = Vector((0.205, 0.118, 0.562))
    p_axis = p_top - p_base
    p_len = p_axis.length
    p_quat = Vector((0.0, 0.0, 1.0)).rotation_difference(p_axis.normalized())
    p_euler = p_quat.to_euler("XYZ")

    # Lower honed granite grinding head (0% .. 36% of pestle length)
    stone_head_profile = [
        (0.012, 0.000),
        (0.048, 0.014),
        (0.068, 0.042),
        (0.066, 0.082),
        (0.054, 0.125),
        (0.044, p_len * 0.36),
    ]
    add_lathe_profile(
        bm_trim,
        stone_head_profile,
        segments=14,
        loc=(p_base.x, p_base.y, p_base.z),
        rot=(p_euler.x, p_euler.y, p_euler.z),
    )

    # Upper turned weathered cedar hardwood grip shaft & rounded palm pommel (34% .. 100%)
    wood_shaft_profile = [
        (0.046, p_len * 0.34),
        (0.041, p_len * 0.44),
        (0.043, p_len * 0.60),
        (0.052, p_len * 0.78),
        (0.062, p_len * 0.90),
        (0.056, p_len * 0.96),
        (0.036, p_len * 0.992),
        (0.010, p_len * 1.00),
    ]
    add_lathe_profile(
        bm_pestle,
        wood_shaft_profile,
        segments=14,
        loc=(p_base.x, p_base.y, p_base.z),
        rot=(p_euler.x, p_euler.y, p_euler.z),
    )

    finalize_pbr_object(
        bpy,
        "MortarBowl",
        bm_bowl,
        mat_granite,
        uv_mode="cylindrical",
        uv_axis="Z",
        uv_scale_u=2.4,
        uv_scale_v=1.6,
        crease_angle_deg=58.0,
        disp_amp=0.0045,
        disp_freq=5.2,
        disp_seed=611,
        clamp_bottom_z=0.0,
    )
    finalize_pbr_object(
        bpy,
        "MortarRimAndTip",
        bm_trim,
        mat_rim,
        uv_mode="box",
        uv_scale=2.6,
        crease_angle_deg=55.0,
        disp_amp=0.0025,
        disp_freq=6.0,
        disp_seed=612,
    )
    finalize_pbr_object(
        bpy,
        "MortarPestle",
        bm_pestle,
        mat_pestle,
        uv_mode="box",
        uv_scale=2.8,
        crease_angle_deg=58.0,
    )
    finalize_pbr_object(
        bpy,
        "MortarHerbs",
        bm_herb,
        mat_herb,
        uv_mode="box",
        uv_scale=3.6,
        crease_angle_deg=65.0,
        disp_amp=0.007,
        disp_freq=8.5,
        disp_seed=614,
    )


# ---------------------------------------------------------------------------
# 3. REFINING FORGE (pivot: bottom-center, targetHeight: 2.15, maxTri: 4500, maxMat: 5)
# ---------------------------------------------------------------------------
def build_refining_forge(bpy: Any) -> None:
    """Rounded artisanal clay-and-riverstone conical chimney smelter with iron hoops & molten hearth."""
    mat_stone = make_rock_pbr(
        bpy,
        "ForgeRiverStone",
        "#6A737B",
        "#A4A096",
        moss_hex="#4D6244",
        roughness=0.84,
        bump=0.92,
        seed=621,
        size=256,
    )
    mat_clay = make_rock_pbr(
        bpy,
        "ForgeTerracottaClay",
        "#AC6C44",
        "#8E5230",
        roughness=0.86,
        bump=0.66,
        seed=622,
        size=512,
    )
    mat_iron = make_metal_pbr(
        bpy,
        "ForgeIronHoops",
        "#384049",
        "#818E9B",
        metallic=0.80,
        roughness=0.38,
        style="forged",
        bump=0.76,
        seed=623,
        size=256,
    )
    mat_bellows = make_leather_pbr(
        bpy,
        "ForgeBellowsLeather",
        "#6F472B",
        "#C8A470",
        roughness=0.72,
        bump=0.70,
        seed=624,
        size=256,
    )
    mat_ember = make_emissive_crystal_pbr(
        bpy,
        "ForgeMoltenHearth",
        "#FF6612",
        strength=2.6,
        roughness=0.22,
        seed=625,
        size=256,
    )

    bm_stone = bmesh.new()
    bm_clay = bmesh.new()
    bm_iron = bmesh.new()
    bm_bellows = bmesh.new()
    bm_ember = bmesh.new()

    # 1. Heavy mortared riverstone plinth base flush at z=0
    plinth_profile = [
        (0.91, 0.00),
        (0.90, 0.14),
        (0.85, 0.28),
        (0.79, 0.34),
    ]
    add_lathe_profile(bm_stone, plinth_profile, segments=18)

    # Ring of 12 sculpted rounded riverstones mortared around the kiln base
    for i in range(12):
        ang = (i / 12.0) * math.tau + 0.12
        # Keep front hearth sill slightly recessed for clean firebox framing
        ca, sa = math.cos(ang), math.sin(ang)
        rad = 0.80 + 0.025 * math.sin(i * 2.1)
        sx = 0.19 + 0.025 * math.cos(i * 1.7)
        sy = 0.16 + 0.02 * math.sin(i * 2.7)
        sz = 0.15 + 0.022 * math.cos(i * 1.9)
        add_blob(
            bm_stone,
            (ca * rad, sa * rad, sz * 0.82),
            (sx, sy, sz),
            rot=(0.08 * math.sin(i), 0.08 * math.cos(i), ang),
            subdivisions=2,
            flatten_bottom_z=0.0,
        )

    # 2. Smooth Artisanal Conical Terracotta Clay Smelter Dome & Tapered Chimney Flue
    clay_profile = [
        (0.79, 0.27),
        (0.77, 0.46),
        (0.72, 0.68),
        (0.64, 0.90),
        (0.55, 1.12),
        (0.46, 1.34),
        (0.38, 1.54),
        (0.33, 1.70),
    ]
    add_lathe_profile(bm_clay, clay_profile, segments=18)

    # Upper mortared riverstone chimney collar & recessed hollow flue (z = 1.66 .. 2.08)
    add_hollow_ring(bm_stone, 1.66, 2.08, 0.19, 0.34, 0.175, 0.305, segments=16)

    # 3. Three Riveted Dark Forged-Iron Reinforcing Hoops + Tension Lugs
    hoop_specs = [
        # (z0, z1, r_in, r_out, num_rivets)
        (0.87, 0.96, 0.60, 0.665, 10),
        (1.50, 1.58, 0.35, 0.415, 8),
        (2.03, 2.15, 0.17, 0.352, 8),
    ]
    for z0, z1, r_in, r_out, n_riv in hoop_specs:
        add_hollow_ring(bm_iron, z0, z1, r_in, r_out, r_in - 0.008, r_out - 0.004, segments=16)
        zc = (z0 + z1) * 0.5
        for k in range(n_riv):
            ang = (k / n_riv) * math.tau + 0.25
            ca, sa = math.cos(ang), math.sin(ang)
            add_rivet(bm_iron, (ca * (r_out + 0.006), sa * (r_out + 0.006), zc), 0.019, (ca, sa, 0.0))
        # Forged cinch tension buckle lug on -X flank
        add_box(bm_iron, (0.08, 0.11, (z1 - z0) * 1.15), (-r_out - 0.01, 0.0, zc), bevel=0.010)

    # 4. Arched Riverstone Front Firemouth facing -Y + Iron Grate + Molten Coal Hearth
    # Thick hearth ash sill & side jamb blocks
    add_box(bm_stone, (0.94, 0.42, 0.16), (0.0, -0.70, 0.26), bevel=0.025)
    add_box(bm_stone, (0.20, 0.38, 0.50), (-0.35, -0.68, 0.54), bevel=0.025)
    add_box(bm_stone, (0.20, 0.38, 0.50), (0.35, -0.68, 0.54), bevel=0.025)

    # True curved 7-stone masonry arch voussoirs over the firemouth
    arch_cx, arch_cy, arch_cz = 0.0, -0.69, 0.72
    arch_r = 0.35
    for k in range(7):
        t = k / 6.0
        ang = math.pi * (0.08 + 0.84 * t)  # 14 deg -> 166 deg
        vx = arch_cx + math.cos(ang) * arch_r
        vz = arch_cz + math.sin(ang) * arch_r
        add_box(
            bm_stone,
            (0.16, 0.36, 0.17),
            (vx, arch_cy, vz),
            (0.0, -(ang - math.pi * 0.5), 0.0),
            bevel=0.018,
        )

    # Iron firebox grate lintel & 4 sturdy vertical wrought-iron grate bars
    add_box(bm_iron, (0.58, 0.06, 0.055), (0.0, -0.82, 0.83), bevel=0.008)
    add_box(bm_iron, (0.58, 0.06, 0.050), (0.0, -0.82, 0.37), bevel=0.008)
    for gx in (-0.21, -0.07, 0.07, 0.21):
        add_cylinder_between(bm_iron, (gx, -0.82, 0.36), (gx, -0.82, 0.84), 0.020, 0.020, segments=8)

    # Glowing Molten Coal Hearth & Deep Chimney Core (MUST include "ForgeEmber" in mesh name!)
    add_blob(bm_ember, (0.0, -0.58, 0.50), (0.30, 0.26, 0.24), subdivisions=2)
    coal_lumps = [
        ((-0.14, -0.71, 0.43), (0.10, 0.09, 0.075)),
        ((0.12, -0.72, 0.44), (0.11, 0.09, 0.08)),
        ((0.00, -0.74, 0.46), (0.12, 0.10, 0.09)),
        ((-0.07, -0.68, 0.56), (0.11, 0.10, 0.085)),
        ((0.08, -0.67, 0.58), (0.10, 0.09, 0.08)),
    ]
    for loc, sc in coal_lumps:
        add_blob(bm_ember, loc, sc, subdivisions=1)
    # Recessed incandescent chimney heat core visible from HIGH TOP view
    add_cylinder_between(bm_ember, (0.0, 0.0, 1.84), (0.0, 0.0, 2.00), 0.17, 0.145, segments=12)

    # 5. Side Artisanal Leather-and-Iron Hand Bellows mounted at +X
    # Bottom & angled upper beveled bellows boards wrapped in leather trim
    add_box(bm_bellows, (0.52, 0.40, 0.075), (0.98, -0.04, 0.41), (0.0, -0.11, 0.0), bevel=0.014)
    add_box(bm_bellows, (0.52, 0.40, 0.075), (0.98, -0.04, 0.65), (0.0, 0.21, 0.0), bevel=0.014)
    # Pleated 3-tier accordion leather chamber tucked tightly between paddles
    for k, (pz, sx_p, sy_p) in enumerate(((0.475, 0.44, 0.35), (0.53, 0.39, 0.30), (0.585, 0.43, 0.34))):
        add_box(bm_bellows, (sx_p, sy_p, 0.078), (0.96, -0.04, pz), (0.0, 0.05 * k, 0.0), bevel=0.016)
    # Rear twin turned grip handles + forged iron mounting bracket & tapered tuyere blast pipe
    add_cylinder_between(bm_bellows, (1.18, -0.04, 0.69), (1.38, -0.04, 0.75), 0.042, 0.032, segments=8)
    add_cylinder_between(bm_bellows, (1.18, -0.04, 0.37), (1.36, -0.04, 0.33), 0.042, 0.032, segments=8)
    add_cylinder_between(bm_iron, (0.62, -0.04, 0.51), (0.78, -0.04, 0.51), 0.088, 0.056, segments=10)
    add_box(bm_iron, (0.06, 0.42, 0.04), (0.84, -0.04, 0.62), (0.0, 0.21, 0.0), bevel=0.006)
    add_box(bm_iron, (0.06, 0.42, 0.04), (0.84, -0.04, 0.44), (0.0, -0.11, 0.0), bevel=0.006)
    # Support timber/iron bellows stand prop resting cleanly at z=0
    add_cylinder_between(bm_iron, (1.02, -0.14, 0.0), (1.00, -0.10, 0.39), 0.032, 0.026, segments=8)
    add_cylinder_between(bm_iron, (1.02, 0.06, 0.0), (1.00, 0.02, 0.39), 0.032, 0.026, segments=8)

    finalize_pbr_object(
        bpy,
        "ForgeStonework",
        bm_stone,
        mat_stone,
        uv_mode="box",
        uv_scale=1.1,
        crease_angle_deg=55.0,
        disp_amp=0.014,
        disp_freq=3.8,
        disp_seed=621,
        clamp_bottom_z=0.0,
    )
    finalize_pbr_object(
        bpy,
        "ForgeClayKiln",
        bm_clay,
        mat_clay,
        uv_mode="cylindrical",
        uv_axis="Z",
        uv_scale_u=2.6,
        uv_scale_v=1.8,
        crease_angle_deg=60.0,
        disp_amp=0.018,
        disp_freq=3.2,
        disp_seed=622,
    )
    finalize_pbr_object(
        bpy,
        "ForgeIronBands",
        bm_iron,
        mat_iron,
        uv_mode="box",
        uv_scale=1.9,
        crease_angle_deg=44.0,
    )
    finalize_pbr_object(
        bpy,
        "ForgeBellows",
        bm_bellows,
        mat_bellows,
        uv_mode="box",
        uv_scale=2.2,
        crease_angle_deg=50.0,
    )
    finalize_pbr_object(
        bpy,
        "ForgeEmberCore",
        bm_ember,
        mat_ember,
        uv_mode="box",
        uv_scale=2.4,
        crease_angle_deg=65.0,
        disp_amp=0.010,
        disp_freq=6.5,
        disp_seed=625,
    )


# ---------------------------------------------------------------------------
# 4. SMITHY (pivot: bottom-center, targetHeight: 1.45, maxTri: 4800, maxMat: 5)
# ---------------------------------------------------------------------------
def build_smithy(bpy: Any) -> None:
    """Heavy notched-timber craftsman workbench with sculpted steel horn anvil, tool rack & leather apron."""
    mat_timber = make_bark_pbr(
        bpy,
        "SmithyCedarTimber",
        "#865A34",
        "#4B2E17",
        style="cedar",
        roughness=0.80,
        bump=0.88,
        seed=631,
        size=512,
    )
    mat_iron = make_metal_pbr(
        bpy,
        "SmithyForgedAnvil",
        "#3A424D",
        "#8D9AA8",
        metallic=0.82,
        roughness=0.36,
        style="forged",
        bump=0.76,
        seed=632,
        size=512,
    )
    mat_steel = make_metal_pbr(
        bpy,
        "SmithyPolishedSteel",
        "#9BA9B8",
        "#E0EAF4",
        metallic=0.88,
        roughness=0.22,
        style="forged",
        bump=0.45,
        seed=633,
        size=256,
    )
    mat_leather = make_leather_pbr(
        bpy,
        "SmithyLeatherApron",
        "#6E3F24",
        "#D0AA72",
        roughness=0.70,
        bump=0.68,
        seed=634,
        size=256,
    )
    mat_ingot = make_emissive_crystal_pbr(
        bpy,
        "SmithyHotIngot",
        "#FF560A",
        strength=2.2,
        roughness=0.26,
        seed=635,
        size=256,
    )

    bm_timber = bmesh.new()
    bm_iron = bmesh.new()
    bm_steel = bmesh.new()
    bm_leather = bmesh.new()
    bm_ingot = bmesh.new()

    # 1. Heavy Notched-Timber Craftsman Workbench (1.68m X, 0.92m Y, 0.86m bench height)
    bench_h = 0.84
    for sx in (-0.72, 0.72):
        for sy in (-0.36, 0.36):
            # Beveled heavy corner timber leg flush at z=0 with notched mortise tenon cap
            add_box(bm_timber, (0.145, 0.145, bench_h), (sx, sy, bench_h * 0.5), bevel=0.014)
            # Forged-iron foot shoe collar at base
            add_box(bm_iron, (0.162, 0.162, 0.06), (sx, sy, 0.03), bevel=0.008)
        # Side mortised lower crossbars & upper stretcher rails
        add_box(bm_timber, (0.105, 0.74, 0.105), (sx, 0.0, 0.25), bevel=0.012)
        add_box(bm_timber, (0.10, 0.74, 0.095), (sx, 0.0, bench_h - 0.09), bevel=0.010)
        # Angled diagonal timber knee braces under front & rear corners
        for sy in (-1.0, 1.0):
            add_box(
                bm_timber,
                (0.08, 0.08, 0.34),
                (sx * 0.82, sy * 0.36, bench_h - 0.19),
                (0.0, sx * 0.72, 0.0),
                bevel=0.008,
            )

    # Front & rear horizontal timber aprons
    for sy in (-0.36, 0.36):
        add_box(bm_timber, (1.48, 0.085, 0.10), (0.0, sy, bench_h - 0.08), bevel=0.010)

    # Slatted lower storage plank shelf (3 heavy beveled cedar planks)
    for py in (-0.23, 0.0, 0.23):
        add_box(bm_timber, (1.46, 0.21, 0.055), (0.0, py, 0.265), bevel=0.009)

    # Heavy 4-plank beveled craftsman tabletop (z = 0.82 .. 0.92)
    for py in (-0.335, -0.112, 0.112, 0.335):
        add_box(bm_timber, (1.70, 0.216, 0.098), (0.0, py, bench_h + 0.035), bevel=0.012)

    # Riveted dark forged-iron corner & end edge reinforcement bands on tabletop
    for sx in (-0.845, 0.845):
        add_box(bm_iron, (0.042, 0.935, 0.108), (sx, 0.0, bench_h + 0.035), bevel=0.006)
        for ry in (-0.34, 0.0, 0.34):
            add_rivet(bm_iron, (sx + (0.022 if sx > 0 else -0.022), ry, bench_h + 0.035), 0.013, (1.0 if sx > 0 else -1.0, 0.0, 0.0))

    # 2. Sculpted Hammered Dark-Steel London-Pattern Horn Anvil seated on right bench (+X)
    ax, ay, az = 0.40, -0.02, bench_h + 0.084
    # Heavy notched anvil timber bolster pad
    add_box(bm_timber, (0.56, 0.36, 0.042), (ax, ay, az + 0.018), bevel=0.008)
    az += 0.038

    # Lofted sculpted anvil silhouette: broad flared foot -> pinched hourglass waist -> overhanging body
    anvil_layers = [
        # (z_off, x_min, x_max, half_y)
        (0.000, -0.25, 0.26, 0.155),
        (0.038, -0.23, 0.24, 0.145),
        (0.068, -0.17, 0.18, 0.105),
        (0.115, -0.135, 0.145, 0.088),
        (0.175, -0.155, 0.165, 0.098),
        (0.215, -0.23, 0.31, 0.118),
        (0.270, -0.25, 0.33, 0.122),
    ]
    anvil_sections = []
    for z_off, xmin, xmax, hy in anvil_layers:
        z_cur = az + z_off
        # 8-vertex rounded octagon cross section centered at (ax, ay) for smooth cast-steel shoulders
        xl, xr = ax + xmin, ax + xmax
        cx_l, cx_r = xl + 0.028, xr - 0.028
        hy_i = hy * 0.78
        anvil_sections.append(
            [
                (cx_l, ay - hy, z_cur),
                (cx_r, ay - hy, z_cur),
                (xr, ay - hy_i, z_cur),
                (xr, ay + hy_i, z_cur),
                (cx_r, ay + hy, z_cur),
                (cx_l, ay + hy, z_cur),
                (xl, ay + hy_i, z_cur),
                (xl, ay - hy_i, z_cur),
            ]
        )
    add_loft_sections(bm_iron, anvil_sections)

    # Anvil foot tie-down bolt straps & lugs
    for sx_f in (-0.21, 0.22):
        add_box(bm_iron, (0.06, 0.34, 0.032), (ax + sx_f, ay, az + 0.018), bevel=0.006)

    # Burnished flat polished-steel working face plate + hardy hole collar on top of anvil
    add_box(bm_steel, (0.56, 0.232, 0.044), (ax + 0.04, ay, az + 0.286), bevel=0.008)
    # Recessed dark square hardy hole near rear heel
    add_box(bm_iron, (0.044, 0.044, 0.014), (ax + 0.23, ay, az + 0.306), bevel=0.002)

    # Smooth tapered conical forged-iron anvil bick / horn jutting left (-X) flush with top face
    horn_profile = [
        (0.092, 0.00),
        (0.082, 0.08),
        (0.062, 0.18),
        (0.038, 0.28),
        (0.016, 0.35),
        (0.008, 0.38),
    ]
    add_lathe_profile(
        bm_iron,
        horn_profile,
        segments=14,
        loc=(ax - 0.21, ay, az + 0.252),
        rot=(0.0, -math.pi * 0.5 + 0.06, 0.0),
    )

    # 3. Blacksmith Hammer (with Leather Grip Wrap), Tongs & Glowing Hot Metal Ingot on Left Bench
    top_z = bench_h + 0.084
    # Turned cedar hammer haft + stitched leather grip wrap + cross-peen forged hammer head
    add_cylinder_between(bm_timber, (-0.54, -0.20, top_z + 0.028), (-0.15, -0.09, top_z + 0.028), 0.022, 0.020, segments=10)
    add_cylinder_between(bm_leather, (-0.53, -0.197, top_z + 0.028), (-0.37, -0.152, top_z + 0.028), 0.026, 0.025, segments=10)
    add_box(bm_iron, (0.095, 0.165, 0.082), (-0.17, -0.095, top_z + 0.042), (0.0, 0.0, 0.28), bevel=0.014)
    add_box(bm_steel, (0.084, 0.028, 0.072), (-0.192, -0.174, top_z + 0.042), (0.0, 0.0, 0.28), bevel=0.006)

    # Glowing trapezoidal forged hot ingot resting on an iron quench/cooling plate
    add_box(bm_iron, (0.32, 0.18, 0.018), (-0.43, 0.10, top_z + 0.009), (0.0, 0.0, -0.14), bevel=0.004)
    # Tapered beveled hot ingot bar
    ingot_lo = [(-0.12, -0.052, 0.0), (0.12, -0.052, 0.0), (0.12, 0.052, 0.0), (-0.12, 0.052, 0.0)]
    ingot_hi = [(-0.095, -0.036, 0.058), (0.095, -0.036, 0.058), (0.095, 0.036, 0.058), (-0.095, 0.036, 0.058)]
    ingot_xform = Matrix.Translation(Vector((-0.43, 0.10, top_z + 0.016))) @ Euler((0.0, 0.0, -0.14), "XYZ").to_matrix().to_4x4()
    add_loft_sections(
        bm_ingot,
        [
            [tuple(ingot_xform @ Vector(p)) for p in ingot_lo],
            [tuple(ingot_xform @ Vector(p)) for p in ingot_hi],
        ],
    )

    # Stacked finished chamfered steel ingots on lower storage shelf
    shelf_z = 0.295
    for k, (ix, iy, iz, rz) in enumerate(
        (
            (-0.38, -0.06, shelf_z + 0.028, 0.05),
            (-0.10, -0.05, shelf_z + 0.028, -0.03),
            (0.18, -0.04, shelf_z + 0.028, 0.08),
            (-0.24, -0.05, shelf_z + 0.084, -0.04),
            (0.05, -0.04, shelf_z + 0.084, 0.06),
        )
    ):
        add_box(bm_steel, (0.24, 0.105, 0.056), (ix, iy, iz), (0.0, 0.0, rz), bevel=0.010)

    # 4. Draped Stitched Blacksmith Leather Apron over Front-Left Bench Edge (-X, -Y)
    # Curved draped apron bib & skirt hanging naturally down the front-left apron of the bench
    apron_sections = [
        # Top edge tucked over the tabletop lip (x from -0.76 to -0.34)
        [
            (-0.75, -0.34, top_z + 0.012),
            (-0.36, -0.34, top_z + 0.012),
            (-0.36, -0.34, top_z + 0.002),
            (-0.75, -0.34, top_z + 0.002),
        ],
        # Rounding gracefully over the front tabletop bevel
        [
            (-0.76, -0.472, top_z - 0.012),
            (-0.35, -0.472, top_z - 0.012),
            (-0.35, -0.456, top_z - 0.024),
            (-0.76, -0.456, top_z - 0.024),
        ],
        # Mid-drape chest/waist crease hanging gently forward
        [
            (-0.77, -0.492, bench_h - 0.18),
            (-0.34, -0.488, bench_h - 0.18),
            (-0.34, -0.468, bench_h - 0.18),
            (-0.77, -0.468, bench_h - 0.18),
        ],
        # Lower flared apron hem with gentle organic sway
        [
            (-0.79, -0.506, bench_h - 0.44),
            (-0.32, -0.496, bench_h - 0.44),
            (-0.32, -0.478, bench_h - 0.44),
            (-0.79, -0.486, bench_h - 0.44),
        ],
    ]
    add_loft_sections(bm_leather, apron_sections)
    # Front stitched tool pocket on the hanging leather apron + brass/iron corner rivets
    add_box(bm_leather, (0.24, 0.028, 0.14), (-0.555, -0.495, bench_h - 0.25), (0.06, 0.0, 0.0), bevel=0.007)
    add_rivet(bm_iron, (-0.66, -0.508, bench_h - 0.19), 0.010, (0.0, -1.0, 0.0))
    add_rivet(bm_iron, (-0.45, -0.508, bench_h - 0.19), 0.010, (0.0, -1.0, 0.0))
    # Leather apron neck loop resting on top of bench front-left edge
    strap_pts = [
        (-0.67, -0.34, top_z + 0.010),
        (-0.69, -0.22, top_z + 0.014),
        (-0.56, -0.15, top_z + 0.014),
        (-0.44, -0.22, top_z + 0.014),
        (-0.45, -0.34, top_z + 0.010),
    ]
    add_tube_path(bm_leather, strap_pts, radius=0.012, segments=6)

    # 5. Rear Notched-Timber Upright Tool Rack (+Y) with Forged Blades, Tongs & Leather Loops
    for sx in (-0.68, 0.68):
        add_box(bm_timber, (0.105, 0.105, 0.62), (sx, 0.41, bench_h + 0.34), bevel=0.012)
        # Forged iron rack mounting strap at base of upright
        add_box(bm_iron, (0.125, 0.125, 0.07), (sx, 0.41, bench_h + 0.12), bevel=0.006)
    # Twin horizontal notched timber tool rails
    add_box(bm_timber, (1.54, 0.085, 0.115), (0.0, 0.41, bench_h + 0.56), bevel=0.012)
    add_box(bm_timber, (1.48, 0.072, 0.082), (0.0, 0.41, bench_h + 0.31), bevel=0.010)

    # Leather tool-holder loops tacked across the upper rail facing -Y
    for lx in (-0.38, 0.0, 0.36):
        add_box(bm_leather, (0.12, 0.045, 0.052), (lx, 0.358, bench_h + 0.56), bevel=0.008)
        add_rivet(bm_iron, (lx - 0.045, 0.335, bench_h + 0.56), 0.009, (0.0, -1.0, 0.0))
        add_rivet(bm_iron, (lx + 0.045, 0.335, bench_h + 0.56), 0.009, (0.0, -1.0, 0.0))

    # Tool 1 (-X): Heavy forged steel cleaver/hatchet blade hanging on rack
    add_cylinder_between(bm_timber, (-0.38, 0.355, bench_h + 0.46), (-0.38, 0.355, bench_h + 0.63), 0.018, 0.020, segments=8)
    add_box(bm_steel, (0.145, 0.024, 0.24), (-0.38, 0.355, bench_h + 0.36), bevel=0.006)

    # Tool 2 (center): Leaf-shaped forged steel pike/spearhead hung vertically
    add_cylinder_between(bm_iron, (0.0, 0.355, bench_h + 0.50), (0.0, 0.355, bench_h + 0.62), 0.016, 0.020, segments=8)
    add_cylinder_between(bm_steel, (0.0, 0.355, bench_h + 0.50), (0.0, 0.355, bench_h + 0.24), 0.048, 0.006, segments=4)

    # Tool 3 (+X): Sculpted crossed forged-iron blacksmith tongs with pivot rivet & hooked jaws
    add_cylinder_between(bm_iron, (0.31, 0.355, bench_h + 0.24), (0.40, 0.355, bench_h + 0.59), 0.014, 0.012, segments=8)
    add_cylinder_between(bm_iron, (0.41, 0.355, bench_h + 0.24), (0.32, 0.355, bench_h + 0.59), 0.014, 0.012, segments=8)
    add_rivet(bm_iron, (0.36, 0.340, bench_h + 0.45), 0.018, (0.0, -1.0, 0.0))
    # Tongs curved grip jaws at top
    add_box(bm_iron, (0.032, 0.028, 0.085), (0.33, 0.355, bench_h + 0.58), (0.0, 0.28, 0.0), bevel=0.005)
    add_box(bm_iron, (0.032, 0.028, 0.085), (0.39, 0.355, bench_h + 0.58), (0.0, -0.28, 0.0), bevel=0.005)

    finalize_pbr_object(bpy, "SmithyTimber", bm_timber, mat_timber, uv_scale=1.15, crease_angle_deg=42.0)
    finalize_pbr_object(bpy, "SmithyAnvilIron", bm_iron, mat_iron, uv_scale=1.9, crease_angle_deg=48.0)
    finalize_pbr_object(bpy, "SmithySteel", bm_steel, mat_steel, uv_scale=2.4, crease_angle_deg=46.0)
    finalize_pbr_object(
        bpy,
        "SmithyLeatherApron",
        bm_leather,
        mat_leather,
        uv_scale=2.2,
        crease_angle_deg=55.0,
        disp_amp=0.005,
        disp_freq=4.5,
        disp_seed=634,
    )
    finalize_pbr_object(bpy, "SmithyHotIngot", bm_ingot, mat_ingot, uv_scale=3.2, crease_angle_deg=45.0)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "mortar-pestle")
    if variant == "storage-box":
        build_storage_box(bpy)
    elif variant == "mortar-pestle":
        build_mortar_pestle(bpy)
    elif variant == "refining-forge":
        build_refining_forge(bpy)
    elif variant == "smithy":
        build_smithy(bpy)
    else:
        raise ValueError(f"Unknown stations_metal variant: {variant!r}")
