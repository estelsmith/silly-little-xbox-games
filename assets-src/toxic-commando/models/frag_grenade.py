"""Procedural Blender generator for Toxic Commando 3D Frag Grenade (`frag-grenade.glb`).

High-detail PS3-era UV-PBR M67 / Mk2 hybrid tactical fragmentation grenade:
  - Cast-iron olive-drab segmented pineapple body with gritty sand-cast bump & edge-wear scratches
  - Bold weathered yellow/amber upper-shoulder hazard band with military ordnance stencil dashes
  - Machined brushed-steel & brass M213-style fuze collar, hex nut, hinge ears, and base plug
  - Curved stamped spring-steel safety spoon lever hugging the +X flank
  - Large high-visibility steel pull-pin ring angled off the -X fuze neck for unmistakable silhouette
  - Armored crimson-amber emissive fuse indicator beacon collar + top indicator lens

Authored in Blender Z-up centered around the grenade's center of mass (`pivot: "center"`,
`targetMaxExtent: 0.24`) so mid-air tumbling spin rotates cleanly without wobble.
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


# ---------------------------------------------------------------------------
# Color, Material & Texture Helpers
# ---------------------------------------------------------------------------


def _srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _hex_color(hex_str: str) -> tuple[float, float, float]:
    h = hex_str.lstrip("#")
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    return (_srgb_to_linear(r), _srgb_to_linear(g), _srgb_to_linear(b))


def _make_solid_material(
    bpy: Any,
    name: str,
    hex_str: str,
    *,
    roughness: float = 0.35,
    metallic: float = 0.0,
    emission_hex: str | None = None,
    emission_strength: float = 0.0,
) -> Any:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        r, g, b = _hex_color(hex_str)
        bsdf.inputs["Base Color"].default_value = (r, g, b, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if emission_hex is not None and "Emission Color" in bsdf.inputs:
            er, eg, eb = _hex_color(emission_hex)
            bsdf.inputs["Emission Color"].default_value = (er, eg, eb, 1.0)
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def _half_res(arr: np.ndarray) -> np.ndarray:
    if arr.ndim >= 2 and arr.shape[0] >= 256 and arr.shape[1] >= 256:
        return arr[::2, ::2].copy()
    return arr


def _gen_cast_iron_olive_maps(
    size: int = 256,
    seed: int = 701,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Weathered sand-cast military olive-drab iron with dark grime, pitting, and bare-steel chips."""
    n_base = pbr.gen_fbm(size, seed, octaves=4, base_freq=5)
    n_pit = pbr.gen_fbm(size, seed + 1, octaves=4, base_freq=18)
    n_chip = pbr.gen_fbm(size, seed + 2, octaves=4, base_freq=12)
    n_streak = pbr._gen_aniso_fbm(size, seed + 3, freq_y=4, freq_x=20, octaves=3)

    # Slightly lifted military olive-drab so it remains legible in dark twilight lighting
    albedo = pbr._lerp_rgb((0.18, 0.23, 0.13), (0.31, 0.37, 0.21), n_base * 0.72 + n_pit * 0.28)

    # Dark oil/soot streaks & grime mottling
    grime_mask = pbr._smoothstep(0.56, 0.86, n_streak * 0.65 + (1.0 - n_base) * 0.35)
    albedo = pbr._mix_rgb(albedo, (0.09, 0.11, 0.07), grime_mask * 0.52)

    # Chipped bare cast-iron / steel edge wear scratches
    chip_mask = pbr._smoothstep(0.68, 0.80, n_chip * 0.75 + n_pit * 0.25)
    albedo = pbr._mix_rgb(albedo, (0.58, 0.62, 0.65), chip_mask * 0.82)

    # Faint rust specks inside deep pits
    rust_mask = pbr._smoothstep(0.76, 0.90, (1.0 - n_pit) * 0.6 + n_chip * 0.4) * 0.35
    albedo = pbr._mix_rgb(albedo, (0.34, 0.16, 0.08), rust_mask)

    rough = np.clip(
        0.58 + (n_pit - 0.5) * 0.22 + grime_mask * 0.16 - chip_mask * 0.34,
        0.20,
        0.90,
    ).astype(np.float32)

    bump = np.clip(
        0.52 + (n_pit - 0.5) * 0.52 - chip_mask * 0.22 + (n_base - 0.5) * 0.16,
        0.0,
        1.0,
    ).astype(np.float32)

    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough, bump


def _gen_hazard_band_maps(
    size: int = 128,
    seed: int = 711,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """High-contrast weathered yellow-lime caution band with dark military stencil dashes & scuffs."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_wear = pbr.gen_fbm(size, seed, octaves=4, base_freq=6)
    n_chip = pbr.gen_fbm(size, seed + 1, octaves=3, base_freq=14)

    # Signature Toxic Commando high-visibility yellow-lime tactical caution paint
    albedo = pbr._lerp_rgb((0.72, 0.76, 0.10), (0.92, 0.94, 0.18), n_wear)

    # Crisp dark-charcoal border hairlines + tactical caution chevrons/dashes around circumference
    border = ((yv < 0.09) | (yv > 0.91)).astype(np.float32)
    dash_u = (xv * 8.0) % 1.0
    dash = (
        ((yv > 0.40) & (yv < 0.60)) & ((dash_u > 0.18) & (dash_u < 0.62))
    ).astype(np.float32)
    albedo = pbr._mix_rgb(albedo, (0.10, 0.11, 0.09), np.clip(border * 0.82 + dash * 0.76, 0.0, 1.0))

    # Scuffed paint chips revealing olive primer underneath
    scuff = pbr._smoothstep(0.68, 0.83, n_chip)
    albedo = pbr._mix_rgb(albedo, (0.18, 0.22, 0.14), scuff * 0.72)

    rough = np.clip(0.40 + (n_wear - 0.5) * 0.16 + scuff * 0.24, 0.24, 0.80).astype(np.float32)
    bump = np.clip(0.52 + (n_wear - 0.5) * 0.22 - scuff * 0.28, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough, bump


def _gen_crimson_spoon_maps(
    size: int = 128,
    seed: int = 731,
) -> tuple[np.ndarray, np.ndarray]:
    """Weathered bright crimson painted spring-steel (#D92820) with chipped bare-metal wear."""
    n_paint = pbr.gen_fbm(size, seed, octaves=4, base_freq=6)
    n_scratch = pbr._gen_aniso_fbm(size, seed + 1, freq_y=24, freq_x=4, octaves=3)

    # Signature bright crimson tactical spoon coat (#D92820) with subtle depth mottling
    albedo = pbr._lerp_rgb((0.68, 0.09, 0.07), (0.89, 0.17, 0.13), n_paint)

    # Metallic edge scuffs & brushed scratches exposing bare steel
    chip = pbr._smoothstep(0.68, 0.82, n_scratch * 0.65 + n_paint * 0.35)
    albedo = pbr._mix_rgb(albedo, (0.62, 0.66, 0.70), chip * 0.76)

    bump = np.clip(0.50 + (n_scratch - 0.5) * 0.26 - chip * 0.24, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), bump


# ---------------------------------------------------------------------------
# BMesh Accumulator & Geometry Builders
# ---------------------------------------------------------------------------


class MultiMatBMesh:
    """Accumulates UV-mapped sub-meshes with per-face material indices."""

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
        smooth_angle_deg: float | None = 40.0,
    ) -> Any:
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
        return obj


def _merge_tmp(dst: bmesh.types.BMesh, src: bmesh.types.BMesh) -> None:
    src.verts.index_update()
    vmap = {v.index: dst.verts.new(v.co) for v in src.verts}
    for f in src.faces:
        try:
            dst.faces.new([vmap[v.index] for v in f.verts])
        except ValueError:
            pass
    src.free()


def _add_box(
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
    if bevel > 1e-6:
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=bevel,
            segments=1,
            affect="EDGES",
            clamp_overlap=True,
        )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    _merge_tmp(bm, tmp)


def _add_cylinder_between(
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
    _merge_tmp(bm, tmp)


def _add_lathe_z(
    bm: bmesh.types.BMesh,
    profile_zr: list[tuple[float, float]],
    segments: int = 20,
    cap_bottom: bool = True,
    cap_top: bool = True,
    angle_offset: float = 0.0,
) -> None:
    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for z, r in profile_zr:
        ring: list[bmesh.types.BMVert] = []
        rad = max(r, 1e-5)
        for i in range(segments):
            ang = angle_offset + (2.0 * math.pi * i) / segments
            ring.append(tmp.verts.new((math.cos(ang) * rad, math.sin(ang) * rad, z)))
        rings.append(ring)

    for k in range(len(rings) - 1):
        ra = rings[k]
        rb = rings[k + 1]
        for i in range(segments):
            j = (i + 1) % segments
            try:
                tmp.faces.new((ra[i], ra[j], rb[j], rb[i]))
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

    _merge_tmp(bm, tmp)


def _add_torus(
    bm: bmesh.types.BMesh,
    major_r: float,
    minor_r: float,
    major_segs: int = 16,
    minor_segs: int = 6,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    """Creates a clean watertight torus ring centered at `loc` with Euler rotation `rot`."""
    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for i in range(major_segs):
        theta = (2.0 * math.pi * i) / major_segs
        ct, st = math.cos(theta), math.sin(theta)
        ring: list[bmesh.types.BMVert] = []
        for j in range(minor_segs):
            phi = (2.0 * math.pi * j) / minor_segs
            cp, sp = math.cos(phi), math.sin(phi)
            rr = major_r + minor_r * cp
            x = rr * ct
            y = rr * st
            z = minor_r * sp
            ring.append(tmp.verts.new((x, y, z)))
        rings.append(ring)

    for i in range(major_segs):
        ni = (i + 1) % major_segs
        ra = rings[i]
        rb = rings[ni]
        for j in range(minor_segs):
            nj = (j + 1) % minor_segs
            try:
                tmp.faces.new((ra[j], rb[j], rb[nj], ra[nj]))
            except ValueError:
                pass

    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    _merge_tmp(bm, tmp)


def _build_pineapple_body(bm: bmesh.types.BMesh) -> None:
    """Builds the segmented cast-iron Mk2/M67 hybrid fragmentation shell (8 cols x 4 waffle rows)."""
    n_cols = 8
    verts_per_col = 3  # [groove, block_left, block_right] -> 24 verts per ring
    n_radial = n_cols * verts_per_col

    # Compute base ovoid profile radius for any height z in [-0.105, +0.028]
    def ovoid_r(z: float) -> float:
        # Center of ovoid at z = -0.022, vertical semi-axis = 0.095, max radius = 0.068
        t = (z - (-0.022)) / 0.095
        t_clamped = max(-0.96, min(0.96, t))
        return 0.068 * math.sqrt(max(0.05, 1.0 - t_clamped * t_clamped))

    # Build angular layout so groove spans narrow 22% of each column and raised block spans 78%
    col_step = (2.0 * math.pi) / n_cols
    angles: list[tuple[float, bool]] = []
    for c in range(n_cols):
        base_a = c * col_step
        angles.append((base_a, False))  # recessed axial groove
        angles.append((base_a + col_step * 0.22, True))  # block left bevel shoulder
        angles.append((base_a + col_step * 0.86, True))  # block right bevel shoulder

    # Vertical ring specifications: (z, is_raised_row, radius_scale_override)
    ring_specs: list[tuple[float, bool, float]] = [
        (-0.102, False, 0.80),  # bottom iron base rim meeting brass plug
    ]
    # 4 distinct horizontal tiers of chunky cast-iron fragmentation blocks
    row_spans = [
        (-0.090, -0.067),
        (-0.060, -0.036),
        (-0.029, -0.004),
        (0.003, 0.025),
    ]
    for z_bot, z_top in row_spans:
        ring_specs.append((z_bot, True, 1.0))
        ring_specs.append((z_top, True, 1.0))
        z_next_groove = z_top + 0.0035
        ring_specs.append((z_next_groove, False, 0.91))

    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for z, is_raised_row, r_override in ring_specs:
        r_base = ovoid_r(z)
        ring: list[bmesh.types.BMVert] = []
        for ang, is_block_vert in angles:
            if is_raised_row:
                scale = 1.06 if is_block_vert else 0.91
            else:
                scale = r_override
            rad = r_base * scale
            ring.append(tmp.verts.new((math.cos(ang) * rad, math.sin(ang) * rad, z)))
        rings.append(ring)

    for k in range(len(rings) - 1):
        ra = rings[k]
        rb = rings[k + 1]
        for i in range(n_radial):
            j = (i + 1) % n_radial
            try:
                tmp.faces.new((ra[i], ra[j], rb[j], rb[i]))
            except ValueError:
                pass

    # Cap bottom cleanly (top seals into upper shoulder collar)
    try:
        tmp.faces.new(list(reversed(rings[0])))
    except ValueError:
        pass

    _merge_tmp(bm, tmp)


def _build_safety_spoon(bm: bmesh.types.BMesh) -> None:
    """Builds the curved stamped-steel safety spoon lever with bold silhouette thickness."""
    # Spine points in the (X, Z) plane from striker top cap -> hinge -> curved flank -> thumb flare
    spine_xz: list[tuple[float, float]] = [
        (-0.008, 0.122),
        (0.015, 0.123),
        (0.035, 0.118),
        (0.049, 0.103),
        (0.062, 0.073),
        (0.074, 0.036),
        (0.080, -0.002),
        (0.078, -0.038),
        (0.072, -0.060),
        (0.079, -0.074),  # flared bottom thumb-release lip
    ]

    # Compute local outward normal in XZ plane for each station
    pts = [Vector((x, 0.0, z)) for x, z in spine_xz]
    normals: list[Vector] = []
    for i in range(len(pts)):
        if i == 0:
            t = pts[1] - pts[0]
        elif i == len(pts) - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        t = t.normalized()
        n = Vector((-t.z, 0.0, t.x)).normalized()
        normals.append(n)

    # Clean 4-vertex stamped curved bar cross-section (crisp silhouette, lean tri budget)
    half_w = 0.0145
    thick = 0.0052

    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for i, (p, n) in enumerate(zip(pts, normals)):
        w_scale = 0.86 if i <= 2 else (1.08 if i >= len(pts) - 2 else 1.0)
        hw = half_w * w_scale
        profile_yn = [
            (-hw, thick),
            (hw, thick),
            (hw, -thick * 0.45),
            (-hw, -thick * 0.45),
        ]
        ring = [tmp.verts.new(p + Vector((0.0, y_off, 0.0)) + n * n_off) for y_off, n_off in profile_yn]
        rings.append(ring)

    n_prof = len(rings[0])
    for k in range(len(rings) - 1):
        ra = rings[k]
        rb = rings[k + 1]
        for s in range(n_prof):
            ns = (s + 1) % n_prof
            try:
                tmp.faces.new((ra[s], ra[ns], rb[ns], rb[s]))
            except ValueError:
                pass

    try:
        tmp.faces.new(list(reversed(rings[0])))
    except ValueError:
        pass
    try:
        tmp.faces.new(rings[-1])
    except ValueError:
        pass

    _merge_tmp(bm, tmp)


# ---------------------------------------------------------------------------
# Main Grenade Assembly
# ---------------------------------------------------------------------------


def build_frag_grenade(bpy: Any) -> None:
    """Builds the complete 5-material UV-PBR M67/Mk2 hybrid tactical frag grenade."""
    # 1. Cast-iron olive-drab weathered paint (256 albedo, 128 ORM, 128 normal)
    olive_alb, olive_rough, olive_bump = _gen_cast_iron_olive_maps(size=256, seed=701)
    mat_olive = pbr.make_pbr_textured_material(
        "FragOliveBody",
        olive_alb,
        roughness_map=_half_res(olive_rough),
        bump_map=_half_res(olive_bump),
        bump_strength=0.38,
        metallic=0.22,
        roughness=0.58,
        jpeg_quality=78,
    )

    # 2. High-contrast yellow-lime caution/stencil band around upper shoulder
    haz_alb, haz_rough, haz_bump = _gen_hazard_band_maps(size=128, seed=711)
    mat_hazard = pbr.make_pbr_textured_material(
        "FragHazardBand",
        haz_alb,
        roughness_map=haz_rough,
        bump_map=haz_bump,
        bump_strength=0.24,
        metallic=0.14,
        roughness=0.40,
        jpeg_quality=78,
    )

    # 3. Signature bright crimson painted spring-steel safety spoon lever (#D92820)
    spoon_alb, spoon_bump = _gen_crimson_spoon_maps(size=128, seed=731)
    mat_spoon = pbr.make_pbr_textured_material(
        "FragCrimsonSpoon",
        spoon_alb,
        bump_map=spoon_bump,
        bump_strength=0.22,
        metallic=0.32,
        roughness=0.36,
        jpeg_quality=78,
    )

    # 4. Machined brushed steel (fuze hex collar, striker head, hinge pin, bottom plug, pull ring)
    steel_alb, _steel_rough, steel_bump = pbr.gen_brushed_metal_maps(
        size=128, seed=721, base=(0.56, 0.61, 0.66), wear=0.44, rust=0.03
    )
    mat_steel = pbr.make_pbr_textured_material(
        "FragBrushedSteel",
        steel_alb,
        bump_map=steel_bump,
        bump_strength=0.22,
        metallic=0.88,
        roughness=0.25,
        jpeg_quality=78,
    )

    # 5. Glowing crimson-red tactical fuse indicator LED/beacon collar (#FF3B1F)
    mat_beacon = _make_solid_material(
        bpy,
        "FragFuseBeacon",
        "#D9240C",
        roughness=0.14,
        metallic=0.0,
        emission_hex="#FF3B1F",
        emission_strength=2.4,
    )

    # --- A. Olive Cast-Iron Segmented Body + Upper Neck Boss ---
    bm_olive = bmesh.new()
    _build_pineapple_body(bm_olive)
    # Upper shoulder olive cap above the hazard band (z = 0.051 .. 0.068)
    _add_lathe_z(
        bm_olive,
        [
            (0.051, 0.050),
            (0.061, 0.040),
            (0.068, 0.0295),
        ],
        segments=16,
        cap_bottom=False,
        cap_top=True,
    )
    pbr.apply_cylindrical_uvs(bm_olive, axis="Z", scale_u=2.0, scale_v=1.8, z_min=-0.106, z_max=0.068)

    # --- B. Bold Yellow/Amber Hazard Band Collar on Upper Shoulder ---
    bm_hazard = bmesh.new()
    _add_lathe_z(
        bm_hazard,
        [
            (0.0265, 0.0565),
            (0.030, 0.0612),
            (0.043, 0.0562),
            (0.0525, 0.0492),
        ],
        segments=16,
        cap_bottom=False,
        cap_top=False,
    )
    pbr.apply_cylindrical_uvs(bm_hazard, axis="Z", scale_u=1.0, scale_v=1.0, z_min=0.0265, z_max=0.0525)

    # --- C. Glowing Tactical Fuse Beacon Collar + Top Status Lens ---
    bm_beacon = bmesh.new()
    _add_lathe_z(
        bm_beacon,
        [
            (0.0675, 0.0315),
            (0.0765, 0.0315),
        ],
        segments=14,
        cap_bottom=False,
        cap_top=False,
    )
    # Small glowing crimson-amber arming LED dome exposed on the -X top shoulder of the striker head
    _add_cylinder_between(
        bm_beacon,
        (-0.016, 0.0, 0.117),
        (-0.016, 0.0, 0.1225),
        0.0062,
        0.0046,
        segments=8,
        cap_ends=True,
    )
    pbr.apply_box_uvs(bm_beacon, scale=8.0)

    # --- D. Signature Bright Crimson Curved Safety Spoon Lever ---
    bm_spoon = bmesh.new()
    _build_safety_spoon(bm_spoon)
    pbr.apply_box_uvs(bm_spoon, scale=7.5)

    # --- E. Brushed Steel Fuze Hex Collar, Striker Head, Bottom Plug & Pull-Pin Ring ---
    bm_steel = bmesh.new()

    # Bottom threaded fill plug & recessed hex socket
    _add_lathe_z(
        bm_steel,
        [
            (-0.114, 0.017),
            (-0.111, 0.023),
            (-0.101, 0.025),
        ],
        segments=8,
        cap_bottom=True,
        cap_top=False,
    )
    _add_lathe_z(
        bm_steel,
        [
            (-0.1165, 0.011),
            (-0.1135, 0.012),
        ],
        segments=6,
        cap_bottom=True,
        cap_top=False,
    )
    # Upper machined 6-sided steel hex collar nut above the glowing beacon ring
    _add_lathe_z(
        bm_steel,
        [
            (0.076, 0.029),
            (0.078, 0.034),
            (0.088, 0.034),
            (0.090, 0.029),
        ],
        segments=6,
        cap_bottom=True,
        cap_top=True,
        angle_offset=math.pi / 6.0,
    )
    # Cylindrical machined fuze throat rising into striker housing
    _add_lathe_z(
        bm_steel,
        [
            (0.089, 0.0255),
            (0.098, 0.0255),
        ],
        segments=12,
        cap_bottom=False,
        cap_top=False,
    )
    # Striker spring bushing cap under spoon head
    _add_cylinder_between(
        bm_steel,
        (-0.004, 0.0, 0.116),
        (-0.004, 0.0, 0.1235),
        0.012,
        0.011,
        segments=8,
        cap_ends=False,
    )

    # 4 armored steel cage struts framing the glowing beacon collar
    for k in range(4):
        ang = math.pi * 0.25 + k * math.pi * 0.5
        rx = math.cos(ang) * 0.031
        ry = math.sin(ang) * 0.031
        _add_box(bm_steel, (0.0055, 0.0055, 0.012), (rx, ry, 0.072), (0.0, 0.0, ang))

    # Chunky M213-style beveled striker housing head
    _add_box(bm_steel, (0.056, 0.034, 0.022), (0.004, 0.0, 0.107), bevel=0.003)

    # Twin hinge ears on +X side & cross hinge pin for the safety spoon
    _add_box(bm_steel, (0.016, 0.006, 0.016), (0.034, -0.014, 0.111))
    _add_box(bm_steel, (0.016, 0.006, 0.016), (0.034, 0.014, 0.111))
    _add_cylinder_between(
        bm_steel,
        (0.037, -0.020, 0.112),
        (0.037, 0.020, 0.112),
        0.0038,
        0.0038,
        segments=6,
    )

    # Cotter split-pin barrel & retention eyelet on -X side of fuze head
    _add_cylinder_between(
        bm_steel,
        (-0.028, 0.0, 0.106),
        (0.006, 0.0, 0.106),
        0.0055,
        0.0055,
        segments=6,
    )
    # Bent split-pin retaining tabs protruding slightly on +Y/-Y of fuze collar
    _add_cylinder_between(
        bm_steel,
        (-0.010, -0.022, 0.106),
        (-0.010, 0.022, 0.106),
        0.0036,
        0.0036,
        segments=6,
    )

    # Large high-visibility steel pull-pin ring angled cleanly off the -X fuze neck
    _add_torus(
        bm_steel,
        major_r=0.033,
        minor_r=0.0042,
        major_segs=14,
        minor_segs=6,
        loc=(-0.056, -0.004, 0.095),
        rot=(math.radians(78.0), math.radians(22.0), math.radians(-12.0)),
    )
    # Small connecting clasp eyelet linking the pull-pin ring solidly to the fuze pin shaft
    _add_cylinder_between(
        bm_steel,
        (-0.023, -0.001, 0.106),
        (-0.033, -0.002, 0.103),
        0.0052,
        0.0045,
        segments=6,
    )
    pbr.apply_box_uvs(bm_steel, scale=7.5)

    # --- Combine into one crisp single-object multi-material mesh ---
    builder = MultiMatBMesh()
    builder.merge_bm(bm_olive, mat_olive, smooth=True)
    builder.merge_bm(bm_hazard, mat_hazard, smooth=True)
    builder.merge_bm(bm_beacon, mat_beacon, smooth=True)
    builder.merge_bm(bm_spoon, mat_spoon, smooth=True)
    builder.merge_bm(bm_steel, mat_steel, smooth=True)
    builder.build_object(bpy, "FragGrenade", smooth_angle_deg=42.0)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "frag-grenade")
    if variant != "frag-grenade":
        raise ValueError(f"Unknown frag_grenade variant: {variant!r}")
    build_frag_grenade(bpy)
