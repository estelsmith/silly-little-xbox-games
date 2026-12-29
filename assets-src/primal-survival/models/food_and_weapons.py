"""Procedural Blender UV-PBR generators for the held food, Metal Pike and Crossbow.

Same conventions as `tools.py`: pivot="preserve", the hand grip is centered on (0, 0, 0) around a
vertical (Z) axis for food and the crossbow pistol grip, or around the shaft (Y) for the pike, and
the business end points along -Y (Blender) -> +Z (glTF / Babylon camera space).

Variants (via params["variant"]):
  - "cooked-meat"   : Roasted haunch on the bone: seared glazed crust, char bars, torn pale ends
  - "berry-handful" : Folded broad leaves gripped at the stem, heaped with crimson & indigo berries
  - "metal-pike"    : Long ash shaft, leather grip, riveted langets, winged socket & steel blade
  - "crossbow"      : Hardwood tiller & pistol grip, steel recurve prod, cocked string & tranq bolt
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Any

import bmesh
import numpy as np
from mathutils import Matrix, Vector

_MODELS_DIR = str(Path(__file__).resolve().parent)
if _MODELS_DIR not in sys.path:
    sys.path.insert(0, _MODELS_DIR)

from _pbr_primal import (  # noqa: E402
    _build_pbr_material,
    _gen_aniso_fbm,
    _gen_fbm,
    _gen_worley,
    _lerp_rgb,
    _mix_rgb,
    _parse_hex_srgb,
    _smoothstep,
    make_bark_pbr,
    make_emissive_crystal_pbr,
    make_leather_pbr,
    make_metal_pbr,
)
from tools import (  # noqa: E402
    add_blob,
    add_box,
    add_grip_wraps,
    add_lash_loop,
    add_lofted_sections,
    add_smooth_tube,
    finalize_mesh,
    merge_tmp,
)

OCTAGON = [
    (1.0, 0.5),
    (0.5, 1.0),
    (-0.5, 1.0),
    (-1.0, 0.5),
    (-1.0, -0.5),
    (-0.5, -1.0),
    (0.5, -1.0),
    (1.0, -0.5),
]
BLADE = [
    (1.0, 0.0),
    (0.55, 0.52),
    (0.0, 1.0),
    (-0.55, 0.52),
    (-1.0, 0.0),
    (-0.55, -0.52),
    (0.0, -1.0),
    (0.55, -0.52),
]
DIAMOND = [(1.0, 0.0), (0.0, 1.0), (-1.0, 0.0), (0.0, -1.0)]


def _object_from_grid(
    bpy: Any,
    name: str,
    mat: Any,
    grid: list[list[tuple[float, float, float]]],
    *,
    wrap_u: bool,
) -> Any:
    """Build a smooth quad surface from `grid[v][u]`, with UVs that follow the grid itself."""
    rows, cols = len(grid), len(grid[0])
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    verts = [[bm.verts.new(co) for co in row] for row in grid]
    u_faces = cols if wrap_u else cols - 1
    for r in range(rows - 1):
        for c in range(u_faces):
            cn = (c + 1) % cols
            face = bm.faces.new((verts[r][c], verts[r][cn], verts[r + 1][cn], verts[r + 1][c]))
            face.smooth = True
            u0, u1 = c / u_faces, (c + 1) / u_faces
            v0, v1 = r / (rows - 1), (r + 1) / (rows - 1)
            for loop, co in zip(face.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                loop[uv].uv = co
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    mesh.materials.append(mat)
    return obj


# ---------------------------------------------------------------------------
# Food textures
# ---------------------------------------------------------------------------


def _roast_material(bpy: Any, size: int = 512) -> Any:
    """Seared haunch skin. V runs along the bone, U around it (periodic)."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    blotch = _gen_fbm(size, 1201, octaves=5, base_freq=3)
    fine = _gen_fbm(size, 1202, octaves=4, base_freq=16)
    fibre = _gen_aniso_fbm(size, 1203, freq_y=4, freq_x=30, octaves=4)
    f1, edge = _gen_worley(size, 1204, cells=15)

    albedo = _lerp_rgb(
        _parse_hex_srgb("#451C0C"), _parse_hex_srgb("#A65C2A"), blotch * 0.62 + fibre * 0.30 + fine * 0.18
    )
    # Rendered fat glaze pooled between blisters
    glaze = _smoothstep(0.52, 0.78, _gen_fbm(size, 1205, octaves=3, base_freq=5))
    albedo = _mix_rgb(albedo, _parse_hex_srgb("#C67E38"), glaze * 0.38)
    # Flame-licked char: soft crusted patches, heaviest over the crown, with fine burnt flecks
    patch = _gen_fbm(size, 1206, octaves=5, base_freq=4)
    char = _smoothstep(0.52, 0.72, patch * 0.72 + fine * 0.28 + (yv - 0.5) * 0.10)
    char = np.clip(char * 0.9 + _smoothstep(0.64, 0.76, fine) * 0.45, 0.0, 1.0)
    albedo = _mix_rgb(albedo, _parse_hex_srgb("#1E0E08"), char * 0.80)
    # Torn, paler flesh where the meat has shrunk back from the bone at both ends
    torn_v = yv + (fibre - 0.5) * 0.10
    torn = np.clip(
        1.0 - _smoothstep(0.05, 0.13, torn_v) + _smoothstep(0.90, 0.97, torn_v), 0.0, 1.0
    )
    flesh = _lerp_rgb(_parse_hex_srgb("#8E4430"), _parse_hex_srgb("#DDA47C"), fibre)
    albedo = _mix_rgb(albedo, flesh, torn * 0.9)

    blister = (1.0 - _smoothstep(0.0, 0.26, edge)) * _smoothstep(0.45, 0.65, blotch)
    height = np.clip(
        0.42
        + (fibre - 0.5) * 0.34
        + (fine - 0.5) * 0.22
        + (blotch - 0.5) * 0.28
        + (1.0 - f1) * 0.16
        - blister * 0.07
        - char * 0.10,
        0.0,
        1.0,
    )
    rough = np.clip(
        0.50 - glaze * 0.14 + char * 0.30 + torn * 0.12 + (fine - 0.5) * 0.12, 0.3, 0.92
    )
    return _build_pbr_material(
        bpy,
        "RoastedMeat",
        np.clip(albedo, 0.0, 1.0),
        roughness_map=rough.astype(np.float32),
        height_map=height.astype(np.float32),
        normal_strength=0.8,
        normal_slope=3.0,
        ao_map=np.clip(1.0 - blister * 0.12 - char * 0.12, 0.5, 1.0),
        jpeg_quality=88,
    )


def _bone_material(bpy: Any, size: int = 256) -> Any:
    pores = _gen_fbm(size, 1211, octaves=4, base_freq=12)
    streak = _gen_aniso_fbm(size, 1212, freq_y=3, freq_x=20, octaves=3)
    stain = _gen_fbm(size, 1213, octaves=3, base_freq=3)
    albedo = _lerp_rgb(
        _parse_hex_srgb("#B99A6C"), _parse_hex_srgb("#F0E4C6"), streak * 0.6 + pores * 0.5
    )
    albedo = _mix_rgb(albedo, _parse_hex_srgb("#7A4526"), _smoothstep(0.55, 0.82, stain) * 0.6)
    height = np.clip(
        0.5 + (streak - 0.5) * 0.3 - _smoothstep(0.66, 0.8, pores) * 0.3, 0.0, 1.0
    )
    return _build_pbr_material(
        bpy,
        "RoastBone",
        albedo,
        roughness_map=np.clip(0.6 + (pores - 0.5) * 0.3, 0.4, 0.9),
        height_map=height.astype(np.float32),
        normal_strength=0.6,
        normal_slope=2.4,
    )


def _berry_material(
    bpy: Any, name: str, deep: str, ripe: str, seed: int, size: int = 256
) -> Any:
    """Ripe berry skin: V=0 is the stalk end, V=1 the dried calyx crown."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    mottle = _gen_fbm(size, seed, octaves=4, base_freq=4)
    speck = _gen_fbm(size, seed + 1, octaves=3, base_freq=26)
    albedo = _lerp_rgb(
        _parse_hex_srgb(deep), _parse_hex_srgb(ripe), mottle * 0.9 + (1.0 - yv) * 0.25
    )
    # Waxy bloom, wiped away in patches
    bloom = _smoothstep(0.50, 0.80, _gen_fbm(size, seed + 2, octaves=4, base_freq=5))
    albedo = _mix_rgb(albedo, _parse_hex_srgb("#C9BFD6"), bloom * 0.20)
    albedo = _mix_rgb(albedo, _parse_hex_srgb("#F2C9A0"), _smoothstep(0.76, 0.86, speck) * 0.25)
    # Five-pointed dried calyx
    star = 0.5 + 0.5 * np.cos(xv * 5.0 * 2.0 * math.pi)
    crown = _smoothstep(0.83, 0.87, yv - (1.0 - star) * 0.06)
    albedo = _mix_rgb(albedo, _parse_hex_srgb("#2B1A14"), crown * 0.92)
    rough = np.clip(0.26 + bloom * 0.26 + crown * 0.45 + (mottle - 0.5) * 0.1, 0.18, 0.95)
    height = np.clip(0.6 + (mottle - 0.5) * 0.12 - crown * 0.3, 0.0, 1.0)
    return _build_pbr_material(
        bpy,
        name,
        albedo,
        roughness_map=rough.astype(np.float32),
        height_map=height.astype(np.float32),
        normal_strength=0.55,
        normal_slope=2.4,
        jpeg_quality=88,
    )


def _leaf_material(bpy: Any, size: int = 512) -> Any:
    """Broad wrapping leaf. V runs stem -> tip, the midrib sits at U=0.5."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    mottle = _gen_fbm(size, 1231, octaves=5, base_freq=4)
    cells = _gen_worley(size, 1232, cells=34)[1]
    side = np.abs(xv - 0.5)
    mid = 1.0 - _smoothstep(0.008, 0.028, side)
    # Side veins sweep up and outward from the midrib
    phase = (yv * 9.0 - side * 6.0) % 1.0
    veins = 1.0 - _smoothstep(0.02, 0.09, np.minimum(phase, 1.0 - phase))
    net = 1.0 - _smoothstep(0.0, 0.10, cells)
    albedo = _lerp_rgb(_parse_hex_srgb("#29480F"), _parse_hex_srgb("#6E9A34"), mottle)
    albedo = _mix_rgb(albedo, _parse_hex_srgb("#1F3A0C"), net * 0.28)
    albedo = _mix_rgb(
        albedo, _parse_hex_srgb("#B4C66E"), np.clip(mid + veins * 0.6, 0.0, 1.0) * 0.8
    )
    dry = _smoothstep(0.42, 0.50, side + (mottle - 0.5) * 0.10)
    albedo = _mix_rgb(albedo, _parse_hex_srgb("#8A6B2C"), dry * 0.75)
    height = np.clip(
        0.5 + mid * 0.35 + veins * 0.22 - net * 0.10 + (mottle - 0.5) * 0.1, 0.0, 1.0
    )
    return _build_pbr_material(
        bpy,
        "BerryLeaf",
        albedo,
        roughness_map=np.clip(0.56 + (mottle - 0.5) * 0.24, 0.35, 0.85),
        height_map=height.astype(np.float32),
        normal_strength=0.8,
        normal_slope=2.8,
    )


# ---------------------------------------------------------------------------
# 1. COOKED MEAT
# ---------------------------------------------------------------------------


def _roast_radius(t: float) -> float:
    """Shrunken cuff, heavy thigh belly, tapered crown."""
    ts = [0.0, 0.05, 0.16, 0.36, 0.56, 0.74, 0.88, 0.96, 1.0]
    rs = [0.0135, 0.024, 0.036, 0.058, 0.070, 0.066, 0.047, 0.028, 0.0125]
    if t < 0.04 or t > 0.96:
        return float(np.interp(t, ts, rs))
    return float(np.mean(np.interp([t - 0.04, t, t + 0.04], ts, rs)))


def build_cooked_meat(bpy: Any) -> None:
    """Roasted haunch: the fist closes on bare bone at the origin, the meat swells above it."""
    segs, rings = 36, 34
    z0, z1 = 0.052, 0.268
    grid: list[list[tuple[float, float, float]]] = []
    for r in range(rings):
        # Denser rings at the ends where the silhouette turns fastest
        t = 0.5 - 0.5 * math.cos(r / (rings - 1) * math.pi)
        rad = _roast_radius(t)
        env = math.sin(t * math.pi) ** 0.5 if 0.0 < t < 1.0 else 0.0
        cuff = max(0.0, 1.0 - t / 0.12)
        cy = -0.010 * math.sin(t * math.pi) - 0.006 * t
        row: list[tuple[float, float, float]] = []
        for c in range(segs):
            a = (c / segs) * math.tau
            # Muscle groups: two long seams, plus lumpy searing and a ragged torn cuff
            seam = 0.13 * math.exp(-((math.sin((a - 0.7 - t * 0.5) * 0.5) / 0.16) ** 2))
            seam += 0.10 * math.exp(-((math.sin((a - 3.4 + t * 0.4) * 0.5) / 0.14) ** 2))
            lump = 0.055 * math.sin(a * 3.0 + t * 7.0) * math.sin(t * 9.0 + 0.6)
            lump += 0.030 * math.sin(a * 5.0 - t * 13.0)
            rr = rad * (1.0 + env * (lump - seam) + 0.12 * math.sin(a * 7.0 + 1.3) * cuff)
            z = z0 + (z1 - z0) * t + 0.006 * math.sin(a * 4.0 + 0.4) * cuff
            row.append((math.cos(a) * rr * 0.90, cy + math.sin(a) * rr * 1.08, z))
        grid.append(row)
    _object_from_grid(bpy, "CookedMeatRoast", _roast_material(bpy), grid, wrap_u=True)

    bm = bmesh.new()
    add_smooth_tube(
        bm,
        [
            ((0.0, 0.004, -0.070), 0.0135),
            ((0.0, 0.003, -0.050), 0.0122),
            ((0.0, 0.000, 0.000), 0.0112),
            ((0.0, -0.002, 0.045), 0.0116),
            ((0.0, -0.006, 0.090), 0.0120),
            ((0.0, -0.014, 0.240), 0.0115),
            ((0.0, -0.016, 0.276), 0.0112),
            ((0.0, -0.016, 0.292), 0.0125),
        ],
        segments=14,
    )
    # Two-lobed knuckle below the fist, smaller knob above the crown
    for sx in (-1.0, 1.0):
        add_blob(bm, (sx * 0.0125, 0.005, -0.082), (0.0155, 0.0165, 0.0150), subdivisions=3)
        add_blob(bm, (sx * 0.0080, -0.016, 0.298), (0.0115, 0.0120, 0.0100), subdivisions=2)
    finalize_mesh(
        bpy,
        "CookedMeatBone",
        bm,
        _bone_material(bpy),
        uv_mode="box",
        uv_scale=9.0,
        crease_angle=70.0,
        disp_amp=0.0008,
        disp_freq=26.0,
        disp_seed=17,
    )


# ---------------------------------------------------------------------------
# 2. BERRY HANDFUL
# ---------------------------------------------------------------------------


def _build_cup_leaf(bpy: Any, k: int, mat: Any) -> None:
    """One curved leaf strip: stem in the fist -> bulging cup -> flared tip."""
    yaw = k * math.tau / 4.0 + 0.35
    rows, cols = 15, 9
    rad_t = [0.0, 0.42, 0.56, 0.74, 0.90, 1.0]
    rad_r = [0.0085, 0.0125, 0.030, 0.050, 0.060, 0.072]
    half_t = [0.0, 0.42, 0.62, 0.80, 0.92, 1.0]
    half_a = [0.85, 0.95, 0.98, 0.80, 0.42, 0.02]
    grid: list[list[tuple[float, float, float]]] = []
    for r in range(rows):
        t = r / (rows - 1)
        z = -0.066 + 0.172 * t + 0.004 * (k % 2) - max(0.0, t - 0.90) * 0.09
        rad = float(np.interp(t, rad_t, rad_r)) + 0.0009 * k
        half = float(np.interp(t, half_t, half_a))
        row = []
        for c in range(cols):
            u = c / (cols - 1) * 2.0 - 1.0
            a = yaw + u * half
            # Edges sit slightly proud of the midrib and ripple toward the tip
            rr = rad * (1.0 + 0.10 * u * u) + 0.0025 * math.sin(u * 7.0 + k) * t
            row.append((math.cos(a) * rr, math.sin(a) * rr, z + 0.004 * abs(u) * t))
        grid.append(row)
    obj = _object_from_grid(bpy, f"BerryLeaf{k}", mat, grid, wrap_u=False)
    # Real thickness so the inside of the cup is lit correctly
    mod = obj.modifiers.new(name="Thickness", type="SOLIDIFY")
    mod.thickness = 0.0016
    bpy.context.view_layer.update()
    evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    baked = bpy.data.meshes.new_from_object(evaluated)
    obj.modifiers.clear()
    obj.data = baked


def _add_berry(bm: Any, uv: Any, center: Vector, size: float, axis: Vector) -> None:
    seg, ring = 12, 8
    rot = Vector((0.0, 0.0, 1.0)).rotation_difference(axis).to_matrix()
    grid = []
    for r in range(ring + 1):
        th = math.pi * r / ring
        # Slightly squat with a dimpled crown
        z = -math.cos(th) * size * 0.94 - (0.0022 if r == ring else 0.0)
        row = []
        for c in range(seg):
            a = c * math.tau / seg
            local = Vector((math.sin(th) * math.cos(a) * size, math.sin(th) * math.sin(a) * size, z))
            row.append(bm.verts.new(center + rot @ local))
        grid.append(row)
    for r in range(ring):
        for c in range(seg):
            cn = (c + 1) % seg
            face = bm.faces.new((grid[r][c], grid[r][cn], grid[r + 1][cn], grid[r + 1][c]))
            face.smooth = True
            corners = ((c, r), (c + 1, r), (c + 1, r + 1), (c, r + 1))
            for loop, (cu, cv) in zip(face.loops, corners):
                loop[uv].uv = (cu / seg, cv / ring)


def build_berry_handful(bpy: Any) -> None:
    """Leaves folded into a cup: stems in the fist at the origin, berries heaped at the rim."""
    leaf_mat = _leaf_material(bpy)
    for k in range(4):
        _build_cup_leaf(bpy, k, leaf_mat)

    # Packed dome, one ring of berries at a time (radius, height, count)
    rng = np.random.default_rng(77)
    layers = [
        (0.000, 0.052, 1),
        (0.024, 0.058, 5),
        (0.036, 0.076, 9),
        (0.020, 0.080, 5),
        (0.034, 0.093, 8),
        (0.012, 0.102, 3),
        (0.022, 0.108, 4),
        (0.000, 0.121, 1),
    ]
    crimson_bm, indigo_bm = bmesh.new(), bmesh.new()
    index = 0
    for rad, z, count in layers:
        for i in range(count):
            a = (i + 0.37 * index) * math.tau / count
            jitter = rng.uniform(-0.0022, 0.0022, size=3)
            center = Vector(
                (math.cos(a) * rad + jitter[0], math.sin(a) * rad + jitter[1], z + jitter[2])
            )
            axis = Vector([float(v) for v in rng.uniform((-1.0, -1.0, 0.1), (1.0, 1.0, 1.2))])
            bm = indigo_bm if index % 3 == 1 else crimson_bm
            size = 0.0118 + float(rng.uniform(0.0, 0.0030))
            _add_berry(bm, bm.loops.layers.uv.verify(), center, size, axis.normalized())
            index += 1

    for name, bm, mat in (
        ("BerriesCrimson", crimson_bm, _berry_material(bpy, "BerryCrimson", "#6E0716", "#D8283A", 1241)),
        ("BerriesIndigo", indigo_bm, _berry_material(bpy, "BerryIndigo", "#1C1440", "#4A3C9C", 1251)),
    ):
        bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-6)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        mesh = bpy.data.meshes.new(name)
        bm.to_mesh(mesh)
        bm.free()
        mesh.materials.append(mat)
        bpy.context.scene.collection.objects.link(bpy.data.objects.new(name, mesh))


# ---------------------------------------------------------------------------
# 3. METAL PIKE
# ---------------------------------------------------------------------------


def build_metal_pike(bpy: Any) -> None:
    mat_wood = make_bark_pbr(
        bpy, "PikeShaftWood", "#77502F", "#3F2614", style="cedar", roughness=0.66, bump=0.72, seed=1301, size=256
    )
    mat_leather = make_leather_pbr(
        bpy, "PikeLeather", "#54361F", "#C29C68", roughness=0.68, bump=0.72, seed=1302, size=256
    )
    mat_steel = make_metal_pbr(
        bpy, "PikeSteel", "#8D9EAB", "#CEDBE6", metallic=0.80, roughness=0.34, bump=0.66, seed=1303, size=512
    )
    mat_edge = make_metal_pbr(
        bpy, "PikeHonedEdge", "#C8D6E2", "#F0F6FA", metallic=0.88, roughness=0.22, bump=0.35, seed=1304, size=256
    )
    bm_wood, bm_leather, bm_steel, bm_edge = (bmesh.new() for _ in range(4))

    add_smooth_tube(
        bm_wood,
        [
            ((0.0, 0.545, 0.0), 0.0170),
            ((0.0, 0.300, 0.0015), 0.0195),
            ((0.0, 0.000, 0.0), 0.0205),
            ((0.0, -0.320, -0.0015), 0.0200),
            ((0.0, -0.680, 0.0), 0.0185),
        ],
        segments=14,
    )
    for y0, y1, count, rad in ((-0.105, 0.105, 8, 0.0235), (-0.420, -0.360, 3, 0.0225)):
        add_grip_wraps(
            bm_leather, lambda y: (0.0, y, 0.0), y0, y1, count, rad, rad, axis="Y", tilt=0.18, segments=12
        )
    # Steel butt spike
    add_lofted_sections(
        bm_steel,
        [
            (0.505, 0.0, 0.0, 0.0200, 0.0200),
            (0.550, 0.0, 0.0, 0.0205, 0.0205),
            (0.572, 0.0, 0.0, 0.0130, 0.0130),
            (0.625, 0.0, 0.0, 0.0025, 0.0025),
        ],
        OCTAGON,
    )
    # Flared socket and collar rings
    add_lofted_sections(
        bm_steel,
        [
            (-0.575, 0.0, 0.0, 0.0235, 0.0235),
            (-0.590, 0.0, 0.0, 0.0255, 0.0255),
            (-0.605, 0.0, 0.0, 0.0235, 0.0235),
            (-0.660, 0.0, 0.0, 0.0245, 0.0235),
            (-0.705, 0.0, 0.0, 0.0290, 0.0230),
            (-0.722, 0.0, 0.0, 0.0310, 0.0225),
            (-0.740, 0.0, 0.0, 0.0260, 0.0180),
            (-0.765, 0.0, 0.0, 0.0200, 0.0130),
        ],
        OCTAGON,
    )
    for sx in (-1.0, 1.0):
        # Riveted side langets running back down the shaft
        add_box(bm_steel, (0.0050, 0.190, 0.0150), (sx * 0.0205, -0.500, 0.0))
        for y in (-0.425, -0.480, -0.535):
            add_blob(bm_steel, (sx * 0.0235, y, 0.0), (0.0036, 0.0052, 0.0052), subdivisions=1)
        # Swept boar-spear wings stop a charging animal
        add_lofted_sections(
            bm_steel,
            [
                (sx * 0.018, -0.712, 0.0, 0.0200, 0.0085),
                (sx * 0.052, -0.728, 0.0, 0.0135, 0.0062),
                (sx * 0.082, -0.752, 0.0, 0.0060, 0.0035),
                (sx * 0.094, -0.770, 0.0, 0.0012, 0.0012),
            ],
            BLADE,
            axis="X",
        )
    # Long diamond-section blade with a raised spine and honed edges
    add_lofted_sections(
        bm_steel,
        [
            (-0.752, 0.0, 0.0, 0.0180, 0.0125),
            (-0.790, 0.0, 0.0, 0.0330, 0.0120),
            (-0.835, 0.0, 0.0, 0.0365, 0.0112),
            (-0.920, 0.0, 0.0, 0.0290, 0.0098),
            (-1.010, 0.0, 0.0, 0.0185, 0.0078),
            (-1.075, 0.0, 0.0, 0.0090, 0.0050),
            (-1.112, 0.0, 0.0, 0.0012, 0.0012),
        ],
        BLADE,
    )
    add_lofted_sections(
        bm_edge,
        [
            (-0.782, 0.0, 0.0, 0.0325, 0.0030),
            (-0.835, 0.0, 0.0, 0.0392, 0.0032),
            (-0.920, 0.0, 0.0, 0.0315, 0.0030),
            (-1.010, 0.0, 0.0, 0.0208, 0.0026),
            (-1.078, 0.0, 0.0, 0.0104, 0.0020),
            (-1.118, 0.0, 0.0, 0.0010, 0.0010),
        ],
        DIAMOND,
    )

    finalize_mesh(
        bpy, "PikeShaft", bm_wood, mat_wood, uv_mode="cyl", uv_axis="Y", uv_su=1.4, uv_sv=5.0, crease_angle=48.0
    )
    finalize_mesh(bpy, "PikeLeather", bm_leather, mat_leather, uv_scale=7.0, crease_angle=52.0)
    finalize_mesh(
        bpy, "PikeSteelHead", bm_steel, mat_steel, uv_scale=4.5, crease_angle=34.0
    )
    finalize_mesh(bpy, "PikeBladeEdge", bm_edge, mat_edge, uv_scale=5.5, crease_angle=30.0)


# ---------------------------------------------------------------------------
# 4. CROSSBOW
# ---------------------------------------------------------------------------


def build_crossbow(bpy: Any) -> None:
    """Pistol grip around the Z axis at the origin; tiller above it, prod forward at -Y."""
    mat_wood = make_bark_pbr(
        bpy, "CrossbowWood", "#7C5230", "#402614", style="cedar", roughness=0.58, bump=0.70, seed=1401, size=512
    )
    mat_steel = make_metal_pbr(
        bpy, "CrossbowSteel", "#84939F", "#CEDBE6", metallic=0.80, roughness=0.34, bump=0.66, seed=1402, size=512
    )
    mat_cord = make_leather_pbr(
        bpy, "CrossbowCord", "#B8945E", "#EAD4A6", roughness=0.78, bump=0.70, seed=1403, size=256
    )
    mat_tip = make_emissive_crystal_pbr(
        bpy, "CrossbowTranqGreen", "#44F458", strength=2.0, roughness=0.16, seed=1404
    )
    bm_wood, bm_steel, bm_cord, bm_string, bm_bolt, bm_tip = (bmesh.new() for _ in range(6))
    rail_z = 0.098
    nut_z = rail_z + 0.008

    # Carved tiller: shouldered butt, slim wrist, deep fore-end
    add_lofted_sections(
        bm_wood,
        [
            (0.250, 0.0, 0.052, 0.0200, 0.0400),
            (0.238, 0.0, 0.053, 0.0230, 0.0440),
            (0.190, 0.0, 0.062, 0.0225, 0.0350),
            (0.120, 0.0, 0.070, 0.0210, 0.0240),
            (0.050, 0.0, 0.074, 0.0225, 0.0225),
            (-0.020, 0.0, 0.073, 0.0245, 0.0235),
            (-0.090, 0.0, 0.069, 0.0255, 0.0270),
            (-0.200, 0.0, 0.069, 0.0245, 0.0265),
            (-0.290, 0.0, 0.072, 0.0230, 0.0235),
            (-0.330, 0.0, 0.074, 0.0225, 0.0215),
        ],
        OCTAGON,
    )
    # Raked pistol grip, held by the fist at the origin
    add_smooth_tube(
        bm_wood,
        [
            ((0.0, 0.020, -0.066), 0.0165, 0.0225),
            ((0.0, 0.010, -0.040), 0.0155, 0.0205),
            ((0.0, 0.001, 0.000), 0.0150, 0.0200),
            ((0.0, -0.004, 0.030), 0.0160, 0.0215),
            ((0.0, -0.004, 0.058), 0.0185, 0.0270),
        ],
        segments=14,
    )
    add_grip_wraps(
        bm_cord, lambda z: (0.0, 0.002 - z * 0.12, z), -0.036, 0.036, 6, 0.0178, 0.0226, tilt=0.16, segments=12
    )

    # Steelwork: twin bolt rails, butt plate, reinforcing bands
    for sx in (-1.0, 1.0):
        add_box(bm_steel, (0.0075, 0.265, 0.0060), (sx * 0.0075, -0.195, rail_z - 0.004))
    add_box(bm_steel, (0.0420, 0.0070, 0.0860), (0.0, 0.2500, 0.0525))
    for y, hz in ((-0.150, 0.0290), (-0.270, 0.0262)):
        add_lofted_sections(
            bm_steel,
            [
                (y - 0.009, 0.0, 0.070, 0.0268, hz),
                (y, 0.0, 0.070, 0.0282, hz + 0.0012),
                (y + 0.009, 0.0, 0.070, 0.0268, hz),
            ],
            OCTAGON,
        )
    # Curved trigger and guard
    add_smooth_tube(
        bm_steel,
        [
            ((0.0, -0.048, 0.050), 0.0035, 0.0045),
            ((0.0, -0.053, 0.032), 0.0032, 0.0042),
            ((0.0, -0.046, 0.016), 0.0028, 0.0038),
            ((0.0, -0.036, 0.008), 0.0020, 0.0030),
        ],
        segments=8,
    )
    add_smooth_tube(
        bm_steel,
        [
            ((0.0, -0.082, 0.048), 0.0045, 0.0022),
            ((0.0, -0.080, 0.020), 0.0045, 0.0022),
            ((0.0, -0.062, 0.000), 0.0045, 0.0022),
            ((0.0, -0.034, -0.006), 0.0045, 0.0022),
            ((0.0, -0.016, -0.004), 0.0045, 0.0022),
        ],
        segments=8,
    )
    # Latch housing with a roller nut
    add_box(bm_steel, (0.0360, 0.0480, 0.0120), (0.0, -0.052, rail_z - 0.002))
    add_smooth_tube(
        bm_steel,
        [((-0.0160, -0.062, rail_z + 0.006), 0.0075), ((0.0160, -0.062, rail_z + 0.006), 0.0075)],
        segments=12,
    )
    # Prod: tapered recurve spring-steel limbs, tall and thin in section
    limb = []
    for i in range(17):
        s = i / 16.0 * 2.0 - 1.0
        a = abs(s)
        y = -0.348 + 0.112 * a**1.8 - 0.018 * max(0.0, (a - 0.86) / 0.14)
        limb.append(((s * 0.275, y, 0.079 + 0.004 * a), 0.0155 - 0.0085 * a, 0.0078 - 0.0034 * a))
    add_smooth_tube(bm_steel, limb, segments=10)
    add_box(bm_steel, (0.0560, 0.0240, 0.0420), (0.0, -0.343, 0.079))
    # Foot stirrup
    stirrup = [
        (-0.022, -0.350, 0.066),
        (-0.036, -0.392, 0.062),
        (-0.030, -0.424, 0.060),
        (0.000, -0.434, 0.059),
        (0.030, -0.424, 0.060),
        (0.036, -0.392, 0.062),
        (0.022, -0.350, 0.066),
    ]
    add_smooth_tube(bm_steel, [(p, 0.0048) for p in stirrup], segments=8)

    # Cord lashing the prod to the tiller, and string loops at the limb tips
    for sx in (-1.0, 1.0):
        add_lash_loop(
            bm_cord,
            (sx * 0.015, -0.334, 0.078),
            0.030,
            0.029,
            0.0055,
            (0.0, math.pi * 0.5, sx * 0.35),
            major_segs=18,
            minor_segs=6,
        )
        add_grip_wraps(
            bm_cord, lambda z, s=sx: (s * 0.268, -0.249, z), 0.072, 0.094, 2, 0.0085, tilt=0.05, segments=8
        )

    # Cocked string: limb tips back to the latch nut
    add_smooth_tube(
        bm_string,
        [
            ((-0.268, -0.246, 0.084), 0.0026),
            ((-0.130, -0.152, 0.095), 0.0026),
            ((-0.014, -0.066, nut_z), 0.0036),
            ((0.014, -0.066, nut_z), 0.0036),
            ((0.130, -0.152, 0.095), 0.0026),
            ((0.268, -0.246, 0.084), 0.0026),
        ],
        segments=8,
        dome_cap=False,
    )
    # Loaded tranquilizer bolt with three vanes
    add_smooth_tube(
        bm_bolt,
        [
            ((0.0, -0.074, nut_z), 0.0052),
            ((0.0, -0.240, nut_z), 0.0052),
            ((0.0, -0.408, nut_z), 0.0050),
        ],
        segments=10,
        dome_cap=False,
    )
    for k in range(3):
        vane = bmesh.new()
        add_lofted_sections(
            vane,
            [
                (-0.080, 0.0, 0.0080, 0.0012, 0.0040),
                (-0.094, 0.0, 0.0125, 0.0014, 0.0095),
                (-0.124, 0.0, 0.0115, 0.0012, 0.0080),
                (-0.150, 0.0, 0.0065, 0.0010, 0.0020),
            ],
            DIAMOND,
        )
        xform = Matrix.Translation(Vector((0.0, 0.0, nut_z))) @ Matrix.Rotation(k * math.tau / 3.0, 4, "Y")
        bmesh.ops.transform(vane, matrix=xform, verts=vane.verts)
        merge_tmp(bm_bolt, vane)
    add_lofted_sections(
        bm_tip,
        [
            (-0.404, 0.0, nut_z, 0.0065, 0.0065),
            (-0.420, 0.0, nut_z, 0.0120, 0.0085),
            (-0.446, 0.0, nut_z, 0.0080, 0.0060),
            (-0.482, 0.0, nut_z, 0.0010, 0.0010),
        ],
        BLADE,
    )

    finalize_mesh(
        bpy,
        "CrossbowTiller",
        bm_wood,
        mat_wood,
        uv_mode="cyl",
        uv_axis="Y",
        uv_su=1.5,
        uv_sv=2.6,
        bevel_width=0.0022,
        crease_angle=40.0,
    )
    finalize_mesh(bpy, "CrossbowSteelwork", bm_steel, mat_steel, uv_scale=4.5, crease_angle=38.0)
    finalize_mesh(bpy, "CrossbowCord", bm_cord, mat_cord, uv_scale=7.0, crease_angle=52.0)
    finalize_mesh(bpy, "CrossbowString", bm_string, mat_cord, uv_scale=8.0, crease_angle=60.0)
    finalize_mesh(bpy, "CrossbowBoltShaft", bm_bolt, mat_cord, uv_scale=8.0, crease_angle=40.0)
    finalize_mesh(bpy, "CrossbowBoltTip", bm_tip, mat_tip, uv_scale=9.0, crease_angle=28.0)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant")
    builders = {
        "cooked-meat": build_cooked_meat,
        "berry-handful": build_berry_handful,
        "metal-pike": build_metal_pike,
        "crossbow": build_crossbow,
    }
    if variant not in builders:
        raise ValueError(f"Unknown food_and_weapons variant: {variant!r}")
    builders[variant](bpy)
