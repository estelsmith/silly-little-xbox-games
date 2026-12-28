"""Procedural Blender generators for all 7 Hellbreaker Gothic Firearm Viewmodels.

Variants (via params["variant"]):
  - "vm-combat-shotgun" : Cast-iron tactical gothic shotgun w/ walnut stock & cooling vents
  - "vm-super-shotgun"  : Baroque side-by-side double-barrel w/ silver breech & winged gold hammers
  - "vm-accelerator"    : Gothic plasma rifle w/ serrated twin prongs & glowing cyan cylinder
  - "vm-chainshot"      : Iron launcher cradle w/ molten spiked obsidian chain-sphere & bronze winch
  - "vm-shredder"       : Skullcrusher rapid spike-grinder w/ bone skull hopper, grinder drum & chains
  - "vm-impaler"        : Heavy riveted rail-spike cannon w/ brass rotary drum & loaded steel spike
  - "vm-bfc"            : Ballistic Force Crossbow superweapon w/ horned limbs & emerald-gold bolt

Coordinate convention (Blender Z-up, -Y forward -> glTF Y-up, +Z forward):
  - pivot="preserve": grip centered near (0, 0, 0), muzzle pointing cleanly along -Y.
  - Every weapon exports a named MuzzlePivot mesh ring at the exact muzzle bore tip.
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
    roughness: float = 0.40,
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


def add_cone(
    bm: bmesh.types.BMesh,
    r1: float,
    r2: float,
    depth: float,
    segments: int = 12,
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


def add_cylinder_between(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float | None = None,
    segments: int = 12,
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


def add_muzzle_pivot(bpy: Any, loc: tuple[float, float, float], radius: float, mat: Any) -> None:
    bm = bmesh.new()
    add_cone(
        bm,
        radius,
        radius * 0.92,
        0.012,
        segments=10,
        loc=loc,
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    new_mesh_object(bpy, "MuzzlePivot", bm, mat, smooth=False)


# ---------------------------------------------------------------------------
# 1. vm-combat-shotgun
# ---------------------------------------------------------------------------
def build_vm_combat_shotgun(bpy: Any) -> None:
    mat_iron = make_material(bpy, "ShotgunCastIron", "#262A2E", roughness=0.36, metallic=0.84)
    mat_gunmetal = make_material(bpy, "ShotgunGunmetal", "#3A4046", roughness=0.40, metallic=0.78)
    mat_steel = make_material(bpy, "ShotgunSteelTrim", "#7C868E", roughness=0.26, metallic=0.90)
    mat_walnut = make_material(bpy, "ShotgunWalnut", "#4E3220", roughness=0.72, metallic=0.0)
    mat_brass = make_material(bpy, "ShotgunBrassGlyph", "#B5893D", roughness=0.32, metallic=0.88)

    # 1) BarrelShroud: heavy blued upper barrel + ventilated heat shield + under-barrel mag tube
    bm_bar = bmesh.new()
    add_cylinder_between(bm_bar, (0.0, -0.10, 0.082), (0.0, -0.66, 0.082), 0.028, 0.027, 14, 0)
    # Chunky flared gothic muzzle brake
    add_box(bm_bar, (0.072, 0.082, 0.068), loc=(0.0, -0.635, 0.082), bevel=0.008, mat_index=0)
    # Under-barrel magazine tube
    add_cylinder_between(bm_bar, (0.0, -0.10, 0.028), (0.0, -0.58, 0.028), 0.021, 0.021, 12, 0)
    # Ventilated top heat-shroud ribs
    add_box(bm_bar, (0.074, 0.44, 0.028), loc=(0.0, -0.37, 0.105), bevel=0.006, mat_index=0)
    for i in range(6):
        ry = -0.18 - i * 0.068
        add_box(bm_bar, (0.082, 0.024, 0.036), loc=(0.0, ry, 0.105), bevel=0.004, mat_index=1)
    # Notched front gothic iron sight
    add_box(bm_bar, (0.012, 0.038, 0.036), loc=(0.0, -0.635, 0.130), bevel=0.002, mat_index=1)
    add_box(bm_bar, (0.048, 0.024, 0.024), loc=(0.0, -0.625, 0.120), bevel=0.003, mat_index=0)
    # Barrel clamp lug
    add_box(bm_bar, (0.062, 0.036, 0.088), loc=(0.0, -0.54, 0.055), bevel=0.005, mat_index=0)
    new_mesh_object(bpy, "BarrelShroud", bm_bar, [mat_iron, mat_steel], smooth=False)

    # 2) PumpForend: heavy ribbed gunmetal pump slide
    bm_pump = bmesh.new()
    add_box(bm_pump, (0.082, 0.24, 0.062), loc=(0.0, -0.36, 0.026), bevel=0.010, mat_index=0)
    for i in range(7):
        ry = -0.26 - i * 0.032
        add_box(bm_pump, (0.088, 0.014, 0.066), loc=(0.0, ry, 0.026), bevel=0.003, mat_index=1)
    # Twin side action bars connecting pump to receiver
    add_box(bm_pump, (0.008, 0.22, 0.014), loc=(-0.042, -0.18, 0.038), mat_index=1)
    add_box(bm_pump, (0.008, 0.22, 0.014), loc=(0.042, -0.18, 0.038), mat_index=1)
    new_mesh_object(bpy, "PumpForend", bm_pump, [mat_gunmetal, mat_iron], smooth=False)

    # 3) ReceiverBody: chamfered iron breech with ejection port, brass glyph & trigger guard
    bm_rec = bmesh.new()
    add_box(bm_rec, (0.084, 0.25, 0.118), loc=(0.0, -0.02, 0.058), bevel=0.010, mat_index=0)
    # Upper rail spine & rear iron peep sight
    add_box(bm_rec, (0.052, 0.22, 0.024), loc=(0.0, -0.02, 0.122), bevel=0.004, mat_index=1)
    add_box(bm_rec, (0.046, 0.022, 0.028), loc=(0.0, 0.08, 0.135), bevel=0.003, mat_index=1)
    # Side brass Sentinel crest emblem & bolt handle
    add_box(bm_rec, (0.092, 0.072, 0.032), loc=(0.0, -0.04, 0.072), bevel=0.004, mat_index=2)
    add_cylinder_between(bm_rec, (0.042, -0.04, 0.072), (0.078, -0.04, 0.072), 0.010, 0.013, 8, 1)
    # Trigger guard loop
    add_box(bm_rec, (0.026, 0.088, 0.012), loc=(0.0, -0.035, -0.032), bevel=0.002, mat_index=0)
    add_box(bm_rec, (0.024, 0.014, 0.038), loc=(0.0, -0.078, -0.014), bevel=0.002, mat_index=0)
    add_box(bm_rec, (0.010, 0.012, 0.030), loc=(0.0, -0.030, -0.010), rot=(0.35, 0.0, 0.0), mat_index=1)
    new_mesh_object(bpy, "ReceiverBody", bm_rec, [mat_gunmetal, mat_steel, mat_brass], smooth=False)

    # 4) WalnutStock: angled oiled dark walnut grip & buttstock
    bm_stock = bmesh.new()
    add_box(bm_stock, (0.060, 0.14, 0.086), loc=(0.0, 0.135, 0.015), rot=(-0.42, 0.0, 0.0), bevel=0.010)
    add_box(bm_stock, (0.056, 0.16, 0.105), loc=(0.0, 0.215, -0.025), rot=(-0.18, 0.0, 0.0), bevel=0.010)
    # Steel buttplate
    add_box(bm_stock, (0.060, 0.020, 0.112), loc=(0.0, 0.292, -0.036), bevel=0.004, mat_index=1)
    new_mesh_object(bpy, "WalnutStock", bm_stock, [mat_walnut, mat_iron], smooth=False)

    add_muzzle_pivot(bpy, (0.0, -0.680, 0.082), 0.022, mat_iron)


# ---------------------------------------------------------------------------
# 2. vm-super-shotgun
# ---------------------------------------------------------------------------
def build_vm_super_shotgun(bpy: Any) -> None:
    mat_barrel = make_material(bpy, "SSGBluedSteel", "#383E44", roughness=0.28, metallic=0.88)
    mat_silver = make_material(bpy, "SSGEngravedSilver", "#A4A8AC", roughness=0.24, metallic=0.92)
    mat_gold = make_material(bpy, "SSGGoldFiligree", "#C89B3C", roughness=0.26, metallic=0.92)
    mat_rune = make_material(
        bpy,
        "SSGAmberRunes",
        "#FFB84D",
        roughness=0.25,
        metallic=0.10,
        emission_hex="#FFB84D",
        emission_strength=2.2,
    )
    mat_wood = make_material(bpy, "SSGDarkGrip", "#3B261A", roughness=0.74, metallic=0.0)
    mat_dark = make_material(bpy, "SSGDarkIron", "#22262A", roughness=0.40, metallic=0.82)

    # 1) TwinBarrels: heavy wide side-by-side blued tubes + central rib + flared gothic muzzle crown
    bm_bar = bmesh.new()
    for sx in (-0.044, 0.044):
        add_cylinder_between(bm_bar, (sx, -0.06, 0.065), (sx, -0.64, 0.065), 0.040, 0.038, 16, 0)
        # Flared muzzle collars
        add_cone(
            bm_bar,
            0.046,
            0.042,
            0.055,
            segments=12,
            loc=(sx, -0.615, 0.065),
            rot=(math.pi * 0.5, 0.0, 0.0),
            mat_index=1,
        )
    # Heavy central spine channel & gothic barrel rib
    add_box(bm_bar, (0.036, 0.56, 0.064), loc=(0.0, -0.35, 0.068), bevel=0.006, mat_index=0)
    # Chunky under-barrel gothic fore-lug & chain hook
    add_box(bm_bar, (0.115, 0.34, 0.048), loc=(0.0, -0.30, 0.015), bevel=0.008, mat_index=1)
    add_box(bm_bar, (0.132, 0.042, 0.084), loc=(0.0, -0.49, 0.058), bevel=0.006, mat_index=1)
    # Front iron blade sight
    add_box(bm_bar, (0.014, 0.042, 0.034), loc=(0.0, -0.615, 0.112), bevel=0.002, mat_index=1)
    new_mesh_object(bpy, "TwinBarrels", bm_bar, [mat_barrel, mat_dark], smooth=False)

    # 2) EngravedBreech: ornate brushed silver baroque receiver plates
    bm_breech = bmesh.new()
    add_box(bm_breech, (0.148, 0.22, 0.112), loc=(0.0, 0.04, 0.056), bevel=0.014, mat_index=0)
    # Stepped gothic arched top breech dome
    add_box(bm_breech, (0.122, 0.17, 0.042), loc=(0.0, 0.02, 0.114), bevel=0.010, mat_index=0)
    # Engraved chevron relief ridges on sides
    for sx in (-0.076, 0.076):
        add_box(bm_breech, (0.012, 0.14, 0.052), loc=(sx, 0.03, 0.062), bevel=0.003, mat_index=0)
        add_box(bm_breech, (0.018, 0.048, 0.066), loc=(sx, -0.06, 0.056), bevel=0.004, mat_index=1)
    new_mesh_object(bpy, "EngravedBreech", bm_breech, [mat_silver, mat_dark], smooth=False)

    # 3) GoldFiligree: twin winged brass hammers, spine inlay, side clasps & trigger guard
    bm_gold = bmesh.new()
    # Twin winged baroque hammers flanking the breech
    for sx in (-0.086, 0.086):
        add_box(
            bm_gold,
            (0.022, 0.065, 0.078),
            loc=(sx, 0.085, 0.112),
            rot=(-0.45, sx * 2.2, 0.0),
            bevel=0.004,
        )
        # Winged hammer spurs
        add_box(
            bm_gold,
            (0.032, 0.042, 0.026),
            loc=(sx * 1.15, 0.125, 0.142),
            rot=(-0.65, sx * 3.0, 0.0),
            bevel=0.003,
        )
        # Side filigree clasps along barrel flank
        add_box(bm_gold, (0.014, 0.12, 0.026), loc=(sx * 0.96, -0.18, 0.065), bevel=0.003)
    # Spine filigree inlay & breech break-latch lever
    add_box(bm_gold, (0.028, 0.42, 0.014), loc=(0.0, -0.34, 0.104), bevel=0.002)
    add_box(bm_gold, (0.036, 0.082, 0.018), loc=(0.0, 0.10, 0.132), bevel=0.003)
    # Ornate trigger guard
    add_box(bm_gold, (0.036, 0.105, 0.014), loc=(0.0, 0.02, -0.028), bevel=0.003)
    add_box(bm_gold, (0.032, 0.016, 0.044), loc=(0.0, -0.032, -0.008), bevel=0.002)
    new_mesh_object(bpy, "GoldFiligree", bm_gold, mat_gold, smooth=False)

    # 4) RuneInlay: glowing forged-amber runes along the central barrel spine
    bm_rune = bmesh.new()
    for i in range(5):
        ry = -0.14 - i * 0.085
        add_box(bm_rune, (0.018, 0.036, 0.010), loc=(0.0, ry, 0.110), bevel=0.001)
    # Breech central ember gem
    add_box(bm_rune, (0.022, 0.048, 0.012), loc=(0.0, 0.01, 0.136), bevel=0.002)
    new_mesh_object(bpy, "RuneInlay", bm_rune, mat_rune, smooth=False)

    # 5) DarkGrip: dark oiled pistol grip + flared wooden foregrip
    bm_grip = bmesh.new()
    add_box(bm_grip, (0.072, 0.15, 0.088), loc=(0.0, 0.175, 0.005), rot=(-0.55, 0.0, 0.0), bevel=0.012)
    add_box(bm_grip, (0.068, 0.12, 0.082), loc=(0.0, 0.235, -0.060), rot=(-0.38, 0.0, 0.0), bevel=0.012)
    add_box(bm_grip, (0.102, 0.20, 0.044), loc=(0.0, -0.26, 0.006), bevel=0.009)
    new_mesh_object(bpy, "DarkGrip", bm_grip, mat_wood, smooth=False)

    add_muzzle_pivot(bpy, (0.0, -0.655, 0.065), 0.028, mat_dark)


# ---------------------------------------------------------------------------
# 3. vm-accelerator
# ---------------------------------------------------------------------------
def build_vm_accelerator(bpy: Any) -> None:
    mat_prong = make_material(bpy, "AccelDarkIron", "#2C3238", roughness=0.34, metallic=0.86)
    mat_casing = make_material(bpy, "AccelSteelBody", "#424A52", roughness=0.36, metallic=0.82)
    mat_copper = make_material(bpy, "AccelCopperCoils", "#8F5230", roughness=0.32, metallic=0.88)
    mat_plasma = make_material(
        bpy,
        "AccelPlasmaCyan",
        "#5CD2EB",
        roughness=0.18,
        metallic=0.10,
        emission_hex="#7EE6FF",
        emission_strength=2.8,
    )
    mat_ember = make_material(
        bpy,
        "AccelHeatEmber",
        "#FF5A1A",
        roughness=0.25,
        metallic=0.10,
        emission_hex="#FF5A1A",
        emission_strength=2.2,
    )
    mat_steel = make_material(bpy, "AccelChromeTrim", "#7D8790", roughness=0.24, metallic=0.92)

    # 1) TwinProngs: menacing serrated dark-iron emitter blades flanking the front muzzle
    bm_prongs = bmesh.new()
    for sx in (-0.072, 0.072):
        # Main heavy emitter blade housing
        add_box(bm_prongs, (0.036, 0.34, 0.115), loc=(sx, -0.48, 0.078), bevel=0.006, mat_index=0)
        # Forward sweeping fang spike pointing cleanly along -Y
        add_cylinder_between(
            bm_prongs,
            (sx, -0.620, 0.088),
            (sx, -0.760, 0.102),
            0.032,
            0.004,
            segments=4,
            mat_index=1,
        )
        # Upper serrated dorsal fin teeth
        for k in range(3):
            add_cone(
                bm_prongs,
                0.018,
                0.003,
                0.048,
                segments=4,
                loc=(sx, -0.40 - k * 0.075, 0.148),
                rot=(math.radians(-20), 0.0, math.pi * 0.25),
                mat_index=0,
            )
    # Lower jaw rail connecting both prongs
    add_box(bm_prongs, (0.165, 0.26, 0.042), loc=(0.0, -0.46, 0.012), bevel=0.006, mat_index=0)
    new_mesh_object(bpy, "TwinProngs", bm_prongs, [mat_prong, mat_steel], smooth=False)

    # 2) RibbedCasing: heavy riveted cylindrical dark-steel body & stock
    bm_case = bmesh.new()
    add_cylinder_between(bm_case, (0.0, 0.14, 0.065), (0.0, -0.44, 0.065), 0.088, 0.082, 16, 0)
    # Chunky angular upper receiver shroud
    add_box(bm_case, (0.155, 0.38, 0.135), loc=(0.0, -0.08, 0.068), bevel=0.014, mat_index=0)
    # Ribbed heat-sink collars
    for i in range(5):
        ry = -0.18 - i * 0.056
        add_cone(
            bm_case,
            0.096,
            0.096,
            0.022,
            segments=12,
            loc=(0.0, ry, 0.065),
            rot=(math.pi * 0.5, 0.0, 0.0),
            mat_index=1,
        )
    # Pistol grip & rear shoulder frame
    add_box(bm_case, (0.054, 0.072, 0.135), loc=(0.0, 0.05, -0.055), rot=(-0.28, 0.0, 0.0), bevel=0.008, mat_index=1)
    add_box(bm_case, (0.092, 0.15, 0.115), loc=(0.0, 0.18, 0.042), bevel=0.010, mat_index=0)
    new_mesh_object(bpy, "RibbedCasing", bm_case, [mat_casing, mat_prong], smooth=False)

    # 3) CopperCoils: recessed aged-bronze accelerator rings
    bm_cu = bmesh.new()
    for i in range(4):
        ry = -0.21 - i * 0.056
        add_cone(
            bm_cu,
            0.092,
            0.092,
            0.020,
            segments=14,
            loc=(0.0, ry, 0.065),
            rot=(math.pi * 0.5, 0.0, 0.0),
        )
    # Twin brass conduit pipes along left flank
    add_cylinder_between(bm_cu, (-0.085, 0.06, 0.052), (-0.085, -0.40, 0.052), 0.014, 0.014, 8)
    add_cylinder_between(bm_cu, (-0.085, 0.06, 0.092), (-0.085, -0.40, 0.092), 0.012, 0.012, 8)
    new_mesh_object(bpy, "CopperCoils", bm_cu, mat_copper, smooth=False)

    # 4) PlasmaCylinder: prominent glowing cyan containment cylinder mounted upper-right (ref-04!)
    bm_pl = bmesh.new()
    # Glowing cyan plasma glass canister
    add_cylinder_between(bm_pl, (0.078, 0.02, 0.125), (0.078, -0.26, 0.125), 0.044, 0.044, 16, 0)
    # Metallic containment end-caps & cage bars
    add_cone(
        bm_pl,
        0.052,
        0.052,
        0.032,
        segments=12,
        loc=(0.078, 0.025, 0.125),
        rot=(math.pi * 0.5, 0.0, 0.0),
        mat_index=1,
    )
    add_cone(
        bm_pl,
        0.052,
        0.052,
        0.032,
        segments=12,
        loc=(0.078, -0.265, 0.125),
        rot=(math.pi * 0.5, 0.0, 0.0),
        mat_index=1,
    )
    # Central plasma emitter core visible between the TwinProngs
    add_cylinder_between(bm_pl, (0.0, -0.42, 0.076), (0.0, -0.59, 0.076), 0.028, 0.022, 12, 0)
    new_mesh_object(bpy, "PlasmaCylinder", bm_pl, [mat_plasma, mat_steel], smooth=False)

    # 5) HeatVentEmber: glowing red-amber rear heat gauge slits
    bm_heat = bmesh.new()
    for i in range(3):
        add_box(bm_heat, (0.058, 0.016, 0.016), loc=(-0.025, 0.08 - i * 0.035, 0.142), bevel=0.002)
    add_box(bm_heat, (0.014, 0.095, 0.018), loc=(-0.082, -0.08, 0.112), bevel=0.002)
    new_mesh_object(bpy, "HeatVentEmber", bm_heat, mat_ember, smooth=False)

    add_muzzle_pivot(bpy, (0.0, -0.660, 0.076), 0.024, mat_prong)


# ---------------------------------------------------------------------------
# 4. vm-chainshot
# ---------------------------------------------------------------------------
def build_vm_chainshot(bpy: Any) -> None:
    mat_iron = make_material(bpy, "ChainshotIron", "#2A2F34", roughness=0.38, metallic=0.84)
    mat_obsidian = make_material(bpy, "ChainSphereObsidian", "#222528", roughness=0.30, metallic=0.88)
    mat_molten = make_material(
        bpy,
        "ChainSphereMolten",
        "#FF7A1C",
        roughness=0.22,
        metallic=0.10,
        emission_hex="#FF8A24",
        emission_strength=2.5,
    )
    mat_brass = make_material(bpy, "ChainshotBrass", "#B5893D", roughness=0.30, metallic=0.88)
    mat_bronze = make_material(bpy, "ChainshotBronze", "#7A562B", roughness=0.38, metallic=0.82)
    mat_steel = make_material(bpy, "ChainshotSpikes", "#8C969E", roughness=0.22, metallic=0.94)

    # 1) LauncherCradle: heavy forged-iron open-top gothic trough & spiked side rails
    bm_cradle = bmesh.new()
    # Heavy lower keel & rear breech block
    add_box(bm_cradle, (0.20, 0.64, 0.068), loc=(0.0, -0.22, 0.012), bevel=0.010, mat_index=0)
    add_box(bm_cradle, (0.19, 0.24, 0.155), loc=(0.0, 0.06, 0.072), bevel=0.012, mat_index=0)
    # Left & right open cradle walls framing the cannonball
    for sx in (-0.105, 0.105):
        add_box(bm_cradle, (0.042, 0.56, 0.115), loc=(sx, -0.28, 0.088), bevel=0.008, mat_index=0)
        # Spiked guide rail tips protruding cleanly forward along -Y
        add_cylinder_between(
            bm_cradle,
            (sx, -0.545, 0.095),
            (sx, -0.655, 0.098),
            0.026,
            0.004,
            segments=4,
            mat_index=1,
        )
        # Upper ridge iron teeth
        for k in range(3):
            add_cone(
                bm_cradle,
                0.015,
                0.003,
                0.036,
                segments=4,
                loc=(sx, -0.18 - k * 0.12, 0.158),
                rot=(0.0, 0.0, math.pi * 0.25),
                mat_index=1,
            )
    # Pistol grip & rear stock brace
    add_box(bm_cradle, (0.056, 0.082, 0.145), loc=(0.0, 0.08, -0.055), rot=(-0.28, 0.0, 0.0), bevel=0.008, mat_index=0)
    new_mesh_object(bpy, "LauncherCradle", bm_cradle, [mat_iron, mat_steel], smooth=False)

    # 2) ChainSphere: heavy spiked obsidian-iron cannonball w/ glowing molten crack veins
    bm_ball = bmesh.new()
    bc = Vector((0.0, -0.36, 0.128))
    add_blob(bm_ball, tuple(bc), (0.086, 0.086, 0.086), subdivisions=2, mat_index=0)
    # Glowing molten equatorial & meridian vein bands
    add_box(bm_ball, (0.178, 0.018, 0.022), loc=tuple(bc), bevel=0.002, mat_index=1)
    add_box(bm_ball, (0.022, 0.178, 0.018), loc=tuple(bc), bevel=0.002, mat_index=1)
    add_box(bm_ball, (0.018, 0.022, 0.178), loc=tuple(bc), bevel=0.002, mat_index=1)
    # 10 brutal steel spikes around the cannonball
    spike_angles = [
        (0.0, -1.0, 0.0),
        (0.85, -0.5, 0.2),
        (-0.85, -0.5, 0.2),
        (0.0, -0.5, 0.85),
        (0.0, -0.5, -0.85),
        (0.7, 0.3, 0.65),
        (-0.7, 0.3, 0.65),
        (0.7, 0.3, -0.65),
        (-0.7, 0.3, -0.65),
        (0.0, 0.6, 0.8),
    ]
    for dx, dy, dz in spike_angles:
        d = Vector((dx, dy, dz)).normalized()
        p0 = bc + d * 0.078
        p1 = bc + d * 0.138
        add_cylinder_between(bm_ball, tuple(p0), tuple(p1), 0.018, 0.002, segments=6, mat_index=2)
    new_mesh_object(bpy, "ChainSphere", bm_ball, [mat_obsidian, mat_molten, mat_steel], smooth=False)

    # 3) TetherChain: thick forged brass-iron link segments running from rear of sphere to winch
    bm_chain = bmesh.new()
    for i in range(6):
        cy = -0.25 + i * 0.048
        cz = 0.125 + math.sin(i * 0.5) * 0.012
        rot = (0.0, 0.0, 0.0) if i % 2 == 0 else (0.0, math.pi * 0.5, 0.0)
        add_box(bm_chain, (0.036, 0.052, 0.018), loc=(0.0, cy, cz), rot=rot, bevel=0.005)
    new_mesh_object(bpy, "TetherChain", bm_chain, mat_brass, smooth=False)

    # 4) BronzeWinch: heavy side-mounted bronze ratchet drum & crank wheel
    bm_winch = bmesh.new()
    add_cylinder_between(bm_winch, (0.095, 0.04, 0.088), (0.165, 0.04, 0.088), 0.068, 0.068, 12)
    add_cylinder_between(bm_winch, (-0.155, 0.04, 0.088), (-0.095, 0.04, 0.088), 0.056, 0.056, 12)
    # Ratchet teeth around right drum
    for i in range(8):
        a = (2.0 * math.pi * i) / 8
        add_box(
            bm_winch,
            (0.022, 0.024, 0.024),
            loc=(0.142, 0.04 + math.cos(a) * 0.072, 0.088 + math.sin(a) * 0.072),
            rot=(a, 0.0, 0.0),
        )
    new_mesh_object(bpy, "BronzeWinch", bm_winch, mat_bronze, smooth=False)

    add_muzzle_pivot(bpy, (0.0, -0.585, 0.115), 0.026, mat_iron)


# ---------------------------------------------------------------------------
# 5. vm-shredder (Skullcrusher)
# ---------------------------------------------------------------------------
def build_vm_shredder(bpy: Any) -> None:
    mat_iron = make_material(bpy, "ShredderIron", "#30353A", roughness=0.38, metallic=0.82)
    mat_drum = make_material(bpy, "ShredderGrinderSteel", "#5A6268", roughness=0.28, metallic=0.90)
    mat_brass = make_material(bpy, "ShredderBrassChain", "#C69749", roughness=0.30, metallic=0.88)
    mat_bone = make_material(bpy, "ShredderHopperBone", "#8E735B", roughness=0.78, metallic=0.0)
    mat_socket = make_material(bpy, "ShredderBoneDark", "#3B241D", roughness=0.86, metallic=0.0)
    mat_spike = make_material(bpy, "ShredderMuzzleSteel", "#768088", roughness=0.24, metallic=0.92)

    # 1) ChuteBody: wide industrial-gothic crusher frame with twin side mini-skulls (ref-09!)
    bm_body = bmesh.new()
    # Heavy rectangular feed box & rear trough
    add_box(bm_body, (0.21, 0.62, 0.115), loc=(0.0, -0.18, 0.048), bevel=0.010, mat_index=0)
    # Recessed open hopper walls on left/right
    for sx in (-0.098, 0.098):
        add_box(bm_body, (0.036, 0.44, 0.095), loc=(sx, -0.12, 0.115), bevel=0.006, mat_index=0)
    # Forward heavy rectangular barrel nozzle
    add_box(bm_body, (0.165, 0.24, 0.118), loc=(0.0, -0.54, 0.088), bevel=0.010, mat_index=0)
    # Twin sculpted mini-skulls mounted along left flank rail (ref-09 detail!)
    for sy in (-0.10, -0.22):
        add_blob(bm_body, (-0.122, sy, 0.105), (0.024, 0.032, 0.032), subdivisions=1, mat_index=1)
        add_box(bm_body, (0.018, 0.026, 0.020), loc=(-0.122, sy, 0.076), bevel=0.003, mat_index=1)
    # Pistol grip
    add_box(bm_body, (0.056, 0.082, 0.145), loc=(0.0, 0.08, -0.055), rot=(-0.28, 0.0, 0.0), bevel=0.008, mat_index=0)
    new_mesh_object(bpy, "ChuteBody", bm_body, [mat_iron, mat_bone], smooth=False)

    # 2) GrinderDrum: rotating spiked iron crusher wheel across top breech
    bm_drum = bmesh.new()
    add_cylinder_between(bm_drum, (-0.105, -0.30, 0.155), (0.105, -0.30, 0.155), 0.068, 0.068, 12)
    # 4 heavy circular saw-tooth discs & radial crusher spikes along the drum
    for dx in (-0.068, -0.022, 0.022, 0.068):
        add_cylinder_between(bm_drum, (dx - 0.008, -0.30, 0.155), (dx + 0.008, -0.30, 0.155), 0.078, 0.078, 10)
        for k in range(6):
            a = (2.0 * math.pi * k) / 6 + dx * 6.0
            add_box(
                bm_drum,
                (0.016, 0.022, 0.028),
                loc=(dx, -0.30 + math.cos(a) * 0.082, 0.155 + math.sin(a) * 0.082),
                rot=(a, 0.0, 0.0),
            )
    new_mesh_object(bpy, "GrinderDrum", bm_drum, mat_drum, smooth=False)

    # 3) BrassChains: twin visible drive chains & sprockets flanking the hopper
    bm_ch = bmesh.new()
    for sx in (-0.118, 0.118):
        # Front & rear brass drive sprockets
        add_cylinder_between(bm_ch, (sx - 0.012, -0.30, 0.155), (sx + 0.012, -0.30, 0.155), 0.044, 0.044, 8)
        add_cylinder_between(bm_ch, (sx - 0.012, -0.02, 0.125), (sx + 0.012, -0.02, 0.125), 0.036, 0.036, 8)
        # Chain link runs top & bottom
        for i in range(6):
            t = i / 5.0
            cy = -0.30 + t * 0.28
            add_box(bm_ch, (0.016, 0.030, 0.014), loc=(sx, cy, 0.194 - t * 0.034))
            add_box(bm_ch, (0.016, 0.030, 0.014), loc=(sx, cy, 0.114 - t * 0.022))
    new_mesh_object(bpy, "BrassChains", bm_ch, mat_brass, smooth=False)

    # 4) HopperSkull: sculpted weathered bone human cranium seated inside open rear hopper
    bm_sk = bmesh.new()
    # Cranium dome
    add_blob(bm_sk, (0.0, -0.09, 0.158), (0.072, 0.092, 0.078), subdivisions=2, mat_index=0)
    # Brow ridge & cheekbones
    add_box(bm_sk, (0.115, 0.036, 0.024), loc=(0.0, -0.165, 0.168), bevel=0.005, mat_index=0)
    add_box(bm_sk, (0.095, 0.056, 0.044), loc=(0.0, -0.155, 0.122), bevel=0.008, mat_index=0)
    # Deep dark eye sockets & nasal cavity facing forward-up
    add_blob(bm_sk, (-0.028, -0.176, 0.152), (0.020, 0.016, 0.018), subdivisions=1, mat_index=1)
    add_blob(bm_sk, (0.028, -0.176, 0.152), (0.020, 0.016, 0.018), subdivisions=1, mat_index=1)
    add_cone(
        bm_sk,
        0.014,
        0.004,
        0.024,
        segments=4,
        loc=(0.0, -0.184, 0.132),
        rot=(math.pi * 0.5, 0.0, 0.0),
        mat_index=1,
    )
    new_mesh_object(bpy, "HopperSkull", bm_sk, [mat_bone, mat_socket], smooth=False)

    # 5) MuzzleSpikes: serrated iron deflector prongs pointing cleanly forward along -Y
    bm_sp = bmesh.new()
    for sx in (-0.078, 0.078):
        for sz in (0.045, 0.125):
            add_cylinder_between(
                bm_sp,
                (sx, -0.645, sz),
                (sx, -0.735, sz),
                0.018,
                0.003,
                segments=4,
            )
    new_mesh_object(bpy, "MuzzleSpikes", bm_sp, mat_spike, smooth=False)

    add_muzzle_pivot(bpy, (0.0, -0.675, 0.088), 0.032, mat_iron)


# ---------------------------------------------------------------------------
# 6. vm-impaler
# ---------------------------------------------------------------------------
def build_vm_impaler(bpy: Any) -> None:
    mat_barrel = make_material(bpy, "ImpalerBrushedIron", "#50565C", roughness=0.34, metallic=0.86)
    mat_dark = make_material(bpy, "ImpalerGothicRail", "#2C3035", roughness=0.38, metallic=0.82)
    mat_brass = make_material(bpy, "ImpalerBrassDrum", "#B5945B", roughness=0.32, metallic=0.86)
    mat_spike = make_material(bpy, "ImpalerRailSpike", "#9AA4AC", roughness=0.22, metallic=0.94)
    mat_blood = make_material(bpy, "ImpalerBattleSplatter", "#4D1412", roughness=0.58, metallic=0.20)

    # 1) RivetedBarrel: elongated battle-scarred cylindrical iron barrel w/ heavy collar bands (ref-07!)
    bm_bar = bmesh.new()
    add_cylinder_between(bm_bar, (0.0, -0.05, 0.078), (0.0, -0.72, 0.078), 0.058, 0.052, 16, 0)
    # Stepped reinforced barrel collars with rivets
    for cy, rad in [(-0.18, 0.068), (-0.38, 0.064), (-0.56, 0.062), (-0.69, 0.065)]:
        add_cone(
            bm_bar,
            rad,
            rad,
            0.036,
            segments=12,
            loc=(0.0, cy, 0.078),
            rot=(math.pi * 0.5, 0.0, 0.0),
            mat_index=1,
        )
        for k in range(6):
            a = (2.0 * math.pi * k) / 6 + math.pi / 6
            add_box(
                bm_bar,
                (0.012, 0.012, 0.012),
                loc=(math.cos(a) * (rad + 0.004), cy, 0.078 + math.sin(a) * (rad + 0.004)),
                mat_index=0,
            )
    # Subtle crimson battle-wear collar accents near muzzle
    add_cone(
        bm_bar,
        0.057,
        0.056,
        0.085,
        segments=12,
        loc=(0.0, -0.625, 0.078),
        rot=(math.pi * 0.5, 0.0, 0.0),
        mat_index=2,
    )
    new_mesh_object(bpy, "RivetedBarrel", bm_bar, [mat_barrel, mat_dark, mat_blood], smooth=False)

    # 2) GothicRails: arched twin top iron guide rails, breech housing & grip
    bm_rail = bmesh.new()
    # Rear breech chassis
    add_box(bm_rail, (0.142, 0.30, 0.135), loc=(0.0, 0.06, 0.065), bevel=0.012)
    # Twin arched top gothic guide rails running along barrel
    for sx in (-0.056, 0.056):
        add_box(bm_rail, (0.022, 0.62, 0.032), loc=(sx, -0.34, 0.145), bevel=0.004)
        # Rail stanchion arches
        for ry in (-0.12, -0.34, -0.58):
            add_box(bm_rail, (0.024, 0.036, 0.055), loc=(sx, ry, 0.118), bevel=0.003)
    # Front iron sight ring
    add_box(bm_rail, (0.088, 0.024, 0.042), loc=(0.0, -0.68, 0.155), bevel=0.004)
    # Grip & heavy rear stock
    add_box(bm_rail, (0.054, 0.078, 0.145), loc=(0.0, 0.08, -0.055), rot=(-0.26, 0.0, 0.0), bevel=0.008)
    add_box(bm_rail, (0.076, 0.16, 0.095), loc=(0.0, 0.22, 0.038), bevel=0.010)
    new_mesh_object(bpy, "GothicRails", bm_rail, mat_dark, smooth=False)

    # 3) BrassDrum: weathered brass cylindrical rotary spike magazine at breech (ref-07!)
    bm_drum = bmesh.new()
    add_cylinder_between(bm_drum, (0.0, 0.11, 0.092), (0.0, -0.10, 0.092), 0.074, 0.074, 14, 0)
    # Fluted chamber grooves around the brass cylinder
    for k in range(8):
        a = (2.0 * math.pi * k) / 8
        add_cylinder_between(
            bm_drum,
            (math.cos(a) * 0.076, 0.10, 0.092 + math.sin(a) * 0.076),
            (math.cos(a) * 0.076, -0.09, 0.092 + math.sin(a) * 0.076),
            0.014,
            0.014,
            6,
            1,
        )
    new_mesh_object(bpy, "BrassDrum", bm_drum, [mat_brass, mat_dark], smooth=False)

    # 4) LoadedSpike: heavy tapered steel railway-spike bolt protruding straight along -Y
    bm_sp = bmesh.new()
    add_cylinder_between(bm_sp, (0.0, -0.60, 0.078), (0.0, -0.82, 0.078), 0.022, 0.016, 6)
    add_cylinder_between(bm_sp, (0.0, -0.82, 0.078), (0.0, -0.925, 0.078), 0.018, 0.002, 4)
    new_mesh_object(bpy, "LoadedSpike", bm_sp, mat_spike, smooth=False)

    add_muzzle_pivot(bpy, (0.0, -0.735, 0.078), 0.028, mat_dark)


# ---------------------------------------------------------------------------
# 7. vm-bfc (Ballistic Force Crossbow)
# ---------------------------------------------------------------------------
def build_vm_bfc(bpy: Any) -> None:
    mat_iron = make_material(bpy, "BfcDarkIron", "#2A2E33", roughness=0.34, metallic=0.86)
    mat_steel = make_material(bpy, "BfcLimbSteel", "#3C4248", roughness=0.30, metallic=0.88)
    mat_bronze = make_material(bpy, "BfcBronzeFiligree", "#C89B3C", roughness=0.28, metallic=0.90)
    mat_cable = make_material(
        bpy,
        "BfcPlasmaCable",
        "#7EE6F2",
        roughness=0.20,
        metallic=0.10,
        emission_hex="#7EE6F2",
        emission_strength=2.2,
    )
    mat_bolt_core = make_material(
        bpy,
        "BfcEmeraldCore",
        "#7CFF9E",
        roughness=0.18,
        metallic=0.10,
        emission_hex="#7CFF9E",
        emission_strength=3.0,
    )
    mat_bolt_gold = make_material(
        bpy,
        "BfcGoldEdge",
        "#FFE58F",
        roughness=0.24,
        metallic=0.75,
        emission_hex="#FFE58F",
        emission_strength=1.4,
    )

    # 1) CrossbowStock: ornate dark-iron & aged-bronze gothic spine
    bm_st = bmesh.new()
    add_box(bm_st, (0.115, 0.78, 0.092), loc=(0.0, -0.22, 0.048), bevel=0.012, mat_index=0)
    # Recessed flight rail channel & bronze cheek plates
    for sx in (-0.052, 0.052):
        add_box(bm_st, (0.024, 0.72, 0.036), loc=(sx, -0.24, 0.102), bevel=0.005, mat_index=1)
    # Heavy gothic stirrup & prods riser head
    add_box(bm_st, (0.22, 0.14, 0.135), loc=(0.0, -0.58, 0.068), bevel=0.012, mat_index=0)
    add_box(bm_st, (0.17, 0.06, 0.115), loc=(0.0, -0.66, 0.062), bevel=0.008, mat_index=1)
    # Rear grip & ornate stock butt
    add_box(bm_st, (0.058, 0.088, 0.145), loc=(0.0, 0.08, -0.055), rot=(-0.28, 0.0, 0.0), bevel=0.008, mat_index=0)
    add_box(bm_st, (0.084, 0.16, 0.118), loc=(0.0, 0.21, 0.028), bevel=0.010, mat_index=0)
    new_mesh_object(bpy, "CrossbowStock", bm_st, [mat_iron, mat_bronze], smooth=False)

    # 2) BowLimbs: wide sweeping horned dark-steel torsion arms w/ bronze filigree ribs
    bm_limbs = bmesh.new()
    for side in (-1.0, 1.0):
        # Inner limb segment sweeping out and back
        p0 = (side * 0.095, -0.58, 0.088)
        p1 = (side * 0.30, -0.49, 0.108)
        p2 = (side * 0.49, -0.34, 0.128)
        add_cylinder_between(bm_limbs, p0, p1, 0.044, 0.034, 8, mat_index=0)
        add_cylinder_between(bm_limbs, p1, p2, 0.034, 0.022, 8, mat_index=0)
        # Sweeping lower twin prod limb for menacing gothic quad-limb silhouette
        q0 = (side * 0.095, -0.58, 0.045)
        q1 = (side * 0.28, -0.50, 0.032)
        q2 = (side * 0.46, -0.35, 0.052)
        add_cylinder_between(bm_limbs, q0, q1, 0.032, 0.024, 8, mat_index=0)
        add_cylinder_between(bm_limbs, q1, q2, 0.024, 0.016, 8, mat_index=0)
        # Bronze filigree pulley cam & horn finial at wingtip
        add_cylinder_between(
            bm_limbs,
            (side * 0.48, -0.34, 0.045),
            (side * 0.48, -0.34, 0.145),
            0.032,
            0.032,
            10,
            mat_index=1,
        )
        add_cone(
            bm_limbs,
            0.024,
            0.003,
            0.105,
            segments=4,
            loc=(side * 0.535, -0.30, 0.155),
            rot=(math.radians(-35), side * math.radians(48), 0.0),
            mat_index=1,
        )
    new_mesh_object(bpy, "BowLimbs", bm_limbs, [mat_steel, mat_bronze], smooth=False)

    # 3) TensionCables: glowing taut plasma-steel strings from pulley cams to bolt nock
    bm_cab = bmesh.new()
    for side in (-1.0, 1.0):
        add_cylinder_between(bm_cab, (side * 0.47, -0.34, 0.115), (0.0, -0.04, 0.115), 0.007, 0.007, 6)
        add_cylinder_between(bm_cab, (side * 0.47, -0.34, 0.062), (0.0, -0.04, 0.095), 0.006, 0.006, 6)
    new_mesh_object(bpy, "TensionCables", bm_cab, mat_cable, smooth=False)

    # 4) ColossalBolt: massive winged quarrel bolt with blazing emerald-gold energy core
    bm_bolt = bmesh.new()
    # Glowing emerald main shaft core
    add_cylinder_between(bm_bolt, (0.0, -0.03, 0.112), (0.0, -0.68, 0.112), 0.022, 0.028, 10, mat_index=0)
    # Blazing emerald crystal warhead tip pointing cleanly straight along -Y
    add_cylinder_between(bm_bolt, (0.0, -0.68, 0.112), (0.0, -0.85, 0.112), 0.044, 0.003, 4, mat_index=0)
    # Winged golden-edge broadhead blades & rear fletching fins
    for sx in (-1.0, 1.0):
        add_box(
            bm_bolt,
            (0.082, 0.11, 0.012),
            loc=(sx * 0.046, -0.68, 0.112),
            rot=(0.0, 0.0, sx * 0.45),
            bevel=0.002,
            mat_index=1,
        )
        add_box(
            bm_bolt,
            (0.056, 0.095, 0.010),
            loc=(sx * 0.034, -0.11, 0.112),
            rot=(0.0, 0.0, sx * 0.30),
            bevel=0.002,
            mat_index=1,
        )
    new_mesh_object(bpy, "ColossalBolt", bm_bolt, [mat_bolt_core, mat_bolt_gold], smooth=False)

    add_muzzle_pivot(bpy, (0.0, -0.665, 0.068), 0.022, mat_iron)


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "vm-combat-shotgun"))
    builders = {
        "vm-combat-shotgun": build_vm_combat_shotgun,
        "vm-super-shotgun": build_vm_super_shotgun,
        "vm-accelerator": build_vm_accelerator,
        "vm-chainshot": build_vm_chainshot,
        "vm-shredder": build_vm_shredder,
        "vm-impaler": build_vm_impaler,
        "vm-bfc": build_vm_bfc,
    }
    fn = builders.get(variant)
    if fn is None:
        raise ValueError(f"Unknown weapon viewmodel variant: {variant}")
    fn(bpy)
