"""Mesh-adaptive skeletal auto-rigger and animation baker for Hellbreaker enemies & Slayer Diorama.

Invoked as the `editScript` for all 6 demon/boss models and the Title Screen `slayer-diorama`
in `assets-src/hellbreaker/models.json`. Performs the full pre-rig normalization pipeline so
Blender's glTF exporter receives a cleanly welded, decimated, world-normalized (`1:1` scale,
`-Y` forward, `+Z` up, `z_min = 0`) skinned mesh with deterministic region-gated capsule weights
+ Laplacian smoothing (NEVER `ARMATURE_AUTO`, which fails on Hunyuan3D meshes) and baked glTF
skeletal animations:

  - 5 Humanoid Demons (`humanoid`, 15 bones): `Idle`, `Walk`, `Attack`
      enemy-imp-stalker, enemy-shield-soldier, enemy-hell-knight,
      enemy-mancubus, enemy-atlan-titan
  - 1 Arachnid Centaur Boss (`arachnid`, 17 bones): `Idle`, `Walk`, `Attack`
      enemy-vagary-boss
  - 1 Title Screen Hero Diorama (`diorama`, 11 bones): `Idle` (8.0s heroic look-around loop)
      slayer-diorama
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
    spec = importlib.util.spec_from_file_location("_slxg_hb_edit_ai_hero", str(helper_path))
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Unable to load edit_ai_hero.py from {helper_path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules["_slxg_hb_edit_ai_hero"] = module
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
        raise RuntimeError("No vertices found in Hellbreaker mesh objects")
    return min_v, max_v


def _decimate_and_normalize_meshes(
    bpy: Any,
    mesh_objs: list[Any],
    params: dict[str, Any],
) -> None:
    """Apply decimation, facing rotation, targetHeight, bottom-center pivot, and identity bake."""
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


def _smoothstep(edge0: float, edge1: float, x: float) -> float:
    if abs(edge1 - edge0) < 1e-8:
        return 1.0 if x >= edge1 else 0.0
    t = _clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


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
# Per-Character Anatomical Profiles & Skeleton Builders
# ---------------------------------------------------------------------------


HUMANOID_PROFILES: dict[str, dict[str, float]] = {
    "imp-stalker": {
        "hip_z": 0.44,
        "crotch_z": 0.35,
        "knee_z": 0.22,
        "ankle_z": 0.06,
        "waist_z": 0.52,
        "chest_z": 0.68,
        "neck_z": 0.77,
        "head_top_z": 0.94,
        "shoulder_z": 0.69,
        "armpit_z": 0.60,
        "torso_half_x": 0.145,  # fraction of H from mid_x
        "shoulder_x": 0.17,  # fraction of H from mid_x
        "elbow_z": 0.52,
        "hand_z": 0.38,
        "arm_min_z": 0.28,
        "arm_max_z": 0.78,
    },
    "shield-soldier": {
        "hip_z": 0.48,
        "crotch_z": 0.39,
        "knee_z": 0.25,
        "ankle_z": 0.06,
        "waist_z": 0.56,
        "chest_z": 0.72,
        "neck_z": 0.80,
        "head_top_z": 0.96,
        "shoulder_z": 0.73,
        "armpit_z": 0.63,
        "torso_half_x": 0.145,
        "shoulder_x": 0.165,
        "elbow_z": 0.56,
        "hand_z": 0.42,
        "arm_min_z": 0.26,
        "arm_max_z": 0.80,
    },
    "hell-knight": {
        "hip_z": 0.47,
        "crotch_z": 0.38,
        "knee_z": 0.24,
        "ankle_z": 0.06,
        "waist_z": 0.56,
        "chest_z": 0.73,
        "neck_z": 0.82,
        "head_top_z": 0.97,
        "shoulder_z": 0.75,
        "armpit_z": 0.64,
        "torso_half_x": 0.155,
        "shoulder_x": 0.185,
        "elbow_z": 0.57,
        "hand_z": 0.42,
        "arm_min_z": 0.34,
        "arm_max_z": 0.86,
    },
    "mancubus": {
        "hip_z": 0.43,
        "crotch_z": 0.32,
        "knee_z": 0.21,
        "ankle_z": 0.06,
        "waist_z": 0.54,
        "chest_z": 0.70,
        "neck_z": 0.78,
        "head_top_z": 0.93,
        "shoulder_z": 0.71,
        "armpit_z": 0.59,
        "torso_half_x": 0.23,
        "shoulder_x": 0.28,
        "elbow_z": 0.52,
        "hand_z": 0.36,
        "arm_min_z": 0.24,
        "arm_max_z": 0.82,
    },
    "atlan-titan": {
        "hip_z": 0.46,
        "crotch_z": 0.35,
        "knee_z": 0.23,
        "ankle_z": 0.06,
        "waist_z": 0.55,
        "chest_z": 0.71,
        "neck_z": 0.80,
        "head_top_z": 0.96,
        "shoulder_z": 0.73,
        "armpit_z": 0.61,
        "torso_half_x": 0.175,
        "shoulder_x": 0.215,
        "elbow_z": 0.54,
        "hand_z": 0.37,
        "arm_min_z": 0.12,
        "arm_max_z": 0.84,
    },
}


def _segment_sub_armpit_components(
    mesh: Any,
    z_cut: float,
    mid_x: float,
    H: float,
) -> tuple[set[int], set[int], set[int]]:
    """Topologically separate lower-body/legs from left & right hanging arms/weapons below z_cut.

    On all 6 Hellbreaker enemy meshes (Imp, Shield Soldier, Hell Knight, Mancubus, Vagary, Titan),
    slicing strictly below the armpit yields 3 cleanly disjoint connected components:
      - Ground-touching component (min_z < 0.15 * H) -> lower body + legs / spider legs
      - Non-ground component with mean_x >= mid_x     -> left arm + shield / cannon / claw
      - Non-ground component with mean_x <  mid_x     -> right arm + shotgun / club / mortar
    """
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


def _build_humanoid_skeleton(
    mesh: Any,
    pts: list[Vector],
    character: str,
) -> tuple[list[BoneSpec], dict[str, Any]]:
    prof = HUMANOID_PROFILES[character]
    xs = [p.x for p in pts]
    ys = [p.y for p in pts]
    zs = [p.z for p in pts]
    zmin, zmax = min(zs), max(zs)
    H = max(1e-3, zmax - zmin)
    W = max(1e-3, max(xs) - min(xs))
    D = max(1e-3, max(ys) - min(ys))

    # 1. Detect feet strictly from lowest 10% of height so hanging weapons (Titan's club!) never skew them
    foot_pts = [p for p in pts if p.z <= zmin + 0.10 * H]
    foot_centers = sorted(_kmeans_xy(foot_pts, 2), key=lambda c: c[0])
    # Reminder: facing -Y, -X is character's RIGHT side, +X is character's LEFT side!
    fr_xy, fl_xy = foot_centers[0], foot_centers[1]
    mid_x = 0.5 * (fr_xy[0] + fl_xy[0])
    mid_y = 0.5 * (fr_xy[1] + fl_xy[1])

    # Topologically separate hanging arms/weapons from lower-body/legs below armpit_cut_z!
    armpit_cut_z = 0.55 * H
    lower_body_verts, arm_l_verts, arm_r_verts = _segment_sub_armpit_components(
        mesh, armpit_cut_z, mid_x, H
    )

    hip_z = prof["hip_z"] * H
    crotch_z = prof["crotch_z"] * H
    knee_z = prof["knee_z"] * H
    ankle_z = prof["ankle_z"] * H
    waist_z = prof["waist_z"] * H
    chest_z = prof["chest_z"] * H
    neck_z = prof["neck_z"] * H
    head_top_z = prof["head_top_z"] * H
    shoulder_z = prof["shoulder_z"] * H
    armpit_z = prof["armpit_z"] * H
    torso_half_x = prof["torso_half_x"] * H
    shoulder_x_off = prof["shoulder_x"] * H

    # Trace torso centerline from waist to head strictly inside torso core column
    def torso_center(z_target: float, band: float = 0.05 * H) -> Vector:
        sub = [
            p
            for p in pts
            if abs(p.z - z_target) <= band and abs(p.x - mid_x) <= torso_half_x * 1.15
        ]
        if len(sub) < 8:
            return Vector((mid_x, mid_y, z_target))
        mx = sum(p.x for p in sub) / len(sub)
        my = sum(p.y for p in sub) / len(sub)
        return Vector((_lerp(mid_x, mx, 0.35), my, z_target))

    p_pelvis = torso_center(hip_z)
    p_waist = torso_center(waist_z)
    p_chest = torso_center(chest_z)
    p_neck = torso_center(neck_z)
    head_sub = [
        p
        for p in pts
        if p.z >= neck_z + 0.02 * H
        and abs(p.x - mid_x) <= torso_half_x * 0.95
        and (character != "mancubus" or p.y <= p_chest.y + 0.14 * H)
    ]
    if head_sub:
        p_head = Vector(
            (
                _lerp(mid_x, sum(p.x for p in head_sub) / len(head_sub), 0.4),
                sum(p.y for p in head_sub) / len(head_sub),
                head_top_z,
            )
        )
    else:
        p_head = Vector((mid_x, p_neck.y, head_top_z))

    min_bl = 0.03 * H
    p_waist = _ensure_min_bone_len(p_pelvis, p_waist, Vector((0, 0, 1)), min_bl)
    p_chest = _ensure_min_bone_len(p_waist, p_chest, Vector((0, 0, 1)), min_bl)
    p_neck = _ensure_min_bone_len(p_chest, p_neck, Vector((0, 0, 1)), min_bl)
    p_head = _ensure_min_bone_len(p_neck, p_head, Vector((0, 0, 1)), min_bl)

    # 2. Trace Left (+X) and Right (-X) legs strictly from lower_body_verts (zero weapon contamination!)
    leg_pts = [pts[i] for i in lower_body_verts] if lower_body_verts else pts
    leg_rad = max(0.11 * H, 0.45 * abs(fl_xy[0] - mid_x))

    def trace_leg(fxy: tuple[float, float], side_sign: float) -> tuple[Vector, Vector, Vector, Vector]:
        fx, fy = fxy
        ankle = _column_centroid(leg_pts, fx, fy, 0.02 * H, 0.11 * H, leg_rad * 0.75)
        ankle.z = ankle_z
        knee = _column_centroid(leg_pts, ankle.x, ankle.y, knee_z - 0.04 * H, knee_z + 0.04 * H, leg_rad)
        knee.z = knee_z
        hip = _column_centroid(leg_pts, knee.x, knee.y, hip_z - 0.04 * H, hip_z + 0.04 * H, leg_rad)
        hip.x = mid_x + side_sign * _clamp(abs(hip.x - mid_x), 0.08 * H, 0.24 * H)
        hip.y = _lerp(p_pelvis.y, knee.y, 0.35)
        hip.z = hip_z
        foot_tip = Vector((ankle.x, ankle.y - 0.08 * H, 0.02 * H))
        return hip, knee, ankle, foot_tip

    hip_r, knee_r, ankle_r, ftip_r = trace_leg(fr_xy, -1.0)
    hip_l, knee_l, ankle_l, ftip_l = trace_leg(fl_xy, +1.0)

    # 3. Trace Right (-X) and Left (+X) arms directly from topological arm components!
    def trace_arm(side_sign: float, comp_verts: set[int]) -> tuple[Vector, Vector, Vector]:
        sh_x = mid_x + side_sign * shoulder_x_off
        sh_y = p_chest.y
        shoulder = Vector((sh_x, sh_y, shoulder_z))

        arm_pts = [pts[i] for i in comp_verts] if comp_verts else [
            p
            for p in pts
            if prof["arm_min_z"] * H <= p.z <= prof["arm_max_z"] * H
            and (p.x - mid_x) * side_sign > torso_half_x * 0.92
        ]
        # Top of sub-armpit component sits right at the elbow/upper-forearm!
        elb_z = prof["elbow_z"] * H
        elb_sub = [p for p in arm_pts if abs(p.z - elb_z) <= 0.06 * H]
        if not elb_sub and arm_pts:
            top_z = max(p.z for p in arm_pts)
            elb_sub = [p for p in arm_pts if p.z >= top_z - 0.06 * H]
        if elb_sub:
            elbow = Vector(
                (
                    sum(p.x for p in elb_sub) / len(elb_sub),
                    sum(p.y for p in elb_sub) / len(elb_sub),
                    elb_z,
                )
            )
            max_elb_off = shoulder_x_off * 1.65
            if abs(elbow.x - mid_x) > max_elb_off:
                elbow.x = mid_x + side_sign * max_elb_off
        else:
            elbow = Vector((mid_x + side_sign * (shoulder_x_off * 1.25), sh_y, elb_z))

        hand_z = prof["hand_z"] * H
        hand_sub = [p for p in arm_pts if p.z <= elb_z - 0.04 * H]
        if hand_sub:
            hand = Vector(
                (
                    sum(p.x for p in hand_sub) / len(hand_sub),
                    sum(p.y for p in hand_sub) / len(hand_sub),
                    _clamp(
                        sum(p.z for p in hand_sub) / len(hand_sub),
                        prof["arm_min_z"] * H + 0.04 * H,
                        elb_z - 0.06 * H,
                    ),
                )
            )
        else:
            hand = Vector((elbow.x + side_sign * 0.05 * H, elbow.y - 0.08 * H, hand_z))

        elbow = _ensure_min_bone_len(shoulder, elbow, Vector((side_sign * 0.3, 0.0, -1.0)), min_bl)
        hand = _ensure_min_bone_len(elbow, hand, Vector((side_sign * 0.2, -0.3, -1.0)), min_bl)
        return shoulder, elbow, hand

    sh_r, elb_r, hand_r = trace_arm(-1.0, arm_r_verts)
    sh_l, elb_l, hand_l = trace_arm(+1.0, arm_l_verts)

    fwd_y = Vector((0.0, -1.0, 0.0))
    up_z = Vector((0.0, 0.0, 1.0))

    bones: list[BoneSpec] = [
        ("Pelvis", None, p_pelvis, p_waist, fwd_y),
        ("Spine", "Pelvis", p_waist, p_chest, fwd_y),
        ("Chest", "Spine", p_chest, p_neck, fwd_y),
        ("Neck", "Chest", p_neck, _lerp_vec(p_neck, p_head, 0.38), fwd_y),
        ("Head", "Neck", _lerp_vec(p_neck, p_head, 0.38), p_head, fwd_y),
        ("Thigh_L", "Pelvis", hip_l, knee_l, fwd_y),
        ("Shin_L", "Thigh_L", knee_l, ankle_l, fwd_y),
        ("Foot_L", "Shin_L", ankle_l, ftip_l, up_z),
        ("Thigh_R", "Pelvis", hip_r, knee_r, fwd_y),
        ("Shin_R", "Thigh_R", knee_r, ankle_r, fwd_y),
        ("Foot_R", "Shin_R", ankle_r, ftip_r, up_z),
        ("UpperArm_L", "Chest", sh_l, elb_l, fwd_y),
        ("Forearm_L", "UpperArm_L", elb_l, hand_l, fwd_y),
        ("UpperArm_R", "Chest", sh_r, elb_r, fwd_y),
        ("Forearm_R", "UpperArm_R", elb_r, hand_r, fwd_y),
    ]

    meta = {
        "character": character,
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
        "armpit_z": armpit_z,
        "armpit_cut_z": armpit_cut_z,
        "torso_half_x": torso_half_x,
        "arm_min_z": prof["arm_min_z"] * H,
        "arm_max_z": prof["arm_max_z"] * H,
        "p_chest": p_chest,
        "p_neck": p_neck,
        "p_head": p_head,
        "sh_l": sh_l,
        "sh_r": sh_r,
        "hip_l": hip_l,
        "hip_r": hip_r,
        "lower_body_verts": lower_body_verts,
        "arm_l_verts": arm_l_verts,
        "arm_r_verts": arm_r_verts,
    }
    return bones, meta


def _lerp_vec(a: Vector, b: Vector, t: float) -> Vector:
    return a + (b - a) * t


def _build_arachnid_skeleton(mesh: Any, pts: list[Vector]) -> tuple[list[BoneSpec], dict[str, Any]]:
    """17-bone arachnid centaur skeleton specifically fitted to enemy-vagary-boss."""
    zs = [p.z for p in pts]
    H = max(1e-3, max(zs) - min(zs))
    xs = [p.x for p in pts]
    ys = [p.y for p in pts]
    W = max(1e-3, max(xs) - min(xs))
    D = max(1e-3, max(ys) - min(ys))

    # 1. Detect all 4 spider foot tips in lowest 12% of H
    foot_pts = [p for p in pts if p.z <= 0.12 * H]
    centers_4 = sorted(_kmeans_xy(foot_pts, 4), key=lambda c: c[1])
    front_pair = sorted(centers_4[:2], key=lambda c: c[0])
    rear_pair = sorted(centers_4[2:], key=lambda c: c[0])
    fr_xy, fl_xy = front_pair[0], front_pair[1]
    br_xy, bl_xy = rear_pair[0], rear_pair[1]

    mid_x = 0.25 * (fr_xy[0] + fl_xy[0] + br_xy[0] + bl_xy[0])
    thorax_y = -0.95
    thorax_z = 0.44 * H

    upper_sub = [p for p in pts if 0.68 * H <= p.z <= 0.85 * H and abs(p.x - mid_x) <= 0.22 * H]
    if upper_sub:
        mid_x = sum(p.x for p in upper_sub) / len(upper_sub)
        thorax_y = sum(p.y for p in upper_sub) / len(upper_sub)

    # Topologically separate bile mortar cannon (right arm) & left claw from spider chassis below 60% H!
    armpit_cut_z = 0.60 * H
    lower_body_verts, arm_l_verts, arm_r_verts = _segment_sub_armpit_components(
        mesh, armpit_cut_z, mid_x, H
    )

    p_pelvis = Vector((mid_x, thorax_y + 0.04 * H, thorax_z))
    p_waist = Vector((mid_x, thorax_y, 0.54 * H))
    p_chest = Vector((mid_x, thorax_y - 0.02 * H, 0.72 * H))
    p_neck = Vector((mid_x, thorax_y - 0.03 * H, 0.82 * H))
    p_head = Vector((mid_x, thorax_y - 0.04 * H, 0.96 * H))

    abd_pts = [p for p in pts if p.y >= 0.08 * H and p.z >= 0.15 * H and abs(p.x - mid_x) <= 0.28 * H]
    abd_max_y = max((p.y for p in abd_pts), default=2.9)
    abd_mid_y = _lerp(p_pelvis.y, abd_max_y, 0.46)
    abd_tip_y = _lerp(p_pelvis.y, abd_max_y, 0.88)
    abd_mid_pts = [p for p in abd_pts if abs(p.y - abd_mid_y) <= 0.35]
    abd_tip_pts = [p for p in abd_pts if abs(p.y - abd_tip_y) <= 0.40]
    p_abd1 = Vector(
        (
            mid_x,
            abd_mid_y,
            sum(p.z for p in abd_mid_pts) / len(abd_mid_pts) if abd_mid_pts else 0.36 * H,
        )
    )
    p_abd2 = Vector(
        (
            mid_x,
            abd_tip_y,
            sum(p.z for p in abd_tip_pts) / len(abd_tip_pts) if abd_tip_pts else 0.28 * H,
        )
    )

    sh_r = Vector((mid_x - 0.14 * H, p_chest.y, 0.72 * H))
    elb_r = Vector((mid_x - 0.26 * H, p_chest.y - 0.08 * H, 0.62 * H))
    hand_r = Vector((mid_x - 0.38 * H, p_chest.y - 0.30 * H, 0.56 * H))

    sh_l = Vector((mid_x + 0.14 * H, p_chest.y, 0.72 * H))
    elb_l = Vector((mid_x + 0.27 * H, p_chest.y - 0.04 * H, 0.61 * H))
    hand_l = Vector((mid_x + 0.38 * H, p_chest.y - 0.14 * H, 0.49 * H))

    def trace_spider_leg(
        fxy: tuple[float, float],
        x_sign: float,
        y_sign: float,
    ) -> tuple[Vector, Vector, Vector, Vector]:
        fx, fy = fxy
        socket = Vector(
            (
                mid_x + x_sign * 0.11 * H,
                p_pelvis.y + y_sign * 0.08 * H,
                0.38 * H,
            )
        )
        foot = Vector((fx, fy, 0.02 * H))
        kx = _lerp(socket.x, fx, 0.64)
        ky = _lerp(socket.y, fy, 0.64)
        knee_sub = [
            p
            for p in pts
            if ((p.x - kx) ** 2 + (p.y - ky) ** 2) <= (0.14 * H) ** 2 and 0.18 * H <= p.z <= 0.50 * H
        ]
        if knee_sub:
            kz = max(0.32 * H, sorted(p.z for p in knee_sub)[int(len(knee_sub) * 0.65)])
            kx = sum(p.x for p in knee_sub) / len(knee_sub)
            ky = sum(p.y for p in knee_sub) / len(knee_sub)
        else:
            kz = 0.38 * H
        knee = Vector((kx, ky, kz))
        outward = Vector((fx - socket.x, fy - socket.y, 0.0))
        if outward.length < 1e-4:
            outward = Vector((x_sign, y_sign, 0.0))
        outward.normalize()
        return socket, knee, foot, outward

    fl_hip, fl_knee, fl_foot, fl_out = trace_spider_leg(fl_xy, +1.0, -1.0)
    fr_hip, fr_knee, fr_foot, fr_out = trace_spider_leg(fr_xy, -1.0, -1.0)
    bl_hip, bl_knee, bl_foot, bl_out = trace_spider_leg(bl_xy, +1.0, +1.0)
    br_hip, br_knee, br_foot, br_out = trace_spider_leg(br_xy, -1.0, +1.0)

    fwd_y = Vector((0.0, -1.0, 0.0))
    up_z = Vector((0.0, 0.0, 1.0))

    bones: list[BoneSpec] = [
        ("Pelvis", None, p_pelvis, p_waist, fwd_y),
        ("Spine", "Pelvis", p_waist, p_chest, fwd_y),
        ("Head", "Spine", p_neck, p_head, fwd_y),
        ("Abdomen1", "Pelvis", p_pelvis, p_abd1, up_z),
        ("Abdomen2", "Abdomen1", p_abd1, p_abd2, up_z),
        ("UpperArm_L", "Spine", sh_l, elb_l, fwd_y),
        ("Forearm_L", "UpperArm_L", elb_l, hand_l, fwd_y),
        ("UpperArm_R", "Spine", sh_r, elb_r, fwd_y),
        ("Forearm_R", "UpperArm_R", elb_r, hand_r, fwd_y),
        ("SpiderFL_Upper", "Pelvis", fl_hip, fl_knee, up_z),
        ("SpiderFL_Lower", "SpiderFL_Upper", fl_knee, fl_foot, fl_out),
        ("SpiderFR_Upper", "Pelvis", fr_hip, fr_knee, up_z),
        ("SpiderFR_Lower", "SpiderFR_Upper", fr_knee, fr_foot, fr_out),
        ("SpiderBL_Upper", "Pelvis", bl_hip, bl_knee, up_z),
        ("SpiderBL_Lower", "SpiderBL_Upper", bl_knee, bl_foot, bl_out),
        ("SpiderBR_Upper", "Pelvis", br_hip, br_knee, up_z),
        ("SpiderBR_Lower", "SpiderBR_Upper", br_knee, br_foot, br_out),
    ]

    meta = {
        "character": "vagary-boss",
        "H": H,
        "W": W,
        "D": D,
        "mid_x": mid_x,
        "thorax_y": thorax_y,
        "thorax_z": thorax_z,
        "y_leg_split": 0.5 * (0.5 * (fl_xy[1] + fr_xy[1]) + 0.5 * (bl_xy[1] + br_xy[1])),
        "abd_start_y": p_pelvis.y + 0.16 * H,
        "upper_z": 0.50 * H,
        "armpit_cut_z": armpit_cut_z,
        "torso_half_x": 0.145 * H,
        "neck_z": 0.80 * H,
        "lower_body_verts": lower_body_verts,
        "arm_l_verts": arm_l_verts,
        "arm_r_verts": arm_r_verts,
    }
    return bones, meta


def _build_diorama_skeleton(pts: list[Vector]) -> tuple[list[BoneSpec], dict[str, Any]]:
    """11-bone Title Screen Slayer Diorama skeleton.

    `Plinth` root locks the skull-studded basalt crag and Slayer's boots/lower legs rock-solid
    while `Spine`/`Chest`/`Neck`/`Head`/`UpperArm_L`/`UpperArm_R`/`Flail`/`Cape*` animate a
    brooding DOOM: The Dark Ages look-around and heavy breathing cycle.
    """
    zs = [p.z for p in pts]
    H = max(1e-3, max(zs) - min(zs))

    # Measure helmet dome centroid (top 8% of H, strictly front of fur cape collar)
    dome_pts = [p for p in pts if p.z >= 0.94 * H]
    head_cx = sum(p.x for p in dome_pts) / len(dome_pts) if dome_pts else 0.04
    head_cy = sum(p.y for p in dome_pts) / len(dome_pts) if dome_pts else 0.07

    fwd_y = Vector((0.0, -1.0, 0.0))
    back_y = Vector((0.0, 1.0, 0.0))

    p_plinth_h = Vector((head_cx, head_cy, 0.0))
    p_plinth_t = Vector((head_cx, head_cy, 0.42 * H))
    p_pelvis = Vector((head_cx, head_cy + 0.02, 0.48 * H))
    p_waist = Vector((head_cx, head_cy + 0.02, 0.58 * H))
    p_chest = Vector((head_cx, head_cy + 0.01, 0.77 * H))
    p_neck = Vector((head_cx, head_cy, 0.855 * H))
    p_head_base = Vector((head_cx, head_cy, 0.895 * H))
    p_head_top = Vector((head_cx, head_cy, 0.995 * H))

    # Right arm (-X) holding hanging spiked morningstar flail
    p_sh_r = Vector((head_cx - 0.15 * H, head_cy + 0.02, 0.77 * H))
    p_hand_r = Vector((head_cx - 0.22 * H, head_cy - 0.02, 0.49 * H))
    p_flail_tip = Vector((head_cx - 0.34 * H, head_cy - 0.06, 0.24 * H))

    # Left arm (+X) bracing serrated Shield Saw
    p_sh_l = Vector((head_cx + 0.16 * H, head_cy + 0.01, 0.77 * H))
    p_shield_l = Vector((head_cx + 0.28 * H, head_cy - 0.08, 0.54 * H))

    # Sculpted fur cape draped down the Slayer's back (+Y > head_cy + 0.14)
    p_cape_top = Vector((head_cx, head_cy + 0.24, 0.79 * H))
    p_cape_mid = Vector((head_cx, head_cy + 0.34, 0.50 * H))
    p_cape_bot = Vector((head_cx, head_cy + 0.38, 0.24 * H))

    bones: list[BoneSpec] = [
        ("Plinth", None, p_plinth_h, p_plinth_t, fwd_y),
        ("Pelvis", "Plinth", p_pelvis, p_waist, fwd_y),
        ("Spine", "Pelvis", p_waist, p_chest, fwd_y),
        ("Chest", "Spine", p_chest, p_neck, fwd_y),
        ("Neck", "Chest", p_neck, p_head_base, fwd_y),
        ("Head", "Neck", p_head_base, p_head_top, fwd_y),
        ("UpperArm_R", "Chest", p_sh_r, p_hand_r, fwd_y),
        ("Flail", "UpperArm_R", p_hand_r, p_flail_tip, fwd_y),
        ("UpperArm_L", "Chest", p_sh_l, p_shield_l, fwd_y),
        ("CapeUpper", "Chest", p_cape_top, p_cape_mid, back_y),
        ("CapeLower", "CapeUpper", p_cape_mid, p_cape_bot, back_y),
    ]

    meta = {
        "character": "slayer-diorama",
        "H": H,
        "head_cx": head_cx,
        "head_cy": head_cy,
        "plinth_top_z": 0.44 * H,
        "neck_z": 0.855 * H,
        "head_y_max": head_cy + 0.145,  # ~0.215m — cleanly separates helmet from fur cape collar!
        "cape_y_min": head_cy + 0.16,
    }
    return bones, meta


# ---------------------------------------------------------------------------
# Region-Gated Capsule Skinning + Laplacian Smoothing
# ---------------------------------------------------------------------------


def _classify_vertex_humanoid(v_idx: int, co: Vector, meta: dict[str, Any]) -> tuple[str, set[str]]:
    H = meta["H"]
    mid_x = meta["mid_x"]
    dx = co.x - mid_x
    abs_x = abs(dx)
    z = co.z
    character = meta["character"]

    crotch_z = meta["crotch_z"]
    hip_z = meta["hip_z"]
    neck_z = meta["neck_z"]
    torso_half_x = meta["torso_half_x"]

    # 1. Exact topological sub-armpit classification: ZERO arm <-> thigh/hip/weapon bleed EVER!
    if v_idx in meta["arm_l_verts"]:
        return "arm_l", {"UpperArm_L", "Forearm_L"}
    if v_idx in meta["arm_r_verts"]:
        return "arm_r", {"UpperArm_R", "Forearm_R"}

    # 2. Head & Neck (exclude tall back exhaust pipes on Mancubus!)
    is_mancubus_pipes = character == "mancubus" and co.y > meta["p_chest"].y + 0.13 * H
    if z >= neck_z - 0.02 * H and abs_x <= torso_half_x * 1.15 and not is_mancubus_pipes:
        if z >= neck_z + 0.04 * H:
            return "head", {"Head", "Neck"}
        return "neck", {"Head", "Neck", "Chest"}

    # 3. Upper-arm & shoulder caps strictly ABOVE armpit_cut_z (never touches lower_body_verts!)
    if z >= meta["armpit_cut_z"] and z <= meta["arm_max_z"]:
        arm_x_thresh = torso_half_x * (0.90 if (character == "shield-soldier" and dx > 0.0) else 0.96)
        if abs_x > arm_x_thresh:
            if dx >= 0.0:
                if abs_x > torso_half_x * 1.28:
                    return "arm_l", {"UpperArm_L", "Forearm_L"}
                return "arm_l", {"UpperArm_L", "Forearm_L", "Chest"}
            if abs_x > torso_half_x * 1.28:
                return "arm_r", {"UpperArm_R", "Forearm_R"}
            return "arm_r", {"UpperArm_R", "Forearm_R", "Chest"}

    # 4. Legs (strictly inside lower_body_verts below hip_z!)
    if z < hip_z + 0.02 * H:
        # Center hanging tabard/loincloth near mid_x blends softly with Pelvis + Spine
        in_center_tabard = (
            character in ("shield-soldier", "hell-knight", "imp-stalker")
            and z >= crotch_z - 0.12 * H
            and abs_x < 0.042 * H
        )
        if in_center_tabard:
            return "pelvis", {"Pelvis", "Spine"}
        if z <= crotch_z:
            if dx >= 0.0:
                return "leg_l", {"Thigh_L", "Shin_L", "Foot_L"}
            return "leg_r", {"Thigh_R", "Shin_R", "Foot_R"}
        if dx >= 0.0:
            return "leg_l", {"Pelvis", "Thigh_L", "Shin_L"}
        return "leg_r", {"Pelvis", "Thigh_R", "Shin_R"}

    # 5. Core Torso
    return "torso", {"Pelvis", "Spine", "Chest", "Neck"}


def _classify_vertex_arachnid(v_idx: int, co: Vector, meta: dict[str, Any]) -> tuple[str, set[str]]:
    H = meta["H"]
    mid_x = meta["mid_x"]
    dx = co.x - mid_x
    abs_x = abs(dx)
    y = co.y
    z = co.z

    # 1. Exact topological sub-armpit arm/bile-cannon classification (zero spider-leg bleed!)
    if v_idx in meta["arm_l_verts"]:
        return "arm_l", {"UpperArm_L", "Forearm_L"}
    if v_idx in meta["arm_r_verts"]:
        return "arm_r", {"UpperArm_R", "Forearm_R"}

    # 2. Head & Crown
    if z >= meta["neck_z"] and y < meta["abd_start_y"] and abs_x <= 0.16 * H:
        return "head", {"Head", "Spine"}

    # 3. Rear Glowing Acid Abdomen (+Y behind centaur hub, central in X)
    if y >= meta["abd_start_y"] and abs_x <= 0.25 * H and z >= 0.12 * H:
        return "abdomen", {"Pelvis", "Abdomen1", "Abdomen2"}

    # 4. Upper Humanoid Torso & Shoulders (strictly above armpit_cut_z)
    if z >= meta["armpit_cut_z"] and y < meta["abd_start_y"] + 0.06 * H:
        if abs_x > meta["torso_half_x"] * 0.92:
            if dx >= 0.0:
                return "arm_l", {"Spine", "UpperArm_L", "Forearm_L"}
            return "arm_r", {"Spine", "UpperArm_R", "Forearm_R"}
        return "torso", {"Pelvis", "Spine", "Head"}

    # 5. Mid Centaur Torso (z between upper_z and armpit_cut_z, inside core)
    if z >= meta["upper_z"] and y < meta["abd_start_y"] + 0.06 * H and abs_x <= meta["torso_half_x"] * 1.1:
        return "torso", {"Pelvis", "Spine"}

    # 6. 4 Spider Legs (strictly inside lower_body_verts, gated into FL, FR, BL, BR quadrants)
    if abs_x > 0.11 * H or z < 0.28 * H:
        is_front = y < meta["y_leg_split"]
        is_left = dx >= 0.0
        if is_front and is_left:
            return "sleg_fl", {"Pelvis", "SpiderFL_Upper", "SpiderFL_Lower"}
        if is_front and not is_left:
            return "sleg_fr", {"Pelvis", "SpiderFR_Upper", "SpiderFR_Lower"}
        if not is_front and is_left:
            return "sleg_bl", {"Pelvis", "SpiderBL_Upper", "SpiderBL_Lower"}
        return "sleg_br", {"Pelvis", "SpiderBR_Upper", "SpiderBR_Lower"}

    return "torso", {"Pelvis", "Spine", "Abdomen1"}


def _classify_vertex_diorama(co: Vector, meta: dict[str, Any]) -> tuple[str, set[str]]:
    H = meta["H"]
    cx = meta["head_cx"]
    dx = co.x - cx
    z = co.z

    # 1. Right-side hanging spiked flail + chain (cleanly separated at x < cx - 0.19*H, z >= 0.14*H)
    if dx < -0.19 * H and 0.14 * H <= z <= 0.56 * H:
        return "flail", {"Flail", "UpperArm_R"}

    # 2. Rock & Skull Plinth + Slayer's grounded boots & lower legs (100% locked!)
    if z <= meta["plinth_top_z"]:
        return "plinth", {"Plinth"}

    # 3. Sculpted Fur Cape draped down the Slayer's back (strictly behind helmet/torso)
    if co.y >= meta["cape_y_min"] and z >= 0.22 * H:
        if z >= 0.78 * H:
            return "cape", {"Chest", "CapeUpper"}
        return "cape", {"Chest", "CapeUpper", "CapeLower"}

    # 4. Helmet & Neck (strictly in front of fur cape collar!)
    if z >= meta["neck_z"] - 0.015 * H and co.y <= meta["head_y_max"] and abs(dx) <= 0.135 * H:
        if z >= meta["neck_z"] + 0.035 * H:
            return "head", {"Head", "Neck"}
        return "neck", {"Head", "Neck", "Chest"}

    # 5. Right Arm (flail arm) & Left Arm (Shield Saw)
    if z >= 0.45 * H:
        if dx < -0.14 * H:
            return "arm_r", {"Chest", "UpperArm_R", "Flail"}
        if dx > 0.14 * H:
            return "arm_l", {"Chest", "UpperArm_L"}

    # 6. Core Armored Torso / Waist
    if z < 0.54 * H:
        return "lower_body", {"Plinth", "Pelvis", "Spine"}
    return "torso", {"Pelvis", "Spine", "Chest"}


def _assign_skin_weights(
    mesh_obj: Any,
    bones: list[BoneSpec],
    archetype: str,
    meta: dict[str, Any],
) -> None:
    """Deterministic region-gated inverse-distance capsule weights + region-safe Laplacian smoothing."""
    mesh = mesh_obj.data
    n_verts = len(mesh.vertices)
    if n_verts == 0:
        return

    H = meta["H"]
    bone_segments = {name: (head, tail) for name, _, head, tail, _ in bones}
    eps = max(0.015 * H, 0.01)
    power = 3.2

    regions: list[str] = []
    allowed_sets: list[set[str]] = []
    weights: list[dict[str, float]] = []

    for v_idx, v in enumerate(mesh.vertices):
        co = v.co
        if archetype == "humanoid":
            region, allowed = _classify_vertex_humanoid(v_idx, co, meta)
        elif archetype == "arachnid":
            region, allowed = _classify_vertex_arachnid(v_idx, co, meta)
        else:
            region, allowed = _classify_vertex_diorama(co, meta)

        regions.append(region)
        allowed_sets.append(allowed)

        # Hard-lock Plinth vertices on diorama so the skull crag NEVER budges a millimeter
        if archetype == "diorama" and region == "plinth":
            weights.append({"Plinth": 1.0})
            continue

        # Smoothly emphasize distal limb bones so feet/hands/weapons follow their limb rigidly
        deep_limb = (
            (archetype == "humanoid" and region.startswith("leg_") and co.z <= meta["crotch_z"] - 0.02 * H)
            or (archetype == "humanoid" and region.startswith("arm_") and abs(co.x - meta["mid_x"]) > meta["torso_half_x"] * 1.25)
            or (archetype == "arachnid" and region.startswith("sleg_") and co.z < 0.34 * H)
            or (archetype == "diorama" and region in ("head", "flail"))
        )

        raw: dict[str, float] = {}
        total = 0.0
        for bname in allowed:
            a, b = bone_segments[bname]
            d = _point_to_segment_dist(co, a, b)
            is_core = bname in ("Plinth", "Pelvis", "Spine", "Chest")
            bonus = 0.25 if (deep_limb and is_core) else 1.0
            # On diorama, keep Helmet head strongly weighted to Head above neck
            if archetype == "diorama" and region == "head" and bname == "Head":
                bonus = 2.4
            w = bonus / ((d + eps) ** power)
            raw[bname] = w
            total += w

        if total > 1e-12:
            inv = 1.0 / total
            weights.append({k: val * inv for k, val in raw.items()})
        else:
            fallback = "Plinth" if archetype == "diorama" else "Pelvis"
            weights.append({fallback: 1.0})

    # Edge adjacency for Laplacian smoothing
    adj: list[list[int]] = [[] for _ in range(n_verts)]
    for edge in mesh.edges:
        v0, v1 = edge.vertices[0], edge.vertices[1]
        adj[v0].append(v1)
        adj[v1].append(v0)

    def _regions_compatible(r_a: str, r_b: str) -> bool:
        if r_a == r_b:
            return True
        # Never bleed between left/right legs, left/right arms, spider legs, or head <-> cape!
        for prefix in ("leg_", "arm_", "sleg_"):
            if r_a.startswith(prefix) and r_b.startswith(prefix):
                return False
        if (r_a.startswith("leg_") and r_b.startswith("arm_")) or (
            r_b.startswith("leg_") and r_a.startswith("arm_")
        ):
            return False
        if (r_a in ("head", "neck") and r_b == "cape") or (
            r_b in ("head", "neck") and r_a == "cape"
        ):
            return False
        if (r_a == "flail" and r_b in ("plinth", "lower_body")) or (
            r_b == "flail" and r_a in ("plinth", "lower_body")
        ):
            return False
        if (r_a.startswith("sleg_") and r_b == "abdomen") or (
            r_b.startswith("sleg_") and r_a == "abdomen"
        ):
            return False
        return True

    smooth_alpha = 0.36
    for _ in range(5):
        next_weights: list[dict[str, float]] = []
        for idx in range(n_verts):
            r_self = regions[idx]
            if archetype == "diorama" and r_self == "plinth":
                next_weights.append(weights[idx])
                continue
            nbrs = adj[idx]
            if not nbrs:
                next_weights.append(weights[idx])
                continue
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

    # Write top-4 normalized vertex groups
    mesh_obj.vertex_groups.clear()
    vgroups = {name: mesh_obj.vertex_groups.new(name=name) for name, *_ in bones}
    fallback_bone = "Plinth" if archetype == "diorama" else "Pelvis"

    for idx, wmap in enumerate(weights):
        top4 = sorted(wmap.items(), key=lambda kv: kv[1], reverse=True)[:4]
        total = sum(val for _, val in top4)
        if total <= 1e-12:
            vgroups[fallback_bone].add([idx], 1.0, "REPLACE")
            continue
        inv_t = 1.0 / total
        for bname, val in top4:
            norm_w = val * inv_t
            if norm_w > 1e-5:
                vgroups[bname].add([idx], norm_w, "REPLACE")


# ---------------------------------------------------------------------------
# Armature Construction & Keyframe Baking
# ---------------------------------------------------------------------------


def _create_armature(bpy: Any, mesh_obj: Any, bones: list[BoneSpec], arm_name: str) -> Any:
    arm_data = bpy.data.armatures.new(arm_name)
    arm_obj = bpy.data.objects.new(arm_name, arm_data)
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

    # Push to muted NLA track so glTF exports named clip while REST pose stays clean for contact sheets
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


def _smooth_plateau(t: float, t0: float, t1: float, t2: float, t3: float) -> float:
    """Smooth 0 -> 1 -> 1 -> 0 envelope for natural look-around holds."""
    if t <= t0 or t >= t3:
        return 0.0
    if t < t1:
        return _smoothstep(t0, t1, t)
    if t <= t2:
        return 1.0
    return 1.0 - _smoothstep(t2, t3, t)


# ---------------------------------------------------------------------------
# Procedural Animation Bakers
# ---------------------------------------------------------------------------


def _bake_humanoid_animations(
    bpy: Any,
    arm_obj: Any,
    character: str,
    meta: dict[str, Any],
) -> None:
    bpy.context.scene.render.fps = 24
    H = meta["H"]

    is_imp = character == "imp-stalker"
    is_soldier = character == "shield-soldier"
    is_knight = character == "hell-knight"
    is_mancubus = character == "mancubus"
    is_titan = character == "atlan-titan"

    # -----------------------------------------------------------------------
    # 1. IDLE (48 frames / 2.0s menacing combat breathing)
    # -----------------------------------------------------------------------
    def pose_idle(arm: Any, f: int, t: float) -> None:
        p = math.tau * t
        s1 = math.sin(p)
        c1 = math.cos(p)

        # Keep feet grounded; Pelvis has tiny breathing settle (along bone +Y = world +Z!)
        _keyframe_pose_bone(
            arm,
            "Pelvis",
            f,
            rot=(0.02 * s1, 0.025 * s1, 0.012 * c1),
            loc=(0.0, 0.008 * H * s1, 0.0),
        )
        _keyframe_pose_bone(arm, "Spine", f, rot=(0.035 * s1, -0.02 * s1, 0.0))
        _keyframe_pose_bone(arm, "Chest", f, rot=(0.04 * s1, 0.03 * s1, 0.0))
        _keyframe_pose_bone(arm, "Neck", f, rot=(-0.03 * s1, 0.06 * s1, 0.0))
        _keyframe_pose_bone(arm, "Head", f, rot=(-0.02 * c1, 0.09 * math.sin(p - 0.35), 0.025 * s1))

        # Keep thighs counter-rotated slightly so boots stay planted during tiny pelvis dip
        _keyframe_pose_bone(arm, "Thigh_L", f, rot=(-0.02 * s1, 0.0, 0.0))
        _keyframe_pose_bone(arm, "Thigh_R", f, rot=(-0.02 * s1, 0.0, 0.0))

        # Battle-ready arm sway
        if is_soldier:
            # Left shield arm braced, right shotgun arm ready
            _keyframe_pose_bone(arm, "UpperArm_L", f, rot=(0.14 + 0.04 * s1, 0.0, -0.06))
            _keyframe_pose_bone(arm, "Forearm_L", f, rot=(0.18 + 0.03 * s1, 0.0, 0.0))
            _keyframe_pose_bone(arm, "UpperArm_R", f, rot=(0.18 + 0.05 * c1, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Forearm_R", f, rot=(0.14 + 0.04 * c1, 0.0, 0.0))
        elif is_mancubus:
            _keyframe_pose_bone(arm, "UpperArm_L", f, rot=(0.12 + 0.05 * s1, 0.0, 0.04 * s1))
            _keyframe_pose_bone(arm, "Forearm_L", f, rot=(0.16 + 0.04 * c1, 0.0, 0.0))
            _keyframe_pose_bone(arm, "UpperArm_R", f, rot=(0.12 + 0.05 * c1, 0.0, -0.04 * c1))
            _keyframe_pose_bone(arm, "Forearm_R", f, rot=(0.16 + 0.04 * s1, 0.0, 0.0))
        elif is_titan:
            _keyframe_pose_bone(arm, "UpperArm_L", f, rot=(0.08 + 0.04 * s1, 0.0, 0.03 * s1))
            _keyframe_pose_bone(arm, "Forearm_L", f, rot=(0.12 + 0.04 * s1, 0.0, 0.0))
            _keyframe_pose_bone(arm, "UpperArm_R", f, rot=(0.10 + 0.05 * c1, 0.0, -0.03 * s1))
            _keyframe_pose_bone(arm, "Forearm_R", f, rot=(0.10 + 0.04 * c1, 0.0, 0.0))
        else:
            # Imp Stalker & Hell Knight menacing clawed stance
            _keyframe_pose_bone(arm, "UpperArm_L", f, rot=(0.14 + 0.06 * s1, 0.0, 0.05 * s1))
            _keyframe_pose_bone(arm, "Forearm_L", f, rot=(0.24 + 0.06 * s1, 0.0, 0.0))
            _keyframe_pose_bone(arm, "UpperArm_R", f, rot=(0.18 + 0.06 * c1, 0.0, -0.05 * c1))
            _keyframe_pose_bone(arm, "Forearm_R", f, rot=(0.26 + 0.06 * c1, 0.0, 0.0))

    # -----------------------------------------------------------------------
    # 2. WALK (24 frames / 1.0s TRUE bipedal stride loop)
    # -----------------------------------------------------------------------
    def pose_walk(arm: Any, f: int, t: float) -> None:
        p = math.tau * t

        # Per-demon gait weight & cadence feel
        if is_imp:
            amp_thigh = 0.56
            amp_shin = 0.68
            lean_fwd = 0.14
            arm_swing = 0.48
            twist = 0.14
            dip_frac = 0.022
        elif is_soldier:
            amp_thigh = 0.44
            amp_shin = 0.54
            lean_fwd = 0.07
            arm_swing = 0.24
            twist = 0.09
            dip_frac = 0.015
        elif is_knight:
            amp_thigh = 0.50
            amp_shin = 0.60
            lean_fwd = 0.11
            arm_swing = 0.44
            twist = 0.13
            dip_frac = 0.019
        elif is_mancubus:
            amp_thigh = 0.36
            amp_shin = 0.44
            lean_fwd = 0.06
            arm_swing = 0.22
            twist = 0.10
            dip_frac = 0.014
        else:  # atlan-titan
            amp_thigh = 0.42
            amp_shin = 0.50
            lean_fwd = 0.08
            arm_swing = 0.34
            twist = 0.12
            dip_frac = 0.018

        # Thighs swing forward (+rx) and backward (-rx) 180° out of phase
        th_l = amp_thigh * math.sin(p) + 0.06
        th_r = amp_thigh * math.sin(p + math.pi) + 0.06

        # Knees flex backward (-rx) cleanly during each leg's forward swing to lift foot off ground
        sh_l = -amp_shin * max(0.0, math.cos(p - 0.35))
        sh_r = -amp_shin * max(0.0, math.cos(p + math.pi - 0.35))

        # Foot counter-pitch keeps soles flat at contact and lifts toes through swing
        ft_l = -0.52 * (th_l + sh_l)
        ft_r = -0.52 * (th_r + sh_r)

        # Pelvis vertical bounce (2x cadence, drops slightly at double-support, rises at passing)
        # Note: Pelvis local +Y points world +Z (up), so vertical dip is on local Y!
        pelvis_drop = -dip_frac * H * (1.0 - math.cos(2.0 * p)) * 0.5
        hip_sway_roll = 0.055 * math.sin(p)
        hip_yaw = -twist * 0.65 * math.sin(p)

        _keyframe_pose_bone(
            arm,
            "Pelvis",
            f,
            rot=(lean_fwd * 0.35 + 0.025 * math.cos(2.0 * p), hip_yaw, hip_sway_roll),
            loc=(0.0, pelvis_drop, 0.0),
        )
        _keyframe_pose_bone(
            arm,
            "Spine",
            f,
            rot=(lean_fwd * 0.45, twist * 0.75 * math.sin(p), -hip_sway_roll * 0.55),
        )
        _keyframe_pose_bone(
            arm,
            "Chest",
            f,
            rot=(lean_fwd * 0.30, twist * 0.85 * math.sin(p), -hip_sway_roll * 0.45),
        )
        # Counter-stabilize Neck & Head so the demon's glare stays locked on the Slayer
        _keyframe_pose_bone(arm, "Neck", f, rot=(-lean_fwd * 0.45, -twist * 0.55 * math.sin(p), 0.0))
        _keyframe_pose_bone(arm, "Head", f, rot=(-lean_fwd * 0.35, -twist * 0.45 * math.sin(p), 0.0))

        # Legs
        _keyframe_pose_bone(arm, "Thigh_L", f, rot=(th_l, 0.0, 0.0))
        _keyframe_pose_bone(arm, "Shin_L", f, rot=(sh_l, 0.0, 0.0))
        _keyframe_pose_bone(arm, "Foot_L", f, rot=(ft_l, 0.0, 0.0))
        _keyframe_pose_bone(arm, "Thigh_R", f, rot=(th_r, 0.0, 0.0))
        _keyframe_pose_bone(arm, "Shin_R", f, rot=(sh_r, 0.0, 0.0))
        _keyframe_pose_bone(arm, "Foot_R", f, rot=(ft_r, 0.0, 0.0))

        # Opposite arm swing (when Left leg swings forward +sin(p), Right arm swings forward +sin(p))
        if is_soldier:
            # Keep Left tower shield braced forward while Right shotgun arm pumps subtly
            _keyframe_pose_bone(
                arm, "UpperArm_L", f, rot=(0.24 - 0.10 * math.sin(p), 0.0, -0.06)
            )
            _keyframe_pose_bone(arm, "Forearm_L", f, rot=(0.24, 0.0, 0.0))
            _keyframe_pose_bone(
                arm, "UpperArm_R", f, rot=(0.18 + arm_swing * math.sin(p), 0.0, 0.0)
            )
            _keyframe_pose_bone(
                arm, "Forearm_R", f, rot=(0.22 + 0.14 * max(0.0, math.sin(p)), 0.0, 0.0)
            )
        elif is_mancubus:
            # Heavy stomping cannon sway
            _keyframe_pose_bone(
                arm, "UpperArm_L", f, rot=(0.18 - arm_swing * math.sin(p), 0.0, 0.06)
            )
            _keyframe_pose_bone(arm, "Forearm_L", f, rot=(0.22, 0.0, 0.0))
            _keyframe_pose_bone(
                arm, "UpperArm_R", f, rot=(0.18 + arm_swing * math.sin(p), 0.0, -0.06)
            )
            _keyframe_pose_bone(arm, "Forearm_R", f, rot=(0.22, 0.0, 0.0))
        elif is_titan:
            # Heavy marching stride; right arm carries colossal obsidian war-club
            _keyframe_pose_bone(
                arm, "UpperArm_L", f, rot=(0.12 - arm_swing * math.sin(p), 0.0, 0.05)
            )
            _keyframe_pose_bone(
                arm, "Forearm_L", f, rot=(0.20 + 0.18 * max(0.0, -math.sin(p)), 0.0, 0.0)
            )
            _keyframe_pose_bone(
                arm, "UpperArm_R", f, rot=(0.14 + arm_swing * 0.78 * math.sin(p), 0.0, -0.04)
            )
            _keyframe_pose_bone(
                arm, "Forearm_R", f, rot=(0.16 + 0.12 * max(0.0, math.sin(p)), 0.0, 0.0)
            )
        else:
            # Imp Stalker & Hell Knight aggressive predator run/march
            _keyframe_pose_bone(
                arm, "UpperArm_L", f, rot=(0.14 - arm_swing * math.sin(p), 0.0, 0.05)
            )
            _keyframe_pose_bone(
                arm, "Forearm_L", f, rot=(0.30 + 0.24 * max(0.0, -math.sin(p)), 0.0, 0.0)
            )
            _keyframe_pose_bone(
                arm, "UpperArm_R", f, rot=(0.14 + arm_swing * math.sin(p), 0.0, -0.05)
            )
            _keyframe_pose_bone(
                arm, "Forearm_R", f, rot=(0.30 + 0.24 * max(0.0, math.sin(p)), 0.0, 0.0)
            )

    # -----------------------------------------------------------------------
    # 3. ATTACK (24 frames / 1.0s strike returning cleanly to rest at frame 24)
    # -----------------------------------------------------------------------
    def pose_attack(arm: Any, f: int, t: float) -> None:
        wind = _smooth_bell(t, 0.0, 0.42)
        strike = _smooth_bell(t, 0.32, 0.78)
        recoil = _smooth_bell(t, 0.68, 1.0)

        if is_soldier:
            # Brace shield forward, raise scattergun to chest/shoulder level, crisp firing recoil!
            _keyframe_pose_bone(
                arm,
                "Pelvis",
                f,
                rot=(0.05 * wind - 0.06 * strike, 0.14 * wind - 0.16 * strike, 0.0),
                loc=(0.0, -0.012 * H * wind, 0.0),
            )
            _keyframe_pose_bone(arm, "Spine", f, rot=(0.06 * wind - 0.10 * strike, 0.12 * wind, 0.0))
            _keyframe_pose_bone(arm, "Chest", f, rot=(0.05 * wind - 0.12 * strike, 0.14 * wind - 0.14 * strike, 0.0))
            _keyframe_pose_bone(arm, "Head", f, rot=(-0.05 * wind + 0.08 * strike, -0.14 * wind, 0.0))
            # Left shield arm hunkers forward across chest
            _keyframe_pose_bone(arm, "UpperArm_L", f, rot=(0.50 * wind + 0.36 * strike, 0.0, -0.18 * wind))
            _keyframe_pose_bone(arm, "Forearm_L", f, rot=(0.35 * wind + 0.25 * strike, 0.0, 0.0))
            # Right shotgun arm aims cleanly forward then kicks slightly up on blast!
            _keyframe_pose_bone(
                arm,
                "UpperArm_R",
                f,
                rot=(0.68 * wind + 0.88 * strike + 0.16 * recoil, 0.0, 0.10 * wind),
            )
            _keyframe_pose_bone(arm, "Forearm_R", f, rot=(0.18 * wind + 0.24 * strike, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Thigh_L", f, rot=(0.24 * wind + 0.16 * strike, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Shin_L", f, rot=(-0.28 * wind - 0.18 * strike, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Thigh_R", f, rot=(-0.20 * wind - 0.14 * strike, 0.0, 0.0))

        elif is_mancubus:
            # Plant wide stance, heave twin arm cannons up & blast forward with heavy kickback
            _keyframe_pose_bone(
                arm,
                "Pelvis",
                f,
                rot=(-0.08 * wind + 0.10 * strike, 0.0, 0.0),
                loc=(0.0, -0.016 * H * wind - 0.010 * H * strike, 0.0),
            )
            _keyframe_pose_bone(arm, "Spine", f, rot=(-0.12 * wind + 0.15 * strike - 0.05 * recoil, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Chest", f, rot=(-0.14 * wind + 0.18 * strike - 0.06 * recoil, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Head", f, rot=(0.10 * wind - 0.12 * strike, 0.0, 0.0))
            _keyframe_pose_bone(
                arm, "UpperArm_L", f, rot=(0.68 * wind + 1.05 * strike + 0.18 * recoil, 0.0, 0.16 * wind - 0.06 * strike)
            )
            _keyframe_pose_bone(arm, "Forearm_L", f, rot=(0.26 * wind + 0.34 * strike, 0.0, 0.0))
            _keyframe_pose_bone(
                arm, "UpperArm_R", f, rot=(0.68 * wind + 1.05 * strike + 0.18 * recoil, 0.0, -0.16 * wind + 0.06 * strike)
            )
            _keyframe_pose_bone(arm, "Forearm_R", f, rot=(0.26 * wind + 0.34 * strike, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Thigh_L", f, rot=(0.18 * wind + 0.12 * strike, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Shin_L", f, rot=(-0.22 * wind - 0.14 * strike, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Thigh_R", f, rot=(-0.14 * wind - 0.10 * strike, 0.0, 0.0))

        elif is_titan:
            # Colossal war-club windup high overhead-right -> crushing downward & across cleave!
            _keyframe_pose_bone(
                arm,
                "Pelvis",
                f,
                rot=(-0.08 * wind + 0.12 * strike, -0.22 * wind + 0.28 * strike, 0.0),
                loc=(0.0, -0.020 * H * strike, 0.0),
            )
            _keyframe_pose_bone(arm, "Spine", f, rot=(-0.12 * wind + 0.14 * strike, -0.20 * wind + 0.26 * strike, 0.0))
            _keyframe_pose_bone(arm, "Chest", f, rot=(-0.14 * wind + 0.14 * strike, -0.24 * wind + 0.30 * strike, 0.0))
            _keyframe_pose_bone(arm, "Head", f, rot=(-0.10 * wind - 0.12 * strike, 0.18 * wind - 0.16 * strike, 0.0))
            _keyframe_pose_bone(
                arm,
                "UpperArm_R",
                f,
                rot=(1.42 * wind + 0.28 * strike - 0.10 * recoil, 0.0, -0.30 * wind + 0.24 * strike),
            )
            _keyframe_pose_bone(arm, "Forearm_R", f, rot=(0.38 * wind + 0.16 * strike, 0.0, 0.0))
            _keyframe_pose_bone(arm, "UpperArm_L", f, rot=(0.50 * wind - 0.22 * strike, 0.0, 0.22 * wind))
            _keyframe_pose_bone(arm, "Forearm_L", f, rot=(0.38 * wind, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Thigh_L", f, rot=(0.24 * strike, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Shin_L", f, rot=(-0.28 * strike, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Thigh_R", f, rot=(-0.22 * strike, 0.0, 0.0))

        elif is_knight:
            # Hell Knight brutal double-fist / overhead leaping smash (keeping gaze fierce & forward!)
            _keyframe_pose_bone(
                arm,
                "Pelvis",
                f,
                rot=(-0.10 * wind + 0.14 * strike, -0.14 * wind + 0.18 * strike, 0.0),
                loc=(0.0, -0.022 * H * strike, 0.0),
            )
            _keyframe_pose_bone(arm, "Spine", f, rot=(-0.14 * wind + 0.16 * strike, -0.14 * wind + 0.20 * strike, 0.0))
            _keyframe_pose_bone(arm, "Chest", f, rot=(-0.16 * wind + 0.16 * strike, -0.18 * wind + 0.24 * strike, 0.0))
            _keyframe_pose_bone(arm, "Head", f, rot=(-0.12 * wind - 0.16 * strike, 0.10 * wind, 0.0))
            _keyframe_pose_bone(
                arm, "UpperArm_R", f, rot=(1.55 * wind + 0.36 * strike, 0.0, -0.24 * wind + 0.18 * strike)
            )
            _keyframe_pose_bone(arm, "Forearm_R", f, rot=(0.45 * wind + 0.22 * strike, 0.0, 0.0))
            _keyframe_pose_bone(
                arm, "UpperArm_L", f, rot=(1.28 * wind + 0.28 * strike, 0.0, 0.22 * wind - 0.14 * strike)
            )
            _keyframe_pose_bone(arm, "Forearm_L", f, rot=(0.42 * wind + 0.20 * strike, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Thigh_L", f, rot=(0.30 * strike, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Shin_L", f, rot=(-0.38 * strike, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Thigh_R", f, rot=(-0.24 * strike, 0.0, 0.0))

        else:  # imp-stalker: feral coil back -> dual-claw slash / fireball hurl lunge!
            _keyframe_pose_bone(
                arm,
                "Pelvis",
                f,
                rot=(-0.10 * wind + 0.14 * strike, -0.22 * wind + 0.28 * strike, 0.0),
                loc=(0.0, -0.022 * H * strike, 0.0),
            )
            _keyframe_pose_bone(arm, "Spine", f, rot=(-0.14 * wind + 0.18 * strike, -0.18 * wind + 0.26 * strike, 0.0))
            _keyframe_pose_bone(arm, "Chest", f, rot=(-0.16 * wind + 0.16 * strike, -0.22 * wind + 0.30 * strike, 0.0))
            _keyframe_pose_bone(arm, "Head", f, rot=(-0.12 * wind - 0.18 * strike, 0.18 * wind - 0.14 * strike, 0.0))
            _keyframe_pose_bone(
                arm, "UpperArm_R", f, rot=(1.35 * wind + 0.88 * strike, 0.0, -0.32 * wind + 0.26 * strike)
            )
            _keyframe_pose_bone(arm, "Forearm_R", f, rot=(0.52 * wind + 0.28 * strike, 0.0, 0.0))
            _keyframe_pose_bone(
                arm, "UpperArm_L", f, rot=(1.02 * wind + 0.68 * strike, 0.0, 0.28 * wind - 0.20 * strike)
            )
            _keyframe_pose_bone(arm, "Forearm_L", f, rot=(0.45 * wind + 0.24 * strike, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Thigh_L", f, rot=(0.28 * strike, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Shin_L", f, rot=(-0.36 * strike, 0.0, 0.0))
            _keyframe_pose_bone(arm, "Thigh_R", f, rot=(-0.22 * strike, 0.0, 0.0))

    _bake_clip(bpy, arm_obj, "Idle", 48, 3, pose_idle)
    _bake_clip(bpy, arm_obj, "Walk", 24, 2, pose_walk)
    _bake_clip(bpy, arm_obj, "Attack", 24, 2, pose_attack)


def _bake_arachnid_animations(
    bpy: Any,
    arm_obj: Any,
    meta: dict[str, Any],
) -> None:
    """Idle, 4-leg alternating spider-scuttle Walk, and bile-mortar + claw Attack for Vagary Boss."""
    bpy.context.scene.render.fps = 24
    H = meta["H"]

    # 1. IDLE (48 frames / 2.0s)
    def pose_idle(arm: Any, f: int, t: float) -> None:
        p = math.tau * t
        s1 = math.sin(p)
        c1 = math.cos(p)
        _keyframe_pose_bone(
            arm,
            "Pelvis",
            f,
            rot=(0.025 * s1, 0.02 * s1, 0.015 * c1),
            loc=(0.0, 0.012 * H * s1, 0.0),
        )
        _keyframe_pose_bone(arm, "Spine", f, rot=(0.04 * s1, 0.04 * c1, 0.0))
        _keyframe_pose_bone(arm, "Head", f, rot=(-0.03 * s1, 0.11 * math.sin(p - 0.4), 0.02 * s1))
        # Pulsing acid abdomen heave
        _keyframe_pose_bone(arm, "Abdomen1", f, rot=(0.06 * s1, 0.0, 0.04 * c1))
        _keyframe_pose_bone(arm, "Abdomen2", f, rot=(0.08 * math.sin(p - 0.6), 0.0, 0.06 * math.cos(p - 0.6)))
        # Subtle bile cannon & claw readiness
        _keyframe_pose_bone(arm, "UpperArm_R", f, rot=(0.12 + 0.05 * s1, 0.0, -0.04))
        _keyframe_pose_bone(arm, "Forearm_R", f, rot=(0.10 + 0.04 * c1, 0.0, 0.0))
        _keyframe_pose_bone(arm, "UpperArm_L", f, rot=(0.14 + 0.06 * c1, 0.0, 0.06 * s1))
        _keyframe_pose_bone(arm, "Forearm_L", f, rot=(0.18 + 0.05 * s1, 0.0, 0.0))

    # 2. WALK (24 frames / 1.0s alternating diagonal tetrapod spider scuttle)
    def pose_walk(arm: Any, f: int, t: float) -> None:
        p = math.tau * t
        # Diagonal pairs: (FL + BR) in phase p, (FR + BL) 180 deg out of phase
        p_a = p
        p_b = p + math.pi

        def leg_pose(phase: float, is_left: bool) -> tuple[tuple[float, float, float], tuple[float, float, float]]:
            # Swing forward/back around Z (remember: for LEFT legs rz < 0 swings forward; for RIGHT legs rz > 0 swings forward!)
            swing = 0.34 * math.sin(phase)
            rz = -swing if is_left else swing
            # Lift leg cleanly up (+rx) during forward swing phase
            lift = 0.38 * max(0.0, math.cos(phase - 0.25))
            # Lower segment kicks slightly outward on lift, plants straight on stance
            lower_rx = -0.26 * lift + 0.14 * math.sin(phase)
            return (lift, 0.0, rz), (lower_rx, 0.0, 0.0)

        fl_u, fl_l = leg_pose(p_a, True)
        br_u, br_l = leg_pose(p_a - 0.25, False)
        fr_u, fr_l = leg_pose(p_b, False)
        bl_u, bl_l = leg_pose(p_b - 0.25, True)

        heave = 0.018 * H * math.sin(2.0 * p)
        _keyframe_pose_bone(
            arm,
            "Pelvis",
            f,
            rot=(0.05 + 0.03 * math.cos(2.0 * p), 0.06 * math.sin(p), 0.04 * math.sin(p)),
            loc=(0.0, heave, 0.0),
        )
        _keyframe_pose_bone(arm, "Spine", f, rot=(0.06, -0.08 * math.sin(p), -0.03 * math.sin(p)))
        _keyframe_pose_bone(arm, "Head", f, rot=(-0.05, -0.05 * math.sin(p), 0.0))
        _keyframe_pose_bone(arm, "Abdomen1", f, rot=(0.07 * math.cos(2.0 * p), 0.0, 0.08 * math.sin(p + math.pi)))
        _keyframe_pose_bone(arm, "Abdomen2", f, rot=(0.09 * math.cos(2.0 * p - 0.5), 0.0, 0.11 * math.sin(p + math.pi - 0.5)))

        _keyframe_pose_bone(arm, "UpperArm_R", f, rot=(0.18 + 0.12 * math.sin(p), 0.0, -0.05))
        _keyframe_pose_bone(arm, "Forearm_R", f, rot=(0.14 + 0.08 * math.sin(p), 0.0, 0.0))
        _keyframe_pose_bone(arm, "UpperArm_L", f, rot=(0.20 - 0.16 * math.sin(p), 0.0, 0.08))
        _keyframe_pose_bone(arm, "Forearm_L", f, rot=(0.24 - 0.10 * math.sin(p), 0.0, 0.0))

        _keyframe_pose_bone(arm, "SpiderFL_Upper", f, rot=fl_u)
        _keyframe_pose_bone(arm, "SpiderFL_Lower", f, rot=fl_l)
        _keyframe_pose_bone(arm, "SpiderFR_Upper", f, rot=fr_u)
        _keyframe_pose_bone(arm, "SpiderFR_Lower", f, rot=fr_l)
        _keyframe_pose_bone(arm, "SpiderBL_Upper", f, rot=bl_u)
        _keyframe_pose_bone(arm, "SpiderBL_Lower", f, rot=bl_l)
        _keyframe_pose_bone(arm, "SpiderBR_Upper", f, rot=br_u)
        _keyframe_pose_bone(arm, "SpiderBR_Lower", f, rot=br_l)

    # 3. ATTACK (24 frames / 1.0s rear-up on front spider legs -> bile mortar cannon blast + claw cleave)
    def pose_attack(arm: Any, f: int, t: float) -> None:
        wind = _smooth_bell(t, 0.0, 0.42)
        strike = _smooth_bell(t, 0.30, 0.78)
        recoil = _smooth_bell(t, 0.68, 1.0)

        _keyframe_pose_bone(
            arm,
            "Pelvis",
            f,
            rot=(-0.18 * wind + 0.14 * strike, -0.14 * wind + 0.18 * strike, 0.0),
            loc=(0.0, 0.03 * H * wind - 0.02 * H * strike, 0.0),
        )
        _keyframe_pose_bone(arm, "Spine", f, rot=(-0.22 * wind + 0.28 * strike, -0.16 * wind + 0.22 * strike, 0.0))
        _keyframe_pose_bone(arm, "Head", f, rot=(-0.18 * wind + 0.14 * strike, 0.12 * wind, 0.0))
        _keyframe_pose_bone(arm, "Abdomen1", f, rot=(0.18 * wind - 0.14 * strike, 0.0, 0.08 * strike))
        _keyframe_pose_bone(arm, "Abdomen2", f, rot=(0.24 * wind - 0.18 * strike, 0.0, 0.12 * strike))

        # Bile mortar cannon aims high & blasts with recoil; left claw slashes forward
        _keyframe_pose_bone(
            arm, "UpperArm_R", f, rot=(0.82 * wind + 0.95 * strike + 0.22 * recoil, 0.0, -0.16 * wind)
        )
        _keyframe_pose_bone(arm, "Forearm_R", f, rot=(0.28 * wind + 0.36 * strike, 0.0, 0.0))
        _keyframe_pose_bone(
            arm, "UpperArm_L", f, rot=(1.25 * wind + 0.40 * strike, 0.0, 0.30 * wind - 0.24 * strike)
        )
        _keyframe_pose_bone(arm, "Forearm_L", f, rot=(0.50 * wind + 0.22 * strike, 0.0, 0.0))

        # Front spider legs rear up menacingly on windup, then slam back down on strike!
        _keyframe_pose_bone(arm, "SpiderFL_Upper", f, rot=(0.55 * wind - 0.06 * strike, 0.0, -0.22 * wind))
        _keyframe_pose_bone(arm, "SpiderFL_Lower", f, rot=(-0.38 * wind, 0.0, 0.0))
        _keyframe_pose_bone(arm, "SpiderFR_Upper", f, rot=(0.48 * wind - 0.06 * strike, 0.0, 0.20 * wind))
        _keyframe_pose_bone(arm, "SpiderFR_Lower", f, rot=(-0.34 * wind, 0.0, 0.0))
        _keyframe_pose_bone(arm, "SpiderBL_Upper", f, rot=(-0.08 * wind, 0.0, 0.10 * wind))
        _keyframe_pose_bone(arm, "SpiderBR_Upper", f, rot=(-0.08 * wind, 0.0, -0.10 * wind))

    _bake_clip(bpy, arm_obj, "Idle", 48, 3, pose_idle)
    _bake_clip(bpy, arm_obj, "Walk", 24, 2, pose_walk)
    _bake_clip(bpy, arm_obj, "Attack", 24, 2, pose_attack)


def _bake_diorama_animations(bpy: Any, arm_obj: Any, _meta: dict[str, Any]) -> None:
    """8.0s (192-frame) seamless Title Screen Slayer look-around & brooding idle cycle.

    Plinth + boots stay 100% anchored while the Slayer breathes heavily, turns his visor
    deliberately left and right to survey the siege battlefield (with subtle upper-chest
    follow-through), shifts his Shield Saw & morningstar flail slightly, and his fur cape
    ripples gently in the storm wind.
    """
    bpy.context.scene.render.fps = 24

    def pose_idle(arm: Any, f: int, t: float) -> None:
        # 2 full deep breathing cycles per 8.0s loop (4.0s per breath)
        breath = math.sin(2.0 * math.tau * t)
        wind_a = math.sin(3.0 * math.tau * t)
        wind_b = math.sin(5.0 * math.tau * t + 0.9)

        # Deliberate DOOM: The Dark Ages look-around envelope (seamless at t=0 and t=1):
        #   0.00..0.10: steady forward stare
        #   0.10..0.44: turn head LEFT (+ry ~ +0.44 rad / ~25°), hold scanning flank, return
        #   0.48..0.86: turn head RIGHT (-ry ~ -0.48 rad / ~27°), hold scanning flank, return
        #   0.86..1.00: settle back to locked dead-ahead stare
        look_left = _smooth_plateau(t, 0.08, 0.19, 0.34, 0.45)
        look_right = _smooth_plateau(t, 0.49, 0.60, 0.76, 0.88)
        look_yaw = 0.54 * look_left - 0.58 * look_right
        # Subtle predatory chin-tilt & visor roll while scanning flanks
        look_pitch = -0.06 * look_left + 0.05 * look_right + 0.025 * breath
        look_roll = -0.07 * look_left + 0.08 * look_right

        # Plinth stays strictly zeroed!
        _keyframe_pose_bone(arm, "Plinth", f, rot=(0.0, 0.0, 0.0))

        # Subtle waist/chest breathing & slight upper-torso follow-through into the gaze
        _keyframe_pose_bone(arm, "Pelvis", f, rot=(0.008 * breath, 0.025 * look_yaw, 0.0))
        _keyframe_pose_bone(arm, "Spine", f, rot=(0.018 * breath, 0.08 * look_yaw, 0.006 * breath))
        _keyframe_pose_bone(arm, "Chest", f, rot=(0.028 * breath, 0.14 * look_yaw, -0.008 * look_yaw))

        # Split look-around naturally across Neck (35%) and Head (65%) for organic armor articulation
        _keyframe_pose_bone(
            arm,
            "Neck",
            f,
            rot=(0.35 * look_pitch - 0.015 * breath, 0.36 * look_yaw, 0.35 * look_roll),
        )
        _keyframe_pose_bone(
            arm,
            "Head",
            f,
            rot=(0.65 * look_pitch, 0.64 * look_yaw, 0.65 * look_roll),
        )

        # Left Shield Saw arm subtle heroic readiness lift with breath + slight angle when looking left
        _keyframe_pose_bone(
            arm,
            "UpperArm_L",
            f,
            rot=(0.045 * breath + 0.06 * look_left, 0.0, 0.025 * breath),
        )
        # Right Flail arm + weighted pendulum chain sway
        _keyframe_pose_bone(
            arm,
            "UpperArm_R",
            f,
            rot=(0.035 * breath + 0.05 * look_right, 0.0, -0.02 * breath),
        )
        _keyframe_pose_bone(
            arm,
            "Flail",
            f,
            rot=(0.06 * math.sin(2.0 * math.tau * t - 0.8), 0.0, 0.07 * wind_a),
        )

        # Storm-wind ripple across sculpted fur cape (roll_z = +Y back, so +rx billows outward!)
        _keyframe_pose_bone(
            arm,
            "CapeUpper",
            f,
            rot=(0.045 + 0.035 * wind_a, 0.0, 0.025 * wind_b),
        )
        _keyframe_pose_bone(
            arm,
            "CapeLower",
            f,
            rot=(0.075 + 0.065 * math.sin(3.0 * math.tau * t - 0.7) + 0.025 * wind_b, 0.0, 0.045 * wind_a),
        )

    _bake_clip(bpy, arm_obj, "Idle", 192, 4, pose_idle)


# ---------------------------------------------------------------------------
# Public Entrypoints
# ---------------------------------------------------------------------------


def rig_and_animate_hellbreaker(bpy: Any, mesh_obj: Any, params: dict[str, Any]) -> Any:
    """Rig a world-normalized Hellbreaker character mesh and bake named glTF clips."""
    archetype = str(params.get("rigArchetype", "humanoid")).strip().lower()
    character = str(params.get("character", "")).strip().lower()
    pts = [v.co.copy() for v in mesh_obj.data.vertices]
    if not pts:
        raise RuntimeError(f"Empty Hellbreaker mesh on {mesh_obj.name}")

    if archetype == "humanoid":
        bones, meta = _build_humanoid_skeleton(mesh_obj.data, pts, character)
        arm_name = f"HB_{character}_Armature"
    elif archetype == "arachnid":
        bones, meta = _build_arachnid_skeleton(mesh_obj.data, pts)
        arm_name = "HB_vagary_Armature"
    elif archetype == "diorama":
        bones, meta = _build_diorama_skeleton(pts)
        arm_name = "HB_slayer_Armature"
    else:
        raise ValueError(f"Unknown rigArchetype: {archetype!r}")

    if len(bones) > 18:
        raise RuntimeError(f"Skeleton for {character} exceeds 18-bone budget: {len(bones)}")

    _assign_skin_weights(mesh_obj, bones, archetype, meta)
    arm_obj = _create_armature(bpy, mesh_obj, bones, arm_name)

    if archetype == "humanoid":
        _bake_humanoid_animations(bpy, arm_obj, character, meta)
    elif archetype == "arachnid":
        _bake_arachnid_animations(bpy, arm_obj, meta)
    else:
        _bake_diorama_animations(bpy, arm_obj, meta)

    bpy.context.scene.frame_set(0)
    bpy.context.view_layer.update()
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
        raise RuntimeError("No primary Hellbreaker mesh found to rig")

    rig_and_animate_hellbreaker(bpy, target, params)
