"""Procedural Blender generator for Sludge Squad 3D Environment Props.

Variants (via params["variant"]):
  - "sludge-nest":      Organic twisting glossy obsidian-tar sinew ribs curving over a dark wet
                        central spawning maw crater, weeping tar strands, and clustered glowing
                        magenta-crimson & vermilion-amber bio-sacs (pivot: bottom-center, 4.8m).
  - "dead-pine":        Realistic Pacific Northwest weathered forest conifer with ridged gnarled
                        trunk, splayed roots, crooked deadwood snag limbs, hanging swamp moss,
                        and layered feathery 3-tier drooping conifer fronds (pivot: bottom-center, 7.2m).
  - "winch-pylon":      Chamfered reinforced concrete plinth with anchor bolts, flanged steel winch
                        bollard, diagonal hazard-amber warning collar, forged steel D-ring shackle,
                        and wire-caged glowing amber top strobe beacon (pivot: bottom-center, 2.4m).
  - "explosive-barrel": Classic ribbed 55-gallon red industrial fuel drum with 2 raised rolling
                        hoops, rolled chimes, top bung plugs, hazard-yellow midsection stripe,
                        and industrial grime bands (pivot: bottom-center, 1.18m).
  - "supply-crate":     Heavy tactical military hard-case ammo trunk (~1.55m x 1.02m) with olive-drab
                        ribbed molded body, beveled lid, rubber corner bumpers, steel toggle latches,
                        side carry handles, and hazard-amber trim strip (pivot: bottom-center, 0.96m).
  - "tendril-arch":     Colossal ~12m wide organic arch inspired by Ref 04: intertwined glossy
                        wet obsidian-tar braids arcing high over the valley road, weeping tar
                        filaments, glowing arterial crimson veins, and hanging ruby bio-pods
                        (pivot: bottom-center, 9.5m).
  - "sludge-nest-crater": Destroyed Sludge Nest blast crater (~4.9m wide): torn jagged glossy
                        obsidian-tar volcano rim with severed smoking tendril stumps, ash-crusted
                        ejecta debris rocks, and a recessed cracked glowing-magma volcanic basin
                        (pivot: bottom-center, 4.9m max extent).
  - "mossy-boulder":    Single-mesh, single-material sculpted PNW wet basalt boulder with mossy
                        olive-green top-cap patina and mud-stained base for 1-draw ThinInstance
                        batching (pivot: center, 1.55m max extent, 1 mesh, 1 material).
  - "fallen-log":       Single-mesh, single-material gnarled weathered PNW cedar/spruce log
                        oriented along Blender Z with furrowed wet mossy bark, broken branch
                        stubs, and jagged splintered hollow ends for 1-draw ThinInstance
                        batching (pivot: center, 4.2m max extent, 1 mesh, 1 material).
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


def new_mesh_object(
    bpy: Any,
    name: str,
    bm: bmesh.types.BMesh,
    mat: Any,
    *,
    smooth_angle_deg: float | None = 42.0,
    uv_mode: str = "none",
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
    """Merge `tmp` into `bm` while preserving active UV coordinates."""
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


def apply_cylindrical_with_planar_caps_uvs(
    bm: bmesh.types.BMesh,
    *,
    scale_u: float = 2.0,
    scale_v: float = 1.0,
    z_min: float = 0.0,
    z_max: float = 1.18,
    cap_scale: float = 0.90,
    cap_offset_u: float = 0.50,
    cap_offset_v: float = 0.63,
) -> None:
    """Apply cylindrical UVs on side walls and distortion-free planar XY UVs on top/bottom caps."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    uv_layer = bm.loops.layers.uv.verify()
    inv_span = 1.0 / max(1e-5, z_max - z_min)
    inv_two_pi = 1.0 / (2.0 * math.pi)
    half_u = 0.5 * abs(scale_u)

    for face in bm.faces:
        if abs(face.normal.z) > 0.7:
            for loop in face.loops:
                co = loop.vert.co
                loop[uv_layer].uv = (
                    co.x * cap_scale + cap_offset_u,
                    co.y * cap_scale + cap_offset_v,
                )
        else:
            coords: list[tuple[float, float]] = []
            for loop in face.loops:
                co = loop.vert.co
                u = (math.atan2(co.y, co.x) * inv_two_pi + 0.5) * scale_u
                v = ((co.z - z_min) * inv_span) * scale_v
                coords.append((u, v))
            if len(coords) >= 3 and half_u > 1e-6:
                u_vals = [c[0] for c in coords]
                if max(u_vals) - min(u_vals) > half_u:
                    mid_u = (max(u_vals) + min(u_vals)) * 0.5
                    coords = [(u + scale_u if u < mid_u else u, v) for u, v in coords]
            for loop, uv in zip(face.loops, coords):
                loop[uv_layer].uv = uv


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


def add_icosphere(
    bm: bmesh.types.BMesh,
    radius: float,
    loc: tuple[float, float, float],
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
    subdivisions: int = 2,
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
                + wobble_amp * math.sin(d.x * 5.2 + wobble_seed) * math.cos(d.y * 4.7 - wobble_seed)
                + wobble_amp * 0.6 * math.sin(d.z * 6.1 + wobble_seed * 1.7)
            )
            v.co *= bump
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0)), verts=tmp.verts
    )
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(loc)), verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_lathe_z(
    bm: bmesh.types.BMesh,
    profile_zr: list[tuple[float, float]],
    segments: int = 20,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    cap_bottom: bool = True,
    cap_top: bool = True,
    ridge_amp: float = 0.0,
    ridge_freq: int = 0,
    ridge_phase: float = 0.0,
    z_wave_amp: float = 0.0,
    z_wave_freq: int = 0,
) -> None:
    """Smooth lathe-turned solid around +Z with optional organic fluting or edge z-wave."""
    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    n_rings = len(profile_zr)
    for ring_idx, (z, r) in enumerate(profile_zr):
        ring: list[bmesh.types.BMVert] = []
        rad_base = max(r, 1e-5)
        is_edge = ring_idx == 0 or ring_idx == n_rings - 1
        for i in range(segments):
            ang = (2.0 * math.pi * i) / segments
            rad = rad_base
            if ridge_amp > 1e-6 and ridge_freq > 0:
                rad *= 1.0 + ridge_amp * math.sin(ang * ridge_freq + ridge_phase + ring_idx * 0.25)
            z_off = 0.0
            if z_wave_amp > 1e-6 and z_wave_freq > 0 and is_edge:
                z_off = z_wave_amp * math.sin(ang * z_wave_freq + ridge_phase + ring_idx * 1.1)
            ring.append(tmp.verts.new((math.cos(ang) * rad, math.sin(ang) * rad, z + z_off)))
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

    if loc != (0.0, 0.0, 0.0):
        bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(loc)), verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_swept_tube(
    bm: bmesh.types.BMesh,
    points: list[tuple[float, float, float]],
    radii: list[float],
    segments: int = 10,
    cap_start: bool = True,
    cap_end: bool = True,
    ridge_amp: float = 0.0,
    ridge_freq: int = 0,
    twist_rate: float = 0.0,
    phase: float = 0.0,
) -> None:
    """Sweeps a smooth lofted tube along a 3D spline with optional organic helical ridges."""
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
    n_pts = len(vecs)
    for i, (pt, rad) in enumerate(zip(vecs, radii)):
        t = tangents[i]
        if i > 0:
            rot_q = tangents[i - 1].rotation_difference(t)
            normal = (rot_q @ normal).normalized()
        normal = (normal - t * normal.dot(t)).normalized()
        binormal = t.cross(normal).normalized()

        frac = i / max(1, n_pts - 1)
        twist_ang = phase + frac * twist_rate
        ring: list[bmesh.types.BMVert] = []
        r_base = max(rad, 1e-5)
        for s in range(segments):
            ang = (2.0 * math.pi * s) / segments
            r = r_base
            if ridge_amp > 1e-6 and ridge_freq > 0:
                r *= 1.0 + ridge_amp * math.sin(ang * ridge_freq + twist_ang)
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


def add_crystal_shard(
    bm: bmesh.types.BMesh,
    base: tuple[float, float, float],
    tip: tuple[float, float, float],
    radius: float,
    sides: int = 5,
) -> None:
    """Builds a faceted tapered obsidian-sludge crystal spire."""
    v0 = Vector(base)
    v1 = Vector(tip)
    delta = v1 - v0
    length = delta.length
    if length < 1e-5:
        return
    axis = delta.normalized()
    quat = Vector((0.0, 0.0, 1.0)).rotation_difference(axis)
    prof = [
        (0.0, radius * 0.78),
        (length * 0.25, radius),
        (length * 0.76, radius * 0.62),
        (length, radius * 0.04),
    ]
    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for z, r in prof:
        ring = []
        for s in range(sides):
            ang = (2.0 * math.pi * s) / sides
            ring.append(tmp.verts.new((math.cos(ang) * r, math.sin(ang) * r, z)))
        rings.append(ring)
    for k in range(len(rings) - 1):
        for s in range(sides):
            ns = (s + 1) % sides
            try:
                tmp.faces.new((rings[k][s], rings[k][ns], rings[k + 1][ns], rings[k + 1][s]))
            except ValueError:
                pass
    try:
        tmp.faces.new(list(reversed(rings[0])))
        tmp.faces.new(rings[-1])
    except ValueError:
        pass
    xform = Matrix.Translation(v0) @ quat.to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


# ==============================================================================
# 1. SLUDGE NEST (targetHeight: 4.8, 4,000-6,500 tris, <= 8 materials)
# ==============================================================================


def build_sludge_nest(bpy: Any) -> None:
    """Living obsidian-crimson Sludge Hive: twisting glossy obsidian-tar sinew ribs arched over
    a dark wet central spawning maw crater, flanked by weeping tar filaments, creeping root
    buttresses, and clustered glowing magenta-crimson & vermilion-amber bio-sacs (zero neon-green)."""
    # 5 materials (<= 8 budget), shared flowing obsidian-tar maps to stay comfortably <= 250 KB
    tar_alb, _, tar_bump = pbr.gen_flowing_sludge_tar_maps(
        size=256,
        seed=66,
        vein_color=(0.92, 0.09, 0.11),
        amber_accent=(1.0, 0.36, 0.12),
        vein_density=0.48,
        roughness_min=0.10,
        roughness_max=0.18,
    )
    mat_tar = pbr.make_pbr_textured_material(
        "SludgeFlowingTar",
        tar_alb,
        bump_map=tar_bump,
        bump_strength=0.44,
        metallic=0.08,
        roughness=0.14,
        jpeg_quality=70,
    )
    mat_maw = make_material(bpy, "SludgeMawObsidian", "#0E1218", roughness=0.10, metallic=0.12)
    mat_membrane = make_material(bpy, "SludgeWetMembrane", "#280C12", roughness=0.16, metallic=0.06)

    crimson_alb, _, _ = pbr.gen_organic_pustule_maps(
        size=256, seed=81, core=(0.94, 0.15, 0.28), dark=(0.22, 0.02, 0.05)
    )
    mat_crimson = pbr.make_pbr_textured_material(
        "SludgeCrimsonBioSac",
        crimson_alb,
        metallic=0.0,
        roughness=0.14,
        emission_color=(0.90, 0.14, 0.28),
        emission_strength=1.45,
        jpeg_quality=70,
    )
    vermilion_alb, _, _ = pbr.gen_organic_pustule_maps(
        size=128, seed=86, core=(1.0, 0.36, 0.12), dark=(0.42, 0.04, 0.04)
    )
    mat_vermilion = pbr.make_pbr_textured_material(
        "SludgeVermilionCore",
        vermilion_alb,
        metallic=0.0,
        roughness=0.15,
        emission_color=(1.0, 0.32, 0.11),
        emission_strength=1.72,
        jpeg_quality=72,
    )

    # --- 1. Fluted Obsidian-Tar Crater Basin & 8 Sinuous Creeping Root Buttresses (z=0) ---
    bm_mound = bmesh.new()
    mound_profile = [
        (0.00, 2.62),
        (0.26, 2.34),
        (0.62, 1.92),
        (0.98, 1.54),
        (1.26, 1.32),
        (1.30, 1.14),
        (1.12, 0.94),
        (0.74, 0.78),
        (0.48, 0.42),
    ]
    add_lathe_z(
        bm_mound,
        mound_profile,
        segments=20,
        cap_bottom=True,
        cap_top=True,
        ridge_amp=0.09,
        ridge_freq=7,
    )
    for i in range(8):
        ang = (2.0 * math.pi * i) / 8.0 + 0.16
        sway = 0.14 if i % 2 == 0 else -0.14
        root_pts = [
            (math.cos(ang) * 1.14, math.sin(ang) * 1.14, 1.02),
            (math.cos(ang + sway * 0.6) * 1.72, math.sin(ang + sway * 0.6) * 1.72, 0.58),
            (math.cos(ang - sway * 0.4) * 2.32, math.sin(ang - sway * 0.4) * 2.32, 0.22),
            (math.cos(ang + sway * 0.3) * 2.84, math.sin(ang + sway * 0.3) * 2.84, 0.03),
        ]
        add_swept_tube(
            bm_mound,
            root_pts,
            [0.34, 0.27, 0.19, 0.075],
            segments=7,
            ridge_amp=0.16,
            ridge_freq=3,
            phase=i * 0.85,
        )
    new_mesh_object(
        bpy, "SludgeCraterMound", bm_mound, mat_tar, smooth_angle_deg=65.0, uv_mode="box", uv_scale=0.36
    )

    # --- 2. Six Twisting Obsidian-Tar Sinew Ribs Arching Over Open Spawning Maw ---
    bm_tendril = bmesh.new()
    rib_mid_anchors: list[tuple[float, float, float]] = []
    rib_upper_anchors: list[tuple[float, float, float]] = []
    drip_origins: list[tuple[float, float, float]] = []
    for i in range(6):
        base_ang = (2.0 * math.pi * i) / 6.0 + 0.24
        twist_dir = 1.0 if i % 2 == 0 else -1.0
        h_scale = 1.05 if i % 2 == 0 else 0.91
        radial_curve = [1.56, 2.02, 2.26, 2.04, 1.56, 1.02, 0.64, 0.46]
        z_curve = [0.22, 0.96, 1.98, 3.08, 3.96, 4.54, 4.78, 4.44]
        rads = [0.43, 0.37, 0.31, 0.26, 0.20, 0.145, 0.085, 0.030]
        pts: list[tuple[float, float, float]] = []
        for s in range(len(radial_curve)):
            frac = s / (len(radial_curve) - 1)
            a = base_ang + twist_dir * (0.52 * frac + 0.14 * math.sin(frac * math.pi * 2.0))
            r = radial_curve[s]
            z = z_curve[s] * h_scale
            pts.append((math.cos(a) * r, math.sin(a) * r, z))
        rib_mid_anchors.append(pts[2])
        rib_upper_anchors.append(pts[3])
        drip_origins.append(pts[4])
        drip_origins.append(pts[5])

        add_swept_tube(
            bm_tendril,
            pts,
            rads,
            segments=9,
            ridge_amp=0.19,
            ridge_freq=4,
            twist_rate=5.0 * twist_dir,
            phase=i * 1.15,
        )
        # Secondary sinuous clawed outer offshoot branch
        a_mid = base_ang + twist_dir * 0.30
        p_b0 = pts[2]
        p_b1 = (math.cos(a_mid) * 2.72, math.sin(a_mid) * 2.72, z_curve[2] * h_scale + 0.38)
        p_b2 = (
            math.cos(a_mid + 0.18 * twist_dir) * 2.98,
            math.sin(a_mid + 0.18 * twist_dir) * 2.98,
            z_curve[2] * h_scale + 0.94,
        )
        add_swept_tube(bm_tendril, [p_b0, p_b1, p_b2], [0.18, 0.105, 0.025], segments=6, ridge_amp=0.14, ridge_freq=3)

        # Intertwining muscular sinew cord wrapping lower trunk
        knot_pts = []
        for s in range(6):
            frac = s / 5.0
            a = base_ang + twist_dir * (0.38 * frac) + 0.20 * math.sin(frac * math.pi * 2.4)
            r = 1.44 + 0.74 * math.sin(frac * math.pi * 0.85) + 0.12 * math.cos(frac * math.pi * 3.0)
            z = 0.26 + frac * 2.80 * h_scale
            knot_pts.append((math.cos(a) * r, math.sin(a) * r, z))
        add_swept_tube(bm_tendril, knot_pts, [0.145, 0.12, 0.10, 0.08, 0.055, 0.024], segments=6)

    new_mesh_object(
        bpy, "SludgeGnarledTendrils", bm_tendril, mat_tar, smooth_angle_deg=62.0, uv_mode="box", uv_scale=0.40
    )

    # --- 3. Dark Wet Central Spawning Maw Throat, Rim Fang Spurs & Weeping Tar Drips ---
    bm_maw = bmesh.new()
    maw_funnel = [
        (0.46, 0.56),
        (0.76, 0.76),
        (1.06, 0.94),
        (1.24, 1.04),
        (1.18, 0.90),
    ]
    add_lathe_z(
        bm_maw,
        maw_funnel,
        segments=18,
        cap_bottom=True,
        cap_top=False,
        ridge_amp=0.07,
        ridge_freq=6,
    )
    # Jagged glossy obsidian rim spurs flaring outward from the crater collar
    for i in range(10):
        ang = (2.0 * math.pi * i) / 10.0 + (0.10 if i % 2 else -0.09)
        ca, sa = math.cos(ang), math.sin(ang)
        r_base = 1.38 + (i % 3) * 0.22
        z_base = 0.44 + (i % 2) * 0.20
        tilt_out = 0.48 + (i % 3) * 0.22
        h = 0.78 + (i % 3) * 0.26
        add_crystal_shard(
            bm_maw,
            (ca * r_base, sa * r_base, z_base),
            (ca * (r_base + tilt_out), sa * (r_base + tilt_out), z_base + h),
            radius=0.15 + (i % 2) * 0.04,
            sides=5,
        )
    # Weeping glossy tar filaments dripping down from arching ribs
    for idx, (dx, dy, dz) in enumerate(drip_origins):
        drop_len = 0.65 + (idx % 3) * 0.26
        inward = Vector((-dx, -dy, 0.0))
        if inward.length > 1e-4:
            inward.normalize()
        d_pts = [
            (dx + inward.x * 0.12, dy + inward.y * 0.12, dz - 0.06),
            (dx + inward.x * 0.18, dy + inward.y * 0.18, dz - drop_len * 0.55),
            (dx + inward.x * 0.15, dy + inward.y * 0.15, dz - drop_len),
        ]
        add_swept_tube(bm_maw, d_pts, [0.075, 0.036, 0.018], segments=5)
    new_mesh_object(bpy, "SludgeSpawningMaw", bm_maw, mat_maw, smooth_angle_deg=44.0)

    # --- 4. Wet Dark Maroon Maw Lip Collar & Sinew Cradle Tendons ---
    bm_membrane = bmesh.new()
    for i in range(8):
        ang = (2.0 * math.pi * i) / 8.0 + 0.22
        ca, sa = math.cos(ang), math.sin(ang)
        add_icosphere(
            bm_membrane,
            0.34 + (i % 2) * 0.06,
            (ca * 1.06, sa * 1.06, 1.24 + (i % 2) * 0.05),
            scale=(1.15, 0.92, 0.72),
            subdivisions=1,
            wobble_amp=0.12,
            wobble_seed=float(i) * 1.4,
        )
    for i in range(6):
        ang = (2.0 * math.pi * i) / 6.0 + 0.24
        ca, sa = math.cos(ang), math.sin(ang)
        add_swept_tube(
            bm_membrane,
            [(ca * 1.02, sa * 1.02, 1.20), (ca * 1.38, sa * 1.38, 1.88), (ca * 1.54, sa * 1.54, 2.55)],
            [0.14, 0.10, 0.045],
            segments=5,
        )
    new_mesh_object(bpy, "SludgeBiomassCollar", bm_membrane, mat_membrane, smooth_angle_deg=68.0)

    # --- 5. Clustered Glossy Magenta-Crimson Bio-Sacs Nested Inside Tar Ribs & Rim ---
    bm_crimson = bmesh.new()
    # Clusters anchored directly onto inner rib spine points (zero floating!)
    for idx, (ax, ay, az) in enumerate(rib_upper_anchors):
        inward = Vector((-ax, -ay, 0.0)).normalized()
        side = Vector((-inward.y, inward.x, 0.0))
        add_icosphere(
            bm_crimson,
            0.27 + (idx % 2) * 0.04,
            (ax + inward.x * 0.16, ay + inward.y * 0.16, az),
            scale=(1.04, 0.94, 1.18),
            subdivisions=2,
            wobble_amp=0.08,
            wobble_seed=float(idx) * 2.1,
        )
        # Companion berry sac nestled right beside primary sac
        add_icosphere(
            bm_crimson,
            0.18,
            (ax + inward.x * 0.18 + side.x * 0.20, ay + inward.y * 0.18 + side.y * 0.20, az - 0.18),
            scale=(1.0, 0.92, 1.12),
            subdivisions=1,
            wobble_amp=0.07,
            wobble_seed=float(idx) * 3.1 + 1.0,
        )
    for idx, (mx, my, mz) in enumerate(rib_mid_anchors):
        inward = Vector((-mx, -my, 0.0)).normalized()
        add_icosphere(
            bm_crimson,
            0.22 + (idx % 2) * 0.04,
            (mx + inward.x * 0.22, my + inward.y * 0.22, mz - 0.10),
            scale=(1.06, 0.95, 1.10),
            subdivisions=1,
            wobble_amp=0.08,
            wobble_seed=float(idx) * 1.9,
        )
    # Staggered ring of glossy magenta-crimson bio-sacs embedded along crater rim collar
    for i in range(9):
        ang = (2.0 * math.pi * i) / 9.0 + 0.15
        rad_out = 1.14 if (i % 2) == 0 else 1.30
        cz = 1.22 + (i % 3) * 0.14
        add_icosphere(
            bm_crimson,
            0.24 + (i % 2) * 0.05,
            (math.cos(ang) * rad_out, math.sin(ang) * rad_out, cz),
            scale=(1.05, 0.95, 1.12),
            subdivisions=2 if i % 2 == 0 else 1,
            wobble_amp=0.09,
            wobble_seed=float(i) * 1.3,
        )
    new_mesh_object(
        bpy, "SludgeCrimsonBioSacs", bm_crimson, mat_crimson, smooth_angle_deg=70.0, uv_mode="box", uv_scale=1.15
    )

    # --- 6. Incandescent Vermilion-Amber Brood Heart Inside Spawning Maw & Arterial Veins ---
    bm_vermilion = bmesh.new()
    # Multi-lobed recessed glowing magma-brood cluster peeking up out of the dark spawning maw
    add_icosphere(
        bm_vermilion,
        0.58,
        (0.0, 0.0, 0.96),
        scale=(1.08, 1.02, 0.72),
        subdivisions=2,
        wobble_amp=0.11,
        wobble_seed=2.4,
    )
    for i in range(5):
        ang = (2.0 * math.pi * i) / 5.0 + 0.35
        ca, sa = math.cos(ang), math.sin(ang)
        add_icosphere(
            bm_vermilion,
            0.30 + (i % 2) * 0.06,
            (ca * 0.44, sa * 0.44, 1.14 + (i % 2) * 0.12),
            scale=(1.0, 0.92, 1.14),
            subdivisions=2,
            wobble_amp=0.09,
            wobble_seed=float(i) * 2.7,
        )
    # 6 glowing arterial crimson-vermilion ooze channels spilling out over rim between roots
    for i in range(6):
        ang = (2.0 * math.pi * i) / 6.0 + 0.56
        ca, sa = math.cos(ang), math.sin(ang)
        ooze_pts = [
            (ca * 0.72, sa * 0.72, 1.16),
            (ca * 1.24, sa * 1.24, 1.18),
            (ca * 1.76, sa * 1.76, 0.56),
            (ca * 2.38, sa * 2.38, 0.14),
            (ca * 2.68, sa * 2.68, 0.05),
        ]
        add_swept_tube(bm_vermilion, ooze_pts, [0.11, 0.12, 0.10, 0.075, 0.035], segments=5)
    new_mesh_object(
        bpy, "SludgeVermilionCore", bm_vermilion, mat_vermilion, smooth_angle_deg=70.0, uv_mode="box", uv_scale=0.85
    )


# ==============================================================================
# 2. DEAD PINE (targetHeight: 7.2, 2,200-3,600 tris, <= 5 materials)
# ==============================================================================


def add_pine_bough_frond(
    bm: bmesh.types.BMesh,
    root_pt: Vector,
    angle_z: float,
    length: float,
    width: float,
    droop: float,
    thickness: float,
    *,
    dense: bool = True,
) -> None:
    """Sculpts a feathery drooping Pacific Northwest conifer bough with herringbone-fanned
    slender arched evergreen needle sprays (replacing blocky diamond/kite polyhedra)."""
    fwd = Vector((math.cos(angle_z), math.sin(angle_z), 0.0))
    right = Vector((-math.sin(angle_z), math.cos(angle_z), 0.0))
    up = Vector((0.0, 0.0, 1.0))

    # Slender herringbone feathery needle-spray specs:
    # (start_frac, end_frac, side_off_ratio, yaw_rad, droop0, droop1, spray_half_w, spray_thick)
    if dense:
        sprays = [
            # Inner paired flanking sprays (sweeping out & drooping gently)
            (0.06, 0.50, -0.58, -0.52, -0.02, -0.34, 0.24, 0.42),
            (0.06, 0.50, 0.58, 0.52, -0.02, -0.34, 0.24, 0.42),
            # Mid paired feathery lateral sprays
            (0.28, 0.78, -0.68, -0.44, -0.18, -0.72, 0.22, 0.38),
            (0.28, 0.78, 0.68, 0.44, -0.18, -0.72, 0.22, 0.38),
            # Outer forward-chevron sprays creating ragged spruce silhouette tips
            (0.52, 0.94, -0.38, -0.26, -0.42, -0.84, 0.17, 0.32),
            (0.52, 0.94, 0.38, 0.26, -0.42, -0.84, 0.17, 0.32),
            # Central sweeping leader spray with gentle upturned outer conifer tip
            (0.18, 1.08, 0.0, 0.0, -0.06, -0.66, 0.22, 0.40),
        ]
    else:
        sprays = [
            (0.06, 0.58, -0.56, -0.48, -0.02, -0.38, 0.24, 0.40),
            (0.06, 0.58, 0.56, 0.48, -0.02, -0.38, 0.24, 0.40),
            (0.36, 0.88, -0.40, -0.28, -0.24, -0.68, 0.19, 0.34),
            (0.36, 0.88, 0.40, 0.28, -0.24, -0.68, 0.19, 0.34),
            (0.16, 1.06, 0.0, 0.0, -0.04, -0.54, 0.21, 0.38),
        ]

    for f0, f1, side_r, yaw_bias, d0, d1, sw_ratio, st_ratio in sprays:
        sub_fwd = (fwd * math.cos(yaw_bias) + right * math.sin(yaw_bias)).normalized()
        sub_right = Vector((-sub_fwd.y, sub_fwd.x, 0.0))

        p0 = root_pt + fwd * (length * f0) + right * (width * side_r * 0.22) + up * (droop * d0)
        p_tip = root_pt + fwd * (length * f1) + right * (width * side_r) + up * (droop * d1)
        # Arched spine midpoint biased slightly toward base for natural feathery conifer taper
        p_mid = p0 * 0.56 + p_tip * 0.44 + up * (thickness * st_ratio * 0.55)

        lw = max(0.045, width * sw_ratio)
        lt = max(0.024, thickness * st_ratio)

        tmp = bmesh.new()
        v_base = tmp.verts.new(p0)
        v_top = tmp.verts.new(p_mid + up * (lt * 0.65))
        v_bot = tmp.verts.new(p_mid - up * (lt * 0.45))
        v_l = tmp.verts.new(p_mid - sub_right * lw - up * (lt * 0.30))
        v_r = tmp.verts.new(p_mid + sub_right * lw - up * (lt * 0.30))
        v_tip = tmp.verts.new(p_tip)

        for tri in (
            (v_base, v_r, v_top),
            (v_base, v_top, v_l),
            (v_r, v_tip, v_top),
            (v_top, v_tip, v_l),
            (v_base, v_bot, v_r),
            (v_base, v_l, v_bot),
            (v_r, v_bot, v_tip),
            (v_bot, v_l, v_tip),
        ):
            try:
                tmp.faces.new(tri)
            except ValueError:
                pass
        merge_tmp(bm, tmp)


def gen_conifer_needle_maps(
    size: int = 256,
    seed: int = 103,
    deep: tuple[float, float, float] = (0.06, 0.14, 0.11),
    tip: tuple[float, float, float] = (0.17, 0.29, 0.23),
) -> tuple[Any, Any]:
    """Deterministic feathery herringbone Pacific Northwest conifer needle albedo + bump."""
    coarse = pbr.gen_fbm(size, seed, octaves=4, base_freq=5)
    fine = pbr.gen_fbm(size, seed + 17, octaves=4, base_freq=22)
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    # Fine herringbone pine-needle sprays fanning out from central twig axis
    chevron = np.abs(((xv * 4.0) % 1.0) - 0.5)
    needles = 0.5 + 0.5 * np.sin((yv * 28.0 + chevron * 18.0 + fine * 1.4) * 2.0 * math.pi)
    dark_gaps = np.clip((0.5 + 0.5 * np.sin((yv * 11.0 + coarse * 2.2) * 2.0 * math.pi)), 0.0, 1.0)
    mix = np.clip(0.42 * coarse + 0.26 * fine + 0.22 * needles + 0.10 * dark_gaps, 0.0, 1.0)
    albedo = np.empty((size, size, 3), dtype=np.float32)
    for c in range(3):
        albedo[:, :, c] = np.clip(deep[c] + (tip[c] - deep[c]) * mix, 0.0, 1.0)
    bump = np.clip(0.42 * needles + 0.38 * fine + 0.20 * coarse, 0.0, 1.0).astype(np.float32)
    return albedo, bump


def build_dead_pine(bpy: Any) -> None:
    """Realistic Pacific Northwest weathered forest conifer: tapered ridged/gnarled bark trunk
    with splayed roots, crooked bare deadwood snag limbs, hanging swamp moss wisps, and layered
    feathery 3-tier drooping evergreen conifer fronds (7.2m)."""
    # 5 materials (<= 5 budget) with mossy bark, deadwood snags, conifer needles & swamp moss
    bark_alb, _, bark_bump = pbr.gen_bark_maps(size=256, seed=101, moss=0.40)
    mat_bark = pbr.make_pbr_textured_material(
        "DeadPineBarkDark",
        bark_alb,
        bump_map=bark_bump,
        bump_strength=0.45,
        metallic=0.02,
        roughness=0.90,
        jpeg_quality=76,
    )
    snag_alb, _, _ = pbr.gen_bark_maps(size=256, seed=102, moss=0.12)
    mat_snag = pbr.make_pbr_textured_material(
        "DeadPineDeadwood",
        snag_alb,
        metallic=0.02,
        roughness=0.86,
        jpeg_quality=74,
    )
    deep_alb, deep_bump = gen_conifer_needle_maps(
        size=256, seed=103, deep=(0.06, 0.14, 0.11), tip=(0.16, 0.28, 0.22)
    )
    mat_deep = pbr.make_pbr_textured_material(
        "DeadPineNeedleDeep",
        deep_alb,
        bump_map=deep_bump,
        bump_strength=0.38,
        metallic=0.02,
        roughness=0.78,
        jpeg_quality=74,
    )
    frost_alb, _ = gen_conifer_needle_maps(
        size=256, seed=104, deep=(0.11, 0.21, 0.18), tip=(0.24, 0.37, 0.31)
    )
    mat_frost = pbr.make_pbr_textured_material(
        "DeadPineNeedleFrost",
        frost_alb,
        metallic=0.02,
        roughness=0.74,
        jpeg_quality=74,
    )
    mat_moss = make_material(bpy, "DeadPineSwampMoss", "#4B5D42", roughness=0.90, metallic=0.0)

    # --- 1. Ridged Gnarled Tapered Bark Trunk & 5 Splayed Root Flares seated at z=0 ---
    bm_bark = bmesh.new()
    trunk_pts = [
        (0.00, 0.00, 0.00),
        (0.03, -0.02, 0.90),
        (0.08, -0.05, 1.85),
        (-0.02, 0.05, 3.00),
        (-0.07, 0.07, 4.20),
        (0.04, -0.02, 5.40),
        (0.02, 0.01, 6.45),
        (0.00, 0.00, 7.18),
    ]
    trunk_rads = [0.38, 0.29, 0.25, 0.21, 0.16, 0.11, 0.06, 0.018]
    add_swept_tube(
        bm_bark,
        trunk_pts,
        trunk_rads,
        segments=10,
        ridge_amp=0.16,
        ridge_freq=5,
        twist_rate=1.7,
    )
    for i in range(5):
        ang = (2.0 * math.pi * i) / 5.0 + 0.35
        ca, sa = math.cos(ang), math.sin(ang)
        root_pts = [
            (ca * 0.18, sa * 0.18, 0.72),
            (ca * 0.44, sa * 0.44, 0.28),
            (ca * 0.78, sa * 0.78, 0.04),
        ]
        add_swept_tube(bm_bark, root_pts, [0.16, 0.11, 0.045], segments=7)
    new_mesh_object(
        bpy,
        "DeadPineTrunk",
        bm_bark,
        mat_bark,
        smooth_angle_deg=55.0,
        uv_mode="cylindrical",
        uv_axis="Z",
        uv_scale_u=2.0,
        uv_scale_v=3.0,
        uv_z_min=0.0,
        uv_z_max=7.2,
    )

    # --- 2. Crooked Bare Lower & Broken Upper Deadwood Snag Limbs ---
    bm_snag = bmesh.new()
    snag_chains = [
        ([(0.06, -0.04, 1.25), (0.68, -0.26, 1.44), (1.32, -0.44, 1.32), (1.58, -0.58, 1.50)], [0.085, 0.056, 0.034, 0.013]),
        ([(0.68, -0.26, 1.44), (1.04, -0.80, 1.68), (1.26, -1.06, 1.88)], [0.042, 0.025, 0.011]),
        ([(0.03, 0.01, 1.66), (-0.66, 0.28, 1.82), (-1.32, 0.42, 1.68), (-1.52, 0.56, 1.92)], [0.082, 0.054, 0.032, 0.013]),
        ([(-0.66, 0.28, 1.82), (-1.06, -0.14, 2.04), (-1.28, -0.32, 2.24)], [0.040, 0.024, 0.011]),
        ([(0.01, 0.03, 2.06), (0.28, 0.76, 2.22), (0.50, 1.28, 2.10), (0.62, 1.48, 2.26)], [0.070, 0.042, 0.024, 0.011]),
        ([(0.02, -0.02, 2.38), (-0.42, -0.80, 2.52), (-0.72, -1.28, 2.38)], [0.065, 0.038, 0.013]),
        # Exposed gnarled deadwood snags poking cleanly through mid/upper conifer tiers
        ([(-0.05, 0.06, 3.82), (0.86, 0.62, 3.68), (1.46, 0.94, 3.84)], [0.052, 0.030, 0.012]),
        ([(-0.06, 0.06, 4.55), (-0.84, -0.52, 4.44), (-1.34, -0.82, 4.62)], [0.046, 0.028, 0.011]),
        ([(0.03, -0.01, 5.76), (0.52, -0.44, 5.88), (0.86, -0.68, 6.08)], [0.036, 0.022, 0.010]),
    ]
    for pts, rads in snag_chains:
        add_swept_tube(bm_snag, pts, rads, segments=5)
    new_mesh_object(
        bpy, "DeadPineSnagLimbs", bm_snag, mat_snag, smooth_angle_deg=50.0, uv_mode="box", uv_scale=1.1
    )

    # --- 3. Tier 1 & Lower-Tier 2 Feathery Drooping Evergreen Conifer Fronds ---
    bm_deep = bmesh.new()
    moss_anchors: list[tuple[float, float, float]] = []
    deep_whorls = [
        # (z_center, (tx, ty), count, bough_len, bough_width, droop, thickness, rot_offset)
        (2.68, (0.01, 0.03), 6, 2.02, 0.78, 0.72, 0.20, 0.14),
        (3.42, (-0.04, 0.06), 6, 1.78, 0.70, 0.62, 0.18, 0.68),
        (4.18, (-0.06, 0.06), 6, 1.52, 0.62, 0.54, 0.16, 1.15),
    ]
    for w_idx, (zc, (tx, ty), count, blen, bwid, droop, thick, rot_off) in enumerate(deep_whorls):
        for k in range(count):
            ang = rot_off + (2.0 * math.pi * k) / count + 0.16 * math.sin(k * 2.3 + w_idx)
            var = 0.86 + 0.24 * ((k * 3 + w_idx) % 4) / 3.0
            root = Vector((tx + math.cos(ang) * 0.10, ty + math.sin(ang) * 0.10, zc + 0.10 * math.cos(k * 1.9)))
            add_pine_bough_frond(
                bm_deep, root, ang, blen * var, bwid * var, droop * var, thick, dense=True
            )
            if w_idx < 2 and (k % 2 == w_idx % 2):
                m_dist = blen * var * 0.58
                moss_anchors.append(
                    (
                        root.x + math.cos(ang) * m_dist,
                        root.y + math.sin(ang) * m_dist,
                        root.z - droop * var * 0.34,
                    )
                )
    new_mesh_object(
        bpy, "DeadPineDeepBoughs", bm_deep, mat_deep, smooth_angle_deg=54.0, uv_mode="box", uv_scale=0.90
    )

    # --- 4. Tier 2-Upper & Tier 3 Feathery Twilight-Spire Crown Fronds ---
    bm_frost = bmesh.new()
    upper_whorls = [
        (4.88, (0.00, 0.02), 6, 1.28, 0.52, 0.44, 0.15, 0.34, True),
        (5.52, (0.04, -0.02), 5, 1.00, 0.42, 0.34, 0.13, 0.92, False),
        (6.10, (0.03, 0.00), 5, 0.72, 0.32, 0.24, 0.11, 1.42, False),
        (6.62, (0.01, 0.00), 4, 0.46, 0.22, 0.14, 0.09, 0.25, False),
    ]
    for zc, (tx, ty), count, blen, bwid, droop, thick, rot_off, is_dense in upper_whorls:
        for k in range(count):
            ang = rot_off + (2.0 * math.pi * k) / count + 0.14 * math.cos(k * 2.1)
            var = 0.88 + 0.22 * ((k * 5) % 3) / 2.0
            root = Vector((tx + math.cos(ang) * 0.06, ty + math.sin(ang) * 0.06, zc + 0.07 * math.sin(k * 1.7)))
            add_pine_bough_frond(
                bm_frost, root, ang, blen * var, bwid * var, droop * var, thick, dense=is_dense
            )
    add_swept_tube(
        bm_frost,
        [(0.0, 0.0, 6.72), (0.02, -0.01, 6.98), (0.0, 0.0, 7.20)],
        [0.16, 0.09, 0.018],
        segments=6,
        ridge_amp=0.22,
        ridge_freq=3,
    )
    new_mesh_object(
        bpy, "DeadPineUpperBoughs", bm_frost, mat_frost, smooth_angle_deg=54.0, uv_mode="box", uv_scale=1.0
    )

    # --- 5. Subtle Hanging Pacific Northwest Swamp Moss Wisps Under Lower Boughs ---
    bm_moss = bmesh.new()
    for idx, (mx, my, mz) in enumerate(moss_anchors):
        drop = 0.48 + (idx % 3) * 0.16
        sway = 0.08 if idx % 2 == 0 else -0.07
        m_pts = [
            (mx, my, mz),
            (mx + sway * 0.6, my - sway * 0.4, mz - drop * 0.52),
            (mx + sway, my + sway * 0.5, mz - drop),
        ]
        add_swept_tube(bm_moss, m_pts, [0.048, 0.032, 0.010], segments=4)
    new_mesh_object(bpy, "DeadPineSwampMoss", bm_moss, mat_moss, smooth_angle_deg=60.0)


# ==============================================================================
# 3. WINCH PYLON (targetHeight: 2.4, 1,800-2,800 tris, <= 6 materials)
# ==============================================================================


def build_winch_pylon(bpy: Any) -> None:
    """Chamfered reinforced concrete plinth with anchor bolts, flanged weathered steel winch
    bollard, diagonal hazard-amber warning collar, forged steel D-ring tow shackle, and
    protective wire-caged glowing amber top strobe beacon (2.4m)."""
    # 6 materials (<= 6 budget) with grimy concrete & weathered steel UV-PBR textures
    conc_alb, _, conc_bump = pbr.gen_concrete_grime_maps(size=256, seed=111, mud_base=0.45)
    mat_concrete = pbr.make_pbr_textured_material(
        "PylonConcrete",
        conc_alb,
        bump_map=conc_bump,
        bump_strength=0.40,
        metallic=0.04,
        roughness=0.88,
        jpeg_quality=80,
    )
    steel_alb, _, steel_bump = pbr.gen_brushed_metal_maps(
        size=256, seed=112, base=(0.18, 0.22, 0.27), wear=0.40, rust=0.25
    )
    mat_steel = pbr.make_pbr_textured_material(
        "PylonSteelDark",
        steel_alb,
        bump_map=steel_bump,
        bump_strength=0.32,
        metallic=0.76,
        roughness=0.44,
        jpeg_quality=80,
    )
    forged_alb, _, _ = pbr.gen_brushed_metal_maps(
        size=256, seed=113, base=(0.42, 0.48, 0.54), wear=0.38, rust=0.25
    )
    mat_forged = pbr.make_pbr_textured_material(
        "PylonForgedSteel",
        forged_alb,
        metallic=0.84,
        roughness=0.32,
        jpeg_quality=78,
    )
    amber_alb, _, _ = pbr.gen_painted_armor_maps(
        size=256, seed=114, base=(0.90, 0.56, 0.08), mud_bottom=0.18, scratches=0.42
    )
    mat_amber = pbr.make_pbr_textured_material(
        "PylonHazardAmber",
        amber_alb,
        metallic=0.14,
        roughness=0.36,
        jpeg_quality=78,
    )
    mat_cable = make_material(bpy, "PylonSteelCable", "#4E5965", roughness=0.36, metallic=0.82)
    mat_beacon = make_material(
        bpy,
        "PylonBeaconGlow",
        "#FFCE54",
        roughness=0.12,
        metallic=0.0,
        emission_hex="#FFBB33",
        emission_strength=4.2,
    )

    # --- 1. Chamfered Reinforced Concrete Plinth seated flush at z=0 ---
    bm_conc = bmesh.new()
    plinth_prof = [
        (0.00, 0.66),
        (0.28, 0.64),
        (0.36, 0.56),
        (0.45, 0.54),
        (0.50, 0.47),
    ]
    add_lathe_z(bm_conc, plinth_prof, segments=8)
    new_mesh_object(
        bpy, "WinchPylonConcrete", bm_conc, mat_concrete, smooth_angle_deg=32.0, uv_mode="box", uv_scale=0.9
    )

    # --- 2. Flanged Weathered Steel Winch Bollard, Gussets & Wire Beacon Cage ---
    bm_steel = bmesh.new()

    add_lathe_z(bm_steel, [(0.49, 0.45), (0.54, 0.45), (0.55, 0.43)], segments=14)
    add_lathe_z(
        bm_steel,
        [
            (0.54, 0.255),
            (1.00, 0.245),
            (1.02, 0.355),
            (1.09, 0.355),
            (1.11, 0.245),
            (1.37, 0.245),
            (1.39, 0.355),
            (1.46, 0.355),
            (1.48, 0.235),
            (1.94, 0.228),
            (1.96, 0.300),
            (2.03, 0.290),
            (2.04, 0.240),
        ],
        segments=16,
    )

    for i in range(4):
        ang = math.radians(45.0 + i * 90.0)
        ca, sa = math.cos(ang), math.sin(ang)
        add_box(
            bm_steel,
            (0.065, 0.28, 0.42),
            (ca * 0.28, sa * 0.28, 0.72),
            (0.0, 0.0, ang + math.pi * 0.5),
        )

    for sy in (-1.0, 1.0):
        for sx in (-0.078, 0.078):
            add_box(bm_steel, (0.044, 0.16, 0.14), (sx, sy * 0.29, 1.24))

    add_lathe_z(bm_steel, [(2.32, 0.25), (2.36, 0.24), (2.40, 0.15)], segments=14)
    for i in range(4):
        ang = math.radians(i * 90.0 + 45.0)
        ca, sa = math.cos(ang), math.sin(ang)
        cage_pts = [
            (ca * 0.24, sa * 0.24, 2.02),
            (ca * 0.255, sa * 0.255, 2.18),
            (ca * 0.22, sa * 0.22, 2.34),
        ]
        add_swept_tube(bm_steel, cage_pts, [0.018, 0.018, 0.016], segments=6)
    ring_pts = []
    for i in range(13):
        ang = (2.0 * math.pi * i) / 12.0
        ring_pts.append((math.cos(ang) * 0.248, math.sin(ang) * 0.248, 2.18))
    add_swept_tube(bm_steel, ring_pts, [0.013] * len(ring_pts), segments=6, cap_start=False, cap_end=False)

    new_mesh_object(
        bpy,
        "WinchPylonSteel",
        bm_steel,
        mat_steel,
        smooth_angle_deg=36.0,
        uv_mode="cylindrical",
        uv_axis="Z",
        uv_scale_u=2.0,
        uv_scale_v=1.5,
        uv_z_min=0.45,
        uv_z_max=2.40,
    )

    # --- 3. Forged Steel D-Ring Tow Shackles, Clevis Pins & Plinth Anchor Bolts ---
    bm_forged = bmesh.new()

    for i in range(8):
        ang = (2.0 * math.pi * i) / 8.0 + math.radians(22.5)
        bx, by = math.cos(ang) * 0.39, math.sin(ang) * 0.39
        add_cylinder_between(bm_forged, (bx, by, 0.54), (bx, by, 0.565), 0.036, 0.036, segments=8)
        add_cylinder_between(bm_forged, (bx, by, 0.562), (bx, by, 0.605), 0.028, 0.028, segments=6)

    for sy in (-1.0, 1.0):
        add_cylinder_between(bm_forged, (-0.125, sy * 0.33, 1.24), (0.125, sy * 0.33, 1.24), 0.028, 0.028, segments=10)
        add_cylinder_between(bm_forged, (0.120, sy * 0.33, 1.24), (0.145, sy * 0.33, 1.24), 0.042, 0.042, segments=6)
        d_pts = []
        for s in range(9):
            a = -math.pi * 0.5 + math.pi * (s / 8.0)
            dx = math.sin(a) * 0.135
            dy = sy * (0.33 + 0.155 * math.cos(a) + 0.04)
            dz = 1.24 - 0.11 * math.cos(a)
            d_pts.append((dx, dy, dz))
        add_swept_tube(bm_forged, d_pts, [0.026] * len(d_pts), segments=8)

    add_cylinder_between(bm_forged, (0.0, 0.0, 2.39), (0.0, 0.0, 2.43), 0.038, 0.032, segments=6)

    new_mesh_object(
        bpy, "WinchPylonForgedHardware", bm_forged, mat_forged, smooth_angle_deg=36.0, uv_mode="box", uv_scale=1.8
    )

    # --- 4. Coiled Steel Winch Cable Wrapped Around Spool Core ---
    bm_cable = bmesh.new()
    for i in range(5):
        cz = 1.135 + i * 0.052
        add_lathe_z(
            bm_cable,
            [(cz - 0.021, 0.258), (cz, 0.282), (cz + 0.021, 0.258)],
            segments=14,
            cap_bottom=False,
            cap_top=False,
        )
    new_mesh_object(bpy, "WinchPylonCable", bm_cable, mat_cable, smooth_angle_deg=50.0)

    # --- 5. Diagonal Hazard-Amber Warning Collar & Trim ---
    bm_amber = bmesh.new()
    add_lathe_z(bm_amber, [(1.52, 0.242), (1.58, 0.244)], segments=16)
    add_lathe_z(bm_amber, [(1.86, 0.238), (1.92, 0.238)], segments=16)
    for k in range(6):
        ang = (2.0 * math.pi * k) / 6.0
        pts = []
        for s in range(4):
            frac = s / 3.0
            a = ang + frac * 0.55
            z = 1.56 + frac * 0.32
            pts.append((math.cos(a) * 0.238, math.sin(a) * 0.238, z))
        add_swept_tube(bm_amber, pts, [0.022] * len(pts), segments=5)
    add_lathe_z(bm_amber, [(1.03, 0.360), (1.08, 0.360)], segments=16)
    add_lathe_z(bm_amber, [(1.40, 0.360), (1.45, 0.360)], segments=16)
    new_mesh_object(
        bpy,
        "WinchPylonHazardAmber",
        bm_amber,
        mat_amber,
        smooth_angle_deg=38.0,
        uv_mode="cylindrical",
        uv_axis="Z",
        uv_scale_u=2.0,
        uv_scale_v=1.0,
        uv_z_min=1.0,
        uv_z_max=1.95,
    )

    # --- 6. Ribbed Fresnel Glowing Amber Top Strobe Beacon ---
    bm_beacon = bmesh.new()
    beacon_prof = [
        (2.03, 0.165),
        (2.10, 0.178),
        (2.16, 0.166),
        (2.22, 0.176),
        (2.29, 0.156),
        (2.34, 0.110),
    ]
    add_lathe_z(bm_beacon, beacon_prof, segments=16)
    new_mesh_object(bpy, "WinchPylonBeacon", bm_beacon, mat_beacon, smooth_angle_deg=48.0)


# ==============================================================================
# 4. NEW: EXPLOSIVE BARREL (targetHeight: 1.18, 1,000-1,800 tris, <= 5 materials)
# ==============================================================================


def build_explosive_barrel(bpy: Any) -> None:
    """Classic ribbed 55-gallon red industrial fuel drum: smooth cylindrical body with 2 raised
    rolling hoops, rolled top/bottom chimes, top bung plugs, hazard-yellow midsection stripe,
    and dark industrial grime/scuff bands (1.18m)."""
    # 5 materials (<= 6 budget) with weathered crimson enamel & scuffed hazard band UV-PBR
    red_alb, _, red_bump = pbr.gen_painted_armor_maps(
        size=256, seed=106, base=(0.64, 0.10, 0.09), mud_bottom=0.35, scratches=0.48
    )
    mat_red = pbr.make_pbr_textured_material(
        "BarrelRedEnamel",
        red_alb,
        bump_map=red_bump,
        bump_strength=0.34,
        metallic=0.42,
        roughness=0.42,
        jpeg_quality=80,
    )
    yel_alb, _, yel_bump = pbr.gen_painted_armor_maps(
        size=256, seed=108, base=(0.86, 0.64, 0.10), mud_bottom=0.22, scratches=0.45
    )
    mat_yellow = pbr.make_pbr_textured_material(
        "BarrelHazardYellow",
        yel_alb,
        bump_map=yel_bump,
        bump_strength=0.28,
        metallic=0.22,
        roughness=0.44,
        jpeg_quality=80,
    )
    mat_grime = make_material(bpy, "BarrelGrimeScuff", "#2A201E", roughness=0.78, metallic=0.26)
    steel_alb, _, _ = pbr.gen_brushed_metal_maps(
        size=256, seed=109, base=(0.45, 0.50, 0.56), wear=0.38, rust=0.25
    )
    mat_steel = pbr.make_pbr_textured_material(
        "BarrelSteelHardware",
        steel_alb,
        metallic=0.84,
        roughness=0.32,
        jpeg_quality=78,
    )
    mat_rim = make_material(bpy, "BarrelDarkRim", "#4A1816", roughness=0.52, metallic=0.52)

    # --- 1. Main Smooth Lathe-Turned Red 55-Gallon Drum Body + 2 Raised Rolling Hoops ---
    bm_red = bmesh.new()
    drum_profile = [
        (0.026, 0.340),
        (0.000, 0.354),
        (0.006, 0.369),
        (0.028, 0.370),
        (0.036, 0.356),
        (0.366, 0.356),
        # First raised rolling hoop
        (0.392, 0.382),
        (0.418, 0.356),
        (0.762, 0.356),
        # Second raised rolling hoop
        (0.788, 0.382),
        (0.814, 0.356),
        (1.142, 0.356),
        # Top rolled chime rim, recessed deck & stamped circular stiffening rib
        (1.154, 0.372),
        (1.176, 0.372),
        (1.180, 0.356),
        (1.144, 0.340),
        (1.144, 0.258),
        (1.151, 0.244),
        (1.151, 0.224),
        (1.144, 0.210),
    ]
    add_lathe_z(bm_red, drum_profile, segments=22, cap_bottom=True, cap_top=True)
    # Planar XY UVs on horizontal top/bottom deck faces (abs(normal.z) > 0.7) eliminate radial
    # UV-stretch striping while preserving seamless cylindrical UVs on the drum walls!
    apply_cylindrical_with_planar_caps_uvs(
        bm_red,
        scale_u=2.0,
        scale_v=1.0,
        z_min=0.0,
        z_max=1.18,
        cap_scale=0.90,
        cap_offset_u=0.50,
        cap_offset_v=0.63,
    )
    new_mesh_object(
        bpy,
        "ExplosiveBarrelBody",
        bm_red,
        mat_red,
        smooth_angle_deg=44.0,
        uv_mode="none",
    )

    # --- 2. Hazard-Yellow Midsection Warning Stripe ---
    bm_yellow = bmesh.new()
    stripe_prof = [
        (0.456, 0.3575),
        (0.464, 0.361),
        (0.716, 0.361),
        (0.724, 0.3575),
    ]
    add_lathe_z(bm_yellow, stripe_prof, segments=22, cap_bottom=False, cap_top=False)
    new_mesh_object(
        bpy,
        "ExplosiveBarrelStripe",
        bm_yellow,
        mat_yellow,
        smooth_angle_deg=44.0,
        uv_mode="cylindrical",
        uv_axis="Z",
        uv_scale_u=2.0,
        uv_scale_v=1.0,
        uv_z_min=0.45,
        uv_z_max=0.73,
    )

    # --- 3. Clean Non-Clipping Industrial Grime / Scuff Bands near Base & Top Rim ---
    bm_grime = bmesh.new()
    # Proud by +0.0035m with subtle vertical wavy edge so zero z-fighting ever occurs!
    add_lathe_z(
        bm_grime,
        [(0.044, 0.3595), (0.118, 0.3595)],
        segments=22,
        cap_bottom=False,
        cap_top=False,
        z_wave_amp=0.014,
        z_wave_freq=5,
        ridge_phase=0.4,
    )
    add_lathe_z(
        bm_grime,
        [(1.072, 0.3595), (1.132, 0.3595)],
        segments=22,
        cap_bottom=False,
        cap_top=False,
        z_wave_amp=0.010,
        z_wave_freq=4,
        ridge_phase=1.2,
    )
    new_mesh_object(bpy, "ExplosiveBarrelGrime", bm_grime, mat_grime, smooth_angle_deg=48.0)

    # --- 4. Darkened Weathered Rolling Hoop Wear Accents ---
    bm_rim = bmesh.new()
    for hz in (0.392, 0.788):
        add_lathe_z(
            bm_rim,
            [(hz - 0.008, 0.379), (hz, 0.3845), (hz + 0.008, 0.379)],
            segments=22,
            cap_bottom=False,
            cap_top=False,
        )
    new_mesh_object(bpy, "ExplosiveBarrelHoopWear", bm_rim, mat_rim, smooth_angle_deg=48.0)

    # --- 5. Top Deck Steel Bung Plugs (2-inch main bung + 3/4-inch vent plug) ---
    bm_steel = bmesh.new()
    add_lathe_z(
        bm_steel,
        [(1.140, 0.056), (1.164, 0.056), (1.168, 0.048)],
        segments=12,
        loc=(0.18, -0.06, 0.0),
    )
    add_box(bm_steel, (0.058, 0.014, 0.012), (0.18, -0.06, 1.166))
    add_lathe_z(
        bm_steel,
        [(1.140, 0.032), (1.164, 0.032), (1.168, 0.026)],
        segments=10,
        loc=(-0.18, 0.07, 0.0),
    )
    add_box(bm_steel, (0.032, 0.010, 0.010), (-0.18, 0.07, 1.166))
    new_mesh_object(
        bpy, "ExplosiveBarrelBungs", bm_steel, mat_steel, smooth_angle_deg=34.0, uv_mode="box", uv_scale=4.0
    )


# ==============================================================================
# 5. NEW: SUPPLY CRATE (targetHeight: 0.96, 1,200-2,200 tris, <= 6 materials)
# ==============================================================================


def build_supply_crate(bpy: Any) -> None:
    """Heavy tactical military hard-case ammo trunk (~1.55m x 1.02m x 0.96m): olive-drab
    molded body with structural reinforcement ribs, beveled lid, rubber corner bumpers,
    steel toggle latches, side carry handles, and hazard-amber trim strip."""
    # 6 materials (<= 6 budget) with scuffed military olive tactical case UV-PBR textures
    olive_alb, _, olive_bump = pbr.gen_painted_armor_maps(
        size=256, seed=107, base=(0.25, 0.30, 0.18), mud_bottom=0.38, scratches=0.40
    )
    mat_olive = pbr.make_pbr_textured_material(
        "CrateOliveDrab",
        olive_alb,
        bump_map=olive_bump,
        bump_strength=0.34,
        metallic=0.16,
        roughness=0.60,
        jpeg_quality=80,
    )
    olive_dk_alb, _, _ = pbr.gen_painted_armor_maps(
        size=256, seed=110, base=(0.17, 0.21, 0.13), mud_bottom=0.32, scratches=0.34
    )
    mat_olive_dk = pbr.make_pbr_textured_material(
        "CrateOliveDark",
        olive_dk_alb,
        metallic=0.18,
        roughness=0.68,
        jpeg_quality=78,
    )
    mat_rubber = make_material(bpy, "CrateRubberBlack", "#1B1F24", roughness=0.84, metallic=0.04)
    steel_alb, _, _ = pbr.gen_brushed_metal_maps(
        size=256, seed=115, base=(0.45, 0.50, 0.56), wear=0.36, rust=0.18
    )
    mat_steel = pbr.make_pbr_textured_material(
        "CrateSteelLatch",
        steel_alb,
        metallic=0.84,
        roughness=0.32,
        jpeg_quality=78,
    )
    amber_alb, _, _ = pbr.gen_painted_armor_maps(
        size=256, seed=116, base=(0.86, 0.56, 0.10), mud_bottom=0.16, scratches=0.40
    )
    mat_amber = pbr.make_pbr_textured_material(
        "CrateHazardAmber",
        amber_alb,
        metallic=0.14,
        roughness=0.40,
        jpeg_quality=78,
    )
    mat_stencil = make_material(bpy, "CrateStencilCream", "#D2CCB8", roughness=0.64, metallic=0.04)

    # --- 1. Main Olive-Drab Molded Body & Beveled Lid ---
    bm_olive = bmesh.new()
    add_box(bm_olive, (1.46, 0.94, 0.64), (0.0, 0.0, 0.36), bevel=0.028)
    add_box(bm_olive, (1.50, 0.98, 0.08), (0.0, 0.0, 0.72), bevel=0.016)
    add_box(bm_olive, (1.42, 0.90, 0.20), (0.0, 0.0, 0.84), bevel=0.032)

    for sy in (-1.0, 1.0):
        for rx in (-0.46, -0.16, 0.16, 0.46):
            add_box(bm_olive, (0.068, 0.044, 0.56), (rx, sy * 0.472, 0.36))
        for rx in (-0.46, 0.0, 0.46):
            add_box(bm_olive, (0.080, 0.040, 0.14), (rx, sy * 0.458, 0.84))
    for sx in (-1.0, 1.0):
        for ry in (-0.28, 0.28):
            add_box(bm_olive, (0.044, 0.072, 0.56), (sx * 0.732, ry, 0.36))
    for rx in (-0.44, 0.0, 0.44):
        add_box(bm_olive, (0.10, 0.76, 0.036), (rx, 0.0, 0.942))

    new_mesh_object(
        bpy, "SupplyCrateBody", bm_olive, mat_olive, smooth_angle_deg=38.0, uv_mode="box", uv_scale=0.95
    )

    # --- 2. Dark Olive Recessed Rim Gasket & Handle Wells ---
    bm_dark = bmesh.new()
    add_box(bm_dark, (1.515, 0.995, 0.030), (0.0, 0.0, 0.680))
    for sx in (-1.0, 1.0):
        add_box(bm_dark, (0.034, 0.38, 0.18), (sx * 0.732, 0.0, 0.44))
    add_box(bm_dark, (0.42, 0.026, 0.22), (0.0, -0.478, 0.42))
    new_mesh_object(
        bpy, "SupplyCrateTrimDark", bm_dark, mat_olive_dk, smooth_angle_deg=38.0, uv_mode="box", uv_scale=0.95
    )

    # --- 3. Chunky Black Rubber Corner Bumpers & Skid Feet seated flush at z=0 ---
    bm_rubber = bmesh.new()
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            add_box(bm_rubber, (0.20, 0.18, 0.16), (sx * 0.675, sy * 0.42, 0.08), bevel=0.022)
            add_box(bm_rubber, (0.20, 0.18, 0.16), (sx * 0.675, sy * 0.42, 0.88), bevel=0.022)
        add_box(bm_rubber, (0.14, 0.72, 0.056), (sx * 0.64, 0.0, 0.028))
    add_box(bm_rubber, (0.16, 0.82, 0.056), (0.0, 0.0, 0.028))
    for sx in (-1.0, 1.0):
        add_cylinder_between(
            bm_rubber, (sx * 0.805, -0.095, 0.37), (sx * 0.805, 0.095, 0.37), 0.024, 0.024, segments=10
        )
    new_mesh_object(bpy, "SupplyCrateRubber", bm_rubber, mat_rubber, smooth_angle_deg=42.0)

    # --- 4. Steel Toggle Latches, Rear Barrel Hinges & Side Carry Handle Bails ---
    bm_steel = bmesh.new()
    for lx in (-0.46, 0.0, 0.46):
        add_box(bm_steel, (0.086, 0.036, 0.058), (lx, -0.502, 0.726))
        add_box(bm_steel, (0.082, 0.038, 0.120), (lx, -0.498, 0.595))
        add_box(bm_steel, (0.056, 0.048, 0.044), (lx, -0.510, 0.655))
    for hx in (-0.46, 0.0, 0.46):
        add_box(bm_steel, (0.100, 0.032, 0.130), (hx, 0.496, 0.680))
        add_cylinder_between(bm_steel, (hx - 0.056, 0.512, 0.680), (hx + 0.056, 0.512, 0.680), 0.018, 0.018, segments=8)
    for sx in (-1.0, 1.0):
        bail_pts = [
            (sx * 0.745, -0.14, 0.48),
            (sx * 0.805, -0.14, 0.44),
            (sx * 0.805, -0.12, 0.37),
            (sx * 0.805, 0.12, 0.37),
            (sx * 0.805, 0.14, 0.44),
            (sx * 0.745, 0.14, 0.48),
        ]
        add_swept_tube(bm_steel, bail_pts, [0.014] * len(bail_pts), segments=6)
        for ry in (-0.14, 0.14):
            add_box(bm_steel, (0.028, 0.044, 0.048), (sx * 0.746, ry, 0.48))
    new_mesh_object(
        bpy, "SupplyCrateSteelHardware", bm_steel, mat_steel, smooth_angle_deg=34.0, uv_mode="box", uv_scale=2.2
    )

    # --- 5. High-Visibility Hazard-Amber Tactical Trim Strip ---
    bm_amber = bmesh.new()
    for sy in (-1.0, 1.0):
        add_box(bm_amber, (1.14, 0.022, 0.048), (0.0, sy * 0.492, 0.728))
    for sx in (-1.0, 1.0):
        add_box(bm_amber, (0.022, 0.64, 0.048), (sx * 0.752, 0.0, 0.728))
    add_box(bm_amber, (0.54, 0.055, 0.016), (0.0, -0.34, 0.946))
    add_box(bm_amber, (0.54, 0.055, 0.016), (0.0, 0.34, 0.946))
    new_mesh_object(
        bpy, "SupplyCrateHazardTrim", bm_amber, mat_amber, smooth_angle_deg=38.0, uv_mode="box", uv_scale=1.2
    )

    # --- 6. Tactical Supply Cross / Ammo Emblem on Front Placard ---
    bm_stencil = bmesh.new()
    add_box(bm_stencil, (0.16, 0.014, 0.042), (0.0, -0.490, 0.42))
    add_box(bm_stencil, (0.042, 0.014, 0.14), (0.0, -0.490, 0.42))
    for sx in (-0.14, 0.14):
        add_box(bm_stencil, (0.026, 0.012, 0.11), (sx, -0.489, 0.42))
    new_mesh_object(bpy, "SupplyCrateEmblem", bm_stencil, mat_stencil, smooth_angle_deg=38.0)


# ==============================================================================
# 6. NEW: TENDRIL ARCH (Ref 04, targetHeight: 9.5, 3,500-5,500 tris, <= 6 materials)
# ==============================================================================


def build_tendril_arch(bpy: Any) -> None:
    """Colossal ~12m wide living obsidian-crimson Sludge Arch: intertwined glossy wet obsidian-tar
    braids & flared root footings arcing high over the valley road, weeping tar filaments, thick
    pulsing arterial crimson veins, and hanging ruby-magenta bio-pods (9.5m tall, zero neon-green)."""
    # 5 materials (<= 6 budget), lean texture packing to stay comfortably <= 240 KB
    tar_alb, _, tar_bump = pbr.gen_flowing_sludge_tar_maps(
        size=256,
        seed=67,
        vein_color=(0.90, 0.10, 0.13),
        amber_accent=(1.0, 0.36, 0.12),
        vein_density=0.52,
        roughness_min=0.11,
        roughness_max=0.18,
    )
    mat_tar = pbr.make_pbr_textured_material(
        "ArchFlowingObsidianTar",
        tar_alb,
        bump_map=tar_bump,
        bump_strength=0.40,
        metallic=0.08,
        roughness=0.15,
        jpeg_quality=70,
    )
    mat_sinew = make_material(bpy, "ArchWetObsidianSinew", "#131820", roughness=0.14, metallic=0.12)

    crimson_alb, _, _ = pbr.gen_organic_pustule_maps(
        size=256, seed=83, core=(0.94, 0.12, 0.18), dark=(0.24, 0.02, 0.04)
    )
    mat_crimson = pbr.make_pbr_textured_material(
        "ArchCrimsonArteries",
        crimson_alb,
        metallic=0.0,
        roughness=0.16,
        emission_color=(0.92, 0.11, 0.17),
        emission_strength=1.68,
        jpeg_quality=70,
    )
    ruby_alb, _, _ = pbr.gen_organic_pustule_maps(
        size=128, seed=87, core=(0.98, 0.16, 0.34), dark=(0.28, 0.02, 0.08)
    )
    mat_ruby = pbr.make_pbr_textured_material(
        "ArchRubyBioPods",
        ruby_alb,
        metallic=0.0,
        roughness=0.14,
        emission_color=(0.96, 0.15, 0.32),
        emission_strength=1.55,
        jpeg_quality=72,
    )
    mat_ember = make_material(
        bpy,
        "ArchEmberCorePores",
        "#FF4A1C",
        roughness=0.16,
        metallic=0.0,
        emission_hex="#FF4A1C",
        emission_strength=1.80,
    )

    def arch_centerline(u: float) -> Vector:
        """Broad sweeping natural overpass arch inspired by Ref 04: ~12.4m wide, broad rounded
        shoulders with >6.8m road clearance underneath and organic S-curve depth."""
        theta = math.pi * (1.0 - u)
        x = 6.2 * math.cos(theta) + 0.55 * math.sin(2.0 * theta)
        sin_t = max(0.0, math.sin(theta))
        z = (sin_t**0.68) * 8.45 + 0.52 * math.sin(math.pi * u * 2.0) * (sin_t**0.7)
        y = 1.05 * math.sin(math.pi * u * 2.0) + 0.50 * sin_t
        return Vector((x, y, max(0.0, z)))

    # --- 1. Three Braided Obsidian-Tar Main Trunks, Secondary Crown Loop & Flared Root Footings ---
    bm_tar = bmesh.new()
    n_steps = 22
    strand_configs = [
        (0.0, 2.5, 0.56, 0.74, 0.44),
        (2.094, 2.5, 0.52, 0.64, 0.36),
        (4.188, 2.2, 0.48, 0.56, 0.30),
    ]
    for phase, turns, braid_r, r_base, r_mid in strand_configs:
        pts: list[tuple[float, float, float]] = []
        rads: list[float] = []
        for s in range(n_steps):
            u = s / (n_steps - 1)
            c = arch_centerline(u)
            c_prev = arch_centerline(max(0.0, u - 0.02))
            c_next = arch_centerline(min(1.0, u + 0.02))
            tang = (c_next - c_prev).normalized()
            up_ref = Vector((0.0, 1.0, 0.0))
            n1 = tang.cross(up_ref).normalized()
            n2 = tang.cross(n1).normalized()

            ang = phase + u * turns * 2.0 * math.pi
            envelope = 0.65 + 0.60 * abs(u - 0.5) * 2.0
            off = (n1 * math.cos(ang) + n2 * math.sin(ang)) * (braid_r * envelope)
            p = c + off
            if s == 0 or s == n_steps - 1:
                p.z = 0.0
            pts.append((p.x, p.y, p.z))

            edge_t = abs(u - 0.5) * 2.0
            rads.append(r_mid + (r_base - r_mid) * (edge_t**1.5))

        add_swept_tube(
            bm_tar,
            pts,
            rads,
            segments=8,
            ridge_amp=0.17,
            ridge_freq=4,
            twist_rate=4.4,
            phase=phase,
        )

    # Secondary sweeping crown-loop arch branching high over the main span
    sub_arch_pts: list[tuple[float, float, float]] = []
    sub_arch_rads: list[float] = []
    for s in range(16):
        u = 0.06 + 0.84 * (s / 15.0)
        c = arch_centerline(u)
        arc_lift = math.sin(math.pi * (s / 15.0))
        p = Vector((c.x + 0.55 * arc_lift, c.y - 1.55 * arc_lift, c.z + 1.18 * arc_lift))
        sub_arch_pts.append((p.x, p.y, p.z))
        sub_arch_rads.append(0.36 * (1.0 - 0.52 * arc_lift) + 0.16)
    add_swept_tube(bm_tar, sub_arch_pts, sub_arch_rads, segments=7, ridge_amp=0.15, ridge_freq=3)

    # Lower flank buttress arc bridging left shoulder
    flank_pts: list[tuple[float, float, float]] = []
    flank_rads: list[float] = []
    for s in range(11):
        frac = s / 10.0
        u = 0.04 + 0.42 * frac
        c = arch_centerline(u)
        bow = math.sin(math.pi * frac)
        p = Vector((c.x - 0.65 * bow, c.y + 1.45 * bow, c.z + 0.45 * bow))
        if s == 0:
            p.z = 0.0
        flank_pts.append((p.x, p.y, p.z))
        flank_rads.append(0.38 * (1.0 - 0.55 * frac) + 0.12)
    add_swept_tube(bm_tar, flank_pts, flank_rads, segments=6, ridge_amp=0.14, ridge_freq=3)

    # Flared molten-veined obsidian root footings gripping organically into ground
    for side_x in (-6.2, 6.2):
        for k in range(6):
            ang = (2.0 * math.pi * k) / 6.0 + (0.25 if side_x < 0 else -0.35)
            sway = 0.16 if k % 2 == 0 else -0.16
            r_pts = [
                (side_x + math.cos(ang) * 0.42, math.sin(ang) * 0.42, 2.40),
                (side_x + math.cos(ang + sway * 0.5) * 1.18, math.sin(ang + sway * 0.5) * 1.18, 1.16),
                (side_x + math.cos(ang - sway * 0.3) * 1.98, math.sin(ang - sway * 0.3) * 1.98, 0.34),
                (side_x + math.cos(ang + sway * 0.2) * 2.65, math.sin(ang + sway * 0.2) * 2.65, 0.02),
            ]
            add_swept_tube(bm_tar, r_pts, [0.42, 0.32, 0.21, 0.075], segments=6, ridge_amp=0.16, ridge_freq=3)

    new_mesh_object(
        bpy, "TendrilArchMainBraids", bm_tar, mat_tar, smooth_angle_deg=62.0, uv_mode="box", uv_scale=0.24
    )

    # --- 2. Sweeping Gnarled Crown Branches, Weeping Hanging Tar Filaments & Dorsal Ridges ---
    bm_sinew = bmesh.new()
    curved_branches = [
        (0.18, [(-0.7, 0.5, 1.1), (-1.5, 1.1, 1.9), (-2.3, 1.3, 2.1), (-2.8, 1.1, 1.6)], 0.26),
        (0.30, [(-0.4, -0.7, 1.0), (-0.9, -1.4, 1.7), (-1.5, -1.8, 1.9), (-1.9, -1.7, 1.5)], 0.22),
        (0.45, [(0.1, 0.6, 0.9), (0.4, 1.2, 1.4), (0.9, 1.6, 1.5), (1.3, 1.7, 1.1)], 0.20),
        (0.58, [(0.5, -0.6, 0.9), (1.1, -1.2, 1.5), (1.8, -1.4, 1.6), (2.2, -1.2, 1.2)], 0.22),
        (0.72, [(0.7, 0.5, 1.1), (1.5, 1.0, 1.8), (2.3, 1.2, 2.0), (2.8, 1.0, 1.5)], 0.25),
        (0.84, [(0.6, -0.5, 1.0), (1.3, -1.1, 1.5), (2.0, -1.4, 1.4)], 0.24),
    ]
    for u_val, offsets, r0 in curved_branches:
        c = arch_centerline(u_val)
        b_pts = [(c.x, c.y, c.z)]
        b_rads = [r0]
        for idx, (dx, dy, dz) in enumerate(offsets):
            b_pts.append((c.x + dx, c.y + dy, c.z + dz))
            frac = (idx + 1) / len(offsets)
            b_rads.append(max(0.025, r0 * (1.0 - frac * 0.88)))
        add_swept_tube(bm_sinew, b_pts, b_rads, segments=6)

    # 10 graceful weeping tar filaments hanging beneath arch crown (strictly >= 5.5m road clearance!)
    hanging_pod_anchors: list[tuple[float, float, float]] = []
    for idx, u_val in enumerate((0.22, 0.28, 0.34, 0.41, 0.48, 0.54, 0.61, 0.68, 0.74, 0.79)):
        c = arch_centerline(u_val)
        drop = 1.15 + (idx % 3) * 0.42
        sway = 0.28 if idx % 2 == 0 else -0.26
        z_tip = max(5.55, c.z - drop)
        h_pts = [
            (c.x, c.y, c.z - 0.22),
            (c.x + sway * 0.5, c.y + 0.18, (c.z + z_tip) * 0.5),
            (c.x + sway, c.y - 0.12, z_tip),
        ]
        add_swept_tube(bm_sinew, h_pts, [0.115, 0.055, 0.018], segments=5)
        if idx in (1, 3, 4, 5, 7, 8):
            hanging_pod_anchors.append((c.x + sway * 0.55, c.y + 0.08, max(5.85, c.z - drop * 0.55)))

    # Jagged glossy obsidian dorsal fin-ridges along arch shoulders
    for i in range(12):
        u = 0.12 + 0.76 * (i / 11.0)
        c = arch_centerline(u)
        side_y = 0.42 if i % 2 == 0 else -0.42
        h_ridge = 0.54 + (i % 3) * 0.18
        add_crystal_shard(
            bm_sinew,
            (c.x, c.y + side_y * 0.65, c.z + 0.12),
            (c.x + (0.35 if u < 0.5 else -0.35), c.y + side_y * 1.15, c.z + h_ridge),
            radius=0.18 + (i % 2) * 0.04,
            sides=5,
        )
    new_mesh_object(bpy, "TendrilArchBranchesAndDrips", bm_sinew, mat_sinew, smooth_angle_deg=48.0)

    # --- 3. Thick Pulsing Arterial Crimson Veins Winding Along Arch & Root Footings ---
    bm_crimson = bmesh.new()
    for strand_idx, phase in enumerate((0.6, 2.7, 4.7)):
        v_pts: list[tuple[float, float, float]] = []
        v_rads: list[float] = []
        for s in range(18):
            u = 0.06 + 0.88 * (s / 17.0)
            c = arch_centerline(u)
            ang = phase + u * 2.5 * 2.0 * math.pi
            r_off = 0.64 if strand_idx == 0 else (0.58 if strand_idx == 1 else 0.54)
            v_pts.append((c.x, c.y + math.cos(ang) * r_off, c.z + math.sin(ang) * r_off))
            v_rads.append(0.110 + 0.032 * math.sin(u * math.pi * 4.0 + strand_idx))
        add_swept_tube(bm_crimson, v_pts, v_rads, segments=5)
    # Molten arterial crimson veins flaring down both root footings
    for side_x in (-6.2, 6.2):
        for k in range(4):
            ang = (2.0 * math.pi * k) / 4.0 + (0.45 if side_x < 0 else -0.25)
            ca, sa = math.cos(ang), math.sin(ang)
            f_pts = [
                (side_x + ca * 0.55, sa * 0.55, 2.15),
                (side_x + ca * 1.32, sa * 1.32, 0.96),
                (side_x + ca * 2.25, sa * 2.25, 0.16),
            ]
            add_swept_tube(bm_crimson, f_pts, [0.12, 0.095, 0.045], segments=5)
    new_mesh_object(
        bpy, "TendrilArchCrimsonVeins", bm_crimson, mat_crimson, smooth_angle_deg=65.0, uv_mode="box", uv_scale=0.45
    )

    # --- 4. Clustered Glowing Ruby-Magenta Bio-Pods Beneath Arch Crown & Along Shoulders ---
    bm_ruby = bmesh.new()
    for idx, (hx, hy, hz) in enumerate(hanging_pod_anchors):
        add_icosphere(
            bm_ruby,
            0.34 + (idx % 2) * 0.06,
            (hx, hy, hz),
            scale=(0.88, 0.88, 1.35),
            subdivisions=2,
            wobble_amp=0.08,
            wobble_seed=float(idx) * 1.7,
        )
        add_icosphere(
            bm_ruby,
            0.22,
            (hx + 0.24 * (1 if idx % 2 == 0 else -1), hy + 0.14, hz + 0.18),
            scale=(0.92, 0.88, 1.24),
            subdivisions=1,
            wobble_amp=0.07,
            wobble_seed=float(idx) * 2.3 + 0.8,
        )
    # Embedded shoulder & lower-pillar crimson-magenta bio-sac clusters
    for side_x in (-5.75, 5.75):
        s_sign = -1.0 if side_x < 0 else 1.0
        add_icosphere(bm_ruby, 0.34, (side_x, 0.58, 1.65), scale=(1.05, 0.95, 1.18), subdivisions=2, wobble_amp=0.08, wobble_seed=1.2)
        add_icosphere(bm_ruby, 0.26, (side_x - s_sign * 0.42, -0.52, 2.75), scale=(1.0, 0.92, 1.15), subdivisions=2, wobble_amp=0.08, wobble_seed=2.4)
        add_icosphere(bm_ruby, 0.22, (side_x - s_sign * 0.24, 0.72, 2.02), subdivisions=1, wobble_amp=0.07, wobble_seed=3.1)
        add_icosphere(bm_ruby, 0.24, (side_x - s_sign * 0.95, 0.42, 4.15), subdivisions=1, wobble_amp=0.08, wobble_seed=4.5)
    new_mesh_object(
        bpy, "TendrilArchRubyBioPods", bm_ruby, mat_ruby, smooth_angle_deg=68.0, uv_mode="box", uv_scale=0.85
    )

    # --- 5. Hot Vermilion-Amber Arterial Knots in Footing Clefts & Crown Joints ---
    bm_ember = bmesh.new()
    for idx, u_val in enumerate((0.12, 0.26, 0.42, 0.58, 0.74, 0.88)):
        c = arch_centerline(u_val)
        side = 0.52 if idx % 2 == 0 else -0.52
        add_icosphere(
            bm_ember,
            0.20 + (idx % 2) * 0.04,
            (c.x, c.y + side, c.z - 0.12),
            scale=(1.1, 0.9, 1.1),
            subdivisions=1,
            wobble_amp=0.08,
            wobble_seed=float(idx) * 1.9,
        )
    for side_x in (-5.95, 5.95):
        add_icosphere(bm_ember, 0.22, (side_x, 0.18, 0.95), subdivisions=1, wobble_amp=0.08, wobble_seed=5.2)
    new_mesh_object(bpy, "TendrilArchEmberKnots", bm_ember, mat_ember, smooth_angle_deg=65.0)


# ==============================================================================
# 7. SLUDGE NEST CRATER (targetMaxExtent: 4.9, <= 2,600 tris, <= 5 mats, <= 220 KB)
# ==============================================================================


def gen_crater_magma_basin_maps(
    size: int = 256,
    seed: int = 75,
) -> tuple[Any, Any]:
    """Cracked cooled obsidian volcanic crust over blazing crimson-amber magma fissures."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    dx = (xv - 0.5) * 2.0
    dy = (yv - 0.5) * 2.0
    rad = np.sqrt(dx * dx + dy * dy)

    f1, edge = pbr._gen_worley(size, seed, cells=6)
    _, edge_fine = pbr._gen_worley(size, seed + 1, cells=13)
    n_crust = pbr.gen_fbm(size, seed + 2, octaves=4, base_freq=6)
    n_heat = pbr.gen_fbm(size, seed + 3, octaves=3, base_freq=4)

    # Center-biased heat intensity so magma glows hottest in the sunken fissure pit
    radial_heat = np.clip(1.18 - rad * 0.85, 0.12, 1.0)
    crack_main = 1.0 - pbr._smoothstep(0.015, 0.145, edge)
    crack_sub = (1.0 - pbr._smoothstep(0.010, 0.085, edge_fine)) * 0.65
    fissure = np.clip((crack_main + crack_sub) * (0.55 + 0.55 * n_heat) * radial_heat, 0.0, 1.0)
    hot_core = np.clip((1.0 - pbr._smoothstep(0.004, 0.055, edge)) * radial_heat, 0.0, 1.0)

    # Very dark cooled volcanic crust (stays near-black even when albedo drives emission!)
    albedo = pbr._lerp_rgb((0.020, 0.022, 0.028), (0.060, 0.048, 0.052), f1 * 0.55 + n_crust * 0.45)
    # Deep crimson magma rim -> blazing vermilion -> white-amber hot center seams
    albedo = pbr._mix_rgb(albedo, (0.78, 0.06, 0.04), pbr._smoothstep(0.18, 0.58, fissure) * 0.90)
    albedo = pbr._mix_rgb(albedo, (1.00, 0.28, 0.05), pbr._smoothstep(0.45, 0.82, fissure) * 0.96)
    albedo = pbr._mix_rgb(albedo, (1.00, 0.64, 0.18), hot_core * 0.90)

    bump = np.clip(0.68 - crack_main * 0.54 - crack_sub * 0.24 + (n_crust - 0.5) * 0.24, 0.0, 1.0).astype(
        np.float32
    )
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), bump


def add_faceted_ejecta_rock(
    bm: bmesh.types.BMesh,
    center: tuple[float, float, float],
    rx: float,
    ry: float,
    rz: float,
    yaw: float,
    seed: float,
) -> None:
    """Compact angular blasted ejecta chunk seated cleanly at z = 0 (36 tris/rock)."""
    tmp = bmesh.new()
    segs = 6
    z_rings = [(0.0, 0.92), (rz * 0.48, 1.04), (rz, 0.46)]
    rings: list[list[bmesh.types.BMVert]] = []
    for r_idx, (z_val, rad_s) in enumerate(z_rings):
        ring: list[bmesh.types.BMVert] = []
        for s in range(segs):
            ang = (2.0 * math.pi * s) / segs + r_idx * 0.22
            jit = 0.80 + 0.34 * (0.5 + 0.5 * math.sin(seed * 3.1 + s * 2.3 + r_idx * 1.7))
            lx = math.cos(ang) * rx * rad_s * jit
            ly = math.sin(ang) * ry * rad_s * jit
            lz = 0.0 if r_idx == 0 else z_val * (0.86 + 0.24 * math.cos(seed + s * 1.9))
            ring.append(tmp.verts.new((lx, ly, max(0.0, lz))))
        rings.append(ring)
    for k in range(len(rings) - 1):
        for s in range(segs):
            sn = (s + 1) % segs
            try:
                tmp.faces.new((rings[k][s], rings[k][sn], rings[k + 1][sn], rings[k + 1][s]))
            except ValueError:
                pass
    try:
        tmp.faces.new(list(reversed(rings[0])))
        tmp.faces.new(rings[-1])
    except ValueError:
        pass
    xform = Matrix.Translation(Vector(center)) @ Euler((0.0, 0.0, yaw), "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    merge_tmp(bm, tmp)


def build_sludge_nest_crater(bpy: Any) -> None:
    """Destroyed Sludge Nest blast crater (4.9m wide, bottom-center pivot): torn jagged glossy
    obsidian-tar rim with severed smoking tendril stumps, ash-crusted blast debris rocks, and a
    recessed cracked glowing-magma volcanic basin."""
    # 5 materials (<= 5 budget), lean JPEG packing comfortably <= 220 KB
    tar_alb, _, tar_bump = pbr.gen_flowing_sludge_tar_maps(
        size=256,
        seed=73,
        vein_color=(0.90, 0.12, 0.08),
        amber_accent=(1.0, 0.40, 0.10),
        vein_density=0.52,
        roughness_min=0.12,
        roughness_max=0.22,
    )
    mat_tar = pbr.make_pbr_textured_material(
        "CraterObsidianTar",
        tar_alb,
        bump_map=tar_bump,
        bump_strength=0.44,
        metallic=0.10,
        roughness=0.18,
        jpeg_quality=72,
    )
    ash_base, _, _ = pbr.gen_concrete_grime_maps(size=256, seed=74, mud_base=0.68)
    ash_tint = np.array([0.44, 0.42, 0.43], dtype=np.float32)
    ash_alb = np.clip(ash_base * ash_tint[None, None, :], 0.0, 1.0)
    mat_ash = pbr.make_pbr_textured_material(
        "CraterCharredAsh",
        ash_alb,
        metallic=0.06,
        roughness=0.86,
        jpeg_quality=72,
    )
    mat_obsidian = make_material(
        bpy, "CraterFracturedObsidian", "#0D1117", roughness=0.13, metallic=0.14
    )
    magma_alb, magma_bump = gen_crater_magma_basin_maps(size=256, seed=75)
    mat_magma = pbr.make_pbr_textured_material(
        "CraterMagmaBasin",
        magma_alb,
        bump_map=magma_bump,
        bump_strength=0.40,
        metallic=0.06,
        roughness=0.26,
        jpeg_quality=74,
    )
    # Drive Emission Color from magma albedo so cooled obsidian stays dark while fissures blaze!
    m_nt = mat_magma.node_tree
    m_bsdf = m_nt.nodes.get("Principled BSDF")
    m_tex = next(
        (n for n in m_nt.nodes if n.type == "TEX_IMAGE" and n.image and "_albedo" in n.image.name),
        None,
    )
    if m_bsdf is not None and m_tex is not None and "Emission Color" in m_bsdf.inputs:
        m_nt.links.new(m_tex.outputs["Color"], m_bsdf.inputs["Emission Color"])
        if "Emission Strength" in m_bsdf.inputs:
            m_bsdf.inputs["Emission Strength"].default_value = 1.9
    mat_ember = make_material(
        bpy,
        "CraterMoltenEmber",
        "#FF4616",
        roughness=0.18,
        metallic=0.0,
        emission_hex="#FF340E",
        emission_strength=2.3,
    )

    # --- 1. Torn Jagged Glossy Obsidian-Tar Crater Rim Mound + Severed Tendril Stumps ---
    bm_tar = bmesh.new()
    segs = 22
    # Asymmetric volcano-rim profile: outer skirt grounded strictly at z=0 -> torn jagged crest ->
    # steep inward crater wall down into the sunken volcanic basin.
    rim_profile = [
        # (base_z, base_r, r_jag_amp, z_jag_amp)
        (0.00, 2.34, 0.10, 0.00),
        (0.16, 2.12, 0.11, 0.04),
        (0.42, 1.84, 0.12, 0.08),
        (0.68, 1.62, 0.14, 0.14),
        (0.76, 1.46, 0.14, 0.18),  # jagged blown-out rim crest
        (0.56, 1.26, 0.10, 0.10),
        (0.28, 1.08, 0.08, 0.04),
        (0.14, 0.92, 0.06, 0.00),
    ]
    tmp_rim = bmesh.new()
    rim_rings: list[list[bmesh.types.BMVert]] = []
    for k, (bz, br, r_amp, z_amp) in enumerate(rim_profile):
        ring: list[bmesh.types.BMVert] = []
        for s in range(segs):
            ang = (2.0 * math.pi * s) / segs
            # Multi-harmonic organic rupture modulation (zero smooth torus look!)
            jag = (
                0.55 * math.sin(ang * 3.0 + 0.4)
                + 0.35 * math.cos(ang * 5.0 - 0.9)
                + 0.25 * math.sin(ang * 7.0 + 1.3 + k * 0.18)
            )
            r = br * (1.0 + r_amp * jag)
            z = bz + z_amp * jag
            if k == 0:
                z = 0.0
            ring.append(tmp_rim.verts.new((math.cos(ang) * r, math.sin(ang) * r, max(0.0, z))))
        rim_rings.append(ring)
    for k in range(len(rim_rings) - 1):
        for s in range(segs):
            sn = (s + 1) % segs
            try:
                tmp_rim.faces.new(
                    (rim_rings[k][s], rim_rings[k][sn], rim_rings[k + 1][sn], rim_rings[k + 1][s])
                )
            except ValueError:
                pass
    try:
        tmp_rim.faces.new(list(reversed(rim_rings[0])))
        tmp_rim.faces.new(rim_rings[-1])
    except ValueError:
        pass
    bmesh.ops.recalc_face_normals(tmp_rim, faces=tmp_rim.faces)
    merge_tmp(bm_tar, tmp_rim)

    # 7 gnarled creeping obsidian root toes gripping outward into the mud
    for i in range(7):
        ang = (2.0 * math.pi * i) / 7.0 + 0.28
        sway = 0.15 if i % 2 == 0 else -0.15
        root_pts = [
            (math.cos(ang) * 1.48, math.sin(ang) * 1.48, 0.56),
            (math.cos(ang + sway * 0.5) * 1.92, math.sin(ang + sway * 0.5) * 1.92, 0.28),
            (math.cos(ang - sway * 0.3) * 2.38, math.sin(ang - sway * 0.3) * 2.38, 0.03),
        ]
        add_swept_tube(
            bm_tar,
            root_pts,
            [0.24, 0.17, 0.065],
            segments=6,
            ridge_amp=0.16,
            ridge_freq=3,
            phase=i * 0.9,
        )

    # 6 severed smoking tendril stumps blasted apart around the crater rim
    stump_tips: list[tuple[float, float, float]] = []
    for i in range(6):
        ang = (2.0 * math.pi * i) / 6.0 + 0.22 + (0.14 if i % 2 else -0.10)
        ca, sa = math.cos(ang), math.sin(ang)
        twist = 1.0 if i % 2 == 0 else -1.0
        stump_h = 1.18 + (i % 3) * 0.18
        r0 = 1.50
        r1 = 1.72 + (i % 2) * 0.14
        r2 = 1.88 + (i % 3) * 0.10
        a1 = ang + twist * 0.12
        a2 = ang + twist * 0.22
        pts = [
            (ca * r0, sa * r0, 0.38),
            (math.cos(a1) * r1, math.sin(a1) * r1, stump_h * 0.68),
            (math.cos(a2) * r2, math.sin(a2) * r2, stump_h),
        ]
        rads = [0.30, 0.22, 0.135]
        add_swept_tube(
            bm_tar,
            pts,
            rads,
            segments=7,
            ridge_amp=0.18,
            ridge_freq=4,
            twist_rate=2.4 * twist,
            phase=i * 1.1,
        )
        stump_tips.append(pts[-1])

    new_mesh_object(
        bpy, "CraterVolcanoRim", bm_tar, mat_tar, smooth_angle_deg=56.0, uv_mode="box", uv_scale=0.42
    )

    # --- 2. Jagged Glossy Obsidian Rim Shards & Torn Stump Splinters ---
    bm_obs = bmesh.new()
    for i in range(10):
        ang = (2.0 * math.pi * i) / 10.0 + (0.09 if i % 2 else -0.07)
        ca, sa = math.cos(ang), math.sin(ang)
        r_b = 1.38 + (i % 3) * 0.16
        z_b = 0.44 + (i % 2) * 0.14
        h = 0.46 + (i % 3) * 0.16
        add_crystal_shard(
            bm_obs,
            (ca * r_b, sa * r_b, z_b),
            (ca * (r_b + 0.28), sa * (r_b + 0.28), z_b + h),
            radius=0.11 + (i % 2) * 0.03,
            sides=5,
        )
    # Torn charred obsidian crown splinters crowning the severed tendril stumps
    for idx, (tx, ty, tz) in enumerate(stump_tips):
        out = Vector((tx, ty, 0.0)).normalized()
        side = Vector((-out.y, out.x, 0.0))
        for k, s_off in enumerate((-0.07, 0.07)):
            base = (tx + side.x * s_off, ty + side.y * s_off, tz - 0.08)
            tip = (
                tx + out.x * 0.10 + side.x * (s_off * 1.5),
                ty + out.y * 0.10 + side.y * (s_off * 1.5),
                tz + 0.16 + ((idx + k) % 2) * 0.08,
            )
            add_crystal_shard(bm_obs, base, tip, radius=0.055, sides=4)
    new_mesh_object(bpy, "CraterObsidianShards", bm_obs, mat_obsidian, smooth_angle_deg=38.0)

    # --- 3. Ash-Crusted Blast Ejecta Debris Rocks Breaking Up the Outer Skirt ---
    bm_ash = bmesh.new()
    ejecta_specs = [
        (0.18, 2.18, 0.26, 0.22, 0.24),
        (0.95, 2.26, 0.20, 0.18, 0.19),
        (1.68, 2.14, 0.28, 0.21, 0.25),
        (2.42, 2.24, 0.22, 0.19, 0.20),
        (3.25, 2.20, 0.27, 0.23, 0.24),
        (4.10, 2.16, 0.21, 0.17, 0.18),
        (4.92, 2.22, 0.25, 0.22, 0.22),
        (5.65, 2.15, 0.20, 0.18, 0.19),
    ]
    for idx, (ang, dist, rx, ry, rz) in enumerate(ejecta_specs):
        add_faceted_ejecta_rock(
            bm_ash,
            (math.cos(ang) * dist, math.sin(ang) * dist, 0.0),
            rx,
            ry,
            rz,
            ang + 0.6,
            seed=float(idx) + 1.3,
        )
    new_mesh_object(
        bpy, "CraterDebrisRocks", bm_ash, mat_ash, smooth_angle_deg=36.0, uv_mode="box", uv_scale=1.1
    )

    # --- 4. Recessed Cracked Glowing-Magma Volcanic Basin Floor ---
    bm_magma = bmesh.new()
    b_segs = 18
    rad_rings = [0.0, 0.42, 0.84, 1.24]
    center_v = bm_magma.verts.new((0.0, 0.0, 0.22))
    m_rings: list[list[bmesh.types.BMVert]] = []
    for r_i, rad in enumerate(rad_rings[1:]):
        ring = []
        for s in range(b_segs):
            ang = (2.0 * math.pi * s) / b_segs
            wave = 0.04 * math.sin(ang * 4.0 + r_i * 1.1) + 0.025 * math.cos(ang * 7.0)
            z = 0.21 + 0.05 * (r_i / 2.0) + wave
            ring.append(bm_magma.verts.new((math.cos(ang) * rad, math.sin(ang) * rad, z)))
        m_rings.append(ring)
    for s in range(b_segs):
        sn = (s + 1) % b_segs
        try:
            bm_magma.faces.new((center_v, m_rings[0][s], m_rings[0][sn]))
        except ValueError:
            pass
    for k in range(len(m_rings) - 1):
        for s in range(b_segs):
            sn = (s + 1) % b_segs
            try:
                bm_magma.faces.new(
                    (m_rings[k][s], m_rings[k][sn], m_rings[k + 1][sn], m_rings[k + 1][s])
                )
            except ValueError:
                pass
    bmesh.ops.recalc_face_normals(bm_magma, faces=bm_magma.faces)
    uv_layer = bm_magma.loops.layers.uv.verify()
    for f in bm_magma.faces:
        for l in f.loops:
            l[uv_layer].uv = (l.vert.co.x / 2.55 + 0.5, l.vert.co.y / 2.55 + 0.5)
    new_mesh_object(bpy, "CraterMagmaBasin", bm_magma, mat_magma, smooth_angle_deg=52.0, uv_mode="none")

    # --- 5. Glowing Molten Fissure Ridges & Smoldering Severed Stump Cores ---
    bm_ember = bmesh.new()
    for i in range(5):
        ang = (2.0 * math.pi * i) / 5.0 + 0.35
        sway = 0.24 if i % 2 == 0 else -0.22
        f_pts = [
            (math.cos(ang) * 0.10, math.sin(ang) * 0.10, 0.24),
            (math.cos(ang + sway) * 0.56, math.sin(ang + sway) * 0.56, 0.25),
            (math.cos(ang - sway * 0.4) * 1.04, math.sin(ang - sway * 0.4) * 1.04, 0.28),
        ]
        add_swept_tube(bm_ember, f_pts, [0.068, 0.052, 0.028], segments=5)
    # Smoldering glowing molten heart inside the snapped top of each severed tendril stump
    for tx, ty, tz in stump_tips:
        add_lathe_z(
            bm_ember,
            [(tz - 0.06, 0.082), (tz - 0.01, 0.092), (tz + 0.035, 0.056)],
            segments=7,
            loc=(tx, ty, 0.0),
            cap_bottom=False,
            cap_top=True,
        )
    new_mesh_object(bpy, "CraterEmberFissures", bm_ember, mat_ember, smooth_angle_deg=60.0)


# ==============================================================================
# 8. MOSSY BOULDER (1 MESH, 1 MAT for ThinInstance, targetMaxExtent: 1.55, <= 1,100 tris)
# ==============================================================================


def gen_mossy_basalt_maps(
    size: int = 256,
    seed: int = 181,
) -> tuple[Any, Any, Any]:
    """Two-zone single-material Pacific Northwest mossy wet basalt texture atlas:
      - Lower half (v in [0.00, 0.50]): mud-stained base -> wet dark fractured slate basalt -> mossy shoulder.
      - Upper half (v in [0.50, 1.00]): planar top-cap wet basalt crowned with lush damp olive-green moss.
    """
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_rock = pbr.gen_fbm(size, seed, octaves=4, base_freq=5)
    n_grit = pbr.gen_fbm(size, seed + 1, octaves=3, base_freq=18)
    n_strata = pbr._gen_aniso_fbm(size, seed + 2, freq_y=16, freq_x=4, octaves=3)
    n_moss = pbr.gen_fbm(size, seed + 3, octaves=4, base_freq=6)
    f1, edge = pbr._gen_worley(size, seed + 4, cells=7)

    # Dark wet Pacific Northwest slate-basalt base with fractured crevices
    rock_val = np.clip(n_rock * 0.50 + n_strata * 0.25 + n_grit * 0.25, 0.0, 1.0)
    basalt = pbr._lerp_rgb((0.10, 0.12, 0.14), (0.27, 0.30, 0.33), rock_val)
    cracks = (1.0 - pbr._smoothstep(0.015, 0.085, edge)) * 0.72
    basalt = pbr._mix_rgb(basalt, (0.045, 0.055, 0.065), cracks)
    # Subtle pale silver-sage rock lichen flecks
    lichen = pbr._smoothstep(0.76, 0.90, n_grit * 0.55 + (1.0 - f1) * 0.45) * 0.36
    basalt = pbr._mix_rgb(basalt, (0.36, 0.41, 0.36), lichen)

    moss_col = pbr._lerp_rgb((0.11, 0.19, 0.08), (0.28, 0.39, 0.16), n_moss * 0.65 + n_grit * 0.35)
    mud_col = pbr._lerp_rgb((0.12, 0.09, 0.065), (0.23, 0.17, 0.11), n_rock)

    # Zone mask: v < 0.50 = vertical side/base band, v >= 0.50 = planar mossy top-cap region
    top_zone = pbr._smoothstep(0.49, 0.52, yv)

    # Side band (v in [0.00, 0.50]): mud at very bottom (v < 0.18), moss creeping down shoulder (v > 0.36)
    v_side = np.clip(yv / 0.50, 0.0, 1.0)
    side_mud = pbr._smoothstep(0.42, 0.76, (1.0 - v_side * 2.15) * 0.78 + n_rock * 0.48) * (1.0 - top_zone)
    side_moss = (
        pbr._smoothstep(0.48, 0.78, (v_side - 0.48) * 1.45 + n_moss * 0.58)
        * (1.0 - top_zone)
        * (1.0 - cracks * 0.5)
    )

    # Top cap zone (v in [0.50, 1.00]): heavy organic olive-green moss cushion with exposed wet rock patches
    top_moss = pbr._smoothstep(0.32, 0.66, n_moss * 0.76 + (1.0 - cracks) * 0.24) * top_zone

    moss_total = np.clip(side_moss * 0.85 + top_moss * 0.92, 0.0, 1.0)
    albedo = pbr._mix_rgb(basalt, mud_col, side_mud * 0.88)
    albedo = pbr._mix_rgb(albedo, moss_col, moss_total)

    rough = (
        0.66
        + (n_grit - 0.5) * 0.14
        - side_mud * 0.18
        + moss_total * 0.22
        - cracks * 0.10
    )
    rough = np.clip(rough, 0.42, 0.94).astype(np.float32)

    bump = np.clip(
        0.54
        + (n_strata - 0.5) * 0.28
        + (n_grit - 0.5) * 0.24
        - cracks * 0.44
        + moss_total * 0.16,
        0.0,
        1.0,
    ).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough, bump


def build_mossy_boulder(bpy: Any) -> None:
    """Single-mesh, single-material sculpted PNW wet basalt boulder (1.55m extent, center pivot)
    for 1-draw-call ThinInstance batching: fractured basalt strata, craggy beveled facets, mossy
    olive-green top cap, and mud-stained base."""
    # STRICTLY 1 material (maxMaterials: 1)
    alb, rough, bump = gen_mossy_basalt_maps(size=256, seed=181)
    mat_boulder = pbr.make_pbr_textured_material(
        "PNWMossyBasalt",
        alb,
        roughness_map=rough,
        bump_map=bump,
        bump_strength=0.46,
        metallic=0.04,
        jpeg_quality=78,
    )

    # Subdivided cube (cuts=7 => 6 * 64 * 2 = 768 tris, cleanly below 1,100 maxTriangles!)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=7, use_grid_fill=True)

    # Fracture cleavage planes (unit_normal, clip_dist) giving crisp natural PNW basalt rock faces
    cleave_planes = [
        (Vector((0.68, 0.52, 0.52)).normalized(), 0.56),
        (Vector((-0.74, 0.36, 0.56)).normalized(), 0.58),
        (Vector((0.18, -0.82, 0.54)).normalized(), 0.54),
        (Vector((-0.42, -0.68, -0.26)).normalized(), 0.60),
        (Vector((0.76, -0.44, -0.18)).normalized(), 0.59),
    ]

    for v in bm.verts:
        d = v.co.normalized()
        # Multi-frequency organic crag displacement + layered horizontal basalt strata
        crag = (
            0.13 * math.sin(d.x * 3.1 + d.y * 2.4 + 0.6)
            + 0.09 * math.cos(d.y * 4.3 - d.z * 3.7 - 0.8)
            + 0.06 * math.sin(d.z * 5.8 + d.x * 4.9 + 1.4)
            + 0.04 * math.cos((d.x - d.y) * 7.2 + d.z * 6.4)
        )
        strata = 0.035 * math.sin(d.z * 11.0 + d.x * 2.2)
        r = 0.72 * (1.0 + crag + strata)

        # Asymmetric grounded boulder proportions
        p = Vector((d.x * r * 1.10, d.y * r * 0.94, d.z * r * 0.82))

        # Apply smooth-beveled rock cleavage planes so boulder has natural flat fracture facets
        for pn, pd in cleave_planes:
            proj = p.dot(pn)
            if proj > pd:
                excess = proj - pd
                # Soft-flatten excess by 72% so fracture ledges stay natural & crisp
                p -= pn * (excess * 0.72)

        # Gently flatten bottom seat so boulder anchors convincingly into valley mud
        if p.z < -0.42:
            p.z = -0.42 + (p.z + 0.42) * 0.26
        v.co = p

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()

    # Compute extents for clean two-zone UV projection (mossy top-cap + mud-base/basalt sides)
    xs = [v.co.x for v in bm.verts]
    ys = [v.co.y for v in bm.verts]
    zs = [v.co.z for v in bm.verts]
    x_min, x_max = min(xs), max(xs)
    y_min, y_max = min(ys), max(ys)
    z_min, z_max = min(zs), max(zs)
    x_span = max(1e-5, x_max - x_min)
    y_span = max(1e-5, y_max - y_min)
    z_span = max(1e-5, z_max - z_min)

    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        if n.z >= 0.52:
            # Top-facing moss cap -> upper texture zone v in [0.54, 0.96] (zero radial distortion!)
            for loop in face.loops:
                co = loop.vert.co
                u = 0.04 + ((co.x - x_min) / x_span) * 0.92
                v = 0.54 + ((co.y - y_min) / y_span) * 0.42
                loop[uv_layer].uv = (u, v)
        elif n.z <= -0.52:
            # Bottom-facing underside -> lower mud-base strip v in [0.02, 0.14]
            for loop in face.loops:
                co = loop.vert.co
                u = 0.04 + ((co.x - x_min) / x_span) * 0.92
                v = 0.02 + ((co.y - y_min) / y_span) * 0.12
                loop[uv_layer].uv = (u, v)
        else:
            # Craggy side walls -> triplanar horizontal U + height-mapped V in [0.02, 0.47]
            use_y = abs(n.x) >= abs(n.y)
            for loop in face.loops:
                co = loop.vert.co
                u = ((co.y - y_min) / y_span if use_y else (co.x - x_min) / x_span) * 1.15
                z_norm = max(0.0, min(1.0, (co.z - z_min) / z_span))
                v = 0.02 + z_norm * 0.45
                loop[uv_layer].uv = (u, v)

    # STRICTLY 1 mesh object!
    new_mesh_object(
        bpy, "MossyBoulder", bm, mat_boulder, smooth_angle_deg=38.0, uv_mode="none"
    )


# ==============================================================================
# 9. FALLEN LOG (1 MESH, 1 MAT for ThinInstance, Blender-Z, targetMaxExtent: 4.2, <= 1,300 tris)
# ==============================================================================


def gen_fallen_log_bark_maps(
    size: int = 256,
    seed: int = 191,
) -> tuple[Any, Any, Any]:
    """Two-region single-material PNW fallen cedar/spruce log texture atlas:
      - u in [0.00, 0.78]: deeply furrowed wet bark with lush olive-green top moss streaks.
      - u in [0.78, 1.00]: exposed splintered weathered pale heartwood & dark rotted hollow wood.
    """
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    bark_alb, bark_rough, bark_bump = pbr.gen_bark_maps(size=size, seed=seed, moss=0.45)

    # Enhance lush PNW olive-green moss streaks along upper-flank bark band (u in [0.20, 0.56])
    n_moss = pbr.gen_fbm(size, seed + 5, octaves=4, base_freq=6)
    n_streak = pbr._gen_aniso_fbm(size, seed + 6, freq_y=4, freq_x=14, octaves=3)
    top_flank = np.exp(-(((xv - 0.38) / 0.17) ** 2)).astype(np.float32)
    extra_moss = pbr._smoothstep(0.38, 0.74, n_moss * 0.62 + n_streak * 0.38) * top_flank
    moss_col = pbr._lerp_rgb((0.12, 0.22, 0.08), (0.30, 0.42, 0.16), n_moss)
    bark_alb = pbr._mix_rgb(bark_alb, moss_col, extra_moss * 0.82)
    bark_rough = np.clip(bark_rough + extra_moss * 0.08, 0.56, 0.95).astype(np.float32)

    # Splintered exposed heartwood & rotted hollow core region (u in [0.78, 1.00])
    n_grain = pbr._gen_aniso_fbm(size, seed + 8, freq_y=4, freq_x=28, octaves=3)
    n_rot = pbr.gen_fbm(size, seed + 9, octaves=4, base_freq=7)
    u_wood = np.clip((xv - 0.78) / 0.22, 0.0, 1.0)
    # Outer splinter edge (u_wood < 0.55) = pale weathered ochre wood; inner cavity (u_wood > 0.65) = dark rot
    heartwood = pbr._lerp_rgb((0.28, 0.21, 0.13), (0.50, 0.39, 0.25), n_grain * 0.65 + n_rot * 0.35)
    hollow_rot = pbr._lerp_rgb((0.06, 0.045, 0.035), (0.14, 0.10, 0.07), n_rot)
    rot_blend = pbr._smoothstep(0.45, 0.80, u_wood)
    wood_alb = pbr._mix_rgb(heartwood, hollow_rot, rot_blend)
    wood_rough = np.clip(0.82 + rot_blend * 0.10 + (n_grain - 0.5) * 0.08, 0.68, 0.96).astype(
        np.float32
    )
    wood_bump = np.clip(0.45 + (n_grain - 0.5) * 0.46 - rot_blend * 0.18, 0.0, 1.0).astype(
        np.float32
    )

    wood_zone = pbr._smoothstep(0.765, 0.790, xv)
    albedo = pbr._mix_rgb(bark_alb, wood_alb, wood_zone)
    rough = (bark_rough * (1.0 - wood_zone) + wood_rough * wood_zone).astype(np.float32)
    bump = (bark_bump * (1.0 - wood_zone) + wood_bump * wood_zone).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough, bump


def build_fallen_log(bpy: Any) -> None:
    """Single-mesh, single-material gnarled weathered PNW fallen cedar/spruce log oriented along
    Blender Z (z in [-2.1, +2.1], 4.2m long, center pivot) for 1-draw ThinInstance batching."""
    # STRICTLY 1 material (maxMaterials: 1)
    alb, rough, bump = gen_fallen_log_bark_maps(size=256, seed=191)
    mat_log = pbr.make_pbr_textured_material(
        "PNWFallenLogBark",
        alb,
        roughness_map=rough,
        bump_map=bump,
        bump_strength=0.50,
        metallic=0.02,
        jpeg_quality=78,
    )

    bm = bmesh.new()
    bm.loops.layers.uv.verify()

    # --- 1. Main Gnarled Bowed Trunk with Furrowed Bark & Jagged Splintered Hollow Ends ---
    tmp = bmesh.new()
    uv_layer = tmp.loops.layers.uv.verify()
    segs = 14
    n_rings = 14
    z_start, z_end = -2.02, 2.02  # splinters extend to exact [-2.10, +2.10] => 4.20m extent!

    def trunk_center_and_rad(t: float) -> tuple[float, float, float, float]:
        z = z_start + t * (z_end - z_start)
        cx = 0.068 * math.sin(t * math.pi * 1.45 - 0.35)
        cy = 0.048 * math.sin(t * math.pi * 2.10 + 0.55) - 0.02 * math.cos(t * math.pi)
        # Butt flare at t=0 tapering naturally toward crown at t=1
        base_r = 0.285 - 0.088 * t + 0.032 * ((1.0 - t) ** 3.0)
        return cx, cy, z, base_r

    outer_rings: list[list[bmesh.types.BMVert]] = []
    ring_ts: list[float] = []
    for k in range(n_rings):
        t = k / (n_rings - 1)
        ring_ts.append(t)
        cx, cy, z, base_r = trunk_center_and_rad(t)
        ring: list[bmesh.types.BMVert] = []
        for s in range(segs):
            ang = (2.0 * math.pi * s) / segs
            # Organic furrowed bark ridges + subtle root buttress flutes near t=0
            furrow = 0.075 * math.sin(ang * 5.0 + t * 2.4) + 0.042 * math.cos(ang * 3.0 - t * 3.1)
            butt_flute = 0.14 * ((1.0 - t) ** 2.4) * (0.5 + 0.5 * math.sin(ang * 4.0 + 0.5))
            r = base_r * (1.0 + furrow + butt_flute)
            z_off = 0.0
            if k == 0:
                # Jagged snapped splinters at butt end (extend to -2.10)
                splinter = 0.08 * math.sin(s * 2.7 + 0.4) + 0.05 * math.cos(s * 5.1)
                z_off = -0.055 + splinter
            elif k == n_rings - 1:
                # Jagged snapped splinters at top end (extend to +2.10)
                splinter = 0.08 * math.cos(s * 2.9 - 0.6) + 0.05 * math.sin(s * 4.7)
                z_off = 0.055 + splinter
            ring.append(tmp.verts.new((cx + math.cos(ang) * r, cy + math.sin(ang) * r, z + z_off)))
        outer_rings.append(ring)

    # Outer bark quads -> UV region u in [0.02, 0.74] (mossy upper flank aligned around +Y!)
    for k in range(n_rings - 1):
        ra = outer_rings[k]
        rb = outer_rings[k + 1]
        va = ring_ts[k] * 2.4
        vb = ring_ts[k + 1] * 2.4
        for s in range(segs):
            sn = (s + 1) % segs
            ua = 0.02 + (s / segs) * 0.72
            ub = 0.02 + ((s + 1) / segs) * 0.72
            try:
                f = tmp.faces.new((ra[s], ra[sn], rb[sn], rb[s]))
                for loop, uv in zip(f.loops, ((ua, va), (ub, va), (ub, vb), (ua, vb))):
                    loop[uv_layer].uv = uv
            except ValueError:
                pass

    # Build jagged thick wood rim + recessed hollow rotted wood interior at BOTH snapped ends!
    def build_hollow_splinter_end(
        end_ring: list[bmesh.types.BMVert],
        end_cx: float,
        end_cy: float,
        end_z: float,
        inward_dir: float,
    ) -> None:
        lip_ring: list[bmesh.types.BMVert] = []
        inner_ring: list[bmesh.types.BMVert] = []
        for s, ov in enumerate(end_ring):
            dx = ov.co.x - end_cx
            dy = ov.co.y - end_cy
            lip_ring.append(
                tmp.verts.new((end_cx + dx * 0.76, end_cy + dy * 0.76, ov.co.z + inward_dir * 0.025))
            )
            inner_ring.append(
                tmp.verts.new((end_cx + dx * 0.64, end_cy + dy * 0.64, end_z + inward_dir * 0.30))
            )
        center_in = tmp.verts.new((end_cx, end_cy, end_z + inward_dir * 0.34))

        for s in range(segs):
            sn = (s + 1) % segs
            va = (s / segs) * 1.4
            vb = ((s + 1) / segs) * 1.4
            # Splintered pale wood rim ring (u in [0.80, 0.89])
            if inward_dir < 0.0:
                verts_rim = (end_ring[s], end_ring[sn], lip_ring[sn], lip_ring[s])
                verts_in = (lip_ring[s], lip_ring[sn], inner_ring[sn], inner_ring[s])
                verts_cap = (inner_ring[s], inner_ring[sn], center_in)
            else:
                verts_rim = (end_ring[sn], end_ring[s], lip_ring[s], lip_ring[sn])
                verts_in = (lip_ring[sn], lip_ring[s], inner_ring[s], inner_ring[sn])
                verts_cap = (inner_ring[sn], inner_ring[s], center_in)
            try:
                f_rim = tmp.faces.new(verts_rim)
                for loop, uv in zip(f_rim.loops, ((0.80, va), (0.80, vb), (0.89, vb), (0.89, va))):
                    loop[uv_layer].uv = uv
                f_in = tmp.faces.new(verts_in)
                for loop, uv in zip(f_in.loops, ((0.89, va), (0.89, vb), (0.98, vb), (0.98, va))):
                    loop[uv_layer].uv = uv
                f_cap = tmp.faces.new(verts_cap)
                for loop, uv in zip(f_cap.loops, ((0.96, va), (0.96, vb), (0.99, (va + vb) * 0.5))):
                    loop[uv_layer].uv = uv
            except ValueError:
                pass

    cx0, cy0, z0, _ = trunk_center_and_rad(0.0)
    cx1, cy1, z1, _ = trunk_center_and_rad(1.0)
    build_hollow_splinter_end(outer_rings[0], cx0, cy0, z0, inward_dir=+1.0)
    build_hollow_splinter_end(outer_rings[-1], cx1, cy1, z1, inward_dir=-1.0)

    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    merge_tmp_with_uvs(bm, tmp)

    # --- 2. Four Stubbed Broken Branch Knots with Jagged Snapped Heartwood Tips ---
    branch_specs = [
        # (t_along_trunk, radial_ang, length, r_base, r_tip, z_tilt)
        (0.22, 0.72, 0.38, 0.115, 0.056, 0.18),
        (0.44, 2.55, 0.44, 0.105, 0.048, 0.24),
        (0.66, -0.88, 0.34, 0.095, 0.046, 0.16),
        (0.81, 1.48, 0.28, 0.082, 0.042, 0.20),
    ]
    for b_idx, (bt, b_ang, b_len, r0, r1, z_tilt) in enumerate(branch_specs):
        cx, cy, cz, base_r = trunk_center_and_rad(bt)
        dir_v = Vector((math.cos(b_ang), math.sin(b_ang), z_tilt)).normalized()
        p_start = Vector((cx, cy, cz)) + dir_v * (base_r * 0.45)
        quat = Vector((0.0, 0.0, 1.0)).rotation_difference(dir_v)

        btmp = bmesh.new()
        buv = btmp.loops.layers.uv.verify()
        b_segs = 7
        b_rings: list[list[bmesh.types.BMVert]] = []
        b_profile = [(0.0, r0 * 1.15), (b_len * 0.45, (r0 + r1) * 0.52), (b_len, r1)]
        for k, (bz, br) in enumerate(b_profile):
            ring = []
            for s in range(b_segs):
                ang = (2.0 * math.pi * s) / b_segs
                jit = 1.0 + 0.12 * math.sin(s * 2.5 + b_idx * 1.7 + k)
                z_snap = (0.042 * math.sin(s * 3.1 + b_idx)) if k == len(b_profile) - 1 else 0.0
                ring.append(btmp.verts.new((math.cos(ang) * br * jit, math.sin(ang) * br * jit, bz + z_snap)))
            b_rings.append(ring)

        for k in range(len(b_rings) - 1):
            for s in range(b_segs):
                sn = (s + 1) % b_segs
                ua = 0.04 + (s / b_segs) * 0.66
                ub = 0.04 + ((s + 1) / b_segs) * 0.66
                va = k * 0.35
                vb = (k + 1) * 0.35
                try:
                    f = btmp.faces.new((b_rings[k][s], b_rings[k][sn], b_rings[k + 1][sn], b_rings[k + 1][s]))
                    for loop, uv in zip(f.loops, ((ua, va), (ub, va), (ub, vb), (ua, vb))):
                        loop[buv].uv = uv
                except ValueError:
                    pass
        # Snapped pale heartwood tip cap (u in [0.80, 0.90])
        try:
            f_bot = btmp.faces.new(list(reversed(b_rings[0])))
            for loop in f_bot.loops:
                loop[buv].uv = (0.10, 0.10)
            f_tip = btmp.faces.new(b_rings[-1])
            for idx_l, loop in enumerate(f_tip.loops):
                ang = (2.0 * math.pi * idx_l) / b_segs
                loop[buv].uv = (0.85 + 0.04 * math.cos(ang), 0.50 + 0.25 * math.sin(ang))
        except ValueError:
            pass

        xform = Matrix.Translation(p_start) @ quat.to_matrix().to_4x4()
        bmesh.ops.transform(btmp, matrix=xform, verts=btmp.verts)
        bmesh.ops.recalc_face_normals(btmp, faces=btmp.faces)
        merge_tmp_with_uvs(bm, btmp)

    # STRICTLY 1 mesh object!
    new_mesh_object(bpy, "FallenLog", bm, mat_log, smooth_angle_deg=44.0, uv_mode="none")


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "sludge-nest")
    if variant == "sludge-nest":
        build_sludge_nest(bpy)
    elif variant == "winch-pylon":
        build_winch_pylon(bpy)
    elif variant == "dead-pine":
        build_dead_pine(bpy)
    elif variant == "explosive-barrel":
        build_explosive_barrel(bpy)
    elif variant == "supply-crate":
        build_supply_crate(bpy)
    elif variant == "tendril-arch":
        build_tendril_arch(bpy)
    elif variant == "sludge-nest-crater":
        build_sludge_nest_crater(bpy)
    elif variant == "mossy-boulder":
        build_mossy_boulder(bpy)
    elif variant == "fallen-log":
        build_fallen_log(bpy)
    else:
        raise ValueError(f"Unknown world_props variant: {variant!r}")
