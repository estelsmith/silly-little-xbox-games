"""Procedural Blender generator for Sludge Squad's Maverick 4x4 Armored Vehicle.

Faces -Y in Blender (+Z forward in glTF), Z-up, seated flush at z=0 (pivot: bottom-center).
High-fidelity smooth-shaded armored military Humvee modeled after Refs 01, 03, and 06:
  - Beveled olive-drab armored hull, louvered military hood, recessed split windshield with
    wipers & bolted frame, recessed slatted side windows, wing mirrors, and side door spike racks.
  - Heavy welded tubular steel exo-cage bullbar with diagonal brace struts, twin bolted armor
    bash plates, mesh headlight guards, front winch drum with wound cable & recovery shackles,
    jagged lower ram teeth, and irregular dried crimson gore/mud splatter streaks.
  - Continuous 3D helical concertina razor-wire perimeter coils on roof stanchions surrounding
    a clean circular roof cupola base at (0, +0.25, 2.28) for the runtime rotating HMG turret.
  - Sculpted rounded-sidewall mud-terrain tires with staggered chunky lugs, deep-dish lugged
    steel rims, visible chassis frame, solid axles, differentials, and coilover struts.
  - Slantback armored rear deck with flanking red military fuel jerrycans, recessed taillights,
    clean central tailgate shelf for the runtime ammo box, and flexible rear radio whip antenna.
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


def apply_maverick_body_uvs(
    bm: bmesh.types.BMesh,
    z_min: float = 0.72,
    z_max: float = 2.04,
    y_min: float = -2.20,
    y_max: float = 2.30,
) -> None:
    """World-Z-aware box UVs so mud hugs lower rockers/arches while hood & roof stay clean olive."""
    bm.normal_update()
    uv_layer = bm.loops.layers.uv.verify()
    inv_z = 1.0 / max(0.1, z_max - z_min)
    inv_y = 1.0 / max(0.1, y_max - y_min)
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        if az >= ax * 0.85 and az >= ay * 0.85:
            for loop in face.loops:
                co = loop.vert.co
                u = (co.x + 1.15) / 2.30
                v = 0.56 + 0.38 * ((co.y - y_min) * inv_y)
                loop[uv_layer].uv = (max(0.02, min(0.98, u)), max(0.54, min(0.96, v)))
        elif ax >= ay:
            for loop in face.loops:
                co = loop.vert.co
                u = (co.y - y_min) * inv_y
                v = (co.z - z_min) * inv_z
                loop[uv_layer].uv = (max(0.01, min(0.99, u)), max(0.01, min(0.99, v)))
        else:
            for loop in face.loops:
                co = loop.vert.co
                u = (co.x + 1.15) / 2.30
                v = (co.z - z_min) * inv_z
                loop[uv_layer].uv = (max(0.01, min(0.99, u)), max(0.01, min(0.99, v)))


def new_mesh_object(
    bpy: Any,
    name: str,
    bm: bmesh.types.BMesh,
    mat: Any,
    *,
    smooth: bool = True,
    split_angle_deg: float | None = 38.0,
    uv_mode: str = "none",
    uv_scale: float = 1.0,
    uv_axis: str = "Z",
    uv_scale_u: float = 1.0,
    uv_scale_v: float = 1.0,
    uv_z_min: float = 0.0,
    uv_z_max: float = 1.0,
) -> Any:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if uv_mode == "body_world":
        apply_maverick_body_uvs(bm)
    elif uv_mode == "box":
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
    if smooth and split_angle_deg is not None:
        bm.normal_update()
        thresh = math.radians(split_angle_deg)
        sharp_edges = [
            e
            for e in bm.edges
            if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > thresh
        ]
        if sharp_edges:
            bmesh.ops.split_edges(bm, edges=sharp_edges)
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


class MultiMatBMesh:
    """Accumulates sub-meshes with per-face materials into one multi-material Blender object."""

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
        split_angle_deg: float | None = 40.0,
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
    if bevel > 1e-5:
        max_b = min(size[0], size[1], size[2]) * 0.42
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=min(bevel, max_b),
            offset_type="OFFSET",
            segments=bevel_segments,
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


def add_prism(
    bm: bmesh.types.BMesh,
    pts_yz: list[tuple[float, float]],
    x_min: float,
    x_max: float,
    bevel: float = 0.0,
    bevel_segments: int = 1,
) -> None:
    """Extrude a 2D polygon in (Y, Z) along X from x_min to x_max with optional edge bevel."""
    tmp = bmesh.new()
    left = [tmp.verts.new((x_min, y, z)) for y, z in pts_yz]
    right = [tmp.verts.new((x_max, y, z)) for y, z in pts_yz]
    n = len(pts_yz)
    tmp.faces.new(list(reversed(left)))
    tmp.faces.new(right)
    for i in range(n):
        j = (i + 1) % n
        tmp.faces.new((left[i], left[j], right[j], right[i]))
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    if bevel > 1e-5:
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=bevel,
            offset_type="OFFSET",
            segments=bevel_segments,
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )
    merge_tmp(bm, tmp)


def add_tube_path(
    bm: bmesh.types.BMesh,
    points: list[tuple[float, float, float]],
    radius: float | list[float],
    segments: int = 8,
    closed: bool = False,
    cap_ends: bool = True,
) -> None:
    """Sweep a smooth circular tube along a 3D polyline using parallel-transport frames."""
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
        if t.length < 1e-6:
            t = Vector((0.0, 0.0, 1.0))
        else:
            t.normalize()
        tangents.append(t)

    up_ref = Vector((0.0, 0.0, 1.0)) if abs(tangents[0].z) < 0.92 else Vector((1.0, 0.0, 0.0))
    normal = tangents[0].cross(up_ref).normalized()
    binormal = tangents[0].cross(normal).normalized()

    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for i in range(n):
        if i > 0:
            rot_q = tangents[i - 1].rotation_difference(tangents[i])
            normal = (rot_q @ normal).normalized()
            binormal = tangents[i].cross(normal).normalized()
        r = radii[i]
        ring: list[bmesh.types.BMVert] = []
        for s in range(segments):
            ang = (2.0 * math.pi * s) / segments
            offset = (normal * math.cos(ang) + binormal * math.sin(ang)) * r
            ring.append(tmp.verts.new(vecs[i] + offset))
        rings.append(ring)

    ring_pairs = n if closed else n - 1
    for i in range(ring_pairs):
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
        except ValueError:
            pass
        try:
            tmp.faces.new(rings[-1])
        except ValueError:
            pass

    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    merge_tmp(bm, tmp)


def add_lathe_x(
    bm: bmesh.types.BMesh,
    profile_xr: list[tuple[float, float]],
    center: tuple[float, float, float],
    segments: int = 18,
) -> None:
    """Revolve a 2D (local_x, radius) profile around the X axis centered at `center`."""
    cx, cy, cz = center
    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for lx, rad in profile_xr:
        ring: list[bmesh.types.BMVert] = []
        for s in range(segments):
            ang = (2.0 * math.pi * s) / segments
            y = cy + math.cos(ang) * rad
            z = cz + math.sin(ang) * rad
            ring.append(tmp.verts.new((cx + lx, y, z)))
        rings.append(ring)
    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for s in range(segments):
            sn = (s + 1) % segments
            try:
                tmp.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            except ValueError:
                pass
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    merge_tmp(bm, tmp)


def build_mud_tire_object(
    bpy: Any,
    name: str,
    side_sign: float,
    radius: float,
    width: float,
    mat_tire: Any,
    mat_rim_dark: Any,
    mat_rim_steel: Any,
    *,
    location: tuple[float, float, float] = (0.0, 0.0, 0.0),
    parent: Any = None,
) -> Any:
    """Build a hub-centered sculpted off-road mud tire as an articulated multi-material object."""
    half_w = width * 0.5
    sign = 1.0 if side_sign >= 0.0 else -1.0
    carcass_r = radius - 0.032
    rim_r = radius * 0.52

    bm_tire = bmesh.new()
    bm_rim_dark = bmesh.new()
    bm_rim_steel = bmesh.new()

    # Smooth revolved rounded-sidewall tire carcass (7-station lean profile)
    profile = [
        (-half_w * 0.72, rim_r),
        (-half_w * 0.98, rim_r + (carcass_r - rim_r) * 0.42),
        (-half_w * 0.96, carcass_r * 0.95),
        (-half_w * 0.46, carcass_r),
        (half_w * 0.46, carcass_r),
        (half_w * 0.96, carcass_r * 0.95),
        (half_w * 0.98, rim_r + (carcass_r - rim_r) * 0.42),
        (half_w * 0.72, rim_r),
    ]
    add_lathe_x(bm_tire, profile, (0.0, 0.0, 0.0), segments=14)

    # Staggered chunky deep-lugged off-road mud tread blocks (10 per side, alternating chevron!)
    lug_count = 10
    for i in range(lug_count):
        ang = (2.0 * math.pi * i) / lug_count
        for x_off, ang_shift, yaw_tilt in [
            (-width * 0.23, 0.0, 0.24),
            (width * 0.23, math.pi / lug_count, -0.24),
        ]:
            a = ang + ang_shift
            lug_r = radius - 0.019
            ly = math.cos(a) * lug_r
            lz = math.sin(a) * lug_r
            add_box(
                bm_tire,
                (width * 0.44, 0.092, 0.040),
                (x_off, ly, lz),
                (a + math.pi * 0.5, 0.0, yaw_tilt),
            )

    # Deep-dish heavy military wheel rim & beadlock ring
    outer_face = sign * (half_w * 0.78)
    inner_face = -sign * (half_w * 0.72)
    dish_x = sign * (half_w * 0.28)
    rim_profile = [
        (inner_face, rim_r * 1.03),
        (inner_face, rim_r * 0.34),
        (dish_x, rim_r * 0.34),
        (dish_x, rim_r * 0.86),
        (outer_face, rim_r * 0.99),
        (outer_face + sign * 0.022, rim_r * 1.05),
    ]
    if sign < 0:
        rim_profile = list(reversed(rim_profile))
    add_lathe_x(bm_rim_dark, rim_profile, (0.0, 0.0, 0.0), segments=12)

    # Central locking hub & 6 radial steel lug bolts
    add_cylinder_between(
        bm_rim_steel,
        (sign * (half_w * 0.24), 0.0, 0.0),
        (sign * (half_w * 0.76), 0.0, 0.0),
        rim_r * 0.34,
        rim_r * 0.26,
        segments=10,
    )
    for b in range(6):
        ang = (2.0 * math.pi * b) / 6.0
        bx = sign * (half_w * 0.42)
        by = math.cos(ang) * (rim_r * 0.58)
        bz = math.sin(ang) * (rim_r * 0.58)
        add_cylinder_between(
            bm_rim_steel,
            (bx - sign * 0.02, by, bz),
            (bx + sign * 0.08, by, bz),
            0.025,
            0.020,
            segments=5,
        )

    pbr.apply_cylindrical_uvs(
        bm_tire,
        axis="X",
        scale_u=3.0,
        scale_v=1.0,
        z_min=-half_w,
        z_max=half_w,
    )
    pbr.apply_box_uvs(bm_rim_dark, scale=1.4)
    pbr.apply_box_uvs(bm_rim_steel, scale=1.8)

    wheel_builder = MultiMatBMesh()
    wheel_builder.merge_bm(bm_tire, mat_tire, smooth=True)
    wheel_builder.merge_bm(bm_rim_dark, mat_rim_dark, smooth=True)
    wheel_builder.merge_bm(bm_rim_steel, mat_rim_steel, smooth=True)
    return wheel_builder.build_object(
        bpy, name, location=location, parent=parent, split_angle_deg=40.0
    )


def add_curved_arch(
    bm: bmesh.types.BMesh,
    x_inner: float,
    x_outer: float,
    y_center: float,
    z_center: float,
    r_inner: float,
    r_outer: float,
    start_deg: float = 16.0,
    end_deg: float = 164.0,
    steps: int = 8,
) -> None:
    """Build a smooth flared armored wheel arch fender over a wheel."""
    tmp = bmesh.new()
    rings: list[tuple[bmesh.types.BMVert, bmesh.types.BMVert, bmesh.types.BMVert, bmesh.types.BMVert]] = []
    for i in range(steps + 1):
        t = i / steps
        ang = math.radians(start_deg + (end_deg - start_deg) * t)
        cy = math.cos(ang)
        sz = math.sin(ang)
        v0 = tmp.verts.new((x_inner, y_center + cy * r_inner, z_center + sz * r_inner))
        v1 = tmp.verts.new((x_outer, y_center + cy * (r_inner + 0.03), z_center + sz * (r_inner + 0.03)))
        v2 = tmp.verts.new((x_outer * 0.985, y_center + cy * r_outer, z_center + sz * r_outer))
        v3 = tmp.verts.new((x_inner, y_center + cy * (r_outer + 0.02), z_center + sz * (r_outer + 0.02)))
        rings.append((v0, v1, v2, v3))

    for i in range(steps):
        a = rings[i]
        b = rings[i + 1]
        for k in range(4):
            kn = (k + 1) % 4
            try:
                tmp.faces.new((a[k], a[kn], b[kn], b[k]))
            except ValueError:
                pass
    try:
        tmp.faces.new(list(reversed(rings[0])))
        tmp.faces.new(rings[-1])
    except ValueError:
        pass
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    merge_tmp(bm, tmp)


def add_helical_coil_segment(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    coil_radius: float,
    wire_radius: float,
    turns: float,
    samples_per_turn: int = 7,
    tube_segments: int = 4,
    phase_offset: float = 0.0,
    with_barbs: bool = True,
) -> None:
    """Create a smooth 3D helical concertina razor-wire spring between p0 and p1."""
    v0 = Vector(p0)
    v1 = Vector(p1)
    axis = v1 - v0
    length = axis.length
    if length < 1e-5:
        return
    u = axis.normalized()
    up = Vector((0.0, 0.0, 1.0)) if abs(u.z) < 0.9 else Vector((1.0, 0.0, 0.0))
    n1 = u.cross(up).normalized()
    n2 = u.cross(n1).normalized()

    total_steps = max(8, int(round(turns * samples_per_turn)))
    pts: list[tuple[float, float, float]] = []
    for i in range(total_steps + 1):
        t = i / total_steps
        ang = phase_offset + t * turns * 2.0 * math.pi
        base = v0.lerp(v1, t)
        pos = base + (n1 * math.cos(ang) + n2 * math.sin(ang)) * coil_radius
        pts.append((pos.x, pos.y, pos.z))

    add_tube_path(bm, pts, wire_radius, segments=tube_segments, closed=False, cap_ends=True)

    if with_barbs:
        barb_count = max(3, int(turns * 0.95))
        for i in range(barb_count):
            t = (i + 0.5) / barb_count
            ang = phase_offset + t * turns * 2.0 * math.pi
            radial = (n1 * math.cos(ang) + n2 * math.sin(ang)).normalized()
            base = v0.lerp(v1, t) + radial * coil_radius
            tip = base + (radial * 0.72 + Vector((0.0, 0.0, 0.68))).normalized() * 0.058
            add_cylinder_between(
                bm, tuple(base), tuple(tip), wire_radius * 1.15, 0.0025, segments=3, cap_ends=False
            )


def build_maverick_truck(bpy: Any) -> None:
    # 11 PBR materials (strictly <= 12 budget) with full Albedo + ORM + Normal maps (tuned <= 560 KB)
    olive_alb, _, _ = pbr.gen_painted_armor_maps(
        size=1024, seed=51, base=(0.24, 0.29, 0.17), mud_bottom=0.52, scratches=0.34
    )
    _, olive_r, olive_bump = pbr.gen_painted_armor_maps(
        size=256, seed=51, base=(0.24, 0.29, 0.17), mud_bottom=0.52, scratches=0.34
    )
    # Smooth out the artificial center seam line on upper hood/roof band (v > 0.52)
    yv_hi, xv_hi = np.mgrid[0:1024, 0:1024].astype(np.float32) / 1024.0
    center_band = ((np.abs(xv_hi - 0.50) < 0.035) & (yv_hi > 0.50)).astype(np.float32)
    if np.any(center_band > 0):
        clean_olive = np.array([0.24, 0.29, 0.17], dtype=np.float32)[None, None, :]
        olive_alb = olive_alb * (1.0 - center_band[..., None] * 0.72) + clean_olive * (center_band[..., None] * 0.72)
    yv_o, _ = np.mgrid[0:256, 0:256].astype(np.float32) / 256.0
    mud_lo_o = np.clip((0.36 - yv_o) * 3.0, 0.0, 1.0)
    olive_r_tuned = np.clip(olive_r * 0.90 + mud_lo_o * 0.18, 0.20, 0.92).astype(np.float32)
    olive_m_map = np.clip(0.24 - mud_lo_o * 0.20, 0.02, 0.34).astype(np.float32)
    mat_olive = pbr.make_pbr_textured_material(
        "MaverickOliveArmor",
        olive_alb,
        roughness_map=olive_r_tuned,
        metallic=olive_m_map,
        bump_map=olive_bump,
        bump_strength=0.44,
        jpeg_quality=58,
    )
    trim_alb, _, _ = pbr.gen_painted_armor_maps(
        size=256, seed=56, base=(0.15, 0.19, 0.11), mud_bottom=0.62, scratches=0.34
    )
    _, trim_r, trim_bump = pbr.gen_painted_armor_maps(
        size=128, seed=56, base=(0.15, 0.19, 0.11), mud_bottom=0.62, scratches=0.34
    )
    mat_olive_dark = pbr.make_pbr_textured_material(
        "MaverickOliveTrim",
        trim_alb,
        roughness_map=trim_r,
        bump_map=trim_bump,
        bump_strength=0.38,
        metallic=0.18,
        jpeg_quality=64,
    )
    steel_alb, _, _ = pbr.gen_brushed_metal_maps(
        size=256, seed=52, base=(0.14, 0.15, 0.17), wear=0.48, rust=0.34
    )
    _, steel_r, steel_bump = pbr.gen_brushed_metal_maps(
        size=128, seed=52, base=(0.14, 0.15, 0.17), wear=0.48, rust=0.34
    )
    mat_steel = pbr.make_pbr_textured_material(
        "MaverickCharcoalSteel",
        steel_alb,
        roughness_map=steel_r,
        bump_map=steel_bump,
        bump_strength=0.42,
        metallic=0.74,
        jpeg_quality=64,
    )
    gunmetal_alb, _, _ = pbr.gen_brushed_metal_maps(
        size=256, seed=55, base=(0.28, 0.32, 0.36), wear=0.46, rust=0.22
    )
    _, gunmetal_r, gunmetal_bump = pbr.gen_brushed_metal_maps(
        size=128, seed=55, base=(0.28, 0.32, 0.36), wear=0.46, rust=0.22
    )
    mat_gunmetal = pbr.make_pbr_textured_material(
        "MaverickWeatheredSteel",
        gunmetal_alb,
        roughness_map=gunmetal_r,
        bump_map=gunmetal_bump,
        bump_strength=0.44,
        metallic=0.78,
        jpeg_quality=64,
    )
    tire_alb, _, _ = pbr.gen_tire_tread_maps(size=256, seed=53, mud=0.60)
    _, tire_r, tire_bump = pbr.gen_tire_tread_maps(size=128, seed=53, mud=0.60)
    mat_tire = pbr.make_pbr_textured_material(
        "MaverickMudTire",
        tire_alb,
        roughness_map=tire_r,
        bump_map=tire_bump,
        bump_strength=0.46,
        metallic=0.04,
        jpeg_quality=64,
    )
    mat_mud = make_material(bpy, "MaverickMudGrime", "#3A2C20", roughness=0.92, metallic=0.02)
    mat_gore = make_material(bpy, "MaverickGoreSplatter", "#4A090C", roughness=0.20, metallic=0.05)
    # Smoked armored ballistic glass with subtle dust grime & wiper sheen
    gy, gx = np.mgrid[0:128, 0:128].astype(np.float32) / 128.0
    n_gl = pbr.gen_fbm(128, 58, octaves=3, base_freq=6)
    gl_edge = np.clip(1.0 - np.minimum(np.minimum(gx, 1.0 - gx), np.minimum(gy, 1.0 - gy)) * 5.0, 0.0, 1.0)
    gl_dust = np.clip(gl_edge * (0.4 + 0.6 * n_gl), 0.0, 1.0)
    gl_alb = np.clip(
        np.array([0.07, 0.13, 0.18], dtype=np.float32)[None, None, :] * (1.0 - gl_dust[..., None] * 0.5)
        + np.array([0.22, 0.19, 0.15], dtype=np.float32)[None, None, :] * (gl_dust[..., None] * 0.5),
        0.0,
        1.0,
    )
    mat_glass = pbr.make_pbr_textured_material(
        "MaverickArmoredGlass",
        gl_alb,
        roughness_map=np.clip(0.08 + gl_dust * 0.42, 0.06, 0.56).astype(np.float32),
        metallic=np.clip(0.42 - gl_dust * 0.30, 0.06, 0.44).astype(np.float32),
        jpeg_quality=68,
    )
    mat_wire = make_material(bpy, "MaverickBarbedWire", "#8896A4", roughness=0.24, metallic=0.88)
    red_alb, _, _ = pbr.gen_painted_armor_maps(
        size=128, seed=54, base=(0.62, 0.11, 0.09), mud_bottom=0.35, scratches=0.45
    )
    _, red_r, red_bump = pbr.gen_painted_armor_maps(
        size=128, seed=54, base=(0.62, 0.11, 0.09), mud_bottom=0.35, scratches=0.45
    )
    mat_red = pbr.make_pbr_textured_material(
        "MaverickRedFuelAndTail",
        red_alb,
        roughness_map=red_r,
        bump_map=red_bump,
        bump_strength=0.34,
        metallic=0.16,
        emission_color=(0.45, 0.05, 0.05),
        emission_strength=0.28,
        jpeg_quality=68,
    )
    mat_light = make_material(
        bpy,
        "MaverickHeadlightGlow",
        "#F8FBFF",
        roughness=0.12,
        metallic=0.0,
        emission_hex="#E6F4FF",
        emission_strength=3.8,
    )

    wheel_r = 0.54
    wheel_w = 0.44
    wheel_x = 1.09
    front_y = -1.56
    rear_y = 1.48

    # =========================================================================
    # 1. PRIMARY OLIVE ARMOR BODY (Beveled Humvee hull, hood, cab, slantback)
    # =========================================================================
    bm_olive = bmesh.new()
    # Lower armored tub & rocker body
    add_box(bm_olive, (1.88, 4.18, 0.44), (0.0, 0.08, 0.78), bevel=0.032)
    # Wide military front hood & front fender wings (-Y front)
    add_prism(
        bm_olive,
        [
            (-2.12, 0.78),
            (-2.12, 1.16),
            (-2.00, 1.24),
            (-0.76, 1.34),
            (-0.76, 0.78),
        ],
        -1.08,
        1.08,
        bevel=0.036,
        bevel_segments=1,
    )
    # Raised hood center power-dome cowl
    add_prism(
        bm_olive,
        [
            (-1.98, 1.23),
            (-1.90, 1.32),
            (-0.84, 1.40),
            (-0.78, 1.33),
        ],
        -0.66,
        0.66,
        bevel=0.024,
        bevel_segments=1,
    )
    # Main armored cab shell & slantback rear deck
    add_prism(
        bm_olive,
        [
            (-0.80, 0.76),
            (-0.78, 1.34),
            (-0.52, 2.00),
            (1.18, 2.00),
            (2.14, 1.36),
            (2.24, 1.28),
            (2.24, 0.76),
        ],
        -0.98,
        0.98,
        bevel=0.040,
        bevel_segments=1,
    )
    # Armored door relief panels, A/B/C pillars, and upper roof brow visor
    for sx in (-1.0, 1.0):
        add_box(bm_olive, (0.09, 0.80, 0.62), (sx * 0.99, -0.24, 1.06), bevel=0.020)
        add_box(bm_olive, (0.09, 0.82, 0.62), (sx * 0.99, 0.64, 1.06), bevel=0.020)
        add_box(bm_olive, (0.11, 0.14, 0.64), (sx * 0.97, 0.19, 1.65), bevel=0.014)
        add_box(bm_olive, (0.11, 0.16, 0.62), (sx * 0.97, 1.06, 1.65), bevel=0.014)
        add_box(bm_olive, (0.10, 1.72, 0.10), (sx * 0.96, 0.34, 1.94), bevel=0.014)
        add_box(bm_olive, (0.16, 0.56, 0.42), (sx * 1.02, 1.96, 1.08), bevel=0.020)
    # Windshield surround frame & beveled armored brow visor tucked flush into cowl & roof header
    add_box(bm_olive, (1.88, 0.12, 0.11), (0.0, -0.54, 1.94), (0.37, 0.0, 0.0), bevel=0.015)
    add_box(bm_olive, (0.11, 0.08, 0.56), (0.0, -0.65, 1.63), (0.37, 0.0, 0.0), bevel=0.012)
    for sx in (-1.0, 1.0):
        add_box(bm_olive, (0.10, 0.08, 0.54), (sx * 0.88, -0.64, 1.62), (0.37, 0.0, 0.0), bevel=0.012)
    # Rear armor bumper wings flanking the rear tailgate
    add_box(bm_olive, (2.18, 0.24, 0.30), (0.0, 2.20, 0.92), bevel=0.022)
    new_mesh_object(
        bpy,
        "MaverickOliveBody",
        bm_olive,
        mat_olive,
        smooth=True,
        split_angle_deg=38.0,
        uv_mode="body_world",
    )

    # =========================================================================
    # 2. DARK OLIVE TRIM (Flared wheel arches, roof cupola collar, side boxes)
    # =========================================================================
    bm_trim = bmesh.new()
    for sx in (-1.0, 1.0):
        x_in = sx * 0.98
        x_out = sx * 1.325
        for wy in (front_y, rear_y):
            add_curved_arch(
                bm_trim,
                x_inner=x_in,
                x_outer=x_out,
                y_center=wy,
                z_center=wheel_r + 0.02,
                r_inner=wheel_r + 0.08,
                r_outer=wheel_r + 0.20,
                start_deg=14.0,
                end_deg=166.0,
                steps=8,
            )
        add_box(bm_trim, (0.28, 0.44, 0.12), (sx * 0.90, -1.24, 1.32), bevel=0.014)
    # Circular armored roof turret cupola base at (0, +0.25) — exact alignment with entities3d.ts!
    add_cylinder_between(
        bm_trim, (0.0, 0.25, 1.96), (0.0, 0.25, 2.18), 0.60, 0.54, segments=20
    )
    add_box(bm_trim, (1.48, 0.96, 0.08), (0.0, 1.66, 1.66), (-0.58, 0.0, 0.0), bevel=0.014)
    new_mesh_object(
        bpy,
        "MaverickOliveTrim",
        bm_trim,
        mat_olive_dark,
        smooth=True,
        split_angle_deg=38.0,
        uv_mode="box",
        uv_scale=0.55,
    )

    # =========================================================================
    # 3. CHARCOAL STEEL (Exo-Cage Bullbar, Door Spike Racks, Axles, Cupola Ring)
    # =========================================================================
    bm_steel = bmesh.new()
    # Ladder chassis frame rails, axles, differentials & coilover suspension struts
    for sx in (-0.54, 0.54):
        add_box(bm_steel, (0.14, 4.10, 0.18), (sx, 0.05, 0.48))
    for wy in (front_y, rear_y):
        add_cylinder_between(
            bm_steel, (-1.06, wy, wheel_r), (1.06, wy, wheel_r), 0.068, 0.068, segments=8
        )
        add_cylinder_between(
            bm_steel, (-0.16, wy, wheel_r), (0.16, wy, wheel_r), 0.145, 0.145, segments=10
        )
        for sx in (-1.0, 1.0):
            add_cylinder_between(
                bm_steel,
                (sx * 0.80, wy, wheel_r + 0.06),
                (sx * 0.62, wy, 0.94),
                0.046,
                0.046,
                segments=6,
            )
    # Side steel running boards / rock sliders
    for sx in (-1.0, 1.0):
        add_box(bm_steel, (0.20, 1.72, 0.08), (sx * 1.11, -0.02, 0.56))
        add_cylinder_between(
            bm_steel, (sx * 1.20, -0.84, 0.56), (sx * 1.20, 0.80, 0.56), 0.032, 0.032, segments=6
        )

    # Recessed slatted military hood intake louver grill
    add_box(bm_steel, (1.04, 0.74, 0.07), (0.0, -1.42, 1.36), (0.09, 0.0, 0.0))
    for i in range(6):
        add_box(
            bm_steel,
            (0.92, 0.055, 0.048),
            (0.0, -1.70 + i * 0.115, 1.38 + i * 0.011),
            (0.28, 0.0, 0.0),
        )
    # Front radiator recessed grille housing & vertical armor slats
    add_box(bm_steel, (1.18, 0.10, 0.36), (0.0, -2.14, 0.98))
    for gx in (-0.42, -0.25, -0.08, 0.08, 0.25, 0.42):
        add_box(bm_steel, (0.04, 0.08, 0.34), (gx, -2.18, 0.98))

    # --- SIGNATURE TUBULAR EXO-CAGE RAM BULLBAR (Refs 03 & 06!) ---
    add_box(bm_steel, (2.38, 0.28, 0.26), (0.0, -2.28, 0.72), bevel=0.018)
    upper_cage_pts = [
        (-1.16, -1.78, 1.32),
        (-1.18, -2.22, 1.28),
        (-0.98, -2.44, 1.24),
        (-0.50, -2.48, 1.28),
        (0.50, -2.48, 1.28),
        (0.98, -2.44, 1.24),
        (1.18, -2.22, 1.28),
        (1.16, -1.78, 1.32),
    ]
    add_tube_path(bm_steel, upper_cage_pts, 0.044, segments=8, closed=False, cap_ends=True)

    lower_cage_pts = [
        (-1.20, -1.96, 0.80),
        (-1.22, -2.28, 0.78),
        (-1.02, -2.48, 0.76),
        (-0.52, -2.52, 0.74),
        (0.52, -2.52, 0.74),
        (1.02, -2.48, 0.76),
        (1.22, -2.28, 0.78),
        (1.20, -1.96, 0.80),
    ]
    add_tube_path(bm_steel, lower_cage_pts, 0.046, segments=8, closed=False, cap_ends=True)

    for sx in (-1.0, 1.0):
        hood_bar = [
            (sx * 0.50, -2.48, 1.28),
            (sx * 0.58, -2.24, 1.44),
            (sx * 0.64, -1.86, 1.42),
            (sx * 0.64, -1.68, 1.34),
        ]
        add_tube_path(bm_steel, hood_bar, 0.036, segments=6, closed=False, cap_ends=True)
        add_cylinder_between(
            bm_steel, (sx * 0.50, -2.50, 0.74), (sx * 0.50, -2.48, 1.28), 0.040, 0.038, segments=6
        )
        add_cylinder_between(
            bm_steel, (sx * 1.00, -2.44, 0.76), (sx * 0.98, -2.42, 1.24), 0.038, 0.036, segments=6
        )
        add_cylinder_between(
            bm_steel, (sx * 1.18, -2.22, 0.78), (sx * 1.18, -2.22, 1.28), 0.034, 0.034, segments=6
        )
        # Diagonal reinforcement struts across outer headlight mesh bays
        add_cylinder_between(
            bm_steel, (sx * 0.52, -2.48, 0.78), (sx * 0.98, -2.42, 1.22), 0.022, 0.022, segments=5
        )
        add_cylinder_between(
            bm_steel, (sx * 0.52, -2.48, 1.24), (sx * 0.98, -2.42, 0.80), 0.022, 0.022, segments=5
        )
        for kz in (0.90, 1.08):
            add_cylinder_between(
                bm_steel, (sx * 0.52, -2.46, kz), (sx * 0.98, -2.40, kz), 0.014, 0.014, segments=5
            )
    add_cylinder_between(
        bm_steel, (-0.58, -2.24, 1.44), (0.58, -2.24, 1.44), 0.032, 0.032, segments=6
    )

    # Jagged lower ram tusks / anti-horde plow teeth jutting to y = -2.60!
    for tx in (-0.98, -0.56, -0.18, 0.18, 0.56, 0.98):
        add_prism(
            bm_steel,
            [
                (-2.40, 0.62),
                (-2.60, 0.54),
                (-2.54, 0.74),
                (-2.38, 0.80),
            ],
            tx - 0.032,
            tx + 0.032,
        )

    # --- WELDED ANTI-ZOMBIE DOOR SPIKE RACKS (Ref 03 signature!) ---
    for sx in (-1.0, 1.0):
        for dy in (-0.24, 0.62):
            rx = sx * 1.08
            for rz in (0.82, 1.04, 1.26):
                add_cylinder_between(
                    bm_steel, (rx, dy - 0.34, rz), (rx, dy + 0.34, rz), 0.018, 0.018, segments=5
                )
            for ry_off in (-0.30, 0.0, 0.30):
                add_cylinder_between(
                    bm_steel, (rx, dy + ry_off, 0.80), (rx, dy + ry_off, 1.28), 0.018, 0.018, segments=5
                )
            for rz in (0.86, 1.04, 1.22):
                for ry_off in (-0.24, 0.0, 0.24):
                    add_cylinder_between(
                        bm_steel,
                        (rx, dy + ry_off, rz),
                        (sx * 1.25, dy + ry_off, rz + 0.025),
                        0.018,
                        0.004,
                        segments=4,
                        cap_ends=False,
                    )

        # Side rearview mirrors on tubular stalks
        add_cylinder_between(
            bm_steel, (sx * 0.98, -0.62, 1.44), (sx * 1.20, -0.64, 1.48), 0.018, 0.016, segments=6
        )
        add_box(bm_steel, (0.07, 0.14, 0.22), (sx * 1.22, -0.64, 1.54), bevel=0.012)

        # Armored window mesh guard slats over side windows
        for wy_win in (-0.24, 0.62):
            for wz in (1.52, 1.64, 1.76):
                add_cylinder_between(
                    bm_steel,
                    (sx * 1.02, wy_win - 0.30, wz),
                    (sx * 1.02, wy_win + 0.30, wz),
                    0.011,
                    0.011,
                    segments=4,
                    cap_ends=False,
                )

    # --- REAR DECK, TAILGATE AMMO-BOX SHELF, JERRYCAN RACKS & WHIP ANTENNA ---
    add_box(bm_steel, (2.28, 0.30, 0.26), (0.0, 2.38, 0.74), bevel=0.020)
    # Central tailgate shelf for runtime ammo box (x in [-0.36, 0.36], z = 0.90, y = 2.26..2.58)
    add_box(bm_steel, (0.76, 0.34, 0.06), (0.0, 2.41, 0.90))
    # Rear tow D-shackles reaching y = +2.60 (balances front ram tips at -2.60 for exact 5.20m!)
    for sx in (-0.84, 0.84):
        add_box(bm_steel, (0.14, 0.14, 0.14), (sx, 2.53, 0.74))
    # Slantback armor louver slats & roll-cage bars
    for k in range(4):
        ky = 1.38 + k * 0.18
        kz = 1.88 - k * 0.115
        add_box(bm_steel, (1.28, 0.06, 0.05), (0.0, ky, kz), (-0.42, 0.0, 0.0))
    for sx in (-0.70, 0.70):
        add_cylinder_between(
            bm_steel, (sx, 1.22, 1.98), (sx, 2.18, 1.34), 0.032, 0.032, segments=6
        )
    for sx in (-1.0, 1.0):
        jx = sx * 0.72
        add_box(bm_steel, (0.44, 0.28, 0.05), (jx, 2.36, 0.91))
        for rz in (1.06, 1.32):
            add_cylinder_between(
                bm_steel, (jx - 0.21, 2.50, rz), (jx + 0.21, 2.50, rz), 0.015, 0.015, segments=5
            )
    # Flexible curved rear radio whip antenna on rear-right corner (Ref 06!)
    antenna_pts = [
        (0.96, 2.18, 1.28),
        (1.00, 2.22, 1.76),
        (1.04, 2.30, 2.24),
        (1.08, 2.42, 2.68),
    ]
    add_tube_path(bm_steel, antenna_pts, [0.022, 0.014, 0.009, 0.005], segments=5, cap_ends=True)

    # --- ROOF TURRET SWIVEL RING (clean open cupola at z = 2.28 for runtime HMG!) ---
    add_cylinder_between(bm_steel, (0.0, 0.25, 2.16), (0.0, 0.25, 2.28), 0.58, 0.57, segments=20)
    add_cylinder_between(bm_steel, (0.0, 0.25, 2.24), (0.0, 0.25, 2.29), 0.44, 0.44, segments=18)
    # Cupola armored ring bolts around perimeter
    for k in range(8):
        ang = (2.0 * math.pi * k) / 8.0
        bx = math.cos(ang) * 0.51
        by = 0.25 + math.sin(ang) * 0.51
        add_cylinder_between(bm_steel, (bx, by, 2.26), (bx, by, 2.30), 0.022, 0.018, segments=6)
    # Roof floodlight bar housing above windshield
    add_box(bm_steel, (1.46, 0.16, 0.12), (0.0, -0.50, 2.06), bevel=0.014)
    stanchion_coords = [
        (-0.92, -0.44),
        (-0.92, 0.08),
        (-0.92, 0.62),
        (-0.92, 1.14),
        (-0.34, 1.16),
        (0.34, 1.16),
        (0.92, 1.14),
        (0.92, 0.62),
        (0.92, 0.08),
        (0.92, -0.44),
    ]
    for px, py in stanchion_coords:
        ox = px * 1.05
        oy = py + (0.04 if py > 1.0 else (-0.04 if py < -0.3 else 0.0))
        add_cylinder_between(bm_steel, (px, py, 1.98), (ox, oy, 2.24), 0.022, 0.016, segments=5)

    # =========================================================================
    # 4. WEATHERED GUNMETAL STEEL (Bash Plates, Winch Drum, Wipers, Rim Hubs)
    # =========================================================================
    bm_gunmetal = bmesh.new()
    # Twin angled bolted front armor bash plates raised slightly above the exposed winch drum!
    for sx in (-1.0, 1.0):
        add_box(
            bm_gunmetal,
            (0.42, 0.045, 0.36),
            (sx * 0.24, -2.47, 1.10),
            (0.16, 0.0, sx * -0.05),
            bevel=0.008,
        )
        for bx_off in (-0.15, 0.15):
            for bz_off in (-0.12, 0.12):
                add_cylinder_between(
                    bm_gunmetal,
                    (sx * 0.24 + bx_off, -2.48, 1.10 + bz_off),
                    (sx * 0.24 + bx_off, -2.515, 1.10 + bz_off),
                    0.015,
                    0.013,
                    segments=5,
                )
    # Prominent exposed front steel winch drum with wound cable & roller fairlead!
    add_cylinder_between(
        bm_gunmetal, (-0.32, -2.42, 0.80), (0.32, -2.42, 0.80), 0.115, 0.115, segments=14
    )
    for k in range(5):
        wx = -0.22 + k * 0.11
        add_cylinder_between(
            bm_gunmetal, (wx - 0.022, -2.42, 0.80), (wx + 0.022, -2.42, 0.80), 0.130, 0.130, segments=12
        )
    add_cylinder_between(
        bm_gunmetal, (-0.26, -2.55, 0.86), (0.26, -2.55, 0.86), 0.022, 0.022, segments=6
    )
    add_cylinder_between(
        bm_gunmetal, (-0.26, -2.55, 0.74), (0.26, -2.55, 0.74), 0.022, 0.022, segments=6
    )
    # Twin front recovery D-shackle rings
    for sx in (-0.74, 0.74):
        add_cylinder_between(
            bm_gunmetal, (sx, -2.44, 0.72), (sx, -2.56, 0.70), 0.042, 0.036, segments=7
        )
    # Windshield wiper arms & blades
    for sx in (-0.42, 0.36):
        add_cylinder_between(
            bm_gunmetal, (sx - 0.16, -0.78, 1.38), (sx + 0.08, -0.70, 1.62), 0.012, 0.010, segments=5
        )
        add_box(bm_gunmetal, (0.32, 0.02, 0.024), (sx + 0.06, -0.71, 1.62), (0.37, 0.0, 0.25))
    # Exhaust pipe under rear-right chassis
    add_tube_path(
        bm_gunmetal,
        [(0.52, 1.25, 0.50), (0.64, 1.85, 0.52), (0.72, 2.34, 0.58)],
        0.044,
        segments=8,
        cap_ends=True,
    )
    # Coiled metallic tow rope resting on left hood fender (Ref 03/06 detail!)
    add_helical_coil_segment(
        bm_gunmetal,
        (-0.90, -1.68, 1.30),
        (-0.90, -1.36, 1.32),
        coil_radius=0.105,
        wire_radius=0.017,
        turns=3.0,
        samples_per_turn=5,
        tube_segments=4,
        with_barbs=False,
    )

    # =========================================================================
    # 5. ARTICULATED DEEP-LUGGED MUD TIRES (Hub-pivoted, seated flush at z = 0!)
    # =========================================================================
    new_mesh_object(
        bpy,
        "MaverickSteelHardware",
        bm_steel,
        mat_steel,
        smooth=True,
        split_angle_deg=38.0,
        uv_mode="box",
        uv_scale=0.85,
    )
    new_mesh_object(
        bpy,
        "MaverickWeatheredSteel",
        bm_gunmetal,
        mat_gunmetal,
        smooth=True,
        split_angle_deg=38.0,
        uv_mode="box",
        uv_scale=1.1,
    )

    for pivot_name, wheel_name, side_sign in (
        ("WheelFLPivot", "WheelFL", -1.0),
        ("WheelFRPivot", "WheelFR", 1.0),
    ):
        pivot_obj = bpy.data.objects.new(pivot_name, None)
        bpy.context.scene.collection.objects.link(pivot_obj)
        pivot_obj.location = Vector((side_sign * wheel_x, front_y, wheel_r))
        build_mud_tire_object(
            bpy,
            wheel_name,
            side_sign,
            wheel_r,
            wheel_w,
            mat_tire,
            mat_steel,
            mat_gunmetal,
            location=(0.0, 0.0, 0.0),
            parent=pivot_obj,
        )

    for wheel_name, side_sign in (("WheelRL", -1.0), ("WheelRR", 1.0)):
        build_mud_tire_object(
            bpy,
            wheel_name,
            side_sign,
            wheel_r,
            wheel_w,
            mat_tire,
            mat_steel,
            mat_gunmetal,
            location=(side_sign * wheel_x, rear_y, wheel_r),
            parent=None,
        )

    # =========================================================================
    # 6. MUD GRIME & ORGANIC DRIED CRIMSON GORE SPLATTER STREAKS (Refs 03 & 06!)
    # =========================================================================
    bm_mud = bmesh.new()
    for sx in (-1.0, 1.0):
        add_box(bm_mud, (0.08, 1.52, 0.13), (sx * 1.04, -0.02, 0.66))
        for wy in (front_y, rear_y):
            add_box(bm_mud, (0.28, 0.12, 0.22), (sx * 1.14, wy + 0.62, 0.66))
    add_box(bm_mud, (1.42, 0.34, 0.09), (0.0, -2.26, 0.58), (0.34, 0.0, 0.0))
    new_mesh_object(bpy, "MaverickMudGrime", bm_mud, mat_mud, smooth=True, split_angle_deg=44.0, uv_mode="box", uv_scale=1.2)

    bm_gore = bmesh.new()
    # Flush dried-gore splatter smears hugging the sloped front bash plates, ram tusks & front arches
    gore_plates = [
        # Thin diagonal splatters flush against left/right bash-plate faces (matching 0.16 pitch)
        ((-0.26, -2.494, 0.99), (0.28, 0.014, 0.11), (0.16, 0.24, -0.05)),
        ((-0.18, -2.488, 1.05), (0.16, 0.014, 0.08), (0.16, -0.35, -0.05)),
        ((0.24, -2.494, 0.98), (0.26, 0.014, 0.10), (0.16, -0.28, 0.05)),
        ((0.32, -2.488, 1.06), (0.15, 0.014, 0.07), (0.16, 0.30, 0.05)),
        # Lower front wheel-arch dried gore smears
        ((-1.29, -2.02, 0.92), (0.025, 0.26, 0.09), (0.32, 0.0, 0.0)),
        ((1.29, -2.00, 0.90), (0.025, 0.24, 0.09), (0.30, 0.0, 0.0)),
    ]
    for loc, sz, rot in gore_plates:
        add_box(bm_gore, sz, loc, rot)
    # Dried crimson gore coating the forward cutting edges of the lower ram tusks
    for tx in (-0.98, -0.56, 0.56, 0.98):
        add_prism(
            bm_gore,
            [
                (-2.50, 0.59),
                (-2.605, 0.54),
                (-2.56, 0.67),
                (-2.48, 0.68),
            ],
            tx - 0.036,
            tx + 0.036,
        )
    new_mesh_object(bpy, "MaverickGoreSplatter", bm_gore, mat_gore, smooth=True, split_angle_deg=44.0)

    # =========================================================================
    # 7. RECESSED ARMORED TINTED WINDSHIELD & SIDE WINDOWS
    # =========================================================================
    bm_glass = bmesh.new()
    for sx in (-0.43, 0.43):
        add_box(bm_glass, (0.72, 0.05, 0.48), (sx, -0.68, 1.64), (0.37, 0.0, 0.0))
    for sx in (-1.0, 1.0):
        add_box(bm_glass, (0.05, 0.62, 0.40), (sx * 0.985, -0.24, 1.62))
        add_box(bm_glass, (0.05, 0.62, 0.40), (sx * 0.985, 0.62, 1.62))
    new_mesh_object(
        bpy, "MaverickArmoredGlass", bm_glass, mat_glass, smooth=True, split_angle_deg=35.0, uv_mode="box", uv_scale=1.0
    )

    # =========================================================================
    # 8. HELICAL COILED CONCERTINA RAZOR/BARBED-WIRE ROOF RING (Refs 01/03/06!)
    # =========================================================================
    bm_wire = bmesh.new()
    coil_segments = [
        ((-0.94, -0.42, 2.15), (-0.94, 1.14, 2.15), 6.5, 0.0),
        ((-0.92, 1.16, 2.15), (0.92, 1.16, 2.15), 7.5, 0.6),
        ((0.94, 1.14, 2.15), (0.94, -0.42, 2.15), 6.5, 1.2),
        ((0.90, -0.44, 2.16), (-0.90, -0.44, 2.16), 6.5, 2.0),
    ]
    for p0, p1, turns, phase in coil_segments:
        add_helical_coil_segment(
            bm_wire,
            p0,
            p1,
            coil_radius=0.125,
            wire_radius=0.011,
            turns=turns * 0.72,
            samples_per_turn=3,
            tube_segments=3,
            phase_offset=phase,
            with_barbs=True,
        )
    wire_loop = [
        (-0.94, -0.44, 2.15),
        (-0.94, 1.16, 2.15),
        (0.94, 1.16, 2.15),
        (0.94, -0.44, 2.15),
    ]
    add_tube_path(bm_wire, wire_loop, 0.011, segments=4, closed=True)
    new_mesh_object(bpy, "MaverickBarbedWire", bm_wire, mat_wire, smooth=True, split_angle_deg=None)

    # =========================================================================
    # 9. RED MILITARY FUEL JERRYCANS & RECESSED TAILLIGHTS
    # =========================================================================
    bm_red = bmesh.new()
    for sx in (-1.0, 1.0):
        jx = sx * 0.72
        add_box(bm_red, (0.36, 0.22, 0.52), (jx, 2.34, 1.20), bevel=0.022)
        add_box(bm_red, (0.24, 0.03, 0.34), (jx, 2.455, 1.18))
        add_box(bm_red, (0.28, 0.07, 0.07), (jx, 2.34, 1.50))
        add_cylinder_between(
            bm_red, (jx + sx * 0.11, 2.34, 1.44), (jx + sx * 0.15, 2.34, 1.55), 0.038, 0.032, segments=6
        )
        add_box(bm_red, (0.24, 0.07, 0.12), (sx * 0.90, 2.51, 0.80))
    new_mesh_object(
        bpy,
        "MaverickRedFuelAndTail",
        bm_red,
        mat_red,
        smooth=True,
        split_angle_deg=38.0,
        uv_mode="box",
        uv_scale=1.4,
    )

    # =========================================================================
    # 10. BRIGHT EMISSIVE HEADLIGHTS & ROOF FLOODLIGHT PODS
    # =========================================================================
    bm_light = bmesh.new()
    for sx in (-0.76, 0.76):
        add_cylinder_between(
            bm_light, (sx, -2.08, 0.98), (sx, -2.18, 0.98), 0.135, 0.125, segments=14
        )
    for lx in (-0.52, -0.18, 0.18, 0.52):
        add_box(bm_light, (0.24, 0.06, 0.085), (lx, -0.57, 2.06))
    new_mesh_object(
        bpy, "MaverickHeadlights", bm_light, mat_light, smooth=True, split_angle_deg=38.0
    )


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "maverick-truck")
    if variant == "maverick-truck":
        build_maverick_truck(bpy)
    else:
        raise ValueError(f"Unknown maverick_truck variant: {variant!r}")
