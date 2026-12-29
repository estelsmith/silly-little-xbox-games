"""Mesh-adaptive 15-bone humanoid auto-rigger & 3-clip NLA animation baker for Sludge Squad.

Invoked as the `editScript` for all 10 active character, zombie, and boss models in
`assets-src/sludge-squad/models.json` (covering all 14 runtime IDs via aliases):
  - Commandos (3): commando-walter (npc-leon), commando-ruby (commando-astrid), commando-cato
  - Zombies   (6): zombie-roamer (zombie-spitter), zombie-sprinter, zombie-nuker,
                   zombie-goon, zombie-skunk, zombie-stalker (zombie-snare)
  - Boss      (1): slob-boss

Pipeline:
  1. Runs `edit_ai_hero.py` normalization (texture downscale <= 1024px, preRotationDeg,
     UV-preserving vertex weld, floater speck removal, smooth shading, targetTriangles decimate).
  2. Applies all pending modifiers (including `_SLXG_EditDecimate`) BEFORE rigging so skin
     weights match final geometry 1:1, then bakes exact `targetHeight` and `bottom-center`
     (`z_min = 0.0`, facing `-Y` in Blender = `+Z` forward in glTF/Babylon) into vertices with
     identity object transforms so `models.json` can use `"pivot": "preserve"` safely.
  3. Builds the frozen 15-bone humanoid armature (`Pelvis`, `Spine`, `Chest`, `Neck`, `Head`,
     `UpperArm_L`, `Forearm_L`, `UpperArm_R`, `Forearm_R`, `Thigh_L`, `Shin_L`, `Foot_L`,
     `Thigh_R`, `Shin_R`, `Foot_R`) using k-means foot detection, topological sub-armpit BFS
     arm segmentation, topological sub-crotch leg segmentation, and per-archetype safeguards:
       - `skunk`: dorsal chemical tanks & hoses locked rigidly to `Chest`/`Spine`
       - `stalker`: poncho skirt hem softly blended across `Pelvis`/`Thigh_L`/`Thigh_R`
       - `goon` / `slob-boss`: rear shoulder crystals/pustules excluded from `Head`/`Neck`,
         oversized asymmetrical right spiked club arm bound cleanly to `UpperArm_R`/`Forearm_R`
  4. Assigns deterministic region-gated inverse-distance capsule weights + 5-pass region-safe
     Laplacian smoothing (NEVER `ARMATURE_AUTO`), pruned to <= 4 normalized influences/vertex
     with zero unweighted vertices.
  5. Bakes exact 3 glTF 24 fps NLA clips (`Idle`, `Walk`, `Attack`) on muted NLA tracks so
     rest pose stays clean A-pose for studio contact sheets while glTF exports all 3 clips.
"""

from __future__ import annotations

import importlib.util
import math
from pathlib import Path
import sys
from typing import Any

from mathutils import Euler, Matrix, Vector


# Frozen 15-bone humanoid skeleton contract (Section 3.3)
REQUIRED_BONE_NAMES: tuple[str, ...] = (
    "Pelvis",
    "Spine",
    "Chest",
    "Neck",
    "Head",
    "UpperArm_L",
    "Forearm_L",
    "UpperArm_R",
    "Forearm_R",
    "Thigh_L",
    "Shin_L",
    "Foot_L",
    "Thigh_R",
    "Shin_R",
    "Foot_R",
)

# Per-archetype anatomical fractions (relative to total height H) & segmentation tuning
RIG_PROFILES: dict[str, dict[str, Any]] = {
    "commando": {
        "armpit_scan": (0.70, 0.68, 0.66, 0.64, 0.62, 0.60, 0.58),
        "crotch_scan": (0.44, 0.40, 0.36, 0.32, 0.28),
        "hip_offset": 0.10,
        "knee_z": 0.265,
        "ankle_z": 0.062,
        "waist_offset": 0.08,
        "chest_z": 0.72,
        "neck_z": 0.825,
        "head_top_z": 0.985,
        "shoulder_z": 0.775,
        "torso_half_x_min": 0.105,
        "torso_half_x_max": 0.155,
        "shoulder_x_mult": 1.12,
        "hip_x_min": 0.055,
        "hip_x_max": 0.115,
        "arm_relax_in": 0.24,
    },
    "roamer": {
        "armpit_scan": (0.68, 0.66, 0.64, 0.62, 0.60, 0.58),
        "crotch_scan": (0.44, 0.40, 0.36, 0.32, 0.28),
        "hip_offset": 0.095,
        "knee_z": 0.265,
        "ankle_z": 0.060,
        "waist_offset": 0.08,
        "chest_z": 0.72,
        "neck_z": 0.825,
        "head_top_z": 0.985,
        "shoulder_z": 0.77,
        "torso_half_x_min": 0.095,
        "torso_half_x_max": 0.140,
        "shoulder_x_mult": 1.10,
        "hip_x_min": 0.055,
        "hip_x_max": 0.110,
        "arm_relax_in": 0.16,
    },
    "sprinter": {
        "armpit_scan": (0.70, 0.68, 0.66, 0.64, 0.62, 0.60),
        "crotch_scan": (0.44, 0.40, 0.36, 0.32, 0.28),
        "hip_offset": 0.095,
        "knee_z": 0.26,
        "ankle_z": 0.060,
        "waist_offset": 0.08,
        "chest_z": 0.71,
        "neck_z": 0.815,
        "head_top_z": 0.985,
        "shoulder_z": 0.76,
        "torso_half_x_min": 0.095,
        "torso_half_x_max": 0.145,
        "shoulder_x_mult": 1.10,
        "hip_x_min": 0.060,
        "hip_x_max": 0.120,
        "arm_relax_in": 0.12,
    },
    "nuker": {
        "armpit_scan": (0.70, 0.68, 0.66, 0.64, 0.62, 0.60),
        "crotch_scan": (0.42, 0.38, 0.36, 0.32, 0.28),
        "hip_offset": 0.10,
        "knee_z": 0.25,
        "ankle_z": 0.060,
        "waist_offset": 0.085,
        "chest_z": 0.71,
        "neck_z": 0.82,
        "head_top_z": 0.98,
        "shoulder_z": 0.755,
        "torso_half_x_min": 0.145,
        "torso_half_x_max": 0.195,
        "shoulder_x_mult": 1.12,
        "hip_x_min": 0.070,
        "hip_x_max": 0.135,
        "arm_relax_in": 0.12,
    },
    "goon": {
        "armpit_scan": (0.68, 0.66, 0.64, 0.62, 0.60, 0.58),
        "crotch_scan": (0.38, 0.34, 0.32, 0.28, 0.24),
        "hip_offset": 0.10,
        "knee_z": 0.23,
        "ankle_z": 0.060,
        "waist_offset": 0.09,
        "chest_z": 0.70,
        "neck_z": 0.80,
        "head_top_z": 0.96,
        "shoulder_z": 0.74,
        "torso_half_x_min": 0.160,
        "torso_half_x_max": 0.220,
        "shoulder_x_mult": 1.18,
        "hip_x_min": 0.085,
        "hip_x_max": 0.160,
        "arm_relax_in": 0.08,
    },
    "skunk": {
        "armpit_scan": (0.70, 0.68, 0.66, 0.64, 0.62, 0.60),
        "crotch_scan": (0.44, 0.40, 0.36, 0.32, 0.28),
        "hip_offset": 0.095,
        "knee_z": 0.255,
        "ankle_z": 0.060,
        "waist_offset": 0.085,
        "chest_z": 0.715,
        "neck_z": 0.815,
        "head_top_z": 0.98,
        "shoulder_z": 0.76,
        "torso_half_x_min": 0.110,
        "torso_half_x_max": 0.155,
        "shoulder_x_mult": 1.12,
        "hip_x_min": 0.060,
        "hip_x_max": 0.115,
        "arm_relax_in": 0.18,
    },
    "stalker": {
        "armpit_scan": (0.64, 0.62, 0.60, 0.58, 0.56, 0.54),
        "crotch_scan": (0.40, 0.36, 0.32, 0.28, 0.24),
        "hip_offset": 0.10,
        "knee_z": 0.25,
        "ankle_z": 0.060,
        "waist_offset": 0.085,
        "chest_z": 0.71,
        "neck_z": 0.805,
        "head_top_z": 0.985,
        "shoulder_z": 0.75,
        "torso_half_x_min": 0.120,
        "torso_half_x_max": 0.170,
        "shoulder_x_mult": 1.12,
        "hip_x_min": 0.060,
        "hip_x_max": 0.115,
        "arm_relax_in": 0.14,
    },
    "slob-boss": {
        "armpit_scan": (0.66, 0.64, 0.62, 0.60, 0.58, 0.56),
        "crotch_scan": (0.34, 0.30, 0.28, 0.26, 0.24),
        "hip_offset": 0.10,
        "knee_z": 0.20,
        "ankle_z": 0.055,
        "waist_offset": 0.095,
        "chest_z": 0.69,
        "neck_z": 0.80,
        "head_top_z": 0.975,
        "shoulder_z": 0.73,
        "torso_half_x_min": 0.185,
        "torso_half_x_max": 0.245,
        "shoulder_x_mult": 1.16,
        "hip_x_min": 0.095,
        "hip_x_max": 0.180,
        "arm_relax_in": 0.06,
    },
}


# ---------------------------------------------------------------------------
# Helpers: Edit AI Hero Delegation + Pre-Rig Modifier Apply & Normalization
# ---------------------------------------------------------------------------


def _load_edit_ai_hero() -> Any:
    helper_path = Path(__file__).resolve().parent / "edit_ai_hero.py"
    spec = importlib.util.spec_from_file_location("_slxg_ss_edit_ai_hero", str(helper_path))
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Unable to load edit_ai_hero.py from {helper_path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules["_slxg_ss_edit_ai_hero"] = module
    spec.loader.exec_module(module)
    return module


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
        raise RuntimeError("No vertices found in Sludge Squad character mesh objects")
    return min_v, max_v


def _finalize_pre_rig_geometry(
    bpy: Any,
    params: dict[str, Any],
) -> list[Any]:
    """Flatten empties, apply decimate modifiers, and bake exact targetHeight + z_min=0."""
    scene = bpy.context.scene
    bpy.context.view_layer.update()

    mesh_objs = [o for o in scene.objects if o.type == "MESH"]
    if not mesh_objs:
        raise RuntimeError("No mesh objects found after edit_ai_hero normalization")

    for obj in mesh_objs:
        if obj.parent is not None:
            mw = obj.matrix_world.copy()
            obj.parent = None
            obj.matrix_world = mw

    for obj in list(scene.objects):
        if obj.type == "EMPTY":
            bpy.data.objects.remove(obj, do_unlink=True)

    # Apply any pending modifiers (e.g. _SLXG_EditDecimate) BEFORE rigging so vertex count is final!
    for obj in mesh_objs:
        if not obj.modifiers:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        for mod in list(obj.modifiers):
            bpy.ops.object.modifier_apply(modifier=mod.name)

    # Optional facingRotationDeg override (all 10 Sludge Squad raw models already face -Y)
    facing_deg = float(params.get("facingRotationDeg", 0.0))
    if abs(facing_deg) > 1e-6:
        rot = Euler((0.0, 0.0, math.radians(facing_deg)), "XYZ").to_matrix().to_4x4()
        for obj in mesh_objs:
            obj.matrix_world = rot @ obj.matrix_world

    # Bake exact targetHeight directly into vertices post-decimation
    target_height = params.get("bakeTargetHeight")
    if target_height is None:
        target_height = params.get("targetHeight")
    if target_height is not None:
        min_v, max_v = _compute_mesh_world_bounds(bpy, mesh_objs)
        dims = max_v - min_v
        if dims.z > 1e-6:
            sf = float(target_height) / dims.z
            if abs(sf - 1.0) > 1e-7:
                for obj in mesh_objs:
                    obj.location *= sf
                    obj.scale *= sf

    # Bake exact bottom-center pivot (cx=0, cy=0, z_min=0.0) into vertices
    min_v, max_v = _compute_mesh_world_bounds(bpy, mesh_objs)
    cx = (min_v.x + max_v.x) * 0.5
    cy = (min_v.y + max_v.y) * 0.5
    cz = min_v.z
    shift = Vector((-cx, -cy, -cz))
    if shift.length > 1e-7:
        for obj in mesh_objs:
            obj.location += shift

    # Bake all object transforms into mesh vertices so armature + mesh share identity transform
    bpy.context.view_layer.update()
    for obj in mesh_objs:
        mesh = obj.data
        if mesh is None:
            continue
        mw = obj.matrix_world.copy()
        obj.matrix_world = Matrix.Identity(4)
        mesh.transform(mw)
        if len(mesh.polygons) > 0:
            mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
        mesh.update()

    bpy.context.view_layer.update()
    return mesh_objs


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
# Topological BFS Limb Segmentation + 15-Bone Skeleton Fitting
# ---------------------------------------------------------------------------


def _build_vertex_adjacency(mesh: Any) -> list[list[int]]:
    n = len(mesh.vertices)
    adj: list[list[int]] = [[] for _ in range(n)]
    for edge in mesh.edges:
        a, b = edge.vertices[0], edge.vertices[1]
        adj[a].append(b)
        adj[b].append(a)
    return adj


def _segment_sub_armpit_components(
    pts: list[Vector],
    adj: list[list[int]],
    z_cut: float,
    mid_x: float,
    H: float,
    dorsal_y_limit: float | None = None,
) -> tuple[set[int], set[int], set[int]]:
    """Topologically separate lower-body/legs from left (+X) & right (-X) arms below z_cut.

    If `dorsal_y_limit` is set (e.g. `zombie-skunk` twin dorsal tanks), any non-ground
    component whose mean Y lies behind `dorsal_y_limit` is routed to `lower_body_verts`
    (torso/pack) instead of an arm so backpack tanks/hoses never contaminate arm sets.
    """
    n = len(pts)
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
        mean_y = sum(pts[k].y for k in comp) / len(comp)
        if min_z < 0.15 * H:
            lower_body_verts.update(comp)
        elif dorsal_y_limit is not None and mean_y > dorsal_y_limit:
            # Dorsal tank / backpack piece behind torso — NEVER an arm!
            lower_body_verts.update(comp)
        elif abs(mean_x - mid_x) < 0.08 * H and len(comp) < 40:
            # Tiny central hanging tabard/strap — keep on lower body/torso
            lower_body_verts.update(comp)
        elif mean_x >= mid_x:
            arm_l_verts.update(comp)
        else:
            arm_r_verts.update(comp)

    return lower_body_verts, arm_l_verts, arm_r_verts


def _segment_sub_crotch_legs(
    pts: list[Vector],
    adj: list[list[int]],
    lower_body_verts: set[int],
    crotch_cut_z: float,
    mid_x: float,
    H: float,
) -> tuple[set[int], set[int], int]:
    """Topologically separate left (+X) and right (-X) legs below crotch_cut_z."""
    n = len(pts)
    visited = [False] * n
    leg_l_verts: set[int] = set()
    leg_r_verts: set[int] = set()
    allowed = lower_body_verts if lower_body_verts else set(range(n))
    ground_comps = 0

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
        min_z = min(pts[k].z for k in comp)
        mean_x = sum(pts[k].x for k in comp) / len(comp)
        if min_z < 0.15 * H:
            ground_comps += 1
            if mean_x >= mid_x:
                leg_l_verts.update(comp)
            else:
                leg_r_verts.update(comp)

    return leg_l_verts, leg_r_verts, ground_comps


def _build_character_skeleton(
    mesh: Any,
    pts: list[Vector],
    rig_profile: str,
) -> tuple[list[BoneSpec], dict[str, Any]]:
    """Fit exact 15-bone humanoid skeleton to normalized A-pose Sludge Squad mesh."""
    prof = RIG_PROFILES[rig_profile]
    xs = [p.x for p in pts]
    ys = [p.y for p in pts]
    zs = [p.z for p in pts]
    zmin, zmax = min(zs), max(zs)
    H = max(1e-3, zmax - zmin)
    W = max(1e-3, max(xs) - min(xs))
    D = max(1e-3, max(ys) - min(ys))

    adj = _build_vertex_adjacency(mesh)

    # 1. Detect boots strictly from lowest 10% of height -> true anatomical mid_x & mid_y
    foot_pts = [p for p in pts if p.z <= zmin + 0.10 * H]
    foot_centers = sorted(_kmeans_xy(foot_pts, 2), key=lambda c: c[0])
    # Facing -Y in Blender: -X is character's RIGHT side, +X is character's LEFT side!
    fr_xy, fl_xy = foot_centers[0], foot_centers[1]
    mid_x = 0.5 * (fr_xy[0] + fl_xy[0])
    mid_y = 0.5 * (fr_xy[1] + fl_xy[1])

    # For zombie-skunk, dorsal chemical tanks sit cleanly behind torso_back_y (y > mid_y + 0.065*H)
    dorsal_y_limit: float | None = None
    if rig_profile == "skunk":
        dorsal_y_limit = mid_y + 0.065 * H

    # 2. Adaptive topological sub-armpit BFS arm segmentation
    armpit_cut_z = 0.64 * H
    lower_body_verts: set[int] = set()
    arm_l_verts: set[int] = set()
    arm_r_verts: set[int] = set()
    for frac in prof["armpit_scan"]:
        cand_z = frac * H
        lb, al, ar = _segment_sub_armpit_components(
            pts, adj, cand_z, mid_x, H, dorsal_y_limit=dorsal_y_limit
        )
        if len(al) >= 50 and len(ar) >= 50 and len(lb) >= 300:
            armpit_cut_z = cand_z
            lower_body_verts, arm_l_verts, arm_r_verts = lb, al, ar
            break

    # 3. Adaptive topological sub-crotch leg segmentation (ZERO left <-> right thigh bleed!)
    crotch_z = 0.36 * H
    leg_l_verts: set[int] = set()
    leg_r_verts: set[int] = set()
    for frac in prof["crotch_scan"]:
        cand_z = frac * H
        ll, lr, n_ground = _segment_sub_crotch_legs(
            pts, adj, lower_body_verts, cand_z, mid_x, H
        )
        if n_ground == 2 and len(ll) >= 80 and len(lr) >= 80:
            crotch_z = cand_z
            leg_l_verts, leg_r_verts = ll, lr
            break

    # Refine hip/waist/torso anatomical heights from detected crotch_z
    hip_z = _clamp(crotch_z + prof["hip_offset"] * H, 0.36 * H, 0.52 * H)
    knee_z = prof["knee_z"] * H
    ankle_z = prof["ankle_z"] * H
    waist_z = _clamp(hip_z + prof["waist_offset"] * H, 0.46 * H, 0.62 * H)
    chest_z = prof["chest_z"] * H
    neck_z = prof["neck_z"] * H
    head_top_z = prof["head_top_z"] * H
    shoulder_z = prof["shoulder_z"] * H

    # Estimate torso half-width strictly from mid-torso (between waist and armpit, excluding tanks)
    torso_mid_pts = [
        pts[i]
        for i in (lower_body_verts if lower_body_verts else range(len(pts)))
        if waist_z <= pts[i].z <= armpit_cut_z - 0.01 * H
        and (dorsal_y_limit is None or pts[i].y <= dorsal_y_limit)
    ]
    if torso_mid_pts:
        dx_sorted = sorted(abs(p.x - mid_x) for p in torso_mid_pts)
        torso_half_x = _clamp(
            dx_sorted[int(len(dx_sorted) * 0.92)],
            prof["torso_half_x_min"] * H,
            prof["torso_half_x_max"] * H,
        )
    else:
        torso_half_x = 0.5 * (prof["torso_half_x_min"] + prof["torso_half_x_max"]) * H
    shoulder_x_off = torso_half_x * prof["shoulder_x_mult"]

    # Trace torso centerline from pelvis to head strictly inside body core (excluding dorsal tanks/humps)
    def torso_center(z_target: float, band: float = 0.045 * H) -> Vector:
        sub = [
            p
            for p in pts
            if abs(p.z - z_target) <= band
            and abs(p.x - mid_x) <= torso_half_x * 1.05
            and (dorsal_y_limit is None or p.y <= dorsal_y_limit)
        ]
        if len(sub) < 8:
            return Vector((mid_x, mid_y, z_target))
        mx = sum(p.x for p in sub) / len(sub)
        my = sum(p.y for p in sub) / len(sub)
        return Vector((_lerp(mid_x, mx, 0.30), my, z_target))

    p_pelvis = torso_center(hip_z)
    p_waist = torso_center(waist_z)
    p_chest = torso_center(chest_z)
    p_neck = torso_center(neck_z)

    # Head centroid: exclude dorsal tanks (skunk) and rear crystal/pustule humps (goon / slob-boss)
    head_y_max: float | None = dorsal_y_limit
    head_x_rad = torso_half_x * 0.90
    if rig_profile in ("goon", "slob-boss"):
        head_y_max = p_chest.y + 0.05 * H
        head_x_rad = 0.14 * H

    head_sub = [
        p
        for p in pts
        if p.z >= neck_z + 0.02 * H
        and abs(p.x - mid_x) <= head_x_rad
        and (head_y_max is None or p.y <= head_y_max)
    ]
    if head_sub:
        p_head_top = Vector(
            (
                _lerp(mid_x, sum(p.x for p in head_sub) / len(head_sub), 0.35),
                sum(p.y for p in head_sub) / len(head_sub),
                head_top_z,
            )
        )
        # Align neck Y forward toward hunched skull on brute/boss archetypes
        if rig_profile in ("goon", "slob-boss"):
            p_neck.y = _lerp(p_chest.y, p_head_top.y, 0.65)
    else:
        p_head_top = Vector((mid_x, p_neck.y, head_top_z))

    p_head_base = _lerp_vec(p_neck, p_head_top, 0.35)

    min_bl = 0.025 * H
    p_waist = _ensure_min_bone_len(p_pelvis, p_waist, Vector((0, 0, 1)), min_bl)
    p_chest = _ensure_min_bone_len(p_waist, p_chest, Vector((0, 0, 1)), min_bl)
    p_neck = _ensure_min_bone_len(p_chest, p_neck, Vector((0, 0, 1)), min_bl)
    p_head_base = _ensure_min_bone_len(p_neck, p_head_base, Vector((0, 0, 1)), min_bl)
    p_head_top = _ensure_min_bone_len(p_head_base, p_head_top, Vector((0, 0, 1)), min_bl)

    # 4. Trace Left (+X) and Right (-X) legs strictly from topological leg components
    leg_rad = max(0.095 * H, 0.55 * abs(fl_xy[0] - mid_x))

    def trace_leg(
        fxy: tuple[float, float],
        side_sign: float,
        leg_verts: set[int],
    ) -> tuple[Vector, Vector, Vector, Vector]:
        fx, fy = fxy
        l_pts = [pts[i] for i in leg_verts] if leg_verts else [pts[i] for i in lower_body_verts]
        ankle = _column_centroid(l_pts, fx, fy, 0.02 * H, 0.11 * H, leg_rad * 0.85)
        ankle.z = ankle_z
        knee = _column_centroid(
            l_pts, ankle.x, ankle.y, knee_z - 0.045 * H, knee_z + 0.045 * H, leg_rad
        )
        knee.z = knee_z
        hip = _column_centroid(
            [pts[i] for i in lower_body_verts] if lower_body_verts else pts,
            knee.x,
            knee.y,
            hip_z - 0.045 * H,
            hip_z + 0.045 * H,
            leg_rad,
        )
        hip.x = mid_x + side_sign * _clamp(
            abs(hip.x - mid_x), prof["hip_x_min"] * H, prof["hip_x_max"] * H
        )
        hip.y = _lerp(p_pelvis.y, knee.y, 0.35)
        hip.z = hip_z
        foot_tip = Vector((ankle.x, ankle.y - 0.085 * H, 0.02 * H))
        knee = _ensure_min_bone_len(hip, knee, Vector((0, 0, -1)), min_bl)
        ankle = _ensure_min_bone_len(knee, ankle, Vector((0, 0, -1)), min_bl)
        return hip, knee, ankle, foot_tip

    hip_r, knee_r, ankle_r, ftip_r = trace_leg(fr_xy, -1.0, leg_r_verts)
    hip_l, knee_l, ankle_l, ftip_l = trace_leg(fl_xy, +1.0, leg_l_verts)

    # 5. Trace Left (+X) and Right (-X) 2-segment arms (UpperArm -> Forearm to hand/club tip)
    def trace_arm(
        side_sign: float,
        comp_verts: set[int],
    ) -> tuple[Vector, Vector, Vector]:
        sh_x = mid_x + side_sign * shoulder_x_off
        sh_y = p_chest.y
        sh = Vector((sh_x, sh_y, shoulder_z))

        arm_pts = (
            [pts[i] for i in comp_verts]
            if comp_verts
            else [
                p
                for p in pts
                if 0.25 * H <= p.z <= 0.84 * H
                and (p.x - mid_x) * side_sign > torso_half_x * 0.95
                and (dorsal_y_limit is None or p.y <= dorsal_y_limit)
            ]
        )

        if arm_pts:
            # Project arm vertices along shoulder -> farthest hand/club tip for clean joint line
            tip_pt = max(arm_pts, key=lambda p: (p - sh).length_squared)
            arm_dir = tip_pt - sh
            arm_len = max(0.20 * H, arm_dir.length)
            arm_u = arm_dir / arm_len

            def slice_along(frac_t: float, half_band: float = 0.08) -> Vector:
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

            # For slob-boss oversized spiked club arm (-X), place elbow slightly higher so entire
            # spiked club mass binds solidly to Forearm_R!
            elb_frac = 0.40 if (rig_profile == "slob-boss" and side_sign < 0.0) else 0.44
            elbow = slice_along(elb_frac, 0.08)
            hand_tip = slice_along(0.92, 0.08)
        else:
            elbow = Vector((sh.x + side_sign * 0.11 * H, sh.y, 0.57 * H))
            hand_tip = Vector((sh.x + side_sign * 0.22 * H, sh.y - 0.02 * H, 0.42 * H))

        elbow = _ensure_min_bone_len(sh, elbow, Vector((side_sign * 0.45, 0.0, -0.89)), min_bl)
        hand_tip = _ensure_min_bone_len(
            elbow, hand_tip, Vector((side_sign * 0.35, -0.1, -0.93)), min_bl
        )
        return sh, elbow, hand_tip

    sh_r, elb_r, hand_r = trace_arm(-1.0, arm_r_verts)
    sh_l, elb_l, hand_l = trace_arm(+1.0, arm_l_verts)

    fwd_y = Vector((0.0, -1.0, 0.0))
    up_z = Vector((0.0, 0.0, 1.0))

    # Exact 15-bone frozen contract (Section 3.3)
    bones: list[BoneSpec] = [
        ("Pelvis", None, p_pelvis, p_waist, fwd_y),
        ("Spine", "Pelvis", p_waist, p_chest, fwd_y),
        ("Chest", "Spine", p_chest, p_neck, fwd_y),
        ("Neck", "Chest", p_neck, p_head_base, fwd_y),
        ("Head", "Neck", p_head_base, p_head_top, fwd_y),
        ("UpperArm_L", "Chest", sh_l, elb_l, fwd_y),
        ("Forearm_L", "UpperArm_L", elb_l, hand_l, fwd_y),
        ("UpperArm_R", "Chest", sh_r, elb_r, fwd_y),
        ("Forearm_R", "UpperArm_R", elb_r, hand_r, fwd_y),
        ("Thigh_L", "Pelvis", hip_l, knee_l, fwd_y),
        ("Shin_L", "Thigh_L", knee_l, ankle_l, fwd_y),
        ("Foot_L", "Shin_L", ankle_l, ftip_l, up_z),
        ("Thigh_R", "Pelvis", hip_r, knee_r, fwd_y),
        ("Shin_R", "Thigh_R", knee_r, ankle_r, fwd_y),
        ("Foot_R", "Shin_R", ankle_r, ftip_r, up_z),
    ]

    meta = {
        "rig_profile": rig_profile,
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
        "dorsal_y_limit": dorsal_y_limit,
        "head_y_max": head_y_max,
        "head_x_rad": head_x_rad,
        "arm_relax_in": prof["arm_relax_in"],
        "p_pelvis": p_pelvis,
        "p_chest": p_chest,
        "p_head_top": p_head_top,
        "sh_l": sh_l,
        "sh_r": sh_r,
        "lower_body_verts": lower_body_verts,
        "arm_l_verts": arm_l_verts,
        "arm_r_verts": arm_r_verts,
        "leg_l_verts": leg_l_verts,
        "leg_r_verts": leg_r_verts,
        "adj": adj,
    }
    return bones, meta


# ---------------------------------------------------------------------------
# Region-Gated Capsule Skinning + Region-Safe Laplacian Smoothing
# ---------------------------------------------------------------------------


def _classify_vertex(v_idx: int, co: Vector, meta: dict[str, Any]) -> tuple[str, set[str]]:
    rig_profile = meta["rig_profile"]
    H = meta["H"]
    mid_x = meta["mid_x"]
    dx = co.x - mid_x
    abs_x = abs(dx)
    z = co.z
    torso_half_x = meta["torso_half_x"]
    dorsal_y_limit = meta["dorsal_y_limit"]

    # 1. SKUNK SAFEGUARD: Lock dorsal chemical tanks & hoses rigidly to Chest/Spine!
    #    Prevents tanks from EVER stretching into arms, head, or legs.
    if rig_profile == "skunk" and dorsal_y_limit is not None:
        if co.y > dorsal_y_limit and z >= 0.38 * H:
            if z >= 0.56 * H:
                return "dorsal_pack", {"Chest"}
            return "dorsal_pack", {"Chest", "Spine"}

    # 2. Exact topological sub-armpit classification: ZERO arm <-> torso/thigh webbing!
    if v_idx in meta["arm_l_verts"]:
        return "arm_l", {"UpperArm_L", "Forearm_L"}
    if v_idx in meta["arm_r_verts"]:
        return "arm_r", {"UpperArm_R", "Forearm_R"}

    # 3. Exact topological sub-crotch leg classification: ZERO left <-> right thigh bleed!
    if v_idx in meta["leg_l_verts"]:
        return "leg_l", {"Thigh_L", "Shin_L", "Foot_L"}
    if v_idx in meta["leg_r_verts"]:
        return "leg_r", {"Thigh_R", "Shin_R", "Foot_R"}

    # 4. Head & Neck (excluding skunk dorsal valves and goon/slob-boss rear shoulder crystals/pustules)
    head_y_max = meta["head_y_max"]
    head_x_rad = meta["head_x_rad"]
    in_head_y = head_y_max is None or co.y <= head_y_max
    if z >= meta["neck_z"] - 0.015 * H and abs_x <= head_x_rad and in_head_y:
        if z >= meta["neck_z"] + 0.03 * H:
            return "head", {"Head", "Neck"}
        return "neck", {"Head", "Neck", "Chest"}

    # 5. Upper-arm & deltoid shoulder caps strictly ABOVE armpit_cut_z
    if z >= meta["armpit_cut_z"] and z <= meta["neck_z"] + 0.06 * H:
        # Slob-boss has an oversized asymmetrical right club arm (-X): slightly wider shoulder gate
        if rig_profile == "slob-boss" and dx < 0.0:
            arm_gate = torso_half_x * 0.88
            pure_arm_gate = torso_half_x * 1.15
        else:
            arm_gate = torso_half_x * 0.96
            pure_arm_gate = torso_half_x * 1.24

        if abs_x > arm_gate:
            if dx >= 0.0:
                if abs_x > pure_arm_gate:
                    return "arm_l", {"UpperArm_L", "Forearm_L"}
                return "arm_l", {"UpperArm_L", "Chest"}
            if abs_x > pure_arm_gate:
                return "arm_r", {"UpperArm_R", "Forearm_R"}
            return "arm_r", {"UpperArm_R", "Chest"}

    # 6. STALKER SAFEGUARD: Softly blend ragged poncho cloth skirt across Pelvis/Thigh_L/Thigh_R
    if rig_profile == "stalker" and 0.35 * H <= z <= 0.52 * H:
        if dx >= 0.0:
            return "poncho_skirt", {"Pelvis", "Spine", "Thigh_L"}
        return "poncho_skirt", {"Pelvis", "Spine", "Thigh_R"}

    # 7. Upper hip/pelvis transition band between crotch_z and hip_z + 0.02*H
    if z < meta["hip_z"] + 0.02 * H:
        if z <= meta["crotch_z"] - 0.01 * H:
            if dx >= 0.0:
                return "leg_l", {"Thigh_L", "Shin_L", "Foot_L"}
            return "leg_r", {"Thigh_R", "Shin_R", "Foot_R"}
        if dx >= 0.0:
            return "leg_l", {"Pelvis", "Thigh_L"}
        return "leg_r", {"Pelvis", "Thigh_R"}

    # 8. Core Torso (chest, vest, belly, back)
    return "torso", {"Pelvis", "Spine", "Chest", "Neck"}


def _assign_skin_weights(
    mesh_obj: Any,
    bones: list[BoneSpec],
    meta: dict[str, Any],
) -> None:
    """Deterministic region-gated capsule weights + 5-pass region-safe Laplacian smoothing."""
    mesh = mesh_obj.data
    n_verts = len(mesh.vertices)
    if n_verts == 0:
        return

    H = meta["H"]
    rig_profile = meta["rig_profile"]
    bone_segments = {name: (head, tail) for name, _, head, tail, _ in bones}
    eps = max(0.014 * H, 0.01)
    power = 3.4

    regions: list[str] = []
    allowed_sets: list[set[str]] = []
    weights: list[dict[str, float]] = []

    for v_idx, v in enumerate(mesh.vertices):
        co = v.co
        region, allowed = _classify_vertex(v_idx, co, meta)
        regions.append(region)
        allowed_sets.append(allowed)

        # Hard-lock single-bone dorsal pack regions immediately
        if region == "dorsal_pack" and len(allowed) == 1:
            b_only = next(iter(allowed))
            weights.append({b_only: 1.0})
            continue

        deep_limb = (
            (region.startswith("leg_") and co.z <= meta["crotch_z"] - 0.015 * H)
            or (
                region.startswith("arm_")
                and abs(co.x - meta["mid_x"]) > meta["torso_half_x"] * 1.22
            )
        )

        raw: dict[str, float] = {}
        total = 0.0
        for bname in allowed:
            a, b = bone_segments[bname]
            d = _point_to_segment_dist(co, a, b)
            is_core = bname in ("Pelvis", "Spine", "Chest")
            bonus = 0.22 if (deep_limb and is_core) else 1.0
            if region == "poncho_skirt" and bname == "Pelvis":
                bonus = 1.9
            elif region == "dorsal_pack" and bname == "Chest":
                bonus = 2.0
            elif rig_profile == "slob-boss" and region == "arm_r" and bname == "Forearm_R" and co.z < meta["armpit_cut_z"]:
                # Keep oversized spiked club rigidly cohesive on Forearm_R
                bonus = 1.35
            w = bonus / ((d + eps) ** power)
            raw[bname] = w
            total += w

        if total > 1e-12:
            inv = 1.0 / total
            weights.append({k: val * inv for k, val in raw.items()})
        else:
            weights.append({"Pelvis": 1.0})

    adj: list[list[int]] = meta["adj"]

    def _regions_compatible(r_a: str, r_b: str) -> bool:
        if r_a == r_b:
            return True
        # Never bleed across opposite legs, opposite arms, arm <-> leg, or dorsal_pack <-> limbs/head!
        if r_a.startswith("leg_") and r_b.startswith("leg_"):
            return False
        if r_a.startswith("arm_") and r_b.startswith("arm_"):
            return False
        if (r_a.startswith("leg_") and r_b.startswith("arm_")) or (
            r_b.startswith("leg_") and r_a.startswith("arm_")
        ):
            return False
        if (r_a == "dorsal_pack" and r_b != "torso") or (
            r_b == "dorsal_pack" and r_a != "torso"
        ):
            return False
        if (r_a in ("head", "neck") and r_b.startswith("arm_")) or (
            r_b in ("head", "neck") and r_a.startswith("arm_")
        ):
            return False
        return True

    smooth_alpha = 0.36
    for _ in range(5):
        next_weights: list[dict[str, float]] = []
        for idx in range(n_verts):
            r_self = regions[idx]
            if r_self == "dorsal_pack" and len(allowed_sets[idx]) == 1:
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
                val = (1.0 - smooth_alpha) * weights[idx].get(k, 0.0) + smooth_alpha * (
                    accum.get(k, 0.0) * inv_n
                )
                if val > 1e-6:
                    merged[k] = val
                    total += val
            if total > 1e-12:
                inv_t = 1.0 / total
                next_weights.append({k: val * inv_t for k, val in merged.items()})
            else:
                next_weights.append(weights[idx])
        weights = next_weights

    # Write top-4 normalized vertex groups and assert 100% vertex coverage
    mesh_obj.vertex_groups.clear()
    vgroups = {name: mesh_obj.vertex_groups.new(name=name) for name, *_ in bones}
    for idx, wmap in enumerate(weights):
        top4 = sorted(wmap.items(), key=lambda kv: kv[1], reverse=True)[:4]
        total = sum(val for _, val in top4 if math.isfinite(val) and val > 0.0)
        if total <= 1e-12:
            vgroups["Pelvis"].add([idx], 1.0, "REPLACE")
            continue
        inv_t = 1.0 / total
        written = 0
        for bname, val in top4:
            if not math.isfinite(val) or val <= 0.0:
                continue
            norm_w = val * inv_t
            if norm_w > 1e-5:
                vgroups[bname].add([idx], norm_w, "REPLACE")
                written += 1
        if written == 0:
            vgroups["Pelvis"].add([idx], 1.0, "REPLACE")


# ---------------------------------------------------------------------------
# Armature Construction & 3-Clip NLA Animation Baker (Idle, Walk, Attack)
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
        # Guarantee exact mathematical loop seam: frame_end evaluates t=0.0 identical to frame 0
        t = 0.0 if (f == frame_end and clip_name in ("Idle", "Walk")) else (f / float(frame_end))
        pose_fn(arm_obj, f, t)

    # Push to muted NLA track so glTF exports all 3 named clips while REST pose stays clean A-pose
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


def _bake_character_animations(
    bpy: Any,
    arm_obj: Any,
    rig_profile: str,
    meta: dict[str, Any],
) -> None:
    bpy.context.scene.render.fps = 24
    H = meta["H"]
    arm_in = float(meta["arm_relax_in"])

    # Note on Blender bone local axes (align_roll to -Y forward):
    #   Pelvis/Spine/Chest/Neck/Head: +Y = world UP (+Z), +rx = lean forward, +ry = turn left, +rz = roll right
    #   Thigh/Shin/UpperArm/Forearm:  +Y = world DOWN (-Z), +rx = swing forward, -rx = bend knee/swing back
    #   UpperArm_L (+X): -rz tucks arm INWARD toward torso; +rz raises OUTWARD
    #   UpperArm_R (-X): +rz tucks arm INWARD toward torso; -rz raises OUTWARD

    # =========================================================================
    # 1. IDLE (48 frames / 2.0s seamless loop)
    # =========================================================================
    def pose_idle(arm: Any, f: int, t: float) -> None:
        p = math.tau * t
        s1 = math.sin(p)
        c1 = math.cos(p)

        if rig_profile == "commando":
            # Tactical standing readiness: subtle breathing, weapon-ready arms, alert head scan
            _kf(arm, "Pelvis", f, rot=(0.02 + 0.015 * s1, -0.08 + 0.02 * s1, 0.01 * c1), loc=(0.0, -0.008 * H + 0.006 * H * s1, 0.0))
            _kf(arm, "Spine", f, rot=(0.03 + 0.025 * s1, 0.04 - 0.015 * s1, 0.0))
            _kf(arm, "Chest", f, rot=(0.02 + 0.03 * s1, 0.06 + 0.02 * s1, 0.0))
            _kf(arm, "Neck", f, rot=(-0.02 - 0.02 * s1, 0.06 * s1, 0.0))
            _kf(arm, "Head", f, rot=(-0.02 - 0.015 * c1, 0.11 * math.sin(p - 0.3), 0.02 * s1))

            # Ready combat arms (right hand near trigger/hip ready, left hand supporting forward)
            _kf(arm, "UpperArm_L", f, rot=(0.24 + 0.03 * s1, 0.0, -arm_in - 0.04 + 0.02 * s1))
            _kf(arm, "Forearm_L", f, rot=(0.48 + 0.03 * s1, 0.0, 0.0))
            _kf(arm, "UpperArm_R", f, rot=(0.28 + 0.03 * c1, 0.0, +arm_in + 0.04 - 0.02 * c1))
            _kf(arm, "Forearm_R", f, rot=(0.52 + 0.03 * c1, 0.0, 0.0))

            # Slight combat knee bend keeping boots grounded
            _kf(arm, "Thigh_L", f, rot=(0.05 - 0.015 * s1, 0.0, 0.0))
            _kf(arm, "Shin_L", f, rot=(-0.08 + 0.015 * s1, 0.0, 0.0))
            _kf(arm, "Foot_L", f, rot=(0.02, 0.0, 0.0))
            _kf(arm, "Thigh_R", f, rot=(-0.02 - 0.015 * s1, 0.0, 0.0))
            _kf(arm, "Shin_R", f, rot=(-0.05 + 0.015 * s1, 0.0, 0.0))
            _kf(arm, "Foot_R", f, rot=(0.03, 0.0, 0.0))

        elif rig_profile == "sprinter":
            # Coiled feral twitchy breathing
            twitch = 0.06 * math.sin(3.0 * p)
            _kf(arm, "Pelvis", f, rot=(0.10 + 0.03 * s1, 0.03 * c1, 0.02 * s1), loc=(0.0, -0.018 * H + 0.010 * H * s1, 0.0))
            _kf(arm, "Spine", f, rot=(0.12 + 0.04 * s1, -0.03 * s1, 0.02 * c1))
            _kf(arm, "Chest", f, rot=(0.10 + 0.045 * s1, 0.04 * s1, -0.02 * c1))
            _kf(arm, "Neck", f, rot=(-0.14 - 0.03 * s1, 0.08 * s1 + twitch, 0.06 * c1))
            _kf(arm, "Head", f, rot=(-0.10 + 0.03 * c1, 0.12 * c1 + twitch, -0.05 * s1))

            _kf(arm, "UpperArm_L", f, rot=(0.36 + 0.08 * s1, 0.0, -arm_in + 0.04 * c1))
            _kf(arm, "Forearm_L", f, rot=(0.54 + 0.08 * s1, 0.0, 0.0))
            _kf(arm, "UpperArm_R", f, rot=(0.40 + 0.08 * c1, 0.0, +arm_in - 0.04 * s1))
            _kf(arm, "Forearm_R", f, rot=(0.58 + 0.08 * c1, 0.0, 0.0))

            _kf(arm, "Thigh_L", f, rot=(0.14 - 0.02 * s1, 0.0, 0.0))
            _kf(arm, "Shin_L", f, rot=(-0.22 + 0.02 * s1, 0.0, 0.0))
            _kf(arm, "Foot_L", f, rot=(0.05, 0.0, 0.0))
            _kf(arm, "Thigh_R", f, rot=(0.10 - 0.02 * s1, 0.0, 0.0))
            _kf(arm, "Shin_R", f, rot=(-0.18 + 0.02 * s1, 0.0, 0.0))
            _kf(arm, "Foot_R", f, rot=(0.05, 0.0, 0.0))

        elif rig_profile == "stalker":
            # Low hunched predatory breathing & slow creeping scan
            _kf(arm, "Pelvis", f, rot=(0.08 + 0.02 * s1, 0.03 * c1, 0.015 * s1), loc=(0.0, -0.014 * H + 0.008 * H * s1, 0.0))
            _kf(arm, "Spine", f, rot=(0.10 + 0.03 * s1, -0.02 * s1, 0.0))
            _kf(arm, "Chest", f, rot=(0.08 + 0.035 * s1, 0.03 * s1, 0.0))
            _kf(arm, "Neck", f, rot=(-0.10 - 0.02 * s1, 0.10 * s1, 0.02 * c1))
            _kf(arm, "Head", f, rot=(-0.08 + 0.02 * c1, 0.14 * math.sin(p - 0.4), -0.03 * s1))

            _kf(arm, "UpperArm_L", f, rot=(0.28 + 0.06 * s1, 0.0, -arm_in + 0.03 * s1))
            _kf(arm, "Forearm_L", f, rot=(0.44 + 0.06 * s1, 0.0, 0.0))
            _kf(arm, "UpperArm_R", f, rot=(0.34 + 0.06 * c1, 0.0, +arm_in - 0.03 * c1))
            _kf(arm, "Forearm_R", f, rot=(0.48 + 0.06 * c1, 0.0, 0.0))

            _kf(arm, "Thigh_L", f, rot=(0.10 - 0.015 * s1, 0.0, 0.0))
            _kf(arm, "Shin_L", f, rot=(-0.16 + 0.015 * s1, 0.0, 0.0))
            _kf(arm, "Foot_L", f, rot=(0.04, 0.0, 0.0))
            _kf(arm, "Thigh_R", f, rot=(0.08 - 0.015 * s1, 0.0, 0.0))
            _kf(arm, "Shin_R", f, rot=(-0.14 + 0.015 * s1, 0.0, 0.0))
            _kf(arm, "Foot_R", f, rot=(0.04, 0.0, 0.0))

        elif rig_profile == "nuker":
            # Bloated volatile hunched stance: heavy labored chest heave, asymmetrical forward claw arms, bent knees
            _kf(arm, "Pelvis", f, rot=(0.06 + 0.025 * s1, 0.09 + 0.03 * s1, -0.04 + 0.025 * c1), loc=(0.0, -0.022 * H + 0.010 * H * s1, 0.0))
            _kf(arm, "Spine", f, rot=(0.14 + 0.05 * s1, -0.06 - 0.025 * s1, 0.04 - 0.02 * c1))
            _kf(arm, "Chest", f, rot=(0.14 + 0.065 * s1, -0.08 + 0.04 * s1, 0.05 - 0.02 * c1))
            _kf(arm, "Neck", f, rot=(-0.13 - 0.03 * s1, 0.06 + 0.06 * s1, -0.09 + 0.03 * c1))
            _kf(arm, "Head", f, rot=(-0.12 + 0.03 * c1, 0.08 + 0.10 * math.sin(p - 0.35), -0.08 + 0.03 * s1))

            # Left arm clutched higher/forward clearing swollen chest; right arm hung lower & clawed forward
            _kf(arm, "UpperArm_L", f, rot=(0.68 + 0.08 * s1, 0.08, -arm_in + 0.02 + 0.04 * s1))
            _kf(arm, "Forearm_L", f, rot=(0.90 + 0.09 * s1, 0.0, 0.0))
            _kf(arm, "UpperArm_R", f, rot=(0.42 + 0.07 * c1, -0.05, +arm_in - 0.02 - 0.04 * c1))
            _kf(arm, "Forearm_R", f, rot=(0.68 + 0.08 * c1, 0.0, 0.0))

            # Grounded asymmetrical knee bend (left slightly forward, right braced)
            _kf(arm, "Thigh_L", f, rot=(0.24 - 0.02 * s1, 0.0, -0.03))
            _kf(arm, "Shin_L", f, rot=(-0.38 + 0.02 * s1, 0.0, 0.0))
            _kf(arm, "Foot_L", f, rot=(0.14, 0.0, 0.0))
            _kf(arm, "Thigh_R", f, rot=(0.14 - 0.02 * s1, 0.0, 0.03))
            _kf(arm, "Shin_R", f, rot=(-0.30 + 0.02 * s1, 0.0, 0.0))
            _kf(arm, "Foot_R", f, rot=(0.16, 0.0, 0.0))

        elif rig_profile == "goon":
            # Hulking crystal-brute gorilla hunch: deep forward lean, cocked asymmetrical brawling arms, coiled knees
            _kf(arm, "Pelvis", f, rot=(0.08 + 0.025 * s1, -0.11 + 0.03 * s1, 0.04 + 0.02 * c1), loc=(0.0, -0.026 * H + 0.010 * H * s1, 0.0))
            _kf(arm, "Spine", f, rot=(0.16 + 0.045 * s1, 0.08 - 0.025 * s1, -0.035 - 0.015 * c1))
            _kf(arm, "Chest", f, rot=(0.16 + 0.055 * s1, 0.10 + 0.04 * s1, -0.04 - 0.02 * c1))
            _kf(arm, "Neck", f, rot=(-0.15 - 0.03 * s1, -0.06 + 0.06 * s1, 0.07 + 0.025 * c1))
            _kf(arm, "Head", f, rot=(-0.16 + 0.025 * c1, -0.08 + 0.10 * math.sin(p - 0.35), 0.06 + 0.03 * s1))

            # Left spiked forearm cocked forward-high; right heavy fist hung lower & coiled cleanly outside hip
            _kf(arm, "UpperArm_L", f, rot=(0.64 + 0.08 * s1, 0.12, -arm_in - 0.08 + 0.04 * s1))
            _kf(arm, "Forearm_L", f, rot=(0.94 + 0.08 * s1, 0.0, 0.0))
            _kf(arm, "UpperArm_R", f, rot=(0.46 + 0.07 * c1, -0.08, +arm_in + 0.04 - 0.04 * c1))
            _kf(arm, "Forearm_R", f, rot=(0.72 + 0.08 * c1, 0.0, 0.0))

            # Wide coiled brute stance keeping heavy boots planted
            _kf(arm, "Thigh_L", f, rot=(0.28 - 0.02 * s1, 0.0, -0.03))
            _kf(arm, "Shin_L", f, rot=(-0.44 + 0.02 * s1, 0.0, 0.0))
            _kf(arm, "Foot_L", f, rot=(0.16, 0.0, 0.0))
            _kf(arm, "Thigh_R", f, rot=(0.16 - 0.02 * s1, 0.0, 0.03))
            _kf(arm, "Shin_R", f, rot=(-0.34 + 0.02 * s1, 0.0, 0.0))
            _kf(arm, "Foot_R", f, rot=(0.18, 0.0, 0.0))

        elif rig_profile == "slob-boss":
            # Towering hunched abomination: heavy shoulders canted by club weight, braced left claw, coiled stance
            _kf(arm, "Pelvis", f, rot=(0.07 + 0.025 * s1, -0.12 + 0.035 * s1, 0.045 + 0.025 * c1), loc=(0.0, -0.028 * H + 0.010 * H * s1, 0.0))
            _kf(arm, "Spine", f, rot=(0.15 + 0.045 * s1, 0.09 - 0.03 * s1, -0.04 - 0.02 * c1))
            _kf(arm, "Chest", f, rot=(0.16 + 0.055 * s1, 0.11 + 0.05 * s1, -0.05 - 0.02 * c1))
            _kf(arm, "Neck", f, rot=(-0.14 - 0.025 * s1, -0.07 + 0.07 * s1, 0.08 + 0.025 * c1))
            _kf(arm, "Head", f, rot=(-0.15 + 0.025 * c1, -0.08 + 0.11 * math.sin(p - 0.4), 0.07 + 0.03 * s1))

            # Heavy spiked right club hangs weighted forward/low-cocked clear of torso; massive left claw braced forward
            _kf(arm, "UpperArm_R", f, rot=(0.44 + 0.08 * s1, -0.04, +arm_in + 0.12 - 0.04 * s1))
            _kf(arm, "Forearm_R", f, rot=(0.68 + 0.08 * s1, 0.0, 0.0))
            _kf(arm, "UpperArm_L", f, rot=(0.64 + 0.07 * c1, 0.10, -arm_in - 0.10 + 0.04 * c1))
            _kf(arm, "Forearm_L", f, rot=(0.94 + 0.08 * c1, 0.0, 0.0))

            # Heavy asymmetrical braced stance with both soles grounded
            _kf(arm, "Thigh_L", f, rot=(0.26 - 0.02 * s1, 0.0, -0.03))
            _kf(arm, "Shin_L", f, rot=(-0.40 + 0.02 * s1, 0.0, 0.0))
            _kf(arm, "Foot_L", f, rot=(0.15, 0.0, 0.0))
            _kf(arm, "Thigh_R", f, rot=(0.14 - 0.02 * s1, 0.0, 0.03))
            _kf(arm, "Shin_R", f, rot=(-0.30 + 0.02 * s1, 0.0, 0.0))
            _kf(arm, "Foot_R", f, rot=(0.16, 0.0, 0.0))

        elif rig_profile == "roamer":
            # Hunched asymmetric undead stance: slumped torso, cocked skull, reaching right claw, dangling left arm
            _kf(arm, "Pelvis", f, rot=(0.07 + 0.02 * s1, -0.10 + 0.03 * s1, 0.045 + 0.025 * c1), loc=(0.0, -0.024 * H + 0.007 * H * s1, 0.0))
            _kf(arm, "Spine", f, rot=(0.16 + 0.04 * s1, 0.07 - 0.025 * s1, -0.04 + 0.02 * c1))
            _kf(arm, "Chest", f, rot=(0.16 + 0.05 * s1, 0.09 + 0.035 * s1, -0.05 - 0.025 * c1))
            _kf(arm, "Neck", f, rot=(-0.14 - 0.03 * s1, -0.05 + 0.07 * s1, 0.11 + 0.04 * c1))
            _kf(arm, "Head", f, rot=(-0.13 + 0.03 * c1, -0.06 + 0.11 * math.sin(p - 0.35), 0.10 - 0.04 * s1))

            # Left arm hung lower/clawed forward; right arm raised & cocked asymmetrically forward
            _kf(arm, "UpperArm_L", f, rot=(0.48 + 0.07 * s1, 0.10, -arm_in - 0.04 + 0.03 * s1))
            _kf(arm, "Forearm_L", f, rot=(0.74 + 0.08 * s1, 0.0, 0.0))
            _kf(arm, "UpperArm_R", f, rot=(0.80 + 0.08 * c1, -0.10, +arm_in + 0.03 - 0.03 * c1))
            _kf(arm, "Forearm_R", f, rot=(0.96 + 0.09 * c1, 0.0, 0.0))

            # Grounded staggered undead knee bend
            _kf(arm, "Thigh_L", f, rot=(0.28 - 0.02 * s1, 0.0, -0.03))
            _kf(arm, "Shin_L", f, rot=(-0.44 + 0.025 * s1, 0.0, 0.0))
            _kf(arm, "Foot_L", f, rot=(0.16, 0.0, 0.0))
            _kf(arm, "Thigh_R", f, rot=(0.14 - 0.02 * s1, 0.0, 0.03))
            _kf(arm, "Shin_R", f, rot=(-0.32 + 0.02 * s1, 0.0, 0.0))
            _kf(arm, "Foot_R", f, rot=(0.18, 0.0, 0.0))

        else:  # skunk: hunched necrotic breathing sway & twitching arms
            _kf(arm, "Pelvis", f, rot=(0.05 + 0.02 * s1, 0.03 * s1, 0.02 * c1), loc=(0.0, -0.008 * H + 0.007 * H * s1, 0.0))
            _kf(arm, "Spine", f, rot=(0.07 + 0.035 * s1, -0.02 * s1, 0.02 * c1))
            _kf(arm, "Chest", f, rot=(0.07 + 0.04 * s1, 0.03 * s1, -0.02 * c1))
            _kf(arm, "Neck", f, rot=(-0.06 - 0.025 * s1, 0.07 * s1, 0.05 * c1))
            _kf(arm, "Head", f, rot=(-0.05 + 0.025 * c1, 0.10 * math.sin(p - 0.35), -0.04 * s1))

            # Asymmetrical undead hanging reach
            _kf(arm, "UpperArm_L", f, rot=(0.34 + 0.06 * s1, 0.0, -arm_in + 0.03 * s1))
            _kf(arm, "Forearm_L", f, rot=(0.38 + 0.06 * s1, 0.0, 0.0))
            _kf(arm, "UpperArm_R", f, rot=(0.44 + 0.06 * c1, 0.0, +arm_in - 0.03 * c1))
            _kf(arm, "Forearm_R", f, rot=(0.42 + 0.06 * c1, 0.0, 0.0))

            _kf(arm, "Thigh_L", f, rot=(0.06 - 0.015 * s1, 0.0, 0.0))
            _kf(arm, "Shin_L", f, rot=(-0.10 + 0.015 * s1, 0.0, 0.0))
            _kf(arm, "Foot_L", f, rot=(0.03, 0.0, 0.0))
            _kf(arm, "Thigh_R", f, rot=(0.04 - 0.015 * s1, 0.0, 0.0))
            _kf(arm, "Shin_R", f, rot=(-0.08 + 0.015 * s1, 0.0, 0.0))
            _kf(arm, "Foot_R", f, rot=(0.02, 0.0, 0.0))

    # =========================================================================
    # 2. WALK (24f / 1.0s seamless loop; 28f / 1.17s for slob-boss)
    # =========================================================================
    def pose_walk(arm: Any, f: int, t: float) -> None:
        p = math.tau * t

        if rig_profile == "commando":
            # Crisp military jog/run: strong stride, knee drive, pumping bent arms
            amp_th = 0.56
            amp_sh = 0.72
            lean = 0.10
            twist = 0.12
            dip_frac = 0.022
            th_l = amp_th * math.sin(p) + 0.08
            th_r = amp_th * math.sin(p + math.pi) + 0.08
            sh_l = -amp_sh * max(0.0, math.cos(p - 0.32)) - 0.06
            sh_r = -amp_sh * max(0.0, math.cos(p + math.pi - 0.32)) - 0.06
            ft_l = -0.50 * (th_l + sh_l)
            ft_r = -0.50 * (th_r + sh_r)

            pelvis_drop = -dip_frac * H * (1.0 - math.cos(2.0 * p)) * 0.5 - 0.008 * H
            hip_roll = 0.05 * math.sin(p)
            hip_yaw = -twist * 0.65 * math.sin(p)

            _kf(arm, "Pelvis", f, rot=(lean * 0.4 + 0.025 * math.cos(2.0 * p), hip_yaw, hip_roll), loc=(0.0, pelvis_drop, 0.0))
            _kf(arm, "Spine", f, rot=(lean * 0.4, twist * 0.75 * math.sin(p), -hip_roll * 0.5))
            _kf(arm, "Chest", f, rot=(lean * 0.3, twist * 0.85 * math.sin(p), -hip_roll * 0.4))
            _kf(arm, "Neck", f, rot=(-lean * 0.5, -twist * 0.55 * math.sin(p), 0.0))
            _kf(arm, "Head", f, rot=(-lean * 0.4, -twist * 0.45 * math.sin(p), 0.0))

            _kf(arm, "Thigh_L", f, rot=(th_l, 0.0, 0.0))
            _kf(arm, "Shin_L", f, rot=(sh_l, 0.0, 0.0))
            _kf(arm, "Foot_L", f, rot=(ft_l, 0.0, 0.0))
            _kf(arm, "Thigh_R", f, rot=(th_r, 0.0, 0.0))
            _kf(arm, "Shin_R", f, rot=(sh_r, 0.0, 0.0))
            _kf(arm, "Foot_R", f, rot=(ft_r, 0.0, 0.0))

            # Athletic pumping arms (crisp military jog, opposite leg phase)
            _kf(arm, "UpperArm_L", f, rot=(0.18 - 0.46 * math.sin(p), 0.0, -arm_in - 0.04))
            _kf(arm, "Forearm_L", f, rot=(0.52 + 0.18 * max(0.0, -math.sin(p)), 0.0, 0.0))
            _kf(arm, "UpperArm_R", f, rot=(0.18 + 0.46 * math.sin(p), 0.0, +arm_in + 0.04))
            _kf(arm, "Forearm_R", f, rot=(0.52 + 0.18 * max(0.0, math.sin(p)), 0.0, 0.0))

        elif rig_profile == "sprinter":
            # Aggressive hunched feral sprint
            amp_th = 0.62
            amp_sh = 0.80
            lean = 0.22
            twist = 0.16
            dip_frac = 0.026
            th_l = amp_th * math.sin(p) + 0.14
            th_r = amp_th * math.sin(p + math.pi) + 0.14
            sh_l = -amp_sh * max(0.0, math.cos(p - 0.30)) - 0.12
            sh_r = -amp_sh * max(0.0, math.cos(p + math.pi - 0.30)) - 0.12
            ft_l = -0.46 * (th_l + sh_l)
            ft_r = -0.46 * (th_r + sh_r)

            pelvis_drop = -dip_frac * H * (1.0 - math.cos(2.0 * p)) * 0.5 - 0.015 * H
            hip_roll = 0.07 * math.sin(p)
            hip_yaw = -twist * 0.65 * math.sin(p)

            _kf(arm, "Pelvis", f, rot=(lean * 0.35 + 0.03 * math.cos(2.0 * p), hip_yaw, hip_roll), loc=(0.0, pelvis_drop, 0.0))
            _kf(arm, "Spine", f, rot=(lean * 0.45, twist * 0.80 * math.sin(p), -hip_roll * 0.45))
            _kf(arm, "Chest", f, rot=(lean * 0.35, twist * 0.90 * math.sin(p), -hip_roll * 0.35))
            _kf(arm, "Neck", f, rot=(-lean * 0.55, -twist * 0.55 * math.sin(p), 0.0))
            _kf(arm, "Head", f, rot=(-lean * 0.45, -twist * 0.45 * math.sin(p), 0.0))

            _kf(arm, "Thigh_L", f, rot=(th_l, 0.0, 0.0))
            _kf(arm, "Shin_L", f, rot=(sh_l, 0.0, 0.0))
            _kf(arm, "Foot_L", f, rot=(ft_l, 0.0, 0.0))
            _kf(arm, "Thigh_R", f, rot=(th_r, 0.0, 0.0))
            _kf(arm, "Shin_R", f, rot=(sh_r, 0.0, 0.0))
            _kf(arm, "Foot_R", f, rot=(ft_r, 0.0, 0.0))

            # Frantic clawing sprint arms
            _kf(arm, "UpperArm_L", f, rot=(0.56 - 0.54 * math.sin(p), 0.0, -arm_in + 0.04))
            _kf(arm, "Forearm_L", f, rot=(0.58 + 0.24 * max(0.0, -math.sin(p)), 0.0, 0.0))
            _kf(arm, "UpperArm_R", f, rot=(0.56 + 0.54 * math.sin(p), 0.0, +arm_in - 0.04))
            _kf(arm, "Forearm_R", f, rot=(0.58 + 0.24 * max(0.0, math.sin(p)), 0.0, 0.0))

        elif rig_profile == "stalker":
            # Crouched predatory prowl — slightly capped thigh swing so poncho cloth never tears!
            amp_th = 0.40
            amp_sh = 0.56
            lean = 0.18
            twist = 0.10
            dip_frac = 0.018
            th_l = amp_th * math.sin(p) + 0.10
            th_r = amp_th * math.sin(p + math.pi) + 0.10
            sh_l = -amp_sh * max(0.0, math.cos(p - 0.34)) - 0.10
            sh_r = -amp_sh * max(0.0, math.cos(p + math.pi - 0.34)) - 0.10
            ft_l = -0.50 * (th_l + sh_l)
            ft_r = -0.50 * (th_r + sh_r)

            pelvis_drop = -dip_frac * H * (1.0 - math.cos(2.0 * p)) * 0.5 - 0.014 * H
            hip_roll = 0.04 * math.sin(p)
            hip_yaw = -twist * 0.55 * math.sin(p)

            _kf(arm, "Pelvis", f, rot=(lean * 0.35 + 0.02 * math.cos(2.0 * p), hip_yaw, hip_roll), loc=(0.0, pelvis_drop, 0.0))
            _kf(arm, "Spine", f, rot=(lean * 0.45, twist * 0.65 * math.sin(p), -hip_roll * 0.45))
            _kf(arm, "Chest", f, rot=(lean * 0.30, twist * 0.75 * math.sin(p), -hip_roll * 0.35))
            _kf(arm, "Neck", f, rot=(-lean * 0.55, -twist * 0.50 * math.sin(p), 0.0))
            _kf(arm, "Head", f, rot=(-lean * 0.45, -twist * 0.40 * math.sin(p), 0.0))

            _kf(arm, "Thigh_L", f, rot=(th_l, 0.0, 0.0))
            _kf(arm, "Shin_L", f, rot=(sh_l, 0.0, 0.0))
            _kf(arm, "Foot_L", f, rot=(ft_l, 0.0, 0.0))
            _kf(arm, "Thigh_R", f, rot=(th_r, 0.0, 0.0))
            _kf(arm, "Shin_R", f, rot=(sh_r, 0.0, 0.0))
            _kf(arm, "Foot_R", f, rot=(ft_r, 0.0, 0.0))

            _kf(arm, "UpperArm_L", f, rot=(0.38 - 0.34 * math.sin(p), 0.0, -arm_in + 0.03))
            _kf(arm, "Forearm_L", f, rot=(0.48 + 0.16 * max(0.0, -math.sin(p)), 0.0, 0.0))
            _kf(arm, "UpperArm_R", f, rot=(0.42 + 0.34 * math.sin(p), 0.0, +arm_in - 0.03))
            _kf(arm, "Forearm_R", f, rot=(0.50 + 0.16 * max(0.0, math.sin(p)), 0.0, 0.0))

        elif rig_profile in ("nuker", "goon"):
            # Heavy lumbering stomp with rolling brute shoulders
            amp_th = 0.42 if rig_profile == "nuker" else 0.40
            amp_sh = 0.52
            lean = 0.10
            twist = 0.12
            dip_frac = 0.018
            th_l = amp_th * math.sin(p) + 0.06
            th_r = amp_th * math.sin(p + math.pi) + 0.06
            sh_l = -amp_sh * max(0.0, math.cos(p - 0.35)) - 0.04
            sh_r = -amp_sh * max(0.0, math.cos(p + math.pi - 0.35)) - 0.04
            ft_l = -0.50 * (th_l + sh_l)
            ft_r = -0.50 * (th_r + sh_r)

            pelvis_drop = -dip_frac * H * (1.0 - math.cos(2.0 * p)) * 0.5 - 0.008 * H
            hip_roll = 0.075 * math.sin(p)
            hip_yaw = -twist * 0.60 * math.sin(p)

            _kf(arm, "Pelvis", f, rot=(lean * 0.35 + 0.025 * math.cos(2.0 * p), hip_yaw, hip_roll), loc=(0.0, pelvis_drop, 0.0))
            _kf(arm, "Spine", f, rot=(lean * 0.40, twist * 0.70 * math.sin(p), -hip_roll * 0.35))
            _kf(arm, "Chest", f, rot=(lean * 0.30, twist * 0.80 * math.sin(p), -hip_roll * 0.25))
            _kf(arm, "Neck", f, rot=(-lean * 0.45, -twist * 0.50 * math.sin(p), 0.0))
            _kf(arm, "Head", f, rot=(-lean * 0.35, -twist * 0.40 * math.sin(p), 0.0))

            _kf(arm, "Thigh_L", f, rot=(th_l, 0.0, 0.0))
            _kf(arm, "Shin_L", f, rot=(sh_l, 0.0, 0.0))
            _kf(arm, "Foot_L", f, rot=(ft_l, 0.0, 0.0))
            _kf(arm, "Thigh_R", f, rot=(th_r, 0.0, 0.0))
            _kf(arm, "Shin_R", f, rot=(sh_r, 0.0, 0.0))
            _kf(arm, "Foot_R", f, rot=(ft_r, 0.0, 0.0))

            # Heavy reaching brute arms
            _kf(arm, "UpperArm_L", f, rot=(0.36 - 0.34 * math.sin(p), 0.0, -arm_in + 0.06))
            _kf(arm, "Forearm_L", f, rot=(0.34 + 0.16 * max(0.0, -math.sin(p)), 0.0, 0.0))
            _kf(arm, "UpperArm_R", f, rot=(0.40 + 0.34 * math.sin(p), 0.0, +arm_in - 0.06))
            _kf(arm, "Forearm_R", f, rot=(0.36 + 0.16 * max(0.0, math.sin(p)), 0.0, 0.0))

        elif rig_profile == "slob-boss":
            # Earth-shaking asymmetrical loping hulk stride
            amp_th = 0.36
            amp_sh = 0.46
            lean = 0.09
            twist = 0.13
            dip_frac = 0.018
            th_l = amp_th * math.sin(p) + 0.05
            th_r = amp_th * math.sin(p + math.pi) + 0.05
            sh_l = -amp_sh * max(0.0, math.cos(p - 0.35)) - 0.04
            sh_r = -amp_sh * max(0.0, math.cos(p + math.pi - 0.35)) - 0.04
            ft_l = -0.50 * (th_l + sh_l)
            ft_r = -0.50 * (th_r + sh_r)

            pelvis_drop = -dip_frac * H * (1.0 - math.cos(2.0 * p)) * 0.5 - 0.008 * H
            hip_roll = 0.08 * math.sin(p)
            hip_yaw = -twist * 0.55 * math.sin(p)

            _kf(arm, "Pelvis", f, rot=(lean * 0.35 + 0.025 * math.cos(2.0 * p), hip_yaw, hip_roll), loc=(0.0, pelvis_drop, 0.0))
            _kf(arm, "Spine", f, rot=(lean * 0.40, twist * 0.70 * math.sin(p), -hip_roll * 0.35))
            _kf(arm, "Chest", f, rot=(lean * 0.30, twist * 0.80 * math.sin(p), -hip_roll * 0.25))
            _kf(arm, "Neck", f, rot=(-lean * 0.45, -twist * 0.50 * math.sin(p), 0.0))
            _kf(arm, "Head", f, rot=(-lean * 0.35, -twist * 0.40 * math.sin(p), 0.0))

            _kf(arm, "Thigh_L", f, rot=(th_l, 0.0, 0.0))
            _kf(arm, "Shin_L", f, rot=(sh_l, 0.0, 0.0))
            _kf(arm, "Foot_L", f, rot=(ft_l, 0.0, 0.0))
            _kf(arm, "Thigh_R", f, rot=(th_r, 0.0, 0.0))
            _kf(arm, "Shin_R", f, rot=(sh_r, 0.0, 0.0))
            _kf(arm, "Foot_R", f, rot=(ft_r, 0.0, 0.0))

            # Heavy spiked right club swings deliberately; giant left claw counter-swings
            _kf(arm, "UpperArm_R", f, rot=(0.24 + 0.32 * math.sin(p), 0.0, +arm_in - 0.05))
            _kf(arm, "Forearm_R", f, rot=(0.28 + 0.14 * max(0.0, math.sin(p)), 0.0, 0.0))
            _kf(arm, "UpperArm_L", f, rot=(0.28 - 0.36 * math.sin(p), 0.0, -arm_in + 0.05))
            _kf(arm, "Forearm_L", f, rot=(0.34 + 0.16 * max(0.0, -math.sin(p)), 0.0, 0.0))

        else:  # roamer & skunk: shambling asymmetrical undead gait with forward-reaching arms
            amp_th = 0.46 if rig_profile == "roamer" else 0.42
            amp_sh = 0.56 if rig_profile == "roamer" else 0.50
            lean = 0.15 if rig_profile == "roamer" else 0.11
            twist = 0.11
            dip_frac = 0.019
            # Subtle undead limp asymmetry (right leg drags slightly behind left stride)
            th_l = amp_th * math.sin(p) + 0.06
            th_r = (amp_th * 0.88) * math.sin(p + math.pi - 0.15) + 0.04
            sh_l = -amp_sh * max(0.0, math.cos(p - 0.34)) - 0.05
            sh_r = -(amp_sh * 0.85) * max(0.0, math.cos(p + math.pi - 0.45)) - 0.04
            ft_l = -0.50 * (th_l + sh_l)
            ft_r = -0.50 * (th_r + sh_r)

            pelvis_drop = -dip_frac * H * (1.0 - math.cos(2.0 * p)) * 0.5 - 0.008 * H
            hip_roll = 0.075 * math.sin(p) + 0.025
            hip_yaw = -twist * 0.60 * math.sin(p)

            _kf(arm, "Pelvis", f, rot=(lean * 0.35 + 0.025 * math.cos(2.0 * p), hip_yaw, hip_roll), loc=(0.0, pelvis_drop, 0.0))
            _kf(arm, "Spine", f, rot=(lean * 0.45, twist * 0.70 * math.sin(p), -hip_roll * 0.35))
            _kf(arm, "Chest", f, rot=(lean * 0.35, twist * 0.80 * math.sin(p), -hip_roll * 0.30))
            _kf(arm, "Neck", f, rot=(-lean * 0.45, -twist * 0.45 * math.sin(p), 0.06 * math.cos(p)))
            _kf(arm, "Head", f, rot=(-lean * 0.35, -twist * 0.40 * math.sin(p), -0.05 * math.sin(p)))

            _kf(arm, "Thigh_L", f, rot=(th_l, 0.0, 0.0))
            _kf(arm, "Shin_L", f, rot=(sh_l, 0.0, 0.0))
            _kf(arm, "Foot_L", f, rot=(ft_l, 0.0, 0.0))
            _kf(arm, "Thigh_R", f, rot=(th_r, 0.0, 0.0))
            _kf(arm, "Shin_R", f, rot=(sh_r, 0.0, 0.0))
            _kf(arm, "Foot_R", f, rot=(ft_r, 0.0, 0.0))

            # Asymmetrical undead reaching arms (one higher reaching forward, one swinging)
            _kf(arm, "UpperArm_L", f, rot=(0.68 - 0.24 * math.sin(p), 0.0, -arm_in + 0.03))
            _kf(arm, "Forearm_L", f, rot=(0.34 + 0.14 * math.cos(p), 0.0, 0.0))
            _kf(arm, "UpperArm_R", f, rot=(0.82 + 0.26 * math.sin(p), 0.0, +arm_in - 0.03))
            _kf(arm, "Forearm_R", f, rot=(0.28 - 0.12 * math.cos(p), 0.0, 0.0))

    # =========================================================================
    # 3. ATTACK (20f / 0.83s; 24f / 1.0s for slob-boss)
    # =========================================================================
    def pose_attack(arm: Any, f: int, t: float) -> None:
        wind = _smooth_bell(t, 0.0, 0.42)
        strike = _smooth_bell(t, 0.28, 0.78)
        recoil = _smooth_bell(t, 0.66, 1.0)
        base = _clamp(1.0 - wind - strike, 0.0, 1.0)

        if rig_profile == "commando":
            # Snappy raised rifle-aiming combat stance with rhythmic 2-burst firing recoil!
            stance = 1.0  # Held tactical firing stance across clip (seamless if looped while firing!)
            kick = _smooth_bell(t, 0.08, 0.36) + _smooth_bell(t, 0.50, 0.82)

            _kf(
                arm,
                "Pelvis",
                f,
                rot=(0.06 * stance - 0.03 * kick, -0.18 * stance, 0.02 * stance),
                loc=(0.0, -0.016 * H * stance, 0.0),
            )
            _kf(arm, "Spine", f, rot=(0.05 * stance - 0.05 * kick, 0.08 * stance, 0.0))
            _kf(arm, "Chest", f, rot=(0.04 * stance - 0.08 * kick, 0.14 * stance - 0.05 * kick, 0.0))
            _kf(arm, "Neck", f, rot=(-0.06 * stance + 0.05 * kick, -0.04 * stance, 0.0))
            _kf(arm, "Head", f, rot=(-0.05 * stance + 0.06 * kick, -0.02 * stance, -0.04 * stance))

            # Raised rifle-aiming arms: horizontal chest/shoulder aim line (~88° total) + crisp recoil kicks
            _kf(arm, "UpperArm_R", f, rot=(0.68 + 0.12 * kick, 0.0, +arm_in + 0.10))
            _kf(arm, "Forearm_R", f, rot=(0.86 + 0.08 * kick, 0.0, 0.0))
            _kf(arm, "UpperArm_L", f, rot=(0.94 + 0.10 * kick, 0.0, -arm_in - 0.18))
            _kf(arm, "Forearm_L", f, rot=(0.58 + 0.06 * kick, 0.0, 0.0))

            # Grounded staggered tactical shooting stance
            _kf(arm, "Thigh_L", f, rot=(0.24, 0.0, 0.0))
            _kf(arm, "Shin_L", f, rot=(-0.32, 0.0, 0.0))
            _kf(arm, "Foot_L", f, rot=(0.06, 0.0, 0.0))
            _kf(arm, "Thigh_R", f, rot=(-0.14, 0.0, 0.0))
            _kf(arm, "Shin_R", f, rot=(-0.12, 0.0, 0.0))
            _kf(arm, "Foot_R", f, rot=(0.14, 0.0, 0.0))

        elif rig_profile == "goon":
            # Two-arm overhead Hulk ground-slam cleave from persistent hunched gorilla combat stance!
            _kf(
                arm,
                "Pelvis",
                f,
                rot=(0.08 * base - 0.08 * wind + 0.22 * strike, -0.11 * base, 0.04 * base),
                loc=(0.0, (-0.026 * base - 0.010 * wind - 0.044 * strike) * H, 0.0),
            )
            _kf(
                arm,
                "Spine",
                f,
                rot=(0.16 * base - 0.10 * wind + 0.28 * strike - 0.04 * recoil, 0.08 * base, -0.035 * base),
            )
            _kf(
                arm,
                "Chest",
                f,
                rot=(0.16 * base - 0.12 * wind + 0.30 * strike - 0.04 * recoil, 0.10 * base, -0.04 * base),
            )
            _kf(arm, "Neck", f, rot=(-0.15 * base - 0.12 * wind + 0.06 * strike, -0.06 * base, 0.07 * base))
            _kf(arm, "Head", f, rot=(-0.16 * base - 0.12 * wind + 0.04 * strike, -0.08 * base, 0.06 * base))

            # Both massive crystal arms cocked in hunched stance -> hoist overhead -> slam down violently!
            _kf(
                arm,
                "UpperArm_L",
                f,
                rot=(0.64 * base + 2.35 * wind + 0.65 * strike, 0.12 * base, -arm_in - 0.08 * base + 0.36 * wind - 0.14 * strike),
            )
            _kf(arm, "Forearm_L", f, rot=(0.94 * base + 0.48 * wind + 0.52 * strike, 0.0, 0.0))
            _kf(
                arm,
                "UpperArm_R",
                f,
                rot=(0.46 * base + 2.35 * wind + 0.65 * strike, -0.08 * base, +arm_in + 0.04 * base - 0.36 * wind + 0.14 * strike),
            )
            _kf(arm, "Forearm_R", f, rot=(0.72 * base + 0.48 * wind + 0.52 * strike, 0.0, 0.0))

            # Persistent coiled brute legs deepening into the ground slam
            _kf(arm, "Thigh_L", f, rot=(0.28 + 0.16 * strike - 0.06 * wind, 0.0, -0.03))
            _kf(arm, "Shin_L", f, rot=(-0.44 - 0.22 * strike + 0.10 * wind, 0.0, 0.0))
            _kf(arm, "Foot_L", f, rot=(0.16 + 0.06 * strike, 0.0, 0.0))
            _kf(arm, "Thigh_R", f, rot=(0.16 + 0.12 * strike - 0.04 * wind, 0.0, 0.03))
            _kf(arm, "Shin_R", f, rot=(-0.34 - 0.18 * strike + 0.08 * wind, 0.0, 0.0))
            _kf(arm, "Foot_R", f, rot=(0.18 + 0.06 * strike, 0.0, 0.0))

        elif rig_profile == "slob-boss":
            # Massive overhead spiked-club smash & roar from persistent hunched abomination stance!
            _kf(
                arm,
                "Pelvis",
                f,
                rot=(
                    0.07 * base - 0.08 * wind + 0.20 * strike,
                    -0.12 * base - 0.24 * wind + 0.30 * strike,
                    0.045 * base,
                ),
                loc=(0.0, (-0.028 * base - 0.012 * wind - 0.042 * strike) * H, 0.0),
            )
            _kf(
                arm,
                "Spine",
                f,
                rot=(0.15 * base - 0.10 * wind + 0.24 * strike, 0.09 * base - 0.22 * wind + 0.28 * strike, -0.04 * base),
            )
            _kf(
                arm,
                "Chest",
                f,
                rot=(0.16 * base - 0.12 * wind + 0.26 * strike, 0.11 * base - 0.26 * wind + 0.32 * strike, -0.05 * base),
            )
            _kf(
                arm,
                "Neck",
                f,
                rot=(-0.14 * base - 0.18 * wind + 0.08 * strike, -0.07 * base + 0.16 * wind - 0.14 * strike, 0.08 * base),
            )
            _kf(
                arm,
                "Head",
                f,
                rot=(-0.15 * base - 0.20 * wind + 0.10 * strike, -0.08 * base + 0.16 * wind - 0.14 * strike, 0.07 * base),
            )

            # Giant right spiked club hoists high overhead-right, smashes downward & across!
            _kf(
                arm,
                "UpperArm_R",
                f,
                rot=(
                    0.44 * base + 1.95 * wind + 0.56 * strike - 0.06 * recoil,
                    -0.04 * base,
                    +arm_in + 0.12 * base - 0.34 * wind + 0.28 * strike,
                ),
            )
            _kf(arm, "Forearm_R", f, rot=(0.68 * base + 0.52 * wind + 0.46 * strike, 0.0, 0.0))
            # Giant left claw stays braced in hunched base, swings back for counterweight on slam
            _kf(
                arm,
                "UpperArm_L",
                f,
                rot=(
                    0.64 * base + 0.68 * wind - 0.22 * strike + 0.12 * recoil,
                    0.10 * base,
                    -arm_in - 0.10 * base + 0.24 * wind,
                ),
            )
            _kf(arm, "Forearm_L", f, rot=(0.94 * base + 0.54 * wind + 0.48 * strike, 0.0, 0.0))

            # Persistent braced heavy stance with both soles grounded
            _kf(arm, "Thigh_L", f, rot=(0.26 + 0.16 * strike - 0.04 * wind, 0.0, -0.03))
            _kf(arm, "Shin_L", f, rot=(-0.40 - 0.20 * strike + 0.06 * wind, 0.0, 0.0))
            _kf(arm, "Foot_L", f, rot=(0.15 + 0.06 * strike, 0.0, 0.0))
            _kf(arm, "Thigh_R", f, rot=(0.14 - 0.12 * strike + 0.04 * wind, 0.0, 0.03))
            _kf(arm, "Shin_R", f, rot=(-0.30 - 0.12 * wind, 0.0, 0.0))
            _kf(arm, "Foot_R", f, rot=(0.16 + 0.06 * strike, 0.0, 0.0))

        elif rig_profile == "nuker":
            # Heavy bloated slam lunge from persistent hunched volatile combat stance!
            _kf(
                arm,
                "Pelvis",
                f,
                rot=(
                    0.06 * base - 0.08 * wind + 0.20 * strike,
                    0.09 * base - 0.14 * wind + 0.18 * strike,
                    -0.04 * base,
                ),
                loc=(0.0, (-0.022 * base - 0.012 * wind - 0.034 * strike) * H, 0.0),
            )
            _kf(
                arm,
                "Spine",
                f,
                rot=(0.14 * base - 0.10 * wind + 0.24 * strike, -0.06 * base - 0.14 * wind + 0.18 * strike, 0.04 * base),
            )
            _kf(
                arm,
                "Chest",
                f,
                rot=(0.14 * base - 0.12 * wind + 0.26 * strike, -0.08 * base - 0.16 * wind + 0.22 * strike, 0.05 * base),
            )
            _kf(arm, "Neck", f, rot=(-0.13 * base - 0.10 * wind - 0.10 * strike, 0.06 * base + 0.10 * wind, -0.09 * base))
            _kf(arm, "Head", f, rot=(-0.12 * base - 0.10 * wind - 0.10 * strike, 0.08 * base + 0.10 * wind, -0.08 * base))

            _kf(
                arm,
                "UpperArm_R",
                f,
                rot=(
                    0.42 * base + 1.55 * wind + 0.80 * strike,
                    -0.05 * base,
                    +arm_in - 0.02 * base - 0.26 * wind + 0.22 * strike,
                ),
            )
            _kf(arm, "Forearm_R", f, rot=(0.68 * base + 0.52 * wind + 0.48 * strike, 0.0, 0.0))
            _kf(
                arm,
                "UpperArm_L",
                f,
                rot=(
                    0.68 * base + 1.35 * wind + 0.72 * strike,
                    0.08 * base,
                    -arm_in + 0.02 * base + 0.24 * wind - 0.18 * strike,
                ),
            )
            _kf(arm, "Forearm_L", f, rot=(0.90 * base + 0.50 * wind + 0.48 * strike, 0.0, 0.0))

            _kf(arm, "Thigh_L", f, rot=(0.24 + 0.16 * strike - 0.04 * wind, 0.0, -0.03))
            _kf(arm, "Shin_L", f, rot=(-0.38 - 0.20 * strike + 0.06 * wind, 0.0, 0.0))
            _kf(arm, "Foot_L", f, rot=(0.14 + 0.06 * strike, 0.0, 0.0))
            _kf(arm, "Thigh_R", f, rot=(0.14 - 0.14 * strike + 0.04 * wind, 0.0, 0.03))
            _kf(arm, "Shin_R", f, rot=(-0.30 - 0.10 * wind, 0.0, 0.0))
            _kf(arm, "Foot_R", f, rot=(0.16 + 0.06 * strike, 0.0, 0.0))

        else:  # roamer, sprinter, skunk, stalker: vicious clawing lunge swipe from hunched base stance!
            lunge_bases: dict[str, dict[str, Any]] = {
                "roamer": {
                    "pelvis_rot": (0.07, -0.10, 0.045),
                    "pelvis_drop": -0.024,
                    "spine_rot": (0.16, 0.07, -0.04),
                    "chest_rot": (0.16, 0.09, -0.05),
                    "neck_rot": (-0.14, -0.05, 0.11),
                    "head_rot": (-0.13, -0.06, 0.10),
                    "ual_rot": (0.48, 0.10, -arm_in - 0.04),
                    "fal_x": 0.74,
                    "uar_rot": (0.80, -0.10, +arm_in + 0.03),
                    "far_x": 0.96,
                    "th_l": (0.28, 0.0, -0.03),
                    "sh_l": -0.44,
                    "ft_l": 0.16,
                    "th_r": (0.14, 0.0, 0.03),
                    "sh_r": -0.32,
                    "ft_r": 0.18,
                },
                "sprinter": {
                    "pelvis_rot": (0.10, -0.08, 0.03),
                    "pelvis_drop": -0.020,
                    "spine_rot": (0.14, 0.05, -0.025),
                    "chest_rot": (0.12, 0.06, -0.03),
                    "neck_rot": (-0.14, -0.04, 0.06),
                    "head_rot": (-0.11, -0.05, 0.05),
                    "ual_rot": (0.44, 0.08, -arm_in - 0.02),
                    "fal_x": 0.62,
                    "uar_rot": (0.50, -0.08, +arm_in + 0.02),
                    "far_x": 0.66,
                    "th_l": (0.18, 0.0, -0.02),
                    "sh_l": -0.28,
                    "ft_l": 0.10,
                    "th_r": (0.12, 0.0, 0.02),
                    "sh_r": -0.22,
                    "ft_r": 0.10,
                },
                "stalker": {
                    "pelvis_rot": (0.09, -0.07, 0.025),
                    "pelvis_drop": -0.016,
                    "spine_rot": (0.12, 0.05, -0.02),
                    "chest_rot": (0.11, 0.06, -0.025),
                    "neck_rot": (-0.11, -0.04, 0.05),
                    "head_rot": (-0.09, -0.05, 0.04),
                    "ual_rot": (0.42, 0.07, -arm_in - 0.02),
                    "fal_x": 0.56,
                    "uar_rot": (0.48, -0.07, +arm_in + 0.02),
                    "far_x": 0.60,
                    "th_l": (0.14, 0.0, -0.02),
                    "sh_l": -0.22,
                    "ft_l": 0.08,
                    "th_r": (0.10, 0.0, 0.02),
                    "sh_r": -0.18,
                    "ft_r": 0.08,
                },
                "skunk": {
                    "pelvis_rot": (0.07, -0.07, 0.03),
                    "pelvis_drop": -0.016,
                    "spine_rot": (0.12, 0.05, -0.025),
                    "chest_rot": (0.12, 0.06, -0.03),
                    "neck_rot": (-0.10, -0.04, 0.05),
                    "head_rot": (-0.09, -0.04, 0.04),
                    "ual_rot": (0.44, 0.06, -arm_in - 0.02),
                    "fal_x": 0.56,
                    "uar_rot": (0.54, -0.06, +arm_in + 0.02),
                    "far_x": 0.62,
                    "th_l": (0.16, 0.0, -0.02),
                    "sh_l": -0.26,
                    "ft_l": 0.10,
                    "th_r": (0.10, 0.0, 0.02),
                    "sh_r": -0.20,
                    "ft_r": 0.10,
                },
            }
            b = lunge_bases[rig_profile]
            lunge_scale = 1.15 if rig_profile in ("sprinter", "stalker") else 1.0
            stride_cap = 0.18 if rig_profile == "stalker" else 0.24
            _kf(
                arm,
                "Pelvis",
                f,
                rot=(
                    b["pelvis_rot"][0] * base - 0.06 * wind + 0.18 * strike * lunge_scale,
                    b["pelvis_rot"][1] * base - 0.20 * wind + 0.26 * strike,
                    b["pelvis_rot"][2] * base,
                ),
                loc=(
                    0.0,
                    (b["pelvis_drop"] * base - 0.012 * wind - 0.032 * strike * lunge_scale) * H,
                    0.0,
                ),
            )
            _kf(
                arm,
                "Spine",
                f,
                rot=(
                    b["spine_rot"][0] * base - 0.08 * wind + 0.24 * strike * lunge_scale,
                    b["spine_rot"][1] * base - 0.18 * wind + 0.24 * strike,
                    b["spine_rot"][2] * base,
                ),
            )
            _kf(
                arm,
                "Chest",
                f,
                rot=(
                    b["chest_rot"][0] * base - 0.10 * wind + 0.24 * strike * lunge_scale,
                    b["chest_rot"][1] * base - 0.22 * wind + 0.28 * strike,
                    b["chest_rot"][2] * base,
                ),
            )
            _kf(
                arm,
                "Neck",
                f,
                rot=(
                    b["neck_rot"][0] * base - 0.10 * wind - 0.14 * strike,
                    b["neck_rot"][1] * base + 0.14 * wind - 0.12 * strike,
                    b["neck_rot"][2] * base,
                ),
            )
            _kf(
                arm,
                "Head",
                f,
                rot=(
                    b["head_rot"][0] * base - 0.10 * wind - 0.14 * strike,
                    b["head_rot"][1] * base + 0.14 * wind - 0.12 * strike,
                    b["head_rot"][2] * base,
                ),
            )

            # Right arm winds high & slashes aggressively forward-across; left arm rakes forward!
            _kf(
                arm,
                "UpperArm_R",
                f,
                rot=(
                    b["uar_rot"][0] * base + 1.62 * wind + 1.18 * strike - 0.08 * recoil,
                    b["uar_rot"][1] * base,
                    b["uar_rot"][2] * base + arm_in * (1.0 - base) - 0.30 * wind + 0.24 * strike,
                ),
            )
            _kf(arm, "Forearm_R", f, rot=(b["far_x"] * base + 0.54 * wind + 0.48 * strike, 0.0, 0.0))
            _kf(
                arm,
                "UpperArm_L",
                f,
                rot=(
                    b["ual_rot"][0] * base + 1.12 * wind + 0.96 * strike,
                    b["ual_rot"][1] * base,
                    b["ual_rot"][2] * base - arm_in * (1.0 - base) + 0.26 * wind - 0.18 * strike,
                ),
            )
            _kf(arm, "Forearm_L", f, rot=(b["fal_x"] * base + 0.50 * wind + 0.46 * strike, 0.0, 0.0))

            _kf(arm, "Thigh_L", f, rot=(b["th_l"][0] + stride_cap * strike - 0.04 * wind, 0.0, b["th_l"][2]))
            _kf(arm, "Shin_L", f, rot=(b["sh_l"] - (stride_cap + 0.06) * strike + 0.06 * wind, 0.0, 0.0))
            _kf(arm, "Foot_L", f, rot=(b["ft_l"] + 0.06 * strike, 0.0, 0.0))
            _kf(arm, "Thigh_R", f, rot=(b["th_r"][0] - (stride_cap * 0.70) * strike + 0.03 * wind, 0.0, b["th_r"][2]))
            _kf(arm, "Shin_R", f, rot=(b["sh_r"] - 0.10 * wind, 0.0, 0.0))
            _kf(arm, "Foot_R", f, rot=(b["ft_r"] + 0.05 * strike, 0.0, 0.0))

    walk_frames = 28 if rig_profile == "slob-boss" else 24
    attack_frames = 24 if rig_profile == "slob-boss" else 20

    _bake_clip(bpy, arm_obj, "Idle", 48, 3, pose_idle)
    _bake_clip(bpy, arm_obj, "Walk", walk_frames, 2, pose_walk)
    _bake_clip(bpy, arm_obj, "Attack", attack_frames, 2, pose_attack)

    bpy.context.scene.frame_set(0)
    bpy.context.view_layer.update()


# ---------------------------------------------------------------------------
# Public Entrypoint (blender_runner.py)
# ---------------------------------------------------------------------------


def _resolve_rig_profile(params: dict[str, Any]) -> str:
    raw = str(params.get("rigProfile", "")).strip().lower()
    if raw in RIG_PROFILES:
        return raw
    # Graceful alias resolution if caller passes full model ID
    aliases = {
        "commando-walter": "commando",
        "commando-ruby": "commando",
        "commando-cato": "commando",
        "zombie-roamer": "roamer",
        "zombie-sprinter": "sprinter",
        "zombie-nuker": "nuker",
        "zombie-goon": "goon",
        "zombie-skunk": "skunk",
        "zombie-stalker": "stalker",
        "slob-boss": "slob-boss",
    }
    if raw in aliases:
        return aliases[raw]
    raise ValueError(
        f"Unknown or missing rigProfile {raw!r}; expected one of {sorted(RIG_PROFILES.keys())}"
    )


def edit_model(bpy: Any, params: dict[str, Any]) -> None:
    """Clean, decimate, normalize, rig (15 bones), and bake Idle/Walk/Attack glTF clips."""
    rig_profile = _resolve_rig_profile(params)

    # 1. Run shared AI hero normalization (downscale textures, weld, strip specks, decimate)
    ai_hero = _load_edit_ai_hero()
    ai_hero.edit_model(bpy, params)

    # 2. Apply decimate modifiers and bake exact targetHeight + bottom-center z_min=0 into verts
    mesh_objs = _finalize_pre_rig_geometry(bpy, params)

    primary_name = params.get("primaryMeshName")
    target = None
    if isinstance(primary_name, str) and primary_name:
        target = next((o for o in mesh_objs if o.name == primary_name), None)
    if target is None:
        target = max(mesh_objs, key=lambda o: len(o.data.polygons))
    if isinstance(primary_name, str) and primary_name:
        target.name = primary_name

    pts = [v.co.copy() for v in target.data.vertices]
    if not pts:
        raise RuntimeError(f"Empty Sludge Squad character mesh on {target.name}")

    # 3. Build frozen 15-bone humanoid skeleton
    bones, meta = _build_character_skeleton(target.data, pts, rig_profile)
    bone_names = tuple(b[0] for b in bones)
    if bone_names != REQUIRED_BONE_NAMES:
        raise RuntimeError(
            f"Bone contract mismatch: got {bone_names}, expected {REQUIRED_BONE_NAMES}"
        )

    # 4. Region-gated capsule skinning + region-safe Laplacian smoothing (<= 4 bones/vert)
    _assign_skin_weights(target, bones, meta)

    # 5. Create Armature & parent mesh cleanly
    arm_name = f"SS_{rig_profile}_Armature"
    arm_obj = _create_armature(bpy, target, bones, arm_name)

    # 6. Bake 3 named 24 fps NLA clips: Idle, Walk, Attack
    _bake_character_animations(bpy, arm_obj, rig_profile, meta)

    print(
        f"[rig_sludge_characters] profile={rig_profile} mesh={target.name} "
        f"verts={len(pts)} tris={len(target.data.polygons)} bones={len(bones)} "
        f"H={meta['H']:.3f}m armpit_z={meta['armpit_cut_z']/meta['H']:.2f}H "
        f"crotch_z={meta['crotch_z']/meta['H']:.2f}H "
        f"arms(L={len(meta['arm_l_verts'])},R={len(meta['arm_r_verts'])}) "
        f"legs(L={len(meta['leg_l_verts'])},R={len(meta['leg_r_verts'])})"
    )
