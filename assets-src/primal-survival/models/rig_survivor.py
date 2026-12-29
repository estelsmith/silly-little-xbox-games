"""Mesh-adaptive 17-bone humanoid auto-rigger & 6-clip animation baker for Primal Survival's Survivor.

Invoked as the `editScript` for `"survivor"` in `assets-src/primal-survival/models.json`.
Cleans, decimates, and world-normalizes the Hunyuan3D-2.1-mlx A-pose survivor mesh (`1.75m` tall,
`pivot: "bottom-center"`, facing `-Y` in Blender = `+Z` forward in glTF/Babylon), builds a 17-bone
humanoid armature, assigns deterministic topological sub-armpit BFS + region-gated capsule weights
(NEVER `ARMATURE_AUTO`), and bakes 6 looping glTF animations:

  - `Idle`   (48f / 2.0s): subtle breathing, relaxed A-pose arm settle, gentle island look-around
  - `Walk`   (24f / 1.0s): natural bipedal stride with counter-swinging arms & knee flexion
  - `Run`    (20f / 0.83s): athletic forward-lean sprint with high knee drive & arm pump
  - `Swim`   (24f / 1.0s): pitched horizontal freestyle stroke & flutter kick
  - `Attack` (20f / 0.83s): dynamic right-arm diagonal harvest / melee weapon swing
  - `Ride`   (36f / 1.5s): seated saddle straddle (pelvis lowered to predictable `0.42m` Y height,
                            thighs splayed ±28° & forward 68°, shins bent along flanks, hands
                            gripping reins/pommel)
"""

from __future__ import annotations

import importlib.util
import math
from collections import deque
from pathlib import Path
import sys
from typing import Any

import bmesh
from mathutils import Euler, Vector


# Target seated Pelvis world-Z (Babylon Y) height during the `Ride` animation (meters above root y=0)
RIDE_PELVIS_TARGET_Z = 0.42


# ---------------------------------------------------------------------------
# Helpers: Edit AI Hero Delegation + Pre-Rig Decimation & Normalization
# ---------------------------------------------------------------------------


def _load_edit_ai_hero() -> Any:
    helper_path = Path(__file__).resolve().parent / "edit_ai_hero.py"
    spec = importlib.util.spec_from_file_location("_slxg_primal_edit_ai_hero", str(helper_path))
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Unable to load edit_ai_hero.py from {helper_path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules["_slxg_primal_edit_ai_hero"] = module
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
        raise RuntimeError("No vertices found in survivor mesh objects")
    return min_v, max_v


def _decimate_and_normalize_meshes(
    bpy: Any,
    mesh_objs: list[Any],
    params: dict[str, Any],
) -> None:
    """Apply facing rotation, pre-rig decimation, targetHeight, bottom-center pivot & identity bake."""
    if not mesh_objs:
        return

    facing_deg = float(params.get("facingRotationDeg", 0.0))
    if abs(facing_deg) > 1e-6:
        rot = Euler((0.0, 0.0, math.radians(facing_deg)), "XYZ").to_matrix().to_4x4()
        for obj in mesh_objs:
            obj.matrix_world = rot @ obj.matrix_world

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

    pivot = str(params.get("pivot", "bottom-center"))
    if pivot in ("bottom-center", "center"):
        min_v, max_v = _compute_mesh_world_bounds(bpy, mesh_objs)
        cx = (min_v.x + max_v.x) * 0.5
        cy = (min_v.y + max_v.y) * 0.5
        cz = min_v.z if pivot == "bottom-center" else (min_v.z + max_v.z) * 0.5
        offset = Vector((-cx, -cy, -cz))
        for obj in mesh_objs:
            obj.location += offset

    bpy.ops.object.select_all(action="DESELECT")
    for obj in mesh_objs:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_objs[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    for obj in mesh_objs:
        mesh = obj.data
        if mesh is not None and len(mesh.polygons) > 0:
            mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
            mesh.update()

    bpy.context.view_layer.update()


# ---------------------------------------------------------------------------
# Geometry Utilities
# ---------------------------------------------------------------------------


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def _lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def _lerp_vec(a: Vector, b: Vector, t: float) -> Vector:
    return a + (b - a) * t


def _kmeans_xy(pts: list[Vector], k: int, iters: int = 24) -> list[tuple[float, float]]:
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


def _column_centroid(
    pts: list[Vector],
    x_ref: float,
    y_ref: float,
    z_lo: float,
    z_hi: float,
    xy_rad: float,
) -> Vector:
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
            if z_lo <= p.z <= z_hi and ((p.x - x_ref) ** 2 + (p.y - y_ref) ** 2) <= r2_wide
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


def _point_to_segment_dist(p: Vector, a: Vector, b: Vector) -> float:
    ab = b - a
    len_sq = ab.length_squared
    if len_sq < 1e-10:
        return (p - a).length
    t = _clamp((p - a).dot(ab) / len_sq, 0.0, 1.0)
    proj = a + ab * t
    return (p - proj).length


def _ensure_min_bone_len(head: Vector, tail: Vector, fallback_dir: Vector, min_len: float) -> Vector:
    if (tail - head).length < min_len:
        return head + fallback_dir.normalized() * min_len
    return tail


# BoneSpec: (name, parent_name, head, tail, roll_z_target)
BoneSpec = tuple[str, str | None, Vector, Vector, Vector]


# ---------------------------------------------------------------------------
# Topological Sub-Armpit BFS Segmentation + 17-Bone Humanoid Skeleton
# ---------------------------------------------------------------------------


def _segment_sub_armpit_components(
    mesh: Any,
    z_cut: float,
    mid_x: float,
    H: float,
) -> tuple[set[int], set[int], set[int]]:
    """Topologically separate lower-body/legs from left (+X) & right (-X) A-pose arms below z_cut."""
    n = len(mesh.vertices)
    pts = [v.co for v in mesh.vertices]
    adj: list[list[int]] = [[] for _ in range(n)]
    for edge in mesh.edges:
        a, b = edge.vertices[0], edge.vertices[1]
        adj[a].append(b)
        adj[b].append(a)

    visited = [False] * n
    lower_body_verts: set[int] = set()
    arm_l_verts: set[int] = set()
    arm_r_verts: set[int] = set()

    for i in range(n):
        if visited[i] or pts[i].z >= z_cut:
            continue
        comp: list[int] = []
        stack = [i]
        visited[i] = True
        while stack:
            u = stack.pop()
            comp.append(u)
            for nb in adj[u]:
                if not visited[nb] and pts[nb].z < z_cut:
                    visited[nb] = True
                    stack.append(nb)

        min_z = min(pts[k].z for k in comp)
        mean_x = sum(pts[k].x for k in comp) / len(comp)
        if min_z < 0.15 * H:
            lower_body_verts.update(comp)
        elif mean_x >= mid_x:
            arm_l_verts.update(comp)
        else:
            arm_r_verts.update(comp)

    return lower_body_verts, arm_l_verts, arm_r_verts


def _segment_sub_crotch_legs(
    mesh: Any,
    lower_body_verts: set[int],
    crotch_cut_z: float,
    mid_x: float,
) -> tuple[set[int], set[int]]:
    """Topologically separate left (+X) and right (-X) legs below crotch_cut_z to prevent thigh bleed."""
    n = len(mesh.vertices)
    pts = [v.co for v in mesh.vertices]
    adj: list[list[int]] = [[] for _ in range(n)]
    for edge in mesh.edges:
        a, b = edge.vertices[0], edge.vertices[1]
        adj[a].append(b)
        adj[b].append(a)

    visited = [False] * n
    leg_l_verts: set[int] = set()
    leg_r_verts: set[int] = set()
    allowed = lower_body_verts if lower_body_verts else set(range(n))

    for i in allowed:
        if visited[i] or pts[i].z >= crotch_cut_z:
            continue
        comp: list[int] = []
        stack = [i]
        visited[i] = True
        while stack:
            u = stack.pop()
            comp.append(u)
            for nb in adj[u]:
                if not visited[nb] and nb in allowed and pts[nb].z < crotch_cut_z:
                    visited[nb] = True
                    stack.append(nb)
        mean_x = sum(pts[k].x for k in comp) / len(comp)
        if mean_x >= mid_x:
            leg_l_verts.update(comp)
        else:
            leg_r_verts.update(comp)

    return leg_l_verts, leg_r_verts


def _build_survivor_skeleton(
    mesh: Any,
    pts: list[Vector],
) -> tuple[list[BoneSpec], dict[str, Any]]:
    """Fit exact 17-bone humanoid skeleton to normalized A-pose survivor mesh."""
    xs = [p.x for p in pts]
    ys = [p.y for p in pts]
    zs = [p.z for p in pts]
    zmin, zmax = min(zs), max(zs)
    H = max(1e-3, zmax - zmin)
    W = max(1e-3, max(xs) - min(xs))
    D = max(1e-3, max(ys) - min(ys))

    # 1. Detect boots strictly from lowest 10% of height
    foot_pts = [p for p in pts if p.z <= zmin + 0.10 * H]
    foot_centers = sorted(_kmeans_xy(foot_pts, 2), key=lambda c: c[0])
    # Facing -Y: -X is survivor's RIGHT side, +X is survivor's LEFT side
    fr_xy, fl_xy = foot_centers[0], foot_centers[1]
    mid_x = 0.5 * (fr_xy[0] + fl_xy[0])
    mid_y = 0.5 * (fr_xy[1] + fl_xy[1])

    # 2. Find optimal sub-armpit cut height (try 0.72*H down to 0.62*H until both arms cleanly separate)
    armpit_cut_z = 0.70 * H
    lower_body_verts: set[int] = set()
    arm_l_verts: set[int] = set()
    arm_r_verts: set[int] = set()
    for frac in (0.72, 0.69, 0.66, 0.63, 0.60, 0.57):
        cand_z = frac * H
        lb, al, ar = _segment_sub_armpit_components(mesh, cand_z, mid_x, H)
        if len(al) >= 24 and len(ar) >= 24 and len(lb) >= 100:
            armpit_cut_z = cand_z
            lower_body_verts, arm_l_verts, arm_r_verts = lb, al, ar
            break

    # Detect actual crotch height in lower body midline
    midline_pelvis = [
        p.z
        for i in (lower_body_verts if lower_body_verts else range(len(pts)))
        for p in (pts[i],)
        if abs(p.x - mid_x) < 0.025 * H and 0.34 * H <= p.z <= 0.54 * H
    ]
    crotch_z = _clamp(min(midline_pelvis) if midline_pelvis else 0.44 * H, 0.39 * H, 0.49 * H)
    leg_l_verts, leg_r_verts = _segment_sub_crotch_legs(
        mesh, lower_body_verts, crotch_z - 0.015 * H, mid_x
    )

    hip_z = _clamp(crotch_z + 0.065 * H, 0.47 * H, 0.54 * H)
    knee_z = 0.275 * H
    ankle_z = 0.065 * H
    waist_z = _clamp(hip_z + 0.08 * H, 0.55 * H, 0.62 * H)
    chest_z = 0.725 * H
    neck_z = 0.825 * H
    head_base_z = 0.865 * H
    head_top_z = 0.985 * H
    shoulder_z = 0.775 * H

    # Estimate torso half-width strictly from mid-torso (between waist and armpit)
    torso_mid_pts = [
        pts[i]
        for i in (lower_body_verts if lower_body_verts else range(len(pts)))
        if waist_z <= pts[i].z <= armpit_cut_z - 0.01 * H
    ]
    if torso_mid_pts:
        dx_sorted = sorted(abs(p.x - mid_x) for p in torso_mid_pts)
        torso_half_x = _clamp(dx_sorted[int(len(dx_sorted) * 0.94)], 0.095 * H, 0.145 * H)
    else:
        torso_half_x = 0.115 * H
    shoulder_x_off = torso_half_x * 1.12

    def torso_center(z_target: float, band: float = 0.04 * H) -> Vector:
        sub = [
            p
            for p in pts
            if abs(p.z - z_target) <= band and abs(p.x - mid_x) <= torso_half_x * 1.05
        ]
        if len(sub) < 8:
            return Vector((mid_x, mid_y, z_target))
        mx = sum(p.x for p in sub) / len(sub)
        my = sum(p.y for p in sub) / len(sub)
        return Vector((_lerp(mid_x, mx, 0.3), my, z_target))

    p_pelvis = torso_center(hip_z)
    p_waist = torso_center(waist_z)
    p_chest = torso_center(chest_z)
    p_neck = torso_center(neck_z)
    p_head_base = torso_center(head_base_z, band=0.03 * H)
    head_sub = [p for p in pts if p.z >= head_base_z and abs(p.x - mid_x) <= torso_half_x * 0.95]
    if head_sub:
        p_head_top = Vector(
            (
                _lerp(mid_x, sum(p.x for p in head_sub) / len(head_sub), 0.35),
                sum(p.y for p in head_sub) / len(head_sub),
                head_top_z,
            )
        )
    else:
        p_head_top = Vector((mid_x, p_neck.y, head_top_z))

    min_bl = 0.025 * H
    p_waist = _ensure_min_bone_len(p_pelvis, p_waist, Vector((0, 0, 1)), min_bl)
    p_chest = _ensure_min_bone_len(p_waist, p_chest, Vector((0, 0, 1)), min_bl)
    p_neck = _ensure_min_bone_len(p_chest, p_neck, Vector((0, 0, 1)), min_bl)
    p_head_base = _ensure_min_bone_len(p_neck, p_head_base, Vector((0, 0, 1)), min_bl)
    p_head_top = _ensure_min_bone_len(p_head_base, p_head_top, Vector((0, 0, 1)), min_bl)

    # 3. Trace Left (+X) and Right (-X) legs strictly from topological leg components
    leg_rad = max(0.085 * H, 0.55 * abs(fl_xy[0] - mid_x))

    def trace_leg(
        fxy: tuple[float, float],
        side_sign: float,
        leg_verts: set[int],
    ) -> tuple[Vector, Vector, Vector, Vector]:
        fx, fy = fxy
        l_pts = [pts[i] for i in leg_verts] if leg_verts else [pts[i] for i in lower_body_verts]
        ankle = _column_centroid(l_pts, fx, fy, 0.02 * H, 0.11 * H, leg_rad * 0.85)
        ankle.z = ankle_z
        knee = _column_centroid(l_pts, ankle.x, ankle.y, knee_z - 0.04 * H, knee_z + 0.04 * H, leg_rad)
        knee.z = knee_z
        hip = _column_centroid(
            [pts[i] for i in lower_body_verts] if lower_body_verts else pts,
            knee.x,
            knee.y,
            hip_z - 0.04 * H,
            hip_z + 0.04 * H,
            leg_rad,
        )
        hip.x = mid_x + side_sign * _clamp(abs(hip.x - mid_x), 0.055 * H, 0.105 * H)
        hip.y = _lerp(p_pelvis.y, knee.y, 0.35)
        hip.z = hip_z
        foot_tip = Vector((ankle.x, ankle.y - 0.085 * H, 0.02 * H))
        return hip, knee, ankle, foot_tip

    hip_r, knee_r, ankle_r, ftip_r = trace_leg(fr_xy, -1.0, leg_r_verts)
    hip_l, knee_l, ankle_l, ftip_l = trace_leg(fl_xy, +1.0, leg_l_verts)

    # 4. Trace Left (+X) and Right (-X) 3-segment arms (UpperArm -> Forearm -> Hand)
    def trace_arm(
        side_sign: float,
        comp_verts: set[int],
    ) -> tuple[Vector, Vector, Vector, Vector]:
        sh = Vector((mid_x + side_sign * shoulder_x_off, p_chest.y, shoulder_z))
        arm_pts = [pts[i] for i in comp_verts] if comp_verts else [
            p
            for p in pts
            if 0.35 * H <= p.z <= 0.82 * H and (p.x - mid_x) * side_sign > torso_half_x * 0.95
        ]
        if arm_pts:
            # Project arm vertices along shoulder -> farthest fingertip vector for clean anatomical joints
            tip_pt = max(arm_pts, key=lambda p: (p - sh).length_squared)
            arm_dir = (tip_pt - sh)
            arm_len = max(0.20 * H, arm_dir.length)
            arm_u = arm_dir / arm_len

            def slice_along(frac_t: float, half_band: float = 0.06) -> Vector:
                sub = [
                    p
                    for p in arm_pts
                    if abs(((p - sh).dot(arm_u) / arm_len) - frac_t) <= half_band
                ]
                if not sub:
                    return sh + arm_u * (frac_t * arm_len)
                return Vector(
                    (
                        sum(p.x for p in sub) / len(sub),
                        sum(p.y for p in sub) / len(sub),
                        sum(p.z for p in sub) / len(sub),
                    )
                )

            elbow = slice_along(0.42, 0.07)
            wrist = slice_along(0.80, 0.06)
            hand_tip = slice_along(0.96, 0.05)
        else:
            elbow = Vector((sh.x + side_sign * 0.11 * H, sh.y, 0.61 * H))
            wrist = Vector((sh.x + side_sign * 0.21 * H, sh.y - 0.02 * H, 0.47 * H))
            hand_tip = Vector((sh.x + side_sign * 0.24 * H, sh.y - 0.03 * H, 0.40 * H))

        elbow = _ensure_min_bone_len(sh, elbow, Vector((side_sign * 0.55, 0.0, -0.84)), min_bl)
        wrist = _ensure_min_bone_len(elbow, wrist, Vector((side_sign * 0.50, -0.1, -0.86)), min_bl)
        hand_tip = _ensure_min_bone_len(wrist, hand_tip, Vector((side_sign * 0.35, -0.1, -0.92)), min_bl)
        return sh, elbow, wrist, hand_tip

    sh_r, elb_r, wrist_r, htip_r = trace_arm(-1.0, arm_r_verts)
    sh_l, elb_l, wrist_l, htip_l = trace_arm(+1.0, arm_l_verts)

    fwd_y = Vector((0.0, -1.0, 0.0))
    up_z = Vector((0.0, 0.0, 1.0))

    # Exact 17-bone frozen contract (Section 3.3)
    bones: list[BoneSpec] = [
        ("Pelvis", None, p_pelvis, p_waist, fwd_y),
        ("Spine", "Pelvis", p_waist, p_chest, fwd_y),
        ("Chest", "Spine", p_chest, p_neck, fwd_y),
        ("Neck", "Chest", p_neck, p_head_base, fwd_y),
        ("Head", "Neck", p_head_base, p_head_top, fwd_y),
        ("UpperArm_L", "Chest", sh_l, elb_l, fwd_y),
        ("Forearm_L", "UpperArm_L", elb_l, wrist_l, fwd_y),
        ("Hand_L", "Forearm_L", wrist_l, htip_l, fwd_y),
        ("UpperArm_R", "Chest", sh_r, elb_r, fwd_y),
        ("Forearm_R", "UpperArm_R", elb_r, wrist_r, fwd_y),
        ("Hand_R", "Forearm_R", wrist_r, htip_r, fwd_y),
        ("Thigh_L", "Pelvis", hip_l, knee_l, fwd_y),
        ("Shin_L", "Thigh_L", knee_l, ankle_l, fwd_y),
        ("Foot_L", "Shin_L", ankle_l, ftip_l, up_z),
        ("Thigh_R", "Pelvis", hip_r, knee_r, fwd_y),
        ("Shin_R", "Thigh_R", knee_r, ankle_r, fwd_y),
        ("Foot_R", "Shin_R", ankle_r, ftip_r, up_z),
    ]

    meta = {
        "H": H,
        "W": W,
        "D": D,
        "mid_x": mid_x,
        "mid_y": mid_y,
        "hip_z": hip_z,
        "crotch_z": crotch_z,
        "knee_z": knee_z,
        "waist_z": waist_z,
        "chest_z": chest_z,
        "neck_z": neck_z,
        "shoulder_z": shoulder_z,
        "armpit_cut_z": armpit_cut_z,
        "torso_half_x": torso_half_x,
        "p_pelvis": p_pelvis,
        "p_chest": p_chest,
        "sh_l": sh_l,
        "sh_r": sh_r,
        "wrist_r": wrist_r,
        "htip_r": htip_r,
        "lower_body_verts": lower_body_verts,
        "arm_l_verts": arm_l_verts,
        "arm_r_verts": arm_r_verts,
        "leg_l_verts": leg_l_verts,
        "leg_r_verts": leg_r_verts,
    }
    return bones, meta


# ---------------------------------------------------------------------------
# Region-Gated Capsule Skinning + Region-Safe Laplacian Smoothing
# ---------------------------------------------------------------------------


def _classify_vertex_survivor(v_idx: int, co: Vector, meta: dict[str, Any]) -> tuple[str, set[str]]:
    H = meta["H"]
    mid_x = meta["mid_x"]
    dx = co.x - mid_x
    abs_x = abs(dx)
    z = co.z
    torso_half_x = meta["torso_half_x"]

    # 1. Exact topological sub-armpit classification: ZERO arm <-> torso/thigh bleed!
    if v_idx in meta["arm_l_verts"]:
        return "arm_l", {"UpperArm_L", "Forearm_L", "Hand_L"}
    if v_idx in meta["arm_r_verts"]:
        return "arm_r", {"UpperArm_R", "Forearm_R", "Hand_R"}

    # 2. Exact topological sub-crotch leg classification: ZERO left <-> right thigh bleed!
    if v_idx in meta["leg_l_verts"]:
        return "leg_l", {"Thigh_L", "Shin_L", "Foot_L"}
    if v_idx in meta["leg_r_verts"]:
        return "leg_r", {"Thigh_R", "Shin_R", "Foot_R"}

    # 3. Head & Neck
    if z >= meta["neck_z"] - 0.015 * H and abs_x <= torso_half_x * 1.05:
        if z >= meta["neck_z"] + 0.03 * H:
            return "head", {"Head", "Neck"}
        return "neck", {"Head", "Neck", "Chest"}

    # 4. Upper-arm & deltoid shoulders strictly ABOVE armpit_cut_z
    if z >= meta["armpit_cut_z"] and z <= meta["neck_z"] + 0.02 * H:
        if abs_x > torso_half_x * 0.96:
            if dx >= 0.0:
                if abs_x > torso_half_x * 1.24:
                    return "arm_l", {"UpperArm_L", "Forearm_L", "Hand_L"}
                return "arm_l", {"UpperArm_L", "Chest"}
            if abs_x > torso_half_x * 1.24:
                return "arm_r", {"UpperArm_R", "Forearm_R", "Hand_R"}
            return "arm_r", {"UpperArm_R", "Chest"}

    # 5. Upper hip/pelvis transition band between crotch_z and hip_z + 0.02*H
    if z < meta["hip_z"] + 0.02 * H:
        if z <= meta["crotch_z"] - 0.01 * H:
            if dx >= 0.0:
                return "leg_l", {"Thigh_L", "Shin_L", "Foot_L"}
            return "leg_r", {"Thigh_R", "Shin_R", "Foot_R"}
        if dx >= 0.0:
            return "leg_l", {"Pelvis", "Thigh_L"}
        return "leg_r", {"Pelvis", "Thigh_R"}

    # 6. Core Torso (belt, tunic, harness, chest)
    return "torso", {"Pelvis", "Spine", "Chest", "Neck"}


def _assign_skin_weights(
    mesh_obj: Any,
    bones: list[BoneSpec],
    meta: dict[str, Any],
) -> None:
    """Deterministic region-gated capsule weights + region-safe Laplacian smoothing (<=4 bones/vert)."""
    mesh = mesh_obj.data
    n_verts = len(mesh.vertices)
    if n_verts == 0:
        return

    H = meta["H"]
    bone_segments = {name: (head, tail) for name, _, head, tail, _ in bones}
    eps = max(0.014 * H, 0.01)
    power = 3.4

    regions: list[str] = []
    allowed_sets: list[set[str]] = []
    weights: list[dict[str, float]] = []

    for v_idx, v in enumerate(mesh.vertices):
        co = v.co
        region, allowed = _classify_vertex_survivor(v_idx, co, meta)
        regions.append(region)
        allowed_sets.append(allowed)

        deep_limb = (
            (region.startswith("leg_") and co.z <= meta["crotch_z"] - 0.015 * H)
            or (region.startswith("arm_") and abs(co.x - meta["mid_x"]) > meta["torso_half_x"] * 1.22)
        )

        raw: dict[str, float] = {}
        total = 0.0
        for bname in allowed:
            a, b = bone_segments[bname]
            d = _point_to_segment_dist(co, a, b)
            is_core = bname in ("Pelvis", "Spine", "Chest")
            bonus = 0.22 if (deep_limb and is_core) else 1.0
            w = bonus / ((d + eps) ** power)
            raw[bname] = w
            total += w

        if total > 1e-12:
            inv = 1.0 / total
            weights.append({k: val * inv for k, val in raw.items()})
        else:
            weights.append({"Pelvis": 1.0})

    adj: list[list[int]] = [[] for _ in range(n_verts)]
    for edge in mesh.edges:
        v0, v1 = edge.vertices[0], edge.vertices[1]
        adj[v0].append(v1)
        adj[v1].append(v0)

    def _regions_compatible(r_a: str, r_b: str) -> bool:
        if r_a == r_b:
            return True
        if r_a.startswith("leg_") and r_b.startswith("leg_"):
            return False
        if r_a.startswith("arm_") and r_b.startswith("arm_"):
            return False
        if (r_a.startswith("leg_") and r_b.startswith("arm_")) or (
            r_b.startswith("leg_") and r_a.startswith("arm_")
        ):
            return False
        return True

    smooth_alpha = 0.36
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
                val = (1.0 - smooth_alpha) * weights[idx].get(k, 0.0) + smooth_alpha * (accum.get(k, 0.0) * inv_n)
                if val > 1e-6:
                    merged[k] = val
                    total += val
            if total > 1e-12:
                inv_t = 1.0 / total
                next_weights.append({k: val * inv_t for k, val in merged.items()})
            else:
                next_weights.append(weights[idx])
        weights = next_weights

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
# Armature Construction & 6-Clip Skeletal Animation Baker
# ---------------------------------------------------------------------------


def _create_armature(bpy: Any, mesh_obj: Any, bones: list[BoneSpec]) -> Any:
    arm_data = bpy.data.armatures.new("Survivor_Armature")
    arm_obj = bpy.data.objects.new("Survivor_Armature", arm_data)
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
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"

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


def _kf(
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


def _bake_survivor_animations(
    bpy: Any,
    arm_obj: Any,
    meta: dict[str, Any],
) -> None:
    bpy.context.scene.render.fps = 24
    H = meta["H"]
    pelvis_rest_z = float(meta["p_pelvis"].z)

    # Note on A-pose arm tuck: in A-pose arms sit ~32° away from torso.
    # For UpperArm_L (+X), -rz brings arm INWARD down toward hip; for UpperArm_R (-X), +rz brings arm INWARD!
    arm_relax_in = 0.24

    # -----------------------------------------------------------------------
    # 1. IDLE (48 frames / 2.0s natural island breathing & alert scan)
    # -----------------------------------------------------------------------
    def pose_idle(arm: Any, f: int, t: float) -> None:
        p = math.tau * t
        s1 = math.sin(p)
        c1 = math.cos(p)
        _kf(arm, "Pelvis", f, rot=(0.015 * s1, 0.02 * s1, 0.01 * c1), loc=(0.0, 0.006 * H * s1, 0.0))
        _kf(arm, "Spine", f, rot=(0.025 * s1, -0.015 * s1, 0.0))
        _kf(arm, "Chest", f, rot=(0.03 * s1, 0.02 * s1, 0.0))
        _kf(arm, "Neck", f, rot=(-0.02 * s1, 0.05 * s1, 0.0))
        _kf(arm, "Head", f, rot=(-0.015 * c1, 0.08 * math.sin(p - 0.3), 0.02 * s1))

        # Relaxed arms hanging comfortably beside hips with subtle elbow bend & breath sway
        _kf(arm, "UpperArm_L", f, rot=(0.06 + 0.03 * s1, 0.0, -arm_relax_in + 0.02 * s1))
        _kf(arm, "Forearm_L", f, rot=(0.18 + 0.03 * s1, 0.0, 0.0))
        _kf(arm, "Hand_L", f, rot=(0.04 * s1, 0.0, 0.0))
        _kf(arm, "UpperArm_R", f, rot=(0.12 + 0.03 * c1, 0.0, +arm_relax_in - 0.02 * c1))
        _kf(arm, "Forearm_R", f, rot=(0.24 + 0.03 * c1, 0.0, 0.0))
        _kf(arm, "Hand_R", f, rot=(0.05 * c1, 0.0, 0.0))

        # Subtle knee/hip counter-settle so boots stay planted
        _kf(arm, "Thigh_L", f, rot=(-0.015 * s1, 0.0, 0.0))
        _kf(arm, "Thigh_R", f, rot=(-0.015 * s1, 0.0, 0.0))

    # -----------------------------------------------------------------------
    # 2. WALK (24 frames / 1.0s natural bipedal stride)
    # -----------------------------------------------------------------------
    def pose_walk(arm: Any, f: int, t: float) -> None:
        p = math.tau * t
        amp_th = 0.48
        amp_sh = 0.58
        th_l = amp_th * math.sin(p) + 0.04
        th_r = amp_th * math.sin(p + math.pi) + 0.04
        sh_l = -amp_sh * max(0.0, math.cos(p - 0.35))
        sh_r = -amp_sh * max(0.0, math.cos(p + math.pi - 0.35))
        ft_l = -0.50 * (th_l + sh_l)
        ft_r = -0.50 * (th_r + sh_r)

        pelvis_drop = -0.015 * H * (1.0 - math.cos(2.0 * p)) * 0.5
        hip_roll = 0.045 * math.sin(p)
        hip_yaw = -0.08 * math.sin(p)

        _kf(arm, "Pelvis", f, rot=(0.04 + 0.02 * math.cos(2.0 * p), hip_yaw, hip_roll), loc=(0.0, pelvis_drop, 0.0))
        _kf(arm, "Spine", f, rot=(0.04, 0.08 * math.sin(p), -hip_roll * 0.55))
        _kf(arm, "Chest", f, rot=(0.03, 0.10 * math.sin(p), -hip_roll * 0.45))
        _kf(arm, "Neck", f, rot=(-0.03, -0.06 * math.sin(p), 0.0))
        _kf(arm, "Head", f, rot=(-0.02, -0.05 * math.sin(p), 0.0))

        _kf(arm, "Thigh_L", f, rot=(th_l, 0.0, 0.0))
        _kf(arm, "Shin_L", f, rot=(sh_l, 0.0, 0.0))
        _kf(arm, "Foot_L", f, rot=(ft_l, 0.0, 0.0))
        _kf(arm, "Thigh_R", f, rot=(th_r, 0.0, 0.0))
        _kf(arm, "Shin_R", f, rot=(sh_r, 0.0, 0.0))
        _kf(arm, "Foot_R", f, rot=(ft_r, 0.0, 0.0))

        # Natural opposite arm swing (left leg forward -> right arm forward)
        _kf(arm, "UpperArm_L", f, rot=(0.08 - 0.42 * math.sin(p), 0.0, -arm_relax_in))
        _kf(arm, "Forearm_L", f, rot=(0.24 + 0.20 * max(0.0, -math.sin(p)), 0.0, 0.0))
        _kf(arm, "Hand_L", f, rot=(0.04, 0.0, 0.0))
        _kf(arm, "UpperArm_R", f, rot=(0.14 + 0.42 * math.sin(p), 0.0, +arm_relax_in))
        _kf(arm, "Forearm_R", f, rot=(0.30 + 0.22 * max(0.0, math.sin(p)), 0.0, 0.0))
        _kf(arm, "Hand_R", f, rot=(0.06, 0.0, 0.0))

    # -----------------------------------------------------------------------
    # 3. RUN (20 frames / 0.83s athletic forward-lean sprint)
    # -----------------------------------------------------------------------
    def pose_run(arm: Any, f: int, t: float) -> None:
        p = math.tau * t
        amp_th = 0.72
        amp_sh = 0.92
        th_l = amp_th * math.sin(p) + 0.14
        th_r = amp_th * math.sin(p + math.pi) + 0.14
        sh_l = -amp_sh * max(0.0, math.cos(p - 0.30)) - 0.10
        sh_r = -amp_sh * max(0.0, math.cos(p + math.pi - 0.30)) - 0.10
        ft_l = -0.45 * (th_l + sh_l)
        ft_r = -0.45 * (th_r + sh_r)

        pelvis_bob = -0.028 * H * (1.0 - math.cos(2.0 * p)) * 0.5 + 0.010 * H
        hip_yaw = -0.14 * math.sin(p)
        hip_roll = 0.06 * math.sin(p)

        _kf(arm, "Pelvis", f, rot=(0.12 + 0.03 * math.cos(2.0 * p), hip_yaw, hip_roll), loc=(0.0, pelvis_bob, 0.0))
        _kf(arm, "Spine", f, rot=(0.10, 0.13 * math.sin(p), -hip_roll * 0.5))
        _kf(arm, "Chest", f, rot=(0.08, 0.15 * math.sin(p), -hip_roll * 0.4))
        _kf(arm, "Neck", f, rot=(-0.12, -0.08 * math.sin(p), 0.0))
        _kf(arm, "Head", f, rot=(-0.10, -0.07 * math.sin(p), 0.0))

        _kf(arm, "Thigh_L", f, rot=(th_l, 0.0, 0.0))
        _kf(arm, "Shin_L", f, rot=(sh_l, 0.0, 0.0))
        _kf(arm, "Foot_L", f, rot=(ft_l, 0.0, 0.0))
        _kf(arm, "Thigh_R", f, rot=(th_r, 0.0, 0.0))
        _kf(arm, "Shin_R", f, rot=(sh_r, 0.0, 0.0))
        _kf(arm, "Foot_R", f, rot=(ft_r, 0.0, 0.0))

        # Bent athletic runner arms pumping powerfully
        _kf(arm, "UpperArm_L", f, rot=(0.24 - 0.68 * math.sin(p), 0.0, -arm_relax_in - 0.04))
        _kf(arm, "Forearm_L", f, rot=(0.82 + 0.24 * max(0.0, -math.sin(p)), 0.0, 0.0))
        _kf(arm, "Hand_L", f, rot=(0.10, 0.0, 0.0))
        _kf(arm, "UpperArm_R", f, rot=(0.24 + 0.68 * math.sin(p), 0.0, +arm_relax_in + 0.04))
        _kf(arm, "Forearm_R", f, rot=(0.82 + 0.24 * max(0.0, math.sin(p)), 0.0, 0.0))
        _kf(arm, "Hand_R", f, rot=(0.10, 0.0, 0.0))

    # -----------------------------------------------------------------------
    # 4. SWIM (24 frames / 1.0s horizontal breaststroke / freestyle flutter)
    # -----------------------------------------------------------------------
    def pose_swim(arm: Any, f: int, t: float) -> None:
        p = math.tau * t
        s1 = math.sin(p)
        c1 = math.cos(p)
        # Pitch body forward ~62° into streamlined swimming posture, keeping head tilted up to see ahead
        _kf(arm, "Pelvis", f, rot=(0.98 + 0.06 * s1, 0.08 * s1, 0.06 * c1), loc=(0.0, 0.02 * H * s1, 0.0))
        _kf(arm, "Spine", f, rot=(0.08, -0.06 * s1, 0.0))
        _kf(arm, "Chest", f, rot=(0.06, -0.10 * s1, 0.0))
        _kf(arm, "Neck", f, rot=(-0.44, 0.05 * s1, 0.0))
        _kf(arm, "Head", f, rot=(-0.36 + 0.04 * c1, 0.04 * s1, 0.0))

        # Alternating flutter kick behind swimmer
        _kf(arm, "Thigh_L", f, rot=(-0.18 + 0.28 * s1, 0.0, 0.06))
        _kf(arm, "Shin_L", f, rot=(-0.22 - 0.22 * max(0.0, -s1), 0.0, 0.0))
        _kf(arm, "Foot_L", f, rot=(-0.36, 0.0, 0.0))
        _kf(arm, "Thigh_R", f, rot=(-0.18 - 0.28 * s1, 0.0, -0.06))
        _kf(arm, "Shin_R", f, rot=(-0.22 - 0.22 * max(0.0, s1), 0.0, 0.0))
        _kf(arm, "Foot_R", f, rot=(-0.36, 0.0, 0.0))

        # Alternating reaching & pulling swim strokes
        _kf(arm, "UpperArm_L", f, rot=(1.35 + 0.72 * s1, 0.0, 0.18 + 0.22 * c1))
        _kf(arm, "Forearm_L", f, rot=(0.42 + 0.36 * max(0.0, -c1), 0.0, 0.0))
        _kf(arm, "Hand_L", f, rot=(0.14, 0.0, 0.0))
        _kf(arm, "UpperArm_R", f, rot=(1.35 - 0.72 * s1, 0.0, -0.18 - 0.22 * c1))
        _kf(arm, "Forearm_R", f, rot=(0.42 + 0.36 * max(0.0, c1), 0.0, 0.0))
        _kf(arm, "Hand_R", f, rot=(0.14, 0.0, 0.0))

    # -----------------------------------------------------------------------
    # 5. ATTACK (20 frames / 0.83s right-arm harvest/weapon chop swing)
    # -----------------------------------------------------------------------
    def pose_attack(arm: Any, f: int, t: float) -> None:
        wind = _smooth_bell(t, 0.0, 0.40)
        strike = _smooth_bell(t, 0.28, 0.76)
        recoil = _smooth_bell(t, 0.66, 1.0)

        _kf(
            arm,
            "Pelvis",
            f,
            rot=(0.04 * wind + 0.08 * strike, -0.18 * wind + 0.24 * strike, 0.0),
            loc=(0.0, -0.015 * H * strike, 0.0),
        )
        _kf(arm, "Spine", f, rot=(-0.06 * wind + 0.12 * strike, -0.16 * wind + 0.22 * strike, 0.0))
        _kf(arm, "Chest", f, rot=(-0.08 * wind + 0.14 * strike, -0.22 * wind + 0.28 * strike, 0.0))
        _kf(arm, "Neck", f, rot=(0.04 * wind - 0.08 * strike, 0.18 * wind - 0.20 * strike, 0.0))
        _kf(arm, "Head", f, rot=(0.04 * wind - 0.08 * strike, 0.16 * wind - 0.18 * strike, 0.0))

        # Right weapon/tool arm winds high overhead-right, chops forcefully down & across!
        _kf(
            arm,
            "UpperArm_R",
            f,
            rot=(1.75 * wind + 0.55 * strike - 0.08 * recoil, 0.0, -0.22 * wind + 0.42 * strike + arm_relax_in * (1.0 - wind)),
        )
        _kf(arm, "Forearm_R", f, rot=(0.68 * wind + 0.28 * strike + 0.20 * (1.0 - strike), 0.0, 0.0))
        _kf(arm, "Hand_R", f, rot=(-0.18 * wind + 0.28 * strike, 0.0, 0.0))

        # Left arm counter-balances
        _kf(arm, "UpperArm_L", f, rot=(0.35 * wind - 0.22 * strike, 0.0, -arm_relax_in + 0.16 * wind))
        _kf(arm, "Forearm_L", f, rot=(0.42 * wind + 0.24, 0.0, 0.0))
        _kf(arm, "Hand_L", f, rot=(0.06, 0.0, 0.0))

        # Athletic planted combat lunge
        _kf(arm, "Thigh_L", f, rot=(0.24 * strike, 0.0, 0.0))
        _kf(arm, "Shin_L", f, rot=(-0.28 * strike, 0.0, 0.0))
        _kf(arm, "Thigh_R", f, rot=(-0.18 * strike, 0.0, 0.0))
        _kf(arm, "Shin_R", f, rot=(-0.12 * wind, 0.0, 0.0))

    # -----------------------------------------------------------------------
    # 6. RIDE (36 frames / 1.5s seated saddle straddle)
    #    - Pelvis lowered to EXACT RIDE_PELVIS_TARGET_Z (0.42m) above root y=0
    #    - Thighs splayed outward ±28° (±0.49 rad) & pitched forward ~68° (+1.18 rad)
    #    - Knees/shins bent back along mount flanks (-1.36 rad)
    #    - Upright torso with gentle riding breath & hands forward gripping reins
    # -----------------------------------------------------------------------
    pelvis_ride_drop = RIDE_PELVIS_TARGET_Z - pelvis_rest_z  # ~ -0.455m along Pelvis local +Y (= world +Z)
    splay_rad = math.radians(28.0)  # 0.4887 rad outward per thigh
    thigh_fwd = math.radians(68.0)  # 1.1868 rad forward
    shin_back = -math.radians(78.0)  # -1.3614 rad bent back along flanks

    def pose_ride(arm: Any, f: int, t: float) -> None:
        p = math.tau * t
        s1 = math.sin(p)
        c1 = math.cos(p)

        # Seated Pelvis locked at RIDE_PELVIS_TARGET_Z (0.42m) + tiny ±0.008m riding breath bounce
        _kf(
            arm,
            "Pelvis",
            f,
            rot=(0.06 + 0.02 * s1, 0.0, 0.015 * c1),
            loc=(0.0, pelvis_ride_drop + 0.008 * s1, 0.0),
        )
        _kf(arm, "Spine", f, rot=(0.06 + 0.025 * s1, 0.0, -0.01 * c1))
        _kf(arm, "Chest", f, rot=(0.04 + 0.025 * s1, 0.0, 0.0))
        _kf(arm, "Neck", f, rot=(-0.05 - 0.015 * s1, 0.04 * s1, 0.0))
        _kf(arm, "Head", f, rot=(-0.04 + 0.02 * c1, 0.05 * math.sin(p - 0.4), 0.0))

        # Splayed thighs straddling dino barrel (+rz splays Thigh_L to +X; -rz splays Thigh_R to -X)
        _kf(arm, "Thigh_L", f, rot=(thigh_fwd, 0.0, +splay_rad))
        _kf(arm, "Shin_L", f, rot=(shin_back, 0.0, -0.10))
        _kf(arm, "Foot_L", f, rot=(0.24, 0.0, 0.0))
        _kf(arm, "Thigh_R", f, rot=(thigh_fwd, 0.0, -splay_rad))
        _kf(arm, "Shin_R", f, rot=(shin_back, 0.0, +0.10))
        _kf(arm, "Foot_R", f, rot=(0.24, 0.0, 0.0))

        # Both arms forward gripping saddle pommel / reins cleanly in front of chest
        _kf(arm, "UpperArm_L", f, rot=(0.76 + 0.04 * s1, 0.0, -arm_relax_in - 0.14))
        _kf(arm, "Forearm_L", f, rot=(0.62 + 0.04 * c1, 0.0, 0.0))
        _kf(arm, "Hand_L", f, rot=(0.12, 0.0, 0.0))
        _kf(arm, "UpperArm_R", f, rot=(0.76 + 0.04 * s1, 0.0, +arm_relax_in + 0.14))
        _kf(arm, "Forearm_R", f, rot=(0.62 + 0.04 * c1, 0.0, 0.0))
        _kf(arm, "Hand_R", f, rot=(0.12, 0.0, 0.0))

    _bake_clip(bpy, arm_obj, "Idle", 48, 3, pose_idle)
    _bake_clip(bpy, arm_obj, "Walk", 24, 2, pose_walk)
    _bake_clip(bpy, arm_obj, "Run", 20, 2, pose_run)
    _bake_clip(bpy, arm_obj, "Swim", 24, 2, pose_swim)
    _bake_clip(bpy, arm_obj, "Attack", 20, 2, pose_attack)
    _bake_clip(bpy, arm_obj, "Ride", 36, 3, pose_ride)

    bpy.context.scene.frame_set(0)
    bpy.context.view_layer.update()

    # Log exact diagnostic coordinates for Shard 3B-1 integration
    wr = meta["wrist_r"]
    ht = meta["htip_r"]
    print(
        f"[rig_survivor] Bones={len(arm_obj.data.bones)} H={H:.3f}m "
        f"pelvis_rest_z={pelvis_rest_z:.3f}m ride_pelvis_z={RIDE_PELVIS_TARGET_Z:.3f}m "
        f"(drop={pelvis_ride_drop:.3f}m) "
        f"arm_verts(L={len(meta['arm_l_verts'])}, R={len(meta['arm_r_verts'])}) "
        f"leg_verts(L={len(meta['leg_l_verts'])}, R={len(meta['leg_r_verts'])}) "
        f"Hand_R_blender_head=({wr.x:.3f},{wr.y:.3f},{wr.z:.3f}) "
        f"Hand_R_babylon_head=({-wr.x:.3f},{wr.z:.3f},{-wr.y:.3f}) "
        f"Hand_R_len={(ht - wr).length:.3f}m"
    )


# ---------------------------------------------------------------------------
# Public Entrypoint (blender_runner.py)
# ---------------------------------------------------------------------------


def _strip_floor_shadow_scraps(mesh_obj: Any) -> int:
    """Keep the main body island and remove any thin ground-shadow flaps behind the boot heels."""
    mesh = mesh_obj.data
    if mesh is None or len(mesh.polygons) < 64:
        return 0

    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    mw = mesh_obj.matrix_world

    removed = 0

    def _keep_largest_island() -> int:
        bm.faces.ensure_lookup_table()
        visited: set[int] = set()
        comps: list[list[Any]] = []
        for face in bm.faces:
            if face.index in visited:
                continue
            comp: list[Any] = []
            q: deque[Any] = deque([face])
            visited.add(face.index)
            while q:
                cur = q.popleft()
                comp.append(cur)
                for edge in cur.edges:
                    for lf in edge.link_faces:
                        if lf.index not in visited:
                            visited.add(lf.index)
                            q.append(lf)
            comps.append(comp)
        if len(comps) <= 1:
            return 0
        largest = max(comps, key=len)
        to_del = [f for c in comps if c is not largest for f in c]
        if not to_del:
            return 0
        bmesh.ops.delete(bm, geom=to_del, context="FACES")
        loose = [v for v in bm.verts if len(v.link_faces) == 0]
        if loose:
            bmesh.ops.delete(bm, geom=loose, context="VERTS")
        return len(to_del)

    # 1. Drop all detached ground-shadow islands (keeps 100% of main body component)
    removed += _keep_largest_island()

    # 2. Trim any paper-thin floor-shadow tabs fused to the very bottom of the boot heels
    world_pts = [(v, mw @ v.co) for v in bm.verts]
    if world_pts:
        zs = [p.z for _, p in world_pts]
        zmin, zmax = min(zs), max(zs)
        H = max(1e-3, zmax - zmin)
        torso_ys = [p.y for _, p in world_pts if zmin + 0.40 * H <= p.z <= zmin + 0.80 * H]
        mid_y = sum(torso_ys) / len(torso_ys) if torso_ys else 0.0
        # Real boot heels extend <= 0.095*H behind torso mid_y; flat floor shadow tabs sit at z < 0.025*H behind that!
        shadow_verts = [
            v
            for v, p in world_pts
            if p.z < zmin + 0.028 * H and (p.y > mid_y + 0.105 * H or p.y < mid_y - 0.16 * H)
        ]
        if shadow_verts and len(shadow_verts) < len(bm.verts) * 0.15:
            bmesh.ops.delete(bm, geom=shadow_verts, context="VERTS")
            removed += len(shadow_verts)
            removed += _keep_largest_island()

    if removed > 0:
        bm.to_mesh(mesh)
        mesh.update()
    bm.free()
    return removed


def edit_model(bpy: Any, params: dict[str, Any]) -> None:
    """Clean, decimate, normalize, rig (17 bones), and bake 6 glTF clips for Primal Survival Survivor."""
    ai_hero = _load_edit_ai_hero()
    ai_hero.edit_model(bpy, params)

    mesh_objs = _flatten_mesh_hierarchy(bpy)
    for obj in mesh_objs:
        _strip_floor_shadow_scraps(obj)
    _decimate_and_normalize_meshes(bpy, mesh_objs, params)

    primary_name = params.get("primaryMeshName") or "Survivor_Body"
    target = next((o for o in mesh_objs if o.name == primary_name), None)
    if target is None and mesh_objs:
        target = max(mesh_objs, key=lambda o: len(o.data.polygons))
    if target is None:
        raise RuntimeError("No primary survivor mesh found to rig")
    target.name = str(primary_name)

    pts = [v.co.copy() for v in target.data.vertices]
    if not pts:
        raise RuntimeError(f"Empty survivor mesh on {target.name}")

    bones, meta = _build_survivor_skeleton(target.data, pts)
    if len(bones) > 18:
        raise RuntimeError(f"Survivor skeleton exceeds 18-bone budget: {len(bones)}")

    _assign_skin_weights(target, bones, meta)
    arm_obj = _create_armature(bpy, target, bones)
    _bake_survivor_animations(bpy, arm_obj, meta)
