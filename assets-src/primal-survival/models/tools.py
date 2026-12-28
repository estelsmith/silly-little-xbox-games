"""Procedural Blender UV-PBR generators for all 10 Primal Survival first-person survival tools.

All tools use pivot="preserve" with the primary hand grip centered near (0, 0, 0) and
the striking/aiming end oriented forward along -Y (Blender) -> +Z (glTF / Babylon camera space).

Variants (via params["variant"]):
  - "stone-pick"    : Smooth grain hardwood handle, braided leather X-lashing & chipped flint pick
  - "stone-hatchet" : Split cedar haft, braided rawhide lashing & chipped wedge flint axe head
  - "metal-pick"    : Contoured oak shaft, stitched leather grip & forged hammered-steel pickaxe
  - "metal-hatchet" : Ergonomic oak haft, stitched leather grip & forged bearded steel axe head
  - "wooden-spear"  : Tapered cedar shaft, leather grip & beveled fire-hardened flint spearhead
  - "wooden-club"   : Organic knotted hardwood bludgeon, rawhide handle wrap & bone knockout studs
  - "slingshot"     : Sculpted Y-forked hardwood branch, sinew bands, stitched pouch & river stone
  - "tranq-bow"     : Laminated cedar recurve bow, leather grip, bowstring & glowing emerald arrow
  - "torch-item"    : Gnarled wrapped cedar torch, soaked oil wrap, embers & TorchFlameOuter/Inner
  - "bola-item"     : Braided leather cords, contoured stitched leather cradles & river-stone weights
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Any

import bmesh
from mathutils import Euler, Matrix, Vector

_MODELS_DIR = str(Path(__file__).resolve().parent)
if _MODELS_DIR not in sys.path:
    sys.path.insert(0, _MODELS_DIR)

from _pbr_primal import (  # noqa: E402
    _build_pbr_material,
    _gen_aniso_fbm,
    _lerp_rgb,
    _parse_hex_srgb,
    add_surface_displacement,
    auto_uv_box_project,
    auto_uv_cylindrical_project,
    make_bark_pbr,
    make_dino_armor_pbr,
    make_dino_feather_pbr,
    make_emissive_crystal_pbr,
    make_leather_pbr,
    make_metal_pbr,
    make_rock_pbr,
    smooth_mesh_organic,
)


def make_flame_pbr(
    bpy: Any,
    name: str,
    base_hex: str,
    tip_hex: str,
    *,
    strength: float = 2.4,
    roughness: float = 0.16,
    seed: int = 904,
    size: int = 256,
) -> Any:
    """Smooth, translucent-look wispy incandescent fire material (no crystal crack lines)."""
    import numpy as np

    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    sz = int(size)
    yv, _xv = np.mgrid[0:sz, 0:sz].astype(np.float32) / float(sz)
    # Rising vertical flame wisps + soft luminance gradient from rich orange base to hot gold tip
    wisp = _gen_aniso_fbm(sz, seed, freq_y=3, freq_x=10, octaves=3)
    wisp_fine = _gen_aniso_fbm(sz, seed + 1, freq_y=6, freq_x=18, octaves=2)
    grad = np.clip(yv * 0.78 + wisp * 0.30 + (wisp_fine - 0.5) * 0.14, 0.0, 1.0)

    c_base = _parse_hex_srgb(base_hex)
    c_tip = _parse_hex_srgb(tip_hex)
    albedo = _lerp_rgb(c_base, c_tip, grad)
    emissive = _lerp_rgb(c_base, c_tip, np.clip(grad * 1.15, 0.0, 1.0))
    rough_map = np.full((sz, sz), float(roughness), dtype=np.float32)

    return _build_pbr_material(
        bpy,
        name,
        albedo,
        roughness_map=rough_map,
        height_map=None,
        normal_strength=0.0,
        metallic=0.0,
        emission_rgb=emissive,
        emission_strength=float(strength),
    )


# ---------------------------------------------------------------------------
# Reusable Smooth BMesh Geometry Builders
# ---------------------------------------------------------------------------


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


def finalize_mesh(
    bpy: Any,
    name: str,
    bm: bmesh.types.BMesh,
    mat: Any,
    *,
    uv_mode: str = "box",
    uv_scale: float = 4.5,
    uv_axis: str = "Z",
    uv_su: float = 1.0,
    uv_sv: float = 2.0,
    subdiv: int = 0,
    bevel_width: float = 0.0,
    crease_angle: float = 45.0,
    disp_amp: float = 0.0,
    disp_freq: float = 14.0,
    disp_seed: int = 1,
) -> Any:
    """Convert BMesh -> smooth-beveled, UV-projected Blender mesh object."""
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
        crease_angle_deg=crease_angle,
    )
    if abs(disp_amp) > 1e-6:
        add_surface_displacement(obj, amplitude=disp_amp, freq=disp_freq, seed=disp_seed)
        # Re-apply smooth crease shading after vertex displacement
        smooth_mesh_organic(obj, subdiv=0, bevel_width=0.0, crease_angle_deg=crease_angle)

    if uv_mode == "cyl":
        auto_uv_cylindrical_project(obj, axis=uv_axis, scale_u=uv_su, scale_v=uv_sv)
    else:
        auto_uv_box_project(obj, scale=uv_scale)
    return obj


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
    subdivisions: int = 2,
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
        cap_tris=True,
        segments=segments,
        radius1=r0,
        radius2=r1,
        depth=length,
    )
    xform = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_smooth_tube(
    bm: bmesh.types.BMesh,
    points_radii: list[tuple[tuple[float, float, float], float]]
    | list[tuple[tuple[float, float, float], float, float]],
    *,
    segments: int = 12,
    cap_start: bool = True,
    cap_end: bool = True,
    dome_cap: bool = True,
    braid_amp: float = 0.0,
    braid_freq: float = 3.0,
) -> None:
    """Loft a single continuous smooth tube along 3D spline nodes with optional elliptical section.

    Each item in `points_radii` is either `((x, y, z), r)` or `((x, y, z), rx, ry)` where
    `rx` scales along the local X-aligned binormal and `ry` scales along the perpendicular axis.
    """
    if len(points_radii) < 2:
        return

    pts: list[Vector] = []
    rxs: list[float] = []
    rys: list[float] = []
    for item in points_radii:
        pts.append(Vector(item[0]))
        if len(item) == 3:
            rxs.append(float(item[1]))
            rys.append(float(item[2]))
        else:
            r = float(item[1])
            rxs.append(r)
            rys.append(r)

    n_pts = len(pts)
    tangents: list[Vector] = []
    for i in range(n_pts):
        if i == 0:
            t = pts[1] - pts[0]
        elif i == n_pts - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        if t.length < 1e-7:
            t = Vector((0.0, 0.0, 1.0))
        else:
            t.normalize()
        tangents.append(t)

    # Parallel-transport orthonormal frames (aligned to world X when possible so oval hafts stay consistent)
    ref_x = Vector((1.0, 0.0, 0.0))
    if abs(tangents[0].dot(ref_x)) > 0.92:
        ref_x = Vector((0.0, 0.0, 1.0))
    u_vec = (ref_x - tangents[0] * tangents[0].dot(ref_x)).normalized()
    v_vec = tangents[0].cross(u_vec).normalized()

    frames: list[tuple[Vector, Vector]] = [(u_vec.copy(), v_vec.copy())]
    for i in range(1, n_pts):
        rot_q = tangents[i - 1].rotation_difference(tangents[i])
        u_vec = (rot_q @ u_vec).normalized()
        # Re-orthogonalize
        u_vec = (u_vec - tangents[i] * tangents[i].dot(u_vec)).normalized()
        v_vec = tangents[i].cross(u_vec).normalized()
        frames.append((u_vec.copy(), v_vec.copy()))

    tmp = bmesh.new()
    rings: list[list[Any]] = []

    def make_ring(
        center: Vector,
        u_ax: Vector,
        v_ax: Vector,
        rx: float,
        ry: float,
        ring_idx: int,
    ) -> list[Any]:
        ring_verts: list[Any] = []
        for s in range(segments):
            ang = (s / float(segments)) * math.tau
            ripple = 1.0
            if braid_amp > 1e-6:
                ripple = 1.0 + braid_amp * math.sin(ang * braid_freq + ring_idx * 1.15)
            co = (
                center
                + u_ax * (math.cos(ang) * rx * ripple)
                + v_ax * (math.sin(ang) * ry * ripple)
            )
            ring_verts.append(tmp.verts.new(co))
        return ring_verts

    if cap_start and dome_cap:
        u0, v0 = frames[0]
        tip0 = pts[0] - tangents[0] * (min(rxs[0], rys[0]) * 0.42)
        rings.append(make_ring(tip0, u0, v0, rxs[0] * 0.48, rys[0] * 0.48, 0))

    for i in range(n_pts):
        u_ax, v_ax = frames[i]
        rings.append(make_ring(pts[i], u_ax, v_ax, rxs[i], rys[i], i + 1))

    if cap_end and dome_cap:
        u1, v1 = frames[-1]
        tip1 = pts[-1] + tangents[-1] * (min(rxs[-1], rys[-1]) * 0.42)
        rings.append(make_ring(tip1, u1, v1, rxs[-1] * 0.48, rys[-1] * 0.48, n_pts + 1))

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(segments):
            sn = (s + 1) % segments
            tmp.faces.new((r0[s], r0[sn], r1[sn], r1[s]))

    if cap_start:
        c0 = tmp.verts.new(
            pts[0] - tangents[0] * (min(rxs[0], rys[0]) * (0.58 if dome_cap else 0.0))
        )
        r_first = rings[0]
        for s in range(segments):
            sn = (s + 1) % segments
            tmp.faces.new((c0, r_first[sn], r_first[s]))

    if cap_end:
        c1 = tmp.verts.new(
            pts[-1] + tangents[-1] * (min(rxs[-1], rys[-1]) * (0.58 if dome_cap else 0.0))
        )
        r_last = rings[-1]
        for s in range(segments):
            sn = (s + 1) % segments
            tmp.faces.new((c1, r_last[s], r_last[sn]))

    merge_tmp(bm, tmp)


def add_grip_wraps(
    bm: bmesh.types.BMesh,
    center_fn: Any,
    start_t: float,
    end_t: float,
    count: int,
    rx: float,
    ry: float | None = None,
    *,
    axis: str = "Z",
    tilt: float = 0.14,
    segments: int = 12,
) -> None:
    """Create overlapping contoured leather grip rings with beveled rounded edges."""
    r_y = rx if ry is None else ry
    step = (end_t - start_t) / max(1, count)
    band_h = step * 0.88
    for k in range(count):
        t0 = start_t + k * step
        tm = t0 + step * 0.5
        c = Vector(center_fn(tm))
        # Build a slightly barrel-contoured 4-ring sleeve band so each leather wrap shows a tactile ridge
        tmp = bmesh.new()
        z_offsets = [
            (-band_h * 0.50, 0.90),
            (-band_h * 0.24, 1.03),
            (band_h * 0.24, 1.04),
            (band_h * 0.50, 0.91),
        ]
        rings: list[list[Any]] = []
        for dz, r_mult in z_offsets:
            ring: list[Any] = []
            for s in range(segments):
                ang = (s / float(segments)) * math.tau
                lx = math.cos(ang) * rx * r_mult
                ly = math.sin(ang) * r_y * r_mult
                lz = dz + math.sin(ang) * (rx * tilt)
                if axis == "Y":
                    pt = Vector((c.x + lx, c.y + lz, c.z + ly))
                else:
                    pt = Vector((c.x + lx, c.y + ly, c.z + lz))
                ring.append(tmp.verts.new(pt))
            rings.append(ring)
        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for s in range(segments):
                sn = (s + 1) % segments
                tmp.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
        merge_tmp(bm, tmp)


def add_lash_loop(
    bm: bmesh.types.BMesh,
    center: tuple[float, float, float],
    rx: float,
    ry: float,
    thickness: float,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    *,
    major_segs: int = 16,
    minor_segs: int = 6,
    flatness: float = 0.58,
) -> None:
    """Create a contoured flat-oval leather lashing strap loop wrapping tightly around a joint."""
    tmp = bmesh.new()
    rings: list[list[Any]] = []
    for i in range(major_segs):
        theta = (i / float(major_segs)) * math.tau
        ct, st = math.cos(theta), math.sin(theta)
        cx, cy = rx * ct, ry * st
        # Outward radial unit vector in XY ellipse plane
        out = Vector((ct / max(1e-4, rx), st / max(1e-4, ry), 0.0)).normalized()
        z_ax = Vector((0.0, 0.0, 1.0))
        ring: list[Any] = []
        for j in range(minor_segs):
            phi = (j / float(minor_segs)) * math.tau
            p = Vector((cx, cy, 0.0)) + out * (math.cos(phi) * thickness * flatness) + z_ax * (
                math.sin(phi) * thickness
            )
            ring.append(tmp.verts.new(p))
        rings.append(ring)
    for i in range(major_segs):
        r0 = rings[i]
        r1 = rings[(i + 1) % major_segs]
        for j in range(minor_segs):
            jn = (j + 1) % minor_segs
            tmp.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
    xform = Matrix.Translation(Vector(center)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_lofted_sections(
    bm: bmesh.types.BMesh,
    sections: list[tuple[float, float, float, float, float]],
    profile_pts: list[tuple[float, float]],
    *,
    axis: str = "Y",
    cap_start: bool = True,
    cap_end: bool = True,
) -> None:
    """Loft a closed profile across sections `(pos_along_axis, c1, c2, r1, r2)`."""
    tmp = bmesh.new()
    rings: list[list[Any]] = []
    for pos, c1, c2, r1, r2 in sections:
        ring: list[Any] = []
        for px, py in profile_pts:
            if axis == "Y":
                co = (c1 + px * r1, pos, c2 + py * r2)
            elif axis == "Z":
                co = (c1 + px * r1, c2 + py * r2, pos)
            else:
                co = (pos, c1 + px * r1, c2 + py * r2)
            ring.append(tmp.verts.new(co))
        rings.append(ring)

    n = len(profile_pts)
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for k in range(n):
            kn = (k + 1) % n
            tmp.faces.new((r0[k], r0[kn], r1[kn], r1[k]))

    if cap_start:
        pos0, c1_0, c2_0, _, _ = sections[0]
        c0 = (
            tmp.verts.new((c1_0, pos0, c2_0))
            if axis == "Y"
            else tmp.verts.new((c1_0, c2_0, pos0))
            if axis == "Z"
            else tmp.verts.new((pos0, c1_0, c2_0))
        )
        for k in range(n):
            kn = (k + 1) % n
            tmp.faces.new((c0, rings[0][kn], rings[0][k]))

    if cap_end:
        pos1, c1_1, c2_1, _, _ = sections[-1]
        c1v = (
            tmp.verts.new((c1_1, pos1, c2_1))
            if axis == "Y"
            else tmp.verts.new((c1_1, c2_1, pos1))
            if axis == "Z"
            else tmp.verts.new((pos1, c1_1, c2_1))
        )
        for k in range(n):
            kn = (k + 1) % n
            tmp.faces.new((c1v, rings[-1][k], rings[-1][kn]))

    merge_tmp(bm, tmp)


def add_sculpted_flame(
    bm: bmesh.types.BMesh,
    base_pos: tuple[float, float, float],
    tip_pos: tuple[float, float, float],
    base_r: float,
    belly_r: float,
    curl_xy: tuple[float, float] = (0.0, 0.0),
    *,
    segments: int = 10,
    rings_count: int = 7,
    phase: float = 0.0,
) -> None:
    """Create a sinuous teardrop flame tongue curling gently upward."""
    p0 = Vector(base_pos)
    p1 = Vector(tip_pos)
    tmp = bmesh.new()
    rings: list[list[Any]] = []

    for i in range(rings_count):
        t = i / float(rings_count - 1)
        # Teardrop envelope: swells quickly at base, tapers sinuously to razor flame tip
        if t < 0.25:
            rad = base_r + (belly_r - base_r) * math.sin((t / 0.25) * math.pi * 0.5)
        else:
            u = (t - 0.25) / 0.75
            rad = max(0.0022, belly_r * ((1.0 - u) ** 1.38))

        sway = math.sin(t * math.pi * 1.45 + phase) * (t * 0.65)
        cx = p0.x + (p1.x - p0.x) * t + curl_xy[0] * sway
        cy = p0.y + (p1.y - p0.y) * t + curl_xy[1] * sway
        cz = p0.z + (p1.z - p0.z) * t

        ring: list[Any] = []
        for s in range(segments):
            ang = (s / float(segments)) * math.tau
            flute = 1.0 + 0.14 * math.sin(ang * 3.0 + t * 2.4 + phase) * (1.0 - t * 0.5)
            ring.append(
                tmp.verts.new(
                    (cx + math.cos(ang) * rad * flute, cy + math.sin(ang) * rad * flute, cz)
                )
            )
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(segments):
            sn = (s + 1) % segments
            tmp.faces.new((r0[s], r0[sn], r1[sn], r1[s]))

    c_bot = tmp.verts.new((p0.x, p0.y, p0.z - base_r * 0.25))
    for s in range(segments):
        sn = (s + 1) % segments
        tmp.faces.new((c_bot, rings[0][sn], rings[0][s]))
    c_top = tmp.verts.new((p1.x + curl_xy[0] * 0.2, p1.y + curl_xy[1] * 0.2, p1.z + 0.006))
    for s in range(segments):
        sn = (s + 1) % segments
        tmp.faces.new((c_top, rings[-1][s], rings[-1][sn]))

    merge_tmp(bm, tmp)


# ---------------------------------------------------------------------------
# 1. STONE PICK (pivot: preserve, targetHeight: 0.56, maxTri: 2400, maxMat: 4)
# ---------------------------------------------------------------------------
def build_stone_pick(bpy: Any) -> None:
    """Primitive Primal Survival Stone Pick: grip near (0,0,0), total height 0.56m, flint blade pointing -Y."""
    mat_wood = make_bark_pbr(
        bpy, "PickHandleWood", "#825836", "#4A2E18", style="cedar", roughness=0.78, bump=0.84, seed=101, size=256
    )
    mat_lash = make_leather_pbr(
        bpy, "PickRawhideLash", "#CCA670", "#EAD4A6", roughness=0.76, bump=0.72, seed=102, size=256
    )
    mat_flint = make_rock_pbr(
        bpy, "PickFlintSlate", "#6E7882", "#9CA8B2", roughness=0.60, bump=0.92, seed=103, size=256
    )
    mat_edge = make_rock_pbr(
        bpy, "PickFlintEdge", "#A4B0BA", "#D8E2EA", roughness=0.44, bump=0.68, seed=104, size=256
    )

    bm_wood = bmesh.new()
    bm_lash = bmesh.new()
    bm_flint = bmesh.new()
    bm_edge = bmesh.new()

    # 1. Smooth grain-textured crooked hardwood handle (grip centered at z=0)
    handle_pts = [
        ((0.0, 0.017, -0.142), 0.025, 0.030),
        ((0.0, 0.009, -0.075), 0.021, 0.025),
        ((0.0, 0.003, 0.000), 0.020, 0.024),
        ((0.0, 0.000, 0.110), 0.021, 0.025),
        ((0.0, -0.008, 0.225), 0.023, 0.027),
        ((0.0, -0.009, 0.315), 0.026, 0.030),
        ((0.0, -0.004, 0.408), 0.029, 0.033),
    ]
    add_smooth_tube(bm_wood, handle_pts, segments=12, cap_start=True, cap_end=True, dome_cap=True)

    # 2. Braided leather grip wraps & contoured X-lashing straps securing the flint head
    add_grip_wraps(
        bm_lash,
        lambda z: (0.0, 0.004 - (z + 0.06) * 0.03, z),
        -0.068,
        0.064,
        5,
        0.0235,
        0.0275,
        tilt=0.18,
        segments=12,
    )
    # Tight neck collar right beneath the flint pick head
    add_grip_wraps(
        bm_lash,
        lambda z: (0.0, -0.008, z),
        0.265,
        0.316,
        3,
        0.031,
        0.035,
        tilt=0.10,
        segments=12,
    )
    # Contoured X-lashing straps hugging the curved haft & stone blade cleanly
    add_lash_loop(bm_lash, (0.0, -0.004, 0.356), 0.044, 0.064, 0.014, (0.62, 0.0, 0.0), major_segs=14, minor_segs=6)
    add_lash_loop(bm_lash, (0.0, -0.004, 0.356), 0.044, 0.064, 0.014, (-0.62, 0.0, 0.0), major_segs=14, minor_segs=6)
    add_lash_loop(bm_lash, (0.0, -0.004, 0.356), 0.043, 0.056, 0.011, (0.0, 0.14, 0.0), major_segs=14, minor_segs=6)
    # Side tie knot
    add_blob(bm_lash, (-0.046, -0.005, 0.356), (0.014, 0.016, 0.018), (0.2, 0.3, 0.2), subdivisions=1)

    # 3. Sculpted chipped dark flint pick blade pointing forward (-Y) with subtle downward curve
    flint_prof = [
        (0.0, 1.0),
        (0.72, 0.58),
        (1.0, 0.0),
        (0.72, -0.58),
        (0.0, -1.0),
        (-0.72, -0.58),
        (-1.0, 0.0),
        (-0.72, 0.58),
    ]
    blade_sections = [
        (0.115, 0.0, 0.354, 0.018, 0.022),
        (0.060, 0.0, 0.360, 0.033, 0.044),
        (-0.015, 0.0, 0.361, 0.038, 0.049),
        (-0.095, 0.0, 0.352, 0.032, 0.040),
        (-0.180, 0.0, 0.330, 0.021, 0.027),
        (-0.245, 0.0, 0.308, 0.011, 0.015),
        (-0.285, 0.0, 0.292, 0.004, 0.005),
    ]
    add_lofted_sections(bm_flint, blade_sections, flint_prof, axis="Y")

    # 4. Bright knapped flint cutting spine & rear poll chip facets
    edge_prof = [(0.0, 1.0), (1.0, 0.0), (0.0, -1.0), (-1.0, 0.0)]
    edge_sections = [
        (-0.095, 0.0, 0.348, 0.016, 0.026),
        (-0.175, 0.0, 0.326, 0.013, 0.020),
        (-0.242, 0.0, 0.305, 0.008, 0.012),
        (-0.284, 0.0, 0.291, 0.003, 0.004),
    ]
    add_lofted_sections(bm_edge, edge_sections, edge_prof, axis="Y")
    poll_sections = [
        (0.114, 0.0, 0.354, 0.019, 0.023),
        (0.082, 0.0, 0.358, 0.025, 0.032),
        (0.055, 0.0, 0.360, 0.018, 0.024),
    ]
    add_lofted_sections(bm_edge, poll_sections, edge_prof, axis="Y")

    finalize_mesh(
        bpy, "PickHandle", bm_wood, mat_wood,
        uv_mode="cyl", uv_axis="Z", uv_su=1.5, uv_sv=2.5,
        crease_angle=48.0, disp_amp=0.0018, disp_freq=14.0, disp_seed=11,
    )
    finalize_mesh(
        bpy, "PickLashing", bm_lash, mat_lash,
        uv_mode="box", uv_scale=6.5, crease_angle=52.0,
    )
    finalize_mesh(
        bpy, "PickFlintBlade", bm_flint, mat_flint,
        uv_mode="box", uv_scale=5.5, subdiv=1, crease_angle=40.0,
        disp_amp=0.0032, disp_freq=22.0, disp_seed=13,
    )
    finalize_mesh(
        bpy, "PickFlintEdge", bm_edge, mat_edge,
        uv_mode="box", uv_scale=6.5, bevel_width=0.0018, crease_angle=38.0,
    )


# ---------------------------------------------------------------------------
# 2. STONE HATCHET (pivot: preserve, targetHeight: 0.54, maxTri: 2400, maxMat: 4)
# ---------------------------------------------------------------------------
def build_stone_hatchet(bpy: Any) -> None:
    """Chipped wedge stone axe blade lashed securely inside a split hardwood haft, facing -Y."""
    mat_wood = make_bark_pbr(
        bpy, "HatchetWoodHaft", "#845A36", "#4A2E18", style="cedar", roughness=0.78, bump=0.84, seed=201, size=256
    )
    mat_lash = make_leather_pbr(
        bpy, "HatchetRawhide", "#CBA670", "#EAD4A6", roughness=0.76, bump=0.72, seed=202, size=256
    )
    mat_stone = make_rock_pbr(
        bpy, "HatchetFlintBody", "#6C7680", "#9AA5B0", roughness=0.60, bump=0.92, seed=203, size=256
    )
    mat_edge = make_rock_pbr(
        bpy, "HatchetKnappedEdge", "#A7B2BC", "#DAE4EC", roughness=0.44, bump=0.68, seed=204, size=256
    )

    bm_wood = bmesh.new()
    bm_lash = bmesh.new()
    bm_stone = bmesh.new()
    bm_edge = bmesh.new()

    # 1. Ergonomic S-curved hardwood haft with grip near (0,0,0) + contoured split cheeks
    haft_pts = [
        ((0.0, 0.023, -0.140), 0.025, 0.032),
        ((0.0, 0.011, -0.068), 0.021, 0.026),
        ((0.0, 0.004, 0.005), 0.020, 0.025),
        ((0.0, 0.000, 0.115), 0.022, 0.028),
        ((0.0, -0.007, 0.245), 0.027, 0.032),
    ]
    add_smooth_tube(bm_wood, haft_pts, segments=12, cap_start=True, cap_end=True, dome_cap=True)

    # Split wooden cheeks clasping left & right sides of the flint axe head smoothly
    for sx in (-1.0, 1.0):
        cheek_pts = [
            ((sx * 0.018, -0.006, 0.235), 0.013, 0.032),
            ((sx * 0.029, -0.006, 0.312), 0.012, 0.034),
            ((sx * 0.024, -0.005, 0.402), 0.011, 0.028),
        ]
        add_smooth_tube(bm_wood, cheek_pts, segments=10, cap_start=True, cap_end=True, dome_cap=True)

    # 2. Rawhide hand-grip wrap + heavy collar + contoured X-lashing binding the split haft & stone head
    add_grip_wraps(
        bm_lash,
        lambda z: (0.0, 0.005 - (z + 0.05) * 0.04, z),
        -0.068,
        0.064,
        5,
        0.0235,
        0.0285,
        tilt=0.16,
        segments=12,
    )
    add_grip_wraps(
        bm_lash,
        lambda z: (0.0, -0.007, z),
        0.222,
        0.270,
        3,
        0.032,
        0.037,
        tilt=0.10,
        segments=12,
    )
    add_lash_loop(bm_lash, (0.0, -0.006, 0.332), 0.044, 0.070, 0.014, (0.58, 0.0, 0.0), major_segs=14, minor_segs=6)
    add_lash_loop(bm_lash, (0.0, -0.006, 0.332), 0.044, 0.070, 0.014, (-0.58, 0.0, 0.0), major_segs=14, minor_segs=6)
    add_lash_loop(bm_lash, (0.0, -0.006, 0.394), 0.036, 0.036, 0.012, (0.0, 0.0, 0.0), major_segs=14, minor_segs=6)

    # 3. Broad vertical wedge-shaped chipped flint axe head facing forward (-Y)
    hex_prof = [
        (0.0, 1.0),
        (0.80, 0.68),
        (1.0, 0.0),
        (0.80, -0.68),
        (0.0, -1.0),
        (-0.80, -0.68),
        (-1.0, 0.0),
        (-0.80, 0.68),
    ]
    head_sections = [
        (0.068, 0.0, 0.330, 0.020, 0.045),
        (0.015, 0.0, 0.332, 0.028, 0.056),
        (-0.055, 0.0, 0.332, 0.025, 0.074),
        (-0.130, 0.0, 0.330, 0.016, 0.095),
        (-0.172, 0.0, 0.328, 0.008, 0.104),
        (-0.188, 0.0, 0.328, 0.003, 0.096),
    ]
    add_lofted_sections(bm_stone, head_sections, hex_prof, axis="Y")

    # 4. Curved knapped flint cutting bevel along the sweeping front bit (matches hex_prof arc cleanly)
    bit_sections = [
        (-0.148, 0.0, 0.329, 0.0135, 0.096),
        (-0.174, 0.0, 0.328, 0.0095, 0.105),
        (-0.192, 0.0, 0.328, 0.0032, 0.097),
    ]
    add_lofted_sections(bm_edge, bit_sections, hex_prof, axis="Y")

    finalize_mesh(
        bpy, "HatchetHandle", bm_wood, mat_wood,
        uv_mode="cyl", uv_axis="Z", uv_su=1.5, uv_sv=2.5,
        crease_angle=48.0, disp_amp=0.0016, disp_freq=14.0, disp_seed=21,
    )
    finalize_mesh(
        bpy, "HatchetLashing", bm_lash, mat_lash,
        uv_mode="box", uv_scale=6.5, crease_angle=52.0,
    )
    finalize_mesh(
        bpy, "HatchetFlintHead", bm_stone, mat_stone,
        uv_mode="box", uv_scale=5.5, subdiv=1, crease_angle=42.0,
        disp_amp=0.0030, disp_freq=22.0, disp_seed=23,
    )
    finalize_mesh(
        bpy, "HatchetFlintEdge", bm_edge, mat_edge,
        uv_mode="box", uv_scale=6.5, crease_angle=38.0,
    )


# ---------------------------------------------------------------------------
# 3. WOODEN SPEAR (pivot: preserve, targetMaxExtent: 1.38, maxTri: 2400, maxMat: 4)
# ---------------------------------------------------------------------------
def build_wooden_spear(bpy: Any) -> None:
    """Tapered cedar spear pointing forward (-Y) with leather grip & beveled fire-hardened spearhead."""
    mat_shaft = make_bark_pbr(
        bpy, "SpearShaftWood", "#8B603A", "#4D3018", style="cedar", roughness=0.72, bump=0.76, seed=501, size=256
    )
    mat_cord = make_leather_pbr(
        bpy, "SpearCordWrap", "#CCA670", "#EAD4A6", roughness=0.76, bump=0.72, seed=502, size=256
    )
    mat_flint = make_rock_pbr(
        bpy, "SpearFlintHead", "#646E78", "#98A4B0", roughness=0.56, bump=0.86, seed=503, size=256
    )
    mat_edge = make_rock_pbr(
        bpy, "SpearFlintEdge", "#AAB6C2", "#DCE6EE", roughness=0.42, bump=0.64, seed=504, size=256
    )

    bm_shaft = bmesh.new()
    bm_cord = bmesh.new()
    bm_flint = bmesh.new()
    bm_edge = bmesh.new()

    # 1. Smooth tapered cedar shaft oriented forward along -Y (grip at (0,0,0), butt +0.46, socket -0.68)
    shaft_pts = [
        ((0.0, 0.455, 0.0), 0.016),
        ((0.0, 0.220, 0.002), 0.020),
        ((0.0, 0.000, 0.000), 0.0215),
        ((0.0, -0.240, -0.002), 0.021),
        ((0.0, -0.480, 0.000), 0.020),
        ((0.0, -0.620, 0.000), 0.022),  # slight swell at spearhead socket
        ((0.0, -0.688, 0.000), 0.017),
    ]
    add_smooth_tube(bm_shaft, shaft_pts, segments=14, cap_start=True, cap_end=True, dome_cap=True)

    # 2. Contoured leather hand-grip spiral around y = -0.09 .. +0.09 & braided spearhead binding
    add_grip_wraps(
        bm_cord,
        lambda y: (0.0, y, 0.0),
        -0.095,
        0.095,
        6,
        0.0248,
        0.0248,
        axis="Y",
        tilt=0.18,
        segments=12,
    )
    add_grip_wraps(
        bm_cord,
        lambda y: (0.0, y, 0.0),
        -0.705,
        -0.595,
        5,
        0.0245,
        0.0245,
        axis="Y",
        tilt=0.12,
        segments=12,
    )
    # Crisscrossed binding straps locking the spearhead tang
    add_lash_loop(bm_cord, (0.0, -0.692, 0.0), 0.028, 0.032, 0.008, (math.pi * 0.5, 0.0, 0.52), major_segs=14, minor_segs=6)
    add_lash_loop(bm_cord, (0.0, -0.692, 0.0), 0.028, 0.032, 0.008, (math.pi * 0.5, 0.0, -0.52), major_segs=14, minor_segs=6)

    # 3. Sculpted beveled leaf-shaped spearhead pointing along -Y (y = -0.66 .. -0.925)
    leaf_prof = [
        (1.0, 0.0),
        (0.62, 0.58),
        (0.0, 1.0),
        (-0.62, 0.58),
        (-1.0, 0.0),
        (-0.62, -0.58),
        (0.0, -1.0),
        (0.62, -0.58),
    ]
    tip_sections = [
        (-0.665, 0.0, 0.0, 0.017, 0.012),
        (-0.715, 0.0, 0.0, 0.046, 0.017),  # broad barbed shoulders
        (-0.755, 0.0, 0.0, 0.042, 0.015),
        (-0.810, 0.0, 0.0, 0.031, 0.012),
        (-0.870, 0.0, 0.0, 0.017, 0.007),
        (-0.925, 0.0, 0.0, 0.003, 0.003),  # sharp needle tip
    ]
    add_lofted_sections(bm_flint, tip_sections, leaf_prof, axis="Y")

    # 4. Crisp beveled cutting edge ridge along spearhead shoulders & tip
    edge_prof = [(1.0, 0.0), (0.0, 1.0), (-1.0, 0.0), (0.0, -1.0)]
    edge_sections = [
        (-0.720, 0.0, 0.0, 0.047, 0.008),
        (-0.785, 0.0, 0.0, 0.036, 0.007),
        (-0.855, 0.0, 0.0, 0.020, 0.005),
        (-0.924, 0.0, 0.0, 0.003, 0.0025),
    ]
    add_lofted_sections(bm_edge, edge_sections, edge_prof, axis="Y")

    finalize_mesh(
        bpy, "SpearShaft", bm_shaft, mat_shaft,
        uv_mode="cyl", uv_axis="Y", uv_su=1.4, uv_sv=4.0,
        crease_angle=48.0, disp_amp=0.0010, disp_freq=10.0, disp_seed=51,
    )
    finalize_mesh(
        bpy, "SpearCordBinding", bm_cord, mat_cord,
        uv_mode="box", uv_scale=6.5, crease_angle=52.0,
    )
    finalize_mesh(
        bpy, "SpearFlintHead", bm_flint, mat_flint,
        uv_mode="box", uv_scale=6.0, subdiv=1, crease_angle=38.0,
        disp_amp=0.0020, disp_freq=24.0, disp_seed=53,
    )
    finalize_mesh(
        bpy, "SpearFlintEdge", bm_edge, mat_edge,
        uv_mode="box", uv_scale=7.0, crease_angle=36.0,
    )


# ---------------------------------------------------------------------------
# 4. WOODEN CLUB (pivot: preserve, targetHeight: 0.56, maxTri: 2400, maxMat: 4)
# ---------------------------------------------------------------------------
def build_wooden_club(bpy: Any) -> None:
    """Organic knotted hardwood Primal Survival bludgeon with rawhide grip wrap & weathered bone knockout studs."""
    mat_wood = make_bark_pbr(
        bpy, "ClubHardwood", "#805430", "#462A15", style="cedar", roughness=0.76, bump=0.84, seed=601, size=256
    )
    mat_knot = make_bark_pbr(
        bpy, "ClubBarkKnot", "#56341B", "#2A1508", style="cedar", roughness=0.82, bump=0.90, seed=602, size=256
    )
    mat_grip = make_leather_pbr(
        bpy, "ClubRawhideGrip", "#C8A36D", "#E8D2A4", roughness=0.76, bump=0.72, seed=603, size=256
    )
    mat_stud = make_dino_armor_pbr(
        bpy, "ClubBoneStuds", "#D8CCB0", "#F4ECE0", roughness=0.46, bump=0.72, seed=604, size=256
    )

    bm_wood = bmesh.new()
    bm_knot = bmesh.new()
    bm_grip = bmesh.new()
    bm_stud = bmesh.new()

    # 1. Smooth organically swelling hardwood club body (grip near z=0, heavy head z=+0.24..+0.42)
    club_pts = [
        ((0.0, 0.008, -0.138), 0.027, 0.029),
        ((0.0, 0.003, -0.055), 0.021, 0.022),
        ((0.0, 0.000, 0.050), 0.023, 0.024),
        ((0.0, -0.004, 0.145), 0.032, 0.034),
        ((0.0, -0.009, 0.235), 0.048, 0.051),
        ((0.0, -0.013, 0.315), 0.063, 0.066),
        ((0.0, -0.014, 0.382), 0.056, 0.058),
        ((0.0, -0.011, 0.422), 0.032, 0.034),
    ]
    add_smooth_tube(bm_wood, club_pts, segments=14, cap_start=True, cap_end=True, dome_cap=True)

    # 2. Contoured rawhide handle wrap, stitched wrist lanyard loop & heavy reinforcing collar band
    add_grip_wraps(
        bm_grip,
        lambda z: (0.0, 0.003 - (z + 0.06) * 0.025, z),
        -0.080,
        0.072,
        6,
        0.0255,
        0.0265,
        tilt=0.16,
        segments=12,
    )
    # Wrist lanyard cord loop tucked neatly at pommel rear
    lanyard_pts = [
        ((0.0, 0.014, -0.118), 0.0085),
        ((0.0, 0.036, -0.134), 0.0078),
        ((0.0, 0.044, -0.116), 0.0075),
        ((0.0, 0.022, -0.104), 0.0082),
    ]
    add_smooth_tube(bm_grip, lanyard_pts, segments=8, cap_start=True, cap_end=True, dome_cap=False)
    # Heavy rawhide collar ringing the lower club head
    add_grip_wraps(
        bm_grip,
        lambda z: (0.0, -0.010, z),
        0.228,
        0.270,
        2,
        0.055,
        0.057,
        tilt=0.06,
        segments=14,
    )

    # 3. Gnarled root-burl wood knots protruding organically from the heavy bludgeon head
    knots = [
        ((0.045, -0.036, 0.318), (0.028, 0.027, 0.036), (0.2, 0.3, -0.4)),
        ((-0.046, -0.025, 0.276), (0.026, 0.024, 0.032), (-0.2, -0.2, 0.5)),
        ((0.018, 0.036, 0.348), (0.026, 0.028, 0.034), (0.3, -0.2, 0.1)),
        ((-0.024, -0.056, 0.368), (0.024, 0.025, 0.028), (-0.3, 0.2, -0.2)),
        ((0.028, -0.045, 0.392), (0.020, 0.021, 0.024), (0.2, 0.1, 0.4)),
    ]
    for loc, sc, rot in knots:
        add_blob(bm_knot, loc, sc, rot, subdivisions=2)

    # 4. Sculpted tapered bone knockout studs ringing the impact zone (2 staggered tiers)
    for i in range(6):
        ang = (i / 6.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        p_in = (ca * 0.052, -0.013 + sa * 0.052, 0.340)
        p_mid = (ca * 0.068, -0.013 + sa * 0.068, 0.343)
        p_tip = (ca * 0.077, -0.013 + sa * 0.077, 0.346)
        add_smooth_tube(bm_stud, [(p_in, 0.0145), (p_mid, 0.010), (p_tip, 0.004)], segments=8, cap_start=False, cap_end=True, dome_cap=True)
    for i in range(4):
        ang = (i / 4.0) * math.tau + math.pi * 0.25
        ca, sa = math.cos(ang), math.sin(ang)
        p_in = (ca * 0.042, -0.013 + sa * 0.042, 0.388)
        p_tip = (ca * 0.062, -0.013 + sa * 0.062, 0.398)
        add_smooth_tube(bm_stud, [(p_in, 0.012), (p_tip, 0.004)], segments=8, cap_start=False, cap_end=True, dome_cap=True)

    finalize_mesh(
        bpy, "ClubBody", bm_wood, mat_wood,
        uv_mode="cyl", uv_axis="Z", uv_su=1.6, uv_sv=2.4,
        crease_angle=52.0, disp_amp=0.0032, disp_freq=16.0, disp_seed=61,
    )
    finalize_mesh(
        bpy, "ClubKnots", bm_knot, mat_knot,
        uv_mode="box", uv_scale=6.5, crease_angle=56.0,
        disp_amp=0.0030, disp_freq=22.0, disp_seed=62,
    )
    finalize_mesh(
        bpy, "ClubGrip", bm_grip, mat_grip,
        uv_mode="box", uv_scale=6.5, crease_angle=52.0,
    )
    finalize_mesh(
        bpy, "ClubStuds", bm_stud, mat_stud,
        uv_mode="box", uv_scale=8.0, crease_angle=44.0,
    )


# ---------------------------------------------------------------------------
# 5. SLINGSHOT (pivot: preserve, targetHeight: 0.36, maxTri: 2600, maxMat: 4)
# ---------------------------------------------------------------------------
def build_slingshot(bpy: Any) -> None:
    """Smooth Y-forked hardwood Slingshot with sinew bands, stitched leather pouch & river stone."""
    mat_wood = make_bark_pbr(
        bpy, "SlingForkWood", "#845A36", "#4B2F18", style="cedar", roughness=0.76, bump=0.80, seed=701, size=256
    )
    mat_leather = make_leather_pbr(
        bpy, "SlingLeather", "#BA8C54", "#EAD2A2", roughness=0.70, bump=0.74, seed=702, size=256
    )
    mat_band = make_leather_pbr(
        bpy, "SlingRubberHide", "#5C3E28", "#8D6444", roughness=0.62, bump=0.68, seed=703, size=256
    )
    mat_stone = make_rock_pbr(
        bpy, "SlingRiverStone", "#8A929A", "#B8C2CA", roughness=0.56, bump=0.80, seed=704, size=256
    )

    bm_wood = bmesh.new()
    bm_leather = bmesh.new()
    bm_band = bmesh.new()
    bm_stone = bmesh.new()

    # 1. Smooth sculpted Y-forked hardwood branch (grip centered at z=0, prongs rising to z=+0.235)
    stem_pts = [
        ((0.0, 0.008, -0.118), 0.022, 0.024),
        ((0.0, 0.002, -0.040), 0.019, 0.021),
        ((0.0, 0.000, 0.032), 0.021, 0.022),
        ((0.0, -0.002, 0.068), 0.026, 0.023),
    ]
    add_smooth_tube(bm_wood, stem_pts, segments=12, cap_start=True, cap_end=True, dome_cap=True)

    # Twin gracefully curving fork prongs branching smoothly out of the crotch
    for sx in (-1.0, 1.0):
        prong_pts = [
            ((sx * 0.008, -0.002, 0.056), 0.020),
            ((sx * 0.044, -0.006, 0.102), 0.0185),
            ((sx * 0.072, -0.009, 0.158), 0.0165),
            ((sx * 0.086, -0.011, 0.212), 0.0155),
            ((sx * 0.088, -0.012, 0.236), 0.0145),
        ]
        add_smooth_tube(bm_wood, prong_pts, segments=12, cap_start=False, cap_end=True, dome_cap=True)

        # Rawhide collar tying each elastic sinew band securely onto the fork tip
        add_grip_wraps(
            bm_leather,
            lambda z, side=sx: (side * 0.087, -0.0115, z),
            0.200,
            0.230,
            3,
            0.0185,
            0.0185,
            tilt=0.10,
            segments=10,
        )

        # Smooth taut flat-oval elastic sinew band pulling back (+Y) to the leather pouch
        band_pts = [
            ((sx * 0.088, -0.006, 0.216), 0.0055, 0.0105),
            ((sx * 0.062, 0.056, 0.210), 0.0048, 0.0095),
            ((sx * 0.029, 0.136, 0.202), 0.0050, 0.0100),
        ]
        add_smooth_tube(bm_band, band_pts, segments=10, cap_start=True, cap_end=True, dome_cap=False)

    # 2. Stitched leather grip wraps around handle
    add_grip_wraps(
        bm_leather,
        lambda z: (0.0, 0.002 - z * 0.04, z),
        -0.075,
        0.042,
        4,
        0.023,
        0.0245,
        tilt=0.16,
        segments=12,
    )

    # 3. Sculpted cupped C-profile stitched leather pouch cradling the river stone
    pouch_pts = [
        ((-0.032, 0.134, 0.202), 0.006, 0.026),
        ((-0.018, 0.150, 0.202), 0.0065, 0.029),
        ((0.000, 0.156, 0.202), 0.007, 0.031),
        ((0.018, 0.150, 0.202), 0.0065, 0.029),
        ((0.032, 0.134, 0.202), 0.006, 0.026),
    ]
    add_smooth_tube(bm_leather, pouch_pts, segments=10, cap_start=True, cap_end=True, dome_cap=True)

    # 4. Smooth water-worn river stone resting snugly inside the cupped leather pouch
    add_blob(bm_stone, (0.0, 0.126, 0.203), (0.025, 0.027, 0.023), (0.15, -0.1, 0.2), subdivisions=2)

    finalize_mesh(
        bpy, "SlingshotFrame", bm_wood, mat_wood,
        uv_mode="cyl", uv_axis="Z", uv_su=1.6, uv_sv=2.2,
        crease_angle=50.0, disp_amp=0.0014, disp_freq=18.0, disp_seed=71,
    )
    finalize_mesh(
        bpy, "SlingshotLeather", bm_leather, mat_leather,
        uv_mode="box", uv_scale=7.5, crease_angle=52.0,
    )
    finalize_mesh(
        bpy, "SlingshotBands", bm_band, mat_band,
        uv_mode="cyl", uv_axis="Y", uv_su=1.2, uv_sv=3.0, crease_angle=52.0,
    )
    finalize_mesh(
        bpy, "SlingshotStone", bm_stone, mat_stone,
        uv_mode="box", uv_scale=8.5, crease_angle=56.0,
        disp_amp=0.0018, disp_freq=28.0, disp_seed=74,
    )


# ---------------------------------------------------------------------------
# 6. TRANQ BOW (pivot: preserve, targetHeight: 0.86, maxTri: 3200, maxMat: 5)
# ---------------------------------------------------------------------------
def build_tranq_bow(bpy: Any) -> None:
    """Laminated cedar recurve bow with leather grip, taut bowstring & glowing emerald tranq arrow."""
    mat_cedar = make_bark_pbr(
        bpy, "BowCedarWood", "#925A34", "#542E16", style="cedar", roughness=0.64, bump=0.72, seed=801, size=512
    )
    mat_grip = make_leather_pbr(
        bpy, "BowLeatherGrip", "#C69E66", "#EAD4A6", roughness=0.72, bump=0.72, seed=802, size=256
    )
    mat_string = make_leather_pbr(
        bpy, "BowSinewString", "#DDD4BC", "#F4EEDB", roughness=0.74, bump=0.52, seed=803, size=256
    )
    mat_fletch = make_dino_feather_pbr(
        bpy, "BowArrowFletch", "#D94836", "#F6A254", roughness=0.64, bump=0.68, seed=804, size=256
    )
    mat_tranq = make_emissive_crystal_pbr(
        bpy, "BowTranqTipGreen", "#44F458", strength=2.4, roughness=0.16, seed=805, size=256
    )

    bm_cedar = bmesh.new()
    bm_grip = bmesh.new()
    bm_string = bmesh.new()
    bm_fletch = bmesh.new()
    bm_tranq = bmesh.new()

    # 1. Single continuous smooth curved laminated cedar recurve bow (z = -0.43 .. +0.43, grip at 0)
    # Note: oval section flattens front-to-back along limb curves like a real laminated recurve bow
    bow_spline = [
        ((0.0, 0.106, -0.430), 0.0085, 0.0075),
        ((0.0, 0.126, -0.355), 0.0125, 0.0095),
        ((0.0, 0.095, -0.280), 0.0155, 0.0105),
        ((0.0, 0.052, -0.200), 0.0175, 0.0115),
        ((0.0, 0.016, -0.115), 0.0195, 0.0145),
        ((0.0, 0.000, -0.055), 0.0185, 0.0205),
        ((0.0, 0.000, 0.000), 0.0175, 0.0215),
        ((0.0, 0.000, 0.055), 0.0185, 0.0205),
        ((0.0, 0.016, 0.115), 0.0195, 0.0145),
        ((0.0, 0.052, 0.200), 0.0175, 0.0115),
        ((0.0, 0.095, 0.280), 0.0155, 0.0105),
        ((0.0, 0.126, 0.355), 0.0125, 0.0095),
        ((0.0, 0.106, 0.430), 0.0085, 0.0075),
    ]
    add_smooth_tube(bm_cedar, bow_spline, segments=12, cap_start=True, cap_end=True, dome_cap=True)

    # Leather handle grip wrap around riser + arrow shelf pad + limb-tip bindings
    add_grip_wraps(
        bm_grip,
        lambda z: (0.0, 0.001, z),
        -0.072,
        0.072,
        5,
        0.0205,
        0.0245,
        tilt=0.14,
        segments=12,
    )
    for sz in (-0.392, 0.392):
        add_grip_wraps(
            bm_grip,
            lambda z: (0.0, 0.116, z),
            sz - 0.018,
            sz + 0.018,
            2,
            0.0135,
            0.0115,
            tilt=0.06,
            segments=10,
        )

    # 2. Taut drawn bowstring pulled subtly back at the nock point (y = +0.195, z = +0.025)
    string_pts = [
        ((0.0, 0.110, 0.422), 0.0042),
        ((0.0, 0.154, 0.220), 0.0040),
        ((0.0, 0.195, 0.025), 0.0056),  # nock serving bulge
        ((0.0, 0.154, -0.198), 0.0040),
        ((0.0, 0.110, -0.422), 0.0042),
    ]
    add_smooth_tube(bm_string, string_pts, segments=8, cap_start=True, cap_end=True, dome_cap=False)

    # 3. Knocked Sedative Arrow resting slightly left of riser, pointing forward along -Y!
    arrow_x = -0.022
    arrow_z = 0.025
    add_smooth_tube(
        bm_cedar,
        [
            ((arrow_x, 0.198, arrow_z), 0.0072),
            ((arrow_x, -0.050, arrow_z), 0.0074),
            ((arrow_x, -0.338, arrow_z), 0.0068),
        ],
        segments=10,
        cap_start=True,
        cap_end=True,
        dome_cap=False,
    )

    # 3 sculpted parabolic crimson-gold feather fletching vanes at rear of arrow
    vane_prof = [(1.0, 0.0), (0.0, 1.0), (-1.0, 0.0), (0.0, -1.0)]
    for i in range(3):
        ang = (i / 3.0) * math.tau + 0.4
        ca, sa = math.cos(ang), math.sin(ang)
        tmp_v = bmesh.new()
        # Swept parabolic feather silhouette along Y from 0.188 (rear) to 0.095 (front taper)
        vane_sections = [
            (0.186, 0.0, 0.008, 0.0022, 0.006),
            (0.168, 0.0, 0.019, 0.0025, 0.014),
            (0.138, 0.0, 0.018, 0.0022, 0.013),
            (0.102, 0.0, 0.009, 0.0018, 0.004),
        ]
        add_lofted_sections(tmp_v, vane_sections, vane_prof, axis="Y")
        rot_m = Matrix.Translation(Vector((arrow_x, 0.0, arrow_z))) @ Euler((0.0, ang, 0.0), "XYZ").to_matrix().to_4x4()
        bmesh.ops.transform(tmp_v, matrix=rot_m, verts=tmp_v.verts)
        merge_tmp(bm_fletch, tmp_v)

    # Tight leather binding collar behind the glowing Sedative arrowhead
    add_grip_wraps(
        bm_grip,
        lambda y: (arrow_x, y, arrow_z),
        -0.340,
        -0.302,
        3,
        0.0108,
        0.0108,
        axis="Y",
        tilt=0.10,
        segments=10,
    )

    # 4. Faceted glowing emerald-green Sedative crystal broadhead & swept barbs
    cryst_prof = [
        (1.0, 0.0),
        (0.55, 0.72),
        (0.0, 1.0),
        (-0.55, 0.72),
        (-1.0, 0.0),
        (-0.55, -0.72),
        (0.0, -1.0),
        (0.55, -0.72),
    ]
    cryst_sections = [
        (-0.332, arrow_x, arrow_z, 0.012, 0.010),
        (-0.356, arrow_x, arrow_z, 0.025, 0.013),  # wide barbed emerald crystal shoulder
        (-0.386, arrow_x, arrow_z, 0.018, 0.010),
        (-0.415, arrow_x, arrow_z, 0.008, 0.005),
        (-0.436, arrow_x, arrow_z, 0.002, 0.002),  # keen crystal needle point
    ]
    add_lofted_sections(bm_tranq, cryst_sections, cryst_prof, axis="Y")
    # Swept side Sedative crystal barb fins
    for sx in (-1.0, 1.0):
        add_smooth_tube(
            bm_tranq,
            [
                ((arrow_x + sx * 0.010, -0.362, arrow_z), 0.007, 0.004),
                ((arrow_x + sx * 0.026, -0.342, arrow_z), 0.005, 0.003),
                ((arrow_x + sx * 0.030, -0.330, arrow_z), 0.002, 0.002),
            ],
            segments=6,
            cap_start=False,
            cap_end=True,
            dome_cap=False,
        )

    finalize_mesh(
        bpy, "BowLimbs", bm_cedar, mat_cedar,
        uv_mode="cyl", uv_axis="Z", uv_su=1.6, uv_sv=3.2, crease_angle=50.0,
    )
    finalize_mesh(
        bpy, "BowGrip", bm_grip, mat_grip,
        uv_mode="box", uv_scale=7.0, crease_angle=52.0,
    )
    finalize_mesh(
        bpy, "BowString", bm_string, mat_string,
        uv_mode="cyl", uv_axis="Z", uv_su=1.0, uv_sv=4.0, crease_angle=55.0,
    )
    finalize_mesh(
        bpy, "BowFletching", bm_fletch, mat_fletch,
        uv_mode="box", uv_scale=8.5, crease_angle=44.0,
    )
    finalize_mesh(
        bpy, "BowTranqTip", bm_tranq, mat_tranq,
        uv_mode="box", uv_scale=9.0, bevel_width=0.0012, crease_angle=28.0,
    )


# ---------------------------------------------------------------------------
# 7. TORCH ITEM (pivot: preserve, targetHeight: 0.62, maxTri: 2800, maxMat: 5)
# ---------------------------------------------------------------------------
def build_torch_item(bpy: Any) -> None:
    """Gnarled wrapped cedar Primal Survival Torch with charred cup & exact TorchFlameOuter/TorchFlameInner."""
    mat_wood = make_bark_pbr(
        bpy, "TorchWoodShaft", "#784E2E", "#301B0E", style="cedar", roughness=0.80, bump=0.86, seed=901, size=256
    )
    mat_wrap = make_leather_pbr(
        bpy, "TorchLeatherWrap", "#B89660", "#E2CA98", roughness=0.76, bump=0.76, seed=902, size=256
    )
    mat_ember = make_emissive_crystal_pbr(
        bpy, "TorchEmberCoal", "#E84412", strength=1.8, roughness=0.45, seed=903, size=256
    )
    mat_flame_outer = make_flame_pbr(
        bpy, "TorchFlameOrange", "#E83E04", "#FFA018", strength=2.2, roughness=0.18, seed=904, size=256
    )
    mat_flame_inner = make_flame_pbr(
        bpy, "TorchFlameGold", "#FFBE1C", "#FFF69C", strength=2.9, roughness=0.12, seed=905, size=256
    )

    bm_wood = bmesh.new()
    bm_wrap = bmesh.new()
    bm_ember = bmesh.new()
    bm_outer = bmesh.new()
    bm_inner = bmesh.new()

    # 1. Gnarled cedar torch handle flaring smoothly into a charred timber ember cup
    torch_pts = [
        ((0.0, 0.004, -0.140), 0.025),
        ((0.0, 0.001, -0.040), 0.022),
        ((0.0, 0.000, 0.085), 0.024),
        ((0.0, -0.002, 0.205), 0.029),
        ((0.0, -0.002, 0.275), 0.046),
        ((0.0, 0.000, 0.345), 0.068),
        ((0.0, 0.000, 0.362), 0.062),  # charred rim lip
    ]
    add_smooth_tube(bm_wood, torch_pts, segments=14, cap_start=True, cap_end=True, dome_cap=True)

    # 4 gracefully curved retaining wood prongs clasping the ember cup
    for i in range(4):
        ang = (i / 4.0) * math.tau + math.pi * 0.25
        ca, sa = math.cos(ang), math.sin(ang)
        tip_z = 0.408 if i % 2 == 0 else 0.386
        prong_pts = [
            ((ca * 0.032, sa * 0.032, 0.215), 0.012),
            ((ca * 0.058, sa * 0.058, 0.305), 0.011),
            ((ca * 0.069, sa * 0.069, tip_z), 0.0075),
        ]
        add_smooth_tube(bm_wood, prong_pts, segments=8, cap_start=False, cap_end=True, dome_cap=True)

    # 2. Soaked cloth/leather oil wraps around handle grip & flared upper torch cup
    add_grip_wraps(
        bm_wrap,
        lambda z: (0.0, 0.001, z),
        -0.068,
        0.070,
        5,
        0.0265,
        0.0265,
        tilt=0.16,
        segments=12,
    )
    # Layered oil-soaked cloth collar hugging the flared upper basket
    for k in range(3):
        wz = 0.228 + k * 0.040
        r_band = 0.042 + k * 0.0135
        add_grip_wraps(
            bm_wrap,
            lambda z: (0.0, -0.001, z),
            wz,
            wz + 0.034,
            1,
            r_band,
            r_band,
            tilt=0.10,
            segments=14,
        )

    # 3. Sculpted craggy glowing charred ember core nestled inside the cup
    add_blob(bm_ember, (0.0, 0.0, 0.354), (0.057, 0.057, 0.040), subdivisions=2)

    # 4. Sculpted sinuous glowing flames — EXACT mesh names TorchFlameOuter & TorchFlameInner preserved!
    for i in range(5):
        ang = (i / 5.0) * math.tau + 0.35
        ca, sa = math.cos(ang), math.sin(ang)
        tip_h = 0.568 if i % 2 == 0 else 0.515
        add_sculpted_flame(
            bm_outer,
            (ca * 0.024, sa * 0.024, 0.358),
            (ca * 0.040, sa * 0.040, tip_h),
            base_r=0.028,
            belly_r=0.033,
            curl_xy=(ca * 0.016 - sa * 0.010, sa * 0.016 + ca * 0.010),
            segments=9,
            rings_count=6,
            phase=i * 1.25,
        )
    # Central luminous golden-white inner flame plume rising to z = 0.618
    add_sculpted_flame(
        bm_inner,
        (0.0, 0.0, 0.364),
        (0.004, -0.004, 0.615),
        base_r=0.034,
        belly_r=0.042,
        curl_xy=(0.012, -0.010),
        segments=12,
        rings_count=7,
        phase=0.4,
    )

    finalize_mesh(
        bpy, "TorchShaft", bm_wood, mat_wood,
        uv_mode="cyl", uv_axis="Z", uv_su=1.6, uv_sv=2.6,
        crease_angle=50.0, disp_amp=0.0022, disp_freq=18.0, disp_seed=91,
    )
    finalize_mesh(
        bpy, "TorchLeatherWrap", bm_wrap, mat_wrap,
        uv_mode="box", uv_scale=6.5, crease_angle=52.0,
    )
    finalize_mesh(
        bpy, "TorchEmbers", bm_ember, mat_ember,
        uv_mode="box", uv_scale=7.0, crease_angle=52.0,
        disp_amp=0.0045, disp_freq=28.0, disp_seed=93,
    )
    finalize_mesh(
        bpy, "TorchFlameOuter", bm_outer, mat_flame_outer,
        uv_mode="cyl", uv_axis="Z", uv_su=1.5, uv_sv=0.95, crease_angle=65.0,
    )
    finalize_mesh(
        bpy, "TorchFlameInner", bm_inner, mat_flame_inner,
        uv_mode="cyl", uv_axis="Z", uv_su=1.5, uv_sv=0.95, crease_angle=65.0,
    )


# ---------------------------------------------------------------------------
# 8. BOLA ITEM (pivot: preserve, targetHeight: 0.42, maxTri: 2600, maxMat: 4)
# ---------------------------------------------------------------------------
def build_bola_item(bpy: Any) -> None:
    """Braided leather cords & contoured stitched leather cradles holding sculpted river-stone weights."""
    mat_cord = make_leather_pbr(
        bpy, "BolaBraidedCord", "#CAA66E", "#EAD6A8", roughness=0.76, bump=0.78, seed=1001, size=256
    )
    mat_pouch = make_leather_pbr(
        bpy, "BolaLeatherPouch", "#805030", "#D8BA88", roughness=0.72, bump=0.76, seed=1002, size=256
    )
    mat_stone = make_rock_pbr(
        bpy, "BolaRiverStone", "#7D8790", "#B0BAC4", roughness=0.58, bump=0.84, seed=1003, size=256
    )
    mat_knot = make_leather_pbr(
        bpy, "BolaHideTie", "#563620", "#A07A54", roughness=0.76, bump=0.74, seed=1004, size=256
    )

    bm_cord = bmesh.new()
    bm_pouch = bmesh.new()
    bm_stone = bmesh.new()
    bm_knot = bmesh.new()

    # 1. Central hand-grip braided knot near (0, 0, +0.02) & smooth braided thumb/grip loop
    add_blob(bm_knot, (0.0, 0.0, 0.020), (0.028, 0.027, 0.025), (0.2, 0.1, 0.3), subdivisions=2)
    loop_pts = [
        ((0.000, 0.000, 0.020), 0.011),
        ((-0.026, 0.000, 0.044), 0.0105),
        ((-0.038, 0.000, 0.078), 0.0105),
        ((-0.024, 0.000, 0.114), 0.0105),
        ((0.000, 0.000, 0.122), 0.0105),
        ((0.024, 0.000, 0.114), 0.0105),
        ((0.038, 0.000, 0.078), 0.0105),
        ((0.026, 0.000, 0.044), 0.0105),
        ((0.000, 0.000, 0.020), 0.011),
    ]
    add_smooth_tube(bm_cord, loop_pts, segments=10, cap_start=False, cap_end=False, braid_amp=0.10, braid_freq=3.0)

    # 2. Twin braided cords swinging smoothly downward to contoured leather-cradled river stones
    stone_specs = [
        ((-0.115, -0.045, -0.222), (-0.045, -0.016, -0.068), (-0.088, -0.034, -0.145)),
        ((0.115, 0.035, -0.204), (0.045, 0.014, -0.062), (0.088, 0.026, -0.132)),
    ]
    for stone_pos, m1, m2 in stone_specs:
        sx, sy, sz = stone_pos
        cord_pts = [
            ((0.0, 0.0, 0.015), 0.0105),
            (m1, 0.0095),
            (m2, 0.0095),
            ((sx, sy, sz + 0.062), 0.0110),
        ]
        add_smooth_tube(bm_cord, cord_pts, segments=10, cap_start=True, cap_end=True, dome_cap=False, braid_amp=0.10, braid_freq=3.0)

        # Cinched hide neck tie collar above the leather stone cradle
        add_grip_wraps(
            bm_knot,
            lambda z, x=sx, y=sy: (x, y, z),
            sz + 0.046,
            sz + 0.074,
            2,
            0.022,
            0.022,
            tilt=0.10,
            segments=10,
        )

        # Smooth water-worn river stone weight
        add_blob(bm_stone, stone_pos, (0.060, 0.058, 0.062), (0.2, -0.15, 0.3), subdivisions=2)

        # Contoured stitched leather sling cradle straps tightly hugging the rounded stone
        add_lash_loop(bm_pouch, stone_pos, 0.062, 0.060, 0.013, (0.0, 0.0, 0.0), major_segs=16, minor_segs=6)
        add_lash_loop(bm_pouch, stone_pos, 0.063, 0.064, 0.013, (math.pi * 0.5, 0.0, 0.35), major_segs=16, minor_segs=6)
        add_lash_loop(bm_pouch, stone_pos, 0.063, 0.064, 0.013, (math.pi * 0.5, 0.0, 0.35 + math.pi * 0.5), major_segs=16, minor_segs=6)

    # Swooping braided cross-cord linking the twin stone pouches
    cross_pts = [
        ((-0.095, -0.036, -0.172), 0.0085),
        ((-0.048, -0.020, -0.214), 0.0080),
        ((0.000, -0.006, -0.228), 0.0080),
        ((0.048, 0.012, -0.204), 0.0080),
        ((0.095, 0.028, -0.158), 0.0085),
    ]
    add_smooth_tube(bm_cord, cross_pts, segments=8, cap_start=True, cap_end=True, dome_cap=False, braid_amp=0.10, braid_freq=3.0)

    finalize_mesh(
        bpy, "BolaCords", bm_cord, mat_cord,
        uv_mode="box", uv_scale=8.0, crease_angle=56.0,
    )
    finalize_mesh(
        bpy, "BolaLeatherPouches", bm_pouch, mat_pouch,
        uv_mode="box", uv_scale=6.5, crease_angle=52.0,
    )
    finalize_mesh(
        bpy, "BolaRiverStones", bm_stone, mat_stone,
        uv_mode="box", uv_scale=6.5, crease_angle=56.0,
        disp_amp=0.0028, disp_freq=20.0, disp_seed=1003,
    )
    finalize_mesh(
        bpy, "BolaKnots", bm_knot, mat_knot,
        uv_mode="box", uv_scale=8.0, crease_angle=52.0,
        disp_amp=0.0015, disp_freq=24.0, disp_seed=1004,
    )


# ---------------------------------------------------------------------------
# 9. METAL PICK (pivot: preserve, targetHeight: 0.58, maxTri: 2400, maxMat: 4)
# ---------------------------------------------------------------------------
def build_metal_pick(bpy: Any) -> None:
    """Forged hammered-steel Primal Survival Metal Pick centered at grip near (0,0,0), steel point facing -Y."""
    mat_wood = make_bark_pbr(
        bpy, "MetalPickShaft", "#744D2D", "#402614", style="cedar", roughness=0.62, bump=0.68, seed=301, size=256
    )
    mat_leather = make_leather_pbr(
        bpy, "MetalPickLeather", "#4C321E", "#BA9664", roughness=0.66, bump=0.72, seed=302, size=256
    )
    mat_steel = make_metal_pbr(
        bpy, "MetalPickSteelBody", "#8D9EAB", "#CEDBE6", metallic=0.80, roughness=0.32, style="forged", bump=0.72, seed=303, size=512
    )
    mat_edge = make_metal_pbr(
        bpy, "MetalPickSteelEdge", "#C8D6E2", "#F0F6FA", metallic=0.88, roughness=0.20, style="forged", bump=0.42, seed=304, size=256
    )

    bm_wood = bmesh.new()
    bm_leather = bmesh.new()
    bm_steel = bmesh.new()
    bm_edge = bmesh.new()

    # 1. Contoured turned oak handle (grip origin at z=0)
    handle_pts = [
        ((0.0, 0.012, -0.145), 0.024, 0.029),
        ((0.0, 0.006, -0.072), 0.020, 0.024),
        ((0.0, 0.002, 0.000), 0.0195, 0.0235),
        ((0.0, 0.000, 0.135), 0.021, 0.025),
        ((0.0, -0.005, 0.275), 0.023, 0.027),
        ((0.0, -0.004, 0.415), 0.026, 0.030),
    ]
    add_smooth_tube(bm_wood, handle_pts, segments=14, cap_start=True, cap_end=True, dome_cap=True)

    # 2. Stitched dark leather grip wraps + protective upper overstrike wrap
    add_grip_wraps(
        bm_leather,
        lambda z: (0.0, 0.003 - (z + 0.05) * 0.03, z),
        -0.082,
        0.074,
        6,
        0.023,
        0.027,
        tilt=0.16,
        segments=12,
    )
    add_grip_wraps(
        bm_leather,
        lambda z: (0.0, -0.005, z),
        0.242,
        0.285,
        2,
        0.0265,
        0.0305,
        tilt=0.08,
        segments=12,
    )

    # 3. Forged steel pommel cap, stepped eye-socket & sleek curved double-ended pickaxe head
    add_smooth_tube(
        bm_steel,
        [
            ((0.0, 0.013, -0.158), 0.022, 0.026),
            ((0.0, 0.013, -0.146), 0.027, 0.032),
            ((0.0, 0.012, -0.126), 0.026, 0.031),
        ],
        segments=14,
        cap_start=True,
        cap_end=True,
        dome_cap=True,
    )
    # Stepped reinforced forged eye-socket & neck sleeve
    add_smooth_tube(
        bm_steel,
        [
            ((0.0, -0.004, 0.285), 0.028, 0.033),
            ((0.0, -0.004, 0.320), 0.034, 0.044),
            ((0.0, -0.004, 0.365), 0.036, 0.050),
            ((0.0, -0.004, 0.412), 0.032, 0.045),
        ],
        segments=12,
        cap_start=True,
        cap_end=True,
        dome_cap=False,
    )

    # Sweeping double-ended forged steel pickaxe head: keen pointed pick (-Y) + flat chisel adze (+Y)
    pick_prof = [
        (0.0, 1.0),
        (0.75, 0.62),
        (1.0, 0.0),
        (0.75, -0.62),
        (0.0, -1.0),
        (-0.75, -0.62),
        (-1.0, 0.0),
        (-0.75, 0.62),
    ]
    head_sections = [
        (0.162, 0.0, 0.334, 0.030, 0.009),   # rear flat chisel adze edge
        (0.105, 0.0, 0.354, 0.029, 0.022),   # rear neck
        (0.040, 0.0, 0.366, 0.035, 0.040),   # socket rear cheek
        (-0.040, 0.0, 0.368, 0.035, 0.042),  # socket front cheek
        (-0.130, 0.0, 0.356, 0.025, 0.032),  # sweeping pick mid
        (-0.225, 0.0, 0.330, 0.015, 0.021),  # tapering forged spike
        (-0.295, 0.0, 0.303, 0.007, 0.010),
        (-0.328, 0.0, 0.289, 0.003, 0.004),  # keen forged point
    ]
    add_lofted_sections(bm_steel, head_sections, pick_prof, axis="Y")

    # 4. Bright metallic honed edge wear along the pick tip spine & rear adze cutting lip
    edge_prof = [(0.0, 1.0), (1.0, 0.0), (0.0, -1.0), (-1.0, 0.0)]
    tip_edge = [
        (-0.125, 0.0, 0.353, 0.012, 0.022),
        (-0.220, 0.0, 0.328, 0.010, 0.018),
        (-0.295, 0.0, 0.302, 0.006, 0.010),
        (-0.330, 0.0, 0.288, 0.0025, 0.0035),
    ]
    add_lofted_sections(bm_edge, tip_edge, edge_prof, axis="Y")
    adze_edge = [
        (0.166, 0.0, 0.332, 0.031, 0.004),
        (0.138, 0.0, 0.344, 0.030, 0.012),
        (0.112, 0.0, 0.352, 0.024, 0.016),
    ]
    add_lofted_sections(bm_edge, adze_edge, edge_prof, axis="Y")

    finalize_mesh(
        bpy, "MetalPickHandle", bm_wood, mat_wood,
        uv_mode="cyl", uv_axis="Z", uv_su=1.5, uv_sv=2.5, crease_angle=48.0,
    )
    finalize_mesh(
        bpy, "MetalPickLeather", bm_leather, mat_leather,
        uv_mode="box", uv_scale=7.0, crease_angle=52.0,
    )
    finalize_mesh(
        bpy, "MetalPickSteelHead", bm_steel, mat_steel,
        uv_mode="box", uv_scale=4.5, bevel_width=0.0024, crease_angle=36.0,
    )
    finalize_mesh(
        bpy, "MetalPickEdge", bm_edge, mat_edge,
        uv_mode="box", uv_scale=5.5, crease_angle=34.0,
    )


# ---------------------------------------------------------------------------
# 10. METAL HATCHET (pivot: preserve, targetHeight: 0.56, maxTri: 2400, maxMat: 4)
# ---------------------------------------------------------------------------
def build_metal_hatchet(bpy: Any) -> None:
    """Forged hammered-steel Primal Survival Metal Hatchet centered at grip near (0,0,0), bearded axe facing -Y."""
    mat_wood = make_bark_pbr(
        bpy, "MetalHatchetShaft", "#744D2D", "#402614", style="cedar", roughness=0.62, bump=0.68, seed=401, size=256
    )
    mat_leather = make_leather_pbr(
        bpy, "MetalHatchetLeather", "#4C321E", "#BA9664", roughness=0.66, bump=0.72, seed=402, size=256
    )
    mat_steel = make_metal_pbr(
        bpy, "MetalHatchetSteel", "#8D9EAB", "#CEDBE6", metallic=0.80, roughness=0.32, style="forged", bump=0.72, seed=403, size=512
    )
    mat_edge = make_metal_pbr(
        bpy, "MetalHatchetBit", "#CEDCE8", "#F4FAFE", metallic=0.88, roughness=0.19, style="forged", bump=0.38, seed=404, size=256
    )

    bm_wood = bmesh.new()
    bm_leather = bmesh.new()
    bm_steel = bmesh.new()
    bm_edge = bmesh.new()

    # 1. Ergonomic S-curved oak axe haft with authentic fawns-foot swell
    haft_pts = [
        ((0.0, 0.022, -0.140), 0.025, 0.032),
        ((0.0, 0.009, -0.068), 0.020, 0.025),
        ((0.0, 0.003, 0.005), 0.0195, 0.0245),
        ((0.0, 0.000, 0.125), 0.021, 0.027),
        ((0.0, -0.006, 0.265), 0.023, 0.029),
        ((0.0, -0.004, 0.405), 0.025, 0.031),
    ]
    add_smooth_tube(bm_wood, haft_pts, segments=14, cap_start=True, cap_end=True, dome_cap=True)

    # 2. Stitched dark leather grip wraps + leather overstrike collar beneath steel head
    add_grip_wraps(
        bm_leather,
        lambda z: (0.0, 0.004 - (z + 0.05) * 0.04, z),
        -0.080,
        0.072,
        6,
        0.0235,
        0.0285,
        tilt=0.16,
        segments=12,
    )
    add_grip_wraps(
        bm_leather,
        lambda z: (0.0, -0.006, z),
        0.240,
        0.286,
        2,
        0.027,
        0.0325,
        tilt=0.08,
        segments=12,
    )

    # 3. Steel pommel ferrule, forged eye-socket, beveled hammer poll & sweeping bearded axe head
    add_smooth_tube(
        bm_steel,
        [
            ((0.0, 0.023, -0.154), 0.023, 0.029),
            ((0.0, 0.023, -0.142), 0.028, 0.035),
            ((0.0, 0.021, -0.124), 0.027, 0.034),
        ],
        segments=14,
        cap_start=True,
        cap_end=True,
        dome_cap=True,
    )
    # Contoured forged eye-socket sleeve
    add_smooth_tube(
        bm_steel,
        [
            ((0.0, -0.004, 0.290), 0.030, 0.040),
            ((0.0, -0.004, 0.345), 0.035, 0.048),
            ((0.0, -0.004, 0.400), 0.033, 0.046),
        ],
        segments=12,
        cap_start=True,
        cap_end=True,
        dome_cap=False,
    )
    # Rear beveled hammer poll (+Y)
    poll_prof = [
        (0.0, 1.0),
        (0.85, 0.80),
        (1.0, 0.0),
        (0.85, -0.80),
        (0.0, -1.0),
        (-0.85, -0.80),
        (-1.0, 0.0),
        (-0.85, 0.80),
    ]
    poll_sections = [
        (0.030, 0.0, 0.348, 0.030, 0.042),
        (0.072, 0.0, 0.348, 0.028, 0.039),
        (0.088, 0.0, 0.348, 0.025, 0.035),
    ]
    add_lofted_sections(bm_steel, poll_sections, poll_prof, axis="Y")

    # Sweeping bearded forged steel axe blade (-Y) with subtle downward beard flare
    blade_prof = [
        (0.0, 1.0),
        (0.82, 0.68),
        (1.0, 0.0),
        (0.82, -0.68),
        (0.0, -1.0),
        (-0.82, -0.68),
        (-1.0, 0.0),
        (-0.82, 0.68),
    ]
    blade_sections = [
        (0.025, 0.0, 0.348, 0.028, 0.046),
        (-0.040, 0.0, 0.344, 0.023, 0.062),
        (-0.105, 0.0, 0.335, 0.016, 0.088),
        (-0.168, 0.0, 0.326, 0.0095, 0.112),
        (-0.200, 0.0, 0.322, 0.004, 0.118),
        (-0.212, 0.0, 0.320, 0.002, 0.108),
    ]
    add_lofted_sections(bm_steel, blade_sections, blade_prof, axis="Y")

    # 4. Honed mirror-bright curved razor cutting bevel hugging the entire bearded bit
    bit_sections = [
        (-0.172, 0.0, 0.325, 0.0098, 0.111),
        (-0.200, 0.0, 0.322, 0.0052, 0.119),
        (-0.215, 0.0, 0.320, 0.0020, 0.109),
    ]
    add_lofted_sections(bm_edge, bit_sections, blade_prof, axis="Y")

    finalize_mesh(
        bpy, "MetalHatchetHandle", bm_wood, mat_wood,
        uv_mode="cyl", uv_axis="Z", uv_su=1.5, uv_sv=2.5, crease_angle=48.0,
    )
    finalize_mesh(
        bpy, "MetalHatchetLeather", bm_leather, mat_leather,
        uv_mode="box", uv_scale=7.0, crease_angle=52.0,
    )
    finalize_mesh(
        bpy, "MetalHatchetSteelHead", bm_steel, mat_steel,
        uv_mode="box", uv_scale=4.5, bevel_width=0.0022, crease_angle=36.0,
    )
    finalize_mesh(
        bpy, "MetalHatchetBit", bm_edge, mat_edge,
        uv_mode="box", uv_scale=5.5, crease_angle=34.0,
    )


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
