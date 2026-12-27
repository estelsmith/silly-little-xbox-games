"""Procedural Blender generator for Sludge Squad's Operator Drone and Slob Abomination Boss.

Variants (via params["variant"]):
  - "operator-drone": Armored tactical dark-gunmetal quad-chassis drone facing -Y with
                      swept X-frame shrouded rotor booms, pitched tri-blade propellers,
                      low-profile hazard-amber dorsal stabilizers, articulated chin micro-gun
                      pod, underside circular repair emitter lens, and unmistakable glowing
                      #32F5C8 cyan-teal thruster halos & optical scanner eye (pivot: center).
  - "slob-boss":      Towering 4.1m hunched asymmetrical gorilla-like abomination titan
                      with ultra-glossy striated wet obsidian-tar hide (roughness ~0.15),
                      heavily muscled asymmetrical arms/forearms & longer curved bone claws,
                      soaring jagged obsidian spires, sculpted gaunt pale skull/jaw with
                      blazing amber-orange eyes & jagged fangs, wide V-splayed curved ivory
                      ribcage over wet visceral crimson flesh, and tamed vermilion-crimson
                      multi-berry pustule clusters cradled in fleshy base rims aligned to
                      runtime crit zones (pivot: bottom-center).
"""

from __future__ import annotations

import math
import os
import sys
from typing import Any

import bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector

_MODELS_DIR = os.path.dirname(os.path.abspath(__file__))
if _MODELS_DIR not in sys.path:
    sys.path.insert(0, _MODELS_DIR)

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


def new_mesh_object(
    bpy: Any,
    name: str,
    bm: bmesh.types.BMesh,
    mat: Any,
    *,
    smooth: bool = True,
    split_angle_deg: float | None = None,
    uv_scale: float | None = 1.0,
    uv_mode: str = "box",
    uv_z_range: tuple[float, float] = (0.0, 4.1),
) -> Any:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if uv_scale is not None:
        if uv_mode == "cylindrical":
            pbr.apply_cylindrical_uvs(
                bm,
                axis="Z",
                scale_u=uv_scale * 2.5,
                scale_v=uv_scale * (uv_z_range[1] - uv_z_range[0]),
                z_min=uv_z_range[0],
                z_max=uv_z_range[1],
            )
        else:
            pbr.apply_box_uvs(bm, scale=uv_scale)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if len(mesh.polygons) > 0:
        mesh.polygons.foreach_set("use_smooth", [smooth] * len(mesh.polygons))
        mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    if smooth and split_angle_deg is not None:
        mod = obj.modifiers.new(name="EdgeSplit", type="EDGE_SPLIT")
        mod.use_edge_angle = True
        mod.use_edge_sharp = False
        mod.split_angle = math.radians(split_angle_deg)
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


def add_ring_annulus(
    bm: bmesh.types.BMesh,
    center: tuple[float, float, float],
    r_inner: float,
    r_outer: float,
    height: float,
    segments: int = 14,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    """Create a closed hollow cylindrical ring/shroud (ideal for drone thruster halos & guards)."""
    tmp = bmesh.new()
    hz = height * 0.5
    in_bot: list[bmesh.types.BMVert] = []
    in_top: list[bmesh.types.BMVert] = []
    out_bot: list[bmesh.types.BMVert] = []
    out_top: list[bmesh.types.BMVert] = []
    for i in range(segments):
        ang = (2.0 * math.pi * i) / segments
        ca, sa = math.cos(ang), math.sin(ang)
        in_bot.append(tmp.verts.new((ca * r_inner, sa * r_inner, -hz)))
        in_top.append(tmp.verts.new((ca * r_inner, sa * r_inner, hz)))
        out_bot.append(tmp.verts.new((ca * r_outer, sa * r_outer, -hz)))
        out_top.append(tmp.verts.new((ca * r_outer, sa * r_outer, hz)))
    for i in range(segments):
        j = (i + 1) % segments
        tmp.faces.new((out_bot[i], out_bot[j], out_top[j], out_top[i]))
        tmp.faces.new((in_bot[j], in_bot[i], in_top[i], in_top[j]))
        tmp.faces.new((in_top[i], out_top[i], out_top[j], in_top[j]))
        tmp.faces.new((out_bot[i], in_bot[i], in_bot[j], out_bot[j]))
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    xform = Matrix.Translation(Vector(center)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_uv_sphere(
    bm: bmesh.types.BMesh,
    radius: float,
    loc: tuple[float, float, float],
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    segments: int = 10,
    ring_count: int = 7,
    organic_noise: float = 0.0,
    seed: float = 0.0,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=segments, v_segments=ring_count, radius=radius)
    if organic_noise > 1e-5:
        for v in tmp.verts:
            p = v.co
            n = (
                math.sin(p.x * 9.3 + seed) * math.cos(p.y * 8.1 - seed * 0.7)
                + math.sin(p.z * 11.7 + seed * 1.3) * 0.6
            ) * 0.5
            v.co = p * (1.0 + n * organic_noise)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0)), verts=tmp.verts
    )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_prism_yz(
    bm: bmesh.types.BMesh,
    pts_yz: list[tuple[float, float]],
    x_min: float,
    x_max: float,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    offset: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
) -> None:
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
            segments=1,
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )
    xform = Matrix.Translation(Vector(offset)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_organic_tube(
    bm: bmesh.types.BMesh,
    spine: list[tuple[float, float, float, float, float]],
    segments: int = 10,
    cap_start: bool = True,
    cap_end: bool = True,
    noise_amp: float = 0.0,
    seed: float = 0.0,
) -> None:
    """Loft a smooth sculpted elliptical tube along (x, y, z, rx, ry) control stations."""
    n = len(spine)
    if n < 2:
        return
    vecs = [Vector((p[0], p[1], p[2])) for p in spine]
    tangents: list[Vector] = []
    for i in range(n):
        if i == 0:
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

    up_ref = Vector((0.0, 1.0, 0.0)) if abs(tangents[0].y) < 0.9 else Vector((1.0, 0.0, 0.0))
    normal = tangents[0].cross(up_ref).normalized()
    binormal = tangents[0].cross(normal).normalized()

    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for i in range(n):
        if i > 0:
            rot_q = tangents[i - 1].rotation_difference(tangents[i])
            normal = (rot_q @ normal).normalized()
            binormal = tangents[i].cross(normal).normalized()
        rx, ry = spine[i][3], spine[i][4]
        ring: list[bmesh.types.BMVert] = []
        for s in range(segments):
            ang = (2.0 * math.pi * s) / segments
            ca, sa = math.cos(ang), math.sin(ang)
            wobble = 1.0
            if noise_amp > 1e-5:
                wobble += noise_amp * (
                    math.sin(ang * 3.0 + i * 1.7 + seed) * 0.6
                    + math.cos(ang * 5.0 - i * 1.1 + seed * 1.3) * 0.4
                )
            pos = vecs[i] + (normal * (ca * rx * wobble) + binormal * (sa * ry * wobble))
            ring.append(tmp.verts.new(pos))
        rings.append(ring)

    for i in range(n - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for s in range(segments):
            sn = (s + 1) % segments
            try:
                tmp.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            except ValueError:
                pass

    if cap_start:
        c0 = tmp.verts.new(vecs[0] - tangents[0] * (min(spine[0][3], spine[0][4]) * 0.32))
        for s in range(segments):
            sn = (s + 1) % segments
            try:
                tmp.faces.new((rings[0][sn], rings[0][s], c0))
            except ValueError:
                pass
    if cap_end:
        c1 = tmp.verts.new(vecs[-1] + tangents[-1] * (min(spine[-1][3], spine[-1][4]) * 0.32))
        for s in range(segments):
            sn = (s + 1) % segments
            try:
                tmp.faces.new((rings[-1][s], rings[-1][sn], c1))
            except ValueError:
                pass

    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    merge_tmp(bm, tmp)


def add_crystal_spire(
    bm: bmesh.types.BMesh,
    base: tuple[float, float, float],
    tip: tuple[float, float, float],
    rx: float,
    ry: float,
    sides: int = 5,
    twist: float = 0.22,
) -> None:
    """Create a dramatic sharp asymmetric obsidian crystal blade/spire from base to tip."""
    v0 = Vector(base)
    v1 = Vector(tip)
    axis = v1 - v0
    length = axis.length
    if length < 1e-5:
        return
    u = axis.normalized()
    ref = Vector((0.0, 1.0, 0.0)) if abs(u.y) < 0.9 else Vector((1.0, 0.0, 0.0))
    n1 = u.cross(ref).normalized()
    n2 = u.cross(n1).normalized()

    tmp = bmesh.new()
    stations = [
        (0.0, 1.0, 1.0, 0.0),
        (0.28, 0.90, 0.82, twist * 0.35),
        (0.70, 0.42, 0.34, twist * 0.8),
    ]
    rings: list[list[bmesh.types.BMVert]] = []
    for t, sx, sy, tw in stations:
        center = v0.lerp(v1, t)
        ring: list[bmesh.types.BMVert] = []
        for s in range(sides):
            ang = (2.0 * math.pi * s) / sides + tw
            irreg = 0.82 + 0.34 * ((s * 37) % 5) / 4.0
            pos = center + (n1 * math.cos(ang) * rx * sx + n2 * math.sin(ang) * ry * sy) * irreg
            ring.append(tmp.verts.new(pos))
        rings.append(ring)

    apex = tmp.verts.new(v1)
    try:
        tmp.faces.new(list(reversed(rings[0])))
    except ValueError:
        pass
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(sides):
            sn = (s + 1) % sides
            try:
                tmp.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            except ValueError:
                pass
    last = rings[-1]
    for s in range(sides):
        sn = (s + 1) % sides
        try:
            tmp.faces.new((last[s], last[sn], apex))
        except ValueError:
            pass
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    merge_tmp(bm, tmp)


# =============================================================================
# LOCAL PROCEDURAL NUMPY TEXTURE HELPERS (kept strictly inside enemies_and_drone.py)
# =============================================================================


def _smoothstep_np(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / max(1e-6, edge1 - edge0), 0.0, 1.0)
    return (t * t * (3.0 - 2.0 * t)).astype(np.float32)


def _add_carbon_weave(
    albedo: np.ndarray,
    bump: np.ndarray,
) -> tuple[np.ndarray, np.ndarray]:
    """Overlay crisp diagonal carbon-fiber twill micro-weave onto brushed dark metal."""
    size = albedo.shape[0]
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32)
    diag = 0.5 + 0.5 * np.sin((xv + yv) * (math.pi / 4.0))
    cross = 0.5 + 0.5 * np.sin((xv - yv) * (math.pi / 4.0))
    weave = (0.65 * diag + 0.35 * cross).astype(np.float32)
    alb_out = np.clip(albedo * (0.78 + 0.42 * weave)[..., None], 0.0, 1.0).astype(np.float32)
    bmp_out = np.clip(bump * 0.55 + weave * 0.45, 0.0, 1.0).astype(np.float32)
    return alb_out, bmp_out


def _gen_slob_wet_tar_maps(
    size: int = 256,
    seed: int = 62,
    *,
    vein_strength: float = 0.42,
    vein_color: tuple[float, float, float] = (0.62, 0.07, 0.08),
) -> tuple[np.ndarray, np.ndarray]:
    """Ultra-glossy wet obsidian-tar sinew texture (#14161A-#2E282A), replacing Worley grid!

    Synthesizes longitudinal striated muscular tar fibers with domain-warped organic flow
    and deep recessed arterial tension fissures.
    """
    n_base = pbr.gen_fbm(size, seed, octaves=4, base_freq=4)
    n_warp_u = pbr.gen_fbm(size, seed + 1, octaves=3, base_freq=5)
    n_warp_v = pbr.gen_fbm(size, seed + 2, octaves=3, base_freq=5)
    n_fine = pbr.gen_fbm(size, seed + 3, octaves=3, base_freq=14)

    # Anisotropic sinew fiber striations warped organically by fBm
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32)
    u_warp = (xv + (n_warp_u - 0.5) * (size * 0.22)) / float(size)
    v_warp = (yv + (n_warp_v - 0.5) * (size * 0.14)) / float(size)

    # Striated longitudinal tar-sinew bands (organic glossy folds!)
    sinew = 0.5 + 0.5 * np.sin((u_warp * 10.0 + n_base * 1.8) * (2.0 * math.pi))
    cross_drip = 0.5 + 0.5 * np.sin((v_warp * 5.0 - n_warp_u * 1.4) * (2.0 * math.pi))
    ridge = np.clip(sinew * 0.68 + cross_drip * 0.18 + n_fine * 0.14, 0.0, 1.0).astype(np.float32)

    # Dark wet obsidian tar palette (#14161A -> #2E282A with cool steel-blue highlight sheen)
    c_deep = np.array([0.078, 0.086, 0.102], dtype=np.float32)[None, None, :]  # #14161A
    c_mid = np.array([0.145, 0.140, 0.155], dtype=np.float32)[None, None, :]
    c_hi = np.array([0.188, 0.168, 0.178], dtype=np.float32)[None, None, :]  # #2E282A
    albedo = c_deep + (c_mid - c_deep) * _smoothstep_np(0.15, 0.60, ridge)[..., None]
    albedo = albedo + (c_hi - c_mid) * _smoothstep_np(0.60, 0.95, ridge)[..., None]

    # Subtle narrow organic arterial tension fissures nestled deep between muscle sinews
    wx = (xv + (n_warp_u - 0.5) * (size * 0.20)).astype(np.int32) % size
    wy = (yv + (n_warp_v - 0.5) * (size * 0.20)).astype(np.int32) % size
    fissure_src = 1.0 - np.abs(2.0 * n_base[wy, wx] - 1.0)
    fissure = (
        _smoothstep_np(0.86, 0.97, fissure_src)
        * (1.0 - _smoothstep_np(0.30, 0.72, sinew))
        * float(vein_strength)
    )
    vc = np.array(vein_color, dtype=np.float32)[None, None, :]
    albedo = albedo * (1.0 - fissure[..., None]) + vc * fissure[..., None]

    bump = np.clip(0.34 + ridge * 0.52 + (n_fine - 0.5) * 0.14 - fissure * 0.30, 0.0, 1.0).astype(
        np.float32
    )
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), bump


def _gen_slob_pustule_maps(size: int = 256, seed: int = 81) -> tuple[np.ndarray, np.ndarray]:
    """Rich multi-berry vermilion-crimson pustule texture with deep maroon crevices & orange cores.

    Designed for tamed emission (~0.45) so weak-spot berry sacs retain organic fleshy specular
    relief under GlowLayer instead of blowing out to flat neon-red spheres.
    """
    # Start from organic Worley dome structure with deeper maroon crevices (#4B1014) and arterial vermilion (#E02820)
    pust_a, _pust_r, pust_b = pbr.gen_organic_pustule_maps(
        size=size,
        seed=seed,
        core=(0.88, 0.16, 0.12),   # #E02820 arterial vermilion
        dark=(0.24, 0.05, 0.065),  # #3D0D11 deep fleshy maroon crevice
    )
    n_core = pbr.gen_fbm(size, seed + 4, octaves=3, base_freq=7)
    # Warm vermilion-orange inner berry highlights (#FF581A -> #FF942E) concentrated on high berry domes
    dome_hot = _smoothstep_np(0.62, 0.90, pust_b) * _smoothstep_np(0.32, 0.75, n_core)
    hot_col = np.array([1.0, 0.42, 0.14], dtype=np.float32)[None, None, :]
    albedo = pust_a * (1.0 - dome_hot[..., None] * 0.65) + hot_col * (dome_hot[..., None] * 0.65)

    # Dark fleshy capillary web across crevices
    n_cap = 1.0 - np.abs(2.0 * pbr.gen_fbm(size, seed + 7, octaves=3, base_freq=12) - 1.0)
    cap_mask = _smoothstep_np(0.82, 0.96, n_cap) * 0.48
    cap_col = np.array([0.16, 0.03, 0.04], dtype=np.float32)[None, None, :]
    albedo = albedo * (1.0 - cap_mask[..., None]) + cap_col * cap_mask[..., None]

    return np.clip(albedo, 0.0, 1.0).astype(np.float32), pust_b


# =============================================================================
# MODEL 1: OPERATOR COMBAT / REPAIR DRONE (Ref: ref-class-skills.png Panels 3-4)
# =============================================================================


def build_operator_drone(bpy: Any) -> None:
    """Armored tactical quad-chassis Operator Drone facing -Y, pivot: center.

    6 PBR materials (<= 8 budget), glowing #32F5C8 cyan-teal thruster halos & optic eye,
    articulated chin micro-gun pod, and downward circular repair emitter lens.
    """
    # Lifted gunmetal carbon-weave (#1F252C range) so silhouette bevels stay crisp in twilight
    carb_a, _carb_r, carb_b = pbr.gen_brushed_metal_maps(
        size=256, seed=41, base=(0.15, 0.18, 0.22), wear=0.38, rust=0.0
    )
    carb_a, carb_b = _add_carbon_weave(carb_a, carb_b)
    mat_carbon = pbr.make_pbr_textured_material(
        "DroneCarbonFiber",
        carb_a,
        bump_map=carb_b,
        bump_strength=0.30,
        metallic=0.58,
        roughness=0.28,
        jpeg_quality=76,
    )

    slate_a, _slate_r, _slate_b = pbr.gen_brushed_metal_maps(
        size=256, seed=43, base=(0.28, 0.33, 0.39), wear=0.46, rust=0.0
    )
    mat_slate = pbr.make_pbr_textured_material(
        "DroneArmorSlate",
        slate_a,
        metallic=0.68,
        roughness=0.32,
        jpeg_quality=76,
    )

    amber_a, _amber_r, amber_b = pbr.gen_painted_armor_maps(
        size=128, seed=55, base=(0.88, 0.54, 0.09), mud_bottom=0.12, scratches=0.40
    )
    mat_amber = pbr.make_pbr_textured_material(
        "DroneHazardAmber",
        amber_a,
        bump_map=amber_b,
        bump_strength=0.26,
        metallic=0.16,
        roughness=0.30,
        jpeg_quality=76,
    )

    ti_a, _ti_r, _ti_b = pbr.gen_brushed_metal_maps(
        size=128, seed=47, base=(0.58, 0.65, 0.72), wear=0.36, rust=0.0
    )
    mat_ti = pbr.make_pbr_textured_material(
        "DroneBrushedTitanium",
        ti_a,
        metallic=0.88,
        roughness=0.20,
        jpeg_quality=76,
    )

    mat_optic = make_material(bpy, "DroneOpticLens", "#09181D", roughness=0.05, metallic=0.25)

    # Signature vibrant neon cyan-teal (#32F5C8) thruster halos, scanner eye & repair ring!
    mat_cyan_glow = make_material(
        bpy,
        "DroneCyanGlow",
        "#32F5C8",
        roughness=0.08,
        metallic=0.0,
        emission_hex="#32F5C8",
        emission_strength=4.6,
    )

    # Quad-rotor nacelle layout (X-frame tactical quad-chassis: front wide, rear swept)
    quad_rotors = [
        # (sx, sy_sign, rx, ry, rz)
        (-1.0, -1.0, -0.35, -0.21, 0.075),
        (1.0, -1.0, 0.35, -0.21, 0.075),
        (-1.0, 1.0, -0.31, 0.23, 0.110),
        (1.0, 1.0, 0.31, 0.23, 0.110),
    ]

    # 1. CHAMFERED TACTICAL QUAD-CHASSIS FUSELAGE, X-BOOMS, SHROUDED ROTORS & CHIN GUN POD
    bm_carbon = bmesh.new()

    # Sleek armored faceted central fuselage core
    add_organic_tube(
        bm_carbon,
        [
            (0.0, -0.34, 0.00, 0.052, 0.042),
            (0.0, -0.22, 0.025, 0.122, 0.084),
            (0.0, -0.02, 0.036, 0.158, 0.104),
            (0.0, 0.18, 0.030, 0.136, 0.090),
            (0.0, 0.33, 0.015, 0.076, 0.056),
        ],
        segments=8,
        cap_start=True,
        cap_end=True,
    )
    # Beveled upper tactical dorsal carapace
    add_prism_yz(
        bm_carbon,
        [
            (-0.27, 0.048),
            (-0.12, 0.132),
            (0.18, 0.128),
            (0.29, 0.052),
            (0.18, 0.024),
            (-0.18, 0.024),
        ],
        -0.108,
        0.108,
        bevel=0.014,
    )
    # Angled side cheek armor sponsons
    for sx in (-1.0, 1.0):
        add_box(
            bm_carbon,
            (0.056, 0.32, 0.088),
            (sx * 0.140, 0.00, 0.018),
            (0.04, sx * 0.22, sx * -0.05),
            bevel=0.012,
        )

    # 4 Swept Armored Quad-Boom Outriggers + Protective Ducted Shrouds + Pitched Tri-Blade Rotors
    for sx, sy_s, rx, ry, rz in quad_rotors:
        root_pt = (sx * 0.125, sy_s * 0.06, 0.035)
        mid_pt = (sx * 0.245, ry * 0.62, (0.035 + rz) * 0.52)
        nacelle_pt = (rx, ry, rz)
        add_organic_tube(
            bm_carbon,
            [
                (root_pt[0], root_pt[1], root_pt[2], 0.032, 0.022),
                (mid_pt[0], mid_pt[1], mid_pt[2], 0.026, 0.018),
                (nacelle_pt[0], nacelle_pt[1], nacelle_pt[2], 0.024, 0.018),
            ],
            segments=6,
        )
        # Diagonal lower cross-brace strut
        add_cylinder_between(
            bm_carbon,
            (sx * 0.11, sy_s * 0.05, -0.025),
            (rx * 0.80, ry * 0.80, rz - 0.015),
            0.011,
            0.010,
            segments=6,
        )
        # Ducted thruster nacelle shroud (outer armored ring)
        add_ring_annulus(
            bm_carbon,
            (rx, ry, rz + 0.012),
            r_inner=0.118,
            r_outer=0.136,
            height=0.046,
            segments=12,
        )
        # Central motor hub housing
        add_cylinder_between(
            bm_carbon,
            (rx, ry, rz - 0.022),
            (rx, ry, rz + 0.026),
            0.036,
            0.038,
            segments=8,
        )
        # Pitched carbon tri-blade rotor inside shroud
        prop_z = rz + 0.022
        for b_idx in range(3):
            ang = math.radians(b_idx * 120.0 + (24.0 if sx * sy_s > 0 else -24.0))
            ca, sa = math.cos(ang), math.sin(ang)
            add_box(
                bm_carbon,
                (0.105, 0.024, 0.005),
                (rx + ca * 0.056, ry + sa * 0.056, prop_z),
                (0.18 * sx, 0.0, ang),
                bevel=0.0,
            )

    # Forward nose optical gimbal shroud
    add_cylinder_between(bm_carbon, (0.0, -0.22, -0.022), (0.0, -0.34, -0.018), 0.058, 0.050, segments=12)

    # Articulated under-chin micro-gun pod (gimbal yoke + armored receiver + side ammo box)
    add_box(bm_carbon, (0.068, 0.052, 0.052), (0.0, -0.155, -0.075), bevel=0.008)
    add_box(bm_carbon, (0.062, 0.185, 0.058), (0.0, -0.200, -0.126), (0.04, 0.0, 0.0), bevel=0.010)
    # Compact side micro-ammo drum on right (+X) of chin gun pod
    add_cylinder_between(
        bm_carbon, (0.032, -0.175, -0.130), (0.078, -0.175, -0.130), 0.028, 0.026, segments=10
    )

    # Downward-facing armored repair emitter projector collar beneath center belly
    add_cylinder_between(
        bm_carbon, (0.0, 0.05, -0.055), (0.0, 0.05, -0.125), 0.068, 0.056, segments=14
    )
    add_ring_annulus(
        bm_carbon, (0.0, 0.05, -0.132), r_inner=0.044, r_outer=0.062, height=0.022, segments=14
    )

    new_mesh_object(
        bpy, "DroneFuselage", bm_carbon, mat_carbon, smooth=True, split_angle_deg=36.0, uv_scale=2.8
    )

    # 2. SECONDARY BRUSHED SLATE ARMOR PLATES & LOW-PROFILE DORSAL FRAMES
    bm_slate = bmesh.new()
    # Top armored avionics hatch & rear battery cowling
    add_box(bm_slate, (0.145, 0.25, 0.028), (0.0, -0.01, 0.134), (0.05, 0.0, 0.0), bevel=0.008)
    add_cylinder_between(bm_slate, (0.0, 0.27, 0.015), (0.0, 0.35, 0.015), 0.056, 0.046, segments=12)
    # Armored nose brow hood shielding the optical scanner
    add_box(bm_slate, (0.105, 0.085, 0.024), (0.0, -0.31, 0.028), (0.28, 0.0, 0.0), bevel=0.006)
    # Chin gun perforated barrel shroud jacket
    add_cylinder_between(
        bm_slate, (0.0, -0.285, -0.122), (0.0, -0.395, -0.118), 0.018, 0.015, segments=10
    )
    # Quad boom root shoulder collars + swept dorsal stabilizer root frames
    for sx in (-1.0, 1.0):
        add_box(
            bm_slate,
            (0.036, 0.12, 0.036),
            (sx * 0.135, -0.08, 0.055),
            (0.0, sx * 0.25, 0.0),
            bevel=0.006,
        )
        add_box(
            bm_slate,
            (0.034, 0.12, 0.034),
            (sx * 0.125, 0.11, 0.072),
            (0.0, sx * 0.22, 0.0),
            bevel=0.006,
        )
    new_mesh_object(
        bpy, "DroneArmorSlate", bm_slate, mat_slate, smooth=True, split_angle_deg=38.0, uv_scale=2.6
    )

    # 3. SLEEK SWEPT HAZARD-AMBER TACTICAL STABILIZER WINGLETS & SUBTLE HAZARD MARKINGS
    bm_amber = bmesh.new()
    for sx in (-1.0, 1.0):
        # Sleek swept low-profile tactical V-tail winglets (replacing giant tall fin wall!)
        add_prism_yz(
            bm_amber,
            [
                (-0.045, 0.0),
                (0.085, 0.0),
                (0.145, 0.075),
                (0.115, 0.145),
                (0.045, 0.135),
            ],
            -0.009,
            0.009,
            rot=(0.24, sx * 0.56, 0.0),
            offset=(sx * 0.082, 0.12, 0.112),
            bevel=0.003,
        )
        # Subtle tactical hazard-amber stripes on front boom cowlings & nose chevron
        add_box(
            bm_amber,
            (0.068, 0.028, 0.018),
            (sx * 0.22, -0.125, 0.062),
            (0.0, sx * -0.18, sx * -0.42),
            bevel=0.003,
        )
        add_box(
            bm_amber,
            (0.052, 0.022, 0.010),
            (sx * 0.045, -0.18, 0.136),
            (0.32, 0.0, sx * -0.40),
            bevel=0.002,
        )
    new_mesh_object(
        bpy, "DroneAmberFins", bm_amber, mat_amber, smooth=True, split_angle_deg=35.0, uv_scale=2.4
    )

    # 4. BRUSHED TITANIUM MOTOR BELLS, CHIN GUN BARREL/MUZZLE BRAKE & GIMBAL RING
    bm_ti = bmesh.new()
    for _sx, _sy_s, rx, ry, rz in quad_rotors:
        add_cylinder_between(bm_ti, (rx, ry, rz + 0.010), (rx, ry, rz + 0.040), 0.034, 0.026, segments=10)
        add_cylinder_between(bm_ti, (rx, ry, rz + 0.040), (rx, ry, rz + 0.056), 0.014, 0.006, segments=8)
    # Gimbal front bezel ring & rear exhaust ring
    add_cylinder_between(bm_ti, (0.0, -0.33, -0.018), (0.0, -0.352, -0.018), 0.050, 0.045, segments=14)
    add_cylinder_between(bm_ti, (0.0, 0.34, 0.015), (0.0, 0.362, 0.015), 0.044, 0.038, segments=12)
    # Articulated chin micro-gun barrel + slotted muzzle brake + twin pivot pins
    add_cylinder_between(
        bm_ti, (0.0, -0.385, -0.118), (0.0, -0.455, -0.116), 0.011, 0.010, segments=10
    )
    add_cylinder_between(
        bm_ti, (0.0, -0.448, -0.116), (0.0, -0.474, -0.115), 0.014, 0.013, segments=10
    )
    add_cylinder_between(
        bm_ti, (-0.042, -0.155, -0.095), (0.042, -0.155, -0.095), 0.010, 0.010, segments=8
    )
    new_mesh_object(
        bpy, "DroneTitaniumHardware", bm_ti, mat_ti, smooth=True, split_angle_deg=38.0, uv_scale=3.2
    )

    # 5. DARK GLOSSY OPTIC CAMERA LENS & UNDERSIDE REPAIR PROJECTOR LENS
    bm_optic = bmesh.new()
    # Forward nose optical dome
    add_uv_sphere(
        bm_optic, 0.043, (0.0, -0.344, -0.018), scale=(1.0, 0.68, 0.95), segments=12, ring_count=8
    )
    # Downward-facing circular repair emitter optical lens
    add_uv_sphere(
        bm_optic, 0.044, (0.0, 0.05, -0.130), scale=(1.0, 1.0, 0.42), segments=12, ring_count=6
    )
    new_mesh_object(bpy, "DroneOpticLens", bm_optic, mat_optic, smooth=True, split_angle_deg=None, uv_scale=None)

    # 6. UNMISTAKABLE GLOWING #32F5C8 CYAN-TEAL THRUSTER HALOS, SCANNER EYE & REPAIR EMITTER RING
    bm_glow = bmesh.new()
    # Glowing cyan-teal forward optical scanner eye + inner target ring
    add_uv_sphere(
        bm_glow, 0.025, (0.0, -0.368, -0.018), scale=(1.05, 0.60, 0.95), segments=12, ring_count=8
    )
    # 4 Glowing #32F5C8 cyan-teal quad-thruster halo rings (visible from below, side & top!)
    for _sx, _sy_s, rx, ry, rz in quad_rotors:
        add_ring_annulus(
            bm_glow,
            (rx, ry, rz - 0.012),
            r_inner=0.104,
            r_outer=0.124,
            height=0.014,
            segments=10,
        )
        add_ring_annulus(
            bm_glow,
            (rx, ry, rz + 0.036),
            r_inner=0.114,
            r_outer=0.130,
            height=0.010,
            segments=10,
        )
    # Glowing cyan-teal downward repair emitter lens halo ring!
    add_ring_annulus(
        bm_glow, (0.0, 0.05, -0.142), r_inner=0.034, r_outer=0.052, height=0.012, segments=12
    )
    # Glowing cyan-teal fuselage side tactical telemetry bars & rear thruster core
    for sx in (-1.0, 1.0):
        add_box(bm_glow, (0.014, 0.115, 0.014), (sx * 0.168, -0.03, 0.026), bevel=0.003)
    add_cylinder_between(bm_glow, (0.0, 0.350, 0.015), (0.0, 0.370, 0.015), 0.028, 0.024, segments=10)
    new_mesh_object(
        bpy, "DroneSensorGlow", bm_glow, mat_cyan_glow, smooth=True, split_angle_deg=None, uv_scale=None
    )


# =============================================================================
# MODEL 2: SLOB ABOMINATION BOSS (4.1m Towering Wet-Tar Bio-Horror Titan)
# =============================================================================


def build_slob_boss(bpy: Any) -> None:
    """Towering 4.1m hunched ultra-glossy wet-tar abomination facing -Y, seated flush at z=0.

    Runtime crit-aura offsets in entities3d.ts (Babylon Y-up +Z forward):
      - Left shoulder aura: (-0.78, 3.45, 0.15)  -> Blender (-0.78, -0.15, 3.45)
      - Upper center aura:  ( 0.08, 3.62, 0.28)  -> Blender ( 0.08, -0.28, 3.62)
    """
    # 8 PBR materials (strictly <= 10 budget)
    # 1. Ultra-glossy wet obsidian-tar muscular hide (roughness ~0.15, metallic ~0.10, NO Worley grid!)
    hide_a, hide_b = _gen_slob_wet_tar_maps(
        size=256, seed=62, vein_strength=0.38, vein_color=(0.56, 0.06, 0.07)
    )
    mat_hide = pbr.make_pbr_textured_material(
        "SlobObsidianHide",
        hide_a,
        bump_map=hide_b,
        bump_strength=0.46,
        roughness=0.15,
        metallic=0.10,
        jpeg_quality=76,
    )

    crys_a, _crys_b = _gen_slob_wet_tar_maps(
        size=256, seed=61, vein_strength=0.65, vein_color=(0.82, 0.10, 0.11)
    )
    mat_crystal = pbr.make_pbr_textured_material(
        "SlobObsidianCrystal",
        crys_a,
        roughness=0.14,
        metallic=0.22,
        jpeg_quality=76,
    )

    cred_a, _cred_b = _gen_slob_wet_tar_maps(
        size=128, seed=65, vein_strength=0.88, vein_color=(0.94, 0.14, 0.14)
    )
    cred_a = np.clip(
        cred_a * np.array([1.40, 0.86, 0.88], dtype=np.float32)
        + np.array([0.12, 0.015, 0.02], dtype=np.float32),
        0.0,
        1.0,
    ).astype(np.float32)
    mat_crystal_red = pbr.make_pbr_textured_material(
        "SlobCrimsonCrystal",
        cred_a,
        roughness=0.18,
        metallic=0.26,
        emission_color=(0.72, 0.08, 0.08),
        emission_strength=0.34,
        jpeg_quality=76,
    )

    flesh_a, _flesh_r, _flesh_b = pbr.gen_organic_pustule_maps(
        size=256, seed=85, core=(0.58, 0.07, 0.08), dark=(0.15, 0.02, 0.025)
    )
    mat_flesh = pbr.make_pbr_textured_material(
        "SlobVisceralFlesh",
        flesh_a,
        roughness=0.14,
        metallic=0.04,
        jpeg_quality=76,
    )

    skin_a, _skin_r, _skin_b = pbr.gen_zombie_skin_maps(size=256, seed=17, blood_amount=0.34)
    skin_a = np.clip(skin_a * 1.38 + 0.10, 0.0, 1.0).astype(np.float32)
    mat_skin = pbr.make_pbr_textured_material(
        "SlobPaleSkin",
        skin_a,
        roughness=0.46,
        metallic=0.02,
        jpeg_quality=76,
    )

    bone_a, _bone_r, _bone_b = pbr.gen_stained_bone_maps(size=256, seed=71, blood=0.48)
    bone_a = np.clip(bone_a * 1.12 + 0.03, 0.0, 1.0).astype(np.float32)
    mat_bone = pbr.make_pbr_textured_material(
        "SlobIvoryBone",
        bone_a,
        roughness=0.40,
        metallic=0.03,
        jpeg_quality=76,
    )

    # Tamed vermilion-crimson multi-berry pustule material (emission 0.45 -> rich specular relief!)
    pust_a, pust_b = _gen_slob_pustule_maps(size=256, seed=81)
    mat_pustule = pbr.make_pbr_textured_material(
        "SlobCrimsonPustule",
        pust_a,
        bump_map=pust_b,
        bump_strength=0.48,
        roughness=0.14,
        metallic=0.0,
        emission_color=(0.88, 0.16, 0.12),
        emission_strength=0.45,
        jpeg_quality=76,
    )

    mat_eyes = make_material(
        bpy,
        "SlobEyeGlow",
        "#F9AB06",
        roughness=0.10,
        metallic=0.0,
        emission_hex="#FF6A08",
        emission_strength=4.2,
    )

    # =========================================================================
    # 1. HEAVY GROTESQUE MUSCULAR WET-TAR HIDE (Gorilla torso, thick limbs, bulging arms)
    # =========================================================================
    bm_hide = bmesh.new()

    # Thick muscular organic legs planted solidly at z = 0 (heavy ape stance)
    for sx in (-1.0, 1.0):
        leg_spine = [
            (sx * 0.62, -0.02, 0.14, 0.22, 0.25),
            (sx * 0.66, 0.12, 0.56, 0.30, 0.32),
            (sx * 0.72, 0.02, 0.98, 0.28, 0.30),
            (sx * 0.65, 0.14, 1.40, 0.36, 0.38),
            (sx * 0.48, 0.22, 1.76, 0.38, 0.36),
        ]
        add_organic_tube(bm_hide, leg_spine, segments=10, noise_amp=0.08, seed=sx * 2.1)
        # Sculpted calf & quad muscle bellies
        add_uv_sphere(
            bm_hide,
            0.24,
            (sx * 0.70, 0.24, 0.64),
            scale=(0.85, 0.95, 1.25),
            segments=8,
            ring_count=5,
            organic_noise=0.10,
            seed=sx * 3.1,
        )

        # Grounded broad monstrous foot base seated cleanly at z = 0.0 (tangent along -Y -> rx=Z height, ry=X width)
        add_organic_tube(
            bm_hide,
            [
                (sx * 0.62, 0.22, 0.11, 0.11, 0.22),
                (sx * 0.62, -0.02, 0.12, 0.12, 0.28),
                (sx * 0.62, -0.24, 0.09, 0.09, 0.26),
            ],
            segments=8,
        )
        for toe_x, toe_len in [(-0.15, 0.22), (0.0, 0.27), (0.15, 0.21)]:
            add_organic_tube(
                bm_hide,
                [
                    (sx * 0.62 + toe_x, -0.22, 0.085, 0.074, 0.074),
                    (sx * 0.62 + toe_x * 1.25, -0.22 - toe_len, 0.052, 0.054, 0.048),
                ],
                segments=6,
            )

    # Massive hunched organic torso spine (tapered waist -> wide armored hunched back)
    torso_spine = [
        (0.0, 0.22, 1.56, 0.68, 0.46),
        (0.0, 0.24, 1.96, 0.80, 0.54),
        (0.02, 0.34, 2.46, 0.98, 0.68),
        (0.04, 0.44, 2.94, 1.08, 0.72),
        (0.04, 0.36, 3.24, 0.82, 0.58),
    ]
    add_organic_tube(bm_hide, torso_spine, segments=12, noise_amp=0.09, seed=4.2)

    # Layered grotesque trapezius & deltoid shoulder caps
    add_uv_sphere(
        bm_hide,
        0.52,
        (-0.88, 0.10, 3.02),
        scale=(1.12, 0.92, 0.96),
        segments=10,
        ring_count=6,
        organic_noise=0.14,
        seed=1.1,
    )
    add_uv_sphere(
        bm_hide,
        0.60,
        (0.96, 0.16, 3.08),
        scale=(1.16, 0.96, 1.02),
        segments=10,
        ring_count=6,
        organic_noise=0.14,
        seed=2.7,
    )
    # Hunched upper back muscular ridge (+Y)
    add_uv_sphere(
        bm_hide,
        0.70,
        (0.0, 0.56, 2.94),
        scale=(1.14, 0.84, 0.92),
        segments=10,
        ring_count=6,
        organic_noise=0.12,
        seed=3.5,
    )

    # HEAVIER GROTESQUE ASYMMETRICAL MUSCULAR ARMS (replacing rubber-hose tubes!)
    # Right arm (-X in Blender — sinewy bulging predator reach with thick forearm & knobby elbow)
    arm_neg_x = [
        (-0.96, 0.06, 3.00, 0.36, 0.32),
        (-1.44, -0.06, 2.66, 0.32, 0.28),  # bulging bicep
        (-1.80, -0.20, 2.22, 0.25, 0.24),  # knobby elbow joint
        (-2.06, -0.48, 1.66, 0.31, 0.27),  # thick mutated forearm belly
        (-2.16, -0.78, 1.08, 0.21, 0.19),  # heavy wrist
    ]
    add_organic_tube(bm_hide, arm_neg_x, segments=10, noise_amp=0.12, seed=7.1)
    # Sculpted muscle belly lobes on -X arm (bicep, elbow spur, brachioradialis forearm)
    add_uv_sphere(
        bm_hide, 0.28, (-1.42, -0.14, 2.66), scale=(1.22, 0.88, 0.92), rot=(0.0, 0.55, 0.0), segments=8, ring_count=5, organic_noise=0.12, seed=7.5
    )
    add_uv_sphere(
        bm_hide, 0.22, (-1.84, -0.10, 2.24), scale=(0.95, 1.15, 0.95), segments=7, ring_count=5, organic_noise=0.14, seed=7.9
    )
    add_uv_sphere(
        bm_hide, 0.28, (-2.05, -0.50, 1.68), scale=(0.94, 0.96, 1.32), rot=(0.40, 0.18, 0.0), segments=8, ring_count=5, organic_noise=0.12, seed=8.3
    )

    # Left arm (+X in Blender — colossal hyper-mutated club-arm!)
    arm_pos_x = [
        (1.00, 0.12, 3.04, 0.44, 0.38),
        (1.52, -0.04, 2.66, 0.42, 0.36),  # massive bicep/tricep swell
        (1.92, -0.20, 2.18, 0.33, 0.30),  # heavy elbow
        (2.18, -0.52, 1.58, 0.40, 0.34),  # colossal mutated crusher forearm
        (2.28, -0.86, 1.00, 0.26, 0.23),  # thick wrist
    ]
    add_organic_tube(bm_hide, arm_pos_x, segments=10, noise_amp=0.12, seed=9.4)
    # Sculpted muscle belly lobes on +X crusher arm
    add_uv_sphere(
        bm_hide, 0.36, (1.50, -0.12, 2.68), scale=(1.24, 0.92, 0.96), rot=(0.0, -0.52, 0.0), segments=8, ring_count=5, organic_noise=0.14, seed=9.8
    )
    add_uv_sphere(
        bm_hide, 0.28, (1.96, -0.08, 2.20), scale=(1.00, 1.18, 0.96), segments=7, ring_count=5, organic_noise=0.14, seed=10.2
    )
    add_uv_sphere(
        bm_hide, 0.36, (2.18, -0.54, 1.60), scale=(0.98, 1.00, 1.35), rot=(0.42, -0.20, 0.0), segments=8, ring_count=5, organic_noise=0.14, seed=10.6
    )

    # Broader monstrous clawed palms + opposable thumb + 4 thick gnarled curled fingers
    hand_specs = [
        (-1.0, (-2.18, -0.84, 1.04), 1.00),
        (1.0, (2.30, -0.92, 0.98), 1.15),
    ]
    for sx, hand_pos, h_sc in hand_specs:
        hx, hy, hz = hand_pos
        add_uv_sphere(
            bm_hide,
            0.24 * h_sc,
            (hx, hy, hz),
            scale=(1.08, 1.18, 0.88),
            segments=8,
            ring_count=5,
            organic_noise=0.10,
            seed=sx * 5.0,
        )
        # Opposable inner thumb curling inward
        thumb_spine = [
            (hx - sx * 0.18 * h_sc, hy - 0.06, hz - 0.02, 0.064 * h_sc, 0.056 * h_sc),
            (hx - sx * 0.28 * h_sc, hy - 0.20, hz - 0.16, 0.048 * h_sc, 0.044 * h_sc),
            (hx - sx * 0.24 * h_sc, hy - 0.28, hz - 0.30, 0.032 * h_sc, 0.028 * h_sc),
        ]
        add_organic_tube(bm_hide, thumb_spine, segments=6)
        # 4 thick curled clawed fingers
        for f_off in (-0.15, -0.05, 0.05, 0.15):
            fo = f_off * h_sc
            f_spine = [
                (hx + fo, hy - 0.10 * h_sc, hz - 0.04, 0.056 * h_sc, 0.050 * h_sc),
                (hx + fo * 1.28 + sx * 0.04, hy - 0.25 * h_sc, hz - 0.21 * h_sc, 0.042 * h_sc, 0.038 * h_sc),
                (hx + fo * 1.18 - sx * 0.06, hy - 0.32 * h_sc, hz - 0.38 * h_sc, 0.028 * h_sc, 0.026 * h_sc),
            ]
            add_organic_tube(bm_hide, f_spine, segments=6)

    new_mesh_object(
        bpy,
        "SlobObsidianHide",
        bm_hide,
        mat_hide,
        smooth=True,
        split_angle_deg=None,
        uv_scale=0.65,
        uv_mode="cylindrical",
        uv_z_range=(0.0, 3.6),
    )

    # =========================================================================
    # 2. TOWERING JAGGED BLACK OBSIDIAN & CRIMSON CRYSTAL ARMOR SPIRES
    # Erupting boldly ABOVE the shoulders up to z = 4.10m!
    # =========================================================================
    bm_crystal = bmesh.new()
    obsidian_spires = [
        # Colossal soaring obsidian fin blade erupting off +X shoulder
        ((0.60, 0.02, 2.94), (0.44, -0.18, 4.24), 0.26, 0.38, 5, 0.16),
        ((0.84, 0.14, 3.00), (0.94, 0.06, 4.10), 0.24, 0.30, 5, -0.18),
        ((1.08, 0.14, 2.96), (1.46, 0.14, 3.92), 0.21, 0.25, 5, 0.24),
        ((1.34, 0.06, 2.86), (1.92, -0.06, 3.56), 0.18, 0.20, 5, -0.16),
        ((0.72, -0.16, 3.00), (0.64, -0.52, 3.78), 0.17, 0.21, 5, 0.12),
        ((0.96, -0.10, 3.08), (1.24, -0.34, 3.68), 0.16, 0.17, 5, -0.14),
        # Bold jagged obsidian crystal ridge cascading down the entire +X arm
        ((1.42, 0.02, 2.74), (1.98, -0.02, 3.24), 0.17, 0.15, 5, 0.20),
        ((1.72, -0.10, 2.44), (2.30, -0.18, 2.86), 0.15, 0.14, 5, -0.22),
        ((1.98, -0.26, 2.04), (2.58, -0.28, 2.42), 0.14, 0.12, 5, 0.18),
        ((2.16, -0.48, 1.58), (2.74, -0.46, 1.92), 0.12, 0.10, 5, -0.15),
        ((2.26, -0.66, 1.24), (2.72, -0.62, 1.48), 0.09, 0.08, 5, 0.16),
        # Jagged obsidian collar spikes flanking the -X crimson pustule crater
        ((-0.44, 0.20, 3.08), (-0.32, 0.16, 3.84), 0.18, 0.22, 5, 0.16),
        ((-1.14, 0.18, 2.96), (-1.68, 0.14, 3.52), 0.17, 0.18, 5, -0.20),
        ((-1.42, 0.02, 2.66), (-1.94, -0.02, 2.96), 0.12, 0.11, 5, 0.15),
        ((-1.80, -0.18, 2.26), (-2.28, -0.14, 2.54), 0.11, 0.10, 5, -0.18),
        # Towering dorsal spine obsidian fins arcing along hunched back (+Y)
        ((0.12, 0.62, 3.06), (0.18, 1.28, 3.82), 0.22, 0.26, 5, 0.10),
        ((0.02, 0.72, 2.64), (0.04, 1.44, 3.16), 0.20, 0.24, 5, -0.12),
        ((-0.02, 0.66, 2.16), (-0.02, 1.30, 2.48), 0.17, 0.20, 5, 0.14),
        ((-0.48, 0.58, 2.86), (-0.86, 1.14, 3.36), 0.16, 0.18, 5, 0.22),
        ((0.54, 0.56, 2.90), (0.96, 1.12, 3.48), 0.17, 0.20, 5, -0.22),
    ]
    for b_pt, t_pt, rx, ry, sides, tw in obsidian_spires:
        add_crystal_spire(bm_crystal, b_pt, t_pt, rx, ry, sides=sides, twist=tw)
    new_mesh_object(bpy, "SlobObsidianCrystals", bm_crystal, mat_crystal, smooth=False, uv_scale=0.78)

    bm_cred = bmesh.new()
    crimson_shards = [
        ((0.92, 0.00, 3.10), (1.16, -0.22, 3.82), 0.12, 0.13, 5, 0.15),
        ((1.18, -0.04, 2.94), (1.60, -0.26, 3.52), 0.11, 0.12, 5, -0.18),
        ((1.44, -0.10, 2.68), (1.90, -0.32, 3.14), 0.10, 0.10, 5, 0.22),
        ((1.74, -0.20, 2.34), (2.22, -0.38, 2.74), 0.10, 0.09, 5, -0.16),
        ((2.04, -0.40, 1.78), (2.52, -0.58, 2.12), 0.09, 0.08, 5, 0.14),
        ((-0.58, 0.16, 3.12), (-0.52, 0.18, 3.68), 0.11, 0.11, 5, -0.20),
        ((0.36, 0.58, 3.04), (0.64, 1.08, 3.58), 0.12, 0.13, 5, 0.15),
        ((-0.26, 0.62, 2.92), (-0.48, 1.12, 3.38), 0.11, 0.11, 5, -0.15),
    ]
    for b_pt, t_pt, rx, ry, sides, tw in crimson_shards:
        add_crystal_spire(bm_cred, b_pt, t_pt, rx, ry, sides=sides, twist=tw)
    new_mesh_object(bpy, "SlobCrimsonCrystals", bm_cred, mat_crystal_red, smooth=False, uv_scale=0.88)

    # =========================================================================
    # 3. WET DARK-CRIMSON VISCERAL CHEST CAVITY & FLESHY PUSTULE BASE RIMS
    # =========================================================================
    bm_flesh = bmesh.new()
    add_uv_sphere(
        bm_flesh,
        0.72,
        (0.0, -0.14, 2.14),
        scale=(1.04, 0.70, 1.08),
        segments=11,
        ring_count=8,
        organic_noise=0.10,
        seed=3.1,
    )
    # Torn wet visceral flesh collar framing the recessed skull & gaping jaw
    add_organic_tube(
        bm_flesh,
        [
            (0.0, -0.20, 2.66, 0.45, 0.36),
            (0.0, -0.44, 2.70, 0.42, 0.33),
            (0.0, -0.60, 2.66, 0.34, 0.27),
        ],
        segments=10,
        noise_amp=0.12,
        seed=5.4,
    )
    # Dark bloody oral throat cavern inside gaping jaw
    add_uv_sphere(
        bm_flesh, 0.16, (0.0, -0.78, 2.62), scale=(1.05, 0.90, 0.95), segments=8, ring_count=5, organic_noise=0.10, seed=5.9
    )
    # Bloody visceral smear along the central sternum gap between flared ribs
    add_organic_tube(
        bm_flesh,
        [
            (0.0, -0.64, 2.46, 0.16, 0.08),
            (0.0, -0.68, 2.12, 0.22, 0.09),
            (0.0, -0.63, 1.76, 0.18, 0.08),
            (0.0, -0.54, 1.48, 0.12, 0.07),
        ],
        segments=8,
        noise_amp=0.14,
        seed=6.2,
    )
    # Organic fleshy base rims & ruptured necrotic crater beds cradling each pustule cluster!
    for cx, cy, cz, cr in [
        (-0.84, -0.10, 3.28, 0.40),
        (0.06, -0.28, 3.28, 0.42),
        (0.04, 0.64, 3.24, 0.34),
    ]:
        add_uv_sphere(
            bm_flesh,
            cr,
            (cx, cy, cz),
            scale=(1.18, 1.04, 0.56),
            segments=10,
            ring_count=6,
            organic_noise=0.18,
            seed=cx * 3.0 + cz,
        )
    new_mesh_object(
        bpy,
        "SlobVisceralFlesh",
        bm_flesh,
        mat_flesh,
        smooth=True,
        split_angle_deg=None,
        uv_scale=0.95,
        uv_mode="cylindrical",
        uv_z_range=(1.4, 3.4),
    )

    # =========================================================================
    # 4. SCULPTED GROTESQUE GAUNT PALE SKULL & SNARLING JAW (Recessed in Chest)
    # =========================================================================
    bm_skin = bmesh.new()
    # Sculpted gaunt cranium
    add_uv_sphere(
        bm_skin,
        0.29,
        (0.0, -0.60, 2.86),
        scale=(0.88, 1.04, 1.06),
        segments=12,
        ring_count=8,
        organic_noise=0.08,
        seed=8.8,
    )
    # Heavy furrowed split supraorbital brow ridges overhanging eye sockets
    for sx in (-1.0, 1.0):
        add_organic_tube(
            bm_skin,
            [
                (sx * 0.03, -0.88, 2.94, 0.056, 0.046),
                (sx * 0.14, -0.86, 2.97, 0.058, 0.048),
                (sx * 0.23, -0.76, 2.92, 0.046, 0.040),
            ],
            segments=6,
            noise_amp=0.08,
            seed=11.0 + sx,
        )
        # Sharp flared angular zygomatic cheekbones framing hollow cheeks
        add_organic_tube(
            bm_skin,
            [
                (sx * 0.22, -0.68, 2.84, 0.046, 0.042),
                (sx * 0.18, -0.82, 2.78, 0.052, 0.044),
                (sx * 0.10, -0.85, 2.74, 0.040, 0.036),
            ],
            segments=6,
            noise_amp=0.08,
            seed=12.0 + sx,
        )
    # Exposed nasal ridge & snarling upper maxilla arch
    add_box(bm_skin, (0.06, 0.13, 0.10), (0.0, -0.85, 2.83), (0.22, 0.0, 0.0), bevel=0.015)
    add_organic_tube(
        bm_skin,
        [
            (-0.14, -0.76, 2.72, 0.048, 0.042),
            (0.0, -0.88, 2.71, 0.052, 0.046),
            (0.14, -0.76, 2.72, 0.048, 0.042),
        ],
        segments=6,
        noise_amp=0.06,
        seed=13.2,
    )
    # Anatomically hinged gaping lower mandible jawbone with strong chin
    add_organic_tube(
        bm_skin,
        [
            (-0.20, -0.60, 2.76, 0.048, 0.044),
            (-0.16, -0.74, 2.58, 0.052, 0.046),
            (0.0, -0.87, 2.48, 0.060, 0.052),
            (0.16, -0.74, 2.58, 0.052, 0.046),
            (0.20, -0.60, 2.76, 0.048, 0.044),
        ],
        segments=7,
        noise_amp=0.08,
        seed=14.4,
    )
    new_mesh_object(bpy, "SlobPaleSkull", bm_skin, mat_skin, smooth=True, split_angle_deg=None, uv_scale=1.25)

    # =========================================================================
    # 5. DRAMATIC V-SPLAYED CURVED IVORY RIBCAGE, CROOKED FANGS & LONGER CURVED CLAWS
    # =========================================================================
    bm_bone = bmesh.new()
    # Central jagged exposed vertebral spine notches down lower sternum
    for i in range(8):
        sz = 1.48 + i * 0.14
        sy = -0.64 - math.sin((i / 7.0) * math.pi) * 0.08
        w = 0.085 + math.sin((i / 7.0) * math.pi) * 0.045
        add_uv_sphere(
            bm_bone, w, (0.0, sy, sz), scale=(1.15, 0.72, 0.48), segments=7, ring_count=4
        )

    # 7 pairs of wide V-splayed curved bone ribs flaring sharply UP & OUT
    for i in range(7):
        t = i / 6.0
        rz = 1.54 + i * 0.145
        span_x = 0.48 + t * 0.56 + math.sin(t * math.pi) * 0.10
        flare_z = 0.22 + t * 0.42
        thick_y = 0.036 + (1.0 - abs(t - 0.5)) * 0.012
        thick_z = 0.044 + (1.0 - abs(t - 0.5)) * 0.014
        for sx in (-1.0, 1.0):
            rib_spine = [
                (sx * 0.11, -0.68, rz, thick_y * 0.85, thick_z * 0.85),
                (sx * (span_x * 0.36), -0.71, rz + flare_z * 0.28, thick_y, thick_z * 1.05),
                (sx * (span_x * 0.70), -0.56, rz + flare_z * 0.66, thick_y * 0.90, thick_z * 0.92),
                (sx * (span_x * 0.96), -0.26, rz + flare_z * 0.96, thick_y * 0.68, thick_z * 0.72),
                (sx * (span_x * 1.04), 0.04, rz + flare_z * 1.12, thick_y * 0.42, thick_z * 0.44),
            ]
            add_organic_tube(bm_bone, rib_spine, segments=6, cap_start=True, cap_end=True)

    # Crooked jagged upper & lower fangs
    for tx in (-0.110, -0.055, 0.0, 0.055, 0.110):
        fang_len = 0.13 if abs(tx) > 0.08 else 0.10
        add_cylinder_between(
            bm_bone, (tx, -0.89, 2.68), (tx * 0.92, -0.91, 2.68 - fang_len), 0.020, 0.004, segments=5
        )
    for tx in (-0.085, -0.028, 0.028, 0.085):
        add_cylinder_between(
            bm_bone, (tx, -0.85, 2.52), (tx * 0.92, -0.89, 2.62), 0.018, 0.004, segments=5
        )

    # Longer, heavier curved ivory talon claws on hands (fingers + thumb) and toes
    for sx, hand_pos, h_sc in hand_specs:
        hx, hy, hz = hand_pos
        # Thumb claw
        t_claw = [
            (hx - sx * 0.24 * h_sc, hy - 0.28, hz - 0.30, 0.030 * h_sc, 0.026 * h_sc),
            (hx - sx * 0.16 * h_sc, hy - 0.32, hz - 0.45 * h_sc, 0.016 * h_sc, 0.015 * h_sc),
            (hx - sx * 0.06 * h_sc, hy - 0.26, hz - 0.56 * h_sc, 0.004, 0.004),
        ]
        add_organic_tube(bm_bone, t_claw, segments=5)
        for f_off in (-0.15, -0.05, 0.05, 0.15):
            fo = f_off * h_sc
            claw_spine = [
                (hx + fo * 1.18 - sx * 0.06, hy - 0.32 * h_sc, hz - 0.37 * h_sc, 0.030 * h_sc, 0.026 * h_sc),
                (hx + fo * 1.10 - sx * 0.16, hy - 0.30 * h_sc, hz - 0.56 * h_sc, 0.016 * h_sc, 0.015 * h_sc),
                (hx + fo * 1.02 - sx * 0.24, hy - 0.21 * h_sc, hz - 0.72 * h_sc, 0.004, 0.004),
            ]
            add_organic_tube(bm_bone, claw_spine, segments=5)

    for sx in (-1.0, 1.0):
        for toe_x, toe_len in [(-0.15, 0.22), (0.0, 0.27), (0.15, 0.21)]:
            add_cylinder_between(
                bm_bone,
                (sx * 0.62 + toe_x * 1.25, -0.22 - toe_len, 0.052),
                (sx * 0.62 + toe_x * 1.35, -0.37 - toe_len, 0.018),
                0.036,
                0.007,
                segments=5,
            )
    new_mesh_object(
        bpy,
        "SlobBoneRibcage",
        bm_bone,
        mat_bone,
        smooth=True,
        split_angle_deg=None,
        uv_scale=0.95,
        uv_mode="cylindrical",
        uv_z_range=(0.0, 3.2),
    )

    # =========================================================================
    # 6. ORGANIC MULTI-BERRY VERMILION PUSTULE CLUSTERS (Tamed Specular Relief!)
    # Aligned with entities3d.ts crit zones:
    #   Left shoulder (-X): Blender (-0.78, -0.15, 3.45)
    #   Upper center:       Blender (+0.08, -0.28, 3.62)
    # =========================================================================
    bm_pustule = bmesh.new()

    def add_berry_cluster(
        center: tuple[float, float, float],
        berries: list[tuple[float, float, float, float]],
        seed_base: float = 1.0,
    ) -> None:
        cx, cy, cz = center
        for idx_b, (dx, dy, dz, br) in enumerate(berries):
            add_uv_sphere(
                bm_pustule,
                br,
                (cx + dx, cy + dy, cz + dz),
                scale=(1.05, 1.02, 0.95),
                segments=8,
                ring_count=5,
                organic_noise=0.07,
                seed=seed_base + idx_b * 1.7,
            )

    # Cluster A: Upper Center Neck/Collarbone Multi-Berry Pustule Sac above skull
    add_berry_cluster(
        (0.06, -0.34, 3.46),
        [
            (0.00, -0.06, 0.06, 0.21),
            (-0.19, -0.06, 0.00, 0.18),
            (0.19, -0.05, 0.02, 0.18),
            (0.00, -0.20, -0.08, 0.18),
            (-0.15, -0.18, -0.10, 0.16),
            (0.15, -0.18, -0.09, 0.16),
            (-0.26, 0.04, 0.12, 0.16),
            (0.24, 0.06, 0.14, 0.16),
            (-0.11, 0.02, 0.22, 0.17),
            (0.11, 0.00, 0.23, 0.17),
            (0.00, -0.10, 0.24, 0.16),
            (-0.24, -0.14, 0.12, 0.15),
            (0.22, -0.14, 0.14, 0.15),
            (0.00, 0.14, 0.16, 0.16),
            (-0.09, -0.24, 0.05, 0.15),
            (0.10, -0.24, 0.06, 0.15),
        ],
        seed_base=10.0,
    )

    # Cluster B: Towering -X Shoulder Multi-Berry Pustule Cluster
    add_berry_cluster(
        (-0.84, -0.14, 3.48),
        [
            (0.00, -0.04, 0.08, 0.21),
            (-0.19, 0.02, 0.02, 0.18),
            (0.18, -0.04, 0.06, 0.18),
            (-0.04, -0.19, -0.02, 0.18),
            (-0.22, -0.15, -0.04, 0.16),
            (0.14, -0.17, -0.04, 0.16),
            (-0.12, 0.12, 0.18, 0.17),
            (0.10, 0.10, 0.19, 0.17),
            (-0.02, -0.06, 0.25, 0.16),
            (-0.28, 0.08, 0.12, 0.15),
            (-0.30, -0.04, -0.06, 0.15),
            (0.22, 0.06, 0.10, 0.15),
            (-0.14, -0.16, 0.15, 0.15),
            (0.06, -0.14, 0.16, 0.15),
            (-0.08, 0.20, 0.06, 0.15),
        ],
        seed_base=40.0,
    )

    # Cluster C: Upper Back (+Y) Multi-Berry Pustule Cluster (visible from rear)
    add_berry_cluster(
        (0.04, 0.72, 3.38),
        [
            (0.00, 0.06, 0.04, 0.19),
            (-0.18, 0.04, 0.02, 0.17),
            (0.18, 0.04, 0.04, 0.17),
            (0.00, 0.16, -0.08, 0.16),
            (-0.12, 0.12, 0.16, 0.15),
            (0.14, 0.12, 0.15, 0.15),
            (-0.22, 0.14, -0.06, 0.14),
            (0.22, 0.12, -0.06, 0.14),
        ],
        seed_base=70.0,
    )

    # Cluster D: Small secondary orange-vermilion pustule pocket nestled on upper chest flank
    add_berry_cluster(
        (0.46, -0.52, 2.56),
        [
            (0.00, -0.04, 0.02, 0.13),
            (0.11, -0.02, -0.06, 0.11),
            (-0.08, -0.05, -0.09, 0.10),
        ],
        seed_base=95.0,
    )

    new_mesh_object(
        bpy,
        "SlobCrimsonPustules",
        bm_pustule,
        mat_pustule,
        smooth=True,
        split_angle_deg=None,
        uv_scale=1.65,
        uv_mode="cylindrical",
        uv_z_range=(3.1, 3.9),
    )

    # =========================================================================
    # 7. GLOWING MOLTEN AMBER-ORANGE EYES DEEP IN SKULL SOCKETS
    # =========================================================================
    bm_eyes = bmesh.new()
    for sx in (-0.105, 0.105):
        add_uv_sphere(
            bm_eyes, 0.044, (sx, -0.875, 2.86), scale=(1.25, 0.70, 0.72), segments=8, ring_count=6
        )
    new_mesh_object(bpy, "SlobEyes", bm_eyes, mat_eyes, smooth=True, split_angle_deg=None, uv_scale=None)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "operator-drone")
    if variant == "operator-drone":
        build_operator_drone(bpy)
    elif variant == "slob-boss":
        build_slob_boss(bpy)
    else:
        raise ValueError(f"Unknown enemies_and_drone variant: {variant!r}")
