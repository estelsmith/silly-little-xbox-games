"""Procedural Blender generators for Hellbreaker Heavy Artillery, Boss & Colossal Titans.

Variants (via params["variant"]):
  - "enemy-mancubus"    : 3.25m bloated olive-grey Mancubus w/ BellyFurnace, ShoulderManifold & twin ArmCannons
  - "enemy-vagary-boss" : 4.50m gilded biomechanical arachnid Vagary Champion w/ 4 SpiderLegs & chartreuse AcidSac
  - "enemy-atlan-titan" : 45.0m dueling AtlanMech (cyan chest vents) & HellTitan (molten cracks + jagged war-club)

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
    *,
    smooth: bool = False,
) -> Any:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if len(mesh.polygons) > 0:
        mesh.polygons.foreach_set("use_smooth", [smooth] * len(mesh.polygons))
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
    segments: int = 10,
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
# 1. enemy-mancubus (ref-09!)
# ---------------------------------------------------------------------------
def build_enemy_mancubus(bpy: Any) -> None:
    mat_flesh = make_material(bpy, "MancubusOliveFlesh", "#8C917D", roughness=0.80, metallic=0.0)
    mat_shadow_flesh = make_material(bpy, "MancubusMottledHide", "#6F7463", roughness=0.84, metallic=0.0)
    mat_iron = make_material(bpy, "MancubusManifoldIron", "#2E3236", roughness=0.38, metallic=0.84)
    mat_cannon = make_material(bpy, "MancubusBlackIron", "#262A2E", roughness=0.36, metallic=0.86)
    mat_furnace = make_material(
        bpy,
        "MancubusBellyFurnace",
        "#FF8C2B",
        roughness=0.22,
        metallic=0.10,
        emission_hex="#FF9A2E",
        emission_strength=3.2,
    )
    mat_rune = make_material(
        bpy,
        "MancubusCrimsonRune",
        "#FF4E24",
        roughness=0.25,
        metallic=0.10,
        emission_hex="#FF4E24",
        emission_strength=2.4,
    )

    # 1) BloatedTorso: massive pear-shaped pale olive-grey body + deep-set snarling head + 4 belly ports
    bm_torso = bmesh.new()
    # Huge distended lower belly & upper chest mass
    add_blob(bm_torso, (0.0, -0.05, 1.38), (0.94, 0.86, 0.78), subdivisions=2, mat_index=0)
    add_blob(bm_torso, (0.0, 0.02, 2.02), (0.88, 0.74, 0.56), subdivisions=2, mat_index=0)
    # Sagging pectoral rolls & dorsal fatty ridge
    for sx in (-0.42, 0.42):
        add_blob(bm_torso, (sx, -0.56, 1.88), (0.36, 0.24, 0.24), subdivisions=1, mat_index=1)
    # Deep-set snarling bald head nestled between massive shoulders (ref-09!)
    add_blob(bm_torso, (0.0, -0.44, 2.52), (0.32, 0.34, 0.36), subdivisions=2, mat_index=0)
    # Heavy brow ridge, wide gaping maw & dark recessed mouth cavity
    add_box(bm_torso, (0.44, 0.20, 0.12), loc=(0.0, -0.70, 2.60), bevel=0.025, mat_index=1)
    add_box(bm_torso, (0.34, 0.18, 0.24), loc=(0.0, -0.68, 2.38), bevel=0.02, mat_index=2)
    # Glowing crimson eyes
    for sx in (-0.11, 0.11):
        add_box(bm_torso, (0.065, 0.04, 0.032), loc=(sx, -0.78, 2.56), mat_index=3)
    # 4 dark riveted abdominal port rings (ref-09!)
    port_coords = [
        (-0.34, -0.84, 1.44),
        (0.34, -0.84, 1.44),
        (-0.22, -0.89, 1.24),
        (0.22, -0.89, 1.24),
    ]
    for px, py, pz in port_coords:
        add_cone(
            bm_torso,
            0.105,
            0.095,
            0.08,
            segments=10,
            loc=(px, py, pz),
            rot=(math.pi * 0.5, 0.0, 0.0),
            mat_index=2,
        )
    new_mesh_object(bpy, "BloatedTorso", bm_torso, [mat_flesh, mat_shadow_flesh, mat_iron, mat_rune])

    # 2) BellyFurnace: central recessed glowing molten-orange furnace core on abdomen
    bm_fur = bmesh.new()
    # Riveted dark-iron furnace collar
    add_cone(
        bm_fur,
        0.22,
        0.19,
        0.10,
        segments=12,
        loc=(0.0, -0.86, 1.62),
        rot=(math.pi * 0.5, 0.0, 0.0),
        mat_index=0,
    )
    # Blazing molten orange core lens
    add_blob(bm_fur, (0.0, -0.90, 1.62), (0.14, 0.08, 0.14), subdivisions=1, mat_index=1)
    new_mesh_object(bpy, "BellyFurnace", bm_fur, [mat_iron, mat_furnace])

    # 3) ShoulderManifold: colossal corrugated dark-gunmetal dual exhaust pack curving behind shoulders (ref-09!)
    bm_man = bmesh.new()
    # Huge twin horizontal corrugated exhaust cylinders behind neck
    add_cylinder_between(bm_man, (-1.05, 0.24, 2.74), (1.05, 0.24, 2.74), 0.34, 0.34, 14, mat_index=0)
    # Corrugated cooling ribs along the manifold
    for i in range(11):
        rx = -0.92 + i * 0.184
        add_cone(
            bm_man,
            0.39,
            0.39,
            0.045,
            segments=12,
            loc=(rx, 0.24, 2.74),
            rot=(0.0, math.pi * 0.5, 0.0),
            mat_index=0,
        )
    # Twin spiked gothic crown fins on top of exhaust pack
    for sx in (-0.36, 0.36):
        add_cone(
            bm_man,
            0.14,
            0.02,
            0.48,
            segments=4,
            loc=(sx, 0.24, 3.06),
            rot=(0.0, sx * 0.25, math.pi * 0.25),
            mat_index=0,
        )
    # Heavy shoulder carapace plates draping onto deltoids
    for sx in (-0.82, 0.82):
        add_blob(bm_man, (sx, -0.02, 2.30), (0.42, 0.44, 0.22), rot=(0.0, sx * 0.35, 0.0), subdivisions=1, mat_index=0)
        # Side exhaust glow vents
        add_cone(
            bm_man,
            0.22,
            0.18,
            0.08,
            segments=10,
            loc=(sx * 1.32, 0.24, 2.74),
            rot=(0.0, math.pi * 0.5, 0.0),
            mat_index=1,
        )
    new_mesh_object(bpy, "ShoulderManifold", bm_man, [mat_iron, mat_furnace])

    # 4) ArmCannonLeft & ArmCannonRight: massive corrugated black-iron twin flame cannons w/ crimson runes
    for name, s in [("ArmCannonLeft", -1.0), ("ArmCannonRight", 1.0)]:
        bm_arm = bmesh.new()
        sh = (s * 0.96, -0.04, 2.08)
        el = (s * 1.18, -0.18, 1.54)
        tip = (s * 1.14, -0.78, 1.34)
        # Upper fleshy bicep
        add_cylinder_between(bm_arm, sh, el, 0.28, 0.26, 8, mat_index=0)
        # Massive corrugated iron flame cannon casing
        add_cylinder_between(bm_arm, el, tip, 0.30, 0.26, 12, mat_index=1)
        # Corrugated sleeve ribs
        for k in range(4):
            t = 0.22 + k * 0.20
            px = el[0] + (tip[0] - el[0]) * t
            py = el[1] + (tip[1] - el[1]) * t
            pz = el[2] + (tip[2] - el[2]) * t
            add_cone(
                bm_arm,
                0.32,
                0.32,
                0.055,
                segments=10,
                loc=(px, py, pz),
                rot=(math.radians(72), 0.0, 0.0),
                mat_index=1,
            )
        # Triple recessed ember mortar barrels at muzzle
        for ox, oz in [(-0.08, 0.06), (0.08, 0.06), (0.0, -0.08)]:
            add_cylinder_between(
                bm_arm,
                (tip[0] + ox, tip[1] + 0.05, tip[2] + oz),
                (tip[0] + ox, tip[1] - 0.16, tip[2] + oz),
                0.072,
                0.065,
                8,
                mat_index=1,
            )
            add_blob(
                bm_arm,
                (tip[0] + ox, tip[1] - 0.16, tip[2] + oz),
                (0.052, 0.035, 0.052),
                subdivisions=1,
                mat_index=2,
            )
        # Glowing crimson Hell rune etched on outer cannon shoulder
        add_box(
            bm_arm,
            (0.04, 0.22, 0.14),
            loc=(s * 1.44, -0.34, 1.54),
            rot=(0.3, 0.0, 0.0),
            mat_index=3,
        )
        new_mesh_object(bpy, name, bm_arm, [mat_flesh, mat_cannon, mat_furnace, mat_rune])

    # 5) StumpLegs: wide planted elephantine legs grounded cleanly on z = 0
    bm_legs = bmesh.new()
    for s in (-1.0, 1.0):
        add_cylinder_between(bm_legs, (s * 0.56, 0.02, 1.08), (s * 0.72, -0.10, 0.54), 0.36, 0.32, 10, 0)
        add_cylinder_between(bm_legs, (s * 0.72, -0.10, 0.54), (s * 0.68, -0.06, 0.12), 0.31, 0.33, 10, 1)
        # Planted wide 3-toed stump foot at z = 0
        add_box(bm_legs, (0.56, 0.64, 0.18), loc=(s * 0.68, -0.10, 0.09), bevel=0.04, mat_index=1)
        for ox in (-0.16, 0.0, 0.16):
            add_cone(
                bm_legs,
                0.065,
                0.015,
                0.18,
                segments=5,
                loc=(s * 0.68 + ox, -0.44, 0.07),
                rot=(math.pi * 0.5, 0.0, 0.0),
                mat_index=2,
            )
    new_mesh_object(bpy, "StumpLegs", bm_legs, [mat_flesh, mat_shadow_flesh, mat_iron])


# ---------------------------------------------------------------------------
# 2. enemy-vagary-boss (ref-04!)
# ---------------------------------------------------------------------------
def build_enemy_vagary_boss(bpy: Any) -> None:
    mat_gold = make_material(bpy, "VagaryGildedBronze", "#8C743E", roughness=0.34, metallic=0.86)
    mat_bright_gold = make_material(bpy, "VagaryBrightGold", "#BFA054", roughness=0.28, metallic=0.90)
    mat_iron = make_material(bpy, "VagaryJointIron", "#2B2E32", roughness=0.40, metallic=0.84)
    mat_skull = make_material(bpy, "VagaryCyberSkull", "#8A8D90", roughness=0.62, metallic=0.15)
    mat_reactor = make_material(
        bpy,
        "VagaryChestReactor",
        "#FFE07D",
        roughness=0.18,
        metallic=0.10,
        emission_hex="#FFE07D",
        emission_strength=3.0,
    )
    mat_crown = make_material(
        bpy,
        "VagaryEmberExhaust",
        "#FF7A1C",
        roughness=0.22,
        metallic=0.10,
        emission_hex="#FF7A1C",
        emission_strength=2.8,
    )
    mat_acid = make_material(
        bpy,
        "VagaryAcidSac",
        "#C4DE1E",
        roughness=0.22,
        metallic=0.05,
        emission_hex="#D8E828",
        emission_strength=2.3,
    )

    # 1) CentaurTorso: gilded bronze biomechanical upper torso, cyber-skull head, chest reactor & ember crown
    bm_torso = bmesh.new()
    # Lower arachnid carapace hub connecting the 4 legs
    add_blob(bm_torso, (0.0, 0.10, 1.78), (0.86, 1.05, 0.56), subdivisions=2, mat_index=0)
    add_box(bm_torso, (1.32, 1.48, 0.36), loc=(0.0, 0.08, 1.92), bevel=0.06, mat_index=2)
    # Upright centaur gilded bronze chest & ribbed abdomen
    add_cylinder_between(bm_torso, (0.0, -0.18, 2.02), (0.0, -0.26, 2.72), 0.44, 0.58, 10, mat_index=0)
    add_blob(bm_torso, (0.0, -0.28, 3.08), (0.72, 0.54, 0.62), subdivisions=2, mat_index=1)
    # Ornate gilded shoulder pauldrons & spine ribs
    for s in (-1.0, 1.0):
        add_blob(bm_torso, (s * 0.78, -0.24, 3.32), (0.36, 0.38, 0.34), subdivisions=2, mat_index=1)
        # Sweeping golden dorsal antenna horns
        add_curved_horn(
            bm_torso,
            [
                (s * 0.38, -0.10, 3.55),
                (s * 0.56, 0.02, 3.98),
                (s * 0.42, -0.14, 4.38),
            ],
            [0.095, 0.065, 0.015],
            segments=6,
            mat_index=1,
        )
    # Pale cyber-skull horned head
    add_blob(bm_torso, (0.0, -0.44, 3.68), (0.28, 0.32, 0.34), subdivisions=2, mat_index=3)
    add_box(bm_torso, (0.34, 0.24, 0.16), loc=(0.0, -0.60, 3.50), bevel=0.025, mat_index=2)
    for sx in (-0.09, 0.09):
        add_box(bm_torso, (0.06, 0.04, 0.032), loc=(sx, -0.74, 3.72), mat_index=5)
    # Blazing golden circular chest reactor core (ref-04!)
    add_cone(
        bm_torso,
        0.26,
        0.24,
        0.14,
        segments=12,
        loc=(0.0, -0.78, 3.08),
        rot=(math.pi * 0.5, 0.0, 0.0),
        mat_index=2,
    )
    add_blob(bm_torso, (0.0, -0.84, 3.08), (0.17, 0.09, 0.17), subdivisions=1, mat_index=4)
    # Dorsal molten-ember exhaust crown above shoulders (ref-04!)
    add_cone(
        bm_torso,
        0.34,
        0.26,
        0.38,
        segments=10,
        loc=(0.0, -0.08, 3.92),
        mat_index=2,
    )
    add_blob(bm_torso, (0.0, -0.08, 4.14), (0.26, 0.24, 0.24), subdivisions=1, mat_index=5)
    new_mesh_object(
        bpy,
        "CentaurTorso",
        bm_torso,
        [mat_gold, mat_bright_gold, mat_iron, mat_skull, mat_reactor, mat_crown],
        smooth=False,
    )

    # 2) 4 tall articulated spiked arachnid legs grounded cleanly at z = 0
    leg_configs = [
        ("SpiderLegsFL", -1.0, -0.55, -1.68, -1.52, -1.55, -1.85),
        ("SpiderLegsFR", 1.0, -0.55, 1.68, -1.52, 1.55, -1.85),
        ("SpiderLegsBL", -1.0, 0.72, -1.82, 1.48, -1.65, 1.75),
        ("SpiderLegsBR", 1.0, 0.72, 1.82, 1.48, 1.65, 1.75),
    ]
    for name, sx, hy, kx, ky, fx, fy in leg_configs:
        bm_leg = bmesh.new()
        hip = (sx * 0.72, hy, 1.84)
        knee = (kx, ky, 2.38)
        ankle = (fx * 0.92, fy * 0.92, 0.95)
        foot = (fx, fy, 0.0)
        # Dark iron hip joint ball
        add_blob(bm_leg, hip, (0.22, 0.22, 0.22), subdivisions=1, mat_index=2)
        # Upper bronze femur arching high
        add_cylinder_between(bm_leg, hip, knee, 0.19, 0.16, 8, mat_index=0)
        # Spiked golden knee cap
        add_blob(bm_leg, knee, (0.24, 0.24, 0.26), subdivisions=1, mat_index=1)
        add_cone(
            bm_leg,
            0.09,
            0.01,
            0.44,
            segments=5,
            loc=(knee[0], knee[1], knee[2] + 0.34),
            mat_index=1,
        )
        # Lower armored tibia & razor-footed spike planted cleanly on z = 0
        add_cylinder_between(bm_leg, knee, ankle, 0.18, 0.13, 8, mat_index=1)
        add_cylinder_between(bm_leg, ankle, foot, 0.13, 0.05, 8, mat_index=2)
        # Grounded heavy bronze claw pad at z = 0
        add_cone(
            bm_leg,
            0.18,
            0.08,
            0.18,
            segments=6,
            loc=(foot[0], foot[1], 0.09),
            mat_index=0,
        )
        new_mesh_object(bpy, name, bm_leg, [mat_gold, mat_bright_gold, mat_iron], smooth=False)

    # 3) BileCannonArm: massive serrated gilded right-arm mortar cannon
    bm_bile = bmesh.new()
    sh = (0.86, -0.26, 3.22)
    el = (1.24, -0.46, 2.86)
    muz = (1.16, -1.48, 2.98)
    add_cylinder_between(bm_bile, sh, el, 0.22, 0.20, 8, mat_index=0)
    add_cylinder_between(bm_bile, el, muz, 0.28, 0.24, 10, mat_index=1)
    # Flared serrated muzzle prongs
    for a_deg in (0, 90, 180, 270):
        a = math.radians(a_deg)
        add_cone(
            bm_bile,
            0.07,
            0.01,
            0.34,
            segments=4,
            loc=(muz[0] + math.cos(a) * 0.22, muz[1] - 0.14, muz[2] + math.sin(a) * 0.22),
            rot=(math.pi * 0.5, 0.0, 0.0),
            mat_index=1,
        )
    # Glowing acid bile barrel core
    add_blob(bm_bile, (muz[0], muz[1] - 0.04, muz[2]), (0.16, 0.12, 0.16), subdivisions=1, mat_index=3)
    new_mesh_object(bpy, "BileCannonArm", bm_bile, [mat_gold, mat_bright_gold, mat_iron, mat_acid], smooth=False)

    # 4) ClawArmLeft: slender multi-blade cyber claw
    bm_claw = bmesh.new()
    sh = (-0.84, -0.26, 3.22)
    el = (-1.18, -0.52, 2.84)
    wr = (-0.98, -1.12, 2.74)
    add_cylinder_between(bm_claw, sh, el, 0.19, 0.16, 8, mat_index=0)
    add_cylinder_between(bm_claw, el, wr, 0.16, 0.13, 8, mat_index=1)
    # 3 wicked curved cyber blades
    for oz in (-0.12, 0.0, 0.12):
        add_cylinder_between(
            bm_claw,
            (wr[0], wr[1], wr[2] + oz),
            (wr[0] + 0.14, wr[1] - 0.56, wr[2] + oz * 1.4 - 0.08),
            0.042,
            0.005,
            5,
            mat_index=2,
        )
    new_mesh_object(bpy, "ClawArmLeft", bm_claw, [mat_gold, mat_bright_gold, mat_iron], smooth=False)

    # 5) AcidSac: bulging glowing chartreuse-yellow lower-abdomen bile sac (primary weakpoint!)
    bm_sac = bmesh.new()
    add_blob(bm_sac, (0.0, 0.72, 1.38), (0.76, 0.92, 0.64), subdivisions=2, mat_index=0)
    # Translucent-feel rib cages cradling the pulsing bile sac
    for k in range(3):
        ry = 0.42 + k * 0.34
        add_box(bm_sac, (1.42 - k * 0.18, 0.10, 0.34), loc=(0.0, ry, 1.62 - k * 0.08), bevel=0.02, mat_index=1)
    # Bulging ventral acid gland pustules
    for px, py, pz in [(-0.42, 0.85, 1.24), (0.42, 0.85, 1.24), (0.0, 1.38, 1.28), (0.0, 0.48, 0.92)]:
        add_blob(bm_sac, (px, py, pz), (0.28, 0.28, 0.24), subdivisions=1, mat_index=0)
    new_mesh_object(bpy, "AcidSac", bm_sac, [mat_acid, mat_gold], smooth=False)


# ---------------------------------------------------------------------------
# 3. enemy-atlan-titan (ref-07 & ref-11!)
# ---------------------------------------------------------------------------
def build_enemy_atlan_titan(bpy: Any) -> None:
    mat_atlan = make_material(bpy, "AtlanOliveGunmetal", "#4C5646", roughness=0.42, metallic=0.72)
    mat_cyan = make_material(
        bpy,
        "AtlanCyanReactor",
        "#5CD2EB",
        roughness=0.18,
        metallic=0.10,
        emission_hex="#7DD8FF",
        emission_strength=2.6,
    )
    mat_beacon = make_material(
        bpy,
        "AtlanCrimsonBeacon",
        "#FF4E24",
        roughness=0.22,
        metallic=0.10,
        emission_hex="#FF4E24",
        emission_strength=2.5,
    )
    mat_titan = make_material(bpy, "HellTitanObsidian", "#222024", roughness=0.80, metallic=0.18)
    mat_magma = make_material(
        bpy,
        "HellTitanMagmaVeins",
        "#FF5A1A",
        roughness=0.24,
        metallic=0.05,
        emission_hex="#FF5A1A",
        emission_strength=2.6,
    )
    mat_steel = make_material(bpy, "TitanDarkSteel", "#5C646C", roughness=0.36, metallic=0.84)

    # --- 1) AtlanMech: 42m tall Sentinel war-mech standing at x = +13.5m in heroic combat guard ---
    bm_atlan = bmesh.new()
    ax = 13.5
    # Heavy hydraulic legs planted cleanly at z = 0
    for s in (-1.0, 1.0):
        add_box(bm_atlan, (3.6, 5.4, 2.2), loc=(ax + s * 4.0, -0.5, 1.1), bevel=0.35, mat_index=0)
        add_cylinder_between(
            bm_atlan, (ax + s * 4.0, 0.2, 2.0), (ax + s * 4.2, -0.8, 11.5), 2.2, 2.5, 8, mat_index=0
        )
        add_cylinder_between(
            bm_atlan, (ax + s * 4.2, -0.8, 11.5), (ax + s * 3.5, 0.2, 20.5), 2.6, 2.9, 8, mat_index=0
        )
        # Crimson knee joint beacons (ref-11!)
        add_blob(bm_atlan, (ax + s * 4.2, -3.2, 11.5), (0.85, 0.6, 0.85), subdivisions=1, mat_index=2)
    # Armored pelvis & broad hexagonal cathedral-like mech torso
    add_box(bm_atlan, (9.6, 6.2, 4.4), loc=(ax, 0.0, 21.5), bevel=0.6, mat_index=0)
    add_box(bm_atlan, (13.8, 8.8, 11.2), loc=(ax, -0.6, 29.0), bevel=1.3, mat_index=0)
    add_box(bm_atlan, (10.8, 2.2, 7.6), loc=(ax, -4.6, 29.2), bevel=0.6, mat_index=3)
    # Glowing Sentinel Cyan chest reactor vents (ref-11!)
    for sx in (-2.4, 0.0, 2.4):
        add_box(bm_atlan, (1.4, 0.8, 1.8), loc=(ax + sx, -5.6, 28.8), mat_index=1)
    add_box(bm_atlan, (4.8, 0.7, 1.1), loc=(ax, -5.6, 25.8), mat_index=1)
    # Colossal armored pauldrons & piston arms in combat guard
    for s in (-1.0, 1.0):
        add_blob(bm_atlan, (ax + s * 8.8, -0.6, 33.4), (4.0, 4.0, 3.6), subdivisions=2, mat_index=0)
        add_blob(bm_atlan, (ax + s * 8.8, -4.0, 33.4), (0.95, 0.65, 0.95), subdivisions=1, mat_index=2)
        sh = (ax + s * 9.2, -0.6, 31.8)
        el = (ax + s * 10.8, 0.4, 23.2)
        wr = (ax + s * 8.6, -6.2, 22.4 if s < 0 else 18.8)
        add_cylinder_between(bm_atlan, sh, el, 2.3, 2.0, 8, mat_index=0)
        add_cylinder_between(bm_atlan, el, wr, 2.4, 2.3, 8, mat_index=3)
        # Colossal iron piston fist
        add_box(bm_atlan, (4.0, 4.4, 4.0), loc=wr, bevel=0.5, mat_index=0)
    # Twin horned Sentinel helm (ref-11!)
    add_box(bm_atlan, (4.4, 4.6, 4.4), loc=(ax, -1.2, 36.8), bevel=0.6, mat_index=0)
    add_box(bm_atlan, (2.6, 0.6, 0.8), loc=(ax, -3.5, 37.0), mat_index=1)
    for s in (-1.0, 1.0):
        add_curved_horn(
            bm_atlan,
            [
                (ax + s * 1.9, -1.0, 38.4),
                (ax + s * 4.4, -1.4, 40.6),
                (ax + s * 6.0, -2.0, 42.8),
            ],
            [0.85, 0.55, 0.14],
            segments=6,
            mat_index=3,
        )
    new_mesh_object(bpy, "AtlanMech", bm_atlan, [mat_atlan, mat_cyan, mat_beacon, mat_steel])

    # --- 2) HellTitan: 45m obsidian-charcoal demon colossus at x = -13.5m raising jagged war-club ---
    bm_titan = bmesh.new()
    tx = -13.5
    # Massive planting demon legs flush on z = 0
    for s in (-1.0, 1.0):
        add_box(bm_titan, (3.6, 5.4, 2.0), loc=(tx + s * 4.2, -0.6, 1.0), bevel=0.35, mat_index=0)
        add_cylinder_between(
            bm_titan, (tx + s * 4.2, 0.0, 1.8), (tx + s * 4.6, -1.4, 12.2), 2.3, 2.6, 8, mat_index=0
        )
        add_cylinder_between(
            bm_titan, (tx + s * 4.6, -1.4, 12.2), (tx + s * 3.6, 0.4, 22.0), 2.7, 3.1, 8, mat_index=0
        )
    # Towering jagged obsidian torso + glowing magma cracks
    add_cylinder_between(bm_titan, (tx, 0.4, 21.5), (tx, -0.8, 33.8), 4.6, 6.8, 10, mat_index=0)
    add_blob(bm_titan, (tx, -1.0, 32.5), (7.6, 5.8, 6.2), subdivisions=2, mat_index=0)
    # Molten magma chest veins & shoulder fissures
    add_box(bm_titan, (1.2, 1.0, 8.8), loc=(tx, -5.8, 30.8), mat_index=1)
    add_box(bm_titan, (7.6, 1.0, 1.2), loc=(tx, -5.8, 32.4), rot=(0.0, 0.25, 0.0), mat_index=1)
    add_box(bm_titan, (6.4, 1.0, 1.0), loc=(tx, -5.8, 28.4), rot=(0.0, -0.22, 0.0), mat_index=1)
    # Demon head with wide sweeping bull-demon horns & molten eyes
    add_blob(bm_titan, (tx, -2.4, 38.6), (2.8, 3.0, 3.1), subdivisions=2, mat_index=0)
    for s in (-1.0, 1.0):
        add_box(bm_titan, (0.9, 0.6, 0.5), loc=(tx + s * 1.1, -5.2, 39.0), mat_index=1)
        add_curved_horn(
            bm_titan,
            [
                (tx + s * 2.2, -2.0, 40.0),
                (tx + s * 5.8, -2.4, 41.2),
                (tx + s * 7.8, -3.6, 44.2),
            ],
            [1.15, 0.72, 0.16],
            segments=6,
            mat_index=0,
        )
    # Right arm lunging forward + left outer arm raising colossal spiked war-club clearly outside silhouette (ref-07!)
    # Right arm (+X side toward Atlan):
    add_cylinder_between(bm_titan, (tx + 7.0, -0.8, 33.4), (tx + 9.2, -2.4, 24.8), 2.4, 2.0, 8, 0)
    add_cylinder_between(bm_titan, (tx + 9.2, -2.4, 24.8), (tx + 7.4, -6.2, 20.4), 2.1, 1.9, 8, 0)
    # Left outer arm (-X side) raised gripping colossal jagged war-club
    l_sh = (tx - 7.0, -0.8, 33.4)
    l_el = (tx - 10.2, -1.6, 28.0)
    l_hd = (tx - 10.8, -4.6, 32.6)
    add_cylinder_between(bm_titan, l_sh, l_el, 2.4, 2.0, 8, 0)
    add_cylinder_between(bm_titan, l_el, l_hd, 2.1, 1.9, 8, 0)
    # Colossal jagged multi-spiked Hell War-Club angled dramatically upward on outer silhouette (ref-07!)
    club_bot = (tx - 10.2, -5.0, 24.0)
    club_top = (tx - 14.2, -5.4, 45.0)
    add_cylinder_between(bm_titan, club_bot, club_top, 0.9, 1.9, 8, mat_index=2)
    for k in range(5):
        t = 0.42 + k * 0.13
        cx = club_bot[0] + (club_top[0] - club_bot[0]) * t
        cy = club_bot[1] + (club_top[1] - club_bot[1]) * t
        cz = club_bot[2] + (club_top[2] - club_bot[2]) * t
        add_box(bm_titan, (5.2, 1.8, 1.6), loc=(cx, cy, cz), rot=(0.0, -0.18, k * 0.5), mat_index=0)
        add_box(bm_titan, (2.4, 2.0, 0.8), loc=(cx, cy, cz), rot=(0.0, -0.18, 0.0), mat_index=1)
    new_mesh_object(bpy, "HellTitan", bm_titan, [mat_titan, mat_magma, mat_steel])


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
