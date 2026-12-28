"""Procedural Blender generators for Hellbreaker Heavy Artillery, Boss & Colossal Titans.

Sculpted, PBR-textured, anatomically joint-pivoted models matching DOOM: The Dark Ages:
  - "enemy-mancubus"    : 3.25m bloated olive-grey Mancubus w/ BellyFurnace & twin flame cannons
  - "enemy-vagary-boss" : 4.50m gilded biomechanical arachnid Vagary Champion w/ AcidSac & 4 SpiderLegs
  - "enemy-atlan-titan" : 45.0m AtlanMech (horizon skybox) + articulated obsidian HellTitan w/ war-club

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
    uv_scale: float = 1.2,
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
    bevel: float = 0.03,
    bevel_segments: int = 2,
    taper_top: float = 1.0,
    curve_y: float = 0.0,
    mat_index: int = 0,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    if abs(curve_y) > 1e-5:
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


def add_ring_collar(
    bm: bmesh.types.BMesh,
    loc: tuple[float, float, float],
    rot: tuple[float, float, float],
    major_r: float,
    minor_r: float,
    *,
    major_seg: int = 12,
    minor_seg: int = 6,
    mat_index: int = 0,
) -> None:
    """Create a sculpted torus collar / riveted port ring."""
    tmp = bmesh.new()
    rings: list[list[Any]] = []
    for i in range(major_seg):
        theta = (2.0 * math.pi * i) / major_seg
        ct, st = math.cos(theta), math.sin(theta)
        ring: list[Any] = []
        for j in range(minor_seg):
            phi = (2.0 * math.pi * j) / minor_seg
            cp, sp = math.cos(phi), math.sin(phi)
            rr = major_r + minor_r * cp
            ring.append(tmp.verts.new(Vector((rr * ct, rr * st, minor_r * sp))))
        rings.append(ring)

    for i in range(major_seg):
        r0 = rings[i]
        r1 = rings[(i + 1) % major_seg]
        for j in range(minor_seg):
            jn = (j + 1) % minor_seg
            try:
                tmp.faces.new([r0[j], r1[j], r1[jn], r0[jn]])
            except ValueError:
                pass

    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp, mat_index=mat_index)


# ---------------------------------------------------------------------------
# 1. enemy-mancubus (ref-09: bloated olive-grey Mancubus w/ BellyFurnace!)
# ---------------------------------------------------------------------------
def build_enemy_mancubus(bpy: Any) -> None:
    mat_flesh = pbr.make_pbr_material(
        bpy,
        "MancubusOliveFlesh",
        "scarred_demon_skin",
        tint_hex="#8E947E",
        tex_size=96,
        seed=41,
        normal_strength=0.34,
    )
    mat_shadow_flesh = pbr.make_pbr_material(
        bpy,
        "MancubusMottledHide",
        "scarred_demon_skin",
        tint_hex="#6D7261",
        tex_size=96,
        seed=41,
        normal_strength=0.36,
    )
    mat_iron = pbr.make_pbr_material(
        bpy,
        "MancubusManifoldIron",
        "hammered_dark_iron",
        tint_hex="#32383E",
        tex_size=96,
        seed=43,
        normal_strength=0.38,
    )
    mat_cannon = pbr.make_pbr_material(
        bpy,
        "MancubusBlackIron",
        "hammered_dark_iron",
        tint_hex="#262B31",
        tex_size=96,
        seed=43,
        metallic=0.86,
        normal_strength=0.38,
    )
    mat_bronze = pbr.make_pbr_material(
        bpy,
        "MancubusBronzeTrim",
        "aged_bronze_filigree",
        tint_hex="#745F46",
        tex_size=64,
        seed=45,
        normal_strength=0.36,
    )
    mat_furnace = pbr.make_pbr_material(
        bpy,
        "MancubusBellyFurnace",
        "glowing_plasma_acid",
        emission_hex="#FF9A2E",
        emission_strength=3.4,
        tex_size=64,
        seed=47,
    )
    mat_rune = pbr.make_pbr_material(
        bpy,
        "MancubusCrimsonRune",
        "glowing_plasma_acid",
        emission_hex="#FF4E24",
        emission_strength=2.6,
        tex_size=64,
        seed=47,
    )

    root = make_empty(bpy, "ModelRoot")
    torso_pivot = (0.0, -0.02, 1.12)

    # 1) Torso: sculpted bloated pear-shaped belly, sagging chest rolls, 4 riveted ports & corrugated exhaust pack
    bm_torso = bmesh.new()
    # Pear-shaped bloated lower belly + upper hunched thoracic bulk
    add_organic_mass(
        bm_torso,
        (0.0, -0.08, 1.38),
        (0.96, 0.88, 0.78),
        subdivisions=3,
        taper_z=-0.12,
        flatten_bottom=0.55,
        mat_index=0,
    )
    add_organic_mass(
        bm_torso,
        (0.0, 0.02, 2.04),
        (0.88, 0.72, 0.56),
        subdivisions=2,
        taper_z=-0.15,
        mat_index=0,
    )
    # Sagging fleshy pectoral rolls & lateral fat folds (ref-09!)
    for s in (-1.0, 1.0):
        add_organic_mass(
            bm_torso,
            (s * 0.44, -0.58, 1.88),
            (0.36, 0.25, 0.23),
            rot=(0.18, s * 0.14, s * -0.16),
            subdivisions=2,
            mat_index=1,
        )
        add_organic_mass(
            bm_torso,
            (s * 0.66, -0.26, 1.24),
            (0.34, 0.36, 0.24),
            subdivisions=1,
            mat_index=1,
        )
    # 4 dark riveted abdominal fuel-port collars (ref-09!)
    for px, py, pz in [
        (-0.36, -0.84, 1.44),
        (0.36, -0.84, 1.44),
        (-0.22, -0.90, 1.22),
        (0.22, -0.90, 1.22),
    ]:
        add_ring_collar(
            bm_torso,
            (px, py, pz),
            (math.pi * 0.5, 0.0, 0.0),
            0.095,
            0.032,
            major_seg=10,
            minor_seg=5,
            mat_index=2,
        )
        add_organic_mass(bm_torso, (px, py + 0.02, pz), (0.072, 0.032, 0.072), subdivisions=1, mat_index=3)

    # Colossal corrugated dark-gunmetal dual exhaust manifold arching behind shoulders (ref-09!)
    add_loft_tube(
        bm_torso,
        [
            (-1.08, 0.22, 2.74),
            (-0.55, 0.26, 2.80),
            (0.0, 0.28, 2.76),
            (0.55, 0.26, 2.80),
            (1.08, 0.22, 2.74),
        ],
        [0.32, 0.35, 0.30, 0.35, 0.32],
        segments=12,
        mat_index=2,
    )
    # Corrugated cooling ribs wrapping the exhaust pack
    for i in range(9):
        rx = -0.88 + i * 0.22
        add_ring_collar(
            bm_torso,
            (rx, 0.25, 2.76),
            (0.0, math.pi * 0.5, 0.0),
            0.36,
            0.035,
            major_seg=12,
            minor_seg=5,
            mat_index=3,
        )
    # Twin gothic crown fins atop exhaust manifold + heavy curved shoulder carapace caps
    for s in (-1.0, 1.0):
        add_cone(
            bm_torso,
            0.14,
            0.018,
            0.46,
            segments=5,
            loc=(s * 0.38, 0.24, 3.06),
            rot=(0.0, s * 0.24, math.pi * 0.25),
            mat_index=2,
        )
        add_organic_mass(
            bm_torso,
            (s * 0.84, -0.02, 2.30),
            (0.46, 0.46, 0.22),
            rot=(0.0, s * 0.36, 0.0),
            subdivisions=2,
            flatten_bottom=0.55,
            mat_index=2,
        )
        # Side exhaust turbine glow caps
        add_organic_mass(
            bm_torso,
            (s * 1.12, 0.22, 2.74),
            (0.14, 0.24, 0.24),
            subdivisions=1,
            mat_index=4,
        )
    torso_obj = make_part(
        bpy,
        "Torso",
        bm_torso,
        [mat_flesh, mat_shadow_flesh, mat_iron, mat_bronze, mat_furnace],
        pivot_world=torso_pivot,
        parent=root,
        uv_scale=0.9,
    )

    # 1a) BellyFurnace (parent: Torso! central recessed glowing molten-orange furnace core)
    furnace_pivot = (0.0, -0.88, 1.62)
    bm_fur = bmesh.new()
    add_ring_collar(
        bm_fur,
        (0.0, -0.86, 1.62),
        (math.pi * 0.5, 0.0, 0.0),
        0.21,
        0.055,
        major_seg=14,
        minor_seg=6,
        mat_index=0,
    )
    add_organic_mass(bm_fur, (0.0, -0.90, 1.62), (0.155, 0.085, 0.155), subdivisions=2, mat_index=1)
    make_part(
        bpy,
        "BellyFurnace",
        bm_fur,
        [mat_iron, mat_furnace],
        pivot_world=furnace_pivot,
        parent=torso_obj,
        parent_world=torso_pivot,
        uv_scale=2.0,
    )

    # 2) Head: deep-set snarling bald roaring Mancubus head w/ heavy jowls & crimson eyes (ref-09!)
    head_pivot = (0.0, -0.34, 2.34)
    bm_head = bmesh.new()
    # Thick fleshy neck/double-chin folds
    add_organic_mass(bm_head, (0.0, -0.44, 2.30), (0.36, 0.34, 0.24), subdivisions=2, mat_index=1)
    # Bald sculpted cranium
    add_organic_mass(
        bm_head,
        (0.0, -0.46, 2.58),
        (0.31, 0.33, 0.35),
        subdivisions=2,
        taper_z=-0.16,
        pinch_front=0.14,
        mat_index=0,
    )
    # Heavy angry brow ridge & sagging cheek jowls
    add_organic_mass(bm_head, (0.0, -0.72, 2.66), (0.23, 0.10, 0.075), subdivisions=1, mat_index=1)
    for s in (-1.0, 1.0):
        add_organic_mass(bm_head, (s * 0.20, -0.62, 2.42), (0.14, 0.15, 0.15), subdivisions=1, mat_index=1)
        # Sunken glowing crimson eyes
        add_organic_mass(bm_head, (s * 0.105, -0.785, 2.61), (0.038, 0.024, 0.022), subdivisions=1, mat_index=3)
    # Wide gaping roaring mouth cavity + jagged teeth
    add_organic_mass(bm_head, (0.0, -0.72, 2.44), (0.15, 0.12, 0.14), subdivisions=1, mat_index=2)
    for fx in (-0.09, -0.03, 0.03, 0.09):
        add_cone(
            bm_head,
            0.018,
            0.004,
            0.075,
            segments=4,
            loc=(fx, -0.82, 2.52),
            rot=(math.pi, 0.0, 0.0),
            mat_index=0,
        )
        add_cone(
            bm_head,
            0.016,
            0.004,
            0.065,
            segments=4,
            loc=(fx * 0.85, -0.81, 2.36),
            mat_index=0,
        )
    make_part(
        bpy,
        "Head",
        bm_head,
        [mat_flesh, mat_shadow_flesh, mat_iron, mat_rune],
        pivot_world=head_pivot,
        parent=torso_obj,
        parent_world=torso_pivot,
        uv_scale=1.6,
    )

    # 3) LeftArm & RightArm: fleshy bicep + massive corrugated black-iron flame cannon w/ crimson runes
    for name, s in [("LeftArm", -1.0), ("RightArm", 1.0)]:
        sh = (s * 0.96, -0.04, 2.08)
        el = (s * 1.18, -0.18, 1.54)
        tip = (s * 1.14, -0.82, 1.32)
        bm_arm = bmesh.new()
        # Fleshy upper bicep
        add_loft_tube(
            bm_arm,
            [sh, (s * 1.10, -0.10, 1.82), el],
            [0.30, 0.29, 0.26],
            segments=10,
            mat_index=0,
        )
        # Massive sculpted corrugated iron cannon casing
        add_loft_tube(
            bm_arm,
            [
                (s * 1.18, -0.16, 1.56),
                (s * 1.17, -0.38, 1.48),
                (s * 1.15, -0.62, 1.39),
                tip,
            ],
            [0.32, 0.33, 0.29, 0.26],
            segments=12,
            mat_index=1,
        )
        # Corrugated heat-sink cooling collars along forearm cannon
        for k in range(4):
            t = 0.22 + k * 0.20
            px = el[0] + (tip[0] - el[0]) * t
            py = el[1] + (tip[1] - el[1]) * t
            pz = el[2] + (tip[2] - el[2]) * t
            add_ring_collar(
                bm_arm,
                (px, py, pz),
                (math.radians(72), 0.0, 0.0),
                0.31,
                0.032,
                major_seg=10,
                minor_seg=5,
                mat_index=1,
            )
        # Triple recessed ember mortar barrels at muzzle (ref-09!)
        for ox, oz in [(-0.09, 0.065), (0.09, 0.065), (0.0, -0.085)]:
            add_loft_tube(
                bm_arm,
                [
                    (tip[0] + ox, tip[1] + 0.04, tip[2] + oz),
                    (tip[0] + ox, tip[1] - 0.18, tip[2] + oz),
                ],
                [0.078, 0.068],
                segments=8,
                mat_index=1,
            )
            add_organic_mass(
                bm_arm,
                (tip[0] + ox, tip[1] - 0.18, tip[2] + oz),
                (0.055, 0.035, 0.055),
                subdivisions=1,
                mat_index=2,
            )
        # Glowing crimson Hell rune etched on outer cannon shoulder
        add_beveled_plate(
            bm_arm,
            (0.045, 0.24, 0.14),
            loc=(s * 1.46, -0.34, 1.52),
            rot=(0.30, 0.0, 0.0),
            bevel=0.006,
            bevel_segments=1,
            mat_index=3,
        )
        make_part(
            bpy,
            name,
            bm_arm,
            [mat_flesh, mat_cannon, mat_furnace, mat_rune],
            pivot_world=sh,
            parent=torso_obj,
            parent_world=torso_pivot,
            uv_scale=1.2,
        )

    # 4) LeftLeg & RightLeg: wide planted elephantine legs grounded flush on z = 0!
    for name, s in [("LeftLeg", -1.0), ("RightLeg", 1.0)]:
        hip = (s * 0.56, 0.02, 1.08)
        bm_leg = bmesh.new()
        add_loft_tube(
            bm_leg,
            [
                hip,
                (s * 0.68, -0.06, 0.78),
                (s * 0.72, -0.10, 0.52),
                (s * 0.70, -0.08, 0.26),
                (s * 0.68, -0.06, 0.10),
            ],
            [(0.38, 0.36), (0.35, 0.34), (0.31, 0.31), (0.30, 0.31), (0.33, 0.35)],
            segments=10,
            mat_index=0,
        )
        # Sculpted fleshy knee pad & elephantine 3-toed stump foot flush on z = 0
        add_organic_mass(bm_leg, (s * 0.72, -0.32, 0.54), (0.20, 0.16, 0.18), subdivisions=1, mat_index=1)
        add_organic_mass(
            bm_leg,
            (s * 0.68, -0.12, 0.095),
            (0.32, 0.36, 0.115),
            subdivisions=2,
            flatten_bottom=0.82,
            mat_index=1,
        )
        for ox in (-0.17, 0.0, 0.17):
            add_cone(
                bm_leg,
                0.068,
                0.014,
                0.19,
                segments=5,
                loc=(s * 0.68 + ox, -0.46, 0.065),
                rot=(math.radians(96), 0.0, 0.0),
                mat_index=2,
            )
        make_part(
            bpy,
            name,
            bm_leg,
            [mat_flesh, mat_shadow_flesh, mat_iron],
            pivot_world=hip,
            parent=root,
            uv_scale=1.1,
        )


# ---------------------------------------------------------------------------
# 2. enemy-vagary-boss (ref-04: gilded biomechanical arachnid Vagary Champion!)
# ---------------------------------------------------------------------------
def build_enemy_vagary_boss(bpy: Any) -> None:
    mat_gold = pbr.make_pbr_material(
        bpy,
        "VagaryGildedBronze",
        "aged_bronze_filigree",
        tint_hex="#92773E",
        tex_size=96,
        seed=51,
        normal_strength=0.40,
    )
    mat_bright_gold = pbr.make_pbr_material(
        bpy,
        "VagaryBrightGold",
        "aged_bronze_filigree",
        tint_hex="#CCA958",
        tex_size=96,
        seed=51,
        metallic=0.88,
        roughness_scale=0.76,
        normal_strength=0.36,
    )
    mat_iron = pbr.make_pbr_material(
        bpy,
        "VagaryJointIron",
        "hammered_dark_iron",
        tint_hex="#2D3238",
        tex_size=96,
        seed=53,
        normal_strength=0.40,
    )
    mat_chitin = pbr.make_pbr_material(
        bpy,
        "VagaryDarkChitin",
        "scarred_demon_skin",
        tint_hex="#3E332C",
        tex_size=64,
        seed=55,
        roughness_scale=0.75,
        normal_strength=0.40,
    )
    mat_skull = pbr.make_pbr_material(
        bpy,
        "VagaryCyberSkull",
        "scarred_demon_skin",
        tint_hex="#9A9C98",
        tex_size=64,
        seed=55,
        metallic=0.14,
        roughness_scale=0.78,
        normal_strength=0.28,
    )
    mat_reactor = pbr.make_pbr_material(
        bpy,
        "VagaryChestReactor",
        "glowing_plasma_acid",
        emission_hex="#FFE07D",
        emission_strength=3.2,
        tex_size=64,
        seed=59,
    )
    mat_crown = pbr.make_pbr_material(
        bpy,
        "VagaryEmberExhaust",
        "glowing_plasma_acid",
        emission_hex="#FF7A1C",
        emission_strength=3.0,
        tex_size=64,
        seed=59,
    )
    mat_acid = pbr.make_pbr_material(
        bpy,
        "VagaryAcidSac",
        "glowing_plasma_acid",
        emission_hex="#D8E828",
        emission_strength=2.5,
        tex_size=64,
        seed=61,
        normal_strength=0.30,
    )

    root = make_empty(bpy, "ModelRoot")
    torso_pivot = (0.0, 0.04, 1.85)

    # 1) Torso: curved arched arachnid dark-chitin/bronze thorax + upright gilded centaur bust! (ZERO flat box!)
    bm_torso = bmesh.new()
    # Arched organic arachnid carapace hub connecting the 4 spider coxa sockets
    add_loft_tube(
        bm_torso,
        [
            (0.0, -0.74, 1.88),
            (0.0, -0.26, 1.92),
            (0.0, 0.28, 1.86),
            (0.0, 0.76, 1.72),
            (0.0, 1.12, 1.54),
        ],
        [(0.52, 0.34), (0.86, 0.48), (0.88, 0.50), (0.76, 0.44), (0.48, 0.30)],
        segments=12,
        mat_index=3,
    )
    # Gilded overlapping carapace ridge plates arching over thorax
    for k in range(4):
        py = -0.42 + k * 0.38
        pz = 2.16 - k * 0.08
        add_beveled_plate(
            bm_torso,
            (1.26 - k * 0.14, 0.24, 0.16),
            loc=(0.0, py, pz),
            rot=(0.18 + k * 0.10, 0.0, 0.0),
            bevel=0.03,
            bevel_segments=2,
            curve_y=0.14,
            mat_index=0,
        )
    # Sculpted upright centaur gilded-bronze ribbed abdomen & broad heroic chest (ref-04!)
    add_loft_tube(
        bm_torso,
        [
            (0.0, -0.18, 2.00),
            (0.0, -0.24, 2.38),
            (0.0, -0.28, 2.76),
            (0.0, -0.26, 3.16),
            (0.0, -0.20, 3.44),
        ],
        [(0.44, 0.36), (0.42, 0.34), (0.56, 0.44), (0.72, 0.52), (0.46, 0.38)],
        segments=12,
        mat_index=0,
    )
    # Sculpted golden pectoral plates & anatomical rib flutes
    for s in (-1.0, 1.0):
        add_organic_mass(
            bm_torso,
            (s * 0.34, -0.62, 3.12),
            (0.32, 0.22, 0.26),
            rot=(0.16, s * 0.18, s * -0.22),
            subdivisions=2,
            mat_index=1,
        )
        # Ornate multi-tiered gilded shoulder pauldrons
        add_organic_mass(
            bm_torso,
            (s * 0.80, -0.24, 3.30),
            (0.38, 0.38, 0.32),
            rot=(0.0, s * 0.26, 0.0),
            subdivisions=2,
            flatten_bottom=0.45,
            mat_index=1,
        )
        # Sweeping golden dorsal cyber-tendril horns arching behind head (ref-04!)
        add_loft_tube(
            bm_torso,
            [
                (s * 0.42, -0.06, 3.48),
                (s * 0.58, 0.04, 3.92),
                (s * 0.52, -0.08, 4.28),
                (s * 0.36, -0.20, 4.46),
            ],
            [0.095, 0.072, 0.044, 0.012],
            segments=7,
            mat_index=1,
        )
        # Inner curved rib struts flanking torso waist
        add_loft_tube(
            bm_torso,
            [
                (s * 0.48, -0.20, 2.16),
                (s * 0.58, -0.32, 2.52),
                (s * 0.54, -0.38, 2.84),
            ],
            [0.065, 0.055, 0.048],
            segments=6,
            mat_index=2,
        )
    # Blazing golden circular chest reactor core (ref-04!)
    add_ring_collar(
        bm_torso,
        (0.0, -0.78, 3.06),
        (math.pi * 0.5, 0.0, 0.0),
        0.24,
        0.058,
        major_seg=14,
        minor_seg=6,
        mat_index=2,
    )
    add_organic_mass(bm_torso, (0.0, -0.82, 3.06), (0.18, 0.09, 0.18), subdivisions=2, mat_index=4)
    # Dorsal molten-ember furnace crown glowing above shoulders (ref-04!)
    add_cone(bm_torso, 0.34, 0.24, 0.34, segments=10, loc=(0.0, -0.06, 3.84), mat_index=2)
    add_organic_mass(bm_torso, (0.0, -0.06, 4.06), (0.25, 0.23, 0.24), subdivisions=2, mat_index=5)
    torso_obj = make_part(
        bpy,
        "Torso",
        bm_torso,
        [mat_gold, mat_bright_gold, mat_iron, mat_chitin, mat_reactor, mat_crown],
        pivot_world=torso_pivot,
        parent=root,
        uv_scale=0.85,
    )

    # 2) Head: pale horned biomechanical demon skull + blazing ember eyes (ref-04!)
    head_pivot = (0.0, -0.32, 3.46)
    bm_head = bmesh.new()
    add_loft_tube(
        bm_head, [(0.0, -0.28, 3.42), (0.0, -0.38, 3.58)], [0.18, 0.16], segments=8, mat_index=2
    )
    # Pale skeletal demon cranium with sunken cheeks
    add_organic_mass(
        bm_head,
        (0.0, -0.44, 3.70),
        (0.28, 0.32, 0.33),
        subdivisions=2,
        pinch_front=0.22,
        mat_index=0,
    )
    # Gilded gothic brow crest & swept cyber-horns
    add_beveled_plate(
        bm_head,
        (0.34, 0.22, 0.14),
        loc=(0.0, -0.52, 3.92),
        rot=(-0.18, 0.0, 0.0),
        bevel=0.025,
        bevel_segments=2,
        curve_y=0.08,
        mat_index=1,
    )
    for s in (-1.0, 1.0):
        add_loft_tube(
            bm_head,
            [
                (s * 0.20, -0.40, 3.86),
                (s * 0.34, -0.32, 4.04),
                (s * 0.38, -0.20, 4.20),
            ],
            [0.055, 0.036, 0.008],
            segments=6,
            mat_index=1,
        )
        # Glowing fiery eyes
        add_organic_mass(bm_head, (s * 0.095, -0.73, 3.74), (0.044, 0.026, 0.026), subdivisions=1, mat_index=3)
    head_obj = make_part(
        bpy,
        "Head",
        bm_head,
        [mat_skull, mat_bright_gold, mat_iron, mat_crown],
        pivot_world=head_pivot,
        parent=torso_obj,
        parent_world=torso_pivot,
        uv_scale=1.5,
    )

    # 2a) Mandibles (parent: Head! animated snapping arachnid bronze pincers & glowing acid fangs)
    mandible_pivot = (0.0, -0.56, 3.52)
    bm_mand = bmesh.new()
    # Fanged lower skull jaw
    add_organic_mass(
        bm_mand, (0.0, -0.60, 3.48), (0.17, 0.16, 0.085), rot=(0.24, 0.0, 0.0), subdivisions=1, mat_index=0
    )
    # Pair of curved serrated arachnid pincer mandibles sweeping forward
    for s in (-1.0, 1.0):
        add_loft_tube(
            bm_mand,
            [
                (s * 0.16, -0.56, 3.54),
                (s * 0.28, -0.70, 3.48),
                (s * 0.22, -0.84, 3.44),
                (s * 0.09, -0.88, 3.42),
            ],
            [0.064, 0.048, 0.032, 0.007],
            segments=6,
            mat_index=1,
        )
        # Acid-coated inner fang tusk
        add_cone(
            bm_mand,
            0.028,
            0.004,
            0.13,
            segments=5,
            loc=(s * 0.10, -0.74, 3.50),
            rot=(math.radians(105), s * -0.25, 0.0),
            mat_index=2,
        )
    make_part(
        bpy,
        "Mandibles",
        bm_mand,
        [mat_iron, mat_bright_gold, mat_acid],
        pivot_world=mandible_pivot,
        parent=head_obj,
        parent_world=head_pivot,
        uv_scale=2.0,
    )

    # 3) LeftArm: slender articulated gilded multi-blade cyber claw arm
    left_sh = (-0.82, -0.24, 3.24)
    bm_larm = bmesh.new()
    add_loft_tube(
        bm_larm,
        [
            left_sh,
            (-1.04, -0.38, 3.04),
            (-1.18, -0.52, 2.84),
            (-1.08, -0.84, 2.78),
            (-0.96, -1.12, 2.74),
        ],
        [0.21, 0.18, 0.15, 0.17, 0.13],
        segments=9,
        mat_index=0,
    )
    # Spiked elbow crest & 3 long wicked curved cyber scythe blades
    add_cone(
        bm_larm,
        0.065,
        0.008,
        0.28,
        segments=5,
        loc=(-1.28, -0.44, 2.84),
        rot=(-0.4, -1.0, 0.0),
        mat_index=1,
    )
    wr = (-0.96, -1.12, 2.74)
    for oz in (-0.11, 0.0, 0.11):
        add_loft_tube(
            bm_larm,
            [
                (wr[0], wr[1], wr[2] + oz),
                (wr[0] + 0.08, wr[1] - 0.34, wr[2] + oz * 1.25 - 0.04),
                (wr[0] + 0.20, wr[1] - 0.64, wr[2] + oz * 1.4 - 0.12),
            ],
            [0.044, 0.030, 0.005],
            segments=6,
            mat_index=2,
        )
    make_part(
        bpy,
        "LeftArm",
        bm_larm,
        [mat_gold, mat_bright_gold, mat_iron],
        pivot_world=left_sh,
        parent=torso_obj,
        parent_world=torso_pivot,
        uv_scale=1.2,
    )

    # 4) RightArm: massive serrated gilded Bile Mortar Cannon arm (ref-04!)
    right_sh = (0.82, -0.24, 3.24)
    bm_rarm = bmesh.new()
    el = (1.22, -0.46, 2.88)
    muz = (1.16, -1.52, 2.98)
    add_loft_tube(bm_rarm, [right_sh, (1.06, -0.34, 3.08), el], [0.23, 0.21, 0.20], segments=9, mat_index=0)
    # Sculpted flared gilded mortar cannon barrel
    add_loft_tube(
        bm_rarm,
        [
            el,
            (1.20, -0.82, 2.92),
            (1.18, -1.18, 2.95),
            muz,
        ],
        [0.26, 0.31, 0.28, 0.25],
        segments=11,
        mat_index=1,
    )
    # Dark-iron reinforcing cannon rings
    for t in (0.30, 0.62, 0.88):
        px = el[0] + (muz[0] - el[0]) * t
        py = el[1] + (muz[1] - el[1]) * t
        pz = el[2] + (muz[2] - el[2]) * t
        add_ring_collar(
            bm_rarm, (px, py, pz), (math.pi * 0.5, 0.0, 0.0), 0.29, 0.036, major_seg=10, minor_seg=5, mat_index=2
        )
    # 4 curved serrated muzzle prongs framing glowing bile core
    for a_deg in (0, 90, 180, 270):
        a = math.radians(a_deg)
        ca, sa = math.cos(a), math.sin(a)
        add_loft_tube(
            bm_rarm,
            [
                (muz[0] + ca * 0.21, muz[1] + 0.04, muz[2] + sa * 0.21),
                (muz[0] + ca * 0.28, muz[1] - 0.16, muz[2] + sa * 0.28),
                (muz[0] + ca * 0.20, muz[1] - 0.36, muz[2] + sa * 0.20),
            ],
            [0.068, 0.046, 0.008],
            segments=5,
            mat_index=1,
        )
    add_organic_mass(bm_rarm, (muz[0], muz[1] - 0.04, muz[2]), (0.17, 0.14, 0.17), subdivisions=2, mat_index=3)
    make_part(
        bpy,
        "RightArm",
        bm_rarm,
        [mat_gold, mat_bright_gold, mat_iron, mat_acid],
        pivot_world=right_sh,
        parent=torso_obj,
        parent_world=torso_pivot,
        uv_scale=1.2,
    )

    # 5) AcidSac (parent: Torso! bulging translucent-veined chartreuse bile sac cradled under curved ribs!)
    sac_pivot = (0.0, 0.64, 1.48)
    bm_sac = bmesh.new()
    # Teardrop sculpted organic acid abdomen sac
    add_organic_mass(
        bm_sac,
        (0.0, 0.78, 1.34),
        (0.76, 0.96, 0.66),
        rot=(-0.18, 0.0, 0.0),
        subdivisions=3,
        pinch_front=-0.16,
        mat_index=0,
    )
    # Organic glowing bile gland pustules around underside
    for px, py, pz, r in [
        (-0.46, 0.88, 1.18, 0.26),
        (0.46, 0.88, 1.18, 0.26),
        (0.0, 1.48, 1.18, 0.30),
        (0.0, 0.56, 0.88, 0.28),
        (-0.32, 1.24, 1.02, 0.22),
        (0.32, 1.24, 1.02, 0.22),
    ]:
        add_organic_mass(bm_sac, (px, py, pz), (r, r * 1.05, r * 0.85), subdivisions=1, mat_index=0)
    # Curved arched gilded-bronze ribs cradling the upper dome of the bulging bile sac
    for k in range(3):
        ry = 0.42 + k * 0.36
        rz = 1.72 - k * 0.11
        span = 0.84 - k * 0.09
        add_loft_tube(
            bm_sac,
            [
                (-span, ry, rz - 0.14),
                (-span * 0.72, ry, rz + 0.18),
                (0.0, ry, rz + 0.30),
                (span * 0.72, ry, rz + 0.18),
                (span, ry, rz - 0.14),
            ],
            [0.055, 0.072, 0.084, 0.072, 0.055],
            segments=7,
            mat_index=1,
        )
    make_part(
        bpy,
        "AcidSac",
        bm_sac,
        [mat_acid, mat_gold],
        pivot_world=sac_pivot,
        parent=torso_obj,
        parent_world=torso_pivot,
        uv_scale=1.0,
    )

    # 6) 4 long articulated multi-jointed spiked bronze spider legs pivoted at thorax sockets!
    # Exact names: SpiderLegFL, SpiderLegFR, SpiderLegBL, SpiderLegBR (grounded flush on z = 0!)
    leg_configs = [
        ("SpiderLegFL", -1.0, -0.52, -1.68, -1.50, -1.56, -1.86),
        ("SpiderLegFR", 1.0, -0.52, 1.68, -1.50, 1.56, -1.86),
        ("SpiderLegBL", -1.0, 0.64, -1.84, 1.44, -1.66, 1.76),
        ("SpiderLegBR", 1.0, 0.64, 1.84, 1.44, 1.66, 1.76),
    ]
    for name, sx, hy, kx, ky, fx, fy in leg_configs:
        hip = (sx * 0.72, hy, 1.84)
        knee = (kx, ky, 2.46)
        mid_tibia = ((kx + fx) * 0.52, (ky + fy) * 0.52, 1.46)
        ankle = (fx * 0.93, fy * 0.93, 0.72)
        foot = (fx, fy, 0.02)
        bm_leg = bmesh.new()
        # Dark-iron coxa ball socket
        add_organic_mass(bm_leg, hip, (0.24, 0.24, 0.24), subdivisions=2, mat_index=2)
        # Sculpted high-arching bronze femur with armored swell
        mid_femur = ((hip[0] + knee[0]) * 0.5, (hip[1] + knee[1]) * 0.5, 2.28)
        add_loft_tube(
            bm_leg,
            [hip, mid_femur, knee],
            [(0.18, 0.20), (0.24, 0.26), (0.20, 0.22)],
            segments=9,
            mat_index=0,
        )
        # Spiked golden knee crest & dorsal blade
        add_organic_mass(bm_leg, knee, (0.26, 0.26, 0.28), subdivisions=2, mat_index=1)
        add_loft_tube(
            bm_leg,
            [
                (knee[0], knee[1], knee[2] + 0.14),
                (knee[0] + sx * 0.08, knee[1], knee[2] + 0.48),
                (knee[0] + sx * 0.14, knee[1], knee[2] + 0.74),
            ],
            [0.105, 0.062, 0.008],
            segments=6,
            mat_index=1,
        )
        # Sculpted segmented golden tibia curving down to ankle
        add_loft_tube(
            bm_leg,
            [knee, mid_tibia, ankle],
            [(0.22, 0.22), (0.19, 0.18), (0.13, 0.13)],
            segments=9,
            mat_index=1,
        )
        # Armor collar rings along tibia
        add_ring_collar(bm_leg, mid_tibia, (0.2, 0.2, 0.0), 0.20, 0.036, major_seg=8, minor_seg=5, mat_index=2)
        # Razor-tapered dark-iron tarsus claw grounded cleanly at z = 0
        add_loft_tube(bm_leg, [ankle, foot], [0.13, 0.045], segments=8, mat_index=2)
        add_cone(bm_leg, 0.18, 0.075, 0.16, segments=6, loc=(fx, fy, 0.08), mat_index=0)
        make_part(
            bpy,
            name,
            bm_leg,
            [mat_gold, mat_bright_gold, mat_iron],
            pivot_world=hip,
            parent=root,
            uv_scale=0.9,
        )


# ---------------------------------------------------------------------------
# 3. enemy-atlan-titan (ref-07: AtlanMech + articulated obsidian HellTitan!)
# ---------------------------------------------------------------------------
def build_enemy_atlan_titan(bpy: Any) -> None:
    mat_atlan = pbr.make_pbr_material(
        bpy,
        "AtlanOliveGunmetal",
        "weathered_olive_armor",
        tint_hex="#4D5846",
        tex_size=96,
        seed=61,
        normal_strength=0.40,
    )
    mat_steel = pbr.make_pbr_material(
        bpy,
        "AtlanDarkSteel",
        "hammered_dark_iron",
        tint_hex="#5A636D",
        tex_size=96,
        seed=63,
        normal_strength=0.38,
    )
    mat_cyan = pbr.make_pbr_material(
        bpy,
        "AtlanCyanReactor",
        "glowing_plasma_acid",
        emission_hex="#62D8F2",
        emission_strength=2.9,
        tex_size=64,
        seed=65,
    )
    mat_beacon = pbr.make_pbr_material(
        bpy,
        "AtlanCrimsonBeacon",
        "glowing_plasma_acid",
        emission_hex="#FF4E24",
        emission_strength=2.7,
        tex_size=64,
        seed=65,
    )
    mat_titan_obsidian = pbr.make_pbr_material(
        bpy,
        "HellTitanObsidian",
        "cracked_obsidian_lava",
        tint_hex="#1E1B20",
        emission_hex="#FF5A1A",
        emission_strength=1.45,
        tex_size=64,
        seed=67,
        normal_strength=0.48,
    )
    mat_titan_hide = pbr.make_pbr_material(
        bpy,
        "HellTitanCharcoalHide",
        "scarred_demon_skin",
        tint_hex="#262126",
        tex_size=96,
        seed=69,
        normal_strength=0.42,
    )
    mat_magma = pbr.make_pbr_material(
        bpy,
        "HellTitanMoltenRune",
        "glowing_plasma_acid",
        emission_hex="#FF7A24",
        emission_strength=3.4,
        tex_size=64,
        seed=65,
    )

    root = make_empty(bpy, "ModelRoot")

    # =========================================================================
    # 1) AtlanMech: sculpted 42m gothic Sentinel war-mech at x = +13.5m (horizon diorama)
    # =========================================================================
    ax = 13.5
    bm_atlan = bmesh.new()
    # Heavy hydraulic gothic legs planted cleanly at z = 0
    for s in (-1.0, 1.0):
        # Armored splayed mech foot
        add_beveled_plate(
            bm_atlan,
            (3.8, 5.6, 2.2),
            loc=(ax + s * 4.0, -0.5, 1.1),
            bevel=0.45,
            bevel_segments=2,
            taper_top=0.84,
            mat_index=0,
        )
        # Sculpted armored greave & thigh pistons
        add_loft_tube(
            bm_atlan,
            [
                (ax + s * 4.0, 0.2, 2.0),
                (ax + s * 4.3, -0.6, 6.8),
                (ax + s * 4.2, -0.9, 11.6),
                (ax + s * 3.8, -0.3, 16.4),
                (ax + s * 3.5, 0.2, 20.6),
            ],
            [(2.3, 2.5), (2.7, 2.8), (2.5, 2.7), (2.8, 3.0), (2.7, 2.9)],
            segments=10,
            mat_index=0,
        )
        # Knee armor plate + crimson joint beacon
        add_beveled_plate(
            bm_atlan,
            (2.8, 1.6, 3.0),
            loc=(ax + s * 4.2, -3.1, 11.6),
            bevel=0.35,
            bevel_segments=2,
            mat_index=3,
        )
        add_organic_mass(bm_atlan, (ax + s * 4.2, -3.9, 11.6), (0.8, 0.5, 0.8), subdivisions=1, mat_index=2)
    # Armored waist & cathedral-beveled hexagonal mech torso
    add_beveled_plate(
        bm_atlan, (9.4, 6.2, 4.4), loc=(ax, 0.0, 21.6), bevel=0.75, bevel_segments=2, taper_top=1.12, mat_index=0
    )
    add_beveled_plate(
        bm_atlan,
        (13.8, 8.6, 11.4),
        loc=(ax, -0.6, 29.0),
        bevel=1.45,
        bevel_segments=2,
        taper_top=1.08,
        curve_y=1.1,
        mat_index=0,
    )
    add_beveled_plate(
        bm_atlan,
        (10.6, 2.4, 7.6),
        loc=(ax, -4.6, 29.2),
        bevel=0.65,
        bevel_segments=2,
        curve_y=0.75,
        mat_index=3,
    )
    # Glowing Sentinel Cyan chest reactor vents & waist slit
    for sx in (-2.5, 0.0, 2.5):
        add_beveled_plate(
            bm_atlan, (1.35, 0.8, 1.9), loc=(ax + sx, -5.6, 29.0), bevel=0.14, bevel_segments=1, mat_index=1
        )
    add_beveled_plate(bm_atlan, (4.8, 0.7, 1.1), loc=(ax, -5.6, 25.8), bevel=0.12, bevel_segments=1, mat_index=1)
    # Colossal curved pauldrons & hydraulic combat-guard arms
    for s in (-1.0, 1.0):
        add_organic_mass(
            bm_atlan,
            (ax + s * 8.8, -0.6, 33.4),
            (4.2, 4.1, 3.6),
            subdivisions=2,
            flatten_bottom=0.45,
            mat_index=0,
        )
        add_organic_mass(bm_atlan, (ax + s * 8.8, -4.2, 33.4), (0.95, 0.65, 0.95), subdivisions=1, mat_index=2)
        sh = (ax + s * 9.2, -0.6, 31.8)
        el = (ax + s * 10.8, 0.4, 23.2)
        wr = (ax + s * 8.6, -6.2, 22.4 if s < 0 else 18.8)
        add_loft_tube(bm_atlan, [sh, el, wr], [2.4, 2.1, 2.4], segments=9, mat_index=3)
        add_beveled_plate(
            bm_atlan, (4.2, 4.6, 4.0), loc=wr, bevel=0.65, bevel_segments=2, mat_index=0
        )
    # Sculpted horned Sentinel cathedral war-helm
    add_beveled_plate(
        bm_atlan, (4.4, 4.8, 4.5), loc=(ax, -1.2, 36.8), bevel=0.72, bevel_segments=2, taper_top=0.86, mat_index=0
    )
    add_beveled_plate(bm_atlan, (2.6, 0.6, 0.8), loc=(ax, -3.6, 37.0), bevel=0.1, bevel_segments=1, mat_index=1)
    for s in (-1.0, 1.0):
        add_loft_tube(
            bm_atlan,
            [
                (ax + s * 1.9, -1.0, 38.4),
                (ax + s * 4.4, -1.4, 40.6),
                (ax + s * 6.0, -2.0, 42.8),
            ],
            [0.88, 0.56, 0.12],
            segments=7,
            mat_index=3,
        )
    make_part(
        bpy,
        "AtlanMech",
        bm_atlan,
        [mat_atlan, mat_cyan, mat_beacon, mat_steel],
        pivot_world=(ax, 0.0, 0.0),
        parent=root,
        uv_scale=0.08,
    )

    # =========================================================================
    # 2) HellTitan: monumental articulated obsidian/molten demon Titan at x = -13.5m!
    #    Parent Empty `HellTitan` + children `HellTitanTorso`, `HellTitanHead`,
    #    `HellTitanLeftArm`, `HellTitanRightArm` (war-club!), `HellTitanLeftLeg`, `HellTitanRightLeg`
    # =========================================================================
    tx = -13.5
    titan_origin = (tx, 0.0, 0.0)
    titan_root = make_empty(bpy, "HellTitan", titan_origin, parent=root)

    # 2a) HellTitanTorso (sculpted muscular obsidian V-taper + molten chest rune fissures + jagged spikes)
    titan_torso_pivot = (tx, 0.2, 21.5)
    bm_ttorso = bmesh.new()
    add_loft_tube(
        bm_ttorso,
        [
            (tx, 0.5, 20.8),
            (tx, 0.1, 24.8),
            (tx, -0.5, 29.2),
            (tx, -1.0, 33.4),
            (tx, -0.4, 36.4),
        ],
        [(4.2, 3.5), (4.6, 3.8), (6.6, 5.1), (8.0, 5.7), (5.2, 4.2)],
        segments=12,
        mat_index=1,
    )
    # Muscular hunched molten-veined obsidian pectoral & trap bulges + dark-steel spiked waist war-belt
    for s in (-1.0, 1.0):
        add_organic_mass(
            bm_ttorso,
            (tx + s * 3.5, -4.6, 32.0),
            (3.6, 2.4, 3.0),
            rot=(0.15, s * 0.16, s * -0.18),
            subdivisions=2,
            mat_index=0,
        )
        # Jagged obsidian shoulder ridge spires
        for k, (ox, oz) in enumerate([(5.6, 36.4), (7.0, 35.0)]):
            add_cone(
                bm_ttorso,
                1.25 - k * 0.2,
                0.18,
                4.2 - k * 0.6,
                segments=5,
                loc=(tx + s * ox, -0.8, oz),
                rot=(-0.15, s * (0.45 + k * 0.28), 0.0),
                mat_index=1,
            )
    # Sculpted curved iron war-belt around pelvis
    add_beveled_plate(
        bm_ttorso,
        (9.4, 7.2, 2.8),
        loc=(tx, 0.2, 21.6),
        bevel=0.45,
        bevel_segments=2,
        curve_y=0.75,
        mat_index=2,
    )
    # Carved glowing molten amber chest rune fissures (organic tapered cracks, NOT a flat orange cross!)
    add_loft_tube(
        bm_ttorso,
        [(tx, -5.8, 25.4), (tx - 0.3, -6.3, 29.4), (tx + 0.2, -6.4, 33.2), (tx, -5.9, 35.0)],
        [0.42, 0.72, 0.68, 0.36],
        segments=6,
        mat_index=3,
    )
    for s in (-1.0, 1.0):
        add_loft_tube(
            bm_ttorso,
            [
                (tx + s * 0.4, -6.3, 32.2),
                (tx + s * 2.8, -6.1, 33.2),
                (tx + s * 5.2, -5.2, 32.0),
            ],
            [0.52, 0.46, 0.22],
            segments=6,
            mat_index=3,
        )
        add_loft_tube(
            bm_ttorso,
            [
                (tx + s * 0.4, -6.2, 28.4),
                (tx + s * 2.6, -5.9, 27.6),
                (tx + s * 4.4, -5.0, 26.8),
            ],
            [0.42, 0.36, 0.18],
            segments=6,
            mat_index=3,
        )
    titan_torso_obj = make_part(
        bpy,
        "HellTitanTorso",
        bm_ttorso,
        [mat_titan_obsidian, mat_titan_hide, mat_steel, mat_magma],
        pivot_world=titan_torso_pivot,
        parent=titan_root,
        parent_world=titan_origin,
        uv_scale=0.075,
    )

    # 2b) HellTitanHead (horned demonic skull w/ colossal sweeping bull-demon horns, ref-07!)
    titan_head_pivot = (tx, -1.6, 35.6)
    bm_thead = bmesh.new()
    add_loft_tube(bm_thead, [(tx, -1.4, 35.2), (tx, -2.2, 37.4)], [2.4, 2.1], segments=8, mat_index=1)
    add_organic_mass(
        bm_thead,
        (tx, -2.5, 38.8),
        (2.8, 3.2, 3.1),
        subdivisions=2,
        pinch_front=0.20,
        mat_index=1,
    )
    # Heavy horned brow & roaring obsidian lower jaw
    add_organic_mass(bm_thead, (tx, -4.6, 39.8), (2.2, 1.2, 0.85), subdivisions=1, mat_index=0)
    add_organic_mass(bm_thead, (tx, -4.2, 36.8), (1.8, 1.9, 1.0), rot=(0.24, 0.0, 0.0), subdivisions=1, mat_index=1)
    for s in (-1.0, 1.0):
        # Blazing molten amber eyes
        add_organic_mass(bm_thead, (tx + s * 1.1, -5.4, 39.2), (0.58, 0.38, 0.34), subdivisions=1, mat_index=2)
        # Colossal sweeping bull-demon horns (ref-07 iconic silhouette!)
        add_loft_tube(
            bm_thead,
            [
                (tx + s * 2.1, -2.0, 40.0),
                (tx + s * 5.2, -2.3, 40.8),
                (tx + s * 7.6, -3.2, 42.6),
                (tx + s * 8.4, -4.0, 44.6),
            ],
            [1.22, 0.92, 0.52, 0.14],
            segments=8,
            mat_index=1,
        )
    make_part(
        bpy,
        "HellTitanHead",
        bm_thead,
        [mat_titan_obsidian, mat_titan_hide, mat_magma],
        pivot_world=titan_head_pivot,
        parent=titan_torso_obj,
        parent_world=titan_torso_pivot,
        uv_scale=0.10,
    )

    # 2c) HellTitanLeftArm (inner +X brawler arm w/ spiked gauntlet & massive clawed fist)
    titan_lsh = (tx + 7.2, -0.8, 33.4)
    bm_tlarm = bmesh.new()
    add_organic_mass(bm_tlarm, titan_lsh, (3.1, 3.0, 2.9), subdivisions=2, mat_index=0)
    add_loft_tube(
        bm_tlarm,
        [
            titan_lsh,
            (tx + 8.8, -1.6, 28.8),
            (tx + 9.4, -2.4, 24.6),
            (tx + 8.6, -4.8, 22.0),
            (tx + 7.4, -6.8, 20.0),
        ],
        [2.6, 2.3, 2.0, 2.2, 2.0],
        segments=9,
        mat_index=1,
    )
    # Spiked dark-steel war-gauntlet cuff & clenched clawed fist
    add_loft_tube(
        bm_tlarm,
        [(tx + 9.0, -3.6, 23.4), (tx + 7.6, -6.4, 20.4)],
        [2.45, 2.30],
        segments=8,
        mat_index=2,
    )
    add_organic_mass(bm_tlarm, (tx + 7.2, -7.2, 19.6), (2.2, 2.4, 2.1), subdivisions=2, mat_index=0)
    make_part(
        bpy,
        "HellTitanLeftArm",
        bm_tlarm,
        [mat_titan_obsidian, mat_titan_hide, mat_steel],
        pivot_world=titan_lsh,
        parent=titan_torso_obj,
        parent_world=titan_torso_pivot,
        uv_scale=0.09,
    )

    # 2d) HellTitanRightArm (outer -X arm gripping colossal jagged iron Siege War-Club, ref-07!)
    titan_rsh = (tx - 7.2, -0.8, 33.4)
    bm_trarm = bmesh.new()
    add_organic_mass(bm_trarm, titan_rsh, (3.1, 3.0, 2.9), subdivisions=2, mat_index=0)
    r_el = (tx - 10.2, -1.6, 27.6)
    r_hd = (tx - 10.8, -4.6, 31.8)
    add_loft_tube(bm_trarm, [titan_rsh, (tx - 9.0, -1.2, 30.4), r_el], [2.6, 2.3, 2.1], segments=9, mat_index=1)
    add_loft_tube(bm_trarm, [r_el, r_hd], [2.2, 2.1], segments=9, mat_index=2)
    add_organic_mass(bm_trarm, r_hd, (2.2, 2.3, 2.1), subdivisions=2, mat_index=0)

    # Colossal jagged multi-bladed iron Siege War-Club raised dramatically to z = 45.0m (ref-07!)
    club_bot = (tx - 10.0, -5.0, 23.2)
    club_top = (tx - 14.4, -5.4, 45.0)
    add_loft_tube(
        bm_trarm,
        [
            club_bot,
            (tx - 11.4, -5.1, 30.5),
            (tx - 13.0, -5.3, 38.2),
            club_top,
        ],
        [0.95, 1.05, 1.85, 1.35],
        segments=8,
        mat_index=2,
    )
    # Spiked pommel & 4 tiers of jagged forged iron mace flanges + molten rune cores
    add_cone(bm_trarm, 1.5, 0.25, 2.6, segments=6, loc=club_bot, rot=(math.pi, 0.18, 0.0), mat_index=2)
    for k in range(4):
        t = 0.48 + k * 0.145
        cx = club_bot[0] + (club_top[0] - club_bot[0]) * t
        cy = club_bot[1] + (club_top[1] - club_bot[1]) * t
        cz = club_bot[2] + (club_top[2] - club_bot[2]) * t
        for ang_deg in (0, 90, 180, 270):
            a = math.radians(ang_deg + k * 22)
            dx = math.cos(a) * 2.4
            dy = math.sin(a) * 2.4
            add_cone(
                bm_trarm,
                0.92,
                0.12,
                3.4,
                segments=4,
                loc=(cx + dx * 0.65, cy + dy * 0.65, cz),
                rot=(math.sin(a) * -1.35, math.cos(a) * 1.35, 0.0),
                mat_index=0,
            )
        add_ring_collar(
            bm_trarm, (cx, cy, cz), (0.0, -0.18, 0.0), 1.72, 0.32, major_seg=8, minor_seg=4, mat_index=3
        )
    make_part(
        bpy,
        "HellTitanRightArm",
        bm_trarm,
        [mat_titan_obsidian, mat_titan_hide, mat_steel, mat_magma],
        pivot_world=titan_rsh,
        parent=titan_torso_obj,
        parent_world=titan_torso_pivot,
        uv_scale=0.08,
    )

    # 2e) HellTitanLeftLeg & HellTitanRightLeg (heavy muscular legs + ribbed war-greaves at z = 0!)
    for name, s in [("HellTitanLeftLeg", 1.0), ("HellTitanRightLeg", -1.0)]:
        hip = (tx + s * 3.8, 0.4, 21.6)
        bm_tleg = bmesh.new()
        add_organic_mass(bm_tleg, hip, (3.4, 3.5, 3.2), subdivisions=2, mat_index=1)
        add_loft_tube(
            bm_tleg,
            [
                hip,
                (tx + s * 4.4, -0.5, 16.8),
                (tx + s * 4.6, -1.4, 12.0),
                (tx + s * 4.4, -0.7, 6.8),
                (tx + s * 4.2, -0.1, 1.8),
            ],
            [(3.2, 3.3), (3.0, 3.1), (2.7, 2.8), (2.8, 2.9), (2.4, 2.6)],
            segments=10,
            mat_index=1,
        )
        # Molten-cracked obsidian thigh plates
        add_organic_mass(bm_tleg, (tx + s * 4.4, -2.1, 16.8), (2.2, 1.6, 3.4), subdivisions=1, mat_index=0)
        # Ribbed dark-steel war-greave plates & knee spike
        add_beveled_plate(
            bm_tleg,
            (3.4, 2.4, 8.8),
            loc=(tx + s * 4.4, -2.2, 7.2),
            bevel=0.45,
            bevel_segments=2,
            curve_y=0.65,
            mat_index=2,
        )
        add_cone(
            bm_tleg,
            0.95,
            0.12,
            2.8,
            segments=5,
            loc=(tx + s * 4.6, -4.0, 12.0),
            rot=(math.radians(82), 0.0, 0.0),
            mat_index=2,
        )
        # Heavy clawed obsidian foot grounded flush on z = 0
        add_beveled_plate(
            bm_tleg,
            (3.9, 5.6, 2.1),
            loc=(tx + s * 4.2, -0.7, 1.05),
            bevel=0.45,
            bevel_segments=2,
            taper_top=0.84,
            mat_index=1,
        )
        for ox in (-1.2, 0.0, 1.2):
            add_cone(
                bm_tleg,
                0.55,
                0.08,
                2.0,
                segments=5,
                loc=(tx + s * 4.2 + ox, -3.9, 0.72),
                rot=(math.radians(96), 0.0, 0.0),
                mat_index=2,
            )
        make_part(
            bpy,
            name,
            bm_tleg,
            [mat_titan_obsidian, mat_titan_hide, mat_steel],
            pivot_world=hip,
            parent=titan_root,
            parent_world=titan_origin,
            uv_scale=0.08,
        )


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "enemy-mancubus"))
    if variant == "enemy-mancubus":
        build_enemy_mancubus(bpy)
    elif variant == "enemy-vagary-boss":
        build_enemy_vagary_boss(bpy)
    elif variant == "enemy-atlan-titan":
        build_enemy_atlan_titan(bpy)
    else:
        raise ValueError(f"Unknown heavy/boss enemy variant: {variant}")
