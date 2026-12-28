"""Procedural Blender generators for Hellbreaker Infantry & Heavy Bruiser Enemies.

Sculpted, PBR-textured, anatomically joint-pivoted models matching DOOM: The Dark Ages:
  - "enemy-imp-stalker"    : 2.05m hunched sinewy Imp Stalker w/ sweeping ivory horns & molten maw
  - "enemy-shield-soldier" : 1.85m corrupted Sentinel phalanx trooper w/ cannon & dual shields
  - "enemy-hell-knight"    : 3.05m gorilla-hunched Armored Hell Knight w/ GoldenCrossVisor & rune gauntlets

Coordinate convention (Blender Z-up, -Y forward -> glTF Y-up, +Z forward):
  - pivot="bottom-center": feet planted flush at z=0 in Blender -> y=0 in glTF.
  - All parts live under Empty `ModelRoot` so normalization preserves exact joint pivots.
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Any

import bmesh
from mathutils import Euler, Matrix, Vector

_MODELS_DIR = str(Path(__file__).resolve().parent)
if _MODELS_DIR not in sys.path:
    sys.path.insert(0, _MODELS_DIR)

import pbr_textures as pbr


# ---------------------------------------------------------------------------
# Hierarchy & Sculpting Primitives (Zero LEGO Boxes!)
# ---------------------------------------------------------------------------
def make_empty(
    bpy: Any,
    name: str,
    loc_world: tuple[float, float, float] = (0.0, 0.0, 0.0),
    *,
    parent: Any = None,
    parent_world: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> Any:
    obj = bpy.data.objects.new(name, None)
    obj.location = (
        loc_world[0] - parent_world[0],
        loc_world[1] - parent_world[1],
        loc_world[2] - parent_world[2],
    )
    bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def make_part(
    bpy: Any,
    name: str,
    bm: bmesh.types.BMesh,
    materials: Any,
    *,
    pivot_world: tuple[float, float, float],
    parent: Any,
    parent_world: tuple[float, float, float] = (0.0, 0.0, 0.0),
    smooth: bool = True,
    uv_scale: float = 1.6,
) -> Any:
    obj = pbr.new_sculpted_object(
        bpy,
        name,
        bm,
        materials,
        smooth=smooth,
        uv_scale=uv_scale,
        pivot_local=pivot_world,
        parent=parent,
    )
    obj.location = (
        pivot_world[0] - parent_world[0],
        pivot_world[1] - parent_world[1],
        pivot_world[2] - parent_world[2],
    )
    return obj


def merge_tmp(bm: bmesh.types.BMesh, tmp: bmesh.types.BMesh, mat_index: int = 0) -> None:
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    tmp.verts.index_update()
    vert_map = {v.index: bm.verts.new(v.co) for v in tmp.verts}
    for f in tmp.faces:
        try:
            nf = bm.faces.new([vert_map[v.index] for v in f.verts])
            nf.material_index = mat_index
        except ValueError:
            pass
    tmp.free()


def add_organic_mass(
    bm: bmesh.types.BMesh,
    loc: tuple[float, float, float],
    scale: tuple[float, float, float],
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    *,
    subdivisions: int = 2,
    taper_z: float = 0.0,
    pinch_front: float = 0.0,
    flatten_bottom: float = 0.0,
    mat_index: int = 0,
) -> None:
    """Create a smoothly sculpted organic ellipsoid with anatomical taper/pinch deformation."""
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivisions, radius=1.0)
    for v in tmp.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        if taper_z != 0.0:
            tf = max(0.32, 1.0 + taper_z * z)
            x *= tf
            y *= tf
        if pinch_front != 0.0 and y < 0.0:
            pf = max(0.45, 1.0 + pinch_front * y)
            x *= pf
        if flatten_bottom > 0.0 and z < -flatten_bottom:
            z = -flatten_bottom + (z + flatten_bottom) * 0.25
        v.co = Vector((x * scale[0], y * scale[1], z * scale[2]))
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_loft_tube(
    bm: bmesh.types.BMesh,
    points: list[tuple[float, float, float]],
    radii: list[float | tuple[float, float]],
    *,
    segments: int = 10,
    cap_start: bool = True,
    cap_end: bool = True,
    mat_index: int = 0,
) -> None:
    """Create a continuous smooth lofted organic limb, torso, horn, or claw along 3D waypoints."""
    if len(points) < 2 or len(points) != len(radii):
        return
    vecs = [Vector(p) for p in points]
    tmp = bmesh.new()
    rings: list[list[Any]] = []

    prev_right = Vector((1.0, 0.0, 0.0))
    for i, pt in enumerate(vecs):
        if i == 0:
            tangent = vecs[1] - vecs[0]
        elif i == len(vecs) - 1:
            tangent = vecs[-1] - vecs[-2]
        else:
            tangent = vecs[i + 1] - vecs[i - 1]
        if tangent.length < 1e-6:
            tangent = Vector((0.0, 0.0, 1.0))
        else:
            tangent.normalize()

        # Parallel-transport frame to avoid twist kinks
        right = prev_right - tangent * prev_right.dot(tangent)
        if right.length < 1e-5:
            fallback = Vector((0.0, 1.0, 0.0)) if abs(tangent.x) > 0.8 else Vector((1.0, 0.0, 0.0))
            right = tangent.cross(fallback)
        right.normalize()
        fwd = tangent.cross(right).normalized()
        prev_right = right

        r_item = radii[i]
        rx, ry = (r_item, r_item) if isinstance(r_item, (int, float)) else r_item
        ring: list[Any] = []
        for s in range(segments):
            ang = (2.0 * math.pi * s) / segments
            offset = right * (math.cos(ang) * rx) + fwd * (math.sin(ang) * ry)
            ring.append(tmp.verts.new(pt + offset))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for s in range(segments):
            sn = (s + 1) % segments
            try:
                tmp.faces.new([r0[s], r0[sn], r1[sn], r1[s]])
            except ValueError:
                pass

    if cap_start:
        try:
            tmp.faces.new(list(reversed(rings[0])))
        except ValueError:
            pass
    if cap_end:
        try:
            tmp.faces.new(rings[-1])
        except ValueError:
            pass

    merge_tmp(bm, tmp, mat_index=mat_index)


def add_beveled_plate(
    bm: bmesh.types.BMesh,
    size: tuple[float, float, float],
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    *,
    bevel: float = 0.018,
    bevel_segments: int = 2,
    taper_top: float = 1.0,
    curve_y: float = 0.0,
    mat_index: int = 0,
) -> None:
    """Create a chamfered, optionally curved & tapered medieval armor plate."""
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    if abs(curve_y) > 1e-5:
        # Subdivide once along X so curvature bends smoothly
        bmesh.ops.subdivide_edges(
            tmp,
            edges=[e for e in tmp.edges if abs(e.verts[0].co.x - e.verts[1].co.x) > 0.5],
            cuts=2,
            use_grid_fill=True,
        )
    sx, sy, sz = size
    for v in tmp.verts:
        nx, ny, nz = v.co.x, v.co.y, v.co.z
        top_t = 0.5 + nz
        x_scale = 1.0 + (taper_top - 1.0) * top_t
        px = nx * sx * x_scale
        py = ny * sy + curve_y * (nx * 2.0) ** 2
        pz = nz * sz
        v.co = Vector((px, py, pz))

    if bevel > 0.0:
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=bevel,
            segments=bevel_segments,
            affect="EDGES",
            clamp_overlap=True,
        )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_cone(
    bm: bmesh.types.BMesh,
    r1: float,
    r2: float,
    depth: float,
    segments: int = 8,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    mat_index: int = 0,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cone(
        tmp,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=r1,
        radius2=r2,
        depth=depth,
    )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_claw_finger(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    p2: tuple[float, float, float],
    r0: float,
    r1: float,
    r2: float,
    *,
    segments: int = 6,
    mat_index_base: int = 0,
    mat_index_tip: int = 1,
) -> None:
    add_loft_tube(bm, [p0, p1], [r0, r1], segments=segments, mat_index=mat_index_base)
    add_loft_tube(bm, [p1, p2], [r1 * 0.96, r2], segments=segments, mat_index=mat_index_tip)


# ---------------------------------------------------------------------------
# 1. enemy-imp-stalker (ref-07: hunched sinewy demon w/ sweeping bone horns!)
# ---------------------------------------------------------------------------
def build_enemy_imp_stalker(bpy: Any) -> None:
    mat_hide = pbr.make_pbr_material(
        bpy,
        "ImpCharcoalHide",
        "scarred_demon_skin",
        tint_hex="#4E372D",
        tex_size=96,
        seed=11,
        normal_strength=0.38,
    )
    mat_chitin = pbr.make_pbr_material(
        bpy,
        "ImpRibbedChitin",
        "scarred_demon_skin",
        tint_hex="#7F5E4D",
        tex_size=96,
        seed=11,
        normal_strength=0.36,
    )
    mat_bone = pbr.make_pbr_material(
        bpy,
        "ImpBoneHorns",
        "oiled_walnut_leather",
        tint_hex="#C6B090",
        tex_size=96,
        seed=14,
        roughness_scale=0.84,
        normal_strength=0.35,
    )
    mat_maw = pbr.make_pbr_material(
        bpy,
        "ImpMoltenMaw",
        "glowing_plasma_acid",
        emission_hex="#FF7424",
        emission_strength=3.0,
        tex_size=64,
        seed=17,
    )
    mat_ember = pbr.make_pbr_material(
        bpy,
        "ImpEmberClaw",
        "glowing_plasma_acid",
        emission_hex="#FFB844",
        emission_strength=2.8,
        tex_size=64,
        seed=17,
    )

    root = make_empty(bpy, "ModelRoot")
    torso_pivot = (0.0, 0.04, 0.96)

    # 1) Torso: sculpted hunched muscular V-taper ribcage + chitin abs + sweeping ivory shoulder horns
    bm_torso = bmesh.new()
    # Organic pelvis mass bridging seamlessly into hip sockets
    add_organic_mass(bm_torso, (0.0, 0.05, 0.94), (0.24, 0.17, 0.14), subdivisions=2, mat_index=0)
    # Pelvis & sculpted spine/ribcage loft
    add_loft_tube(
        bm_torso,
        [
            (0.0, 0.06, 0.92),
            (0.0, 0.04, 1.08),
            (0.0, -0.01, 1.28),
            (0.0, -0.08, 1.48),
            (0.0, -0.06, 1.62),
        ],
        [(0.19, 0.14), (0.15, 0.13), (0.21, 0.17), (0.31, 0.22), (0.24, 0.17)],
        segments=12,
        mat_index=0,
    )
    # Muscular pectoral & latissimus plates
    for s in (-1.0, 1.0):
        add_organic_mass(
            bm_torso,
            (s * 0.15, -0.22, 1.47),
            (0.14, 0.10, 0.11),
            rot=(0.18, s * 0.12, s * -0.18),
            subdivisions=2,
            mat_index=1,
        )
        add_organic_mass(
            bm_torso,
            (s * 0.22, -0.02, 1.54),
            (0.15, 0.14, 0.13),
            subdivisions=2,
            mat_index=0,
        )
    # Carved ribbed abdominal chitin plates (curved organic strips)
    for row in range(4):
        rz = 1.33 - row * 0.095
        rw = 0.21 - row * 0.024
        ry = -0.165 + row * 0.026
        add_beveled_plate(
            bm_torso,
            (rw, 0.075, 0.062),
            loc=(0.0, ry, rz),
            rot=(0.12, 0.0, 0.0),
            bevel=0.014,
            bevel_segments=1,
            curve_y=0.04,
            mat_index=1,
        )
    # Serrated dorsal spine bone ridge
    for k in range(6):
        sz = 1.06 + k * 0.095
        add_cone(
            bm_torso,
            0.032,
            0.004,
            0.115,
            segments=5,
            loc=(0.0, 0.155 - k * 0.016, sz),
            rot=(-1.22, 0.0, 0.0),
            mat_index=2,
        )
    # Iconic sweeping curved ivory shoulder & clavicle bone horns (ref-07!)
    for s in (-1.0, 1.0):
        add_loft_tube(
            bm_torso,
            [
                (s * 0.27, -0.04, 1.56),
                (s * 0.44, -0.07, 1.63),
                (s * 0.59, -0.13, 1.77),
                (s * 0.69, -0.18, 1.94),
                (s * 0.72, -0.20, 2.02),
            ],
            [0.056, 0.044, 0.030, 0.014, 0.003],
            segments=7,
            mat_index=2,
        )
        # Secondary forward-sweeping clavicle horn
        add_loft_tube(
            bm_torso,
            [
                (s * 0.22, -0.15, 1.54),
                (s * 0.34, -0.24, 1.63),
                (s * 0.43, -0.30, 1.75),
            ],
            [0.038, 0.022, 0.004],
            segments=6,
            mat_index=2,
        )
        # Smaller inner trap bone spike
        add_loft_tube(
            bm_torso,
            [
                (s * 0.15, 0.02, 1.62),
                (s * 0.21, 0.05, 1.75),
                (s * 0.24, 0.04, 1.84),
            ],
            [0.028, 0.016, 0.003],
            segments=5,
            mat_index=2,
        )
    torso_obj = make_part(
        bpy,
        "Torso",
        bm_torso,
        [mat_hide, mat_chitin, mat_bone],
        pivot_world=torso_pivot,
        parent=root,
        uv_scale=1.8,
    )

    # 2) Head: hunched reptilian skull with scalloped brow, roaring fanged jaw & blazing furnace maw
    head_pivot = (0.0, -0.09, 1.58)
    bm_head = bmesh.new()
    add_loft_tube(
        bm_head,
        [(0.0, -0.08, 1.55), (0.0, -0.16, 1.67), (0.0, -0.22, 1.76)],
        [(0.11, 0.10), (0.095, 0.09), (0.105, 0.11)],
        segments=9,
        mat_index=0,
    )
    # Sculpted cranium with pinched snout
    add_organic_mass(
        bm_head,
        (0.0, -0.24, 1.81),
        (0.14, 0.175, 0.15),
        rot=(0.14, 0.0, 0.0),
        subdivisions=2,
        pinch_front=0.22,
        mat_index=0,
    )
    # Heavy furrowed brow ridges & cheekbones
    for s in (-1.0, 1.0):
        add_organic_mass(
            bm_head,
            (s * 0.075, -0.34, 1.86),
            (0.075, 0.065, 0.036),
            rot=(0.2, s * -0.22, s * -0.25),
            subdivisions=1,
            mat_index=1,
        )
        add_loft_tube(
            bm_head,
            [(s * 0.09, -0.22, 1.88), (s * 0.14, -0.12, 1.94), (s * 0.17, -0.04, 1.98)],
            [0.028, 0.018, 0.005],
            segments=5,
            mat_index=1,
        )
        # Blazing molten-orange eyes
        add_organic_mass(
            bm_head,
            (s * 0.056, -0.382, 1.815),
            (0.028, 0.018, 0.014),
            rot=(0.0, s * 0.25, 0.0),
            subdivisions=1,
            mat_index=3,
        )
    # Dropped roaring lower jaw + glowing molten furnace throat + bone fangs
    add_organic_mass(
        bm_head,
        (0.0, -0.30, 1.66),
        (0.092, 0.115, 0.048),
        rot=(0.42, 0.0, 0.0),
        subdivisions=1,
        mat_index=0,
    )
    add_organic_mass(
        bm_head,
        (0.0, -0.34, 1.725),
        (0.068, 0.065, 0.058),
        subdivisions=2,
        mat_index=3,
    )
    for fx in (-0.048, -0.016, 0.016, 0.048):
        add_cone(
            bm_head,
            0.010,
            0.002,
            0.044,
            segments=4,
            loc=(fx, -0.39, 1.755),
            rot=(math.pi, 0.0, 0.0),
            mat_index=2,
        )
        add_cone(
            bm_head,
            0.009,
            0.002,
            0.036,
            segments=4,
            loc=(fx * 0.85, -0.38, 1.69),
            rot=(0.25, 0.0, 0.0),
            mat_index=2,
        )
    make_part(
        bpy,
        "Head",
        bm_head,
        [mat_hide, mat_chitin, mat_bone, mat_maw],
        pivot_world=head_pivot,
        parent=torso_obj,
        parent_world=torso_pivot,
        uv_scale=2.2,
    )

    # 3) LeftArm & RightArm (pivoted at exact shoulder joints!)
    for name, s, has_ember in [("LeftArm", -1.0, False), ("RightArm", 1.0, True)]:
        sh = (s * 0.34, -0.06, 1.50)
        bm_arm = bmesh.new()
        add_organic_mass(bm_arm, sh, (0.12, 0.11, 0.115), subdivisions=2, mat_index=0)
        add_loft_tube(
            bm_arm,
            [
                sh,
                (s * 0.43, -0.04, 1.32),
                (s * 0.48, -0.02, 1.15),
                (s * 0.47, -0.14, 1.00),
                (s * 0.44, -0.26, 0.85),
            ],
            [0.098, 0.088, 0.072, 0.078, 0.056],
            segments=9,
            mat_index=0,
        )
        # Elbow bone spur
        add_cone(
            bm_arm,
            0.026,
            0.004,
            0.10,
            segments=5,
            loc=(s * 0.52, 0.03, 1.15),
            rot=(-0.85, s * 0.4, 0.0),
            mat_index=1,
        )
        # Sculpted palm & 3 hooked clawed fingers
        wr = (s * 0.44, -0.26, 0.85)
        add_organic_mass(
            bm_arm,
            (wr[0], wr[1] - 0.03, wr[2] - 0.03),
            (0.075, 0.085, 0.072),
            subdivisions=2,
            mat_index=0,
        )
        tip_mat = 2 if has_ember else 1
        for ox in (-0.040, 0.0, 0.040):
            add_claw_finger(
                bm_arm,
                (wr[0] + ox, wr[1] - 0.05, wr[2] - 0.04),
                (wr[0] + ox * 1.15, wr[1] - 0.12, wr[2] - 0.11),
                (wr[0] + ox * 1.22, wr[1] - 0.09, wr[2] - 0.19),
                0.020,
                0.015,
                0.003,
                segments=5,
                mat_index_base=0,
                mat_index_tip=tip_mat,
            )
        if has_ember:
            # Blazing ember energy cradled inside right claw (ref-07!)
            add_organic_mass(
                bm_arm,
                (wr[0], wr[1] - 0.09, wr[2] - 0.08),
                (0.066, 0.068, 0.064),
                subdivisions=2,
                mat_index=2,
            )
            arm_mats = [mat_hide, mat_bone, mat_ember]
        else:
            arm_mats = [mat_hide, mat_bone]
        make_part(
            bpy,
            name,
            bm_arm,
            arm_mats,
            pivot_world=sh,
            parent=torso_obj,
            parent_world=torso_pivot,
            uv_scale=2.0,
        )

    # 4) LeftLeg & RightLeg (pivoted at exact hip sockets, feet grounded flush on z = 0!)
    for name, s in [("LeftLeg", -1.0), ("RightLeg", 1.0)]:
        hip = (s * 0.18, 0.06, 0.94)
        bm_leg = bmesh.new()
        add_organic_mass(bm_leg, hip, (0.135, 0.145, 0.14), subdivisions=2, mat_index=0)
        add_loft_tube(
            bm_leg,
            [
                hip,
                (s * 0.21, -0.02, 0.74),
                (s * 0.22, -0.11, 0.56),
                (s * 0.21, 0.02, 0.40),
                (s * 0.20, 0.12, 0.25),
                (s * 0.20, 0.02, 0.12),
                (s * 0.20, -0.05, 0.045),
            ],
            [(0.125, 0.135), (0.115, 0.12), (0.088, 0.095), (0.092, 0.085), (0.062, 0.065), (0.056, 0.058), (0.072, 0.095)],
            segments=9,
            mat_index=0,
        )
        # Forward knee bone spur (ref-07!)
        add_loft_tube(
            bm_leg,
            [
                (s * 0.22, -0.14, 0.58),
                (s * 0.23, -0.21, 0.62),
                (s * 0.23, -0.26, 0.68),
            ],
            [0.032, 0.018, 0.004],
            segments=5,
            mat_index=1,
        )
        # Planted foot pad + 3 curved ground-hugging talons flush at z = 0
        add_organic_mass(
            bm_leg,
            (s * 0.20, -0.05, 0.038),
            (0.082, 0.105, 0.038),
            subdivisions=1,
            flatten_bottom=0.85,
            mat_index=0,
        )
        for ox in (-0.046, 0.0, 0.046):
            add_loft_tube(
                bm_leg,
                [
                    (s * 0.20 + ox, -0.12, 0.034),
                    (s * 0.20 + ox * 1.2, -0.20, 0.022),
                    (s * 0.20 + ox * 1.32, -0.26, 0.006),
                ],
                [0.020, 0.014, 0.004],
                segments=5,
                mat_index=1,
            )
        make_part(
            bpy,
            name,
            bm_leg,
            [mat_hide, mat_bone],
            pivot_world=hip,
            parent=root,
            uv_scale=2.0,
        )


# ---------------------------------------------------------------------------
# 2. enemy-shield-soldier (ref-06: corrupted phalanx trooper w/ dual shields!)
# ---------------------------------------------------------------------------
def build_enemy_shield_soldier(bpy: Any) -> None:
    mat_flesh = pbr.make_pbr_material(
        bpy,
        "SoldierMutantFlesh",
        "scarred_demon_skin",
        tint_hex="#726B68",
        tex_size=96,
        seed=21,
        normal_strength=0.36,
    )
    mat_armor = pbr.make_pbr_material(
        bpy,
        "SoldierIronArmor",
        "hammered_dark_iron",
        tint_hex="#333940",
        tex_size=96,
        seed=23,
        normal_strength=0.40,
    )
    mat_steel = pbr.make_pbr_material(
        bpy,
        "SoldierSteelSpikes",
        "hammered_dark_iron",
        tint_hex="#89929C",
        tex_size=96,
        seed=23,
        metallic=0.90,
        roughness_scale=0.72,
        normal_strength=0.34,
    )
    mat_metal_shield = pbr.make_pbr_material(
        bpy,
        "SoldierMetalPlate",
        "hammered_dark_iron",
        tint_hex="#4E5660",
        tex_size=96,
        seed=23,
        metallic=0.86,
        normal_strength=0.38,
    )
    mat_leather = pbr.make_pbr_material(
        bpy,
        "SoldierLeatherKilt",
        "oiled_walnut_leather",
        tint_hex="#3E281D",
        tex_size=64,
        seed=25,
        normal_strength=0.40,
    )
    mat_crimson = pbr.make_pbr_material(
        bpy,
        "SoldierCrimsonEmitter",
        "glowing_plasma_acid",
        emission_hex="#FF3B24",
        emission_strength=2.8,
        tex_size=64,
        seed=27,
    )
    mat_energy = pbr.make_pbr_material(
        bpy,
        "SoldierAmberEnergy",
        "glowing_plasma_acid",
        emission_hex="#5CD2EB",
        emission_strength=2.7,
        tex_size=64,
        seed=27,
    )

    root = make_empty(bpy, "ModelRoot")
    torso_pivot = (0.0, 0.0, 0.92)

    # 1) Torso: sculpted pale mutated torso, leather war-kilt, iron harness & spiked curved pauldrons
    bm_torso = bmesh.new()
    add_loft_tube(
        bm_torso,
        [
            (0.0, 0.01, 0.88),
            (0.0, 0.0, 1.06),
            (0.0, -0.02, 1.28),
            (0.0, -0.03, 1.48),
            (0.0, -0.02, 1.56),
        ],
        [(0.21, 0.15), (0.19, 0.15), (0.28, 0.20), (0.31, 0.21), (0.16, 0.14)],
        segments=12,
        mat_index=0,
    )
    # Armored belt & leather tasset plates around waist
    add_beveled_plate(
        bm_torso,
        (0.42, 0.29, 0.14),
        loc=(0.0, 0.0, 0.94),
        bevel=0.02,
        bevel_segments=1,
        curve_y=0.03,
        mat_index=1,
    )
    for tx, ty, rot_z in [(-0.14, -0.15, 0.18), (0.0, -0.16, 0.0), (0.14, -0.15, -0.18)]:
        add_beveled_plate(
            bm_torso,
            (0.12, 0.04, 0.24),
            loc=(tx, ty, 0.84),
            rot=(0.12, 0.0, rot_z),
            bevel=0.008,
            bevel_segments=1,
            taper_top=1.18,
            mat_index=3,
        )
    # Curved riveted chest harness & gorget collar
    add_beveled_plate(
        bm_torso,
        (0.46, 0.34, 0.16),
        loc=(0.0, -0.03, 1.38),
        bevel=0.022,
        bevel_segments=2,
        curve_y=0.045,
        mat_index=1,
    )
    add_beveled_plate(
        bm_torso,
        (0.28, 0.22, 0.12),
        loc=(0.0, -0.12, 1.22),
        bevel=0.015,
        bevel_segments=1,
        taper_top=1.22,
        curve_y=0.03,
        mat_index=1,
    )
    # Spiked curved dark-iron pauldrons (ref-06!)
    for s in (-1.0, 1.0):
        add_organic_mass(
            bm_torso,
            (s * 0.39, -0.02, 1.47),
            (0.18, 0.175, 0.145),
            rot=(0.0, s * 0.22, 0.0),
            subdivisions=2,
            flatten_bottom=0.55,
            mat_index=1,
        )
        for sp_ang, sp_z in [(-0.25, 1.57), (0.18, 1.50), (0.55, 1.42)]:
            add_cone(
                bm_torso,
                0.024,
                0.003,
                0.125,
                segments=5,
                loc=(s * (0.49 + sp_ang * 0.06), -0.02, sp_z),
                rot=(0.0, s * (0.95 + sp_ang), 0.0),
                mat_index=2,
            )
    torso_obj = make_part(
        bpy,
        "Torso",
        bm_torso,
        [mat_flesh, mat_armor, mat_steel, mat_leather],
        pivot_world=torso_pivot,
        parent=root,
        uv_scale=2.0,
    )

    # 2) Head: horned steel war-helm, scarred demon jaw & blazing crimson eyes
    head_pivot = (0.0, -0.02, 1.54)
    bm_head = bmesh.new()
    add_loft_tube(bm_head, [(0.0, -0.02, 1.52), (0.0, -0.04, 1.63)], [0.095, 0.088], segments=8, mat_index=0)
    # Exposed mutated lower face/jaw
    add_organic_mass(
        bm_head, (0.0, -0.08, 1.64), (0.115, 0.13, 0.105), subdivisions=2, pinch_front=0.18, mat_index=0
    )
    # Domed medieval iron war-helm with cheek plates & central crest ridge
    add_organic_mass(
        bm_head, (0.0, -0.04, 1.71), (0.148, 0.162, 0.145), subdivisions=2, flatten_bottom=0.4, mat_index=1
    )
    add_beveled_plate(
        bm_head, (0.048, 0.24, 0.06), loc=(0.0, -0.04, 1.83), bevel=0.01, bevel_segments=1, mat_index=2
    )
    add_beveled_plate(
        bm_head, (0.038, 0.06, 0.10), loc=(0.0, -0.185, 1.69), bevel=0.006, bevel_segments=1, mat_index=1
    )
    for s in (-1.0, 1.0):
        # Curved iron helm horns
        add_loft_tube(
            bm_head,
            [
                (s * 0.12, -0.04, 1.76),
                (s * 0.18, -0.06, 1.83),
                (s * 0.21, -0.09, 1.91),
            ],
            [0.028, 0.017, 0.003],
            segments=6,
            mat_index=2,
        )
        # Glowing crimson visor eyes
        add_organic_mass(
            bm_head, (s * 0.052, -0.192, 1.695), (0.024, 0.014, 0.013), subdivisions=1, mat_index=3
        )
    make_part(
        bpy,
        "Head",
        bm_head,
        [mat_flesh, mat_armor, mat_steel, mat_crimson],
        pivot_world=head_pivot,
        parent=torso_obj,
        parent_world=torso_pivot,
        uv_scale=2.4,
    )

    # 3) LeftArm (shield-bearing arm) + child EnergyTowerShield & MetalArmorShield
    left_sh = (-0.38, -0.02, 1.44)
    bm_larm = bmesh.new()
    add_loft_tube(
        bm_larm,
        [
            left_sh,
            (-0.42, -0.10, 1.26),
            (-0.42, -0.18, 1.12),
            (-0.35, -0.32, 1.09),
            (-0.27, -0.44, 1.06),
        ],
        [0.092, 0.084, 0.078, 0.082, 0.074],
        segments=9,
        mat_index=0,
    )
    # Armored left vambrace cuff
    add_loft_tube(
        bm_larm,
        [(-0.39, -0.22, 1.11), (-0.30, -0.39, 1.07)],
        [0.092, 0.084],
        segments=8,
        mat_index=1,
    )
    left_arm_obj = make_part(
        bpy,
        "LeftArm",
        bm_larm,
        [mat_flesh, mat_armor],
        pivot_world=left_sh,
        parent=torso_obj,
        parent_world=torso_pivot,
        uv_scale=2.2,
    )

    sh_pivot = (-0.24, -0.52, 0.94)
    sh_x, sh_y, sh_z = sh_pivot

    # 3a) EnergyTowerShield (parent: LeftArm! slot 0 = iron frame, slot 1 = energy pane)
    bm_esh = bmesh.new()
    # Curved beveled notched gothic tower frame (top/bottom caps + angled side rails + cross-ribs)
    add_beveled_plate(
        bm_esh,
        (0.74, 0.06, 0.12),
        loc=(sh_x, sh_y, sh_z + 0.62),
        bevel=0.012,
        bevel_segments=2,
        taper_top=0.86,
        curve_y=0.045,
        mat_index=0,
    )
    add_beveled_plate(
        bm_esh,
        (0.64, 0.06, 0.12),
        loc=(sh_x, sh_y, sh_z - 0.62),
        bevel=0.012,
        bevel_segments=2,
        taper_top=1.14,
        curve_y=0.04,
        mat_index=0,
    )
    for sx in (-0.32, 0.32):
        add_beveled_plate(
            bm_esh,
            (0.105, 0.064, 1.28),
            loc=(sh_x + sx, sh_y + 0.025, sh_z),
            rot=(0.0, 0.0, sx * -0.35),
            bevel=0.012,
            bevel_segments=2,
            mat_index=0,
        )
    for rz in (-0.22, 0.22):
        add_beveled_plate(
            bm_esh,
            (0.68, 0.068, 0.068),
            loc=(sh_x, sh_y, sh_z + rz),
            bevel=0.008,
            bevel_segments=1,
            curve_y=0.04,
            mat_index=0,
        )
    # Curved glowing energy pane inset cleanly in front (y = sh_y - 0.018, zero z-fight!)
    add_beveled_plate(
        bm_esh,
        (0.54, 0.024, 1.15),
        loc=(sh_x, sh_y - 0.018, sh_z),
        bevel=0.005,
        bevel_segments=1,
        curve_y=0.032,
        mat_index=1,
    )
    make_part(
        bpy,
        "EnergyTowerShield",
        bm_esh,
        [mat_armor, mat_energy],
        pivot_world=sh_pivot,
        parent=left_arm_obj,
        parent_world=left_sh,
        uv_scale=1.6,
    )

    # 3b) MetalArmorShield (parent: LeftArm! toggleable heavy forged-iron tower shield seated cleanly behind energy face)
    bm_msh = bmesh.new()
    add_beveled_plate(
        bm_msh,
        (0.68, 0.040, 1.28),
        loc=(sh_x, sh_y + 0.042, sh_z),
        bevel=0.014,
        bevel_segments=2,
        taper_top=1.08,
        curve_y=0.042,
        mat_index=0,
    )
    # Vertical gothic reinforcing ridge + horned top & bottom fangs
    add_beveled_plate(
        bm_msh,
        (0.11, 0.042, 1.18),
        loc=(sh_x, sh_y + 0.026, sh_z),
        bevel=0.010,
        bevel_segments=2,
        mat_index=1,
    )
    for rz in (-0.42, 0.0, 0.42):
        add_beveled_plate(
            bm_msh,
            (0.64, 0.042, 0.065),
            loc=(sh_x, sh_y + 0.036, sh_z + rz),
            bevel=0.008,
            bevel_segments=1,
            curve_y=0.040,
            mat_index=1,
        )
    for sx in (-0.24, 0.24):
        add_cone(
            bm_msh,
            0.032,
            0.004,
            0.14,
            segments=5,
            loc=(sh_x + sx, sh_y + 0.042, sh_z + 0.69),
            mat_index=1,
        )
    make_part(
        bpy,
        "MetalArmorShield",
        bm_msh,
        [mat_metal_shield, mat_steel],
        pivot_world=sh_pivot,
        parent=left_arm_obj,
        parent_world=left_sh,
        uv_scale=1.6,
    )

    # 4) RightArm: muscular upper arm + bulky sculpted forearm plasma cannon
    right_sh = (0.38, -0.02, 1.44)
    bm_rarm = bmesh.new()
    add_loft_tube(
        bm_rarm,
        [right_sh, (0.43, -0.08, 1.26), (0.45, -0.14, 1.12)],
        [0.096, 0.088, 0.082],
        segments=9,
        mat_index=0,
    )
    # Sculpted tapered iron plasma cannon housing fused to forearm
    add_beveled_plate(
        bm_rarm,
        (0.18, 0.44, 0.18),
        loc=(0.45, -0.34, 1.10),
        bevel=0.022,
        bevel_segments=2,
        taper_top=0.88,
        mat_index=1,
    )
    # Ribbed cannon shroud collar & barrel
    add_loft_tube(
        bm_rarm,
        [
            (0.45, -0.46, 1.10),
            (0.45, -0.56, 1.10),
            (0.45, -0.66, 1.10),
            (0.45, -0.71, 1.10),
        ],
        [0.078, 0.064, 0.056, 0.048],
        segments=10,
        mat_index=2,
    )
    # Glowing crimson plasma muzzle core & lateral cooling slits
    add_organic_mass(bm_rarm, (0.45, -0.71, 1.10), (0.036, 0.028, 0.036), subdivisions=1, mat_index=3)
    add_beveled_plate(
        bm_rarm, (0.194, 0.18, 0.032), loc=(0.45, -0.36, 1.135), bevel=0.004, bevel_segments=1, mat_index=3
    )
    make_part(
        bpy,
        "RightArm",
        bm_rarm,
        [mat_flesh, mat_armor, mat_steel, mat_crimson],
        pivot_world=right_sh,
        parent=torso_obj,
        parent_world=torso_pivot,
        uv_scale=2.0,
    )

    # 5) LeftLeg & RightLeg (pivoted at hips, armored greaves & combat boots grounded flush on z = 0!)
    for name, s in [("LeftLeg", -1.0), ("RightLeg", 1.0)]:
        hip = (s * 0.18, 0.01, 0.92)
        bm_leg = bmesh.new()
        # Muscular thigh
        add_loft_tube(
            bm_leg,
            [hip, (s * 0.21, -0.01, 0.72), (s * 0.21, -0.03, 0.52)],
            [(0.125, 0.13), (0.118, 0.122), (0.105, 0.105)],
            segments=9,
            mat_index=0,
        )
        # Sculpted knee poleyn & armored greave
        add_organic_mass(bm_leg, (s * 0.21, -0.10, 0.52), (0.095, 0.075, 0.09), subdivisions=1, mat_index=1)
        add_loft_tube(
            bm_leg,
            [(s * 0.21, -0.03, 0.52), (s * 0.22, -0.01, 0.30), (s * 0.22, 0.0, 0.11)],
            [(0.115, 0.12), (0.112, 0.116), (0.096, 0.104)],
            segments=9,
            mat_index=1,
        )
        # Heavy beveled combat boot flush on z = 0
        add_beveled_plate(
            bm_leg,
            (0.175, 0.29, 0.115),
            loc=(s * 0.22, -0.045, 0.058),
            bevel=0.02,
            bevel_segments=2,
            taper_top=0.86,
            mat_index=1,
        )
        add_beveled_plate(
            bm_leg,
            (0.14, 0.08, 0.07),
            loc=(s * 0.22, -0.17, 0.042),
            bevel=0.012,
            bevel_segments=1,
            mat_index=2,
        )
        make_part(
            bpy,
            name,
            bm_leg,
            [mat_flesh, mat_armor, mat_steel],
            pivot_world=hip,
            parent=root,
            uv_scale=2.0,
        )


# ---------------------------------------------------------------------------
# 3. enemy-hell-knight (ref-06: towering hunched Armored Hell Knight!)
# ---------------------------------------------------------------------------
def build_enemy_hell_knight(bpy: Any) -> None:
    mat_iron = pbr.make_pbr_material(
        bpy,
        "KnightDarkIron",
        "hammered_dark_iron",
        tint_hex="#2F2929",
        tex_size=96,
        seed=31,
        normal_strength=0.40,
    )
    mat_cuirass = pbr.make_pbr_material(
        bpy,
        "KnightCuirassIron",
        "hammered_dark_iron",
        tint_hex="#443530",
        tex_size=96,
        seed=31,
        normal_strength=0.38,
    )
    mat_blood = pbr.make_pbr_material(
        bpy,
        "KnightBloodWear",
        "scarred_demon_skin",
        tint_hex="#68261E",
        tex_size=96,
        seed=33,
        metallic=0.25,
        roughness_scale=0.78,
        normal_strength=0.36,
    )
    mat_spike = pbr.make_pbr_material(
        bpy,
        "KnightSteelSpikes",
        "hammered_dark_iron",
        tint_hex="#8B949C",
        tex_size=96,
        seed=31,
        metallic=0.90,
        roughness_scale=0.70,
        normal_strength=0.32,
    )
    mat_claw = pbr.make_pbr_material(
        bpy,
        "KnightDemonClaw",
        "scarred_demon_skin",
        tint_hex="#614640",
        tex_size=96,
        seed=33,
        normal_strength=0.36,
    )
    mat_visor = pbr.make_pbr_material(
        bpy,
        "KnightGoldCrossVisor",
        "glowing_plasma_acid",
        emission_hex="#FFD166",
        emission_strength=3.6,
        tex_size=64,
        seed=35,
    )
    mat_runes = pbr.make_pbr_material(
        bpy,
        "KnightGoldRunes",
        "glowing_plasma_acid",
        emission_hex="#FFB84D",
        emission_strength=2.7,
        tex_size=64,
        seed=35,
    )

    root = make_empty(bpy, "ModelRoot")
    torso_pivot = (0.0, 0.04, 1.32)

    # 1) Torso: massive gorilla-hunched sculpted medieval cuirass, spiked collar & huge pauldrons
    bm_torso = bmesh.new()
    # Heavy armored pelvis & hip faulds blending seamlessly into upper thighs
    add_organic_mass(bm_torso, (0.0, 0.06, 1.32), (0.50, 0.36, 0.24), subdivisions=2, mat_index=0)
    # Sculpted curved torso core from waist to massive hunched upper back
    add_loft_tube(
        bm_torso,
        [
            (0.0, 0.08, 1.28),
            (0.0, 0.02, 1.56),
            (0.0, -0.08, 1.88),
            (0.0, -0.14, 2.22),
            (0.0, -0.06, 2.52),
        ],
        [(0.38, 0.30), (0.44, 0.34), (0.58, 0.44), (0.68, 0.50), (0.46, 0.38)],
        segments=12,
        mat_index=0,
    )
    # Sculpted layered blood-stained gothic breastplate & central sternum keel
    add_beveled_plate(
        bm_torso,
        (1.04, 0.36, 0.66),
        loc=(0.0, -0.42, 2.08),
        rot=(0.18, 0.0, 0.0),
        bevel=0.055,
        bevel_segments=2,
        taper_top=1.18,
        curve_y=0.14,
        mat_index=1,
    )
    add_beveled_plate(
        bm_torso,
        (0.76, 0.24, 0.38),
        loc=(0.0, -0.48, 2.16),
        rot=(0.16, 0.0, 0.0),
        bevel=0.035,
        bevel_segments=2,
        curve_y=0.09,
        mat_index=2,
    )
    # Spiked heavy hunched iron gorget collar framing the recessed helmet (ref-06!)
    add_organic_mass(
        bm_torso, (0.0, -0.04, 2.56), (0.62, 0.48, 0.34), rot=(0.24, 0.0, 0.0), subdivisions=2, mat_index=0
    )
    for k in range(5):
        ang = -0.75 + k * 0.375
        add_cone(
            bm_torso,
            0.046,
            0.005,
            0.22,
            segments=5,
            loc=(math.sin(ang) * 0.46, -0.04 + math.cos(ang) * 0.14, 2.86),
            rot=(-0.25, ang * 0.65, 0.0),
            mat_index=3,
        )
    # Hanging chainmail & armored waist tasset apron
    add_beveled_plate(
        bm_torso,
        (0.32, 0.08, 0.56),
        loc=(0.0, -0.24, 1.12),
        rot=(0.08, 0.0, 0.0),
        bevel=0.015,
        bevel_segments=1,
        taper_top=1.24,
        mat_index=0,
    )
    # Massive rounded tiered spiked pauldrons (1.95m shoulder span, ref-06!)
    for s in (-1.0, 1.0):
        add_organic_mass(
            bm_torso,
            (s * 0.78, -0.10, 2.38),
            (0.40, 0.38, 0.33),
            rot=(0.0, s * 0.25, 0.0),
            subdivisions=2,
            flatten_bottom=0.45,
            mat_index=0,
        )
        add_organic_mass(
            bm_torso,
            (s * 0.80, -0.12, 2.40),
            (0.34, 0.32, 0.25),
            rot=(0.0, s * 0.25, 0.0),
            subdivisions=2,
            mat_index=2,
        )
        for sp_ang, sp_z, sp_y in [(-0.22, 2.68, -0.10), (0.18, 2.58, -0.18), (0.58, 2.42, -0.08), (0.28, 2.54, 0.06)]:
            add_cone(
                bm_torso,
                0.050,
                0.006,
                0.28,
                segments=5,
                loc=(s * (1.02 + sp_ang * 0.14), sp_y, sp_z),
                rot=(sp_y * 1.4, s * (0.68 + sp_ang), 0.0),
                mat_index=3,
            )
    torso_obj = make_part(
        bpy,
        "Torso",
        bm_torso,
        [mat_iron, mat_cuirass, mat_blood, mat_spike],
        pivot_world=torso_pivot,
        parent=root,
        uv_scale=1.2,
    )

    # 2) Head: rounded dark-iron juggernaut dome helm + exposed fanged jaw + child GoldenCrossVisor
    head_pivot = (0.0, -0.24, 2.38)
    bm_head = bmesh.new()
    # Sculpted domed iron war-helmet overhanging the face
    add_organic_mass(
        bm_head,
        (0.0, -0.36, 2.56),
        (0.35, 0.38, 0.36),
        rot=(0.12, 0.0, 0.0),
        subdivisions=2,
        taper_z=-0.12,
        flatten_bottom=0.42,
        mat_index=0,
    )
    # Beveled curved brow visor flange & cheek plates
    add_beveled_plate(
        bm_head,
        (0.58, 0.28, 0.30),
        loc=(0.0, -0.46, 2.56),
        bevel=0.045,
        bevel_segments=2,
        curve_y=0.14,
        mat_index=0,
    )
    # Exposed fanged demon mouth & snarling lower jaw beneath helmet rim (ref-06!)
    add_organic_mass(
        bm_head,
        (0.0, -0.52, 2.26),
        (0.20, 0.18, 0.12),
        rot=(0.24, 0.0, 0.0),
        subdivisions=2,
        mat_index=1,
    )
    for fx in (-0.10, -0.045, 0.045, 0.10):
        add_cone(
            bm_head,
            0.022,
            0.004,
            0.095,
            segments=5,
            loc=(fx, -0.64, 2.34),
            rot=(math.pi, 0.0, 0.0),
            mat_index=2,
        )
        add_cone(
            bm_head,
            0.018,
            0.004,
            0.075,
            segments=5,
            loc=(fx * 0.85, -0.63, 2.24),
            rot=(0.2, 0.0, 0.0),
            mat_index=2,
        )
    # Helmet crown & cheek spikes
    for ang in (-0.65, -0.22, 0.22, 0.65):
        add_cone(
            bm_head,
            0.036,
            0.005,
            0.18,
            segments=5,
            loc=(math.sin(ang) * 0.29, -0.34, 2.89),
            rot=(0.0, ang * 0.8, 0.0),
            mat_index=2,
        )
    for s in (-1.0, 1.0):
        add_cone(
            bm_head,
            0.034,
            0.005,
            0.19,
            segments=5,
            loc=(s * 0.34, -0.46, 2.38),
            rot=(0.25, s * 1.15, 0.0),
            mat_index=2,
        )
    head_obj = make_part(
        bpy,
        "Head",
        bm_head,
        [mat_iron, mat_claw, mat_spike],
        pivot_world=head_pivot,
        parent=torso_obj,
        parent_world=torso_pivot,
        uv_scale=1.6,
    )

    # 2a) GoldenCrossVisor (parent: Head! blazing golden vertical cross dead-center on helm brow)
    visor_pivot = (0.0, -0.68, 2.58)
    bm_vis = bmesh.new()
    add_beveled_plate(
        bm_vis,
        (0.052, 0.065, 0.34),
        loc=(0.0, -0.70, 2.58),
        bevel=0.008,
        bevel_segments=1,
        mat_index=0,
    )
    add_beveled_plate(
        bm_vis,
        (0.26, 0.065, 0.048),
        loc=(0.0, -0.70, 2.63),
        bevel=0.008,
        bevel_segments=1,
        mat_index=0,
    )
    make_part(
        bpy,
        "GoldenCrossVisor",
        bm_vis,
        mat_visor,
        pivot_world=visor_pivot,
        parent=head_obj,
        parent_world=head_pivot,
        uv_scale=2.4,
    )

    # 3) LeftArm & RightArm: massive rune-etched bracers & curved 3-fingered demon claws (ref-06!)
    for name, s in [("LeftArm", -1.0), ("RightArm", 1.0)]:
        sh = (s * 0.78, -0.10, 2.24)
        bm_arm = bmesh.new()
        # Muscular demon bicep
        add_loft_tube(
            bm_arm,
            [sh, (s * 0.88, -0.04, 1.94), (s * 0.94, 0.02, 1.66)],
            [0.23, 0.21, 0.18],
            segments=10,
            mat_index=0,
        )
        # Massive flared dark-iron forearm gauntlet
        add_loft_tube(
            bm_arm,
            [
                (s * 0.94, 0.02, 1.66),
                (s * 0.94, -0.12, 1.48),
                (s * 0.89, -0.26, 1.32),
                (s * 0.84, -0.36, 1.20),
            ],
            [(0.23, 0.22), (0.25, 0.24), (0.22, 0.21), (0.18, 0.18)],
            segments=10,
            mat_index=1,
        )
        # Spiked elbow crest & outer gauntlet fin
        add_cone(
            bm_arm,
            0.056,
            0.006,
            0.25,
            segments=5,
            loc=(s * 1.05, 0.12, 1.68),
            rot=(-0.55, s * 0.82, 0.0),
            mat_index=2,
        )
        # Glowing golden Hell runes etched along outer gauntlet (ref-06!)
        for k in range(3):
            add_beveled_plate(
                bm_arm,
                (0.055, 0.15, 0.036),
                loc=(s * (1.14 - k * 0.03), -0.11 - k * 0.08, 1.52 - k * 0.10),
                rot=(0.48, 0.0, s * 0.18),
                bevel=0.005,
                bevel_segments=1,
                mat_index=3,
            )
        # Huge 3-fingered curved demon claw hand
        wrist = Vector((s * 0.84, -0.38, 1.16))
        add_organic_mass(bm_arm, tuple(wrist), (0.17, 0.19, 0.145), subdivisions=2, mat_index=0)
        for ox in (-0.095, 0.0, 0.095):
            p0 = wrist + Vector((ox, -0.12, -0.05))
            p1 = wrist + Vector((ox * 1.15, -0.28, -0.22))
            p2 = wrist + Vector((ox * 1.02, -0.20, -0.42))
            add_claw_finger(
                bm_arm,
                tuple(p0),
                tuple(p1),
                tuple(p2),
                0.050,
                0.036,
                0.007,
                segments=6,
                mat_index_base=0,
                mat_index_tip=2,
            )
        make_part(
            bpy,
            name,
            bm_arm,
            [mat_claw, mat_iron, mat_spike, mat_runes],
            pivot_world=sh,
            parent=torso_obj,
            parent_world=torso_pivot,
            uv_scale=1.5,
        )

    # 4) LeftLeg & RightLeg: armored cuisse, spiked knee, rune-etched greaves & clawed boots at z = 0
    for name, s in [("LeftLeg", -1.0), ("RightLeg", 1.0)]:
        hip = (s * 0.36, 0.06, 1.32)
        bm_leg = bmesh.new()
        add_organic_mass(bm_leg, hip, (0.28, 0.29, 0.26), subdivisions=2, mat_index=1)
        # Blood-stained armored thigh cuisse
        add_loft_tube(
            bm_leg,
            [hip, (s * 0.42, -0.05, 1.04), (s * 0.44, -0.15, 0.76)],
            [(0.26, 0.27), (0.24, 0.25), (0.20, 0.21)],
            segments=10,
            mat_index=1,
        )
        # Sculpted spiked knee poleyn
        add_organic_mass(bm_leg, (s * 0.44, -0.27, 0.76), (0.16, 0.13, 0.16), subdivisions=2, mat_index=0)
        add_cone(
            bm_leg,
            0.042,
            0.005,
            0.18,
            segments=5,
            loc=(s * 0.44, -0.39, 0.76),
            rot=(math.radians(82), 0.0, 0.0),
            mat_index=2,
        )
        # Heavy contoured dark-iron greave
        add_loft_tube(
            bm_leg,
            [(s * 0.44, -0.14, 0.74), (s * 0.42, -0.04, 0.45), (s * 0.40, 0.01, 0.16)],
            [(0.22, 0.22), (0.21, 0.21), (0.18, 0.19)],
            segments=10,
            mat_index=0,
        )
        # Glowing golden Hell rune bands across shin greave (ref-06!)
        for k in range(3):
            add_beveled_plate(
                bm_leg,
                (0.16, 0.048, 0.038),
                loc=(s * 0.42, -0.24 + k * 0.025, 0.56 - k * 0.115),
                bevel=0.005,
                bevel_segments=1,
                curve_y=0.03,
                mat_index=3,
            )
        # Heavy clawed armored sabaton boot grounded flush on z = 0
        add_beveled_plate(
            bm_leg,
            (0.34, 0.48, 0.18),
            loc=(s * 0.40, -0.07, 0.09),
            bevel=0.032,
            bevel_segments=2,
            taper_top=0.84,
            mat_index=0,
        )
        for ox in (-0.11, 0.0, 0.11):
            add_cone(
                bm_leg,
                0.038,
                0.006,
                0.15,
                segments=5,
                loc=(s * 0.40 + ox, -0.34, 0.055),
                rot=(math.radians(98), 0.0, 0.0),
                mat_index=2,
            )
        make_part(
            bpy,
            name,
            bm_leg,
            [mat_iron, mat_blood, mat_spike, mat_runes],
            pivot_world=hip,
            parent=root,
            uv_scale=1.4,
        )


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "enemy-imp-stalker"))
    if variant == "enemy-imp-stalker":
        build_enemy_imp_stalker(bpy)
    elif variant == "enemy-shield-soldier":
        build_enemy_shield_soldier(bpy)
    elif variant == "enemy-hell-knight":
        build_enemy_hell_knight(bpy)
    else:
        raise ValueError(f"Unknown infantry enemy variant: {variant}")
