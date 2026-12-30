"""Foot-planted locomotion, two-handed rifle holds and ragdoll death clips for Sludge Squad rigs.

Imported by `rig_sludge_characters.py`. Everything works on plain bone rotations (no Blender
dependency graph), so the same numbers that are keyed are the numbers that are checked:

  - `plant_walk`   drives both legs with IK so the sole moves backwards at exactly the published
                   stride speed while it is on the ground.
  - `lock_feet`    keeps both soles still for clips that stand on the spot (Idle, Attack).
  - `hold_rifle`   aims the right hand's `WeaponSocket_R` and puts the left hand on the foregrip.
  - `simulate_death` a small rigid-body ragdoll (XPBD) with joint limits, limb collision and ground
                   contact taken from the skinned mesh itself, so bodies end up lying on the floor.
  - `install_export_track_filter` drops tracks that never change (every scale track, and the
                   translation of every bone except the pelvis) from the exported glTF.

Blender space: +X is the character's left, -Y is forward, +Z is up. Lengths are metres.
"""

from __future__ import annotations

from dataclasses import dataclass, field
import math
import sys
import types
from typing import Any, Callable

import numpy as np
from mathutils import Matrix, Quaternion, Vector

FPS = 24
SOCKET_BONE = "WeaponSocket_R"
FORWARD = Vector((0.0, -1.0, 0.0))
UP = Vector((0.0, 0.0, 1.0))
RIGHT = Vector((-1.0, 0.0, 0.0))

LEG_BONES = {"L": ("Thigh_L", "Shin_L", "Foot_L"), "R": ("Thigh_R", "Shin_R", "Foot_R")}


@dataclass
class Pose:
    """One frame: local bone rotations (basis space) plus the pelvis offset (basis space)."""

    rot: dict[str, Quaternion] = field(default_factory=dict)
    pelvis_loc: Vector = field(default_factory=lambda: Vector((0.0, 0.0, 0.0)))

    def copy(self) -> "Pose":
        return Pose({k: q.copy() for k, q in self.rot.items()}, self.pelvis_loc.copy())


class PoseRecorder:
    """Collects the Euler keys written by the clip pose functions into a `Pose`."""

    def __init__(self) -> None:
        self.pose = Pose()

    def record(
        self,
        bone: str,
        rot: tuple[float, float, float] | None,
        loc: tuple[float, float, float] | None,
    ) -> None:
        if rot is not None:
            from mathutils import Euler

            self.pose.rot[bone] = Euler(rot, "XYZ").to_quaternion()
        if loc is not None and bone == "Pelvis":
            self.pose.pelvis_loc = Vector(loc)


class Rig:
    """Rest skeleton + skin weights, with forward kinematics and skinning on the CPU."""

    def __init__(self, arm_obj: Any, mesh_obj: Any, height: float) -> None:
        self.H = height
        self.names: list[str] = [b.name for b in arm_obj.data.bones]
        self.parent: dict[str, str | None] = {
            b.name: (b.parent.name if b.parent else None) for b in arm_obj.data.bones
        }
        self.rest: dict[str, Matrix] = {b.name: b.matrix_local.copy() for b in arm_obj.data.bones}
        self.rest_inv = {n: m.inverted() for n, m in self.rest.items()}
        self.head = {b.name: b.head_local.copy() for b in arm_obj.data.bones}
        self.tail = {b.name: b.tail_local.copy() for b in arm_obj.data.bones}
        self.rel: dict[str, Matrix] = {}
        for name in self.names:
            par = self.parent[name]
            self.rel[name] = self.rest[name] if par is None else self.rest_inv[par] @ self.rest[name]

        mesh = mesh_obj.data
        n = len(mesh.vertices)
        co = np.empty(n * 3, dtype=np.float64)
        mesh.vertices.foreach_get("co", co)
        self.verts = np.c_[co.reshape(-1, 3), np.ones(n)]
        self.weights = np.zeros((n, len(self.names)))
        index = {g.index: self.names.index(g.name) for g in mesh_obj.vertex_groups}
        for v in mesh.vertices:
            for g in v.groups:
                self.weights[v.index, index[g.group]] = g.weight
        self.weights /= np.maximum(self.weights.sum(1, keepdims=True), 1e-9)
        self.dominant = self.weights.argmax(1)

    def fk(self, pose: Pose) -> dict[str, Matrix]:
        out: dict[str, Matrix] = {}
        for name in self.names:
            par = self.parent[name]
            basis = pose.rot.get(name, Quaternion()).to_matrix().to_4x4()
            if par is None:
                basis = Matrix.Translation(pose.pelvis_loc) @ basis
                out[name] = self.rel[name] @ basis
            else:
                out[name] = out[par] @ self.rel[name] @ basis
        return out

    def skin(self, world: dict[str, Matrix]) -> np.ndarray:
        out = np.zeros((len(self.verts), 3))
        for i, name in enumerate(self.names):
            w = self.weights[:, i]
            mask = w > 0
            if mask.any():
                m = np.array(world[name] @ self.rest_inv[name])[:3]
                out[mask] += (self.verts[mask] @ m.T) * w[mask, None]
        return out

    def basis_from_world(self, name: str, parent_world: Matrix, world_rot: Matrix) -> Quaternion:
        base = (parent_world @ self.rel[name]).to_3x3()
        q = (base.inverted() @ world_rot).to_quaternion()
        return q.normalized()

    def pose_from_world_rotations(self, rots: dict[str, Matrix], pelvis_head: Vector) -> Pose:
        """Rebuild a pose from absolute 3x3 bone rotations and the pelvis joint position."""
        pose = Pose()
        world: dict[str, Matrix] = {}
        for name in self.names:
            par = self.parent[name]
            if par is None:
                pose.rot[name] = (self.rel[name].to_3x3().inverted() @ rots[name]).to_quaternion()
                pose.pelvis_loc = self.rel[name].inverted() @ pelvis_head
                world[name] = Matrix.Translation(pelvis_head) @ rots[name].to_4x4()
            else:
                if name in rots:
                    pose.rot[name] = self.basis_from_world(name, world[par], rots[name])
                basis = pose.rot.get(name, Quaternion()).to_matrix().to_4x4()
                world[name] = world[par] @ self.rel[name] @ basis
        return pose


def _frame(direction: Vector, ref: Vector) -> Matrix:
    y = direction.normalized()
    z = ref - y * ref.dot(y)
    if z.length < 1e-5:
        z = UP - y * UP.dot(y)
    z.normalize()
    x = y.cross(z)
    return Matrix((x, y, z)).transposed()


def _aim(rest_rot: Matrix, d0: Vector, ref0: Vector, d: Vector, ref: Vector) -> Matrix:
    """Rotate a rest bone so its axis d0 points along d and its bend reference ref0 follows ref."""
    return _frame(d, ref) @ _frame(d0, ref0).transposed() @ rest_rot


def _two_bone(root: Vector, target: Vector, l1: float, l2: float, pole: Vector) -> tuple[Vector, Vector]:
    """Return the middle joint and the reachable end point for a two-bone limb."""
    to = target - root
    dist = max(1e-4, to.length)
    reach = min(dist, (l1 + l2) * 0.9985)
    reach = max(reach, abs(l1 - l2) * 1.02 + 1e-4)
    axis = to / dist
    end = root + axis * reach
    along = (l1 * l1 - l2 * l2 + reach * reach) / (2.0 * reach)
    height = math.sqrt(max(0.0, l1 * l1 - along * along))
    side = pole - axis * pole.dot(axis)
    side = side.normalized() if side.length > 1e-5 else FORWARD
    return root + axis * along + side * height, end


def solve_limb(
    rig: Rig,
    pose: Pose,
    world: dict[str, Matrix],
    bones: tuple[str, str],
    end_rest: Vector,
    target: Vector,
    pole: Vector,
) -> tuple[Vector, Vector]:
    """Two-bone IK: put `end_rest` (rest-space point on the lower bone) onto `target`."""
    upper, lower = bones
    root0, mid0 = rig.head[upper], rig.head[lower]
    root = world[upper].translation.copy()
    l1, l2 = (mid0 - root0).length, (end_rest - mid0).length
    mid, end = _two_bone(root, target, l1, l2, pole)
    parent = rig.parent[upper]
    parent_world = world[parent] if parent else Matrix.Identity(4)
    rot_u = _aim(rig.rest[upper].to_3x3(), mid0 - root0, pole_rest(upper), mid - root, pole)
    pose.rot[upper] = rig.basis_from_world(upper, parent_world, rot_u)
    world[upper] = parent_world @ rig.rel[upper] @ pose.rot[upper].to_matrix().to_4x4()
    rot_l = _aim(rig.rest[lower].to_3x3(), end_rest - mid0, pole_rest(lower), end - mid, pole)
    pose.rot[lower] = rig.basis_from_world(lower, world[upper], rot_l)
    world[lower] = world[upper] @ rig.rel[lower] @ pose.rot[lower].to_matrix().to_4x4()
    return mid, end


def pole_rest(bone: str) -> Vector:
    # Knees bend forwards, elbows bend backwards and slightly outwards.
    if bone.startswith(("Thigh", "Shin")):
        return FORWARD
    return Vector((0.55 if bone.endswith("_L") else -0.55, 0.8, -0.2)).normalized()


# ---------------------------------------------------------------------------
# Feet
# ---------------------------------------------------------------------------


@dataclass
class FootShape:
    ankle: Vector
    heel: Vector
    ball: Vector


def foot_shape(rig: Rig, side: str) -> FootShape:
    foot = LEG_BONES[side][2]
    pts = rig.verts[rig.dominant == rig.names.index(foot)][:, :3]
    if len(pts) < 8:
        pts = rig.verts[:, :3]
    ankle = rig.head[foot]
    sole = pts[pts[:, 2] < pts[:, 2].min() + 0.03 * rig.H]
    y0, y1 = float(sole[:, 1].min()), float(sole[:, 1].max())
    length = y1 - y0
    return FootShape(
        ankle=ankle.copy(),
        heel=Vector((ankle.x, y1 - 0.06 * length, 0.0)),
        ball=Vector((ankle.x, y0 + 0.10 * length, 0.0)),
    )


def _set_foot(
    rig: Rig,
    pose: Pose,
    world: dict[str, Matrix],
    side: str,
    ankle: Vector,
    pitch: float,
    knee_pole: Vector,
) -> float:
    """Place the ankle and pitch the foot (positive pitch lifts the heel). Returns the miss."""
    thigh, shin, foot = LEG_BONES[side]
    _, end = solve_limb(rig, pose, world, (thigh, shin), rig.head[foot], ankle, knee_pole)
    rot = Matrix.Rotation(pitch, 3, "X") @ rig.rest[foot].to_3x3()
    pose.rot[foot] = rig.basis_from_world(foot, world[shin], rot)
    world[foot] = world[shin] @ rig.rel[foot] @ pose.rot[foot].to_matrix().to_4x4()
    return (end - ankle).length


def lock_feet(rig: Rig, poses: list[Pose]) -> None:
    """Keep both soles flat and still through a clip that stands on the spot."""
    first = rig.fk(poses[0])
    targets: dict[str, Vector] = {}
    for side in ("L", "R"):
        foot = LEG_BONES[side][2]
        at = first[foot].translation
        targets[side] = Vector((at.x, at.y, rig.head[foot].z))
    for pose in poses:
        # Lower the pelvis when a stance is wider than the legs can reach.
        for _ in range(12):
            world = rig.fk(pose)
            miss = max(
                _set_foot(rig, pose, world, side, targets[side], 0.0, FORWARD) for side in ("L", "R")
            )
            if miss < 0.002 * rig.H:
                break
            pose.pelvis_loc.y -= 0.006 * rig.H


@dataclass(frozen=True)
class WalkSpec:
    frames: int
    duty: float  # fraction of the cycle each foot spends on the ground
    stance: float  # metres the sole travels while planted, as a fraction of height
    lift: float  # swing height, fraction of height
    drop: float  # average pelvis drop, fraction of height
    bob: float  # pelvis bounce, fraction of height
    toe_off: float = 0.75  # heel lift at the end of the stance (radians)
    center: float = 0.10  # how far the stance is centred behind the hip, fraction of stance
    narrow: float = 0.82  # pulls the feet towards the centre line

    def speed(self, height: float) -> float:
        return self.stance * height / (self.duty * self.frames / FPS)


def _hermite(a: float, b: float, ta: float, tb: float, u: float) -> float:
    u2, u3 = u * u, u * u * u
    return (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * ta + (3 * u2 - 2 * u3) * b + (u3 - u2) * tb


def _smooth(u: float) -> float:
    u = max(0.0, min(1.0, u))
    return u * u * (3.0 - 2.0 * u)


def _foot_track(
    shape: FootShape, spec: WalkSpec, height: float, mid_x: float, phase: float
) -> tuple[Vector, float]:
    """Ankle target and foot pitch for one foot. phase 0 is touch-down."""
    travel = spec.stance * height
    x = mid_x + (shape.ankle.x - mid_x) * spec.narrow

    def planted(u: float) -> tuple[float, float, float]:
        # Heel lifts over the last 45% of the stance, pivoting on the ball of the foot, which keeps
        # moving with the ground.
        pitch = spec.toe_off * _smooth((u - 0.55) / 0.45) ** 1.35 - 0.16 * (1.0 - _smooth(u / 0.22))
        pivot = shape.ball if pitch >= 0.0 else shape.heel
        rel_y, rel_z = shape.ankle.y - pivot.y, shape.ankle.z - pivot.z
        c, s = math.cos(pitch), math.sin(pitch)
        ground = travel * (u - 0.5 + spec.center) + (pivot.y - shape.ankle.y)
        return ground + rel_y * c - rel_z * s, pivot.z + rel_y * s + rel_z * c, pitch

    if phase < spec.duty:
        y, z, pitch = planted(phase / spec.duty)
    else:
        u = (phase - spec.duty) / (1.0 - spec.duty)
        y0, z0, p0 = planted(1.0)
        y1, z1, p1 = planted(0.0)
        carry = travel * (1.0 - spec.duty) / spec.duty
        y = _hermite(y0, y1, carry * 0.55, carry * 0.45, u)
        z = _hermite(z0, z1, 0.25 * height * spec.lift, -0.5 * height * spec.lift, u)
        z += spec.lift * height * math.sin(math.pi * u) ** 1.2
        pitch = p0 * (1.0 - _smooth(u / 0.75)) + p1 * _smooth((u - 0.45) / 0.55)
    return Vector((x, shape.ankle.y + y, z)), pitch


def plant_walk(rig: Rig, poses: list[Pose], spec: WalkSpec, mid_x: float) -> float:
    """Replace the legs and pelvis height of a walk loop. poses covers t = 0..1 inclusive."""
    shapes = {side: foot_shape(rig, side) for side in ("L", "R")}
    count = len(poses) - 1
    worst = 0.0
    for i, pose in enumerate(poses):
        t = (i % count) / count
        phases = {"L": (t - 0.29) % 1.0, "R": (t - 0.79) % 1.0}
        # Highest in the middle of each flight, lowest at mid-stance.
        mid_stance = math.cos(math.tau * 2.0 * (phases["L"] - spec.duty * 0.5))
        pose.pelvis_loc = Vector(
            (0.0, (-spec.drop - spec.bob * 0.5 * mid_stance) * rig.H, 0.0)
        )
        world = rig.fk(pose)
        for side in ("L", "R"):
            ankle, pitch = _foot_track(shapes[side], spec, rig.H, mid_x, phases[side])
            miss = _set_foot(rig, pose, world, side, ankle, pitch, FORWARD)
            if phases[side] < spec.duty:
                worst = max(worst, miss)
    return worst


def measure_walk(rig: Rig, poses: list[Pose], duration_sec: float) -> tuple[float, float, float]:
    """Ground speed of the sole vertices that stay in contact: median, worst deviation, lowest z.

    Measured on the skinned mesh, independently of the IK targets that produced the pose.
    """
    skins = [rig.skin(rig.fk(p)) for p in poses]
    dt = duration_sec / (len(poses) - 1)
    speeds: list[float] = []
    for side in ("L", "R"):
        foot = rig.dominant == rig.names.index(LEG_BONES[side][2])
        for a, b in zip(skins[:-1], skins[1:]):
            touch = foot & (a[:, 2] < 0.006 * rig.H) & (b[:, 2] < 0.006 * rig.H)
            if touch.sum() >= 5:
                speeds.append(float(np.median(b[touch, 1] - a[touch, 1])) / dt)
    low = min(float(s[:, 2].min()) for s in skins)
    if not speeds:
        return 0.0, 0.0, low
    mid = float(np.median(speeds))
    return mid, max(abs(v - mid) for v in speeds), low


# ---------------------------------------------------------------------------
# Two-handed rifle hold
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class RifleHold:
    """Gun placement in the chest frame at rest (fractions of height), and where it points."""

    grip: tuple[float, float, float]  # right hand: outward right, forward, up from the neck base
    aim: tuple[float, float, float]  # barrel direction: right, forward, up
    follow_chest: float  # 0 keeps the barrel in world space, 1 swings it with the chest


# Angle between the right forearm and the barrel, and how far the gun is rolled about it. The socket
# is rigid on the forearm (these rigs have no hand bone), so every clip has to share it.
WRIST_ANGLE = math.radians(52.0)
FOREGRIP = 0.30


def socket_rest_matrix(rig_head: Vector, rig_tail: Vector, hand: Vector) -> Matrix:
    """Rest-space frame for `WeaponSocket_R`: +Z along the barrel, +Y up, origin in the fist."""
    fore = (rig_tail - rig_head).normalized()
    # Forearm axis in the gun frame: forwards, tilted inwards and up when the gun is held level.
    fore_gun = Vector((0.0, math.sin(WRIST_ANGLE), math.cos(WRIST_ANGLE)))
    # In the A-pose the back of the forearm faces outwards and forwards.
    gun_side = Vector((-0.35, -0.94, 0.0))
    gun_side = (gun_side - fore * gun_side.dot(fore)).normalized()
    # Build the rest frame R with R @ fore_gun = fore and R @ X = -gun_side (X is gun left).
    x_axis = -gun_side
    f0 = Matrix((Vector((1, 0, 0)), fore_gun, Vector((1, 0, 0)).cross(fore_gun))).transposed()
    f1 = Matrix((x_axis, fore, x_axis.cross(fore))).transposed()
    m = (f1 @ f0.transposed()).to_4x4()
    m.translation = hand
    return m


def hold_rifle(rig: Rig, poses: list[Pose], hold_at: Callable[[float], tuple[RifleHold, float]]) -> float:
    """Aim the socket and put the left hand on the foregrip. Returns the worst hand miss (m)."""
    worst = 0.0
    count = len(poses) - 1
    hand_r = rig.rest[SOCKET_BONE].translation
    hand_l = rig.tail["Forearm_L"].copy()
    socket_in_fore = rig.rest_inv["Forearm_R"].to_3x3() @ rig.rest[SOCKET_BONE].to_3x3()
    chest_rest_inv = rig.rest["Chest"].to_3x3().inverted()
    shoulder_mid = (rig.head["UpperArm_L"] + rig.head["UpperArm_R"]) * 0.5
    for i, pose in enumerate(poses):
        t = (i % count) / count if count else 0.0
        hold, kick = hold_at(t)
        world = rig.fk(pose)
        chest = world["Chest"]
        chest_rot = chest.to_3x3() @ chest_rest_inv
        anchor = chest @ (rig.rest_inv["Chest"] @ shoulder_mid)
        yaw_only = Quaternion().slerp(chest_rot.to_quaternion(), hold.follow_chest).to_matrix()
        aim = Vector((-hold.aim[0], -hold.aim[1], hold.aim[2])).normalized()
        aim = (yaw_only @ aim).normalized()
        aim = (aim + UP * 0.10 * kick).normalized()
        left = UP.cross(aim).normalized()  # the character's left when aiming along `aim`
        up = aim.cross(left).normalized()
        gun = Matrix((left, up, aim)).transposed()
        grip = anchor + chest_rot @ (
            Vector((-hold.grip[0], -hold.grip[1], hold.grip[2])) * rig.H
        ) - aim * (0.018 * rig.H * kick)
        fore_rot = gun @ socket_in_fore.inverted()
        fore_dir = (fore_rot @ rig.rest_inv["Forearm_R"].to_3x3()) @ (
            hand_r - rig.head["Forearm_R"]
        )
        # The wrist cannot bend, so the elbow is fixed by the gun: move the whole gun until the
        # elbow lands on the shoulder's reach sphere.
        shoulder = world["UpperArm_R"].translation.copy()
        l1 = (rig.head["Forearm_R"] - rig.head["UpperArm_R"]).length
        elbow = grip - fore_dir
        reach = elbow - shoulder
        elbow = shoulder + reach.normalized() * l1
        grip = elbow + fore_dir
        rest_u = rig.rest["UpperArm_R"].to_3x3()
        d0 = rig.head["Forearm_R"] - rig.head["UpperArm_R"]
        rot_u = d0.normalized().rotation_difference((elbow - shoulder).normalized()).to_matrix() @ rest_u
        pose.rot["UpperArm_R"] = rig.basis_from_world("UpperArm_R", world["Chest"], rot_u)
        world["UpperArm_R"] = (
            world["Chest"] @ rig.rel["UpperArm_R"] @ pose.rot["UpperArm_R"].to_matrix().to_4x4()
        )
        pose.rot["Forearm_R"] = rig.basis_from_world("Forearm_R", world["UpperArm_R"], fore_rot)
        # Left hand round the handguard, which sits a little above the grip.
        target = grip + aim * FOREGRIP + up * 0.022 + left * 0.012
        pole = Vector((0.55, 0.15, -0.85))
        _, end = solve_limb(rig, pose, world, ("UpperArm_L", "Forearm_L"), hand_l, target, pole)
        worst = max(worst, (end - target).length)
    return worst


# ---------------------------------------------------------------------------
# Ragdoll
# ---------------------------------------------------------------------------

BODY_BONES = (
    "Pelvis", "Spine", "Chest", "Neck", "Head",
    "UpperArm_L", "Forearm_L", "UpperArm_R", "Forearm_R",
    "Thigh_L", "Shin_L", "Foot_L", "Thigh_R", "Shin_R", "Foot_R",
)  # fmt: skip

MASS = {
    "Pelvis": 0.15, "Spine": 0.14, "Chest": 0.21, "Neck": 0.03, "Head": 0.07,
    "UpperArm": 0.032, "Forearm": 0.030, "Thigh": 0.095, "Shin": 0.05, "Foot": 0.02,
}  # fmt: skip

# (flex, outward, twist) limits in radians, relative to the rest A-pose. Flex moves the far end of
# the bone forwards.
LIMITS: dict[str, tuple[tuple[float, float], tuple[float, float], tuple[float, float]]] = {
    "Spine": ((-0.30, 0.55), (-0.28, 0.28), (-0.25, 0.25)),
    "Chest": ((-0.30, 0.50), (-0.25, 0.25), (-0.30, 0.30)),
    "Neck": ((-0.45, 0.45), (-0.40, 0.40), (-0.55, 0.55)),
    "Head": ((-0.35, 0.35), (-0.30, 0.30), (-0.45, 0.45)),
    "UpperArm": ((-1.10, 2.50), (-0.30, 1.45), (-0.80, 0.80)),
    "Forearm": ((-0.02, 1.90), (-0.06, 0.06), (-0.50, 0.50)),
    "Thigh": ((-0.35, 1.75), (-0.10, 0.60), (-0.40, 0.40)),
    "Shin": ((-2.10, 0.02), (-0.04, 0.04), (-0.12, 0.12)),
    "Foot": ((-0.75, 0.35), (-0.15, 0.15), (-0.15, 0.15)),
}

# Limb pairs that must not pass through each other.
COLLIDE = (
    ("Shin_L", "Shin_R"), ("Thigh_L", "Thigh_R"), ("Foot_L", "Foot_R"),
    ("Shin_L", "Foot_R"), ("Shin_R", "Foot_L"), ("Thigh_L", "Shin_R"), ("Thigh_R", "Shin_L"),
    ("Forearm_L", "Pelvis"), ("Forearm_L", "Spine"), ("Forearm_L", "Chest"), ("Forearm_L", "Thigh_L"),
    ("Forearm_R", "Pelvis"), ("Forearm_R", "Spine"), ("Forearm_R", "Chest"), ("Forearm_R", "Thigh_R"),
    ("UpperArm_L", "Spine"), ("UpperArm_R", "Spine"), ("Forearm_L", "Forearm_R"),
    ("Forearm_L", "Head"), ("Forearm_R", "Head"),
)  # fmt: skip


# Hands and shins slide, so a body cannot stay propped up on a stiff arm or on its knees.
FRICTION = {"UpperArm": 0.3, "Forearm": 0.22, "Shin": 0.5, "Foot": 0.7}


# Legs only get enough tone to choose which way the knees fold; the body's weight does the rest.
LEG_TONE = {"Thigh": 0.22, "Shin": 0.10, "Foot": 0.05}


def _kind(bone: str) -> str:
    return bone.split("_")[0]


@dataclass
class DeathSpec:
    """How a body is launched and how long its muscles keep some tone."""

    duration: float
    velocity: tuple[float, float, float]  # whole body, m/s: left, forward, up
    chest_push: tuple[float, float, float] = (0.0, 0.0, 0.0)  # added at the chest and head
    spin: float = 0.0  # rad/s about the vertical
    tone: float = 14.0  # joint drive rate at t = 0 (1/s)
    tone_fade: float = 0.35  # seconds until the drive is gone
    limp: dict[str, float] = field(default_factory=dict)  # per bone-kind multiplier on the drive
    target: dict[str, tuple[float, float, float]] = field(default_factory=dict)  # flex, out, twist
    upright: float = 0.0  # keeps the chest upright while the legs fold (1/s), fades with tone
    damping: float = 6.0
    friction: float = 0.55
    strength: float = 0.09  # largest muscle torque, as a fraction of body weight times height
    settle: float = 3.6  # seconds simulated before the final pose is taken
    ease: float = 0.55  # last seconds of the clip, spent easing into that final pose
    lead_frame: float = 0.25  # which part of the walk loop the body starts from


class _Body:
    __slots__ = ("x", "q", "v", "w", "px", "pq", "im", "inertia", "com", "pts", "radius", "a", "b")


def _apply_ang(body: _Body, axis: Vector, angle: float) -> None:
    dq = Quaternion(axis, angle)
    body.q = (dq @ body.q).normalized()


def _inv_inertia(body: _Body, axis: Vector) -> float:
    local = body.q.conjugated() @ axis
    i = body.inertia
    return local.x * local.x / i[0] + local.y * local.y / i[1] + local.z * local.z / i[2]


def _push(body: _Body, r: Vector, impulse: Vector, sign: float) -> None:
    """Apply a positional impulse at world offset r."""
    body.x += impulse * (sign * body.im)
    turn = r.cross(impulse)
    length = turn.length
    if length > 1e-12:
        axis = turn / length
        _apply_ang(body, axis, sign * length * _inv_inertia(body, axis))


def _w_at(body: _Body, r: Vector, n: Vector) -> float:
    rn = r.cross(n)
    length = rn.length
    if length < 1e-9:
        return body.im
    return body.im + length * length * _inv_inertia(body, rn / length)


def _segment_closest(p1: Vector, q1: Vector, p2: Vector, q2: Vector) -> tuple[Vector, Vector]:
    d1, d2, r = q1 - p1, q2 - p2, p1 - p2
    a, e, f = d1.dot(d1), d2.dot(d2), d2.dot(r)
    c, b = d1.dot(r), d1.dot(d2)
    denom = a * e - b * b
    s = max(0.0, min(1.0, (b * f - c * e) / denom)) if denom > 1e-9 else 0.5
    t = (b * s + f) / e if e > 1e-9 else 0.0
    if t < 0.0:
        t, s = 0.0, max(0.0, min(1.0, -c / a))
    elif t > 1.0:
        t, s = 1.0, max(0.0, min(1.0, (b - c) / a))
    return p1 + d1 * s, p2 + d2 * t


class Ragdoll:
    def __init__(self, rig: Rig, spec: DeathSpec) -> None:
        self.rig, self.spec = rig, spec
        self.bodies: dict[str, _Body] = {}
        for name in BODY_BONES:
            b = _Body()
            idx = rig.names.index(name)
            pts = rig.verts[(rig.dominant == idx) & (rig.weights[:, idx] > 0.55)][:, :3]
            if len(pts) < 12:
                pts = rig.verts[rig.dominant == idx][:, :3]
            seg = np.array([rig.head[name], rig.tail[name]])
            if len(pts) < 4:
                pts = seg
            com = 0.5 * (pts.mean(0) + seg.mean(0))
            mass = MASS[_kind(name)]
            ext = np.maximum(pts.std(0), 0.022 * rig.H) * 1.25
            b.com = Vector(com)
            b.inertia = Vector(
                (
                    mass * (ext[1] ** 2 + ext[2] ** 2),
                    mass * (ext[0] ** 2 + ext[2] ** 2),
                    mass * (ext[0] ** 2 + ext[1] ** 2),
                )
            )
            b.im = 1.0 / mass
            b.pts = self._support(pts - com)
            axis = seg[1] - seg[0]
            length = max(1e-6, float(np.linalg.norm(axis)))
            rel = pts - seg[0]
            across = np.linalg.norm(rel - np.outer(rel @ axis / length**2, axis), axis=1)
            b.radius = float(np.percentile(across, 55))
            b.a, b.b = Vector(seg[0] - com), Vector(seg[1] - com)
            self.bodies[name] = b
        self.joints: list[tuple[str, str, Vector, Vector, Vector, Vector, Vector]] = []
        for name in BODY_BONES:
            par = rig.parent[name]
            if par is None:
                continue
            at = rig.head[name]
            d = (rig.tail[name] - rig.head[name]).normalized()
            fwd = UP if _kind(name) == "Foot" else FORWARD
            flex = d.cross(fwd).normalized()
            out = flex.cross(d).normalized()
            side = Vector((1.0 if name.endswith("_L") else -1.0, 0.0, 0.0))
            if out.cross(d).dot(side) < 0.0:
                out = -out
            self.joints.append(
                (par, name, at - self.bodies[par].com, at - self.bodies[name].com, d, flex, out)
            )
        self.limits: dict[str, list[tuple[float, float]]] = {}
        self.pairs: list[tuple[str, str, float]] = []
        for a, b2 in COLLIDE:
            ba, bb = self.bodies[a], self.bodies[b2]
            pa, pb = _segment_closest(ba.com + ba.a, ba.com + ba.b, bb.com + bb.a, bb.com + bb.b)
            self.pairs.append((a, b2, min(ba.radius + bb.radius, (pa - pb).length * 0.96)))

    @staticmethod
    def _support(pts: np.ndarray) -> np.ndarray:
        dirs = np.array(
            [(x, y, z) for x in (-1, 0, 1) for y in (-1, 0, 1) for z in (-1, 0, 1) if (x, y, z) != (0, 0, 0)],
            dtype=float,
        )
        idx = {int((pts @ d).argmax()) for d in dirs}
        # Spread more points over the surface so round shapes do not rock on corners.
        chosen = list(idx)
        dist = np.min(np.linalg.norm(pts[:, None] - pts[chosen][None], axis=2), axis=1)
        while len(chosen) < min(44, len(pts)):
            k = int(dist.argmax())
            chosen.append(k)
            dist = np.minimum(dist, np.linalg.norm(pts - pts[k], axis=1))
        return pts[chosen]

    def set_from(self, prev: dict[str, Matrix], now: dict[str, Matrix], dt: float) -> None:
        for name, b in self.bodies.items():
            delta0 = prev[name] @ self.rig.rest_inv[name]
            delta1 = now[name] @ self.rig.rest_inv[name]
            b.x, b.q = delta1 @ b.com, delta1.to_quaternion().normalized()
            b.v = (b.x - delta0 @ b.com) / dt
            dq = b.q @ delta0.to_quaternion().conjugated()
            if dq.w < 0.0:
                dq.negate()
            b.w = Vector((dq.x, dq.y, dq.z)) * (2.0 / dt)
        # Start inside the limits: snapping a bent ankle back to its limit would throw the body upwards.
        for par, name, _ra, _rb, d, flex, out in self.joints:
            q = self.bodies[par].q.conjugated() @ self.bodies[name].q
            self.limits[name] = [
                (min(lo, angle), max(hi, angle))
                for (lo, hi), angle in zip(LIMITS[_kind(name)], self.joint_angles(q, d, flex, out))
            ]

    def joint_angles(self, q_rel: Quaternion, d: Vector, flex: Vector, out: Vector) -> tuple[float, float, float]:
        if q_rel.w < 0.0:
            q_rel = -q_rel
        along = Vector((q_rel.x, q_rel.y, q_rel.z)).dot(d)
        twist = Quaternion((q_rel.w, d.x * along, d.y * along, d.z * along))
        if twist.magnitude < 1e-9:
            twist = Quaternion()
        twist.normalize()
        swing = q_rel @ twist.conjugated()
        axis, ang = swing.to_axis_angle()
        if ang > math.pi:
            ang -= math.tau
        return ang * axis.dot(flex), ang * axis.dot(out), 2.0 * math.atan2(along, q_rel.w)

    @staticmethod
    def joint_rotation(f: float, o: float, tw: float, d: Vector, flex: Vector, out: Vector) -> Quaternion:
        vec = flex * f + out * o
        ang = vec.length
        swing = Quaternion(vec / ang, ang) if ang > 1e-9 else Quaternion()
        return swing @ Quaternion(d, tw)

    def _turn_towards(
        self, a: _Body, b: _Body, wanted: Quaternion, amount: float, max_impulse: float = math.inf
    ) -> None:
        """Rotate parent and child so that q_parent^-1 q_child moves towards `wanted`."""
        err = (a.q @ wanted) @ b.q.conjugated()
        if err.w < 0.0:
            err = -err
        axis, ang = err.to_axis_angle()
        if ang < 1e-7:
            return
        wa, wb = _inv_inertia(a, axis), _inv_inertia(b, axis)
        total = wa + wb
        lam = max(-max_impulse, min(max_impulse, ang * amount / total))
        _apply_ang(b, axis, lam * wb)
        _apply_ang(a, axis, -lam * wa)

    def step(self, t: float, dt: float) -> None:
        spec, bodies = self.spec, self.bodies
        for b in bodies.values():
            b.v.z -= 9.81 * dt
            b.px, b.pq = b.x.copy(), b.q.copy()
            b.x = b.x + b.v * dt
            speed = b.w.length
            if speed > 1e-9:
                _apply_ang(b, b.w / speed, speed * dt)
        fade = max(0.0, 1.0 - t / spec.tone_fade) if spec.tone_fade > 0 else 0.0
        torque = spec.strength * 9.81 * self.rig.H * fade
        # Joints: tone, limits, then the pivot itself.
        for par, name, ra0, rb0, d, flex, out in self.joints:
            a, b = bodies[par], bodies[name]
            kind = _kind(name)
            f, o, tw = self.joint_angles(a.q.conjugated() @ b.q, d, flex, out)
            lf, lo, lt = self.limits[name]
            drive = spec.tone * fade * spec.limp.get(kind, 1.0)
            if drive > 0.0:
                goal = spec.target.get(name) or spec.target.get(kind)
                if goal is not None:
                    k = 1.0 - math.exp(-drive * dt)
                    f, o, tw = f + (goal[0] - f) * k, o + (goal[1] - o) * k, tw + (goal[2] - tw) * k
                    self._turn_towards(
                        a,
                        b,
                        self.joint_rotation(f, o, tw, d, flex, out),
                        1.0,
                        torque * LEG_TONE.get(kind, 1.0) * dt * dt,
                    )
                    f, o, tw = self.joint_angles(a.q.conjugated() @ b.q, d, flex, out)
            cf = max(lf[0], min(lf[1], f))
            co = max(lo[0], min(lo[1], o))
            ct = max(lt[0], min(lt[1], tw))
            if abs(cf - f) + abs(co - o) + abs(ct - tw) > 1e-5:
                self._turn_towards(a, b, self.joint_rotation(cf, co, ct, d, flex, out), 0.5)
        if spec.upright > 0.0 and fade > 0.0:
            chest = bodies["Chest"]
            up = chest.q @ UP
            axis = up.cross(UP)
            if axis.length > 1e-6:
                ang = math.asin(min(1.0, axis.length))
                _apply_ang(chest, axis.normalized(), ang * (1.0 - math.exp(-spec.upright * fade * dt)))
        for _ in range(2):
            for par, name, ra0, rb0, _d, _f, _o in self.joints:
                a, b = bodies[par], bodies[name]
                ra, rb = a.q @ ra0, b.q @ rb0
                gap = (b.x + rb) - (a.x + ra)
                c = gap.length
                if c < 1e-9:
                    continue
                n = gap / c
                imp = n * (c / (_w_at(a, ra, n) + _w_at(b, rb, n)))
                _push(a, ra, imp, 1.0)
                _push(b, rb, imp, -1.0)
        for na, nb, dist in self.pairs:
            a, b = bodies[na], bodies[nb]
            pa, pb = _segment_closest(a.x + a.q @ a.a, a.x + a.q @ a.b, b.x + b.q @ b.a, b.x + b.q @ b.b)
            gap = pb - pa
            c = gap.length
            if c >= dist or c < 1e-6:
                continue
            n = gap / c
            ra, rb = pa - a.x, pb - b.x
            imp = n * ((dist - c) * 0.4 / (_w_at(a, ra, n) + _w_at(b, rb, n)))
            _push(a, ra, imp, -1.0)
            _push(b, rb, imp, 1.0)
        # Ground.
        for name, b in bodies.items():
            if b.x.z > 0.45 * self.rig.H:
                continue
            friction = spec.friction * FRICTION.get(_kind(name), 1.0)
            rot = np.array(b.q.to_matrix())
            z = b.pts @ rot[2] + b.x.z
            hits = np.nonzero(z < 0.0)[0]
            if len(hits) == 0:
                continue
            if len(hits) > 6:
                hits = hits[np.argsort(z[hits])[:6]]
            for k in hits:
                local = Vector(b.pts[k])
                r = b.q @ local
                depth = -(b.x.z + r.z)
                if depth <= 0.0:
                    continue
                lam = depth / _w_at(b, r, UP)
                _push(b, r, UP * lam, 1.0)
                r = b.q @ local
                slip = (b.x + r) - (b.px + b.pq @ local)
                slip.z = 0.0
                s = slip.length
                if s > 1e-9:
                    n = slip / s
                    lt2 = min(s / _w_at(b, r, n), friction * lam)
                    _push(b, r, n * lt2, -1.0)
        damp = math.exp(-0.25 * dt)
        for b in bodies.values():
            b.v = (b.x - b.px) / dt * damp
            dq = b.q @ b.pq.conjugated()
            if dq.w < 0.0:
                dq.negate()
            b.w = Vector((dq.x, dq.y, dq.z)) * (2.0 / dt)
        # Flesh soaks up joint motion.
        k = 1.0 - math.exp(-spec.damping * dt)
        for par, name, *_ in self.joints:
            a, b = bodies[par], bodies[name]
            dw = (b.w - a.w) * k
            size = dw.length
            if size < 1e-9:
                continue
            axis = dw / size
            wa, wb = _inv_inertia(a, axis), _inv_inertia(b, axis)
            b.w -= dw * (wb / (wa + wb))
            a.w += dw * (wa / (wa + wb))

    def pose(self) -> Pose:
        rots = {
            name: b.q.to_matrix() @ self.rig.rest[name].to_3x3() for name, b in self.bodies.items()
        }
        pelvis = self.bodies["Pelvis"]
        head = pelvis.x + pelvis.q @ (self.rig.head["Pelvis"] - pelvis.com)
        return self.rig.pose_from_world_rotations(rots, head)


def simulate_death(rig: Rig, lead_in: list[Pose], spec: DeathSpec) -> list[Pose]:
    """Return a clip: the lead-in frames, then the ragdoll, easing into its settled pose."""
    doll = Ragdoll(rig, spec)
    prev = lead_in[-2] if len(lead_in) > 1 else lead_in[-1]
    doll.set_from(rig.fk(prev), rig.fk(lead_in[-1]), 1.0 / FPS)
    whole = Vector((spec.velocity[0], -spec.velocity[1], spec.velocity[2]))
    push = Vector((spec.chest_push[0], -spec.chest_push[1], spec.chest_push[2]))
    share = {"Chest": 1.0, "Neck": 1.0, "Head": 0.85, "Spine": 0.55, "UpperArm": 0.7, "Pelvis": 0.2}
    for name, b in doll.bodies.items():
        b.v += whole + push * share.get(_kind(name), 0.0)
        b.v += Vector((0.0, 0.0, spec.spin)).cross(Vector((b.x.x, b.x.y, 0.0)))
        b.w += Vector((0.0, 0.0, spec.spin))
    sub = 26
    dt = 1.0 / FPS / sub
    frames: list[Pose] = []
    total = int(round(spec.settle * FPS))
    t = 0.0
    for _ in range(total):
        for _ in range(sub):
            doll.step(t, dt)
            t += dt
        frames.append(doll.pose())
    # Rest the skinned surface on the floor: skin blending can leave it a little high or low.
    settled = frames[-1]
    count = int(round(spec.duration * FPS)) - (len(lead_in) - 1)
    clip = [p.copy() for p in lead_in] + [p.copy() for p in frames[:count]]
    blend = max(6, int(spec.ease * FPS))
    for i in range(blend):
        u = (i + 1) / blend
        k = u * u * u * (u * (6.0 * u - 15.0) + 10.0)  # stops with no speed and no jerk
        p = clip[len(clip) - blend + i]
        for name in p.rot:
            p.rot[name] = p.rot[name].slerp(settled.rot[name], k)
        p.pelvis_loc = p.pelvis_loc.lerp(settled.pelvis_loc, k)
    rest_rot = rig.rel["Pelvis"].to_3x3().inverted()
    last = None
    for p in clip:
        low = float(np.percentile(rig.skin(rig.fk(p))[:, 2], 0.15))
        if low < 0.0:
            p.pelvis_loc += rest_rot @ Vector((0.0, 0.0, -low))
        last = p
    if last is not None:
        low = float(np.percentile(rig.skin(rig.fk(last))[:, 2], 0.4))
        for i in range(blend):
            k = _smooth((i + 1) / blend)
            clip[len(clip) - blend + i].pelvis_loc += rest_rot @ Vector((0.0, 0.0, -low * k))
    return clip


def lying_report(rig: Rig, pose: Pose) -> dict[str, float]:
    """Numbers used to judge a corpse: how low, how flat, and how far each limb hovers."""
    world = rig.fk(pose)
    skin = rig.skin(world)
    out = {
        "min_z": float(skin[:, 2].min()),
        "p90_z": float(np.percentile(skin[:, 2], 90)),
        "center_fwd": float(-skin[:, 1].mean()),
        "center_left": float(skin[:, 0].mean()),
    }
    for name in ("Head", "Chest", "Pelvis", "Forearm_L", "Forearm_R", "Thigh_L", "Thigh_R", "Foot_L", "Foot_R"):
        part = skin[rig.dominant == rig.names.index(name)]
        out[f"gap_{name}"] = float(part[:, 2].min()) if len(part) else 0.0
    return out


# ---------------------------------------------------------------------------
# Keying and export
# ---------------------------------------------------------------------------


def key_clip(bpy: Any, arm_obj: Any, name: str, poses: list[Pose]) -> None:
    """Key one rotation per bone per frame (plus pelvis translation) onto a muted NLA track."""
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()
    action = bpy.data.actions.new(name=name)
    arm_obj.animation_data.action = action
    last: dict[str, Quaternion] = {}
    for frame, pose in enumerate(poses):
        for bone in BODY_BONES:
            pb = arm_obj.pose.bones[bone]
            q = pose.rot.get(bone, Quaternion()).copy()
            if bone in last and q.dot(last[bone]) < 0.0:
                q.negate()
            last[bone] = q.copy()
            pb.rotation_quaternion = q
            pb.keyframe_insert(data_path="rotation_quaternion", frame=frame)
        pelvis = arm_obj.pose.bones["Pelvis"]
        pelvis.location = pose.pelvis_loc
        pelvis.keyframe_insert(data_path="location", frame=frame)
    track = arm_obj.animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, 0, action)
    strip.action_frame_start = 0
    strip.action_frame_end = len(poses) - 1
    track.mute = True
    arm_obj.animation_data.action = None
    for pb in arm_obj.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)


class _TrackFilter:
    is_critical = True

    def animation_channels_armature_sampled(self, channels: list[Any], *_: Any) -> None:
        def keep(channel: Any) -> bool:
            path, node = channel.target.path, channel.target.node
            if node is None or path == "scale" or node.name == SOCKET_BONE:
                return False
            return path != "translation" or node.name == "Pelvis"

        channels[:] = [c for c in channels if keep(c)]


def install_export_track_filter(bpy: Any) -> None:
    """Register an exporter hook. Only the pelvis is ever moved and nothing is ever scaled."""
    module = types.ModuleType("slxg_sludge_track_filter")
    module.glTF2ExportUserExtension = _TrackFilter  # type: ignore[attr-defined]
    sys.modules[module.__name__] = module
    if module.__name__ not in bpy.context.preferences.addons:
        bpy.context.preferences.addons.new().module = module.__name__
