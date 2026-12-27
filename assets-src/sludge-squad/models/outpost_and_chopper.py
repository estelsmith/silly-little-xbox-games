"""Procedural Blender generator for Sludge Squad Outpost Hub & Extraction Chopper Models.

All models face -Y in Blender (+Z forward in glTF), Z-up, smooth-shaded with crisp edge-split
bevels, grounded flush at z = 0, and UV-textured via `_pbr_textures.py`.

Variants (via params["variant"]):
  - "class-locker":       3-bay tactical military armory Class Locker bank (~3.70m wide x 2.30m
                          tall x 0.96m deep): weathered olive-drab & charcoal steel frame,
                          mud-scuffed toe-kick plinth, louvered locker doors with handles &
                          padlocks, stenciled bay numbers (01 / 02 / 03), open wire-mesh center
                          weapon rack displaying stowed rifle/vest/helmet/ammo gear, cyan status
                          badges, and bolted top overhang conduit rail (<= 3,600 tris, <= 6 mats).
  - "jersey-barrier":     Interlocking twin-section tapered concrete New Jersey highway barrier
                          (6.00m wide x 1.30m tall x 1.48m base depth): flared lower foot slope,
                          steep upper waist, chipped weathered edges, 4 underside forklift/scupper
                          notches, bottom mud splatter, rusted rebar lifting loops, and bolted
                          weathered amber/white/charcoal hazard chevron reflector tabs
                          (<= 2,200 tris, <= 4 mats).
  - "extraction-chopper": Armored 80s military twin-turbine rescue helicopter (12.8m extent) with
                          articulated child rotor nodes:
                            * `MainRotor` at local (0.0, -0.35, 3.45) (4 swept blades, Z-spin)
                            * `TailRotor` at local (0.26, 5.85, 2.35) (4 anti-torque blades, X-spin)
                          Riveted matte olive-drab & charcoal fuselage, tinted dark reflective
                          cockpit canopy with subtle warm instrument glow, open side rescue bays
                          with slid-back doors & winch hoist, coiled fast-rope, twin turboshaft
                          exhaust shrouds, tubular steel skids grounded at z = 0, tail boom with
                          stabilizers & fin, nose searchlight pod, and nav beacons
                          (<= 7,500 tris, <= 9 mats).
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


# ---------------------------------------------------------------------------
# Shared Color, Material & BMesh Geometry Helpers
# ---------------------------------------------------------------------------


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

    def merge_bm(
        self,
        tmp: bmesh.types.BMesh,
        mat: Any,
        *,
        smooth: bool = True,
        uv_mode: str = "preserve",
        uv_scale: float = 1.0,
    ) -> None:
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        if uv_mode == "box":
            pbr.apply_box_uvs(tmp, scale=uv_scale)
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
    location: tuple[float, float, float] = (0.0, 0.0, 0.0),
    parent: Any = None,
) -> Any:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if uv_mode == "box":
        pbr.apply_box_uvs(bm, scale=uv_scale)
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
        max_b = min(size[0], size[1], size[2]) * 0.40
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
    radii = [float(radius)] * n if isinstance(radius, (int, float)) else [float(r) for r in radius]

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
        ring: list[bmesh.types.BMVert] = []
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


def add_uv_box_front(
    bm: bmesh.types.BMesh,
    size: tuple[float, float, float],
    loc: tuple[float, float, float],
    u_range: tuple[float, float] = (0.0, 1.0),
    v_range: tuple[float, float] = (0.0, 1.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    """Create a solid rectangular plaque whose -Y front face maps cleanly onto u_range x v_range."""
    tmp = bmesh.new()
    sx, sy, sz = size
    bmesh.ops.create_cube(tmp, size=1.0)
    bmesh.ops.transform(tmp, matrix=Matrix.Diagonal((sx, sy, sz, 1.0)), verts=tmp.verts)
    uv_layer = tmp.loops.layers.uv.verify()
    u0, u1 = u_range
    v0, v1 = v_range
    for f in tmp.faces:
        for l in f.loops:
            fx = (l.vert.co.x / max(sx, 1e-5)) + 0.5
            fz = (l.vert.co.z / max(sz, 1e-5)) + 0.5
            l[uv_layer].uv = (u0 + fx * (u1 - u0), v0 + fz * (v1 - v0))
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    merge_tmp(bm, tmp)


def add_lofted_rings(
    bm: bmesh.types.BMesh,
    rings_xyz: list[list[tuple[float, float, float]]],
    cap_start: bool = True,
    cap_end: bool = True,
) -> None:
    """Loft a watertight mesh across ordered 3D vertex loops of equal length."""
    if len(rings_xyz) < 2:
        return
    n_pts = len(rings_xyz[0])
    tmp = bmesh.new()
    bm_rings = [[tmp.verts.new(pt) for pt in ring] for ring in rings_xyz]
    for i in range(len(bm_rings) - 1):
        r0 = bm_rings[i]
        r1 = bm_rings[i + 1]
        for s in range(n_pts):
            sn = (s + 1) % n_pts
            try:
                tmp.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            except ValueError:
                pass
    if cap_start:
        try:
            tmp.faces.new(list(reversed(bm_rings[0])))
        except ValueError:
            pass
    if cap_end:
        try:
            tmp.faces.new(bm_rings[-1])
        except ValueError:
            pass
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    merge_tmp(bm, tmp)


def apply_world_vertical_uvs(
    bm: bmesh.types.BMesh,
    z_min: float,
    z_max: float,
    scale_u: float = 0.55,
) -> None:
    """Project UVs so V maps cleanly 0..1 from z_min to z_max (keeps base mud flush at z = 0)."""
    bm.normal_update()
    uv_layer = bm.loops.layers.uv.verify()
    inv_z = 1.0 / max(1e-5, z_max - z_min)
    su = float(scale_u)
    for face in bm.faces:
        n = face.normal
        ax = abs(n.x)
        ay = abs(n.y)
        az = abs(n.z)
        if az > 0.78:
            for loop in face.loops:
                co = loop.vert.co
                v = max(0.02, min(0.98, (co.z - z_min) * inv_z))
                loop[uv_layer].uv = (co.x * su, 0.55 + (co.y * su) * 0.35 + v * 0.15)
        elif ax >= ay:
            for loop in face.loops:
                co = loop.vert.co
                v = max(0.0, min(1.0, (co.z - z_min) * inv_z))
                loop[uv_layer].uv = (co.y * su, v)
        else:
            for loop in face.loops:
                co = loop.vert.co
                v = max(0.0, min(1.0, (co.z - z_min) * inv_z))
                loop[uv_layer].uv = (co.x * su, v)


# ---------------------------------------------------------------------------
# Custom Procedural Stencil / Hazard / Canopy Textures (Pure NumPy)
# ---------------------------------------------------------------------------


_STENCIL_GLYPHS: dict[str, tuple[str, ...]] = {
    "0": (
        ".###.",
        "##.##",
        "##.##",
        "##.##",
        "##.##",
        "##.##",
        ".###.",
    ),
    "1": (
        "..##.",
        ".###.",
        "..##.",
        "..##.",
        "..##.",
        "..##.",
        ".####",
    ),
    "2": (
        ".###.",
        "##.##",
        "...##",
        "..##.",
        ".##..",
        "##...",
        "#####",
    ),
    "3": (
        "####.",
        "...##",
        "...##",
        ".###.",
        "...##",
        "...##",
        "####.",
    ),
}


def _stamp_stencil_text(
    canvas: np.ndarray,
    text: str,
    x0: int,
    y_top: int,
    scale_x: int,
    scale_y: int,
    color: tuple[float, float, float],
    alpha: float = 0.92,
) -> None:
    """Stamp crisp blocky military stencil characters onto an (H, W, 3) bottom-up image."""
    h, w, _ = canvas.shape
    cx = x0
    col = np.array(color, dtype=np.float32)
    for ch in text:
        glyph = _STENCIL_GLYPHS.get(ch)
        if glyph is None:
            cx += 3 * scale_x
            continue
        for row_idx, row in enumerate(glyph):
            # Bottom-up image: row 0 sits near y_top and descends downward
            py1 = y_top - row_idx * scale_y
            py0 = py1 - scale_y
            if py1 <= 0 or py0 >= h:
                continue
            y_lo = max(0, py0)
            y_hi = min(h, py1)
            for col_idx, cell in enumerate(row):
                if cell != "#":
                    continue
                px0 = cx + col_idx * scale_x
                px1 = px0 + scale_x
                if px1 <= 0 or px0 >= w:
                    continue
                x_lo = max(0, px0)
                x_hi = min(w, px1)
                canvas[y_lo:y_hi, x_lo:x_hi, :] = (
                    canvas[y_lo:y_hi, x_lo:x_hi, :] * (1.0 - alpha) + col * alpha
                )
        cx += (len(glyph[0]) + 1) * scale_x


def gen_locker_stencil_albedo(size: int = 256, seed: int = 204) -> np.ndarray:
    """3-band weathered military armory bay nameplate atlas: '01' | '02' | '03'."""
    n_wear = pbr.gen_fbm(size, seed, octaves=4, base_freq=7)
    n_chip = pbr.gen_fbm(size, seed + 1, octaves=3, base_freq=18)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)

    # Dark charcoal-olive steel backing plate
    albedo = np.empty((size, size, 3), dtype=np.float32)
    albedo[:, :, 0] = 0.11 + n_wear * 0.06
    albedo[:, :, 1] = 0.13 + n_wear * 0.06
    albedo[:, :, 2] = 0.11 + n_wear * 0.05

    # Amber-ochre tactical border header & bottom warning rule across all 3 bays
    stripe_band = ((yy > 0.80) & (yy < 0.90)) | ((yy > 0.08) & (yy < 0.15))
    amber = np.array([0.74, 0.54, 0.16], dtype=np.float32)
    albedo[stripe_band] = albedo[stripe_band] * 0.18 + amber * 0.82

    # Crisp dark vertical dividers between bay 01 / 02 / 03 U-thirds
    div = (np.abs(xx - 1.0 / 3.0) < 0.012) | (np.abs(xx - 2.0 / 3.0) < 0.012)
    albedo[div] *= 0.35

    # Stamp high-contrast weathered off-white stencil numbers 01 / 02 / 03
    third = size // 3
    for idx, label in enumerate(("01", "02", "03")):
        sx = max(3, third // 15)
        sy = max(6, size // 13)
        text_w = 11 * sx
        x_start = idx * third + max(4, (third - text_w) // 2)
        y_top = int(size * 0.72)
        _stamp_stencil_text(
            albedo, label, x_start, y_top, sx, sy, (0.86, 0.84, 0.74), alpha=0.92
        )

    # Grime & chipped scratches breaking up stencil ink
    chip = np.clip((n_chip - 0.68) * 3.6, 0.0, 0.65)
    albedo = albedo * (1.0 - chip[:, :, None] * 0.45) + np.array([0.22, 0.24, 0.25]) * (
        chip[:, :, None] * 0.30
    )
    return np.clip(albedo, 0.0, 1.0).astype(np.float32)


def gen_hazard_chevron_albedo(size: int = 256, seed: int = 214) -> np.ndarray:
    """Weathered matte-reflective amber/white/charcoal diagonal highway chevron reflector plate."""
    n_grime = pbr.gen_fbm(size, seed, octaves=4, base_freq=6)
    n_scuff = pbr.gen_fbm(size, seed + 1, octaves=3, base_freq=18)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)

    # Diagonal chevron pattern centered at u = 0.5 (pointing up/outward)
    diag = (np.abs(xx - 0.5) * 4.5 + yy * 2.2) % 1.0
    is_amber = diag < 0.46
    is_white = (diag >= 0.46) & (diag < 0.74)

    albedo = np.empty((size, size, 3), dtype=np.float32)
    # Dark weathered charcoal-slate backing
    albedo[:, :, 0] = 0.14
    albedo[:, :, 1] = 0.15
    albedo[:, :, 2] = 0.16

    # Muted weathered highway amber (NOT neon orange!)
    albedo[is_amber, 0] = 0.76
    albedo[is_amber, 1] = 0.52
    albedo[is_amber, 2] = 0.13

    # Scuffed off-white reflective bands
    albedo[is_white, 0] = 0.80
    albedo[is_white, 1] = 0.79
    albedo[is_white, 2] = 0.73

    # Dark outer metal border rim
    border = (xx < 0.06) | (xx > 0.94) | (yy < 0.10) | (yy > 0.90)
    albedo[border] = np.array([0.16, 0.17, 0.18], dtype=np.float32)

    # Dirt streaks & road-grit chipping so plates look field-deployed
    grime = np.clip((n_grime - 0.48) * 1.4, 0.0, 0.58)
    albedo = albedo * (1.0 - grime[:, :, None] * 0.45) + np.array([0.19, 0.16, 0.12]) * (
        grime[:, :, None] * 0.45
    )
    scuff = np.clip((n_scuff - 0.72) * 3.0, 0.0, 0.55)
    albedo = albedo * (1.0 - scuff[:, :, None] * 0.40) + np.array([0.36, 0.37, 0.38]) * (
        scuff[:, :, None] * 0.35
    )
    return np.clip(albedo, 0.0, 1.0).astype(np.float32)


def gen_chopper_trim_albedo(size: int = 256, seed: int = 223) -> np.ndarray:
    """Weathered military rescue amber-ochre & off-white markings/stripe trim for rotor & tail."""
    n_wear = pbr.gen_fbm(size, seed, octaves=4, base_freq=7)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)

    albedo = np.empty((size, size, 3), dtype=np.float32)
    albedo[:, :, 0] = 0.74
    albedo[:, :, 1] = 0.54
    albedo[:, :, 2] = 0.14

    # Crisp tactical white center pin-stripe & dark olive edge rule
    white_stripe = (yy > 0.42) & (yy < 0.58)
    dark_rule = (yy < 0.14) | (yy > 0.86)
    albedo[white_stripe] = np.array([0.84, 0.83, 0.76], dtype=np.float32)
    albedo[dark_rule] = np.array([0.16, 0.19, 0.13], dtype=np.float32)

    # Weathering grime + subtle rivet/wear variation
    wear = np.clip((n_wear - 0.45) * 1.25, 0.0, 0.50)
    albedo = albedo * (1.0 - wear[:, :, None] * 0.38) + np.array([0.18, 0.17, 0.14]) * (
        wear[:, :, None] * 0.35
    )
    # Subtle subtle chordwise streak
    streak = 0.94 + 0.06 * np.sin(xx * 24.0 * math.pi)
    albedo *= streak[:, :, None]
    return np.clip(albedo, 0.0, 1.0).astype(np.float32)


def gen_cockpit_glass_albedo(size: int = 128, seed: int = 224) -> np.ndarray:
    """Dark tinted armored helicopter canopy glass with subtle warm lower instrument glow."""
    n_sheen = pbr.gen_fbm(size, seed, octaves=3, base_freq=4)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)

    # Deep military ballistic dark-teal reflective glass
    albedo = np.empty((size, size, 3), dtype=np.float32)
    albedo[:, :, 0] = 0.045 + n_sheen * 0.025
    albedo[:, :, 1] = 0.085 + n_sheen * 0.035
    albedo[:, :, 2] = 0.115 + n_sheen * 0.045

    # Subtle warm cockpit instrument glow along lower canopy third
    glow_v = np.clip(1.0 - yy * 2.5, 0.0, 1.0) ** 1.6
    glow_h = np.exp(-(((xx - 0.5) / 0.34) ** 2))
    inst = glow_v * glow_h * 0.55
    albedo[:, :, 0] += inst * 0.52
    albedo[:, :, 1] += inst * 0.30
    albedo[:, :, 2] += inst * 0.08

    # Subtle upper sky-reflection streak
    sky = np.clip((yy - 0.62) * 2.2, 0.0, 1.0) * (0.35 + 0.35 * n_sheen)
    albedo[:, :, 0] += sky * 0.06
    albedo[:, :, 1] += sky * 0.10
    albedo[:, :, 2] += sky * 0.13
    return np.clip(albedo, 0.0, 1.0).astype(np.float32)


# ==============================================================================
# 1. CLASS LOCKER (targetMaxExtent: 3.7, <= 3,600 tris, <= 6 mats, <= 260 KB)
# ==============================================================================


def build_class_locker(bpy: Any) -> None:
    """3-bay tactical military armory Class Locker bank facing -Y (3.70m x 2.30m x 0.96m)."""
    # 6 materials (exact <= 6 budget; 4 compact textured + 2 flat PBR)
    olive_alb, _, olive_bump = pbr.gen_painted_armor_maps(
        size=256, seed=201, base=(0.22, 0.27, 0.17), mud_bottom=0.28, scratches=0.20
    )
    mat_olive = pbr.make_pbr_textured_material(
        "LockerOliveSteel",
        olive_alb,
        bump_map=olive_bump,
        bump_strength=0.32,
        metallic=0.34,
        roughness=0.56,
        jpeg_quality=76,
    )
    dark_alb, _, _ = pbr.gen_brushed_metal_maps(
        size=256, seed=202, base=(0.13, 0.15, 0.17), wear=0.34, rust=0.16
    )
    mat_dark = pbr.make_pbr_textured_material(
        "LockerDarkSteel",
        dark_alb,
        metallic=0.72,
        roughness=0.46,
        jpeg_quality=75,
    )
    gear_alb, _, _ = pbr.gen_fabric_denim_maps(
        size=256, seed=203, base=(0.30, 0.28, 0.20), mud=0.28
    )
    mat_gear = pbr.make_pbr_textured_material(
        "LockerGearFabric",
        gear_alb,
        metallic=0.04,
        roughness=0.84,
        jpeg_quality=74,
    )
    stencil_alb = gen_locker_stencil_albedo(size=256, seed=204)
    mat_stencil = pbr.make_pbr_textured_material(
        "LockerBayStencils",
        stencil_alb,
        metallic=0.22,
        roughness=0.52,
        jpeg_quality=78,
    )
    mat_brass = make_material(bpy, "LockerBrassHardware", "#C8983A", roughness=0.34, metallic=0.82)
    mat_status = make_material(
        bpy,
        "LockerStatusBadge",
        "#4AD6E8",
        roughness=0.18,
        metallic=0.05,
        emission_hex="#34C2D8",
        emission_strength=2.4,
    )

    # Footprint: W = 3.70m (x in [-1.85, +1.85]), D = 0.96m (y in [-0.48, +0.48]), H = 2.30m
    bay_centers = (-1.18, 0.0, 1.18)
    bay_w = 1.12

    # --- 1. Weathered Olive-Drab Steel Cabinet Shell, Recessed Doors & Louvers ---
    bm_olive = bmesh.new()

    # Back cabinet wall, left/right outer end panels, top roof deck & bottom floor deck
    add_box(bm_olive, (3.64, 0.08, 2.04), (0.0, 0.42, 1.16))
    for sx in (-1.81, 1.81):
        add_box(bm_olive, (0.08, 0.92, 2.04), (sx, 0.0, 1.16), bevel=0.010)
    add_box(bm_olive, (3.68, 0.94, 0.08), (0.0, 0.0, 2.18), bevel=0.010)
    add_box(bm_olive, (3.64, 0.90, 0.06), (0.0, 0.0, 0.17))

    # Vertical bay divider bulkheads separating Bay 01 | Bay 02 | Bay 03
    for bx in (-0.59, 0.59):
        add_box(bm_olive, (0.07, 0.88, 1.98), (bx, 0.01, 1.16))

    # Upper header transom fascia across all 3 bays (z = 1.94 .. 2.16)
    add_box(bm_olive, (3.64, 0.12, 0.22), (0.0, -0.40, 2.05))

    # Recessed locker doors on Bay 01 (left) and Bay 03 (right)
    for bx in (-1.18, 1.18):
        # Recessed inner door slab
        add_box(bm_olive, (bay_w - 0.06, 0.05, 1.72), (bx, -0.39, 1.07))
        # Outer raised door stile & rail trim strips framing the recessed face
        for dx in (-0.48, 0.48):
            add_box(bm_olive, (0.06, 0.04, 1.66), (bx + dx, -0.42, 1.07))
        for dz in (0.26, 1.88):
            add_box(bm_olive, (0.98, 0.04, 0.06), (bx, -0.42, dz))
        # Mid horizontal stiffener rib dividing upper & lower door panels
        add_box(bm_olive, (0.94, 0.035, 0.05), (bx, -0.425, 1.05))

        # Upper & lower angled louvered ventilation slats (5 upper + 3 lower)
        for lv in range(5):
            lz = 1.54 + lv * 0.058
            add_box(bm_olive, (0.72, 0.045, 0.022), (bx, -0.425, lz), (0.42, 0.0, 0.0))
        for lv in range(3):
            lz = 0.40 + lv * 0.058
            add_box(bm_olive, (0.72, 0.045, 0.022), (bx, -0.425, lz), (0.42, 0.0, 0.0))

    # Center Bay (02) interior top gear shelf & lower boot/ammo shelf (olive steel)
    add_box(bm_olive, (1.10, 0.78, 0.045), (0.0, 0.04, 1.56))
    add_box(bm_olive, (1.10, 0.78, 0.045), (0.0, 0.04, 0.54))
    # Two olive ammo cans stacked on the center lower shelf
    add_box(bm_olive, (0.30, 0.16, 0.19), (-0.32, -0.02, 0.655), (0.0, 0.0, 0.08))
    add_box(bm_olive, (0.30, 0.16, 0.19), (-0.28, 0.16, 0.655), (0.0, 0.0, -0.10))

    apply_world_vertical_uvs(bm_olive, z_min=0.0, z_max=2.30, scale_u=0.45)
    new_mesh_object(
        bpy,
        "LockerOliveCabinet",
        bm_olive,
        mat_olive,
        smooth_angle_deg=36.0,
        uv_mode="none",
    )

    # --- 2. Charcoal Steel Toe-Kick Plinth, Top Overhang Rail, Wire-Mesh Bay Frame, Handles & Rifle ---
    bm_dark = bmesh.new()

    # Mud-scuffed recessed heavy steel toe-kick plinth grounded flush at z = 0.0
    add_box(bm_dark, (3.62, 0.86, 0.14), (0.0, 0.02, 0.07))
    # Front kickplate corner gusset feet extending to full depth at z = 0.0
    for fx in (-1.78, -0.59, 0.59, 1.78):
        add_box(bm_dark, (0.12, 0.94, 0.05), (fx, 0.0, 0.025))

    # Bolted heavy dark-steel top overhang rail + front bumper lip (z = 2.21 .. 2.29)
    add_box(bm_dark, (3.70, 0.96, 0.06), (0.0, -0.01, 2.24), bevel=0.010)
    add_box(bm_dark, (3.70, 0.10, 0.08), (0.0, -0.44, 2.21))
    # Overhead steel conduit pipe running across top overhang with saddle clamps & junction box
    add_cylinder_between(bm_dark, (-1.74, -0.30, 2.285), (1.74, -0.30, 2.285), 0.022, 0.022, segments=8)
    add_box(bm_dark, (0.20, 0.14, 0.07), (1.42, -0.30, 2.275))
    for cx in (-1.35, -0.45, 0.45, 1.05):
        add_box(bm_dark, (0.05, 0.08, 0.05), (cx, -0.30, 2.28))

    # Front vertical corner angle-iron columns framing the entire 3-bay bank
    for col_x in (-1.83, -0.59, 0.59, 1.83):
        add_box(bm_dark, (0.05, 0.07, 2.08), (col_x, -0.445, 1.18))

    # Door hardware on Bay 01 & Bay 03: hinges, recessed handle cups, pull handles & padlock hasps
    for bx, handle_side, hinge_side in ((-1.18, 1.0, -1.0), (1.18, -1.0, 1.0)):
        hx = bx + handle_side * 0.38
        # Recessed handle pocket & vertical D-bar handle
        add_box(bm_dark, (0.09, 0.03, 0.22), (hx, -0.43, 1.06))
        add_box(bm_dark, (0.026, 0.055, 0.14), (hx, -0.46, 1.06))
        # Padlock staple hasp bracket just below handle
        add_box(bm_dark, (0.06, 0.045, 0.03), (hx, -0.445, 0.92))
        # 3 heavy barrel hinges along outer door edge
        hg_x = bx + hinge_side * 0.53
        for hz in (0.42, 1.08, 1.74):
            add_cylinder_between(
                bm_dark, (hg_x, -0.44, hz - 0.055), (hg_x, -0.44, hz + 0.055), 0.018, 0.018, segments=6
            )

    # Center Bay (02) open weapon-rack interior back rib rails, coat bar & wire-mesh side grilles
    for rz in (0.76, 1.08, 1.40):
        add_box(bm_dark, (1.06, 0.04, 0.04), (0.0, 0.36, rz))
    # Overhead steel gear hanger rod
    add_cylinder_between(bm_dark, (-0.54, 0.02, 1.50), (0.54, 0.02, 1.50), 0.016, 0.016, segments=6)
    # Open wire-mesh security frame flanking left & right edges of Center Bay 02
    for sx in (-1.0, 1.0):
        gx = sx * 0.44
        # Slim outer & inner stile framing 22cm-wide side mesh grilles (center 64cm wide open!)
        add_box(bm_dark, (0.032, 0.036, 1.72), (sx * 0.54, -0.42, 1.07))
        add_box(bm_dark, (0.028, 0.032, 1.72), (sx * 0.34, -0.42, 1.07))
        # Vertical & horizontal wire-mesh bars inside the side grilles
        add_box(bm_dark, (0.014, 0.016, 1.68), (gx, -0.42, 1.07))
        for mz in range(6):
            add_box(bm_dark, (0.20, 0.016, 0.014), (gx, -0.42, 0.38 + mz * 0.27))
    # Lower mesh kick-bar & top mesh transom bar framing the open weapon bay
    add_box(bm_dark, (1.10, 0.035, 0.04), (0.0, -0.42, 0.22))
    add_box(bm_dark, (1.10, 0.035, 0.04), (0.0, -0.42, 1.91))

    # Stowed Tactical Assault Rifle leaning upright inside Center Bay 02 (right side of rack)
    # Buttstock resting on lower shelf (z = 0.56), barrel muzzle pointing up to z = 1.48!
    rx, ry = 0.24, 0.08
    # Buttstock, receiver, pistol grip, curved magazine, handguard, barrel & top carry-optic
    add_box(bm_dark, (0.045, 0.12, 0.24), (rx, ry + 0.05, 0.69), (0.14, 0.0, 0.06))
    add_box(bm_dark, (0.052, 0.095, 0.30), (rx, ry + 0.01, 0.94), (0.14, 0.0, 0.06))
    add_box(bm_dark, (0.036, 0.065, 0.11), (rx, ry - 0.06, 0.85), (0.48, 0.0, 0.06))
    add_box(bm_dark, (0.034, 0.085, 0.17), (rx, ry - 0.09, 1.01), (-0.36, 0.0, 0.06))
    add_box(bm_dark, (0.048, 0.072, 0.24), (rx, ry - 0.025, 1.19), (0.14, 0.0, 0.06))
    add_cylinder_between(
        bm_dark, (rx, ry - 0.045, 1.29), (rx, ry - 0.078, 1.50), 0.016, 0.014, segments=6
    )
    add_box(bm_dark, (0.036, 0.055, 0.12), (rx, ry + 0.065, 0.98), (0.14, 0.0, 0.06))
    # Secondary backup shotgun leaning slightly left in rack
    add_box(bm_dark, (0.044, 0.08, 0.24), (0.06, 0.14, 0.68), (0.12, 0.0, -0.05))
    add_box(bm_dark, (0.048, 0.075, 0.28), (0.06, 0.10, 0.92), (0.12, 0.0, -0.05))
    add_cylinder_between(
        bm_dark, (0.06, 0.07, 1.05), (0.06, 0.02, 1.46), 0.018, 0.017, segments=6
    )

    new_mesh_object(
        bpy,
        "LockerDarkSteelFrame",
        bm_dark,
        mat_dark,
        smooth_angle_deg=36.0,
        uv_mode="box",
        uv_scale=1.1,
    )

    # --- 3. Stowed Tactical Plate-Carrier Vest, Helmet & Gear Pouches in Center Bay 02 ---
    bm_gear = bmesh.new()
    # Plate-carrier tactical vest hanging on left-center of hanger rod (x = -0.22, z = 0.96..1.44)
    add_box(bm_gear, (0.34, 0.14, 0.42), (-0.22, 0.04, 1.18), (0.0, 0.0, 0.04), bevel=0.022)
    # Shoulder straps reaching up to coat hanger rod
    for sx in (-0.11, 0.11):
        add_box(bm_gear, (0.075, 0.09, 0.14), (-0.22 + sx, 0.04, 1.43))
    # 3 front magazine pouches sewn onto plate carrier chest
    for px in (-0.31, -0.22, -0.13):
        add_box(bm_gear, (0.072, 0.055, 0.14), (px, -0.045, 1.08))
    # Tactical combat helmet resting on upper shelf (x = 0.22, z = 1.59..1.80)
    add_cylinder_between(bm_gear, (0.20, 0.02, 1.585), (0.20, 0.02, 1.71), 0.145, 0.132, segments=10)
    add_cylinder_between(bm_gear, (0.20, 0.02, 1.71), (0.20, 0.02, 1.79), 0.132, 0.068, segments=10)
    # Canvas tactical duffel / field kit bag on upper shelf left
    add_box(bm_gear, (0.42, 0.26, 0.20), (-0.22, 0.05, 1.685), (0.0, 0.0, -0.06), bevel=0.028)
    # Spare tactical boots on bottom floor under lower shelf
    for b_idx, bx in enumerate((-0.26, -0.10)):
        add_box(bm_gear, (0.11, 0.26, 0.10), (bx, -0.02, 0.25), (0.0, 0.0, 0.12 - b_idx * 0.20))
        add_box(bm_gear, (0.10, 0.12, 0.18), (bx, 0.05, 0.34), (0.0, 0.0, 0.12 - b_idx * 0.20))

    new_mesh_object(
        bpy,
        "LockerStowedGear",
        bm_gear,
        mat_gear,
        smooth_angle_deg=44.0,
        uv_mode="box",
        uv_scale=1.6,
    )

    # --- 4. Stenciled Bay Number Plaques ("01" / "02" / "03") on Upper Header Fascia ---
    bm_stencil = bmesh.new()
    for idx, bx in enumerate(bay_centers):
        u0 = idx / 3.0 + 0.01
        u1 = (idx + 1) / 3.0 - 0.01
        add_uv_box_front(
            bm_stencil,
            (0.46, 0.022, 0.16),
            (bx, -0.465, 2.05),
            u_range=(u0, u1),
            v_range=(0.02, 0.98),
        )
    new_mesh_object(
        bpy,
        "LockerBayNameplates",
        bm_stencil,
        mat_stencil,
        smooth_angle_deg=35.0,
        uv_mode="none",
    )

    # --- 5. Brass Padlocks, Corner Bolts & Weapon Rack Pin Hardware ---
    bm_brass = bmesh.new()
    for bx, handle_side in ((-1.18, 1.0), (1.18, -1.0)):
        hx = bx + handle_side * 0.38
        # Solid brass padlock body hanging from door hasp + curved steel/brass shackle
        add_box(bm_brass, (0.058, 0.028, 0.068), (hx, -0.465, 0.875))
        shackle_pts = [
            (hx - 0.018, -0.462, 0.905),
            (hx - 0.018, -0.462, 0.935),
            (hx, -0.462, 0.948),
            (hx + 0.018, -0.462, 0.935),
            (hx + 0.018, -0.462, 0.905),
        ]
        add_tube_path(bm_brass, shackle_pts, 0.006, segments=5)
    # Bolted hex fasteners along top overhang rail & nameplates
    for bx in (-1.68, -0.70, 0.70, 1.68):
        add_cylinder_between(bm_brass, (bx, -0.49, 2.21), (bx, -0.505, 2.21), 0.018, 0.016, segments=6)
    new_mesh_object(bpy, "LockerBrassHardware", bm_brass, mat_brass, smooth_angle_deg=36.0)

    # --- 6. Tactical Cyan Status Indicator Badges on Each Bay Header ---
    bm_status = bmesh.new()
    for bx in bay_centers:
        add_box(bm_status, (0.12, 0.022, 0.032), (bx + 0.34, -0.468, 2.05))
    new_mesh_object(bpy, "LockerStatusBadges", bm_status, mat_status, smooth_angle_deg=35.0)


# ==============================================================================
# 2. JERSEY BARRIER (targetMaxExtent: 6.0, <= 2,200 tris, <= 4 mats, <= 180 KB)
# ==============================================================================


def _jersey_profile_yz(chip_scale: float = 0.0) -> list[tuple[float, float]]:
    """Authentic tapered New Jersey barrier cross-section (1.48m base depth x 1.30m height)."""
    c = float(chip_scale)
    return [
        (-0.74, 0.00),             # front bottom toe
        (-0.74, 0.14),             # front curb lip
        (-0.40 + c * 0.02, 0.44),  # front lower skirt knee
        (-0.22 + c * 0.018, 1.22), # front upper waist
        (-0.15 + c * 0.022, 1.30 - abs(c) * 0.018),  # front crest bevel
        (0.15 - c * 0.015, 1.30 - abs(c) * 0.012),   # rear crest bevel
        (0.22, 1.22),              # rear upper waist
        (0.40, 0.44),              # rear lower skirt knee
        (0.74, 0.14),              # rear curb lip
        (0.74, 0.00),              # rear bottom toe
    ]


def _jersey_upper_bridge_yz(chip_scale: float = 0.0) -> list[tuple[float, float]]:
    """Upper Jersey barrier cross-section spanning above an underside forklift scupper notch (z >= 0.19)."""
    c = float(chip_scale)
    return [
        (-0.68, 0.19),
        (-0.40 + c * 0.02, 0.44),
        (-0.22 + c * 0.018, 1.22),
        (-0.15 + c * 0.022, 1.30 - abs(c) * 0.018),
        (0.15 - c * 0.015, 1.30 - abs(c) * 0.012),
        (0.22, 1.22),
        (0.40, 0.44),
        (0.68, 0.19),
    ]


def _add_jersey_section(
    bm_concrete: bmesh.types.BMesh,
    x_start: float,
    x_end: float,
    seed_offset: float,
) -> None:
    """Build one weathered 2.98m concrete New Jersey section with 2 clean underside forklift slots."""
    span = x_end - x_start
    # Two forklift / drainage scupper pockets at 24%..38% and 62%..76% along section length
    s0a = x_start + span * 0.23
    s0b = x_start + span * 0.37
    s1a = x_start + span * 0.63
    s1b = x_start + span * 0.77

    # Solid concrete pier segments resting flush on z = 0
    pier_spans = [
        (x_start, s0a, 0.0, 0.35),
        (s0b, s1a, -0.25, 0.55),
        (s1b, x_end, -0.15, 0.0),
    ]
    for xa, xb, c0, c1 in pier_spans:
        xm = (xa + xb) * 0.5
        cm = 0.45 * math.sin(seed_offset + xm * 1.7)
        rings = []
        for x_pos, chip in ((xa, c0), (xm, cm), (xb, c1)):
            prof = _jersey_profile_yz(chip)
            rings.append([(x_pos, py, pz) for py, pz in prof])
        add_lofted_rings(bm_concrete, rings, cap_start=True, cap_end=True)

    # Upper concrete bridge segments spanning cleanly over the two forklift slots (z = 0.19 .. 1.30)
    for xa, xb in ((s0a, s0b), (s1a, s1b)):
        cm = 0.65 * math.cos(seed_offset + (xa + xb) * 1.3)
        rings = []
        for x_pos, chip in ((xa - 0.005, 0.0), ((xa + xb) * 0.5, cm), (xb + 0.005, 0.0)):
            prof = _jersey_upper_bridge_yz(chip)
            rings.append([(x_pos, py, pz) for py, pz in prof])
        add_lofted_rings(bm_concrete, rings, cap_start=True, cap_end=True)


def build_jersey_barrier(bpy: Any) -> None:
    """Interlocking twin-section tapered concrete New Jersey barrier facing -Y (6.00m x 1.30m x 1.48m)."""
    # 4 materials (exact <= 4 budget!)
    conc_alb, _, conc_bump = pbr.gen_concrete_grime_maps(size=256, seed=211, mud_base=0.68)
    mat_concrete = pbr.make_pbr_textured_material(
        "BarrierConcrete",
        conc_alb,
        bump_map=conc_bump,
        bump_strength=0.46,
        metallic=0.02,
        roughness=0.88,
        jpeg_quality=78,
    )
    scuff_base, _, _ = pbr.gen_concrete_grime_maps(size=256, seed=212, mud_base=0.88)
    scuff_alb = np.clip(scuff_base * np.array([0.64, 0.60, 0.54], dtype=np.float32), 0.0, 1.0)
    mat_scuff = pbr.make_pbr_textured_material(
        "BarrierMudScuff",
        scuff_alb,
        metallic=0.02,
        roughness=0.90,
        jpeg_quality=76,
    )
    rebar_alb, _, _ = pbr.gen_brushed_metal_maps(
        size=256, seed=213, base=(0.22, 0.14, 0.10), wear=0.42, rust=0.72
    )
    mat_rebar = pbr.make_pbr_textured_material(
        "BarrierRustedRebar",
        rebar_alb,
        metallic=0.68,
        roughness=0.62,
        jpeg_quality=76,
    )
    chevron_alb = gen_hazard_chevron_albedo(size=256, seed=214)
    mat_hazard = pbr.make_pbr_textured_material(
        "BarrierHazardTabs",
        chevron_alb,
        metallic=0.16,
        roughness=0.34,
        emission_color=None,
        emission_strength=0.0,
        jpeg_quality=78,
    )

    # --- 1. Interlocking Twin Tapered Concrete Barrier Sections (exact X in [-3.00, +3.00]) ---
    bm_concrete = bmesh.new()
    _add_jersey_section(bm_concrete, -3.00, -0.018, seed_offset=1.1)
    _add_jersey_section(bm_concrete, 0.018, 3.00, seed_offset=4.7)
    # Recessed center interlock concrete keyway tongue bridging the 3.6cm expansion joint
    add_box(bm_concrete, (0.06, 0.34, 0.88), (0.0, 0.0, 0.62), bevel=0.008)
    apply_world_vertical_uvs(bm_concrete, z_min=0.0, z_max=1.30, scale_u=0.48)
    new_mesh_object(
        bpy, "JerseyBarrierConcrete", bm_concrete, mat_concrete, smooth_angle_deg=34.0, uv_mode="none"
    )

    # --- 2. Mud-Packed Underside Scupper Frames, Lifting Pockets & Impact Spall Patches ---
    bm_scuff = bmesh.new()
    # Recessed dark lifting-loop pocket collars on top crest of both sections
    for lx in (-2.12, -0.88, 0.88, 2.12):
        add_box(bm_scuff, (0.24, 0.16, 0.03), (lx, 0.0, 1.292))
    # Mud-caked tire-rub curb scuff plates along lower skirt front/rear toes
    for sx in (-1.50, 1.50):
        for sy in (-1.0, 1.0):
            add_box(bm_scuff, (0.85, 0.04, 0.10), (sx, sy * 0.728, 0.06))
    # Chipped spall patches revealing aggregate concrete on two upper knees
    add_box(bm_scuff, (0.34, 0.06, 0.09), (-1.92, -0.21, 1.18), (0.16, 0.04, 0.0))
    add_box(bm_scuff, (0.28, 0.06, 0.08), (1.16, -0.39, 0.44), (0.48, -0.05, 0.0))
    new_mesh_object(
        bpy,
        "JerseyBarrierScuffTrim",
        bm_scuff,
        mat_scuff,
        smooth_angle_deg=36.0,
        uv_mode="box",
        uv_scale=1.2,
    )

    # --- 3. Rusted Steel Rebar Lifting Loops, Interlock Pin & Reflector Mounting Brackets ---
    bm_rebar = bmesh.new()
    # 4 heavy U-shaped rusted steel crane lifting loops along the top crest
    for lx in (-2.12, -0.88, 0.88, 2.12):
        loop_pts = [
            (lx - 0.065, 0.0, 1.28),
            (lx - 0.058, 0.0, 1.345),
            (lx, 0.0, 1.365),
            (lx + 0.058, 0.0, 1.345),
            (lx + 0.065, 0.0, 1.28),
        ]
        add_tube_path(bm_rebar, loop_pts, 0.014, segments=5)

    # Center interlock steel drop-pin collar & outer end J-hook alignment lugs
    add_cylinder_between(bm_rebar, (0.0, 0.0, 0.24), (0.0, 0.0, 1.22), 0.028, 0.028, segments=6)
    for ex in (-2.995, 2.995):
        for ez in (0.42, 0.92):
            add_box(bm_rebar, (0.04, 0.14, 0.06), (ex, 0.0, ez))

    # Exposed snapped rebar stubs jutting slightly from chipped concrete edge
    add_cylinder_between(bm_rebar, (-1.96, -0.19, 1.18), (-1.88, -0.25, 1.21), 0.010, 0.009, segments=5)
    add_cylinder_between(bm_rebar, (-1.86, -0.19, 1.16), (-1.82, -0.24, 1.17), 0.010, 0.009, segments=5)

    # Steel L-brackets holding the top hazard chevron tabs
    tab_xs = (-2.42, -1.50, -0.46, 0.46, 1.50, 2.42)
    for tx in tab_xs:
        add_box(bm_rebar, (0.28, 0.10, 0.022), (tx, 0.0, 1.305))
        for bx in (tx - 0.10, tx + 0.10):
            add_cylinder_between(bm_rebar, (bx, 0.0, 1.31), (bx, 0.0, 1.335), 0.012, 0.011, segments=5)

    new_mesh_object(
        bpy,
        "JerseyBarrierRebar",
        bm_rebar,
        mat_rebar,
        smooth_angle_deg=36.0,
        uv_mode="box",
        uv_scale=2.0,
    )

    # --- 4. Bolted Weathered Amber/White/Charcoal Reflective Hazard Chevron Tabs (NO neon!) ---
    bm_hazard = bmesh.new()
    for tx in tab_xs:
        # Compact vertical double-faced highway chevron tab seated in top steel bracket
        add_uv_box_front(
            bm_hazard,
            (0.26, 0.028, 0.125),
            (tx, 0.0, 1.375),
            u_range=(0.0, 1.0),
            v_range=(0.0, 1.0),
        )
    # Recessed angled reflector plates bolted flush onto the upper front/rear concrete slopes
    for tx in (-2.28, -0.72, 0.72, 2.28):
        add_uv_box_front(
            bm_hazard,
            (0.42, 0.022, 0.14),
            (tx, -0.252, 1.08),
            u_range=(0.0, 1.0),
            v_range=(0.0, 1.0),
            rot=(-0.22, 0.0, 0.0),
        )
        add_uv_box_front(
            bm_hazard,
            (0.42, 0.022, 0.14),
            (tx, 0.252, 1.08),
            u_range=(0.0, 1.0),
            v_range=(0.0, 1.0),
            rot=(0.22, 0.0, 0.0),
        )
    new_mesh_object(
        bpy, "JerseyBarrierHazardTabs", bm_hazard, mat_hazard, smooth_angle_deg=34.0, uv_mode="none"
    )


# ==============================================================================
# 3. EXTRACTION CHOPPER (targetMaxExtent: 12.8, <= 7,500 tris, <= 9 mats, <= 380 KB)
#    Exact articulated child nodes:
#      * `MainRotor` at (0.0, -0.35, 3.45)
#      * `TailRotor` at (0.26, 5.85, 2.35)
# ==============================================================================


def _octa_ring(
    y: float,
    w_top: float,
    w_mid: float,
    w_bot: float,
    w_belly: float,
    z_top: float,
    z_hi: float,
    z_lo: float,
    z_bot: float,
) -> list[tuple[float, float, float]]:
    """Return an 8-point symmetric angular military fuselage cross-section at longitudinal station y."""
    return [
        (-w_top, y, z_top),
        (w_top, y, z_top),
        (w_mid, y, z_hi),
        (w_bot, y, z_lo),
        (w_belly, y, z_bot),
        (-w_belly, y, z_bot),
        (-w_bot, y, z_lo),
        (-w_mid, y, z_hi),
    ]


def _add_airfoil_blade(
    bm: bmesh.types.BMesh,
    start_r: float,
    end_r: float,
    chord: float,
    thickness: float,
    angle_rad: float,
    pitch_rad: float = 0.08,
    z_offset: float = 0.0,
    axis: str = "Z",
) -> None:
    """Build a crisp tapered airfoil rotor blade sweeping radially along angle_rad."""
    tmp = bmesh.new()
    # 5-point airfoil cross-section in local (chord_u, thick_v)
    stations = [
        (start_r, 0.72, 1.15),
        (start_r + (end_r - start_r) * 0.14, 1.00, 1.00),
        (start_r + (end_r - start_r) * 0.84, 0.96, 0.84),
        (end_r, 0.64, 0.56),
    ]
    rings: list[list[tuple[float, float, float]]] = []
    cp = math.cos(pitch_rad)
    sp = math.sin(pitch_rad)
    for r, c_fac, t_fac in stations:
        hc = chord * 0.5 * c_fac
        ht = thickness * 0.5 * t_fac
        # Local cross-section around blade span axis
        sec = [
            (-hc, 0.0),          # leading edge
            (-hc * 0.35, ht),    # upper camber peak
            (hc * 0.42, ht * 0.72),
            (hc, 0.0),           # trailing edge
            (hc * 0.25, -ht * 0.65),
            (-hc * 0.40, -ht * 0.80),
        ]
        ring = []
        for u, v in sec:
            # Apply blade collective pitch
            up = u * cp - v * sp
            vp = u * sp + v * cp
            if axis == "Z":
                # Blade extends along local -Y when angle_rad == 0, rotating around Z
                ca, sa = math.cos(angle_rad), math.sin(angle_rad)
                lx = -sa * r + ca * up
                ly = -ca * r - sa * up
                lz = z_offset + vp
                ring.append((lx, ly, lz))
            else:
                # Tail rotor blade spins in Y-Z plane around local X
                ca, sa = math.cos(angle_rad), math.sin(angle_rad)
                lx = z_offset + vp
                ly = ca * r - sa * up
                lz = sa * r + ca * up
                ring.append((lx, ly, lz))
        rings.append(ring)
    add_lofted_rings(tmp, rings, cap_start=True, cap_end=True)
    merge_tmp(bm, tmp)


def build_extraction_chopper(bpy: Any) -> None:
    """Armored 80s military twin-turbine rescue helicopter facing -Y (12.8m extent)
    with articulated `MainRotor` at (0.0, -0.35, 3.45) and `TailRotor` at (0.26, 5.85, 2.35)."""
    # 8 materials (<= 9 budget! 4 compact JPEGs + 4 flat PBR)
    olive_alb, _, olive_bump = pbr.gen_painted_armor_maps(
        size=256, seed=221, base=(0.21, 0.25, 0.16), mud_bottom=0.14, scratches=0.18
    )
    mat_olive = pbr.make_pbr_textured_material(
        "ChopperOliveArmor",
        olive_alb,
        bump_map=olive_bump,
        bump_strength=0.32,
        metallic=0.26,
        roughness=0.58,
        jpeg_quality=76,
    )
    steel_alb, _, steel_bump = pbr.gen_brushed_metal_maps(
        size=256, seed=222, base=(0.12, 0.14, 0.16), wear=0.36, rust=0.10
    )
    mat_steel = pbr.make_pbr_textured_material(
        "ChopperDarkSteel",
        steel_alb,
        bump_map=steel_bump,
        bump_strength=0.26,
        metallic=0.72,
        roughness=0.44,
        jpeg_quality=76,
    )
    trim_alb = gen_chopper_trim_albedo(size=256, seed=223)
    mat_trim = pbr.make_pbr_textured_material(
        "ChopperRescueTrim",
        trim_alb,
        metallic=0.14,
        roughness=0.46,
        jpeg_quality=76,
    )
    glass_alb = gen_cockpit_glass_albedo(size=128, seed=224)
    mat_glass = pbr.make_pbr_textured_material(
        "ChopperCanopyGlass",
        glass_alb,
        metallic=0.48,
        roughness=0.15,
        jpeg_quality=78,
    )
    mat_cockpit_glow = make_material(
        bpy,
        "ChopperCockpitGlow",
        "#FFC04C",
        roughness=0.20,
        metallic=0.05,
        emission_hex="#FFA028",
        emission_strength=2.2,
    )
    mat_searchlight = make_material(
        bpy,
        "ChopperSearchlight",
        "#FFF8E2",
        roughness=0.08,
        metallic=0.05,
        emission_hex="#FFEAB4",
        emission_strength=4.2,
    )
    mat_nav_red = make_material(
        bpy,
        "ChopperNavRed",
        "#E4221C",
        roughness=0.18,
        metallic=0.05,
        emission_hex="#FF2A1C",
        emission_strength=3.2,
    )
    mat_nav_green = make_material(
        bpy,
        "ChopperNavGreen",
        "#20DC4E",
        roughness=0.18,
        metallic=0.05,
        emission_hex="#26FF5C",
        emission_strength=3.0,
    )

    # =========================================================================
    # 1. CHOPPER FUSELAGE ROOT (MultiMatBMesh grounded cleanly at z = 0.0)
    # =========================================================================
    bm_olive = bmesh.new()
    bm_steel = bmesh.new()
    bm_trim = bmesh.new()
    bm_glass = bmesh.new()
    bm_glow = bmesh.new()
    bm_light = bmesh.new()
    bm_red = bmesh.new()
    bm_green = bmesh.new()

    # --- 1A. Forward Armored Nose & Cockpit Fuselage (y = -4.55 .. -1.35) ---
    fwd_rings = [
        _octa_ring(-4.52, 0.22, 0.34, 0.30, 0.18, 1.24, 1.14, 0.94, 0.84),  # blunt armored radome tip
        _octa_ring(-3.95, 0.56, 0.72, 0.68, 0.50, 1.44, 1.26, 0.88, 0.74),  # nose hood
        _octa_ring(-3.25, 0.76, 0.96, 0.94, 0.74, 1.56, 1.38, 0.86, 0.70),  # windscreen base
        _octa_ring(-2.15, 0.84, 1.06, 1.06, 0.84, 2.34, 2.02, 0.90, 0.68),  # cockpit roof header
        _octa_ring(-1.35, 0.94, 1.10, 1.10, 0.88, 2.40, 2.08, 0.92, 0.68),  # forward cabin bulkhead
    ]
    add_lofted_rings(bm_olive, fwd_rings, cap_start=True, cap_end=True)

    # --- 1B. Open Side Rescue Cabin Frame (y = -1.35 .. +0.55) ---
    # Armored floor deck & lower fuselage keel spanning beneath the open side bays
    add_box(bm_olive, (2.14, 1.98, 0.24), (0.0, -0.40, 0.80), bevel=0.025)
    add_box(bm_olive, (1.76, 1.96, 0.10), (0.0, -0.40, 0.70), bevel=0.020)
    # Armored cabin ceiling roof deck spanning above the open side bays
    add_box(bm_olive, (2.06, 1.98, 0.30), (0.0, -0.40, 2.25), bevel=0.025)
    # Left & right structural cabin corner pillars framing the wide open rescue bays
    for sx in (-1.01, 1.01):
        add_box(bm_olive, (0.14, 0.18, 1.28), (sx, -1.28, 1.50), bevel=0.014)
        add_box(bm_olive, (0.14, 0.20, 1.28), (sx, 0.48, 1.50), bevel=0.014)
        # Low armored door sill coaming lip along open bay floor
        add_box(bm_olive, (0.09, 1.76, 0.12), (sx * 1.02, -0.40, 0.94), bevel=0.010)

    # Slid-back Open Armored Side Troop Doors parked cleanly along rear fuselage flanks!
    for sx in (-1.0, 1.0):
        add_box(bm_olive, (0.09, 1.18, 1.14), (sx * 1.13, 1.08, 1.52), bevel=0.016)
        # Recessed window pane inside each slid-back troop door
        add_box(bm_glass, (0.04, 0.56, 0.44), (sx * 1.17, 1.08, 1.66))
        # Upper & lower steel sliding door guide tracks
        add_box(bm_steel, (0.06, 2.30, 0.045), (sx * 1.09, 0.50, 2.10))
        add_box(bm_steel, (0.06, 2.30, 0.045), (sx * 1.09, 0.50, 0.92))

    # --- 1C. Rear Cabin Bulkhead & Tapered Military Tail Boom (y = +0.50 .. +5.45) ---
    aft_rings = [
        _octa_ring(0.50, 0.94, 1.10, 1.10, 0.88, 2.40, 2.08, 0.92, 0.68),   # rear cabin wall
        _octa_ring(1.55, 0.78, 0.98, 0.96, 0.72, 2.34, 2.00, 1.02, 0.78),   # rear electronics bay
        _octa_ring(2.45, 0.46, 0.62, 0.56, 0.38, 2.12, 1.88, 1.28, 1.10),   # tail boom root transition
        _octa_ring(3.90, 0.24, 0.34, 0.30, 0.20, 1.98, 1.82, 1.46, 1.34),   # mid tail boom
        _octa_ring(5.38, 0.16, 0.22, 0.20, 0.14, 1.94, 1.82, 1.56, 1.46),   # tail fin root
    ]
    add_lofted_rings(bm_olive, aft_rings, cap_start=True, cap_end=True)

    # Dorsal tail-rotor drive-shaft tunnel running along top of tail boom
    add_box(bm_olive, (0.24, 3.65, 0.16), (0.0, 3.45, 2.02), (-0.04, 0.0, 0.0), bevel=0.018)

    # --- 1D. Twin Turboshaft Engine Nacelles, Transmission Doghouse & Exhaust Shrouds ---
    # Central transmission doghouse fairing below MainRotor mast at y = -0.35
    add_box(bm_olive, (1.10, 2.35, 0.56), (0.0, -0.35, 2.66), bevel=0.045)
    add_box(bm_olive, (0.86, 0.82, 0.34), (0.0, -1.60, 2.52), (0.34, 0.0, 0.0), bevel=0.032)
    # Twin side turboshaft nacelles (left & right of central mast doghouse)
    for sx in (-1.0, 1.0):
        add_box(bm_olive, (0.48, 2.15, 0.50), (sx * 0.64, -0.15, 2.56), bevel=0.038)
        # Forward hooded turbine intake scoops
        add_cylinder_between(
            bm_steel, (sx * 0.64, -1.32, 2.58), (sx * 0.64, -1.10, 2.58), 0.19, 0.22, segments=10
        )
        # Rear canted IR-suppressor exhaust shrouds & inner jet nozzles
        add_cylinder_between(
            bm_steel, (sx * 0.64, 0.85, 2.58), (sx * 0.86, 1.38, 2.66), 0.20, 0.16, segments=10
        )
        add_box(bm_olive, (0.28, 0.42, 0.30), (sx * 0.72, 1.06, 2.62), (0.0, 0.0, -sx * 0.34), bevel=0.02)

    # Stubby armored rescue/equipment sponson pods flanking lower fuselage flanks
    for sx in (-1.0, 1.0):
        add_box(bm_olive, (0.36, 1.45, 0.34), (sx * 1.18, -1.78, 1.02), bevel=0.030)
        add_box(bm_olive, (0.28, 0.72, 0.24), (sx * 1.14, 1.08, 1.00), bevel=0.025)

    # --- 1E. Horizontal Stabilizers, Swept Vertical Tail Fin & Ventral Tail Skid ---
    # Horizontal stabilizer airfoil wings with vertical endplate winglets (y = +4.62)
    for sx in (-1.0, 1.0):
        add_box(bm_olive, (1.38, 0.64, 0.09), (sx * 0.78, 4.62, 1.66), (0.04, 0.0, sx * 0.10), bevel=0.014)
        add_box(bm_olive, (0.07, 0.58, 0.44), (sx * 1.46, 4.68, 1.70), bevel=0.010)
    # Swept-back armored vertical tail fin rising cleanly below main rotor plane (top z = 3.04 < 3.45!)
    fin_rings = [
        [
            (-0.14, 4.92, 1.56),
            (0.14, 4.92, 1.56),
            (0.12, 5.90, 1.58),
            (-0.12, 5.90, 1.58),
        ],
        [
            (-0.12, 5.26, 2.34),
            (0.12, 5.26, 2.34),
            (0.10, 6.08, 2.34),
            (-0.10, 6.08, 2.34),
        ],
        [
            (-0.08, 5.56, 3.04),
            (0.08, 5.56, 3.04),
            (0.07, 6.18, 3.04),
            (-0.07, 6.18, 3.04),
        ],
    ]
    add_lofted_rings(bm_olive, fin_rings, cap_start=True, cap_end=True)
    # Ventral tail skid protective fin & steel bumper loop under tail boom
    add_box(bm_olive, (0.12, 0.62, 0.44), (0.0, 5.45, 1.32), (0.28, 0.0, 0.0), bevel=0.012)
    add_tube_path(
        bm_steel,
        [(0.0, 5.18, 1.38), (0.0, 5.48, 0.94), (0.0, 5.76, 1.12), (0.0, 5.74, 1.46)],
        0.026,
        segments=6,
    )

    # Tail rotor gearbox housing fairing on starboard (+X) face of vertical fin pointing to (0.26, 5.85, 2.35)
    add_cylinder_between(bm_steel, (0.08, 5.85, 2.35), (0.24, 5.85, 2.35), 0.14, 0.10, segments=10)

    # --- 1F. Sturdy Tubular Steel Landing Skids (grounded FLUSH at z = 0.0!) ---
    skid_r = 0.064
    for sx in (-1.0, 1.0):
        sk_x = sx * 1.24
        # Main ground-contact skid rail (center z = skid_r => bottom vertex at exact z = 0.0!)
        skid_pts = [
            (sk_x, -2.92, 0.30),
            (sk_x, -2.72, 0.11),
            (sk_x, -2.45, skid_r),
            (sk_x, 1.72, skid_r),
            (sk_x, 1.92, 0.13),
        ]
        add_tube_path(bm_steel, skid_pts, skid_r, segments=8)
        # Heavy skid wear shoes along ground contact
        for shoe_y in (-1.80, -0.35, 1.05):
            add_box(bm_steel, (0.14, 0.34, 0.032), (sk_x, shoe_y, 0.016), bevel=0.005)
        # Forward & aft angled landing-gear cross-tube struts tying skids to belly hull
        for strut_y in (-1.58, 0.72):
            add_cylinder_between(
                bm_steel, (sk_x, strut_y, 0.09), (sx * 0.84, strut_y + 0.06, 0.74), 0.052, 0.058, segments=8
            )
            # Collar clamp at skid joint
            add_cylinder_between(
                bm_steel, (sk_x, strut_y - 0.10, skid_r), (sk_x, strut_y + 0.10, skid_r), 0.082, 0.082, segments=8
            )
        # Boarding foot-step stirrup bar mounted outside the open rescue cabin door
        add_cylinder_between(
            bm_steel, (sx * 1.18, -1.05, 0.44), (sx * 1.18, 0.25, 0.44), 0.026, 0.026, segments=7
        )
        add_cylinder_between(
            bm_steel, (sx * 1.18, -0.95, 0.44), (sx * 0.96, -0.95, 0.74), 0.022, 0.022, segments=6
        )
        add_cylinder_between(
            bm_steel, (sx * 1.18, 0.15, 0.44), (sx * 0.96, 0.15, 0.74), 0.022, 0.022, segments=6
        )
    # Transverse under-belly cross-beam linking left & right skid struts
    add_cylinder_between(bm_steel, (-0.96, -1.52, 0.64), (0.96, -1.52, 0.64), 0.048, 0.048, segments=8)
    add_cylinder_between(bm_steel, (-0.96, 0.78, 0.64), (0.96, 0.78, 0.64), 0.048, 0.048, segments=8)

    # --- 1G. Main Rotor Mast Shaft, Nose Searchlight Pod, Rescue Winch Hoist & Antennas ---
    # Heavy steel main rotor mast emerging cleanly to MainRotor pivot (0.0, -0.35, 3.45)
    add_cylinder_between(bm_steel, (0.0, -0.35, 2.86), (0.0, -0.35, 3.42), 0.16, 0.125, segments=12)
    # Swashplate lower stationary collar
    add_cylinder_between(bm_steel, (0.0, -0.35, 3.16), (0.0, -0.35, 3.24), 0.28, 0.28, segments=12)

    # Nose chin gimbal FLIR / searchlight turret pod under nose radome
    add_cylinder_between(bm_steel, (0.0, -3.96, 0.76), (0.0, -3.96, 0.56), 0.16, 0.16, segments=10)
    add_cylinder_between(bm_steel, (0.0, -3.92, 0.56), (0.0, -4.28, 0.52), 0.16, 0.145, segments=10)
    # Bright warm-white searchlight lens recessed at front of chin pod
    add_cylinder_between(bm_light, (0.0, -4.25, 0.52), (0.0, -4.31, 0.515), 0.125, 0.115, segments=12)

    # Upper & lower wire-strike cable-cutter blades on cockpit roof & chin
    add_box(bm_steel, (0.028, 0.22, 0.22), (0.0, -2.35, 2.38), (-0.42, 0.0, 0.0))
    add_box(bm_steel, (0.028, 0.22, 0.20), (0.0, -3.28, 0.64), (0.38, 0.0, 0.0))

    # Starboard (+X) Overhead Rescue Winch Hoist Boom & Cable Drum over open rescue door
    add_cylinder_between(bm_steel, (0.94, -0.45, 2.26), (1.34, -0.45, 2.26), 0.055, 0.045, segments=8)
    add_cylinder_between(bm_steel, (1.18, -0.60, 2.16), (1.18, -0.30, 2.16), 0.11, 0.11, segments=10)
    add_cylinder_between(bm_steel, (1.32, -0.45, 2.26), (1.32, -0.45, 1.98), 0.014, 0.014, segments=6)

    # Cabin Interior Details visible through the open side rescue bays:
    # Center transmission bulkhead pillar, crew bench seats, coiled rescue fast-rope & overhead strobe
    add_box(bm_steel, (0.88, 0.42, 1.18), (0.0, 0.30, 1.50), bevel=0.016)
    add_box(bm_steel, (1.52, 0.36, 0.10), (0.0, 0.14, 1.24), bevel=0.012)  # crew bench seat
    add_box(bm_steel, (1.40, 0.34, 0.10), (0.0, -0.96, 1.24), bevel=0.012)  # forward bench
    # Coiled high-vis amber-ochre fast-rope / rescue sling bundle sitting near starboard doorway
    rope_ring = []
    for s in range(12):
        ang = (2.0 * math.pi * s) / 12.0
        rope_ring.append((0.68 + math.cos(ang) * 0.20, -0.42 + math.sin(ang) * 0.20, 0.96))
    add_tube_path(bm_trim, rope_ring, 0.042, segments=6, closed=True)
    rope_ring2 = [(p[0], p[1], p[2] + 0.065) for p in rope_ring]
    add_tube_path(bm_trim, rope_ring2, 0.036, segments=6, closed=True)
    # Rescue hoist bumper ball & high-visibility tail boom rescue identification band
    add_cylinder_between(bm_trim, (1.32, -0.45, 1.98), (1.32, -0.45, 1.84), 0.055, 0.025, segments=8)
    # Tail boom rescue stripe band wrapped cleanly around y = 3.55 .. 4.10
    band_rings = [
        _octa_ring(3.55, 0.28, 0.39, 0.35, 0.24, 2.02, 1.85, 1.43, 1.30),
        _octa_ring(4.10, 0.24, 0.34, 0.30, 0.20, 1.99, 1.83, 1.47, 1.35),
    ]
    add_lofted_rings(bm_trim, band_rings, cap_start=False, cap_end=False)
    # Side cabin rescue chevron stripe along rear fuselage
    for sx in (-1.0, 1.0):
        add_box(bm_trim, (0.03, 0.62, 0.22), (sx * 1.185, 1.08, 1.22), bevel=0.004)

    # Dorsal communications whip antennas & tactical blade aerials on tail boom
    add_cylinder_between(bm_steel, (-0.12, 2.65, 2.10), (-0.16, 2.95, 2.68), 0.016, 0.008, segments=6)
    add_cylinder_between(bm_steel, (0.12, 3.20, 2.06), (0.16, 3.55, 2.58), 0.016, 0.008, segments=6)
    add_box(bm_steel, (0.03, 0.34, 0.22), (0.0, 1.85, 2.38), (-0.30, 0.0, 0.0))

    # --- 1H. Tinted Armored Cockpit Canopy Glass & Subtle Warm Instrument Glow ---
    # Twin raked armored front windscreen panes + dark center mullion post
    for sx in (-1.0, 1.0):
        add_uv_box_front(
            bm_glass,
            (0.74, 0.055, 0.96),
            (sx * 0.41, -2.74, 1.92),
            u_range=(0.05, 0.95),
            v_range=(0.05, 0.95),
            rot=(-0.66, 0.0, sx * 0.14),
        )
        # Side cockpit greenhouse window panes
        add_box(
            bm_glass,
            (0.05, 1.04, 0.64),
            (sx * 1.05, -2.18, 1.78),
            (0.0, sx * 0.12, sx * 0.09),
        )
        # Lower chin observation window panes
        add_uv_box_front(
            bm_glass,
            (0.46, 0.045, 0.30),
            (sx * 0.42, -3.55, 1.12),
            u_range=(0.10, 0.90),
            v_range=(0.10, 0.90),
            rot=(0.45, 0.0, sx * 0.24),
        )
    # Armored cockpit windscreen center post & side mullions seated cleanly flush with canopy
    add_box(bm_steel, (0.080, 0.07, 0.88), (0.0, -2.73, 1.90), (-0.66, 0.0, 0.0))
    for sx in (-1.0, 1.0):
        add_box(bm_steel, (0.065, 0.07, 0.82), (sx * 0.78, -2.68, 1.88), (-0.66, sx * 0.10, sx * 0.14))

    # Subtle warm cockpit instrument glareshield glow bar & open-cabin rescue ceiling strobe strips
    add_box(bm_glow, (1.12, 0.06, 0.07), (0.0, -2.96, 1.56), (-0.35, 0.0, 0.0))
    add_box(bm_glow, (0.76, 1.24, 0.035), (0.0, -0.40, 2.09))
    for sx in (-0.99, 0.99):
        add_box(bm_glow, (0.04, 0.24, 0.045), (sx, -0.40, 2.04))

    # --- 1I. Port Red & Starboard Green Navigation Lights + Dorsal Anti-Collision Beacon ---
    # Port (-X) red nav light on sponson & horizontal winglet + dorsal anti-collision strobe
    add_box(bm_red, (0.09, 0.12, 0.08), (-1.38, -1.78, 1.04), bevel=0.015)
    add_box(bm_red, (0.08, 0.10, 0.08), (-1.51, 4.68, 1.72), bevel=0.012)
    add_cylinder_between(bm_red, (0.0, 5.88, 3.04), (0.0, 5.88, 3.16), 0.068, 0.055, segments=8)
    # Starboard (+X) green nav light on sponson & horizontal winglet
    add_box(bm_green, (0.09, 0.12, 0.08), (1.38, -1.78, 1.04), bevel=0.015)
    add_box(bm_green, (0.08, 0.10, 0.08), (1.51, 4.68, 1.72), bevel=0.012)

    # Assemble single clean multi-material root fuselage object (ChopperFuselage)
    fuselage = MultiMatBMesh()
    fuselage.merge_bm(bm_olive, mat_olive, smooth=True, uv_mode="box", uv_scale=0.55)
    fuselage.merge_bm(bm_steel, mat_steel, smooth=True, uv_mode="box", uv_scale=0.65)
    fuselage.merge_bm(bm_trim, mat_trim, smooth=True, uv_mode="box", uv_scale=0.85)
    fuselage.merge_bm(bm_glass, mat_glass, smooth=True, uv_mode="preserve")
    fuselage.merge_bm(bm_glow, mat_cockpit_glow, smooth=True, uv_mode="preserve")
    fuselage.merge_bm(bm_light, mat_searchlight, smooth=True, uv_mode="preserve")
    fuselage.merge_bm(bm_red, mat_nav_red, smooth=True, uv_mode="preserve")
    fuselage.merge_bm(bm_green, mat_nav_green, smooth=True, uv_mode="preserve")
    fuselage_obj = fuselage.build_object(
        bpy, "ChopperFuselage", location=(0.0, 0.0, 0.0), parent=None, split_angle_deg=36.0
    )

    # =========================================================================
    # 2. ARTICULATED `MainRotor` (child of ChopperFuselage at (0.0, -0.35, 3.45))
    #    Local origin (0, 0, 0) = exact Z-axis spin center!
    # =========================================================================
    bm_mr_steel = bmesh.new()
    bm_mr_trim = bmesh.new()

    # Central rotor mast cap, heavy 4-way pitch hub & elastomeric damper sleeves
    add_cylinder_between(bm_mr_steel, (0.0, 0.0, -0.09), (0.0, 0.0, 0.14), 0.24, 0.20, segments=12)
    add_cylinder_between(bm_mr_steel, (0.0, 0.0, 0.14), (0.0, 0.0, 0.22), 0.18, 0.08, segments=10)
    # 4 blade root grips, pitch-control links & swept 5.35m composite airfoil rotor blades
    main_r = 5.35
    for b_idx in range(4):
        ang = b_idx * (math.pi * 0.5)
        ca, sa = math.cos(ang), math.sin(ang)
        # Blade root grip clevis + pitch control rod
        p0 = (-sa * 0.18, -ca * 0.18, 0.03)
        p1 = (-sa * 0.68, -ca * 0.68, 0.03)
        add_cylinder_between(bm_mr_steel, p0, p1, 0.072, 0.060, segments=8)
        # Pitch link vertical strut dropping from grip to swashplate
        add_cylinder_between(
            bm_mr_steel,
            (-sa * 0.28 + ca * 0.09, -ca * 0.28 - sa * 0.09, -0.20),
            (-sa * 0.28 + ca * 0.09, -ca * 0.28 - sa * 0.09, 0.03),
            0.018,
            0.018,
            segments=6,
        )
        # Main dark composite blade span (0.64m .. 4.82m)
        _add_airfoil_blade(
            bm_mr_steel,
            start_r=0.62,
            end_r=main_r - 0.52,
            chord=0.40,
            thickness=0.068,
            angle_rad=ang,
            pitch_rad=0.10,
            z_offset=0.03,
            axis="Z",
        )
        # High-visibility rescue amber/white warning tip section (4.82m .. 5.35m)
        _add_airfoil_blade(
            bm_mr_trim,
            start_r=main_r - 0.54,
            end_r=main_r,
            chord=0.38,
            thickness=0.056,
            angle_rad=ang,
            pitch_rad=0.10,
            z_offset=0.03,
            axis="Z",
        )

    main_rotor = MultiMatBMesh()
    main_rotor.merge_bm(bm_mr_steel, mat_steel, smooth=True, uv_mode="box", uv_scale=0.55)
    main_rotor.merge_bm(bm_mr_trim, mat_trim, smooth=True, uv_mode="box", uv_scale=1.6)
    main_rotor.build_object(
        bpy,
        "MainRotor",
        location=(0.0, -0.35, 3.45),
        parent=fuselage_obj,
        split_angle_deg=38.0,
    )

    # =========================================================================
    # 3. ARTICULATED `TailRotor` (child of ChopperFuselage at (0.26, 5.85, 2.35))
    #    Local origin (0, 0, 0) = exact X-axis spin center!
    # =========================================================================
    bm_tr_steel = bmesh.new()
    bm_tr_trim = bmesh.new()

    # Tail rotor hub spinner & drive shaft collar centered at local (0, 0, 0)
    add_cylinder_between(bm_tr_steel, (-0.06, 0.0, 0.0), (0.09, 0.0, 0.0), 0.095, 0.075, segments=10)
    add_cylinder_between(bm_tr_steel, (0.09, 0.0, 0.0), (0.14, 0.0, 0.0), 0.072, 0.025, segments=8)
    # 4 pitched anti-torque blades (radius 0.92m -> top z = 3.27m, clear below MainRotor z = 3.45m!)
    tail_r = 0.92
    for b_idx in range(4):
        ang = b_idx * (math.pi * 0.5)
        _add_airfoil_blade(
            bm_tr_steel,
            start_r=0.08,
            end_r=tail_r - 0.16,
            chord=0.16,
            thickness=0.032,
            angle_rad=ang,
            pitch_rad=0.16,
            z_offset=0.03,
            axis="X",
        )
        # Weathered high-vis rescue warning blade tips (non-emissive)
        _add_airfoil_blade(
            bm_tr_trim,
            start_r=tail_r - 0.17,
            end_r=tail_r,
            chord=0.15,
            thickness=0.028,
            angle_rad=ang,
            pitch_rad=0.16,
            z_offset=0.03,
            axis="X",
        )

    tail_rotor = MultiMatBMesh()
    tail_rotor.merge_bm(bm_tr_steel, mat_steel, smooth=True, uv_mode="box", uv_scale=1.2)
    tail_rotor.merge_bm(bm_tr_trim, mat_trim, smooth=True, uv_mode="box", uv_scale=2.2)
    tail_rotor.build_object(
        bpy,
        "TailRotor",
        location=(0.26, 5.85, 2.35),
        parent=fuselage_obj,
        split_angle_deg=38.0,
    )


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "class-locker")
    if variant == "class-locker":
        build_class_locker(bpy)
    elif variant == "jersey-barrier":
        build_jersey_barrier(bpy)
    elif variant == "extraction-chopper":
        build_extraction_chopper(bpy)
    else:
        raise ValueError(f"Unknown outpost_and_chopper variant: {variant!r}")
