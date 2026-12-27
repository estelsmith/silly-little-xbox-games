"""Procedural Blender UV-PBR generator for Sludge Squad Combat Fortifications,
Helipad Emergency Flare, and Maverick Roof Twin-.50 HMG Turret.

All models face -Y in Blender (+Z forward in glTF/Babylon), Z-up, and are authored
at exact target dimensions so headless normalization preserves articulated pivots:

Variants (via params["variant"]):
  - "helipad-flare":       0.42m weathered tactical road-flare canister seated in a
                           3-leg steel wire tripod cage with charred soot burner cup,
                           red/amber hazard band, brass striker collar, and molten ember tip.
  - "fort-shock-coil":     2.25m industrial military Tesla shock-coil pylon with chamfered
                           concrete plinth, olive-drab generator housing, hazard plates,
                           ribbed pale-ceramic HV insulator stack, copper primary/busbar
                           windings, steel crown torus, and brass/copper discharge electrodes.
  - "fort-auto-turret":    1.72m tactical tripod sentry turret with articulated `TurretHead`
                           at exact local origin (0.0, 0.0, 1.38) carrying twin perforated
                           barrels, side ammo box with brass feed belt, hazard stripe, and
                           amber optical sensor pod.
  - "fort-barbed-wire":    3.80m wide fortified concertina barricade with 3 rusted steel
                           Czech-hedgehog X-frames, mud-caked base timber skids & crossbeam,
                           and 3 interlocking jagged helical razor-wire coils with sharp barbs.
  - "maverick-hmg-turret": 1.95m max-extent Maverick roof twin-.50 HMG cupola turret
                           (pivot: preserve) with exact articulated pivots `TurretYaw`
                           (0,0,0), `TurretPitch` (0,0,0.18), `BarrelL` (0.085,-0.78,0.04),
                           and `BarrelR` (-0.085,-0.78,0.04), matching Maverick's olive armor
                           and brushed gunmetal palette.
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

# ------------------------------------------------------------------------------
# Color, Material & Local Procedural Texture Helpers
# ------------------------------------------------------------------------------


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


def _smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / max(1e-6, edge1 - edge0), 0.0, 1.0)
    return (t * t * (3.0 - 2.0 * t)).astype(np.float32)


def _lerp_rgb(
    c0: tuple[float, float, float],
    c1: tuple[float, float, float],
    t: np.ndarray,
) -> np.ndarray:
    tt = np.clip(t, 0.0, 1.0)[..., None]
    a = np.array(c0, dtype=np.float32)[None, None, :]
    b = np.array(c1, dtype=np.float32)[None, None, :]
    return (a + (b - a) * tt).astype(np.float32)


def _mix_rgb(
    base_rgb: np.ndarray,
    overlay: tuple[float, float, float] | np.ndarray,
    mask: np.ndarray,
) -> np.ndarray:
    m = np.clip(mask, 0.0, 1.0)[..., None]
    ov = overlay if isinstance(overlay, np.ndarray) else np.array(overlay, dtype=np.float32)[None, None, :]
    return (base_rgb * (1.0 - m) + ov * m).astype(np.float32)


def gen_flare_canister_maps(
    size: int = 256,
    seed: int = 211,
) -> tuple[np.ndarray, np.ndarray]:
    """Scuffed crimson military road-flare tube with bold amber/black hazard band and top soot."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_wear = pbr.gen_fbm(size, seed, octaves=4, base_freq=6)
    n_chip = pbr.gen_fbm(size, seed + 1, octaves=4, base_freq=14)

    # Scuffed military crimson canister coat
    albedo = _lerp_rgb((0.46, 0.07, 0.06), (0.76, 0.14, 0.10), n_wear)

    # Mid-body high-contrast amber/black diagonal hazard caution band
    in_band = (yv > 0.34) & (yv < 0.58)
    border = ((yv > 0.32) & (yv <= 0.35)) | ((yv >= 0.57) & (yv < 0.60))
    diag = ((xv * 6.0 + yv * 3.0) % 1.0) > 0.48
    albedo = _mix_rgb(albedo, (0.90, 0.60, 0.08), (in_band & diag).astype(np.float32) * 0.96)
    albedo = _mix_rgb(albedo, (0.09, 0.09, 0.10), (in_band & (~diag)).astype(np.float32) * 0.92)
    albedo = _mix_rgb(albedo, (0.08, 0.08, 0.09), border.astype(np.float32) * 0.88)

    # Stencil instruction ticks below band
    stencil_row = (yv > 0.21) & (yv < 0.25) & (((xv * 14.0) % 1.0) < 0.55)
    albedo = _mix_rgb(albedo, (0.86, 0.82, 0.74), stencil_row.astype(np.float32) * 0.62)

    # Chipped bare-steel edge scratches
    scuff = _smoothstep(0.68, 0.82, n_chip) * 0.72
    albedo = _mix_rgb(albedo, (0.56, 0.58, 0.60), scuff)

    # Heavy charred soot darkening near upper nozzle rim (v > 0.74)
    soot = _smoothstep(0.70, 0.94, yv + (n_wear - 0.5) * 0.16)
    albedo = _mix_rgb(albedo, (0.06, 0.06, 0.07), soot * 0.92)

    bump = np.clip(0.50 + (n_wear - 0.5) * 0.20 - scuff * 0.24 + soot * 0.16, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0), bump


def gen_hazard_chevron_maps(
    size: int = 256,
    seed: int = 221,
) -> tuple[np.ndarray, np.ndarray]:
    """Weathered industrial high-voltage hazard-yellow & charcoal diagonal warning stripes."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_grime = pbr.gen_fbm(size, seed, octaves=4, base_freq=6)
    n_chip = pbr.gen_fbm(size, seed + 1, octaves=4, base_freq=14)

    stripe = (((xv * 4.0 + yv * 4.0) % 1.0) < 0.52).astype(np.float32)
    yellow = _lerp_rgb((0.72, 0.50, 0.07), (0.94, 0.72, 0.12), n_grime)
    charcoal = _lerp_rgb((0.08, 0.09, 0.10), (0.17, 0.18, 0.20), n_grime)
    albedo = _mix_rgb(charcoal, yellow, stripe)

    # Chipped steel edge wear & dark oil smudges
    chips = _smoothstep(0.70, 0.84, n_chip) * 0.65
    albedo = _mix_rgb(albedo, (0.52, 0.56, 0.60), chips)
    grime = _smoothstep(0.58, 0.86, n_grime) * 0.36
    albedo = _mix_rgb(albedo, (0.14, 0.12, 0.10), grime)

    bump = np.clip(0.50 + stripe * 0.08 - chips * 0.26 + (n_grime - 0.5) * 0.18, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0), bump


def gen_ceramic_insulator_maps(
    size: int = 256,
    seed: int = 222,
) -> tuple[np.ndarray, np.ndarray]:
    """Weathered industrial pale grey-white porcelain high-voltage ceramic glaze with groove grime."""
    yv, _xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_glaze = pbr.gen_fbm(size, seed, octaves=4, base_freq=5)
    n_speck = pbr.gen_fbm(size, seed + 1, octaves=3, base_freq=18)

    albedo = _lerp_rgb((0.64, 0.67, 0.70), (0.85, 0.86, 0.84), n_glaze * 0.72 + n_speck * 0.28)
    # Subtle horizontal soot/rain grime bands along insulator rib undersides
    rib_band = 0.5 + 0.5 * np.sin(yv * 7.0 * 2.0 * math.pi)
    grime = _smoothstep(0.62, 0.94, rib_band * 0.65 + n_glaze * 0.45) * 0.42
    albedo = _mix_rgb(albedo, (0.28, 0.30, 0.31), grime)

    bump = np.clip(0.52 + (n_speck - 0.5) * 0.16 - grime * 0.12, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0), bump


def gen_copper_coil_maps(
    size: int = 256,
    seed: int = 223,
) -> tuple[np.ndarray, np.ndarray]:
    """Heavy industrial brushed copper coil windings with horizontal wire grooves & dark patina."""
    yv, _xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_patina = pbr.gen_fbm(size, seed, octaves=4, base_freq=6)
    n_fine = pbr.gen_fbm(size, seed + 1, octaves=3, base_freq=18)

    # Fine horizontal wound-wire ridge modulation
    wire_ridge = 0.5 + 0.5 * np.sin(yv * 24.0 * 2.0 * math.pi)
    albedo = _lerp_rgb((0.54, 0.25, 0.11), (0.86, 0.50, 0.25), wire_ridge * 0.52 + n_patina * 0.48)

    # Subtle oxidized bronze/verdigris tarnish in crevices
    tarnish = _smoothstep(0.66, 0.88, n_patina * 0.75 + (1.0 - wire_ridge) * 0.30) * 0.48
    albedo = _mix_rgb(albedo, (0.24, 0.22, 0.16), tarnish)

    bump = np.clip(0.32 + wire_ridge * 0.52 + (n_fine - 0.5) * 0.14, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0), bump


# ------------------------------------------------------------------------------
# BMesh Construction & Articulated Multi-Material Object Helpers
# ------------------------------------------------------------------------------


def merge_tmp(bm: bmesh.types.BMesh, tmp: bmesh.types.BMesh) -> None:
    tmp.verts.index_update()
    vert_map = {v.index: bm.verts.new(v.co) for v in tmp.verts}
    for f in tmp.faces:
        try:
            bm.faces.new([vert_map[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


class MultiMatBMesh:
    """Accumulates sub-meshes with per-face materials & UVs into one Blender object."""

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
        if not tmp.faces:
            tmp.free()
            return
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
    smooth_angle_deg: float | None = 40.0,
    uv_mode: str = "box",
    uv_scale: float = 1.0,
    uv_axis: str = "Z",
    uv_scale_u: float = 1.0,
    uv_scale_v: float = 1.0,
    uv_z_min: float = 0.0,
    uv_z_max: float = 1.0,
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


def add_lathe_z(
    bm: bmesh.types.BMesh,
    profile_zr: list[tuple[float, float]],
    segments: int = 16,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    cap_bottom: bool = True,
    cap_top: bool = True,
) -> None:
    """Revolve a (z, radius) profile around +Z centered at `loc`."""
    cx, cy, cz = loc
    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for pz, pr in profile_zr:
        rad = max(pr, 1e-5)
        ring: list[bmesh.types.BMVert] = []
        for s in range(segments):
            ang = (2.0 * math.pi * s) / segments
            ring.append(tmp.verts.new((cx + math.cos(ang) * rad, cy + math.sin(ang) * rad, cz + pz)))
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
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    merge_tmp(bm, tmp)


def add_torus_z(
    bm: bmesh.types.BMesh,
    major_r: float,
    minor_r: float,
    center: tuple[float, float, float] = (0.0, 0.0, 0.0),
    major_segs: int = 20,
    minor_segs: int = 10,
) -> None:
    """Create a smooth horizontal torus centered at `center` around the Z axis."""
    cx, cy, cz = center
    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for i in range(major_segs):
        theta = (2.0 * math.pi * i) / major_segs
        ct, st = math.cos(theta), math.sin(theta)
        ring: list[bmesh.types.BMVert] = []
        for j in range(minor_segs):
            phi = (2.0 * math.pi * j) / minor_segs
            r = major_r + minor_r * math.cos(phi)
            z = cz + minor_r * math.sin(phi)
            ring.append(tmp.verts.new((cx + r * ct, cy + r * st, z)))
        rings.append(ring)

    for i in range(major_segs):
        r0 = rings[i]
        r1 = rings[(i + 1) % major_segs]
        for j in range(minor_segs):
            jn = (j + 1) % minor_segs
            try:
                tmp.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
            except ValueError:
                pass
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    merge_tmp(bm, tmp)


def add_ring_z(
    bm: bmesh.types.BMesh,
    r_inner: float,
    r_outer: float,
    z_bot: float,
    z_top: float,
    center_xy: tuple[float, float] = (0.0, 0.0),
    segments: int = 18,
) -> None:
    """Create a hollow flat cylindrical ring/collar around +Z."""
    cx, cy = center_xy
    tmp = bmesh.new()
    ib: list[bmesh.types.BMVert] = []
    it: list[bmesh.types.BMVert] = []
    ob: list[bmesh.types.BMVert] = []
    ot: list[bmesh.types.BMVert] = []
    for s in range(segments):
        ang = (2.0 * math.pi * s) / segments
        ca, sa = math.cos(ang), math.sin(ang)
        ib.append(tmp.verts.new((cx + ca * r_inner, cy + sa * r_inner, z_bot)))
        it.append(tmp.verts.new((cx + ca * r_inner, cy + sa * r_inner, z_top)))
        ob.append(tmp.verts.new((cx + ca * r_outer, cy + sa * r_outer, z_bot)))
        ot.append(tmp.verts.new((cx + ca * r_outer, cy + sa * r_outer, z_top)))

    for s in range(segments):
        sn = (s + 1) % segments
        try:
            tmp.faces.new((ob[s], ob[sn], ot[sn], ot[s]))
            tmp.faces.new((it[s], it[sn], ib[sn], ib[s]))
            tmp.faces.new((ot[s], ot[sn], it[sn], it[s]))
            tmp.faces.new((ib[s], ib[sn], ob[sn], ob[s]))
        except ValueError:
            pass
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    merge_tmp(bm, tmp)


def add_tube_path(
    bm: bmesh.types.BMesh,
    points: list[tuple[float, float, float]],
    radius: float | list[float],
    segments: int = 6,
    closed: bool = False,
    cap_ends: bool = True,
) -> None:
    """Sweep a circular/polygonal tube along a 3D polyline using parallel-transport frames."""
    n = len(points)
    if n < 2:
        return
    vecs = [Vector(p) for p in points]
    radii = [float(radius)] * n if isinstance(radius, (int, float)) else list(radius)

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
        t = t.normalized() if t.length > 1e-6 else Vector((0.0, 0.0, 1.0))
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


def add_icosphere(
    bm: bmesh.types.BMesh,
    radius: float,
    loc: tuple[float, float, float],
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
    subdivisions: int = 1,
    wobble_amp: float = 0.0,
    wobble_seed: float = 0.0,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivisions, radius=radius)
    if wobble_amp > 1e-6:
        for v in tmp.verts:
            d = v.co.normalized()
            bump = (
                1.0
                + wobble_amp * math.sin(d.x * 5.3 + wobble_seed) * math.cos(d.y * 4.9 - wobble_seed)
                + wobble_amp * 0.55 * math.sin(d.z * 6.4 + wobble_seed * 1.3)
            )
            v.co *= bump
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0)), verts=tmp.verts
    )
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(loc)), verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_concertina_helix(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    coil_radius: float,
    wire_radius: float,
    turns: float,
    *,
    samples_per_turn: int = 7,
    tube_segments: int = 3,
    phase_offset: float = 0.0,
    wobble_amp: float = 0.09,
    barb_count: int = 16,
    barb_len: float = 0.068,
) -> None:
    """Create a jagged, organically irregular helical concertina razor-wire coil with sharp barbs."""
    v0 = Vector(p0)
    v1 = Vector(p1)
    axis = v1 - v0
    if axis.length < 1e-5:
        return
    u = axis.normalized()
    up = Vector((0.0, 0.0, 1.0)) if abs(u.z) < 0.9 else Vector((1.0, 0.0, 0.0))
    n1 = u.cross(up).normalized()
    n2 = u.cross(n1).normalized()

    total_steps = max(10, int(round(turns * samples_per_turn)))
    pts: list[tuple[float, float, float]] = []
    for i in range(total_steps + 1):
        t = i / total_steps
        ang = phase_offset + t * turns * 2.0 * math.pi
        # Organic field-strung sag & irregular tension wobble (zero uniform donut look!)
        r_mod = 1.0 + wobble_amp * math.sin(t * 17.3 + phase_offset * 2.1)
        axial_jitter = 0.032 * math.cos(ang * 1.5 + phase_offset)
        sag = -0.025 * math.sin(t * math.pi)
        base = v0.lerp(v1, t) + u * axial_jitter + Vector((0.0, 0.0, sag))
        radial = n1 * math.cos(ang) + n2 * math.sin(ang)
        pos = base + radial * (coil_radius * r_mod)
        pts.append((pos.x, pos.y, pos.z))

    add_tube_path(bm, pts, wire_radius, segments=tube_segments, closed=False, cap_ends=True)

    # Sharp jagged 3-sided razor-barb spikes clustered along the helical crests
    for b in range(barb_count):
        t = (b + 0.45) / max(1, barb_count)
        ang = phase_offset + t * turns * 2.0 * math.pi
        r_mod = 1.0 + wobble_amp * math.sin(t * 17.3 + phase_offset * 2.1)
        radial = (n1 * math.cos(ang) + n2 * math.sin(ang)).normalized()
        tang = (-n1 * math.sin(ang) + n2 * math.cos(ang)).normalized()
        base = v0.lerp(v1, t) + radial * (coil_radius * r_mod)
        # Double-sided razor blade barb canted outward & diagonally along the wire
        for sgn in (-1.0, 1.0):
            tip_dir = (radial * 0.72 + tang * (sgn * 0.54) + u * (sgn * 0.36)).normalized()
            tip = base + tip_dir * barb_len
            add_cylinder_between(
                bm,
                tuple(base - tip_dir * (wire_radius * 0.6)),
                tuple(tip),
                wire_radius * 1.45,
                0.002,
                segments=3,
                cap_ends=False,
            )


# ==============================================================================
# 1. HELIPAD FLARE (targetHeight: 0.42, <= 1,600 tris, <= 150 KB, <= 5 mats)
# ==============================================================================


def build_helipad_flare(bpy: Any) -> None:
    """Compact 0.42m weathered tactical road-flare canister in a folding 3-leg wire tripod
    with charred soot-blackened burner cup, red/amber hazard stripe, and molten ember tip."""
    # 5 materials (strictly <= 5 budget)
    can_alb, can_bump = gen_flare_canister_maps(size=256, seed=211)
    mat_canister = pbr.make_pbr_textured_material(
        "FlareCanisterCrimson",
        can_alb,
        bump_map=can_bump,
        bump_strength=0.34,
        metallic=0.20,
        roughness=0.52,
        jpeg_quality=78,
    )
    steel_alb, _, _ = pbr.gen_brushed_metal_maps(
        size=256, seed=212, base=(0.20, 0.22, 0.25), wear=0.48, rust=0.28
    )
    mat_wire = pbr.make_pbr_textured_material(
        "FlareWireSteel",
        steel_alb,
        metallic=0.78,
        roughness=0.42,
        jpeg_quality=76,
    )
    soot_alb, _, soot_bump = pbr.gen_brushed_metal_maps(
        size=256, seed=213, base=(0.07, 0.07, 0.08), wear=0.22, rust=0.16
    )
    mat_soot = pbr.make_pbr_textured_material(
        "FlareCharredSoot",
        soot_alb,
        bump_map=soot_bump,
        bump_strength=0.38,
        metallic=0.34,
        roughness=0.84,
        jpeg_quality=76,
    )
    mat_brass = make_material(bpy, "FlareBrassCollar", "#C4973C", roughness=0.30, metallic=0.88)
    mat_ember = make_material(
        bpy,
        "FlareEmberRim",
        "#FF6A1A",
        roughness=0.32,
        metallic=0.0,
        emission_hex="#FF4E0A",
        emission_strength=3.8,
    )

    # --- 1. Scuffed Crimson & Amber Hazard-Banded Canister Tube ---
    bm_can = bmesh.new()
    can_profile = [
        (0.058, 0.060),
        (0.062, 0.070),
        (0.074, 0.070),
        (0.078, 0.066),
        (0.288, 0.066),
        (0.296, 0.070),
        (0.304, 0.064),
    ]
    add_lathe_z(bm_can, can_profile, segments=12, cap_bottom=True, cap_top=True)
    new_mesh_object(
        bpy,
        "FlareCanisterBody",
        bm_can,
        mat_canister,
        smooth_angle_deg=38.0,
        uv_mode="cylindrical",
        uv_axis="Z",
        uv_scale_u=1.0,
        uv_scale_v=1.0,
        uv_z_min=0.06,
        uv_z_max=0.304,
    )

    # --- 2. Folding 3-Leg Steel Wire Tripod, Clamping Collars & Burner Wire Cage ---
    bm_wire = bmesh.new()
    # Two stamped clamping collars gripping the flare body
    add_ring_z(bm_wire, 0.064, 0.076, 0.115, 0.135, segments=12)
    add_ring_z(bm_wire, 0.064, 0.078, 0.215, 0.242, segments=12)

    leg_angles = [math.radians(30.0), math.radians(150.0), math.radians(270.0)]
    for ang in leg_angles:
        ca, sa = math.cos(ang), math.sin(ang)
        # Hinged tubular/wire tripod leg sweeping outward to grounded footpad (z = 0.00!)
        leg_pts = [
            (ca * 0.082, sa * 0.082, 0.228),
            (ca * 0.135, sa * 0.135, 0.180),
            (ca * 0.218, sa * 0.218, 0.045),
            (ca * 0.236, sa * 0.236, 0.012),
        ]
        add_tube_path(bm_wire, leg_pts, 0.0095, segments=5, closed=False, cap_ends=True)
        # Wide stamped steel stabilizer footpad resting flush at z = 0.00
        add_box(
            bm_wire,
            (0.058, 0.044, 0.014),
            (ca * 0.232, sa * 0.232, 0.007),
            (0.0, 0.0, ang),
        )
        # Folding cross-brace strut from lower clamp ring to mid-leg
        add_cylinder_between(
            bm_wire,
            (ca * 0.074, sa * 0.074, 0.125),
            (ca * 0.172, sa * 0.172, 0.112),
            0.0065,
            0.0065,
            segments=4,
        )
        # Hinge clevis ear on upper clamping collar
        add_box(
            bm_wire,
            (0.028, 0.026, 0.032),
            (ca * 0.084, sa * 0.084, 0.228),
            (0.0, 0.0, ang),
        )

    # 4-wire protective steel cage arching around the burner cup (z = 0.30..0.415)
    add_ring_z(bm_wire, 0.090, 0.098, 0.398, 0.408, segments=12)
    for k in range(4):
        ang = math.radians(45.0 + k * 90.0)
        ca, sa = math.cos(ang), math.sin(ang)
        cage_pts = [
            (ca * 0.072, sa * 0.072, 0.298),
            (ca * 0.096, sa * 0.096, 0.352),
            (ca * 0.095, sa * 0.095, 0.404),
            (ca * 0.078, sa * 0.078, 0.415),
        ]
        add_tube_path(bm_wire, cage_pts, 0.0052, segments=4, closed=False, cap_ends=True)

    new_mesh_object(
        bpy, "FlareTripodCage", bm_wire, mat_wire, smooth_angle_deg=38.0, uv_mode="box", uv_scale=3.0
    )

    # --- 3. Ribbed Brass Striker Collar, Pull-Pin Ring & Hinge Bolts ---
    bm_brass = bmesh.new()
    brass_profile = [
        (0.296, 0.068),
        (0.306, 0.075),
        (0.316, 0.071),
        (0.326, 0.076),
        (0.338, 0.073),
        (0.344, 0.064),
    ]
    add_lathe_z(bm_brass, brass_profile, segments=12, cap_bottom=True, cap_top=True)
    # Side brass pull-ignition lanyard ring hanging on -Y front
    add_cylinder_between(bm_brass, (0.0, -0.072, 0.318), (0.0, -0.090, 0.318), 0.007, 0.007, segments=5)
    ring_pts = []
    for s in range(8):
        a = (2.0 * math.pi * s) / 8.0
        ring_pts.append((math.cos(a) * 0.024, -0.092, 0.292 + math.sin(a) * 0.024))
    add_tube_path(bm_brass, ring_pts, 0.0042, segments=4, closed=True)
    # 3 brass hinge pins on tripod clevises
    for ang in leg_angles:
        ca, sa = math.cos(ang), math.sin(ang)
        tx, ty = -sa * 0.018, ca * 0.018
        add_cylinder_between(
            bm_brass,
            (ca * 0.086 - tx, sa * 0.086 - ty, 0.228),
            (ca * 0.086 + tx, sa * 0.086 + ty, 0.228),
            0.006,
            0.006,
            segments=5,
        )
    new_mesh_object(bpy, "FlareBrassHardware", bm_brass, mat_brass, smooth_angle_deg=38.0, uv_mode="box", uv_scale=4.0)

    # --- 4. Charred Soot-Blackened Concave Burner Cup (z = 0.338..0.412) ---
    bm_soot = bmesh.new()
    # Hollow concave burner cup profile (outer flare up to lip, then dropping inside!)
    cup_profile = [
        (0.338, 0.062),
        (0.354, 0.070),
        (0.388, 0.086),
        (0.408, 0.088),
        (0.412, 0.080),
        (0.404, 0.072),
        (0.368, 0.056),
        (0.364, 0.005),
    ]
    add_lathe_z(bm_soot, cup_profile, segments=12, cap_bottom=True, cap_top=False)
    # 6 crenellated soot-caked heat fins around the burner rim
    for k in range(6):
        ang = (2.0 * math.pi * k) / 6.0
        add_box(
            bm_soot,
            (0.016, 0.010, 0.030),
            (math.cos(ang) * 0.081, math.sin(ang) * 0.081, 0.398),
            (0.0, 0.0, ang),
        )
    new_mesh_object(
        bpy, "FlareCharredCup", bm_soot, mat_soot, smooth_angle_deg=42.0, uv_mode="box", uv_scale=4.0
    )

    # --- 5. Glowing Molten Ember Core & Igniter Rim (top at exact z = 0.420!) ---
    bm_ember = bmesh.new()
    # Recessed glowing igniter ring hugging inner burner lip
    add_torus_z(bm_ember, major_r=0.068, minor_r=0.0065, center=(0.0, 0.0, 0.404), major_segs=10, minor_segs=5)
    # Lumpy molten pyrotechnic ember slag dome seated inside cup (peaking at z = 0.420)
    add_icosphere(
        bm_ember,
        radius=0.044,
        loc=(0.0, 0.0, 0.385),
        scale=(1.12, 1.12, 0.80),
        subdivisions=1,
        wobble_amp=0.10,
        wobble_seed=3.4,
    )
    new_mesh_object(bpy, "FlareEmberTip", bm_ember, mat_ember, smooth_angle_deg=50.0, uv_mode="box", uv_scale=4.0)


# ==============================================================================
# 2. FORT SHOCK COIL (targetHeight: 2.25, <= 3,600 tris, <= 240 KB, <= 6 mats)
# ==============================================================================


def build_fort_shock_coil(bpy: Any) -> None:
    """Heavy industrial 2.25m military Tesla shock-coil pylon: bolted chamfered concrete
    plinth, armored olive-drab generator housing, hazard-yellow HV plates, steel lattice
    pylon core, ribbed pale-ceramic insulator stack, copper coil windings & busbar rings,
    and crowned brushed-steel discharge torus with brass/copper spark electrodes."""
    # 6 materials (strictly <= 6 budget)
    conc_alb, _, conc_bump = pbr.gen_concrete_grime_maps(size=256, seed=220, mud_base=0.52)
    mat_concrete = pbr.make_pbr_textured_material(
        "CoilConcretePlinth",
        conc_alb,
        bump_map=conc_bump,
        bump_strength=0.38,
        metallic=0.03,
        roughness=0.88,
        jpeg_quality=72,
    )
    olive_alb, _, _ = pbr.gen_painted_armor_maps(
        size=256, seed=221, base=(0.22, 0.26, 0.16), mud_bottom=0.35, scratches=0.40
    )
    mat_olive = pbr.make_pbr_textured_material(
        "CoilOliveHousing",
        olive_alb,
        metallic=0.24,
        roughness=0.58,
        jpeg_quality=72,
    )
    steel_alb, _, _ = pbr.gen_brushed_metal_maps(
        size=256, seed=222, base=(0.18, 0.21, 0.25), wear=0.48, rust=0.26
    )
    mat_steel = pbr.make_pbr_textured_material(
        "CoilSteelFrame",
        steel_alb,
        metallic=0.82,
        roughness=0.36,
        jpeg_quality=72,
    )
    cer_alb, _ = gen_ceramic_insulator_maps(size=256, seed=223)
    mat_ceramic = pbr.make_pbr_textured_material(
        "CoilCeramicInsulator",
        cer_alb,
        metallic=0.04,
        roughness=0.26,
        jpeg_quality=72,
    )
    cop_alb, _ = gen_copper_coil_maps(size=256, seed=224)
    mat_copper = pbr.make_pbr_textured_material(
        "CoilCopperBusbar",
        cop_alb,
        metallic=0.90,
        roughness=0.28,
        jpeg_quality=72,
    )
    haz_alb, _ = gen_hazard_chevron_maps(size=256, seed=225)
    mat_hazard = pbr.make_pbr_textured_material(
        "CoilHazardCasing",
        haz_alb,
        metallic=0.18,
        roughness=0.46,
        jpeg_quality=72,
    )

    # --- 1. Heavy Chamfered Octagonal Concrete Generator Plinth (z = 0.00..0.30) ---
    bm_conc = bmesh.new()
    plinth_profile = [
        (0.00, 0.64),
        (0.18, 0.62),
        (0.28, 0.54),
        (0.30, 0.50),
    ]
    add_lathe_z(bm_conc, plinth_profile, segments=8, cap_bottom=True, cap_top=True)
    # 4 corner poured concrete anchor blocks
    for k in range(4):
        ang = math.radians(45.0 + k * 90.0)
        add_box(
            bm_conc,
            (0.24, 0.24, 0.18),
            (math.cos(ang) * 0.50, math.sin(ang) * 0.50, 0.09),
            (0.0, 0.0, ang),
            bevel=0.018,
        )
    new_mesh_object(
        bpy, "CoilConcreteBase", bm_conc, mat_concrete, smooth_angle_deg=36.0, uv_mode="box", uv_scale=1.1
    )

    # --- 2. Armored Military Olive-Drab Generator Pedestal & Transformer Box (z = 0.26..0.72) ---
    bm_olive = bmesh.new()
    # Main octagonal transformer plinth housing
    add_lathe_z(
        bm_olive,
        [(0.28, 0.44), (0.32, 0.46), (0.62, 0.42), (0.68, 0.36)],
        segments=8,
        cap_bottom=True,
        cap_top=True,
    )
    # 4 heavy angled armored buttress fins anchoring the housing to the concrete plinth
    for k in range(4):
        ang = math.radians(45.0 + k * 90.0)
        ca, sa = math.cos(ang), math.sin(ang)
        add_box(
            bm_olive,
            (0.28, 0.09, 0.36),
            (ca * 0.42, sa * 0.42, 0.42),
            (0.0, 0.28, ang),
            bevel=0.012,
        )
    # Front (-Y) and rear (+Y) bolted high-voltage switchgear junction cabinets
    for sy in (-1.0, 1.0):
        add_box(bm_olive, (0.42, 0.16, 0.32), (0.0, sy * 0.42, 0.46), bevel=0.014)
    # Left & right cooling radiator housings
    for sx in (-1.0, 1.0):
        add_box(bm_olive, (0.14, 0.36, 0.28), (sx * 0.42, 0.0, 0.46), bevel=0.012)
    new_mesh_object(
        bpy, "CoilOliveGenerator", bm_olive, mat_olive, smooth_angle_deg=38.0, uv_mode="box", uv_scale=1.2
    )

    # --- 3. Weathered Hazard-Yellow High-Voltage Warning Casing Plates ---
    bm_haz = bmesh.new()
    for sy in (-1.0, 1.0):
        add_box(bm_haz, (0.34, 0.03, 0.16), (0.0, sy * 0.505, 0.48), bevel=0.004)
    for sx in (-1.0, 1.0):
        add_box(bm_haz, (0.03, 0.28, 0.12), (sx * 0.495, 0.0, 0.48), bevel=0.004)
    # Upper hazard collar band right below the primary copper coil
    add_ring_z(bm_haz, 0.24, 0.31, 0.67, 0.75, segments=12)
    new_mesh_object(
        bpy, "CoilHazardPlates", bm_haz, mat_hazard, smooth_angle_deg=36.0, uv_mode="box", uv_scale=2.2
    )

    # --- 4. Ribbed Pale Grey-White Ceramic HV Insulator Stack (z = 0.74..1.76) ---
    bm_cer = bmesh.new()
    # 6 bold high-voltage porcelain petticoat insulator sheds (crisp iconic silhouette!)
    cer_profile: list[tuple[float, float]] = [(0.74, 0.18)]
    shed_count = 6
    z0, z1 = 0.76, 1.74
    step = (z1 - z0) / shed_count
    for i in range(shed_count):
        zb = z0 + i * step
        taper = 1.0 - 0.22 * (i / max(1, shed_count - 1))
        r_core = 0.145 * taper
        r_shed = 0.260 * taper
        cer_profile.append((zb + step * 0.10, r_core))
        cer_profile.append((zb + step * 0.42, r_shed))
        cer_profile.append((zb + step * 0.84, r_core))
    cer_profile.append((1.78, 0.12))
    add_lathe_z(bm_cer, cer_profile, segments=12, cap_bottom=True, cap_top=True)
    new_mesh_object(
        bpy,
        "CoilCeramicStack",
        bm_cer,
        mat_ceramic,
        smooth_angle_deg=44.0,
        uv_mode="cylindrical",
        uv_axis="Z",
        uv_scale_u=1.0,
        uv_scale_v=1.0,
        uv_z_min=0.74,
        uv_z_max=1.78,
    )

    # --- 5. Heavy Copper Primary Coil Windings, Busbar Rings & Crown Electrodes ---
    bm_cop = bmesh.new()
    # Heavy helical primary copper coil wrapped around lower insulator stack (z = 0.80..1.20)
    coil_pts: list[tuple[float, float, float]] = []
    turns = 4.0
    steps = 30
    for i in range(steps + 1):
        t = i / steps
        ang = t * turns * 2.0 * math.pi
        r = 0.35 - 0.05 * t
        z = 0.80 + 0.40 * t
        coil_pts.append((math.cos(ang) * r, math.sin(ang) * r, z))
    add_tube_path(bm_cop, coil_pts, 0.022, segments=5, closed=False, cap_ends=True)

    # 3 heavy stepped copper busbar collector rings along the upper pylon
    for rz, rr in ((1.34, 0.295), (1.56, 0.275), (1.78, 0.245)):
        add_torus_z(bm_cop, major_r=rr, minor_r=0.026, center=(0.0, 0.0, rz), major_segs=12, minor_segs=5)

    # Twin heavy vertical copper busbar feed pipes connecting generator to primary & upper rings
    for sx in (-1.0, 1.0):
        bus_pts = [
            (sx * 0.34, 0.0, 0.62),
            (sx * 0.38, 0.0, 0.82),
            (sx * 0.34, 0.0, 1.34),
            (sx * 0.27, 0.0, 1.78),
        ]
        add_tube_path(bm_cop, bus_pts, 0.017, segments=5, closed=False, cap_ends=True)

    # 4 radial brass/copper spark-gap discharge electrodes jutting around the crown torus
    for k in range(4):
        ang = math.radians(k * 90.0)
        ca, sa = math.cos(ang), math.sin(ang)
        add_cylinder_between(
            bm_cop,
            (ca * 0.36, sa * 0.36, 2.02),
            (ca * 0.49, sa * 0.49, 2.02),
            0.028,
            0.012,
            segments=6,
        )
        add_icosphere(bm_cop, 0.028, (ca * 0.49, sa * 0.49, 2.02), subdivisions=1)

    # Central crown spire discharge electrode reaching EXACT z = 2.250m!
    add_cylinder_between(bm_cop, (0.0, 0.0, 2.11), (0.0, 0.0, 2.22), 0.038, 0.014, segments=6)
    add_icosphere(bm_cop, 0.030, (0.0, 0.0, 2.220), subdivisions=1)

    new_mesh_object(
        bpy, "CoilCopperWindings", bm_cop, mat_copper, smooth_angle_deg=42.0, uv_mode="box", uv_scale=2.2
    )

    # --- 6. Brushed Steel Lattice Pylon Struts, Anchor Bolts, Conduits & Toroidal Crown ---
    bm_steel = bmesh.new()
    # 4 heavy anchor bolts on concrete plinth corners
    for k in range(4):
        ang = math.radians(45.0 + k * 90.0)
        ca, sa = math.cos(ang), math.sin(ang)
        add_cylinder_between(
            bm_steel, (ca * 0.52, sa * 0.52, 0.17), (ca * 0.52, sa * 0.52, 0.24), 0.032, 0.028, segments=6
        )

    # Twin armored flexible power-cable conduits snaking from ground plinth into generator
    for sy in (-1.0, 1.0):
        cond_pts = [
            (0.28, sy * 0.54, 0.03),
            (0.32, sy * 0.52, 0.16),
            (0.24, sy * 0.46, 0.34),
            (0.16, sy * 0.42, 0.44),
        ]
        add_tube_path(bm_steel, cond_pts, 0.024, segments=5, closed=False, cap_ends=True)

    # 4 vertical lattice pylon structural steel corner posts with diagonal cross-braces
    post_angles = [math.radians(45.0 + k * 90.0) for k in range(4)]
    for i, ang in enumerate(post_angles):
        ca, sa = math.cos(ang), math.sin(ang)
        p_bot = (ca * 0.38, sa * 0.38, 0.64)
        p_top = (ca * 0.28, sa * 0.28, 1.84)
        add_cylinder_between(bm_steel, p_bot, p_top, 0.024, 0.018, segments=5)
        # Diagonal brace to next corner post at mid-stack
        ang_n = post_angles[(i + 1) % 4]
        cn, sn = math.cos(ang_n), math.sin(ang_n)
        add_cylinder_between(
            bm_steel,
            (ca * 0.36, sa * 0.36, 0.86),
            (cn * 0.31, sn * 0.31, 1.46),
            0.011,
            0.011,
            segments=4,
        )

    # Flared steel capacitor neck collar supporting the top-load discharge crown
    add_lathe_z(
        bm_steel,
        [(1.76, 0.16), (1.84, 0.26), (1.94, 0.24), (2.02, 0.16), (2.13, 0.12)],
        segments=12,
        cap_bottom=True,
        cap_top=True,
    )
    # Brushed steel toroidal crown capacitor (iconic Tesla top-load!)
    add_torus_z(bm_steel, major_r=0.33, minor_r=0.092, center=(0.0, 0.0, 2.02), major_segs=16, minor_segs=8)
    # 4 arched protective crown cage ribs cradling the torus from below to above
    for k in range(4):
        ang = math.radians(45.0 + k * 90.0)
        ca, sa = math.cos(ang), math.sin(ang)
        cage_arc = [
            (ca * 0.26, sa * 0.26, 1.82),
            (ca * 0.45, sa * 0.45, 1.94),
            (ca * 0.46, sa * 0.46, 2.08),
            (ca * 0.28, sa * 0.28, 2.16),
            (ca * 0.10, sa * 0.10, 2.15),
        ]
        add_tube_path(bm_steel, cage_arc, 0.013, segments=4, closed=False, cap_ends=True)

    new_mesh_object(
        bpy, "CoilSteelCrownAndLattice", bm_steel, mat_steel, smooth_angle_deg=40.0, uv_mode="box", uv_scale=1.6
    )


# ==============================================================================
# 3. FORT AUTO TURRET (targetHeight: 1.72, <= 3,800 tris, <= 260 KB, <= 6 mats)
#    Required exact articulated pivot: `TurretHead` at Blender (0.0, 0.0, 1.38)
# ==============================================================================


def build_fort_auto_turret(bpy: Any) -> None:
    """Automated 1.72m tactical military tripod sentry turret facing -Y:
      - `TurretBase` (root grounded at z=0, symmetric X & balanced Y recoil-spade leg)
      - `TurretHead` (child of TurretBase at exact (0.0, 0.0, 1.38) with twin perforated
        gunmetal barrels, side ammo box + brass feed belt, hazard stripe, and amber optic)
    """
    # 6 materials (strictly <= 6 budget)
    olive_alb, _, olive_bump = pbr.gen_painted_armor_maps(
        size=256, seed=231, base=(0.24, 0.28, 0.17), mud_bottom=0.30, scratches=0.42
    )
    mat_olive = pbr.make_pbr_textured_material(
        "SentryOliveArmor",
        olive_alb,
        bump_map=olive_bump,
        bump_strength=0.34,
        metallic=0.22,
        roughness=0.56,
        jpeg_quality=76,
    )
    steel_alb, _, steel_bump = pbr.gen_brushed_metal_maps(
        size=256, seed=232, base=(0.14, 0.16, 0.18), wear=0.46, rust=0.22
    )
    mat_steel = pbr.make_pbr_textured_material(
        "SentryDarkSteel",
        steel_alb,
        bump_map=steel_bump,
        bump_strength=0.30,
        metallic=0.78,
        roughness=0.42,
        jpeg_quality=76,
    )
    gun_alb, _, _ = pbr.gen_brushed_metal_maps(
        size=256, seed=233, base=(0.30, 0.33, 0.37), wear=0.50, rust=0.10
    )
    mat_gunmetal = pbr.make_pbr_textured_material(
        "SentryGunmetal",
        gun_alb,
        metallic=0.86,
        roughness=0.32,
        jpeg_quality=76,
    )
    haz_alb, _ = gen_hazard_chevron_maps(size=256, seed=234)
    mat_hazard = pbr.make_pbr_textured_material(
        "SentryHazardStripe",
        haz_alb,
        metallic=0.16,
        roughness=0.46,
        jpeg_quality=76,
    )
    mat_brass = make_material(bpy, "SentryBrassBelt", "#C89E38", roughness=0.28, metallic=0.88)
    mat_optic = make_material(
        bpy,
        "SentryOpticAmber",
        "#FFD448",
        roughness=0.12,
        metallic=0.0,
        emission_hex="#FFAE18",
        emission_strength=3.6,
    )

    # =========================================================================
    # 1. STATIC TRIPOD BASE (`TurretBase`, root at (0, 0, 0))
    #    Bounds balanced: x in [-0.70, +0.70], y in [-1.04 (barrels), +1.04 (rear spade)]
    # =========================================================================
    bm_base_steel = bmesh.new()
    bm_base_olive = bmesh.new()
    bm_base_gun = bmesh.new()
    bm_base_haz = bmesh.new()

    # 3 heavy hydraulic tripod legs: 2 splayed forward legs + 1 elongated rear recoil-spade leg
    leg_defs = [
        # (hub_pt, mid_pt, foot_pt, foot_yaw, is_rear_spade)
        ((-0.14, -0.10, 1.02), (-0.42, -0.28, 0.50), (-0.62, -0.44, 0.05), math.radians(-145.0), False),
        ((0.14, -0.10, 1.02), (0.42, -0.28, 0.50), (0.62, -0.44, 0.05), math.radians(-35.0), False),
        ((0.0, 0.14, 1.02), (0.0, 0.56, 0.50), (0.0, 0.94, 0.05), math.radians(90.0), True),
    ]
    for hub_pt, mid_pt, foot_pt, fyaw, is_rear in leg_defs:
        # Upper heavy tubular steel hydraulic sleeve
        add_cylinder_between(bm_base_steel, hub_pt, mid_pt, 0.056, 0.048, segments=8)
        # Locking collar clamp at mid-leg
        add_cylinder_between(
            bm_base_olive,
            tuple(Vector(mid_pt).lerp(Vector(hub_pt), 0.14)),
            tuple(Vector(mid_pt).lerp(Vector(foot_pt), 0.10)),
            0.064,
            0.060,
            segments=8,
        )
        # Telescoping brushed gunmetal inner hydraulic rod
        add_cylinder_between(bm_base_gun, mid_pt, foot_pt, 0.036, 0.034, segments=8)
        # Spiked heavy footpad grounded flush at z = 0.00!
        fx, fy, _ = foot_pt
        if is_rear:
            # Wide braced recoil spade reaching exact y = +1.04 to balance front barrels at y = -1.04!
            add_box(bm_base_steel, (0.24, 0.20, 0.045), (fx, fy, 0.0225), bevel=0.008)
            add_box(bm_base_steel, (0.26, 0.045, 0.11), (fx, 1.0175, 0.055), bevel=0.006)
        else:
            add_box(bm_base_steel, (0.16, 0.16, 0.045), (fx, fy, 0.0225), (0.0, 0.0, fyaw), bevel=0.008)
            # Ground anchor claw spikes flush with z = 0.00
            add_box(
                bm_base_steel,
                (0.05, 0.10, 0.07),
                (fx + (-0.055 if fx < 0 else 0.055), fy - 0.035, 0.035),
                (0.0, 0.0, fyaw),
            )
        # Stabilizer spreader strut linking mid-leg back to central battery core
        add_cylinder_between(bm_base_steel, mid_pt, (0.0, 0.0, 0.56), 0.022, 0.022, segments=6)

    # Central hanging armored battery / capacitor pack beneath tripod hub (z = 0.44..0.94)
    add_box(bm_base_olive, (0.34, 0.34, 0.42), (0.0, 0.0, 0.68), bevel=0.024)
    # Protective steel battery cage bars & underside skid plate
    add_box(bm_base_steel, (0.38, 0.38, 0.04), (0.0, 0.0, 0.46), bevel=0.008)
    for sx in (-0.175, 0.175):
        add_box(bm_base_steel, (0.03, 0.28, 0.34), (sx, 0.0, 0.68))
    # Armored power umbilical cable looping from battery pack into azimuth servo pedestal
    cable_pts = [
        (0.16, 0.14, 0.72),
        (0.24, 0.16, 0.88),
        (0.24, 0.10, 1.06),
        (0.18, 0.04, 1.18),
    ]
    add_tube_path(bm_base_steel, cable_pts, 0.018, segments=6)

    # Heavy olive-drab azimuth servo pedestal (z = 0.90..1.31)
    add_lathe_z(
        bm_base_olive,
        [(0.88, 0.25), (0.98, 0.27), (1.22, 0.23), (1.30, 0.21)],
        segments=14,
        cap_bottom=True,
        cap_top=True,
    )
    # Caution stripe collar on servo hub
    add_ring_z(bm_base_haz, 0.225, 0.245, 1.14, 1.22, segments=14)
    # Precision gunmetal slewing-bearing swivel ring terminating at EXACT z = 1.38!
    add_lathe_z(
        bm_base_gun,
        [(1.29, 0.225), (1.33, 0.238), (1.36, 0.222), (1.38, 0.205)],
        segments=16,
        cap_bottom=True,
        cap_top=True,
    )

    pbr.apply_box_uvs(bm_base_steel, scale=1.4)
    pbr.apply_box_uvs(bm_base_olive, scale=1.4)
    pbr.apply_box_uvs(bm_base_gun, scale=1.8)
    pbr.apply_box_uvs(bm_base_haz, scale=2.4)

    base_builder = MultiMatBMesh()
    base_builder.merge_bm(bm_base_steel, mat_steel, smooth=True)
    base_builder.merge_bm(bm_base_olive, mat_olive, smooth=True)
    base_builder.merge_bm(bm_base_gun, mat_gunmetal, smooth=True)
    base_builder.merge_bm(bm_base_haz, mat_hazard, smooth=True)
    base_obj = base_builder.build_object(
        bpy, "TurretBase", location=(0.0, 0.0, 0.0), parent=None, split_angle_deg=38.0
    )

    # =========================================================================
    # 2. ARTICULATED ROTATING `TurretHead` (child of TurretBase at (0, 0, 1.38)!)
    #    Local Z runs from 0.00 (swivel ring) to +0.34 (sensor hood top => world z = 1.72!)
    #    Local Y extends forward to -1.04 (barrel flash-hider tips)
    # =========================================================================
    bm_head_olive = bmesh.new()
    bm_head_steel = bmesh.new()
    bm_head_gun = bmesh.new()
    bm_head_haz = bmesh.new()
    bm_head_brass = bmesh.new()
    bm_head_optic = bmesh.new()

    # Swivel yoke baseplate & side elevation trunnion cheeks
    add_cylinder_between(bm_head_steel, (0.0, 0.0, 0.0), (0.0, 0.0, 0.055), 0.195, 0.185, segments=14)
    for sx in (-0.215, 0.215):
        add_box(bm_head_steel, (0.048, 0.24, 0.18), (sx, 0.02, 0.08), bevel=0.008)
        add_cylinder_between(
            bm_head_gun, (sx - 0.03, 0.02, 0.12), (sx + 0.03, 0.02, 0.12), 0.034, 0.034, segments=8
        )

    # Armored chamfered olive-drab twin-gun sentry receiver housing
    add_box(bm_head_olive, (0.40, 0.68, 0.26), (0.0, -0.02, 0.08), bevel=0.024)
    # Sloped rear counterweight servo pack & armored top deck plate
    add_box(bm_head_olive, (0.34, 0.22, 0.22), (0.0, 0.36, 0.07), bevel=0.018)
    add_box(bm_head_steel, (0.32, 0.56, 0.04), (0.0, -0.04, 0.21), bevel=0.008)
    # Front armored face collar plate framing twin barrels
    add_box(bm_head_steel, (0.36, 0.08, 0.22), (0.0, -0.37, 0.06), bevel=0.012)
    # Rear cooling heatsink fins
    for fx in (-0.10, -0.04, 0.04, 0.10):
        add_box(bm_head_steel, (0.018, 0.06, 0.16), (fx, 0.47, 0.07))

    # Bold high-contrast hazard-yellow caution stripe panels along both flanks
    for sx in (-0.202, 0.202):
        add_box(bm_head_haz, (0.016, 0.36, 0.078), (sx, 0.04, 0.11), bevel=0.003)
    add_box(bm_head_haz, (0.30, 0.016, 0.070), (0.0, 0.472, 0.145))

    # Side-mounted armored olive ammo drum/box on +X flank + arched brass cartridge feed belt
    add_box(bm_head_olive, (0.18, 0.30, 0.24), (0.31, 0.00, 0.02), bevel=0.016)
    add_box(bm_head_steel, (0.20, 0.24, 0.036), (0.31, 0.00, 0.14), bevel=0.006)
    add_box(bm_head_steel, (0.03, 0.22, 0.06), (0.405, 0.00, 0.02))
    # Linked brass cartridge belt feeding from ammo box into receiver top-side chute
    for bi in range(6):
        t = bi / 5.0
        bx = 0.28 - 0.10 * t
        bz = 0.14 + 0.04 * math.sin(t * math.pi)
        add_box(bm_head_brass, (0.022, 0.16, 0.024), (bx, -0.02, bz), (0.0, 0.35 * (0.5 - t), 0.0))
    # Individual brass cartridge rounds peeking along the chute edge
    for cy in (-0.08, -0.04, 0.00, 0.04):
        add_cylinder_between(bm_head_brass, (0.18, cy, 0.16), (0.29, cy, 0.15), 0.012, 0.010, segments=6)

    # Twin heavy perforated gunmetal barrels (x = ±0.10, local z = 0.00, tips at exact y = -1.04!)
    for bx in (-0.10, 0.10):
        # Heavy perforated outer cooling jacket (y = -0.36..-0.70)
        add_cylinder_between(bm_head_steel, (bx, -0.36, 0.00), (bx, -0.70, 0.00), 0.056, 0.052, segments=10)
        # Raised ventilated cooling rings along jacket
        for ry in (-0.42, -0.52, -0.62, -0.69):
            add_cylinder_between(bm_head_gun, (bx, ry, 0.00), (bx, ry - 0.022, 0.00), 0.061, 0.061, segments=10)
        # Heavy machined gunmetal barrel extending forward to -0.96
        add_cylinder_between(bm_head_gun, (bx, -0.68, 0.00), (bx, -0.96, 0.00), 0.034, 0.030, segments=10)
        # Fluted heavy flash hider / muzzle brake reaching exact y = -1.04!
        add_cylinder_between(bm_head_steel, (bx, -0.95, 0.00), (bx, -1.04, 0.00), 0.044, 0.040, segments=8)
        add_cylinder_between(bm_head_gun, (bx, -1.02, 0.00), (bx, -1.04, 0.00), 0.046, 0.038, segments=8)
    # Cross-clamp yoke bracing both cooling jackets together
    add_box(bm_head_steel, (0.26, 0.06, 0.09), (0.0, -0.64, 0.00), bevel=0.008)

    # Top-mounted armored optical targeting sensor pod (peaking at exact local z = +0.34 -> world 1.72!)
    add_box(bm_head_steel, (0.20, 0.24, 0.12), (0.0, -0.14, 0.27), bevel=0.014)
    # Protective upper visor lip peaking at exact local z = +0.340
    add_box(bm_head_olive, (0.22, 0.28, 0.032), (0.0, -0.16, 0.324), bevel=0.006)
    # Circular glowing amber targeting optic lens facing -Y
    add_cylinder_between(bm_head_steel, (0.0, -0.24, 0.265), (0.0, -0.285, 0.265), 0.056, 0.052, segments=12)
    add_cylinder_between(bm_head_optic, (0.0, -0.275, 0.265), (0.0, -0.296, 0.265), 0.044, 0.038, segments=12)
    # Secondary side laser rangefinder diode
    add_cylinder_between(bm_head_optic, (0.072, -0.25, 0.265), (0.072, -0.282, 0.265), 0.018, 0.016, segments=8)
    # Short rear tactical telemetry stub antenna (below 0.34 cap)
    add_cylinder_between(bm_head_steel, (-0.11, 0.22, 0.20), (-0.11, 0.24, 0.335), 0.010, 0.005, segments=6)

    pbr.apply_box_uvs(bm_head_olive, scale=1.6)
    pbr.apply_box_uvs(bm_head_steel, scale=1.8)
    pbr.apply_box_uvs(bm_head_gun, scale=2.2)
    pbr.apply_box_uvs(bm_head_haz, scale=2.8)
    pbr.apply_box_uvs(bm_head_brass, scale=3.0)
    pbr.apply_box_uvs(bm_head_optic, scale=3.0)

    head_builder = MultiMatBMesh()
    head_builder.merge_bm(bm_head_olive, mat_olive, smooth=True)
    head_builder.merge_bm(bm_head_steel, mat_steel, smooth=True)
    head_builder.merge_bm(bm_head_gun, mat_gunmetal, smooth=True)
    head_builder.merge_bm(bm_head_haz, mat_hazard, smooth=True)
    head_builder.merge_bm(bm_head_brass, mat_brass, smooth=True)
    head_builder.merge_bm(bm_head_optic, mat_optic, smooth=True)
    head_builder.build_object(
        bpy,
        "TurretHead",
        location=(0.0, 0.0, 1.38),
        parent=base_obj,
        split_angle_deg=38.0,
    )


# ==============================================================================
# 4. FORT BARBED WIRE (targetMaxExtent: 3.8, <= 3,200 tris, <= 220 KB, <= 5 mats)
# ==============================================================================


def build_fort_barbed_wire(bpy: Any) -> None:
    """Fortified 3.80m wide military concertina barricade: 3 weathered rusted steel
    Czech-hedgehog X-frames bolted to mud-caked base timber skids & crossbeam, wrapped
    in 3 dense interlocking jagged helical galvanized razor-wire coils studded with barbs."""
    # 5 materials (strictly <= 5 budget)
    rust_alb, _, rust_bump = pbr.gen_brushed_metal_maps(
        size=256, seed=241, base=(0.24, 0.16, 0.12), wear=0.36, rust=0.72
    )
    mat_rust = pbr.make_pbr_textured_material(
        "WireRustedSteel",
        rust_alb,
        bump_map=rust_bump,
        bump_strength=0.38,
        metallic=0.68,
        roughness=0.62,
        jpeg_quality=76,
    )
    timber_base, _, timber_bump = pbr.gen_bark_maps(size=256, seed=242, moss=0.22)
    timber_alb = np.clip(timber_base * np.array([0.85, 0.78, 0.70], dtype=np.float32)[None, None, :], 0.0, 1.0)
    mat_timber = pbr.make_pbr_textured_material(
        "WireMudTimber",
        timber_alb,
        bump_map=timber_bump,
        bump_strength=0.40,
        metallic=0.02,
        roughness=0.90,
        jpeg_quality=76,
    )
    hw_alb, _, _ = pbr.gen_brushed_metal_maps(
        size=256, seed=243, base=(0.15, 0.17, 0.19), wear=0.48, rust=0.36
    )
    mat_hardware = pbr.make_pbr_textured_material(
        "WireBoltedHardware",
        hw_alb,
        metallic=0.78,
        roughness=0.46,
        jpeg_quality=76,
    )
    razor_alb, _, _ = pbr.gen_brushed_metal_maps(
        size=256, seed=244, base=(0.60, 0.66, 0.72), wear=0.68, rust=0.16
    )
    mat_razor = pbr.make_pbr_textured_material(
        "WireConcertinaRazor",
        razor_alb,
        metallic=0.88,
        roughness=0.28,
        jpeg_quality=76,
    )
    mat_tag = make_material(bpy, "WireDangerTag", "#B8341C", roughness=0.56, metallic=0.18)

    # --- 1. Three Weathered Rusted Steel Czech-Hedgehog X-Frame Stakes ---
    bm_rust = bmesh.new()
    frame_xs = (-1.58, 0.0, 1.58)
    for fx in frame_xs:
        for tilt in (-0.54, 0.54):
            # Heavy angle-iron / I-beam stake crossing at z = 0.54, grounded cleanly at z = 0.0
            add_box(bm_rust, (0.095, 0.095, 1.24), (fx, 0.0, 0.54), (tilt, 0.0, 0.0), bevel=0.006)
            # Side flange rib giving crisp steel L-beam silhouette
            add_box(bm_rust, (0.125, 0.028, 1.20), (fx, 0.0, 0.54), (tilt, 0.0, 0.0))
        # Diamond gusset plates sandwiching the X-intersection
        for gx in (-0.068, 0.068):
            add_box(bm_rust, (0.024, 0.24, 0.24), (fx + gx, 0.0, 0.54), (math.pi * 0.25, 0.0, 0.0))
        # Diagonal steel anchor stakes driven into the mud at front & rear feet
        for sy in (-1.0, 1.0):
            add_cylinder_between(
                bm_rust, (fx, sy * 0.54, 0.0), (fx, sy * 0.44, 0.22), 0.026, 0.022, segments=6
            )
    new_mesh_object(
        bpy, "BarbedWireHedgehogFrames", bm_rust, mat_rust, smooth_angle_deg=36.0, uv_mode="box", uv_scale=1.2
    )

    # --- 2. Mud-Caked Heavy Base Timber Skids & Central Crossbeam (exact 3.80m width!) ---
    bm_timber = bmesh.new()
    # Central horizontal rough-hewn timber spine spanning x in [-1.90, +1.90] (exact 3.80m!)
    add_box(bm_timber, (3.80, 0.13, 0.13), (0.0, 0.0, 0.58), bevel=0.012)
    # Twin mud-caked heavy ground timber skids stabilizing the X-frame feet at z = 0.0..0.11
    for sy in (-0.48, 0.48):
        add_box(bm_timber, (3.54, 0.16, 0.11), (0.0, sy, 0.055), bevel=0.012)
    new_mesh_object(
        bpy, "BarbedWireMudTimbers", bm_timber, mat_timber, smooth_angle_deg=42.0, uv_mode="box", uv_scale=0.9
    )

    # --- 3. Bolted Steel U-Brackets, Spine Rod & Wire-Tie Clamps ---
    bm_hw = bmesh.new()
    for fx in frame_xs:
        # Heavy U-strap bolting central timber spine to X-frame saddle
        add_box(bm_hw, (0.14, 0.17, 0.17), (fx, 0.0, 0.58), bevel=0.008)
        for sy in (-0.48, 0.48):
            add_box(bm_hw, (0.15, 0.20, 0.13), (fx, sy, 0.065), bevel=0.006)
        # Central pivot hex bolt through the X-gusset
        add_cylinder_between(bm_hw, (fx - 0.10, 0.0, 0.54), (fx + 0.10, 0.0, 0.54), 0.024, 0.024, segments=6)
    # Lower horizontal steel bracing rod tying the 3 frames together
    add_cylinder_between(bm_hw, (-1.66, 0.0, 0.22), (1.66, 0.0, 0.22), 0.020, 0.020, segments=6)
    new_mesh_object(
        bpy, "BarbedWireBoltedHardware", bm_hw, mat_hardware, smooth_angle_deg=36.0, uv_mode="box", uv_scale=1.8
    )

    # --- 4. Dense Interlocking Jagged Helical Concertina Razor-Wire Coils (0 torus rings!) ---
    bm_razor = bmesh.new()
    # 3 staggered interlocking helical concertina rolls with sharp triangular razor barbs
    add_concertina_helix(
        bm_razor,
        (-1.78, -0.24, 0.36),
        (1.78, -0.24, 0.36),
        coil_radius=0.27,
        wire_radius=0.0135,
        turns=6.5,
        samples_per_turn=7,
        tube_segments=3,
        phase_offset=0.2,
        wobble_amp=0.10,
        barb_count=14,
        barb_len=0.066,
    )
    add_concertina_helix(
        bm_razor,
        (-1.78, 0.24, 0.36),
        (1.78, 0.24, 0.36),
        coil_radius=0.27,
        wire_radius=0.0135,
        turns=6.5,
        samples_per_turn=7,
        tube_segments=3,
        phase_offset=1.9,
        wobble_amp=0.10,
        barb_count=14,
        barb_len=0.066,
    )
    add_concertina_helix(
        bm_razor,
        (-1.76, 0.0, 0.78),
        (1.76, 0.0, 0.78),
        coil_radius=0.33,
        wire_radius=0.0145,
        turns=7.5,
        samples_per_turn=7,
        tube_segments=3,
        phase_offset=0.9,
        wobble_amp=0.11,
        barb_count=18,
        barb_len=0.072,
    )
    # 2 taut horizontal concertina anchor guide strands
    for sy, sz in ((-0.44, 0.56), (0.44, 0.56)):
        add_cylinder_between(bm_razor, (-1.82, sy, sz), (1.82, sy, sz), 0.0085, 0.0085, segments=4)
    new_mesh_object(
        bpy, "BarbedWireConcertinaCoils", bm_razor, mat_razor, smooth_angle_deg=None, uv_mode="box", uv_scale=2.6
    )

    # --- 5. Weathered Red/Orange Warning Tags Wired to Outer Trestles ---
    bm_tag = bmesh.new()
    for sx in (-1.0, 1.0):
        add_box(bm_tag, (0.20, 0.014, 0.14), (sx * 1.18, -0.34, 0.78), (-0.18, 0.0, sx * 0.14), bevel=0.002)
    new_mesh_object(bpy, "BarbedWireWarningTags", bm_tag, mat_tag, smooth_angle_deg=35.0, uv_mode="box", uv_scale=3.0)


# ==============================================================================
# 5. MAVERICK ROOF HMG TURRET (pivot: preserve, targetMaxExtent: 1.95,
#    <= 4,200 tris, <= 280 KB, <= 6 mats)
#    Exact articulated hierarchy & local origins (Blender Z-up, facing -Y):
#      - TurretYaw   at (0.0, 0.0, 0.0)
#      - TurretPitch at (0.0, 0.0, 0.18)    [parent: TurretYaw]
#      - BarrelL     at (0.085, -0.78, 0.04) [parent: TurretPitch]
#      - BarrelR     at (-0.085, -0.78, 0.04) [parent: TurretPitch]
# ==============================================================================


def build_maverick_hmg_turret(bpy: Any) -> None:
    """Maverick 4x4 roof-mounted twin .50-cal armored HMG cupola turret facing -Y,
    matching maverick-truck.glb's olive-drab armor & weathered brushed gunmetal palette.
    Total Y-extent is authored to exact 1.950m (+0.48 cupola rear to -1.47 muzzle tip)
    so targetMaxExtent=1.95 yields scale_factor=1.0 and preserves exact pivot offsets."""
    # 6 materials (strictly <= 6 budget) matched verbatim to maverick_truck.py palette!
    olive_alb, _, olive_bump = pbr.gen_painted_armor_maps(
        size=256, seed=251, base=(0.24, 0.28, 0.17), mud_bottom=0.22, scratches=0.44
    )
    mat_olive = pbr.make_pbr_textured_material(
        "HmgOliveArmor",
        olive_alb,
        bump_map=olive_bump,
        bump_strength=0.35,
        metallic=0.18,
        roughness=0.56,
        jpeg_quality=76,
    )
    trim_alb, _, _ = pbr.gen_painted_armor_maps(
        size=256, seed=252, base=(0.16, 0.19, 0.11), mud_bottom=0.26, scratches=0.34
    )
    mat_olive_dark = pbr.make_pbr_textured_material(
        "HmgOliveDarkTrim",
        trim_alb,
        metallic=0.20,
        roughness=0.62,
        jpeg_quality=76,
    )
    steel_alb, _, steel_bump = pbr.gen_brushed_metal_maps(
        size=256, seed=253, base=(0.14, 0.15, 0.17), wear=0.46, rust=0.20
    )
    mat_steel = pbr.make_pbr_textured_material(
        "HmgDarkSteel",
        steel_alb,
        bump_map=steel_bump,
        bump_strength=0.30,
        metallic=0.76,
        roughness=0.44,
        jpeg_quality=76,
    )
    gun_alb, _, _ = pbr.gen_brushed_metal_maps(
        size=256, seed=254, base=(0.30, 0.34, 0.38), wear=0.52, rust=0.12
    )
    mat_gunmetal = pbr.make_pbr_textured_material(
        "HmgBrushedGunmetal",
        gun_alb,
        metallic=0.84,
        roughness=0.34,
        jpeg_quality=76,
    )
    mat_brass = make_material(bpy, "HmgBrassAmmoBelt", "#C89E38", roughness=0.26, metallic=0.90)
    mat_rubber = make_material(bpy, "HmgSpadeGripRubber", "#1A1D21", roughness=0.84, metallic=0.04)

    # =========================================================================
    # 1. `TurretYaw` (Root at (0, 0, 0): cupola swivel ring + beveled blast shield)
    #    Rearmost cupola ring vertex at y = +0.480!
    # =========================================================================
    bm_yaw_olive = bmesh.new()
    bm_yaw_dark = bmesh.new()
    bm_yaw_steel = bmesh.new()
    bm_yaw_gun = bmesh.new()

    # Heavy toothed cupola swivel ring seated cleanly onto Maverick's roof collar (r = 0.48 -> exact y_max = +0.480!)
    add_ring_z(bm_yaw_steel, 0.34, 0.48, -0.09, 0.04, segments=24)
    add_ring_z(bm_yaw_gun, 0.38, 0.45, 0.04, 0.07, segments=24)
    # 8 perimeter turret ring locking bolts
    for k in range(8):
        ang = (2.0 * math.pi * k) / 8.0
        add_cylinder_between(
            bm_yaw_gun,
            (math.cos(ang) * 0.43, math.sin(ang) * 0.43, 0.065),
            (math.cos(ang) * 0.43, math.sin(ang) * 0.43, 0.095),
            0.016,
            0.015,
            segments=6,
        )

    # Twin armored side trunnion stanchions rising to support TurretPitch at (0, 0, 0.18)
    for sx in (-0.23, 0.23):
        add_box(bm_yaw_steel, (0.055, 0.22, 0.24), (sx, 0.0, 0.12), bevel=0.008)
        add_cylinder_between(
            bm_yaw_gun, (sx - 0.036, 0.0, 0.18), (sx + 0.036, 0.0, 0.18), 0.038, 0.038, segments=10
        )
        # Stanchion triangular base brace onto cupola ring
        add_box(bm_yaw_dark, (0.05, 0.18, 0.12), (sx, 0.10, 0.07), (0.35, 0.0, 0.0))

    # --- Beveled Olive-Drab Armored Gunner Blast Shield with Open Gun Port & Viewing Slit ---
    # Lower apron plate beneath firing port (x in [-0.40, +0.40], z = 0.02..0.13)
    add_box(bm_yaw_olive, (0.80, 0.075, 0.12), (0.0, -0.39, 0.07), (0.18, 0.0, 0.0), bevel=0.014)
    # Left & right main armored shield torso plates flanking the central twin-barrel firing slot!
    for sx in (-1.0, 1.0):
        add_box(bm_yaw_olive, (0.21, 0.075, 0.26), (sx * 0.295, -0.365, 0.23), (0.18, 0.0, 0.0), bevel=0.014)
        # Vertical armored window-slit mullion pillars bridging lower shield to brow visor
        add_box(bm_yaw_dark, (0.055, 0.070, 0.12), (sx * 0.34, -0.335, 0.39), (0.16, 0.0, 0.0), bevel=0.008)
        # Inner steel backing reinforcement rib framing the central gun port
        add_box(bm_yaw_steel, (0.032, 0.060, 0.32), (sx * 0.195, -0.345, 0.26), (0.18, 0.0, 0.0))

    # Heavy angled upper armored brow visor plate (forming the horizontal viewing/firing slit at z=0.35..0.42!)
    add_box(bm_yaw_olive, (0.80, 0.078, 0.115), (0.0, -0.325, 0.465), (0.20, 0.0, 0.0), bevel=0.014)
    # Top rain/shrapnel deflection lip on brow
    add_box(bm_yaw_dark, (0.76, 0.12, 0.032), (0.0, -0.275, 0.525), (0.08, 0.0, 0.0), bevel=0.006)

    # Left & right angled flanking armored cheek plates shielding gunner's sides
    for sx in (-1.0, 1.0):
        add_box(
            bm_yaw_olive,
            (0.32, 0.072, 0.44),
            (sx * 0.48, -0.24, 0.26),
            (0.14, 0.0, -sx * 0.58),
            bevel=0.014,
        )
        # Bolted steel corner gusset strap tying front shield to angled cheek wing
        add_box(
            bm_yaw_steel,
            (0.06, 0.06, 0.40),
            (sx * 0.39, -0.34, 0.26),
            (0.16, 0.0, -sx * 0.28),
        )
        # Side grab rail / utility rack bar on outer cheek plate
        add_cylinder_between(
            bm_yaw_gun,
            (sx * 0.56, -0.14, 0.34),
            (sx * 0.48, -0.28, 0.34),
            0.012,
            0.012,
            segments=6,
        )

    # Rear low gunner backrest / cupola grab bar staying strictly inside y <= +0.46
    bar_pts = [
        (-0.34, 0.28, 0.06),
        (-0.34, 0.30, 0.20),
        (-0.20, 0.42, 0.22),
        (0.20, 0.42, 0.22),
        (0.34, 0.30, 0.20),
        (0.34, 0.28, 0.06),
    ]
    add_tube_path(bm_yaw_steel, bar_pts, 0.016, segments=6)

    pbr.apply_box_uvs(bm_yaw_olive, scale=1.35)
    pbr.apply_box_uvs(bm_yaw_dark, scale=1.5)
    pbr.apply_box_uvs(bm_yaw_steel, scale=1.8)
    pbr.apply_box_uvs(bm_yaw_gun, scale=2.2)

    yaw_builder = MultiMatBMesh()
    yaw_builder.merge_bm(bm_yaw_olive, mat_olive, smooth=True)
    yaw_builder.merge_bm(bm_yaw_dark, mat_olive_dark, smooth=True)
    yaw_builder.merge_bm(bm_yaw_steel, mat_steel, smooth=True)
    yaw_builder.merge_bm(bm_yaw_gun, mat_gunmetal, smooth=True)
    yaw_obj = yaw_builder.build_object(
        bpy, "TurretYaw", location=(0.0, 0.0, 0.0), parent=None, split_angle_deg=38.0
    )

    # =========================================================================
    # 2. `TurretPitch` (Child of TurretYaw at exact (0.0, 0.0, 0.18))
    #    Twin .50-cal breech, dual linked olive ammo boxes & brass belt chutes,
    #    perforated cooling jackets, optical ring sight, and twin spade grips!
    # =========================================================================
    bm_p_olive = bmesh.new()
    bm_p_dark = bmesh.new()
    bm_p_steel = bmesh.new()
    bm_p_gun = bmesh.new()
    bm_p_brass = bmesh.new()
    bm_p_rubber = bmesh.new()

    # Heavy central cradle trunnion block & twin .50-cal rectangular receiver breeches
    add_box(bm_p_steel, (0.36, 0.62, 0.22), (0.0, -0.10, 0.02), bevel=0.018)
    # Distinct twin top-cover feed decks & bolt-carrier ribs for left/right barrels
    for bx in (-0.085, 0.085):
        add_box(bm_p_dark, (0.135, 0.56, 0.048), (bx, -0.10, 0.145), bevel=0.008)
        # Side charging handle knobs
        sx = 1.0 if bx > 0 else -1.0
        add_cylinder_between(bm_p_gun, (bx + sx * 0.08, 0.04, 0.06), (bx + sx * 0.14, 0.04, 0.06), 0.014, 0.012, segments=6)
        add_cylinder_between(bm_p_gun, (bx + sx * 0.14, 0.01, 0.06), (bx + sx * 0.14, 0.07, 0.06), 0.018, 0.018, segments=6)
        # Underside brass spent-casing ejection chute nozzles
        add_box(bm_p_steel, (0.09, 0.14, 0.06), (bx, -0.06, -0.11))

    # Top-mounted heavy military spider-web anti-aircraft / reflex ring sight
    add_box(bm_p_steel, (0.04, 0.12, 0.08), (0.0, -0.14, 0.20), bevel=0.005)
    sight_pts = []
    for s in range(12):
        a = (2.0 * math.pi * s) / 12.0
        sight_pts.append((math.cos(a) * 0.062, -0.18, 0.28 + math.sin(a) * 0.062))
    add_tube_path(bm_p_gun, sight_pts, 0.0075, segments=5, closed=True)
    # Crosshair stadia wires inside sight ring
    add_cylinder_between(bm_p_gun, (-0.056, -0.18, 0.28), (0.056, -0.18, 0.28), 0.004, 0.004, segments=4)
    add_cylinder_between(bm_p_gun, (0.0, -0.18, 0.224), (0.0, -0.18, 0.336), 0.004, 0.004, segments=4)

    # Dual linked olive-drab .50-cal ammo boxes mounted left & right of breech + brass belt chutes!
    for sx in (-1.0, 1.0):
        ax = sx * 0.31
        # Armored olive ammo can body (slightly larger primary drum/box on -X -> Babylon +X)
        box_w = 0.22 if sx < 0 else 0.19
        add_box(bm_p_olive, (box_w, 0.36, 0.26), (ax, -0.10, -0.01), bevel=0.016)
        # Dark olive hinged lid & stamped reinforcement ribs
        add_box(bm_p_dark, (box_w + 0.018, 0.38, 0.036), (ax, -0.10, 0.125), bevel=0.006)
        for ry in (-0.20, -0.10, 0.00):
            add_box(bm_p_dark, (0.018, 0.032, 0.18), (ax + sx * (box_w * 0.5 + 0.006), ry, -0.01))
        # Steel mounting cradle arm bolting ammo box to receiver
        add_box(bm_p_steel, (0.14, 0.24, 0.04), (sx * 0.22, -0.10, -0.12), bevel=0.006)
        # Angled steel/brass feed chute housing & visible linked brass .50-cal belt!
        add_box(
            bm_p_brass,
            (0.14, 0.20, 0.052),
            (sx * 0.195, -0.10, 0.088),
            (0.0, sx * 0.26, 0.0),
            bevel=0.006,
        )
        # Individual gleaming brass cartridge shells arranged across the belt feed chute
        for cy in (-0.16, -0.12, -0.08, -0.04):
            add_cylinder_between(
                bm_p_brass,
                (sx * 0.13, cy, 0.112),
                (sx * 0.26, cy, 0.082),
                0.013,
                0.011,
                segments=6,
            )

    # Rear twin gunner spade grips, recoil buffer tubes & butterfly thumb trigger bar (max y <= +0.42!)
    for sx in (-1.0, 1.0):
        # Rear hydraulic recoil buffer cylinders
        add_cylinder_between(bm_p_gun, (sx * 0.085, 0.20, 0.04), (sx * 0.085, 0.34, 0.04), 0.034, 0.028, segments=8)
        # Upper & lower spade grip bracket arms
        add_box(bm_p_steel, (0.03, 0.12, 0.026), (sx * 0.13, 0.33, 0.11))
        add_box(bm_p_steel, (0.03, 0.12, 0.026), (sx * 0.13, 0.33, -0.05))
        # Textured vertical rubber gunner handgrips
        add_cylinder_between(
            bm_p_rubber, (sx * 0.13, 0.38, -0.04), (sx * 0.13, 0.38, 0.10), 0.022, 0.022, segments=8
        )
    # Central butterfly thumb trigger paddle bar
    add_box(bm_p_steel, (0.24, 0.028, 0.036), (0.0, 0.34, 0.03))
    add_box(bm_p_brass, (0.09, 0.036, 0.042), (0.0, 0.365, 0.045), bevel=0.004)

    # Twin heavy perforated cooling jackets around BarrelL/BarrelR (local x = ±0.085, z = 0.04!)
    for bx in (-0.085, 0.085):
        # Main ventilated cylindrical barrel shroud (y = -0.38 .. -0.84)
        add_cylinder_between(bm_p_steel, (bx, -0.38, 0.04), (bx, -0.84, 0.04), 0.058, 0.052, segments=10)
        # Raised perforated heat-dissipation rings & front jacket bushing
        for ry in (-0.46, -0.56, -0.66, -0.76, -0.83):
            add_cylinder_between(bm_p_gun, (bx, ry, 0.04), (bx, ry - 0.022, 0.04), 0.063, 0.063, segments=10)
    # Heavy twin-jacket clamp bridge tying left & right shrouds rigidly together
    add_box(bm_p_steel, (0.24, 0.065, 0.095), (0.0, -0.74, 0.04), bevel=0.008)

    pbr.apply_box_uvs(bm_p_olive, scale=1.5)
    pbr.apply_box_uvs(bm_p_dark, scale=1.6)
    pbr.apply_box_uvs(bm_p_steel, scale=1.8)
    pbr.apply_box_uvs(bm_p_gun, scale=2.2)
    pbr.apply_box_uvs(bm_p_brass, scale=3.0)
    pbr.apply_box_uvs(bm_p_rubber, scale=3.0)

    pitch_builder = MultiMatBMesh()
    pitch_builder.merge_bm(bm_p_olive, mat_olive, smooth=True)
    pitch_builder.merge_bm(bm_p_dark, mat_olive_dark, smooth=True)
    pitch_builder.merge_bm(bm_p_steel, mat_steel, smooth=True)
    pitch_builder.merge_bm(bm_p_gun, mat_gunmetal, smooth=True)
    pitch_builder.merge_bm(bm_p_brass, mat_brass, smooth=True)
    pitch_builder.merge_bm(bm_p_rubber, mat_rubber, smooth=True)
    pitch_obj = pitch_builder.build_object(
        bpy,
        "TurretPitch",
        location=(0.0, 0.0, 0.18),
        parent=yaw_obj,
        split_angle_deg=38.0,
    )

    # =========================================================================
    # 3. `BarrelL` (0.085, -0.78, 0.04) & `BarrelR` (-0.085, -0.78, 0.04)
    #    Parented to TurretPitch! Local y runs from +0.38 (seated deep inside jacket
    #    for recoil!) to EXACT -0.690 => world y = -1.470!
    #    Check total Y extent: +0.480 - (-1.470) = 1.950m EXACT!
    # =========================================================================
    def build_recoiling_barrel(name: str, loc: tuple[float, float, float]) -> Any:
        bm_b_gun = bmesh.new()
        bm_b_steel = bmesh.new()

        # Heavy tapered machined .50-cal barrel shaft (+0.38 inside jacket -> -0.54 muzzle base)
        add_cylinder_between(bm_b_gun, (0.0, 0.38, 0.0), (0.0, -0.54, 0.0), 0.036, 0.029, segments=10)
        # Stepped fluted cooling ribs just forward of jacket exit
        for ry in (-0.10, -0.16, -0.22):
            add_cylinder_between(bm_b_steel, (0.0, ry, 0.0), (0.0, ry - 0.020, 0.0), 0.040, 0.040, segments=10)
        # Heavy conical fluted flash hider / muzzle brake (-0.52 -> exact -0.690!)
        add_cylinder_between(bm_b_steel, (0.0, -0.52, 0.0), (0.0, -0.58, 0.0), 0.038, 0.042, segments=10)
        add_cylinder_between(bm_b_steel, (0.0, -0.58, 0.0), (0.0, -0.690, 0.0), 0.044, 0.048, segments=8)
        # 4 longitudinal flash-hider brake fins & front muzzle crown ring
        for k in range(4):
            ang = math.radians(45.0 + k * 90.0)
            add_box(
                bm_b_gun,
                (0.012, 0.11, 0.018),
                (math.cos(ang) * 0.041, -0.630, math.sin(ang) * 0.041),
                (0.0, ang, 0.0),
            )
        add_cylinder_between(bm_b_gun, (0.0, -0.672, 0.0), (0.0, -0.690, 0.0), 0.050, 0.045, segments=8)

        pbr.apply_box_uvs(bm_b_gun, scale=2.4)
        pbr.apply_box_uvs(bm_b_steel, scale=2.4)

        b_builder = MultiMatBMesh()
        b_builder.merge_bm(bm_b_gun, mat_gunmetal, smooth=True)
        b_builder.merge_bm(bm_b_steel, mat_steel, smooth=True)
        return b_builder.build_object(
            bpy,
            name,
            location=loc,
            parent=pitch_obj,
            split_angle_deg=38.0,
        )

    build_recoiling_barrel("BarrelL", (0.085, -0.78, 0.04))
    build_recoiling_barrel("BarrelR", (-0.085, -0.78, 0.04))


# ==============================================================================
# Variant Dispatcher
# ==============================================================================


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "helipad-flare")
    if variant == "helipad-flare":
        build_helipad_flare(bpy)
    elif variant == "fort-shock-coil":
        build_fort_shock_coil(bpy)
    elif variant == "fort-auto-turret":
        build_fort_auto_turret(bpy)
    elif variant == "fort-barbed-wire":
        build_fort_barbed_wire(bpy)
    elif variant == "maverick-hmg-turret":
        build_maverick_hmg_turret(bpy)
    else:
        raise ValueError(f"Unknown combat_fortifications variant: {variant!r}")
