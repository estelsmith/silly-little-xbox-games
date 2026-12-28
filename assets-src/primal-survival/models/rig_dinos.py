"""Mesh-adaptive skeletal auto-rigger and animation baker for Primal Survival dinosaurs.

Invoked as the `editScript` for all 11 dinosaur entries in `assets-src/primal-survival/models.json`.
Performs the full pre-rig normalization pipeline so Blender's glTF exporter receives a cleanly
decimated, world-normalized (`1:1` scale, `-Y` forward, `+Z` up, `z_min = 0`) skinned mesh with
deterministic region-gated capsule weights + Laplacian smoothing (NEVER `ARMATURE_AUTO`, which
fails on Hunyuan3D meshes) and 3 baked glTF skeletal animations (`Idle`, `Walk`, `Attack`).

4 Mesh-Adaptive Skeleton Archetypes (`<= 18` bones each):
  - `biped`     (14 bones): dodo, dilophosaur, raptor, carno, trex
  - `quadruped` (18 bones): parasaur, trike, stego, anky
  - `flyer`     (13 bones): pteranodon
  - `aquatic`   (8 bones) : megalodon
"""

from __future__ import annotations

import importlib.util
import math
from pathlib import Path
import sys
from typing import Any

from mathutils import Euler, Vector


# ---------------------------------------------------------------------------
# Helpers: Edit AI Hero Delegation + Pre-Rig Decimation & World Normalization
# ---------------------------------------------------------------------------


def _load_edit_ai_hero() -> Any:
    helper_path = Path(__file__).resolve().parent / "edit_ai_hero.py"
    spec = importlib.util.spec_from_file_location("_slxg_edit_ai_hero", str(helper_path))
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Unable to load edit_ai_hero.py from {helper_path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules["_slxg_edit_ai_hero"] = module
    spec.loader.exec_module(module)
    return module


def _flatten_mesh_hierarchy(bpy: Any) -> list[Any]:
    """Detach mesh objects from imported glTF empties while preserving world transforms."""
    scene = bpy.context.scene
    bpy.context.view_layer.update()

    mesh_objs = [o for o in scene.objects if o.type == "MESH"]
    for obj in mesh_objs:
        if obj.parent is not None:
            mw = obj.matrix_world.copy()
            obj.parent = None
            obj.matrix_world = mw

    # Remove leftover empty wrapper nodes so Armature becomes the sole clean root
    for obj in list(scene.objects):
        if obj.type == "EMPTY":
            bpy.data.objects.remove(obj, do_unlink=True)

    bpy.context.view_layer.update()
    return [o for o in scene.objects if o.type == "MESH"]


def _compute_mesh_world_bounds(bpy: Any, mesh_objs: list[Any]) -> tuple[Vector, Vector]:
    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    min_v = Vector((math.inf, math.inf, math.inf))
    max_v = Vector((-math.inf, -math.inf, -math.inf))
    found = False

    for obj in mesh_objs:
        eval_obj = obj.evaluated_get(depsgraph)
        mesh = eval_obj.to_mesh()
        try:
            mw = eval_obj.matrix_world
            for v in mesh.vertices:
                co = mw @ v.co
                min_v.x = min(min_v.x, co.x)
                min_v.y = min(min_v.y, co.y)
                min_v.z = min(min_v.z, co.z)
                max_v.x = max(max_v.x, co.x)
                max_v.y = max(max_v.y, co.y)
                max_v.z = max(max_v.z, co.z)
                found = True
        finally:
            eval_obj.to_mesh_clear()

    if not found:
        raise RuntimeError("No vertices found in dinosaur mesh objects")
    return min_v, max_v


def _decimate_and_normalize_meshes(
    bpy: Any,
    mesh_objs: list[Any],
    params: dict[str, Any],
) -> None:
    """Apply decimation, facing rotation, targetHeight, bottom-center pivot, and identity bake."""
    if not mesh_objs:
        return

    # 1. Facing rotation (optional)
    facing_deg = float(params.get("facingRotationDeg", 0.0))
    if abs(facing_deg) > 1e-6:
        rot = Euler((0.0, 0.0, math.radians(facing_deg)), "XYZ").to_matrix().to_4x4()
        for obj in mesh_objs:
            obj.matrix_world = rot @ obj.matrix_world

    # 2. Apply decimation modifier cleanly BEFORE rigging so weights live on final topology
    decimate_ratio = float(params.get("decimateRatio", 1.0))
    if 0.0 < decimate_ratio < 0.9999:
        for obj in mesh_objs:
            bpy.ops.object.select_all(action="DESELECT")
            obj.select_set(True)
            bpy.context.view_layer.objects.active = obj
            mod = obj.modifiers.new(name="_SLXG_PreRigDecimate", type="DECIMATE")
            mod.decimate_type = "COLLAPSE"
            mod.ratio = decimate_ratio
            bpy.ops.object.modifier_apply(modifier=mod.name)

    # 3. Scale uniformly to targetHeight
    target_height = params.get("targetHeight")
    if target_height is not None:
        min_v, max_v = _compute_mesh_world_bounds(bpy, mesh_objs)
        dims = max_v - min_v
        if dims.z > 1e-6:
            scale_factor = float(target_height) / dims.z
            if abs(scale_factor - 1.0) > 1e-6:
                for obj in mesh_objs:
                    obj.location *= scale_factor
                    obj.scale *= scale_factor

    # 4. Seat pivot (default bottom-center: cx=0, cy=0, min_z=0)
    pivot = str(params.get("pivot", "bottom-center"))
    if pivot in ("bottom-center", "center"):
        min_v, max_v = _compute_mesh_world_bounds(bpy, mesh_objs)
        cx = (min_v.x + max_v.x) * 0.5
        cy = (min_v.y + max_v.y) * 0.5
        cz = min_v.z if pivot == "bottom-center" else (min_v.z + max_v.z) * 0.5
        offset = Vector((-cx, -cy, -cz))
        for obj in mesh_objs:
            obj.location += offset

    # 5. Bake world transforms to identity (1:1 meters, zero rotation/translation)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in mesh_objs:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_objs[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Re-ensure smooth shading on final decimated faces
    for obj in mesh_objs:
        mesh = obj.data
        if mesh is not None and len(mesh.polygons) > 0:
            mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
            mesh.update()

    bpy.context.view_layer.update()


# ---------------------------------------------------------------------------
# Geometry Analysis & Mesh-Adaptive Skeleton Fitting
# ---------------------------------------------------------------------------


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def _lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def _kmeans_xy(pts: list[Vector], k: int, iters: int = 24) -> list[tuple[float, float]]:
    """Deterministic farthest-point k-means in XY plane for foot cluster detection."""
    if not pts:
        return [(0.0, 0.0)] * k
    if len(pts) <= k:
        out = [(p.x, p.y) for p in pts]
        while len(out) < k:
            out.append(out[-1])
        return out

    cx = sum(p.x for p in pts) / len(pts)
    cy = sum(p.y for p in pts) / len(pts)
    seeds: list[Vector] = [max(pts, key=lambda p: (p.x - cx) ** 2 + (p.y - cy) ** 2)]
    while len(seeds) < k:
        nxt = max(
            pts,
            key=lambda p: min((p.x - s.x) ** 2 + (p.y - s.y) ** 2 for s in seeds),
        )
        seeds.append(nxt)

    centers = [(s.x, s.y) for s in seeds]
    for _ in range(iters):
        clusters: list[list[Vector]] = [[] for _ in range(k)]
        for p in pts:
            bi = min(
                range(k),
                key=lambda i: (p.x - centers[i][0]) ** 2 + (p.y - centers[i][1]) ** 2,
            )
            clusters[bi].append(p)
        updated: list[tuple[float, float]] = []
        for i, cl in enumerate(clusters):
            if cl:
                updated.append(
                    (
                        sum(p.x for p in cl) / len(cl),
                        sum(p.y for p in cl) / len(cl),
                    )
                )
            else:
                updated.append(centers[i])
        centers = updated
    return centers


def _slice_centroid_y(
    pts: list[Vector],
    y_target: float,
    half_width: float,
    *,
    z_min: float | None = None,
    z_max: float | None = None,
    x_abs_max: float | None = None,
    z_percentile: float = 0.5,
) -> Vector:
    """Compute anatomical spine/tail/neck centerline point at a given Y slice."""
    hw = max(0.02, half_width)
    sub: list[Vector] = []
    for scale in (1.0, 1.8, 3.2, 6.0):
        w = hw * scale
        sub = [
            p
            for p in pts
            if abs(p.y - y_target) <= w
            and (z_min is None or p.z >= z_min)
            and (z_max is None or p.z <= z_max)
            and (x_abs_max is None or abs(p.x) <= x_abs_max)
        ]
        if len(sub) >= 8:
            break
    if not sub:
        sub = [p for p in pts if abs(p.y - y_target) <= hw * 6.0] or pts

    mx = sum(p.x for p in sub) / len(sub)
    zs = sorted(p.z for p in sub)
    zi = _clamp(int(round((len(zs) - 1) * z_percentile)), 0, len(zs) - 1)
    mz = zs[int(zi)]
    return Vector((mx, y_target, mz))


def _column_centroid_z(
    pts: list[Vector],
    x_ref: float,
    y_ref: float,
    z_lo: float,
    z_hi: float,
    xy_rad: float,
) -> Vector:
    """Find centroid inside a vertical limb column slice."""
    r2 = xy_rad * xy_rad
    sub = [
        p
        for p in pts
        if z_lo <= p.z <= z_hi and ((p.x - x_ref) ** 2 + (p.y - y_ref) ** 2) <= r2
    ]
    if len(sub) < 6:
        r2_wide = (xy_rad * 1.8) ** 2
        sub = [
            p
            for p in pts
            if z_lo <= p.z <= z_hi
            and ((p.x - x_ref) ** 2 + (p.y - y_ref) ** 2) <= r2_wide
        ]
    z_mid = 0.5 * (z_lo + z_hi)
    if not sub:
        return Vector((x_ref, y_ref, z_mid))
    return Vector(
        (
            sum(p.x for p in sub) / len(sub),
            sum(p.y for p in sub) / len(sub),
            z_mid,
        )
    )


def _wing_slice_x(
    pts: list[Vector],
    x_target: float,
    half_width: float,
    *,
    y_max: float,
) -> Vector:
    """Compute wing chord centroid at a given X span coordinate."""
    hw = max(0.05, half_width)
    sub: list[Vector] = []
    for scale in (1.0, 1.8, 3.0):
        w = hw * scale
        sub = [p for p in pts if abs(p.x - x_target) <= w and p.y <= y_max]
        if len(sub) >= 6:
            break
    if not sub:
        return Vector((x_target, 0.0, 0.8))
    my = sum(p.y for p in sub) / len(sub)
    mz = sum(p.z for p in sub) / len(sub)
    return Vector((x_target, my, mz))


def _point_to_segment_dist(p: Vector, a: Vector, b: Vector) -> float:
    ab = b - a
    len_sq = ab.length_squared
    if len_sq < 1e-10:
        return (p - a).length
    t = _clamp((p - a).dot(ab) / len_sq, 0.0, 1.0)
    proj = a + ab * t
    return (p - proj).length


# BoneSpec: (name, parent_name, head, tail, roll_z_target)
BoneSpec = tuple[str, str | None, Vector, Vector, Vector]


def _ensure_min_bone_len(head: Vector, tail: Vector, fallback_dir: Vector, min_len: float) -> Vector:
    if (tail - head).length < min_len:
        return head + fallback_dir.normalized() * min_len
    return tail


def _build_biped_skeleton(
    pts: list[Vector],
    species: str,
) -> tuple[list[BoneSpec], dict[str, Any]]:
    xs = [p.x for p in pts]
    ys = [p.y for p in pts]
    zs = [p.z for p in pts]
    xmin, xmax = min(xs), max(xs)
    ymin, ymax = min(ys), max(ys)
    zmin, zmax = min(zs), max(zs)
    W = max(1e-3, xmax - xmin)
    L = max(1e-3, ymax - ymin)
    H = max(1e-3, zmax - zmin)

    # 1. Detect Left/Right feet via 2-means on lowest 14% of height
    foot_pts = [p for p in pts if p.z <= zmin + 0.14 * H]
    foot_centers = sorted(_kmeans_xy(foot_pts, 2), key=lambda c: c[0])
    fl_xy, fr_xy = foot_centers[0], foot_centers[1]
    mid_x = 0.5 * (fl_xy[0] + fr_xy[0])
    avg_foot_y = 0.5 * (fl_xy[1] + fr_xy[1])

    # 2. Estimate crotch & hip height
    if species == "dodo":
        crotch_z = 0.24 * H
        hip_z = 0.37 * H
        knee_z = 0.21 * H
    else:
        crotch_zs = [
            p.z
            for p in pts
            if abs(p.x - mid_x) < 0.08 * H and abs(p.y - avg_foot_y) < 0.22 * H
        ]
        crotch_z = min(crotch_zs) if crotch_zs else 0.33 * H
        crotch_z = _clamp(crotch_z, 0.25 * H, 0.42 * H)
        hip_z = _clamp(crotch_z + 0.17 * H, 0.44 * H, 0.56 * H)
        knee_z = _clamp(crotch_z * 0.80, 0.20 * H, 0.31 * H)

    leg_rad = max(0.14 * W, 0.08 * H)

    def trace_leg(fxy: tuple[float, float], side_sign: float) -> tuple[Vector, Vector, Vector, Vector]:
        fx, fy = fxy
        ankle = _column_centroid_z(pts, fx, fy, 0.03 * H, 0.14 * H, leg_rad)
        ankle.z = 0.07 * H
        foot_tip = Vector((ankle.x, ankle.y - 0.075 * L, 0.02 * H))
        knee = _column_centroid_z(pts, ankle.x, ankle.y, knee_z - 0.05 * H, knee_z + 0.05 * H, leg_rad * 1.15)
        knee.z = knee_z
        # Bias knee slightly forward for natural theropod/bird leg geometry
        knee.y = _lerp(knee.y, ankle.y - 0.02 * L, 0.25)
        hip = _column_centroid_z(pts, knee.x, knee.y, hip_z - 0.06 * H, hip_z + 0.06 * H, leg_rad * 1.35)
        # Keep hip cleanly on its own side of centerline
        hip.x = side_sign * max(abs(hip.x - mid_x), 0.14 * W) + mid_x
        hip.z = hip_z
        return hip, knee, ankle, foot_tip

    hip_l, knee_l, ankle_l, ftip_l = trace_leg(fl_xy, -1.0)
    hip_r, knee_r, ankle_r, ftip_r = trace_leg(fr_xy, +1.0)

    # 3. Torso, Neck, Head & Tail centerline (excluding legs below crotch)
    pelvis_y = 0.5 * (hip_l.y + hip_r.y)
    slice_hw = 0.06 * L
    min_bl = 0.03 * H

    p_pelvis_head = _slice_centroid_y(pts, pelvis_y + 0.03 * L, slice_hw, z_min=crotch_z)
    p_pelvis_head.x = mid_x
    p_pelvis_head.z = _lerp(p_pelvis_head.z, hip_z + 0.04 * H, 0.5)

    p_pelvis_tail = _slice_centroid_y(pts, pelvis_y - 0.07 * L, slice_hw, z_min=crotch_z)
    p_pelvis_tail.x = mid_x
    p_pelvis_tail = _ensure_min_bone_len(p_pelvis_head, p_pelvis_tail, Vector((0.0, -1.0, 0.0)), min_bl)

    y_chest = _lerp(pelvis_y, ymin, 0.42 if species != "dodo" else 0.36)
    y_neck = _lerp(pelvis_y, ymin, 0.72 if species != "dodo" else 0.64)
    y_head = _lerp(pelvis_y, ymin, 0.94)

    p_chest = _slice_centroid_y(pts, y_chest, slice_hw, z_min=crotch_z)
    p_neck = _slice_centroid_y(pts, y_neck, slice_hw, z_min=crotch_z)
    p_head = _slice_centroid_y(pts, y_head, slice_hw, z_min=crotch_z * 0.8)

    p_chest = _ensure_min_bone_len(p_pelvis_tail, p_chest, Vector((0.0, -1.0, 0.2)), min_bl)
    p_neck = _ensure_min_bone_len(p_chest, p_neck, Vector((0.0, -1.0, 0.3)), min_bl)
    p_head = _ensure_min_bone_len(p_neck, p_head, Vector((0.0, -1.0, 0.0)), min_bl)

    y_t1 = _lerp(p_pelvis_head.y, ymax, 0.33)
    y_t2 = _lerp(p_pelvis_head.y, ymax, 0.66)
    y_t3 = _lerp(p_pelvis_head.y, ymax, 0.94)

    p_t1 = _slice_centroid_y(pts, y_t1, slice_hw, z_min=crotch_z * 0.7)
    p_t2 = _slice_centroid_y(pts, y_t2, slice_hw, z_min=crotch_z * 0.7)
    p_t3 = _slice_centroid_y(pts, y_t3, slice_hw, z_min=crotch_z * 0.7)

    p_t1 = _ensure_min_bone_len(p_pelvis_head, p_t1, Vector((0.0, 1.0, 0.0)), min_bl)
    p_t2 = _ensure_min_bone_len(p_t1, p_t2, Vector((0.0, 1.0, 0.0)), min_bl)
    p_t3 = _ensure_min_bone_len(p_t2, p_t3, Vector((0.0, 1.0, 0.0)), min_bl)

    up_z = Vector((0.0, 0.0, 1.0))
    fwd_y = Vector((0.0, -1.0, 0.0))

    bones: list[BoneSpec] = [
        ("Pelvis", None, p_pelvis_head, p_pelvis_tail, up_z),
        ("Spine", "Pelvis", p_pelvis_tail, p_chest, up_z),
        ("Neck", "Spine", p_chest, p_neck, up_z),
        ("Head", "Neck", p_neck, p_head, up_z),
        ("Tail1", "Pelvis", p_pelvis_head, p_t1, up_z),
        ("Tail2", "Tail1", p_t1, p_t2, up_z),
        ("Tail3", "Tail2", p_t2, p_t3, up_z),
        ("Thigh_L", "Pelvis", hip_l, knee_l, fwd_y),
        ("Shin_L", "Thigh_L", knee_l, ankle_l, fwd_y),
        ("Foot_L", "Shin_L", ankle_l, ftip_l, up_z),
        ("Thigh_R", "Pelvis", hip_r, knee_r, fwd_y),
        ("Shin_R", "Thigh_R", knee_r, ankle_r, fwd_y),
        ("Foot_R", "Shin_R", ankle_r, ftip_r, up_z),
    ]

    # Measure actual feet strictly near the ground (<= 0.16*H) so hanging raptor forearms never pollute foot Y bounds!
    low_l_ys = [p.y for p in pts if p.z <= 0.16 * H and p.x < mid_x]
    low_r_ys = [p.y for p in pts if p.z <= 0.16 * H and p.x >= mid_x]
    low_l_ymin = (min(low_l_ys) if low_l_ys else min(fl_xy[1], ankle_l.y)) - 0.05 * H
    low_l_ymax = (max(low_l_ys) if low_l_ys else max(fl_xy[1], ankle_l.y)) + 0.08 * H
    low_r_ymin = (min(low_r_ys) if low_r_ys else min(fr_xy[1], ankle_r.y)) - 0.05 * H
    low_r_ymax = (max(low_r_ys) if low_r_ys else max(fr_xy[1], ankle_r.y)) + 0.08 * H

    front_pad = (0.11 if species == "raptor" else 0.16) * H
    thigh_l_ymin = min(hip_l.y, knee_l.y, ankle_l.y) - front_pad
    thigh_l_ymax = max(hip_l.y, knee_l.y, ankle_l.y, fl_xy[1]) + 0.18 * H
    thigh_r_ymin = min(hip_r.y, knee_r.y, ankle_r.y) - front_pad
    thigh_r_ymax = max(hip_r.y, knee_r.y, ankle_r.y, fr_xy[1]) + 0.18 * H

    meta = {
        "W": W,
        "L": L,
        "H": H,
        "mid_x": mid_x,
        "crotch_z": crotch_z,
        "hip_z": hip_z,
        "knee_z": knee_z,
        "pelvis_head_y": p_pelvis_head.y,
        "chest_y": p_chest.y,
        "low_l_ymin": low_l_ymin,
        "low_l_ymax": low_l_ymax,
        "low_r_ymin": low_r_ymin,
        "low_r_ymax": low_r_ymax,
        "thigh_l_ymin": thigh_l_ymin,
        "thigh_l_ymax": thigh_l_ymax,
        "thigh_r_ymin": thigh_r_ymin,
        "thigh_r_ymax": thigh_r_ymax,
        "hip_l": hip_l,
        "hip_r": hip_r,
        "knee_l": knee_l,
        "knee_r": knee_r,
    }
    return bones, meta


def _build_quadruped_skeleton(
    pts: list[Vector],
    species: str,
) -> tuple[list[BoneSpec], dict[str, Any]]:
    xs = [p.x for p in pts]
    ys = [p.y for p in pts]
    zs = [p.z for p in pts]
    xmin, xmax = min(xs), max(xs)
    ymin, ymax = min(ys), max(ys)
    zmin, zmax = min(zs), max(zs)
    W = max(1e-3, xmax - xmin)
    L = max(1e-3, ymax - ymin)
    H = max(1e-3, zmax - zmin)

    # 1. Detect all 4 feet deterministically (handles curved stego cleanly!)
    foot_pts = [p for p in pts if p.z <= zmin + 0.16 * H]
    centers_4 = sorted(_kmeans_xy(foot_pts, 4), key=lambda c: c[1])
    front_pair = sorted(centers_4[:2], key=lambda c: c[0])
    rear_pair = sorted(centers_4[2:], key=lambda c: c[0])
    fl_xy, fr_xy = front_pair[0], front_pair[1]
    rl_xy, rr_xy = rear_pair[0], rear_pair[1]

    y_front = 0.5 * (fl_xy[1] + fr_xy[1])
    y_rear = 0.5 * (rl_xy[1] + rr_xy[1])
    y_mid = 0.5 * (y_front + y_rear)
    x_front_mid = 0.5 * (fl_xy[0] + fr_xy[0])
    x_rear_mid = 0.5 * (rl_xy[0] + rr_xy[0])
    x_mid = 0.5 * (x_front_mid + x_rear_mid)

    # 2. Estimate true belly height strictly in the leg-free gap between front & rear legs
    leg_span = max(0.10 * L, abs(y_rear - y_front))
    belly_band_half = min(0.10 * L, 0.25 * leg_span)
    belly_zs = [
        p.z
        for p in pts
        if abs(p.y - y_mid) < belly_band_half and abs(p.x - x_mid) < 0.16 * W
    ]
    belly_z = min(belly_zs) if belly_zs else 0.28 * H
    if species == "anky":
        hip_z = _clamp(belly_z + 0.14 * H, 0.36 * H, 0.48 * H)
        sh_z = _clamp(belly_z + 0.13 * H, 0.35 * H, 0.47 * H)
    else:
        hip_z = _clamp(belly_z + 0.16 * H, 0.40 * H, 0.50 * H)
        sh_z = _clamp(belly_z + 0.15 * H, 0.38 * H, 0.48 * H)

    # Measure actual back edge of front legs & front edge of rear legs below belly underside
    fleg_low_ys = [p.y for p in pts if p.y < y_mid and p.z < belly_z - 0.03 * H]
    rleg_low_ys = [p.y for p in pts if p.y >= y_mid and p.z < belly_z - 0.03 * H]
    y_fleg_back = max(fleg_low_ys) if fleg_low_ys else _lerp(y_front, y_mid, 0.65)
    y_rleg_front = min(rleg_low_ys) if rleg_low_ys else _lerp(y_rear, y_mid, 0.65)

    leg_rad = max(0.14 * W, 0.10 * H)

    def trace_qleg(
        fxy: tuple[float, float],
        top_z: float,
        center_x: float,
        side_sign: float,
    ) -> tuple[Vector, Vector, Vector]:
        fx, fy = fxy
        knee_z = top_z * 0.48
        foot = Vector((fx, fy, 0.03 * H))
        knee = _column_centroid_z(pts, fx, fy, knee_z - 0.06 * H, knee_z + 0.06 * H, leg_rad)
        knee.z = knee_z
        top = _column_centroid_z(pts, knee.x, knee.y, top_z - 0.06 * H, top_z + 0.06 * H, leg_rad * 1.25)
        top.x = center_x + side_sign * max(abs(top.x - center_x), 0.12 * W)
        top.z = top_z
        return top, knee, foot

    fl_top, fl_mid, fl_bot = trace_qleg(fl_xy, sh_z, x_front_mid, -1.0)
    fr_top, fr_mid, fr_bot = trace_qleg(fr_xy, sh_z, x_front_mid, +1.0)
    rl_top, rl_mid, rl_bot = trace_qleg(rl_xy, hip_z, x_rear_mid, -1.0)
    rr_top, rr_mid, rr_bot = trace_qleg(rr_xy, hip_z, x_rear_mid, +1.0)

    # 3. Curved spine centerline (lower Z percentile on stego plates & anky armored dome so torso stays core-centered)
    z_pct = 0.38 if species in ("stego", "anky") else 0.50
    slice_hw = 0.065 * L
    min_bl = 0.03 * H

    p_pelvis_head = _slice_centroid_y(pts, y_rear + 0.05 * L, slice_hw, z_min=belly_z, z_percentile=z_pct)
    p_pelvis_head.x = _lerp(p_pelvis_head.x, x_rear_mid, 0.5)
    p_pelvis_tail = _slice_centroid_y(pts, y_rear - 0.05 * L, slice_hw, z_min=belly_z, z_percentile=z_pct)
    p_pelvis_tail.x = _lerp(p_pelvis_tail.x, x_rear_mid, 0.5)
    p_pelvis_tail = _ensure_min_bone_len(p_pelvis_head, p_pelvis_tail, Vector((0.0, -1.0, 0.0)), min_bl)

    p_spine = _slice_centroid_y(pts, y_mid, slice_hw, z_min=belly_z, z_percentile=z_pct)
    p_chest = _slice_centroid_y(pts, y_front - 0.03 * L, slice_hw, z_min=belly_z, z_percentile=z_pct)
    p_chest.x = _lerp(p_chest.x, x_front_mid, 0.4)

    y_neck = _lerp(y_front, ymin, 0.52)
    y_head = _lerp(y_front, ymin, 0.92)
    p_neck = _slice_centroid_y(pts, y_neck, slice_hw, z_min=belly_z * 0.7, z_percentile=0.50)
    p_head = _slice_centroid_y(pts, y_head, slice_hw, z_min=belly_z * 0.6, z_percentile=0.50)

    p_spine = _ensure_min_bone_len(p_pelvis_tail, p_spine, Vector((0.0, -1.0, 0.0)), min_bl)
    p_chest = _ensure_min_bone_len(p_spine, p_chest, Vector((0.0, -1.0, 0.0)), min_bl)
    p_neck = _ensure_min_bone_len(p_chest, p_neck, Vector((0.0, -1.0, 0.1)), min_bl)
    p_head = _ensure_min_bone_len(p_neck, p_head, Vector((0.0, -1.0, 0.0)), min_bl)

    y_t1 = _lerp(p_pelvis_head.y, ymax, 0.33)
    y_t2 = _lerp(p_pelvis_head.y, ymax, 0.66)
    y_t3 = _lerp(p_pelvis_head.y, ymax, 0.94)
    p_t1 = _slice_centroid_y(pts, y_t1, slice_hw, z_min=belly_z * 0.6, z_percentile=0.45)
    p_t2 = _slice_centroid_y(pts, y_t2, slice_hw, z_min=belly_z * 0.5, z_percentile=0.48)
    p_t3 = _slice_centroid_y(pts, y_t3, slice_hw, z_min=belly_z * 0.4, z_percentile=0.50)

    p_t1 = _ensure_min_bone_len(p_pelvis_head, p_t1, Vector((0.0, 1.0, 0.0)), min_bl)
    p_t2 = _ensure_min_bone_len(p_t1, p_t2, Vector((0.0, 1.0, 0.0)), min_bl)
    p_t3 = _ensure_min_bone_len(p_t2, p_t3, Vector((0.0, 1.0, 0.0)), min_bl)

    up_z = Vector((0.0, 0.0, 1.0))
    fwd_y = Vector((0.0, -1.0, 0.0))

    bones: list[BoneSpec] = [
        ("Pelvis", None, p_pelvis_head, p_pelvis_tail, up_z),
        ("Spine", "Pelvis", p_pelvis_tail, p_spine, up_z),
        ("Chest", "Spine", p_spine, p_chest, up_z),
        ("Neck", "Chest", p_chest, p_neck, up_z),
        ("Head", "Neck", p_neck, p_head, up_z),
        ("Tail1", "Pelvis", p_pelvis_head, p_t1, up_z),
        ("Tail2", "Tail1", p_t1, p_t2, up_z),
        ("Tail3", "Tail2", p_t2, p_t3, up_z),
        ("RearThigh_L", "Pelvis", rl_top, rl_mid, fwd_y),
        ("RearShin_L", "RearThigh_L", rl_mid, rl_bot, fwd_y),
        ("RearThigh_R", "Pelvis", rr_top, rr_mid, fwd_y),
        ("RearShin_R", "RearThigh_R", rr_mid, rr_bot, fwd_y),
        ("FrontUpper_L", "Chest", fl_top, fl_mid, fwd_y),
        ("FrontLower_L", "FrontUpper_L", fl_mid, fl_bot, fwd_y),
        ("FrontUpper_R", "Chest", fr_top, fr_mid, fwd_y),
        ("FrontLower_R", "FrontUpper_R", fr_mid, fr_bot, fwd_y),
    ]

    # Ordered (y, x) knots along centerline for curved-body left/right gating (stego!)
    spine_knots = sorted(
        [
            (p_head.y, p_head.x),
            (p_neck.y, p_neck.x),
            (p_chest.y, p_chest.x),
            (p_spine.y, p_spine.x),
            (p_pelvis_tail.y, p_pelvis_tail.x),
            (p_pelvis_head.y, p_pelvis_head.x),
            (p_t1.y, p_t1.x),
            (p_t2.y, p_t2.x),
            (p_t3.y, p_t3.x),
        ],
        key=lambda item: item[0],
    )

    meta = {
        "W": W,
        "L": L,
        "H": H,
        "y_mid": y_mid,
        "y_front": y_front,
        "y_rear": y_rear,
        "y_fleg_back": y_fleg_back,
        "y_rleg_front": y_rleg_front,
        "hip_z": hip_z,
        "sh_z": sh_z,
        "belly_z": belly_z,
        "pelvis_head_y": p_pelvis_head.y,
        "chest_tail_y": p_chest.y,
        "fl_xy": fl_xy,
        "fr_xy": fr_xy,
        "rl_xy": rl_xy,
        "rr_xy": rr_xy,
        "fl_seg": (fl_top, fl_mid),
        "fr_seg": (fr_top, fr_mid),
        "rl_seg": (rl_top, rl_mid),
        "rr_seg": (rr_top, rr_mid),
        "spine_knots": spine_knots,
    }
    return bones, meta


def _build_flyer_skeleton(pts: list[Vector]) -> tuple[list[BoneSpec], dict[str, Any]]:
    xs = [p.x for p in pts]
    ys = [p.y for p in pts]
    zs = [p.z for p in pts]
    xmin, xmax = min(xs), max(xs)
    ymin, ymax = min(ys), max(ys)
    zmin, zmax = min(zs), max(zs)
    W = max(1e-3, xmax - xmin)
    L = max(1e-3, ymax - ymin)
    H = max(1e-3, zmax - zmin)

    core_x = 0.24
    slice_hw = 0.08 * L
    min_bl = 0.04 * H

    # Core spine: Pelvis -> Chest -> Neck -> Head
    p_pelvis_h = _slice_centroid_y(pts, 0.22 * L, slice_hw, x_abs_max=core_x)
    p_pelvis_t = _slice_centroid_y(pts, 0.04 * L, slice_hw, x_abs_max=core_x)
    p_chest = _slice_centroid_y(pts, -0.14 * L, slice_hw, x_abs_max=core_x)
    p_neck = _slice_centroid_y(pts, -0.30 * L, slice_hw, x_abs_max=core_x)
    p_head = _slice_centroid_y(pts, ymin + 0.06 * L, slice_hw, x_abs_max=core_x)

    p_pelvis_t = _ensure_min_bone_len(p_pelvis_h, p_pelvis_t, Vector((0.0, -1.0, 0.0)), min_bl)
    p_chest = _ensure_min_bone_len(p_pelvis_t, p_chest, Vector((0.0, -1.0, 0.0)), min_bl)
    p_neck = _ensure_min_bone_len(p_chest, p_neck, Vector((0.0, -1.0, 0.0)), min_bl)
    p_head = _ensure_min_bone_len(p_neck, p_head, Vector((0.0, -1.0, 0.0)), min_bl)

    # Rear legs (y > 0.62)
    leg_pts = [p for p in pts if p.y > 0.22 * L]
    leg_l_pts = [p for p in leg_pts if p.x < 0.0 and p.z <= 0.16 * H]
    leg_r_pts = [p for p in leg_pts if p.x >= 0.0 and p.z <= 0.16 * H]

    def avg_v(arr: list[Vector], fallback: Vector) -> Vector:
        if not arr:
            return fallback
        return Vector(
            (
                sum(p.x for p in arr) / len(arr),
                sum(p.y for p in arr) / len(arr),
                sum(p.z for p in arr) / len(arr),
            )
        )

    foot_l = avg_v(leg_l_pts, Vector((-0.24, 0.40 * L, 0.05 * H)))
    foot_r = avg_v(leg_r_pts, Vector((0.24, 0.40 * L, 0.05 * H)))
    hip_l = Vector((-0.14, p_pelvis_h.y, p_pelvis_h.z))
    hip_r = Vector((0.14, p_pelvis_h.y, p_pelvis_h.z))

    # 3-segment wings along -X (Left) and +X (Right)
    half_span = max(abs(xmin), abs(xmax))
    wing_y_max = 0.24 * L
    x_hw = 0.07 * W

    def wing_chain(sign: float) -> tuple[Vector, Vector, Vector, Vector]:
        w0 = _wing_slice_x(pts, sign * 0.10 * half_span, x_hw, y_max=wing_y_max)
        w1 = _wing_slice_x(pts, sign * 0.37 * half_span, x_hw, y_max=wing_y_max)
        w2 = _wing_slice_x(pts, sign * 0.68 * half_span, x_hw, y_max=wing_y_max)
        w3 = _wing_slice_x(pts, sign * 0.96 * half_span, x_hw, y_max=wing_y_max)
        return w0, w1, w2, w3

    wl0, wl1, wl2, wl3 = wing_chain(-1.0)
    wr0, wr1, wr2, wr3 = wing_chain(+1.0)

    up_z = Vector((0.0, 0.0, 1.0))
    fwd_y = Vector((0.0, -1.0, 0.0))

    bones: list[BoneSpec] = [
        ("Pelvis", None, p_pelvis_h, p_pelvis_t, up_z),
        ("Chest", "Pelvis", p_pelvis_t, p_chest, up_z),
        ("Neck", "Chest", p_chest, p_neck, up_z),
        ("Head", "Neck", p_neck, p_head, up_z),
        ("WingInner_L", "Chest", wl0, wl1, up_z),
        ("WingMid_L", "WingInner_L", wl1, wl2, up_z),
        ("WingTip_L", "WingMid_L", wl2, wl3, up_z),
        ("WingInner_R", "Chest", wr0, wr1, up_z),
        ("WingMid_R", "WingInner_R", wr1, wr2, up_z),
        ("WingTip_R", "WingMid_R", wr2, wr3, up_z),
        ("Leg_L", "Pelvis", hip_l, foot_l, fwd_y),
        ("Leg_R", "Pelvis", hip_r, foot_r, fwd_y),
    ]

    meta = {
        "W": W,
        "L": L,
        "H": H,
        "core_x": core_x,
        "wing_y_max": wing_y_max,
    }
    return bones, meta


def _build_aquatic_skeleton(pts: list[Vector]) -> tuple[list[BoneSpec], dict[str, Any]]:
    xs = [p.x for p in pts]
    ys = [p.y for p in pts]
    zs = [p.z for p in pts]
    xmin, xmax = min(xs), max(xs)
    ymin, ymax = min(ys), max(ys)
    zmin, zmax = min(zs), max(zs)
    W = max(1e-3, xmax - xmin)
    L = max(1e-3, ymax - ymin)
    H = max(1e-3, zmax - zmin)

    core_x = 0.22 * W
    slice_hw = 0.07 * L
    min_bl = 0.04 * H

    # Spine from Pelvis forward (SpineFront -> Head) and backward (Tail1 -> Tail2 -> Tail3)
    p_pelvis_h = _slice_centroid_y(pts, 0.06 * L, slice_hw, x_abs_max=core_x, z_percentile=0.48)
    p_pelvis_t = _slice_centroid_y(pts, -0.08 * L, slice_hw, x_abs_max=core_x, z_percentile=0.48)
    p_spine_f = _slice_centroid_y(pts, -0.26 * L, slice_hw, x_abs_max=core_x, z_percentile=0.48)
    p_head = _slice_centroid_y(pts, ymin + 0.05 * L, slice_hw, x_abs_max=core_x, z_percentile=0.50)

    p_t1 = _slice_centroid_y(pts, _lerp(0.06 * L, ymax, 0.34), slice_hw, x_abs_max=core_x, z_percentile=0.48)
    p_t2 = _slice_centroid_y(pts, _lerp(0.06 * L, ymax, 0.68), slice_hw, x_abs_max=core_x, z_percentile=0.48)
    p_t3 = _slice_centroid_y(pts, _lerp(0.06 * L, ymax, 0.96), slice_hw, x_abs_max=core_x, z_percentile=0.50)

    p_pelvis_t = _ensure_min_bone_len(p_pelvis_h, p_pelvis_t, Vector((0.0, -1.0, 0.0)), min_bl)
    p_spine_f = _ensure_min_bone_len(p_pelvis_t, p_spine_f, Vector((0.0, -1.0, 0.0)), min_bl)
    p_head = _ensure_min_bone_len(p_spine_f, p_head, Vector((0.0, -1.0, 0.0)), min_bl)
    p_t1 = _ensure_min_bone_len(p_pelvis_h, p_t1, Vector((0.0, 1.0, 0.0)), min_bl)
    p_t2 = _ensure_min_bone_len(p_t1, p_t2, Vector((0.0, 1.0, 0.0)), min_bl)
    p_t3 = _ensure_min_bone_len(p_t2, p_t3, Vector((0.0, 1.0, 0.0)), min_bl)

    # Pectoral fins
    fin_l_pts = [p for p in pts if p.x < -core_x and -0.30 * L <= p.y <= -0.05 * L]
    fin_r_pts = [p for p in pts if p.x > core_x and -0.30 * L <= p.y <= -0.05 * L]

    def fin_endpoints(arr: list[Vector], sign: float) -> tuple[Vector, Vector]:
        if not arr:
            return (
                Vector((sign * 0.18 * W, -0.15 * L, 0.26 * H)),
                Vector((sign * 0.46 * W, -0.17 * L, 0.12 * H)),
            )
        tip = max(arr, key=lambda p: abs(p.x))
        cy = sum(p.y for p in arr) / len(arr)
        cz = sum(p.z for p in arr) / len(arr)
        root = Vector((sign * 0.18 * W, cy, cz + 0.08 * H))
        return root, Vector((tip.x * 0.94, tip.y, tip.z))

    fin_l0, fin_l1 = fin_endpoints(fin_l_pts, -1.0)
    fin_r0, fin_r1 = fin_endpoints(fin_r_pts, +1.0)

    up_z = Vector((0.0, 0.0, 1.0))
    bones: list[BoneSpec] = [
        ("Pelvis", None, p_pelvis_h, p_pelvis_t, up_z),
        ("SpineFront", "Pelvis", p_pelvis_t, p_spine_f, up_z),
        ("Head", "SpineFront", p_spine_f, p_head, up_z),
        ("Tail1", "Pelvis", p_pelvis_h, p_t1, up_z),
        ("Tail2", "Tail1", p_t1, p_t2, up_z),
        ("Tail3", "Tail2", p_t2, p_t3, up_z),
        ("PecFin_L", "SpineFront", fin_l0, fin_l1, up_z),
        ("PecFin_R", "SpineFront", fin_r0, fin_r1, up_z),
    ]

    meta = {
        "W": W,
        "L": L,
        "H": H,
        "core_x": core_x,
        "fin_y_min": -0.32 * L,
        "fin_y_max": -0.04 * L,
        "fin_z_max": 0.40 * H,
    }
    return bones, meta


# ---------------------------------------------------------------------------
# Region-Gated Capsule Skinning + Edge-Aware Laplacian Weight Smoothing
# ---------------------------------------------------------------------------


def _interp_spine_x(knots: list[tuple[float, float]], y: float) -> float:
    if not knots:
        return 0.0
    if y <= knots[0][0]:
        return knots[0][1]
    if y >= knots[-1][0]:
        return knots[-1][1]
    for i in range(len(knots) - 1):
        y0, x0 = knots[i]
        y1, x1 = knots[i + 1]
        if y0 <= y <= y1:
            t = (y - y0) / max(1e-6, y1 - y0)
            return x0 + (x1 - x0) * t
    return knots[-1][1]


def _dist_xy_to_segment(px: float, py: float, a: Vector, b: Vector) -> float:
    vx = b.x - a.x
    vy = b.y - a.y
    len_sq = vx * vx + vy * vy
    if len_sq <= 1e-12:
        return math.hypot(px - a.x, py - a.y)
    t = _clamp(((px - a.x) * vx + (py - a.y) * vy) / len_sq, 0.0, 1.0)
    cx = a.x + vx * t
    cy = a.y + vy * t
    return math.hypot(px - cx, py - cy)


def _allowed_bones_for_vertex(
    p: Vector,
    archetype: str,
    meta: dict[str, Any],
) -> tuple[list[str], str]:
    """Return (allowed_bone_names, region_tag) enforcing strict anatomical gating."""
    if archetype == "biped":
        mid_x = meta["mid_x"]
        hip_z = meta["hip_z"]
        crotch_z = meta["crotch_z"]
        knee_z = meta["knee_z"]
        W = meta["W"]
        L = meta["L"]
        H = meta["H"]
        belly_mid_clearance = 0.08 * W

        # 1. Lower leg / foot strictly below 0.20*H (actual feet & ankles; never touches hanging arms!)
        if p.z <= min(knee_z, 0.20 * H):
            if p.x < mid_x and meta["low_l_ymin"] <= p.y <= meta["low_l_ymax"]:
                return ["Thigh_L", "Shin_L", "Foot_L", "Pelvis"], "leg_l"
            if p.x >= mid_x and meta["low_r_ymin"] <= p.y <= meta["low_r_ymax"]:
                return ["Thigh_R", "Shin_R", "Foot_R", "Pelvis"], "leg_r"
            if p.y < min(meta["low_l_ymin"], meta["low_r_ymin"]):
                return ["Pelvis", "Spine", "Neck"], "torso_front"
            if p.y > max(meta["low_l_ymax"], meta["low_r_ymax"]):
                return ["Pelvis", "Tail1", "Tail2", "Tail3"], "tail"

        # 2. Mid-leg (above ankle up to crotch_z - 0.03*H): tight thigh/knee Y envelope keeps
        #    low-hanging raptor arm feathers strictly on Spine/Pelvis!
        if p.z <= crotch_z - 0.03 * H:
            if p.x < mid_x and meta["thigh_l_ymin"] <= p.y <= meta["thigh_l_ymax"]:
                return ["Thigh_L", "Shin_L", "Foot_L", "Pelvis"], "leg_l"
            if p.x >= mid_x and meta["thigh_r_ymin"] <= p.y <= meta["thigh_r_ymax"]:
                return ["Thigh_R", "Shin_R", "Foot_R", "Pelvis"], "leg_r"
            if p.y < min(meta["thigh_l_ymin"], meta["thigh_r_ymin"]):
                return ["Pelvis", "Spine", "Neck"], "torso_front"
            if p.y > max(meta["thigh_l_ymax"], meta["thigh_r_ymax"]):
                return ["Pelvis", "Tail1", "Tail2", "Tail3"], "tail"

        # 3. Crotch & upper thigh band (crotch_z - 0.03*H < z < hip_z):
        #    Exclude midline crotch/belly & forearms; only Thigh (never Shin/Foot) blends into hip!
        if crotch_z - 0.03 * H < p.z < hip_z:
            if p.y < min(meta["thigh_l_ymin"], meta["thigh_r_ymin"]):
                return ["Pelvis", "Spine", "Neck"], "torso_front"
            if p.y > max(meta["thigh_l_ymax"], meta["thigh_r_ymax"]):
                return ["Pelvis", "Tail1", "Tail2", "Tail3"], "tail"
            if p.x < mid_x - belly_mid_clearance and meta["thigh_l_ymin"] <= p.y <= meta["thigh_l_ymax"]:
                return ["Thigh_L", "Pelvis", "Spine"], "leg_l"
            if p.x > mid_x + belly_mid_clearance and meta["thigh_r_ymin"] <= p.y <= meta["thigh_r_ymax"]:
                return ["Thigh_R", "Pelvis", "Spine"], "leg_r"
            # Central crotch / lower belly stays strictly torso (zero left-vs-right leg tear!)
            return ["Pelvis", "Spine", "Neck"], "torso"

        # 4. Upper body above hip_z: zero Thigh bleed into ribcage/belly
        if p.y > meta["pelvis_head_y"] + 0.10 * H and p.z >= crotch_z:
            return ["Pelvis", "Tail1", "Tail2", "Tail3"], "tail"
        if p.y < meta["chest_y"] - 0.02 * L:
            return ["Spine", "Neck", "Head"], "head"
        return ["Pelvis", "Spine", "Neck", "Tail1"], "torso"

    if archetype == "quadruped":
        W = meta["W"]
        L = meta["L"]
        H = meta["H"]
        hip_z = meta["hip_z"]
        sh_z = meta["sh_z"]
        belly_z = meta["belly_z"]
        y_mid = meta["y_mid"]
        y_front = meta["y_front"]
        y_rear = meta["y_rear"]
        sx = _interp_spine_x(meta["spine_knots"], p.y)

        belly_keel_x = 0.09 * W
        # Mesh-measured leg-free belly gap between front legs & rear legs
        mid_belly_y_front = _clamp(meta["y_fleg_back"] + 0.015 * L, _lerp(y_front, y_mid, 0.35), _lerp(y_front, y_mid, 0.85))
        mid_belly_y_rear = _clamp(meta["y_rleg_front"] - 0.015 * L, _lerp(y_rear, y_mid, 0.85), _lerp(y_rear, y_mid, 0.35))

        # 1. Free-hanging lower legs strictly below belly underside (protects low bellies like Anky!)
        if p.z < belly_z - 0.01 * H:
            if p.y < y_mid:
                if p.y < y_front - 0.16 * L and p.z > 0.20 * H:
                    return ["Chest", "Neck", "Head"], "head"
                fl_top, fl_mid = meta["fl_seg"]
                fr_top, fr_mid = meta["fr_seg"]
                if _dist_xy_to_segment(p.x, p.y, fl_top, fl_mid) <= _dist_xy_to_segment(p.x, p.y, fr_top, fr_mid):
                    return ["FrontUpper_L", "FrontLower_L", "Chest"], "fleg_l"
                return ["FrontUpper_R", "FrontLower_R", "Chest"], "fleg_r"
            else:
                if p.y > y_rear + 0.16 * L and p.z > 0.18 * H:
                    return ["Pelvis", "Tail1", "Tail2", "Tail3"], "tail"
                rl_top, rl_mid = meta["rl_seg"]
                rr_top, rr_mid = meta["rr_seg"]
                if _dist_xy_to_segment(p.x, p.y, rl_top, rl_mid) <= _dist_xy_to_segment(p.x, p.y, rr_top, rr_mid):
                    return ["RearThigh_L", "RearShin_L", "Pelvis"], "rleg_l"
                return ["RearThigh_R", "RearShin_R", "Pelvis"], "rleg_r"

        # 2. Belly / flank band (belly_z - 0.01*H <= z < shoulder/hip):
        #    - Mid-belly between front & rear legs OR inner belly midline -> strictly torso (ZERO leg drag!)
        #    - Outer shoulder/hip flanks -> ONLY upper leg bone (never lower shin!) + smooth C0 fade to 0 at boundary
        if p.y < y_mid and p.z < sh_z + 0.02 * H:
            if p.y < y_front - 0.15 * L and p.z > 0.20 * H:
                return ["Chest", "Neck", "Head"], "head"
            if p.y > mid_belly_y_front or abs(p.x - sx) < belly_keel_x:
                return ["Pelvis", "Spine", "Chest"], "torso"
            if p.x < sx:
                return ["FrontUpper_L", "Chest", "Spine"], "fleg_l"
            return ["FrontUpper_R", "Chest", "Spine"], "fleg_r"

        if p.y >= y_mid and p.z < hip_z + 0.02 * H:
            if p.y > y_rear + 0.15 * L and p.z > 0.18 * H:
                return ["Pelvis", "Tail1", "Tail2", "Tail3"], "tail"
            if p.y < mid_belly_y_rear or abs(p.x - sx) < belly_keel_x:
                return ["Pelvis", "Spine", "Chest"], "torso"
            if p.x < sx:
                return ["RearThigh_L", "Pelvis", "Spine"], "rleg_l"
            return ["RearThigh_R", "Pelvis", "Spine"], "rleg_r"

        # 3. Upper body: tail / head / back
        if p.y > meta["pelvis_head_y"] + 0.04 * L:
            return ["Pelvis", "Tail1", "Tail2", "Tail3"], "tail"
        if p.y < meta["chest_tail_y"] - 0.04 * L:
            return ["Chest", "Neck", "Head"], "head"
        return ["Pelvis", "Spine", "Chest", "Neck", "Tail1"], "torso"

    if archetype == "flyer":
        core_x = meta["core_x"]
        wing_y_max = meta["wing_y_max"]
        if p.y > wing_y_max:
            if p.x < 0.0:
                return ["Pelvis", "Leg_L"], "leg_l"
            return ["Pelvis", "Leg_R"], "leg_r"
        if p.x < -core_x:
            return ["Chest", "WingInner_L", "WingMid_L", "WingTip_L"], "wing_l"
        if p.x > core_x:
            return ["Chest", "WingInner_R", "WingMid_R", "WingTip_R"], "wing_r"
        if p.x < -0.14 and -0.18 * meta["L"] <= p.y <= 0.14 * meta["L"]:
            return ["Pelvis", "Chest", "Neck", "WingInner_L"], "core"
        if p.x > 0.14 and -0.18 * meta["L"] <= p.y <= 0.14 * meta["L"]:
            return ["Pelvis", "Chest", "Neck", "WingInner_R"], "core"
        return ["Pelvis", "Chest", "Neck", "Head"], "core"

    # aquatic
    core_x = meta["core_x"]
    if (
        meta["fin_y_min"] <= p.y <= meta["fin_y_max"]
        and p.z <= meta["fin_z_max"]
        and abs(p.x) > core_x * 0.90
    ):
        if p.x < 0.0:
            return ["SpineFront", "PecFin_L"], "fin_l"
        return ["SpineFront", "PecFin_R"], "fin_r"
    return ["Pelvis", "SpineFront", "Head", "Tail1", "Tail2", "Tail3"], "body"


def _assign_skin_weights(
    mesh_obj: Any,
    bones: list[BoneSpec],
    archetype: str,
    meta: dict[str, Any],
) -> None:
    """Compute region-gated capsule weights, Laplacian-smooth across edges, prune top-4 & normalize."""
    mesh = mesh_obj.data
    verts = mesh.vertices
    n_verts = len(verts)
    if n_verts == 0:
        return

    bone_segments: dict[str, tuple[Vector, Vector]] = {
        name: (head, tail) for name, _parent, head, tail, _roll in bones
    }

    char_scale = max(meta["H"], meta["L"] * 0.35, 0.5)
    eps = 0.015 * char_scale
    limb_power = 3.6
    spine_power = 2.8

    # 1. Initial capsule weights per vertex
    weights: list[dict[str, float]] = []
    allowed_sets: list[set[str]] = []
    regions: list[str] = []

    for v in verts:
        co = v.co
        allowed, region = _allowed_bones_for_vertex(co, archetype, meta)
        allowed_set = set(allowed)
        allowed_sets.append(allowed_set)
        regions.append(region)

        is_limb = region.startswith(("leg_", "fleg_", "rleg_", "wing_", "fin_"))
        power = limb_power if is_limb else spine_power
        # Only penalize torso anchor down inside free-hanging lower legs / wings / fins;
        # in the upper hip/shoulder flank band (above crotch_z / belly_z), smoothly ramp leg
        # influence continuously to 0.0 at every torso boundary (C0 continuous -> zero seam cliffs!).
        deep_limb = (
            region.startswith(("wing_", "fin_"))
            or (archetype == "biped" and region.startswith("leg_") and co.z <= meta["crotch_z"] - 0.03 * meta["H"])
            or (archetype == "quadruped" and region.startswith(("fleg_", "rleg_")) and co.z < meta["belly_z"] - 0.01 * meta["H"])
        )
        limb_fade = 1.0
        if archetype == "biped" and region.startswith("leg_") and not deep_limb:
            z0 = meta["crotch_z"] - 0.03 * meta["H"]
            z1 = max(z0 + 1e-4, meta["hip_z"])
            fz = _clamp(1.0 - (co.z - z0) / (z1 - z0), 0.0, 1.0)
            fx = _clamp((abs(co.x - meta["mid_x"]) - 0.08 * meta["W"]) / max(1e-4, 0.14 * meta["W"]), 0.0, 1.0)
            ymin_t = meta["thigh_l_ymin"] if region == "leg_l" else meta["thigh_r_ymin"]
            ymax_t = meta["thigh_l_ymax"] if region == "leg_l" else meta["thigh_r_ymax"]
            fy_pad = max(1e-4, 0.08 * meta["H"])
            fy = min(_clamp((co.y - ymin_t) / fy_pad, 0.0, 1.0), _clamp((ymax_t - co.y) / fy_pad, 0.0, 1.0))
            limb_fade = fz * fx * fy
        elif archetype == "quadruped" and region.startswith(("fleg_", "rleg_")) and not deep_limb:
            z0 = meta["belly_z"] - 0.01 * meta["H"]
            z1 = max(z0 + 1e-4, (meta["sh_z"] if region.startswith("fleg_") else meta["hip_z"]) + 0.02 * meta["H"])
            fz = _clamp(1.0 - (co.z - z0) / (z1 - z0), 0.0, 1.0)
            sx = _interp_spine_x(meta["spine_knots"], co.y)
            fx = _clamp((abs(co.x - sx) - 0.09 * meta["W"]) / max(1e-4, 0.14 * meta["W"]), 0.0, 1.0)
            y_mid = meta["y_mid"]
            y_front = meta["y_front"]
            y_rear = meta["y_rear"]
            L = meta["L"]
            fy_pad = max(1e-4, 0.07 * L)
            if region.startswith("fleg_"):
                mb_f = _clamp(meta["y_fleg_back"] + 0.015 * L, _lerp(y_front, y_mid, 0.35), _lerp(y_front, y_mid, 0.85))
                fy = _clamp((mb_f - co.y) / fy_pad, 0.0, 1.0)
            else:
                mb_r = _clamp(meta["y_rleg_front"] - 0.015 * L, _lerp(y_rear, y_mid, 0.85), _lerp(y_rear, y_mid, 0.35))
                fy = _clamp((co.y - mb_r) / fy_pad, 0.0, 1.0)
            limb_fade = fz * fx * fy

        raw: dict[str, float] = {}
        total = 0.0
        for bname in allowed:
            a, b = bone_segments[bname]
            d = _point_to_segment_dist(co, a, b)
            is_torso_bone = bname in ("Pelvis", "Spine", "Chest", "SpineFront")
            if deep_limb and is_torso_bone:
                bonus = 0.45
            elif not deep_limb and is_limb and not is_torso_bone:
                bonus = limb_fade * limb_fade
            else:
                bonus = 1.0
            w = bonus / ((d + eps) ** power)
            raw[bname] = w
            total += w

        if total > 1e-12:
            inv = 1.0 / total
            weights.append({k: val * inv for k, val in raw.items()})
        else:
            weights.append({"Pelvis": 1.0})

    # 2. Build mesh edge adjacency for Laplacian smoothing
    adj: list[list[int]] = [[] for _ in range(n_verts)]
    for edge in mesh.edges:
        v0, v1 = edge.vertices[0], edge.vertices[1]
        adj[v0].append(v1)
        adj[v1].append(v0)

    # Incompatible cross-limb region pairs that must NEVER bleed into each other
    def _regions_compatible(r_a: str, r_b: str) -> bool:
        if r_a == r_b:
            return True
        for prefix in ("leg_", "fleg_", "rleg_", "wing_", "fin_"):
            if r_a.startswith(prefix) and r_b.startswith(prefix):
                return False
        if (r_a.startswith(("leg_", "fleg_", "rleg_")) and r_b == "tail") or (
            r_b.startswith(("leg_", "fleg_", "rleg_")) and r_a == "tail"
        ):
            return False
        return True

    # 3. 5 iterations of region-respecting Laplacian smoothing for buttery hip/shoulder blends
    smooth_alpha = 0.38
    for _ in range(5):
        next_weights: list[dict[str, float]] = []
        for idx in range(n_verts):
            nbrs = adj[idx]
            if not nbrs:
                next_weights.append(weights[idx])
                continue
            r_self = regions[idx]
            allow_self = allowed_sets[idx]
            accum: dict[str, float] = {}
            valid_nbrs = 0
            for nb in nbrs:
                if not _regions_compatible(r_self, regions[nb]):
                    continue
                valid_nbrs += 1
                for bname, wval in weights[nb].items():
                    if bname in allow_self:
                        accum[bname] = accum.get(bname, 0.0) + wval

            if valid_nbrs == 0 or not accum:
                next_weights.append(weights[idx])
                continue

            inv_n = 1.0 / float(valid_nbrs)
            merged: dict[str, float] = {}
            all_keys = set(weights[idx].keys()) | set(accum.keys())
            total = 0.0
            for k in all_keys:
                w0 = weights[idx].get(k, 0.0)
                wn = accum.get(k, 0.0) * inv_n
                val = (1.0 - smooth_alpha) * w0 + smooth_alpha * wn
                if val > 1e-6:
                    merged[k] = val
                    total += val
            if total > 1e-12:
                inv_t = 1.0 / total
                next_weights.append({k: val * inv_t for k, val in merged.items()})
            else:
                next_weights.append(weights[idx])
        weights = next_weights

    # 4. Create vertex groups, prune top-4 influences, normalize strictly to sum == 1.0
    mesh_obj.vertex_groups.clear()
    vgroups = {name: mesh_obj.vertex_groups.new(name=name) for name, *_ in bones}

    for idx, wmap in enumerate(weights):
        top4 = sorted(wmap.items(), key=lambda kv: kv[1], reverse=True)[:4]
        total = sum(val for _, val in top4)
        if total <= 1e-12:
            vgroups["Pelvis"].add([idx], 1.0, "REPLACE")
            continue
        inv_t = 1.0 / total
        for bname, val in top4:
            norm_w = val * inv_t
            if norm_w > 1e-5:
                vgroups[bname].add([idx], norm_w, "REPLACE")


# ---------------------------------------------------------------------------
# Armature Construction & Procedural Animation Baking (Idle, Walk, Attack)
# ---------------------------------------------------------------------------


def _create_armature(
    bpy: Any,
    mesh_obj: Any,
    bones: list[BoneSpec],
) -> Any:
    arm_data = bpy.data.armatures.new("Dino_Armature")
    arm_obj = bpy.data.objects.new("Dino_Armature", arm_data)
    bpy.context.scene.collection.objects.link(arm_obj)

    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    created: dict[str, Any] = {}
    for name, parent_name, head, tail, roll_z in bones:
        eb = arm_data.edit_bones.new(name)
        eb.head = head.copy()
        eb.tail = tail.copy()
        eb.align_roll(roll_z)
        if parent_name is not None:
            eb.parent = created[parent_name]
            eb.use_connect = False
        created[name] = eb

    bpy.ops.object.mode_set(mode="OBJECT")

    # Configure pose bones to XYZ Euler for clean keyframing
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"

    # Attach mesh to armature via ARMATURE modifier (vertex groups only)
    for mod in list(mesh_obj.modifiers):
        if mod.type == "ARMATURE":
            mesh_obj.modifiers.remove(mod)
    arm_mod = mesh_obj.modifiers.new(name="Armature", type="ARMATURE")
    arm_mod.object = arm_obj
    arm_mod.use_vertex_groups = True
    arm_mod.use_bone_envelopes = False

    mesh_obj.parent = arm_obj
    mesh_obj.matrix_parent_inverse.identity()
    bpy.context.view_layer.update()
    return arm_obj


def _reset_pose(arm_obj: Any) -> None:
    for pb in arm_obj.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)


def _keyframe_pose_bone(
    arm_obj: Any,
    bone_name: str,
    frame: int,
    *,
    rot: tuple[float, float, float] | None = None,
    loc: tuple[float, float, float] | None = None,
) -> None:
    pb = arm_obj.pose.bones.get(bone_name)
    if pb is None:
        return
    if rot is not None:
        pb.rotation_euler = rot
        pb.keyframe_insert(data_path="rotation_euler", frame=frame)
    if loc is not None:
        pb.location = loc
        pb.keyframe_insert(data_path="location", frame=frame)


def _bake_clip(
    bpy: Any,
    arm_obj: Any,
    clip_name: str,
    frame_end: int,
    step: int,
    pose_fn: Any,
) -> None:
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()

    action = bpy.data.actions.new(name=clip_name)
    arm_obj.animation_data.action = action
    _reset_pose(arm_obj)

    frames = list(range(0, frame_end + 1, step))
    if frames[-1] != frame_end:
        frames.append(frame_end)

    for f in frames:
        t = f / float(frame_end)
        pose_fn(arm_obj, f, t)

    # Push to dedicated muted NLA track so glTF exports named clip while viewport stays in REST pose
    track = arm_obj.animation_data.nla_tracks.new()
    track.name = clip_name
    strip = track.strips.new(clip_name, 0, action)
    strip.action_frame_start = 0
    strip.action_frame_end = frame_end
    track.mute = True
    arm_obj.animation_data.action = None
    _reset_pose(arm_obj)


def _smooth_bell(t: float, t0: float, t1: float) -> float:
    if t <= t0 or t >= t1:
        return 0.0
    u = (t - t0) / max(1e-6, t1 - t0)
    return math.sin(math.pi * u)


def _bake_all_animations(
    bpy: Any,
    arm_obj: Any,
    archetype: str,
    species: str,
    meta: dict[str, Any],
) -> None:
    bpy.context.scene.render.fps = 24
    H = meta["H"]

    # -----------------------------------------------------------------------
    # 1. IDLE (48 frames / 2.0s seamless loop)
    # -----------------------------------------------------------------------
    def pose_idle(arm: Any, f: int, t: float) -> None:
        p = math.tau * t
        s1 = math.sin(p)
        c1 = math.cos(p)

        if archetype == "biped":
            _keyframe_pose_bone(arm, "Pelvis", f, rot=(0.015 * s1, 0.012 * s1, 0.0), loc=(0.0, 0.0, 0.008 * H * s1))
            _keyframe_pose_bone(arm, "Spine", f, rot=(0.045 * s1, 0.0, 0.02 * s1))
            _keyframe_pose_bone(arm, "Neck", f, rot=(-0.03 * s1 + 0.02 * c1, 0.0, 0.08 * s1))
            _keyframe_pose_bone(arm, "Head", f, rot=(0.035 * c1, 0.02 * s1, 0.06 * math.sin(p - 0.5)))
            _keyframe_pose_bone(arm, "Tail1", f, rot=(0.015 * s1, 0.0, 0.055 * math.sin(p - 0.3)))
            _keyframe_pose_bone(arm, "Tail2", f, rot=(0.02 * s1, 0.0, 0.085 * math.sin(p - 0.9)))
            _keyframe_pose_bone(arm, "Tail3", f, rot=(0.025 * s1, 0.0, 0.12 * math.sin(p - 1.5)))
            # Keep feet planted cleanly during idle breathing
            _keyframe_pose_bone(arm, "Thigh_L", f, rot=(-0.015 * s1, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Thigh_R", f, rot=(-0.015 * s1, 0.0, 0.0))

        elif archetype == "quadruped":
            _keyframe_pose_bone(arm, "Pelvis", f, rot=(0.012 * s1, 0.0, 0.0), loc=(0.0, 0.0, 0.006 * H * s1))
            _keyframe_pose_bone(arm, "Spine", f, rot=(0.03 * s1, 0.0, 0.015 * s1))
            _keyframe_pose_bone(arm, "Chest", f, rot=(0.035 * s1, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Neck", f, rot=(-0.03 * s1, 0.0, 0.07 * s1))
            _keyframe_pose_bone(arm, "Head", f, rot=(0.04 * c1, 0.0, 0.05 * math.sin(p - 0.5)))
            _keyframe_pose_bone(arm, "Tail1", f, rot=(0.01 * s1, 0.0, 0.05 * math.sin(p - 0.4)))
            _keyframe_pose_bone(arm, "Tail2", f, rot=(0.015 * s1, 0.0, 0.08 * math.sin(p - 1.0)))
            _keyframe_pose_bone(arm, "Tail3", f, rot=(0.02 * s1, 0.0, 0.11 * math.sin(p - 1.6)))

        elif archetype == "flyer":
            _keyframe_pose_bone(arm, "Pelvis", f, rot=(0.02 * s1, 0.0, 0.0), loc=(0.0, 0.0, 0.01 * H * s1))
            _keyframe_pose_bone(arm, "Chest", f, rot=(0.03 * s1, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Neck", f, rot=(-0.03 * s1, 0.0, 0.09 * s1))
            _keyframe_pose_bone(arm, "Head", f, rot=(0.04 * c1, 0.0, 0.07 * math.sin(p - 0.4)))
            _keyframe_pose_bone(arm, "WingInner_L", f, rot=(0.09 * s1, 0.0, 0.0))
            _keyframe_pose_bone(arm, "WingInner_R", f, rot=(0.09 * s1, 0.0, 0.0))
            _keyframe_pose_bone(arm, "WingMid_L", f, rot=(0.07 * math.sin(p - 0.6), 0.0, 0.0))
            _keyframe_pose_bone(arm, "WingMid_R", f, rot=(0.07 * math.sin(p - 0.6), 0.0, 0.0))
            _keyframe_pose_bone(arm, "WingTip_L", f, rot=(0.06 * math.sin(p - 1.2), 0.0, 0.0))
            _keyframe_pose_bone(arm, "WingTip_R", f, rot=(0.06 * math.sin(p - 1.2), 0.0, 0.0))

        else:  # aquatic
            _keyframe_pose_bone(arm, "Pelvis", f, rot=(0.0, 0.0, 0.06 * math.sin(p)))
            _keyframe_pose_bone(arm, "SpineFront", f, rot=(0.0, 0.0, 0.05 * math.sin(p + 0.5)))
            _keyframe_pose_bone(arm, "Head", f, rot=(0.0, 0.0, 0.03 * math.sin(p + 1.0)))
            _keyframe_pose_bone(arm, "Tail1", f, rot=(0.0, 0.0, 0.11 * math.sin(p - 0.7)))
            _keyframe_pose_bone(arm, "Tail2", f, rot=(0.0, 0.0, 0.16 * math.sin(p - 1.4)))
            _keyframe_pose_bone(arm, "Tail3", f, rot=(0.0, 0.0, 0.22 * math.sin(p - 2.1)))
            _keyframe_pose_bone(arm, "PecFin_L", f, rot=(0.06 * s1, 0.0, 0.0))
            _keyframe_pose_bone(arm, "PecFin_R", f, rot=(-0.06 * s1, 0.0, 0.0))

    # -----------------------------------------------------------------------
    # 2. WALK (24 frames / 1.0s seamless stride/flap/swim loop)
    # -----------------------------------------------------------------------
    def pose_walk(arm: Any, f: int, t: float) -> None:
        p = math.tau * t

        if archetype == "biped":
            is_dodo = species == "dodo"
            amp_thigh = 0.44 if is_dodo else 0.50
            amp_shin = 0.38 if is_dodo else 0.54
            pelvis_dip = -0.012 * H * (1.0 - math.cos(2.0 * p)) * 0.5

            th_l = amp_thigh * math.sin(p)
            th_r = amp_thigh * math.sin(p + math.pi)
            # Knee flex peaks during forward swing phase so foot lifts cleanly off ground
            sh_l = -amp_shin * max(0.0, math.cos(p - 0.35))
            sh_r = -amp_shin * max(0.0, math.cos(p + math.pi - 0.35))
            ft_l = -0.45 * (th_l + sh_l)
            ft_r = -0.45 * (th_r + sh_r)

            _keyframe_pose_bone(
                arm,
                "Pelvis",
                f,
                rot=(0.016 * math.cos(2.0 * p), 0.025 * math.sin(p), -0.032 * math.sin(p)),
                loc=(0.0, 0.0, pelvis_dip),
            )
            _keyframe_pose_bone(arm, "Spine", f, rot=(-0.014 * math.cos(2.0 * p), 0.0, 0.024 * math.sin(p)))
            _keyframe_pose_bone(arm, "Neck", f, rot=(0.032 * math.cos(2.0 * p), 0.0, -0.03 * math.sin(p)))
            _keyframe_pose_bone(arm, "Head", f, rot=(-0.025 * math.cos(2.0 * p), 0.0, -0.02 * math.sin(p)))

            _keyframe_pose_bone(arm, "Tail1", f, rot=(0.02 * math.cos(2.0 * p), 0.0, 0.08 * math.sin(p + math.pi)))
            _keyframe_pose_bone(arm, "Tail2", f, rot=(0.025 * math.cos(2.0 * p - 0.5), 0.0, 0.13 * math.sin(p + math.pi - 0.6)))
            _keyframe_pose_bone(arm, "Tail3", f, rot=(0.03 * math.cos(2.0 * p - 1.0), 0.0, 0.18 * math.sin(p + math.pi - 1.2)))

            _keyframe_pose_bone(arm, "Thigh_L", f, rot=(th_l, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Shin_L", f, rot=(sh_l, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Foot_L", f, rot=(ft_l, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Thigh_R", f, rot=(th_r, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Shin_R", f, rot=(sh_r, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Foot_R", f, rot=(ft_r, 0.0, 0.0))

        elif archetype == "quadruped":
            is_low = species == "anky"
            amp_up = 0.35 if is_low else 0.42
            amp_lo = 0.30 if is_low else 0.40
            pelvis_dip = (-0.004 if is_low else -0.008) * H * (1.0 - math.cos(2.0 * p)) * 0.5

            # Diagonal trot/walk gait: (Front_L + Rear_R) in phase, (Front_R + Rear_L) 180 deg out
            p_a = p
            p_b = p + math.pi

            fl_up = amp_up * math.sin(p_a)
            fl_lo = -amp_lo * max(0.0, math.cos(p_a - 0.30))
            rr_up = amp_up * math.sin(p_a - 0.20)
            rr_lo = -amp_lo * max(0.0, math.cos(p_a - 0.50))

            fr_up = amp_up * math.sin(p_b)
            fr_lo = -amp_lo * max(0.0, math.cos(p_b - 0.30))
            rl_up = amp_up * math.sin(p_b - 0.20)
            rl_lo = -amp_lo * max(0.0, math.cos(p_b - 0.50))

            if is_low:
                # Ankylosaurus has a fused bony carapace: keep torso hull rigid while legs march!
                _keyframe_pose_bone(
                    arm,
                    "Pelvis",
                    f,
                    rot=(0.005 * math.cos(2.0 * p), 0.008 * math.sin(p), -0.008 * math.sin(p)),
                    loc=(0.0, 0.0, pelvis_dip),
                )
                _keyframe_pose_bone(arm, "Spine", f, rot=(0.0, 0.0, 0.004 * math.sin(p)))
                _keyframe_pose_bone(arm, "Chest", f, rot=(0.0, 0.0, 0.004 * math.sin(p)))
            else:
                _keyframe_pose_bone(
                    arm,
                    "Pelvis",
                    f,
                    rot=(0.010 * math.cos(2.0 * p), 0.016 * math.sin(p), -0.020 * math.sin(p)),
                    loc=(0.0, 0.0, pelvis_dip),
                )
                _keyframe_pose_bone(arm, "Spine", f, rot=(-0.008 * math.cos(2.0 * p), 0.0, 0.018 * math.sin(p)))
                _keyframe_pose_bone(arm, "Chest", f, rot=(0.010 * math.cos(2.0 * p), -0.014 * math.sin(p), 0.015 * math.sin(p)))
            _keyframe_pose_bone(arm, "Neck", f, rot=(0.035 * math.sin(2.0 * p), 0.0, -0.028 * math.sin(p)))
            _keyframe_pose_bone(arm, "Head", f, rot=(-0.025 * math.sin(2.0 * p), 0.0, -0.020 * math.sin(p)))

            _keyframe_pose_bone(arm, "Tail1", f, rot=(0.015 * math.cos(2.0 * p), 0.0, 0.08 * math.sin(p + math.pi)))
            _keyframe_pose_bone(arm, "Tail2", f, rot=(0.02 * math.cos(2.0 * p - 0.5), 0.0, 0.12 * math.sin(p + math.pi - 0.6)))
            _keyframe_pose_bone(arm, "Tail3", f, rot=(0.025 * math.cos(2.0 * p - 1.0), 0.0, 0.16 * math.sin(p + math.pi - 1.2)))

            _keyframe_pose_bone(arm, "FrontUpper_L", f, rot=(fl_up, 0.0, 0.0))
            _keyframe_pose_bone(arm, "FrontLower_L", f, rot=(fl_lo, 0.0, 0.0))
            _keyframe_pose_bone(arm, "FrontUpper_R", f, rot=(fr_up, 0.0, 0.0))
            _keyframe_pose_bone(arm, "FrontLower_R", f, rot=(fr_lo, 0.0, 0.0))
            _keyframe_pose_bone(arm, "RearThigh_L", f, rot=(rl_up, 0.0, 0.0))
            _keyframe_pose_bone(arm, "RearShin_L", f, rot=(rl_lo, 0.0, 0.0))
            _keyframe_pose_bone(arm, "RearThigh_R", f, rot=(rr_up, 0.0, 0.0))
            _keyframe_pose_bone(arm, "RearShin_R", f, rot=(rr_lo, 0.0, 0.0))

        elif archetype == "flyer":
            # Sweeping 3-segment organic wingbeat with 45 deg & 90 deg phase lag
            w_in = 0.50 * math.sin(p)
            w_mid = 0.38 * math.sin(p - 0.78)
            w_tip = 0.30 * math.sin(p - 1.57)
            _keyframe_pose_bone(
                arm,
                "Pelvis",
                f,
                rot=(-0.05 * math.sin(p), 0.0, 0.0),
                loc=(0.0, 0.0, -0.045 * H * math.sin(p)),
            )
            _keyframe_pose_bone(arm, "Chest", f, rot=(0.04 * math.sin(p), 0.0, 0.0))
            _keyframe_pose_bone(arm, "Neck", f, rot=(0.04 * math.sin(p - 0.4), 0.0, 0.0))
            _keyframe_pose_bone(arm, "Head", f, rot=(-0.03 * math.sin(p - 0.4), 0.0, 0.0))
            _keyframe_pose_bone(arm, "WingInner_L", f, rot=(w_in, 0.0, 0.0))
            _keyframe_pose_bone(arm, "WingInner_R", f, rot=(w_in, 0.0, 0.0))
            _keyframe_pose_bone(arm, "WingMid_L", f, rot=(w_mid, 0.0, 0.0))
            _keyframe_pose_bone(arm, "WingMid_R", f, rot=(w_mid, 0.0, 0.0))
            _keyframe_pose_bone(arm, "WingTip_L", f, rot=(w_tip, 0.0, 0.0))
            _keyframe_pose_bone(arm, "WingTip_R", f, rot=(w_tip, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Leg_L", f, rot=(-0.18 + 0.07 * math.sin(p), 0.0, 0.0))
            _keyframe_pose_bone(arm, "Leg_R", f, rot=(-0.18 + 0.07 * math.sin(p + 0.4), 0.0, 0.0))

        else:  # aquatic
            # Traveling S-wave propulsion with 60 deg phase lag per vertebra
            _keyframe_pose_bone(arm, "Head", f, rot=(0.0, 0.0, 0.07 * math.sin(p + 0.8)))
            _keyframe_pose_bone(arm, "SpineFront", f, rot=(0.0, 0.0, 0.12 * math.sin(p + 0.2)))
            _keyframe_pose_bone(arm, "Pelvis", f, rot=(0.0, 0.04 * math.sin(p), 0.15 * math.sin(p - 0.4)))
            _keyframe_pose_bone(arm, "Tail1", f, rot=(0.0, 0.0, 0.24 * math.sin(p - 1.05)))
            _keyframe_pose_bone(arm, "Tail2", f, rot=(0.0, 0.0, 0.36 * math.sin(p - 1.70)))
            _keyframe_pose_bone(arm, "Tail3", f, rot=(0.0, 0.0, 0.48 * math.sin(p - 2.35)))
            _keyframe_pose_bone(arm, "PecFin_L", f, rot=(0.11 * math.sin(p), 0.0, 0.06 * math.cos(p)))
            _keyframe_pose_bone(arm, "PecFin_R", f, rot=(-0.11 * math.sin(p), 0.0, -0.06 * math.cos(p)))

    # -----------------------------------------------------------------------
    # 3. ATTACK (24 frames / 1.0s strike returning cleanly to rest at frame 24)
    # -----------------------------------------------------------------------
    def pose_attack(arm: Any, f: int, t: float) -> None:
        wind = _smooth_bell(t, 0.0, 0.36)
        strike = _smooth_bell(t, 0.28, 0.72)
        recoil = _smooth_bell(t, 0.65, 1.0)

        if archetype == "biped":
            # Rear up then snappy forward bite lunge
            _keyframe_pose_bone(
                arm,
                "Pelvis",
                f,
                rot=(0.12 * wind - 0.14 * strike, 0.0, 0.08 * wind - 0.10 * strike),
                loc=(0.0, 0.0, -0.02 * H * strike),
            )
            _keyframe_pose_bone(arm, "Spine", f, rot=(0.24 * wind - 0.32 * strike + 0.06 * recoil, 0.0, -0.08 * strike))
            _keyframe_pose_bone(arm, "Neck", f, rot=(0.22 * wind - 0.28 * strike, 0.0, 0.10 * strike))
            _keyframe_pose_bone(arm, "Head", f, rot=(0.18 * wind - 0.24 * strike, 0.08 * strike, -0.10 * strike))
            _keyframe_pose_bone(arm, "Tail1", f, rot=(-0.10 * wind + 0.14 * strike, 0.0, -0.18 * wind + 0.22 * strike))
            _keyframe_pose_bone(arm, "Tail2", f, rot=(0.0, 0.0, -0.24 * wind + 0.30 * strike))
            _keyframe_pose_bone(arm, "Tail3", f, rot=(0.0, 0.0, -0.30 * wind + 0.36 * strike))
            _keyframe_pose_bone(arm, "Thigh_L", f, rot=(-0.16 * wind + 0.20 * strike, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Thigh_R", f, rot=(0.14 * wind - 0.16 * strike, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Shin_L", f, rot=(-0.16 * strike, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Shin_R", f, rot=(-0.12 * wind, 0.0, 0.0))

        elif archetype == "quadruped":
            if species == "anky":
                # Heavy Ankylosaurus tail-club smash: drive whip cleanly from Tail1-3 while armored hull stays solid!
                _keyframe_pose_bone(arm, "Pelvis", f, rot=(0.0, 0.0, -0.05 * wind + 0.07 * strike))
                _keyframe_pose_bone(arm, "Spine", f, rot=(0.0, 0.0, 0.015 * wind - 0.02 * strike))
                _keyframe_pose_bone(arm, "Chest", f, rot=(0.0, 0.0, 0.01 * wind - 0.015 * strike))
                _keyframe_pose_bone(arm, "Neck", f, rot=(-0.06 * strike, 0.0, -0.08 * strike))
                _keyframe_pose_bone(arm, "Head", f, rot=(-0.05 * strike, 0.0, -0.06 * strike))
                _keyframe_pose_bone(arm, "Tail1", f, rot=(0.06 * strike, 0.0, -0.38 * wind + 0.50 * strike - 0.08 * recoil))
                _keyframe_pose_bone(arm, "Tail2", f, rot=(0.07 * strike, 0.0, -0.50 * wind + 0.64 * strike - 0.10 * recoil))
                _keyframe_pose_bone(arm, "Tail3", f, rot=(0.08 * strike, 0.0, -0.60 * wind + 0.78 * strike - 0.12 * recoil))
                _keyframe_pose_bone(arm, "RearThigh_L", f, rot=(-0.05 * wind + 0.06 * strike, 0.0, 0.0))
                _keyframe_pose_bone(arm, "RearThigh_R", f, rot=(0.05 * wind - 0.06 * strike, 0.0, 0.0))
            elif species == "stego":
                # Heavy Stegosaurus thagomizer tail-whip strike
                _keyframe_pose_bone(arm, "Pelvis", f, rot=(0.0, 0.0, -0.10 * wind + 0.14 * strike))
                _keyframe_pose_bone(arm, "Spine", f, rot=(0.0, 0.0, 0.06 * wind - 0.08 * strike))
                _keyframe_pose_bone(arm, "Chest", f, rot=(0.0, 0.0, 0.04 * wind - 0.06 * strike))
                _keyframe_pose_bone(arm, "Neck", f, rot=(-0.08 * strike, 0.0, -0.10 * strike))
                _keyframe_pose_bone(arm, "Head", f, rot=(-0.06 * strike, 0.0, -0.08 * strike))
                _keyframe_pose_bone(arm, "Tail1", f, rot=(0.05 * strike, 0.0, -0.34 * wind + 0.46 * strike - 0.08 * recoil))
                _keyframe_pose_bone(arm, "Tail2", f, rot=(0.06 * strike, 0.0, -0.46 * wind + 0.60 * strike - 0.10 * recoil))
                _keyframe_pose_bone(arm, "Tail3", f, rot=(0.08 * strike, 0.0, -0.58 * wind + 0.74 * strike - 0.12 * recoil))
                _keyframe_pose_bone(arm, "RearThigh_L", f, rot=(-0.09 * wind + 0.11 * strike, 0.0, 0.0))
                _keyframe_pose_bone(arm, "RearThigh_R", f, rot=(0.09 * wind - 0.11 * strike, 0.0, 0.0))
            else:
                # Trike horn-gore / Parasaur head-ram thrust
                _keyframe_pose_bone(arm, "Pelvis", f, rot=(-0.06 * wind + 0.08 * strike, 0.0, 0.0))
                _keyframe_pose_bone(arm, "Spine", f, rot=(-0.10 * wind + 0.14 * strike, 0.0, 0.0))
                _keyframe_pose_bone(arm, "Chest", f, rot=(-0.14 * wind + 0.20 * strike, 0.0, 0.0))
                _keyframe_pose_bone(arm, "Neck", f, rot=(-0.24 * wind + 0.38 * strike, 0.0, 0.08 * strike))
                _keyframe_pose_bone(arm, "Head", f, rot=(-0.20 * wind + 0.34 * strike, 0.06 * strike, 0.08 * strike))
                _keyframe_pose_bone(arm, "Tail1", f, rot=(0.10 * wind - 0.12 * strike, 0.0, 0.12 * strike))
                _keyframe_pose_bone(arm, "Tail2", f, rot=(0.08 * wind - 0.10 * strike, 0.0, 0.16 * strike))
                _keyframe_pose_bone(arm, "FrontUpper_L", f, rot=(-0.18 * wind + 0.22 * strike, 0.0, 0.0))
                _keyframe_pose_bone(arm, "FrontUpper_R", f, rot=(-0.18 * wind + 0.22 * strike, 0.0, 0.0))

        elif archetype == "flyer":
            # Power swoop wingstroke + downward beak peck
            w_in = 0.56 * wind - 0.62 * strike + 0.12 * recoil
            w_mid = 0.40 * wind - 0.45 * strike
            w_tip = 0.30 * wind - 0.34 * strike
            _keyframe_pose_bone(arm, "Pelvis", f, rot=(0.12 * wind - 0.18 * strike, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Chest", f, rot=(0.10 * wind - 0.16 * strike, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Neck", f, rot=(0.18 * wind - 0.36 * strike, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Head", f, rot=(0.16 * wind - 0.30 * strike, 0.0, 0.0))
            _keyframe_pose_bone(arm, "WingInner_L", f, rot=(w_in, 0.0, 0.0))
            _keyframe_pose_bone(arm, "WingInner_R", f, rot=(w_in, 0.0, 0.0))
            _keyframe_pose_bone(arm, "WingMid_L", f, rot=(w_mid, 0.0, 0.0))
            _keyframe_pose_bone(arm, "WingMid_R", f, rot=(w_mid, 0.0, 0.0))
            _keyframe_pose_bone(arm, "WingTip_L", f, rot=(w_tip, 0.0, 0.0))
            _keyframe_pose_bone(arm, "WingTip_R", f, rot=(w_tip, 0.0, 0.0))

        else:  # aquatic
            # Coiled jaw-lunge whip
            _keyframe_pose_bone(arm, "Head", f, rot=(0.14 * wind - 0.20 * strike, 0.0, -0.18 * wind + 0.26 * strike))
            _keyframe_pose_bone(arm, "SpineFront", f, rot=(0.08 * wind - 0.12 * strike, 0.0, -0.14 * wind + 0.20 * strike))
            _keyframe_pose_bone(arm, "Pelvis", f, rot=(0.0, 0.10 * strike, 0.16 * wind - 0.22 * strike))
            _keyframe_pose_bone(arm, "Tail1", f, rot=(0.0, 0.0, 0.28 * wind - 0.38 * strike))
            _keyframe_pose_bone(arm, "Tail2", f, rot=(0.0, 0.0, 0.40 * wind - 0.54 * strike))
            _keyframe_pose_bone(arm, "Tail3", f, rot=(0.0, 0.0, 0.52 * wind - 0.68 * strike))
            _keyframe_pose_bone(arm, "PecFin_L", f, rot=(-0.22 * strike, 0.0, 0.15 * strike))
            _keyframe_pose_bone(arm, "PecFin_R", f, rot=(-0.22 * strike, 0.0, -0.15 * strike))

    _bake_clip(bpy, arm_obj, "Idle", 48, 3, pose_idle)
    _bake_clip(bpy, arm_obj, "Walk", 24, 2, pose_walk)
    _bake_clip(bpy, arm_obj, "Attack", 24, 2, pose_attack)

    bpy.context.scene.frame_set(0)
    bpy.context.view_layer.update()


# ---------------------------------------------------------------------------
# Public Entrypoints
# ---------------------------------------------------------------------------


def rig_and_animate_dino(bpy: Any, mesh_obj: Any, params: dict[str, Any]) -> Any:
    """Rig a world-normalized dinosaur mesh and bake Idle, Walk, and Attack skeletal clips."""
    archetype = str(params.get("rigArchetype", "biped")).strip().lower()
    species = str(params.get("species", "")).strip().lower()
    pts = [v.co.copy() for v in mesh_obj.data.vertices]
    if not pts:
        raise RuntimeError(f"Empty dinosaur mesh on {mesh_obj.name}")

    if archetype == "biped":
        bones, meta = _build_biped_skeleton(pts, species)
    elif archetype == "quadruped":
        bones, meta = _build_quadruped_skeleton(pts, species)
    elif archetype == "flyer":
        bones, meta = _build_flyer_skeleton(pts)
    elif archetype == "aquatic":
        bones, meta = _build_aquatic_skeleton(pts)
    else:
        raise ValueError(f"Unknown rigArchetype: {archetype!r}")

    if len(bones) > 18:
        raise RuntimeError(f"Skeleton for {species} exceeds 18-bone budget: {len(bones)}")

    _assign_skin_weights(mesh_obj, bones, archetype, meta)
    arm_obj = _create_armature(bpy, mesh_obj, bones)
    _bake_all_animations(bpy, arm_obj, archetype, species, meta)
    return arm_obj


def edit_model(bpy: Any, params: dict[str, Any]) -> None:
    """Blender editScript entrypoint: runs edit_ai_hero, pre-rig decimate/normalize, then rigs."""
    ai_hero = _load_edit_ai_hero()
    ai_hero.edit_model(bpy, params)

    mesh_objs = _flatten_mesh_hierarchy(bpy)
    _decimate_and_normalize_meshes(bpy, mesh_objs, params)

    if not params.get("rigArchetype"):
        return

    primary_name = params.get("primaryMeshName")
    target = None
    if isinstance(primary_name, str) and primary_name:
        target = next((o for o in mesh_objs if o.name == primary_name), None)
    if target is None and mesh_objs:
        target = max(mesh_objs, key=lambda o: len(o.data.polygons))
    if target is None:
        raise RuntimeError("No primary dinosaur mesh found to rig")

    rig_and_animate_dino(bpy, target, params)
