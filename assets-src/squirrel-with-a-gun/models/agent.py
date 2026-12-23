"""Procedural Blender generator for the Men-in-Black Agency Agent.

Creates a tall, lean, crisp flat-shaded low-poly MIB Agent (~1.85m tall, >4x the
squirrel's height!) facing -Y (exports to +Z forward in glTF/Babylon.js) with
polished brown leather dress shoes resting cleanly at z = 0.

Exported named TransformNode pivots & sockets:
  - TorsoPivot     : Root body pivot (tailored charcoal-navy suit jacket, crisp white shirt, black tie, belt)
  - HeadPivot      : Child of TorsoPivot (sculpted face, swept dark hair, dark aviator sunglasses, earpiece)
  - ArmLeftPivot   : Child of TorsoPivot (left suit sleeve, white cuff, left hand, +X side)
  - ArmRightPivot  : Child of TorsoPivot (right suit sleeve, white cuff, -X side)
  - WeaponHand     : Child of ArmRightPivot (right gripping hand + weapon attachment socket)
  - LegLeftPivot   : Root hip pivot (left tailored trouser leg & brown dress shoe, +X side)
  - LegRightPivot  : Root hip pivot (right tailored trouser leg & brown dress shoe, -X side)
"""

from __future__ import annotations

import math
from typing import Any

import bmesh
from mathutils import Euler, Matrix, Vector


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_color(hex_str: str) -> tuple[float, float, float]:
    h = hex_str.lstrip("#")
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b))


def make_material(
    bpy: Any,
    name: str,
    hex_str: str,
    *,
    roughness: float = 0.70,
    metallic: float = 0.0,
) -> Any:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        r, g, b = hex_color(hex_str)
        bsdf.inputs["Base Color"].default_value = (r, g, b, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
    return mat


def make_empty(
    bpy: Any,
    name: str,
    location: tuple[float, float, float],
    parent: Any | None = None,
) -> Any:
    obj = bpy.data.objects.new(name, None)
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
    parent: Any | None = None,
) -> Any:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if len(mesh.polygons) > 0:
        mesh.polygons.foreach_set("use_smooth", [False] * len(mesh.polygons))
        mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    if parent is not None:
        obj.parent = parent
    return obj


def merge_tmp(bm: bmesh.types.BMesh, tmp: bmesh.types.BMesh) -> None:
    tmp.verts.index_update()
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
    *,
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
            tmp,
            geom=list(tmp.edges),
            offset=bevel,
            segments=1,
            affect="EDGES",
            clamp_overlap=True,
        )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_cone(
    bm: bmesh.types.BMesh,
    radius1: float,
    radius2: float,
    depth: float,
    *,
    segments: int = 8,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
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
    xform = (
        Matrix.Translation(Vector(loc))
        @ Euler(rot, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
    )
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_ellipsoid(
    bm: bmesh.types.BMesh,
    radii: tuple[float, float, float],
    *,
    segments: int = 10,
    rings: int = 7,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=segments, v_segments=rings, radius=1.0)
    xform = (
        Matrix.Translation(Vector(loc))
        @ Euler(rot, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((radii[0], radii[1], radii[2], 1.0))
    )
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_lofted_tube(
    bm: bmesh.types.BMesh,
    rings: list[tuple[float, float, float, float, float]],
    *,
    segments: int = 10,
    cap_bottom: bool = True,
    cap_top: bool = True,
) -> None:
    tmp = bmesh.new()
    vert_rings: list[list[Any]] = []
    for cx, cy, cz, rx, ry in rings:
        ring: list[Any] = []
        for i in range(segments):
            ang = (2.0 * math.pi * i) / segments
            ring.append(tmp.verts.new((cx + math.cos(ang) * rx, cy + math.sin(ang) * ry, cz)))
        vert_rings.append(ring)

    for idx in range(len(vert_rings) - 1):
        ra = vert_rings[idx]
        rb = vert_rings[idx + 1]
        for i in range(segments):
            ni = (i + 1) % segments
            tmp.faces.new([ra[i], ra[ni], rb[ni], rb[i]])

    if cap_bottom and vert_rings:
        c = rings[0]
        c_bot = tmp.verts.new((c[0], c[1], c[2]))
        ra = vert_rings[0]
        for i in range(segments):
            ni = (i + 1) % segments
            tmp.faces.new([ra[ni], ra[i], c_bot])

    if cap_top and vert_rings:
        c = rings[-1]
        c_top = tmp.verts.new((c[0], c[1], c[2]))
        rn = vert_rings[-1]
        for i in range(segments):
            ni = (i + 1) % segments
            tmp.faces.new([rn[i], rn[ni], c_top])

    merge_tmp(bm, tmp)


def add_lowpoly_agent_head(bm: bmesh.types.BMesh, center_z: float) -> None:
    """Crisp faceted stylized human head facing -Y with jawline, nose, and brow."""
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=12, v_segments=9, radius=1.0)
    rx, ry, rz = 0.098, 0.112, 0.128
    for v in tmp.verts:
        nx, ny, nz = v.co.x, v.co.y, v.co.z
        x = nx * rx
        y = ny * ry
        z = nz * rz

        # Taper sharp square Agent jaw & chin
        if nz < 0.0:
            jaw_t = min(1.0, -nz)
            x *= 1.0 - 0.30 * (jaw_t**1.35)
            if ny < 0.05:
                front_l = max(0.0, min(1.0, (-ny + 0.05) / 0.55))
                chin = math.exp(-((nx / 0.38) ** 2 + ((nz + 0.78) / 0.24) ** 2))
                y -= 0.018 * chin * front_l

        # Strong masculine brow ridge & defined straight nose
        if ny < 0.1:
            front_m = max(0.0, min(1.0, (-ny + 0.1) / 0.45))
            brow = math.exp(-((nx / 0.65) ** 2 + ((nz - 0.22) / 0.14) ** 2))
            nose = math.exp(-((nx / 0.16) ** 2 + ((nz + 0.08) / 0.20) ** 2))
            y -= (0.012 * brow + 0.024 * nose) * front_m

        v.co.x = x
        v.co.y = y
        v.co.z = z + center_z

    merge_tmp(bm, tmp)

    # Sculpted ears
    for sx in (-1.0, 1.0):
        add_ellipsoid(
            bm,
            (0.014, 0.020, 0.032),
            segments=6,
            rings=5,
            loc=(sx * 0.098, 0.008, center_z - 0.005),
            rot=(0.0, sx * 0.14, sx * -0.12),
        )


def build_model(bpy: Any, _params: dict[str, Any]) -> None:
    """Build tall articulated Men-in-Black Agent (~1.85m tall, shoes flush at z = 0)."""
    mat_suit = make_material(bpy, "AgentSuitNavy", "#1c2230", roughness=0.72)
    mat_trim = make_material(bpy, "AgentSuitTrim", "#0e1118", roughness=0.62)
    mat_shirt = make_material(bpy, "AgentShirtWhite", "#f4f7fc", roughness=0.60)
    mat_skin = make_material(bpy, "AgentSkin", "#e6b79a", roughness=0.60)
    mat_hair = make_material(bpy, "AgentHairDark", "#281a12", roughness=0.74)
    mat_shades = make_material(bpy, "AgentAviatorLenses", "#090c12", roughness=0.08, metallic=0.35)
    mat_shoes = make_material(bpy, "AgentDressShoes", "#542d17", roughness=0.36, metallic=0.05)
    mat_metal = make_material(bpy, "AgentSilverTrim", "#c8d0dc", roughness=0.20, metallic=0.90)

    # ------------------------------------------------------------------
    # Named Articulation Pivots (Exact names required by plan.md)
    # ------------------------------------------------------------------
    torso_pivot = make_empty(bpy, "TorsoPivot", (0.0, 0.0, 0.94))
    head_pivot = make_empty(bpy, "HeadPivot", (0.0, 0.0, 0.56), parent=torso_pivot)
    arm_left_pivot = make_empty(bpy, "ArmLeftPivot", (0.245, 0.0, 0.48), parent=torso_pivot)
    arm_right_pivot = make_empty(bpy, "ArmRightPivot", (-0.245, 0.0, 0.48), parent=torso_pivot)
    weapon_hand = make_empty(bpy, "WeaponHand", (0.0, -0.055, -0.545), parent=arm_right_pivot)
    leg_left_pivot = make_empty(bpy, "LegLeftPivot", (0.105, 0.0, 0.92))
    leg_right_pivot = make_empty(bpy, "LegRightPivot", (-0.105, 0.0, 0.92))

    # ------------------------------------------------------------------
    # 1. Tailored Suit Jacket, Crisp White Shirt, Tie & Belt (TorsoPivot)
    # ------------------------------------------------------------------
    bm_jacket = bmesh.new()
    # Sleek V-tapered suit coat from hips (-0.14 local = 0.80 world) to shoulders (+0.53 local = 1.47 world)
    add_lofted_tube(
        bm_jacket,
        [
            (0.0, 0.008, -0.140, 0.192, 0.122),  # Tailored jacket hem over hips
            (0.0, 0.004, -0.035, 0.175, 0.114),  # Hip taper
            (0.0, 0.000, 0.075, 0.164, 0.108),   # Fitted waist
            (0.0, -0.004, 0.240, 0.198, 0.124),  # Ribcage/chest
            (0.0, -0.004, 0.415, 0.226, 0.132),  # Upper chest
            (0.0, 0.000, 0.515, 0.238, 0.122),   # Broad structured suit shoulders
            (0.0, 0.004, 0.548, 0.142, 0.092),   # Jacket collar base
        ],
        segments=10,
    )
    # Crisp padded shoulder caps
    for sx in (-1.0, 1.0):
        add_ellipsoid(
            bm_jacket,
            (0.068, 0.088, 0.058),
            segments=8,
            rings=5,
            loc=(sx * 0.215, 0.0, 0.485),
        )
    new_mesh_object(bpy, "AgentSuitJacket", bm_jacket, mat_suit, parent=torso_pivot)

    # Crisp white shirt V-front & folded dress collar (prominently readable from 10-foot TV distance!)
    bm_shirt = bmesh.new()
    # V-front white shirt panel sitting cleanly proud on the upper chest (-Y)
    v_top_l = bm_shirt.verts.new((0.092, -0.118, 0.535))
    v_top_r = bm_shirt.verts.new((-0.092, -0.118, 0.535))
    v_mid_l = bm_shirt.verts.new((0.078, -0.142, 0.415))
    v_mid_r = bm_shirt.verts.new((-0.078, -0.142, 0.415))
    v_bot = bm_shirt.verts.new((0.0, -0.136, 0.235))
    v_back_l = bm_shirt.verts.new((0.082, -0.075, 0.535))
    v_back_r = bm_shirt.verts.new((-0.082, -0.075, 0.535))
    v_back_b = bm_shirt.verts.new((0.0, -0.092, 0.245))
    bm_shirt.faces.new([v_top_r, v_top_l, v_mid_l, v_mid_r])
    bm_shirt.faces.new([v_mid_r, v_mid_l, v_bot])
    bm_shirt.faces.new([v_top_l, v_back_l, v_back_b, v_bot, v_mid_l])
    bm_shirt.faces.new([v_back_r, v_top_r, v_mid_r, v_bot, v_back_b])
    bm_shirt.faces.new([v_back_l, v_top_l, v_top_r, v_back_r])
    # Crisp folded white shirt collar wrapping neck
    add_cone(bm_shirt, 0.076, 0.072, 0.056, segments=10, loc=(0.0, -0.005, 0.560))
    new_mesh_object(bpy, "AgentWhiteShirt", bm_shirt, mat_shirt, parent=torso_pivot)

    # Dark jacket lapels framing the V-shirt, slim black tie & suit buttons
    bm_trim = bmesh.new()
    # Slim black tie knot + narrow vertical blade cleanly centered over the white V-shirt
    add_box(bm_trim, (0.030, 0.018, 0.032), loc=(0.0, -0.128, 0.525), rot=(0.14, 0.0, 0.0))
    add_box(bm_trim, (0.022, 0.012, 0.235), loc=(0.0, -0.147, 0.392), rot=(-0.03, 0.0, 0.0))
    # Pointed tie tip
    add_cone(
        bm_trim,
        0.015,
        0.002,
        0.034,
        segments=4,
        loc=(0.0, -0.144, 0.260),
        rot=(math.pi, 0.0, math.pi / 4.0),
    )
    # Sculpted notched jacket lapels angled cleanly along the outer V edges (never covering the white V!)
    for sx in (-1.0, 1.0):
        add_box(
            bm_trim,
            (0.034, 0.016, 0.295),
            loc=(sx * 0.086, -0.132, 0.388),
            rot=(0.02, sx * 0.29, sx * 0.14),
        )
    # Two suit buttons on lower front
    for bz in (0.190, 0.108):
        add_cone(bm_trim, 0.011, 0.011, 0.010, segments=8, loc=(0.0, -0.124, bz), rot=(math.pi / 2, 0.0, 0.0))
    new_mesh_object(bpy, "AgentSuitTrimTie", bm_trim, mat_trim, parent=torso_pivot)

    # Silver tie clip & subtle front belt buckle peek
    bm_metal_torso = bmesh.new()
    add_box(bm_metal_torso, (0.028, 0.008, 0.007), loc=(0.0, -0.154, 0.388))
    add_box(bm_metal_torso, (0.044, 0.012, 0.030), loc=(0.0, -0.114, -0.025))
    new_mesh_object(bpy, "AgentMetalAccents", bm_metal_torso, mat_metal, parent=torso_pivot)

    # ------------------------------------------------------------------
    # 2. Head, Swept Hair & Iconic Dark Aviator Sunglasses (HeadPivot)
    # ------------------------------------------------------------------
    # HeadPivot is at world z = 1.50; top of hair reaches ~1.85m (local z = +0.35)
    bm_head = bmesh.new()
    # Neck
    add_cone(bm_head, 0.062, 0.056, 0.095, segments=8, loc=(0.0, -0.004, 0.055))
    # Faceted stylized head (center at local z = 0.205 -> chin ~0.08, crown ~0.33)
    add_lowpoly_agent_head(bm_head, center_z=0.205)
    new_mesh_object(bpy, "AgentHead", bm_head, mat_skin, parent=head_pivot)

    # Swept-back dark espresso-brown Agent hair (matching ref 02!)
    bm_hair = bmesh.new()
    # Main hair cap over back & crown
    add_ellipsoid(
        bm_hair,
        (0.105, 0.118, 0.092),
        segments=10,
        rings=6,
        loc=(0.0, 0.014, 0.268),
        rot=(-0.18, 0.0, 0.0),
    )
    # Stylish swept-up front pompadour wave (reaches local z ~0.35 -> world 1.85m!)
    add_box(
        bm_hair,
        (0.168, 0.120, 0.064),
        loc=(0.008, -0.030, 0.314),
        rot=(-0.22, -0.06, 0.05),
        bevel=0.018,
    )
    # Clean sideburn & temple sweeps
    for sx in (-1.0, 1.0):
        add_box(
            bm_hair,
            (0.024, 0.092, 0.088),
            loc=(sx * 0.094, 0.016, 0.238),
            rot=(0.0, sx * 0.08, 0.0),
            bevel=0.005,
        )
    # Tapered back neckline hair
    add_box(bm_hair, (0.145, 0.055, 0.098), loc=(0.0, 0.086, 0.195), rot=(0.12, 0.0, 0.0), bevel=0.010)
    new_mesh_object(bpy, "AgentHair", bm_hair, mat_hair, parent=head_pivot)

    # Iconic glossy black Men-in-Black aviator sunglasses!
    bm_shades = bmesh.new()
    for sx in (-1.0, 1.0):
        # Angled teardrop aviator lens
        add_box(
            bm_shades,
            (0.064, 0.014, 0.046),
            loc=(sx * 0.044, -0.114, 0.214),
            rot=(0.06, sx * -0.08, sx * -0.12),
            bevel=0.006,
        )
        # Temple arms wrapping back to ears
        add_box(
            bm_shades,
            (0.010, 0.125, 0.012),
            loc=(sx * 0.092, -0.052, 0.224),
        )
    new_mesh_object(bpy, "AgentSunglasses", bm_shades, mat_shades, parent=head_pivot)

    # Metallic silver aviator brow-bar, nose bridge & secret-service earpiece!
    bm_shades_frame = bmesh.new()
    # Double aviator nose bridge & top bar
    add_box(bm_shades_frame, (0.140, 0.010, 0.008), loc=(0.0, -0.116, 0.238))
    add_box(bm_shades_frame, (0.036, 0.010, 0.008), loc=(0.0, -0.118, 0.222))
    # Subtle metallic earpiece on left ear
    add_ellipsoid(bm_shades_frame, (0.012, 0.014, 0.016), segments=6, rings=4, loc=(0.105, 0.004, 0.198))
    new_mesh_object(bpy, "AgentShadesFrame", bm_shades_frame, mat_metal, parent=head_pivot)

    # ------------------------------------------------------------------
    # 3. Arms, Cuffs & WeaponHand Socket (ArmLeftPivot / ArmRightPivot)
    # ------------------------------------------------------------------
    for side_name, pivot, sx in (
        ("Left", arm_left_pivot, 1.0),
        ("Right", arm_right_pivot, -1.0),
    ):
        bm_arm = bmesh.new()
        # Tailored upper arm sleeve
        add_lofted_tube(
            bm_arm,
            [
                (sx * 0.012, -0.044, -0.500, 0.046, 0.044),  # Wrist cuff end
                (sx * 0.018, -0.022, -0.300, 0.056, 0.054),  # Elbow
                (sx * 0.010, 0.000, -0.120, 0.064, 0.062),   # Upper bicep
                (0.0, 0.000, 0.015, 0.066, 0.066),           # Shoulder socket
            ],
            segments=8,
        )
        new_mesh_object(bpy, f"AgentArm{side_name}", bm_arm, mat_suit, parent=pivot)

        # Crisp white dress-shirt cuff peeking out of sleeve
        bm_cuff = bmesh.new()
        add_cone(
            bm_cuff,
            0.042,
            0.043,
            0.030,
            segments=8,
            loc=(sx * 0.010, -0.047, -0.512),
            rot=(-0.10, 0.0, 0.0),
        )
        new_mesh_object(bpy, f"AgentCuff{side_name}", bm_cuff, mat_shirt, parent=pivot)

    # Left relaxed hand (child of ArmLeftPivot)
    bm_hand_l = bmesh.new()
    add_box(bm_hand_l, (0.046, 0.066, 0.088), loc=(0.008, -0.052, -0.562), bevel=0.012)
    add_box(bm_hand_l, (0.022, 0.032, 0.048), loc=(-0.018, -0.072, -0.556), rot=(0.25, 0.0, 0.25), bevel=0.006)
    new_mesh_object(bpy, "AgentHandLeft", bm_hand_l, mat_skin, parent=arm_left_pivot)

    # Right gripping hand parented directly under WeaponHand (guarantees WeaponHand survives glTF export!)
    bm_hand_r = bmesh.new()
    # Palm & curled grip fingers centered cleanly around WeaponHand origin (0, 0, 0)
    add_box(bm_hand_r, (0.050, 0.074, 0.078), loc=(-0.004, 0.0, -0.012), bevel=0.012)
    add_box(bm_hand_r, (0.024, 0.046, 0.030), loc=(0.018, -0.024, 0.010), rot=(0.22, 0.0, -0.25), bevel=0.006)
    new_mesh_object(bpy, "AgentHandRight", bm_hand_r, mat_skin, parent=weapon_hand)

    # ------------------------------------------------------------------
    # 4. Tailored Trousers & Brown Leather Dress Shoes (LegLeft/RightPivot, z = 0)
    # ------------------------------------------------------------------
    for side_name, pivot, sx in (
        ("Left", leg_left_pivot, 1.0),
        ("Right", leg_right_pivot, -1.0),
    ):
        bm_leg = bmesh.new()
        # Tapered straight suit trousers from hip (0.0 local = 0.92 world) down to ankle (-0.82 local = 0.10 world)
        add_lofted_tube(
            bm_leg,
            [
                (sx * 0.004, 0.006, -0.825, 0.056, 0.060),  # Trouser hem above shoe
                (sx * 0.006, 0.002, -0.460, 0.074, 0.078),  # Knee
                (sx * 0.004, 0.000, -0.140, 0.094, 0.098),  # Upper thigh
                (0.0, 0.000, 0.025, 0.098, 0.102),          # Hip socket
            ],
            segments=8,
        )
        new_mesh_object(bpy, f"AgentLeg{side_name}", bm_leg, mat_suit, parent=pivot)

        # Polished brown leather oxford dress shoe resting flush at z = 0.0 (local z = -0.92)
        bm_shoe = bmesh.new()
        # Main shoe heel & ankle body (bottom at local z = -0.920 -> world z = 0.0!)
        add_box(
            bm_shoe,
            (0.096, 0.155, 0.088),
            loc=(sx * 0.004, -0.008, -0.876),
            bevel=0.012,
        )
        # Sleek tapered oxford toe box pointing forward (-Y), bottom flush at local z = -0.920
        add_box(
            bm_shoe,
            (0.086, 0.135, 0.054),
            loc=(sx * 0.004, -0.118, -0.893),
            bevel=0.012,
        )
        new_mesh_object(bpy, f"AgentShoe{side_name}", bm_shoe, mat_shoes, parent=pivot)
