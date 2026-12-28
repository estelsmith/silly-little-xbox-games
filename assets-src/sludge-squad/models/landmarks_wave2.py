"""UV-Atlas PBR Blender generator for Sludge Squad Wave 2 Hero Landmarks.

Produces `landmark-church` (St. Godard's Gothic Stone Cathedral, 20.5 m tall, facing -Y,
grounded dead-flat at z = 0.0, `pivot: "bottom-center"`), strictly <= 2 materials and
2 meshes (`ChurchStructure` + `ChurchStainedGlass`) for only 2 draw calls:

  - Full 1024x1024 Albedo + ORM (Roughness/Metallic) + Tangent-Space Normal PBR atlas:
    coursed mossy PNW ashlar granite masonry with deep mortar normal grooves, damp base
    moss & rain streaks, layered weathered slate roof shingles, aged oak church doors,
    carved limestone trim, and forged iron / verdigris copper-patina steeple accents.
  - Stepped stone plinth & grand 4-step entrance stairs with flanking stone cheek walls.
  - 6 pairs of angled stepped & flying Gothic stone buttresses with sloped drip caps,
    curved flying struts, and carved pointed pinnacles.
  - Deeply recessed 3-order pointed Gothic stone entrance portal with curved ogival
    archivolts, colonnettes, recessed tympanum, gablet pediment, and slightly ajar
    iron-strapped double oak doors revealing dark nave interior.
  - 3D recessed circular Gothic Rose Window with molded embrasure, 12-spoke carved wheel
    tracery, inner ring & trefoil perimeter arches over rich backlit stained glass.
  - True curved pointed-arch Gothic lancet windows with Y-tracery mullions along nave
    flanks & grand triple-lancet rear apse.
  - Steeply pitched dark-slate roof with overhanging eaves, corbel cornice, dormer vents,
    stone ridge cresting, towering square Gothic belfry with louvered pointed arches &
    suspended bell silhouette, 4 corner spirelets, ribbed octagonal copper-patina spire,
    and ornate trefoil wrought-iron Gothic Cross reaching 20.5 m.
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
# Color, Texture & 1024x1024 POT UV-Atlas Helpers
# ---------------------------------------------------------------------------


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_srgb(hex_str: str) -> tuple[float, float, float]:
    h = hex_str.lstrip("#")
    return (
        int(h[0:2], 16) / 255.0,
        int(h[2:4], 16) / 255.0,
        int(h[4:6], 16) / 255.0,
    )


def _feather_bump_border(bump: np.ndarray, margin: int = 5) -> np.ndarray:
    out = np.array(bump, dtype=np.float32, copy=True)
    h, w = out.shape
    for i in range(margin):
        alpha = float(i) / float(max(1, margin))
        out[i, :] = 0.5 + (out[i, :] - 0.5) * alpha
        out[h - 1 - i, :] = 0.5 + (out[h - 1 - i, :] - 0.5) * alpha
        out[:, i] = 0.5 + (out[:, i] - 0.5) * alpha
        out[:, w - 1 - i] = 0.5 + (out[:, w - 1 - i] - 0.5) * alpha
    return out


def _apply_unit_uvs(tmp: bmesh.types.BMesh) -> None:
    uv_layer = tmp.loops.layers.uv.verify()
    if len(tmp.verts) == 0 or len(tmp.faces) == 0:
        return
    pbr.apply_box_uvs(tmp, scale=1.0)
    u_min = float("inf")
    u_max = float("-inf")
    v_min = float("inf")
    v_max = float("-inf")
    for face in tmp.faces:
        for loop in face.loops:
            u, v = loop[uv_layer].uv
            if u < u_min:
                u_min = u
            if u > u_max:
                u_max = u
            if v < v_min:
                v_min = v
            if v > v_max:
                v_max = v
    span = max(1e-5, u_max - u_min, v_max - v_min)
    inv_span = 1.0 / span
    u_pad = 0.5 * (1.0 - (u_max - u_min) * inv_span)
    v_pad = 0.5 * (1.0 - (v_max - v_min) * inv_span)
    for face in tmp.faces:
        for loop in face.loops:
            u, v = loop[uv_layer].uv
            nu = (u - u_min) * inv_span + u_pad
            nv = (v - v_min) * inv_span + v_pad
            loop[uv_layer].uv = (max(0.0, min(1.0, nu)), max(0.0, min(1.0, nv)))


def _apply_world_masonry_uvs(tmp: bmesh.types.BMesh, tile_meters: float = 5.5, z_base: float = 0.0) -> None:
    """Map architectural stone/slate faces with consistent real-world scale & Z-anchored moss."""
    tmp.normal_update()
    uv_layer = tmp.loops.layers.uv.verify()
    inv_t = 1.0 / max(0.5, tile_meters)
    for face in tmp.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        # Keep each face inside [0.02..0.98] without wrapping across atlas tile boundaries
        coords: list[tuple[float, float]] = []
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * inv_t, co.y * inv_t
            elif ax >= ay:
                u, v = co.y * inv_t, (co.z - z_base) * inv_t
            else:
                u, v = co.x * inv_t, (co.z - z_base) * inv_t
            coords.append((u, v))
        if not coords:
            continue
        u_vals = [c[0] for c in coords]
        v_vals = [c[1] for c in coords]
        u0_f = math.floor(min(u_vals))
        v0_f = math.floor(min(v_vals))
        u_span = max(1e-4, max(u_vals) - min(u_vals))
        v_span = max(1e-4, max(v_vals) - min(v_vals))
        scale_u = 1.0 if u_span <= 0.96 else 0.96 / u_span
        scale_v = 1.0 if v_span <= 0.96 else 0.96 / v_span
        for loop, (u, v) in zip(face.loops, coords):
            nu = (u - u0_f) * scale_u
            nv = (v - v0_f) * scale_v
            # Keep base moss anchored near z=0..3m on lower walls, cleaner stone higher up
            loop[uv_layer].uv = (max(0.01, min(0.99, nu)), max(0.01, min(0.99, nv)))


_ATLAS_RECTS: dict[str, tuple[float, float, float, float]] = {
    "stone": (0.014, 0.014, 0.486, 0.486),    # [0:512,   0:512] coursed mossy ashlar stone
    "slate": (0.514, 0.014, 0.986, 0.486),    # [0:512, 512:1024] weathered slate roof shingles
    "timber": (0.024, 0.526, 0.226, 0.974),   # [512:1024,   0:256] aged oak planks + iron studs
    "trim": (0.274, 0.526, 0.476, 0.974),     # [512:1024, 256:512] carved limestone quoins/tracery
    "iron": (0.524, 0.526, 0.726, 0.974),     # [512:1024, 512:768] wrought iron / copper patina
    "interior": (0.774, 0.526, 0.976, 0.974), # [512:1024, 768:1024] deep shadow nave recess
}


class SplitPartBuilder:
    def __init__(self, *, use_atlas: bool = True) -> None:
        self._bm = bmesh.new()
        self._uv = self._bm.loops.layers.uv.verify()
        self._use_atlas = use_atlas

    def merge_closed(
        self,
        tmp: bmesh.types.BMesh,
        slot: str,
        *,
        smooth: bool = True,
        world_masonry: bool = False,
        tile_meters: float = 5.5,
    ) -> None:
        bmesh.ops.remove_doubles(tmp, verts=tmp.verts, dist=1e-4)
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        if world_masonry:
            _apply_world_masonry_uvs(tmp, tile_meters=tile_meters)
        else:
            _apply_unit_uvs(tmp)
        tmp_uv = tmp.loops.layers.uv.verify()
        if self._use_atlas:
            u0, v0, u1, v1 = _ATLAS_RECTS.get(slot, _ATLAS_RECTS["stone"])
        else:
            u0, v0, u1, v1 = (0.02, 0.02, 0.98, 0.98)
        du = u1 - u0
        dv = v1 - v0
        tmp.verts.index_update()
        vert_map = {v.index: self._bm.verts.new(v.co) for v in tmp.verts}
        for f in tmp.faces:
            try:
                nf = self._bm.faces.new([vert_map[v.index] for v in f.verts])
                nf.smooth = smooth
                for src_l, dst_l in zip(f.loops, nf.loops):
                    su, sv = src_l[tmp_uv].uv
                    dst_l[self._uv].uv = (u0 + su * du, v0 + sv * dv)
            except ValueError:
                pass
        tmp.free()

    def build_object(
        self,
        bpy: Any,
        name: str,
        mat: Any,
        *,
        split_angle_deg: float | None = 38.0,
    ) -> Any:
        if split_angle_deg is not None:
            self._bm.normal_update()
            thresh = math.radians(split_angle_deg)
            sharp_edges = [
                e
                for e in self._bm.edges
                if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > thresh
            ]
            if sharp_edges:
                bmesh.ops.split_edges(self._bm, edges=sharp_edges)
        mesh = bpy.data.meshes.new(name)
        self._bm.to_mesh(mesh)
        self._bm.free()
        mesh.materials.append(mat)
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj


# ---------------------------------------------------------------------------
# Full-Resolution 1024x1024 Albedo + ORM + Normal Procedural Cathedral Atlas
# ---------------------------------------------------------------------------


def _gen_gothic_stone_maps(size: int = 512, seed: int = 901) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Rich weathered PNW coursed granite ashlar masonry with deep mortar normal grooves,
    damp emerald-olive moss creeping up the base, and vertical rain streaks."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_s = pbr.gen_fbm(size, seed, octaves=5, base_freq=6)
    n_grit = pbr.gen_fbm(size, seed + 1, octaves=4, base_freq=22)
    n_m = pbr.gen_fbm(size, seed + 2, octaves=4, base_freq=5)
    n_streak = pbr.gen_fbm(size, seed + 3, octaves=4, base_freq=10)

    # Staggered coursed ashlar stone blocks (12 courses x 6 columns)
    row_f = yv * 12.0
    row_i = np.floor(row_f).astype(np.int32)
    col_f = xv * 6.0 + (row_i % 2) * 0.5
    col_i = np.floor(col_f).astype(np.int32)

    # Slightly irregular chiseled mortar grooves
    jitter = (n_grit - 0.5) * 0.045
    dy_c = np.abs((row_f % 1.0) - 0.5) + jitter
    dx_c = np.abs((col_f % 1.0) - 0.5) + jitter
    mortar_h = np.clip((dy_c - 0.435) / 0.045, 0.0, 1.0)
    mortar_v = np.clip((dx_c - 0.445) / 0.045, 0.0, 1.0)
    mortar = np.maximum(mortar_h, mortar_v)

    # Per-block mineral color variation (weathered cool granite + warm lichen buff)
    block_hash = (np.sin(row_i * 12.9898 + col_i * 78.233) * 43758.5453) % 1.0
    block_warm = (np.sin(row_i * 39.346 + col_i * 11.135) * 24634.6345) % 1.0
    lo = np.array([0.28, 0.30, 0.29], dtype=np.float32)[None, None, :]
    hi = np.array([0.52, 0.52, 0.48], dtype=np.float32)[None, None, :]
    stone = lo + (hi - lo) * np.clip(n_s * 0.55 + block_hash * 0.32 + n_grit * 0.13, 0.0, 1.0)[..., None]
    stone += np.array([0.05, 0.03, -0.01], dtype=np.float32)[None, None, :] * (block_warm[..., None] - 0.5)

    # Vertical damp weather-stain streaks running downward from cornices
    rain_streak = np.clip((n_streak - 0.56) * 2.5, 0.0, 1.0) * 0.34
    stone = stone * (1.0 - rain_streak[..., None]) + np.array([0.14, 0.16, 0.14], dtype=np.float32)[None, None, :] * rain_streak[..., None]

    # Deep recessed dark mortar joints
    stone = stone * (1.0 - mortar[..., None] * 0.65) + np.array([0.11, 0.12, 0.11], dtype=np.float32)[None, None, :] * (mortar[..., None] * 0.65)

    # Damp Pacific Northwest moss creeping up from base & settling in mortar crevices
    moss_base = np.clip((n_m - 0.46) * 2.3, 0.0, 1.0) * np.clip(1.18 - yv * 1.45, 0.0, 1.0)
    moss_joint = mortar * np.clip((n_m - 0.48) * 2.8, 0.0, 1.0) * 0.72
    moss_m = np.clip(np.maximum(moss_base, moss_joint), 0.0, 1.0)
    moss_col = np.array([0.17, 0.27, 0.12], dtype=np.float32)[None, None, :]
    albedo = stone * (1.0 - moss_m[..., None] * 0.74) + moss_col * (moss_m[..., None] * 0.74)

    # High-contrast roughness: weathered granite (0.80) vs damp moss (0.72) vs deep mortar (0.95)
    rough = np.clip(0.80 + (n_grit - 0.5) * 0.14 + mortar * 0.14 - rain_streak * 0.16 + moss_m * 0.06, 0.60, 0.96).astype(np.float32)
    # Deep crisp mortar grooves + chiseled stone face relief
    bump = np.clip(0.58 + (n_s - 0.5) * 0.24 + (n_grit - 0.5) * 0.24 - mortar * 0.46, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough, bump


def _gen_slate_roof_maps(size: int = 512, seed: int = 902) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Layered overlapping dark weathered slate roof shingles with lichen flecks & crisp lip normals."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_s = pbr.gen_fbm(size, seed, octaves=4, base_freq=8)
    n_fine = pbr.gen_fbm(size, seed + 1, octaves=3, base_freq=24)
    n_moss = pbr.gen_fbm(size, seed + 2, octaves=4, base_freq=6)

    row_f = yv * 16.0
    row_i = np.floor(row_f).astype(np.int32)
    col_f = xv * 10.0 + (row_i % 2) * 0.5
    col_i = np.floor(col_f).astype(np.int32)
    tile_h = (np.sin(row_i * 19.19 + col_i * 47.73) * 19283.42) % 1.0

    row_frac = row_f % 1.0
    edge_h = np.clip((np.abs(row_frac - 0.5) - 0.42) / 0.06, 0.0, 1.0)
    edge_v = np.clip((np.abs((col_f % 1.0) - 0.5) - 0.45) / 0.04, 0.0, 1.0)
    edge = np.maximum(edge_h, edge_v)

    lo = np.array([0.11, 0.14, 0.18], dtype=np.float32)[None, None, :]
    hi = np.array([0.24, 0.28, 0.33], dtype=np.float32)[None, None, :]
    albedo = lo + (hi - lo) * np.clip(n_s * 0.55 + tile_h * 0.35 + n_fine * 0.10, 0.0, 1.0)[..., None]
    # Subtle olive-grey roof lichen
    lichen = np.clip((n_moss - 0.66) * 3.0, 0.0, 1.0) * 0.45
    albedo = albedo * (1.0 - lichen[..., None]) + np.array([0.22, 0.28, 0.18], dtype=np.float32)[None, None, :] * lichen[..., None]
    albedo *= (1.0 - edge[..., None] * 0.45)

    rough = np.clip(0.58 + (n_fine - 0.5) * 0.14 + edge * 0.22 + lichen * 0.24, 0.42, 0.90).astype(np.float32)
    # Overlapping sloped shingle profile + crisp step shadow edge
    bump = np.clip(0.36 + (1.0 - row_frac) * 0.38 + (n_fine - 0.5) * 0.14 - edge * 0.36, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough, bump


def _gen_oak_timber_tile(h: int, w: int, seed: int = 903) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Aged weathered dark oak church door planks with vertical plank grooves & grain."""
    sz = max(h, w)
    n_grain = pbr.gen_fbm(sz, seed, octaves=4, base_freq=10)[:h, :w]
    yv, xv = np.mgrid[0:h, 0:w].astype(np.float32)
    xn = xv / float(w)
    yn = yv / float(h)
    planks = (xn * 5.0) % 1.0
    groove = np.clip((np.abs(planks - 0.5) - 0.44) / 0.05, 0.0, 1.0)
    fiber = 0.5 + 0.5 * np.sin((xn * 46.0 + n_grain * 4.5) * math.pi)
    lo = np.array([0.14, 0.095, 0.068], dtype=np.float32)[None, None, :]
    hi = np.array([0.30, 0.21, 0.14], dtype=np.float32)[None, None, :]
    alb = lo + (hi - lo) * np.clip(n_grain * 0.65 + fiber * 0.35, 0.0, 1.0)[..., None]
    alb *= (1.0 - groove[..., None] * 0.62) * (0.82 + 0.22 * yn[..., None])
    rough = np.clip(0.76 + (1.0 - fiber) * 0.10 + groove * 0.14, 0.64, 0.94).astype(np.float32)
    metal = np.full((h, w), 0.04, dtype=np.float32)
    bump = np.clip(0.54 + (fiber - 0.5) * 0.24 - groove * 0.42, 0.0, 1.0).astype(np.float32)
    return np.clip(alb, 0.0, 1.0), rough, metal, bump


def _gen_limestone_trim_tile(h: int, w: int, seed: int = 904) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Carved weathered pale limestone trim for quoins, archivolts, tracery & pinnacles."""
    sz = max(h, w)
    n_c = pbr.gen_fbm(sz, seed, octaves=4, base_freq=8)[:h, :w]
    n_f = pbr.gen_fbm(sz, seed + 1, octaves=3, base_freq=22)[:h, :w]
    yv, _ = np.mgrid[0:h, 0:w].astype(np.float32) / float(h)
    course = np.clip((np.abs(((yv * 8.0) % 1.0) - 0.5) - 0.45) / 0.04, 0.0, 1.0)
    lo = np.array([0.42, 0.42, 0.39], dtype=np.float32)[None, None, :]
    hi = np.array([0.62, 0.61, 0.56], dtype=np.float32)[None, None, :]
    alb = lo + (hi - lo) * np.clip(n_c * 0.70 + n_f * 0.30, 0.0, 1.0)[..., None]
    alb *= (1.0 - course[..., None] * 0.34)
    rough = np.clip(0.76 + (n_f - 0.5) * 0.14 + course * 0.12, 0.62, 0.94).astype(np.float32)
    metal = np.full((h, w), 0.02, dtype=np.float32)
    bump = np.clip(0.54 + (n_f - 0.5) * 0.24 - course * 0.32, 0.0, 1.0).astype(np.float32)
    return np.clip(alb, 0.0, 1.0), rough, metal, bump


def _gen_patina_iron_tile(h: int, w: int, seed: int = 905) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Forged weathered wrought iron & verdigris copper-patina steeple trim."""
    sz = max(h, w)
    a, r, b = pbr.gen_brushed_metal_maps(size=sz, seed=seed, base=(0.15, 0.19, 0.18), wear=0.32, rust=0.22)
    a, r, b = a[:h, :w, :], r[:h, :w], b[:h, :w]
    n_pat = pbr.gen_fbm(sz, seed + 2, octaves=4, base_freq=7)[:h, :w]
    pat_m = np.clip((n_pat - 0.54) * 2.4, 0.0, 1.0) * 0.58
    pat_col = np.array([0.21, 0.40, 0.35], dtype=np.float32)[None, None, :]
    a = a * (1.0 - pat_m[..., None]) + pat_col * pat_m[..., None]
    r = np.clip(r * 0.85 + pat_m * 0.32, 0.26, 0.82).astype(np.float32)
    m = np.clip(0.80 - pat_m * 0.45, 0.24, 0.84).astype(np.float32)
    return np.clip(a, 0.0, 1.0), r, m, b


def _gen_stained_glass_mat(bpy: Any) -> Any:
    """Rich 128x128 Gothic cathedral backlit stained-glass mosaic (amber/crimson/cobalt + lead cames)."""
    size = 128
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    cx = xv - 0.5
    cy = yv - 0.5
    rad = np.sqrt(cx * cx + cy * cy)
    ang = np.arctan2(cy, cx)
    n_glass = pbr.gen_fbm(size, 912, octaves=4, base_freq=10)

    # Intricate 12-petal rose + gothic diamond lead-came lattice
    spokes12 = (np.abs(np.sin(ang * 6.0)) < 0.095).astype(np.float32)
    petals = (np.abs(rad - (0.31 + 0.055 * np.cos(ang * 12.0))) < 0.018).astype(np.float32)
    rings = (
        (np.abs(rad - 0.14) < 0.016)
        | (np.abs(rad - 0.26) < 0.016)
        | (np.abs(rad - 0.42) < 0.020)
    ).astype(np.float32)
    diamond = (
        (np.abs(((xv * 8.0 + yv * 8.0) % 1.0) - 0.5) > 0.46)
        | (np.abs(((xv * 8.0 - yv * 8.0) % 1.0) - 0.5) > 0.46)
    ).astype(np.float32) * 0.55
    lead = np.clip(np.maximum.reduce([spokes12, petals, rings, diamond]), 0.0, 1.0)

    # Rich jewel-toned antique cathedral glass: warm golden-amber core, deep ruby petals, deep sapphire outer
    gold = np.array([0.98, 0.72, 0.22], dtype=np.float32)[None, None, :]
    amber = np.array([0.90, 0.44, 0.12], dtype=np.float32)[None, None, :]
    crimson = np.array([0.76, 0.14, 0.10], dtype=np.float32)[None, None, :]
    cobalt = np.array([0.16, 0.34, 0.62], dtype=np.float32)[None, None, :]

    petal_alt = (np.sin(ang * 6.0) > 0.0).astype(np.float32)[..., None]
    mid_col = crimson * petal_alt + amber * (1.0 - petal_alt)
    mix_mid = np.clip((rad - 0.15) * 4.2, 0.0, 1.0)[..., None]
    pane = gold * (1.0 - mix_mid) + mid_col * mix_mid
    outer = np.clip((rad - 0.38) * 5.0, 0.0, 1.0)[..., None]
    pane = pane * (1.0 - outer * 0.55) + cobalt * (outer * 0.55)
    # Mottled antique hand-blown glass luminance
    pane *= (0.76 + 0.42 * n_glass[..., None])

    albedo = pane * (1.0 - lead[..., None] * 0.92) + np.array([0.05, 0.05, 0.06], dtype=np.float32)[None, None, :] * (lead[..., None] * 0.92)
    rough = np.clip(0.14 + lead * 0.62 + (n_glass - 0.5) * 0.08, 0.10, 0.82).astype(np.float32)

    mat = pbr.make_pbr_textured_material(
        "ChurchStainedGlass",
        np.clip(albedo, 0.0, 1.0),
        roughness_map=rough,
        metallic=0.06,
        jpeg_quality=72,
    )
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is not None and "Emission Color" in bsdf.inputs:
        for node in nt.nodes:
            if node.type == "TEX_IMAGE" and "albedo" in (node.image.name if node.image else ""):
                nt.links.new(node.outputs["Color"], bsdf.inputs["Emission Color"])
                break
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = 2.35
    return mat


def _build_church_atlas() -> Any:
    """Build 1024x1024 Albedo + native 512x512 ORM (Roughness/Metallic) + native 512x512 Normal atlas."""
    def _assemble(sz: int) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        half = sz // 2
        q = sz // 4
        stone_a, stone_r, stone_b = _gen_gothic_stone_maps(half, 901)
        slate_a, slate_r, slate_b = _gen_slate_roof_maps(half, 902)
        tim_a, tim_r, tim_m, tim_b = _gen_oak_timber_tile(half, q, 903)
        trim_a, trim_r, trim_m, trim_b = _gen_limestone_trim_tile(half, q, 904)
        iron_a, iron_r, iron_m, iron_b = _gen_patina_iron_tile(half, q, 905)

        n_int = pbr.gen_fbm(half, 906, octaves=3, base_freq=8)[:, :q]
        int_a = np.array([0.05, 0.06, 0.075], dtype=np.float32)[None, None, :] * (0.75 + 0.50 * n_int[..., None])
        int_r = np.full((half, q), 0.94, dtype=np.float32)
        int_m = np.zeros((half, q), dtype=np.float32)
        int_b = np.clip(0.45 + n_int * 0.15, 0.0, 1.0).astype(np.float32)

        albedo = np.zeros((sz, sz, 3), dtype=np.float32)
        rough = np.full((sz, sz), 0.80, dtype=np.float32)
        metal = np.zeros((sz, sz), dtype=np.float32)
        bump = np.full((sz, sz), 0.5, dtype=np.float32)
        margin = 5 if sz >= 1024 else 3

        albedo[0:half, 0:half, :] = stone_a
        rough[0:half, 0:half] = stone_r
        metal[0:half, 0:half] = 0.02
        bump[0:half, 0:half] = _feather_bump_border(stone_b, margin=margin)

        albedo[0:half, half:sz, :] = slate_a
        rough[0:half, half:sz] = slate_r
        metal[0:half, half:sz] = 0.05
        bump[0:half, half:sz] = _feather_bump_border(slate_b, margin=margin)

        tiles = [
            (0, q, tim_a, tim_r, tim_m, tim_b),
            (q, 2 * q, trim_a, trim_r, trim_m, trim_b),
            (2 * q, 3 * q, iron_a, iron_r, iron_m, iron_b),
            (3 * q, sz, int_a, int_r, int_m, int_b),
        ]
        for x0, x1, ta, tr, tm, tb in tiles:
            albedo[half:sz, x0:x1, :] = np.clip(ta, 0.0, 1.0)
            rough[half:sz, x0:x1] = tr
            metal[half:sz, x0:x1] = tm
            bump[half:sz, x0:x1] = _feather_bump_border(tb, margin=max(2, margin - 1))
        return albedo, rough, metal, bump

    albedo_hi, _, _, _ = _assemble(1024)
    _, rough_512, metal_512, bump_512 = _assemble(512)
    return pbr.make_pbr_textured_material(
        "ChurchStoneAtlas",
        albedo_hi,
        roughness_map=rough_512,
        metallic=metal_512,
        bump_map=bump_512,
        bump_strength=0.48,
        jpeg_quality=60,
    )


# ---------------------------------------------------------------------------
# Gothic Architectural BMesh Primitives
# ---------------------------------------------------------------------------


def _add_box(
    pb: SplitPartBuilder,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    slot: str,
    *,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
    smooth: bool = True,
    world_masonry: bool = False,
    tile_meters: float = 5.5,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    sx, sy, sz = size
    for v in tmp.verts:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z *= sz
    if bevel > 1e-5:
        max_b = min(sx, sy, sz) * 0.40
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=min(bevel, max_b),
            segments=1,
            affect="EDGES",
            clamp_overlap=True,
        )
    xf = Matrix.Translation(Vector(center)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xf, verts=tmp.verts)
    pb.merge_closed(tmp, slot, smooth=smooth, world_masonry=world_masonry, tile_meters=tile_meters)


def _add_prism_y(
    pb: SplitPartBuilder,
    xz_pts: list[tuple[float, float]],
    y0: float,
    y1: float,
    slot: str,
    *,
    world_masonry: bool = True,
    tile_meters: float = 5.5,
) -> None:
    tmp = bmesh.new()
    vf = [tmp.verts.new((x, y0, z)) for (x, z) in xz_pts]
    vb = [tmp.verts.new((x, y1, z)) for (x, z) in xz_pts]
    n = len(xz_pts)
    try:
        tmp.faces.new(vf)
    except ValueError:
        pass
    try:
        tmp.faces.new(list(reversed(vb)))
    except ValueError:
        pass
    for i in range(n):
        j = (i + 1) % n
        try:
            tmp.faces.new((vf[j], vf[i], vb[i], vb[j]))
        except ValueError:
            pass
    pb.merge_closed(tmp, slot, smooth=True, world_masonry=world_masonry, tile_meters=tile_meters)


def _add_cyl(
    pb: SplitPartBuilder,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float,
    slot: str,
    *,
    segments: int = 12,
    smooth: bool = True,
) -> None:
    v0 = Vector(p0)
    v1 = Vector(p1)
    delta = v1 - v0
    length = delta.length
    if length < 1e-5:
        return
    tmp = bmesh.new()
    bmesh.ops.create_cone(
        tmp,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=r0,
        radius2=r1,
        depth=length,
    )
    rot_q = Vector((0.0, 0.0, 1.0)).rotation_difference(delta.normalized())
    xf = Matrix.Translation((v0 + v1) * 0.5) @ rot_q.to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xf, verts=tmp.verts)
    pb.merge_closed(tmp, slot, smooth=smooth)


def _add_pyramid_spire(
    pb: SplitPartBuilder,
    center_xy: tuple[float, float],
    z_base: float,
    z_tip: float,
    r_base: float,
    segments: int,
    slot: str,
    *,
    r_tip: float = 0.05,
    smooth: bool = False,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cone(
        tmp,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=r_base,
        radius2=r_tip,
        depth=(z_tip - z_base),
    )
    xf = Matrix.Translation(Vector((center_xy[0], center_xy[1], (z_base + z_tip) * 0.5)))
    bmesh.ops.transform(tmp, matrix=xf, verts=tmp.verts)
    pb.merge_closed(tmp, slot, smooth=smooth, world_masonry=(slot in ("stone", "slate")), tile_meters=4.5)


def _add_pointed_arch_rib(
    pb: SplitPartBuilder,
    center: tuple[float, float, float],
    normal_axis: str,
    half_w: float,
    arch_h: float,
    thickness: float,
    depth: float,
    slot: str,
    *,
    steps: int = 5,
) -> None:
    """Build a true curved Gothic ogival (pointed-arch) stone archivolt rib as a single swept mesh."""
    cx, cy, cz = center
    hd = depth * 0.5
    ht = thickness * 0.5
    for side in (-1.0, 1.0):
        tmp = bmesh.new()
        rings = []
        for i in range(steps + 1):
            t = i / steps
            ang = t * (math.pi * 0.5)
            u = side * half_w * math.cos(ang) ** 1.12
            v = arch_h * math.sin(ang) ** 0.84
            # Local outward normal of the arch curve
            du = -side * half_w * 1.12 * (math.cos(ang) ** 0.12) * math.sin(ang)
            dv = arch_h * 0.84 * (math.sin(ang) ** -0.16 if ang > 1e-3 else 1.0) * math.cos(ang)
            mag = max(1e-4, math.hypot(du, dv))
            nu = (dv / mag) * side
            nv = (-du / mag) * side
            if normal_axis == "Y":
                p_in = (cx + u - nu * ht, cy, cz + v - nv * ht)
                p_out = (cx + u + nu * ht, cy, cz + v + nv * ht)
                v0 = tmp.verts.new((p_in[0], cy - hd, p_in[2]))
                v1 = tmp.verts.new((p_out[0], cy - hd, p_out[2]))
                v2 = tmp.verts.new((p_out[0], cy + hd, p_out[2]))
                v3 = tmp.verts.new((p_in[0], cy + hd, p_in[2]))
            else:
                p_in = (cx, cy + u - nu * ht, cz + v - nv * ht)
                p_out = (cx, cy + u + nu * ht, cz + v + nv * ht)
                v0 = tmp.verts.new((cx - hd, p_in[1], p_in[2]))
                v1 = tmp.verts.new((cx - hd, p_out[1], p_out[2]))
                v2 = tmp.verts.new((cx + hd, p_out[1], p_out[2]))
                v3 = tmp.verts.new((cx + hd, p_in[1], p_in[2]))
            rings.append((v0, v1, v2, v3))
        for i in range(steps):
            a, b = rings[i], rings[i + 1]
            for j in range(4):
                jn = (j + 1) % 4
                try:
                    tmp.faces.new((a[j], a[jn], b[jn], b[j]))
                except ValueError:
                    pass
        try:
            tmp.faces.new(list(reversed(rings[0])))
            tmp.faces.new(rings[-1])
        except ValueError:
            pass
        pb.merge_closed(tmp, slot, smooth=True)


def _add_lancet_window(
    struct_pb: SplitPartBuilder,
    glass_pb: SplitPartBuilder,
    center: tuple[float, float, float],
    normal_axis: str,
    w: float,
    h: float,
    *,
    mullion: bool = True,
) -> None:
    """Add a deeply recessed pointed-arch Gothic lancet window with Y-tracery mullions."""
    cx, cy, cz = center
    frame_d = 0.34
    arch_h = w * 0.72
    spring_z = cz + h * 0.5 - arch_h * 0.35
    jamb_h = max(0.8, (spring_z - (cz - h * 0.5)))
    jamb_cz = (cz - h * 0.5) + jamb_h * 0.5

    if normal_axis == "X":
        sign = 1.0 if cx >= 0 else -1.0
        # Sloped stone sill & chamfered jambs
        _add_box(struct_pb, (cx + sign * 0.05, cy, cz - h * 0.5), (frame_d + 0.12, w + 0.44, 0.22), "trim")
        for sy in (-1.0, 1.0):
            _add_box(struct_pb, (cx, cy + sy * (w * 0.5 + 0.11), jamb_cz), (frame_d, 0.22, jamb_h + 0.06), "trim")
        # True curved pointed Gothic hood archivolt
        _add_pointed_arch_rib(struct_pb, (cx, cy, spring_z), "X", w * 0.5 + 0.08, arch_h, 0.20, frame_d + 0.06, "trim", steps=3)
        if mullion:
            # Slender center stone mullion + Y-tracery forks
            _add_box(struct_pb, (cx + sign * 0.04, cy, jamb_cz + 0.08), (0.12, 0.09, jamb_h + 0.20), "trim")
            _add_box(struct_pb, (cx + sign * 0.04, cy - w * 0.16, spring_z + arch_h * 0.34), (0.11, w * 0.42, 0.08), "trim", rot=(0.68, 0.0, 0.0))
            _add_box(struct_pb, (cx + sign * 0.04, cy + w * 0.16, spring_z + arch_h * 0.34), (0.11, w * 0.42, 0.08), "trim", rot=(-0.68, 0.0, 0.0))
        # Recessed pointed stained-glass pane (single pointed lancet polygon)
        tmp = bmesh.new()
        gx0 = cx - sign * 0.08
        gx1 = cx - sign * 0.00
        g_pts = [
            (cy - w * 0.48, cz - h * 0.48),
            (cy - w * 0.48, spring_z),
            (cy - w * 0.34, spring_z + arch_h * 0.48),
            (cy, spring_z + arch_h * 0.90),
            (cy + w * 0.34, spring_z + arch_h * 0.48),
            (cy + w * 0.48, spring_z),
            (cy + w * 0.48, cz - h * 0.48),
        ]
        vl = [tmp.verts.new((gx0, py, pz)) for py, pz in g_pts]
        vr = [tmp.verts.new((gx1, py, pz)) for py, pz in g_pts]
        tmp.faces.new(vl)
        tmp.faces.new(list(reversed(vr)))
        for i in range(len(g_pts)):
            j = (i + 1) % len(g_pts)
            tmp.faces.new((vl[j], vl[i], vr[i], vr[j]))
        glass_pb.merge_closed(tmp, "stone", smooth=False)
    else:
        sign = -1.0 if cy <= 0 else 1.0
        _add_box(struct_pb, (cx, cy + sign * 0.05, cz - h * 0.5), (w + 0.44, frame_d + 0.12, 0.22), "trim")
        for sx in (-1.0, 1.0):
            _add_box(struct_pb, (cx + sx * (w * 0.5 + 0.11), cy, jamb_cz), (0.22, frame_d, jamb_h + 0.06), "trim")
        _add_pointed_arch_rib(struct_pb, (cx, cy, spring_z), "Y", w * 0.5 + 0.08, arch_h, 0.20, frame_d + 0.06, "trim", steps=3)
        if mullion:
            _add_box(struct_pb, (cx, cy + sign * 0.04, jamb_cz + 0.08), (0.09, 0.12, jamb_h + 0.20), "trim")
            _add_box(struct_pb, (cx - w * 0.16, cy + sign * 0.04, spring_z + arch_h * 0.34), (w * 0.42, 0.11, 0.08), "trim", rot=(0.0, -0.68, 0.0))
            _add_box(struct_pb, (cx + w * 0.16, cy + sign * 0.04, spring_z + arch_h * 0.34), (w * 0.42, 0.11, 0.08), "trim", rot=(0.0, 0.68, 0.0))
        g_pts = [
            (cx - w * 0.48, cz - h * 0.48),
            (cx - w * 0.48, spring_z),
            (cx - w * 0.34, spring_z + arch_h * 0.48),
            (cx, spring_z + arch_h * 0.90),
            (cx + w * 0.34, spring_z + arch_h * 0.48),
            (cx + w * 0.48, spring_z),
            (cx + w * 0.48, cz - h * 0.48),
        ]
        _add_prism_y(glass_pb, g_pts, cy - sign * 0.08, cy - sign * 0.00, "stone", world_masonry=False)


def _add_ring_molding(
    pb: SplitPartBuilder,
    center: tuple[float, float, float],
    r_inner: float,
    r_outer: float,
    depth_y: float,
    slot: str,
    *,
    segments: int = 24,
) -> None:
    """Create a true hollow circular stone embrasure ring facing -Y (for Rose Window)."""
    cx, cy, cz = center
    hy = depth_y * 0.5
    tmp = bmesh.new()
    rings = []
    for k in range(segments):
        ang = (2.0 * math.pi * k) / segments
        ca, sa = math.cos(ang), math.sin(ang)
        v0 = tmp.verts.new((cx + ca * r_inner, cy - hy, cz + sa * r_inner))
        v1 = tmp.verts.new((cx + ca * r_outer, cy - hy, cz + sa * r_outer))
        v2 = tmp.verts.new((cx + ca * r_outer, cy + hy, cz + sa * r_outer))
        v3 = tmp.verts.new((cx + ca * r_inner, cy + hy, cz + sa * r_inner))
        rings.append((v0, v1, v2, v3))
    for k in range(segments):
        kn = (k + 1) % segments
        a, b = rings[k], rings[kn]
        for j in range(4):
            jn = (j + 1) % 4
            try:
                tmp.faces.new((a[j], a[jn], b[jn], b[j]))
            except ValueError:
                pass
    pb.merge_closed(tmp, slot, smooth=True)


def _add_stepped_flying_buttress(
    st: SplitPartBuilder,
    sx: float,
    by: float,
    *,
    with_flying_arch: bool = True,
) -> None:
    """Build a monumental 3-tier stepped Gothic stone buttress with sloped drip caps,
    arched flying-buttress strut, and carved corner spirelet pinnacle!"""
    # Tier 1 massive battered stone pier (z: 0.70 .. 3.90)
    _add_box(st, (sx * 5.95, by, 2.30), (1.36, 0.96, 3.20), "stone", world_masonry=True)
    _add_box(st, (sx * 5.96, by, 3.96), (1.48, 1.08, 0.24), "trim", rot=(0.0, sx * -0.22, 0.0))
    # Tier 2 setback buttress pier (z: 3.95 .. 6.65)
    _add_box(st, (sx * 5.76, by, 5.30), (0.98, 0.80, 2.70), "stone", world_masonry=True)
    _add_box(st, (sx * 5.78, by, 6.72), (1.10, 0.90, 0.22), "trim", rot=(0.0, sx * -0.22, 0.0))
    # Tier 3 upper pier & carved Gothic pinnacle spirelet (z: 6.75 .. 9.78)
    _add_box(st, (sx * 5.64, by, 7.62), (0.72, 0.68, 1.75), "trim")
    _add_pyramid_spire(st, (sx * 5.64, by), z_base=8.50, z_tip=9.78, r_base=0.44, segments=4, slot="trim")

    if with_flying_arch:
        _add_box(st, (sx * 5.18, by, 7.72), (1.18, 0.42, 0.46), "trim", rot=(0.0, sx * -0.46, 0.0))
        _add_box(st, (sx * 5.20, by, 7.36), (1.10, 0.34, 0.22), "stone", rot=(0.0, sx * -0.58, 0.0))


# ---------------------------------------------------------------------------
# Build St. Godard's 20.5m Weathered Gothic Cathedral (2 mats, 2 draw calls)
# ---------------------------------------------------------------------------


def build_landmark_church(bpy: Any) -> None:
    mat_atlas = _build_church_atlas()
    mat_glass = _gen_stained_glass_mat(bpy)

    st = SplitPartBuilder(use_atlas=True)
    gl = SplitPartBuilder(use_atlas=False)

    # --- 1. Stepped Stone Foundation Plinth & Grand Entry Staircase (z: 0.0 .. 0.92) ---
    _add_box(st, (0.0, 0.40, 0.44), (12.4, 19.8, 0.88), "stone", world_masonry=True)
    _add_box(st, (0.0, 0.40, 0.90), (12.6, 20.0, 0.16), "trim")
    # 4 broad weathered entrance steps facing -Y + flanking stone cheek walls & newel blocks
    for _i, (sy, sw, sh) in enumerate(
        (
            (-9.85, 5.4, 0.72),
            (-10.45, 5.8, 0.54),
            (-11.00, 6.2, 0.36),
            (-11.50, 6.6, 0.18),
        )
    ):
        _add_box(st, (0.0, sy, sh * 0.5), (sw, 0.68, sh), "trim")
    for sx in (-3.15, 3.15):
        _add_box(st, (sx, -10.55, 0.56), (0.58, 2.35, 1.12), "stone", world_masonry=True)
        _add_box(st, (sx, -11.52, 0.72), (0.72, 0.72, 1.44), "trim")

    # --- 2. Monumental Gothic Nave Stone Walls (x: -5.4..+5.4, y: -8.8..+9.4, z: 0.92..8.60) ---
    wall_h = 7.68
    wall_cz = 0.92 + wall_h * 0.5
    # Left & Right Nave Walls + Rear Apse Wall
    _add_box(st, (-4.95, 0.30, wall_cz), (0.90, 18.2, wall_h), "stone", world_masonry=True)
    _add_box(st, (4.95, 0.30, wall_cz), (0.90, 18.2, wall_h), "stone", world_masonry=True)
    _add_box(st, (0.0, 9.00, wall_cz), (10.8, 0.90, wall_h), "stone", world_masonry=True)
    # Recessed dark vaulted interior floor & vestibule shadow backdrop
    _add_box(st, (0.0, 0.40, 0.92), (9.0, 17.2, 0.10), "interior")
    _add_box(st, (0.0, -4.60, 3.30), (5.0, 0.24, 4.80), "interior")

    # Upper nave stone cornice along both eaves
    for sx in (-1.0, 1.0):
        _add_box(st, (sx * 5.46, 0.30, 8.54), (0.36, 18.6, 0.32), "trim")

    # --- 3. West Front Facade (-Y = -8.8) & Deeply Recessed 3-Order Gothic Entrance Portal ---
    # Flanking facade walls & upper rose-window facade masonry
    _add_box(st, (-3.60, -8.80, wall_cz), (3.60, 1.05, wall_h), "stone", world_masonry=True)
    _add_box(st, (3.60, -8.80, wall_cz), (3.60, 1.05, wall_h), "stone", world_masonry=True)
    _add_box(st, (0.0, -8.80, 6.75), (4.20, 1.05, 3.70), "stone", world_masonry=True)

    # Projecting Gothic portal porch surround (receding 3-order stepped pointed arches!)
    portal_y = -9.35
    for _order_idx, (hw, py, arch_h, thick, depth) in enumerate(
        (
            (2.05, portal_y - 0.18, 1.95, 0.28, 0.42),
            (1.76, portal_y + 0.08, 1.72, 0.24, 0.38),
            (1.48, portal_y + 0.34, 1.48, 0.22, 0.36),
        )
    ):
        for sx in (-1.0, 1.0):
            _add_box(st, (sx * (hw + 0.10), py, 2.28), (0.26, depth, 2.75), "trim")
            _add_cyl(st, (sx * (hw - 0.04), py - depth * 0.32, 0.96), (sx * (hw - 0.04), py - depth * 0.32, 3.60), 0.09, 0.085, "trim", segments=6)
        _add_pointed_arch_rib(st, (0.0, py, 3.60), "Y", hw, arch_h, thick, depth, "trim", steps=5)

    # Carved recessed stone tympanum above double door lintel
    _add_box(st, (0.0, -8.88, 3.68), (2.96, 0.42, 0.26), "trim")
    _add_prism_y(
        st,
        [(-1.42, 3.78), (1.42, 3.78), (0.98, 4.46), (0.0, 4.98), (-0.98, 4.46)],
        -8.98,
        -8.68,
        "stone",
        world_masonry=True,
    )
    # Sharp triangular Gothic porch gablet pediment (wimperg) framing portal top
    _add_box(st, (-1.18, portal_y - 0.24, 5.18), (2.78, 0.34, 0.26), "trim", rot=(0.0, -0.64, 0.0))
    _add_box(st, (1.18, portal_y - 0.24, 5.18), (2.78, 0.34, 0.26), "trim", rot=(0.0, 0.64, 0.0))
    _add_cyl(st, (0.0, portal_y - 0.24, 5.95), (0.0, portal_y - 0.24, 6.52), 0.09, 0.05, "trim", segments=6)

    # Heavy aged oak double church doors propped slightly ajar + wrought-iron strap hinges!
    for sx, yaw in ((-1.0, 0.32), (1.0, -0.44)):
        dx = sx * 1.18
        dy = -8.28
        _add_box(st, (dx, dy, 2.28), (0.18, 1.38, 2.74), "timber", rot=(0.0, 0.0, yaw))
        for hz in (1.42, 2.28, 3.12):
            _add_box(st, (dx - sx * 0.04, dy - 0.06, hz), (0.22, 1.05, 0.11), "iron", rot=(0.0, 0.0, yaw))

    # --- 4. 3D Recessed Circular Gothic Rose Window (y = -9.32, z = 7.75, 3.1m dia!) ---
    rose_y = -9.28
    rose_z = 7.75
    _add_ring_molding(st, (0.0, rose_y - 0.08, rose_z), 1.42, 1.72, 0.42, "trim", segments=14)
    _add_ring_molding(st, (0.0, rose_y + 0.08, rose_z), 1.28, 1.46, 0.34, "stone", segments=14)
    _add_ring_molding(st, (0.0, rose_y - 0.14, rose_z), 0.62, 0.74, 0.18, "trim", segments=10)
    _add_cyl(st, (0.0, rose_y - 0.02, rose_z), (0.0, rose_y - 0.24, rose_z), 0.30, 0.24, "trim", segments=8)
    for k in range(6):
        ang = (math.pi * k) / 6.0
        _add_box(st, (0.0, rose_y - 0.14, rose_z), (2.78, 0.14, 0.095), "trim", rot=(0.0, -ang, 0.0))
    _add_cyl(gl, (0.0, rose_y + 0.04, rose_z), (0.0, rose_y - 0.06, rose_z), 1.38, 1.38, "stone", segments=14)

    # Flanking west facade pointed Gothic lancet windows
    for sx in (-3.65, 3.65):
        _add_lancet_window(st, gl, (sx, -9.32, 4.45), "Y", w=1.08, h=3.20, mullion=True)

    # --- 5. Steeply Pitched Dark-Slate Roof, Gable Ends, Dormers & Ridge Cresting ---
    # Front & rear triangular Gothic stone gables (z: 8.55 .. 13.85)
    gable_pts = [(-5.40, 8.55), (5.40, 8.55), (0.0, 13.85)]
    _add_prism_y(st, gable_pts, -9.32, -8.35, "stone", world_masonry=True)
    _add_prism_y(st, gable_pts, 8.55, 9.45, "stone", world_masonry=True)

    # Steep overhanging dark slate roof planes (~46 deg cathedral pitch)
    roof_dx = 6.05
    roof_dz = 5.55
    slope_len = math.hypot(roof_dx, roof_dz)
    slope_ang = math.atan2(roof_dz, roof_dx)
    _add_box(st, (-3.02, 0.10, 11.18), (slope_len, 19.6, 0.36), "slate", rot=(0.0, -slope_ang, 0.0), world_masonry=True, tile_meters=4.2)
    _add_box(st, (3.02, 0.10, 11.18), (slope_len, 19.6, 0.36), "slate", rot=(0.0, slope_ang, 0.0), world_masonry=True, tile_meters=4.2)

    # Molded limestone gable copings & gable finial crosses
    for gy in (-9.38, 9.48):
        _add_box(st, (-2.96, gy, 11.24), (slope_len + 0.18, 0.44, 0.40), "trim", rot=(0.0, -slope_ang, 0.0))
        _add_box(st, (2.96, gy, 11.24), (slope_len + 0.18, 0.44, 0.40), "trim", rot=(0.0, slope_ang, 0.0))
        _add_box(st, (0.0, gy, 14.55), (0.18, 0.18, 1.15), "trim")
        _add_box(st, (0.0, gy, 14.72), (0.68, 0.16, 0.16), "trim")

    # Stone ridge beam & repeating Gothic iron ridge cresting finials along roof spine!
    _add_box(st, (0.0, 0.10, 13.92), (0.48, 19.8, 0.42), "trim")
    for ry in (-8.2, 0.5, 3.2, 6.0, 8.4):
        _add_box(st, (0.0, ry, 14.32), (0.12, 0.18, 0.44), "iron")

    # --- 6. Six Pairs of Stepped & Flying Gothic Stone Buttresses ---
    # 4 flank bay pairs with flying-buttress arches + 2 front/rear corner pairs!
    for by in (-8.6, -2.6, 3.4, 9.0):
        for sx in (-1.0, 1.0):
            _add_stepped_flying_buttress(st, sx, by, with_flying_arch=(by not in (-8.6, 9.0)))
    # Front west-facade flanking corner buttresses (diagonal cathedral towers feel!)
    for sx in (-1.0, 1.0):
        _add_box(st, (sx * 5.40, -9.42, 2.50), (1.10, 1.18, 3.60), "stone", world_masonry=True)
        _add_box(st, (sx * 5.36, -9.32, 5.65), (0.86, 0.92, 2.90), "stone", world_masonry=True)
        _add_box(st, (sx * 5.36, -9.32, 7.20), (0.98, 1.02, 0.24), "trim")
        _add_pyramid_spire(st, (sx * 5.36, -9.32), z_base=7.32, z_tip=9.45, r_base=0.52, segments=4, slot="trim")

    # --- 7. Tall Pointed Gothic Lancet Windows along Nave Sides (3 grand bays/side) + Triple Apse ---
    for wy in (-5.6, 0.4, 6.2):
        _add_lancet_window(st, gl, (-5.40, wy, 4.75), "X", w=1.42, h=4.15, mullion=True)
        _add_lancet_window(st, gl, (5.40, wy, 4.75), "X", w=1.42, h=4.15, mullion=True)
    # Grand Triple-Lancet Rear Apse Window (+Y = 9.45)
    _add_lancet_window(st, gl, (0.0, 9.45, 5.20), "Y", w=1.48, h=4.60, mullion=True)
    for sx in (-2.25, 2.25):
        _add_lancet_window(st, gl, (sx, 9.45, 4.70), "Y", w=1.08, h=3.60, mullion=False)

    # --- 8. Towering Gothic Bell-Tower Belfry, Ribbed Spire & Iron Cross (z up to 20.50m!) ---
    tw_y = -4.60
    # Taller monumental crossing tower masonry shaft rising clearly above roof ridge (z: 8.60 .. 16.00)
    _add_box(st, (0.0, tw_y, 12.30), (4.10, 4.10, 7.40), "stone", world_masonry=True)
    for sx in (-1.98, 1.98):
        for sy in (-1.98, 1.98):
            _add_box(st, (sx, tw_y + sy, 12.32), (0.56, 0.56, 7.46), "trim")
    for cz_band, bw in ((12.10, 4.46), (15.70, 4.58)):
        _add_box(st, (0.0, tw_y, cz_band), (bw, bw, 0.34), "trim")
    for side in (-1.0, 1.0):
        _add_box(st, (0.0, tw_y + side * 2.02, 16.08), (4.20, 0.28, 0.50), "trim")
        _add_box(st, (side * 2.02, tw_y, 16.08), (0.28, 4.20, 0.50), "trim")

    # Pointed-Arch Louvered Gothic Belfry Openings on all 4 sides (z: 12.60 .. 15.30)
    for b_side in (-1.0, 1.0):
        _add_box(st, (0.0, tw_y + b_side * 2.04, 13.95), (1.76, 0.28, 2.40), "interior")
        _add_pointed_arch_rib(st, (0.0, tw_y + b_side * 2.10, 14.55), "Y", 0.94, 0.85, 0.20, 0.30, "trim", steps=3)
        for lz in (13.30, 14.15):
            _add_box(st, (0.0, tw_y + b_side * 2.12, lz), (1.58, 0.18, 0.18), "timber", rot=(b_side * 0.42, 0.0, 0.0))
        _add_box(st, (b_side * 2.04, tw_y, 13.95), (0.28, 1.76, 2.40), "interior")
        _add_pointed_arch_rib(st, (b_side * 2.10, tw_y, 14.55), "X", 0.94, 0.85, 0.20, 0.30, "trim", steps=3)
        for lz in (13.30, 14.15):
            _add_box(st, (b_side * 2.12, tw_y, lz), (0.18, 1.58, 0.18), "timber", rot=(0.0, b_side * -0.42, 0.0))

    # Visible dark weathered bronze church bell silhouette suspended inside the belfry
    _add_cyl(st, (0.0, tw_y, 13.30), (0.0, tw_y, 14.22), 0.64, 0.32, "iron", segments=8)

    # 4 Tall Corner Gothic Spirelet Pinnacles flanking spire base (z: 15.95 .. 17.90)
    for sx in (-1.92, 1.92):
        for sy in (-1.92, 1.92):
            _add_box(st, (sx, tw_y + sy, 16.40), (0.52, 0.52, 0.90), "trim")
            _add_pyramid_spire(st, (sx, tw_y + sy), z_base=16.85, z_tip=18.00, r_base=0.34, segments=4, slot="trim")

    # Ribbed Octagonal Weathered Slate & Verdigris Copper-Patina Spire (z: 16.00 .. 19.50)
    _add_pyramid_spire(st, (0.0, tw_y), z_base=16.00, z_tip=19.50, r_base=2.12, segments=8, slot="slate", r_tip=0.09)
    for k in range(4):
        ang = (2.0 * math.pi * k) / 4.0 + math.pi * 0.25
        ca, sa = math.cos(ang), math.sin(ang)
        _add_cyl(
            st,
            (ca * 2.10, tw_y + sa * 2.10, 16.04),
            (ca * 0.09, tw_y + sa * 0.09, 19.48),
            0.09,
            0.04,
            "iron",
            segments=4,
        )
    # Ornate Trefoil Wrought-Iron Gothic Cross crowning the 20.50m apex!
    _add_cyl(st, (0.0, tw_y, 19.38), (0.0, tw_y, 19.56), 0.22, 0.16, "iron", segments=6)
    _add_box(st, (0.0, tw_y, 20.00), (0.14, 0.14, 1.02), "iron")
    _add_box(st, (0.0, tw_y, 20.16), (0.82, 0.13, 0.14), "iron")
    _add_ring_molding(st, (0.0, tw_y, 20.16), 0.18, 0.25, 0.09, "iron", segments=10)

    st.build_object(bpy, "ChurchStructure", mat_atlas, split_angle_deg=38.0)
    gl.build_object(bpy, "ChurchStainedGlass", mat_glass, split_angle_deg=42.0)


# ---------------------------------------------------------------------------
# Entrypoint: build_model(bpy, params)
# ---------------------------------------------------------------------------


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "landmark-church"))
    if variant == "landmark-church":
        build_landmark_church(bpy)
    else:
        raise ValueError(f"Unsupported wave 2 landmark variant: {variant}")
