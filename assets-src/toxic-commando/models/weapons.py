"""Procedural Blender generator for Toxic Commando FPS Viewmodel Weapons.

Variants (via params["variant"]):
  - "assault-rifle": M4-Tactical AR (Ref 05: matte black + safety orange handguard/stock + red-dot optic)
  - "holo-shotgun":  Trench Holo Shotgun (Ref 08: dark gunmetal ribbed shroud + hazard-yellow/tan EOTech sight)
  - "flamethrower":  Sludge-Melter Flamethrower (charcoal industrial body + acid-green twin fuel tanks + orange pilot flame)
  - "wonderboy-bat": WONDERBOY Studded Bat (Ref 07: matte-black bat + crimson crown/stripes + metallic hex bolts)

All firearms point along -Y in Blender (+Z forward in glTF) with grip centered near (0, 0, 0) (pivot: preserve).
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
    roughness: float = 0.45,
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
        if emission_hex is not None and "Emission Color" in bsdf.inputs:
            er, eg, eb = hex_color(emission_hex)
            bsdf.inputs["Emission Color"].default_value = (er, eg, eb, 1.0)
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def new_mesh_object(bpy: Any, name: str, bm: bmesh.types.BMesh, mat: Any) -> Any:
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
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)), verts=tmp.verts
    )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_cylinder_between(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float,
    segments: int = 10,
    cap_ends: bool = True,
) -> None:
    v0 = Vector(p0)
    v1 = Vector(p1)
    delta = v1 - v0
    length = delta.length
    if length < 1e-6:
        return
    mid = (v0 + v1) * 0.5
    quat = Vector((0.0, 0.0, 1.0)).rotation_difference(delta.normalized())
    tmp = bmesh.new()
    bmesh.ops.create_cone(
        tmp,
        cap_ends=cap_ends,
        cap_tris=False,
        segments=segments,
        radius1=r0,
        radius2=r1,
        depth=length,
    )
    xform = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_hollow_tube_y(
    bm: bmesh.types.BMesh,
    y_back: float,
    y_front: float,
    z_center: float,
    r_inner: float,
    r_outer: float,
    segments: int = 14,
) -> None:
    """Adds a true hollow open-ended circular tube along the Y axis so ADS sees straight through it."""
    verts_bo = []
    verts_bi = []
    verts_fo = []
    verts_fi = []
    for i in range(segments):
        ang = (2.0 * math.pi * i) / segments
        ca = math.cos(ang)
        sa = math.sin(ang)
        verts_bo.append(bm.verts.new((ca * r_outer, y_back, z_center + sa * r_outer)))
        verts_bi.append(bm.verts.new((ca * r_inner, y_back, z_center + sa * r_inner)))
        verts_fo.append(bm.verts.new((ca * r_outer, y_front, z_center + sa * r_outer)))
        verts_fi.append(bm.verts.new((ca * r_inner, y_front, z_center + sa * r_inner)))

    for i in range(segments):
        j = (i + 1) % segments
        for quad in (
            (verts_bo[i], verts_bo[j], verts_fo[j], verts_fo[i]),  # outer wall
            (verts_bi[j], verts_bi[i], verts_fi[i], verts_fi[j]),  # inner wall
            (verts_bo[j], verts_bo[i], verts_bi[i], verts_bi[j]),  # back bezel
            (verts_fo[i], verts_fo[j], verts_fi[j], verts_fi[i]),  # front bezel
        ):
            try:
                bm.faces.new(quad)
            except ValueError:
                pass


def build_assault_rifle(bpy: Any) -> None:
    """Ref 05 M4-Tactical AR: matte black receiver + safety orange handguard/stock + circular red-dot optic."""
    # 4 materials (<= 5 budget)
    mat_black = make_material(bpy, "ARMatteBlack", "#212529", roughness=0.42, metallic=0.48)
    mat_orange = make_material(bpy, "ARSafetyOrange", "#D94A22", roughness=0.38, metallic=0.08)
    mat_steel = make_material(bpy, "ARTacticalSteel", "#64748B", roughness=0.30, metallic=0.82)
    mat_optic = make_material(
        bpy,
        "AROpticGlow",
        "#FF3B1F",
        roughness=0.12,
        metallic=0.0,
        emission_hex="#FF3B1F",
        emission_strength=3.4,
    )

    bm_black = bmesh.new()
    # Upper & lower receiver block
    add_box(bm_black, (0.048, 0.215, 0.072), (0.0, -0.025, 0.055))
    # Pistol grip centered right near (0,0,0)
    add_box(bm_black, (0.036, 0.048, 0.115), (0.0, 0.015, -0.030), (0.34, 0.0, 0.0))
    # Trigger guard
    add_box(bm_black, (0.022, 0.068, 0.010), (0.0, -0.028, -0.016))
    # Curved 30-round magazine (2 angled segments)
    add_box(bm_black, (0.034, 0.062, 0.092), (0.0, -0.096, -0.024), (-0.12, 0.0, 0.0))
    add_box(bm_black, (0.034, 0.060, 0.088), (0.0, -0.114, -0.104), (-0.30, 0.0, 0.0))
    # Core handguard inner spine
    add_box(bm_black, (0.042, 0.220, 0.052), (0.0, -0.240, 0.062))
    # Buffer tube & collapsible stock body (+Y rear)
    add_cylinder_between(bm_black, (0.0, 0.080, 0.066), (0.0, 0.255, 0.066), 0.018, 0.018, segments=10)
    add_box(bm_black, (0.040, 0.135, 0.105), (0.0, 0.215, 0.032))
    add_box(bm_black, (0.042, 0.018, 0.116), (0.0, 0.285, 0.030))  # rubber buttpad
    # Hollow open-through circular tactical red-dot reflex sight on top rail (see-through ADS!)
    add_box(bm_black, (0.032, 0.056, 0.020), (0.0, -0.050, 0.104))  # mount riser
    add_hollow_tube_y(
        bm_black,
        y_back=-0.015,
        y_front=-0.088,
        z_center=0.142,
        r_inner=0.024,
        r_outer=0.030,
        segments=14,
    )
    add_cylinder_between(bm_black, (0.0, -0.052, 0.172), (0.0, -0.052, 0.179), 0.009, 0.009, segments=8)
    # Charging handle T-latch
    add_box(bm_black, (0.056, 0.018, 0.014), (0.0, 0.088, 0.086))
    new_mesh_object(bpy, "ARBody", bm_black, mat_black)

    bm_orange = bmesh.new()
    # Vivid safety-orange vented handguard shroud plates (left, right, bottom, top accents)
    for sx in (-1.0, 1.0):
        add_box(bm_orange, (0.014, 0.205, 0.042), (sx * 0.027, -0.242, 0.060))
    add_box(bm_orange, (0.046, 0.185, 0.014), (0.0, -0.238, 0.034))
    # Safety-orange rear stock sleeve & collar (exact Ref 05 visual signature!)
    add_cylinder_between(bm_orange, (0.0, 0.115, 0.066), (0.0, 0.160, 0.066), 0.023, 0.023, segments=10)
    add_box(bm_orange, (0.046, 0.095, 0.048), (0.0, 0.222, 0.064))
    new_mesh_object(bpy, "AROrangeTrim", bm_orange, mat_orange)

    bm_steel = bmesh.new()
    # Barrel & compensator muzzle brake pointing -Y
    add_cylinder_between(bm_steel, (0.0, -0.340, 0.064), (0.0, -0.455, 0.064), 0.0125, 0.012, segments=10)
    add_cylinder_between(bm_steel, (0.0, -0.450, 0.064), (0.0, -0.495, 0.064), 0.016, 0.015, segments=8)
    # Top Picatinny rail teeth along receiver & handguard
    for i in range(9):
        ry = 0.045 - i * 0.042
        add_box(bm_steel, (0.024, 0.022, 0.008), (0.0, ry, 0.094))
    # Bolt carrier & ejection port plate on +X side
    add_box(bm_steel, (0.008, 0.068, 0.020), (0.025, -0.048, 0.064))
    # Trigger blade
    add_box(bm_steel, (0.007, 0.010, 0.024), (0.0, -0.024, 0.002), (0.30, 0.0, 0.0))
    new_mesh_object(bpy, "ARSteel", bm_steel, mat_steel)

    bm_optic = bmesh.new()
    # Floating pinpoint red-dot reticle + subtle inner ring ticks inside the hollow optic window
    add_box(bm_optic, (0.0032, 0.003, 0.0032), (0.0, -0.052, 0.142))
    # Tiny side & bottom index ticks anchored to the inner rim (leave center completely clear)
    add_box(bm_optic, (0.0045, 0.003, 0.0018), (-0.020, -0.052, 0.142))
    add_box(bm_optic, (0.0045, 0.003, 0.0018), (0.020, -0.052, 0.142))
    add_box(bm_optic, (0.0018, 0.003, 0.0045), (0.0, -0.052, 0.122))
    new_mesh_object(bpy, "AROpticLens", bm_optic, mat_optic)


def build_holo_shotgun(bpy: Any) -> None:
    """Ref 08 Trench Holo Shotgun: chunky ribbed gunmetal shroud + hazard-yellow/tan EOTech sight."""
    # 5 materials (<= 5 budget)
    mat_gun = make_material(bpy, "ShotgunDarkGunmetal", "#23282E", roughness=0.38, metallic=0.62)
    mat_grip = make_material(bpy, "ShotgunPolymerGrip", "#16191D", roughness=0.72, metallic=0.05)
    mat_steel = make_material(bpy, "ShotgunChromeSteel", "#768494", roughness=0.26, metallic=0.86)
    mat_hazard = make_material(bpy, "ShotgunHazardYellow", "#E0B84C", roughness=0.36, metallic=0.12)
    mat_reticle = make_material(
        bpy,
        "ShotgunHoloGlow",
        "#FF4526",
        roughness=0.10,
        metallic=0.0,
        emission_hex="#FF4526",
        emission_strength=3.6,
    )

    bm_gun = bmesh.new()
    # Heavy tactical receiver
    add_box(bm_gun, (0.056, 0.250, 0.088), (0.0, -0.020, 0.052))
    # Ribbed futuristic upper barrel heat shroud (Ref 08 signature!)
    add_box(bm_gun, (0.052, 0.340, 0.058), (0.0, -0.310, 0.068))
    # Side cooling fins along shroud
    for i in range(6):
        fy = -0.175 - i * 0.050
        add_box(bm_gun, (0.058, 0.020, 0.044), (0.0, fy, 0.068))
    # Rectangular EOTech holo sight inner frame & base on top rail
    add_box(bm_gun, (0.048, 0.095, 0.026), (0.0, -0.040, 0.108))
    add_box(bm_gun, (0.010, 0.086, 0.058), (-0.024, -0.040, 0.146))
    add_box(bm_gun, (0.010, 0.086, 0.058), (0.024, -0.040, 0.146))
    add_box(bm_gun, (0.058, 0.086, 0.012), (0.0, -0.040, 0.176))
    new_mesh_object(bpy, "ShotgunGunmetal", bm_gun, mat_gun)

    bm_grip = bmesh.new()
    # Ergonomic angled shotgun stock & grip near (0,0,0)
    add_box(bm_grip, (0.040, 0.052, 0.110), (0.0, 0.032, -0.025), (0.42, 0.0, 0.0))
    add_box(bm_grip, (0.044, 0.175, 0.095), (0.0, 0.180, 0.010), (-0.12, 0.0, 0.0))
    add_box(bm_grip, (0.048, 0.022, 0.112), (0.0, 0.272, 0.002))
    # Chunky ribbed pump forend under barrel
    add_cylinder_between(bm_grip, (0.0, -0.175, 0.018), (0.0, -0.375, 0.018), 0.030, 0.028, segments=10)
    for i in range(5):
        py = -0.195 - i * 0.038
        add_cylinder_between(bm_grip, (0.0, py, 0.018), (0.0, py - 0.014, 0.018), 0.034, 0.034, segments=10)
    # Trigger guard
    add_box(bm_grip, (0.022, 0.072, 0.010), (0.0, -0.015, -0.022))
    new_mesh_object(bpy, "ShotgunGrip", bm_grip, mat_grip)

    bm_steel = bmesh.new()
    # Main wide 12-gauge barrel bore & underbarrel mag tube
    add_cylinder_between(bm_steel, (0.0, -0.455, 0.068), (0.0, -0.535, 0.068), 0.019, 0.018, segments=10)
    add_cylinder_between(bm_steel, (0.0, -0.130, 0.018), (0.0, -0.485, 0.018), 0.016, 0.016, segments=10)
    # Tactical flashlight / laser pod clamped at barrel tip
    add_cylinder_between(bm_steel, (-0.034, -0.380, 0.042), (-0.034, -0.475, 0.042), 0.014, 0.015, segments=8)
    # Top rail ribs & ejection bolt
    for i in range(6):
        add_box(bm_steel, (0.026, 0.022, 0.008), (0.0, 0.070 - i * 0.042, 0.098))
    add_box(bm_steel, (0.010, 0.080, 0.024), (0.029, -0.040, 0.058))
    new_mesh_object(bpy, "ShotgunSteel", bm_steel, mat_steel)

    bm_hazard = bmesh.new()
    # Hazard-yellow/tan EOTech outer protective hood & receiver racing stripes (Ref 08 pop!)
    add_box(bm_hazard, (0.066, 0.074, 0.012), (0.0, -0.040, 0.184))
    for sx in (-1.0, 1.0):
        add_box(bm_hazard, (0.008, 0.074, 0.064), (sx * 0.031, -0.040, 0.150))
        add_box(bm_hazard, (0.008, 0.145, 0.014), (sx * 0.030, -0.295, 0.086))
    # Front sight post glow accent
    add_box(bm_hazard, (0.012, 0.018, 0.018), (0.0, -0.470, 0.104))
    new_mesh_object(bpy, "ShotgunHazardTrim", bm_hazard, mat_hazard)

    bm_reticle = bmesh.new()
    # Open see-through holographic sight reticle: pinpoint center dot + 4 micro EOTech ticks
    add_box(bm_reticle, (0.0032, 0.003, 0.0032), (0.0, -0.042, 0.148))
    add_box(bm_reticle, (0.0055, 0.003, 0.0018), (-0.013, -0.042, 0.148))
    add_box(bm_reticle, (0.0055, 0.003, 0.0018), (0.013, -0.042, 0.148))
    add_box(bm_reticle, (0.0018, 0.003, 0.0055), (0.0, -0.042, 0.161))
    add_box(bm_reticle, (0.0018, 0.003, 0.0055), (0.0, -0.042, 0.135))
    new_mesh_object(bpy, "ShotgunHoloReticle", bm_reticle, mat_reticle)


def build_flamethrower(bpy: Any) -> None:
    """Sludge-Melter Flamethrower: charcoal industrial body + acid-green twin tanks + glowing orange pilot flame."""
    # 5 materials (<= 5 budget)
    mat_dark = make_material(bpy, "FlamerCharcoal", "#23272D", roughness=0.44, metallic=0.64)
    mat_green = make_material(bpy, "FlamerAcidGreen", "#4CC438", roughness=0.34, metallic=0.14)
    mat_steel = make_material(bpy, "FlamerSteelPipe", "#94A3B8", roughness=0.28, metallic=0.86)
    mat_hazard = make_material(bpy, "FlamerHazardBand", "#F59E20", roughness=0.40, metallic=0.10)
    mat_flame = make_material(
        bpy,
        "FlamerPilotFlame",
        "#FF881A",
        roughness=0.15,
        metallic=0.0,
        emission_hex="#FF6A00",
        emission_strength=4.2,
    )

    bm_dark = bmesh.new()
    # Heavy industrial receiver chassis
    add_box(bm_dark, (0.076, 0.280, 0.095), (0.0, -0.040, 0.056))
    # Grip near (0,0,0) + rear stabilizer stock
    add_box(bm_dark, (0.038, 0.050, 0.112), (0.0, 0.025, -0.030), (0.28, 0.0, 0.0))
    add_box(bm_dark, (0.046, 0.160, 0.076), (0.0, 0.165, 0.035))
    # Forward grip bar
    add_box(bm_dark, (0.036, 0.042, 0.092), (0.0, -0.250, -0.020), (-0.18, 0.0, 0.0))
    # Perforated chunky nozzle heat shield barrel
    add_cylinder_between(bm_dark, (0.0, -0.175, 0.068), (0.0, -0.490, 0.068), 0.036, 0.032, segments=10)
    # Flared nozzle bell
    add_cylinder_between(bm_dark, (0.0, -0.485, 0.068), (0.0, -0.540, 0.068), 0.032, 0.044, segments=10)
    # Top carry handle arch
    add_box(bm_dark, (0.028, 0.190, 0.020), (0.0, -0.050, 0.145))
    add_box(bm_dark, (0.028, 0.026, 0.046), (0.0, 0.035, 0.120))
    add_box(bm_dark, (0.028, 0.026, 0.046), (0.0, -0.135, 0.120))
    new_mesh_object(bpy, "FlamerChassis", bm_dark, mat_dark)

    bm_green = bmesh.new()
    # Twin side-mounted acid-green pressurized napalm canisters
    for sx in (-1.0, 1.0):
        add_cylinder_between(
            bm_green, (sx * 0.068, 0.030, 0.026), (sx * 0.068, -0.210, 0.026), 0.042, 0.042, segments=10
        )
        # Domed canister end caps
        add_cylinder_between(
            bm_green, (sx * 0.068, -0.210, 0.026), (sx * 0.068, -0.242, 0.026), 0.042, 0.022, segments=10
        )
        add_cylinder_between(
            bm_green, (sx * 0.068, 0.030, 0.026), (sx * 0.068, 0.060, 0.026), 0.042, 0.022, segments=10
        )
    new_mesh_object(bpy, "FlamerFuelTanks", bm_green, mat_green)

    bm_steel = bmesh.new()
    # Pressure manifold pipes, fuel feed tubes, heat shroud cooling rings, pilot igniter bracket
    for sx in (-1.0, 1.0):
        add_cylinder_between(
            bm_steel, (sx * 0.068, -0.242, 0.026), (sx * 0.034, -0.295, 0.062), 0.012, 0.012, segments=8
        )
        # Tank clamp straps
        for cy in (-0.020, -0.155):
            add_cylinder_between(
                bm_steel, (sx * 0.068, cy, 0.026), (sx * 0.068, cy - 0.018, 0.026), 0.046, 0.046, segments=10
            )
    # Heat shield barrel rings
    for i in range(4):
        ry = -0.240 - i * 0.068
        add_cylinder_between(bm_steel, (0.0, ry, 0.068), (0.0, ry - 0.016, 0.068), 0.041, 0.041, segments=10)
    # Pilot igniter lance extending under nozzle
    add_cylinder_between(bm_steel, (0.0, -0.420, 0.022), (0.0, -0.560, 0.022), 0.009, 0.008, segments=8)
    add_cylinder_between(bm_steel, (0.0, -0.556, 0.022), (0.0, -0.556, 0.056), 0.008, 0.007, segments=8)
    new_mesh_object(bpy, "FlamerSteel", bm_steel, mat_steel)

    bm_hazard = bmesh.new()
    # Hazard warning stripe collar on nozzle & pressure gauge face
    add_cylinder_between(bm_hazard, (0.0, -0.455, 0.068), (0.0, -0.482, 0.068), 0.039, 0.039, segments=10)
    add_cylinder_between(bm_hazard, (0.046, -0.020, 0.095), (0.046, -0.020, 0.118), 0.020, 0.020, segments=8)
    new_mesh_object(bpy, "FlamerHazard", bm_hazard, mat_hazard)

    bm_flame = bmesh.new()
    # Blazing glowing pilot flame diamond at nozzle tip
    add_cylinder_between(bm_flame, (0.0, -0.556, 0.054), (0.0, -0.570, 0.098), 0.016, 0.003, segments=7)
    add_cylinder_between(bm_flame, (0.0, -0.528, 0.068), (0.0, -0.552, 0.068), 0.024, 0.012, segments=8)
    new_mesh_object(bpy, "FlamerPilotGlow", bm_flame, mat_flame)


def build_wonderboy_bat(bpy: Any) -> None:
    """Ref 07 WONDERBOY Studded Baseball Bat: upright (+Z) with slight forward (-Y) lean, grip at (0,0,0)."""
    # 4 materials (<= 4 budget)
    mat_black = make_material(bpy, "WonderboyMatteBlack", "#1B2026", roughness=0.40, metallic=0.22)
    mat_grip = make_material(bpy, "WonderboyTapeGrip", "#2C323B", roughness=0.80, metallic=0.04)
    mat_crimson = make_material(bpy, "WonderboyCrimson", "#C92424", roughness=0.34, metallic=0.12)
    mat_bolts = make_material(bpy, "WonderboySteelBolts", "#94A3B8", roughness=0.25, metallic=0.88)

    # Slight forward lean (-Y) so bat sits naturally upright in first-person hand
    tilt = Euler((-0.26, 0.0, 0.0), "XYZ").to_matrix().to_4x4()

    def bat_pt(z_local: float, x_off: float = 0.0, y_off: float = 0.0) -> tuple[float, float, float]:
        v = tilt @ Vector((x_off, y_off, z_local))
        return (v.x, v.y, v.z)

    # 1. Matte-black tapered baseball bat barrel
    bm_black = bmesh.new()
    segments_z = [
        (0.16, 0.016, 0.020),
        (0.32, 0.020, 0.029),
        (0.48, 0.029, 0.039),
        (0.67, 0.039, 0.041),
    ]
    z_prev = 0.06
    for z_next, r0, r1 in segments_z:
        add_cylinder_between(bm_black, bat_pt(z_prev), bat_pt(z_next), r0, r1, segments=10)
        z_prev = z_next
    new_mesh_object(bpy, "WonderboyBarrel", bm_black, mat_black)

    # 2. Ribbed taped grip handle & pommel knob centered at (0,0,0)
    bm_grip = bmesh.new()
    add_cylinder_between(bm_grip, bat_pt(-0.075), bat_pt(-0.052), 0.026, 0.022, segments=8)
    add_cylinder_between(bm_grip, bat_pt(-0.052), bat_pt(0.068), 0.017, 0.017, segments=8)
    for i in range(3):
        gz = -0.036 + i * 0.034
        add_cylinder_between(bm_grip, bat_pt(gz), bat_pt(gz + 0.014), 0.0195, 0.0195, segments=8)
    new_mesh_object(bpy, "WonderboyGrip", bm_grip, mat_grip)

    # 3. Crimson red crown cap, barrel collar & longitudinal WONDERBOY racing stripes (Ref 07!)
    bm_crimson = bmesh.new()
    add_cylinder_between(bm_crimson, bat_pt(0.665), bat_pt(0.714), 0.041, 0.030, segments=10)
    add_cylinder_between(bm_crimson, bat_pt(0.712), bat_pt(0.730), 0.030, 0.012, segments=10)
    # Crimson decorative collar ring below bolt head
    add_cylinder_between(bm_crimson, bat_pt(0.405), bat_pt(0.430), 0.036, 0.037, segments=10)
    # Twin crimson side lettering/stripe inlays along barrel
    for ang_deg in (-35.0, 35.0, 145.0, 215.0):
        ang = math.radians(ang_deg)
        p0 = bat_pt(0.43, math.cos(ang) * 0.037, math.sin(ang) * 0.037)
        p1 = bat_pt(0.65, math.cos(ang) * 0.041, math.sin(ang) * 0.041)
        add_cylinder_between(bm_crimson, p0, p1, 0.0055, 0.0055, segments=5)
    new_mesh_object(bpy, "WonderboyCrimson", bm_crimson, mat_crimson)

    # 4. Chunky Metallic Steel Hex Bolts & Nuts Studded Radially Around Upper Head!
    bm_bolts = bmesh.new()
    bolt_rows = [
        (0.47, 0.038, 0.0),
        (0.54, 0.040, 45.0),
        (0.61, 0.041, 15.0),
        (0.67, 0.039, 60.0),
    ]
    for bz, br, phase_deg in bolt_rows:
        for k in range(4):
            ang = math.radians(phase_deg + k * 90.0)
            cx, cy = math.cos(ang), math.sin(ang)
            p_in = bat_pt(bz, cx * (br - 0.006), cy * (br - 0.006))
            p_mid = bat_pt(bz, cx * (br + 0.016), cy * (br + 0.016))
            p_tip = bat_pt(bz, cx * (br + 0.028), cy * (br + 0.028))
            # Hex nut washer + threaded bolt shank
            add_cylinder_between(bm_bolts, p_in, p_mid, 0.012, 0.012, segments=6)
            add_cylinder_between(bm_bolts, p_mid, p_tip, 0.0068, 0.0045, segments=5)
    # Top crown bolt spike
    add_cylinder_between(bm_bolts, bat_pt(0.720), bat_pt(0.756), 0.013, 0.008, segments=6)
    new_mesh_object(bpy, "WonderboyBolts", bm_bolts, mat_bolts)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "assault-rifle")
    if variant == "assault-rifle":
        build_assault_rifle(bpy)
    elif variant == "holo-shotgun":
        build_holo_shotgun(bpy)
    elif variant == "flamethrower":
        build_flamethrower(bpy)
    elif variant == "wonderboy-bat":
        build_wonderboy_bat(bpy)
    else:
        raise ValueError(f"Unknown weapons variant: {variant!r}")
