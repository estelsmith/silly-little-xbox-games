"""Procedural Blender generators for articulated Night of the Shape characters.

All characters face -Y in Blender (which exports to +Z forward in glTF Y-up) with
their feet resting cleanly at Z = 0 and named EMPTY joint pivots so Babylon.js can
animate walking, stalking, head tilts, knife lunges, and panicked sprints:
  - TorsoPivot (parent of torso mesh, HeadPivot, ArmLeftPivot, ArmRightPivot)
  - HeadPivot
  - ArmLeftPivot
  - ArmRightPivot (carries KitchenKnife mesh on the-shape)
  - LegLeftPivot
  - LegRightPivot

Variants (via params["variant"]):
  - "the-shape"           : Masked slasher in dark navy coveralls with chef's kitchen knife
  - "townsperson-jacket"  : Retro autumn varsity jacket resident
  - "townsperson-coat"    : Warm camel-mustard trench coat neighbor
  - "townsperson-sweater" : Teal knit sweater resident
"""

from __future__ import annotations

import math
from typing import Any

import bmesh
from mathutils import Euler, Matrix, Vector


def make_material(
    bpy: Any,
    name: str,
    color: tuple[float, float, float],
    *,
    roughness: float = 0.68,
    metallic: float = 0.0,
) -> Any:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        bsdf.inputs["Base Color"].default_value = (color[0], color[1], color[2], 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
    return mat


def make_empty(
    bpy: Any,
    name: str,
    location: tuple[float, float, float],
    parent: Any = None,
) -> Any:
    obj = bpy.data.objects.new(name, None)
    obj.empty_display_type = "PLAIN_AXES"
    obj.empty_display_size = 0.1
    obj.location = Vector(location)
    bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def new_mesh_object(
    bpy: Any,
    name: str,
    bm: bmesh.types.BMesh,
    mat: Any,
    parent: Any = None,
) -> Any:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    if parent is not None:
        obj.parent = parent
    return obj


def merge_tmp(bm: bmesh.types.BMesh, tmp: bmesh.types.BMesh) -> None:
    vert_map = {v.index: bm.verts.new(v.co) for v in tmp.verts}
    for f in tmp.faces:
        try:
            bm.faces.new([vert_map[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


def add_box(
    bm: bmesh.types.BMesh,
    size: tuple[float, float, float],
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)), verts=tmp.verts
    )
    if bevel > 0.0:
        bmesh.ops.bevel(
            tmp, geom=list(tmp.edges), offset=bevel, segments=1, affect="EDGES", clamp_overlap=True
        )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_cylinder(
    bm: bmesh.types.BMesh,
    radius1: float,
    radius2: float,
    depth: float,
    segments: int = 10,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cone(
        tmp,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius1,
        radius2=radius2,
        depth=depth,
    )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_icosphere(
    bm: bmesh.types.BMesh,
    radius: float,
    subdivisions: int = 2,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivisions, radius=radius)
    xform = (
        Matrix.Translation(Vector(loc))
        @ Euler(rot, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
    )
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def build_the_shape(bpy: Any) -> None:
    """Build tall (~1.92m) Michael Myers-inspired masked slasher with kitchen knife."""
    mat_suit = make_material(bpy, "CoverallsNavy", (0.08, 0.11, 0.16), roughness=0.82)
    mat_suit_dark = make_material(bpy, "CoverallsTrim", (0.05, 0.07, 0.11), roughness=0.85)
    mat_mask = make_material(bpy, "PaleMask", (0.87, 0.86, 0.84), roughness=0.52)
    mat_hollow = make_material(bpy, "EyeHollow", (0.02, 0.02, 0.03), roughness=0.95)
    mat_hair = make_material(bpy, "SweptHair", (0.14, 0.09, 0.06), roughness=0.80)
    mat_boot = make_material(bpy, "WorkBoot", (0.06, 0.05, 0.04), roughness=0.65)
    mat_skin = make_material(bpy, "PaleHand", (0.68, 0.56, 0.50), roughness=0.70)
    mat_steel = make_material(bpy, "KnifeSteel", (0.84, 0.87, 0.91), roughness=0.18, metallic=0.90)

    # Hip / pelvis height = 0.94m
    torso_pivot = make_empty(bpy, "TorsoPivot", (0.0, 0.0, 0.94))
    head_pivot = make_empty(bpy, "HeadPivot", (0.0, 0.0, 0.62), parent=torso_pivot)
    # Character faces -Y -> character's RIGHT is -X, character's LEFT is +X
    arm_right_pivot = make_empty(bpy, "ArmRightPivot", (-0.28, 0.0, 0.52), parent=torso_pivot)
    arm_left_pivot = make_empty(bpy, "ArmLeftPivot", (0.28, 0.0, 0.52), parent=torso_pivot)
    leg_right_pivot = make_empty(bpy, "LegRightPivot", (-0.125, 0.0, 0.94))
    leg_left_pivot = make_empty(bpy, "LegLeftPivot", (0.125, 0.0, 0.94))

    # --- Torso (broad-shouldered mechanic coveralls) ---
    bm_torso = bmesh.new()
    # Pelvis block
    add_box(bm_torso, (0.40, 0.25, 0.16), loc=(0.0, 0.0, 0.06), bevel=0.025)
    # Waist -> broad chest
    add_box(bm_torso, (0.44, 0.26, 0.24), loc=(0.0, 0.0, 0.25), bevel=0.03)
    add_box(bm_torso, (0.52, 0.28, 0.26), loc=(0.0, 0.0, 0.46), bevel=0.035)
    # Broad shoulders
    add_box(bm_torso, (0.56, 0.25, 0.11), loc=(0.0, 0.0, 0.54), bevel=0.03)
    # Popped mechanic collar around neck
    add_box(bm_torso, (0.24, 0.22, 0.09), loc=(0.0, 0.02, 0.61), bevel=0.015)
    add_box(bm_torso, (0.07, 0.13, 0.08), loc=(-0.10, -0.05, 0.60), rot=(0.0, 0.0, 0.35), bevel=0.01)
    add_box(bm_torso, (0.07, 0.13, 0.08), loc=(0.10, -0.05, 0.60), rot=(0.0, 0.0, -0.35), bevel=0.01)
    new_mesh_object(bpy, "TorsoSuit", bm_torso, mat_suit, parent=torso_pivot)

    # Coveralls trim: waist belt seam, zipper placket, chest pockets
    bm_trim = bmesh.new()
    add_box(bm_trim, (0.43, 0.275, 0.055), loc=(0.0, 0.0, 0.14), bevel=0.008)
    add_box(bm_trim, (0.045, 0.025, 0.44), loc=(0.0, -0.142, 0.36), bevel=0.005)
    # Two chest pockets
    add_box(bm_trim, (0.12, 0.025, 0.13), loc=(-0.13, -0.142, 0.42), bevel=0.006)
    add_box(bm_trim, (0.12, 0.025, 0.13), loc=(0.13, -0.142, 0.42), bevel=0.006)
    new_mesh_object(bpy, "TorsoDetails", bm_trim, mat_suit_dark, parent=torso_pivot)

    # --- Head (iconic pale white sculpted mask + dark eye hollows + swept brown hair) ---
    bm_mask = bmesh.new()
    # Neck cylinder tucked into collar
    add_cylinder(bm_mask, 0.08, 0.085, 0.12, segments=10, loc=(0.0, 0.0, 0.04))
    # Main elongated pale mask head
    add_icosphere(bm_mask, 0.145, subdivisions=2, loc=(0.0, -0.005, 0.175), scale=(0.86, 0.94, 1.12))
    # Sculpted jawline & chin
    add_box(bm_mask, (0.145, 0.14, 0.11), loc=(0.0, -0.03, 0.095), bevel=0.032)
    # Subtle brow ridge
    add_box(bm_mask, (0.175, 0.055, 0.035), loc=(0.0, -0.112, 0.215), bevel=0.01)
    # Sculpted nose bridge
    add_box(bm_mask, (0.034, 0.055, 0.068), loc=(0.0, -0.132, 0.165), rot=(0.18, 0.0, 0.0), bevel=0.008)
    # Ears
    add_box(bm_mask, (0.028, 0.045, 0.07), loc=(-0.125, 0.005, 0.17), bevel=0.008)
    add_box(bm_mask, (0.028, 0.045, 0.07), loc=(0.125, 0.005, 0.17), bevel=0.008)
    new_mesh_object(bpy, "ShapeMask", bm_mask, mat_mask, parent=head_pivot)

    # Deep shadowed eye hollows + grim mouth slit
    bm_hollow = bmesh.new()
    add_box(bm_hollow, (0.048, 0.03, 0.028), loc=(-0.048, -0.126, 0.19), rot=(0.0, 0.0, 0.08), bevel=0.006)
    add_box(bm_hollow, (0.048, 0.03, 0.028), loc=(0.048, -0.126, 0.19), rot=(0.0, 0.0, -0.08), bevel=0.006)
    add_box(bm_hollow, (0.065, 0.02, 0.012), loc=(0.0, -0.118, 0.105), bevel=0.003)
    new_mesh_object(bpy, "MaskHollows", bm_hollow, mat_hollow, parent=head_pivot)

    # Swept messy brown hair crown & side tufts
    bm_hair = bmesh.new()
    add_icosphere(bm_hair, 0.145, subdivisions=2, loc=(0.0, 0.025, 0.245), scale=(0.94, 1.02, 0.72))
    add_box(bm_hair, (0.24, 0.17, 0.12), loc=(0.0, 0.065, 0.21), rot=(0.22, 0.0, 0.0), bevel=0.035)
    # Back hair down to nape
    add_box(bm_hair, (0.22, 0.09, 0.18), loc=(0.0, 0.105, 0.14), bevel=0.028)
    # Sideburns / temple sweeps
    add_box(bm_hair, (0.055, 0.11, 0.12), loc=(-0.12, 0.02, 0.21), bevel=0.018)
    add_box(bm_hair, (0.055, 0.11, 0.12), loc=(0.12, 0.02, 0.21), bevel=0.018)
    # Tousled top tufts
    add_box(bm_hair, (0.14, 0.13, 0.065), loc=(-0.03, -0.02, 0.305), rot=(0.18, 0.12, 0.1), bevel=0.02)
    add_box(bm_hair, (0.12, 0.11, 0.055), loc=(0.05, -0.03, 0.295), rot=(0.14, -0.15, -0.1), bevel=0.018)
    new_mesh_object(bpy, "ShapeHair", bm_hair, mat_hair, parent=head_pivot)

    # --- Left Arm (hanging menacingly at side, natural subtle forward elbow bend) ---
    bm_arm_l = bmesh.new()
    add_box(bm_arm_l, (0.145, 0.15, 0.32), loc=(0.02, 0.0, -0.14), bevel=0.025)
    add_box(bm_arm_l, (0.125, 0.13, 0.30), loc=(0.025, -0.03, -0.41), rot=(-0.18, 0.0, 0.0), bevel=0.022)
    new_mesh_object(bpy, "ArmLeftSleeve", bm_arm_l, mat_suit, parent=arm_left_pivot)

    bm_hand_l = bmesh.new()
    add_box(bm_hand_l, (0.085, 0.10, 0.11), loc=(0.025, -0.055, -0.59), bevel=0.02)
    new_mesh_object(bpy, "HandLeft", bm_hand_l, mat_skin, parent=arm_left_pivot)

    # --- Right Arm (natural forward-upward elbow bend gripping large chef's kitchen knife) ---
    bm_arm_r = bmesh.new()
    add_box(bm_arm_r, (0.145, 0.15, 0.32), loc=(-0.02, 0.0, -0.14), bevel=0.025)
    add_box(bm_arm_r, (0.125, 0.13, 0.30), loc=(-0.025, -0.08, -0.40), rot=(-0.52, 0.0, 0.0), bevel=0.022)
    new_mesh_object(bpy, "ArmRightSleeve", bm_arm_r, mat_suit, parent=arm_right_pivot)

    bm_hand_r = bmesh.new()
    add_box(bm_hand_r, (0.09, 0.105, 0.11), loc=(-0.025, -0.17, -0.52), bevel=0.02)
    new_mesh_object(bpy, "HandRight", bm_hand_r, mat_skin, parent=arm_right_pivot)

    # Kitchen knife mounted in right hand pointing forward (-Y) & slightly up
    bm_handle = bmesh.new()
    add_box(bm_handle, (0.032, 0.145, 0.042), loc=(-0.025, -0.18, -0.525), rot=(-0.14, 0.0, 0.0), bevel=0.007)
    new_mesh_object(bpy, "KnifeHandle", bm_handle, mat_boot, parent=arm_right_pivot)

    bm_blade = bmesh.new()
    # Bolster
    add_box(bm_blade, (0.024, 0.022, 0.052), loc=(-0.025, -0.26, -0.512), rot=(-0.14, 0.0, 0.0), bevel=0.003)
    # Wide chef's knife blade tapering to a menacing point forward (-Y)
    v_back_top_l = bm_blade.verts.new((-0.031, -0.265, -0.485))
    v_back_top_r = bm_blade.verts.new((-0.019, -0.265, -0.485))
    v_back_bot = bm_blade.verts.new((-0.025, -0.265, -0.555))
    v_mid_top_l = bm_blade.verts.new((-0.030, -0.44, -0.460))
    v_mid_top_r = bm_blade.verts.new((-0.020, -0.44, -0.460))
    v_mid_bot = bm_blade.verts.new((-0.025, -0.44, -0.518))
    v_tip = bm_blade.verts.new((-0.025, -0.60, -0.448))
    # Faces (back-to-mid)
    bm_blade.faces.new([v_back_top_l, v_mid_top_l, v_mid_top_r, v_back_top_r])
    bm_blade.faces.new([v_back_top_l, v_back_bot, v_mid_bot, v_mid_top_l])
    bm_blade.faces.new([v_back_top_r, v_mid_top_r, v_mid_bot, v_back_bot])
    bm_blade.faces.new([v_back_top_l, v_back_top_r, v_back_bot])
    # Faces (mid-to-tip)
    bm_blade.faces.new([v_mid_top_l, v_tip, v_mid_top_r])
    bm_blade.faces.new([v_mid_top_l, v_mid_bot, v_tip])
    bm_blade.faces.new([v_mid_top_r, v_tip, v_mid_bot])
    new_mesh_object(bpy, "KitchenKnifeBlade", bm_blade, mat_steel, parent=arm_right_pivot)

    # --- Legs & Heavy Work Boots (Z from 0 down to -0.94 in pivot space => world Z = 0) ---
    for side_name, pivot, x_off in (
        ("Right", leg_right_pivot, -0.01),
        ("Left", leg_left_pivot, 0.01),
    ):
        bm_leg = bmesh.new()
        # Thigh
        add_box(bm_leg, (0.185, 0.20, 0.42), loc=(x_off, 0.0, -0.20), bevel=0.028)
        # Shin / trouser cuff
        add_box(bm_leg, (0.165, 0.18, 0.39), loc=(x_off, 0.01, -0.59), bevel=0.025)
        new_mesh_object(bpy, f"Leg{side_name}Pant", bm_leg, mat_suit, parent=pivot)

        bm_boot = bmesh.new()
        add_box(bm_boot, (0.145, 0.27, 0.145), loc=(x_off, -0.035, -0.867), bevel=0.022)
        new_mesh_object(bpy, f"Boot{side_name}", bm_boot, mat_boot, parent=pivot)


def build_townsperson(
    bpy: Any,
    *,
    height_scale: float,
    top_color: tuple[float, float, float],
    sleeve_color: tuple[float, float, float],
    pants_color: tuple[float, float, float],
    hair_color: tuple[float, float, float],
    skin_color: tuple[float, float, float],
    shoe_color: tuple[float, float, float],
    accent_color: tuple[float, float, float],
    long_coat: bool = False,
    beanie: bool = False,
) -> None:
    """Build articulated stylized 1978 townsperson facing -Y with feet at Z=0."""
    mat_top = make_material(bpy, "OutfitTop", top_color, roughness=0.76)
    mat_sleeve = make_material(bpy, "OutfitSleeve", sleeve_color, roughness=0.76)
    mat_pants = make_material(bpy, "OutfitPants", pants_color, roughness=0.82)
    mat_hair = make_material(bpy, "Hair", hair_color, roughness=0.78)
    mat_skin = make_material(bpy, "Skin", skin_color, roughness=0.68)
    mat_shoe = make_material(bpy, "Shoes", shoe_color, roughness=0.72)
    mat_accent = make_material(bpy, "Accent", accent_color, roughness=0.70)
    mat_eye = make_material(bpy, "Eyes", (0.06, 0.06, 0.08), roughness=0.4)

    s = height_scale
    hip_z = 0.86 * s

    torso_pivot = make_empty(bpy, "TorsoPivot", (0.0, 0.0, hip_z))
    head_pivot = make_empty(bpy, "HeadPivot", (0.0, 0.0, 0.56 * s), parent=torso_pivot)
    arm_right_pivot = make_empty(bpy, "ArmRightPivot", (-0.24 * s, 0.0, 0.47 * s), parent=torso_pivot)
    arm_left_pivot = make_empty(bpy, "ArmLeftPivot", (0.24 * s, 0.0, 0.47 * s), parent=torso_pivot)
    leg_right_pivot = make_empty(bpy, "LegRightPivot", (-0.11 * s, 0.0, hip_z))
    leg_left_pivot = make_empty(bpy, "LegLeftPivot", (0.11 * s, 0.0, hip_z))

    # --- Torso ---
    bm_torso = bmesh.new()
    add_box(bm_torso, (0.35 * s, 0.22 * s, 0.16 * s), loc=(0.0, 0.0, 0.06 * s), bevel=0.022 * s)
    add_box(bm_torso, (0.42 * s, 0.24 * s, 0.42 * s), loc=(0.0, 0.0, 0.34 * s), bevel=0.03 * s)
    if long_coat:
        # Coat skirt flaring down over hips
        add_box(bm_torso, (0.44 * s, 0.27 * s, 0.32 * s), loc=(0.0, 0.0, -0.08 * s), bevel=0.025 * s)
    new_mesh_object(bpy, "TownTorso", bm_torso, mat_top, parent=torso_pivot)

    # Collar / Scarf / Jacket trim
    bm_acc = bmesh.new()
    if long_coat:
        # Cozy scarf wrap around neck + hanging end
        add_box(bm_acc, (0.25 * s, 0.25 * s, 0.09 * s), loc=(0.0, 0.0, 0.56 * s), bevel=0.025 * s)
        add_box(bm_acc, (0.09 * s, 0.04 * s, 0.24 * s), loc=(0.08 * s, -0.13 * s, 0.42 * s), bevel=0.01 * s)
    else:
        # Jacket stripe / collar + front buttons
        add_box(bm_acc, (0.24 * s, 0.22 * s, 0.06 * s), loc=(0.0, 0.0, 0.55 * s), bevel=0.015 * s)
        add_box(bm_acc, (0.43 * s, 0.245 * s, 0.055 * s), loc=(0.0, 0.0, 0.14 * s), bevel=0.01 * s)
    new_mesh_object(bpy, "TownAccent", bm_acc, mat_accent, parent=torso_pivot)

    # --- Head ---
    bm_head = bmesh.new()
    add_cylinder(bm_head, 0.068 * s, 0.072 * s, 0.10 * s, segments=8, loc=(0.0, 0.0, 0.04 * s))
    add_icosphere(
        bm_head,
        0.132 * s,
        subdivisions=2,
        loc=(0.0, -0.005 * s, 0.165 * s),
        scale=(0.90, 0.94, 1.04),
    )
    add_box(
        bm_head,
        (0.028 * s, 0.04 * s, 0.042 * s),
        loc=(0.0, -0.122 * s, 0.155 * s),
        bevel=0.006 * s,
    )
    new_mesh_object(bpy, "TownHead", bm_head, mat_skin, parent=head_pivot)

    bm_eyes = bmesh.new()
    add_box(bm_eyes, (0.026 * s, 0.02 * s, 0.024 * s), loc=(-0.044 * s, -0.118 * s, 0.175 * s), bevel=0.004 * s)
    add_box(bm_eyes, (0.026 * s, 0.02 * s, 0.024 * s), loc=(0.044 * s, -0.118 * s, 0.175 * s), bevel=0.004 * s)
    new_mesh_object(bpy, "TownEyes", bm_eyes, mat_eye, parent=head_pivot)

    bm_hair = bmesh.new()
    if beanie:
        add_icosphere(
            bm_hair,
            0.142 * s,
            subdivisions=2,
            loc=(0.0, 0.005 * s, 0.23 * s),
            scale=(0.98, 1.02, 0.85),
        )
        add_box(bm_hair, (0.27 * s, 0.27 * s, 0.06 * s), loc=(0.0, 0.0, 0.205 * s), bevel=0.02 * s)
        add_icosphere(bm_hair, 0.045 * s, subdivisions=1, loc=(0.0, 0.02 * s, 0.35 * s))
        new_mesh_object(bpy, "TownBeanie", bm_hair, mat_accent, parent=head_pivot)
    else:
        add_icosphere(
            bm_hair,
            0.142 * s,
            subdivisions=2,
            loc=(0.0, 0.025 * s, 0.22 * s),
            scale=(0.96, 1.04, 0.80),
        )
        add_box(bm_hair, (0.24 * s, 0.11 * s, 0.17 * s), loc=(0.0, 0.085 * s, 0.14 * s), bevel=0.028 * s)
        add_box(bm_hair, (0.05 * s, 0.11 * s, 0.11 * s), loc=(-0.115 * s, 0.02 * s, 0.19 * s), bevel=0.015 * s)
        add_box(bm_hair, (0.05 * s, 0.11 * s, 0.11 * s), loc=(0.115 * s, 0.02 * s, 0.19 * s), bevel=0.015 * s)
        new_mesh_object(bpy, "TownHair", bm_hair, mat_hair, parent=head_pivot)

    # --- Arms ---
    for side_name, pivot, x_sign in (
        ("Right", arm_right_pivot, -1.0),
        ("Left", arm_left_pivot, 1.0),
    ):
        bm_arm = bmesh.new()
        add_box(bm_arm, (0.125 * s, 0.13 * s, 0.28 * s), loc=(x_sign * 0.015 * s, 0.0, -0.12 * s), bevel=0.02 * s)
        add_box(
            bm_arm,
            (0.11 * s, 0.115 * s, 0.26 * s),
            loc=(x_sign * 0.018 * s, -0.02 * s, -0.36 * s),
            rot=(0.12, 0.0, 0.0),
            bevel=0.018 * s,
        )
        new_mesh_object(bpy, f"TownArm{side_name}", bm_arm, mat_sleeve, parent=pivot)

        bm_hand = bmesh.new()
        add_box(bm_hand, (0.075 * s, 0.085 * s, 0.095 * s), loc=(x_sign * 0.018 * s, -0.04 * s, -0.51 * s), bevel=0.016 * s)
        new_mesh_object(bpy, f"TownHand{side_name}", bm_hand, mat_skin, parent=pivot)

    # --- Legs & Shoes (down to -hip_z so soles rest at world Z = 0) ---
    for side_name, pivot, x_off in (
        ("Right", leg_right_pivot, -0.008 * s),
        ("Left", leg_left_pivot, 0.008 * s),
    ):
        bm_leg = bmesh.new()
        add_box(bm_leg, (0.155 * s, 0.17 * s, 0.39 * s), loc=(x_off, 0.0, -0.19 * s), bevel=0.024 * s)
        add_box(bm_leg, (0.14 * s, 0.155 * s, 0.36 * s), loc=(x_off, 0.008 * s, -0.55 * s), bevel=0.02 * s)
        new_mesh_object(bpy, f"TownLeg{side_name}", bm_leg, mat_pants, parent=pivot)

        bm_shoe = bmesh.new()
        add_box(bm_shoe, (0.13 * s, 0.24 * s, 0.12 * s), loc=(x_off, -0.03 * s, -hip_z + 0.06 * s), bevel=0.018 * s)
        new_mesh_object(bpy, f"TownShoe{side_name}", bm_shoe, mat_shoe, parent=pivot)


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "the-shape"))
    if variant == "the-shape":
        build_the_shape(bpy)
    elif variant == "townsperson-jacket":
        build_townsperson(
            bpy,
            height_scale=0.98,
            top_color=(0.64, 0.13, 0.16),
            sleeve_color=(0.86, 0.80, 0.66),
            pants_color=(0.16, 0.24, 0.40),
            hair_color=(0.24, 0.14, 0.07),
            skin_color=(0.84, 0.67, 0.56),
            shoe_color=(0.86, 0.84, 0.80),
            accent_color=(0.88, 0.74, 0.24),
        )
    elif variant == "townsperson-coat":
        build_townsperson(
            bpy,
            height_scale=1.02,
            top_color=(0.66, 0.48, 0.24),
            sleeve_color=(0.62, 0.44, 0.22),
            pants_color=(0.16, 0.15, 0.18),
            hair_color=(0.16, 0.12, 0.10),
            skin_color=(0.56, 0.39, 0.29),
            shoe_color=(0.18, 0.12, 0.08),
            accent_color=(0.68, 0.20, 0.16),
            long_coat=True,
            beanie=True,
        )
    elif variant == "townsperson-sweater":
        build_townsperson(
            bpy,
            height_scale=0.94,
            top_color=(0.14, 0.44, 0.42),
            sleeve_color=(0.14, 0.44, 0.42),
            pants_color=(0.40, 0.27, 0.17),
            hair_color=(0.56, 0.34, 0.14),
            skin_color=(0.86, 0.70, 0.60),
            shoe_color=(0.22, 0.16, 0.12),
            accent_color=(0.84, 0.78, 0.68),
        )
    else:
        raise ValueError(f"Unknown character variant: {variant}")
