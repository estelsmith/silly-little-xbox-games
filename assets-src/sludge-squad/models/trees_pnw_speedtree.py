"""Photorealistic SpeedTree-style Pacific Northwest Douglas Fir generator for Sludge Squad.

Replaces low-poly cone/strip trees (`dead-pine`) with an authentic Pacific Northwest conifer:
  - Tapered furrowed wet mossy Douglas Fir bark trunk (`512x512` UV-PBR Albedo + Normal + Roughness)
  - 5 splayed moss-dusted root buttresses grounded flush at z = 0
  - Crooked weathered lower dead snag limbs beneath the live canopy
  - Multi-tiered conical whorls of gently drooping, cross-layered alpha-cutout Douglas Fir bough
    cards mapped with a despilled RGBA cutout (`ai-raw/douglas_fir_bough_cutout.png`, zero white
    fringe), exporting glTF 2.0 `alphaMode: "MASK"` (`alphaCutoff: 0.45`) and `doubleSided: true`
    (via `doubleSidedMaterials: ["DouglasFirFoliageMat"]` in `models.json`).

Designed for lean 2-material, 2-draw-call `ThinInstance` batching across Sludge Valley on Xbox.
"""

from __future__ import annotations

import math
import os
from pathlib import Path
import sys
from typing import Any

import bmesh
from mathutils import Euler, Vector

_MODELS_DIR = Path(__file__).resolve().parent
if str(_MODELS_DIR) not in sys.path:
    sys.path.insert(0, str(_MODELS_DIR))

import _pbr_textures as pbr

FOILAGE_CUTOUT_PATH = _MODELS_DIR / "ai-raw" / "douglas_fir_bough_cutout.png"


# ---------------------------------------------------------------------------
# Color & Material Helpers (Packed PBR Bark + glTF MASK Alpha-Cutout Boughs)
# ---------------------------------------------------------------------------


def _srgb_to_linear(c: float) -> float:
    c = max(0.0, min(1.0, float(c)))
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _srgb_tuple_to_linear_rgba(rgb: tuple[float, float, float]) -> tuple[float, float, float, float]:
    return (
        _srgb_to_linear(rgb[0]),
        _srgb_to_linear(rgb[1]),
        _srgb_to_linear(rgb[2]),
        1.0,
    )


def _load_packed_rgba_image(bpy: Any, path: Path, *, colorspace: str = "sRGB") -> Any:
    if not path.is_file():
        raise FileNotFoundError(f"Missing SpeedTree foliage cutout texture: {path}")
    img = bpy.data.images.load(str(path), check_existing=True)
    img.colorspace_settings.name = colorspace
    if img.packed_file is None:
        img.pack()
    img.colorspace_settings.name = colorspace
    return img


def _make_pnw_bark_material(bpy: Any, name: str = "DouglasFirBarkMat") -> Any:
    """512x512 furrowed dark wet mossy Pacific Northwest conifer bark with vertex-color AO."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    albedo_arr, rough_arr, bump_arr = pbr.gen_bark_maps(size=512, seed=137, moss=0.44)
    # Darken bark slightly for authentic damp Pacific Northwest Douglas Fir contrast
    albedo_arr = albedo_arr * 0.88
    nrm_arr = pbr._height_to_normal_rgb(bump_arr, strength=3.1)

    albedo_img = pbr.pack_numpy_texture(f"{name}_Albedo", albedo_arr, jpeg_quality=88, colorspace="sRGB")
    nrm_img = pbr.pack_numpy_texture(f"{name}_Normal", nrm_arr, jpeg_quality=88, colorspace="Non-Color")

    mat = bpy.data.materials.new(name=name)
    if not getattr(mat, "use_nodes", True):
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    albedo_tex = nt.nodes.new("ShaderNodeTexImage")
    albedo_tex.image = albedo_img
    albedo_tex.location = (-560, 260)

    vc = nt.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Col"
    vc.location = (-560, 40)

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0
    mix.location = (-260, 220)
    nt.links.new(albedo_tex.outputs["Color"], mix.inputs[6])
    nt.links.new(vc.outputs["Color"], mix.inputs[7])
    nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])

    nrm_tex = nt.nodes.new("ShaderNodeTexImage")
    nrm_tex.image = nrm_img
    nrm_tex.location = (-560, -220)

    nrm_map = nt.nodes.new("ShaderNodeNormalMap")
    nrm_map.inputs["Strength"].default_value = 1.05
    nrm_map.location = (-260, -220)
    nt.links.new(nrm_tex.outputs["Color"], nrm_map.inputs["Color"])
    nt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])

    # Mean damp-bark roughness (clean 2-texture bark budget for fast KTX2 + StandardMaterial)
    bsdf.inputs["Roughness"].default_value = float(rough_arr.mean())
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.22

    return mat


def _make_douglas_fir_foliage_material(
    bpy: Any,
    name: str = "DouglasFirFoliageMat",
    *,
    roughness: float = 0.68,
    alpha_cutoff: float = 0.45,
) -> Any:
    """Double-sided glTF alpha-MASK Douglas Fir needle bough material with vertex-color canopy AO."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    mat = bpy.data.materials.new(name=name)
    if not getattr(mat, "use_nodes", True):
        mat.use_nodes = True
    mat.use_backface_culling = False
    if hasattr(mat, "blend_method"):
        mat.blend_method = "CLIP"
    if hasattr(mat, "alpha_threshold"):
        mat.alpha_threshold = float(alpha_cutoff)

    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = _load_packed_rgba_image(bpy, FOILAGE_CUTOUT_PATH, colorspace="sRGB")
    tex.extension = "CLIP"
    tex.location = (-560, 220)

    vc = nt.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Col"
    vc.location = (-560, -40)

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0
    mix.location = (-260, 200)
    nt.links.new(tex.outputs["Color"], mix.inputs[6])
    nt.links.new(vc.outputs["Color"], mix.inputs[7])
    nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])

    # ShaderNodeMath GREATER_THAN drives Blender 4.2+/5.x glTF exporter to emit alphaMode="MASK"
    gt = nt.nodes.new("ShaderNodeMath")
    gt.operation = "GREATER_THAN"
    gt.inputs[1].default_value = float(alpha_cutoff)
    gt.location = (-260, -140)
    nt.links.new(tex.outputs["Alpha"], gt.inputs[0])
    nt.links.new(gt.outputs["Value"], bsdf.inputs["Alpha"])

    bsdf.inputs["Roughness"].default_value = float(roughness)
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.30

    return mat


# ---------------------------------------------------------------------------
# BMesh Organic Trunk, Snags & Layered Conifer Bough Card Builders
# ---------------------------------------------------------------------------


def _ensure_layers(bm: bmesh.types.BMesh) -> tuple[Any, Any]:
    uv_layer = bm.loops.layers.uv.verify()
    col_layer = bm.loops.layers.color.get("Col")
    if col_layer is None:
        col_layer = bm.loops.layers.color.new("Col")
    return uv_layer, col_layer


def _finalize_mesh(
    bpy: Any,
    name: str,
    bm: bmesh.types.BMesh,
    mat: Any,
    *,
    recalc_normals: bool = True,
    flatten_bottom_z: float | None = None,
) -> Any:
    if recalc_normals:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    if flatten_bottom_z is not None:
        zf = float(flatten_bottom_z)
        for v in bm.verts:
            if v.co.z < zf:
                v.co.z = zf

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


def _add_uv_tube(
    bm: bmesh.types.BMesh,
    stations: list[tuple[float, float, float, float]],
    *,
    segments: int = 10,
    uv_u_tiles: float = 1.0,
    uv_v_per_meter: float = 0.65,
    cap_start: bool = True,
    cap_end: bool = True,
    flatten_bottom_z: float | None = None,
    flute_count: int = 0,
    flute_amp: float = 0.0,
    flute_decay_t: float = 0.28,
    twist_total: float = 0.0,
    oval_x: float = 1.0,
    oval_y: float = 1.0,
    station_colors: list[tuple[float, float, float, float]] | None = None,
) -> None:
    """Lofted organic bark tube with seam-free cylindrical UVs and per-ring vertex colors."""
    if len(stations) < 2:
        return
    uv_layer, col_layer = _ensure_layers(bm)

    pts = [Vector((s[0], s[1], s[2])) for s in stations]
    rads = [float(s[3]) for s in stations]
    n = len(stations)

    arc_lens = [0.0]
    for i in range(1, n):
        arc_lens.append(arc_lens[-1] + (pts[i] - pts[i - 1]).length)

    t0 = (pts[1] - pts[0]).normalized()
    ref = Vector((0.0, 0.0, 1.0)) if abs(t0.z) < 0.92 else Vector((1.0, 0.0, 0.0))
    u_vec = t0.cross(ref).normalized()
    v_vec = t0.cross(u_vec).normalized()
    prev_t = t0

    rings: list[list[Any]] = []
    ring_cols: list[tuple[float, float, float, float]] = []
    default_col = (1.0, 1.0, 1.0, 1.0)

    for idx, (pt, r) in enumerate(zip(pts, rads)):
        frac = idx / float(max(1, n - 1))
        if idx == 0:
            tangent = (pts[1] - pts[0]).normalized()
        elif idx == n - 1:
            tangent = (pts[-1] - pts[-2]).normalized()
        else:
            tangent = (pts[idx + 1] - pts[idx - 1]).normalized()
            if tangent.length < 1e-6:
                tangent = prev_t

        rot_q = prev_t.rotation_difference(tangent)
        u_vec = (rot_q @ u_vec).normalized()
        v_vec = tangent.cross(u_vec).normalized()
        prev_t = tangent

        flute_w = max(0.0, 1.0 - frac / max(1e-4, flute_decay_t)) if flute_count > 0 else 0.0
        twist = twist_total * frac

        ring: list[Any] = []
        for s in range(segments):
            ang = (s / float(segments)) * math.tau + twist
            flute = 1.0 + flute_amp * flute_w * math.cos(flute_count * ang)
            ca = math.cos(ang) * oval_x
            sa = math.sin(ang) * oval_y
            co = pt + (u_vec * ca + v_vec * sa) * (r * flute)
            if flatten_bottom_z is not None and co.z < flatten_bottom_z:
                co.z = flatten_bottom_z
            ring.append(bm.verts.new(co))
        rings.append(ring)
        ring_cols.append(station_colors[idx] if station_colors is not None else default_col)

    for i in range(n - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        v0 = arc_lens[i] * uv_v_per_meter
        v1 = arc_lens[i + 1] * uv_v_per_meter
        c0 = ring_cols[i]
        c1 = ring_cols[i + 1]
        for s in range(segments):
            sn = (s + 1) % segments
            u0 = (s / float(segments)) * uv_u_tiles
            u1 = ((s + 1) / float(segments)) * uv_u_tiles
            f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            uvs = ((u0, v0), (u1, v0), (u1, v1), (u0, v1))
            cols = (c0, c0, c1, c1)
            for loop, uv, col in zip(f.loops, uvs, cols):
                loop[uv_layer].uv = uv
                loop[col_layer] = col

    if cap_start:
        f_bot = bm.faces.new(list(reversed(rings[0])))
        for s_idx, loop in enumerate(f_bot.loops):
            ang = (s_idx / float(segments)) * math.tau
            loop[uv_layer].uv = (0.5 + 0.35 * math.cos(ang), 0.5 + 0.35 * math.sin(ang))
            loop[col_layer] = ring_cols[0]

    if cap_end:
        f_top = bm.faces.new(rings[-1])
        for s_idx, loop in enumerate(f_top.loops):
            ang = (s_idx / float(segments)) * math.tau
            loop[uv_layer].uv = (0.5 + 0.35 * math.cos(ang), 0.5 + 0.35 * math.sin(ang))
            loop[col_layer] = ring_cols[-1]


def _add_conifer_bough_card(
    bm: bmesh.types.BMesh,
    anchor: Vector,
    fwd: Vector,
    width: float,
    length: float,
    *,
    droop: float = 0.24,
    tip_upturn: float = 0.14,
    v_fold: float = 0.16,
    roll_rad: float = 0.0,
    flip_u: bool = False,
    base_col: tuple[float, float, float, float] = (0.62, 0.68, 0.60, 1.0),
    tip_col: tuple[float, float, float, float] = (0.98, 1.0, 0.94, 1.0),
) -> None:
    """3x2 curved drooping Douglas Fir bough card (12 tris) anchored at stem base (v=0) -> tip (v=1).

    Features natural downward gravity sweep with characteristic Douglas Fir outer-tip upturn
    and subtle V-arch cross-section so needles catch top-down sunlight and side rim light.
    """
    uv_layer, col_layer = _ensure_layers(bm)

    f_dir = fwd.normalized()
    up_world = Vector((0.0, 0.0, 1.0))
    right_raw = f_dir.cross(up_world)
    if right_raw.length < 1e-5:
        right_raw = f_dir.cross(Vector((1.0, 0.0, 0.0)))
    right0 = right_raw.normalized()
    up0 = right0.cross(f_dir).normalized()

    cr, sr = math.cos(roll_rad), math.sin(roll_rad)
    right = right0 * cr + up0 * sr
    up = up0 * cr - right0 * sr

    t_steps = (0.0, 0.36, 0.72, 1.0)
    u_local = (-1.0, 0.0, 1.0)
    u_uvs = (1.0, 0.5, 0.0) if flip_u else (0.0, 0.5, 1.0)
    half_w = width * 0.5

    grid: list[list[Any]] = []
    row_cols: list[tuple[float, float, float, float]] = []

    for t in t_steps:
        # Characteristic Douglas Fir bough silhouette: gentle downward sag mid-span, slight upturn at needle tips
        z_curve = -droop * math.sin(math.pi * (t**0.82)) + tip_upturn * (t**2.2)
        center = anchor + f_dir * (t * length) + up * z_curve

        row: list[Any] = []
        for ul in u_local:
            # Raised central twig spine, drooping needle spray edges
            edge_drop = -v_fold * half_w * (ul * ul) * (0.35 + 0.65 * t)
            co = center + right * (ul * half_w) + up * edge_drop
            row.append(bm.verts.new(co))
        grid.append(row)

        ct = min(1.0, t * 1.1)
        row_cols.append(
            (
                base_col[0] + (tip_col[0] - base_col[0]) * ct,
                base_col[1] + (tip_col[1] - base_col[1]) * ct,
                base_col[2] + (tip_col[2] - base_col[2]) * ct,
                1.0,
            )
        )

    for r in range(3):
        v0, v1 = t_steps[r], t_steps[r + 1]
        c0, c1 = row_cols[r], row_cols[r + 1]
        for c in range(2):
            u0, u1 = u_uvs[c], u_uvs[c + 1]
            f = bm.faces.new((grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]))
            uvs = ((u0, v0), (u1, v0), (u1, v1), (u0, v1))
            cols = (c0, c0, c1, c1)
            for loop, uv, col in zip(f.loops, uvs, cols):
                loop[uv_layer].uv = uv
                loop[col_layer] = col


# ---------------------------------------------------------------------------
# PNW DOUGLAS FIR (`dead-pine`: targetHeight 7.2m, <= 3600 tris, 2 materials)
# ---------------------------------------------------------------------------


def build_douglas_fir(bpy: Any) -> None:
    """Photorealistic SpeedTree-style Pacific Northwest Douglas Fir for Sludge Valley."""
    mat_bark = _make_pnw_bark_material(bpy, "DouglasFirBarkMat")
    mat_foliage = _make_douglas_fir_foliage_material(
        bpy, "DouglasFirFoliageMat", roughness=0.68, alpha_cutoff=0.45
    )

    bm_bark = bmesh.new()
    bm_foliage = bmesh.new()

    # 1. Sculpted tapered Pacific Northwest Douglas Fir trunk (z = 0.0 -> 7.05m)
    trunk_h = 7.05
    ring_count = 13
    trunk_stations: list[tuple[float, float, float, float]] = []
    trunk_cols: list[tuple[float, float, float, float]] = []

    def _trunk_center(t: float) -> tuple[float, float, float]:
        x = 0.08 * math.sin(t * math.pi * 1.15)
        y = -0.06 * math.sin(t * math.pi * 0.90)
        z = t * trunk_h
        return (x, y, z)

    for i in range(ring_count):
        t = i / float(ring_count - 1)
        x, y, z = _trunk_center(t)
        if t < 0.14:
            flare = ((0.14 - t) / 0.14) ** 1.55
            r = 0.255 + 0.185 * flare
        else:
            r = 0.255 * ((1.0 - t) ** 0.72) + 0.032
        trunk_stations.append((x, y, z, r))

        # Ground-contact root AO and shaded inner-canopy bark darkening
        ao = 0.72 + 0.28 * min(1.0, t / 0.22)
        if t > 0.35:
            ao *= 0.88
        trunk_cols.append(_srgb_tuple_to_linear_rgba((ao, ao * 0.99, ao * 0.96)))

    _add_uv_tube(
        bm_bark,
        trunk_stations,
        segments=10,
        uv_u_tiles=1.2,
        uv_v_per_meter=0.58,
        cap_start=True,
        cap_end=True,
        flatten_bottom_z=0.0,
        flute_count=5,
        flute_amp=0.18,
        flute_decay_t=0.22,
        twist_total=0.35,
        station_colors=trunk_cols,
    )

    # 2. 5 splayed mossy surface buttress roots grounded flush on z = 0
    root_specs = (
        (0.18, 0.98, 0.92, 0.14),
        (1.44, 0.88, 0.80, 0.13),
        (2.70, 1.04, 0.96, 0.145),
        (3.96, 0.84, 0.76, 0.125),
        (5.22, 0.94, 0.88, 0.135),
    )
    root_cols = [
        _srgb_tuple_to_linear_rgba((0.86, 0.88, 0.82)),
        _srgb_tuple_to_linear_rgba((0.76, 0.79, 0.72)),
        _srgb_tuple_to_linear_rgba((0.66, 0.70, 0.62)),
        _srgb_tuple_to_linear_rgba((0.60, 0.64, 0.56)),
    ]
    for idx, (az, reach, h_start, r_base) in enumerate(root_specs):
        ca, sa = math.cos(az), math.sin(az)
        swirl = 0.10 * (1.0 if idx % 2 == 0 else -1.0)
        sx, sy = -sa * swirl, ca * swirl
        _add_uv_tube(
            bm_bark,
            [
                (ca * 0.18, sa * 0.18, h_start, r_base * 0.65),
                (ca * (reach * 0.45) + sx, sa * (reach * 0.45) + sy, h_start * 0.42, r_base * 0.88),
                (ca * (reach * 0.80) + sx * 0.6, sa * (reach * 0.80) + sy * 0.6, 0.12, r_base * 0.60),
                (ca * reach, sa * reach, 0.0, r_base * 0.30),
            ],
            segments=6,
            uv_u_tiles=0.75,
            uv_v_per_meter=0.80,
            cap_start=True,
            cap_end=True,
            flatten_bottom_z=0.0,
            oval_x=0.72,
            oval_y=1.28,
            station_colors=root_cols,
        )

    # 3. 4 crooked weathered lower dead snag limbs (authentic PNW forest understory silhouette)
    snag_specs = (
        (0.65, 1.12, 0.88, -0.18, 0.055),
        (2.35, 1.48, 0.76, -0.12, 0.048),
        (4.10, 1.25, 0.94, -0.22, 0.052),
        (5.45, 1.62, 0.70, -0.08, 0.044),
    )
    snag_cols = [
        _srgb_tuple_to_linear_rgba((0.78, 0.78, 0.74)),
        _srgb_tuple_to_linear_rgba((0.72, 0.72, 0.68)),
        _srgb_tuple_to_linear_rgba((0.64, 0.64, 0.60)),
    ]
    for idx, (az, z0, length, dz, rad) in enumerate(snag_specs):
        cx, cy, _ = _trunk_center(z0 / trunk_h)
        ca, sa = math.cos(az), math.sin(az)
        bend = 0.14 * (1.0 if idx % 2 == 0 else -1.0)
        _add_uv_tube(
            bm_bark,
            [
                (cx + ca * 0.14, cy + sa * 0.14, z0, rad),
                (cx + ca * (length * 0.55) - sa * bend, cy + sa * (length * 0.55) + ca * bend, z0 + dz * 0.45, rad * 0.66),
                (cx + ca * length, cy + sa * length, z0 + dz, rad * 0.28),
            ],
            segments=5,
            uv_u_tiles=0.6,
            uv_v_per_meter=1.2,
            cap_start=True,
            cap_end=True,
            station_colors=snag_cols,
        )

    # 4. Multi-tiered SpeedTree Douglas Fir canopy whorls (9 tiers + spire leader crown)
    # Each tier: (z_height, bough_count, bough_length, bough_width, pitch_deg, droop, az_offset)
    tier_specs = (
        (1.68, 7, 2.28, 1.72, -16.0, 0.42, 0.15),
        (2.35, 7, 2.18, 1.66, -13.0, 0.38, 0.62),
        (3.04, 7, 2.02, 1.56, -10.0, 0.34, 0.28),
        (3.72, 6, 1.82, 1.44, -6.0, 0.29, 0.80),
        (4.38, 6, 1.58, 1.28, -2.0, 0.24, 0.36),
        (5.00, 6, 1.32, 1.12, 4.0, 0.19, 0.92),
        (5.58, 5, 1.06, 0.94, 11.0, 0.14, 0.44),
        (6.12, 5, 0.80, 0.76, 20.0, 0.10, 1.02),
        (6.58, 4, 0.58, 0.58, 34.0, 0.06, 0.50),
    )

    for tier_idx, (z_tier, count, b_len, b_wid, pitch_deg, droop, az_off) in enumerate(tier_specs):
        t_h = max(0.0, min(1.0, (z_tier - 1.60) / (6.80 - 1.60)))
        cx, cy, _ = _trunk_center(min(1.0, z_tier / trunk_h))
        # Sunlit top-to-bottom canopy AO gradient (rich dark PNW evergreen base -> sunlit needles near crown)
        sun = 0.68 + 0.32 * t_h

        for i in range(count):
            az = az_off + (i / float(count)) * math.tau + 0.16 * math.sin(tier_idx * 3.1 + i * 2.3)
            ca, sa = math.cos(az), math.sin(az)

            # Subtle natural branch length/elevation jitter so silhouette is organic, never geometric cone
            len_j = b_len * (0.90 + 0.20 * math.sin(tier_idx * 2.7 + i * 1.9))
            wid_j = b_wid * (0.92 + 0.16 * math.cos(tier_idx * 1.8 + i * 2.5))
            z_j = z_tier + 0.14 * math.sin(tier_idx * 4.1 + i * 2.1)
            pitch = math.radians(pitch_deg + 6.5 * math.cos(tier_idx * 2.3 + i * 1.7))

            cp, sp = math.cos(pitch), math.sin(pitch)
            fwd = Vector((ca * cp, sa * cp, sp)).normalized()
            # Anchor slightly inside trunk bark so stems never detach
            anchor = Vector((cx + ca * 0.05, cy + sa * 0.05, z_j))

            hue_j = 0.04 * math.sin(tier_idx * 2.1 + i * 3.3)
            base_c = _srgb_tuple_to_linear_rgba(
                (
                    max(0.45, min(1.0, (0.58 * sun) + hue_j)),
                    max(0.52, min(1.0, (0.66 * sun))),
                    max(0.46, min(1.0, (0.56 * sun) - hue_j * 0.5)),
                )
            )
            tip_c = _srgb_tuple_to_linear_rgba(
                (
                    max(0.72, min(1.0, (0.86 * sun) + hue_j)),
                    max(0.78, min(1.0, (0.94 * sun))),
                    max(0.68, min(1.0, (0.82 * sun) - hue_j * 0.5)),
                )
            )

            # Primary sweeping Douglas Fir bough card (12 tris)
            roll = math.radians(14.0 * math.sin(tier_idx * 1.9 + i * 2.7))
            _add_conifer_bough_card(
                bm_foliage,
                anchor,
                fwd,
                width=wid_j,
                length=len_j,
                droop=droop,
                tip_upturn=droop * 0.42,
                v_fold=0.18,
                roll_rad=roll,
                flip_u=((tier_idx + i) % 2 == 0),
                base_col=base_c,
                tip_col=tip_c,
            )

            # Volumetric companion crossed bough card on lower/mid tiers so side & high-top views look lush
            if tier_idx <= 6:
                cross_roll = roll + math.radians(48.0 if (tier_idx + i) % 2 == 0 else -48.0)
                yaw_q = Euler(
                    (0.0, 0.0, math.radians(14.0 if (tier_idx + i) % 2 == 0 else -14.0)), "XYZ"
                ).to_matrix()
                fwd2 = (yaw_q @ fwd + Vector((0.0, 0.0, 0.09))).normalized()
                _add_conifer_bough_card(
                    bm_foliage,
                    anchor + Vector((0.0, 0.0, 0.10)),
                    fwd2,
                    width=wid_j * 0.86,
                    length=len_j * 0.88,
                    droop=droop * 0.75,
                    tip_upturn=droop * 0.36,
                    v_fold=0.14,
                    roll_rad=cross_roll,
                    flip_u=((tier_idx + i) % 2 == 1),
                    base_col=base_c,
                    tip_col=tip_c,
                )

    # 5. Upright crossed Douglas Fir spire crown leader (closes the apex silhouette cleanly from every angle)
    tx, ty, _ = _trunk_center(0.96)
    spire_base_c = _srgb_tuple_to_linear_rgba((0.76, 0.84, 0.72))
    spire_tip_c = _srgb_tuple_to_linear_rgba((0.96, 1.0, 0.92))
    for k in range(3):
        az = (k / 3.0) * math.pi + 0.35
        # Stand bough nearly vertical around apex leader
        fwd_up = Vector((math.cos(az) * 0.12, math.sin(az) * 0.12, 0.99)).normalized()
        _add_conifer_bough_card(
            bm_foliage,
            Vector((tx, ty, 6.45)),
            fwd_up,
            width=0.64,
            length=0.92,
            droop=0.04,
            tip_upturn=0.02,
            v_fold=0.10,
            roll_rad=az,
            flip_u=(k % 2 == 0),
            base_col=spire_base_c,
            tip_col=spire_tip_c,
        )

    _finalize_mesh(bpy, "DouglasFirTrunk", bm_bark, mat_bark, flatten_bottom_z=0.0)
    _finalize_mesh(bpy, "DouglasFirFoliage", bm_foliage, mat_foliage, recalc_normals=False)


# ---------------------------------------------------------------------------
# Entrypoint
# ---------------------------------------------------------------------------


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "dead-pine")
    if variant in ("dead-pine", "douglas-fir", "pnw-pine"):
        build_douglas_fir(bpy)
    else:
        raise ValueError(f"Unknown trees_pnw_speedtree variant: {variant!r}")
