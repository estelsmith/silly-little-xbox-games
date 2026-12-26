"""Procedural Blender generator for Toxic Commando's Operator Drone and Slob Abomination Boss.

Variants (via params["variant"]):
  - "operator-drone": Refs 01, 03, 07 sleek chamfered carbon-fiber stealth drone with ventral
                      tail keel, gimbal camera with glowing amber optic eye, twin articulated
                      rotor booms with motor bells & pitched tri-blade propellers, and 4 dramatic
                      swept hazard-amber dorsal tail fins with dark trim cutouts (pivot: center).
  - "slob-boss":      Ref 05 towering 4.1m hunched asymmetrical gorilla-like abomination titan
                      with sculpted muscular legs/arms/claws, soaring jagged black obsidian
                      crystalline spires erupting off the +X shoulder/arm/spine, recessed pale
                      mottled skull with glowing red-orange eyes & jagged fangs, wide V-splayed
                      anatomically curved pale ivory ribcage over a glistening wet dark-crimson
                      visceral chest cavity, and lush multi-berry glowing crimson pustule clusters
                      aligned to the runtime crit zones (pivot: bottom-center).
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
# MODEL 1: OPERATOR COMBAT / REPAIR DRONE (Refs 01, 03, 06, 07)
# =============================================================================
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
    alb_out = np.clip(albedo * (0.76 + 0.42 * weave)[..., None], 0.0, 1.0).astype(np.float32)
    bmp_out = np.clip(bump * 0.55 + weave * 0.45, 0.0, 1.0).astype(np.float32)
    return alb_out, bmp_out


def build_operator_drone(bpy: Any) -> None:
    """High-fidelity stealth carbon-fiber Operator Drone facing -Y, pivot: center."""
    # 6 PBR materials (<= 8 budget), UV-textured with brushed carbon-weave & weathered amber fins
    carb_a, _carb_r, carb_b = pbr.gen_brushed_metal_maps(
        size=256, seed=41, base=(0.13, 0.15, 0.19), wear=0.34, rust=0.0
    )
    carb_a, carb_b = _add_carbon_weave(carb_a, carb_b)
    mat_carbon = pbr.make_pbr_textured_material(
        "DroneCarbonFiber",
        carb_a,
        bump_map=carb_b,
        bump_strength=0.32,
        metallic=0.56,
        roughness=0.30,
        jpeg_quality=80,
    )

    slate_a, _slate_r, _slate_b = pbr.gen_brushed_metal_maps(
        size=256, seed=43, base=(0.24, 0.28, 0.34), wear=0.44, rust=0.0
    )
    mat_slate = pbr.make_pbr_textured_material(
        "DroneArmorSlate",
        slate_a,
        metallic=0.66,
        roughness=0.34,
        jpeg_quality=80,
    )

    amber_a, _amber_r, amber_b = pbr.gen_painted_armor_maps(
        size=256, seed=55, base=(0.88, 0.48, 0.07), mud_bottom=0.16, scratches=0.44
    )
    mat_amber = pbr.make_pbr_textured_material(
        "DroneHazardAmber",
        amber_a,
        bump_map=amber_b,
        bump_strength=0.28,
        metallic=0.16,
        roughness=0.28,
        jpeg_quality=80,
    )

    ti_a, _ti_r, _ti_b = pbr.gen_brushed_metal_maps(
        size=128, seed=47, base=(0.56, 0.62, 0.68), wear=0.36, rust=0.0
    )
    mat_ti = pbr.make_pbr_textured_material(
        "DroneBrushedTitanium",
        ti_a,
        metallic=0.88,
        roughness=0.22,
        jpeg_quality=80,
    )
    mat_optic = make_material(bpy, "DroneOpticLens", "#0A1118", roughness=0.06, metallic=0.25)
    mat_glow = make_material(
        bpy,
        "DroneAmberGlow",
        "#FFDA66",
        roughness=0.10,
        metallic=0.0,
        emission_hex="#FFB420",
        emission_strength=3.8,
    )

    # 1. SLEEK CHAMFERED STEALTH CARBON FUSELAGE & SWEPT VENTRAL KEEL (Refs 03 & 07!)
    bm_carbon = bmesh.new()
    add_organic_tube(
        bm_carbon,
        [
            (0.0, -0.35, 0.00, 0.042, 0.038),
            (0.0, -0.25, 0.03, 0.112, 0.090),
            (0.0, -0.06, 0.045, 0.155, 0.120),
            (0.0, 0.14, 0.03, 0.138, 0.108),
            (0.0, 0.28, 0.01, 0.086, 0.070),
            (0.0, 0.34, 0.00, 0.044, 0.038),
        ],
        segments=10,
        cap_start=True,
        cap_end=True,
    )
    # Swept stealth dagger ventral chin keel (Ref 01/03/07 signature!)
    add_prism_yz(
        bm_carbon,
        [
            (-0.22, -0.04),
            (0.14, -0.04),
            (0.08, -0.18),
            (-0.08, -0.35),
            (-0.18, -0.18),
        ],
        -0.034,
        0.034,
        bevel=0.012,
    )
    # Beveled upper stealth dorsal canopy cowl
    add_prism_yz(
        bm_carbon,
        [
            (-0.29, 0.05),
            (-0.12, 0.152),
            (0.18, 0.142),
            (0.30, 0.05),
            (0.16, 0.02),
            (-0.16, 0.02),
        ],
        -0.112,
        0.112,
        bevel=0.016,
    )
    # Sculpted twin articulated rotor booms & motor lower housings
    for sx in (-1.0, 1.0):
        add_box(
            bm_carbon,
            (0.064, 0.34, 0.108),
            (sx * 0.135, 0.02, 0.03),
            (0.04, sx * 0.24, sx * -0.06),
            bevel=0.015,
        )
        add_organic_tube(
            bm_carbon,
            [
                (sx * 0.14, 0.01, 0.05, 0.035, 0.027),
                (sx * 0.28, -0.01, 0.065, 0.029, 0.023),
                (sx * 0.44, -0.05, 0.105, 0.025, 0.021),
            ],
            segments=10,
        )
        add_cylinder_between(
            bm_carbon,
            (sx * 0.12, 0.01, -0.04),
            (sx * 0.34, -0.03, 0.075),
            0.014,
            0.012,
            segments=8,
        )
        add_cylinder_between(
            bm_carbon,
            (sx * 0.44, -0.05, 0.045),
            (sx * 0.44, -0.05, 0.125),
            0.052,
            0.056,
            segments=16,
        )
        # Pitched tri-blade carbon propellers
        rx, ry, rz = sx * 0.44, -0.05, 0.168
        for b_idx in range(3):
            ang = math.radians(b_idx * 120.0 + (22.0 if sx > 0 else -22.0))
            ca, sa = math.cos(ang), math.sin(ang)
            bx = rx + ca * 0.115
            by = ry + sa * 0.115
            add_box(
                bm_carbon,
                (0.20, 0.036, 0.007),
                (bx, by, rz),
                (0.16 * sx, 0.0, ang),
                bevel=0.003,
            )
    # Gimbal camera shroud & underside twin repair-beam emitters
    add_cylinder_between(bm_carbon, (0.0, -0.18, -0.07), (0.0, -0.32, -0.05), 0.064, 0.056, segments=14)
    for sx in (-0.075, 0.075):
        add_cylinder_between(
            bm_carbon, (sx, -0.06, -0.12), (sx, -0.27, -0.13), 0.022, 0.016, segments=10
        )
    new_mesh_object(bpy, "DroneFuselage", bm_carbon, mat_carbon, smooth=True, split_angle_deg=36.0, uv_scale=2.8)

    # 2. SECONDARY SLATE ARMOR PLATES & DARK TRIM FRAMES ON SWEPT FINS
    bm_slate = bmesh.new()
    add_box(bm_slate, (0.14, 0.24, 0.034), (0.0, -0.02, 0.140), (0.08, 0.0, 0.0), bevel=0.008)
    for sx in (-1.0, 1.0):
        add_uv_sphere(bm_slate, 0.036, (sx * 0.28, -0.01, 0.065), segments=10, ring_count=6)
        add_cylinder_between(
            bm_slate, (sx * 0.13, 0.01, 0.05), (sx * 0.18, 0.00, 0.055), 0.044, 0.040, segments=12
        )
        # Swept-back dark structural leading-edge frames + recessed cutout ribs for each dorsal fin!
        for fx_abs, fy, fz, roll, pitch, hs in [
            (0.118, -0.02, 0.11, sx * 0.42, 0.36, 0.86),
            (0.052, 0.07, 0.12, sx * 0.18, 0.30, 1.04),
        ]:
            add_prism_yz(
                bm_slate,
                [
                    (-0.085, 0.0),
                    (-0.048, 0.0),
                    (0.058 * hs, 0.265 * hs),
                    (0.020 * hs, 0.285 * hs),
                ],
                -0.013,
                0.013,
                rot=(pitch, roll, 0.0),
                offset=(sx * fx_abs, fy, fz),
                bevel=0.003,
            )
            # Flush dark structural trim inlay embedded inside mid-fin body
            add_prism_yz(
                bm_slate,
                [
                    (-0.020 * hs, 0.095 * hs),
                    (0.068 * hs, 0.095 * hs),
                    (0.080 * hs, 0.145 * hs),
                    (-0.005 * hs, 0.145 * hs),
                ],
                -0.0125,
                0.0125,
                rot=(pitch, roll, 0.0),
                offset=(sx * fx_abs, fy, fz),
            )
    add_cylinder_between(bm_slate, (0.0, 0.27, 0.01), (0.0, 0.35, 0.01), 0.062, 0.052, segments=14)
    new_mesh_object(bpy, "DroneArmorSlate", bm_slate, mat_slate, smooth=True, split_angle_deg=38.0, uv_scale=2.6)

    # 3. 4 DRAMATIC SWEPT HAZARD-AMBER PREDATOR TAIL FINS (Refs 03 & 07!)
    bm_amber = bmesh.new()
    fin_specs = [
        (-0.118, -0.02, 0.11, -0.42, 0.36, 0.86),
        (-0.052, 0.07, 0.12, -0.18, 0.30, 1.04),
        (0.052, 0.07, 0.12, 0.18, 0.30, 1.04),
        (0.118, -0.02, 0.11, 0.42, 0.36, 0.86),
    ]
    for fx, fy, fz, roll, pitch, hs in fin_specs:
        # Swept aerodynamic tapered predator fin with notched trailing edge!
        add_prism_yz(
            bm_amber,
            [
                (-0.058, 0.0),
                (0.072, 0.0),
                (0.112 * hs, 0.11 * hs),
                (0.088 * hs, 0.145 * hs),
                (0.130 * hs, 0.245 * hs),
                (0.056 * hs, 0.295 * hs),
            ],
            -0.010,
            0.010,
            rot=(pitch, roll, 0.0),
            offset=(fx, fy, fz),
            bevel=0.004,
        )
    for sx in (-1.0, 1.0):
        add_box(
            bm_amber,
            (0.11, 0.044, 0.024),
            (sx * 0.35, -0.03, 0.095),
            (0.0, sx * -0.22, 0.0),
            bevel=0.005,
        )
        # Angled nose-chevron hazard stripes flush on upper stealth canopy
        add_box(
            bm_amber,
            (0.056, 0.026, 0.012),
            (sx * 0.042, -0.17, 0.144),
            (0.46, 0.0, sx * -0.42),
            bevel=0.002,
        )
    new_mesh_object(bpy, "DroneAmberFins", bm_amber, mat_amber, smooth=True, split_angle_deg=35.0, uv_scale=2.4)

    # 4. BRUSHED TITANIUM MOTOR BELLS, PROPELLER TIPS & GIMBAL RING
    bm_ti = bmesh.new()
    for sx in (-1.0, 1.0):
        rx, ry = sx * 0.44, -0.05
        add_cylinder_between(bm_ti, (rx, ry, 0.120), (rx, ry, 0.162), 0.054, 0.046, segments=16)
        add_cylinder_between(bm_ti, (rx, ry, 0.162), (rx, ry, 0.188), 0.022, 0.008, segments=12)
        for b_idx in range(3):
            ang = math.radians(b_idx * 120.0 + (22.0 if sx > 0 else -22.0))
            ca, sa = math.cos(ang), math.sin(ang)
            tx = rx + ca * 0.215
            ty = ry + sa * 0.215
            add_box(
                bm_ti,
                (0.042, 0.032, 0.008),
                (tx, ty, 0.168),
                (0.16 * sx, 0.0, ang),
                bevel=0.002,
            )
    add_cylinder_between(bm_ti, (0.0, -0.31, -0.05), (0.0, -0.335, -0.05), 0.054, 0.048, segments=16)
    add_cylinder_between(bm_ti, (0.0, 0.34, 0.01), (0.0, 0.365, 0.01), 0.048, 0.042, segments=14)
    new_mesh_object(bpy, "DroneTitaniumHardware", bm_ti, mat_ti, smooth=True, split_angle_deg=38.0, uv_scale=3.2)

    # 5. DARK GLOSSY OPTIC CAMERA HOUSING
    bm_optic = bmesh.new()
    add_uv_sphere(
        bm_optic, 0.048, (0.0, -0.325, -0.05), scale=(1.0, 0.72, 0.95), segments=14, ring_count=10
    )
    new_mesh_object(bpy, "DroneOpticLens", bm_optic, mat_optic, smooth=True, split_angle_deg=None, uv_scale=None)

    # 6. GLOWING AMBER SENSOR EYE, UNDERBELLY EMITTERS & THRUSTER CORE
    bm_glow = bmesh.new()
    add_uv_sphere(
        bm_glow, 0.028, (0.0, -0.352, -0.05), scale=(1.05, 0.65, 0.95), segments=12, ring_count=8
    )
    for sx in (-1.0, 1.0):
        add_box(bm_glow, (0.014, 0.055, 0.014), (sx * 0.165, -0.08, 0.035), bevel=0.003)
        add_cylinder_between(
            bm_glow, (sx * 0.075, -0.265, -0.13), (sx * 0.075, -0.282, -0.13), 0.013, 0.010, segments=10
        )
    add_cylinder_between(bm_glow, (0.0, 0.348, 0.01), (0.0, 0.368, 0.01), 0.032, 0.028, segments=12)
    new_mesh_object(bpy, "DroneSensorGlow", bm_glow, mat_glow, smooth=True, split_angle_deg=None, uv_scale=None)


# =============================================================================
# MODEL 2: SLOB ABOMINATION BOSS (Ref 05 — 4.1m Towering Bio-Horror Titan)
# =============================================================================
def build_slob_boss(bpy: Any) -> None:
    """Ref 05 Towering 4.1m hunched obsidian-bone abomination facing -Y, seated flush at z=0.

    Runtime crit-aura offsets in entities3d.ts (Babylon Y-up +Z forward):
      - Left shoulder aura: (-0.78, 3.45, 0.15)  -> Blender (-0.78, -0.15, 3.45)
      - Upper center aura:  ( 0.08, 3.62, 0.28)  -> Blender ( 0.08, -0.28, 3.62)
    """
    # 8 PBR materials (strictly <= 10 budget), UV-textured with obsidian veins, stained bone & berry pustules
    hide_a, _hide_r, hide_b = pbr.gen_obsidian_vein_maps(
        size=256, seed=62, vein_color=(0.36, 0.04, 0.05)
    )
    hide_a = np.clip(hide_a * 1.12 + 0.02, 0.0, 1.0).astype(np.float32)
    mat_hide = pbr.make_pbr_textured_material(
        "SlobObsidianHide",
        hide_a,
        bump_map=hide_b,
        bump_strength=0.42,
        roughness=0.42,
        metallic=0.18,
        jpeg_quality=78,
    )

    crys_a, _crys_r, _crys_b = pbr.gen_obsidian_vein_maps(
        size=256, seed=61, vein_color=(0.82, 0.10, 0.11)
    )
    mat_crystal = pbr.make_pbr_textured_material(
        "SlobObsidianCrystal",
        crys_a,
        roughness=0.20,
        metallic=0.36,
        jpeg_quality=78,
    )

    cred_a, _cred_r, _cred_b = pbr.gen_obsidian_vein_maps(
        size=128, seed=65, vein_color=(0.94, 0.12, 0.14)
    )
    cred_a = np.clip(cred_a * np.array([1.45, 0.85, 0.88], dtype=np.float32) + np.array([0.14, 0.01, 0.02], dtype=np.float32), 0.0, 1.0).astype(np.float32)
    mat_crystal_red = pbr.make_pbr_textured_material(
        "SlobCrimsonCrystal",
        cred_a,
        roughness=0.22,
        metallic=0.38,
        emission_color=(0.75, 0.06, 0.08),
        emission_strength=0.38,
        jpeg_quality=78,
    )

    flesh_a, _flesh_r, _flesh_b = pbr.gen_organic_pustule_maps(
        size=256, seed=85, core=(0.56, 0.06, 0.08), dark=(0.14, 0.015, 0.02)
    )
    mat_flesh = pbr.make_pbr_textured_material(
        "SlobVisceralFlesh",
        flesh_a,
        roughness=0.14,
        metallic=0.04,
        jpeg_quality=78,
    )

    skin_a, _skin_r, _skin_b = pbr.gen_zombie_skin_maps(size=256, seed=17, blood_amount=0.36)
    skin_a = np.clip(skin_a * 1.28 + 0.10, 0.0, 1.0).astype(np.float32)
    mat_skin = pbr.make_pbr_textured_material(
        "SlobPaleSkin",
        skin_a,
        roughness=0.50,
        metallic=0.02,
        jpeg_quality=78,
    )

    bone_a, _bone_r, _bone_b = pbr.gen_stained_bone_maps(size=256, seed=71, blood=0.52)
    mat_bone = pbr.make_pbr_textured_material(
        "SlobIvoryBone",
        bone_a,
        roughness=0.42,
        metallic=0.03,
        jpeg_quality=78,
    )

    pust_a, _pust_r, pust_b = pbr.gen_organic_pustule_maps(
        size=256, seed=81, core=(0.95, 0.12, 0.16), dark=(0.20, 0.015, 0.03)
    )
    mat_pustule = pbr.make_pbr_textured_material(
        "SlobCrimsonPustule",
        pust_a,
        bump_map=pust_b,
        bump_strength=0.45,
        roughness=0.12,
        metallic=0.0,
        emission_color=(0.90, 0.07, 0.09),
        emission_strength=0.78,
        jpeg_quality=78,
    )

    mat_eyes = make_material(
        bpy,
        "SlobEyeGlow",
        "#FF6608",
        roughness=0.10,
        metallic=0.0,
        emission_hex="#FF5A00",
        emission_strength=3.6,
    )

    # =========================================================================
    # 1. SCULPTED ORGANIC MUSCULAR HIDE (Hunched gorilla torso, thighs, calves, arms)
    # =========================================================================
    bm_hide = bmesh.new()

    # Thick muscular organic legs planted solidly at z = 0 (bent ape stance!)
    for sx in (-1.0, 1.0):
        leg_spine = [
            (sx * 0.62, -0.02, 0.14, 0.21, 0.24),
            (sx * 0.66, 0.12, 0.56, 0.28, 0.30),
            (sx * 0.70, 0.04, 0.98, 0.26, 0.27),
            (sx * 0.64, 0.14, 1.40, 0.34, 0.36),
            (sx * 0.48, 0.22, 1.76, 0.36, 0.34),
        ]
        add_organic_tube(bm_hide, leg_spine, segments=10, noise_amp=0.07, seed=sx * 2.1)

        # Grounded broad monstrous foot base seated cleanly at z = 0.0!
        add_organic_tube(
            bm_hide,
            [
                (sx * 0.62, 0.22, 0.11, 0.21, 0.11),
                (sx * 0.62, -0.02, 0.12, 0.27, 0.12),
                (sx * 0.62, -0.24, 0.09, 0.25, 0.09),
            ],
            segments=8,
        )
        for toe_x, toe_len in [(-0.15, 0.22), (0.0, 0.27), (0.15, 0.21)]:
            add_organic_tube(
                bm_hide,
                [
                    (sx * 0.62 + toe_x, -0.22, 0.085, 0.072, 0.072),
                    (sx * 0.62 + toe_x * 1.25, -0.22 - toe_len, 0.052, 0.052, 0.048),
                ],
                segments=6,
            )

    # Massive hunched organic torso spine (tapered waist -> hunched back!)
    torso_spine = [
        (0.0, 0.22, 1.56, 0.66, 0.44),
        (0.0, 0.24, 1.96, 0.78, 0.52),
        (0.02, 0.34, 2.46, 0.96, 0.66),
        (0.04, 0.44, 2.94, 1.04, 0.70),
        (0.04, 0.36, 3.24, 0.80, 0.56),
    ]
    add_organic_tube(bm_hide, torso_spine, segments=12, noise_amp=0.09, seed=4.2)

    # Compact rugged muscular shoulder joints (NOT bowling balls — leaves crystal spires towering free!)
    add_uv_sphere(
        bm_hide, 0.48, (-0.86, 0.10, 3.04), scale=(1.08, 0.90, 0.92), segments=10, ring_count=7, organic_noise=0.14, seed=1.1
    )
    add_uv_sphere(
        bm_hide, 0.54, (0.94, 0.16, 3.08), scale=(1.10, 0.94, 0.96), segments=10, ring_count=7, organic_noise=0.14, seed=2.7
    )
    # Hunched upper back muscular ridge (+Y)
    add_uv_sphere(
        bm_hide, 0.68, (0.0, 0.56, 2.94), scale=(1.12, 0.82, 0.90), segments=10, ring_count=7, organic_noise=0.12, seed=3.5
    )

    # Long sweeping gnarled gorilla-like arms (matching Ref 05!)
    # Right arm (-X in Blender, viewer's left in Ref 05 — leaner gnarled sinewy reach!)
    arm_neg_x = [
        (-0.96, 0.06, 3.02, 0.32, 0.28),
        (-1.46, -0.06, 2.68, 0.24, 0.22),
        (-1.82, -0.22, 2.22, 0.20, 0.19),
        (-2.06, -0.48, 1.62, 0.22, 0.20),
        (-2.14, -0.74, 1.08, 0.16, 0.15),
    ]
    add_organic_tube(bm_hide, arm_neg_x, segments=10, noise_amp=0.10, seed=7.1)

    # Left arm (+X in Blender, viewer's right in Ref 05 — massive heavily armored sweep!)
    arm_pos_x = [
        (1.00, 0.12, 3.06, 0.38, 0.34),
        (1.52, -0.04, 2.68, 0.32, 0.29),
        (1.92, -0.22, 2.18, 0.27, 0.25),
        (2.18, -0.52, 1.56, 0.28, 0.24),
        (2.26, -0.82, 1.02, 0.20, 0.18),
    ]
    add_organic_tube(bm_hide, arm_pos_x, segments=10, noise_amp=0.10, seed=9.4)

    # Monstrous palms & gnarled curled fingers
    for sx, hand_pos in [(-1.0, (-2.16, -0.80, 0.96)), (1.0, (2.28, -0.88, 0.90))]:
        hx, hy, hz = hand_pos
        add_uv_sphere(
            bm_hide, 0.20, (hx, hy, hz), scale=(0.95, 1.15, 0.88), segments=8, ring_count=6, organic_noise=0.08, seed=sx * 5.0
        )
        for f_off in (-0.13, -0.045, 0.045, 0.13):
            f_spine = [
                (hx + f_off, hy - 0.08, hz - 0.04, 0.048, 0.044),
                (hx + f_off * 1.25 + sx * 0.04, hy - 0.22, hz - 0.20, 0.036, 0.032),
                (hx + f_off * 1.15 - sx * 0.06, hy - 0.28, hz - 0.35, 0.022, 0.020),
            ]
            add_organic_tube(bm_hide, f_spine, segments=6)
    new_mesh_object(bpy, "SlobObsidianHide", bm_hide, mat_hide, smooth=True, split_angle_deg=None, uv_scale=0.65, uv_mode="cylindrical", uv_z_range=(0.0, 3.6))

    # =========================================================================
    # 2. TOWERING JAGGED BLACK OBSIDIAN & CRIMSON CRYSTAL ARMOR SPIRES (Ref 05!)
    # Erupting boldly ABOVE the shoulders up to z = 4.10m!
    # =========================================================================
    bm_crystal = bmesh.new()
    obsidian_spires = [
        # COLOSSAL soaring obsidian fin blade erupting off +X shoulder (iconic Ref 05 peak!)
        ((0.60, 0.02, 2.94), (0.44, -0.18, 4.24), 0.26, 0.38, 5, 0.16),
        ((0.84, 0.14, 3.00), (0.94, 0.06, 4.10), 0.24, 0.30, 5, -0.18),
        ((1.08, 0.14, 2.96), (1.46, 0.14, 3.92), 0.21, 0.25, 5, 0.24),
        ((1.34, 0.06, 2.86), (1.92, -0.06, 3.56), 0.18, 0.20, 5, -0.16),
        ((0.72, -0.16, 3.00), (0.64, -0.52, 3.78), 0.17, 0.21, 5, 0.12),
        ((0.96, -0.10, 3.08), (1.24, -0.34, 3.68), 0.16, 0.17, 5, -0.14),
        # Bold jagged obsidian crystal ridge cascading down the entire +X arm!
        ((1.42, 0.02, 2.74), (1.96, -0.02, 3.24), 0.17, 0.15, 5, 0.20),
        ((1.70, -0.10, 2.44), (2.28, -0.18, 2.86), 0.15, 0.14, 5, -0.22),
        ((1.96, -0.26, 2.04), (2.56, -0.28, 2.42), 0.14, 0.12, 5, 0.18),
        ((2.14, -0.48, 1.58), (2.70, -0.46, 1.92), 0.12, 0.10, 5, -0.15),
        ((2.24, -0.66, 1.24), (2.68, -0.62, 1.48), 0.09, 0.08, 5, 0.16),
        # Jagged obsidian collar spikes flanking the -X crimson pustule crater (Ref 05 top-left!)
        ((-0.44, 0.20, 3.08), (-0.32, 0.16, 3.84), 0.18, 0.22, 5, 0.16),
        ((-1.14, 0.18, 2.96), (-1.68, 0.14, 3.52), 0.17, 0.18, 5, -0.20),
        ((-1.42, 0.02, 2.66), (-1.92, -0.02, 2.96), 0.12, 0.11, 5, 0.15),
        ((-1.80, -0.18, 2.26), (-2.26, -0.14, 2.54), 0.11, 0.10, 5, -0.18),
        # Towering dorsal spine obsidian fins arcing along the hunched back (+Y)!
        ((0.12, 0.62, 3.06), (0.18, 1.28, 3.82), 0.22, 0.26, 5, 0.10),
        ((0.02, 0.72, 2.64), (0.04, 1.44, 3.16), 0.20, 0.24, 5, -0.12),
        ((-0.02, 0.66, 2.16), (-0.02, 1.30, 2.48), 0.17, 0.20, 5, 0.14),
        ((-0.48, 0.58, 2.86), (-0.86, 1.14, 3.36), 0.16, 0.18, 5, 0.22),
        ((0.54, 0.56, 2.90), (0.96, 1.12, 3.48), 0.17, 0.20, 5, -0.22),
    ]
    for b_pt, t_pt, rx, ry, sides, tw in obsidian_spires:
        add_crystal_spire(bm_crystal, b_pt, t_pt, rx, ry, sides=sides, twist=tw)
    new_mesh_object(bpy, "SlobObsidianCrystals", bm_crystal, mat_crystal, smooth=False, uv_scale=0.78)

    # Crimson-veined crystalline shards erupting along the +X obsidian crest & forearm (Ref 05!)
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
    # 3. WET DARK-CRIMSON VISCERAL CHEST CAVITY & RUPTURED PUSTULE CRATERS
    # =========================================================================
    bm_flesh = bmesh.new()
    # Deep glistening visceral chest cavity directly behind the V-splayed white ribcage
    add_uv_sphere(
        bm_flesh, 0.72, (0.0, -0.14, 2.14), scale=(1.04, 0.70, 1.08), segments=12, ring_count=9, organic_noise=0.10, seed=3.1
    )
    # Torn wet visceral flesh collar framing the recessed skull & inner rib edges
    add_organic_tube(
        bm_flesh,
        [
            (0.0, -0.20, 2.66, 0.44, 0.36),
            (0.0, -0.44, 2.70, 0.40, 0.32),
            (0.0, -0.58, 2.68, 0.32, 0.26),
        ],
        segments=10,
        noise_amp=0.12,
        seed=5.4,
    )
    # Bloody visceral smear along the central sternum gap between the flared ribs (Ref 05!)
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
    # Recessed necrotic crater beds UNDERNEATH each berry cluster (never occluding the berries!)
    for cx, cy, cz, cr in [
        (-0.82, -0.02, 3.26, 0.34),
        (0.06, -0.12, 3.28, 0.34),
        (0.04, 0.60, 3.24, 0.30),
    ]:
        add_uv_sphere(
            bm_flesh, cr, (cx, cy, cz), scale=(1.15, 0.95, 0.62), segments=10, ring_count=6, organic_noise=0.14, seed=cx * 3.0 + cz
        )
    new_mesh_object(bpy, "SlobVisceralFlesh", bm_flesh, mat_flesh, smooth=True, split_angle_deg=None, uv_scale=0.95, uv_mode="cylindrical", uv_z_range=(1.4, 3.4))

    # =========================================================================
    # 4. GROTESQUE GAUNT PALE MOTTLED SKULL / FACE RECESSED IN CHEST (Ref 05!)
    # =========================================================================
    bm_skin = bmesh.new()
    # Leaner, deeply recessed, horrifying mottled skull nestled beneath central pustule sac
    add_uv_sphere(
        bm_skin, 0.28, (0.0, -0.60, 2.86), scale=(0.88, 1.02, 1.06), segments=12, ring_count=9, organic_noise=0.07, seed=8.8
    )
    # Sharp overhanging furrowed brow ridge
    add_box(bm_skin, (0.38, 0.16, 0.085), (0.0, -0.82, 2.94), (0.16, 0.0, 0.0), bevel=0.025)
    # Gaunt angular cheekbones (NOT puffy!)
    for sx in (-1.0, 1.0):
        add_box(bm_skin, (0.10, 0.15, 0.11), (sx * 0.15, -0.78, 2.79), (0.10, sx * 0.18, sx * -0.25), bevel=0.025)
    # Nose bridge & recessed upper maxilla
    add_box(bm_skin, (0.06, 0.12, 0.10), (0.0, -0.84, 2.82), (0.20, 0.0, 0.0), bevel=0.015)
    add_box(bm_skin, (0.24, 0.18, 0.10), (0.0, -0.79, 2.71), bevel=0.022)
    # Gaping snarling lower mandible jawbone
    add_box(bm_skin, (0.22, 0.22, 0.095), (0.0, -0.75, 2.52), (0.36, 0.0, 0.0), bevel=0.022)
    new_mesh_object(bpy, "SlobPaleSkull", bm_skin, mat_skin, smooth=True, split_angle_deg=None, uv_scale=1.25)

    # =========================================================================
    # 5. DRAMATIC V-SPLAYED ANATOMICALLY CURVED IVORY RIBCAGE, FANGS & CLAWS (Ref 05!)
    # =========================================================================
    bm_bone = bmesh.new()
    # Central jagged exposed vertebral spine notches down the lower sternum
    for i in range(8):
        sz = 1.48 + i * 0.14
        sy = -0.64 - math.sin((i / 7.0) * math.pi) * 0.08
        w = 0.085 + math.sin((i / 7.0) * math.pi) * 0.045
        add_uv_sphere(
            bm_bone, w, (0.0, sy, sz), scale=(1.15, 0.72, 0.48), segments=8, ring_count=5
        )

    # 7 pairs of wide V-SPLAYED curved bone ribs flaring sharply UP & OUT with clear bloody gaps!
    for i in range(7):
        t = i / 6.0
        rz = 1.54 + i * 0.145
        span_x = 0.48 + t * 0.56 + math.sin(t * math.pi) * 0.10
        flare_z = 0.22 + t * 0.42  # Steep Ref 05 upward V-sweep!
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
            add_organic_tube(bm_bone, rib_spine, segments=7, cap_start=True, cap_end=True)

    # Razor-sharp jagged upper & lower fangs
    for tx in (-0.095, -0.048, 0.0, 0.048, 0.095):
        add_cylinder_between(
            bm_bone, (tx, -0.86, 2.68), (tx * 0.94, -0.88, 2.57), 0.019, 0.004, segments=5
        )
    for tx in (-0.075, -0.025, 0.025, 0.075):
        add_cylinder_between(
            bm_bone, (tx, -0.83, 2.55), (tx * 0.94, -0.86, 2.63), 0.017, 0.004, segments=5
        )

    # Vicious curved ivory talon claws on hands and toes
    for sx, hand_pos in [(-1.0, (-2.16, -0.80, 0.96)), (1.0, (2.28, -0.88, 0.90))]:
        hx, hy, hz = hand_pos
        for f_off in (-0.13, -0.045, 0.045, 0.13):
            claw_spine = [
                (hx + f_off * 1.15 - sx * 0.06, hy - 0.28, hz - 0.34, 0.026, 0.024),
                (hx + f_off * 1.08 - sx * 0.14, hy - 0.26, hz - 0.49, 0.014, 0.014),
                (hx + f_off * 1.02 - sx * 0.19, hy - 0.20, hz - 0.60, 0.004, 0.004),
            ]
            add_organic_tube(bm_bone, claw_spine, segments=5)
    for sx in (-1.0, 1.0):
        for toe_x, toe_len in [(-0.15, 0.22), (0.0, 0.27), (0.15, 0.21)]:
            add_cylinder_between(
                bm_bone,
                (sx * 0.62 + toe_x * 1.25, -0.22 - toe_len, 0.052),
                (sx * 0.62 + toe_x * 1.35, -0.35 - toe_len, 0.018),
                0.034,
                0.007,
                segments=5,
            )
    new_mesh_object(bpy, "SlobBoneRibcage", bm_bone, mat_bone, smooth=True, split_angle_deg=None, uv_scale=0.95, uv_mode="cylindrical", uv_z_range=(0.0, 3.2))

    # =========================================================================
    # 6. LUSH MULTI-BERRY GLOWING CRIMSON PUSTULE CLUSTERS (Ref 05!)
    # Proudly protruding out of dark torn craters, aligned with entities3d.ts:
    #   Left shoulder (-X): Blender (-0.78, -0.15, 3.45)
    #   Upper center:       Blender (+0.08, -0.28, 3.62)
    # =========================================================================
    bm_pustule = bmesh.new()

    def add_berry_cluster(
        center: tuple[float, float, float],
        berries: list[tuple[float, float, float, float]],
    ) -> None:
        cx, cy, cz = center
        for dx, dy, dz, br in berries:
            add_uv_sphere(
                bm_pustule,
                br,
                (cx + dx, cy + dy, cz + dz),
                scale=(1.04, 1.02, 0.96),
                segments=9,
                ring_count=6,
            )

    # Cluster A: Giant Upper Center Neck/Collarbone Raspberry Sac directly above skull!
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
    )

    # Cluster B: Towering -X Shoulder Giant Crimson Berry Cluster (Ref 05 top-left!)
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
    )

    # Cluster C: Upper Back (+Y) Glowing Crimson Cluster so 3/4 Rear view also pops!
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
    )
    new_mesh_object(bpy, "SlobCrimsonPustules", bm_pustule, mat_pustule, smooth=True, split_angle_deg=None, uv_scale=1.65, uv_mode="cylindrical", uv_z_range=(3.1, 3.9))

    # =========================================================================
    # 7. GLOWING RED-ORANGE EYES DEEP IN SKULL SOCKETS
    # =========================================================================
    bm_eyes = bmesh.new()
    for sx in (-0.105, 0.105):
        add_uv_sphere(
            bm_eyes, 0.042, (sx, -0.865, 2.86), scale=(1.25, 0.70, 0.72), segments=8, ring_count=6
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
