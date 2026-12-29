"""High-detail sculpted PBR organic burlap Sandbag Bunker generator for Sludge Squad.

Builds a curved chest-high (~1.16m wings, ~0.92m center rifle embrasure, 4.0m wide)
field-fortified military fighting position facing -Y grounded cleanly at z=0:
  - 29 individually deformed, organically slumped, subdivided pillow-shaped burlap
    sandbags with pinched dog-ear corners, stitched end ridges, gravity drape sag,
    cloth compression creases, and irregular field-stacked rotation/stagger.
  - Packed 1024x1024 unified woven hessian/jute burlap PBR atlas (albedo + 1024px
    tangent-space normal + 512px matte roughness ORM): top V-band = dry weathered
    military burlap, bottom V-band = wet mud-soaked lower-course burlap with PNW moss
    and heavy jute whipstitch seams.
  - Slightly irregular weathered split-timber revetment stakes, rear timber bracing
    planks, and rusted steel angle-iron wing pickets with wire lashing collars.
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
# 1024px Unified Woven Burlap Atlas PBR Generator (Top = Dry, Bottom = Mud)
# ---------------------------------------------------------------------------


def _gen_burlap_band(
    h: int,
    w: int,
    seed: int,
    mud_level: float,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Generate a single (h, w) burlap band with crisp over-under weave, stitches, and folds.

    UV within band: u in [0, 1] along bag length, v_local in [0, 1] around girth.
    """
    yv = (np.arange(h, dtype=np.float32) / float(h))[:, None]
    xv = (np.arange(w, dtype=np.float32) / float(w))[None, :]
    yv = np.broadcast_to(yv, (h, w))
    xv = np.broadcast_to(xv, (h, w))

    # Generate square fBM at w and slice vertically to h for fast periodic noise
    n_macro = pbr.gen_fbm(w, seed, octaves=4, base_freq=4)[:h, :]
    n_mid = pbr.gen_fbm(w, seed + 1, octaves=4, base_freq=10)[:h, :]
    n_fine = pbr.gen_fbm(w, seed + 2, octaves=3, base_freq=26)[:h, :]
    n_warp_var = pbr._gen_aniso_fbm(w, seed + 3, freq_y=4, freq_x=44, octaves=3)[:h, :]
    n_weft_var = pbr._gen_aniso_fbm(w, seed + 4, freq_y=44, freq_x=4, octaves=3)[:h, :]

    # True over-under coarse hessian/jute weave (slightly warped by cloth stretch)
    u_w = xv + (n_macro - 0.5) * 0.013
    v_w = yv + (n_mid - 0.5) * 0.011
    threads_u = 116.0
    threads_v = 68.0

    phase_u = u_w * threads_u * math.pi
    phase_v = v_w * threads_v * math.pi

    cell_u = np.floor(u_w * threads_u)
    cell_v = np.floor(v_w * threads_v)
    over_under = ((cell_u + cell_v) % 2.0) * 2.0 - 1.0

    warp_strand = np.abs(np.sin(phase_u)) ** 0.72 * (0.78 + 0.34 * n_warp_var)
    weft_strand = np.abs(np.sin(phase_v)) ** 0.72 * (0.78 + 0.34 * n_weft_var)

    warp_h = warp_strand * (0.55 + 0.22 * over_under)
    weft_h = weft_strand * (0.55 - 0.22 * over_under)
    weave_h = np.maximum(warp_h, weft_h)
    weave_pinhole = np.clip(1.0 - (warp_strand + weft_strand) * 0.78, 0.0, 1.0)

    # Diagonal cloth tension creases radiating from pinched corners & mid-bag slump folds
    dist_end = np.minimum(xv, 1.0 - xv)
    end_zone = np.exp(-((dist_end / 0.16) ** 2))
    radial_fold = np.sin((yv * 9.0 + dist_end * 4.5 + (n_macro - 0.5) * 1.4) * 2.0 * math.pi)
    end_pucker = (0.5 + 0.5 * radial_fold) * end_zone

    belly_fold = np.sin((xv * 7.0 + np.sin(yv * 4.0 * math.pi) * 0.35 + (n_macro - 0.5) * 1.7) * 2.0 * math.pi)
    wrinkle = (0.5 + 0.5 * belly_fold) * (1.0 - end_zone * 0.55) * (0.45 + 0.55 * n_mid)

    # Heavy double-row sewn jute end seams (u ~ 0.065 and u ~ 0.935)
    end_seam_band = (
        np.exp(-(((xv - 0.065) / 0.013) ** 2)) + np.exp(-(((xv - 0.935) / 0.013) ** 2))
    ).astype(np.float32)
    end_seam_groove = (
        np.exp(-(((xv - 0.065) / 0.026) ** 2)) + np.exp(-(((xv - 0.935) / 0.026) ** 2))
    ).astype(np.float32)
    stitch_tick = (np.sin(yv * 64.0 * math.pi) > 0.12).astype(np.float32)
    end_stitches = np.clip(end_seam_band * stitch_tick, 0.0, 1.0)

    # Side equator hem seams along v ~ 0.02, 0.50, 0.98
    side_dist = np.minimum(np.minimum(yv, 1.0 - yv), np.abs(yv - 0.5))
    side_groove = np.exp(-((side_dist / 0.022) ** 2)).astype(np.float32)
    side_stitch = (
        np.exp(-((side_dist / 0.009) ** 2)) * (np.sin(xv * 82.0 * math.pi) > 0.18).astype(np.float32)
    ).astype(np.float32)

    # Weathered military drab jute palette (warm khaki-tan to muted olive-ochre)
    albedo = pbr._lerp_rgb(
        (0.31, 0.255, 0.175),
        (0.49, 0.415, 0.295),
        np.clip(n_macro * 0.72 + n_mid * 0.28, 0.0, 1.0),
    )
    albedo = pbr._mix_rgb(
        albedo,
        (0.60, 0.515, 0.375),
        pbr._smoothstep(0.54, 0.88, n_macro * 0.6 + weave_h * 0.4) * 0.44,
    )

    fiber_shade = 0.82 + 0.30 * weave_h - 0.24 * weave_pinhole
    albedo = np.clip(albedo * fiber_shade[..., None], 0.0, 1.0)

    # Crevice AO in cloth folds, corner puckers, and seam grooves
    fold_ao = np.clip((1.0 - wrinkle) * 0.24 + (1.0 - end_pucker) * end_zone * 0.28, 0.0, 0.46)
    albedo = pbr._mix_rgb(albedo, (0.14, 0.11, 0.072), fold_ao)
    albedo = pbr._mix_rgb(
        albedo,
        (0.12, 0.095, 0.065),
        np.clip(end_seam_groove * 0.55 + side_groove * 0.40, 0.0, 0.70),
    )

    # Pale coarse hemp twine stitches
    albedo = pbr._mix_rgb(
        albedo,
        (0.58, 0.505, 0.375),
        np.clip(end_stitches * 0.70 + side_stitch * 0.45, 0.0, 0.82),
    )

    # Organic weathered field dust/grime shading
    grime = pbr._smoothstep(0.58, 0.88, n_mid * 0.62 + n_fine * 0.38) * 0.30
    albedo = pbr._mix_rgb(albedo, (0.19, 0.158, 0.112), grime)

    # Matte fabric roughness (dry burlap 0.86..0.97)
    rough = np.clip(
        0.91 + weave_pinhole * 0.05 - weave_h * 0.04 + end_seam_groove * 0.04 + (n_fine - 0.5) * 0.05,
        0.85,
        0.98,
    ).astype(np.float32)

    # Crisp heightmap for tangent-space normal map baking
    bump = np.clip(
        0.34
        + weave_h * 0.34
        - weave_pinhole * 0.14
        + wrinkle * 0.16
        + end_pucker * 0.20
        - end_seam_groove * 0.22
        - side_groove * 0.14
        + end_stitches * 0.28
        + side_stitch * 0.18,
        0.0,
        1.0,
    ).astype(np.float32)

    if mud_level > 1e-3:
        n_mud = pbr.gen_fbm(w, seed + 17, octaves=4, base_freq=6)[:h, :]
        n_splat = pbr.gen_fbm(w, seed + 19, octaves=4, base_freq=14)[:h, :]
        damp_tint = np.array([0.65, 0.59, 0.51], dtype=np.float32)
        albedo = np.clip(
            albedo * (1.0 - mud_level * 0.56 + mud_level * 0.56 * damp_tint)[None, None, :],
            0.0,
            1.0,
        )
        mud_field = n_mud * 0.60 + n_splat * 0.24 + (0.28 * end_zone + 0.22 * (1.0 - np.abs(yv - 0.5) * 2.0))
        thresh = max(0.24, 0.72 - mud_level * 0.38)
        mud_mask = pbr._smoothstep(thresh, thresh + 0.22, mud_field)
        mud_col = pbr._lerp_rgb((0.10, 0.082, 0.058), (0.20, 0.155, 0.105), n_splat)
        albedo = pbr._mix_rgb(albedo, mud_col, mud_mask * 0.86)
        moss_mask = pbr._smoothstep(0.68, 0.86, n_macro * 0.5 + n_splat * 0.5) * mud_mask * 0.42
        albedo = pbr._mix_rgb(albedo, (0.14, 0.21, 0.095), moss_mask)
        rough = np.clip(rough - mud_mask * (0.24 * mud_level), 0.56, 0.98).astype(np.float32)
        bump = np.clip(bump + mud_mask * (0.10 * (n_splat - 0.3)), 0.0, 1.0).astype(np.float32)

    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough, bump


def gen_unified_burlap_atlas(size: int = 1024) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Pack a single 1024x1024 burlap atlas:
    - Bottom half in Blender UV (rows 0..511 -> v in [0.0, 0.5]): dry weathered upper burlap
    - Top half in Blender UV (rows 512..1023 -> v in [0.5, 1.0]): wet mud-soaked lower burlap
    Returns (albedo_1024, rough_512, bump_1024).
    """
    half = size // 2
    dry_alb, dry_rough, dry_bump = _gen_burlap_band(half, size, seed=311, mud_level=0.0)
    mud_alb, mud_rough, mud_bump = _gen_burlap_band(half, size, seed=337, mud_level=0.88)

    albedo = np.concatenate([dry_alb, mud_alb], axis=0)
    bump = np.concatenate([dry_bump, mud_bump], axis=0)
    rough_full = np.concatenate([dry_rough, mud_rough], axis=0)
    # 512x512 ORM roughness keeps KTX2 payload lean while preserving 1024px albedo + normal detail
    rough_512 = rough_full[::2, ::2].copy()
    return albedo, rough_512, bump


# ---------------------------------------------------------------------------
# Geometry Utilities
# ---------------------------------------------------------------------------


def merge_tmp_with_uvs(dst: bmesh.types.BMesh, tmp: bmesh.types.BMesh) -> None:
    src_uv = tmp.loops.layers.uv.active
    dst_uv = dst.loops.layers.uv.verify()
    tmp.verts.index_update()
    vmap = {v.index: dst.verts.new(v.co) for v in tmp.verts}
    for f in tmp.faces:
        try:
            nf = dst.faces.new([vmap[v.index] for v in f.verts])
            if src_uv is not None:
                for sl, dl in zip(f.loops, nf.loops):
                    dl[dst_uv].uv = sl[src_uv].uv.copy()
        except ValueError:
            pass
    tmp.free()


def new_mesh_object(
    bpy: Any,
    name: str,
    bm: bmesh.types.BMesh,
    mat: Any,
    *,
    smooth_angle_deg: float | None = 54.0,
    uv_mode: str = "none",
    uv_scale: float = 1.5,
) -> Any:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if uv_mode == "box":
        pbr.apply_box_uvs(bm, scale=uv_scale)
    if smooth_angle_deg is not None:
        thresh = math.radians(smooth_angle_deg)
        sharp = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > thresh]
        if sharp:
            bmesh.ops.split_edges(bm, edges=sharp)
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


def add_tapered_post(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float,
    *,
    segments: int = 7,
    seed: float = 0.0,
    point_tip: bool = True,
) -> None:
    """Organic slightly gnarled split-timber stake with subtle wobble and chamfered tip."""
    v0 = Vector(p0)
    v1 = Vector(p1)
    axis = v1 - v0
    length = axis.length
    if length < 1e-5:
        return
    z_dir = axis / length
    up_ref = Vector((1.0, 0.0, 0.0)) if abs(z_dir.x) < 0.85 else Vector((0.0, 1.0, 0.0))
    x_dir = z_dir.cross(up_ref).normalized()
    y_dir = z_dir.cross(x_dir).normalized()

    tmp = bmesh.new()
    fracs = [0.0, 0.35, 0.72, 0.91, 1.0] if point_tip else [0.0, 0.5, 1.0]
    rings: list[list[bmesh.types.BMVert]] = []
    for fi, t in enumerate(fracs):
        base_r = r0 + (r1 - r0) * t
        if point_tip and fi == len(fracs) - 1:
            base_r = r1 * 0.24
        center = v0 + axis * t
        crook = math.sin(t * math.pi) * 0.011
        center = center + x_dir * (crook * math.cos(seed)) + y_dir * (crook * math.sin(seed))
        ring: list[bmesh.types.BMVert] = []
        for s in range(segments):
            ang = (2.0 * math.pi * s) / segments
            r_jit = base_r * (1.0 + 0.09 * math.sin(seed * 2.1 + s * 1.7 + fi * 1.3))
            pt = center + x_dir * (math.cos(ang) * r_jit) + y_dir * (math.sin(ang) * r_jit)
            ring.append(tmp.verts.new(pt))
        rings.append(ring)

    for k in range(len(rings) - 1):
        for s in range(segments):
            sn = (s + 1) % segments
            tmp.faces.new((rings[k][s], rings[k][sn], rings[k + 1][sn], rings[k + 1][s]))
    tmp.faces.new(list(reversed(rings[0])))
    tmp.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    pbr.apply_box_uvs(tmp, scale=1.4)
    merge_tmp_with_uvs(bm, tmp)


def add_box_uv(
    bm: bmesh.types.BMesh,
    size: tuple[float, float, float],
    loc: tuple[float, float, float],
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    uv_scale: float = 1.6,
    v_range: tuple[float, float] | None = None,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    mat = (
        Matrix.Translation(Vector(loc))
        @ Euler(rot, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    )
    bmesh.ops.transform(tmp, matrix=mat, verts=tmp.verts)
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    pbr.apply_box_uvs(tmp, scale=uv_scale)
    if v_range is not None:
        uv_layer = tmp.loops.layers.uv.active
        v0, v1 = v_range
        span = v1 - v0
        for f in tmp.faces:
            for l in f.loops:
                u, v = l[uv_layer].uv
                l[uv_layer].uv = (u % 1.0, v0 + (v % 1.0) * span)
    merge_tmp_with_uvs(bm, tmp)


# ---------------------------------------------------------------------------
# Sculpted Organic Burlap Sandbag Builder
# ---------------------------------------------------------------------------


def add_sculpted_sandbag(
    bm: bmesh.types.BMesh,
    loc: tuple[float, float, float],
    yaw: float,
    *,
    length: float = 0.80,
    depth: float = 0.48,
    height: float = 0.27,
    pitch: float = 0.0,
    roll: float = 0.0,
    seed: float = 0.0,
    sag_strength: float = 1.0,
    use_mud_band: bool = False,
    clamp_ground: bool = False,
) -> None:
    """Sculpt a realistic, slumped, creased burlap sandbag pillow with pinched sewn ends,
    flared dog-ear corners, stitched end seam lip, gravity sag, and atlas-band UVs.

    Topology: 7 longitudinal stations x 12 radial segments (~168 tris/bag).
    """
    tmp = bmesh.new()
    uv_layer = tmp.loops.layers.uv.verify()

    x_stations = [-0.50, -0.43, -0.26, 0.00, 0.26, 0.43, 0.50]
    w_profile = [0.84, 0.98, 1.06, 1.10, 1.06, 0.98, 0.84]
    h_profile = [0.24, 0.72, 1.02, 1.08, 1.02, 0.72, 0.24]
    u_coords = [0.02, 0.09, 0.27, 0.50, 0.73, 0.91, 0.98]
    segs = 12

    # Atlas V band: dry in [0.015, 0.485], mud in [0.515, 0.985] (clean gutter prevents mip bleed)
    v_min = 0.515 if use_mud_band else 0.015
    v_max = 0.985 if use_mud_band else 0.485
    v_span = v_max - v_min

    flip_u = (int(abs(seed * 13.7)) % 2) == 1
    flip_v = (int(abs(seed * 7.3)) % 2) == 1

    def map_v(local_v: float) -> float:
        lv = (1.0 - local_v) if flip_v else local_v
        return v_min + max(0.0, min(1.0, lv)) * v_span

    asym_x = 0.055 * math.sin(seed * 2.3 + 0.7)
    belly_slump = 0.032 * sag_strength * (0.85 + 0.35 * math.cos(seed * 3.1))
    waist_pinch = 0.045 * (0.6 + 0.4 * math.sin(seed * 1.9))
    end_curl_l = 0.016 * math.sin(seed * 5.1)
    end_curl_r = 0.016 * math.cos(seed * 4.7)

    rings: list[list[bmesh.types.BMVert]] = []
    for idx, (xf, ws, hs) in enumerate(zip(x_stations, w_profile, h_profile)):
        ring: list[bmesh.types.BMVert] = []
        lx = xf * length
        x_norm = xf * 2.0

        drape_z = -belly_slump * (x_norm * x_norm) + 0.014 * sag_strength * (1.0 - x_norm * x_norm)
        drape_z += end_curl_l * max(0.0, -x_norm) + end_curl_r * max(0.0, x_norm)
        bend_y = 0.022 * math.sin(seed * 2.9 + x_norm * 1.6) * (1.0 - 0.35 * abs(x_norm))
        top_indent = waist_pinch * math.exp(-(((x_norm - asym_x) / 0.32) ** 2))

        is_end_lip = idx in (0, len(x_stations) - 1)
        is_seam_shoulder = idx in (1, len(x_stations) - 2)

        for s in range(segs):
            ang = (2.0 * math.pi * s) / segs
            cy = math.cos(ang)
            sz = math.sin(ang)

            sy = math.copysign(abs(cy) ** 0.78, cy)
            sz_p = math.copysign(abs(sz) ** 0.84, sz)

            ear_flare = 1.0 + (0.14 if is_end_lip else (0.06 if is_seam_shoulder else 0.0)) * (cy * cy)
            seam_welt = 0.009 * math.exp(-((sz / 0.18) ** 2))

            ly = sy * (depth * 0.5) * ws * ear_flare + math.copysign(seam_welt, cy) + bend_y
            lz = sz_p * (height * 0.5) * hs + drape_z

            if sz < -0.15:
                flat_factor = (-sz - 0.15) / 0.85
                lz = max(lz, -height * 0.41 + drape_z * 0.45)
                ly *= 1.0 + 0.06 * flat_factor * (1.0 - abs(x_norm) * 0.45)

            if sz > 0.20:
                lz -= top_indent * height * (sz ** 1.4)

            lump_low = 0.048 * math.sin(seed * 1.7 + x_norm * 2.4 + ang * 1.0)
            lump_mid = 0.028 * math.cos(seed * 3.3 - x_norm * 4.2 + ang * 2.0)
            crease_wave = 0.018 * math.sin(seed * 5.7 + x_norm * 5.8 - ang * 3.0) * (0.4 + 0.6 * abs(x_norm))

            lx_local = lx + (0.010 * math.cos(ang * 2.0 + seed) if is_end_lip else 0.0)
            ly_local = ly * (1.0 + lump_low + lump_mid * 0.7)
            lz_local = lz * (1.0 + lump_low * 0.85 + crease_wave)

            ring.append(tmp.verts.new((lx_local, ly_local, lz_local)))
        rings.append(ring)

    # Quad skin with atlas-band UVs
    for k in range(len(rings) - 1):
        ua = (1.0 - u_coords[k]) if flip_u else u_coords[k]
        ub = (1.0 - u_coords[k + 1]) if flip_u else u_coords[k + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            va = map_v(s / segs)
            vb = map_v((s + 1) / segs)
            try:
                f = tmp.faces.new((rings[k][s], rings[k][sn], rings[k + 1][sn], rings[k + 1][s]))
                for loop, uv in zip(f.loops, ((ua, va), (ua, vb), (ub, vb), (ub, va))):
                    loop[uv_layer].uv = uv
            except ValueError:
                pass

    # Sewn pinched end caps
    for end_idx, ring in ((0, rings[0]), (1, rings[-1])):
        cx = sum(v.co.x for v in ring) / segs
        cy = sum(v.co.y for v in ring) / segs
        cz = sum(v.co.z for v in ring) / segs
        lip_dx = -0.016 if end_idx == 0 else 0.016
        c_vert = tmp.verts.new((cx + lip_dx, cy, cz))
        u_end = (0.99 if flip_u else 0.01) if end_idx == 0 else (0.01 if flip_u else 0.99)
        u_ring = (0.98 if flip_u else 0.02) if end_idx == 0 else (0.02 if flip_u else 0.98)
        for s in range(segs):
            sn = (s + 1) % segs
            va = map_v(s / segs)
            vb = map_v((s + 1) / segs)
            vmid = 0.5 * (va + vb)
            verts = (ring[sn], ring[s], c_vert) if end_idx == 0 else (ring[s], ring[sn], c_vert)
            uvs = ((u_ring, vb), (u_ring, va), (u_end, vmid)) if end_idx == 0 else (
                (u_ring, va), (u_ring, vb), (u_end, vmid)
            )
            try:
                f = tmp.faces.new(verts)
                for loop, uv in zip(f.loops, uvs):
                    loop[uv_layer].uv = uv
            except ValueError:
                pass

    xform = Matrix.Translation(Vector(loc)) @ Euler((pitch, roll, yaw), "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    if clamp_ground:
        for v in tmp.verts:
            if v.co.z < 0.0:
                v.co.z = 0.0
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    merge_tmp_with_uvs(bm, tmp)


# ---------------------------------------------------------------------------
# Full Sandbag Bunker Assembly
# ---------------------------------------------------------------------------


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    """Build the high-detail organic sculpted PBR sandbag bunker fighting position."""
    _ = params or {}

    # 1. Unified 1024px Woven Burlap Atlas Material (1024px albedo + 1024px normal + 512px ORM)
    burlap_alb, burlap_rough_512, burlap_bump = gen_unified_burlap_atlas(size=1024)
    mat_burlap = pbr.make_pbr_textured_material(
        "SandbagBurlapAtlasPBR",
        burlap_alb,
        roughness_map=burlap_rough_512,
        bump_map=burlap_bump,
        bump_strength=0.64,
        metallic=0.0,
        jpeg_quality=84,
    )

    # 2. Weathered Split-Timber Stakes & Planks (256px albedo + normal, scalar matte roughness)
    timber_alb, _, timber_bump = pbr.gen_bark_maps(size=256, seed=401, moss=0.34)
    mat_timber = pbr.make_pbr_textured_material(
        "SandbagTimberStakesPBR",
        timber_alb,
        bump_map=timber_bump,
        bump_strength=0.50,
        metallic=0.02,
        roughness=0.88,
        jpeg_quality=80,
    )

    # 3. Rusted Steel Angle-Iron Pickets & Wire Ties (256px albedo + normal, scalar metal/rough)
    steel_alb, _, steel_bump = pbr.gen_brushed_metal_maps(
        size=256, seed=419, base=(0.24, 0.19, 0.16), wear=0.50, rust=0.65
    )
    mat_steel = pbr.make_pbr_textured_material(
        "SandbagSteelPicketsPBR",
        steel_alb,
        bump_map=steel_bump,
        bump_strength=0.45,
        metallic=0.66,
        roughness=0.58,
        jpeg_quality=80,
    )

    def arc_point_and_yaw(u: float) -> tuple[float, float, float]:
        ang = (u - 0.5) * 0.90
        radius = 4.05
        x = math.sin(ang) * radius
        y = (1.0 - math.cos(ang)) * radius - 0.20
        return (x, y, -ang)

    bm_bags = bmesh.new()
    bm_bags.loops.layers.uv.verify()

    course_defs = [
        (0.112, 6, 0.000, 0.55, 0.285, True),
        (0.305, 5, 0.072, 0.52, 0.278, False),
        (0.500, 6, 0.010, 0.49, 0.274, False),
        (0.692, 5, 0.080, 0.47, 0.268, False),
        (0.885, 6, 0.024, 0.45, 0.262, False),
    ]

    bag_idx = 0
    for c_idx, (zc, count, u_margin, depth, height, is_mud) in enumerate(course_defs):
        for i in range(count):
            if c_idx == 4 and i in (2, 3):
                continue

            frac = i / max(1, count - 1)
            u_jitter = 0.014 * math.sin(bag_idx * 3.7 + c_idx * 1.9)
            u = max(0.0, min(1.0, u_margin + frac * (1.0 - 2.0 * u_margin) + u_jitter))
            ax, ay, yaw = arc_point_and_yaw(u)

            nx = -math.sin(yaw)
            ny = math.cos(yaw)
            radial_off = 0.026 * math.sin(bag_idx * 2.8 + c_idx * 1.3)
            z_off = 0.014 * math.cos(bag_idx * 2.1 + c_idx) if c_idx > 0 else 0.0

            base_len = 0.88 if count == 5 else 0.80
            blen = base_len * (0.93 + 0.14 * (0.5 + 0.5 * math.sin(bag_idx * 4.1 + 0.5)))
            bdep = depth * (0.94 + 0.12 * (0.5 + 0.5 * math.cos(bag_idx * 3.3)))
            bhei = height * (0.94 + 0.12 * (0.5 + 0.5 * math.sin(bag_idx * 2.7 + 1.1)))

            yaw_j = 0.075 * math.sin(bag_idx * 1.9 + c_idx * 0.8)
            pitch_j = 0.048 * math.cos(bag_idx * 2.4 + c_idx)
            roll_j = 0.055 * math.sin(bag_idx * 3.1 - c_idx * 0.7)

            use_mud = is_mud or (c_idx == 1 and i in (0, count - 1)) or (c_idx == 1 and i == 2)

            add_sculpted_sandbag(
                bm_bags,
                (ax + nx * radial_off, ay + ny * radial_off, zc + z_off),
                yaw + yaw_j,
                length=blen,
                depth=bdep,
                height=bhei,
                pitch=pitch_j,
                roll=roll_j,
                seed=float(bag_idx) * 1.37 + 0.42,
                sag_strength=1.15 if c_idx >= 3 else 0.90,
                use_mud_band=use_mud,
                clamp_ground=(c_idx == 0),
            )
            bag_idx += 1

    # Organic field-reinforcement bags at wings & one skewed extra bag slumped on rear-left
    flank_bags = [
        ((-1.78, 0.42, 0.105), -0.96, 0.76, 0.48, 0.275, 0.03, -0.05, True, True),
        ((1.79, 0.40, 0.108), 0.88, 0.78, 0.49, 0.278, -0.04, 0.04, True, True),
        ((-1.78, 0.50, 0.290), -0.92, 0.72, 0.44, 0.252, 0.07, -0.09, False, False),
    ]
    for f_idx, (loc, yaw, bl, bd, bh, pit, rol, is_mud, clamp) in enumerate(flank_bags):
        add_sculpted_sandbag(
            bm_bags,
            loc,
            yaw,
            length=bl,
            depth=bd,
            height=bh,
            pitch=pit,
            roll=rol,
            seed=41.5 + f_idx * 5.3,
            sag_strength=1.25,
            use_mud_band=is_mud,
            clamp_ground=clamp,
        )

    # Recessed dark earthen/mud-burlap inner baffle core so zero daylight leaks between joints
    core_us = [0.06, 0.24, 0.42, 0.58, 0.76, 0.94]
    for i in range(len(core_us) - 1):
        u0, u1 = core_us[i], core_us[i + 1]
        p0x, p0y, _ = arc_point_and_yaw(u0)
        p1x, p1y, _ = arc_point_and_yaw(u1)
        seg_len = math.hypot(p1x - p0x, p1y - p0y) + 0.02
        seg_yaw = math.atan2(p1y - p0y, p1x - p0x)
        core_h = 0.54 if i == 2 else 0.70
        add_box_uv(
            bm_bags,
            (seg_len, 0.14, core_h),
            ((p0x + p1x) * 0.5, (p0y + p1y) * 0.5, core_h * 0.5),
            (0.0, 0.0, seg_yaw),
            uv_scale=1.6,
            v_range=(0.54, 0.96),
        )

    new_mesh_object(bpy, "SandbagBunkerBurlapWall", bm_bags, mat_burlap, smooth_angle_deg=62.0)

    # 3. Weathered Split-Timber Revetment Stakes & Rear Bracing Planks
    bm_timber = bmesh.new()
    stake_us = [0.08, 0.22, 0.37, 0.50, 0.63, 0.78, 0.92]
    stake_pts: list[tuple[float, float]] = []
    for idx, u in enumerate(stake_us):
        ax, ay, yaw = arc_point_and_yaw(u)
        nx = -math.sin(yaw)
        ny = math.cos(yaw)
        px = ax + nx * 0.32
        py = ay + ny * 0.32
        stake_pts.append((px, py))
        h = (1.16 if idx not in (2, 3, 4) else 0.92) + 0.04 * math.sin(idx * 2.3)
        lean_x = 0.025 * math.sin(idx * 3.1 + 0.4)
        lean_y = 0.022 * math.cos(idx * 2.7)
        add_tapered_post(
            bm_timber,
            (px, py, 0.0),
            (px + lean_x, py + lean_y, h),
            0.054,
            0.042,
            segments=7,
            seed=float(idx) * 2.1 + 1.0,
            point_tip=True,
        )

    for pz in (0.28, 0.62):
        for i in (0, 2, 4):
            p0 = stake_pts[i]
            p1 = stake_pts[i + 2]
            mid = ((p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5, pz + 0.012 * math.sin(i + pz * 5.0))
            dx = p1[0] - p0[0]
            dy = p1[1] - p0[1]
            seg_len = math.hypot(dx, dy) + 0.10
            seg_yaw = math.atan2(dy, dx)
            tilt = 0.015 * math.cos(i * 2.0 + pz * 3.0)
            add_box_uv(bm_timber, (seg_len, 0.048, 0.135), mid, (0.0, tilt, seg_yaw), uv_scale=1.3)

    new_mesh_object(bpy, "SandbagTimberRevetment", bm_timber, mat_timber, smooth_angle_deg=44.0)

    # 4. Rusted Steel Angle-Iron Wing Pickets & Wire Tie Collars
    bm_steel = bmesh.new()
    for sx in (-1.0, 1.0):
        ax, ay, yaw = arc_point_and_yaw(0.015 if sx < 0 else 0.985)
        px = ax + sx * 0.27
        py = ay + 0.05
        add_box_uv(bm_steel, (0.052, 0.014, 1.12), (px, py, 0.56), (0.02 * sx, -0.03 * sx, yaw), uv_scale=2.2)
        add_box_uv(bm_steel, (0.014, 0.052, 1.10), (px + sx * 0.018, py + 0.018, 0.55), (0.02 * sx, -0.03 * sx, yaw), uv_scale=2.2)
        fx = ax + sx * 0.12
        fy = ay - 0.30
        add_tapered_post(
            bm_steel,
            (fx, fy, 0.0),
            (fx - sx * 0.03, fy + 0.04, 0.68),
            0.018,
            0.016,
            segments=6,
            seed=sx * 7.0,
            point_tip=False,
        )

    for idx, (px, py) in enumerate(stake_pts):
        for wz in (0.28, 0.62):
            add_tapered_post(
                bm_steel,
                (px, py, wz - 0.018),
                (px, py, wz + 0.018),
                0.060,
                0.060,
                segments=7,
                seed=float(idx) + wz,
                point_tip=False,
            )

    new_mesh_object(bpy, "SandbagSteelPickets", bm_steel, mat_steel, smooth_angle_deg=34.0)
