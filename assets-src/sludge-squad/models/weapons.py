"""Procedural Blender generator for Sludge Squad FPS Viewmodel Weapons & Hands.

Variants (via params["variant"]):
  - "assault-rifle":  M4-Tactical AR (Ref 05: sculpted gunmetal receiver, safety-orange M-LOK
                      vented handguard & buffer sleeve, hollow red-dot optic, Picatinny rail)
  - "holo-shotgun":   Trench Holo Shotgun (Ref 08: ventilated ribbed barrel shroud, side shell
                      carrier with 12-gauge shells, pump forend, open EOTech holo sight hood)
  - "flamethrower":   Sludge-Melter Flamethrower (perforated heat shroud, twin domed acid-green
                      fuel cylinders with brass valves & braided hoses, gauge, glowing pilot flame)
  - "wonderboy-bat":  WONDERBOY Studded Bat (Ref 07: smooth lathe-turned matte-black bat, ribbed
                      grip tape, crimson crown/stripes/blood streaks, chunky hex bolts & washers)
  - "tactical-hands": Gloved tactical commando viewmodel hands & rolled sleeves (Ref 05/07/08)

All firearms point along -Y in Blender (+Z forward in glTF) with grip centered near (0, 0, 0)
(pivot: preserve) and exact sight-window heights matched to src/games/sludge-squad/viewmodels.ts.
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

import _pbr_textures as pbr


def _half_res_map(arr: Any) -> Any:
    """Downsample 256x256+ scalar roughness maps to 128x128 to keep glTF metallicRoughness PNGs lean."""
    if arr is None:
        return None
    if hasattr(arr, "shape") and len(arr.shape) >= 2 and arr.shape[0] >= 256 and arr.shape[1] >= 256:
        return arr[::2, ::2].copy()
    return arr


def apply_aligned_cylindrical_uvs(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    *,
    scale_u: float = 1.0,
    scale_v: float = 1.0,
    up_hint: tuple[float, float, float] = (0.0, 0.0, 1.0),
) -> None:
    """Applies seamless cylindrical UVs along an arbitrary 3D axis p0->p1 with bit-exact vertex preservation.

    Local +X is aligned toward ``up_hint`` so the UV center (u=0.5) faces the viewer and the wrap
    seam sits on the hidden underside. Original vertex coordinates are restored verbatim afterward.
    """
    if not bm.verts:
        return
    v0 = Vector(p0)
    v1 = Vector(p1)
    delta = v1 - v0
    length = delta.length
    if length < 1e-6:
        pbr.apply_box_uvs(bm, scale=max(scale_u, scale_v))
        return

    z_axis = delta / length
    hint = Vector(up_hint)
    x_proj = hint - z_axis * hint.dot(z_axis)
    if x_proj.length < 1e-5:
        alt = Vector((1.0, 0.0, 0.0)) if abs(z_axis.x) < 0.9 else Vector((0.0, 1.0, 0.0))
        x_proj = alt - z_axis * alt.dot(z_axis)
    x_axis = x_proj.normalized()
    y_axis = z_axis.cross(x_axis).normalized()

    orig_coords = [v.co.copy() for v in bm.verts]
    for v in bm.verts:
        rel = v.co - v0
        v.co = Vector((rel.dot(x_axis), rel.dot(y_axis), rel.dot(z_axis) / length))

    pbr.apply_cylindrical_uvs(bm, axis="Z", scale_u=scale_u, scale_v=scale_v, z_min=0.0, z_max=1.0)

    for v, co in zip(bm.verts, orig_coords):
        v.co = co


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
        if emission_hex is not None and "Emission Color" in bsdf.inputs:
            er, eg, eb = hex_color(emission_hex)
            bsdf.inputs["Emission Color"].default_value = (er, eg, eb, 1.0)
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def new_mesh_object(
    bpy: Any,
    name: str,
    bm: bmesh.types.BMesh,
    mat: Any,
    *,
    smooth_angle_deg: float | None = 38.0,
    pivot: tuple[float, float, float] | None = None,
    uv_mode: str = "box",
    uv_scale: float = 3.8,
) -> Any:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if uv_mode == "box":
        pbr.apply_box_uvs(bm, scale=uv_scale)
    if pivot is not None:
        pv = Vector(pivot)
        bmesh.ops.transform(bm, matrix=Matrix.Translation(-pv), verts=bm.verts)
    if smooth_angle_deg is not None:
        thresh = math.radians(smooth_angle_deg)
        sharp_edges = [
            e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > thresh
        ]
        if sharp_edges:
            bmesh.ops.split_edges(bm, edges=sharp_edges)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if len(mesh.polygons) > 0:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
        mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    if pivot is not None:
        obj.location = Vector(pivot)
    return obj


class MultiMatBMesh:
    """Accumulates sub-meshes with per-face materials and UVs centered around an explicit local pivot."""

    def __init__(self) -> None:
        self.bm: bmesh.types.BMesh = bmesh.new()
        self.materials: list[Any] = []
        self._mat_map: dict[int, int] = {}

    def mat_index(self, mat: Any) -> int:
        key = id(mat)
        idx = self._mat_map.get(key)
        if idx is None:
            idx = len(self.materials)
            self.materials.append(mat)
            self._mat_map[key] = idx
        return idx

    def merge_bm(
        self,
        tmp: bmesh.types.BMesh,
        mat: Any,
        *,
        smooth: bool = True,
        uv_scale: float | None = None,
    ) -> None:
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        if uv_scale is not None and tmp.loops.layers.uv.active is None:
            pbr.apply_box_uvs(tmp, scale=uv_scale)
        src_uv = tmp.loops.layers.uv.active
        dst_uv = self.bm.loops.layers.uv.verify() if src_uv is not None else None
        m_idx = self.mat_index(mat)
        tmp.verts.index_update()
        vert_map = {v.index: self.bm.verts.new(v.co) for v in tmp.verts}
        for f in tmp.faces:
            try:
                nf = self.bm.faces.new([vert_map[v.index] for v in f.verts])
                nf.material_index = m_idx
                nf.smooth = smooth
                if src_uv is not None and dst_uv is not None:
                    for src_loop, dst_loop in zip(f.loops, nf.loops):
                        dst_loop[dst_uv].uv = src_loop[src_uv].uv.copy()
            except ValueError:
                pass
        tmp.free()

    def build_object(
        self,
        bpy: Any,
        name: str,
        *,
        pivot: tuple[float, float, float] = (0.0, 0.0, 0.0),
        smooth_angle_deg: float | None = 38.0,
    ) -> Any:
        pv = Vector(pivot)
        if pv.length_squared > 0.0:
            bmesh.ops.transform(self.bm, matrix=Matrix.Translation(-pv), verts=self.bm.verts)
        if smooth_angle_deg is not None:
            thresh = math.radians(smooth_angle_deg)
            sharp_edges = [
                e
                for e in self.bm.edges
                if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > thresh
            ]
            if sharp_edges:
                bmesh.ops.split_edges(self.bm, edges=sharp_edges)
        mesh = bpy.data.meshes.new(name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for mat in self.materials:
            mesh.materials.append(mat)
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        obj.location = pv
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
    bevel: float = 0.0,
    bevel_segments: int = 1,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)), verts=tmp.verts
    )
    if bevel > 1e-6:
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=bevel,
            segments=bevel_segments,
            affect="EDGES",
            clamp_overlap=True,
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
    segments: int = 14,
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


def add_lathe_z(
    bm: bmesh.types.BMesh,
    profile_zr: list[tuple[float, float]],
    segments: int = 18,
    xform: Matrix | None = None,
    cap_bottom: bool = True,
    cap_top: bool = True,
) -> None:
    """Creates a smooth lathe-turned solid around local +Z from [(z, radius), ...]."""
    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for z, r in profile_zr:
        ring: list[bmesh.types.BMVert] = []
        rad = max(r, 1e-5)
        for i in range(segments):
            ang = (2.0 * math.pi * i) / segments
            ring.append(tmp.verts.new((math.cos(ang) * rad, math.sin(ang) * rad, z)))
        rings.append(ring)

    for k in range(len(rings) - 1):
        r_a = rings[k]
        r_b = rings[k + 1]
        for i in range(segments):
            j = (i + 1) % segments
            try:
                tmp.faces.new((r_a[i], r_a[j], r_b[j], r_b[i]))
            except ValueError:
                pass

    if cap_bottom and rings:
        try:
            tmp.faces.new(list(reversed(rings[0])))
        except ValueError:
            pass
    if cap_top and rings:
        try:
            tmp.faces.new(rings[-1])
        except ValueError:
            pass

    if xform is not None:
        bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_lathe_y(
    bm: bmesh.types.BMesh,
    profile_yr: list[tuple[float, float]],
    center_xz: tuple[float, float] = (0.0, 0.0),
    segments: int = 16,
    cap_start: bool = True,
    cap_end: bool = True,
) -> None:
    """Lathe-turned solid along the Y axis centered at (center_xz[0], y, center_xz[1])."""
    cx, cz = center_xz
    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for y, r in profile_yr:
        ring: list[bmesh.types.BMVert] = []
        rad = max(r, 1e-5)
        for i in range(segments):
            ang = (2.0 * math.pi * i) / segments
            ring.append(tmp.verts.new((cx + math.cos(ang) * rad, y, cz + math.sin(ang) * rad)))
        rings.append(ring)

    for k in range(len(rings) - 1):
        r_a = rings[k]
        r_b = rings[k + 1]
        for i in range(segments):
            j = (i + 1) % segments
            try:
                tmp.faces.new((r_a[i], r_b[i], r_b[j], r_a[j]))
            except ValueError:
                pass

    if cap_start and rings:
        try:
            tmp.faces.new(rings[0])
        except ValueError:
            pass
    if cap_end and rings:
        try:
            tmp.faces.new(list(reversed(rings[-1])))
        except ValueError:
            pass

    merge_tmp(bm, tmp)


def add_swept_tube(
    bm: bmesh.types.BMesh,
    points: list[tuple[float, float, float]],
    radii: list[float],
    segments: int = 10,
    cap_start: bool = True,
    cap_end: bool = True,
) -> None:
    """Sweeps a smooth continuous circular cross-section along a 3D polyline using parallel transport."""
    if len(points) < 2:
        return
    vecs = [Vector(p) for p in points]
    tangents: list[Vector] = []
    for i in range(len(vecs)):
        if i == 0:
            t = vecs[1] - vecs[0]
        elif i == len(vecs) - 1:
            t = vecs[-1] - vecs[-2]
        else:
            t = vecs[i + 1] - vecs[i - 1]
        tangents.append(t.normalized() if t.length > 1e-6 else Vector((0.0, 0.0, 1.0)))

    ref = Vector((0.0, 0.0, 1.0))
    if abs(tangents[0].dot(ref)) > 0.92:
        ref = Vector((1.0, 0.0, 0.0))
    normal = tangents[0].cross(ref).normalized()

    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for i, (pt, rad) in enumerate(zip(vecs, radii)):
        t = tangents[i]
        if i > 0:
            rot_q = tangents[i - 1].rotation_difference(t)
            normal = (rot_q @ normal).normalized()
        normal = (normal - t * normal.dot(t)).normalized()
        binormal = t.cross(normal).normalized()

        ring: list[bmesh.types.BMVert] = []
        r = max(rad, 1e-5)
        for s in range(segments):
            ang = (2.0 * math.pi * s) / segments
            offset = (normal * math.cos(ang) + binormal * math.sin(ang)) * r
            ring.append(tmp.verts.new(pt + offset))
        rings.append(ring)

    for k in range(len(rings) - 1):
        r_a = rings[k]
        r_b = rings[k + 1]
        for s in range(segments):
            ns = (s + 1) % segments
            try:
                tmp.faces.new((r_a[s], r_a[ns], r_b[ns], r_b[s]))
            except ValueError:
                pass

    if cap_start:
        try:
            tmp.faces.new(list(reversed(rings[0])))
        except ValueError:
            pass
    if cap_end:
        try:
            tmp.faces.new(rings[-1])
        except ValueError:
            pass

    merge_tmp(bm, tmp)


def add_hollow_tube_y(
    bm: bmesh.types.BMesh,
    y_back: float,
    y_front: float,
    z_center: float,
    r_inner: float,
    r_outer: float,
    segments: int = 20,
    bevel_depth: float = 0.0025,
    x_center: float = 0.0,
) -> None:
    """Adds a silky-smooth open-ended circular optic tube along -Y with beveled front/rear lips."""
    if bevel_depth > 1e-6:
        b_in = y_back - bevel_depth
        f_in = y_front + bevel_depth
        r_lip = r_outer - bevel_depth * 0.75
        loop_yr = [
            (y_back, r_inner),
            (y_back, r_lip),
            (b_in, r_outer),
            (f_in, r_outer),
            (y_front, r_lip),
            (y_front, r_inner),
        ]
    else:
        loop_yr = [
            (y_back, r_inner),
            (y_back, r_outer),
            (y_front, r_outer),
            (y_front, r_inner),
        ]
    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for y_val, rad in loop_yr:
        ring: list[bmesh.types.BMVert] = []
        for i in range(segments):
            ang = (2.0 * math.pi * i) / segments
            ring.append(
                tmp.verts.new((x_center + math.cos(ang) * rad, y_val, z_center + math.sin(ang) * rad))
            )
        rings.append(ring)

    n_rings = len(rings)
    for k in range(n_rings):
        r_a = rings[k]
        r_b = rings[(k + 1) % n_rings]
        for i in range(segments):
            j = (i + 1) % segments
            try:
                tmp.faces.new((r_a[i], r_a[j], r_b[j], r_b[i]))
            except ValueError:
                pass

    merge_tmp(bm, tmp)


def add_rounded_hollow_frame_y(
    bm: bmesh.types.BMesh,
    y_back: float,
    y_front: float,
    z_center: float,
    half_w_in: float,
    half_h_in: float,
    thickness_x: float,
    thickness_z_top: float,
    thickness_z_bot: float,
    corner_r: float = 0.007,
    corner_segs: int = 2,
    bevel_y: float = 0.0025,
) -> None:
    """Adds a true 100% open-through rounded rectangular EOTech holo-sight hood along Y."""

    def rounded_rect_pts(hw: float, hh: float, r: float, zc: float) -> list[tuple[float, float]]:
        cr = min(r, hw * 0.85, hh * 0.85)
        corners = [
            (hw - cr, zc + hh - cr, 0.0, math.pi * 0.5),
            (-(hw - cr), zc + hh - cr, math.pi * 0.5, math.pi),
            (-(hw - cr), zc - (hh - cr), math.pi, math.pi * 1.5),
            (hw - cr, zc - (hh - cr), math.pi * 1.5, math.pi * 2.0),
        ]
        pts: list[tuple[float, float]] = []
        for cx, cz, a0, a1 in corners:
            for s in range(corner_segs + 1):
                a = a0 + (a1 - a0) * (s / corner_segs)
                pts.append((cx + math.cos(a) * cr, cz + math.sin(a) * cr))
        return pts

    inner_pts = rounded_rect_pts(half_w_in, half_h_in, corner_r, z_center)
    out_zc = z_center + (thickness_z_top - thickness_z_bot) * 0.5
    out_hh = half_h_in + (thickness_z_top + thickness_z_bot) * 0.5
    out_hw = half_w_in + thickness_x
    outer_pts = rounded_rect_pts(out_hw, out_hh, corner_r + thickness_x * 0.65, out_zc)

    if bevel_y > 1e-6:
        lip_pts = rounded_rect_pts(
            out_hw - bevel_y * 0.65,
            out_hh - bevel_y * 0.65,
            corner_r + thickness_x * 0.45,
            out_zc,
        )
        loop_profiles = [
            (y_back, inner_pts),
            (y_back, lip_pts),
            (y_back - bevel_y, outer_pts),
            (y_front + bevel_y, outer_pts),
            (y_front, lip_pts),
            (y_front, inner_pts),
        ]
    else:
        loop_profiles = [
            (y_back, inner_pts),
            (y_back, outer_pts),
            (y_front, outer_pts),
            (y_front, inner_pts),
        ]

    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for y_val, pts in loop_profiles:
        rings.append([tmp.verts.new((px, y_val, pz)) for px, pz in pts])

    n_rings = len(rings)
    n_pts = len(inner_pts)
    for k in range(n_rings):
        r_a = rings[k]
        r_b = rings[(k + 1) % n_rings]
        for i in range(n_pts):
            j = (i + 1) % n_pts
            try:
                tmp.faces.new((r_a[i], r_a[j], r_b[j], r_b[i]))
            except ValueError:
                pass

    merge_tmp(bm, tmp)


def add_extruded_yz(
    bm: bmesh.types.BMesh,
    pts_yz: list[tuple[float, float]],
    width_x: float,
    x_center: float = 0.0,
    bevel: float = 0.0,
) -> None:
    """Extrudes a 2D (y, z) silhouette symmetrically along X."""
    tmp = bmesh.new()
    half_w = width_x * 0.5
    front = [tmp.verts.new((x_center - half_w, py, pz)) for py, pz in pts_yz]
    back = [tmp.verts.new((x_center + half_w, py, pz)) for py, pz in pts_yz]
    n = len(pts_yz)
    try:
        tmp.faces.new(front)
    except ValueError:
        pass
    try:
        tmp.faces.new(list(reversed(back)))
    except ValueError:
        pass
    for i in range(n):
        j = (i + 1) % n
        try:
            tmp.faces.new((front[j], front[i], back[i], back[j]))
        except ValueError:
            pass
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    if bevel > 1e-6:
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=bevel,
            segments=1,
            affect="EDGES",
            clamp_overlap=True,
        )
    merge_tmp(bm, tmp)


# ==============================================================================
# 1. ASSAULT RIFLE (Ref 05, 2,500-4,500 tris, <= 8 materials)
# ==============================================================================


def build_assault_rifle(bpy: Any) -> None:
    """Ref 05 M4-Tactical AR: sculpted gunmetal receiver, safety-orange M-LOK vented handguard
    & stock sleeve, fluted barrel/flash hider, curved ribbed PMAG, and 100% hollow red-dot optic.

    Preserved coordinates (exact match to viewmodels.ts adsY=-0.13):
      - Y span: [-0.495, +0.294] (max_dim = 0.789 -> scale 0.72/0.789 = 0.91255)
      - Grip near (0, 0, 0)
      - Barrel centerline: z = 0.064, muzzle y = -0.495
      - Optic window center: (0, -0.052, 0.142) -> scaled glTF Y = 0.1296
    """
    # 6 materials (<= 8 budget) — lifted brushed gunmetal edge-wear PBR for twilight highlights
    ar_gun_alb, ar_gun_rough, ar_gun_bump = pbr.gen_brushed_metal_maps(
        size=256, seed=201, base=(0.22, 0.245, 0.28), wear=0.54, rust=0.0
    )
    mat_gun = pbr.make_pbr_textured_material(
        "ARMatteGunmetal",
        ar_gun_alb,
        roughness_map=_half_res_map(ar_gun_rough),
        bump_map=ar_gun_bump,
        bump_strength=0.34,
        metallic=0.80,
        roughness=0.30,
        jpeg_quality=78,
    )

    ar_poly_alb, ar_poly_rough, ar_poly_bump = pbr.gen_brushed_metal_maps(
        size=256, seed=203, base=(0.145, 0.16, 0.185), wear=0.30
    )
    mat_poly = pbr.make_pbr_textured_material(
        "ARPolymerGrip",
        ar_poly_alb,
        roughness_map=_half_res_map(ar_poly_rough),
        bump_map=ar_poly_bump,
        bump_strength=0.34,
        metallic=0.06,
        roughness=0.66,
        jpeg_quality=78,
    )

    ar_org_alb, ar_org_rough, ar_org_bump = pbr.gen_painted_armor_maps(
        size=256, seed=202, base=(0.82, 0.27, 0.08), mud_bottom=0.12, scratches=0.40
    )
    mat_orange = pbr.make_pbr_textured_material(
        "ARSafetyOrange",
        ar_org_alb,
        roughness_map=_half_res_map(ar_org_rough),
        bump_map=ar_org_bump,
        bump_strength=0.30,
        metallic=0.25,
        roughness=0.44,
        jpeg_quality=78,
    )

    ar_steel_alb, _ar_steel_rough, ar_steel_bump = pbr.gen_brushed_metal_maps(
        size=128, seed=204, base=(0.50, 0.56, 0.63), wear=0.42, rust=0.0
    )
    mat_steel = pbr.make_pbr_textured_material(
        "ARTacticalSteel",
        ar_steel_alb,
        bump_map=ar_steel_bump,
        bump_strength=0.24,
        metallic=0.88,
        roughness=0.24,
        jpeg_quality=78,
    )

    mat_brass = make_material(bpy, "ARBrassAccent", "#B58D47", roughness=0.30, metallic=0.84)
    mat_optic = make_material(
        bpy,
        "AROpticGlow",
        "#FF3B1F",
        roughness=0.10,
        metallic=0.0,
        emission_hex="#FF3B1F",
        emission_strength=3.8,
    )

    # --- 1. Sculpted Matte-Gunmetal Receiver, Optic Housing, Rail Base & Stock Frame ---
    bm_gun = bmesh.new()

    # Upper receiver main sculpted profile (beveled top & side shoulders)
    add_box(bm_gun, (0.048, 0.214, 0.040), (0.0, -0.024, 0.072), bevel=0.0045)
    # Lower receiver body & flared magwell
    add_box(bm_gun, (0.044, 0.186, 0.044), (0.0, -0.028, 0.036), bevel=0.004)
    add_box(bm_gun, (0.048, 0.076, 0.052), (0.0, -0.094, 0.028), bevel=0.004)
    add_box(bm_gun, (0.052, 0.082, 0.012), (0.0, -0.095, 0.004))
    # Sculpted beveled brass deflector wedge & forward assist housing on +X side
    add_box(bm_gun, (0.016, 0.024, 0.020), (0.027, 0.009, 0.068), (0.0, 0.0, 0.34), bevel=0.0025)
    add_cylinder_between(
        bm_gun, (0.022, 0.032, 0.064), (0.036, 0.054, 0.060), 0.008, 0.0095, segments=10
    )
    # Beveled ejection port frame ledges, hinged dust-cover lip & mag release button on +X side
    add_box(bm_gun, (0.010, 0.078, 0.007), (0.024, -0.048, 0.078), bevel=0.0015)
    add_box(bm_gun, (0.010, 0.078, 0.007), (0.024, -0.048, 0.052), bevel=0.0015)
    add_box(bm_gun, (0.006, 0.072, 0.012), (0.027, -0.048, 0.045), (0.0, 0.25, 0.0))
    add_box(bm_gun, (0.007, 0.016, 0.010), (0.025, -0.088, 0.036), bevel=0.0015)
    # Receiver takedown pin bosses & fire selector switch
    for py in (0.060, -0.118):
        add_cylinder_between(bm_gun, (-0.025, py, 0.044), (0.025, py, 0.044), 0.0055, 0.0055, segments=8)
    add_box(bm_gun, (0.008, 0.024, 0.007), (-0.025, 0.016, 0.036), (0.35, 0.0, 0.0))
    # Tactical receiver end-plate & QD sling swivel socket (-X side)
    add_box(bm_gun, (0.044, 0.012, 0.038), (0.0, 0.084, 0.062), bevel=0.002)
    add_cylinder_between(bm_gun, (-0.022, 0.084, 0.060), (-0.030, 0.084, 0.060), 0.008, 0.008, segments=8)

    # Top Picatinny rail spine (receiver + handguard continuous top rail)
    add_box(bm_gun, (0.028, 0.415, 0.007), (0.0, -0.130, 0.093))

    # Handguard inner dark aluminum collar & front gas-block
    add_cylinder_between(bm_gun, (0.0, -0.128, 0.064), (0.0, -0.146, 0.064), 0.026, 0.026, segments=14)
    add_box(bm_gun, (0.030, 0.028, 0.044), (0.0, -0.336, 0.064), bevel=0.003)

    # Buffer tube (+Y rear)
    add_lathe_y(
        bm_gun,
        [
            (0.080, 0.020),
            (0.112, 0.019),
            (0.162, 0.019),
            (0.258, 0.0185),
        ],
        center_xz=(0.0, 0.066),
        segments=14,
    )
    # Tactical stock structural lower spine
    stock_pts = [
        (0.145, 0.056),
        (0.278, 0.072),
        (0.278, -0.026),
        (0.256, -0.026),
        (0.155, 0.028),
    ]
    add_extruded_yz(bm_gun, stock_pts, 0.038, bevel=0.004)
    add_box(bm_gun, (0.020, 0.064, 0.016), (0.0, 0.214, 0.008), (-0.30, 0.0, 0.0))

    # --- 100% HOLLOW & SEE-THROUGH Circular Tactical Red-Dot Optic (Ref 05!) ---
    add_box(bm_gun, (0.034, 0.064, 0.014), (0.0, -0.052, 0.102), bevel=0.002)
    add_box(bm_gun, (0.028, 0.044, 0.018), (0.0, -0.052, 0.112))
    # Main hollow circular optic tube centered at z=0.142 (EXACT ADS height!)
    add_hollow_tube_y(
        bm_gun,
        y_back=-0.014,
        y_front=-0.090,
        z_center=0.142,
        r_inner=0.0245,
        r_outer=0.0315,
        segments=20,
        bevel_depth=0.0025,
    )
    # Flared beveled front objective hood ring & rear ocular collar
    add_hollow_tube_y(
        bm_gun,
        y_back=-0.078,
        y_front=-0.096,
        z_center=0.142,
        r_inner=0.0255,
        r_outer=0.0345,
        segments=20,
        bevel_depth=0.0018,
    )
    add_hollow_tube_y(
        bm_gun,
        y_back=-0.008,
        y_front=-0.022,
        z_center=0.142,
        r_inner=0.0250,
        r_outer=0.0340,
        segments=20,
        bevel_depth=0.0018,
    )
    # Elevation turret (top), windage turret (+X), brightness dial (+X angled)
    add_cylinder_between(bm_gun, (0.0, -0.052, 0.171), (0.0, -0.052, 0.182), 0.010, 0.0095, segments=10)
    add_cylinder_between(bm_gun, (0.030, -0.052, 0.142), (0.041, -0.052, 0.142), 0.0095, 0.009, segments=10)
    add_cylinder_between(bm_gun, (0.022, -0.036, 0.122), (0.036, -0.036, 0.114), 0.010, 0.010, segments=10)
    # Low-profile folded backup rear iron sight base behind optic (below sight window!)
    add_box(bm_gun, (0.028, 0.024, 0.013), (0.0, 0.042, 0.102), bevel=0.002)

    new_mesh_object(bpy, "ARReceiverAndOptic", bm_gun, mat_gun, smooth_angle_deg=36.0, uv_scale=3.8)

    # Animated Charging Handle (pivoted at rear upper receiver latch)
    bm_charge = bmesh.new()
    add_box(bm_charge, (0.012, 0.086, 0.008), (0.0, 0.043, 0.084))
    add_box(bm_charge, (0.020, 0.024, 0.012), (0.0, 0.086, 0.084))
    add_box(bm_charge, (0.064, 0.014, 0.013), (0.0, 0.094, 0.084), bevel=0.002)
    new_mesh_object(
        bpy,
        "ARChargingHandle",
        bm_charge,
        mat_gun,
        smooth_angle_deg=36.0,
        pivot=(0.0, 0.090, 0.084),
        uv_scale=4.5,
    )

    # --- 2. Ergonomic Polymer Pistol Grip & Rubber Buttpad ---
    bm_poly = bmesh.new()

    grip_pts = [
        (0.042, 0.022),
        (-0.004, 0.014),
        (-0.014, -0.022),
        (-0.002, -0.060),
        (0.010, -0.088),
        (0.052, -0.076),
        (0.048, -0.024),
    ]
    add_extruded_yz(bm_poly, grip_pts, 0.035, bevel=0.0055)
    for idx in range(3):
        gz = -0.012 - idx * 0.024
        gy = -0.010 + idx * 0.007
        add_box(bm_poly, (0.032, 0.010, 0.012), (0.0, gy, gz), (0.28, 0.0, 0.0))
    # Trigger guard loop
    add_box(bm_poly, (0.020, 0.072, 0.009), (0.0, -0.034, -0.016), (-0.08, 0.0, 0.0))
    add_box(bm_poly, (0.020, 0.010, 0.026), (0.0, -0.068, -0.002))

    # Ribbed rubber stock buttpad (y_max = 0.285 + 0.009 = 0.294 EXACT!)
    add_box(bm_poly, (0.044, 0.018, 0.112), (0.0, 0.285, 0.028), bevel=0.0035)
    for idx in range(4):
        add_box(bm_poly, (0.040, 0.004, 0.012), (0.0, 0.292, -0.012 + idx * 0.026))
    # Underbarrel angled foregrip stop
    add_box(bm_poly, (0.030, 0.064, 0.020), (0.0, -0.258, 0.024), (-0.22, 0.0, 0.0), bevel=0.003)

    new_mesh_object(bpy, "ARPolymerParts", bm_poly, mat_poly, smooth_angle_deg=40.0, uv_scale=4.8)

    # Animated Curved 30-Round PMAG (pivoted at magwell lip)
    bm_mag = bmesh.new()
    mag_pts = [
        (-0.062, 0.006),
        (-0.124, 0.006),
        (-0.130, -0.056),
        (-0.152, -0.144),
        (-0.092, -0.160),
        (-0.068, -0.068),
    ]
    add_extruded_yz(bm_mag, mag_pts, 0.033, bevel=0.003)
    for idx in range(4):
        t = idx / 3.0
        my = -0.098 - t * 0.020
        mz = -0.030 - t * 0.088
        ang = -0.14 - t * 0.16
        add_box(bm_mag, (0.037, 0.062, 0.009), (0.0, my, mz), (ang, 0.0, 0.0))
    add_box(bm_mag, (0.038, 0.068, 0.013), (0.0, -0.122, -0.154), (-0.28, 0.0, 0.0))
    new_mesh_object(
        bpy,
        "ARMagazine",
        bm_mag,
        mat_poly,
        smooth_angle_deg=40.0,
        pivot=(0.0, -0.095, 0.004),
        uv_scale=4.8,
    )

    # --- 3. Ref 05 Signature Safety-Orange M-LOK Vented Handguard & Stock Trim ---
    bm_orange = bmesh.new()

    for cy, length in ((-0.148, 0.026), (-0.334, 0.024)):
        add_box(bm_orange, (0.054, length, 0.056), (0.0, cy, 0.062), bevel=0.008)

    for sx in (-1.0, 1.0):
        add_box(bm_orange, (0.011, 0.200, 0.015), (sx * 0.024, -0.241, 0.080), (0.0, sx * 0.32, 0.0))
        add_box(bm_orange, (0.011, 0.200, 0.015), (sx * 0.024, -0.241, 0.044), (0.0, -sx * 0.32, 0.0))
        for i in range(5):
            vy = -0.168 - i * 0.037
            add_box(bm_orange, (0.010, 0.013, 0.034), (sx * 0.026, vy, 0.062))

    add_box(bm_orange, (0.038, 0.195, 0.010), (0.0, -0.241, 0.034), bevel=0.002)

    # Ref 05 Signature Safety-Orange buffer-tube ring collar & vivid orange stock cheek sleeve!
    add_lathe_y(
        bm_orange,
        [
            (0.110, 0.0215),
            (0.115, 0.0245),
            (0.155, 0.0245),
            (0.160, 0.0215),
        ],
        center_xz=(0.0, 0.066),
        segments=16,
    )
    add_box(bm_orange, (0.046, 0.110, 0.038), (0.0, 0.222, 0.068), bevel=0.008)
    add_box(bm_orange, (0.050, 0.034, 0.008), (0.0, -0.094, 0.046))

    new_mesh_object(bpy, "AROrangeHandguard", bm_orange, mat_orange, smooth_angle_deg=38.0, uv_scale=4.0)

    # --- 4. Tactical Steel Barrel, Fluted Flash Hider, Picatinny Teeth, Bolt & Mount Clamps ---
    bm_steel = bmesh.new()

    add_lathe_y(
        bm_steel,
        [
            (-0.140, 0.015),
            (-0.338, 0.0135),
            (-0.344, 0.016),
            (-0.358, 0.016),
            (-0.362, 0.0125),
            (-0.450, 0.0120),
            (-0.455, 0.0165),
            (-0.495, 0.0155),  # muzzle tip y = -0.495 EXACT
            (-0.495, 0.0095),
            (-0.478, 0.0095),
        ],
        center_xz=(0.0, 0.064),
        segments=16,
        cap_end=True,
    )
    for k in range(6):
        ang = (2.0 * math.pi * k) / 6.0
        add_box(
            bm_steel,
            (0.004, 0.034, 0.005),
            (math.cos(ang) * 0.016, -0.476, 0.064 + math.sin(ang) * 0.016),
            (0.0, -ang, 0.0),
        )
    add_cylinder_between(bm_steel, (0.0, -0.140, 0.080), (0.0, -0.345, 0.080), 0.004, 0.004, segments=6)

    # Full-length crisp Picatinny top rail teeth
    for i in range(15):
        ry = 0.056 - i * 0.027
        if -0.080 < ry < -0.024:
            continue
        add_box(bm_steel, (0.024, 0.013, 0.006), (0.0, ry, 0.098))

    add_box(bm_steel, (0.006, 0.008, 0.024), (0.0, -0.024, 0.002), (0.34, 0.0, 0.0))
    for by in (-0.034, -0.070):
        add_cylinder_between(bm_steel, (-0.021, by, 0.102), (-0.015, by, 0.102), 0.005, 0.005, segments=6)
    add_box(bm_steel, (0.014, 0.024, 0.012), (0.0, -0.332, 0.103))
    # Rear QD tactical sling swivel loop on -X receiver plate & under stock (strictly inside y <= 0.270)
    add_swept_tube(
        bm_steel,
        [
            (-0.028, 0.080, 0.058),
            (-0.038, 0.088, 0.052),
            (-0.038, 0.094, 0.038),
            (-0.028, 0.086, 0.046),
        ],
        [0.0026, 0.0026, 0.0026, 0.0026],
        segments=6,
    )
    add_cylinder_between(bm_steel, (-0.016, 0.242, -0.012), (0.016, 0.242, -0.012), 0.004, 0.004, segments=6)

    new_mesh_object(bpy, "ARSteelHardware", bm_steel, mat_steel, smooth_angle_deg=34.0, uv_scale=5.5)

    # Animated Ejection-Port Bolt Carrier Plate
    bm_bolt = bmesh.new()
    add_box(bm_bolt, (0.008, 0.068, 0.018), (0.023, -0.048, 0.065))
    new_mesh_object(
        bpy,
        "ARBoltCarrier",
        bm_bolt,
        mat_steel,
        smooth_angle_deg=34.0,
        pivot=(0.023, -0.048, 0.065),
        uv_scale=5.5,
    )

    # --- 5. Subtle Brass Accents ---
    bm_brass = bmesh.new()
    add_cylinder_between(bm_brass, (0.0, 0.084, 0.066), (0.0, 0.098, 0.066), 0.0225, 0.0225, segments=10)
    add_cylinder_between(bm_brass, (0.034, 0.051, 0.060), (0.039, 0.059, 0.059), 0.008, 0.008, segments=8)
    new_mesh_object(bpy, "ARBrassTrim", bm_brass, mat_brass, smooth_angle_deg=34.0, uv_mode="none")

    # --- 6. Pinpoint Glowing Red-Dot Reticle (100% open & see-through ADS!) ---
    bm_optic = bmesh.new()
    add_box(bm_optic, (0.0028, 0.0028, 0.0028), (0.0, -0.052, 0.142))
    add_box(bm_optic, (0.0042, 0.0024, 0.0014), (-0.0215, -0.052, 0.142))
    add_box(bm_optic, (0.0042, 0.0024, 0.0014), (0.0215, -0.052, 0.142))
    add_box(bm_optic, (0.0014, 0.0024, 0.0042), (0.0, -0.052, 0.1205))
    new_mesh_object(bpy, "AROpticReticle", bm_optic, mat_optic, smooth_angle_deg=45.0, uv_mode="none")


# ==============================================================================
# 2. HOLO SHOTGUN (Ref 08, 2,500-4,500 tris, <= 8 materials)
# ==============================================================================


def build_holo_shotgun(bpy: Any) -> None:
    """Ref 08 Trench Holo Shotgun: heavy angular gunmetal receiver, ventilated ribbed barrel
    shroud, dual underbarrel magazine tube, checkered pump forend, side shell-carrier saddle
    with 12-gauge shells, and 100% hollow EOTech holo sight hood.

    Preserved coordinates (exact match to viewmodels.ts adsY=-0.141):
      - Y span: [-0.535, +0.283] (max_dim = 0.818 -> scale 0.78/0.818 = 0.95355)
      - Grip near (0, 0.03, -0.025)
      - Barrel centerline: z = 0.068, muzzle y = -0.535
      - Holo window center: (0, -0.042, 0.148) -> scaled glTF Y = 0.1411
    """
    # 8 materials (<= 8 budget) — lifted brushed gunmetal edge-wear + #38F5C8 tritium iron sights
    sg_gun_alb, sg_gun_rough, sg_gun_bump = pbr.gen_brushed_metal_maps(
        size=256, seed=211, base=(0.225, 0.25, 0.285), wear=0.56, rust=0.05
    )
    mat_gun = pbr.make_pbr_textured_material(
        "ShotgunDarkGunmetal",
        sg_gun_alb,
        roughness_map=_half_res_map(sg_gun_rough),
        bump_map=sg_gun_bump,
        bump_strength=0.34,
        metallic=0.82,
        roughness=0.30,
        jpeg_quality=74,
    )

    sg_poly_alb, sg_poly_rough, sg_poly_bump = pbr.gen_brushed_metal_maps(
        size=128, seed=213, base=(0.15, 0.165, 0.19), wear=0.30, rust=0.0
    )
    mat_poly = pbr.make_pbr_textured_material(
        "ShotgunPolymerGrip",
        sg_poly_alb,
        roughness_map=sg_poly_rough,
        bump_map=sg_poly_bump,
        bump_strength=0.34,
        metallic=0.06,
        roughness=0.68,
        jpeg_quality=74,
    )

    sg_steel_alb, _sg_steel_rough, sg_steel_bump = pbr.gen_brushed_metal_maps(
        size=128, seed=214, base=(0.56, 0.62, 0.68), wear=0.40, rust=0.03
    )
    mat_steel = pbr.make_pbr_textured_material(
        "ShotgunChromeSteel",
        sg_steel_alb,
        bump_map=sg_steel_bump,
        bump_strength=0.24,
        metallic=0.90,
        roughness=0.22,
        jpeg_quality=76,
    )

    sg_tan_alb, _sg_tan_rough, sg_tan_bump = pbr.gen_painted_armor_maps(
        size=128, seed=212, base=(0.68, 0.52, 0.24), mud_bottom=0.14, scratches=0.44
    )
    mat_tan = pbr.make_pbr_textured_material(
        "ShotgunHazardTan",
        sg_tan_alb,
        bump_map=sg_tan_bump,
        bump_strength=0.28,
        metallic=0.20,
        roughness=0.46,
        jpeg_quality=74,
    )

    mat_shell = make_material(bpy, "ShotgunShellRed", "#C41E22", roughness=0.24, metallic=0.05)
    mat_brass = make_material(bpy, "ShotgunShellBrass", "#D2A648", roughness=0.24, metallic=0.90)
    mat_reticle = make_material(
        bpy,
        "ShotgunHoloGlow",
        "#FF4526",
        roughness=0.10,
        metallic=0.0,
        emission_hex="#FF4526",
        emission_strength=3.8,
    )
    mat_tritium = make_material(
        bpy,
        "ShotgunTritiumGlow",
        "#38F5C8",
        roughness=0.08,
        metallic=0.0,
        emission_hex="#38F5C8",
        emission_strength=4.2,
    )

    # --- 1. Heavy Beveled Receiver, Ventilated Ribbed Shroud & EOTech Outer Hood ---
    bm_gun = bmesh.new()

    add_box(bm_gun, (0.058, 0.248, 0.084), (0.0, -0.018, 0.052), bevel=0.006)
    add_box(bm_gun, (0.046, 0.244, 0.018), (0.0, -0.018, 0.092), bevel=0.004)
    add_box(bm_gun, (0.044, 0.044, 0.052), (0.0, 0.114, 0.044))

    # Ventilated ribbed upper barrel heat shroud (open cooling slots + top milled heatshield bridges!)
    add_box(bm_gun, (0.036, 0.340, 0.014), (0.0, -0.312, 0.092), bevel=0.003)
    for sx in (-1.0, 1.0):
        add_box(bm_gun, (0.010, 0.340, 0.016), (sx * 0.024, -0.312, 0.082), (0.0, sx * 0.30, 0.0))
        add_box(bm_gun, (0.010, 0.340, 0.014), (sx * 0.025, -0.312, 0.048))
        for i in range(8):
            fy = -0.156 - i * 0.044
            add_box(bm_gun, (0.012, 0.016, 0.038), (sx * 0.026, fy, 0.066))
    for i in range(8):
        ry = -0.168 - i * 0.040
        add_box(bm_gun, (0.040, 0.012, 0.007), (0.0, ry, 0.097), bevel=0.0015)
    add_box(bm_gun, (0.056, 0.026, 0.056), (0.0, -0.474, 0.068), bevel=0.005)
    add_box(bm_gun, (0.046, 0.024, 0.066), (0.0, -0.440, 0.042), bevel=0.003)
    # Protective winged front iron-sight ears cradling the front #38F5C8 tritium bead
    for sx in (-1.0, 1.0):
        add_box(bm_gun, (0.004, 0.018, 0.020), (sx * 0.0095, -0.474, 0.112), (0.0, sx * 0.12, 0.0))

    # --- Ref 08 Signature 100% HOLLOW & SEE-THROUGH EOTech Holo Sight ---
    add_box(bm_gun, (0.048, 0.098, 0.020), (0.0, -0.046, 0.106), bevel=0.003)
    add_rounded_hollow_frame_y(
        bm_gun,
        y_back=-0.004,
        y_front=-0.080,
        z_center=0.148,
        half_w_in=0.0225,
        half_h_in=0.0220,
        thickness_x=0.0065,
        thickness_z_top=0.0075,
        thickness_z_bot=0.0065,
        corner_r=0.006,
        corner_segs=2,
        bevel_y=0.0,
    )
    add_rounded_hollow_frame_y(
        bm_gun,
        y_back=-0.008,
        y_front=-0.072,
        z_center=0.148,
        half_w_in=0.0285,
        half_h_in=0.0285,
        thickness_x=0.0060,
        thickness_z_top=0.0075,
        thickness_z_bot=0.0060,
        corner_r=0.009,
        corner_segs=2,
        bevel_y=0.0022,
    )
    # Rear brightness adjustment control pad & twin backup tritium rear-sight posts below sight window
    add_box(bm_gun, (0.036, 0.012, 0.016), (0.0, 0.004, 0.114))
    for sx in (-0.009, 0.009):
        add_box(bm_gun, (0.008, 0.006, 0.008), (sx, 0.010, 0.114))
    for sx in (-0.014, 0.014):
        add_box(bm_gun, (0.007, 0.011, 0.016), (sx, 0.014, 0.119), bevel=0.0012)
    add_box(bm_gun, (0.008, 0.036, 0.012), (-0.028, -0.046, 0.106))

    # Side shell-carrier saddle backing plate on -X side of receiver
    add_box(bm_gun, (0.009, 0.132, 0.050), (-0.033, -0.024, 0.050))
    for idx in range(5):
        sy = 0.024 - idx * 0.024
        add_box(bm_gun, (0.016, 0.010, 0.022), (-0.040, sy, 0.050))

    new_mesh_object(bpy, "ShotgunGunmetal", bm_gun, mat_gun, smooth_angle_deg=35.0, uv_scale=3.6)

    # --- 2. Polymer Stock, Ergonomic Grip & Checkered Ribbed Pump Forend ---
    bm_poly = bmesh.new()

    sg_grip = [
        (0.060, 0.026),
        (0.012, 0.014),
        (-0.002, -0.024),
        (0.016, -0.078),
        (0.058, -0.068),
        (0.066, -0.016),
    ]
    add_extruded_yz(bm_poly, sg_grip, 0.038, bevel=0.0055)

    # Contoured tactical angled shotgun stock with beveled cheek-rest & grooved buttpad (y_max = 0.283 EXACT!)
    sg_stock = [
        (0.094, 0.056),
        (0.264, 0.052),
        (0.264, -0.048),
        (0.114, -0.006),
    ]
    add_extruded_yz(bm_poly, sg_stock, 0.042, bevel=0.0055)
    # Ergonomic contoured cheek-rest comb & recessed side grip flutes
    add_box(bm_poly, (0.046, 0.108, 0.022), (0.0, 0.188, 0.052), bevel=0.007)
    add_box(bm_poly, (0.046, 0.022, 0.110), (0.0, 0.272, 0.002), bevel=0.004)
    for idx in range(5):
        add_box(bm_poly, (0.042, 0.003, 0.010), (0.0, 0.2815, -0.034 + idx * 0.018))
    add_box(bm_poly, (0.022, 0.072, 0.009), (0.0, -0.016, -0.020))
    add_box(bm_poly, (0.022, 0.010, 0.028), (0.0, -0.050, -0.004))

    new_mesh_object(bpy, "ShotgunPolymer", bm_poly, mat_poly, smooth_angle_deg=40.0, uv_scale=4.5)

    # Animated Checkered Ergonomic Pump Forend (pivoted at underbarrel center)
    bm_pump = bmesh.new()
    pump_profile: list[tuple[float, float]] = [
        (-0.168, 0.022),
        (-0.175, 0.034),
        (-0.188, 0.033),
    ]
    for i in range(6):
        ry = -0.204 - i * 0.026
        pump_profile.extend(
            [
                (ry + 0.005, 0.029),
                (ry - 0.004, 0.0338),
                (ry - 0.014, 0.029),
            ]
        )
    pump_profile.extend(
        [
            (-0.366, 0.030),
            (-0.375, 0.035),
            (-0.384, 0.022),
        ]
    )
    add_lathe_y(bm_pump, pump_profile, center_xz=(0.0, 0.018), segments=14)
    apply_aligned_cylindrical_uvs(
        bm_pump, (0.0, -0.168, 0.018), (0.0, -0.384, 0.018), scale_u=2.0, scale_v=1.5
    )
    new_mesh_object(
        bpy,
        "ShotgunPumpForend",
        bm_pump,
        mat_poly,
        smooth_angle_deg=40.0,
        pivot=(0.0, -0.276, 0.018),
        uv_mode="keep",
    )

    # --- 3. Chrome Steel 12-Gauge Barrel, Compensator, Dual Underbarrel Tube, Rail & Light ---
    bm_steel = bmesh.new()

    add_lathe_y(
        bm_steel,
        [
            (-0.140, 0.0175),
            (-0.478, 0.0170),
            (-0.482, 0.0215),
            (-0.535, 0.0205),  # muzzle face y = -0.535 EXACT
            (-0.535, 0.0135),
            (-0.512, 0.0135),
        ],
        center_xz=(0.0, 0.068),
        segments=16,
        cap_end=True,
    )
    for i in range(3):
        cy = -0.492 - i * 0.014
        add_box(bm_steel, (0.044, 0.006, 0.026), (0.0, cy, 0.068))

    add_lathe_y(
        bm_steel,
        [
            (-0.130, 0.0155),
            (-0.474, 0.0155),
            (-0.478, 0.0175),
            (-0.496, 0.0165),
            (-0.500, 0.0120),
        ],
        center_xz=(0.0, 0.018),
        segments=14,
    )
    for sx in (-1.0, 1.0):
        add_cylinder_between(
            bm_steel, (sx * 0.022, -0.115, 0.024), (sx * 0.022, -0.220, 0.024), 0.0045, 0.0045, segments=6
        )

    # Tactical side flashlight / laser pod on -X side (Ref 08!)
    add_lathe_y(
        bm_steel,
        [
            (-0.365, 0.012),
            (-0.455, 0.013),
            (-0.462, 0.0165),
            (-0.482, 0.0165),
            (-0.482, 0.0125),
        ],
        center_xz=(-0.036, 0.040),
        segments=12,
    )
    add_box(bm_steel, (0.018, 0.022, 0.018), (-0.022, -0.410, 0.044))

    for i in range(13):
        ry = 0.084 - i * 0.030
        if -0.095 < ry < 0.005:
            continue
        add_box(bm_steel, (0.026, 0.015, 0.007), (0.0, ry, 0.102))

    add_box(bm_steel, (0.009, 0.082, 0.024), (0.028, -0.038, 0.058))
    add_cylinder_between(bm_steel, (0.028, -0.006, 0.058), (0.044, -0.006, 0.058), 0.005, 0.0065, segments=8)
    add_box(bm_steel, (0.007, 0.009, 0.024), (0.0, -0.014, -0.002), (0.30, 0.0, 0.0))

    new_mesh_object(bpy, "ShotgunSteel", bm_steel, mat_steel, smooth_angle_deg=34.0, uv_scale=5.0)

    # --- 4. Hazard-Amber / Coyote-Tan EOTech Front Battery Housing & Racing Accents ---
    bm_tan = bmesh.new()
    add_box(bm_tan, (0.044, 0.054, 0.026), (0.0, -0.098, 0.118), bevel=0.004)
    for sx in (-1.0, 1.0):
        add_box(bm_tan, (0.005, 0.046, 0.028), (sx * 0.0355, -0.042, 0.144))
        add_box(bm_tan, (0.006, 0.135, 0.011), (sx * 0.029, -0.310, 0.088))
    add_box(bm_tan, (0.010, 0.018, 0.014), (0.0, -0.474, 0.104))
    new_mesh_object(bpy, "ShotgunHazardTan", bm_tan, mat_tan, smooth_angle_deg=36.0, uv_scale=5.5)

    # --- 5. Side Shell-Carrier 12-Gauge Shotgun Shells (5 red hulls + 5 brass bases!) ---
    bm_shell = bmesh.new()
    bm_brass = bmesh.new()
    for idx in range(5):
        sy = 0.024 - idx * 0.024
        add_cylinder_between(
            bm_shell, (-0.043, sy, 0.032), (-0.043, sy, 0.072), 0.0092, 0.0092, segments=10
        )
        add_cylinder_between(
            bm_brass, (-0.043, sy, 0.070), (-0.043, sy, 0.084), 0.0095, 0.0095, segments=10
        )
        add_cylinder_between(
            bm_brass, (-0.043, sy, 0.083), (-0.043, sy, 0.086), 0.0105, 0.0105, segments=10
        )
    new_mesh_object(bpy, "ShotgunShellHulls", bm_shell, mat_shell, smooth_angle_deg=38.0, uv_mode="none")
    new_mesh_object(bpy, "ShotgunShellBrass", bm_brass, mat_brass, smooth_angle_deg=34.0, uv_mode="none")

    # Animated 12-Gauge Reload Shell (58mm long along -Y, hidden at rest in viewmodels.ts)
    bm_rshell = bmesh.new()
    bm_rbrass = bmesh.new()
    add_cylinder_between(
        bm_rshell, (0.0, -0.050, 0.008), (0.0, -0.094, 0.008), 0.0094, 0.0090, segments=10
    )
    add_cylinder_between(
        bm_rbrass, (0.0, -0.038, 0.008), (0.0, -0.052, 0.008), 0.0096, 0.0096, segments=10
    )
    add_cylinder_between(
        bm_rbrass, (0.0, -0.036, 0.008), (0.0, -0.039, 0.008), 0.0108, 0.0108, segments=10
    )
    reload_shell = MultiMatBMesh()
    reload_shell.merge_bm(bm_rshell, mat_shell, smooth=True)
    reload_shell.merge_bm(bm_rbrass, mat_brass, smooth=True)
    reload_shell.build_object(
        bpy, "ShotgunReloadShell", pivot=(0.0, -0.065, 0.008), smooth_angle_deg=36.0
    )

    # --- 6. Open See-Through EOTech Holographic Reticle (centered at z=0.148 EXACT!) ---
    bm_reticle = bmesh.new()
    add_box(bm_reticle, (0.0028, 0.0026, 0.0028), (0.0, -0.042, 0.148))
    add_box(bm_reticle, (0.0052, 0.0024, 0.0014), (-0.0135, -0.042, 0.148))
    add_box(bm_reticle, (0.0052, 0.0024, 0.0014), (0.0135, -0.042, 0.148))
    add_box(bm_reticle, (0.0014, 0.0024, 0.0052), (0.0, -0.042, 0.1615))
    add_box(bm_reticle, (0.0014, 0.0024, 0.0052), (0.0, -0.042, 0.1345))
    new_mesh_object(bpy, "ShotgunHoloReticle", bm_reticle, mat_reticle, smooth_angle_deg=45.0, uv_mode="none")

    # --- 7. Crisp Glowing #38F5C8 Cyan-Mint Tritium 3-Dot Iron Sights (Front Bead + Twin Rear Dots) ---
    bm_tritium = bmesh.new()
    # Front tritium iron-sight bead nestled between protective front sight wings
    add_cylinder_between(
        bm_tritium, (0.0, -0.471, 0.114), (0.0, -0.477, 0.114), 0.0030, 0.0030, segments=8
    )
    # Twin rear tritium alignment dots mounted cleanly on the rear backup sight posts
    for sx in (-0.014, 0.014):
        add_cylinder_between(
            bm_tritium, (sx, 0.019, 0.121), (sx, 0.013, 0.121), 0.0026, 0.0026, segments=8
        )
    new_mesh_object(bpy, "ShotgunTritiumSights", bm_tritium, mat_tritium, smooth_angle_deg=45.0, uv_mode="none")


# ==============================================================================
# 3. FLAMETHROWER ("SLUDGE-MELTER", 2,500-4,500 tris, <= 8 materials)
# ==============================================================================


def build_flamethrower(bpy: Any) -> None:
    """Industrial Sludge-Melter Flamethrower: perforated cylindrical heat shield, twin rounded
    pressurized acid-green fuel cylinders with brass valve caps, pressure gauge dial, braided
    curved fuel hoses, ergonomic trigger housing, and glowing orange-amber pilot flame igniter.

    Preserved coordinates:
      - Y span: [-0.570, +0.245] (max_dim = 0.815 -> scale 0.82/0.815 = 1.0061)
      - Grip near (0, 0.02, -0.03), nozzle centerline z = 0.068
    """
    # 6 materials (<= 8 budget) — weathered heat-scorched PS3 PBR textures
    fl_dark_alb, fl_dark_rough, fl_dark_bump = pbr.gen_brushed_metal_maps(
        size=256, seed=221, base=(0.15, 0.15, 0.16), wear=0.45, rust=0.22
    )
    mat_dark = pbr.make_pbr_textured_material(
        "FlamerCharcoal",
        fl_dark_alb,
        roughness_map=_half_res_map(fl_dark_rough),
        bump_map=fl_dark_bump,
        bump_strength=0.32,
        metallic=0.75,
        roughness=0.44,
        jpeg_quality=80,
    )

    fl_grn_alb, fl_grn_rough, fl_grn_bump = pbr.gen_painted_armor_maps(
        size=256, seed=222, base=(0.24, 0.62, 0.14), mud_bottom=0.20, scratches=0.45
    )
    mat_green = pbr.make_pbr_textured_material(
        "FlamerAcidGreen",
        fl_grn_alb,
        roughness_map=_half_res_map(fl_grn_rough),
        bump_map=fl_grn_bump,
        bump_strength=0.28,
        metallic=0.22,
        roughness=0.42,
        jpeg_quality=80,
    )

    fl_steel_alb, _fl_steel_rough, fl_steel_bump = pbr.gen_brushed_metal_maps(
        size=128, seed=223, base=(0.50, 0.54, 0.58), wear=0.38, rust=0.14
    )
    mat_steel = pbr.make_pbr_textured_material(
        "FlamerSteelPipe",
        fl_steel_alb,
        bump_map=fl_steel_bump,
        bump_strength=0.24,
        metallic=0.86,
        roughness=0.30,
        jpeg_quality=80,
    )

    fl_brass_alb, _fl_brass_rough, fl_brass_bump = pbr.gen_brushed_metal_maps(
        size=128, seed=224, base=(0.68, 0.52, 0.22), wear=0.36, rust=0.18
    )
    mat_brass = pbr.make_pbr_textured_material(
        "FlamerBrassValve",
        fl_brass_alb,
        bump_map=fl_brass_bump,
        bump_strength=0.22,
        metallic=0.84,
        roughness=0.32,
        jpeg_quality=80,
    )

    fl_haz_alb, _fl_haz_rough, fl_haz_bump = pbr.gen_painted_armor_maps(
        size=128, seed=225, base=(0.86, 0.56, 0.12), mud_bottom=0.18, scratches=0.40
    )
    mat_hazard = pbr.make_pbr_textured_material(
        "FlamerHazardAmber",
        fl_haz_alb,
        bump_map=fl_haz_bump,
        bump_strength=0.22,
        metallic=0.14,
        roughness=0.42,
        jpeg_quality=80,
    )

    mat_flame = make_material(
        bpy,
        "FlamerPilotFlame",
        "#FF881A",
        roughness=0.12,
        metallic=0.0,
        emission_hex="#FF6A00",
        emission_strength=4.4,
    )

    # --- 1. Industrial Chassis, Ergonomic Grips, Carry Handle & Perforated Heat Shield ---
    bm_dark = bmesh.new()

    add_box(bm_dark, (0.074, 0.278, 0.092), (0.0, -0.042, 0.056), bevel=0.007)
    for sx in (-1.0, 1.0):
        add_box(bm_dark, (0.008, 0.210, 0.062), (sx * 0.039, -0.042, 0.058))

    fl_grip = [
        (0.052, 0.022),
        (0.002, 0.016),
        (-0.006, -0.024),
        (0.012, -0.088),
        (0.056, -0.078),
        (0.058, -0.022),
    ]
    add_extruded_yz(bm_dark, fl_grip, 0.038, bevel=0.0055)
    add_box(bm_dark, (0.024, 0.072, 0.010), (0.0, -0.028, -0.024))

    # Rear industrial tubular stabilizer stock (y_max = 0.236 + 0.009 = 0.245 EXACT!)
    add_cylinder_between(bm_dark, (0.0, 0.095, 0.076), (0.0, 0.235, 0.076), 0.016, 0.016, segments=12)
    add_cylinder_between(bm_dark, (0.0, 0.095, 0.030), (0.0, 0.235, 0.008), 0.013, 0.013, segments=10)
    add_box(bm_dark, (0.046, 0.018, 0.098), (0.0, 0.236, 0.042), bevel=0.004)

    # Forward angled vertical foregrip & pommel
    add_cylinder_between(bm_dark, (0.0, -0.242, 0.026), (0.0, -0.264, -0.068), 0.018, 0.016, segments=12)
    add_cylinder_between(bm_dark, (0.0, -0.264, -0.064), (0.0, -0.267, -0.078), 0.022, 0.020, segments=12)

    # Top industrial carry handle arch
    add_box(bm_dark, (0.030, 0.195, 0.018), (0.0, -0.050, 0.146), bevel=0.004)
    add_box(bm_dark, (0.028, 0.024, 0.050), (0.0, 0.034, 0.120), (-0.18, 0.0, 0.0))
    add_box(bm_dark, (0.028, 0.024, 0.050), (0.0, -0.134, 0.120), (0.18, 0.0, 0.0))

    # Perforated cylindrical heat shield: 8 longitudinal ribs + 5 open stiffening rings
    for k in range(8):
        ang = (2.0 * math.pi * k) / 8.0
        cx = math.cos(ang) * 0.034
        cz = 0.068 + math.sin(ang) * 0.034
        add_box(bm_dark, (0.008, 0.300, 0.009), (cx, -0.330, cz), (0.0, -ang, 0.0))
    for ry in (-0.185, -0.255, -0.325, -0.395, -0.465):
        add_hollow_tube_y(
            bm_dark,
            y_back=ry + 0.010,
            y_front=ry - 0.010,
            z_center=0.068,
            r_inner=0.030,
            r_outer=0.039,
            segments=16,
            bevel_depth=0.0,
        )

    # Flared dark nozzle shroud bell
    add_hollow_tube_y(
        bm_dark,
        y_back=-0.482,
        y_front=-0.536,
        z_center=0.068,
        r_inner=0.026,
        r_outer=0.043,
        segments=18,
        bevel_depth=0.0025,
    )

    # Open sights: rear ring on the carry handle, front tower on the collar, sight line z = 0.180
    add_box(bm_dark, (0.020, 0.024, 0.010), (0.0, 0.014, 0.1575), bevel=0.0015)
    add_hollow_tube_y(
        bm_dark, y_back=0.0175, y_front=0.0105, z_center=0.180, r_inner=0.0150, r_outer=0.0185, segments=20, bevel_depth=0.0
    )
    add_box(bm_dark, (0.030, 0.052, 0.008), (0.0, -0.468, 0.106), bevel=0.0015)
    add_extruded_yz(bm_dark, [(-0.446, 0.108), (-0.490, 0.108), (-0.470, 0.172), (-0.464, 0.172)], 0.0060, bevel=0.0)

    new_mesh_object(bpy, "FlamerChassis", bm_dark, mat_dark, smooth_angle_deg=36.0, uv_scale=3.4)

    # --- 2. Animated Twin Pressurized Acid-Green Fuel Canisters + Brass Valves ---
    for tank_name, sx in (("FlamerFuelTankL", -1.0), ("FlamerFuelTankR", 1.0)):
        bm_tank_green = bmesh.new()
        tank_prof: list[tuple[float, float]] = []
        for s in range(4):
            a = (math.pi * 0.5) * (s / 3.0)
            tank_prof.append((0.028 + math.cos(a) * 0.036, max(0.006, math.sin(a) * 0.043)))
        tank_prof.extend(
            [
                (-0.088, 0.043),
                (-0.095, 0.045),
                (-0.102, 0.043),
                (-0.208, 0.043),
            ]
        )
        for s in range(1, 4):
            a = (math.pi * 0.5) * (s / 3.0)
            tank_prof.append((-0.208 - math.sin(a) * 0.036, max(0.008, math.cos(a) * 0.043)))
        add_lathe_y(bm_tank_green, tank_prof, center_xz=(sx * 0.072, 0.026), segments=16)
        apply_aligned_cylindrical_uvs(
            bm_tank_green,
            (sx * 0.072, -0.244, 0.026),
            (sx * 0.072, 0.064, 0.026),
            scale_u=1.0,
            scale_v=1.0,
            up_hint=(sx, 0.0, 0.5),
        )

        bm_tank_brass = bmesh.new()
        add_lathe_y(
            bm_tank_brass,
            [
                (-0.236, 0.018),
                (-0.248, 0.019),
                (-0.262, 0.014),
            ],
            center_xz=(sx * 0.072, 0.026),
            segments=10,
        )
        add_cylinder_between(
            bm_tank_brass,
            (sx * 0.072, 0.056, 0.026),
            (sx * 0.072, 0.072, 0.026),
            0.014,
            0.011,
            segments=10,
        )
        add_cylinder_between(
            bm_tank_brass,
            (sx * 0.072, -0.088, 0.068),
            (sx * 0.072, -0.088, 0.082),
            0.011,
            0.013,
            segments=10,
        )

        tank_builder = MultiMatBMesh()
        tank_builder.merge_bm(bm_tank_green, mat_green, smooth=True)
        tank_builder.merge_bm(bm_tank_brass, mat_brass, smooth=True, uv_scale=6.5)
        tank_builder.build_object(
            bpy, tank_name, pivot=(sx * 0.072, -0.095, 0.026), smooth_angle_deg=38.0
        )

    # --- 3. Steel Inner Burner Pipe, Tank Clamps, Braided Hoses & Gauge Bezel ---
    bm_steel = bmesh.new()

    add_lathe_y(
        bm_steel,
        [
            (-0.165, 0.022),
            (-0.485, 0.020),
            (-0.525, 0.023),
            (-0.525, 0.016),
            (-0.495, 0.016),
        ],
        center_xz=(0.0, 0.068),
        segments=14,
    )

    for sx in (-1.0, 1.0):
        for cy in (-0.018, -0.162):
            add_cylinder_between(
                bm_steel, (sx * 0.072, cy, 0.026), (sx * 0.072, cy - 0.018, 0.026), 0.0465, 0.0465, segments=14
            )
            add_box(bm_steel, (0.030, 0.016, 0.022), (sx * 0.044, cy - 0.009, 0.040))

        hose_pts = [
            (sx * 0.072, -0.252, 0.026),
            (sx * 0.076, -0.285, 0.032),
            (sx * 0.062, -0.312, 0.048),
            (sx * 0.042, -0.308, 0.064),
            (sx * 0.024, -0.292, 0.068),
        ]
        add_swept_tube(bm_steel, hose_pts, [0.0095] * len(hose_pts), segments=8)

    add_cylinder_between(bm_steel, (0.042, -0.016, 0.098), (0.056, -0.002, 0.114), 0.022, 0.022, segments=14)
    add_swept_tube(
        bm_steel,
        [
            (0.0, -0.400, 0.032),
            (0.0, -0.455, 0.020),
            (0.0, -0.556, 0.020),
            (0.0, -0.558, 0.054),
        ],
        [0.0085, 0.0075, 0.0075, 0.0065],
        segments=8,
    )
    add_box(bm_steel, (0.008, 0.010, 0.026), (0.0, -0.022, 0.000), (0.28, 0.0, 0.0))

    new_mesh_object(bpy, "FlamerSteelHardware", bm_steel, mat_steel, smooth_angle_deg=34.0, uv_scale=4.5)

    # --- 4. Brass Pilot Nozzle Coupling (tank valves are on FlamerFuelTankL/R) ---
    bm_brass = bmesh.new()
    add_cylinder_between(bm_brass, (0.0, -0.558, 0.048), (0.0, -0.558, 0.060), 0.0095, 0.008, segments=8)
    new_mesh_object(bpy, "FlamerBrassFittings", bm_brass, mat_brass, smooth_angle_deg=34.0, uv_scale=6.5)

    # --- 5. Hazard-Amber Warning Collar & Pressure Gauge Dial ---
    bm_hazard = bmesh.new()
    add_cylinder_between(bm_hazard, (0.0, -0.448, 0.068), (0.0, -0.478, 0.068), 0.041, 0.041, segments=16)
    add_cylinder_between(bm_hazard, (0.053, -0.005, 0.111), (0.058, 0.001, 0.116), 0.0175, 0.0175, segments=14)
    for sx in (-1.0, 1.0):
        add_box(bm_hazard, (0.004, 0.075, 0.012), (sx * 0.043, -0.095, 0.078))
    add_box(bm_hazard, (0.0045, 0.0075, 0.0100), (0.0, -0.467, 0.1745))  # front sight tip, top at z = 0.1795
    new_mesh_object(bpy, "FlamerHazardAccents", bm_hazard, mat_hazard, smooth_angle_deg=36.0, uv_scale=5.0)

    # --- 6. Glowing Orange-Amber Pilot Flame & Nozzle Glow ---
    bm_flame = bmesh.new()
    # Sleek teardrop pilot flame curving to y = -0.570 EXACT!
    add_swept_tube(
        bm_flame,
        [
            (0.0, -0.558, 0.058),
            (0.0, -0.562, 0.072),
            (0.0, -0.566, 0.088),
            (0.0, -0.570, 0.106),
        ],
        [0.006, 0.0115, 0.0075, 0.0018],
        segments=10,
    )
    add_cylinder_between(bm_flame, (0.0, -0.518, 0.068), (0.0, -0.530, 0.068), 0.016, 0.010, segments=12)
    new_mesh_object(bpy, "FlamerPilotGlow", bm_flame, mat_flame, smooth_angle_deg=65.0, uv_mode="none")


# ==============================================================================
# 4. WONDERBOY STUDDED BAT (Ref 07, 1,800-3,200 tris, <= 7 materials)
# ==============================================================================


def build_wonderboy_bat(bpy: Any) -> None:
    """Ref 07 WONDERBOY Studded Baseball Bat: smooth lathe-turned matte-black bat held upright
    with slight -Y forward lean, ribbed black athletic grip tape + knob, crimson crown/stripes
    & dark dried crimson blood streaks, and chunky metallic hex bolts/nuts & washers.

    Preserved coordinates:
      - Tilt: Euler((-0.26, 0.0, 0.0), "XYZ"), grip centered at z_local = 0.0
      - Pommel bottom at z_local = -0.075, top crown bolt spike at z_local = +0.756
    """
    # 5 materials (<= 7 budget) — rich stained ash wood, athletic tape, chipped crimson & brushed steel
    wb_wood_alb, wb_wood_rough, wb_wood_bump = pbr.gen_wood_bat_maps(
        size=256, seed=91, blood_tip=0.55
    )
    mat_black = pbr.make_pbr_textured_material(
        "WonderboyMatteBlack",
        wb_wood_alb,
        roughness_map=_half_res_map(wb_wood_rough),
        bump_map=wb_wood_bump,
        bump_strength=0.34,
        metallic=0.08,
        roughness=0.38,
        jpeg_quality=82,
    )

    wb_grip_alb, wb_grip_rough, wb_grip_bump = pbr.gen_fabric_denim_maps(
        size=128, seed=232, base=(0.13, 0.14, 0.16), mud=0.18
    )
    mat_grip = pbr.make_pbr_textured_material(
        "WonderboyTapeGrip",
        wb_grip_alb,
        roughness_map=wb_grip_rough,
        bump_map=wb_grip_bump,
        bump_strength=0.36,
        metallic=0.03,
        roughness=0.84,
        jpeg_quality=80,
    )

    wb_crim_alb, _wb_crim_rough, wb_crim_bump = pbr.gen_painted_armor_maps(
        size=128, seed=233, base=(0.74, 0.11, 0.13), mud_bottom=0.04, scratches=0.45
    )
    mat_crimson = pbr.make_pbr_textured_material(
        "WonderboyCrimson",
        wb_crim_alb,
        bump_map=wb_crim_bump,
        bump_strength=0.26,
        metallic=0.14,
        roughness=0.36,
        jpeg_quality=80,
    )

    mat_blood = make_material(bpy, "WonderboyDriedBlood", "#5C080E", roughness=0.14, metallic=0.05)

    wb_bolt_alb, _wb_bolt_rough, wb_bolt_bump = pbr.gen_brushed_metal_maps(
        size=128, seed=234, base=(0.56, 0.60, 0.66), wear=0.38, rust=0.08
    )
    mat_bolts = pbr.make_pbr_textured_material(
        "WonderboySteelBolts",
        wb_bolt_alb,
        bump_map=wb_bolt_bump,
        bump_strength=0.22,
        metallic=0.88,
        roughness=0.26,
        jpeg_quality=80,
    )

    tilt = Euler((-0.26, 0.0, 0.0), "XYZ").to_matrix().to_4x4()

    def bat_pt(z_local: float, x_off: float = 0.0, y_off: float = 0.0) -> tuple[float, float, float]:
        v = tilt @ Vector((x_off, y_off, z_local))
        return (v.x, v.y, v.z)

    # --- 1. Smooth Lathe-Turned Stained-Ash Baseball Bat Barrel (Cylindrical UVs Along Bat Axis) ---
    bm_black = bmesh.new()
    bat_profile = [
        (0.110, 0.0158),
        (0.180, 0.0176),
        (0.260, 0.0222),
        (0.350, 0.0294),
        (0.435, 0.0362),
        (0.515, 0.0398),
        (0.600, 0.0414),
        (0.672, 0.0408),
    ]
    add_lathe_z(bm_black, bat_profile, segments=20, xform=tilt, cap_bottom=True, cap_top=True)
    apply_aligned_cylindrical_uvs(
        bm_black, bat_pt(0.110), bat_pt(0.672), scale_u=1.0, scale_v=1.0, up_hint=(0.0, 1.0, 0.0)
    )
    new_mesh_object(bpy, "WonderboyBarrel", bm_black, mat_black, smooth_angle_deg=55.0, uv_mode="keep")

    # --- 2. Concentric Ribbed Athletic Grip Tape & Pommel Knob Centered at (0, 0, 0) ---
    bm_grip = bmesh.new()
    knob_profile = [
        (-0.075, 0.014),
        (-0.072, 0.025),
        (-0.064, 0.0275),
        (-0.056, 0.0245),
        (-0.048, 0.0175),
        (0.118, 0.0165),
    ]
    add_lathe_z(bm_grip, knob_profile, segments=16, xform=tilt)

    # Concentric angled ribbed grip tape wraps rotated around each band's local center!
    for i in range(7):
        gz_mid = -0.034 + i * 0.022
        band_xform = (
            tilt
            @ Matrix.Translation(Vector((0.0, 0.0, gz_mid)))
            @ Euler((0.06, 0.03, i * 0.45), "XYZ").to_matrix().to_4x4()
        )
        add_lathe_z(
            bm_grip,
            [
                (-0.0085, 0.0168),
                (-0.0045, 0.0190),
                (0.0045, 0.0190),
                (0.0085, 0.0168),
            ],
            segments=12,
            xform=band_xform,
            cap_bottom=False,
            cap_top=False,
        )
    apply_aligned_cylindrical_uvs(
        bm_grip, bat_pt(-0.075), bat_pt(0.118), scale_u=1.5, scale_v=2.0, up_hint=(0.0, 1.0, 0.0)
    )
    new_mesh_object(bpy, "WonderboyGripTape", bm_grip, mat_grip, smooth_angle_deg=45.0, uv_mode="keep")

    # --- 3. Ref 07 Crimson Crown Dome, Collar & Racing Stripes ---
    bm_crimson = bmesh.new()
    crown_profile = [
        (0.666, 0.0412),
        (0.692, 0.0392),
        (0.714, 0.0332),
        (0.727, 0.0220),
        (0.733, 0.0080),
    ]
    add_lathe_z(bm_crimson, crown_profile, segments=20, xform=tilt)
    add_lathe_z(
        bm_crimson,
        [(0.114, 0.0166), (0.117, 0.0182), (0.128, 0.0184), (0.131, 0.0170)],
        segments=16,
        xform=tilt,
    )
    add_lathe_z(
        bm_crimson,
        [(0.402, 0.0345), (0.406, 0.0366), (0.422, 0.0376), (0.426, 0.0360)],
        segments=18,
        xform=tilt,
    )
    for ang_deg in (-36.0, 36.0, 144.0, 216.0):
        ang = math.radians(ang_deg)
        ca, sa = math.cos(ang), math.sin(ang)
        stripe_pts = [
            bat_pt(0.428, ca * 0.0365, sa * 0.0365),
            bat_pt(0.550, ca * 0.0408, sa * 0.0408),
            bat_pt(0.672, ca * 0.0412, sa * 0.0412),
        ]
        add_swept_tube(bm_crimson, stripe_pts, [0.0038, 0.0042, 0.0036], segments=6)
    new_mesh_object(bpy, "WonderboyCrimsonTrim", bm_crimson, mat_crimson, smooth_angle_deg=50.0, uv_scale=2.4)

    # --- 4. Dark Wet Crimson Blood Streaks on Impact Zone ---
    bm_blood = bmesh.new()
    streak_specs = [
        (0.49, 0.65, -10.0, 0.0065),
        (0.53, 0.68, 12.0, 0.0055),
        (0.46, 0.61, 82.0, 0.0050),
        (0.55, 0.69, 175.0, 0.0060),
        (0.50, 0.64, -96.0, 0.0052),
    ]
    for z0, z1, deg, rad in streak_specs:
        a0 = math.radians(deg)
        a1 = math.radians(deg + 9.0)
        pts = [
            bat_pt(z0, math.cos(a0) * 0.0398, math.sin(a0) * 0.0398),
            bat_pt((z0 + z1) * 0.5, math.cos((a0 + a1) * 0.5) * 0.0416, math.sin((a0 + a1) * 0.5) * 0.0416),
            bat_pt(z1, math.cos(a1) * 0.0412, math.sin(a1) * 0.0412),
        ]
        add_swept_tube(bm_blood, pts, [rad * 0.55, rad, rad * 0.45], segments=6)
    new_mesh_object(bpy, "WonderboyBloodStreaks", bm_blood, mat_blood, smooth_angle_deg=65.0, uv_mode="none")

    # --- 5. Chunky Metallic Steel Hex Bolts, Washers & Nuts Studded Through Bat Head (Ref 07!) ---
    bm_bolts = bmesh.new()
    bolt_rows = [
        (0.465, 0.0382, 0.0),
        (0.535, 0.0405, 45.0),
        (0.605, 0.0414, 15.0),
        (0.668, 0.0398, 60.0),
    ]
    for bz, br, phase_deg in bolt_rows:
        for k in range(4):
            ang = math.radians(phase_deg + k * 90.0)
            cx, cy = math.cos(ang), math.sin(ang)
            p_base = bat_pt(bz, cx * (br - 0.005), cy * (br - 0.005))
            p_wash = bat_pt(bz, cx * (br + 0.005), cy * (br + 0.005))
            p_nut = bat_pt(bz, cx * (br + 0.017), cy * (br + 0.017))
            p_tip = bat_pt(bz, cx * (br + 0.029), cy * (br + 0.029))
            add_cylinder_between(bm_bolts, p_base, p_wash, 0.0145, 0.0145, segments=8)
            add_cylinder_between(bm_bolts, p_wash, p_nut, 0.0115, 0.0112, segments=6)
            add_cylinder_between(bm_bolts, p_nut, p_tip, 0.0062, 0.0050, segments=6)

    # Top crown hex washer + heavy spike bolt (z_local = +0.756 EXACT!)
    add_cylinder_between(bm_bolts, bat_pt(0.722), bat_pt(0.731), 0.017, 0.017, segments=10)
    add_cylinder_between(bm_bolts, bat_pt(0.730), bat_pt(0.744), 0.013, 0.0125, segments=6)
    add_cylinder_between(bm_bolts, bat_pt(0.743), bat_pt(0.756), 0.0075, 0.0052, segments=6)

    new_mesh_object(bpy, "WonderboySteelBolts", bm_bolts, mat_bolts, smooth_angle_deg=30.0, uv_scale=6.5)


# ==============================================================================
# 5. TACTICAL HANDS VIEWMODEL (Ref 05 / 07 / 08)
# ==============================================================================


def build_tactical_hands(bpy: Any) -> None:
    """First-person commando gloved tactical hands & rolled sleeves gripping rifle/shotgun.
    Oriented along -Y. Because Babylon's glTF __root__ reflects X -> -X, Blender -X maps to
    screen-RIGHT (+X) and Blender +X maps to screen-LEFT (-X):
      - HandRight (trigger hand) sits on Blender -X (pivot (-0.014, 0.018, -0.028)) -> screen-RIGHT.
      - HandLeft (support hand) sits on Blender +X (pivot (+0.024, -0.222, 0.030)) -> screen-LEFT.
    """
    # 6 materials (<= 6 budget) — ballistic weave, carbon knuckles, tattooed forearms, rolled cuffs & watch steel
    th_glv_alb, th_glv_rough, th_glv_bump = pbr.gen_fabric_denim_maps(
        size=128, seed=240, base=(0.16, 0.18, 0.21), mud=0.14
    )
    mat_glove = pbr.make_pbr_textured_material(
        "HandsGloveBlack",
        th_glv_alb,
        roughness_map=th_glv_rough,
        bump_map=th_glv_bump,
        bump_strength=0.34,
        metallic=0.06,
        roughness=0.68,
        jpeg_quality=78,
    )

    th_knk_alb, th_knk_rough, th_knk_bump = pbr.gen_brushed_metal_maps(
        size=128, seed=242, base=(0.26, 0.30, 0.35), wear=0.38, rust=0.0
    )
    mat_knuckle = pbr.make_pbr_textured_material(
        "HandsKnuckleCarbon",
        th_knk_alb,
        roughness_map=th_knk_rough,
        bump_map=th_knk_bump,
        bump_strength=0.30,
        metallic=0.55,
        roughness=0.30,
        jpeg_quality=78,
    )

    th_skin_alb, th_skin_rough, th_skin_bump = pbr.gen_tactical_skin_tattoo_maps(
        size=256, seed=141
    )
    mat_skin = pbr.make_pbr_textured_material(
        "HandsSkinTan",
        th_skin_alb,
        roughness_map=_half_res_map(th_skin_rough),
        bump_map=th_skin_bump,
        bump_strength=0.24,
        metallic=0.02,
        roughness=0.60,
        jpeg_quality=80,
    )

    th_slv_alb, th_slv_rough, th_slv_bump = pbr.gen_fabric_denim_maps(
        size=256, seed=241, base=(0.19, 0.21, 0.24), mud=0.22
    )
    mat_sleeve = pbr.make_pbr_textured_material(
        "HandsSleeveCharcoal",
        th_slv_alb,
        roughness_map=_half_res_map(th_slv_rough),
        bump_map=th_slv_bump,
        bump_strength=0.36,
        metallic=0.04,
        roughness=0.78,
        jpeg_quality=78,
    )

    th_str_alb, _th_str_rough, th_str_bump = pbr.gen_painted_armor_maps(
        size=128, seed=243, base=(0.32, 0.36, 0.24), mud_bottom=0.20, scratches=0.28
    )
    mat_strap = pbr.make_pbr_textured_material(
        "HandsStrapOlive",
        th_str_alb,
        bump_map=th_str_bump,
        bump_strength=0.26,
        metallic=0.08,
        roughness=0.74,
        jpeg_quality=78,
    )

    mat_watch = make_material(bpy, "HandsWatchHardware", "#768492", roughness=0.26, metallic=0.84)

    # --- RIGHT TRIGGER HAND (Blender -X -> Babylon screen-RIGHT +X) ---
    bm_r_glove = bmesh.new()
    bm_r_knuckle = bmesh.new()
    bm_r_skin = bmesh.new()
    bm_r_sleeve = bmesh.new()
    bm_r_strap = bmesh.new()
    bm_r_hw = bmesh.new()

    # Contoured palm & dorsal glove reinforcement
    add_box(bm_r_glove, (0.044, 0.072, 0.076), (-0.014, 0.018, -0.028), (0.28, 0.0, 0.10), bevel=0.012)
    # Sculpted carbon dorsal metacarpal guard + 4 segmented knuckle armor domes
    add_box(bm_r_knuckle, (0.012, 0.052, 0.020), (-0.035, 0.010, -0.014), (0.28, 0.0, 0.10), bevel=0.0035)
    for k_idx in range(4):
        kz = -0.004 - k_idx * 0.017
        ky = -0.005 + k_idx * 0.005
        add_box(bm_r_knuckle, (0.014, 0.013, 0.013), (-0.036, ky, kz), (0.28, 0.0, 0.10), bevel=0.003)
    # Articulated trigger finger, 3 grip fingers & thumb
    add_swept_tube(
        bm_r_glove,
        [(-0.024, -0.008, -0.002), (-0.022, -0.032, 0.002), (-0.008, -0.042, 0.002)],
        [0.010, 0.009, 0.0075],
        segments=8,
    )
    for idx in range(3):
        fz = -0.022 - idx * 0.021
        fy = 0.000 + idx * 0.008
        add_swept_tube(
            bm_r_glove,
            [(-0.028, fy, fz), (-0.012, fy - 0.024, fz - 0.004), (0.016, fy - 0.020, fz - 0.004)],
            [0.010, 0.0095, 0.008],
            segments=8,
        )
    add_swept_tube(
        bm_r_glove,
        [(-0.006, 0.034, -0.004), (0.018, 0.022, 0.010), (0.024, 0.000, 0.016)],
        [0.012, 0.0105, 0.0085],
        segments=8,
    )
    # Glove wrist cuff + olive Velcro tactical wrist strap + steel D-ring clasp
    add_swept_tube(
        bm_r_glove,
        [(-0.024, 0.044, -0.046), (-0.034, 0.066, -0.057), (-0.042, 0.088, -0.068)],
        [0.033, 0.0355, 0.034],
        segments=12,
    )
    add_cylinder_between(bm_r_strap, (-0.034, 0.068, -0.058), (-0.043, 0.088, -0.068), 0.0375, 0.0375, segments=12)
    add_box(bm_r_hw, (0.008, 0.018, 0.022), (-0.072, 0.078, -0.062), (0.32, 0.0, 0.35), bevel=0.002)

    # Natural 5-station anatomical forearm contour (wrist -> flexor belly -> cuff tuck)
    add_swept_tube(
        bm_r_skin,
        [
            (-0.042, 0.084, -0.066),
            (-0.048, 0.102, -0.074),
            (-0.055, 0.122, -0.083),
            (-0.061, 0.140, -0.091),
            (-0.066, 0.156, -0.098),
        ],
        [0.033, 0.035, 0.0395, 0.042, 0.040],
        segments=12,
    )
    # Multi-ring folded/rolled ripstop jacket sleeve cuff + smooth tapered rear cuff (exact extent!)
    add_swept_tube(
        bm_r_sleeve,
        [
            (-0.061, 0.142, -0.092),
            (-0.065, 0.152, -0.096),
            (-0.071, 0.168, -0.104),
            (-0.077, 0.184, -0.112),
            (-0.089, 0.224, -0.130),
            (-0.101, 0.264, -0.146),
            (-0.104, 0.275, -0.150),
        ],
        [0.042, 0.053, 0.0545, 0.0485, 0.0515, 0.0505, 0.045],
        segments=12,
    )

    apply_aligned_cylindrical_uvs(
        bm_r_skin, (-0.042, 0.084, -0.066), (-0.066, 0.156, -0.098), scale_u=1.0, scale_v=1.0, up_hint=(0.0, 0.0, 1.0)
    )
    apply_aligned_cylindrical_uvs(
        bm_r_sleeve, (-0.061, 0.142, -0.092), (-0.104, 0.275, -0.150), scale_u=1.4, scale_v=0.92, up_hint=(0.0, 0.0, 1.0)
    )

    hand_right = MultiMatBMesh()
    hand_right.merge_bm(bm_r_glove, mat_glove, smooth=True, uv_scale=7.5)
    hand_right.merge_bm(bm_r_knuckle, mat_knuckle, smooth=True, uv_scale=9.0)
    hand_right.merge_bm(bm_r_strap, mat_strap, smooth=True, uv_scale=7.0)
    hand_right.merge_bm(bm_r_hw, mat_watch, smooth=True)
    hand_right.merge_bm(bm_r_skin, mat_skin, smooth=True)
    hand_right.merge_bm(bm_r_sleeve, mat_sleeve, smooth=True)
    hand_right.build_object(
        bpy, "HandRight", pivot=(-0.014, 0.018, -0.028), smooth_angle_deg=52.0
    )

    # --- LEFT SUPPORT HAND (Blender +X -> Babylon screen-LEFT -X) ---
    bm_l_glove = bmesh.new()
    bm_l_knuckle = bmesh.new()
    bm_l_skin = bmesh.new()
    bm_l_sleeve = bmesh.new()
    bm_l_strap = bmesh.new()
    bm_l_hw = bmesh.new()

    add_box(bm_l_glove, (0.048, 0.074, 0.066), (0.024, -0.222, 0.030), (0.12, 0.25, -0.18), bevel=0.012)
    # Sculpted dorsal carbon plate + 4 distinct knuckle armor ridges
    add_box(bm_l_knuckle, (0.012, 0.056, 0.020), (0.045, -0.226, 0.036), (0.12, 0.25, -0.18), bevel=0.0035)
    for k_idx in range(4):
        ky = -0.200 - k_idx * 0.017
        add_box(bm_l_knuckle, (0.014, 0.013, 0.014), (0.048, ky, 0.034), (0.12, 0.25, -0.18), bevel=0.003)
    for idx in range(4):
        fy = -0.198 - idx * 0.018
        add_swept_tube(
            bm_l_glove,
            [(0.032, fy, 0.018), (-0.002, fy - 0.004, 0.010), (-0.030, fy - 0.004, 0.028)],
            [0.010, 0.0092, 0.008],
            segments=8,
        )
    add_swept_tube(
        bm_l_glove,
        [(0.034, -0.194, 0.046), (0.034, -0.228, 0.068), (0.026, -0.258, 0.076)],
        [0.0125, 0.011, 0.009],
        segments=8,
    )
    add_swept_tube(
        bm_l_glove,
        [(0.044, -0.192, 0.014), (0.059, -0.169, 0.000), (0.074, -0.146, -0.014)],
        [0.033, 0.0355, 0.034],
        segments=12,
    )
    # Paracord/olive tactical watch band + rugged octagonal tactical field wristwatch on left wrist!
    add_cylinder_between(bm_l_strap, (0.062, -0.164, -0.004), (0.076, -0.142, -0.016), 0.0385, 0.0385, segments=12)
    add_cylinder_between(bm_l_hw, (0.069, -0.153, 0.025), (0.069, -0.153, 0.037), 0.019, 0.0175, segments=8)
    add_cylinder_between(bm_l_glove, (0.069, -0.153, 0.036), (0.069, -0.153, 0.039), 0.014, 0.014, segments=8)
    add_box(bm_l_hw, (0.006, 0.007, 0.006), (0.087, -0.153, 0.031))

    # Natural 5-station anatomical left forearm contour
    add_swept_tube(
        bm_l_skin,
        [
            (0.072, -0.148, -0.014),
            (0.085, -0.128, -0.027),
            (0.100, -0.104, -0.041),
            (0.114, -0.082, -0.055),
            (0.126, -0.064, -0.066),
        ],
        [0.0335, 0.0355, 0.0405, 0.0425, 0.0405],
        segments=12,
    )
    # Multi-ring folded/rolled ripstop jacket sleeve cuff + smooth tapered rear cuff (exact extent!)
    add_swept_tube(
        bm_l_sleeve,
        [
            (0.117, -0.078, -0.058),
            (0.125, -0.065, -0.066),
            (0.136, -0.048, -0.076),
            (0.150, -0.026, -0.090),
            (0.178, 0.020, -0.118),
            (0.202, 0.058, -0.141),
            (0.210, 0.072, -0.148),
        ],
        [0.043, 0.0545, 0.056, 0.050, 0.053, 0.052, 0.046],
        segments=12,
    )

    apply_aligned_cylindrical_uvs(
        bm_l_skin, (0.072, -0.148, -0.014), (0.126, -0.064, -0.066), scale_u=1.0, scale_v=1.0, up_hint=(0.0, 0.0, 1.0)
    )
    apply_aligned_cylindrical_uvs(
        bm_l_sleeve, (0.117, -0.078, -0.058), (0.210, 0.072, -0.148), scale_u=1.4, scale_v=0.92, up_hint=(0.0, 0.0, 1.0)
    )

    hand_left = MultiMatBMesh()
    hand_left.merge_bm(bm_l_glove, mat_glove, smooth=True, uv_scale=7.5)
    hand_left.merge_bm(bm_l_knuckle, mat_knuckle, smooth=True, uv_scale=9.0)
    hand_left.merge_bm(bm_l_strap, mat_strap, smooth=True, uv_scale=7.0)
    hand_left.merge_bm(bm_l_hw, mat_watch, smooth=True)
    hand_left.merge_bm(bm_l_skin, mat_skin, smooth=True)
    hand_left.merge_bm(bm_l_sleeve, mat_sleeve, smooth=True)
    hand_left.build_object(
        bpy, "HandLeft", pivot=(0.024, -0.222, 0.030), smooth_angle_deg=52.0
    )


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "assault-rifle")
    if variant == "assault-rifle":
        build_assault_rifle(bpy)
    elif variant == "holo-shotgun":
        build_holo_shotgun(bpy)
    elif variant == "flamethrower":
        build_flamethrower(bpy)
    elif variant == "wonderboy-bat":
        build_wonderboy_bat(bpy)
    elif variant == "tactical-hands":
        build_tactical_hands(bpy)
    else:
        raise ValueError(f"Unknown weapons variant: {variant!r}")
