"""High-craft 1024px UV-PBR First-Person Tactical Forearms & Gloved Hands for Sludge Squad.

Replaces the simple smooth-cylinder / orange-tattoo forearm hands with:
  - Weathered 1024px UV-PBR olive-charcoal military ripstop combat sleeves (true crosshatch
    ripstop grid weave, normal-mapped cloth tension folds, rolled double-stitched cuffs, subtle
    Pacific Northwest mud/dust weathering — ZERO orange camo/tiger stripes!).
  - Worn matte dark-charcoal textured pebbled-leather & ballistic-mesh tactical gloves with
    stitched seam panels, ribbed finger flex joints, and molded 2x2 carbon-fiber knuckle guards.
  - Heavy woven dark-olive Velcro wrist straps with low-profile matte-gunmetal cinch hardware.
  - Natural weathered skin on exposed tactical thumb/index fingertip pads & subtle wrist peek.

Preserves exact HandRight & HandLeft pivots, grip cavities, and 0.56m max extent so every
weapon viewmodel (assault-rifle, holo-shotgun, vm-smg, vm-sniper, melee, offhand) aligns 1:1:
  - HandRight (trigger hand, Blender -X -> Babylon screen-RIGHT +X): pivot (-0.014, 0.018, -0.028)
  - HandLeft (support hand, Blender +X -> Babylon screen-LEFT -X):  pivot (+0.024, -0.222, 0.030)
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
# Procedural 1024px UV-PBR Texture Generators
# ---------------------------------------------------------------------------


def gen_ripstop_sleeve_maps(
    size: int = 1024,
    seed: int = 611,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """1024px weathered military olive-charcoal ripstop cloth with folds, stitched cuff, and mud."""
    yv = (np.arange(size, dtype=np.float32) / float(size))[:, None]
    xv = (np.arange(size, dtype=np.float32) / float(size))[None, :]
    yv = np.broadcast_to(yv, (size, size))
    xv = np.broadcast_to(xv, (size, size))

    n_macro = pbr.gen_fbm(size, seed, octaves=4, base_freq=4)
    n_mid = pbr.gen_fbm(size, seed + 1, octaves=4, base_freq=10)
    n_fine = pbr.gen_fbm(size, seed + 2, octaves=3, base_freq=28)
    n_mud = pbr.gen_fbm(size, seed + 3, octaves=4, base_freq=7)

    # Slight warp so ripstop grid follows organic fabric drape
    uw = xv + (n_macro - 0.5) * 0.014
    vw = yv + (n_mid - 0.5) * 0.012

    # Fine twill base + signature raised ripstop reinforcement grid squares
    twill = 0.5 + 0.5 * np.sin((uw * 190.0 + vw * 190.0) * math.pi)
    rip_u = np.exp(-(((np.sin(uw * 44.0 * math.pi)) / 0.14) ** 2)).astype(np.float32)
    rip_v = np.exp(-(((np.sin(vw * 36.0 * math.pi)) / 0.14) ** 2)).astype(np.float32)
    rip_grid = np.clip(np.maximum(rip_u, rip_v), 0.0, 1.0)

    # Diagonal cloth tension folds & elbow-bunched creases (v=0 near wrist cuff, v=1 near elbow)
    fold_a = np.sin((vw * 6.5 + np.sin(uw * 3.0 * math.pi) * 0.45 + (n_macro - 0.5) * 1.6) * 2.0 * math.pi)
    fold_b = np.sin((vw * 11.0 - uw * 2.5 + (n_mid - 0.5) * 1.3) * 2.0 * math.pi)
    folds = np.clip(0.52 + 0.28 * fold_a + 0.18 * fold_b, 0.0, 1.0)

    # Double-stitched rolled cuff seam near wrist (v ~ 0.10 & v ~ 0.16) + longitudinal sleeve seam
    cuff_seam = (
        np.exp(-(((yv - 0.095) / 0.011) ** 2)) + np.exp(-(((yv - 0.155) / 0.009) ** 2))
    ).astype(np.float32)
    cuff_stitch = (
        np.exp(-(((yv - 0.105) / 0.0045) ** 2)) * (np.sin(xv * 96.0 * math.pi) > 0.15).astype(np.float32)
    ).astype(np.float32)
    side_seam_dist = np.minimum(np.abs(xv - 0.24), np.abs(xv - 0.76))
    side_seam = np.exp(-((side_seam_dist / 0.008) ** 2)).astype(np.float32)

    # Muted dark olive-charcoal military fatigue palette (ZERO orange/camo stripes!)
    albedo = pbr._lerp_rgb(
        (0.145, 0.168, 0.140),
        (0.235, 0.262, 0.214),
        np.clip(n_macro * 0.65 + n_mid * 0.35, 0.0, 1.0),
    )
    # Subtle ripstop grid thread sheen contrast + twill micro-texture
    weave_mod = 0.90 + 0.10 * twill + 0.08 * rip_grid
    albedo = np.clip(albedo * weave_mod[..., None], 0.0, 1.0)

    # Crevice AO inside cloth folds & seam grooves
    fold_ao = np.clip((1.0 - folds) * 0.38 + cuff_seam * 0.36 + side_seam * 0.34, 0.0, 0.58)
    albedo = pbr._mix_rgb(albedo, (0.062, 0.070, 0.060), fold_ao)

    # Subtle weathered thread highlight on cuff stitching
    albedo = pbr._mix_rgb(albedo, (0.31, 0.33, 0.27), cuff_stitch * 0.62)

    # Field dust & Pacific Northwest mud splatters concentrated toward wrist cuff (v < 0.42)
    cuff_bias = pbr._smoothstep(0.55, 0.02, yv)
    mud_mask = pbr._smoothstep(0.56, 0.80, n_mud * 0.72 + n_fine * 0.28 + cuff_bias * 0.26)
    mud_col = pbr._lerp_rgb((0.12, 0.102, 0.080), (0.21, 0.180, 0.142), n_fine)
    albedo = pbr._mix_rgb(albedo, mud_col, mud_mask * 0.56)

    # Subtle pale dry dust on fold crests
    crest_dust = pbr._smoothstep(0.68, 0.94, folds * 0.7 + n_fine * 0.3) * 0.16
    albedo = pbr._mix_rgb(albedo, (0.32, 0.31, 0.27), crest_dust)

    # Matte ripstop roughness (0.83..0.96, slightly damper on mud spots)
    rough = np.clip(
        0.90 - rip_grid * 0.04 + (1.0 - folds) * 0.05 - mud_mask * 0.09 + (n_fine - 0.5) * 0.05,
        0.74,
        0.97,
    ).astype(np.float32)

    bump = np.clip(
        0.38
        + folds * 0.32
        + rip_grid * 0.16
        + twill * 0.06
        - cuff_seam * 0.22
        - side_seam * 0.18
        + cuff_stitch * 0.22
        + mud_mask * (n_fine - 0.4) * 0.08,
        0.0,
        1.0,
    ).astype(np.float32)

    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough[::2, ::2].copy(), bump


def gen_tactical_glove_maps(
    size: int = 1024,
    seed: int = 629,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """1024px worn matte dark-charcoal pebbled leather & ballistic nylon tactical glove PBR."""
    yv = (np.arange(size, dtype=np.float32) / float(size))[:, None]
    xv = (np.arange(size, dtype=np.float32) / float(size))[None, :]
    yv = np.broadcast_to(yv, (size, size))
    xv = np.broadcast_to(xv, (size, size))

    n_macro = pbr.gen_fbm(size, seed, octaves=4, base_freq=6)
    n_grain = pbr.gen_fbm(size, seed + 1, octaves=4, base_freq=34)
    n_pore = pbr.gen_fbm(size, seed + 2, octaves=3, base_freq=72)

    # Fine ballistic nylon micro-mesh + pebbled leather grain cells
    mesh_u = np.abs(np.sin(xv * 110.0 * math.pi))
    mesh_v = np.abs(np.sin(yv * 110.0 * math.pi))
    ballistic = np.maximum(mesh_u, mesh_v) ** 0.75
    pebble = np.clip(n_grain * 0.62 + n_pore * 0.38, 0.0, 1.0)

    # Reinforced panel seam lines & accordion finger flex ribs
    panel_seam = (
        np.exp(-(((np.abs(xv - 0.5) - 0.22) / 0.012) ** 2))
        + np.exp(-(((yv - 0.34) / 0.011) ** 2))
        + np.exp(-(((yv - 0.68) / 0.011) ** 2))
    ).astype(np.float32)
    stitch_ticks = (
        np.exp(-(((yv - 0.352) / 0.004) ** 2)) * (np.sin(xv * 84.0 * math.pi) > 0.2).astype(np.float32)
        + np.exp(-(((yv - 0.692) / 0.004) ** 2)) * (np.sin(xv * 84.0 * math.pi) > 0.2).astype(np.float32)
    ).astype(np.float32)
    flex_ribs = (0.5 + 0.5 * np.sin(yv * 38.0 * math.pi)) * pbr._smoothstep(0.36, 0.66, yv) * 0.45

    # Worn matte dark-charcoal leather & charcoal-slate ballistic cloth
    albedo = pbr._lerp_rgb(
        (0.095, 0.106, 0.118),
        (0.168, 0.184, 0.200),
        np.clip(n_macro * 0.55 + pebble * 0.45, 0.0, 1.0),
    )
    albedo = np.clip(albedo * (0.86 + 0.20 * ballistic + 0.12 * flex_ribs)[..., None], 0.0, 1.0)

    # Subtle dusty scuffing & suede edge wear along raised grain
    scuff = pbr._smoothstep(0.64, 0.88, n_macro * 0.6 + n_grain * 0.4) * 0.26
    albedo = pbr._mix_rgb(albedo, (0.28, 0.275, 0.265), scuff)
    albedo = pbr._mix_rgb(albedo, (0.045, 0.050, 0.056), np.clip(panel_seam * 0.65, 0.0, 0.72))
    albedo = pbr._mix_rgb(albedo, (0.26, 0.27, 0.28), np.clip(stitch_ticks * 0.58, 0.0, 0.7))

    # Realistic worn leather roughness (0.56..0.86: matte-satin worn leather, never glossy rubber)
    rough = np.clip(
        0.74 - pebble * 0.12 - scuff * 0.08 + panel_seam * 0.14 + (1.0 - ballistic) * 0.08,
        0.54,
        0.90,
    ).astype(np.float32)

    bump = np.clip(
        0.42
        + pebble * 0.22
        + ballistic * 0.14
        + flex_ribs * 0.18
        - panel_seam * 0.26
        + stitch_ticks * 0.20,
        0.0,
        1.0,
    ).astype(np.float32)

    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough[::2, ::2].copy(), bump


def gen_carbon_knuckle_maps(
    size: int = 512,
    seed: int = 647,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """512px molded 2x2 diagonal twill carbon-fiber knuckle shell with satin scuff wear."""
    yv = (np.arange(size, dtype=np.float32) / float(size))[:, None]
    xv = (np.arange(size, dtype=np.float32) / float(size))[None, :]
    yv = np.broadcast_to(yv, (size, size))
    xv = np.broadcast_to(xv, (size, size))

    n_wear = pbr.gen_fbm(size, seed, octaves=4, base_freq=8)
    n_micro = pbr.gen_fbm(size, seed + 1, octaves=3, base_freq=26)

    # 2x2 diagonal twill weave pattern
    cell_u = np.floor(xv * 48.0)
    cell_v = np.floor(yv * 48.0)
    twill_over = (((cell_u + cell_v) % 4.0) < 2.0).astype(np.float32)
    fiber_u = np.abs(np.sin(xv * 48.0 * math.pi)) ** 0.65
    fiber_v = np.abs(np.sin(yv * 48.0 * math.pi)) ** 0.65
    weave = twill_over * fiber_u + (1.0 - twill_over) * fiber_v

    albedo = pbr._lerp_rgb(
        (0.090, 0.102, 0.118),
        (0.205, 0.226, 0.252),
        np.clip(weave * 0.72 + n_wear * 0.28, 0.0, 1.0),
    )
    scuff = pbr._smoothstep(0.66, 0.88, n_wear * 0.65 + n_micro * 0.35) * 0.34
    albedo = pbr._mix_rgb(albedo, (0.34, 0.36, 0.38), scuff)

    rough = np.clip(0.42 + (1.0 - weave) * 0.12 + scuff * 0.22, 0.32, 0.72).astype(np.float32)
    bump = np.clip(0.38 + weave * 0.34 + (n_micro - 0.5) * 0.12, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough[::2, ::2].copy(), bump


def gen_velcro_strap_maps(
    size: int = 512,
    seed: int = 661,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """512px heavy woven olive-drab nylon webbing Velcro wrist strap with box-stitch bars."""
    yv = (np.arange(size, dtype=np.float32) / float(size))[:, None]
    xv = (np.arange(size, dtype=np.float32) / float(size))[None, :]
    yv = np.broadcast_to(yv, (size, size))
    xv = np.broadcast_to(xv, (size, size))

    n_macro = pbr.gen_fbm(size, seed, octaves=3, base_freq=6)
    n_fine = pbr.gen_fbm(size, seed + 1, octaves=3, base_freq=32)

    # Heavy horizontal herringbone nylon webbing ribs + border hem
    rib = 0.5 + 0.5 * np.sin(xv * 72.0 * math.pi + np.sin(yv * 18.0 * math.pi) * 0.6)
    edge_hem = (
        np.exp(-(((yv - 0.08) / 0.022) ** 2)) + np.exp(-(((yv - 0.92) / 0.022) ** 2))
    ).astype(np.float32)
    # Matte black Velcro fuzzy patch center strip
    velcro_zone = pbr._smoothstep(0.18, 0.24, yv) * pbr._smoothstep(0.82, 0.76, yv)

    albedo = pbr._lerp_rgb(
        (0.165, 0.190, 0.138),
        (0.245, 0.275, 0.200),
        np.clip(n_macro * 0.6 + rib * 0.4, 0.0, 1.0),
    )
    albedo = pbr._mix_rgb(albedo, (0.095, 0.102, 0.094), velcro_zone * 0.55)
    albedo = pbr._mix_rgb(albedo, (0.11, 0.125, 0.095), edge_hem * 0.45)

    rough = np.clip(0.84 + velcro_zone * 0.10 - rib * 0.05 + (n_fine - 0.5) * 0.06, 0.74, 0.97).astype(np.float32)
    bump = np.clip(0.40 + rib * 0.28 + edge_hem * 0.20 + (n_fine - 0.5) * 0.18, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough[::2, ::2].copy(), bump


def gen_weathered_skin_maps(
    size: int = 512,
    seed: int = 677,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """512px realistic weathered skin with fine pores & subtle grime (ZERO orange stripes!)."""
    n_macro = pbr.gen_fbm(size, seed, octaves=4, base_freq=5)
    n_mid = pbr.gen_fbm(size, seed + 1, octaves=3, base_freq=18)
    n_pore = pbr.gen_fbm(size, seed + 2, octaves=3, base_freq=54)

    albedo = pbr._lerp_rgb(
        (0.44, 0.31, 0.235),
        (0.60, 0.445, 0.355),
        np.clip(n_macro * 0.68 + n_mid * 0.32, 0.0, 1.0),
    )
    # Subtle natural knuckle/wrist grime & soot
    grime = pbr._smoothstep(0.60, 0.88, n_mid * 0.55 + n_pore * 0.45) * 0.24
    albedo = pbr._mix_rgb(albedo, (0.20, 0.16, 0.13), grime)

    rough = np.clip(0.64 + (1.0 - n_pore) * 0.10 + grime * 0.12, 0.56, 0.82).astype(np.float32)
    bump = np.clip(0.46 + (n_pore - 0.5) * 0.30 + (n_mid - 0.5) * 0.16, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough[::2, ::2].copy(), bump


# ---------------------------------------------------------------------------
# Geometry & UV Builders
# ---------------------------------------------------------------------------


def apply_aligned_cylindrical_uvs(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    *,
    scale_u: float = 1.0,
    scale_v: float = 1.0,
    up_hint: tuple[float, float, float] = (0.0, 0.0, 1.0),
) -> None:
    """Seamless cylindrical UVs along p0->p1 with bit-exact vertex coordinate restoration."""
    if not bm.verts:
        return
    v0 = Vector(p0)
    v1 = Vector(p1)
    delta = v1 - v0
    length = delta.length
    if length < 1e-6:
        pbr.apply_box_uvs(bm, scale=max(scale_u, scale_v))
        return

    z_axis = delta / length
    hint = Vector(up_hint)
    x_proj = hint - z_axis * hint.dot(z_axis)
    if x_proj.length < 1e-5:
        alt = Vector((1.0, 0.0, 0.0)) if abs(z_axis.x) < 0.9 else Vector((0.0, 1.0, 0.0))
        x_proj = alt - z_axis * alt.dot(z_axis)
    x_axis = x_proj.normalized()
    y_axis = z_axis.cross(x_axis).normalized()

    orig_coords = [v.co.copy() for v in bm.verts]
    for v in bm.verts:
        rel = v.co - v0
        v.co = Vector((rel.dot(x_axis), rel.dot(y_axis), rel.dot(z_axis) / length))

    pbr.apply_cylindrical_uvs(bm, axis="Z", scale_u=scale_u, scale_v=scale_v, z_min=0.0, z_max=1.0)

    for v, co in zip(bm.verts, orig_coords):
        v.co = co


class MultiMatBMesh:
    """Accumulates sub-meshes with per-face materials and UVs centered around an explicit local pivot."""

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
        pivot: tuple[float, float, float] = (0.0, 0.0, 0.0),
        smooth_angle_deg: float | None = 54.0,
    ) -> Any:
        pv = Vector(pivot)
        if pv.length_squared > 0.0:
            bmesh.ops.transform(self.bm, matrix=Matrix.Translation(-pv), verts=self.bm.verts)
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
        if len(mesh.polygons) > 0:
            mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        obj.location = pv
        return obj


def _merge_tmp(bm: bmesh.types.BMesh, tmp: bmesh.types.BMesh) -> None:
    tmp.verts.index_update()
    vmap = {v.index: bm.verts.new(v.co) for v in tmp.verts}
    for f in tmp.faces:
        try:
            bm.faces.new([vmap[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


def add_sculpted_box(
    bm: bmesh.types.BMesh,
    size: tuple[float, float, float],
    loc: tuple[float, float, float],
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    *,
    bevel: float = 0.008,
    bevel_segments: int = 2,
    taper_z: float = 0.0,
) -> None:
    """Ergonomic beveled organic block with optional palm/knuckle taper."""
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)), verts=tmp.verts
    )
    if abs(taper_z) > 1e-5:
        for v in tmp.verts:
            z_norm = (v.co.z / max(1e-5, size[2])) + 0.5
            s = 1.0 + taper_z * (z_norm - 0.5)
            v.co.x *= s
            v.co.y *= 1.0 + taper_z * 0.5 * (z_norm - 0.5)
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
    _merge_tmp(bm, tmp)


def add_organic_swept_tube(
    bm: bmesh.types.BMesh,
    points: list[tuple[float, float, float]],
    radii: list[float],
    *,
    segments: int = 14,
    aspect: float = 1.0,
    fold_amp: float = 0.0,
    fold_seed: float = 0.0,
    cap_start: bool = True,
    cap_end: bool = True,
) -> None:
    """Parallel-transport swept organic limb/cloth tube with elliptical cross-section & cloth folds."""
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
        # Keep start/end rings clean so cuff seams seat tightly without gaps
        fold_env = math.sin(frac * math.pi)
        ring: list[bmesh.types.BMVert] = []
        r = max(rad, 1e-5)
        for s in range(segments):
            ang = (2.0 * math.pi * s) / segments
            ripple = 0.0
            if fold_amp > 0.0:
                ripple = fold_amp * fold_env * (
                    0.55 * math.sin(ang * 3.0 + frac * 10.0 + fold_seed)
                    + 0.30 * math.cos(ang * 5.0 - frac * 14.0 + fold_seed * 1.7)
                    + 0.15 * math.sin(ang * 2.0 + frac * 6.0 - fold_seed * 0.9)
                )
            rx = r * (1.0 + ripple)
            ry = r * aspect * (1.0 + ripple * 0.85)
            offset = normal * (math.cos(ang) * rx) + binormal * (math.sin(ang) * ry)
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

    _merge_tmp(bm, tmp)


def add_finger_with_exposed_tip(
    bm_glove: bmesh.types.BMesh,
    bm_skin: bmesh.types.BMesh,
    pts: list[tuple[float, float, float]],
    rads: list[float],
    *,
    exposed_tip: bool = False,
    segments: int = 8,
) -> None:
    """Articulated finger with subtle joint swellings and optional exposed weathered skin fingertip."""
    if not exposed_tip or len(pts) < 3:
        add_organic_swept_tube(bm_glove, pts, rads, segments=segments, aspect=0.92)
        return

    # Gloved proximal + middle phalanx
    p0, p1, p2 = Vector(pts[0]), Vector(pts[1]), Vector(pts[2])
    cuff_pt = p1.lerp(p2, 0.36)
    glove_pts = [
        pts[0],
        tuple(p0.lerp(p1, 0.55)),
        pts[1],
        tuple(cuff_pt),
    ]
    glove_rads = [rads[0], rads[0] * 0.94, rads[1] * 1.06, rads[1] * 0.95]
    add_organic_swept_tube(bm_glove, glove_pts, glove_rads, segments=segments, aspect=0.92)

    # Exposed distal weathered skin fingertip pad
    skin_pts = [
        tuple(p1.lerp(p2, 0.28)),
        tuple(p1.lerp(p2, 0.72)),
        pts[2],
    ]
    skin_rads = [rads[1] * 0.84, rads[2] * 0.96, rads[2] * 0.72]
    add_organic_swept_tube(bm_skin, skin_pts, skin_rads, segments=segments, aspect=0.90)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    _ = params

    # 5 high-craft UV-PBR materials (all KTX2 auto-compressed, sized cleanly within <=3MB budget)
    slv_alb, slv_rough, slv_bump = gen_ripstop_sleeve_maps(size=1024, seed=611)
    mat_sleeve = pbr.make_pbr_textured_material(
        "HandsRipstopSleeve",
        slv_alb,
        roughness_map=slv_rough[::2, ::2].copy(),
        bump_map=slv_bump,
        bump_strength=0.46,
        metallic=0.0,
        roughness=0.88,
        jpeg_quality=82,
    )

    glv_alb, glv_rough, glv_bump = gen_tactical_glove_maps(size=512, seed=629)
    mat_glove = pbr.make_pbr_textured_material(
        "HandsTacticalGlove",
        glv_alb,
        roughness_map=glv_rough,
        bump_map=glv_bump,
        bump_strength=0.44,
        metallic=0.03,
        roughness=0.72,
        jpeg_quality=82,
    )

    knk_alb, knk_rough, knk_bump = gen_carbon_knuckle_maps(size=256, seed=647)
    mat_knuckle = pbr.make_pbr_textured_material(
        "HandsCarbonKnuckle",
        knk_alb,
        roughness_map=knk_rough,
        bump_map=knk_bump,
        bump_strength=0.36,
        metallic=0.26,
        roughness=0.44,
        jpeg_quality=80,
    )

    str_alb, _str_rough, str_bump = gen_velcro_strap_maps(size=256, seed=661)
    mat_strap = pbr.make_pbr_textured_material(
        "HandsVelcroStrap",
        str_alb,
        bump_map=str_bump,
        bump_strength=0.38,
        metallic=0.05,
        roughness=0.86,
        jpeg_quality=80,
    )

    skn_alb, _skn_rough, skn_bump = gen_weathered_skin_maps(size=256, seed=677)
    mat_skin = pbr.make_pbr_textured_material(
        "HandsWeatheredSkin",
        skn_alb,
        bump_map=skn_bump,
        bump_strength=0.24,
        metallic=0.0,
        roughness=0.68,
        jpeg_quality=80,
    )

    # ==========================================================================
    # 1. RIGHT TRIGGER HAND (Blender -X -> Babylon screen-RIGHT +X)
    #    Exact preserved pivot: (-0.014, 0.018, -0.028)
    # ==========================================================================
    bm_r_glove = bmesh.new()
    bm_r_knuckle = bmesh.new()
    bm_r_strap = bmesh.new()
    bm_r_skin = bmesh.new()
    bm_r_sleeve = bmesh.new()

    # Ergonomic sculpted palm & metacarpal pad
    add_sculpted_box(
        bm_r_glove,
        (0.044, 0.072, 0.076),
        (-0.014, 0.018, -0.028),
        (0.28, 0.0, 0.10),
        bevel=0.012,
        bevel_segments=2,
        taper_z=-0.10,
    )
    # Thenar thumb muscle pad bridging palm to thumb base
    add_sculpted_box(
        bm_r_glove,
        (0.028, 0.036, 0.032),
        (-0.002, 0.028, -0.010),
        (0.22, 0.12, 0.20),
        bevel=0.008,
        bevel_segments=2,
    )
    # Molded dorsal carbon-fiber knuckle shell + 4 contoured knuckle domes
    add_sculpted_box(
        bm_r_knuckle,
        (0.011, 0.052, 0.022),
        (-0.035, 0.010, -0.014),
        (0.28, 0.0, 0.10),
        bevel=0.004,
        bevel_segments=2,
    )
    for k_idx in range(4):
        kz = -0.004 - k_idx * 0.017
        ky = -0.005 + k_idx * 0.005
        add_sculpted_box(
            bm_r_knuckle,
            (0.013, 0.013, 0.013),
            (-0.036, ky, kz),
            (0.28, 0.0, 0.10),
            bevel=0.004,
            bevel_segments=2,
        )

    # Trigger finger (with exposed weathered skin fingertip pad for trigger tactile feel!)
    add_finger_with_exposed_tip(
        bm_r_glove,
        bm_r_skin,
        [(-0.024, -0.008, -0.002), (-0.022, -0.032, 0.002), (-0.008, -0.042, 0.002)],
        [0.010, 0.009, 0.0075],
        exposed_tip=True,
        segments=8,
    )
    # 3 curled pistol-grip fingers (exact grip cavity preserved for Bat & firearms!)
    for idx in range(3):
        fz = -0.022 - idx * 0.021
        fy = 0.000 + idx * 0.008
        add_finger_with_exposed_tip(
            bm_r_glove,
            bm_r_skin,
            [(-0.028, fy, fz), (-0.012, fy - 0.024, fz - 0.004), (0.016, fy - 0.020, fz - 0.004)],
            [0.010, 0.0095, 0.008],
            exposed_tip=False,
            segments=8,
        )
    # Articulated thumb with exposed weathered skin tip
    add_finger_with_exposed_tip(
        bm_r_glove,
        bm_r_skin,
        [(-0.006, 0.034, -0.004), (0.018, 0.022, 0.010), (0.024, 0.000, 0.016)],
        [0.012, 0.0105, 0.0085],
        exposed_tip=True,
        segments=8,
    )

    # Glove wrist cuff + heavy olive Velcro wrist strap + low-profile matte-carbon cinch clasp
    add_organic_swept_tube(
        bm_r_glove,
        [(-0.024, 0.044, -0.046), (-0.034, 0.066, -0.057), (-0.043, 0.088, -0.068)],
        [0.033, 0.0355, 0.034],
        segments=14,
        aspect=0.90,
    )
    add_organic_swept_tube(
        bm_r_strap,
        [(-0.033, 0.065, -0.056), (-0.038, 0.076, -0.062), (-0.044, 0.089, -0.068)],
        [0.0365, 0.0385, 0.0365],
        segments=14,
        aspect=0.90,
    )
    add_sculpted_box(
        bm_r_knuckle,
        (0.008, 0.017, 0.020),
        (-0.068, 0.077, -0.062),
        (0.32, 0.0, 0.35),
        bevel=0.002,
        bevel_segments=1,
    )

    # Subtle 1.2cm weathered skin peek between glove cuff and military ripstop sleeve
    add_organic_swept_tube(
        bm_r_skin,
        [(-0.042, 0.084, -0.066), (-0.047, 0.097, -0.072), (-0.051, 0.109, -0.078)],
        [0.032, 0.0335, 0.0345],
        segments=14,
        aspect=0.90,
    )

    # FULL weathered olive-charcoal military ripstop combat jacket sleeve extending right to the wrist!
    # Preserves exact rear endpoint (-0.104, 0.275, -0.150) & max extent (0.56m)!
    add_organic_swept_tube(
        bm_r_sleeve,
        [
            (-0.048, 0.100, -0.074),
            (-0.051, 0.108, -0.078),
            (-0.056, 0.122, -0.084),
            (-0.062, 0.140, -0.092),
            (-0.069, 0.162, -0.102),
            (-0.076, 0.184, -0.112),
            (-0.084, 0.208, -0.123),
            (-0.092, 0.236, -0.134),
            (-0.099, 0.260, -0.144),
            (-0.104, 0.275, -0.150),
        ],
        [0.036, 0.045, 0.0475, 0.044, 0.049, 0.052, 0.0495, 0.0515, 0.049, 0.045],
        segments=16,
        aspect=0.92,
        fold_amp=0.075,
        fold_seed=1.3,
    )

    apply_aligned_cylindrical_uvs(
        bm_r_strap, (-0.033, 0.065, -0.056), (-0.044, 0.089, -0.068), scale_u=2.0, scale_v=1.0
    )
    apply_aligned_cylindrical_uvs(
        bm_r_skin, (-0.042, 0.084, -0.066), (-0.051, 0.109, -0.078), scale_u=1.2, scale_v=0.8
    )
    apply_aligned_cylindrical_uvs(
        bm_r_sleeve, (-0.048, 0.100, -0.074), (-0.104, 0.275, -0.150), scale_u=1.35, scale_v=1.15
    )

    hand_right = MultiMatBMesh()
    hand_right.merge_bm(bm_r_glove, mat_glove, smooth=True, uv_scale=6.5)
    hand_right.merge_bm(bm_r_knuckle, mat_knuckle, smooth=True, uv_scale=8.0)
    hand_right.merge_bm(bm_r_strap, mat_strap, smooth=True)
    hand_right.merge_bm(bm_r_skin, mat_skin, smooth=True, uv_scale=7.0)
    hand_right.merge_bm(bm_r_sleeve, mat_sleeve, smooth=True)
    hand_right.build_object(
        bpy, "HandRight", pivot=(-0.014, 0.018, -0.028), smooth_angle_deg=56.0
    )

    # ==========================================================================
    # 2. LEFT SUPPORT HAND (Blender +X -> Babylon screen-LEFT -X)
    #    This forearm is prominently visible in 5 of 7 hero shots!
    #    Exact preserved pivot: (+0.024, -0.222, 0.030)
    # ==========================================================================
    bm_l_glove = bmesh.new()
    bm_l_knuckle = bmesh.new()
    bm_l_strap = bmesh.new()
    bm_l_skin = bmesh.new()
    bm_l_sleeve = bmesh.new()

    # Contoured left C-clamp support palm
    add_sculpted_box(
        bm_l_glove,
        (0.048, 0.074, 0.066),
        (0.024, -0.222, 0.030),
        (0.12, 0.25, -0.18),
        bevel=0.012,
        bevel_segments=2,
        taper_z=-0.08,
    )
    add_sculpted_box(
        bm_l_glove,
        (0.026, 0.036, 0.028),
        (0.028, -0.202, 0.044),
        (0.14, 0.20, -0.16),
        bevel=0.008,
        bevel_segments=2,
    )
    # Molded dorsal carbon-fiber knuckle shell + 4 contoured knuckle domes
    add_sculpted_box(
        bm_l_knuckle,
        (0.011, 0.056, 0.022),
        (0.045, -0.226, 0.036),
        (0.12, 0.25, -0.18),
        bevel=0.004,
        bevel_segments=2,
    )
    for k_idx in range(4):
        ky = -0.200 - k_idx * 0.017
        add_sculpted_box(
            bm_l_knuckle,
            (0.013, 0.013, 0.014),
            (0.048, ky, 0.034),
            (0.12, 0.25, -0.18),
            bevel=0.004,
            bevel_segments=2,
        )

    # 4 curled handguard support fingers (index has exposed skin pad for tactile weapon rail feel)
    for idx in range(4):
        fy = -0.198 - idx * 0.018
        add_finger_with_exposed_tip(
            bm_l_glove,
            bm_l_skin,
            [(0.032, fy, 0.018), (-0.002, fy - 0.004, 0.010), (-0.030, fy - 0.004, 0.028)],
            [0.010, 0.0092, 0.008],
            exposed_tip=(idx == 0),
            segments=8,
        )
    # C-clamp left thumb resting over forend rail with exposed weathered skin fingertip
    add_finger_with_exposed_tip(
        bm_l_glove,
        bm_l_skin,
        [(0.034, -0.194, 0.046), (0.034, -0.228, 0.068), (0.026, -0.258, 0.076)],
        [0.0125, 0.011, 0.009],
        exposed_tip=True,
        segments=8,
    )

    # Glove wrist cuff + heavy olive Velcro wrist strap + low-profile matte-carbon field watch bezel
    add_organic_swept_tube(
        bm_l_glove,
        [(0.044, -0.192, 0.014), (0.059, -0.169, 0.000), (0.074, -0.146, -0.014)],
        [0.033, 0.0355, 0.034],
        segments=14,
        aspect=0.90,
    )
    add_organic_swept_tube(
        bm_l_strap,
        [(0.059, -0.168, -0.001), (0.067, -0.155, -0.009), (0.076, -0.141, -0.017)],
        [0.0365, 0.039, 0.037],
        segments=14,
        aspect=0.90,
    )
    # Sleek, low-profile matte carbon tactical watch case hugging the strap (NO bulky grey octagon!)
    add_sculpted_box(
        bm_l_knuckle,
        (0.024, 0.024, 0.008),
        (0.068, -0.155, 0.026),
        (0.45, 0.34, -0.25),
        bevel=0.003,
        bevel_segments=2,
    )

    # Subtle 1.2cm weathered skin peek right at wrist joint
    add_organic_swept_tube(
        bm_l_skin,
        [(0.072, -0.148, -0.014), (0.079, -0.137, -0.021), (0.086, -0.126, -0.028)],
        [0.0325, 0.034, 0.035],
        segments=14,
        aspect=0.90,
    )

    # FULL weathered olive-charcoal military ripstop combat jacket sleeve extending right to the wrist!
    # Replaces the cartoonish orange-tattoo forearm seen in 5 of 7 screenshots!
    # Preserves exact rear endpoint (0.210, 0.072, -0.148) & max extent (0.56m)!
    add_organic_swept_tube(
        bm_l_sleeve,
        [
            (0.081, -0.134, -0.023),
            (0.086, -0.126, -0.028),
            (0.095, -0.112, -0.037),
            (0.107, -0.093, -0.049),
            (0.122, -0.070, -0.063),
            (0.138, -0.044, -0.079),
            (0.156, -0.016, -0.096),
            (0.175, 0.015, -0.115),
            (0.194, 0.046, -0.133),
            (0.210, 0.072, -0.148),
        ],
        [0.0365, 0.0455, 0.0485, 0.045, 0.0505, 0.0535, 0.0505, 0.053, 0.050, 0.046],
        segments=16,
        aspect=0.92,
        fold_amp=0.082,
        fold_seed=3.7,
    )

    apply_aligned_cylindrical_uvs(
        bm_l_strap, (0.059, -0.168, -0.001), (0.076, -0.141, -0.017), scale_u=2.0, scale_v=1.0
    )
    apply_aligned_cylindrical_uvs(
        bm_l_skin, (0.072, -0.148, -0.014), (0.086, -0.126, -0.028), scale_u=1.2, scale_v=0.8
    )
    apply_aligned_cylindrical_uvs(
        bm_l_sleeve, (0.081, -0.134, -0.023), (0.210, 0.072, -0.148), scale_u=1.35, scale_v=1.15
    )

    hand_left = MultiMatBMesh()
    hand_left.merge_bm(bm_l_glove, mat_glove, smooth=True, uv_scale=6.5)
    hand_left.merge_bm(bm_l_knuckle, mat_knuckle, smooth=True, uv_scale=8.0)
    hand_left.merge_bm(bm_l_strap, mat_strap, smooth=True)
    hand_left.merge_bm(bm_l_skin, mat_skin, smooth=True, uv_scale=7.0)
    hand_left.merge_bm(bm_l_sleeve, mat_sleeve, smooth=True)
    hand_left.build_object(
        bpy, "HandLeft", pivot=(0.024, -0.222, 0.030), smooth_angle_deg=56.0
    )
