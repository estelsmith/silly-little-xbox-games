"""Procedural Blender generators for all 19 buried treasures + the Ancient 811 Utility Vault.

Variants (via params["variant"]):
  Topsoil:
    - "bottlecap", "sprinkler", "copper-scrap", "garden-gnome", "quartz"
  Clay:
    - "iron-ore", "silver-coin", "brick-phone", "hoa-sign"
  Limestone:
    - "gold-nugget", "fossil", "emerald", "bowling-ball"
  Basalt:
    - "ruby", "sapphire", "time-capsule"
  Deep Cavern:
    - "diamond", "meteorite", "golden-flamingo"
  Finale:
    - "vault-811"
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
    roughness: float = 0.52,
    metallic: float = 0.0,
    emission: tuple[float, float, float] | None = None,
    emission_strength: float = 0.0,
) -> Any:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        bsdf.inputs["Base Color"].default_value = (color[0], color[1], color[2], 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if emission is not None and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (
                emission[0],
                emission[1],
                emission[2],
                1.0,
            )
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def new_mesh_object(bpy: Any, name: str, bm: bmesh.types.BMesh, mat: Any) -> Any:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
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
    bmesh.ops.transform(tmp, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)), verts=tmp.verts)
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
    segments: int = 12,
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
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
    jitter: float = 0.0,
    seed: int = 1,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivisions, radius=radius)
    if jitter > 0.0:
        for idx, v in enumerate(tmp.verts):
            h = math.sin((idx + 1) * 12.9898 + seed * 78.233) * 43758.5453
            frac = h - math.floor(h)
            v.co *= 1.0 + (frac - 0.5) * 2.0 * jitter
    xform = (
        Matrix.Translation(Vector(loc))
        @ Euler(rot, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
    )
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_crystal_spire(
    bm: bmesh.types.BMesh,
    radius: float,
    height: float,
    tip_height: float,
    sides: int = 6,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    """Create a pointed hexagonal crystal prism starting at local z=0 up to z=height+tip_height."""
    tmp = bmesh.new()
    bot_ring = []
    mid_ring = []
    for i in range(sides):
        a = (i / sides) * math.pi * 2.0
        ca, sa = math.cos(a), math.sin(a)
        bot_ring.append(tmp.verts.new((ca * radius, sa * radius, 0.0)))
        mid_ring.append(tmp.verts.new((ca * radius * 0.88, sa * radius * 0.88, height)))
    tip = tmp.verts.new((0.0, 0.0, height + tip_height))
    tmp.faces.new(list(reversed(bot_ring)))
    for i in range(sides):
        ni = (i + 1) % sides
        tmp.faces.new([bot_ring[i], bot_ring[ni], mid_ring[ni], mid_ring[i]])
        tmp.faces.new([mid_ring[i], mid_ring[ni], tip])
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_tube_path(
    bm: bmesh.types.BMesh,
    points: list[tuple[float, float, float]],
    radii: list[float],
    segments: int = 8,
) -> None:
    for i in range(len(points) - 1):
        p0 = Vector(points[i])
        p1 = Vector(points[i + 1])
        diff = p1 - p0
        seg_len = diff.length
        if seg_len < 1e-5:
            continue
        mid = (p0 + p1) * 0.5
        quat = Vector((0.0, 0.0, 1.0)).rotation_difference(diff.normalized())
        add_cylinder(
            bm,
            radii[i],
            radii[i + 1],
            seg_len * 1.08,
            segments=segments,
            loc=(mid.x, mid.y, mid.z),
            rot=tuple(quat.to_euler("XYZ")),
        )


# ---------------------------------------------------------------------------
# Individual treasure builders
# ---------------------------------------------------------------------------


def build_bottlecap(bpy: Any) -> None:
    red_mat = make_material(bpy, "CapRed", (0.88, 0.18, 0.14), roughness=0.36, metallic=0.25)
    cream_mat = make_material(bpy, "CapLogoCream", (0.96, 0.92, 0.80), roughness=0.42)
    steel_mat = make_material(bpy, "CapUndersideSteel", (0.76, 0.78, 0.82), roughness=0.35, metallic=0.40)

    # Tilted crown cap so silhouette reads immediately from eye level
    tilt = (0.45, 0.0, 0.0)

    cap_bm = bmesh.new()
    # Main domed cap disc
    add_cylinder(cap_bm, 0.17, 0.16, 0.042, segments=16, loc=(0.0, 0.0, 0.02), rot=tilt)
    # 16 crimped flutes around the skirt
    flute_count = 16
    tilt_m = Euler(tilt, "XYZ").to_matrix().to_4x4()
    for i in range(flute_count):
        a = (i / flute_count) * math.pi * 2.0
        p = tilt_m @ Vector((math.cos(a) * 0.175, math.sin(a) * 0.175, -0.004))
        add_cylinder(
            cap_bm,
            0.022,
            0.015,
            0.052,
            segments=6,
            loc=(p.x, p.y, p.z),
            rot=(tilt[0], tilt[1], a),
        )
    new_mesh_object(bpy, "BottlecapBody", cap_bm, red_mat)

    # Cream retro stripe & center emblem on top face
    logo_bm = bmesh.new()
    p_top = tilt_m @ Vector((0.0, 0.0, 0.044))
    add_cylinder(logo_bm, 0.095, 0.095, 0.01, segments=12, loc=(p_top.x, p_top.y, p_top.z), rot=tilt)
    p_bar = tilt_m @ Vector((0.0, 0.0, 0.047))
    add_box(logo_bm, (0.24, 0.042, 0.01), loc=(p_bar.x, p_bar.y, p_bar.z), rot=tilt)
    new_mesh_object(bpy, "BottlecapEmblem", logo_bm, cream_mat)

    # Metallic underside liner
    under_bm = bmesh.new()
    p_bot = tilt_m @ Vector((0.0, 0.0, -0.008))
    add_cylinder(under_bm, 0.145, 0.145, 0.016, segments=14, loc=(p_bot.x, p_bot.y, p_bot.z), rot=tilt)
    new_mesh_object(bpy, "BottlecapLiner", under_bm, steel_mat)


def build_sprinkler(bpy: Any) -> None:
    brass_mat = make_material(bpy, "SprinklerBrass", (0.86, 0.68, 0.24), roughness=0.34, metallic=0.45)
    steel_mat = make_material(bpy, "SprinklerSteel", (0.74, 0.78, 0.84), roughness=0.35, metallic=0.42)
    green_mat = make_material(bpy, "SprinklerSpike", (0.20, 0.56, 0.24), roughness=0.58)

    # Green garden spike base & collar
    base_bm = bmesh.new()
    add_cylinder(base_bm, 0.012, 0.042, 0.18, segments=8, loc=(0.0, 0.0, -0.10))
    add_cylinder(base_bm, 0.068, 0.062, 0.036, segments=10, loc=(0.0, 0.0, 0.0))
    new_mesh_object(bpy, "SprinklerBase", base_bm, green_mat)

    # Brass impact turret head, angled nozzle & counterweight
    brass_bm = bmesh.new()
    add_cylinder(brass_bm, 0.036, 0.036, 0.09, segments=10, loc=(0.0, 0.0, 0.06))
    # Main tilted spray nozzle tube
    add_cylinder(
        brass_bm,
        0.022,
        0.015,
        0.19,
        segments=8,
        loc=(0.065, 0.0, 0.13),
        rot=(0.0, 1.12, 0.0),
    )
    # Rear counterweight arm
    add_box(brass_bm, (0.11, 0.032, 0.032), loc=(-0.055, 0.0, 0.09), bevel=0.005)
    # Impact spoon deflector
    add_box(brass_bm, (0.085, 0.045, 0.016), loc=(0.11, -0.032, 0.14), rot=(0.0, -0.4, 0.35), bevel=0.003)
    new_mesh_object(bpy, "SprinklerBrassHead", brass_bm, brass_mat)

    # Top coil spring & adjustment pin
    steel_bm = bmesh.new()
    add_cylinder(steel_bm, 0.026, 0.026, 0.048, segments=10, loc=(0.0, 0.0, 0.135))
    add_cylinder(steel_bm, 0.01, 0.01, 0.075, segments=8, loc=(0.0, 0.0, 0.17))
    new_mesh_object(bpy, "SprinklerSpring", steel_bm, steel_mat)


def build_ore_chunk(
    bpy: Any,
    ore_color: tuple[float, float, float],
    rock_color: tuple[float, float, float],
    seed: int,
    *,
    pure_nugget: bool = False,
    emission: tuple[float, float, float] | None = None,
    emission_strength: float = 0.0,
) -> None:
    ore_mat = make_material(
        bpy,
        "OreMetal",
        ore_color,
        roughness=0.28 if pure_nugget else 0.34,
        metallic=0.45,
        emission=emission,
        emission_strength=emission_strength,
    )
    rock_mat = make_material(bpy, "HostRock", rock_color, roughness=0.84)

    if not pure_nugget:
        rock_bm = bmesh.new()
        add_icosphere(rock_bm, 0.19, subdivisions=2, scale=(1.15, 0.92, 0.85), jitter=0.22, seed=seed)
        add_icosphere(
            rock_bm, 0.11, subdivisions=1, loc=(0.11, -0.05, -0.04), jitter=0.18, seed=seed + 5
        )
        new_mesh_object(bpy, "HostMatrix", rock_bm, rock_mat)

    ore_bm = bmesh.new()
    if pure_nugget:
        # Pure chunky multi-lobed gold nugget
        add_icosphere(ore_bm, 0.17, subdivisions=2, scale=(1.2, 0.88, 0.82), jitter=0.24, seed=seed)
        add_icosphere(
            ore_bm, 0.12, subdivisions=1, loc=(0.12, 0.06, 0.05), scale=(1.1, 0.9, 0.8), jitter=0.2, seed=seed + 3
        )
        add_icosphere(
            ore_bm, 0.10, subdivisions=1, loc=(-0.11, -0.06, -0.05), jitter=0.2, seed=seed + 9
        )
        add_icosphere(ore_bm, 0.08, subdivisions=1, loc=(0.02, -0.10, 0.09), jitter=0.18, seed=seed + 13)
    else:
        # Bright metallic mineral veins poking out of host rock
        vein_spots = [
            ((0.12, 0.08, 0.08), 0.085),
            ((-0.11, -0.07, 0.09), 0.078),
            ((0.04, -0.13, -0.05), 0.075),
            ((-0.09, 0.11, -0.06), 0.072),
            ((0.14, -0.02, -0.08), 0.068),
        ]
        for idx, (pos, rad) in enumerate(vein_spots):
            add_icosphere(ore_bm, rad, subdivisions=1, loc=pos, jitter=0.25, seed=seed + idx * 7)
    new_mesh_object(bpy, "OreVeins", ore_bm, ore_mat)


def build_garden_gnome(bpy: Any) -> None:
    hat_mat = make_material(bpy, "GnomeHatRed", (0.90, 0.15, 0.18), roughness=0.52)
    tunic_mat = make_material(bpy, "GnomeTunicBlue", (0.18, 0.44, 0.78), roughness=0.58)
    beard_mat = make_material(bpy, "GnomeBeardWhite", (0.95, 0.95, 0.96), roughness=0.72)
    skin_mat = make_material(bpy, "GnomeSkin", (0.95, 0.74, 0.60), roughness=0.62)
    boot_mat = make_material(bpy, "GnomeBoots", (0.18, 0.15, 0.14), roughness=0.65)
    buckle_mat = make_material(bpy, "GnomeBuckle", (0.95, 0.78, 0.20), roughness=0.35, metallic=0.4)

    # Tall iconic pointy gnome hat (tilted slightly back for charm)
    hat_bm = bmesh.new()
    add_cylinder(hat_bm, 0.115, 0.012, 0.26, segments=10, loc=(0.0, 0.015, 0.27), rot=(-0.14, 0.0, 0.0))
    add_cylinder(hat_bm, 0.122, 0.118, 0.026, segments=10, loc=(0.0, 0.0, 0.145))
    new_mesh_object(bpy, "GnomeHat", hat_bm, hat_mat)

    # Blue tunic torso + arms
    tunic_bm = bmesh.new()
    add_cylinder(tunic_bm, 0.13, 0.105, 0.18, segments=10, loc=(0.0, 0.0, -0.02))
    for side in (-1.0, 1.0):
        add_cylinder(
            tunic_bm,
            0.036,
            0.032,
            0.13,
            segments=8,
            loc=(side * 0.115, -0.01, 0.0),
            rot=(0.2, side * 0.45, 0.0),
        )
    new_mesh_object(bpy, "GnomeTunic", tunic_bm, tunic_mat)

    # Round face + big button nose + little hands
    skin_bm = bmesh.new()
    add_icosphere(skin_bm, 0.088, subdivisions=2, loc=(0.0, -0.005, 0.105))
    add_icosphere(skin_bm, 0.032, subdivisions=1, loc=(0.0, -0.095, 0.105), scale=(1.1, 1.15, 0.95))
    for side in (-1.0, 1.0):
        add_icosphere(skin_bm, 0.028, subdivisions=1, loc=(side * 0.135, -0.04, -0.045))
    new_mesh_object(bpy, "GnomeSkinParts", skin_bm, skin_mat)

    # Glorious bushy white beard
    beard_bm = bmesh.new()
    add_cylinder(beard_bm, 0.018, 0.095, 0.17, segments=8, loc=(0.0, -0.068, 0.008), rot=(0.24, 0.0, 0.0))
    add_icosphere(beard_bm, 0.068, subdivisions=1, loc=(0.0, -0.075, 0.055), scale=(1.25, 0.85, 0.85))
    new_mesh_object(bpy, "GnomeBeard", beard_bm, beard_mat)

    # Black belt + chunky boots
    boot_bm = bmesh.new()
    add_cylinder(boot_bm, 0.126, 0.122, 0.032, segments=10, loc=(0.0, 0.0, -0.04))
    for side in (-1.0, 1.0):
        add_box(boot_bm, (0.072, 0.11, 0.065), loc=(side * 0.062, -0.018, -0.14), bevel=0.012)
    new_mesh_object(bpy, "GnomeBoots", boot_bm, boot_mat)

    buckle_bm = bmesh.new()
    add_box(buckle_bm, (0.048, 0.026, 0.042), loc=(0.0, -0.125, -0.04), bevel=0.004)
    new_mesh_object(bpy, "GnomeBuckle", buckle_bm, buckle_mat)


def build_crystal_cluster(
    bpy: Any,
    crystal_color: tuple[float, float, float],
    emission_color: tuple[float, float, float],
    base_color: tuple[float, float, float],
    spires: list[tuple[float, float, float, tuple[float, float, float], tuple[float, float, float]]],
    *,
    emission_strength: float = 0.85,
) -> None:
    crys_mat = make_material(
        bpy,
        "CrystalMat",
        crystal_color,
        roughness=0.18,
        metallic=0.12,
        emission=emission_color,
        emission_strength=emission_strength,
    )
    base_mat = make_material(bpy, "CrystalBaseRock", base_color, roughness=0.84)

    base_bm = bmesh.new()
    add_icosphere(base_bm, 0.14, subdivisions=1, loc=(0.0, 0.0, -0.06), scale=(1.25, 1.15, 0.62), jitter=0.18, seed=4)
    new_mesh_object(bpy, "CrystalBase", base_bm, base_mat)

    crys_bm = bmesh.new()
    for rad, h, tip_h, loc, rot in spires:
        add_crystal_spire(crys_bm, rad, h, tip_h, sides=6, loc=loc, rot=rot)
    new_mesh_object(bpy, "CrystalSpires", crys_bm, crys_mat)


def build_silver_coin_stash(bpy: Any) -> None:
    silver_mat = make_material(
        bpy,
        "SilverCoinMat",
        (0.86, 0.90, 0.96),
        roughness=0.24,
        metallic=0.45,
        emission=(0.14, 0.16, 0.20),
        emission_strength=0.3,
    )
    pouch_mat = make_material(bpy, "CoinPouchBrown", (0.48, 0.28, 0.15), roughness=0.78)
    cord_mat = make_material(bpy, "CoinPouchCord", (0.86, 0.72, 0.24), roughness=0.55)

    # Small spilled leather coin pouch behind the stacks
    pouch_bm = bmesh.new()
    add_icosphere(pouch_bm, 0.11, subdivisions=2, loc=(-0.06, 0.05, 0.0), scale=(1.1, 0.95, 0.85))
    add_cylinder(pouch_bm, 0.042, 0.065, 0.065, segments=8, loc=(-0.10, 0.08, 0.08), rot=(0.45, -0.35, 0.0))
    new_mesh_object(bpy, "CoinPouch", pouch_bm, pouch_mat)

    cord_bm = bmesh.new()
    add_cylinder(cord_bm, 0.048, 0.048, 0.022, segments=10, loc=(-0.09, 0.072, 0.062), rot=(0.45, -0.35, 0.0))
    new_mesh_object(bpy, "CoinCord", cord_bm, cord_mat)

    # Gleaming stacks + leaning hero coins
    coin_bm = bmesh.new()
    # Stack 1 (tall)
    for i in range(6):
        add_cylinder(
            coin_bm, 0.062, 0.062, 0.017, segments=14, loc=(0.07 + (i % 2) * 0.005, -0.02, -0.08 + i * 0.02)
        )
    # Stack 2 (medium)
    for i in range(4):
        add_cylinder(coin_bm, 0.060, 0.060, 0.017, segments=14, loc=(-0.02, -0.09, -0.08 + i * 0.02))
    # Big propped-up standing coin facing front
    add_cylinder(
        coin_bm, 0.075, 0.075, 0.019, segments=14, loc=(0.09, -0.10, 0.0), rot=(1.22, 0.22, -0.25)
    )
    add_cylinder(
        coin_bm, 0.064, 0.064, 0.017, segments=14, loc=(-0.10, -0.08, -0.06), rot=(0.35, 0.28, 0.0)
    )
    new_mesh_object(bpy, "SilverCoins", coin_bm, silver_mat)


def build_brick_phone(bpy: Any) -> None:
    body_mat = make_material(bpy, "PhoneNavyBody", (0.18, 0.28, 0.46), roughness=0.45, metallic=0.10)
    face_mat = make_material(bpy, "PhoneSilverBezel", (0.74, 0.78, 0.84), roughness=0.42, metallic=0.25)
    screen_mat = make_material(
        bpy,
        "PhoneLcdGreen",
        (0.42, 0.78, 0.34),
        roughness=0.22,
        emission=(0.36, 0.82, 0.28),
        emission_strength=1.1,
    )
    key_mat = make_material(bpy, "PhoneRubberKeys", (0.12, 0.14, 0.18), roughness=0.68)

    # Chunky 1998 candybar handset body
    body_bm = bmesh.new()
    add_box(body_bm, (0.145, 0.082, 0.31), loc=(0.0, 0.0, 0.0), bevel=0.016)
    new_mesh_object(bpy, "PhoneBody", body_bm, body_mat)

    # Silver front faceplate bezel
    face_bm = bmesh.new()
    add_box(face_bm, (0.124, 0.018, 0.265), loc=(0.0, -0.038, 0.008), bevel=0.008)
    new_mesh_object(bpy, "PhoneBezel", face_bm, face_mat)

    # Glowing monochrome green LCD screen ("94% Bat")
    screen_bm = bmesh.new()
    add_box(screen_bm, (0.096, 0.012, 0.082), loc=(0.0, -0.046, 0.072), bevel=0.003)
    new_mesh_object(bpy, "PhoneScreen", screen_bm, screen_mat)

    # Stubby rubber antenna + 3x4 keypad grid + earpiece slit
    key_bm = bmesh.new()
    add_cylinder(key_bm, 0.016, 0.011, 0.13, segments=8, loc=(0.044, 0.006, 0.21))
    add_icosphere(key_bm, 0.015, subdivisions=1, loc=(0.044, 0.006, 0.275))
    # Earpiece
    add_box(key_bm, (0.048, 0.01, 0.012), loc=(0.0, -0.048, 0.128))
    # Nav button
    add_box(key_bm, (0.044, 0.014, 0.022), loc=(0.0, -0.048, 0.008), bevel=0.003)
    # 3x4 keypad buttons
    for r in range(4):
        for c in range(3):
            kx = (c - 1) * 0.034
            kz = -0.030 - r * 0.026
            add_box(key_bm, (0.024, 0.014, 0.017), loc=(kx, -0.048, kz), bevel=0.002)
    new_mesh_object(bpy, "PhoneKeys", key_bm, key_mat)


def build_hoa_sign(bpy: Any) -> None:
    board_mat = make_material(bpy, "HoaBoardYellow", (0.98, 0.82, 0.18), roughness=0.45)
    frame_mat = make_material(bpy, "HoaDarkHeader", (0.14, 0.16, 0.20), roughness=0.55)
    stamp_mat = make_material(
        bpy,
        "HoaRedViolation",
        (0.88, 0.16, 0.16),
        roughness=0.42,
        emission=(0.35, 0.05, 0.05),
        emission_strength=0.45,
    )
    wood_mat = make_material(bpy, "HoaStakeWood", (0.50, 0.34, 0.18), roughness=0.80)

    # Wooden yard stake
    stake_bm = bmesh.new()
    add_box(stake_bm, (0.038, 0.028, 0.24), loc=(0.0, 0.018, -0.13), bevel=0.003)
    new_mesh_object(bpy, "HoaStake", stake_bm, wood_mat)

    # Bright yellow violation placard
    board_bm = bmesh.new()
    add_box(board_bm, (0.30, 0.024, 0.24), loc=(0.0, 0.0, 0.05), bevel=0.006)
    new_mesh_object(bpy, "HoaPlacard", board_bm, board_mat)

    # Dark header bar + border trim + simulated text lines
    frame_bm = bmesh.new()
    add_box(frame_bm, (0.28, 0.014, 0.052), loc=(0.0, -0.012, 0.128), bevel=0.003)
    for ly in (0.068, 0.038, 0.008):
        add_box(frame_bm, (0.21, 0.008, 0.014), loc=(0.0, -0.012, ly))
    new_mesh_object(bpy, "HoaTextBars", frame_bm, frame_mat)

    # Bold tilted red "FINE / VIOLATION" stamp seal + exclamation badge
    stamp_bm = bmesh.new()
    add_box(stamp_bm, (0.18, 0.016, 0.048), loc=(0.015, -0.015, -0.028), rot=(0.0, 0.18, 0.0), bevel=0.004)
    # Exclamation triangle badge on header
    add_cylinder(stamp_bm, 0.026, 0.004, 0.042, segments=3, loc=(-0.10, -0.016, 0.128), rot=(0.0, 0.0, math.pi))
    new_mesh_object(bpy, "HoaStamp", stamp_bm, stamp_mat)


def build_ammonite_fossil(bpy: Any) -> None:
    rock_mat = make_material(bpy, "LimestoneSlab", (0.52, 0.50, 0.46), roughness=0.86)
    shell_mat = make_material(bpy, "AmmoniteShell", (0.86, 0.76, 0.56), roughness=0.52)
    rib_mat = make_material(bpy, "AmmoniteRibs", (0.68, 0.56, 0.38), roughness=0.62)

    # Rough limestone matrix slab
    slab_bm = bmesh.new()
    add_icosphere(slab_bm, 0.20, subdivisions=2, loc=(0.0, 0.03, 0.0), scale=(1.15, 0.42, 1.05), jitter=0.14, seed=11)
    new_mesh_object(bpy, "FossilSlab", slab_bm, rock_mat)

    # Logarithmic spiral ammonite shell protruding from the front (-Y) face
    shell_bm = bmesh.new()
    rib_bm = bmesh.new()
    steps = 26
    pts = []
    rads = []
    for i in range(steps):
        t = i / (steps - 1)
        ang = t * math.pi * 4.2
        r = 0.016 + 0.125 * (t**1.35)
        tube_r = 0.012 + 0.042 * (t**1.2)
        px = math.cos(ang) * r
        pz = math.sin(ang) * r
        py = -0.042 - tube_r * 0.25
        pts.append((px, py, pz))
        rads.append(tube_r)
        if i > 4 and i % 2 == 0:
            # Radial rib collar around the shell whorl
            tang_ang = ang + math.pi * 0.5
            add_cylinder(
                rib_bm,
                tube_r * 1.12,
                tube_r * 1.12,
                0.012,
                segments=8,
                loc=(px, py, pz),
                rot=(0.0, -tang_ang + math.pi * 0.5, 0.0),
            )
    add_tube_path(shell_bm, pts, rads, segments=8)
    new_mesh_object(bpy, "AmmoniteShell", shell_bm, shell_mat)
    new_mesh_object(bpy, "AmmoniteRibs", rib_bm, rib_mat)


def build_bowling_ball(bpy: Any) -> None:
    purple_mat = make_material(bpy, "BowlingPurple", (0.56, 0.14, 0.74), roughness=0.22, metallic=0.12)
    swirl_mat = make_material(bpy, "BowlingSwirl", (0.82, 0.36, 0.96), roughness=0.22, metallic=0.12)
    hole_mat = make_material(bpy, "BowlingHoles", (0.06, 0.05, 0.08), roughness=0.85)

    # Glossy faceted bowling ball sphere
    ball_bm = bmesh.new()
    add_icosphere(ball_bm, 0.18, subdivisions=2)
    new_mesh_object(bpy, "BowlingBallSphere", ball_bm, purple_mat)

    # Retro 1974 diagonal stripe belt around ball
    swirl_bm = bmesh.new()
    add_cylinder(swirl_bm, 0.184, 0.184, 0.038, segments=16, loc=(0.0, 0.0, 0.0), rot=(0.42, 0.35, 0.0))
    new_mesh_object(bpy, "BowlingBallBand", swirl_bm, swirl_mat)

    # 3 classic dark finger grip holes (2 fingers + 1 thumb)
    holes_bm = bmesh.new()
    hole_dirs = [
        Vector((-0.24, -0.82, 0.52)).normalized(),
        Vector((0.24, -0.82, 0.52)).normalized(),
        Vector((0.0, -0.95, -0.26)).normalized(),
    ]
    for idx, d in enumerate(hole_dirs):
        rad = 0.025 if idx == 2 else 0.021
        pos = d * 0.172
        quat = Vector((0.0, 0.0, 1.0)).rotation_difference(d)
        add_cylinder(
            holes_bm,
            rad,
            rad,
            0.024,
            segments=8,
            loc=(pos.x, pos.y, pos.z),
            rot=tuple(quat.to_euler("XYZ")),
        )
    new_mesh_object(bpy, "BowlingBallHoles", holes_bm, hole_mat)


def build_sapphire_geode(bpy: Any) -> None:
    shell_mat = make_material(bpy, "GeodeOuterStone", (0.36, 0.34, 0.38), roughness=0.86)
    rim_mat = make_material(bpy, "GeodeAgateRim", (0.76, 0.84, 0.94), roughness=0.45)
    crys_mat = make_material(
        bpy,
        "SapphireCrystals",
        (0.16, 0.48, 0.98),
        roughness=0.18,
        metallic=0.15,
        emission=(0.14, 0.46, 0.98),
        emission_strength=1.15,
    )

    # Cracked half-egg stone shell facing front (-Y)
    shell_bm = bmesh.new()
    add_icosphere(shell_bm, 0.20, subdivisions=2, loc=(0.0, 0.05, 0.0), scale=(1.05, 0.72, 1.18), jitter=0.12, seed=21)
    # Trim front flat-ish by scaling verts with y < -0.015 back
    for v in shell_bm.verts:
        if v.co.y < -0.01:
            v.co.y = -0.01 + (v.co.y + 0.01) * 0.12
    new_mesh_object(bpy, "GeodeShell", shell_bm, shell_mat)

    # Pale banded agate ring framing the crystal pocket
    rim_bm = bmesh.new()
    segs = 12
    for i in range(segs):
        a = (i / segs) * math.pi * 2.0
        rx = math.cos(a) * 0.165
        rz = math.sin(a) * 0.19
        add_box(rim_bm, (0.042, 0.036, 0.095), loc=(rx, -0.022, rz), rot=(0.0, -a, 0.0), bevel=0.006)
    new_mesh_object(bpy, "GeodeRim", rim_bm, rim_mat)

    # Sparkling sapphire crystal cluster bursting from inside cavity
    crys_bm = bmesh.new()
    spires = [
        (0.048, 0.11, 0.065, (0.0, -0.01, 0.01), (1.42, 0.0, 0.0)),
        (0.038, 0.095, 0.055, (-0.06, -0.01, 0.06), (1.28, -0.35, 0.0)),
        (0.038, 0.095, 0.055, (0.06, -0.01, 0.05), (1.32, 0.35, 0.0)),
        (0.034, 0.085, 0.05, (-0.05, -0.01, -0.06), (1.72, -0.28, 0.0)),
        (0.034, 0.085, 0.05, (0.05, -0.01, -0.05), (1.68, 0.3, 0.0)),
    ]
    for rad, h, tip_h, loc, rot in spires:
        add_crystal_spire(crys_bm, rad, h, tip_h, sides=6, loc=loc, rot=rot)
    new_mesh_object(bpy, "SapphireCluster", crys_bm, crys_mat)


def build_time_capsule(bpy: Any) -> None:
    steel_mat = make_material(bpy, "CapsuleSteel", (0.72, 0.76, 0.82), roughness=0.32, metallic=0.45)
    brass_mat = make_material(bpy, "CapsuleBrass", (0.90, 0.64, 0.18), roughness=0.36, metallic=0.42)
    stripe_mat = make_material(bpy, "CapsuleOrange", (0.94, 0.42, 0.12), roughness=0.44)
    bolt_mat = make_material(bpy, "CapsuleDarkBolt", (0.20, 0.24, 0.30), roughness=0.50, metallic=0.35)

    # Tilted riveted stainless cylinder
    tilt = (0.0, 0.42, 0.0)
    tilt_m = Euler(tilt, "XYZ").to_matrix().to_4x4()

    body_bm = bmesh.new()
    add_cylinder(body_bm, 0.105, 0.105, 0.34, segments=12, rot=tilt)
    # Domed end caps
    for side in (-1.0, 1.0):
        p = tilt_m @ Vector((0.0, 0.0, side * 0.175))
        add_icosphere(body_bm, 0.102, subdivisions=1, loc=(p.x, p.y, p.z), rot=tilt, scale=(1.0, 1.0, 0.55))
    new_mesh_object(bpy, "CapsuleBody", body_bm, steel_mat)

    # Brass bolted end flanges + 1986 badge plate
    brass_bm = bmesh.new()
    for sz in (-0.14, 0.14):
        p = tilt_m @ Vector((0.0, 0.0, sz))
        add_cylinder(brass_bm, 0.125, 0.125, 0.036, segments=12, loc=(p.x, p.y, p.z), rot=tilt)
    p_badge = tilt_m @ Vector((0.0, -0.105, 0.0))
    add_box(brass_bm, (0.095, 0.022, 0.082), loc=(p_badge.x, p_badge.y, p_badge.z), rot=tilt, bevel=0.004)
    new_mesh_object(bpy, "CapsuleFlanges", brass_bm, brass_mat)

    # Retro 1986 orange center band
    stripe_bm = bmesh.new()
    add_cylinder(stripe_bm, 0.112, 0.112, 0.062, segments=12, rot=tilt)
    new_mesh_object(bpy, "CapsuleBand", stripe_bm, stripe_mat)

    # Flange rivets
    bolts_bm = bmesh.new()
    for sz in (-0.14, 0.14):
        for i in range(6):
            a = (i / 6) * math.pi * 2.0
            p = tilt_m @ Vector((math.cos(a) * 0.124, math.sin(a) * 0.124, sz))
            add_icosphere(bolts_bm, 0.014, subdivisions=1, loc=(p.x, p.y, p.z))
    new_mesh_object(bpy, "CapsuleBolts", bolts_bm, bolt_mat)


def build_diamond_core(bpy: Any) -> None:
    dia_mat = make_material(
        bpy,
        "DiamondCoreMat",
        (0.76, 0.97, 1.0),
        roughness=0.10,
        metallic=0.22,
        emission=(0.50, 0.94, 1.0),
        emission_strength=1.45,
    )
    shard_mat = make_material(
        bpy,
        "DiamondAccentMat",
        (0.45, 0.85, 1.0),
        roughness=0.14,
        metallic=0.20,
        emission=(0.28, 0.78, 1.0),
        emission_strength=0.95,
    )

    # Hero cut double-pyramid brilliant diamond
    bm = bmesh.new()
    sides = 8
    crown_r = 0.12
    girdle_r = 0.18
    table_z = 0.12
    girdle_z = 0.04
    culet_z = -0.19

    table_ring = []
    girdle_ring = []
    for i in range(sides):
        a = (i / sides) * math.pi * 2.0
        table_ring.append(bm.verts.new((math.cos(a) * crown_r, math.sin(a) * crown_r, table_z)))
        girdle_ring.append(bm.verts.new((math.cos(a) * girdle_r, math.sin(a) * girdle_r, girdle_z)))
    culet = bm.verts.new((0.0, 0.0, culet_z))
    bm.faces.new(table_ring)
    for i in range(sides):
        ni = (i + 1) % sides
        bm.faces.new([girdle_ring[i], girdle_ring[ni], table_ring[ni], table_ring[i]])
        bm.faces.new([girdle_ring[ni], girdle_ring[i], culet])
    new_mesh_object(bpy, "DiamondMain", bm, dia_mat)

    # Orbiting mini crystal shards
    shards_bm = bmesh.new()
    for i in range(3):
        a = (i / 3) * math.pi * 2.0 + 0.4
        sx = math.cos(a) * 0.15
        sy = math.sin(a) * 0.15
        add_crystal_spire(
            shards_bm, 0.032, 0.06, 0.05, sides=6, loc=(sx, sy, -0.05), rot=(0.45 * math.sin(a), -0.45 * math.cos(a), a)
        )
    new_mesh_object(bpy, "DiamondShards", shards_bm, shard_mat)


def build_meteorite(bpy: Any) -> None:
    rock_mat = make_material(bpy, "MeteoriteIron", (0.20, 0.18, 0.22), roughness=0.62, metallic=0.35)
    magma_mat = make_material(
        bpy,
        "MeteoriteMoltenCore",
        (0.98, 0.44, 0.12),
        roughness=0.25,
        emission=(1.0, 0.42, 0.10),
        emission_strength=2.2,
    )

    rock_bm = bmesh.new()
    add_icosphere(rock_bm, 0.19, subdivisions=2, scale=(1.15, 0.95, 0.9), jitter=0.22, seed=31)
    add_icosphere(rock_bm, 0.12, subdivisions=1, loc=(0.12, 0.05, -0.04), jitter=0.2, seed=37)
    new_mesh_object(bpy, "MeteoriteRock", rock_bm, rock_mat)

    # Glowing molten impact fissures & veins
    magma_bm = bmesh.new()
    for pos, rot, sz in [
        ((0.06, -0.14, 0.04), (0.2, 0.5, 0.4), (0.16, 0.055, 0.045)),
        ((-0.09, -0.11, -0.06), (-0.4, -0.3, 0.8), (0.14, 0.05, 0.045)),
        ((0.02, 0.14, 0.06), (0.3, -0.5, -0.3), (0.15, 0.055, 0.045)),
        ((-0.12, 0.06, 0.08), (0.6, 0.2, 0.5), (0.12, 0.05, 0.045)),
    ]:
        add_box(magma_bm, sz, loc=pos, rot=rot, bevel=0.008)
    new_mesh_object(bpy, "MeteoriteGlow", magma_bm, magma_mat)


def build_golden_flamingo(bpy: Any) -> None:
    gold_mat = make_material(
        bpy,
        "SolidGoldFlamingo",
        (1.0, 0.82, 0.20),
        roughness=0.24,
        metallic=0.45,
        emission=(0.30, 0.22, 0.04),
        emission_strength=0.45,
    )
    beak_mat = make_material(bpy, "GoldFlamingoBeak", (0.22, 0.16, 0.08), roughness=0.42, metallic=0.3)

    body_bm = bmesh.new()
    # Sculpted plump teardrop body
    add_icosphere(body_bm, 0.105, subdivisions=2, loc=(0.0, 0.0, 0.02), scale=(1.38, 0.82, 0.88))
    # Tail feather tuft
    add_cylinder(body_bm, 0.065, 0.015, 0.12, segments=6, loc=(0.14, 0.0, 0.01), rot=(0.0, 1.38, 0.0))
    # Raised folded wing plates
    for side in (-1.0, 1.0):
        add_icosphere(
            body_bm, 0.072, subdivisions=1, loc=(0.02, side * 0.068, 0.035), scale=(1.35, 0.35, 0.72)
        )
    # Graceful S-curved neck
    neck_pts = [
        (-0.10, 0.0, 0.04),
        (-0.145, 0.0, 0.10),
        (-0.115, 0.0, 0.19),
        (-0.145, 0.0, 0.26),
    ]
    add_tube_path(body_bm, neck_pts, [0.036, 0.028, 0.025, 0.026], segments=8)
    # Head
    add_icosphere(body_bm, 0.046, subdivisions=2, loc=(-0.155, 0.0, 0.275), scale=(1.15, 0.92, 0.95))
    # Two thin golden legs (one straight, one bent classic flamingo pose!)
    add_cylinder(body_bm, 0.011, 0.011, 0.26, segments=6, loc=(0.0, 0.022, -0.15))
    add_tube_path(
        body_bm,
        [(0.01, -0.022, -0.03), (-0.045, -0.022, -0.11), (0.025, -0.022, -0.17)],
        [0.011, 0.011, 0.01],
        segments=6,
    )
    # Base disc
    add_cylinder(body_bm, 0.075, 0.075, 0.016, segments=10, loc=(0.0, 0.0, -0.28))
    new_mesh_object(bpy, "GoldFlamingoBody", body_bm, gold_mat)

    # Curved flamingo beak
    beak_bm = bmesh.new()
    add_tube_path(
        beak_bm,
        [(-0.19, 0.0, 0.275), (-0.235, 0.0, 0.262), (-0.248, 0.0, 0.228)],
        [0.024, 0.018, 0.006],
        segments=6,
    )
    new_mesh_object(bpy, "GoldFlamingoBeak", beak_bm, beak_mat)


def build_vault_811(bpy: Any) -> None:
    """Heavy armored Ancient 811 Utility Vault chest/hatch with spinning-style handwheel lock."""
    steel_mat = make_material(bpy, "VaultDarkSteel", (0.20, 0.24, 0.30), roughness=0.44, metallic=0.38)
    brass_mat = make_material(bpy, "VaultGoldBrass", (0.96, 0.76, 0.18), roughness=0.30, metallic=0.45)
    trim_mat = make_material(bpy, "VaultTrimBronze", (0.68, 0.48, 0.16), roughness=0.42, metallic=0.40)
    glow_mat = make_material(
        bpy,
        "VaultSeamGlow",
        (0.32, 1.0, 0.56),
        roughness=0.18,
        emission=(0.24, 0.98, 0.50),
        emission_strength=2.4,
    )

    # Heavy armored vault hull + beveled top dome lid
    hull_bm = bmesh.new()
    add_box(hull_bm, (1.06, 0.80, 0.64), loc=(0.0, 0.0, 0.0), bevel=0.045)
    add_box(hull_bm, (0.96, 0.72, 0.18), loc=(0.0, 0.0, 0.38), bevel=0.04)
    # Base plinth feet
    for sx in (-0.42, 0.42):
        for sy in (-0.28, 0.28):
            add_box(hull_bm, (0.22, 0.20, 0.09), loc=(sx, sy, -0.34), bevel=0.015)
    new_mesh_object(bpy, "VaultHull", hull_bm, steel_mat)

    # Heavy brass corner straps, hinge barrels, rivets, and front circular vault handwheel
    brass_bm = bmesh.new()
    # Two vertical heavy reinforcing bands
    for sx in (-0.36, 0.36):
        add_box(brass_bm, (0.11, 0.85, 0.70), loc=(sx, 0.0, 0.02), bevel=0.014)
        add_box(brass_bm, (0.11, 0.76, 0.20), loc=(sx, 0.0, 0.40), bevel=0.014)
    # Front vault door circular frame
    add_cylinder(
        brass_bm, 0.24, 0.26, 0.06, segments=16, loc=(0.0, -0.41, 0.0), rot=(math.pi / 2.0, 0.0, 0.0)
    )
    # Vault handwheel rim (octagon segments) + 4 spokes + central hub
    wheel_y = -0.49
    wheel_r = 0.165
    for i in range(8):
        a = (i / 8) * math.pi * 2.0
        add_box(
            brass_bm,
            (0.032, 0.032, 0.135),
            loc=(math.cos(a) * wheel_r, wheel_y, math.sin(a) * wheel_r),
            rot=(0.0, -a, 0.0),
            bevel=0.005,
        )
    for i in range(4):
        a = (i / 4) * math.pi * 2.0 + math.pi * 0.25
        add_cylinder(
            brass_bm,
            0.016,
            0.016,
            wheel_r * 2.0,
            segments=6,
            loc=(0.0, wheel_y, 0.0),
            rot=(0.0, a, 0.0),
        )
    add_cylinder(
        brass_bm, 0.055, 0.045, 0.11, segments=10, loc=(0.0, -0.46, 0.0), rot=(math.pi / 2.0, 0.0, 0.0)
    )
    new_mesh_object(bpy, "VaultBrassHardware", brass_bm, brass_mat)

    # Corner bumper brackets + side carry handles
    trim_bm = bmesh.new()
    for sx in (-0.54, 0.54):
        add_box(trim_bm, (0.055, 0.26, 0.055), loc=(sx, 0.0, 0.08), bevel=0.008)
    for sx in (-0.48, 0.48):
        for sy in (-0.36, 0.36):
            for sz in (-0.24, 0.24):
                add_icosphere(trim_bm, 0.032, subdivisions=1, loc=(sx, sy, sz))
    new_mesh_object(bpy, "VaultTrim", trim_bm, trim_mat)

    # Glowing emerald-gold energy seam around lid + vault dial core
    glow_bm = bmesh.new()
    add_box(glow_bm, (1.09, 0.83, 0.045), loc=(0.0, 0.0, 0.29))
    add_cylinder(
        glow_bm, 0.18, 0.18, 0.025, segments=14, loc=(0.0, -0.435, 0.0), rot=(math.pi / 2.0, 0.0, 0.0)
    )
    new_mesh_object(bpy, "VaultGlowSeam", glow_bm, glow_mat)


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "quartz"))
    if variant == "bottlecap":
        build_bottlecap(bpy)
    elif variant == "sprinkler":
        build_sprinkler(bpy)
    elif variant == "copper-scrap":
        build_ore_chunk(bpy, (0.90, 0.48, 0.22), (0.36, 0.28, 0.22), seed=1)
    elif variant == "garden-gnome":
        build_garden_gnome(bpy)
    elif variant == "quartz":
        build_crystal_cluster(
            bpy,
            (0.90, 0.96, 1.0),
            (0.68, 0.86, 1.0),
            (0.42, 0.40, 0.44),
            [
                (0.052, 0.18, 0.085, (0.0, 0.0, -0.05), (0.08, -0.05, 0.0)),
                (0.040, 0.14, 0.068, (-0.075, 0.02, -0.05), (0.28, -0.35, 0.4)),
                (0.038, 0.13, 0.065, (0.072, -0.03, -0.05), (-0.25, 0.36, 0.8)),
                (0.032, 0.10, 0.055, (0.02, 0.075, -0.05), (0.42, 0.15, 1.1)),
                (0.030, 0.09, 0.050, (-0.03, -0.07, -0.05), (-0.40, -0.22, 0.2)),
            ],
            emission_strength=0.65,
        )
    elif variant == "iron-ore":
        build_ore_chunk(bpy, (0.68, 0.72, 0.80), (0.30, 0.27, 0.26), seed=2)
    elif variant == "silver-coin":
        build_silver_coin_stash(bpy)
    elif variant == "brick-phone":
        build_brick_phone(bpy)
    elif variant == "hoa-sign":
        build_hoa_sign(bpy)
    elif variant == "gold-nugget":
        build_ore_chunk(
            bpy,
            (0.98, 0.78, 0.16),
            (0.42, 0.36, 0.26),
            seed=3,
            pure_nugget=True,
            emission=(0.32, 0.22, 0.02),
            emission_strength=0.45,
        )
    elif variant == "fossil":
        build_ammonite_fossil(bpy)
    elif variant == "emerald":
        build_crystal_cluster(
            bpy,
            (0.14, 0.88, 0.42),
            (0.10, 0.88, 0.38),
            (0.28, 0.32, 0.34),
            [
                (0.062, 0.20, 0.085, (0.0, 0.0, -0.06), (0.05, 0.08, 0.2)),
                (0.044, 0.14, 0.065, (-0.08, -0.02, -0.06), (-0.18, -0.38, 0.5)),
                (0.042, 0.13, 0.060, (0.078, 0.04, -0.06), (0.28, 0.34, 1.0)),
            ],
            emission_strength=0.95,
        )
    elif variant == "bowling-ball":
        build_bowling_ball(bpy)
    elif variant == "ruby":
        build_crystal_cluster(
            bpy,
            (0.96, 0.14, 0.30),
            (0.96, 0.12, 0.26),
            (0.20, 0.20, 0.26),
            [
                (0.056, 0.19, 0.085, (0.0, 0.0, -0.06), (-0.08, 0.06, 0.1)),
                (0.042, 0.15, 0.070, (0.075, -0.02, -0.06), (-0.22, 0.38, 0.6)),
                (0.040, 0.14, 0.065, (-0.075, 0.03, -0.06), (0.26, -0.36, 1.2)),
                (0.034, 0.11, 0.055, (0.01, 0.075, -0.06), (0.42, -0.10, 0.3)),
            ],
            emission_strength=1.05,
        )
    elif variant == "sapphire":
        build_sapphire_geode(bpy)
    elif variant == "time-capsule":
        build_time_capsule(bpy)
    elif variant == "diamond":
        build_diamond_core(bpy)
    elif variant == "meteorite":
        build_meteorite(bpy)
    elif variant == "golden-flamingo":
        build_golden_flamingo(bpy)
    elif variant == "vault-811":
        build_vault_811(bpy)
    else:
        raise ValueError(f"Unknown loot variant: {variant}")
