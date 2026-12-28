"""Procedural Blender generators for Hellbreaker Infantry & Heavy Bruiser Enemies.

Variants (via params["variant"]):
  - "enemy-imp-stalker"    : 2.05m hunched sinewy Imp Stalker w/ sweeping ivory bone horns & molten maw
  - "enemy-shield-soldier" : 1.85m corrupted phalanx trooper w/ ArmCannon, EnergyTowerShield & MetalArmorShield
  - "enemy-hell-knight"    : 3.05m gorilla-hunched Armored Hell Knight w/ GoldenCrossVisor & rune gauntlets

Coordinate convention (Blender Z-up, -Y forward -> glTF Y-up, +Z forward):
  - pivot="bottom-center": feet planted flush at z=0 in Blender -> y=0 in glTF.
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
    return (
        srgb_to_linear(int(h[0:2], 16) / 255.0),
        srgb_to_linear(int(h[2:4], 16) / 255.0),
        srgb_to_linear(int(h[4:6], 16) / 255.0),
    )


def make_material(
    bpy: Any,
    name: str,
    hex_str: str,
    *,
    roughness: float = 0.72,
    metallic: float = 0.0,
    emission_hex: str | None = None,
    emission_strength: float = 0.0,
) -> Any:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        r, g, b = hex_color(hex_str)
        bsdf.inputs["Base Color"].default_value = (r, g, b, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if emission_hex is not None and emission_strength > 0.0:
            er, eg, eb = hex_color(emission_hex)
            if "Emission Color" in bsdf.inputs:
                bsdf.inputs["Emission Color"].default_value = (er, eg, eb, 1.0)
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def new_mesh_object(
    bpy: Any,
    name: str,
    bm: bmesh.types.BMesh,
    materials: Any,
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
    if isinstance(materials, (list, tuple)):
        for mat in materials:
            obj.data.materials.append(mat)
    else:
        obj.data.materials.append(materials)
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


def add_box(
    bm: bmesh.types.BMesh,
    size: tuple[float, float, float],
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
    mat_index: int = 0,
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
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_blob(
    bm: bmesh.types.BMesh,
    loc: tuple[float, float, float],
    scale: tuple[float, float, float],
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    subdivisions: int = 2,
    mat_index: int = 0,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivisions, radius=1.0)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0)), verts=tmp.verts
    )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_cylinder_between(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float | None = None,
    segments: int = 8,
    mat_index: int = 0,
) -> None:
    v0 = Vector(p0)
    v1 = Vector(p1)
    delta = v1 - v0
    length = delta.length
    if length < 1e-5:
        return
    mid = (v0 + v1) * 0.5
    quat = delta.normalized().to_track_quat("Z", "Y")
    tmp = bmesh.new()
    bmesh.ops.create_cone(
        tmp,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=r0,
        radius2=r0 if r1 is None else r1,
        depth=length,
    )
    xform = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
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


def add_curved_horn(
    bm: bmesh.types.BMesh,
    points: list[tuple[float, float, float]],
    radii: list[float],
    segments: int = 6,
    mat_index: int = 0,
) -> None:
    for i in range(len(points) - 1):
        add_cylinder_between(bm, points[i], points[i + 1], radii[i], radii[i + 1], segments, mat_index)


# ---------------------------------------------------------------------------
# 1. enemy-imp-stalker (ref-07!)
# ---------------------------------------------------------------------------
def build_enemy_imp_stalker(bpy: Any) -> None:
    mat_hide = make_material(bpy, "ImpCharcoalHide", "#4E372D", roughness=0.78, metallic=0.0)
    mat_chitin = make_material(bpy, "ImpRibbedChitin", "#785848", roughness=0.72, metallic=0.0)
    mat_bone = make_material(bpy, "ImpBoneHorns", "#B8A488", roughness=0.68, metallic=0.0)
    mat_maw = make_material(
        bpy,
        "ImpMoltenMaw",
        "#FF7A29",
        roughness=0.25,
        metallic=0.0,
        emission_hex="#FF7A29",
        emission_strength=2.8,
    )
    mat_ember = make_material(
        bpy,
        "ImpEmberClaw",
        "#FFB84D",
        roughness=0.25,
        metallic=0.0,
        emission_hex="#FFB84D",
        emission_strength=2.4,
    )

    # 1) Torso: hunched muscular V-taper torso with ribbed pectoral & abdominal chitin plates
    bm_torso = bmesh.new()
    # Pelvis & lean waist
    add_blob(bm_torso, (0.0, 0.06, 0.96), (0.20, 0.16, 0.14), subdivisions=1, mat_index=0)
    add_cylinder_between(bm_torso, (0.0, 0.05, 0.98), (0.0, -0.06, 1.46), 0.16, 0.27, 8, mat_index=0)
    # Broad hunched chest & shoulder traps
    add_blob(bm_torso, (0.0, -0.08, 1.48), (0.34, 0.22, 0.24), rot=(0.25, 0.0, 0.0), subdivisions=2, mat_index=0)
    # Ribbed lighter chitin pecs & abs
    for sx in (-0.15, 0.15):
        add_blob(bm_torso, (sx, -0.22, 1.48), (0.14, 0.10, 0.12), subdivisions=1, mat_index=1)
    for row in range(3):
        rz = 1.30 - row * 0.11
        add_box(bm_torso, (0.20 - row * 0.03, 0.09, 0.075), loc=(0.0, -0.17 + row * 0.03, rz), bevel=0.015, mat_index=1)
    # Dorsal spine ridge
    for k in range(5):
        sz = 1.12 + k * 0.10
        add_cone(
            bm_torso,
            0.035,
            0.005,
            0.10,
            segments=4,
            loc=(0.0, 0.14 - k * 0.015, sz),
            rot=(-1.2, 0.0, 0.0),
            mat_index=1,
        )
    new_mesh_object(bpy, "Torso", bm_torso, [mat_hide, mat_chitin])

    # 2) BoneHorns: iconic sweeping curved ivory shoulder & clavicle spikes (ref-07!)
    bm_horns = bmesh.new()
    for s in (-1.0, 1.0):
        # Sweeping outer shoulder horn
        add_curved_horn(
            bm_horns,
            [
                (s * 0.30, -0.04, 1.58),
                (s * 0.48, -0.08, 1.66),
                (s * 0.62, -0.14, 1.80),
                (s * 0.68, -0.18, 1.94),
            ],
            [0.052, 0.038, 0.022, 0.005],
            segments=6,
        )
        # Secondary clavicle spike
        add_curved_horn(
            bm_horns,
            [
                (s * 0.24, -0.14, 1.56),
                (s * 0.36, -0.22, 1.66),
                (s * 0.43, -0.28, 1.76),
            ],
            [0.036, 0.022, 0.004],
            segments=5,
        )
        # Knee bone spurs
        add_cone(
            bm_horns,
            0.032,
            0.004,
            0.14,
            segments=5,
            loc=(s * 0.22, -0.18, 0.60),
            rot=(math.radians(65), 0.0, 0.0),
        )
    new_mesh_object(bpy, "BoneHorns", bm_horns, mat_bone)

    # 3) HeadMaw: hunched reptilian skull with blazing molten-orange eyes & furnace throat
    bm_head = bmesh.new()
    add_cylinder_between(bm_head, (0.0, -0.08, 1.56), (0.0, -0.20, 1.72), 0.11, 0.095, 8, mat_index=0)
    # Cranium & heavy brow
    add_blob(bm_head, (0.0, -0.22, 1.80), (0.145, 0.175, 0.155), subdivisions=2, mat_index=0)
    add_box(bm_head, (0.22, 0.12, 0.065), loc=(0.0, -0.32, 1.84), bevel=0.014, mat_index=1)
    # Dropped roaring lower jaw
    add_box(bm_head, (0.15, 0.16, 0.065), loc=(0.0, -0.30, 1.66), rot=(0.35, 0.0, 0.0), bevel=0.012, mat_index=0)
    # Blazing molten-orange eyes & open furnace mouth
    for sx in (-0.055, 0.055):
        add_box(bm_head, (0.042, 0.030, 0.022), loc=(sx, -0.375, 1.815), rot=(0.0, sx * 2.5, 0.0), mat_index=2)
    add_blob(bm_head, (0.0, -0.34, 1.72), (0.068, 0.062, 0.055), subdivisions=1, mat_index=2)
    new_mesh_object(bpy, "HeadMaw", bm_head, [mat_hide, mat_chitin, mat_maw])

    # 4) ArmLeft & ArmRight (right arm carries glowing ember claw fist!)
    for name, s, has_ember in [("ArmLeft", -1.0, False), ("ArmRight", 1.0, True)]:
        bm_arm = bmesh.new()
        sh = (s * 0.34, -0.06, 1.50)
        el = (s * 0.48, -0.02, 1.16)
        wr = (s * 0.44, -0.24, 0.86)
        add_blob(bm_arm, sh, (0.12, 0.11, 0.11), subdivisions=1, mat_index=0)
        add_cylinder_between(bm_arm, sh, el, 0.095, 0.072, 8, mat_index=0)
        add_cylinder_between(bm_arm, el, wr, 0.074, 0.058, 8, mat_index=0)
        # Clawed hand
        add_blob(bm_arm, wr, (0.078, 0.088, 0.072), subdivisions=1, mat_index=0)
        for ci, ox in enumerate((-0.038, 0.0, 0.038)):
            c_base = (wr[0] + ox, wr[1] - 0.04, wr[2] - 0.03)
            c_tip = (wr[0] + ox * 1.25, wr[1] - 0.13, wr[2] - 0.13)
            add_cylinder_between(
                bm_arm, c_base, c_tip, 0.018, 0.003, 5, mat_index=2 if has_ember else 1
            )
        if has_ember:
            add_blob(
                bm_arm,
                (wr[0], wr[1] - 0.07, wr[2] - 0.04),
                (0.062, 0.062, 0.062),
                subdivisions=1,
                mat_index=2,
            )
            new_mesh_object(bpy, name, bm_arm, [mat_hide, mat_bone, mat_ember])
        else:
            new_mesh_object(bpy, name, bm_arm, [mat_hide, mat_bone])

    # 5) Legs: digitigrade crouched legs grounded flush at z = 0
    bm_legs = bmesh.new()
    for s in (-1.0, 1.0):
        hip = (s * 0.18, 0.06, 0.94)
        knee = (s * 0.22, -0.10, 0.56)
        ankle = (s * 0.20, 0.12, 0.26)
        foot = (s * 0.20, -0.04, 0.05)
        add_cylinder_between(bm_legs, hip, knee, 0.125, 0.092, 8, mat_index=0)
        add_cylinder_between(bm_legs, knee, ankle, 0.088, 0.062, 8, mat_index=0)
        add_cylinder_between(bm_legs, ankle, foot, 0.058, 0.052, 8, mat_index=0)
        # 3-toed clawed foot flush on z = 0
        add_box(bm_legs, (0.14, 0.18, 0.06), loc=(s * 0.20, -0.05, 0.03), bevel=0.01, mat_index=0)
        for ox in (-0.045, 0.0, 0.045):
            add_cylinder_between(
                bm_legs,
                (s * 0.20 + ox, -0.12, 0.035),
                (s * 0.20 + ox * 1.3, -0.24, 0.012),
                0.020,
                0.004,
                5,
                mat_index=1,
            )
    new_mesh_object(bpy, "Legs", bm_legs, [mat_hide, mat_bone])


# ---------------------------------------------------------------------------
# 2. enemy-shield-soldier (ref-06!)
# ---------------------------------------------------------------------------
def build_enemy_shield_soldier(bpy: Any) -> None:
    mat_flesh = make_material(bpy, "SoldierMutantFlesh", "#66605E", roughness=0.74, metallic=0.0)
    mat_armor = make_material(bpy, "SoldierIronArmor", "#2E3236", roughness=0.38, metallic=0.82)
    mat_cannon = make_material(bpy, "SoldierCannonIron", "#262A2E", roughness=0.36, metallic=0.84)
    mat_crimson = make_material(
        bpy,
        "SoldierCrimsonEmitter",
        "#FF3B24",
        roughness=0.22,
        metallic=0.10,
        emission_hex="#FF3B24",
        emission_strength=2.6,
    )
    mat_energy = make_material(
        bpy,
        "SoldierAmberEnergy",
        "#FF6A1A",
        roughness=0.20,
        metallic=0.10,
        emission_hex="#FF6A1A",
        emission_strength=2.5,
    )
    mat_metal_shield = make_material(bpy, "SoldierMetalPlate", "#4A5056", roughness=0.34, metallic=0.88)
    mat_steel = make_material(bpy, "SoldierSteelSpikes", "#8C949C", roughness=0.24, metallic=0.92)

    # 1) SoldierBody: wide-stance mutated armored trooper with spiked pauldrons & horned helm
    bm_body = bmesh.new()
    # Heavy planted combat boots & armored greaves
    for s in (-1.0, 1.0):
        add_box(bm_body, (0.17, 0.28, 0.11), loc=(s * 0.22, -0.04, 0.055), bevel=0.015, mat_index=1)
        add_cylinder_between(bm_body, (s * 0.22, 0.0, 0.10), (s * 0.21, -0.02, 0.52), 0.105, 0.115, 8, 1)
        add_cylinder_between(bm_body, (s * 0.21, -0.02, 0.50), (s * 0.17, 0.02, 0.92), 0.115, 0.125, 8, 0)
    # Waist armor kilt & scarred pale torso
    add_box(bm_body, (0.42, 0.26, 0.22), loc=(0.0, 0.01, 0.94), bevel=0.02, mat_index=1)
    add_blob(bm_body, (0.0, -0.02, 1.28), (0.31, 0.21, 0.28), subdivisions=2, mat_index=0)
    # Iron chest harness straps
    add_box(bm_body, (0.46, 0.34, 0.14), loc=(0.0, -0.02, 1.38), bevel=0.018, mat_index=1)
    # Spiked dark iron pauldrons
    for s in (-1.0, 1.0):
        add_blob(bm_body, (s * 0.38, -0.02, 1.46), (0.17, 0.16, 0.14), subdivisions=1, mat_index=1)
        for ang in (-0.35, 0.15):
            add_cone(
                bm_body,
                0.024,
                0.004,
                0.12,
                segments=5,
                loc=(s * 0.49, -0.02, 1.52 + ang * 0.12),
                rot=(0.0, s * (1.2 - ang), 0.0),
                mat_index=2,
            )
    # Left shield-holding arm + right upper arm
    add_cylinder_between(bm_body, (-0.38, -0.02, 1.42), (-0.42, -0.18, 1.12), 0.088, 0.078, 8, 0)
    add_cylinder_between(bm_body, (-0.42, -0.18, 1.12), (-0.30, -0.40, 1.08), 0.076, 0.070, 8, 1)
    add_cylinder_between(bm_body, (0.38, -0.02, 1.42), (0.44, -0.12, 1.14), 0.092, 0.082, 8, 0)
    # Horned steel war-helm & glowing crimson eyes
    add_blob(bm_body, (0.0, -0.05, 1.68), (0.15, 0.16, 0.16), subdivisions=2, mat_index=1)
    add_box(bm_body, (0.20, 0.14, 0.08), loc=(0.0, -0.12, 1.62), bevel=0.012, mat_index=0)
    for s in (-1.0, 1.0):
        add_cone(
            bm_body,
            0.028,
            0.004,
            0.16,
            segments=5,
            loc=(s * 0.14, -0.04, 1.79),
            rot=(0.15, s * 0.55, 0.0),
            mat_index=2,
        )
        add_box(bm_body, (0.036, 0.020, 0.018), loc=(s * 0.052, -0.195, 1.685), mat_index=3)
    new_mesh_object(bpy, "SoldierBody", bm_body, [mat_flesh, mat_armor, mat_steel, mat_crimson])

    # 2) ArmCannon: bulky right-forearm iron plasma blaster with crimson muzzle emitter
    bm_can = bmesh.new()
    add_box(bm_can, (0.16, 0.44, 0.17), loc=(0.45, -0.34, 1.10), bevel=0.016, mat_index=0)
    add_cylinder_between(bm_can, (0.45, -0.50, 1.10), (0.45, -0.66, 1.10), 0.055, 0.048, 10, 0)
    add_cylinder_between(bm_can, (0.45, -0.58, 1.10), (0.45, -0.68, 1.10), 0.036, 0.032, 10, 1)
    # Side glowing heat slits
    add_box(bm_can, (0.172, 0.16, 0.026), loc=(0.45, -0.36, 1.14), mat_index=1)
    new_mesh_object(bpy, "ArmCannon", bm_can, [mat_cannon, mat_crimson])

    # 3) EnergyTowerShield: 1.35m x 0.72m beveled notched tall riot shield with glowing amber energy pane
    bm_esh = bmesh.new()
    sh_x, sh_y, sh_z = -0.24, -0.52, 0.94
    # Notched outer iron frame (top, bottom, left, right rails)
    add_box(bm_esh, (0.72, 0.055, 0.11), loc=(sh_x, sh_y, sh_z + 0.62), bevel=0.008, mat_index=0)
    add_box(bm_esh, (0.64, 0.055, 0.11), loc=(sh_x, sh_y, sh_z - 0.62), bevel=0.008, mat_index=0)
    add_box(bm_esh, (0.10, 0.058, 1.32), loc=(sh_x - 0.31, sh_y, sh_z), bevel=0.008, mat_index=0)
    add_box(bm_esh, (0.10, 0.058, 1.32), loc=(sh_x + 0.31, sh_y, sh_z), bevel=0.008, mat_index=0)
    # Horizontal iron cross-ribs
    add_box(bm_esh, (0.66, 0.064, 0.065), loc=(sh_x, sh_y, sh_z + 0.22), bevel=0.006, mat_index=0)
    add_box(bm_esh, (0.66, 0.064, 0.065), loc=(sh_x, sh_y, sh_z - 0.22), bevel=0.006, mat_index=0)
    # Glowing amber-orange energy pane inset cleanly on front face (y = sh_y - 0.014)
    add_box(bm_esh, (0.54, 0.024, 1.16), loc=(sh_x, sh_y - 0.014, sh_z), bevel=0.004, mat_index=1)
    new_mesh_object(bpy, "EnergyTowerShield", bm_esh, [mat_armor, mat_energy])

    # 4) MetalArmorShield: toggleable heavy-iron armored plate seated flush behind energy face (zero z-fight!)
    bm_msh = bmesh.new()
    add_box(bm_msh, (0.56, 0.026, 1.18), loc=(sh_x, sh_y + 0.016, sh_z), bevel=0.005, mat_index=0)
    # Heavy vertical center ridge & rivets on rear/plate
    add_box(bm_msh, (0.095, 0.036, 1.12), loc=(sh_x, sh_y + 0.024, sh_z), bevel=0.006, mat_index=1)
    new_mesh_object(bpy, "MetalArmorShield", bm_msh, [mat_metal_shield, mat_steel])


# ---------------------------------------------------------------------------
# 3. enemy-hell-knight (ref-06!)
# ---------------------------------------------------------------------------
def build_enemy_hell_knight(bpy: Any) -> None:
    mat_iron = make_material(bpy, "KnightDarkIron", "#2B2626", roughness=0.38, metallic=0.82)
    mat_cuirass = make_material(bpy, "KnightCuirassIron", "#3C302C", roughness=0.42, metallic=0.78)
    mat_blood = make_material(bpy, "KnightBloodWear", "#5E221C", roughness=0.52, metallic=0.35)
    mat_visor = make_material(
        bpy,
        "KnightGoldCrossVisor",
        "#FFD166",
        roughness=0.18,
        metallic=0.10,
        emission_hex="#FFD166",
        emission_strength=3.4,
    )
    mat_runes = make_material(
        bpy,
        "KnightGoldRunes",
        "#FFB84D",
        roughness=0.22,
        metallic=0.10,
        emission_hex="#FFB84D",
        emission_strength=2.5,
    )
    mat_claw = make_material(bpy, "KnightDemonClaw", "#5C433E", roughness=0.74, metallic=0.0)
    mat_spike = make_material(bpy, "KnightSteelSpikes", "#828A90", roughness=0.26, metallic=0.90)

    # 1) DomeHelm: rounded dark-iron spiked helmet with exposed fanged roaring lower jaw
    bm_helm = bmesh.new()
    add_blob(bm_helm, (0.0, -0.34, 2.52), (0.34, 0.36, 0.36), subdivisions=2, mat_index=0)
    # Armored brow cowl & side cheek plates
    add_box(bm_helm, (0.64, 0.42, 0.34), loc=(0.0, -0.36, 2.58), bevel=0.06, mat_index=0)
    # Exposed fanged demon jaw beneath helmet
    add_box(bm_helm, (0.34, 0.28, 0.18), loc=(0.0, -0.52, 2.26), rot=(0.22, 0.0, 0.0), bevel=0.03, mat_index=1)
    # Fangs
    for fx in (-0.09, -0.03, 0.03, 0.09):
        add_cone(bm_helm, 0.020, 0.004, 0.08, segments=4, loc=(fx, -0.64, 2.32), rot=(math.pi, 0.0, 0.0), mat_index=2)
    # Helmet crown spikes
    for ang in (-0.6, -0.2, 0.2, 0.6):
        add_cone(
            bm_helm,
            0.036,
            0.005,
            0.18,
            segments=5,
            loc=(math.sin(ang) * 0.28, -0.32, 2.86),
            rot=(0.0, ang * 0.8, 0.0),
            mat_index=2,
        )
    new_mesh_object(bpy, "DomeHelm", bm_helm, [mat_iron, mat_claw, mat_spike])

    # 2) GoldenCrossVisor: iconic bright glowing golden vertical cross dead-center on brow (ref-06!)
    bm_vis = bmesh.new()
    # Vertical cross shaft
    add_box(bm_vis, (0.048, 0.06, 0.32), loc=(0.0, -0.665, 2.56), bevel=0.005)
    # Horizontal cross bar (slightly above center)
    add_box(bm_vis, (0.24, 0.06, 0.046), loc=(0.0, -0.665, 2.60), bevel=0.005)
    new_mesh_object(bpy, "GoldenCrossVisor", bm_vis, mat_visor)

    # 3) SpikedCuirass: massive gorilla-hunched chestplate, huge spiked pauldrons & armored legs
    bm_cui = bmesh.new()
    # Massive hunched upper back & chest
    add_blob(bm_cui, (0.0, -0.10, 2.18), (0.72, 0.56, 0.58), rot=(0.28, 0.0, 0.0), subdivisions=2, mat_index=0)
    add_box(bm_cui, (1.16, 0.72, 0.78), loc=(0.0, -0.14, 2.08), rot=(0.18, 0.0, 0.0), bevel=0.09, mat_index=0)
    # Blood-streaked chest plates & gorget
    add_box(bm_cui, (0.88, 0.32, 0.48), loc=(0.0, -0.44, 2.12), bevel=0.05, mat_index=1)
    # Muscular armored waist & pelvis
    add_cylinder_between(bm_cui, (0.0, 0.06, 1.32), (0.0, -0.06, 1.78), 0.38, 0.52, 8, mat_index=0)
    # Massive spiked pauldrons (1.95m shoulder span!)
    for s in (-1.0, 1.0):
        add_blob(bm_cui, (s * 0.78, -0.12, 2.38), (0.36, 0.34, 0.30), subdivisions=2, mat_index=0)
        add_blob(bm_cui, (s * 0.78, -0.14, 2.40), (0.32, 0.30, 0.24), subdivisions=1, mat_index=1)
        for sp_ang, sp_z in [(-0.2, 2.66), (0.25, 2.58), (0.65, 2.42)]:
            add_cone(
                bm_cui,
                0.048,
                0.006,
                0.26,
                segments=5,
                loc=(s * (0.98 + sp_ang * 0.14), -0.12, sp_z),
                rot=(0.0, s * (0.65 + sp_ang), 0.0),
                mat_index=2,
            )
    # Heavy planted armored legs + greaves flush on z = 0
    for s in (-1.0, 1.0):
        hip = (s * 0.36, 0.06, 1.34)
        knee = (s * 0.44, -0.16, 0.76)
        ankle = (s * 0.40, 0.02, 0.18)
        add_cylinder_between(bm_cui, hip, knee, 0.25, 0.20, 8, mat_index=1)
        add_cylinder_between(bm_cui, knee, ankle, 0.21, 0.18, 8, mat_index=0)
        # Knee plate & spikes
        add_box(bm_cui, (0.28, 0.22, 0.26), loc=(s * 0.44, -0.28, 0.76), bevel=0.03, mat_index=0)
        # Heavy clawed iron boots flush on z = 0
        add_box(bm_cui, (0.34, 0.48, 0.18), loc=(s * 0.40, -0.06, 0.09), bevel=0.025, mat_index=0)
    new_mesh_object(bpy, "SpikedCuirass", bm_cui, [mat_cuirass, mat_blood, mat_spike])

    # 4) ArmLeft & ArmRight (oversized armored bracers)
    for name, s in [("ArmLeft", -1.0), ("ArmRight", 1.0)]:
        bm_arm = bmesh.new()
        sh = (s * 0.78, -0.10, 2.24)
        el = (s * 0.94, 0.02, 1.66)
        wr = (s * 0.86, -0.34, 1.24)
        add_cylinder_between(bm_arm, sh, el, 0.22, 0.18, 8, mat_index=0)
        add_cylinder_between(bm_arm, el, wr, 0.23, 0.20, 8, mat_index=1)
        # Spiked elbow & bracer fins
        add_cone(
            bm_arm,
            0.05,
            0.006,
            0.22,
            segments=5,
            loc=(s * 1.04, 0.12, 1.66),
            rot=(-0.6, s * 0.8, 0.0),
            mat_index=2,
        )
        new_mesh_object(bpy, name, bm_arm, [mat_claw, mat_iron, mat_spike])

    # 5) RuneGauntlets: glowing golden Hell runes etched on gauntlets & greaves (ref-06!)
    bm_runes = bmesh.new()
    for s in (-1.0, 1.0):
        # Forearm gauntlet rune strips
        for k in range(3):
            add_box(
                bm_runes,
                (0.06, 0.14, 0.035),
                loc=(s * 0.98, -0.18 - k * 0.07, 1.48 - k * 0.09),
                rot=(0.45, 0.0, s * 0.2),
            )
        # Greave glowing rune bars
        for k in range(3):
            add_box(
                bm_runes,
                (0.14, 0.04, 0.035),
                loc=(s * 0.42, -0.22, 0.56 - k * 0.11),
            )
    new_mesh_object(bpy, "RuneGauntlets", bm_runes, mat_runes)

    # 6) ClawHands: massive 3-fingered crimson-grey demon claws
    bm_claws = bmesh.new()
    for s in (-1.0, 1.0):
        wrist = Vector((s * 0.84, -0.38, 1.18))
        add_blob(bm_claws, tuple(wrist), (0.17, 0.19, 0.15), subdivisions=1, mat_index=0)
        for ci, ox in enumerate((-0.09, 0.0, 0.09)):
            p0 = wrist + Vector((ox, -0.12, -0.05))
            p1 = wrist + Vector((ox * 1.1, -0.28, -0.22))
            p2 = wrist + Vector((ox * 1.0, -0.22, -0.40))
            add_cylinder_between(bm_claws, tuple(p0), tuple(p1), 0.048, 0.036, 6, mat_index=0)
            add_cylinder_between(bm_claws, tuple(p1), tuple(p2), 0.036, 0.008, 5, mat_index=1)
    new_mesh_object(bpy, "ClawHands", bm_claws, [mat_claw, mat_spike])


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
