"""Procedural Blender generator for Sludge Squad PS3-era Set-Dressing & Outpost Hub Models.

All models face -Y in Blender (+Z forward in glTF), Z-up, smooth-shaded with crisp edge-split
bevels, grounded flush at z = 0, and UV-textured via `_pbr_textures.py`.

Variants (via params["variant"]):
  - "wrecked-car":       Burned-out boxy 80s Pacific Northwest utility pickup/sedan wreck with
                         scorched rusted sheet metal, crushed angled roof pillars, open broken
                         window frames, twisted askew hood exposing charred V8 engine block, and
                         4 deflated mud-sunk rubber wheels (targetMaxExtent: 4.5, <= 7 mats).
  - "sandbag-bunker":    Curved chest-high (~1.15m) military fighting position built from staggered
                         bulging weathered burlap sandbags with damp mud-soaked lower course and
                         dark weathered timber/steel revetment stakes (targetMaxExtent: 4.0, <= 5 mats).
  - "barracks-terminal": 80s tactical war-room Mission Table & angled CRT radar console for Leon's
                         Outpost Barracks: olive-steel frame, glowing green/amber topographic
                         Sludge Valley CRT monitors, tactical radio transceiver, coiled handset,
                         status LEDs, and scattered map folders (targetMaxExtent: 2.2, <= 7 mats).
  - "range-target":      Reactive hinged steel firing-range commando silhouette with articulated
                         hierarchy: `BaseFrame` (bolted baseplate + hinge brackets at z = 0) and
                         `TargetPlate` (child mesh with local origin at exact hinge pivot
                         (0, 0, 0.25) extending z = 0..1.60 so TargetPlate.rotation.x knocks it
                         backward flat when shot and pops upright cleanly) (targetHeight: 1.85).
"""

from __future__ import annotations

import math
import os
import sys
from typing import Any

import bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector

_THIS_DIR = os.path.dirname(os.path.abspath(__file__))
if _THIS_DIR not in sys.path:
    sys.path.insert(0, _THIS_DIR)

import _pbr_textures as pbr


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
    roughness: float = 0.5,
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


def merge_tmp(bm: bmesh.types.BMesh, tmp: bmesh.types.BMesh) -> None:
    tmp.verts.index_update()
    vert_map = {v.index: bm.verts.new(v.co) for v in tmp.verts}
    for f in tmp.faces:
        try:
            bm.faces.new([vert_map[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


def merge_tmp_with_uvs(bm: bmesh.types.BMesh, tmp: bmesh.types.BMesh) -> None:
    """Merge `tmp` into `bm` while preserving active per-loop UVs."""
    src_uv = tmp.loops.layers.uv.active
    dst_uv = bm.loops.layers.uv.verify() if src_uv is not None else None
    tmp.verts.index_update()
    vert_map = {v.index: bm.verts.new(v.co) for v in tmp.verts}
    for f in tmp.faces:
        try:
            nf = bm.faces.new([vert_map[v.index] for v in f.verts])
            if src_uv is not None and dst_uv is not None:
                for sl, dl in zip(f.loops, nf.loops):
                    dl[dst_uv].uv = sl[src_uv].uv.copy()
        except ValueError:
            pass
    tmp.free()


class MultiMatBMesh:
    """Accumulates sub-meshes with per-face materials & UVs into one multi-material Blender object."""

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

    def merge_bm(self, tmp: bmesh.types.BMesh, mat: Any, *, smooth: bool = True) -> None:
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        m_idx = self.mat_index(mat)
        src_uv = tmp.loops.layers.uv.active
        dst_uv = self.bm.loops.layers.uv.verify() if src_uv is not None else None
        tmp.verts.index_update()
        vert_map = {v.index: self.bm.verts.new(v.co) for v in tmp.verts}
        for f in tmp.faces:
            try:
                nf = self.bm.faces.new([vert_map[v.index] for v in f.verts])
                nf.material_index = m_idx
                nf.smooth = smooth
                if src_uv is not None and dst_uv is not None:
                    for src_l, dst_l in zip(f.loops, nf.loops):
                        dst_l[dst_uv].uv = src_l[src_uv].uv.copy()
            except ValueError:
                pass
        tmp.free()

    def build_object(
        self,
        bpy: Any,
        name: str,
        *,
        location: tuple[float, float, float] = (0.0, 0.0, 0.0),
        parent: Any = None,
        split_angle_deg: float | None = 38.0,
    ) -> Any:
        if split_angle_deg is not None:
            thresh = math.radians(split_angle_deg)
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
        if parent is not None:
            obj.parent = parent
            obj.matrix_parent_inverse = Matrix.Identity(4)
        obj.location = Vector(location)
        return obj


def new_mesh_object(
    bpy: Any,
    name: str,
    bm: bmesh.types.BMesh,
    mat: Any,
    *,
    smooth_angle_deg: float | None = 38.0,
    uv_mode: str = "none",
    uv_scale: float = 1.0,
    uv_axis: str = "Z",
    uv_scale_u: float = 1.0,
    uv_scale_v: float = 1.0,
    uv_z_min: float = 0.0,
    uv_z_max: float = 1.0,
    location: tuple[float, float, float] = (0.0, 0.0, 0.0),
    parent: Any = None,
) -> Any:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if uv_mode == "box":
        pbr.apply_box_uvs(bm, scale=uv_scale)
    elif uv_mode == "cylindrical":
        pbr.apply_cylindrical_uvs(
            bm,
            axis=uv_axis,
            scale_u=uv_scale_u,
            scale_v=uv_scale_v,
            z_min=uv_z_min,
            z_max=uv_z_max,
        )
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
    if parent is not None:
        obj.parent = parent
        obj.matrix_parent_inverse = Matrix.Identity(4)
    obj.location = Vector(location)
    return obj


def add_box(
    bm: bmesh.types.BMesh,
    size: tuple[float, float, float],
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)), verts=tmp.verts
    )
    if bevel > 1e-5:
        max_b = min(size[0], size[1], size[2]) * 0.42
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=min(bevel, max_b),
            offset_type="OFFSET",
            segments=1,
            profile=0.5,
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


def add_tube_path(
    bm: bmesh.types.BMesh,
    points: list[tuple[float, float, float]],
    radius: float | list[float],
    segments: int = 7,
    closed: bool = False,
    cap_ends: bool = True,
) -> None:
    """Sweep a circular tube along a 3D polyline."""
    n = len(points)
    if n < 2:
        return
    vecs = [Vector(p) for p in points]
    radii = [radius] * n if isinstance(radius, (int, float)) else list(radius)

    tangents: list[Vector] = []
    for i in range(n):
        if closed:
            t = vecs[(i + 1) % n] - vecs[(i - 1) % n]
        elif i == 0:
            t = vecs[1] - vecs[0]
        elif i == n - 1:
            t = vecs[-1] - vecs[-2]
        else:
            t = vecs[i + 1] - vecs[i - 1]
        tangents.append(t.normalized() if t.length > 1e-6 else Vector((0.0, 0.0, 1.0)))

    up_ref = Vector((0.0, 0.0, 1.0)) if abs(tangents[0].z) < 0.92 else Vector((1.0, 0.0, 0.0))
    normal = tangents[0].cross(up_ref).normalized()

    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for i in range(n):
        t = tangents[i]
        if i > 0:
            rot_q = tangents[i - 1].rotation_difference(t)
            normal = (rot_q @ normal).normalized()
        normal = (normal - t * normal.dot(t)).normalized()
        binormal = t.cross(normal).normalized()
        r = radii[i]
        ring = []
        for s in range(segments):
            ang = (2.0 * math.pi * s) / segments
            off = (normal * math.cos(ang) + binormal * math.sin(ang)) * r
            ring.append(tmp.verts.new(vecs[i] + off))
        rings.append(ring)

    pairs = n if closed else n - 1
    for i in range(pairs):
        r0 = rings[i]
        r1 = rings[(i + 1) % n]
        for s in range(segments):
            sn = (s + 1) % segments
            try:
                tmp.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            except ValueError:
                pass
    if not closed and cap_ends:
        try:
            tmp.faces.new(list(reversed(rings[0])))
            tmp.faces.new(rings[-1])
        except ValueError:
            pass
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    merge_tmp(bm, tmp)


def add_extruded_xz_plate(
    bm: bmesh.types.BMesh,
    pts_xz: list[tuple[float, float]],
    y_min: float,
    y_max: float,
    bevel: float = 0.0,
) -> None:
    """Extrude a 2D polygon in (X, Z) along Y from y_min to y_max (front face at y_min)."""
    tmp = bmesh.new()
    front = [tmp.verts.new((x, y_min, z)) for x, z in pts_xz]
    back = [tmp.verts.new((x, y_max, z)) for x, z in pts_xz]
    n = len(pts_xz)
    tmp.faces.new(front)
    tmp.faces.new(list(reversed(back)))
    for i in range(n):
        j = (i + 1) % n
        tmp.faces.new((front[j], front[i], back[i], back[j]))
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    if bevel > 1e-5:
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=bevel,
            offset_type="OFFSET",
            segments=1,
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )
    merge_tmp(bm, tmp)


def add_flat_ring_y(
    bm: bmesh.types.BMesh,
    cx: float,
    cz: float,
    r_inner: float,
    r_outer: float,
    y_front: float,
    y_back: float,
    segments: int = 20,
) -> None:
    """Create a crisp circular bullseye ring facing -Y (in X-Z plane)."""
    tmp = bmesh.new()
    fi: list[bmesh.types.BMVert] = []
    fo: list[bmesh.types.BMVert] = []
    bi: list[bmesh.types.BMVert] = []
    bo: list[bmesh.types.BMVert] = []
    for s in range(segments):
        ang = (2.0 * math.pi * s) / segments
        ca, sa = math.cos(ang), math.sin(ang)
        fi.append(tmp.verts.new((cx + ca * r_inner, y_front, cz + sa * r_inner)))
        fo.append(tmp.verts.new((cx + ca * r_outer, y_front, cz + sa * r_outer)))
        bi.append(tmp.verts.new((cx + ca * r_inner, y_back, cz + sa * r_inner)))
        bo.append(tmp.verts.new((cx + ca * r_outer, y_back, cz + sa * r_outer)))
    for s in range(segments):
        sn = (s + 1) % segments
        try:
            tmp.faces.new((fi[s], fo[s], fo[sn], fi[sn]))
            tmp.faces.new((bo[s], bi[s], bi[sn], bo[sn]))
            tmp.faces.new((fo[s], bo[s], bo[sn], fo[sn]))
            tmp.faces.new((bi[s], fi[s], fi[sn], bi[sn]))
        except ValueError:
            pass
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    merge_tmp(bm, tmp)


def add_flat_disc_y(
    bm: bmesh.types.BMesh,
    cx: float,
    cz: float,
    radius: float,
    y_front: float,
    y_back: float,
    segments: int = 18,
) -> None:
    """Create a solid circular bullseye disc facing -Y (in X-Z plane)."""
    add_cylinder_between(
        bm, (cx, y_back, cz), (cx, y_front, cz), radius, radius, segments=segments, cap_ends=True
    )


# ==============================================================================
# 1. WRECKED CAR (targetMaxExtent: 4.5, 2,400-3,600 tris, <= 7 mats, < 240 KB)
# ==============================================================================


def add_squat_wreck_wheel(
    bm_tire: bmesh.types.BMesh,
    bm_rim: bmesh.types.BMesh,
    center_xy: tuple[float, float],
    side_sign: float,
    radius: float = 0.36,
    width: float = 0.24,
    yaw: float = 0.0,
) -> None:
    """Build a deflated mud-sunk off-road tire whose flattened bottom rests cleanly at z = 0."""
    cx, cy = center_xy
    half_w = width * 0.5
    rim_r = radius * 0.54
    cz = radius * 0.84  # deflated ride height so bottom flattens into mud at z = 0
    segs = 14

    tmp_t = bmesh.new()
    prof = [
        (-half_w * 0.78, rim_r),
        (-half_w, rim_r + (radius - rim_r) * 0.45),
        (-half_w * 0.85, radius),
        (half_w * 0.85, radius),
        (half_w, rim_r + (radius - rim_r) * 0.45),
        (half_w * 0.78, rim_r),
    ]
    rings: list[list[bmesh.types.BMVert]] = []
    for lx, rad in prof:
        ring = []
        for s in range(segs):
            ang = (2.0 * math.pi * s) / segs
            y = math.cos(ang) * rad
            z = cz + math.sin(ang) * rad
            # Flatten bottom vertices at z = 0 for realistic deflated mud-sunk tire squat
            if z < 0.0:
                z = 0.0
                lx_squat = lx * 1.12
            else:
                lx_squat = lx
            ring.append(tmp_t.verts.new((lx_squat, y, z)))
        rings.append(ring)
    for k in range(len(rings) - 1):
        for s in range(segs):
            sn = (s + 1) % segs
            try:
                tmp_t.faces.new((rings[k][s], rings[k][sn], rings[k + 1][sn], rings[k + 1][s]))
            except ValueError:
                pass
    xform = Matrix.Translation(Vector((cx, cy, 0.0))) @ Euler((0.0, 0.0, yaw), "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp_t, matrix=xform, verts=tmp_t.verts)
    bmesh.ops.recalc_face_normals(tmp_t, faces=tmp_t.faces)
    merge_tmp(bm_tire, tmp_t)

    # Rusted stamped steel wheel dish & hub
    tmp_r = bmesh.new()
    outer_x = side_sign * half_w * 0.72
    inner_x = -side_sign * half_w * 0.65
    add_cylinder_between(
        tmp_r, (inner_x, 0.0, cz), (outer_x, 0.0, cz), rim_r * 0.98, rim_r * 0.98, segments=12
    )
    add_cylinder_between(
        tmp_r,
        (outer_x - side_sign * 0.02, 0.0, cz),
        (outer_x + side_sign * 0.06, 0.0, cz),
        rim_r * 0.34,
        rim_r * 0.28,
        segments=8,
    )
    bmesh.ops.transform(tmp_r, matrix=xform, verts=tmp_r.verts)
    merge_tmp(bm_rim, tmp_r)


def gen_wreck_body_maps(
    size: int = 256,
    seed: int = 151,
) -> tuple[Any, Any]:
    """High-contrast scorched 80s automotive sheet-metal albedo + bump: crisp peeling slate-blue
    enamel, blistered burnt-sienna rust patches, fire-scorch soot blooms, and pitted metal wear."""
    base_alb, _, base_bump = pbr.gen_painted_armor_maps(
        size=size, seed=seed, base=(0.26, 0.30, 0.33), mud_bottom=0.52, scratches=0.66
    )
    n_rust = pbr.gen_fbm(size, seed + 11, octaves=4, base_freq=7)
    n_flake = pbr.gen_fbm(size, seed + 12, octaves=4, base_freq=18)
    n_scorch = pbr.gen_fbm(size, seed + 13, octaves=3, base_freq=5)

    # Sharp-edged blistered burnt-sienna & dark-oxide rust corrosion blooms
    rust_field = n_rust * 0.65 + n_flake * 0.35
    rust_edge = pbr._smoothstep(0.50, 0.59, rust_field)
    rust_deep = pbr._smoothstep(0.60, 0.72, rust_field)
    rust_col = pbr._lerp_rgb((0.28, 0.11, 0.05), (0.48, 0.20, 0.08), n_flake)
    albedo = pbr._mix_rgb(base_alb, (0.44, 0.48, 0.52), rust_edge * (1.0 - rust_deep) * 0.45)
    albedo = pbr._mix_rgb(albedo, rust_col, rust_deep * 0.90)

    # Charred fire-scorch soot patches
    scorch = pbr._smoothstep(0.64, 0.84, n_scorch * 0.72 + n_flake * 0.28)
    albedo = pbr._mix_rgb(albedo, (0.07, 0.065, 0.065), scorch * 0.76)

    bump = np.clip(
        base_bump * 0.65 + (n_flake - 0.5) * 0.35 + rust_deep * 0.24 - rust_edge * 0.12,
        0.0,
        1.0,
    ).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), bump


def build_wrecked_car(bpy: Any) -> None:
    """Burned-out boxy 80s Pacific Northwest utility pickup wreck (4.50m long, facing -Y)."""
    # 6 materials (<= 7 budget)
    body_alb, body_bump = gen_wreck_body_maps(size=256, seed=151)
    mat_body = pbr.make_pbr_textured_material(
        "WreckBodyPaint",
        body_alb,
        bump_map=body_bump,
        bump_strength=0.44,
        metallic=0.26,
        roughness=0.66,
        jpeg_quality=80,
    )
    rust_alb, _, rust_bump = pbr.gen_brushed_metal_maps(
        size=256, seed=152, base=(0.18, 0.13, 0.11), wear=0.58, rust=0.72
    )
    mat_rust = pbr.make_pbr_textured_material(
        "WreckRustedSteel",
        rust_alb,
        bump_map=rust_bump,
        bump_strength=0.42,
        metallic=0.62,
        roughness=0.62,
        jpeg_quality=80,
    )
    char_alb, _, _ = pbr.gen_brushed_metal_maps(
        size=256, seed=153, base=(0.08, 0.08, 0.09), wear=0.50, rust=0.42
    )
    mat_char = pbr.make_pbr_textured_material(
        "WreckCharredEngine",
        char_alb,
        metallic=0.44,
        roughness=0.78,
        jpeg_quality=76,
    )
    tire_alb, _, tire_bump = pbr.gen_tire_tread_maps(size=256, seed=154, mud=0.72)
    mat_tire = pbr.make_pbr_textured_material(
        "WreckFlatTires",
        tire_alb,
        bump_map=tire_bump,
        bump_strength=0.38,
        metallic=0.04,
        roughness=0.88,
        jpeg_quality=78,
    )
    mat_glass = make_material(bpy, "WreckBrokenGlass", "#1B2E36", roughness=0.14, metallic=0.35)
    mat_lens = make_material(bpy, "WreckTaillightLens", "#6E1812", roughness=0.32, metallic=0.10)

    # --- 1. Scorched & Rusted Boxy 80s Sheet-Metal Body Shell ---
    bm_body = bmesh.new()
    # Floor pan & lower rocker sill
    add_box(bm_body, (1.76, 4.18, 0.14), (0.0, 0.02, 0.42), bevel=0.02)
    # Front left & right engine bay fenders flanking the open charred engine bay
    for sx in (-1.0, 1.0):
        # Front fender crown + outer flank around wheel arch (-1.36)
        add_box(bm_body, (0.34, 1.38, 0.46), (sx * 0.74, -1.42, 0.74), bevel=0.025)
        add_box(bm_body, (0.14, 0.44, 0.34), (sx * 0.85, -1.94, 0.52), bevel=0.018)
        # Stamped inner fender apron lip / drip rail framing the open engine bay
        add_box(bm_body, (0.09, 1.24, 0.05), (sx * 0.56, -1.38, 0.945))
        # Rear pickup bed side walls (y = +0.54 to +2.10)
        add_box(bm_body, (0.18, 1.58, 0.56), (sx * 0.82, 1.32, 0.78), bevel=0.024)
        # Wheel flare eyebrows (front & rear)
        for wy in (-1.36, 1.28):
            add_box(bm_body, (0.09, 0.78, 0.08), (sx * 0.91, wy, 0.86), bevel=0.015)
            add_box(bm_body, (0.09, 0.10, 0.32), (sx * 0.91, wy - 0.38, 0.68), (0.28, 0.0, 0.0))
            add_box(bm_body, (0.09, 0.10, 0.32), (sx * 0.91, wy + 0.38, 0.68), (-0.28, 0.0, 0.0))

    # Front firewall bulkhead, cowl vent panel, radiator core support crossbar & lower nose valance
    add_box(bm_body, (1.66, 0.12, 0.52), (0.0, -0.74, 0.72), bevel=0.02)
    add_box(bm_body, (1.58, 0.20, 0.07), (0.0, -0.78, 0.965), bevel=0.012)  # stamped cowl deck
    add_box(bm_body, (1.44, 0.10, 0.09), (0.0, -1.96, 0.925), bevel=0.012)  # radiator core crossbar
    add_box(bm_body, (1.76, 0.16, 0.18), (0.0, -2.06, 0.50), bevel=0.018)
    add_box(bm_body, (1.76, 0.14, 0.12), (0.0, -2.06, 0.92), bevel=0.018)

    # Rear cab bulkhead & bed floor
    add_box(bm_body, (1.68, 0.12, 0.52), (0.0, 0.50, 0.72), bevel=0.02)
    add_box(bm_body, (1.50, 1.54, 0.08), (0.0, 1.30, 0.50))

    # Passenger right door (closed, slightly dented) & driver left door (hanging ajar!)
    add_box(bm_body, (0.11, 1.18, 0.52), (0.85, -0.12, 0.72), bevel=0.02)
    add_box(bm_body, (0.11, 1.18, 0.52), (-0.98, -0.18, 0.70), (0.03, -0.05, -0.26), bevel=0.02)

    # Bent half-open rear tailgate hanging off chains
    add_box(bm_body, (1.56, 0.10, 0.50), (0.0, 2.16, 0.68), (0.58, 0.0, 0.0), bevel=0.02)

    # Crushed slightly angled roof panel + open hollow A/B pillars (left roof corner caved in!)
    add_box(bm_body, (1.54, 1.18, 0.09), (0.04, 0.02, 1.44), (0.04, 0.09, 0.02), bevel=0.022)
    # Windshield A-pillars (angled back, hollow center!)
    add_cylinder_between(bm_body, (-0.78, -0.70, 0.96), (-0.66, -0.50, 1.38), 0.045, 0.040, segments=6)
    add_cylinder_between(bm_body, (0.78, -0.70, 0.96), (0.76, -0.52, 1.50), 0.045, 0.040, segments=6)
    # Rear cab B-pillars
    add_cylinder_between(bm_body, (-0.78, 0.50, 0.96), (-0.68, 0.52, 1.36), 0.055, 0.048, segments=6)
    add_cylinder_between(bm_body, (0.78, 0.50, 0.96), (0.76, 0.52, 1.48), 0.055, 0.048, segments=6)
    # Rear window header & sill framing the smashed back glass
    add_box(bm_body, (1.48, 0.08, 0.08), (0.04, 0.52, 1.40), (0.0, 0.09, 0.0))

    # Stamped sheet-metal popped hood propped askew over engine bay: outer skin + raised center
    # power bulge + thick folded perimeter hem lip + underside X-frame reinforcement ribs!
    tmp_hood = bmesh.new()
    # Main stamped outer hood skin
    add_box(tmp_hood, (1.28, 1.24, 0.042), (0.0, 0.0, 0.022), bevel=0.015)
    # Raised 80s central power-bulge ridge & longitudinal flank creases
    add_box(tmp_hood, (0.52, 1.04, 0.036), (0.0, 0.02, 0.052), bevel=0.014)
    for sx in (-0.42, 0.42):
        add_box(tmp_hood, (0.055, 1.08, 0.018), (sx, 0.0, 0.044))
    # Folded stamped perimeter hem lip framing all 4 edges so hood reads as real sheet-metal
    add_box(tmp_hood, (1.28, 0.068, 0.076), (0.0, -0.588, -0.016))  # thick front nose hem
    add_box(tmp_hood, (1.28, 0.056, 0.062), (0.0, 0.592, -0.010))   # rear cowl edge flange
    for sx in (-1.0, 1.0):
        add_box(tmp_hood, (0.066, 1.18, 0.070), (sx * 0.607, 0.0, -0.014))  # side rolled lips
    # Underside stamped X-frame stiffening ribs visible beneath the propped hood
    add_box(tmp_hood, (0.055, 1.12, 0.036), (0.0, 0.0, -0.018), (0.0, 0.0, 0.72))
    add_box(tmp_hood, (0.055, 1.12, 0.036), (0.0, 0.0, -0.018), (0.0, 0.0, -0.72))
    hood_xform = (
        Matrix.Translation(Vector((-0.10, -1.26, 1.16)))
        @ Euler((0.36, -0.15, 0.12), "XYZ").to_matrix().to_4x4()
    )
    bmesh.ops.transform(tmp_hood, matrix=hood_xform, verts=tmp_hood.verts)
    bmesh.ops.recalc_face_normals(tmp_hood, faces=tmp_hood.faces)
    merge_tmp(bm_body, tmp_hood)

    new_mesh_object(
        bpy, "WreckBodyShell", bm_body, mat_body, smooth_angle_deg=38.0, uv_mode="box", uv_scale=1.15
    )

    # --- 2. Rusted Steel Bumpers, Slatted Grille, Axles, Roll Bar & Steering Column ---
    bm_rust = bmesh.new()
    # Twisted front & rear bumpers (y from -2.25 to +2.25 => exact 4.50m extent!)
    add_box(bm_rust, (1.88, 0.16, 0.18), (0.0, -2.17, 0.42), (0.04, -0.05, 0.03), bevel=0.018)
    add_box(bm_rust, (1.84, 0.16, 0.16), (0.0, 2.17, 0.44), (-0.02, 0.03, -0.02), bevel=0.018)
    # 80s rectangular front grille bars & empty headlight buckets
    add_box(bm_rust, (1.10, 0.06, 0.24), (0.0, -2.10, 0.72))
    for gz in (0.64, 0.72, 0.80):
        add_box(bm_rust, (1.06, 0.08, 0.028), (0.0, -2.13, gz))
    for sx in (-0.70, 0.70):
        add_box(bm_rust, (0.24, 0.08, 0.20), (sx, -2.11, 0.72), bevel=0.012)
    # Bent rear hood hinge arms anchoring the popped hood cleanly to the cowl corners
    add_cylinder_between(bm_rust, (-0.54, -0.78, 0.96), (-0.58, -0.76, 1.24), 0.020, 0.018, segments=6)
    add_cylinder_between(bm_rust, (0.48, -0.78, 0.96), (0.44, -0.70, 1.38), 0.020, 0.018, segments=6)
    # Ladder frame rails, axles & hanging crooked exhaust pipe underneath
    for sx in (-0.48, 0.48):
        add_box(bm_rust, (0.10, 3.96, 0.12), (sx, 0.0, 0.34))
    for wy in (-1.36, 1.28):
        add_cylinder_between(bm_rust, (-0.82, wy, 0.30), (0.82, wy, 0.30), 0.045, 0.045, segments=8)
    add_tube_path(
        bm_rust,
        [(0.34, -0.50, 0.28), (0.42, 0.80, 0.24), (0.56, 1.90, 0.18), (0.62, 2.22, 0.14)],
        0.032,
        segments=6,
    )
    # Pickup bed rusted roll-bar frame (tilted from impact)
    roll_pts = [
        (-0.74, 0.64, 0.92),
        (-0.66, 0.68, 1.44),
        (0.68, 0.68, 1.48),
        (0.74, 0.64, 0.92),
    ]
    add_tube_path(bm_rust, roll_pts, 0.036, segments=7)
    for sx in (-1.0, 1.0):
        add_cylinder_between(
            bm_rust, (sx * 0.66, 0.68, 1.38), (sx * 0.72, 1.54, 0.92), 0.030, 0.030, segments=6
        )
    # Steering column & crooked steering wheel inside open cab
    add_cylinder_between(bm_rust, (-0.36, -0.68, 0.76), (-0.36, -0.34, 0.94), 0.024, 0.022, segments=6)
    wheel_ring = []
    for s in range(10):
        ang = (2.0 * math.pi * s) / 10.0
        wheel_ring.append(
            (-0.36 + math.cos(ang) * 0.17, -0.34 + math.sin(ang) * 0.07, 0.94 + math.sin(ang) * 0.15)
        )
    add_tube_path(bm_rust, wheel_ring, 0.016, segments=5, closed=True)

    # --- 3. Four Deflated Mud-Sunk Wheels (built with rim rust merged cleanly) ---
    bm_tire = bmesh.new()
    add_squat_wreck_wheel(bm_tire, bm_rust, (-0.84, -1.36), -1.0, radius=0.37, width=0.25, yaw=0.22)
    add_squat_wreck_wheel(bm_tire, bm_rust, (0.84, -1.36), 1.0, radius=0.37, width=0.25, yaw=0.16)
    add_squat_wreck_wheel(bm_tire, bm_rust, (-0.84, 1.28), -1.0, radius=0.37, width=0.25, yaw=0.0)
    add_squat_wreck_wheel(bm_tire, bm_rust, (0.84, 1.28), 1.0, radius=0.37, width=0.25, yaw=0.0)

    new_mesh_object(
        bpy, "WreckRustedHardware", bm_rust, mat_rust, smooth_angle_deg=38.0, uv_mode="box", uv_scale=1.45
    )
    new_mesh_object(
        bpy, "WreckMudTires", bm_tire, mat_tire, smooth_angle_deg=48.0, uv_mode="box", uv_scale=1.6
    )

    # --- 4. Charred V8 Engine Block, Radiator, Cowl Louvers & Scorched Cab Interior ---
    bm_char = bmesh.new()
    # Dark recessed cowl air-intake vent louvers in front of windshield base
    for lx in (-0.42, -0.18, 0.18, 0.42):
        add_box(bm_char, (0.18, 0.11, 0.016), (lx, -0.78, 1.002))
    # V8 engine block & twin angled valve covers visible under the twisted hood!
    add_box(bm_char, (0.50, 0.64, 0.40), (0.0, -1.34, 0.64), bevel=0.02)
    add_box(bm_char, (0.20, 0.56, 0.14), (-0.22, -1.34, 0.84), (0.0, 0.45, 0.0), bevel=0.015)
    add_box(bm_char, (0.20, 0.56, 0.14), (0.22, -1.34, 0.84), (0.0, -0.45, 0.0), bevel=0.015)
    # Tilted round carburetor air cleaner pan
    add_cylinder_between(bm_char, (0.02, -1.32, 0.86), (0.06, -1.30, 0.98), 0.17, 0.16, segments=12)
    # Scorched front radiator core
    add_box(bm_char, (0.86, 0.10, 0.42), (0.0, -1.94, 0.68))
    # Burnt dashboard & bench seat inside cab
    add_box(bm_char, (1.46, 0.30, 0.24), (0.0, -0.56, 0.84), bevel=0.02)
    add_box(bm_char, (1.38, 0.44, 0.16), (0.0, 0.08, 0.58), bevel=0.02)
    add_box(bm_char, (1.38, 0.14, 0.46), (0.0, 0.32, 0.84), (-0.18, 0.0, 0.0), bevel=0.02)
    # Scattered charred scrap crate in pickup bed
    add_box(bm_char, (0.64, 0.52, 0.30), (-0.28, 1.24, 0.68), (0.0, 0.0, 0.22), bevel=0.018)
    new_mesh_object(
        bpy, "WreckCharredEngine", bm_char, mat_char, smooth_angle_deg=42.0, uv_mode="box", uv_scale=1.2
    )

    # --- 5. Jagged Shattered Windshield & Window Glass Remnants ---
    bm_glass = bmesh.new()
    # Lower corner glass shards clinging inside broken windshield frame
    add_extruded_xz_plate(
        bm_glass,
        [(-0.74, 0.96), (-0.42, 0.96), (-0.58, 1.12), (-0.70, 1.24)],
        -0.67,
        -0.64,
    )
    add_extruded_xz_plate(
        bm_glass,
        [(0.74, 0.96), (0.44, 0.96), (0.64, 1.16), (0.73, 1.32)],
        -0.67,
        -0.64,
    )
    # Rear window corner glass shard
    add_extruded_xz_plate(
        bm_glass,
        [(0.72, 0.96), (0.38, 0.96), (0.62, 1.18), (0.72, 1.28)],
        0.49,
        0.52,
    )
    new_mesh_object(bpy, "WreckBrokenGlass", bm_glass, mat_glass, smooth_angle_deg=25.0)

    # --- 6. Dead Cracked Rear Taillight Housings ---
    bm_lens = bmesh.new()
    for sx in (-0.82, 0.82):
        add_box(bm_lens, (0.14, 0.06, 0.24), (sx, 2.12, 0.78), bevel=0.01)
    new_mesh_object(bpy, "WreckTaillightLens", bm_lens, mat_lens, smooth_angle_deg=35.0)


# ==============================================================================
# 2. SANDBAG BUNKER (targetMaxExtent: 4.0, <= 2,800 tris, <= 5 mats, <= 220 KB)
# ==============================================================================


def gen_sewn_burlap_maps(
    size: int = 256,
    seed: int = 121,
    mud_splatter: float = 0.0,
) -> tuple[Any, Any]:
    """Coarse cross-hatched military burlap sandbag texture with sewn end/side seam stitch
    lines, fabric crease darkening, and optional bottom-course mud splatter."""
    base_alb, _, base_bump = pbr.gen_burlap_sandbag_maps(size=size, seed=seed)
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_mud = pbr.gen_fbm(size, seed + 19, octaves=4, base_freq=7)

    # Sewn hemp stitch-seam bands near bag ends (u near 0.06 & 0.94) and mid-belt pinch crease
    end_seam = ((np.abs(xv - 0.07) < 0.018) | (np.abs(xv - 0.93) < 0.018)).astype(np.float32)
    stitch_dash = ((np.sin(yv * 56.0 * math.pi) > 0.15)).astype(np.float32)
    seam_fold = (np.exp(-(((xv - 0.07) / 0.032) ** 2)) + np.exp(-(((xv - 0.93) / 0.032) ** 2))).astype(
        np.float32
    )
    # Subtle side longitudinal hem seam along v ~ 0.0 & 0.5
    side_seam = (
        (np.abs(yv - 0.50) < 0.014) | (yv < 0.014) | (yv > 0.986)
    ).astype(np.float32) * ((np.sin(xv * 48.0 * math.pi) > 0.10).astype(np.float32))

    albedo = pbr._mix_rgb(base_alb, (0.14, 0.11, 0.075), np.clip(seam_fold * 0.45, 0.0, 0.55))
    albedo = pbr._mix_rgb(albedo, (0.20, 0.16, 0.11), np.clip(end_seam * stitch_dash * 0.72, 0.0, 0.8))
    albedo = pbr._mix_rgb(albedo, (0.18, 0.14, 0.10), side_seam * 0.55)

    bump = np.clip(
        base_bump - seam_fold * 0.22 + (end_seam * stitch_dash + side_seam) * 0.26, 0.0, 1.0
    ).astype(np.float32)

    if mud_splatter > 1e-3:
        # Heavy wet mud-splattered lower-course burlap staining
        mud_tint = np.array([0.62, 0.55, 0.46], dtype=np.float32)
        albedo = np.clip(albedo * mud_tint[None, None, :], 0.0, 1.0)
        splat = pbr._smoothstep(0.42 - mud_splatter * 0.16, 0.76, n_mud * 0.72 + (1.0 - np.abs(yv - 0.5) * 2.0) * 0.28)
        mud_col = pbr._lerp_rgb((0.12, 0.09, 0.06), (0.22, 0.17, 0.11), n_mud)
        albedo = pbr._mix_rgb(albedo, mud_col, splat * 0.72)
        bump = np.clip(bump + splat * 0.14, 0.0, 1.0).astype(np.float32)

    return np.clip(albedo, 0.0, 1.0).astype(np.float32), bump


def add_sandbag(
    bm: bmesh.types.BMesh,
    loc: tuple[float, float, float],
    yaw: float,
    length: float = 0.78,
    depth: float = 0.48,
    height: float = 0.27,
    pitch: float = 0.0,
    roll: float = 0.0,
    seed_phase: float = 0.0,
    clamp_ground: bool = False,
) -> None:
    """Build a plump, bevel-rounded pillow-loaf burlap sandbag with subtle weight sag,
    sewn pinched ends, and bag-local UVs so weave & stitched seams align cleanly (76 tris/bag)."""
    tmp = bmesh.new()
    uv_layer = tmp.loops.layers.uv.verify()

    # 5 longitudinal stations along local X (-length/2 .. +length/2), 8 radial verts per ring
    x_stations = [-0.50, -0.37, 0.00, 0.37, 0.50]
    w_scale = [0.68, 1.00, 1.08, 1.00, 0.68]
    h_scale = [0.58, 0.96, 1.06, 0.96, 0.58]
    u_coords = [0.02, 0.16, 0.50, 0.84, 0.98]
    segs = 8

    rings: list[list[bmesh.types.BMVert]] = []
    for idx, (xf, ws, hs) in enumerate(zip(x_stations, w_scale, h_scale)):
        ring: list[bmesh.types.BMVert] = []
        lx = xf * length
        # Natural gravity weight sag: ends drape slightly downward over the seams below
        sag_z = -0.024 * ((xf * 2.0) ** 2)
        for s in range(segs):
            ang = (2.0 * math.pi * s) / segs + math.pi / segs
            cy = math.cos(ang)
            sz = math.sin(ang)
            # Soft superellipse pillow profile (plump beveled shoulders, flat weighted belly)
            sy_pill = math.copysign(abs(cy) ** 0.82, cy)
            sz_pill = math.copysign(abs(sz) ** 0.86, sz)
            ly = sy_pill * (depth * 0.5) * ws
            lz = sz_pill * (height * 0.5) * hs + sag_z
            if lz < -height * 0.42:
                lz = -height * 0.42
            # Subtle organic burlap cloth fullness
            lump = 1.0 + 0.036 * math.sin(seed_phase + idx * 1.9 + s * 1.3)
            ring.append(tmp.verts.new((lx, ly * lump, lz * lump)))
        rings.append(ring)

    for k in range(len(rings) - 1):
        ua, ub = u_coords[k], u_coords[k + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            va = s / segs
            vb = (s + 1) / segs
            try:
                f = tmp.faces.new((rings[k][s], rings[k][sn], rings[k + 1][sn], rings[k + 1][s]))
                for loop, uv in zip(f.loops, ((ua, va), (ua, vb), (ub, vb), (ub, va))):
                    loop[uv_layer].uv = uv
            except ValueError:
                pass
    try:
        f_l = tmp.faces.new(list(reversed(rings[0])))
        for idx_l, loop in enumerate(f_l.loops):
            ang = (2.0 * math.pi * idx_l) / segs
            loop[uv_layer].uv = (0.04 + 0.03 * math.cos(ang), 0.50 + 0.16 * math.sin(ang))
        f_r = tmp.faces.new(rings[-1])
        for idx_l, loop in enumerate(f_r.loops):
            ang = (2.0 * math.pi * idx_l) / segs
            loop[uv_layer].uv = (0.96 + 0.03 * math.cos(ang), 0.50 + 0.16 * math.sin(ang))
    except ValueError:
        pass

    xform = Matrix.Translation(Vector(loc)) @ Euler((pitch, roll, yaw), "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    if clamp_ground:
        for v in tmp.verts:
            if v.co.z < 0.0:
                v.co.z = 0.0
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    merge_tmp_with_uvs(bm, tmp)


def build_sandbag_bunker(bpy: Any) -> None:
    """Curved chest-high (~1.14m tall, 4.0m wide) military fighting position built from plump,
    bevel-rounded overlapping burlap sandbags with zero inter-tier gaps, subtle inner earth filler
    core, mud-splattered bottom course, and weathered timber/steel revetment stakes."""
    # 4 materials (<= 5 budget)
    burlap_alb, burlap_bump = gen_sewn_burlap_maps(size=256, seed=121, mud_splatter=0.0)
    mat_burlap = pbr.make_pbr_textured_material(
        "SandbagBurlapUpper",
        burlap_alb,
        bump_map=burlap_bump,
        bump_strength=0.46,
        metallic=0.0,
        roughness=0.88,
        jpeg_quality=78,
    )
    mud_burlap_alb, mud_burlap_bump = gen_sewn_burlap_maps(size=256, seed=122, mud_splatter=0.85)
    mat_mud_bag = pbr.make_pbr_textured_material(
        "SandbagMudLower",
        mud_burlap_alb,
        bump_map=mud_burlap_bump,
        bump_strength=0.44,
        metallic=0.0,
        roughness=0.82,
        jpeg_quality=78,
    )
    timber_alb, _, _ = pbr.gen_bark_maps(size=256, seed=123, moss=0.28)
    mat_timber = pbr.make_pbr_textured_material(
        "SandbagTimberPosts",
        timber_alb,
        metallic=0.02,
        roughness=0.86,
        jpeg_quality=74,
    )
    steel_alb, _, _ = pbr.gen_brushed_metal_maps(
        size=256, seed=124, base=(0.24, 0.20, 0.17), wear=0.45, rust=0.58
    )
    mat_steel = pbr.make_pbr_textured_material(
        "SandbagSteelStakes",
        steel_alb,
        metallic=0.68,
        roughness=0.58,
        jpeg_quality=74,
    )

    def arc_point_and_yaw(u: float) -> tuple[float, float, float]:
        """Gentle curved fighting-position arc spanning x in [-1.72, +1.72] (~4.0m total width)."""
        ang = (u - 0.5) * 0.88  # -0.44 .. +0.44 rad
        radius = 4.10
        x = math.sin(ang) * radius
        y = (1.0 - math.cos(ang)) * radius - 0.18
        return (x, y, -ang)

    bm_lower = bmesh.new()
    bm_lower.loops.layers.uv.verify()
    bm_upper = bmesh.new()
    bm_upper.loops.layers.uv.verify()

    # 5 tightly overlapping running-bond courses (step = 0.195m, bag height = 0.270m => 0.075m
    # vertical crush overlap and ~0.08m end-to-end shoulder overlap for ZERO daylight gaps!).
    # Top course omits center 2 bags to form a chest-high tactical rifle firing embrasure.
    course_defs = [
        # (z_center, bag_count, u_margin, depth, height, is_mud_course)
        (0.105, 6, 0.00, 0.52, 0.275, True),
        (0.295, 5, 0.075, 0.49, 0.270, False),
        (0.490, 6, 0.008, 0.47, 0.270, False),
        (0.685, 5, 0.082, 0.45, 0.268, False),
        (0.880, 6, 0.025, 0.43, 0.260, False),
    ]

    bag_idx = 0
    for c_idx, (zc, count, u_margin, depth, height, is_mud) in enumerate(course_defs):
        for i in range(count):
            # Carve a chest-high firing embrasure notch in the top course
            if c_idx == 4 and i in (2, 3):
                continue
            frac = i / max(1, count - 1)
            u = u_margin + frac * (1.0 - 2.0 * u_margin)
            ax, ay, yaw = arc_point_and_yaw(u)
            jitter_y = 0.012 * math.sin(bag_idx * 2.7 + c_idx)
            jitter_p = 0.018 * math.cos(bag_idx * 1.9)
            jitter_r = 0.022 * math.sin(bag_idx * 3.1)
            blen = 0.86 if count == 5 else 0.79
            target_bm = bm_lower if (is_mud or (c_idx == 1 and i in (0, count - 1))) else bm_upper
            add_sandbag(
                target_bm,
                (ax, ay + jitter_y, zc),
                yaw + 0.03 * math.sin(bag_idx * 1.7),
                length=blen,
                depth=depth,
                height=height,
                pitch=jitter_p,
                roll=jitter_r,
                seed_phase=float(bag_idx) * 0.85,
                clamp_ground=(c_idx == 0),
            )
            bag_idx += 1

    # Ground-level mud-splattered reinforcement corner bags flanking the wings
    for sx in (-1.0, 1.0):
        add_sandbag(
            bm_lower,
            (sx * 1.76, 0.42, 0.105),
            sx * 0.92,
            length=0.70,
            depth=0.46,
            height=0.270,
            seed_phase=sx * 3.3,
            clamp_ground=True,
        )

    # Subtle recessed curved inner earth-sand filler core sealing the heart of the stacked wall
    # so zero sky slivers can ever peek between overlapping sandbag joints at oblique angles!
    core_us = [0.06, 0.24, 0.42, 0.58, 0.76, 0.94]
    for i in range(len(core_us) - 1):
        u0, u1 = core_us[i], core_us[i + 1]
        p0x, p0y, _ = arc_point_and_yaw(u0)
        p1x, p1y, _ = arc_point_and_yaw(u1)
        seg_len = math.hypot(p1x - p0x, p1y - p0y) + 0.06
        seg_yaw = math.atan2(p1y - p0y, p1x - p0x)
        # Keep center embrasure section below course 4 (0.76m) and wings up to 0.84m
        core_h = 0.74 if i == 2 else 0.84
        tmp_c = bmesh.new()
        add_box(tmp_c, (seg_len, 0.24, core_h), ((p0x + p1x) * 0.5, (p0y + p1y) * 0.5, core_h * 0.5), (0.0, 0.0, seg_yaw))
        pbr.apply_box_uvs(tmp_c, scale=1.4)
        merge_tmp_with_uvs(bm_lower, tmp_c)

    new_mesh_object(
        bpy, "SandbagBunkerMudBase", bm_lower, mat_mud_bag, smooth_angle_deg=58.0, uv_mode="none"
    )
    new_mesh_object(
        bpy, "SandbagBunkerBurlap", bm_upper, mat_burlap, smooth_angle_deg=58.0, uv_mode="none"
    )

    # --- 3. Weathered Timber Revetment Stakes & Rear Bracing Planks ---
    bm_timber = bmesh.new()
    stake_us = [0.06, 0.22, 0.38, 0.50, 0.62, 0.78, 0.94]
    stake_positions: list[tuple[float, float]] = []
    for idx, u in enumerate(stake_us):
        ax, ay, yaw = arc_point_and_yaw(u)
        # Offset slightly behind the concave rear face (+Y direction along local normal)
        nx = -math.sin(yaw)
        ny = math.cos(yaw)
        px = ax + nx * 0.27
        py = ay + ny * 0.27
        stake_positions.append((px, py))
        h = 1.12 if idx not in (2, 3, 4) else 0.92
        add_cylinder_between(
            bm_timber, (px, py, 0.0), (px, py, h - 0.07), 0.052, 0.044, segments=6, cap_ends=False
        )
        add_cylinder_between(bm_timber, (px, py, h - 0.07), (px, py, h), 0.044, 0.014, segments=6)

    # Horizontal timber kick-planks bridging the rear revetment stakes
    for pz in (0.28, 0.64):
        for i in (0, 2, 4):
            p0 = stake_positions[i]
            p1 = stake_positions[i + 2]
            mid = ((p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5, pz)
            dx = p1[0] - p0[0]
            dy = p1[1] - p0[1]
            seg_len = math.hypot(dx, dy) + 0.08
            seg_yaw = math.atan2(dy, dx)
            add_box(bm_timber, (seg_len, 0.055, 0.14), mid, (0.0, 0.0, seg_yaw))

    new_mesh_object(
        bpy, "SandbagTimberRevetment", bm_timber, mat_timber, smooth_angle_deg=44.0, uv_mode="box", uv_scale=1.2
    )

    # --- 4. Rusted Steel Rebar Wing Pickets & Wire Ties ---
    bm_steel = bmesh.new()
    for sx in (-1.0, 1.0):
        ax, ay, _ = arc_point_and_yaw(0.02 if sx < 0 else 0.98)
        add_box(bm_steel, (0.045, 0.045, 1.08), (ax + sx * 0.28, ay + 0.06, 0.54))
        add_box(bm_steel, (0.075, 0.020, 1.04), (ax + sx * 0.28, ay + 0.08, 0.52))
    for px, py in stake_positions:
        add_cylinder_between(
            bm_steel, (px, py, 0.62), (px, py, 0.66), 0.058, 0.058, segments=6, cap_ends=False
        )
    new_mesh_object(
        bpy, "SandbagSteelPickets", bm_steel, mat_steel, smooth_angle_deg=35.0, uv_mode="box", uv_scale=2.0
    )


# ==============================================================================
# 3. BARRACKS TERMINAL (targetMaxExtent: 2.2, 1,800-2,800 tris, <= 7 mats)
# ==============================================================================


def gen_crt_radar_map_albedo(size: int = 256, seed: int = 165) -> Any:
    """Deterministic 80s phosphor-green/amber topographic Sludge Valley CRT radar display."""
    terrain = pbr.gen_fbm(size, seed, octaves=4, base_freq=4)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)

    # Dark CRT phosphor glass base
    albedo = np.zeros((size, size, 3), dtype=np.float32)
    albedo[:, :, 0] = 0.02
    albedo[:, :, 1] = 0.09
    albedo[:, :, 2] = 0.05

    # Topographic elevation contour lines
    contours = np.abs(((terrain * 9.0) % 1.0) - 0.5)
    contour_mask = (contours < 0.055).astype(np.float32)
    albedo[:, :, 0] += contour_mask * 0.08
    albedo[:, :, 1] += contour_mask * 0.55
    albedo[:, :, 2] += contour_mask * 0.22

    # Crisp tactical coordinate grid
    grid_x = (np.abs((xx * 8.0) % 1.0) < 0.032).astype(np.float32)
    grid_y = (np.abs((yy * 6.0) % 1.0) < 0.032).astype(np.float32)
    grid = np.clip(grid_x + grid_y, 0.0, 1.0)
    albedo[:, :, 1] += grid * 0.24
    albedo[:, :, 2] += grid * 0.12

    # Concentric radar sweep rings & crosshair centered on Sludge Crater
    dx = xx - 0.52
    dy = yy - 0.50
    dist = np.sqrt(dx * dx + dy * dy)
    for r in (0.14, 0.27, 0.40):
        ring = (np.abs(dist - r) < 0.008).astype(np.float32)
        albedo[:, :, 0] += ring * 0.16
        albedo[:, :, 1] += ring * 0.72
        albedo[:, :, 2] += ring * 0.30

    # Glowing amber/red objective blips (3 Sludge Nests + Helipad)
    blips = [(0.34, 0.38, 1.0, 0.65, 0.12), (0.68, 0.36, 1.0, 0.65, 0.12), (0.52, 0.66, 1.0, 0.22, 0.18), (0.52, 0.22, 0.35, 1.0, 0.45)]
    for bx, by, cr, cg, cb in blips:
        bd = np.sqrt((xx - bx) ** 2 + (yy - by) ** 2)
        glow = np.exp(-((bd / 0.032) ** 2)).astype(np.float32)
        albedo[:, :, 0] += glow * cr
        albedo[:, :, 1] += glow * cg
        albedo[:, :, 2] += glow * cb

    # Subtle 80s CRT scanlines
    scan = 0.84 + 0.16 * np.sin(yy * size * math.pi)
    albedo *= scan[:, :, None]
    return np.clip(albedo, 0.0, 1.0).astype(np.float32)


def gen_tactical_map_paper_albedo(size: int = 256, seed: int = 166) -> Any:
    """Deterministic manila/parchment war-room tactical map sheet with ink contours & red stamps."""
    noise = pbr.gen_fbm(size, seed, octaves=4, base_freq=5)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)

    albedo = np.empty((size, size, 3), dtype=np.float32)
    albedo[:, :, 0] = 0.76 + (noise - 0.5) * 0.14
    albedo[:, :, 1] = 0.68 + (noise - 0.5) * 0.14
    albedo[:, :, 2] = 0.50 + (noise - 0.5) * 0.12

    # Dark olive/brown printed topographic contours & sector grid
    contours = (np.abs(((noise * 7.5) % 1.0) - 0.5) < 0.045).astype(np.float32)
    grid = np.clip(
        ((np.abs((xx * 6.0) % 1.0) < 0.018) | (np.abs((yy * 6.0) % 1.0) < 0.018)).astype(np.float32),
        0.0,
        1.0,
    )
    ink = np.clip(contours * 0.55 + grid * 0.35, 0.0, 0.75)
    albedo[:, :, 0] *= 1.0 - ink * 0.55
    albedo[:, :, 1] *= 1.0 - ink * 0.50
    albedo[:, :, 2] *= 1.0 - ink * 0.45

    # Red tactical grease-pencil target circle in center
    dist = np.sqrt((xx - 0.55) ** 2 + (yy - 0.48) ** 2)
    red_mark = (np.abs(dist - 0.18) < 0.022).astype(np.float32)
    albedo[:, :, 0] = np.clip(albedo[:, :, 0] * (1.0 - red_mark) + red_mark * 0.78, 0.0, 1.0)
    albedo[:, :, 1] = np.clip(albedo[:, :, 1] * (1.0 - red_mark) + red_mark * 0.14, 0.0, 1.0)
    albedo[:, :, 2] = np.clip(albedo[:, :, 2] * (1.0 - red_mark) + red_mark * 0.12, 0.0, 1.0)
    return albedo.astype(np.float32)


def build_barracks_terminal(bpy: Any) -> None:
    """80s tactical war-room Mission Table & angled CRT Radar Console (2.20m wide, facing -Y)."""
    # 6 materials (<= 7 budget)
    olive_alb, _, olive_bump = pbr.gen_painted_armor_maps(
        size=256, seed=161, base=(0.22, 0.27, 0.18), mud_bottom=0.26, scratches=0.38
    )
    mat_olive = pbr.make_pbr_textured_material(
        "TerminalOliveSteel",
        olive_alb,
        bump_map=olive_bump,
        bump_strength=0.30,
        metallic=0.32,
        roughness=0.56,
        jpeg_quality=80,
    )
    dark_alb, _, dark_bump = pbr.gen_brushed_metal_maps(
        size=256, seed=162, base=(0.13, 0.15, 0.17), wear=0.38, rust=0.14
    )
    mat_dark = pbr.make_pbr_textured_material(
        "TerminalDarkMetal",
        dark_alb,
        bump_map=dark_bump,
        bump_strength=0.28,
        metallic=0.66,
        roughness=0.46,
        jpeg_quality=80,
    )
    crt_alb = gen_crt_radar_map_albedo(size=256, seed=165)
    mat_crt = pbr.make_pbr_textured_material(
        "TerminalCrtMap",
        crt_alb,
        metallic=0.04,
        roughness=0.14,
        jpeg_quality=84,
    )
    # Wire the phosphor topographic map directly into Emission Color so contours glow cleanly!
    crt_nt = mat_crt.node_tree
    crt_bsdf = crt_nt.nodes.get("Principled BSDF")
    crt_tex = next((n for n in crt_nt.nodes if n.type == "TEX_IMAGE"), None)
    if crt_bsdf is not None and crt_tex is not None and "Emission Color" in crt_bsdf.inputs:
        crt_nt.links.new(crt_tex.outputs["Color"], crt_bsdf.inputs["Emission Color"])
        if "Emission Strength" in crt_bsdf.inputs:
            crt_bsdf.inputs["Emission Strength"].default_value = 2.4
    paper_alb = gen_tactical_map_paper_albedo(size=256, seed=166)
    mat_paper = pbr.make_pbr_textured_material(
        "TerminalMapPaper",
        paper_alb,
        metallic=0.0,
        roughness=0.84,
        jpeg_quality=80,
    )
    mat_amber = make_material(
        bpy,
        "TerminalAmberGlow",
        "#FFC84A",
        roughness=0.16,
        metallic=0.0,
        emission_hex="#FFAA24",
        emission_strength=3.4,
    )
    mat_red = make_material(bpy, "TerminalRedAccent", "#C0221C", roughness=0.36, metallic=0.14)

    # --- 1. Heavy Olive-Steel Military War-Room Table Frame & CRT Console Chassis ---
    bm_olive = bmesh.new()
    # Thick steel tabletop (2.20m wide x 1.00m deep, top at z = 0.84)
    add_box(bm_olive, (2.20, 1.00, 0.08), (0.0, 0.0, 0.80), bevel=0.016)
    # Under-table structural apron & drawer chest
    add_box(bm_olive, (2.06, 0.86, 0.10), (0.0, 0.0, 0.72))
    add_box(bm_olive, (0.56, 0.76, 0.38), (0.72, 0.02, 0.48), bevel=0.015)
    # 4 heavy tubular steel legs + bolted foot pads resting flush at z = 0
    for sx in (-0.98, 0.98):
        for sy in (-0.40, 0.40):
            add_box(bm_olive, (0.08, 0.08, 0.74), (sx, sy, 0.39))
            add_box(bm_olive, (0.14, 0.14, 0.03), (sx, sy, 0.015))
        # Side H-brace bar
        add_box(bm_olive, (0.06, 0.80, 0.06), (sx, 0.0, 0.22))
    # Rear lower crossbar
    add_box(bm_olive, (1.96, 0.06, 0.06), (0.0, 0.40, 0.22))

    # Main CRT Tactical Radar Monitor Housing (center-left rear of tabletop, angled slightly toward -Y)
    add_box(bm_olive, (0.80, 0.46, 0.56), (-0.28, 0.20, 1.12), (0.10, 0.0, 0.0), bevel=0.022)
    add_box(bm_olive, (0.82, 0.12, 0.06), (-0.28, -0.04, 1.40), (0.10, 0.0, 0.0))  # sun glare hood
    # Secondary Angled Status CRT Monitor Housing (center-right)
    add_box(bm_olive, (0.48, 0.40, 0.44), (0.40, 0.22, 1.06), (0.10, 0.0, -0.18), bevel=0.020)
    # Ruggedized 80s Tactical Radio Transceiver Case (far right)
    add_box(bm_olive, (0.34, 0.40, 0.34), (0.86, 0.16, 1.01), (0.0, 0.0, -0.14), bevel=0.016)
    # Side carry handles on main CRT console
    for sx in (-0.70, 0.14):
        add_box(bm_olive, (0.04, 0.22, 0.04), (sx, 0.20, 1.24))

    new_mesh_object(
        bpy, "TerminalOliveChassis", bm_olive, mat_olive, smooth_angle_deg=36.0, uv_mode="box", uv_scale=0.95
    )

    # --- 2. Brushed Dark Gunmetal Bezels, Keyboard Deck, Radio Controls & Coiled Handset ---
    bm_dark = bmesh.new()
    # Recessed CRT bezel frames
    add_box(bm_dark, (0.72, 0.06, 0.48), (-0.28, -0.02, 1.12), (0.10, 0.0, 0.0), bevel=0.012)
    add_box(bm_dark, (0.42, 0.06, 0.36), (0.40, 0.03, 1.06), (0.10, 0.0, -0.18), bevel=0.010)
    # Sloped 80s mechanical keyboard deck in front of main CRT with tactile keycap rows
    add_box(bm_dark, (0.64, 0.24, 0.065), (-0.28, -0.22, 0.87), (0.18, 0.0, 0.0), bevel=0.012)
    for row in range(4):
        for col in range(10):
            kx = -0.52 + col * 0.053
            ky = -0.295 + row * 0.046
            kz = 0.892 + row * 0.0085
            add_box(bm_dark, (0.042, 0.034, 0.022), (kx, ky, kz), (0.18, 0.0, 0.0))
    # Spacebar & numpad cluster
    add_box(bm_dark, (0.18, 0.032, 0.020), (-0.30, -0.335, 0.884), (0.18, 0.0, 0.0))
    # CRT chassis cooling vent slats on left/right sides of main monitor
    for v_idx in range(4):
        vz = 1.00 + v_idx * 0.07
        add_box(bm_dark, (0.025, 0.28, 0.022), (-0.685, 0.22, vz), (0.10, 0.0, 0.0))
        add_box(bm_dark, (0.025, 0.28, 0.022), (0.125, 0.22, vz), (0.10, 0.0, 0.0))
    # Drawer pull handles & keyhole escutcheons
    for dz in (0.38, 0.56):
        add_box(bm_dark, (0.20, 0.04, 0.028), (0.72, -0.37, dz))
    # Radio transceiver faceplate, speaker grille slats & rotary tuning knobs
    add_box(bm_dark, (0.28, 0.04, 0.26), (0.83, -0.03, 1.01), (0.0, 0.0, -0.14))
    for sg in range(5):
        add_box(bm_dark, (0.10, 0.02, 0.014), (0.91, -0.032, 0.91 + sg * 0.026), (0.0, 0.0, -0.14))
    for kx, kz in ((0.76, 0.94), (0.83, 0.94), (0.76, 1.01), (0.93, 1.08)):
        add_cylinder_between(bm_dark, (kx, -0.04, kz), (kx - 0.006, -0.085, kz), 0.024, 0.019, segments=8)
    # Telescopic radio whip antenna rising cleanly to z = 1.66
    add_cylinder_between(bm_dark, (0.96, 0.28, 1.18), (0.98, 0.30, 1.66), 0.014, 0.005, segments=6)
    # Tactical field radio handset resting on side cradle + helical coiled cord
    add_box(bm_dark, (0.06, 0.20, 0.055), (0.98, -0.18, 0.87), (0.0, 0.0, 0.24), bevel=0.012)
    add_cylinder_between(bm_dark, (0.96, -0.27, 0.88), (0.96, -0.24, 0.92), 0.034, 0.030, segments=8)
    add_cylinder_between(bm_dark, (1.01, -0.10, 0.88), (1.01, -0.13, 0.92), 0.034, 0.030, segments=8)
    cord_pts = []
    for c_i in range(18):
        t = c_i / 17.0
        ang = t * 5.0 * 2.0 * math.pi
        cx = 0.95 - 0.11 * t + 0.016 * math.cos(ang)
        cy = -0.26 + 0.20 * t
        cz = 0.86 + 0.06 * (t**1.6) + 0.014 * math.sin(ang)
        cord_pts.append((cx, cy, cz))
    add_tube_path(bm_dark, cord_pts, 0.008, segments=5)
    # Gooseneck war-room desk lamp arm arching over the map table (left rear)
    lamp_arm = [
        (-0.96, 0.30, 0.84),
        (-0.98, 0.28, 1.18),
        (-0.92, 0.16, 1.42),
        (-0.78, -0.02, 1.44),
    ]
    add_tube_path(bm_dark, lamp_arm, 0.016, segments=6)
    add_box(bm_dark, (0.24, 0.14, 0.07), (-0.74, -0.06, 1.42), (-0.32, 0.15, 0.0), bevel=0.012)

    new_mesh_object(
        bpy, "TerminalDarkControls", bm_dark, mat_dark, smooth_angle_deg=34.0, uv_mode="box", uv_scale=1.6
    )

    # --- 3. Glowing Green/Amber Topographic CRT Displays (solid closed slabs w/ 0..1 UVs!) ---
    bm_crt = bmesh.new()

    def add_crt_screen_slab(
        center: tuple[float, float, float],
        width: float,
        height: float,
        rot_xyz: tuple[float, float, float],
    ) -> None:
        tmp = bmesh.new()
        hw, hh, hd = width * 0.5, height * 0.5, 0.008
        # Build closed solid slab so recalc_face_normals always points outward (front = -Y!)
        bmesh.ops.create_cube(tmp, size=1.0)
        bmesh.ops.transform(
            tmp, matrix=Matrix.Diagonal((width, hd * 2.0, height, 1.0)), verts=tmp.verts
        )
        uv_layer = tmp.loops.layers.uv.verify()
        for f in tmp.faces:
            for l in f.loops:
                u = (l.vert.co.x + hw) / max(width, 1e-5)
                v = (l.vert.co.z + hh) / max(height, 1e-5)
                l[uv_layer].uv = (u, v)
        xform = Matrix.Translation(Vector(center)) @ Euler(rot_xyz, "XYZ").to_matrix().to_4x4()
        bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        dst_uv = bm_crt.loops.layers.uv.verify()
        tmp.verts.index_update()
        vmap = {v.index: bm_crt.verts.new(v.co) for v in tmp.verts}
        for f in tmp.faces:
            nf = bm_crt.faces.new([vmap[v.index] for v in f.verts])
            for sl, dl in zip(f.loops, nf.loops):
                dl[dst_uv].uv = sl[uv_layer].uv.copy()
        tmp.free()

    # Seated cleanly proud of the dark CRT bezels so the glowing phosphor screen pops at all angles!
    add_crt_screen_slab((-0.28, -0.056, 1.12), 0.64, 0.40, (0.10, 0.0, 0.0))
    add_crt_screen_slab((0.39, -0.006, 1.06), 0.35, 0.29, (0.10, 0.0, -0.18))
    new_mesh_object(bpy, "TerminalCrtDisplays", bm_crt, mat_crt, smooth_angle_deg=35.0, uv_mode="none")

    # --- 4. Scattered Tactical Map Folders & Open Sludge Valley Dossier ---
    bm_paper = bmesh.new()
    # Open valley map sheet on left tabletop
    add_box(bm_paper, (0.58, 0.44, 0.012), (-0.74, -0.14, 0.846), (0.0, 0.0, 0.14))
    # Stacked mission dossier folder on center-right tabletop
    add_box(bm_paper, (0.34, 0.26, 0.022), (0.44, -0.26, 0.851), (0.0, 0.0, -0.22))
    add_box(bm_paper, (0.32, 0.24, 0.016), (0.48, -0.22, 0.868), (0.0, 0.0, -0.08))
    new_mesh_object(
        bpy, "TerminalMapFolders", bm_paper, mat_paper, smooth_angle_deg=30.0, uv_mode="box", uv_scale=1.6
    )

    # --- 5. Glowing Warm-Amber Task Lamp Bulb & Status Indicator LEDs ---
    bm_amber = bmesh.new()
    # Underside bulb glow of the gooseneck desk lamp
    add_box(bm_amber, (0.18, 0.08, 0.025), (-0.74, -0.07, 1.385), (-0.32, 0.15, 0.0))
    # CRT console power/telemetry LEDs
    for lx in (-0.54, -0.48, -0.42, 0.28, 0.34):
        add_box(bm_amber, (0.024, 0.020, 0.018), (lx, -0.055 if lx < 0 else -0.01, 0.90))
    # Radio frequency dial backlight bar
    add_box(bm_amber, (0.16, 0.020, 0.042), (0.81, -0.052, 1.07), (0.0, 0.0, -0.14))
    new_mesh_object(bpy, "TerminalAmberLeds", bm_amber, mat_amber, smooth_angle_deg=35.0)

    # --- 6. Tactical Red Guarded Deploy Switch, Coffee Mug & Classified Dossier Band ---
    bm_red = bmesh.new()
    # Guarded red DEPLOY button on right of keyboard deck
    add_box(bm_red, (0.062, 0.062, 0.042), (0.14, -0.24, 0.868), bevel=0.008)
    # Red "CLASSIFIED" band across dossier folder
    add_box(bm_red, (0.32, 0.055, 0.008), (0.48, -0.22, 0.878), (0.0, 0.0, -0.08))
    # Heavy enameled red war-room coffee mug
    add_cylinder_between(bm_red, (-0.98, -0.32, 0.84), (-0.98, -0.32, 0.95), 0.046, 0.048, segments=10)
    new_mesh_object(bpy, "TerminalRedAccents", bm_red, mat_red, smooth_angle_deg=38.0)


# ==============================================================================
# 4. RANGE TARGET (targetHeight: 1.85, 1,000-1,600 tris, <= 6 mats, < 150 KB)
# ==============================================================================


def build_range_target(bpy: Any) -> None:
    """Reactive hinged steel firing-range commando silhouette with exact articulated hierarchy:
      - `BaseFrame` (root mesh grounded at z = 0, symmetric in X & Y)
      - `TargetPlate` (child of BaseFrame with local origin at exact hinge pivot (0, 0, 0.25),
        extending vertically from local z = 0.00 to 1.60 => world z = 1.85m!)
    """
    # 5 materials (<= 6 budget)
    frame_alb, _, frame_bump = pbr.gen_brushed_metal_maps(
        size=256, seed=171, base=(0.18, 0.20, 0.22), wear=0.45, rust=0.30
    )
    mat_frame = pbr.make_pbr_textured_material(
        "TargetBaseSteel",
        frame_alb,
        bump_map=frame_bump,
        bump_strength=0.34,
        metallic=0.76,
        roughness=0.48,
        jpeg_quality=80,
    )
    mat_hardware = make_material(bpy, "TargetHardwareSteel", "#768290", roughness=0.32, metallic=0.86)
    plate_alb, _, plate_bump = pbr.gen_painted_armor_maps(
        size=256, seed=172, base=(0.14, 0.16, 0.19), mud_bottom=0.22, scratches=0.55
    )
    mat_plate = pbr.make_pbr_textured_material(
        "TargetCharcoalPlate",
        plate_alb,
        bump_map=plate_bump,
        bump_strength=0.36,
        metallic=0.54,
        roughness=0.50,
        jpeg_quality=80,
    )
    mat_orange = make_material(
        bpy,
        "TargetSafetyOrange",
        "#FF5A16",
        roughness=0.36,
        metallic=0.08,
        emission_hex="#FF4810",
        emission_strength=0.40,
    )
    mat_white = make_material(bpy, "TargetBullseyeWhite", "#ECEAE0", roughness=0.52, metallic=0.04)

    # =========================================================================
    # 1. BASE FRAME (root mesh grounded cleanly at z = 0, centered at (0, 0))
    # =========================================================================
    bm_base_steel = bmesh.new()
    # Heavy bolted steel floor baseplate (symmetric: x in [-0.42, 0.42], y in [-0.36, 0.36])
    add_box(bm_base_steel, (0.84, 0.72, 0.045), (0.0, 0.0, 0.0225), bevel=0.008)
    # Angled armor deflection skirt on front (-Y) edge protecting hinge mechanism from ricochets
    add_box(bm_base_steel, (0.58, 0.16, 0.20), (0.0, -0.22, 0.12), (-0.42, 0.0, 0.0), bevel=0.010)
    # Rear knockdown rubber/steel stop bumper pad at +Y
    add_box(bm_base_steel, (0.52, 0.12, 0.09), (0.0, 0.28, 0.085), bevel=0.010)
    # Twin upright side hinge brackets flanking x = ±0.22 around hinge z = 0.25
    for sx in (-1.0, 1.0):
        add_box(bm_base_steel, (0.042, 0.18, 0.26), (sx * 0.22, 0.0, 0.175), bevel=0.006)
        # Triangular side reinforcement ribs
        add_box(bm_base_steel, (0.036, 0.18, 0.16), (sx * 0.26, 0.0, 0.11), (0.0, sx * 0.32, 0.0))

    bm_base_hw = bmesh.new()
    # 4 corner steel anchor hex bolts on baseplate
    for sx in (-0.34, 0.34):
        for sy in (-0.28, 0.28):
            add_cylinder_between(bm_base_hw, (sx, sy, 0.044), (sx, sy, 0.082), 0.026, 0.024, segments=6)
    # Horizontal steel hinge axle pin passing cleanly through z = 0.25!
    add_cylinder_between(bm_base_hw, (-0.28, 0.0, 0.25), (0.28, 0.0, 0.25), 0.026, 0.026, segments=12)
    # Dual rear return-spring barrels behind hinge
    for sx in (-0.12, 0.12):
        add_cylinder_between(bm_base_hw, (sx, 0.04, 0.20), (sx, 0.22, 0.10), 0.034, 0.034, segments=10)

    pbr.apply_box_uvs(bm_base_steel, scale=1.4)
    pbr.apply_box_uvs(bm_base_hw, scale=2.0)

    base_builder = MultiMatBMesh()
    base_builder.merge_bm(bm_base_steel, mat_frame, smooth=True)
    base_builder.merge_bm(bm_base_hw, mat_hardware, smooth=True)
    base_obj = base_builder.build_object(
        bpy, "BaseFrame", location=(0.0, 0.0, 0.0), parent=None, split_angle_deg=36.0
    )

    # =========================================================================
    # 2. TARGET PLATE (child of BaseFrame, local origin at exact hinge (0, 0, 0.25)!)
    #    Local Z runs from 0.00 (hinge axle) to 1.60 (top of head) => world Z = 1.85m!
    # =========================================================================
    bm_plate = bmesh.new()
    # Cylindrical hinge barrel sleeve centered at local z = 0.00
    add_cylinder_between(bm_plate, (-0.18, 0.0, 0.0), (0.18, 0.0, 0.0), 0.042, 0.042, segments=12)
    # Twin vertical heavy flat-bar riser struts connecting hinge barrel to silhouette torso
    for sx in (-0.11, 0.11):
        add_box(bm_plate, (0.056, 0.040, 0.44), (sx, 0.0, 0.22), bevel=0.005)
    # Cross stiffener rib on back (+Y) of silhouette plate
    add_box(bm_plate, (0.38, 0.032, 0.05), (0.0, 0.028, 0.62))
    add_box(bm_plate, (0.05, 0.032, 0.92), (0.0, 0.028, 0.94))

    # Crisp tactical commando humanoid steel silhouette plate (local z = 0.40 .. 1.60!)
    # Symmetric polygon extruded from y = -0.016 (front) to y = +0.016 (back)
    silhouette_xz = [
        (-0.22, 0.40),   # bottom-left waist
        (0.22, 0.40),    # bottom-right waist
        (0.26, 0.68),    # right ribcage flare
        (0.34, 0.78),    # right elbow/arm outer
        (0.34, 1.14),    # right shoulder outer
        (0.22, 1.25),    # right collarbone slope
        (0.09, 1.28),    # right neck base
        (0.09, 1.35),    # right neck top
        (0.135, 1.40),   # right jaw/helmet ear
        (0.135, 1.53),   # right temple
        (0.08, 1.60),    # right crown (exact z = 1.60 -> world z = 1.85!)
        (-0.08, 1.60),   # left crown
        (-0.135, 1.53),  # left temple
        (-0.135, 1.40),  # left jaw/helmet ear
        (-0.09, 1.35),   # left neck top
        (-0.09, 1.28),   # left neck base
        (-0.22, 1.25),   # left collarbone slope
        (-0.34, 1.14),   # left shoulder outer
        (-0.34, 0.78),   # left elbow/arm outer
        (-0.26, 0.68),   # left ribcage flare
    ]
    add_extruded_xz_plate(bm_plate, silhouette_xz, y_min=-0.016, y_max=0.016, bevel=0.005)
    pbr.apply_box_uvs(bm_plate, scale=1.15)

    # High-contrast painted bullseye target zones proud on the front (-Y) face!
    bm_orange = bmesh.new()
    bm_white = bmesh.new()

    # Torso center bullseye (local z = 0.94 => world z = 1.19m)
    add_flat_ring_y(bm_orange, 0.0, 0.94, 0.165, 0.225, y_front=-0.021, y_back=-0.015, segments=22)
    add_flat_ring_y(bm_white, 0.0, 0.94, 0.095, 0.165, y_front=-0.022, y_back=-0.015, segments=20)
    add_flat_disc_y(bm_orange, 0.0, 0.94, 0.072, y_front=-0.023, y_back=-0.015, segments=16)

    # Crisp high-contrast white/orange headshot disc (local z = 1.47 => world z = 1.72m)
    add_flat_ring_y(bm_orange, 0.0, 1.47, 0.068, 0.100, y_front=-0.021, y_back=-0.015, segments=18)
    add_flat_disc_y(bm_white, 0.0, 1.47, 0.068, y_front=-0.022, y_back=-0.015, segments=16)
    add_flat_disc_y(bm_orange, 0.0, 1.47, 0.028, y_front=-0.0235, y_back=-0.015, segments=12)

    # Tactical white shoulder/chest framing chevrons for instant 10-foot TV sightline pop
    for sx in (-0.25, 0.25):
        add_box(bm_white, (0.042, 0.006, 0.18), (sx, -0.019, 0.94))

    pbr.apply_box_uvs(bm_orange, scale=2.0)
    pbr.apply_box_uvs(bm_white, scale=2.0)

    plate_builder = MultiMatBMesh()
    plate_builder.merge_bm(bm_plate, mat_plate, smooth=True)
    plate_builder.merge_bm(bm_orange, mat_orange, smooth=True)
    plate_builder.merge_bm(bm_white, mat_white, smooth=True)
    plate_builder.build_object(
        bpy,
        "TargetPlate",
        location=(0.0, 0.0, 0.25),
        parent=base_obj,
        split_angle_deg=36.0,
    )


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "wrecked-car")
    if variant == "wrecked-car":
        build_wrecked_car(bpy)
    elif variant == "sandbag-bunker":
        build_sandbag_bunker(bpy)
    elif variant == "barracks-terminal":
        build_barracks_terminal(bpy)
    elif variant == "range-target":
        build_range_target(bpy)
    else:
        raise ValueError(f"Unknown set_dressing variant: {variant!r}")
