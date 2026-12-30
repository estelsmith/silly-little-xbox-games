"""Procedural PBR hardware for Sludge Squad: squad guns, Thumper, cab interior and throwables.

Blender space: -Y forward, +Z up (glTF: +Z forward, +Y up). The shooter's or driver's left is +X. Every model uses one 6-tile weapon
atlas from `weapons_wave2.py`, so each separate node costs one draw call.

  - squad-rifle / squad-shotgun / squad-smg: one mesh, origin at the right-hand grip, `Muzzle`.
  - vm-thumper: ThumperReceiver > ThumperBarrel (origin on the hinge pin) > ThumperShell.
  - vehicle-cab-interior: CabInterior > SteeringWheel (origin on the column axis, column = local Z),
    origin at the driver's eye.
  - throwable-molotov / throwable-bait (origin at centre), jerry-can (origin at bottom centre).
"""

from __future__ import annotations

import math
import os
import sys
from typing import Any, Callable

import bmesh
import numpy as np
from mathutils import Matrix, Vector

_MODELS_DIR = os.path.dirname(os.path.abspath(__file__))
if _MODELS_DIR not in sys.path:
    sys.path.insert(0, _MODELS_DIR)

import _pbr_textures as pbr
import weapons_wave2 as w2

Vec3 = tuple[float, float, float]
_box = w2._add_box
_cyl = w2._add_cyl
_yz = w2._add_extruded_yz
_xz = w2._add_extruded_xz_y


# ---------------------------------------------------------------------------
# Shared helpers
# ---------------------------------------------------------------------------


def _plain_paint(seed: int, base: Vec3, chips: float) -> tuple[Any, Any, Any]:
    """Soft paint or paper without panel seams and rivets; `chips` is the share of worn spots."""
    tone = pbr.gen_fbm(256, seed, octaves=4, base_freq=3)[..., None]
    fine = pbr.gen_fbm(256, seed + 1, octaves=4, base_freq=16)
    wear = np.clip((fine - (1.0 - chips)) * 9.0, 0.0, 1.0)[..., None]
    col = np.asarray(base, dtype=np.float32)
    albedo = col * (0.80 + 0.40 * tone) * (1.0 - 0.55 * wear) + np.float32(0.10) * wear
    rough = np.clip(0.62 + (fine - 0.5) * 0.22, 0.42, 0.85).astype(np.float32)
    bump = np.clip(0.5 + (fine - 0.5) * 0.25 - wear[..., 0] * 0.25, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough, bump


def _atlas(name: str, seed: int, *, size: int = 512, metal_base: Vec3 = (0.21, 0.23, 0.26),
           paint_base: Vec3 | None = None, wood_tint: Vec3 | None = None, plain_chips: float | None = None,
           **tiles: Any) -> Any:
    """Six-tile atlas: primary gunmetal, secondary paint or wood, steel, grip, accent, brass."""
    gun_a, gun_r, gun_b = pbr.gen_brushed_metal_maps(size=256, seed=seed, base=metal_base, wear=0.46)
    if wood_tint is not None:
        sec_a, sec_r, _, sec_b = w2._gen_hickory_wood_maps(256, seed + 1)
        sec_a = sec_a.mean(axis=(0, 1)) * 0.55 + sec_a * 0.45  # calmer grain than the axe haft
        sec_a = np.clip(sec_a * np.asarray(wood_tint, dtype=np.float32), 0.0, 1.0)
        sec_r = np.clip(sec_r + 0.08, 0.40, 0.80)
        sec_m: Any = 0.0
    elif plain_chips is not None:
        sec_a, sec_r, sec_b = _plain_paint(seed + 1, paint_base or (0.18, 0.20, 0.22), plain_chips)
        sec_m = 0.04
    else:
        sec_a, sec_r, sec_b = pbr.gen_painted_armor_maps(
            size=256, seed=seed + 1, base=paint_base or (0.18, 0.20, 0.22), mud_bottom=0.06, scratches=0.30
        )
        sec_r = np.clip(sec_r, 0.40, 0.82)
        sec_m = 0.12
    mat = w2._build_weapon_atlas(
        name,
        primary_albedo=gun_a,
        primary_bump=gun_b,
        primary_rough=np.clip(gun_r * 0.9 + 0.05, 0.24, 0.60),
        primary_metal=np.clip(0.84 - (gun_r - 0.30) * 0.35, 0.60, 0.92),
        secondary_albedo=sec_a,
        secondary_bump=sec_b,
        secondary_rough=sec_r,
        secondary_metal=sec_m,
        seed=seed,
        **tiles,
    )
    if size < 512:
        for node in mat.node_tree.nodes:
            if node.type == "TEX_IMAGE":
                w = max(128, node.image.size[0] * size // 512)
                node.image.scale(w, w)
                node.image.pack()
    return mat


def _lathe(pb: Any, profile: list[tuple[float, float]], slot: str, *, axis: str = "Y", centre: Vec3 = (0, 0, 0),
           segments: int = 16, split: float = 40.0, xform: Matrix | None = None) -> None:
    """Revolve (along, radius) points round Y or Z. The first and last ring are capped unless equal."""
    tmp = bmesh.new()
    closed = profile[0] == profile[-1]
    pts = profile[:-1] if closed else profile
    rings = []
    for along, radius in pts:
        ring = []
        for k in range(segments):
            a = 2.0 * math.pi * k / segments
            c, s = math.cos(a) * radius, math.sin(a) * radius
            ring.append(tmp.verts.new((c, along, s) if axis == "Y" else (c, s, along)))
        rings.append(ring)
    n = len(rings)
    for i in range(n if closed else n - 1):
        r0, r1 = rings[i], rings[(i + 1) % n]
        for k in range(segments):
            j = (k + 1) % segments
            tmp.faces.new((r0[k], r0[j], r1[j], r1[k]))
    if not closed:
        tmp.faces.new(rings[0])
        tmp.faces.new(rings[-1])
    m = Matrix.Translation(Vector(centre))
    bmesh.ops.transform(tmp, matrix=(xform @ m) if xform is not None else m, verts=tmp.verts)
    pb.merge_closed(tmp, slot, smooth=True, split_angle_deg=split)


def _torus(pb: Any, major: float, minor: float, slot: str, *, segs: int = 28, sides: int = 8,
           xform: Matrix | None = None) -> None:
    """Ring around local Z."""
    prof = [
        (math.sin(2 * math.pi * k / sides) * minor, major + math.cos(2 * math.pi * k / sides) * minor)
        for k in range(sides)
    ]
    _lathe(pb, [*prof, prof[0]], slot, axis="Z", segments=segs, split=80.0, xform=xform)


def _node(bpy: Any, pb: Any, name: str, mat: Any, *, pivot: Vec3 = (0, 0, 0), parent: Any = None,
          parent_pivot: Vec3 = (0, 0, 0)) -> Any:
    """Finish a part that was modelled in model space as a node with its own origin."""
    obj = pb.build_object(bpy, name, mat)
    obj.data.transform(Matrix.Translation(-Vector(pivot)))
    obj.parent = parent
    obj.location = Vector(pivot) - Vector(parent_pivot)
    return obj


def _empty(bpy: Any, name: str, at: Vec3, parent: Any, parent_pivot: Vec3 = (0, 0, 0)) -> None:
    # A mesh with no vertices exports as a plain glTF node; the runner drops leaf empties.
    obj = bpy.data.objects.new(name, bpy.data.meshes.new(name))
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = parent
    obj.location = Vector(at) - Vector(parent_pivot)


def _shift(pb: Any, offset: Vec3) -> None:
    bmesh.ops.translate(pb._bm, vec=Vector(offset), verts=list(pb._bm.verts))


# ---------------------------------------------------------------------------
# Squadmate guns (seen from 3 m and further, <= 1200 tris)
# ---------------------------------------------------------------------------


def build_squad_rifle(bpy: Any) -> None:
    mat = _atlas("SquadRifleAtlas", 811, size=256, paint_base=(0.30, 0.31, 0.24), grip_hex="#23272C", steel_hex="#565E67", steel_rough=0.40)
    pb = w2.SplitPartBuilder()
    z = 0.092  # bore line
    # Receiver, magwell, trigger guard, grip
    _xz(pb, [(-0.022, z - 0.034), (-0.022, z + 0.014), (-0.013, z + 0.026), (0.013, z + 0.026), (0.022, z + 0.014), (0.022, z - 0.034)], 0.075, -0.165, "primary", bevel=0.003)
    _yz(pb, [(0.060, z - 0.030), (-0.050, z - 0.030), (-0.060, z - 0.075), (-0.128, z - 0.075), (-0.150, z - 0.030)], 0.036, "primary")
    _box(pb, (0.0, -0.026, 0.004), (0.012, 0.070, 0.007), "primary")
    _box(pb, (0.0, -0.024, 0.024), (0.006, 0.008, 0.028), "steel")
    _yz(pb, [(0.034, 0.062), (-0.018, 0.062), (-0.020, 0.020), (0.004, -0.060), (0.046, -0.052), (0.034, 0.000)], 0.034, "grip", bevel=0.005)
    # Curved magazine in two segments
    _box(pb, (0.0, -0.100, -0.026), (0.026, 0.060, 0.116), "steel", rot=(-0.10, 0.0, 0.0), bevel=0.003)
    _box(pb, (0.0, -0.1155, -0.110), (0.026, 0.058, 0.084), "steel", rot=(-0.28, 0.0, 0.0), bevel=0.003)
    # Handguard, vertical grip, rail
    _xz(pb, [(-0.026, z - 0.022), (-0.026, z + 0.014), (-0.013, z + 0.027), (0.013, z + 0.027), (0.026, z + 0.014), (0.026, z - 0.022), (0.013, z - 0.032), (-0.013, z - 0.032)], -0.165, -0.405, "secondary", bevel=0.003)
    for gy in (-0.215, -0.285, -0.355):
        _box(pb, (0.0, gy, z), (0.0545, 0.040, 0.013), "grip", bevel=0.0)
    _cyl(pb, (0, -0.300, z - 0.030), (0, -0.312, z - 0.125), 0.016, 0.018, "grip", segments=8)
    _box(pb, (0.0, -0.165, z + 0.030), (0.020, 0.440, 0.010), "primary", bevel=0.0)
    # Barrel, gas block, brake
    _cyl(pb, (0, -0.40, z), (0, -0.545, z), 0.0105, 0.0100, "steel", segments=8)
    _box(pb, (0, -0.425, z + 0.010), (0.024, 0.030, 0.042), "primary", bevel=0.0)
    _cyl(pb, (0, -0.535, z), (0, -0.600, z), 0.0150, 0.0160, "primary", segments=8)
    # Stock
    _cyl(pb, (0, 0.070, z - 0.004), (0, 0.170, z - 0.004), 0.016, 0.016, "steel", segments=8)
    _yz(pb, [(0.120, z + 0.018), (0.285, z + 0.018), (0.285, z - 0.118), (0.262, z - 0.118), (0.205, z - 0.045), (0.120, z - 0.030)], 0.034, "secondary", bevel=0.004)
    _box(pb, (0, 0.290, z - 0.050), (0.038, 0.014, 0.140), "grip", bevel=0.0)
    # Compact scope
    for ry in (-0.060, -0.005):
        _box(pb, (0, ry, z + 0.046), (0.018, 0.018, 0.026), "primary", bevel=0.0)
    _cyl(pb, (0, 0.040, z + 0.070), (0, -0.075, z + 0.070), 0.018, 0.018, "primary", segments=10)
    _cyl(pb, (0, -0.075, z + 0.070), (0, -0.115, z + 0.070), 0.019, 0.025, "primary", segments=10)
    _cyl(pb, (0, -0.030, z + 0.086), (0, -0.030, z + 0.100), 0.010, 0.010, "steel", segments=6)
    body = _node(bpy, pb, "SquadRifle", mat)
    _empty(bpy, "Muzzle", (0.0, -0.602, z), body)


def build_squad_shotgun(bpy: Any) -> None:
    mat = _atlas("SquadShotgunAtlas", 821, size=256, wood_tint=(0.72, 0.58, 0.46), accent_hex="#C22A22", grip_hex="#22262B")
    pb = w2.SplitPartBuilder()
    z = 0.080
    # Receiver, port, trigger
    _yz(pb, [(0.050, z + 0.022), (-0.150, z + 0.026), (-0.155, z - 0.038), (-0.010, z - 0.042), (0.050, z - 0.022)], 0.042, "primary", bevel=0.004)
    _box(pb, (-0.0205, -0.080, z + 0.004), (0.005, 0.072, 0.022), "steel", bevel=0.0)
    _box(pb, (0.0, -0.038, 0.006), (0.012, 0.080, 0.007), "primary", bevel=0.0)
    _box(pb, (0.0, -0.077, 0.022), (0.012, 0.007, 0.034), "primary", bevel=0.0)
    _box(pb, (0.0, -0.030, 0.026), (0.006, 0.008, 0.030), "steel", bevel=0.0)
    # Barrel over magazine tube, clamp, bead
    _cyl(pb, (0, -0.145, z + 0.010), (0, -0.560, z + 0.010), 0.0140, 0.0130, "primary", segments=10)
    _cyl(pb, (0, -0.145, z - 0.022), (0, -0.500, z - 0.022), 0.0125, 0.0125, "steel", segments=10)
    _cyl(pb, (0, -0.500, z - 0.022), (0, -0.518, z - 0.022), 0.0150, 0.0135, "primary", segments=10)
    _box(pb, (0, -0.455, z - 0.006), (0.034, 0.022, 0.052), "primary", bevel=0.0)
    _box(pb, (0, -0.545, z + 0.028), (0.005, 0.010, 0.012), "brass", bevel=0.0)
    # Ribbed wooden pump
    _lathe(pb, [(-0.225, 0.021), (-0.235, 0.028), (-0.262, 0.0255), (-0.290, 0.028), (-0.318, 0.0255), (-0.346, 0.028), (-0.374, 0.0255), (-0.392, 0.027), (-0.400, 0.021)], "secondary", centre=(0, 0, z - 0.020), segments=10, split=30.0)
    # Wooden stock with the wrist at the origin
    _yz(pb, [(0.030, z + 0.016), (0.030, z - 0.034), (-0.004, -0.004), (0.016, -0.026), (0.075, 0.000), (0.290, -0.060), (0.300, 0.060), (0.100, z - 0.018)], 0.036, "secondary", bevel=0.007)
    _yz(pb, [(0.290, -0.061), (0.306, -0.061), (0.316, 0.061), (0.300, 0.061)], 0.038, "grip")
    # Shell carrier on the left side of the stock
    _box(pb, (0.0200, 0.190, 0.030), (0.004, 0.092, 0.030), "grip", rot=(-0.20, 0, 0), bevel=0.0)
    for k in range(4):
        y = 0.158 + k * 0.021
        zz = 0.036 - k * 0.0045
        _cyl(pb, (0.0255, y, zz - 0.026), (0.0255, y, zz + 0.022), 0.0085, 0.0085, "accent", segments=6)
        _cyl(pb, (0.0255, y, zz + 0.022), (0.0255, y, zz + 0.032), 0.0090, 0.0090, "brass", segments=6)
    body = _node(bpy, pb, "SquadShotgun", mat)
    _empty(bpy, "Muzzle", (0.0, -0.562, z + 0.010), body)


def build_squad_smg(bpy: Any) -> None:
    mat = _atlas("SquadSmgAtlas", 831, size=256, paint_base=(0.17, 0.18, 0.20), grip_hex="#1E2227", steel_hex="#4C545D", steel_rough=0.40)
    pb = w2.SplitPartBuilder()
    z = 0.082
    _xz(pb, [(-0.024, z - 0.030), (-0.024, z + 0.014), (-0.014, z + 0.024), (0.014, z + 0.024), (0.024, z + 0.014), (0.024, z - 0.030)], 0.085, -0.225, "secondary", bevel=0.003)
    _box(pb, (0, -0.110, z - 0.040), (0.036, 0.056, 0.050), "secondary", bevel=0.004)
    _box(pb, (0, -0.110, -0.060), (0.024, 0.040, 0.190), "steel", rot=(-0.06, 0, 0), bevel=0.003)
    _box(pb, (0, -0.116, -0.158), (0.029, 0.047, 0.012), "grip", rot=(-0.06, 0, 0), bevel=0.0)
    _box(pb, (-0.0245, -0.070, z), (0.004, 0.060, 0.018), "steel", bevel=0.0)
    _yz(pb, [(0.034, 0.056), (-0.018, 0.056), (-0.020, 0.020), (0.004, -0.058), (0.044, -0.050), (0.034, 0.000)], 0.034, "grip", bevel=0.005)
    _box(pb, (0, -0.042, 0.006), (0.012, 0.070, 0.007), "primary", bevel=0.0)
    _box(pb, (0, -0.026, 0.026), (0.006, 0.008, 0.028), "steel", bevel=0.0)
    # Angled foregrip, barrel and suppressor
    _yz(pb, [(-0.150, z - 0.028), (-0.215, z - 0.028), (-0.222, z - 0.046), (-0.172, z - 0.092), (-0.150, z - 0.080)], 0.028, "grip", bevel=0.004)
    _cyl(pb, (0, -0.220, z), (0, -0.262, z), 0.0130, 0.0130, "steel", segments=8)
    _cyl(pb, (0, -0.255, z), (0, -0.425, z), 0.0205, 0.0205, "primary", segments=12)
    _cyl(pb, (0, -0.425, z), (0, -0.432, z), 0.0205, 0.0170, "primary", segments=12)
    # Skeleton stock
    for sz in (z + 0.006, z - 0.022):
        _cyl(pb, (0, 0.080, sz), (0, 0.245, sz), 0.0062, 0.0062, "steel", segments=6)
    _box(pb, (0, 0.250, z - 0.030), (0.030, 0.016, 0.110), "grip", bevel=0.004)
    # Red-dot block on a rail
    _box(pb, (0, -0.060, z + 0.028), (0.019, 0.250, 0.010), "primary", bevel=0.0)
    _box(pb, (0, -0.055, z + 0.040), (0.030, 0.048, 0.016), "primary", bevel=0.0)
    for s in (-1.0, 1.0):
        _box(pb, (s * 0.0175, -0.062, z + 0.060), (0.005, 0.030, 0.030), "primary", bevel=0.0)
    _box(pb, (0, -0.062, z + 0.0765), (0.040, 0.030, 0.005), "primary", bevel=0.0)
    body = _node(bpy, pb, "SquadSmg", mat)
    _empty(bpy, "Muzzle", (0.0, -0.434, z), body)


# ---------------------------------------------------------------------------
# Thumper: break-action 40 mm grenade launcher viewmodel
# ---------------------------------------------------------------------------

THUMPER_BORE_Z = 0.068
THUMPER_HINGE: Vec3 = (0.0, -0.096, 0.022)
THUMPER_SHELL: Vec3 = (0.0, -0.084, THUMPER_BORE_Z)
THUMPER_SIGHT: Vec3 = (0.0, -0.205, 0.152)


def build_vm_thumper(bpy: Any) -> None:
    mat = _atlas(
        "ThumperAtlas", 841, wood_tint=(0.70, 0.56, 0.44), metal_base=(0.20, 0.22, 0.24), steel_hex="#7E8A96",
        steel_rough=0.30, grip_hex="#1D2024", accent_hex="#D9A521", accent_metal=0.05, accent_rough=0.42,
        brass_hex="#C9A04A", bump_strength=0.40,
    )
    bz = THUMPER_BORE_Z
    rec = w2.SplitPartBuilder()
    # Receiver: flat-sided block with a standing breech face, floor and hinge ears
    _yz(rec, [(0.072, 0.090), (0.050, 0.106), (-0.040, 0.110), (-0.076, 0.104), (-0.076, 0.030), (-0.052, 0.012), (0.040, 0.016), (0.072, 0.034)], 0.056, "primary", bevel=0.005, bevel_segs=2)
    _cyl(rec, (0, -0.070, bz), (0, -0.0795, bz), 0.0310, 0.0300, "steel", segments=24)
    _cyl(rec, (0, -0.079, bz), (0, -0.0812, bz), 0.0040, 0.0030, "brass", segments=8)
    for s in (-1.0, 1.0):
        _yz(rec, [(-0.050, 0.036), (-0.108, 0.036), (-0.114, 0.022), (-0.104, 0.010), (-0.050, 0.008)], 0.009, "primary", bevel=0.002, xform=Matrix.Translation(Vector((s * 0.0235, 0, 0))))
        _cyl(rec, (s * 0.027, THUMPER_HINGE[1], THUMPER_HINGE[2]), (s * 0.031, THUMPER_HINGE[1], THUMPER_HINGE[2]), 0.0085, 0.0078, "steel", segments=12)
        # Side plate, screws
        _box(rec, (s * 0.0285, 0.000, 0.060), (0.003, 0.080, 0.044), "steel", bevel=0.0012)
        for sy, sz in ((-0.030, 0.074), (0.030, 0.074), (-0.030, 0.046), (0.030, 0.046)):
            _cyl(rec, (s * 0.0295, sy, sz), (s * 0.0315, sy, sz), 0.0042, 0.0038, "brass", segments=8)
    # Barrel release lever on top, kept low so it stays under the sight line
    _yz(rec, [(0.046, 0.104), (0.040, 0.114), (-0.012, 0.115), (-0.026, 0.107)], 0.018, "steel", bevel=0.002)
    _yz(rec, [(0.050, 0.104), (0.074, 0.110), (0.072, 0.117), (0.044, 0.114)], 0.013, "grip", bevel=0.002)
    # Trigger and guard
    _box(rec, (0, -0.012, 0.002), (0.007, 0.009, 0.030), "steel", rot=(0.22, 0, 0), bevel=0.0015)
    _yz(rec, [(-0.052, 0.014), (-0.058, 0.014), (-0.050, -0.018), (-0.036, -0.027), (0.010, -0.027), (0.010, -0.021), (-0.034, -0.021), (-0.045, -0.014)], 0.013, "primary")
    # Wooden stock: pistol wrist at the origin running back to a rubber pad
    _yz(rec, [(0.030, 0.026), (0.000, 0.016), (-0.004, -0.020), (0.012, -0.078), (0.030, -0.088), (0.052, -0.078), (0.056, -0.034), (0.086, -0.010), (0.230, -0.046), (0.262, -0.052), (0.262, 0.064), (0.140, 0.072), (0.070, 0.088), (0.066, 0.034)], 0.040, "secondary", bevel=0.0055, bevel_segs=2)
    _yz(rec, [(0.260, -0.054), (0.280, -0.054), (0.280, 0.065), (0.260, 0.065)], 0.042, "grip", bevel=0.005, bevel_segs=2)
    _box(rec, (0, 0.040, 0.087), (0.034, 0.066, 0.012), "steel", rot=(-0.26, 0, 0), bevel=0.003)
    receiver = _node(bpy, rec, "ThumperReceiver", mat)

    bar = w2.SplitPartBuilder(default_split_deg=36.0)
    # Hollow barrel: chamber step, bore, stepped outer wall and muzzle ring
    _lathe(bar, [
        (-0.0825, 0.0232), (-0.0825, 0.0330), (-0.150, 0.0330), (-0.156, 0.0300), (-0.418, 0.0292), (-0.424, 0.0325),
        (-0.452, 0.0325), (-0.456, 0.0300), (-0.456, 0.0215), (-0.450, 0.0208), (-0.140, 0.0208), (-0.136, 0.0232),
        (-0.0825, 0.0232),
    ], "primary", centre=(0, 0, bz), segments=28)
    # Hinge lug and knuckle under the chamber
    _box(bar, (0, -0.118, 0.034), (0.030, 0.062, 0.018), "primary", bevel=0.003)
    _cyl(bar, (-0.0185, THUMPER_HINGE[1], THUMPER_HINGE[2]), (0.0185, THUMPER_HINGE[1], THUMPER_HINGE[2]), 0.0105, 0.0105, "steel", segments=16)
    # Grooved wooden forend, cut to a U so it wraps the lower half
    prof = [(-0.036, 0.074), (-0.0365, 0.052), (-0.028, 0.030), (-0.013, 0.020), (0.013, 0.020), (0.028, 0.030), (0.0365, 0.052), (0.036, 0.074)]
    _xz(bar, prof, -0.165, -0.345, "secondary", bevel=0.005, bevel_segs=2)
    for s in (-1.0, 1.0):
        for gz in (0.047, 0.060):
            _box(bar, (s * 0.0362, -0.255, gz), (0.004, 0.150, 0.0045), "grip", bevel=0.0)
    _cyl(bar, (0, -0.348, bz), (0, -0.366, bz), 0.0345, 0.0345, "steel", segments=24)
    # Yellow hazard band by the muzzle
    _cyl(bar, (0, -0.396, bz), (0, -0.410, bz), 0.0306, 0.0306, "accent", segments=24)

    # Flip-up leaf sight: open frame, eye looks through the window at the front blade
    sx, sy, sz = THUMPER_SIGHT
    _box(bar, (0, sy, 0.102), (0.046, 0.034, 0.010), "primary", bevel=0.002)
    _cyl(bar, (-0.025, sy, 0.111), (0.025, sy, 0.111), 0.0045, 0.0045, "steel", segments=8)
    for s in (-1.0, 1.0):
        _box(bar, (s * 0.0205, sy, 0.141), (0.0045, 0.004, 0.064), "primary", bevel=0.0008)
        for k in range(4):  # range notches on the outside of the posts
            _box(bar, (s * 0.0235, sy, 0.130 + k * 0.011), (0.002, 0.0045, 0.0022), "accent", bevel=0.0)
    _box(bar, (0, sy, 0.1745), (0.0455, 0.004, 0.0045), "primary", bevel=0.0008)
    _box(bar, (0, sy, 0.1265), (0.0385, 0.004, 0.0040), "primary", bevel=0.0008)
    # Front blade: the tip sits just under the sight line, between two low ears
    _box(bar, (0, -0.438, 0.104), (0.022, 0.022, 0.012), "primary", bevel=0.002)
    _yz(bar, [(-0.430, 0.106), (-0.448, 0.106), (-0.446, 0.1505), (-0.442, 0.1505)], 0.0034, "accent")
    for s in (-1.0, 1.0):
        _box(bar, (s * 0.0095, -0.439, 0.121), (0.0025, 0.012, 0.030), "primary", bevel=0.0006)
    barrel = _node(bpy, bar, "ThumperBarrel", mat, pivot=THUMPER_HINGE, parent=receiver)

    sh = w2.SplitPartBuilder(default_split_deg=30.0)
    # 40 mm round, base at the breech: rimmed brass case, painted ogive
    _lathe(sh, [(0.0010, 0.0180), (0.0, 0.0245), (-0.0030, 0.0245), (-0.0035, 0.0212), (-0.0480, 0.0212)], "brass", centre=THUMPER_SHELL, segments=24)
    _cyl(sh, (0, THUMPER_SHELL[1] + 0.0016, bz), (0, THUMPER_SHELL[1], bz), 0.0060, 0.0070, "steel", segments=12)
    _lathe(sh, [(-0.0480, 0.0204), (-0.0600, 0.0204), (-0.0740, 0.0180), (-0.0850, 0.0125), (-0.0900, 0.0050)], "accent", centre=THUMPER_SHELL, segments=24)
    _node(bpy, sh, "ThumperShell", mat, pivot=THUMPER_SHELL, parent=barrel, parent_pivot=THUMPER_HINGE)
    _empty(bpy, "Muzzle", (0.0, -0.458, bz), barrel, THUMPER_HINGE)


# ---------------------------------------------------------------------------
# Vehicle cab interior (origin at the driver's eye)
# ---------------------------------------------------------------------------

CAB_WHEEL: Vec3 = (0.0, -0.345, -0.155)
CAB_WHEEL_TILT = math.radians(-32.0)


def _paint_gauges(mat: Any) -> None:
    """Draw three instrument dials over the accent tile (u 0.5-0.75, v 0.5-1)."""
    img = next(n.image for n in mat.node_tree.nodes if n.type == "TEX_IMAGE" and n.image.name.endswith("_albedo"))
    w = img.size[0]
    px = np.empty(w * w * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(w, w, 4)
    q = w // 4
    yy, xx = np.mgrid[0:q, 0:q].astype(np.float32) / q * 2.0 - 1.0 + 1.0 / q
    r = np.hypot(xx, yy)
    a = np.degrees(np.arctan2(xx, yy))
    for i, needle in enumerate((-60.0, 35.0)):
        dial = np.full((q, q, 3), 0.035, dtype=np.float32)
        tick = (np.abs((a + 180.0) % 27.0 - 13.5) > 11.6) & (r > 0.62) & (r < 0.84) & (np.abs(a) < 137.0)
        dial[tick] = (0.80, 0.78, 0.66)
        dial[(r > 0.62) & (r < 0.84) & (a > 95.0) & (a < 137.0)] = (0.62, 0.10, 0.06)
        n = math.radians(needle)
        along = xx * math.sin(n) + yy * math.cos(n)
        across = np.abs(xx * math.cos(n) - yy * math.sin(n))
        dial[(across < 0.055) & (along > -0.15) & (along < 0.72)] = (0.90, 0.42, 0.10)
        dial[r < 0.13] = (0.16, 0.16, 0.17)
        dial[(r > 0.90)] = (0.30, 0.31, 0.32)
        px[w // 2 + i * q : w // 2 + (i + 1) * q, w // 2 : w // 2 + q, :3] = dial
    img.pixels.foreach_set(px.ravel())
    img.update()
    img.pack()


def _dial(pb: Any, centre: Vec3, radius: float, which: int, tilt: float) -> None:
    """Flat disc facing the driver, mapped to one of the two painted dials."""
    tmp = bmesh.new()
    uv = tmp.loops.layers.uv.verify()
    n = 20
    m = Matrix.Translation(Vector(centre)) @ Matrix.Rotation(tilt, 4, "X")
    ring = [(math.cos(2 * math.pi * k / n), math.sin(2 * math.pi * k / n)) for k in range(n)]
    face = tmp.faces.new([tmp.verts.new(m @ Vector((c * radius, 0.0, s * radius))) for c, s in ring])
    face.normal_update()
    if face.normal.y < 0.0:
        face.normal_flip()
    for loop in face.loops:
        p = m.inverted() @ loop.vert.co
        loop[uv].uv = (0.625 - p.x / radius * 0.121, 0.625 + 0.25 * which + p.z / radius * 0.121)
    vm = {v: pb._bm.verts.new(v.co) for v in tmp.verts}
    nf = pb._bm.faces.new([vm[l.vert] for l in face.loops])
    for src, dst in zip(face.loops, nf.loops):
        dst[pb._uv].uv = src[uv].uv
    tmp.free()


def build_cab_interior(bpy: Any) -> None:
    mat = _atlas(
        "CabInteriorAtlas", 851, plain_chips=0.36, paint_base=(0.23, 0.24, 0.22), metal_base=(0.16, 0.17, 0.18), grip_hex="#1B1D20",
        grip_rough=0.86, steel_hex="#77808A", steel_rough=0.36, bump_strength=0.34,
    )
    _paint_gauges(mat)
    pb = w2.SplitPartBuilder(default_split_deg=40.0)
    x0, x1 = -1.42, 0.50  # inner door faces; left-hand drive, the cab centre line is at x = -0.46
    mid = (x0 + x1) * 0.5
    span = x1 - x0
    # Dash: padded top above every vehicle's bonnet line, rolled edge, face and lower shelf
    _yz(pb, [(-0.200, -0.300), (-0.196, -0.268), (-0.215, -0.252), (-0.270, -0.247), (-0.760, -0.232), (-0.800, -0.250), (-0.800, -0.420), (-0.230, -0.560), (-0.205, -0.520)], span, "grip", bevel=0.008, bevel_segs=2, xform=Matrix.Translation(Vector((mid, 0, 0))))
    # Defroster slots and a trim strip along the top
    for k in range(3):
        _box(pb, (-k * 0.46, -0.700, -0.2325), (0.30, 0.045, 0.004), "primary", bevel=0.0)
    _box(pb, (mid, -0.212, -0.2585), (span - 0.02, 0.010, 0.012), "steel", rot=(0.6, 0, 0), bevel=0.002)

    # Instrument hood in front of the wheel with two dials and warning lamps
    _yz(pb, [(-0.545, -0.245), (-0.560, -0.155), (-0.530, -0.138), (-0.660, -0.140), (-0.720, -0.235)], 0.330, "secondary", bevel=0.006, bevel_segs=2)
    for i, dx in enumerate((-0.078, 0.078)):
        _cyl(pb, (dx, -0.5560, -0.196), (dx, -0.5440, -0.1975), 0.045, 0.045, "steel", segments=20)
        _dial(pb, (dx, -0.5432, -0.1976), 0.041, i, math.radians(-8.0))
    for k in range(3):
        _box(pb, (-0.018 + k * 0.018, -0.5480, -0.222), (0.010, 0.010, 0.007), ("brass", "steel", "brass")[k], bevel=0.0)

    # Centre stack: radio with knobs, switch row, handset on a hook
    _box(pb, (-0.44, -0.330, -0.205), (0.250, 0.160, 0.085), "secondary", rot=(-0.10, 0, 0), bevel=0.006, bevel_segs=2)
    _box(pb, (-0.44, -0.2485, -0.196), (0.215, 0.006, 0.055), "primary", rot=(-0.10, 0, 0), bevel=0.0015)
    _box(pb, (-0.42, -0.2445, -0.186), (0.090, 0.004, 0.018), "grip", rot=(-0.10, 0, 0), bevel=0.0)
    for dx in (-0.352, -0.528):
        _cyl(pb, (dx, -0.248, -0.196), (dx, -0.226, -0.198), 0.0135, 0.0125, "steel", segments=12)
    for k in range(5):
        _box(pb, (-0.384 - k * 0.022, -0.2430, -0.211), (0.013, 0.006, 0.010), "steel", rot=(-0.10, 0, 0), bevel=0.0)
    _box(pb, (-0.620, -0.300, -0.215), (0.042, 0.105, 0.036), "grip", rot=(0, 0, -0.12), bevel=0.008, bevel_segs=2)
    _box(pb, (-0.620, -0.250, -0.216), (0.050, 0.030, 0.044), "grip", rot=(0, 0, -0.12), bevel=0.008, bevel_segs=2)

    # Passenger side: grab bar, tin and a folded map
    for dx in (-0.86, -1.22):
        _cyl(pb, (dx, -0.330, -0.245), (dx, -0.330, -0.195), 0.011, 0.011, "steel", segments=8)
    _cyl(pb, (-0.845, -0.330, -0.195), (-1.235, -0.330, -0.195), 0.012, 0.012, "steel", segments=10)
    _box(pb, (-1.06, -0.560, -0.200), (0.200, 0.110, 0.080), "primary", rot=(0, 0, -0.16), bevel=0.005)
    _box(pb, (-1.06, -0.560, -0.155), (0.205, 0.115, 0.014), "secondary", rot=(0, 0, -0.16), bevel=0.003)

    # Pillars, header, roof edge, doors with open windows
    for px, lean in ((x0, 1.0), (x1, -1.0)):
        _cyl(pb, (px - 0.02 * lean, -0.760, -0.250), (px + 0.10 * lean, -0.420, 0.420), 0.038, 0.034, "secondary", segments=10)
        # Door top rail, rear post, roof side rail
        _box(pb, (px - 0.035 * lean, -0.150, -0.285), (0.070, 1.300, 0.070), "grip", bevel=0.012, bevel_segs=2)
        _box(pb, (px - 0.050 * lean, -0.150, -0.600), (0.040, 1.300, 0.600), "secondary", bevel=0.004)
        _box(pb, (px - 0.030 * lean, 0.420, 0.080), (0.060, 0.090, 0.720), "secondary", bevel=0.008)
        _box(pb, (px + 0.070 * lean, 0.030, 0.430), (0.090, 0.940, 0.070), "secondary", bevel=0.010)
        # Window crank and pull handle
        _cyl(pb, (px + 0.000 * lean, -0.120, -0.420), (px + 0.030 * lean, -0.120, -0.420), 0.016, 0.014, "steel", segments=10)
        _box(pb, (px + 0.030 * lean, -0.090, -0.430), (0.010, 0.080, 0.014), "steel", bevel=0.002)
    _box(pb, (mid, -0.420, 0.440), (span - 0.16, 0.090, 0.070), "secondary", bevel=0.012, bevel_segs=2)
    _box(pb, (mid, 0.040, 0.485), (span - 0.10, 0.960, 0.030), "grip", bevel=0.006)
    # Sun visors folded up, mirror
    for vx in (-0.02, -0.90):
        _box(pb, (vx, -0.330, 0.405), (0.360, 0.130, 0.014), "grip", rot=(0.18, 0, 0), bevel=0.004)
    _cyl(pb, (-0.46, -0.410, 0.410), (-0.46, -0.400, 0.335), 0.007, 0.007, "steel", segments=8)
    _box(pb, (-0.46, -0.400, 0.300), (0.220, 0.022, 0.062), "grip", rot=(0.10, 0, -0.18), bevel=0.008, bevel_segs=2)
    _box(pb, (-0.4615, -0.3885, 0.301), (0.200, 0.003, 0.048), "steel", rot=(0.10, 0, -0.18), bevel=0.0)

    # Steering column shroud up to the hub
    axis = Vector((0.0, math.sin(-CAB_WHEEL_TILT), math.cos(CAB_WHEEL_TILT)))
    hub = Vector(CAB_WHEEL)
    base = hub - axis * 0.17
    _cyl(pb, tuple(base), tuple(hub - axis * 0.028), 0.036, 0.028, "primary", segments=12)
    _cyl(pb, tuple(hub - axis * 0.050), tuple(hub - axis * 0.050 + Vector((0.115, 0.0, 0.020))), 0.005, 0.0045, "steel", segments=6)
    body = _node(bpy, pb, "CabInterior", mat)

    wheel = w2.SplitPartBuilder(default_split_deg=50.0)
    _torus(wheel, 0.168, 0.0130, "grip", segs=32, sides=8)
    for ang in (90.0, 210.0, 330.0):
        a = math.radians(ang)
        c, s = math.cos(a), math.sin(a)
        _box(wheel, (c * 0.095, s * 0.095, -0.006), (0.135, 0.024, 0.007), "steel", rot=(0, 0, a), bevel=0.002)
    _cyl(wheel, (0, 0, -0.030), (0, 0, 0.004), 0.040, 0.036, "primary", segments=16)
    _cyl(wheel, (0, 0, 0.004), (0, 0, 0.009), 0.026, 0.022, "steel", segments=16)
    obj = wheel.build_object(bpy, "SteeringWheel", mat)
    obj.parent = body
    obj.location = hub
    obj.rotation_mode = "QUATERNION"
    obj.rotation_quaternion = Vector((0.0, 0.0, 1.0)).rotation_difference(axis)


# ---------------------------------------------------------------------------
# Throwables and jerry can
# ---------------------------------------------------------------------------


def build_molotov(bpy: Any) -> None:
    mat = _atlas("MolotovAtlas", 861, size=256, plain_chips=0.40, paint_base=(0.62, 0.56, 0.44), steel_hex="#5A2E0C", steel_rough=0.10,
                 steel_metal=0.05, accent_hex="#E2641A", accent_metal=0.0, accent_rough=0.7, grip_hex="#B9AD92", grip_rough=0.92, grip_metal=0.0)
    pb = w2.SplitPartBuilder(default_split_deg=50.0)
    # Amber bottle, 0.30 m with the rag, centred on the origin
    _lathe(pb, [(-0.130, 0.018), (-0.133, 0.030), (-0.127, 0.036), (0.020, 0.036), (0.040, 0.031), (0.058, 0.018), (0.070, 0.0135), (0.098, 0.0130), (0.100, 0.0160), (0.110, 0.0160), (0.112, 0.0125)], "steel", axis="Z", segments=18)
    # Paper label wrapped round the body
    _lathe(pb, [(-0.082, 0.0364), (-0.082, 0.0372), (-0.012, 0.0372), (-0.012, 0.0364), (-0.082, 0.0364)], "secondary", axis="Z", segments=18)
    # Knotted rag stuffed in the neck with a scorched, glowing end
    _lathe(pb, [(0.078, 0.0150), (0.082, 0.0205), (0.094, 0.0200), (0.098, 0.0150)], "grip", axis="Z", segments=10, split=70)
    _box(pb, (0.022, 0.004, 0.066), (0.016, 0.007, 0.050), "grip", rot=(0.10, -0.42, 0.2), bevel=0.002)
    _box(pb, (0.004, 0.0, 0.124), (0.021, 0.013, 0.036), "grip", rot=(0.12, 0.18, 0.4), bevel=0.004)
    _box(pb, (0.010, -0.003, 0.150), (0.017, 0.010, 0.030), "accent", rot=(0.16, 0.42, 0.7), bevel=0.003)
    _node(bpy, pb, "Molotov", mat, pivot=(0, 0, 0))


def build_bait(bpy: Any) -> None:
    mat = _atlas("BaitAtlas", 871, size=256, paint_base=(0.24, 0.28, 0.33), accent_hex="#19B8D8", accent_metal=0.0, accent_rough=0.3, grip_hex="#15181B")
    lamp = w2.make_solid_material(bpy, "BaitBeacon", "#19D8FF", roughness=0.25, emission_hex="#19D8FF", emission_strength=2.6)
    pb = w2.SplitPartBuilder(default_split_deg=40.0)
    # Siren puck: ribbed canister, speaker grille, cage over the beacon
    _lathe(pb, [(-0.072, 0.030), (-0.070, 0.038), (-0.058, 0.041), (0.018, 0.041), (0.026, 0.036), (0.030, 0.026)], "secondary", axis="Z", segments=18)
    for rz in (-0.052, -0.004, 0.012):
        _lathe(pb, [(rz - 0.004, 0.0405), (rz - 0.004, 0.0435), (rz + 0.004, 0.0435), (rz + 0.004, 0.0405), (rz - 0.004, 0.0405)], "primary", axis="Z", segments=18)
    for k in range(6):
        a = math.pi * k / 3.0
        m = Matrix.Rotation(a, 4, "Z")
        _box(pb, (0.0405, 0, -0.028), (0.005, 0.020, 0.030), "grip", bevel=0.0, xform=m)
        for gz in (-0.036, -0.028, -0.020):
            _box(pb, (0.0430, 0, gz), (0.002, 0.018, 0.003), "steel", bevel=0.0, xform=m)
        _box(pb, (0.0405, 0, 0.004), (0.004, 0.016, 0.006), "accent", bevel=0.0, xform=m)
    for k in range(4):
        m = Matrix.Rotation(math.pi * k / 2.0 + 0.4, 4, "Z")
        _box(pb, (0.0270, 0, 0.046), (0.0035, 0.0045, 0.040), "steel", rot=(0, -0.10, 0), bevel=0.0, xform=m)
    _cyl(pb, (0, 0, 0.064), (0, 0, 0.071), 0.028, 0.024, "steel", segments=14)
    # Spoon and ring
    _yz(pb, [(-0.030, 0.066), (-0.049, 0.052), (-0.049, -0.024), (-0.045, -0.024), (-0.045, 0.050), (-0.028, 0.061)], 0.013, "accent")
    _torus(pb, 0.0115, 0.0016, "steel", segs=14, sides=5, xform=Matrix.Translation(Vector((0.034, 0, 0.066))) @ Matrix.Rotation(1.2, 4, "Y"))
    body = _node(bpy, pb, "BaitGrenade", mat)
    bp = w2.SplitPartBuilder(default_split_deg=60.0)
    _lathe(bp, [(0.028, 0.0215), (0.048, 0.0205), (0.058, 0.0140), (0.063, 0.0040)], "primary", axis="Z", segments=14)
    _node(bpy, bp, "BaitBeacon", lamp, parent=body)


def build_jerry_can(bpy: Any) -> None:
    mat = _atlas("JerryCanAtlas", 881, size=256, plain_chips=0.36, paint_base=(0.52, 0.085, 0.065), steel_hex="#6E767E", steel_rough=0.4, grip_hex="#1C1E20", accent_hex="#D9B23A", accent_metal=0.0)
    pb = w2.SplitPartBuilder(default_split_deg=36.0)
    w, d, h = 0.345, 0.165, 0.405
    # Pressed body with rounded corners and a sloped filler shoulder (front = +X end)
    prof = [(-w / 2 + 0.030, 0.0), (w / 2 - 0.030, 0.0), (w / 2, 0.030), (w / 2, h - 0.085), (w / 2 - 0.070, h), (-w / 2 + 0.030, h), (-w / 2, h - 0.030), (-w / 2, 0.030)]
    _xz(pb, prof, d / 2, -d / 2, "secondary", bevel=0.016, bevel_segs=3)
    # Weld seam round the middle
    seam = [(x * 1.018, z * 1.0 + (0.004 if z > h / 2 else -0.0)) for x, z in prof]
    _xz(pb, seam, 0.004, -0.004, "secondary")
    # Raised X pressing and frame on both faces
    for s in (-1.0, 1.0):
        fy = s * (d / 2 + 0.001)
        ang = math.atan2(0.250, 0.235)
        for q in (-1.0, 1.0):
            _box(pb, (0, fy, 0.185), (0.325, 0.010, 0.026), "secondary", rot=(0, q * ang, 0), bevel=0.004)
        for fx in (-0.140, 0.140):
            _box(pb, (fx, fy, 0.185), (0.016, 0.009, 0.290), "secondary", bevel=0.0035)
        for fz in (0.045, 0.325):
            _box(pb, (0, fy, fz), (0.290, 0.009, 0.016), "secondary", bevel=0.0035)
        # Yellow flammable roundel
        _cyl(pb, (0, s * (d / 2 - 0.002), 0.185), (0, s * (d / 2 + 0.0085), 0.185), 0.036, 0.034, "accent", segments=20)
    # Three carry handles on posts
    for hx in (-0.110, 0.060):
        _box(pb, (hx, 0, h + 0.018), (0.016, d * 0.80, 0.044), "secondary", bevel=0.003)
    for hy in (-0.052, 0.0, 0.052):
        _cyl(pb, (-0.122, hy, h + 0.042), (0.072, hy, h + 0.042), 0.0095, 0.0095, "secondary", segments=8)
    # Filler neck and clamp cap on the slope
    m = Matrix.Translation(Vector((w / 2 - 0.036, 0, h - 0.040))) @ Matrix.Rotation(math.radians(50.0), 4, "Y")
    _cyl(pb, (0, 0, -0.012), (0, 0, 0.026), 0.034, 0.034, "steel", segments=16, xform=m)
    _cyl(pb, (0, 0, 0.022), (0, 0, 0.040), 0.039, 0.036, "grip", segments=16, xform=m)
    _box(pb, (0, 0, 0.044), (0.022, 0.088, 0.010), "steel", bevel=0.002, xform=m)
    _node(bpy, pb, "JerryCan", mat)


_BUILDERS: dict[str, Callable[[Any], None]] = {
    "squad-rifle": build_squad_rifle,
    "squad-shotgun": build_squad_shotgun,
    "squad-smg": build_squad_smg,
    "vm-thumper": build_vm_thumper,
    "vehicle-cab-interior": build_cab_interior,
    "throwable-molotov": build_molotov,
    "throwable-bait": build_bait,
    "jerry-can": build_jerry_can,
}


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    _BUILDERS[str(params["variant"])](bpy)
