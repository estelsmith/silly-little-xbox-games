"""Reusable SpeedTree-style organic trunk, root-flare, and alpha-cutout foliage card helpers.

Designed for low-draw-call 2-material tree/foliage assets (bark + double-sided glTF MASK
alpha-cutout bough cards) suitable for Babylon.js `ThinInstance` forest batching on Xbox.
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any

import bmesh
from mathutils import Euler, Vector
import numpy as np

from .pbr_textures import height_to_normal_rgb, pack_numpy_texture, srgb_to_linear_scalar


def srgb_tuple_to_linear_rgba(rgb: tuple[float, float, float]) -> tuple[float, float, float, float]:
    """Convert an sRGB 3-tuple in [0, 1] into a linear RGBA 4-tuple for vertex colors."""
    return (
        srgb_to_linear_scalar(rgb[0]),
        srgb_to_linear_scalar(rgb[1]),
        srgb_to_linear_scalar(rgb[2]),
        1.0,
    )


def despill_alpha_cutout(
    rgba_u8: np.ndarray,
    *,
    alpha_threshold: int = 16,
    dilate_iters: int = 6,
) -> np.ndarray:
    """Bleed opaque edge RGB colors into transparent pixels to prevent mipmap alpha fringes.

    Keeps the original alpha channel intact while replacing RGB on transparent pixels with the
    average of neighboring opaque pixels across `dilate_iters` morphological dilation passes.
    """
    out = np.asarray(rgba_u8, dtype=np.uint8).copy()
    if out.ndim != 3 or out.shape[2] != 4:
        raise ValueError(f"Expected (H, W, 4) uint8 RGBA array, got {out.shape}")

    rgb = out[:, :, :3].astype(np.float32)
    valid = out[:, :, 3] > int(alpha_threshold)

    for _ in range(max(1, int(dilate_iters))):
        if bool(valid.all()):
            break
        accum = np.zeros_like(rgb)
        count = np.zeros(valid.shape, dtype=np.float32)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dy == 0 and dx == 0:
                    continue
                shifted_valid = np.roll(np.roll(valid, dy, axis=0), dx, axis=1)
                if dy > 0:
                    shifted_valid[:dy, :] = False
                elif dy < 0:
                    shifted_valid[dy:, :] = False
                if dx > 0:
                    shifted_valid[:, :dx] = False
                elif dx < 0:
                    shifted_valid[:, dx:] = False

                shifted_rgb = np.roll(np.roll(rgb, dy, axis=0), dx, axis=1)
                mask_f = shifted_valid.astype(np.float32)
                accum += shifted_rgb * mask_f[:, :, None]
                count += mask_f

        fill = (~valid) & (count > 0.0)
        if not bool(fill.any()):
            break
        rgb[fill] = accum[fill] / count[fill, None]
        valid = valid | fill

    out[:, :, :3] = np.clip(np.round(rgb), 0, 255).astype(np.uint8)
    return out


def load_packed_rgba_image(bpy: Any, image_path: Path | str, *, colorspace: str = "sRGB") -> Any:
    """Load an RGBA cutout texture into Blender and pack it for self-contained glTF export."""
    path_obj = Path(image_path)
    if not path_obj.is_file():
        raise FileNotFoundError(f"Missing foliage cutout texture: {path_obj}")
    img = bpy.data.images.load(str(path_obj), check_existing=True)
    img.colorspace_settings.name = colorspace
    if img.packed_file is None:
        img.pack()
    img.colorspace_settings.name = colorspace
    return img


def make_bark_material(
    bpy: Any,
    name: str,
    *,
    albedo_arr: np.ndarray,
    bump_arr: np.ndarray,
    roughness: float = 0.82,
    normal_strength: float = 1.0,
    normal_height_scale: float = 3.0,
    specular_ior: float = 0.22,
    jpeg_quality: int = 88,
) -> Any:
    """Create a 2-texture (Albedo + Normal) PBR bark material with vertex-color AO multiply."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    nrm_arr = height_to_normal_rgb(bump_arr, strength=normal_height_scale)
    albedo_img = pack_numpy_texture(
        bpy, f"{name}_Albedo", albedo_arr, jpeg_quality=jpeg_quality, colorspace="sRGB"
    )
    nrm_img = pack_numpy_texture(
        bpy, f"{name}_Normal", nrm_arr, jpeg_quality=jpeg_quality, colorspace="Non-Color"
    )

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
    nrm_map.inputs["Strength"].default_value = float(normal_strength)
    nrm_map.location = (-260, -220)
    nt.links.new(nrm_tex.outputs["Color"], nrm_map.inputs["Color"])
    nt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Roughness"].default_value = max(0.04, min(1.0, float(roughness)))
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = float(specular_ior)

    return mat


def make_alpha_cutout_foliage_material(
    bpy: Any,
    name: str,
    cutout_path: Path | str,
    *,
    roughness: float = 0.68,
    alpha_cutoff: float = 0.45,
    specular_ior: float = 0.30,
) -> Any:
    """Create a double-sided glTF `alphaMode: MASK` foliage material with vertex-color AO.

    Remember to also add `name` to `doubleSidedMaterials` in `models.json` if needed.
    """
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
    tex.image = load_packed_rgba_image(bpy, cutout_path, colorspace="sRGB")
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

    # ShaderNodeMath GREATER_THAN drives Blender 4.2+/5.x glTF exporter to emit alphaMode="MASK".
    gt = nt.nodes.new("ShaderNodeMath")
    gt.operation = "GREATER_THAN"
    gt.inputs[1].default_value = float(alpha_cutoff)
    gt.location = (-260, -140)
    nt.links.new(tex.outputs["Alpha"], gt.inputs[0])
    nt.links.new(gt.outputs["Value"], bsdf.inputs["Alpha"])

    bsdf.inputs["Roughness"].default_value = max(0.04, min(1.0, float(roughness)))
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = float(specular_ior)

    return mat


def _ensure_layers(bm: Any) -> tuple[Any, Any]:
    uv_layer = bm.loops.layers.uv.verify()
    col_layer = bm.loops.layers.color.get("Col")
    if col_layer is None:
        col_layer = bm.loops.layers.color.new("Col")
    return uv_layer, col_layer


def add_uv_tube(
    bm: Any,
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
    """Loft an organic bark tube with seam-free cylindrical UVs, root fluting, and vertex colors."""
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


def add_root_buttresses(
    bm: Any,
    root_specs: list[tuple[float, float, float, float]] | tuple[tuple[float, float, float, float], ...],
    *,
    inner_radius: float = 0.18,
    segments: int = 6,
    flatten_bottom_z: float = 0.0,
    station_colors: list[tuple[float, float, float, float]] | None = None,
) -> None:
    """Add splayed root flare buttresses grounded flush at `flatten_bottom_z`.

    Each entry in `root_specs` is `(azimuth_rad, reach_m, start_height_m, base_radius_m)`.
    """
    cols = station_colors or [
        srgb_tuple_to_linear_rgba((0.86, 0.88, 0.82)),
        srgb_tuple_to_linear_rgba((0.76, 0.79, 0.72)),
        srgb_tuple_to_linear_rgba((0.66, 0.70, 0.62)),
        srgb_tuple_to_linear_rgba((0.60, 0.64, 0.56)),
    ]
    for idx, (az, reach, h_start, r_base) in enumerate(root_specs):
        ca, sa = math.cos(az), math.sin(az)
        swirl = 0.10 * (1.0 if idx % 2 == 0 else -1.0)
        sx, sy = -sa * swirl, ca * swirl
        add_uv_tube(
            bm,
            [
                (ca * inner_radius, sa * inner_radius, h_start, r_base * 0.65),
                (ca * (reach * 0.45) + sx, sa * (reach * 0.45) + sy, h_start * 0.42, r_base * 0.88),
                (ca * (reach * 0.80) + sx * 0.6, sa * (reach * 0.80) + sy * 0.6, 0.12, r_base * 0.60),
                (ca * reach, sa * reach, flatten_bottom_z, r_base * 0.30),
            ],
            segments=segments,
            uv_u_tiles=0.75,
            uv_v_per_meter=0.80,
            cap_start=True,
            cap_end=True,
            flatten_bottom_z=flatten_bottom_z,
            oval_x=0.72,
            oval_y=1.28,
            station_colors=cols,
        )


def add_foliage_bough_card(
    bm: Any,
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
    """Build a 3x2 curved alpha-cutout bough card (12 tris) from stem base (v=0) to tip (v=1)."""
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
        z_curve = -droop * math.sin(math.pi * (t**0.82)) + tip_upturn * (t**2.2)
        center = anchor + f_dir * (t * length) + up * z_curve

        row: list[Any] = []
        for ul in u_local:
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


def add_canopy_whorl_tier(
    bm: Any,
    center_xy: tuple[float, float],
    z_height: float,
    count: int,
    *,
    length: float,
    width: float,
    pitch_deg: float,
    droop: float,
    az_offset: float = 0.0,
    crossed: bool = True,
    base_col: tuple[float, float, float, float] = (0.58, 0.66, 0.56, 1.0),
    tip_col: tuple[float, float, float, float] = (0.90, 0.96, 0.86, 1.0),
    seed: int = 0,
) -> None:
    """Populate one radial whorl tier of organic drooping foliage bough cards."""
    cx, cy = center_xy
    for i in range(max(1, int(count))):
        az = az_offset + (i / float(count)) * math.tau + 0.16 * math.sin(seed * 3.1 + i * 2.3)
        ca, sa = math.cos(az), math.sin(az)

        len_j = length * (0.90 + 0.20 * math.sin(seed * 2.7 + i * 1.9))
        wid_j = width * (0.92 + 0.16 * math.cos(seed * 1.8 + i * 2.5))
        z_j = z_height + 0.14 * math.sin(seed * 4.1 + i * 2.1)
        pitch = math.radians(pitch_deg + 6.5 * math.cos(seed * 2.3 + i * 1.7))

        cp, sp = math.cos(pitch), math.sin(pitch)
        fwd = Vector((ca * cp, sa * cp, sp)).normalized()
        anchor = Vector((cx + ca * 0.05, cy + sa * 0.05, z_j))
        roll = math.radians(14.0 * math.sin(seed * 1.9 + i * 2.7))

        add_foliage_bough_card(
            bm,
            anchor,
            fwd,
            width=wid_j,
            length=len_j,
            droop=droop,
            tip_upturn=droop * 0.42,
            v_fold=0.18,
            roll_rad=roll,
            flip_u=((seed + i) % 2 == 0),
            base_col=base_col,
            tip_col=tip_col,
        )

        if crossed:
            cross_roll = roll + math.radians(48.0 if (seed + i) % 2 == 0 else -48.0)
            yaw_q = Euler(
                (0.0, 0.0, math.radians(14.0 if (seed + i) % 2 == 0 else -14.0)), "XYZ"
            ).to_matrix()
            fwd2 = (yaw_q @ fwd + Vector((0.0, 0.0, 0.09))).normalized()
            add_foliage_bough_card(
                bm,
                anchor + Vector((0.0, 0.0, 0.10)),
                fwd2,
                width=wid_j * 0.86,
                length=len_j * 0.88,
                droop=droop * 0.75,
                tip_upturn=droop * 0.36,
                v_fold=0.14,
                roll_rad=cross_roll,
                flip_u=((seed + i) % 2 == 1),
                base_col=base_col,
                tip_col=tip_col,
            )


def finalize_foliage_mesh(
    bpy: Any,
    name: str,
    bm: Any,
    mat: Any,
    *,
    recalc_normals: bool = True,
    flatten_bottom_z: float | None = None,
) -> Any:
    """Convert a BMesh into a smooth-shaded linked Blender object with `mat` assigned."""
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
