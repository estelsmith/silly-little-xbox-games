"""Reusable deterministic capsule auto-rigging and NLA clip baking helpers for Blender.

Avoids `ARMATURE_AUTO` (which fails on AI-generated / non-manifold meshes) by using:
  - Topological sub-armpit BFS separation for legs vs. hanging arms/weapons.
  - Region-gated inverse-distance capsule skinning + region-safe Laplacian smoothing.
  - Top-4 glTF vertex group normalization.
  - Muted NLA track clip baking (`Idle`, `Walk`, `Attack`, or custom pose callbacks) so glTF
    exports clean named animation clips while the rest pose stays neutral for contact sheets.

Expects world-normalized character meshes (`1:1` scale, `-Y` forward, `+Z` up, `z_min = 0`).
"""

from __future__ import annotations

import math
from typing import Any, Callable

from mathutils import Vector

# BoneSpec: (bone_name, parent_name, head_pos, tail_pos, roll_z_target)
BoneSpec = tuple[str, str | None, Vector, Vector, Vector]
VertexClassifier = Callable[[int, Vector], tuple[str, set[str]]]
RegionCompatFn = Callable[[str, str], bool]
PoseCallback = Callable[[Any, int, float], None]

DEFAULT_HUMANOID_PROFILE: dict[str, float] = {
    "hip_z": 0.47,
    "crotch_z": 0.37,
    "knee_z": 0.24,
    "ankle_z": 0.06,
    "waist_z": 0.55,
    "chest_z": 0.72,
    "neck_z": 0.80,
    "head_top_z": 0.96,
    "shoulder_z": 0.73,
    "armpit_z": 0.62,
    "armpit_cut_z": 0.55,
    "torso_half_x": 0.155,
    "shoulder_x": 0.185,
    "elbow_z": 0.55,
    "hand_z": 0.40,
    "arm_min_z": 0.26,
    "arm_max_z": 0.82,
}


def clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def lerp_vec(a: Vector, b: Vector, t: float) -> Vector:
    return a + (b - a) * t


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    if abs(edge1 - edge0) < 1e-8:
        return 1.0 if x >= edge1 else 0.0
    t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def smooth_bell(t: float, t0: float, t1: float) -> float:
    """Smooth half-sine pulse in [0, 1] over `(t0, t1)`."""
    if t <= t0 or t >= t1:
        return 0.0
    u = (t - t0) / max(1e-6, t1 - t0)
    return math.sin(math.pi * u)


def smooth_plateau(t: float, t0: float, t1: float, t2: float, t3: float) -> float:
    """Smooth 0 -> 1 -> 1 -> 0 envelope for natural holds."""
    if t <= t0 or t >= t3:
        return 0.0
    if t < t1:
        return smoothstep(t0, t1, t)
    if t <= t2:
        return 1.0
    return 1.0 - smoothstep(t2, t3, t)


def kmeans_xy(pts: list[Vector], k: int, iters: int = 24) -> list[tuple[float, float]]:
    """Deterministic farthest-point k-means clustering in the XY plane (e.g. foot detection)."""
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
                updated.append((sum(p.x for p in cl) / len(cl), sum(p.y for p in cl) / len(cl)))
            else:
                updated.append(centers[i])
        centers = updated
    return centers


def column_centroid(
    pts: list[Vector],
    x_ref: float,
    y_ref: float,
    z_lo: float,
    z_hi: float,
    xy_rad: float,
) -> Vector:
    """Compute XY centroid of points inside a vertical cylindrical band `[z_lo, z_hi]`."""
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
    return Vector((sum(p.x for p in sub) / len(sub), sum(p.y for p in sub) / len(sub), z_mid))


def point_to_segment_dist(p: Vector, a: Vector, b: Vector) -> float:
    """Shortest Euclidean distance from point `p` to line segment `[a, b]`."""
    ab = b - a
    len_sq = ab.length_squared
    if len_sq < 1e-10:
        return (p - a).length
    t = clamp((p - a).dot(ab) / len_sq, 0.0, 1.0)
    return (p - (a + ab * t)).length


def ensure_min_bone_len(head: Vector, tail: Vector, fallback_dir: Vector, min_len: float) -> Vector:
    if (tail - head).length < min_len:
        return head + fallback_dir.normalized() * min_len
    return tail


def segment_sub_armpit_components(
    mesh: Any,
    z_cut: float,
    mid_x: float,
    height: float,
) -> tuple[set[int], set[int], set[int]]:
    """Topologically separate lower-body/legs from left & right hanging arms below `z_cut`.

    Returns `(lower_body_verts, arm_left_verts, arm_right_verts)` for a `-Y`-facing mesh
    (`+X` is character left, `-X` is character right).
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
        if min_z < 0.15 * height:
            lower_body_verts.update(comp)
        elif mean_x >= mid_x:
            arm_l_verts.update(comp)
        else:
            arm_r_verts.update(comp)

    return lower_body_verts, arm_l_verts, arm_r_verts


def build_humanoid_skeleton(
    mesh: Any,
    pts: list[Vector],
    *,
    profile: dict[str, float] | None = None,
) -> tuple[list[BoneSpec], dict[str, Any]]:
    """Build a 15-bone mesh-fitted humanoid skeleton (Pelvis..Head, Left/Right legs & arms)."""
    prof = {**DEFAULT_HUMANOID_PROFILE, **(profile or {})}
    xs = [p.x for p in pts]
    ys = [p.y for p in pts]
    zs = [p.z for p in pts]
    zmin, zmax = min(zs), max(zs)
    height = max(1e-3, zmax - zmin)
    width = max(1e-3, max(xs) - min(xs))
    depth = max(1e-3, max(ys) - min(ys))

    foot_pts = [p for p in pts if p.z <= zmin + 0.10 * height]
    foot_centers = sorted(kmeans_xy(foot_pts, 2), key=lambda c: c[0])
    fr_xy, fl_xy = foot_centers[0], foot_centers[1]
    mid_x = 0.5 * (fr_xy[0] + fl_xy[0])
    mid_y = 0.5 * (fr_xy[1] + fl_xy[1])

    armpit_cut_z = prof["armpit_cut_z"] * height
    lower_body_verts, arm_l_verts, arm_r_verts = segment_sub_armpit_components(
        mesh, armpit_cut_z, mid_x, height
    )

    hip_z = prof["hip_z"] * height
    crotch_z = prof["crotch_z"] * height
    knee_z = prof["knee_z"] * height
    ankle_z = prof["ankle_z"] * height
    waist_z = prof["waist_z"] * height
    chest_z = prof["chest_z"] * height
    neck_z = prof["neck_z"] * height
    head_top_z = prof["head_top_z"] * height
    shoulder_z = prof["shoulder_z"] * height
    armpit_z = prof["armpit_z"] * height
    torso_half_x = prof["torso_half_x"] * height
    shoulder_x_off = prof["shoulder_x"] * height

    def torso_center(z_target: float, band: float = 0.05 * height) -> Vector:
        sub = [
            p
            for p in pts
            if abs(p.z - z_target) <= band and abs(p.x - mid_x) <= torso_half_x * 1.15
        ]
        if len(sub) < 8:
            return Vector((mid_x, mid_y, z_target))
        mx = sum(p.x for p in sub) / len(sub)
        my = sum(p.y for p in sub) / len(sub)
        return Vector((lerp(mid_x, mx, 0.35), my, z_target))

    p_pelvis = torso_center(hip_z)
    p_waist = torso_center(waist_z)
    p_chest = torso_center(chest_z)
    p_neck = torso_center(neck_z)

    head_sub = [
        p
        for p in pts
        if p.z >= neck_z + 0.02 * height and abs(p.x - mid_x) <= torso_half_x * 0.95
    ]
    if head_sub:
        p_head = Vector(
            (
                lerp(mid_x, sum(p.x for p in head_sub) / len(head_sub), 0.4),
                sum(p.y for p in head_sub) / len(head_sub),
                head_top_z,
            )
        )
    else:
        p_head = Vector((mid_x, p_neck.y, head_top_z))

    min_bl = 0.03 * height
    p_waist = ensure_min_bone_len(p_pelvis, p_waist, Vector((0, 0, 1)), min_bl)
    p_chest = ensure_min_bone_len(p_waist, p_chest, Vector((0, 0, 1)), min_bl)
    p_neck = ensure_min_bone_len(p_chest, p_neck, Vector((0, 0, 1)), min_bl)
    p_head = ensure_min_bone_len(p_neck, p_head, Vector((0, 0, 1)), min_bl)

    leg_pts = [pts[i] for i in lower_body_verts] if lower_body_verts else pts
    leg_rad = max(0.11 * height, 0.45 * abs(fl_xy[0] - mid_x))

    def trace_leg(fxy: tuple[float, float], side_sign: float) -> tuple[Vector, Vector, Vector, Vector]:
        fx, fy = fxy
        ankle = column_centroid(leg_pts, fx, fy, 0.02 * height, 0.11 * height, leg_rad * 0.75)
        ankle.z = ankle_z
        knee = column_centroid(
            leg_pts, ankle.x, ankle.y, knee_z - 0.04 * height, knee_z + 0.04 * height, leg_rad
        )
        knee.z = knee_z
        hip = column_centroid(
            leg_pts, knee.x, knee.y, hip_z - 0.04 * height, hip_z + 0.04 * height, leg_rad
        )
        hip.x = mid_x + side_sign * clamp(abs(hip.x - mid_x), 0.08 * height, 0.24 * height)
        hip.y = lerp(p_pelvis.y, knee.y, 0.35)
        hip.z = hip_z
        foot_tip = Vector((ankle.x, ankle.y - 0.08 * height, 0.02 * height))
        return hip, knee, ankle, foot_tip

    hip_r, knee_r, ankle_r, ftip_r = trace_leg(fr_xy, -1.0)
    hip_l, knee_l, ankle_l, ftip_l = trace_leg(fl_xy, +1.0)

    def trace_arm(side_sign: float, comp_verts: set[int]) -> tuple[Vector, Vector, Vector]:
        sh_x = mid_x + side_sign * shoulder_x_off
        sh_y = p_chest.y
        shoulder = Vector((sh_x, sh_y, shoulder_z))

        arm_pts = (
            [pts[i] for i in comp_verts]
            if comp_verts
            else [
                p
                for p in pts
                if prof["arm_min_z"] * height <= p.z <= prof["arm_max_z"] * height
                and (p.x - mid_x) * side_sign > torso_half_x * 0.92
            ]
        )
        elb_z = prof["elbow_z"] * height
        elb_sub = [p for p in arm_pts if abs(p.z - elb_z) <= 0.06 * height]
        if not elb_sub and arm_pts:
            top_z = max(p.z for p in arm_pts)
            elb_sub = [p for p in arm_pts if p.z >= top_z - 0.06 * height]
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

        hand_z = prof["hand_z"] * height
        hand_sub = [p for p in arm_pts if p.z <= elb_z - 0.04 * height]
        if hand_sub:
            hand = Vector(
                (
                    sum(p.x for p in hand_sub) / len(hand_sub),
                    sum(p.y for p in hand_sub) / len(hand_sub),
                    clamp(
                        sum(p.z for p in hand_sub) / len(hand_sub),
                        prof["arm_min_z"] * height + 0.04 * height,
                        elb_z - 0.06 * height,
                    ),
                )
            )
        else:
            hand = Vector((elbow.x + side_sign * 0.05 * height, elbow.y - 0.08 * height, hand_z))

        elbow = ensure_min_bone_len(shoulder, elbow, Vector((side_sign * 0.3, 0.0, -1.0)), min_bl)
        hand = ensure_min_bone_len(elbow, hand, Vector((side_sign * 0.2, -0.3, -1.0)), min_bl)
        return shoulder, elbow, hand

    sh_r, elb_r, hand_r = trace_arm(-1.0, arm_r_verts)
    sh_l, elb_l, hand_l = trace_arm(+1.0, arm_l_verts)

    fwd_y = Vector((0.0, -1.0, 0.0))
    up_z = Vector((0.0, 0.0, 1.0))

    bones: list[BoneSpec] = [
        ("Pelvis", None, p_pelvis, p_waist, fwd_y),
        ("Spine", "Pelvis", p_waist, p_chest, fwd_y),
        ("Chest", "Spine", p_chest, p_neck, fwd_y),
        ("Neck", "Chest", p_neck, lerp_vec(p_neck, p_head, 0.38), fwd_y),
        ("Head", "Neck", lerp_vec(p_neck, p_head, 0.38), p_head, fwd_y),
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

    meta: dict[str, Any] = {
        "H": height,
        "W": width,
        "D": depth,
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
        "arm_min_z": prof["arm_min_z"] * height,
        "arm_max_z": prof["arm_max_z"] * height,
        "lower_body_verts": lower_body_verts,
        "arm_l_verts": arm_l_verts,
        "arm_r_verts": arm_r_verts,
    }
    return bones, meta


def classify_vertex_humanoid(v_idx: int, co: Vector, meta: dict[str, Any]) -> tuple[str, set[str]]:
    """Classify a humanoid vertex into a limb/torso region and its allowed bone set."""
    height = meta["H"]
    dx = co.x - meta["mid_x"]
    abs_x = abs(dx)
    z = co.z

    if v_idx in meta["arm_l_verts"]:
        return "arm_l", {"UpperArm_L", "Forearm_L"}
    if v_idx in meta["arm_r_verts"]:
        return "arm_r", {"UpperArm_R", "Forearm_R"}

    if z >= meta["neck_z"] - 0.02 * height and abs_x <= meta["torso_half_x"] * 1.15:
        if z >= meta["neck_z"] + 0.03 * height:
            return "head", {"Head", "Neck"}
        return "head", {"Head", "Neck", "Chest"}

    if z >= meta["armpit_cut_z"] and abs_x > meta["torso_half_x"] * 0.92:
        if dx >= 0.0:
            return "arm_l", {"Chest", "UpperArm_L", "Forearm_L"}
        return "arm_r", {"Chest", "UpperArm_R", "Forearm_R"}

    if z <= meta["hip_z"] + 0.02 * height:
        if dx >= 0.0:
            if z <= meta["crotch_z"]:
                return "leg_l", {"Thigh_L", "Shin_L", "Foot_L"}
            return "leg_l", {"Pelvis", "Thigh_L", "Shin_L"}
        if z <= meta["crotch_z"]:
            return "leg_r", {"Thigh_R", "Shin_R", "Foot_R"}
        return "leg_r", {"Pelvis", "Thigh_R", "Shin_R"}

    return "torso", {"Pelvis", "Spine", "Chest"}


def default_regions_compatible(r_a: str, r_b: str) -> bool:
    """Prevent Laplacian skin-weight smoothing from bleeding across opposite limbs."""
    if r_a == r_b:
        return True
    for prefix in ("leg_", "arm_"):
        if r_a.startswith(prefix) and r_b.startswith(prefix):
            return False
    if (r_a.startswith("leg_") and r_b.startswith("arm_")) or (
        r_b.startswith("leg_") and r_a.startswith("arm_")
    ):
        return False
    return True


def assign_capsule_skin_weights(
    mesh_obj: Any,
    bones: list[BoneSpec],
    classify_fn: VertexClassifier,
    *,
    height: float,
    incompatible_region_fn: RegionCompatFn | None = None,
    locked_regions: dict[str, str] | None = None,
    smooth_iters: int = 5,
    smooth_alpha: float = 0.36,
    falloff_power: float = 3.2,
    fallback_bone: str = "Pelvis",
) -> None:
    """Assign deterministic capsule weights + region-safe Laplacian smoothing + top-4 glTF cap."""
    mesh = mesh_obj.data
    n_verts = len(mesh.vertices)
    if n_verts == 0:
        return

    bone_segments = {name: (head, tail) for name, _, head, tail, _ in bones}
    eps = max(0.015 * float(height), 0.01)
    compat_fn = incompatible_region_fn or default_regions_compatible
    locked = locked_regions or {}

    regions: list[str] = []
    allowed_sets: list[set[str]] = []
    weights: list[dict[str, float]] = []

    for v_idx, v in enumerate(mesh.vertices):
        co = v.co
        region, allowed = classify_fn(v_idx, co)
        regions.append(region)
        allowed_sets.append(allowed)

        if region in locked:
            weights.append({locked[region]: 1.0})
            continue

        raw: dict[str, float] = {}
        total = 0.0
        for bname in allowed:
            if bname not in bone_segments:
                continue
            a, b = bone_segments[bname]
            d = point_to_segment_dist(co, a, b)
            w = 1.0 / ((d + eps) ** falloff_power)
            raw[bname] = w
            total += w

        if total > 1e-12:
            inv = 1.0 / total
            weights.append({k: val * inv for k, val in raw.items()})
        else:
            weights.append({fallback_bone: 1.0})

    adj: list[list[int]] = [[] for _ in range(n_verts)]
    for edge in mesh.edges:
        v0, v1 = edge.vertices[0], edge.vertices[1]
        adj[v0].append(v1)
        adj[v1].append(v0)

    for _ in range(max(0, int(smooth_iters))):
        next_weights: list[dict[str, float]] = []
        for idx in range(n_verts):
            r_self = regions[idx]
            if r_self in locked:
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
                if not compat_fn(r_self, regions[nb]):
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

    mesh_obj.vertex_groups.clear()
    vgroups = {name: mesh_obj.vertex_groups.new(name=name) for name, *_ in bones}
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


def create_armature(bpy: Any, mesh_obj: Any, bones: list[BoneSpec], arm_name: str = "Armature") -> Any:
    """Create a Blender Armature from `bones`, bind `mesh_obj` via vertex groups, and parent it."""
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


def reset_pose(arm_obj: Any) -> None:
    """Reset all pose bones on `arm_obj` to identity rest transforms."""
    for pb in arm_obj.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)


def keyframe_pose_bone(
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


def bake_nla_clip(
    bpy: Any,
    arm_obj: Any,
    clip_name: str,
    frame_end: int,
    step: int,
    pose_fn: PoseCallback,
    *,
    fps: int = 24,
) -> Any:
    """Sample `pose_fn(arm_obj, frame, t)` into an Action and push it to a muted NLA track."""
    bpy.context.scene.render.fps = int(fps)
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()

    action = bpy.data.actions.new(name=clip_name)
    arm_obj.animation_data.action = action
    reset_pose(arm_obj)

    frames = list(range(0, frame_end + 1, max(1, int(step))))
    if frames[-1] != frame_end:
        frames.append(frame_end)

    for f in frames:
        t = f / float(max(1, frame_end))
        pose_fn(arm_obj, f, t)

    track = arm_obj.animation_data.nla_tracks.new()
    track.name = clip_name
    strip = track.strips.new(clip_name, 0, action)
    strip.action_frame_start = 0
    strip.action_frame_end = frame_end
    track.mute = True
    arm_obj.animation_data.action = None
    reset_pose(arm_obj)
    return action


def bake_humanoid_clips(
    bpy: Any,
    arm_obj: Any,
    height: float,
    *,
    clips: tuple[str, ...] = ("Idle", "Walk", "Attack"),
    gait: dict[str, float] | None = None,
) -> None:
    """Bake reusable `Idle`, `Walk`, and `Attack` NLA clips for a 15-bone humanoid rig."""
    cfg = {
        "amp_thigh": 0.48,
        "amp_shin": 0.58,
        "lean_fwd": 0.10,
        "arm_swing": 0.36,
        "twist": 0.12,
        "dip_frac": 0.018,
        **(gait or {}),
    }

    def pose_idle(arm: Any, f: int, t: float) -> None:
        p = math.tau * t
        s1, c1 = math.sin(p), math.cos(p)
        keyframe_pose_bone(
            arm,
            "Pelvis",
            f,
            rot=(0.02 * s1, 0.025 * s1, 0.012 * c1),
            loc=(0.0, 0.008 * height * s1, 0.0),
        )
        keyframe_pose_bone(arm, "Spine", f, rot=(0.035 * s1, -0.02 * s1, 0.0))
        keyframe_pose_bone(arm, "Chest", f, rot=(0.04 * s1, 0.03 * s1, 0.0))
        keyframe_pose_bone(arm, "Neck", f, rot=(-0.03 * s1, 0.05 * s1, 0.0))
        keyframe_pose_bone(arm, "Head", f, rot=(-0.02 * c1, 0.08 * math.sin(p - 0.35), 0.02 * s1))
        keyframe_pose_bone(arm, "Thigh_L", f, rot=(-0.02 * s1, 0.0, 0.0))
        keyframe_pose_bone(arm, "Thigh_R", f, rot=(-0.02 * s1, 0.0, 0.0))
        keyframe_pose_bone(arm, "UpperArm_L", f, rot=(0.14 + 0.05 * s1, 0.0, 0.04 * s1))
        keyframe_pose_bone(arm, "Forearm_L", f, rot=(0.20 + 0.04 * s1, 0.0, 0.0))
        keyframe_pose_bone(arm, "UpperArm_R", f, rot=(0.14 + 0.05 * c1, 0.0, -0.04 * c1))
        keyframe_pose_bone(arm, "Forearm_R", f, rot=(0.20 + 0.04 * c1, 0.0, 0.0))

    def pose_walk(arm: Any, f: int, t: float) -> None:
        p = math.tau * t
        th_l = cfg["amp_thigh"] * math.sin(p) + 0.06
        th_r = cfg["amp_thigh"] * math.sin(p + math.pi) + 0.06
        sh_l = -cfg["amp_shin"] * max(0.0, math.cos(p - 0.35))
        sh_r = -cfg["amp_shin"] * max(0.0, math.cos(p + math.pi - 0.35))
        ft_l = -0.52 * (th_l + sh_l)
        ft_r = -0.52 * (th_r + sh_r)

        pelvis_drop = -cfg["dip_frac"] * height * (1.0 - math.cos(2.0 * p)) * 0.5
        hip_sway = 0.055 * math.sin(p)
        hip_yaw = -cfg["twist"] * 0.65 * math.sin(p)
        lean = cfg["lean_fwd"]
        twist = cfg["twist"]
        swing = cfg["arm_swing"]

        keyframe_pose_bone(
            arm,
            "Pelvis",
            f,
            rot=(lean * 0.35 + 0.025 * math.cos(2.0 * p), hip_yaw, hip_sway),
            loc=(0.0, pelvis_drop, 0.0),
        )
        keyframe_pose_bone(arm, "Spine", f, rot=(lean * 0.45, twist * 0.75 * math.sin(p), -hip_sway * 0.55))
        keyframe_pose_bone(arm, "Chest", f, rot=(lean * 0.30, twist * 0.85 * math.sin(p), -hip_sway * 0.45))
        keyframe_pose_bone(arm, "Neck", f, rot=(-lean * 0.45, -twist * 0.55 * math.sin(p), 0.0))
        keyframe_pose_bone(arm, "Head", f, rot=(-lean * 0.35, -twist * 0.45 * math.sin(p), 0.0))

        keyframe_pose_bone(arm, "Thigh_L", f, rot=(th_l, 0.0, 0.0))
        keyframe_pose_bone(arm, "Shin_L", f, rot=(sh_l, 0.0, 0.0))
        keyframe_pose_bone(arm, "Foot_L", f, rot=(ft_l, 0.0, 0.0))
        keyframe_pose_bone(arm, "Thigh_R", f, rot=(th_r, 0.0, 0.0))
        keyframe_pose_bone(arm, "Shin_R", f, rot=(sh_r, 0.0, 0.0))
        keyframe_pose_bone(arm, "Foot_R", f, rot=(ft_r, 0.0, 0.0))

        keyframe_pose_bone(arm, "UpperArm_L", f, rot=(0.14 - swing * math.sin(p), 0.0, 0.05))
        keyframe_pose_bone(arm, "Forearm_L", f, rot=(0.24 + 0.18 * max(0.0, -math.sin(p)), 0.0, 0.0))
        keyframe_pose_bone(arm, "UpperArm_R", f, rot=(0.14 + swing * math.sin(p), 0.0, -0.05))
        keyframe_pose_bone(arm, "Forearm_R", f, rot=(0.24 + 0.18 * max(0.0, math.sin(p)), 0.0, 0.0))

    def pose_attack(arm: Any, f: int, t: float) -> None:
        wind = smooth_bell(t, 0.0, 0.42)
        strike = smooth_bell(t, 0.32, 0.78)
        keyframe_pose_bone(
            arm,
            "Pelvis",
            f,
            rot=(-0.10 * wind + 0.14 * strike, -0.20 * wind + 0.26 * strike, 0.0),
            loc=(0.0, -0.020 * height * strike, 0.0),
        )
        keyframe_pose_bone(arm, "Spine", f, rot=(-0.14 * wind + 0.16 * strike, -0.18 * wind + 0.24 * strike, 0.0))
        keyframe_pose_bone(arm, "Chest", f, rot=(-0.16 * wind + 0.16 * strike, -0.22 * wind + 0.28 * strike, 0.0))
        keyframe_pose_bone(arm, "Head", f, rot=(-0.10 * wind - 0.14 * strike, 0.16 * wind - 0.14 * strike, 0.0))
        keyframe_pose_bone(
            arm, "UpperArm_R", f, rot=(1.35 * wind + 0.75 * strike, 0.0, -0.28 * wind + 0.22 * strike)
        )
        keyframe_pose_bone(arm, "Forearm_R", f, rot=(0.44 * wind + 0.24 * strike, 0.0, 0.0))
        keyframe_pose_bone(
            arm, "UpperArm_L", f, rot=(0.95 * wind + 0.45 * strike, 0.0, 0.24 * wind - 0.16 * strike)
        )
        keyframe_pose_bone(arm, "Forearm_L", f, rot=(0.40 * wind + 0.20 * strike, 0.0, 0.0))
        keyframe_pose_bone(arm, "Thigh_L", f, rot=(0.26 * strike, 0.0, 0.0))
        keyframe_pose_bone(arm, "Shin_L", f, rot=(-0.32 * strike, 0.0, 0.0))
        keyframe_pose_bone(arm, "Thigh_R", f, rot=(-0.20 * strike, 0.0, 0.0))

    if "Idle" in clips:
        bake_nla_clip(bpy, arm_obj, "Idle", 48, 3, pose_idle)
    if "Walk" in clips:
        bake_nla_clip(bpy, arm_obj, "Walk", 24, 2, pose_walk)
    if "Attack" in clips:
        bake_nla_clip(bpy, arm_obj, "Attack", 24, 2, pose_attack)
