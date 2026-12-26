"""Procedural Blender generator for Toxic Commando 3D Environment Props.

Variants (via params["variant"]):
  - "sludge-nest":      Organic gnarled knotted obsidian-sludge tendrils sweeping up and arching
                        over a crater mound with root buttresses, jagged sludge crystals, and a
                        pulsating toxic-green & crimson inner biomass core (pivot: bottom-center, 4.8m).
  - "dead-pine":        Realistic Pacific Northwest weathered forest conifer with ridged gnarled
                        trunk, splayed roots, crooked bare lower dead snags, and multi-layered
                        organic drooping dark-evergreen bough clusters (pivot: bottom-center, 7.2m).
  - "winch-pylon":      Chamfered reinforced concrete plinth with anchor bolts, flanged steel winch
                        bollard, diagonal hazard-amber warning collar, forged steel D-ring shackle,
                        and wire-caged glowing amber top strobe beacon (pivot: bottom-center, 2.4m).
  - "explosive-barrel": Classic ribbed 55-gallon red industrial fuel drum with 2 raised rolling
                        hoops, rolled chimes, top bung plugs, hazard-yellow midsection stripe,
                        and industrial grime bands (pivot: bottom-center, 1.18m).
  - "supply-crate":     Heavy tactical military hard-case ammo trunk (~1.55m x 1.02m) with olive-drab
                        ribbed molded body, beveled lid, rubber corner bumpers, steel toggle latches,
                        side carry handles, and hazard-amber trim strip (pivot: bottom-center, 0.96m).
  - "tendril-arch":     Colossal ~12m wide organic arch inspired by Ref 04: intertwined gnarled
                        obsidian-root cables & branches arching high over the valley road, with
                        jagged fungal ridges and subtle glowing crimson/toxic-green fissure veins
                        (pivot: bottom-center, 9.5m).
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
    """Organic gnarled knotted obsidian-sludge tendrils arching over a dark crater mound with
    ribbed root buttresses, jagged black sludge crystals, and a pulsating bioluminescent
    toxic-green & crimson inner biomass core."""
    # 6 materials (<= 8 budget) with wet obsidian-vein & organic pustule UV-PBR textures
    mound_alb, _, _ = pbr.gen_obsidian_vein_maps(
        size=256, seed=61, vein_color=(0.75, 0.09, 0.10)
    )
    mat_mound = pbr.make_pbr_textured_material(
        "SludgeCraterObsidian",
        mound_alb,
        metallic=0.24,
        roughness=0.24,
        jpeg_quality=76,
    )
    tendril_alb, _, tendril_bump = pbr.gen_obsidian_vein_maps(
        size=256, seed=62, vein_color=(0.24, 0.72, 0.16)
    )
    mat_tendril = pbr.make_pbr_textured_material(
        "SludgeTendrilBark",
        tendril_alb,
        bump_map=tendril_bump,
        bump_strength=0.38,
        metallic=0.28,
        roughness=0.38,
        jpeg_quality=76,
    )
    mat_crystal = make_material(bpy, "SludgeObsidianCrystal", "#1B232B", roughness=0.14, metallic=0.48)
    flesh_alb, _, _ = pbr.gen_organic_pustule_maps(
        size=256, seed=85, core=(0.36, 0.10, 0.14), dark=(0.12, 0.05, 0.07)
    )
    mat_flesh = pbr.make_pbr_textured_material(
        "SludgeWetBiomass",
        flesh_alb,
        metallic=0.06,
        roughness=0.24,
        jpeg_quality=78,
    )
    toxic_alb, _, _ = pbr.gen_organic_pustule_maps(
        size=256, seed=82, core=(0.22, 0.94, 0.16), dark=(0.06, 0.24, 0.05)
    )
    mat_toxic = pbr.make_pbr_textured_material(
        "SludgeToxicCore",
        toxic_alb,
        metallic=0.0,
        roughness=0.18,
        emission_color=(0.22, 0.96, 0.15),
        emission_strength=1.85,
        jpeg_quality=78,
    )
    crimson_alb, _, _ = pbr.gen_organic_pustule_maps(
        size=256, seed=81, core=(0.92, 0.12, 0.16), dark=(0.24, 0.02, 0.04)
    )
    mat_crimson = pbr.make_pbr_textured_material(
        "SludgeCrimsonPustule",
        crimson_alb,
        metallic=0.0,
        roughness=0.18,
        emission_color=(0.94, 0.12, 0.22),
        emission_strength=1.80,
        jpeg_quality=78,
    )

    # --- 1. Dark Glossy Sludge Crater Mound + 8 Ribbed Root Buttresses seated at z=0 ---
    bm_mound = bmesh.new()
    mound_profile = [
        (0.00, 2.55),
        (0.28, 2.28),
        (0.62, 1.88),
        (0.95, 1.48),
        (1.18, 1.18),
        (1.06, 0.85),
        (0.86, 0.45),
    ]
    add_lathe_z(bm_mound, mound_profile, segments=22, ridge_amp=0.08, ridge_freq=6)
    for i in range(8):
        ang = (2.0 * math.pi * i) / 8.0 + 0.15
        ca, sa = math.cos(ang), math.sin(ang)
        root_pts = [
            (ca * 1.10, sa * 1.10, 0.92),
            (ca * 1.65, sa * 1.65, 0.56),
            (ca * 2.25, sa * 2.25, 0.22),
            (ca * 2.75, sa * 2.75, 0.04),
        ]
        add_swept_tube(
            bm_mound,
            root_pts,
            [0.34, 0.28, 0.20, 0.08],
            segments=8,
            ridge_amp=0.15,
            ridge_freq=3,
            phase=i * 0.9,
        )
    new_mesh_object(
        bpy, "SludgeCraterMound", bm_mound, mat_mound, smooth_angle_deg=65.0, uv_mode="box", uv_scale=0.35
    )

    # --- 2. Six Colossal Knotted Helical Obsidian Tendrils Arching Overhead ---
    bm_tendril = bmesh.new()
    tendril_anchor_pts: list[tuple[float, float, float]] = []
    for i in range(6):
        base_ang = (2.0 * math.pi * i) / 6.0 + 0.22
        twist_dir = 1.0 if i % 2 == 0 else -1.0
        h_scale = 1.06 if i % 2 == 0 else 0.92
        radial_curve = [1.55, 1.98, 2.22, 2.02, 1.48, 0.86, 0.38, 0.18]
        z_curve = [0.22, 0.95, 1.95, 3.05, 3.98, 4.58, 4.78, 4.38]
        rads = [0.42, 0.36, 0.31, 0.26, 0.21, 0.15, 0.085, 0.028]
        pts: list[tuple[float, float, float]] = []
        for s in range(len(radial_curve)):
            frac = s / (len(radial_curve) - 1)
            a = base_ang + twist_dir * (0.48 * frac + 0.12 * math.sin(frac * math.pi * 2.0))
            r = radial_curve[s]
            z = z_curve[s] * h_scale
            pts.append((math.cos(a) * r, math.sin(a) * r, z))
        # Record exact point embedded on the tendril surface for anchored crimson pustules!
        tendril_anchor_pts.append(pts[3])
        add_swept_tube(
            bm_tendril,
            pts,
            rads,
            segments=10,
            ridge_amp=0.18,
            ridge_freq=4,
            twist_rate=4.8 * twist_dir,
            phase=i * 1.1,
        )
        # Secondary gnarled thorny offshoot branch near outer elbow
        a_mid = base_ang + twist_dir * 0.28
        p_b0 = pts[2]
        p_b1 = (math.cos(a_mid) * 2.68, math.sin(a_mid) * 2.68, z_curve[2] * h_scale + 0.42)
        p_b2 = (
            math.cos(a_mid + 0.15 * twist_dir) * 2.95,
            math.sin(a_mid + 0.15 * twist_dir) * 2.95,
            z_curve[2] * h_scale + 0.96,
        )
        add_swept_tube(bm_tendril, [p_b0, p_b1, p_b2], [0.18, 0.10, 0.025], segments=7, ridge_amp=0.14, ridge_freq=3)

        # Intertwining smaller knot vine wrapping lower tendril trunk
        knot_pts = []
        for s in range(6):
            frac = s / 5.0
            a = base_ang + twist_dir * (0.35 * frac) + 0.18 * math.sin(frac * math.pi * 2.5)
            r = 1.40 + 0.72 * math.sin(frac * math.pi * 0.85) + 0.12 * math.cos(frac * math.pi * 3.0)
            z = 0.28 + frac * 2.75 * h_scale
            knot_pts.append((math.cos(a) * r, math.sin(a) * r, z))
        add_swept_tube(bm_tendril, knot_pts, [0.14, 0.12, 0.10, 0.08, 0.055, 0.025], segments=7)

    new_mesh_object(
        bpy, "SludgeGnarledTendrils", bm_tendril, mat_tendril, smooth_angle_deg=60.0, uv_mode="box", uv_scale=0.40
    )

    # --- 3. Jagged Black Obsidian Sludge Crystals Thrusting from Crater Rim ---
    bm_crystal = bmesh.new()
    for i in range(12):
        ang = (2.0 * math.pi * i) / 12.0 + (0.12 if i % 2 else -0.08)
        ca, sa = math.cos(ang), math.sin(ang)
        r_base = 1.35 + (i % 3) * 0.26
        z_base = 0.42 + (i % 2) * 0.22
        tilt_out = 0.55 + (i % 3) * 0.24
        h = 0.85 + (i % 4) * 0.28
        add_crystal_shard(
            bm_crystal,
            (ca * r_base, sa * r_base, z_base),
            (ca * (r_base + tilt_out), sa * (r_base + tilt_out), z_base + h),
            radius=0.16 + (i % 3) * 0.04,
            sides=5,
        )
    new_mesh_object(bpy, "SludgeObsidianCrystals", bm_crystal, mat_crystal, smooth_angle_deg=26.0)

    # --- 4. Wet Dark Organic Biomass Collar & Ribbed Tendons Hugging Core ---
    bm_flesh = bmesh.new()
    add_icosphere(
        bm_flesh, 1.05, (0.0, 0.0, 1.24), scale=(1.15, 1.15, 0.62), subdivisions=2, wobble_amp=0.12, wobble_seed=1.3
    )
    for i in range(6):
        ang = (2.0 * math.pi * i) / 6.0 + 0.5
        ca, sa = math.cos(ang), math.sin(ang)
        add_icosphere(
            bm_flesh,
            0.38,
            (ca * 0.92, sa * 0.92, 1.15),
            scale=(1.1, 0.9, 0.85),
            subdivisions=1,
            wobble_amp=0.10,
            wobble_seed=float(i),
        )
        # Organic flesh rib cradling the glowing egg sac
        add_swept_tube(
            bm_flesh,
            [(ca * 0.95, sa * 0.95, 1.18), (ca * 0.86, sa * 0.86, 1.95), (ca * 0.52, sa * 0.52, 2.75)],
            [0.14, 0.11, 0.06],
            segments=6,
        )
    new_mesh_object(
        bpy, "SludgeBiomassBase", bm_flesh, mat_flesh, smooth_angle_deg=70.0, uv_mode="box", uv_scale=0.65
    )

    # --- 5. Pulsating Bioluminescent Toxic-Green Central Egg Core & Ooze Channels ---
    bm_toxic = bmesh.new()
    add_icosphere(
        bm_toxic, 0.86, (0.0, 0.0, 1.88), scale=(0.94, 0.94, 1.34), subdivisions=2, wobble_amp=0.10, wobble_seed=2.4
    )
    add_icosphere(
        bm_toxic, 0.48, (0.0, 0.0, 3.22), scale=(0.90, 0.90, 1.15), subdivisions=2, wobble_amp=0.09, wobble_seed=5.1
    )
    add_swept_tube(
        bm_toxic,
        [(0.0, 0.0, 2.55), (0.08, -0.05, 2.86), (0.0, 0.0, 3.12)],
        [0.24, 0.16, 0.22],
        segments=8,
    )
    for i in range(6):
        ang = (2.0 * math.pi * i) / 6.0 + 0.55
        ca, sa = math.cos(ang), math.sin(ang)
        ooze_pts = [
            (ca * 0.88, sa * 0.88, 1.04),
            (ca * 1.48, sa * 1.48, 0.58),
            (ca * 2.15, sa * 2.15, 0.18),
            (ca * 2.50, sa * 2.50, 0.06),
        ]
        add_swept_tube(bm_toxic, ooze_pts, [0.16, 0.14, 0.11, 0.05], segments=6)
    new_mesh_object(
        bpy, "SludgeToxicCore", bm_toxic, mat_toxic, smooth_angle_deg=70.0, uv_mode="box", uv_scale=0.75
    )

    # --- 6. Glowing Crimson Corruption Pustule Clusters Anchored Tightly on Core & Tendrils ---
    bm_crimson = bmesh.new()
    for i in range(9):
        ang = (2.0 * math.pi * i) / 9.0
        cz = 1.48 + (i % 3) * 0.36
        rad_out = 0.80 if (i % 3) != 2 else 0.70
        add_icosphere(
            bm_crimson,
            0.22 + (i % 2) * 0.05,
            (math.cos(ang) * rad_out, math.sin(ang) * rad_out, cz),
            subdivisions=2,
            wobble_amp=0.08,
            wobble_seed=float(i) * 1.3,
        )
    # Anchor upper crimson pustules DIRECTLY onto the exact tendril spine coordinates (zero floating!)
    for idx, (ax, ay, az) in enumerate(tendril_anchor_pts):
        inward = Vector((-ax, -ay, 0.0)).normalized() * 0.14
        add_icosphere(
            bm_crimson,
            0.22,
            (ax + inward.x, ay + inward.y, az),
            scale=(1.05, 0.90, 1.15),
            subdivisions=2,
            wobble_amp=0.07,
            wobble_seed=float(idx) * 2.1,
        )
    new_mesh_object(
        bpy, "SludgeCrimsonPustules", bm_crimson, mat_crimson, smooth_angle_deg=70.0, uv_mode="box", uv_scale=1.2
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
) -> None:
    """Sculpts a lush multi-sub-frond drooping Pacific Northwest conifer bough cluster."""
    fwd = Vector((math.cos(angle_z), math.sin(angle_z), 0.0))
    right = Vector((-math.sin(angle_z), math.cos(angle_z), 0.0))
    up = Vector((0.0, 0.0, 1.0))

    # 3 main spine lobes + 2 fanned lateral side sub-fronds for rich layered silhouette!
    sub_pads = [
        # (f0, f1, side_off, yaw_bias, dz0, dz1, lw, lt)
        (0.05, 0.46, 0.0, 0.0, 0.04, -droop * 0.24, width * 0.85, thickness * 1.05),
        (0.30, 0.72, -width * 0.42, -0.35, -droop * 0.14, -droop * 0.56, width * 0.58, thickness * 0.82),
        (0.30, 0.72, width * 0.42, 0.35, -droop * 0.14, -droop * 0.56, width * 0.58, thickness * 0.82),
        (0.36, 0.80, 0.0, 0.0, -droop * 0.16, -droop * 0.54, width * 0.82, thickness * 0.90),
        (0.64, 1.05, 0.0, 0.0, -droop * 0.46, -droop * 0.36, width * 0.52, thickness * 0.70),
    ]
    for f0, f1, side_off, yaw_bias, dz0, dz1, lw, lt in sub_pads:
        sub_fwd = (fwd * math.cos(yaw_bias) + right * math.sin(yaw_bias)).normalized()
        sub_right = Vector((-sub_fwd.y, sub_fwd.x, 0.0))
        p0 = root_pt + fwd * (length * f0) + right * (side_off * 0.35) + up * dz0
        p_tip = root_pt + fwd * (length * f1) + right * side_off + up * dz1
        p_mid = (p0 + p_tip) * 0.52 + up * (lt * 0.32)

        tmp = bmesh.new()
        v_base = tmp.verts.new(p0)
        v_top = tmp.verts.new(p_mid + up * (lt * 0.82))
        v_bot = tmp.verts.new(p_mid - up * (lt * 0.50))
        v_l = tmp.verts.new(p_mid - sub_right * lw - up * (lt * 0.44))
        v_r = tmp.verts.new(p_mid + sub_right * lw - up * (lt * 0.44))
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
    deep: tuple[float, float, float] = (0.07, 0.14, 0.11),
    tip: tuple[float, float, float] = (0.16, 0.26, 0.20),
) -> tuple[Any, Any]:
    """Deterministic mottled Pacific Northwest conifer needle albedo + bump via pbr.gen_fbm."""
    coarse = pbr.gen_fbm(size, seed, octaves=4, base_freq=6)
    fine = pbr.gen_fbm(size, seed + 17, octaves=4, base_freq=22)
    yy = np.linspace(0.0, 24.0 * math.pi, size, dtype=np.float32)[:, None]
    xx = np.linspace(0.0, 10.0 * math.pi, size, dtype=np.float32)[None, :]
    streaks = 0.5 + 0.5 * np.sin(yy + xx * 0.6 + fine * 5.0)
    mix = np.clip(0.55 * coarse + 0.30 * fine + 0.15 * streaks, 0.0, 1.0)
    albedo = np.empty((size, size, 3), dtype=np.float32)
    for c in range(3):
        albedo[:, :, c] = np.clip(deep[c] + (tip[c] - deep[c]) * mix, 0.0, 1.0)
    bump = np.clip(0.50 * fine + 0.35 * streaks + 0.15 * coarse, 0.0, 1.0).astype(np.float32)
    return albedo, bump


def build_dead_pine(bpy: Any) -> None:
    """Realistic Pacific Northwest weathered forest conifer: tapered ridged/gnarled bark trunk
    with root flare, crooked bare lower dead snag limbs, and multi-layered organic drooping
    dark-evergreen bough clusters (7.2m)."""
    # 4 materials (<= 5 budget) with mossy bark & Pacific Northwest conifer needle UV-PBR textures
    bark_alb, _, bark_bump = pbr.gen_bark_maps(size=256, seed=101, moss=0.38)
    mat_bark = pbr.make_pbr_textured_material(
        "DeadPineBarkDark",
        bark_alb,
        bump_map=bark_bump,
        bump_strength=0.45,
        metallic=0.02,
        roughness=0.90,
        jpeg_quality=80,
    )
    snag_alb, _, _ = pbr.gen_bark_maps(size=256, seed=102, moss=0.14)
    mat_snag = pbr.make_pbr_textured_material(
        "DeadPineDeadwood",
        snag_alb,
        metallic=0.02,
        roughness=0.86,
        jpeg_quality=78,
    )
    deep_alb, deep_bump = gen_conifer_needle_maps(
        size=256, seed=103, deep=(0.06, 0.13, 0.10), tip=(0.15, 0.25, 0.19)
    )
    mat_deep = pbr.make_pbr_textured_material(
        "DeadPineNeedleDeep",
        deep_alb,
        bump_map=deep_bump,
        bump_strength=0.36,
        metallic=0.02,
        roughness=0.78,
        jpeg_quality=78,
    )
    frost_alb, _ = gen_conifer_needle_maps(
        size=256, seed=104, deep=(0.11, 0.20, 0.16), tip=(0.24, 0.35, 0.28)
    )
    mat_frost = pbr.make_pbr_textured_material(
        "DeadPineNeedleFrost",
        frost_alb,
        metallic=0.02,
        roughness=0.74,
        jpeg_quality=78,
    )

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
        ridge_amp=0.15,
        ridge_freq=5,
        twist_rate=1.6,
    )
    for i in range(5):
        ang = (2.0 * math.pi * i) / 5.0 + 0.35
        ca, sa = math.cos(ang), math.sin(ang)
        root_pts = [
            (ca * 0.18, sa * 0.18, 0.72),
            (ca * 0.42, sa * 0.42, 0.28),
            (ca * 0.76, sa * 0.76, 0.04),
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

    # --- 2. Crooked Bare Lower Dead Snag Limbs & Exposed Bough Skeleton ---
    bm_snag = bmesh.new()
    snag_chains = [
        ([(0.06, -0.04, 1.25), (0.68, -0.26, 1.44), (1.32, -0.44, 1.32), (1.58, -0.58, 1.50)], [0.085, 0.058, 0.036, 0.014]),
        ([(0.68, -0.26, 1.44), (1.04, -0.80, 1.68), (1.26, -1.06, 1.88)], [0.044, 0.026, 0.012]),
        ([(0.03, 0.01, 1.66), (-0.66, 0.28, 1.82), (-1.32, 0.42, 1.68), (-1.52, 0.56, 1.92)], [0.082, 0.055, 0.034, 0.014]),
        ([(-0.66, 0.28, 1.82), (-1.06, -0.14, 2.04), (-1.28, -0.32, 2.24)], [0.042, 0.024, 0.012]),
        ([(0.01, 0.03, 2.06), (0.28, 0.76, 2.22), (0.50, 1.28, 2.10), (0.62, 1.48, 2.26)], [0.072, 0.044, 0.024, 0.012]),
        ([(0.02, -0.02, 2.38), (-0.42, -0.80, 2.52), (-0.72, -1.28, 2.38)], [0.068, 0.040, 0.014]),
        ([(0.04, -0.03, 2.66), (0.72, 0.48, 2.54), (1.24, 0.84, 2.32)], [0.058, 0.036, 0.014]),
        ([(-0.04, 0.05, 3.25), (-0.82, -0.45, 3.10), (-1.28, -0.76, 2.86)], [0.052, 0.032, 0.014]),
    ]
    for pts, rads in snag_chains:
        add_swept_tube(bm_snag, pts, rads, segments=6)
    new_mesh_object(
        bpy, "DeadPineSnagLimbs", bm_snag, mat_snag, smooth_angle_deg=50.0, uv_mode="box", uv_scale=1.1
    )

    # --- 3. Multi-Layered Organic Drooping Lower & Mid Evergreen Bough Clusters ---
    bm_deep = bmesh.new()
    deep_whorls = [
        (2.85, (0.01, 0.03), 7, 1.88, 0.56, 0.68, 0.24, 0.15),
        (3.55, (-0.04, 0.06), 7, 1.66, 0.52, 0.60, 0.22, 0.62),
        (4.25, (-0.06, 0.06), 6, 1.44, 0.46, 0.52, 0.20, 1.08),
    ]
    for zc, (tx, ty), count, blen, bwid, droop, thick, rot_off in deep_whorls:
        for k in range(count):
            ang = rot_off + (2.0 * math.pi * k) / count + 0.14 * math.sin(k * 2.3)
            var = 0.86 + 0.24 * ((k * 3) % 4) / 3.0
            root = Vector((tx + math.cos(ang) * 0.12, ty + math.sin(ang) * 0.12, zc + 0.12 * math.cos(k * 1.9)))
            add_pine_bough_frond(bm_deep, root, ang, blen * var, bwid * var, droop * var, thick)
    new_mesh_object(
        bpy, "DeadPineDeepBoughs", bm_deep, mat_deep, smooth_angle_deg=52.0, uv_mode="box", uv_scale=0.85
    )

    # --- 4. Upper Frosted Twilight-Pine Bough Clusters & Ragged Spire Crown ---
    bm_frost = bmesh.new()
    upper_whorls = [
        (4.88, (0.00, 0.02), 6, 1.22, 0.40, 0.44, 0.18, 0.35),
        (5.48, (0.04, -0.02), 6, 0.96, 0.34, 0.34, 0.16, 0.88),
        (6.05, (0.03, 0.00), 5, 0.70, 0.27, 0.24, 0.14, 1.35),
        (6.55, (0.01, 0.00), 5, 0.44, 0.19, 0.15, 0.12, 0.22),
    ]
    for zc, (tx, ty), count, blen, bwid, droop, thick, rot_off in upper_whorls:
        for k in range(count):
            ang = rot_off + (2.0 * math.pi * k) / count + 0.12 * math.cos(k * 2.1)
            var = 0.88 + 0.20 * ((k * 5) % 3) / 2.0
            root = Vector((tx + math.cos(ang) * 0.06, ty + math.sin(ang) * 0.06, zc + 0.08 * math.sin(k * 1.7)))
            add_pine_bough_frond(bm_frost, root, ang, blen * var, bwid * var, droop * var, thick)
    add_swept_tube(
        bm_frost,
        [(0.0, 0.0, 6.72), (0.02, -0.01, 6.98), (0.0, 0.0, 7.20)],
        [0.18, 0.10, 0.02],
        segments=7,
        ridge_amp=0.20,
        ridge_freq=3,
    )
    new_mesh_object(
        bpy, "DeadPineUpperBoughs", bm_frost, mat_frost, smooth_angle_deg=52.0, uv_mode="box", uv_scale=0.95
    )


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
        # Top rolled chime rim & recessed deck
        (1.154, 0.372),
        (1.176, 0.372),
        (1.180, 0.356),
        (1.144, 0.340),
        (1.144, 0.220),
    ]
    add_lathe_z(bm_red, drum_profile, segments=22, cap_bottom=True, cap_top=True)
    new_mesh_object(
        bpy,
        "ExplosiveBarrelBody",
        bm_red,
        mat_red,
        smooth_angle_deg=44.0,
        uv_mode="cylindrical",
        uv_axis="Z",
        uv_scale_u=2.0,
        uv_scale_v=1.0,
        uv_z_min=0.0,
        uv_z_max=1.18,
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
    """Colossal ~12m wide organic arch directly inspired by Ref 04: wide sweeping intertwined
    gnarled obsidian-root cables & curved dead-wood branches arching high over the valley road,
    with jagged fungal ridges and subtle glowing crimson & toxic-green fissure veins (9.5m tall)."""
    # 5 materials (<= 6 budget) with striated obsidian-vein & organic glowing fissure UV-PBR
    bark_alb, _, bark_bump = pbr.gen_obsidian_vein_maps(
        size=256, seed=63, vein_color=(0.74, 0.09, 0.10)
    )
    mat_bark = pbr.make_pbr_textured_material(
        "ArchObsidianBark",
        bark_alb,
        bump_map=bark_bump,
        bump_strength=0.42,
        metallic=0.22,
        roughness=0.46,
        jpeg_quality=80,
    )
    root_alb, _, root_bump = pbr.gen_obsidian_vein_maps(
        size=256, seed=64, vein_color=(0.18, 0.72, 0.14)
    )
    mat_root = pbr.make_pbr_textured_material(
        "ArchCharcoalRoot",
        root_alb,
        bump_map=root_bump,
        bump_strength=0.38,
        metallic=0.26,
        roughness=0.38,
        jpeg_quality=80,
    )
    mat_ridge = make_material(bpy, "ArchFungalRidge", "#3B464F", roughness=0.58, metallic=0.14)
    crimson_alb, _, _ = pbr.gen_organic_pustule_maps(
        size=256, seed=83, core=(0.90, 0.12, 0.18), dark=(0.24, 0.02, 0.04)
    )
    mat_crimson = pbr.make_pbr_textured_material(
        "ArchCrimsonFissure",
        crimson_alb,
        metallic=0.0,
        roughness=0.22,
        emission_color=(0.95, 0.12, 0.22),
        emission_strength=1.85,
        jpeg_quality=78,
    )
    toxic_alb, _, _ = pbr.gen_organic_pustule_maps(
        size=256, seed=84, core=(0.20, 0.90, 0.14), dark=(0.05, 0.22, 0.04)
    )
    mat_toxic = pbr.make_pbr_textured_material(
        "ArchToxicFissure",
        toxic_alb,
        metallic=0.0,
        roughness=0.24,
        emission_color=(0.24, 0.96, 0.16),
        emission_strength=1.55,
        jpeg_quality=78,
    )

    def arch_centerline(u: float) -> Vector:
        """Broad sweeping natural overpass arch inspired by Ref 04: ~12.4m wide, broad rounded
        shoulders with >6.8m road clearance underneath and organic S-curve depth."""
        # Wide rounded arch curve using smooth bowed profile
        theta = math.pi * (1.0 - u)
        x = 6.2 * math.cos(theta) + 0.55 * math.sin(2.0 * theta)
        sin_t = max(0.0, math.sin(theta))
        z = (sin_t**0.68) * 8.45 + 0.52 * math.sin(math.pi * u * 2.0) * (sin_t**0.7)
        y = 1.05 * math.sin(math.pi * u * 2.0) + 0.50 * sin_t
        return Vector((x, y, max(0.0, z)))

    # --- 1. Three Colossal Intertwined Braided Main Obsidian Arch Trunks + Secondary Arch Loop ---
    bm_bark = bmesh.new()
    n_steps = 26
    strand_configs = [
        (0.0, 2.5, 0.56, 0.72, 0.44),
        (2.094, 2.5, 0.52, 0.62, 0.36),
        (4.188, 2.2, 0.48, 0.54, 0.30),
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
            bm_bark,
            pts,
            rads,
            segments=9,
            ridge_amp=0.16,
            ridge_freq=4,
            twist_rate=4.2,
            phase=phase,
        )

    # Dramatic Ref 04 secondary sweeping side-loop arch branching high over the main crown!
    sub_arch_pts: list[tuple[float, float, float]] = []
    sub_arch_rads: list[float] = []
    for s in range(18):
        u = 0.06 + 0.84 * (s / 17.0)
        c = arch_centerline(u)
        arc_lift = math.sin(math.pi * (s / 17.0))
        p = Vector((c.x + 0.55 * arc_lift, c.y - 1.55 * arc_lift, c.z + 1.18 * arc_lift))
        sub_arch_pts.append((p.x, p.y, p.z))
        sub_arch_rads.append(0.36 * (1.0 - 0.52 * arc_lift) + 0.16)
    add_swept_tube(bm_bark, sub_arch_pts, sub_arch_rads, segments=8, ridge_amp=0.15, ridge_freq=3)

    # Third lower sweeping flank buttress arc bridging left shoulder like Ref 04's layered vines!
    flank_pts: list[tuple[float, float, float]] = []
    flank_rads: list[float] = []
    for s in range(12):
        frac = s / 11.0
        u = 0.04 + 0.42 * frac
        c = arch_centerline(u)
        bow = math.sin(math.pi * frac)
        p = Vector((c.x - 0.65 * bow, c.y + 1.45 * bow, c.z + 0.45 * bow))
        if s == 0:
            p.z = 0.0
        flank_pts.append((p.x, p.y, p.z))
        flank_rads.append(0.38 * (1.0 - 0.55 * frac) + 0.12)
    add_swept_tube(bm_bark, flank_pts, flank_rads, segments=7, ridge_amp=0.14, ridge_freq=3)

    new_mesh_object(
        bpy, "TendrilArchMainBraids", bm_bark, mat_bark, smooth_angle_deg=62.0, uv_mode="box", uv_scale=0.22
    )

    # --- 2. Ground Anchor Root Buttresses, Curved Sweeping Gnarled Branches & Hanging Vines ---
    bm_root = bmesh.new()
    for side_x in (-6.2, 6.2):
        for k in range(6):
            ang = (2.0 * math.pi * k) / 6.0 + (0.25 if side_x < 0 else -0.35)
            ca, sa = math.cos(ang), math.sin(ang)
            r_pts = [
                (side_x + ca * 0.45, sa * 0.45, 2.35),
                (side_x + ca * 1.15, sa * 1.15, 1.18),
                (side_x + ca * 1.90, sa * 1.90, 0.36),
                (side_x + ca * 2.45, sa * 2.45, 0.02),
            ]
            add_swept_tube(bm_root, r_pts, [0.40, 0.30, 0.20, 0.07], segments=7, ridge_amp=0.14, ridge_freq=3)

    # Curved sweeping Ref 04 organic gnarled crown branches (curved arcs, NOT rigid spikes!)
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
        add_swept_tube(bm_root, b_pts, b_rads, segments=6)

    # Graceful drooping vine filaments hanging under upper span (well above z=5.5m road clearance!)
    for idx, u_val in enumerate((0.24, 0.35, 0.46, 0.56, 0.67, 0.76)):
        c = arch_centerline(u_val)
        drop = 1.20 + (idx % 3) * 0.38
        sway = 0.32 if idx % 2 == 0 else -0.28
        h_pts = [
            (c.x, c.y, c.z - 0.25),
            (c.x + sway * 0.5, c.y + 0.22, c.z - drop * 0.55),
            (c.x + sway, c.y - 0.14, max(5.5, c.z - drop)),
        ]
        add_swept_tube(bm_root, h_pts, [0.11, 0.055, 0.016], segments=5)

    new_mesh_object(
        bpy, "TendrilArchRootsAndBranches", bm_root, mat_root, smooth_angle_deg=58.0, uv_mode="box", uv_scale=0.25
    )

    # --- 3. Jagged Fungal Ridges & Organic Bark Plates Hugging Arch Shoulders ---
    bm_ridge = bmesh.new()
    for i in range(14):
        u = 0.12 + 0.76 * (i / 13.0)
        c = arch_centerline(u)
        side_y = 0.42 if i % 2 == 0 else -0.42
        h_ridge = 0.52 + (i % 3) * 0.20
        add_crystal_shard(
            bm_ridge,
            (c.x, c.y + side_y * 0.65, c.z + 0.12),
            (c.x + (0.35 if u < 0.5 else -0.35), c.y + side_y * 1.15, c.z + h_ridge),
            radius=0.19 + (i % 2) * 0.05,
            sides=5,
        )
    new_mesh_object(bpy, "TendrilArchFungalRidges", bm_ridge, mat_ridge, smooth_angle_deg=34.0)

    # --- 4. Subtle Glowing Crimson Fissure Veins Winding Along Arch ---
    bm_crimson = bmesh.new()
    for strand_idx, phase in enumerate((0.8, 3.9)):
        v_pts: list[tuple[float, float, float]] = []
        v_rads: list[float] = []
        for s in range(18):
            u = 0.08 + 0.84 * (s / 17.0)
            c = arch_centerline(u)
            ang = phase + u * 2.5 * 2.0 * math.pi
            r_off = 0.62 if strand_idx == 0 else 0.56
            v_pts.append((c.x, c.y + math.cos(ang) * r_off, c.z + math.sin(ang) * r_off))
            v_rads.append(0.085 + 0.03 * math.sin(u * math.pi * 4.0))
        add_swept_tube(bm_crimson, v_pts, v_rads, segments=5)
    for side_x in (-5.8, 5.8):
        add_icosphere(bm_crimson, 0.28, (side_x, 0.55, 1.45), subdivisions=1)
        add_icosphere(bm_crimson, 0.24, (side_x * 0.90, -0.48, 2.55), subdivisions=1)
    new_mesh_object(
        bpy, "TendrilArchCrimsonVeins", bm_crimson, mat_crimson, smooth_angle_deg=65.0, uv_mode="box", uv_scale=0.45
    )

    # --- 5. Subtle Glowing Toxic-Green Fissure Veins ---
    bm_toxic = bmesh.new()
    t_pts: list[tuple[float, float, float]] = []
    t_rads: list[float] = []
    for s in range(16):
        u = 0.14 + 0.72 * (s / 15.0)
        c = arch_centerline(u)
        ang = 2.3 + u * 2.4 * 2.0 * math.pi
        t_pts.append((c.x, c.y + math.cos(ang) * 0.58, c.z + math.sin(ang) * 0.58))
        t_rads.append(0.075 + 0.025 * math.cos(u * math.pi * 3.0))
    add_swept_tube(bm_toxic, t_pts, t_rads, segments=5)
    new_mesh_object(
        bpy, "TendrilArchToxicVeins", bm_toxic, mat_toxic, smooth_angle_deg=65.0, uv_mode="box", uv_scale=0.45
    )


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
    else:
        raise ValueError(f"Unknown world_props variant: {variant!r}")
