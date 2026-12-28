"""Procedural Blender UV-PBR generators for iconic Primal Survival sci-fi landmarks.

Variants (via params["variant"]):
  - "alien-obelisk" : Weathered mossy basalt stepped Tribute Pedestal with 6 outward-leaning
                      plaza monoliths, Tribute console, and colossal floating chamfered dark
                      titanium spire with split upper cathedral wings and radiant faceted
                      emerald-cyan crystalline plasma core (ZERO static baked rings — the 3
                      animated energy rings are driven at runtime by worldBuilder.ts).
  - "supply-beacon" : Chamfered brushed Relic alloy diamond-prism supply crate on 4 articulated
                      splayed landing struts, recessed octagonal collar fins, brushed gold
                      locks & glowing layered cyan crystalline prism core.
  - "field-journal" : Carved ancient weathered mossy limestone ruin reliquary chest on a
                      stepped stone plinth, rear bronze-hinged forward-opening lid, dark
                      bronze/Relic lock trim, rolled parchment & glowing cyan holographic
                      field journal scroll + floating Ancient Relic diamond beacon crystal.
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
    make_emissive_crystal_pbr,
    make_leather_pbr,
    make_metal_pbr,
    make_rock_pbr,
    smooth_mesh_organic,
)


# ---------------------------------------------------------------------------
# Hard-Surface Beveled BMesh Primitives & Finalization Helpers
# ---------------------------------------------------------------------------


def bevel_sharp_edges(
    bm: bmesh.types.BMesh,
    width: float,
    segments: int = 1,
    angle_limit_deg: float = 30.0,
) -> None:
    """Apply crisp chamfer/bevel to sharp edges of an isolated primitive BMesh."""
    if width <= 1e-6 or len(bm.edges) == 0:
        return
    bm.normal_update()
    limit_rad = math.radians(max(1.0, float(angle_limit_deg)))
    sharp = [
        e
        for e in bm.edges
        if len(e.link_faces) == 2 and e.calc_face_angle(0.0) >= limit_rad
    ]
    if not sharp:
        return
    bmesh.ops.bevel(
        bm,
        geom=sharp,
        offset=float(width),
        offset_type="OFFSET",
        segments=max(1, int(segments)),
        profile=0.5,
        affect="EDGES",
        clamp_overlap=True,
    )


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


def finalize_mesh_object(
    bpy: Any,
    name: str,
    bm: bmesh.types.BMesh,
    mat: Any,
    *,
    uv_scale: float = 1.0,
    uv_mode: str = "box",
    uv_cyl_axis: str = "Z",
    uv_cyl_v: float = 1.0,
    crease_angle_deg: float = 38.0,
    displace_amp: float = 0.0,
    displace_freq: float = 3.5,
    displace_seed: int = 1,
) -> Any:
    """Convert BMesh into a smooth-creased, UV-mapped Blender mesh object."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)

    if abs(displace_amp) > 1e-6:
        add_surface_displacement(
            obj,
            amplitude=displace_amp,
            freq=displace_freq,
            seed=displace_seed,
        )

    smooth_mesh_organic(obj, subdiv=0, bevel_width=0.0, crease_angle_deg=crease_angle_deg)

    if uv_mode == "cylindrical":
        auto_uv_cylindrical_project(obj, axis=uv_cyl_axis, scale_u=uv_scale, scale_v=uv_cyl_v)
    else:
        auto_uv_box_project(obj, scale=uv_scale)

    return obj


def add_chamfered_box(
    bm: bmesh.types.BMesh,
    size: tuple[float, float, float],
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
    bevel_segments: int = 1,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)), verts=tmp.verts
    )
    if bevel > 1e-6:
        max_b = min(size[0], size[1], size[2]) * 0.34
        bevel_sharp_edges(tmp, min(bevel, max_b), segments=bevel_segments)
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_tapered_prism(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float,
    *,
    segments: int = 6,
    rot_z: float = 0.0,
    aspect_x: float = 1.0,
    aspect_y: float = 1.0,
    bevel: float = 0.0,
    bevel_segments: int = 1,
    cap_ends: bool = True,
) -> None:
    """Chamfered tapered prism/fin/monolith oriented from p0 to p1."""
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
    if abs(aspect_x - 1.0) > 1e-5 or abs(aspect_y - 1.0) > 1e-5:
        bmesh.ops.transform(
            tmp, matrix=Matrix.Diagonal((aspect_x, aspect_y, 1.0, 1.0)), verts=tmp.verts
        )
    if abs(rot_z) > 1e-5:
        bmesh.ops.transform(
            tmp, matrix=Euler((0.0, 0.0, rot_z), "XYZ").to_matrix().to_4x4(), verts=tmp.verts
        )
    if bevel > 1e-6:
        min_r = max(0.01, min(r0, r1) * min(aspect_x, aspect_y))
        bevel_sharp_edges(tmp, min(bevel, min_r * 0.35, length * 0.22), segments=bevel_segments)
    xform = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_beveled_blade(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    w0: float,
    d0: float,
    w1: float,
    d1: float,
    *,
    radial_angle: float = 0.0,
    bevel: float = 0.0,
    bevel_segments: int = 1,
) -> None:
    """Machined tapered rectangular monolith/rib/wing oriented radially around Z."""
    v0 = Vector(p0)
    v1 = Vector(p1)
    axis = v1 - v0
    length = axis.length
    if length < 1e-6:
        return
    up = axis.normalized()
    # Build local right/radial basis aligned to radial_angle so blades always face outward cleanly
    rad_hint = Vector((math.cos(radial_angle), math.sin(radial_angle), 0.0))
    tang = up.cross(rad_hint)
    if tang.length < 1e-5:
        tang = Vector((1.0, 0.0, 0.0))
    else:
        tang.normalize()
    rad = tang.cross(up).normalized()

    hw0, hd0 = w0 * 0.5, d0 * 0.5
    hw1, hd1 = w1 * 0.5, d1 * 0.5

    tmp = bmesh.new()
    b_verts = [
        tmp.verts.new((-hw0, -hd0, -length * 0.5)),
        tmp.verts.new((hw0, -hd0, -length * 0.5)),
        tmp.verts.new((hw0, hd0, -length * 0.5)),
        tmp.verts.new((-hw0, hd0, -length * 0.5)),
    ]
    t_verts = [
        tmp.verts.new((-hw1, -hd1, length * 0.5)),
        tmp.verts.new((hw1, -hd1, length * 0.5)),
        tmp.verts.new((hw1, hd1, length * 0.5)),
        tmp.verts.new((-hw1, hd1, length * 0.5)),
    ]
    tmp.faces.new((b_verts[3], b_verts[2], b_verts[1], b_verts[0]))
    tmp.faces.new((t_verts[0], t_verts[1], t_verts[2], t_verts[3]))
    for i in range(4):
        j = (i + 1) % 4
        tmp.faces.new((b_verts[i], b_verts[j], t_verts[j], t_verts[i]))

    if bevel > 1e-6:
        min_dim = max(0.015, min(w0, d0, w1, d1))
        bevel_sharp_edges(tmp, min(bevel, min_dim * 0.30, length * 0.15), segments=bevel_segments)

    mid = (v0 + v1) * 0.5
    basis = Matrix(
        (
            (tang.x, rad.x, up.x, mid.x),
            (tang.y, rad.y, up.y, mid.y),
            (tang.z, rad.z, up.z, mid.z),
            (0.0, 0.0, 0.0, 1.0),
        )
    )
    bmesh.ops.transform(tmp, matrix=basis, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_poly_ring(
    bm: bmesh.types.BMesh,
    z: float,
    radius: float,
    width: float,
    height: float,
    *,
    sides: int = 8,
    rot_z: float = 0.0,
    bevel: float = 0.0,
    bevel_segments: int = 1,
) -> None:
    """Closed chamfered polygonal collar ring."""
    r_in = max(0.04, radius - width * 0.5)
    r_out = radius + width * 0.5
    hz = height * 0.5
    tmp = bmesh.new()
    ring_verts: list[tuple[Any, Any, Any, Any]] = []
    for i in range(sides):
        ang = (i / sides) * math.tau + rot_z
        ca, sa = math.cos(ang), math.sin(ang)
        v_ib = tmp.verts.new((ca * r_in, sa * r_in, -hz))
        v_ob = tmp.verts.new((ca * r_out, sa * r_out, -hz))
        v_ot = tmp.verts.new((ca * r_out, sa * r_out, hz))
        v_it = tmp.verts.new((ca * r_in, sa * r_in, hz))
        ring_verts.append((v_ib, v_ob, v_ot, v_it))
    for i in range(sides):
        j = (i + 1) % sides
        a_ib, a_ob, a_ot, a_it = ring_verts[i]
        b_ib, b_ob, b_ot, b_it = ring_verts[j]
        tmp.faces.new((a_ib, b_ib, b_ob, a_ob))
        tmp.faces.new((a_ot, b_ot, b_it, a_it))
        tmp.faces.new((a_ob, b_ob, b_ot, a_ot))
        tmp.faces.new((b_ib, a_ib, a_it, b_it))
    if bevel > 1e-6:
        bevel_sharp_edges(
            tmp,
            min(bevel, width * 0.28, height * 0.28),
            segments=bevel_segments,
            angle_limit_deg=55.0,
        )
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector((0.0, 0.0, z))), verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_crystal_prism(
    bm: bmesh.types.BMesh,
    r_low_rad: float,
    r_high_rad: float,
    z_bot: float,
    z_mid_low: float,
    z_mid_high: float,
    z_top: float,
    *,
    sides: int = 6,
    rot_z: float = 0.0,
    bevel: float = 0.0,
    offset_xy: tuple[float, float] = (0.0, 0.0),
) -> None:
    """Faceted crystalline obelisk spire or diamond prism."""
    ox, oy = offset_xy
    tmp = bmesh.new()
    v_bot = tmp.verts.new((ox, oy, z_bot))
    v_top = tmp.verts.new((ox, oy, z_top))
    r_low: list[Any] = []
    r_high: list[Any] = []
    for i in range(sides):
        ang = (i / sides) * math.tau + rot_z
        ca, sa = math.cos(ang), math.sin(ang)
        r_low.append(tmp.verts.new((ox + ca * r_low_rad, oy + sa * r_low_rad, z_mid_low)))
        r_high.append(tmp.verts.new((ox + ca * r_high_rad, oy + sa * r_high_rad, z_mid_high)))
    for i in range(sides):
        j = (i + 1) % sides
        tmp.faces.new((v_bot, r_low[j], r_low[i]))
        tmp.faces.new((r_low[i], r_low[j], r_high[j], r_high[i]))
        tmp.faces.new((r_high[i], r_high[j], v_top))
    if bevel > 1e-6:
        bevel_sharp_edges(tmp, bevel, segments=1, angle_limit_deg=26.0)
    merge_tmp(bm, tmp)


# ---------------------------------------------------------------------------
# 1. ALIEN OBELISK (pivot: bottom-center, targetHeight: 24.0, maxTri: 6500, maxMat: 5)
# ---------------------------------------------------------------------------
def build_alien_obelisk(bpy: Any) -> None:
    """Colossal Primal Survival Alien Obelisk: mossy basalt plaza, chamfered Relic ribs & emerald plasma core.

    Intentionally omits baked floating rings so worldBuilder.ts's 3 runtime counter-rotating
    energy rings orbit cleanly at y=12.5 (R=4.3), y=16.5 (R=3.3), y=20.5 (R=2.4) with zero
    ring duplication or clipping.
    """
    mat_relic = make_metal_pbr(
        bpy,
        "ObeliskRelicTitanium",
        base_hex="#34404A",
        wear_hex="#5A7280",
        metallic=0.42,
        roughness=0.38,
        style="relic",
        bump=0.78,
        seed=20,
        size=512,
    )
    mat_trim = make_metal_pbr(
        bpy,
        "ObeliskRelicTrimAlloy",
        base_hex="#738B9E",
        wear_hex="#B4CCD9",
        metallic=0.46,
        roughness=0.30,
        style="relic",
        bump=0.62,
        seed=21,
        size=256,
    )
    mat_basalt = make_rock_pbr(
        bpy,
        "ObeliskBasaltPlaza",
        base_hex="#4A5258",
        vein_hex="#737E86",
        moss_hex="#3D5A36",
        roughness=0.84,
        bump=0.92,
        seed=22,
        size=512,
    )
    mat_emerald = make_emissive_crystal_pbr(
        bpy,
        "ObeliskEmeraldPlasma",
        color_hex="#58FF92",
        strength=2.2,
        roughness=0.14,
        seed=23,
        size=256,
    )
    mat_core = make_emissive_crystal_pbr(
        bpy,
        "ObeliskCoreIce",
        color_hex="#B4FFE0",
        strength=3.6,
        roughness=0.10,
        seed=24,
        size=256,
    )

    bm_relic = bmesh.new()
    bm_trim = bmesh.new()
    bm_basalt = bmesh.new()
    bm_em = bmesh.new()
    bm_core = bmesh.new()

    # 1. Weathered Mossy Basalt Stepped Hexagonal Tribute Plaza resting flush at z=0
    add_tapered_prism(
        bm_basalt, (0.0, 0.0, 0.0), (0.0, 0.0, 0.62), 5.05, 4.65, segments=6, bevel=0.09
    )
    add_tapered_prism(
        bm_basalt, (0.0, 0.0, 0.60), (0.0, 0.0, 1.24), 4.05, 3.62, segments=6, bevel=0.08
    )
    # Recessed machined Relic collar rim crowning the basalt platform
    add_tapered_prism(
        bm_relic, (0.0, 0.0, 1.22), (0.0, 0.0, 1.72), 3.02, 2.66, segments=6, bevel=0.07
    )
    add_poly_ring(bm_trim, z=1.74, radius=2.36, width=0.46, height=0.18, sides=6, bevel=0.03)
    # Glowing emerald-cyan Tribute plasma basin & inner crystalline emitter heart
    add_tapered_prism(
        bm_em, (0.0, 0.0, 1.72), (0.0, 0.0, 1.94), 2.02, 1.76, segments=6, bevel=0.04
    )
    add_crystal_prism(bm_core, 0.96, 0.70, 1.88, 1.96, 2.06, 2.28, sides=6, rot_z=0.0)

    # 6 outward-tilted stepped dark titanium + basalt plaza monoliths (ref-obelisk-sunset.jpg)
    for i in range(6):
        ang = (i / 6.0) * math.tau + math.pi / 6.0
        ca, sa = math.cos(ang), math.sin(ang)
        # Mossy basalt anchor plinth gripping the outer plaza ring
        add_beveled_blade(
            bm_basalt,
            (ca * 4.35, sa * 4.35, 0.0),
            (ca * 5.08, sa * 5.08, 1.55),
            1.12,
            0.88,
            0.82,
            0.58,
            radial_angle=ang,
            bevel=0.08,
        )
        # Upper angled chamfered titanium monolith blade soaring outward
        add_beveled_blade(
            bm_relic,
            (ca * 4.82, sa * 4.82, 1.15),
            (ca * 6.02, sa * 6.02, 3.55),
            0.86,
            0.60,
            0.28,
            0.22,
            radial_angle=ang,
            bevel=0.05,
        )
        # Inner machined Relic titanium rib bracing each monolith inward toward the pedestal
        add_beveled_blade(
            bm_trim,
            (ca * 3.85, sa * 3.85, 0.65),
            (ca * 5.18, sa * 5.18, 2.95),
            0.30,
            0.32,
            0.16,
            0.16,
            radial_angle=ang,
            bevel=0.03,
        )
        # Recessed emerald energy conduit tracing the inner monolith spine
        add_beveled_blade(
            bm_em,
            (ca * 3.98, sa * 3.98, 0.92),
            (ca * 5.04, sa * 5.04, 2.84),
            0.12,
            0.14,
            0.07,
            0.09,
            radial_angle=ang,
            bevel=0.015,
        )

    # Front Tribute Console Terminal facing -Y
    add_chamfered_box(bm_relic, (1.26, 0.72, 1.24), (0.0, -3.65, 1.18), (0.14, 0.0, 0.0), bevel=0.06)
    add_chamfered_box(
        bm_trim, (1.06, 0.56, 0.24), (0.0, -3.72, 1.78), (0.36, 0.0, 0.0), bevel=0.035
    )
    add_chamfered_box(bm_em, (0.76, 0.14, 0.44), (0.0, -3.90, 1.88), (0.42, 0.0, 0.0), bevel=0.02)
    add_crystal_prism(
        bm_core,
        0.18,
        0.14,
        2.06,
        2.20,
        2.32,
        2.50,
        sides=4,
        rot_z=math.pi / 4.0,
        offset_xy=(0.0, -3.78),
    )

    # 2. Colossal Floating Machined Relic Alien Obelisk Spire (hovering z=3.75 .. z=24.0)
    # Lower inverted dark-titanium armored hull (z=4.25 .. 13.35)
    add_crystal_prism(
        bm_relic, 1.86, 1.54, 4.25, 6.65, 12.15, 13.35, sides=4, rot_z=math.pi / 4.0, bevel=0.08
    )
    # Lower hanging keel prongs & central emerald emitter needle (matching sunset ref!)
    add_crystal_prism(bm_em, 0.52, 0.40, 3.85, 4.75, 6.20, 7.20, sides=6, rot_z=0.0)
    add_tapered_prism(bm_core, (0.0, 0.0, 3.72), (0.0, 0.0, 5.40), 0.07, 0.22, segments=6)

    # Upper inner dark-titanium hull core framing the cathedral crown (z=16.8 .. 22.8)
    add_crystal_prism(
        bm_relic, 1.24, 0.72, 16.40, 17.65, 20.85, 22.60, sides=4, rot_z=math.pi / 4.0, bevel=0.06
    )

    # Exposed radiant faceted emerald-cyan crystalline plasma core through open waist (z=8.6 .. 22.8)
    add_crystal_prism(bm_em, 0.94, 0.76, 8.60, 11.80, 17.40, 21.40, sides=6, rot_z=0.0)
    # Faceted inner incandescent plasma heart catching intense bloom at the open waist
    add_crystal_prism(bm_core, 0.54, 0.42, 11.40, 13.10, 16.65, 19.20, sides=6, rot_z=math.pi / 6.0)
    # Piercing crystalline plasma needle rising cleanly between split cathedral spires to z=24.0
    add_tapered_prism(bm_em, (0.0, 0.0, 20.60), (0.0, 0.0, 23.85), 0.28, 0.06, segments=6)
    add_tapered_prism(bm_core, (0.0, 0.0, 21.40), (0.0, 0.0, 24.00), 0.14, 0.03, segments=6)

    # 4 massive chamfered dark-titanium vertical monolith ribs (lower buttresses + upper spires)
    # Radii kept strictly clear of runtime rings: R<3.35 at z=12.5, R<2.55 at z=16.5, R<1.65 at z=20.5
    for i in range(4):
        ang = (i / 4.0) * math.tau + math.pi / 4.0
        ca, sa = math.cos(ang), math.sin(ang)

        # Lower heavy monolithic vertical wing (z=4.20 .. 12.60)
        add_beveled_blade(
            bm_relic,
            (ca * 2.15, sa * 2.15, 5.10),
            (ca * 1.96, sa * 1.96, 12.55),
            0.78,
            0.88,
            0.66,
            0.76,
            radial_angle=ang,
            bevel=0.06,
            bevel_segments=2,
        )
        # Stepped lower keel fang hanging cleanly below lower wing
        add_beveled_blade(
            bm_relic,
            (ca * 2.10, sa * 2.10, 5.20),
            (ca * 1.62, sa * 1.62, 3.88),
            0.68,
            0.68,
            0.22,
            0.26,
            radial_angle=ang,
            bevel=0.04,
        )
        # Outer machined brushed-Relic rib crest running along lower wing
        add_beveled_blade(
            bm_trim,
            (ca * 2.54, sa * 2.54, 5.65),
            (ca * 2.34, sa * 2.34, 12.25),
            0.32,
            0.28,
            0.24,
            0.24,
            radial_angle=ang,
            bevel=0.03,
        )

        # Sculpted flanking mid-spire shoulder armor blade framing the open glowing plasma waist
        # (z=10.8 .. 17.6, safely tucked inside R=3.20 at z=12.5 and R=2.45 at z=16.5)
        add_beveled_blade(
            bm_relic,
            (ca * 2.74, sa * 2.74, 11.40),
            (ca * 2.28, sa * 2.28, 16.45),
            0.54,
            0.66,
            0.34,
            0.44,
            radial_angle=ang,
            bevel=0.045,
        )
        add_beveled_blade(
            bm_relic,
            (ca * 2.74, sa * 2.74, 11.40),
            (ca * 2.52, sa * 2.52, 8.95),
            0.52,
            0.58,
            0.18,
            0.24,
            radial_angle=ang,
            bevel=0.035,
        )
        add_beveled_blade(
            bm_trim,
            (ca * 2.98, sa * 2.98, 11.80),
            (ca * 2.48, sa * 2.48, 15.95),
            0.22,
            0.20,
            0.12,
            0.14,
            radial_angle=ang,
            bevel=0.025,
        )

        # Upper soaring cathedral monolith spire blades framing the top plasma slit!
        # Alternate slightly taller primary cathedral blades (z=23.65) and secondary blades (z=22.1)
        spire_top_z = 23.65 if (i % 2 == 0) else 22.15
        top_r = 0.62 if (i % 2 == 0) else 0.86
        add_beveled_blade(
            bm_relic,
            (ca * 1.66, sa * 1.66, 15.80),
            (ca * top_r, sa * top_r, spire_top_z),
            0.56,
            0.70,
            0.14,
            0.24,
            radial_angle=ang,
            bevel=0.04,
            bevel_segments=2,
        )
        add_beveled_blade(
            bm_trim,
            (ca * 1.94, sa * 1.94, 16.30),
            (ca * (top_r + 0.14), sa * (top_r + 0.14), spire_top_z - 0.85),
            0.20,
            0.20,
            0.08,
            0.10,
            radial_angle=ang,
            bevel=0.02,
        )

        # Recessed vertical emerald energy veins glowing along the 4 cardinal hull faces
        f_ang = (i / 4.0) * math.tau
        fca, fsa = math.cos(f_ang), math.sin(f_ang)
        add_beveled_blade(
            bm_em,
            (fca * 1.44, fsa * 1.44, 6.20),
            (fca * 1.18, fsa * 1.18, 12.60),
            0.18,
            0.18,
            0.14,
            0.14,
            radial_angle=f_ang,
            bevel=0.02,
        )
        add_beveled_blade(
            bm_em,
            (fca * 1.16, fsa * 1.16, 16.80),
            (fca * 0.62, fsa * 0.62, 21.40),
            0.14,
            0.14,
            0.08,
            0.08,
            radial_angle=f_ang,
            bevel=0.015,
        )
        # Horizontal Relic collar bridge locking the lower hull to the open plasma chamber
        add_beveled_blade(
            bm_trim,
            (fca * 1.52, fsa * 1.52, 12.55),
            (fca * 1.38, fsa * 1.38, 13.15),
            0.96,
            0.34,
            0.76,
            0.26,
            radial_angle=f_ang,
            bevel=0.03,
        )

    # Monumental UV scale (~0.22–0.28) so machined 512px Relic armor panels & basalt cracks
    # read cleanly at 24m real-world monument height.
    finalize_mesh_object(
        bpy, "ObeliskSpire", bm_relic, mat_relic, uv_scale=0.22, crease_angle_deg=34.0
    )
    finalize_mesh_object(
        bpy, "ObeliskRelicTrim", bm_trim, mat_trim, uv_scale=0.28, crease_angle_deg=34.0
    )
    finalize_mesh_object(
        bpy,
        "ObeliskPedestal",
        bm_basalt,
        mat_basalt,
        uv_scale=0.28,
        crease_angle_deg=44.0,
        displace_amp=0.018,
        displace_freq=1.2,
        displace_seed=22,
    )
    finalize_mesh_object(
        bpy,
        "ObeliskEmeraldEnergy",
        bm_em,
        mat_emerald,
        uv_scale=0.35,
        uv_mode="cylindrical",
        uv_cyl_v=2.2,
        crease_angle_deg=24.0,
    )
    finalize_mesh_object(
        bpy,
        "ObeliskCoreGlow",
        bm_core,
        mat_core,
        uv_scale=0.45,
        uv_mode="cylindrical",
        uv_cyl_v=1.8,
        crease_angle_deg=24.0,
    )


# ---------------------------------------------------------------------------
# 2. SUPPLY BEACON (pivot: bottom-center, targetHeight: 2.3, maxTri: 4200, maxMat: 5)
# ---------------------------------------------------------------------------
def build_supply_beacon(bpy: Any) -> None:
    """Chamfered brushed Relic alloy diamond-prism Primal Survival Supply Crate with recessed collar fins."""
    mat_relic = make_metal_pbr(
        bpy,
        "BeaconRelicFrame",
        base_hex="#3A4B5C",
        wear_hex="#6E869B",
        metallic=0.45,
        roughness=0.34,
        style="relic",
        bump=0.72,
        seed=30,
        size=512,
    )
    mat_alloy = make_metal_pbr(
        bpy,
        "BeaconBrushedAlloy",
        base_hex="#8298AC",
        wear_hex="#C0D5E6",
        metallic=0.52,
        roughness=0.28,
        style="relic",
        bump=0.56,
        seed=31,
        size=256,
    )
    mat_gold = make_metal_pbr(
        bpy,
        "BeaconGoldAccent",
        base_hex="#D9A83C",
        wear_hex="#FFE288",
        metallic=0.66,
        roughness=0.28,
        style="forged",
        bump=0.45,
        seed=32,
        size=256,
    )
    mat_crystal = make_emissive_crystal_pbr(
        bpy,
        "BeaconCoreCyan",
        color_hex="#4CE4FF",
        strength=2.3,
        roughness=0.12,
        seed=33,
        size=256,
    )
    mat_ice = make_emissive_crystal_pbr(
        bpy,
        "BeaconCoreIce",
        color_hex="#C6FBFF",
        strength=3.4,
        roughness=0.08,
        seed=34,
        size=256,
    )

    bm_relic = bmesh.new()
    bm_alloy = bmesh.new()
    bm_gold = bmesh.new()
    bm_crystal = bmesh.new()
    bm_ice = bmesh.new()

    # 1. 4 articulated splayed Relic landing struts seated cleanly on z=0
    for i in range(4):
        ang = (i / 4.0) * math.tau + math.pi / 4.0
        ca, sa = math.cos(ang), math.sin(ang)

        # Chamfered hexagonal alloy landing footpad flush at z=0
        add_tapered_prism(
            bm_alloy,
            (ca * 0.78, sa * 0.78, 0.0),
            (ca * 0.78, sa * 0.78, 0.075),
            0.165,
            0.130,
            segments=6,
            bevel=0.018,
        )
        # Outer stabilizer toe claw gripping the ground
        add_beveled_blade(
            bm_relic,
            (ca * 0.86, sa * 0.86, 0.005),
            (ca * 0.76, sa * 0.76, 0.115),
            0.095,
            0.075,
            0.070,
            0.055,
            radial_angle=ang,
            bevel=0.012,
        )
        # Lower chamfered Relic landing leg angling inward to knee joint
        add_beveled_blade(
            bm_relic,
            (ca * 0.77, sa * 0.77, 0.06),
            (ca * 0.62, sa * 0.62, 0.54),
            0.135,
            0.125,
            0.165,
            0.145,
            radial_angle=ang,
            bevel=0.018,
        )
        # Brushed gold articulated knee joint collar
        add_tapered_prism(
            bm_gold,
            (ca * 0.635, sa * 0.635, 0.49),
            (ca * 0.595, sa * 0.595, 0.60),
            0.115,
            0.115,
            segments=6,
            bevel=0.015,
        )
        # Upper machined alloy strut clamping into the lower diamond hull
        add_beveled_blade(
            bm_alloy,
            (ca * 0.60, sa * 0.60, 0.57),
            (ca * 0.45, sa * 0.45, 0.90),
            0.130,
            0.110,
            0.115,
            0.095,
            radial_angle=ang,
            bevel=0.015,
        )

    # 2. Chamfered Diamond-Prism Octagonal Relic Hull (lower chassis + upper cap)
    # Lower inverted octagonal pyramid hull (z=0.34 .. 0.88)
    add_tapered_prism(
        bm_relic, (0.0, 0.0, 0.40), (0.0, 0.0, 0.86), 0.26, 0.58, segments=8, bevel=0.028
    )
    # Lower crystalline emitter pod beneath chassis
    add_crystal_prism(bm_crystal, 0.16, 0.12, 0.24, 0.34, 0.42, 0.48, sides=6)
    # Stepped lower octagonal Relic collar ring
    add_poly_ring(
        bm_alloy, z=0.87, radius=0.58, width=0.14, height=0.095, sides=8, bevel=0.016
    )

    # 3. Delicate Recessed Collar Fins (8 upper + 8 lower angled radial cooling/telemetry louvers)
    for i in range(8):
        ang = (i / 8.0) * math.tau + math.pi / 8.0
        ca, sa = math.cos(ang), math.sin(ang)
        # Lower recessed collar fin tucked into the lower chamfer bevel
        add_beveled_blade(
            bm_alloy,
            (ca * 0.34, sa * 0.34, 0.50),
            (ca * 0.59, sa * 0.59, 0.83),
            0.036,
            0.120,
            0.028,
            0.085,
            radial_angle=ang,
            bevel=0.006,
        )
        # Upper recessed collar fin tucked cleanly along the upper diamond taper
        add_beveled_blade(
            bm_alloy,
            (ca * 0.58, sa * 0.58, 1.59),
            (ca * 0.33, sa * 0.33, 1.92),
            0.036,
            0.120,
            0.026,
            0.080,
            radial_angle=ang,
            bevel=0.006,
        )

    # 4. Glowing Translucent-Look Layered Crystalline Core (centerpiece diamond prism!)
    # Outer faceted cyan crystal chamber (z=0.72 .. 1.72)
    add_crystal_prism(bm_crystal, 0.45, 0.45, 0.72, 1.05, 1.39, 1.72, sides=8, rot_z=math.pi / 8.0)
    # Inner incandescent ice-cyan faceted diamond heart visible at bevel seams & upper/lower vents
    add_crystal_prism(bm_ice, 0.28, 0.28, 0.86, 1.12, 1.32, 1.58, sides=6, rot_z=0.0)
    # Sculpted brushed gold equatorial lock band framing the glowing crystal waist
    add_poly_ring(
        bm_gold, z=1.22, radius=0.495, width=0.068, height=0.066, sides=8, bevel=0.012
    )

    # 5. 4 Sculpted Chamfered Diamond-Prism Exo-Ribs framing the crystal chamber
    for i in range(4):
        ang = (i / 4.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        # Lower angled diamond-rib arm bowing outward to equatorial knuckle
        add_beveled_blade(
            bm_relic,
            (ca * 0.52, sa * 0.52, 0.82),
            (ca * 0.62, sa * 0.62, 1.22),
            0.165,
            0.145,
            0.185,
            0.155,
            radial_angle=ang,
            bevel=0.022,
            bevel_segments=1,
        )
        # Upper angled diamond-rib arm returning cleanly to upper collar
        add_beveled_blade(
            bm_relic,
            (ca * 0.62, sa * 0.62, 1.22),
            (ca * 0.52, sa * 0.52, 1.62),
            0.185,
            0.155,
            0.165,
            0.145,
            radial_angle=ang,
            bevel=0.022,
            bevel_segments=1,
        )
        # Machined brushed-alloy spine trim catching bright specular highlights
        add_beveled_blade(
            bm_alloy,
            (ca * 0.61, sa * 0.61, 0.90),
            (ca * 0.67, sa * 0.67, 1.22),
            0.085,
            0.065,
            0.095,
            0.070,
            radial_angle=ang,
            bevel=0.012,
        )
        add_beveled_blade(
            bm_alloy,
            (ca * 0.67, sa * 0.67, 1.22),
            (ca * 0.61, sa * 0.61, 1.54),
            0.095,
            0.070,
            0.085,
            0.065,
            radial_angle=ang,
            bevel=0.012,
        )
        # Recessed gold lock clasp plate at the equatorial rib knuckle
        add_chamfered_box(
            bm_gold,
            (0.055, 0.115, 0.24),
            (ca * 0.695, sa * 0.695, 1.22),
            (0.0, 0.0, ang),
            bevel=0.010,
        )

    # 6. Upper Octagonal Armored Cap + Swept Telemetry Crown Fins + Crystalline Apex
    add_poly_ring(
        bm_alloy, z=1.57, radius=0.58, width=0.14, height=0.095, sides=8, bevel=0.016
    )
    add_tapered_prism(
        bm_relic, (0.0, 0.0, 1.58), (0.0, 0.0, 1.94), 0.56, 0.24, segments=8, bevel=0.026
    )
    add_tapered_prism(
        bm_alloy, (0.0, 0.0, 1.92), (0.0, 0.0, 2.15), 0.16, 0.085, segments=8, bevel=0.014
    )
    # Glowing crystal crown tip
    add_crystal_prism(bm_crystal, 0.115, 0.080, 2.08, 2.17, 2.24, 2.34, sides=6)
    add_crystal_prism(bm_ice, 0.055, 0.040, 2.14, 2.20, 2.26, 2.33, sides=4, rot_z=math.pi / 4.0)

    # 4 delicate swept top telemetry fins crowning the diamond beacon
    for i in range(4):
        ang = (i / 4.0) * math.tau + math.pi / 4.0
        ca, sa = math.cos(ang), math.sin(ang)
        add_beveled_blade(
            bm_alloy,
            (ca * 0.24, sa * 0.24, 1.86),
            (ca * 0.17, sa * 0.17, 2.24),
            0.042,
            0.220,
            0.026,
            0.075,
            radial_angle=ang,
            bevel=0.006,
        )
        # Tiny gold telemetry tip accent
        add_beveled_blade(
            bm_gold,
            (ca * 0.30, sa * 0.30, 1.88),
            (ca * 0.24, sa * 0.24, 2.08),
            0.028,
            0.050,
            0.020,
            0.032,
            radial_angle=ang,
            bevel=0.004,
        )

    finalize_mesh_object(
        bpy, "BeaconHull", bm_relic, mat_relic, uv_scale=1.10, crease_angle_deg=34.0
    )
    finalize_mesh_object(
        bpy, "BeaconTrim", bm_alloy, mat_alloy, uv_scale=1.35, crease_angle_deg=34.0
    )
    finalize_mesh_object(
        bpy, "BeaconGoldBands", bm_gold, mat_gold, uv_scale=1.60, crease_angle_deg=36.0
    )
    finalize_mesh_object(
        bpy,
        "BeaconCoreGlow",
        bm_crystal,
        mat_crystal,
        uv_scale=1.40,
        uv_mode="cylindrical",
        uv_cyl_v=1.6,
        crease_angle_deg=24.0,
    )
    finalize_mesh_object(
        bpy,
        "BeaconCoreHeart",
        bm_ice,
        mat_ice,
        uv_scale=1.80,
        uv_mode="cylindrical",
        uv_cyl_v=1.4,
        crease_angle_deg=24.0,
    )


# ---------------------------------------------------------------------------
# 3. FIELD JOURNAL (pivot: bottom-center, targetHeight: 1.05, maxTri: 3200, maxMat: 5)
# ---------------------------------------------------------------------------
def build_field_journal(bpy: Any) -> None:
    """Carved ancient mossy limestone ruin chest with hinged lid, Relic bronze trim & holo scroll."""
    mat_limestone = make_rock_pbr(
        bpy,
        "NoteMossyLimestone",
        base_hex="#767568",
        vein_hex="#A49D88",
        moss_hex="#46623B",
        roughness=0.86,
        bump=0.95,
        seed=40,
        size=512,
    )
    mat_carved = make_rock_pbr(
        bpy,
        "NoteCarvedTrim",
        base_hex="#928B79",
        vein_hex="#BEB69F",
        moss_hex="#4A663F",
        roughness=0.82,
        bump=0.84,
        seed=41,
        size=256,
    )
    mat_bronze = make_metal_pbr(
        bpy,
        "NoteBronzeRelicTrim",
        base_hex="#5A5243",
        wear_hex="#9A8865",
        metallic=0.58,
        roughness=0.38,
        style="relic",
        bump=0.66,
        seed=42,
        size=256,
    )
    mat_parchment = make_leather_pbr(
        bpy,
        "NoteParchmentScroll",
        base_hex="#E4D1A1",
        stitch_hex="#B49158",
        roughness=0.64,
        bump=0.40,
        seed=43,
        size=256,
    )
    mat_holo = make_emissive_crystal_pbr(
        bpy,
        "NoteHoloCyan",
        color_hex="#4FE8FF",
        strength=2.3,
        roughness=0.14,
        seed=44,
        size=256,
    )

    bm_stone = bmesh.new()
    bm_trim = bmesh.new()
    bm_bronze = bmesh.new()
    bm_scroll = bmesh.new()
    bm_holo = bmesh.new()

    # 1. Stepped ancient weathered mossy limestone ruin plinth seated flush at z=0
    add_chamfered_box(
        bm_stone, (1.18, 0.86, 0.14), (0.0, 0.0, 0.07), bevel=0.024, bevel_segments=2
    )
    add_chamfered_box(
        bm_trim, (1.04, 0.74, 0.11), (0.0, 0.0, 0.195), bevel=0.018, bevel_segments=2
    )

    # 2. Carved Reliquary Chest Body with genuine recessed upper chamber (z=0.25 .. 0.68)
    # Solid lower stone core (z=0.25 .. 0.54)
    add_chamfered_box(
        bm_stone, (0.90, 0.58, 0.30), (0.0, 0.0, 0.40), bevel=0.020, bevel_segments=2
    )
    # 4 recessed upper chamber stone walls (z=0.52 .. 0.68) creating a genuine chest cavity!
    add_chamfered_box(bm_stone, (0.90, 0.08, 0.16), (0.0, -0.25, 0.60), bevel=0.014)
    add_chamfered_box(bm_stone, (0.90, 0.08, 0.16), (0.0, 0.25, 0.60), bevel=0.014)
    add_chamfered_box(bm_stone, (0.08, 0.46, 0.16), (-0.41, 0.0, 0.60), bevel=0.014)
    add_chamfered_box(bm_stone, (0.08, 0.46, 0.16), (0.41, 0.0, 0.60), bevel=0.014)

    # Carved corner pilasters, upper stone cornice rim & dark bronze/Relic corner brackets
    for sx in (-0.435, 0.435):
        for sy in (-0.275, 0.275):
            add_chamfered_box(
                bm_trim, (0.125, 0.125, 0.44), (sx, sy, 0.465), bevel=0.016, bevel_segments=1
            )
            # Lower & upper dark bronze/Relic corner reinforcement clasps
            add_chamfered_box(bm_bronze, (0.145, 0.145, 0.065), (sx, sy, 0.295), bevel=0.010)
            add_chamfered_box(bm_bronze, (0.145, 0.145, 0.072), (sx, sy, 0.648), bevel=0.010)
    # Carved stepped cornice lip around front/sides/back
    add_chamfered_box(bm_trim, (0.96, 0.095, 0.055), (0.0, -0.268, 0.675), bevel=0.010)
    add_chamfered_box(bm_trim, (0.96, 0.095, 0.055), (0.0, 0.268, 0.675), bevel=0.010)
    add_chamfered_box(bm_trim, (0.095, 0.56, 0.055), (-0.432, 0.0, 0.675), bevel=0.010)
    add_chamfered_box(bm_trim, (0.095, 0.56, 0.055), (0.432, 0.0, 0.675), bevel=0.010)

    # 3. Ornate Front Relic Lock Escutcheon & Glowing Cyan Glyph Seal facing -Y
    add_chamfered_box(bm_bronze, (0.30, 0.065, 0.30), (0.0, -0.302, 0.465), bevel=0.012)
    add_chamfered_box(
        bm_bronze, (0.20, 0.055, 0.20), (0.0, -0.322, 0.465), (0.0, math.pi / 4.0, 0.0), bevel=0.010
    )
    add_chamfered_box(
        bm_holo, (0.135, 0.042, 0.135), (0.0, -0.340, 0.465), (0.0, math.pi / 4.0, 0.0), bevel=0.008
    )
    # Recessed glowing cyan Relic seal strip beneath front chest cornice
    add_chamfered_box(bm_holo, (0.64, 0.036, 0.038), (0.0, -0.305, 0.630), bevel=0.006)
    # Side carved bronze Relic bar handles
    for sx in (-0.475, 0.475):
        add_chamfered_box(bm_bronze, (0.05, 0.26, 0.055), (sx, 0.0, 0.47), bevel=0.008)

    # 4. Rear Bronze Barrel Hinges + Hinged Forward-Opening Carved Limestone Lid
    # Hinge pivot at rear top lip: (y = +0.29, z = 0.695), rotated open by -0.84 rad (~48 deg)
    # so the lid opens wide toward the viewer (-Y) with generous clearance for the holo beacon!
    hinge_y = 0.295
    hinge_z = 0.695
    lid_open_rad = -0.84
    for sx in (-0.29, 0.29):
        add_tapered_prism(
            bm_bronze,
            (sx - 0.065, hinge_y, hinge_z),
            (sx + 0.065, hinge_y, hinge_z),
            0.036,
            0.036,
            segments=8,
            bevel=0.006,
        )

    def add_lid_part(
        target_bm: bmesh.types.BMesh,
        size: tuple[float, float, float],
        local_offset: tuple[float, float, float],
        bevel: float = 0.014,
        bevel_segments: int = 1,
    ) -> None:
        """Place a lid sub-piece in hinge-local coords rotated cleanly around rear hinge."""
        rot_m = Euler((lid_open_rad, 0.0, 0.0), "XYZ").to_matrix()
        world_p = Vector((0.0, hinge_y, hinge_z)) + rot_m @ Vector(local_offset)
        add_chamfered_box(
            target_bm,
            size,
            (world_p.x, world_p.y, world_p.z),
            (lid_open_rad, 0.0, 0.0),
            bevel=bevel,
            bevel_segments=bevel_segments,
        )

    # Heavy beveled limestone lid slab spanning from hinge (y_local=0) to front overhang (y_local=-0.62)
    add_lid_part(bm_stone, (0.94, 0.63, 0.115), (0.0, -0.305, 0.058), bevel=0.020, bevel_segments=2)
    # Stepped carved sarcophagus crown molding on top of lid
    add_lid_part(bm_trim, (0.82, 0.44, 0.072), (0.0, -0.305, 0.145), bevel=0.015, bevel_segments=1)
    # Twin forged bronze/Relic lid straps wrapping from rear hinges across the lid to front latch
    for sx in (-0.29, 0.29):
        add_lid_part(bm_bronze, (0.078, 0.65, 0.135), (sx, -0.305, 0.064), bevel=0.010)
    # Front bronze latch tab hanging from the lid lip
    add_lid_part(bm_bronze, (0.14, 0.055, 0.095), (0.0, -0.618, 0.025), bevel=0.008)

    # 5. Glowing Cyan Energy Cradle + Rolled Ancient Parchment & Holographic Field Journal Scroll
    # Luminous cyan holographic energy bed seated inside the hollowed stone cavity
    add_chamfered_box(bm_holo, (0.72, 0.38, 0.045), (0.0, 0.0, 0.568), bevel=0.008)

    # Rolled parchment field journal scroll nestled inside the open stone chest
    add_tapered_prism(
        bm_scroll,
        (-0.27, -0.05, 0.650),
        (0.27, -0.02, 0.665),
        0.062,
        0.062,
        segments=12,
        bevel=0.008,
    )
    # Bronze scroll end-caps & central tie band
    for end_p0, end_p1 in (
        ((-0.305, -0.052, 0.648), (-0.265, -0.050, 0.650)),
        ((0.265, -0.020, 0.665), (0.305, -0.018, 0.667)),
    ):
        add_tapered_prism(bm_bronze, end_p0, end_p1, 0.046, 0.046, segments=10, bevel=0.006)
    add_tapered_prism(
        bm_bronze, (-0.025, -0.036, 0.657), (0.025, -0.034, 0.658), 0.068, 0.068, segments=12
    )
    # Partially unrolled parchment sheet draping forward toward the viewer (-Y)
    add_chamfered_box(
        bm_scroll, (0.42, 0.22, 0.022), (0.0, -0.145, 0.612), (-0.18, 0.0, 0.04), bevel=0.005
    )

    # Glowing cyan holographic field journal scroll projection hovering cleanly above the parchment!
    add_chamfered_box(
        bm_holo, (0.36, 0.18, 0.016), (0.0, -0.105, 0.728), (-0.24, 0.0, 0.03), bevel=0.004
    )
    # Twin glowing cyan holographic scroll rollers framing the projected journal
    add_tapered_prism(
        bm_holo, (-0.21, -0.195, 0.706), (0.21, -0.182, 0.712), 0.018, 0.018, segments=8
    )
    add_tapered_prism(
        bm_holo, (-0.21, -0.015, 0.750), (0.21, -0.002, 0.756), 0.018, 0.018, segments=8
    )
    # Floating faceted cyan Relic diamond beacon crystal hovering cleanly in front of open lid
    add_crystal_prism(
        bm_holo,
        0.098,
        0.082,
        0.840,
        0.918,
        0.968,
        1.050,
        sides=4,
        rot_z=math.pi / 4.0,
        offset_xy=(0.0, -0.15),
    )

    finalize_mesh_object(
        bpy,
        "NoteRuinStone",
        bm_stone,
        mat_limestone,
        uv_scale=1.55,
        crease_angle_deg=44.0,
        displace_amp=0.0045,
        displace_freq=5.5,
        displace_seed=40,
    )
    finalize_mesh_object(
        bpy,
        "NoteCarvedTrim",
        bm_trim,
        mat_carved,
        uv_scale=1.65,
        crease_angle_deg=42.0,
        displace_amp=0.003,
        displace_freq=6.0,
        displace_seed=41,
    )
    finalize_mesh_object(
        bpy, "NoteBronzeClasp", bm_bronze, mat_bronze, uv_scale=2.10, crease_angle_deg=34.0
    )
    finalize_mesh_object(
        bpy, "NoteJournalScroll", bm_scroll, mat_parchment, uv_scale=2.20, crease_angle_deg=48.0
    )
    finalize_mesh_object(
        bpy, "NoteCyanGlyph", bm_holo, mat_holo, uv_scale=2.00, crease_angle_deg=26.0
    )


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "alien-obelisk")
    if variant == "alien-obelisk":
        build_alien_obelisk(bpy)
    elif variant == "supply-beacon":
        build_supply_beacon(bpy)
    elif variant == "field-journal":
        build_field_journal(bpy)
    else:
        raise ValueError(f"Unknown landmarks variant: {variant!r}")
