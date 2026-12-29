"""Procedural Blender generators for Paint the Bar Red weapons.

Chunky, flat-shaded voxel/faceted roadhouse weapons inspired by Paint the Town Red.
All weapons are oriented upright along +Z (which becomes +Y up in glTF) with their
front/cutting edge facing -Y (which becomes +Z forward in glTF).

Variants (via params["variant"]):
  - "beer-bottle"     : Chunky faceted emerald beer bottle, gold foil neck, flush vintage cream label
  - "broken-bottle"   : Shattered emerald bottle held by neck base with jagged upward glass shards
  - "pool-cue"        : Tapered maple cue shaft, ebony/crimson spliced handle, white ferrule, blue tip
  - "broken-cue"      : Snapped pool cue butt with jagged splintered maple spear tip
  - "wood-leg"        : Torn dark-oak furniture leg club with splintered crown & iron nail stub
  - "baseball-bat"    : Chunky ash-wood bat with ribbed black grip tape, knob pommel, crimson band
  - "kitchen-cleaver" : Broad rectangular brushed-steel butcher blade with hang-hole & walnut grip
  - "machete"         : Heavy broad steel bush machete with dark wrapped handle & knuckle guard
  - "katana"          : Boss sword with crimson diamond-wrapped hilt, gold square tsuba & curved blade
  - "pimp-cane"       : Glossy ebony shaft, crimson velvet grip, gold ferrule & ornate faceted gold head
  - "nunchucks"       : Twin lacquered red-mahogany handles joined by chunky silver steel chain links
  - "police-baton"    : Black rubberized tactical tonfa/nightstick with ribbed grip, side handle & steel tip
  - "cafeteria-tray"  : Stamped brushed-steel institutional prison cafeteria tray with recessed compartments
  - "dumbbell"        : Heavy cast-iron hexagonal gym dumbbell with knurled chrome handle & hex weight plates
  - "shotgun"         : Chunky roadhouse 12-gauge pump-action shotgun with walnut stock & blued steel barrel
  - "pistol"          : Tactical prison-guard 9mm service handgun with brushed steel slide & walnut grips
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
    roughness: float = 0.62,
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


def add_cylinder(
    bm: bmesh.types.BMesh,
    radius1: float,
    radius2: float,
    depth: float,
    segments: int = 8,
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


def add_lofted_rings(
    bm: bmesh.types.BMesh,
    rings: list[tuple[float, float, float, float, float]],
    *,
    segments: int = 8,
    cap_bottom: bool = True,
    cap_top: bool = True,
    angle_offset: float = 0.0,
) -> None:
    """Loft a faceted column along Z through rings of (cx, cy, cz, rx, ry)."""
    tmp = bmesh.new()
    vert_rings: list[list[Any]] = []
    for cx, cy, cz, rx, ry in rings:
        ring_verts: list[Any] = []
        for i in range(segments):
            ang = angle_offset + (2.0 * math.pi * i) / segments
            ring_verts.append(tmp.verts.new((cx + math.cos(ang) * rx, cy + math.sin(ang) * ry, cz)))
        vert_rings.append(ring_verts)

    for idx in range(len(vert_rings) - 1):
        ra = vert_rings[idx]
        rb = vert_rings[idx + 1]
        for i in range(segments):
            ni = (i + 1) % segments
            tmp.faces.new([ra[i], ra[ni], rb[ni], rb[i]])

    if cap_bottom and vert_rings:
        first = rings[0]
        c_bot = tmp.verts.new((first[0], first[1], first[2]))
        ra = vert_rings[0]
        for i in range(segments):
            ni = (i + 1) % segments
            tmp.faces.new([ra[ni], ra[i], c_bot])

    if cap_top and vert_rings:
        last = rings[-1]
        c_top = tmp.verts.new((last[0], last[1], last[2]))
        rn = vert_rings[-1]
        for i in range(segments):
            ni = (i + 1) % segments
            tmp.faces.new([rn[i], rn[ni], c_top])

    merge_tmp(bm, tmp)


def build_beer_bottle(bpy: Any) -> None:
    """Chunky faceted emerald beer bottle, 0.30m tall, bottom-center, flush wrap label."""
    mat_glass = make_material(bpy, "BottleEmeraldGlass", "#1C8236", roughness=0.10, metallic=0.14)
    mat_foil = make_material(bpy, "BottleGoldFoil", "#E4AF38", roughness=0.22, metallic=0.88)
    mat_label = make_material(bpy, "BottleCreamLabel", "#F2E4C4", roughness=0.76)
    mat_crimson = make_material(bpy, "BottleLabelStripe", "#C82020", roughness=0.58)

    # Chunky 8-sided emerald glass bottle body & neck
    bm_glass = bmesh.new()
    add_lofted_rings(
        bm_glass,
        [
            (0.0, 0.0, 0.000, 0.036, 0.036),
            (0.0, 0.0, 0.012, 0.041, 0.041),
            (0.0, 0.0, 0.145, 0.041, 0.041),
            (0.0, 0.0, 0.175, 0.034, 0.034),
            (0.0, 0.0, 0.205, 0.020, 0.020),
            (0.0, 0.0, 0.275, 0.017, 0.017),
            (0.0, 0.0, 0.285, 0.020, 0.020),
        ],
        segments=8,
        angle_offset=math.pi / 8.0,
    )
    new_mesh_object(bpy, "BeerBottleGlass", bm_glass, mat_glass)

    # Gold foil neck wrap & crimped crown cap
    bm_foil = bmesh.new()
    add_lofted_rings(
        bm_foil,
        [
            (0.0, 0.0, 0.242, 0.0195, 0.0195),
            (0.0, 0.0, 0.282, 0.0195, 0.0195),
            (0.0, 0.0, 0.286, 0.0225, 0.0225),
            (0.0, 0.0, 0.300, 0.0215, 0.0215),
        ],
        segments=8,
        angle_offset=math.pi / 8.0,
    )
    new_mesh_object(bpy, "BeerBottleCapFoil", bm_foil, mat_foil)

    # Vintage cream front wrap label sitting flush against bottle wall (minimal relief, zero floating bits)
    bm_label = bmesh.new()
    add_lofted_rings(
        bm_label,
        [
            (0.0, 0.0, 0.046, 0.0422, 0.0422),
            (0.0, 0.0, 0.128, 0.0422, 0.0422),
        ],
        segments=8,
        cap_bottom=False,
        cap_top=False,
        angle_offset=math.pi / 8.0,
    )
    add_lofted_rings(
        bm_label,
        [
            (0.0, 0.0, 0.046, 0.0410, 0.0410),
            (0.0, 0.0, 0.046, 0.0422, 0.0422),
        ],
        segments=8,
        cap_bottom=False,
        cap_top=False,
        angle_offset=math.pi / 8.0,
    )
    add_lofted_rings(
        bm_label,
        [
            (0.0, 0.0, 0.128, 0.0422, 0.0422),
            (0.0, 0.0, 0.128, 0.0410, 0.0410),
        ],
        segments=8,
        cap_bottom=False,
        cap_top=False,
        angle_offset=math.pi / 8.0,
    )
    new_mesh_object(bpy, "BeerBottleLabel", bm_label, mat_label)

    # Crisp flush crimson label stripe wrapping cleanly around the label cylinder (no protruding diamond badge!)
    bm_stripe = bmesh.new()
    add_lofted_rings(
        bm_stripe,
        [
            (0.0, 0.0, 0.073, 0.0428, 0.0428),
            (0.0, 0.0, 0.101, 0.0428, 0.0428),
        ],
        segments=8,
        cap_bottom=True,
        cap_top=True,
        angle_offset=math.pi / 8.0,
    )
    new_mesh_object(bpy, "BeerBottleEmblem", bm_stripe, mat_crimson)


def build_broken_bottle(bpy: Any) -> None:
    """Shattered emerald bottle held by the neck base (z=0), clean jagged glass teeth pointing up to 0.22m."""
    mat_glass = make_material(bpy, "BrokenEmeraldGlass", "#1F903E", roughness=0.10, metallic=0.16)
    mat_shard_edge = make_material(
        bpy, "BrokenGlassEdge", "#86F0A0", roughness=0.08, metallic=0.24
    )
    mat_foil = make_material(bpy, "BrokenGoldFoil", "#E4AF38", roughness=0.22, metallic=0.88)

    # Gold crown cap & neck collar at bottom (grip end, resting stably at z=0)
    bm_foil = bmesh.new()
    add_lofted_rings(
        bm_foil,
        [
            (0.0, 0.0, 0.000, 0.022, 0.022),
            (0.0, 0.0, 0.016, 0.023, 0.023),
            (0.0, 0.0, 0.022, 0.020, 0.020),
            (0.0, 0.0, 0.062, 0.020, 0.020),
        ],
        segments=8,
        angle_offset=math.pi / 8.0,
    )
    new_mesh_object(bpy, "BrokenBottleFoilGrip", bm_foil, mat_foil)

    # Intact emerald neck flaring into hollow jagged shoulder shell
    bm_glass = bmesh.new()
    add_lofted_rings(
        bm_glass,
        [
            (0.0, 0.0, 0.016, 0.018, 0.018),
            (0.0, 0.0, 0.088, 0.020, 0.020),
            (0.0, 0.0, 0.118, 0.036, 0.036),
            (0.0, 0.0, 0.145, 0.042, 0.042),
            # Lip folding cleanly inward into hollow interior well
            (0.0, 0.0, 0.145, 0.034, 0.034),
            (0.0, 0.0, 0.116, 0.028, 0.028),
            (0.0, 0.0, 0.088, 0.014, 0.014),
        ],
        segments=8,
        cap_bottom=True,
        cap_top=True,
        angle_offset=math.pi / 8.0,
    )

    # Asymmetric jagged glass teeth rising around the rim (tall dagger shards + short notches)
    shard_heights = [0.220, 0.166, 0.206, 0.160, 0.214, 0.172, 0.198, 0.164]
    bm_edge = bmesh.new()
    segs = 8
    r_out = 0.042
    r_in = 0.034
    z_base = 0.142
    for i in range(segs):
        a0 = (math.pi / 8.0) + (2.0 * math.pi * i) / segs
        a1 = (math.pi / 8.0) + (2.0 * math.pi * (i + 1)) / segs
        am = 0.5 * (a0 + a1)
        tip_z = shard_heights[i]
        tmp = bmesh.new()
        vo0 = tmp.verts.new((math.cos(a0) * r_out, math.sin(a0) * r_out, z_base))
        vo1 = tmp.verts.new((math.cos(a1) * r_out, math.sin(a1) * r_out, z_base))
        vi0 = tmp.verts.new((math.cos(a0) * r_in, math.sin(a0) * r_in, z_base))
        vi1 = tmp.verts.new((math.cos(a1) * r_in, math.sin(a1) * r_in, z_base))
        r_tip = r_out + (0.003 if tip_z > 0.19 else 0.0)
        vtip = tmp.verts.new((math.cos(am) * r_tip, math.sin(am) * r_tip, tip_z))
        tmp.faces.new([vo0, vo1, vtip])
        tmp.faces.new([vi1, vi0, vtip])
        tmp.faces.new([vo1, vi1, vtip])
        tmp.faces.new([vi0, vo0, vtip])
        tmp.faces.new([vo0, vi0, vi1, vo1])
        if i % 2 == 0:
            merge_tmp(bm_edge, tmp)
        else:
            merge_tmp(bm_glass, tmp)

    new_mesh_object(bpy, "BrokenBottleBody", bm_glass, mat_glass)
    new_mesh_object(bpy, "BrokenBottleShards", bm_edge, mat_shard_edge)


def build_pool_cue(bpy: Any) -> None:
    """Tapered octagonal maple pool cue, 1.42m tall, bottom-center."""
    mat_ebony = make_material(bpy, "CueEbonyButt", "#1C1817", roughness=0.40)
    mat_crimson = make_material(bpy, "CueCrimsonSplice", "#B81D24", roughness=0.45)
    mat_maple = make_material(bpy, "CueMapleShaft", "#E2BC84", roughness=0.42)
    mat_ferrule = make_material(bpy, "CueWhiteFerrule", "#F4F2EA", roughness=0.30)
    mat_chalk = make_material(bpy, "CueBlueChalkTip", "#1F78D1", roughness=0.88)

    # Rubber bumper + ebony lower butt (0.00 -> 0.56m)
    bm_ebony = bmesh.new()
    add_lofted_rings(
        bm_ebony,
        [
            (0.0, 0.0, 0.000, 0.020, 0.020),
            (0.0, 0.0, 0.025, 0.024, 0.024),
            (0.0, 0.0, 0.560, 0.0195, 0.0195),
        ],
        segments=8,
    )
    new_mesh_object(bpy, "PoolCueButt", bm_ebony, mat_ebony)

    # Bold crimson wrap grip & diamond inlay splice collars
    bm_crimson = bmesh.new()
    add_lofted_rings(
        bm_crimson,
        [
            (0.0, 0.0, 0.110, 0.0250, 0.0250),
            (0.0, 0.0, 0.360, 0.0225, 0.0225),
        ],
        segments=8,
    )
    # Four decorative diamond points near the splice joint
    for ang_idx in range(4):
        ang = ang_idx * (math.pi / 2.0)
        px = math.cos(ang) * 0.0205
        py = math.sin(ang) * 0.0205
        add_box(bm_crimson, (0.010, 0.010, 0.125), loc=(px, py, 0.540), rot=(0.0, 0.0, ang))
    new_mesh_object(bpy, "PoolCueSplice", bm_crimson, mat_crimson)

    # Tapered maple shaft (0.56 -> 1.365m)
    bm_maple = bmesh.new()
    add_lofted_rings(
        bm_maple,
        [
            (0.0, 0.0, 0.560, 0.0195, 0.0195),
            (0.0, 0.0, 1.000, 0.0155, 0.0155),
            (0.0, 0.0, 1.365, 0.0118, 0.0118),
        ],
        segments=8,
    )
    new_mesh_object(bpy, "PoolCueShaft", bm_maple, mat_maple)

    # Joint ring + white ivory ferrule (1.365 -> 1.402m)
    bm_ferrule = bmesh.new()
    add_lofted_rings(
        bm_ferrule,
        [
            (0.0, 0.0, 0.548, 0.0208, 0.0208),
            (0.0, 0.0, 0.572, 0.0208, 0.0208),
        ],
        segments=8,
    )
    add_lofted_rings(
        bm_ferrule,
        [
            (0.0, 0.0, 1.365, 0.0122, 0.0122),
            (0.0, 0.0, 1.402, 0.0118, 0.0118),
        ],
        segments=8,
    )
    new_mesh_object(bpy, "PoolCueFerrule", bm_ferrule, mat_ferrule)

    # Blue chalked leather tip (1.402 -> 1.420m)
    bm_chalk = bmesh.new()
    add_lofted_rings(
        bm_chalk,
        [
            (0.0, 0.0, 1.402, 0.0118, 0.0118),
            (0.0, 0.0, 1.414, 0.0112, 0.0112),
            (0.0, 0.0, 1.420, 0.0080, 0.0080),
        ],
        segments=8,
    )
    new_mesh_object(bpy, "PoolCueChalkTip", bm_chalk, mat_chalk)


def build_baseball_bat(bpy: Any) -> None:
    """Chunky faceted ash-wood slugger bat, 0.90m tall, bottom-center."""
    mat_wood = make_material(bpy, "BatAshWood", "#D4A366", roughness=0.46)
    mat_tape = make_material(bpy, "BatBlackTape", "#18191D", roughness=0.82)
    mat_crimson = make_material(bpy, "BatCrimsonBand", "#C41E24", roughness=0.48)
    mat_darkwood = make_material(bpy, "BatPommelDark", "#6B4223", roughness=0.58)

    # Flared knob pommel (0.00 -> 0.036m)
    bm_pommel = bmesh.new()
    add_lofted_rings(
        bm_pommel,
        [
            (0.0, 0.0, 0.000, 0.025, 0.025),
            (0.0, 0.0, 0.018, 0.032, 0.032),
            (0.0, 0.0, 0.036, 0.020, 0.020),
        ],
        segments=8,
    )
    new_mesh_object(bpy, "BatPommel", bm_pommel, mat_darkwood)

    # Ribbed black grip tape (0.034 -> 0.285m)
    bm_tape = bmesh.new()
    add_lofted_rings(
        bm_tape,
        [
            (0.0, 0.0, 0.034, 0.0205, 0.0205),
            (0.0, 0.0, 0.285, 0.0220, 0.0220),
        ],
        segments=8,
    )
    # Chunky spiral-style grip tape ribs for crisp voxel silhouette
    for i in range(7):
        z_rib = 0.056 + i * 0.033
        r_rib = 0.0224 + i * 0.00025
        add_cylinder(bm_tape, r_rib, r_rib, 0.013, segments=8, loc=(0.0, 0.0, z_rib))
    new_mesh_object(bpy, "BatGripTape", bm_tape, mat_tape)

    # Flared ash-wood taper & thick slugger barrel (0.280 -> 0.900m)
    bm_wood = bmesh.new()
    add_lofted_rings(
        bm_wood,
        [
            (0.0, 0.0, 0.280, 0.0210, 0.0210),
            (0.0, 0.0, 0.440, 0.0270, 0.0270),
            (0.0, 0.0, 0.620, 0.0390, 0.0390),
            (0.0, 0.0, 0.855, 0.0410, 0.0410),
            (0.0, 0.0, 0.888, 0.0360, 0.0360),
            (0.0, 0.0, 0.900, 0.0220, 0.0220),
        ],
        segments=8,
    )
    new_mesh_object(bpy, "BatAshBody", bm_wood, mat_wood)

    # Bold crimson barrel band & end stripe
    bm_band = bmesh.new()
    add_lofted_rings(
        bm_band,
        [
            (0.0, 0.0, 0.635, 0.0418, 0.0418),
            (0.0, 0.0, 0.725, 0.0424, 0.0424),
        ],
        segments=8,
    )
    add_lofted_rings(
        bm_band,
        [
            (0.0, 0.0, 0.755, 0.0424, 0.0424),
            (0.0, 0.0, 0.775, 0.0424, 0.0424),
        ],
        segments=8,
    )
    new_mesh_object(bpy, "BatCrimsonBands", bm_band, mat_crimson)


def build_kitchen_cleaver(bpy: Any) -> None:
    """Broad rectangular butcher cleaver, 0.44m tall along +Z, grip centered at origin, edge facing -Y."""
    mat_walnut = make_material(bpy, "CleaverWalnutGrip", "#5A341D", roughness=0.58)
    mat_brass = make_material(bpy, "CleaverBrassRivets", "#E6BA52", roughness=0.22, metallic=0.88)
    mat_steel = make_material(bpy, "CleaverSteelBlade", "#D4DCE4", roughness=0.24, metallic=0.84)
    mat_edge = make_material(bpy, "CleaverRazorEdge", "#F4F8FC", roughness=0.12, metallic=0.92)

    # Chunky rectangular walnut handle centered around z=0 (-0.075 .. +0.075)
    bm_handle = bmesh.new()
    add_box(bm_handle, (0.032, 0.044, 0.146), loc=(0.0, 0.0, 0.0))
    # Subtle pommel flare at bottom
    add_box(bm_handle, (0.035, 0.052, 0.022), loc=(0.0, 0.004, -0.064))
    new_mesh_object(bpy, "CleaverHandle", bm_handle, mat_walnut)

    # Three bold brass rivets + bolster collar
    bm_brass = bmesh.new()
    for rz in (-0.042, 0.0, 0.042):
        add_box(bm_brass, (0.038, 0.014, 0.014), loc=(0.0, 0.0, rz))
    add_box(bm_brass, (0.034, 0.050, 0.016), loc=(0.0, -0.002, 0.076))
    new_mesh_object(bpy, "CleaverRivets", bm_brass, mat_brass)

    # Broad rectangular butcher blade (z = +0.082 .. +0.365 -> total height 0.44m)
    # Spine along +Y (y = +0.022), cutting edge along -Y (y = -0.105)
    # Build around a clean square hang-hole cutout at (y = -0.068, z = 0.312) so there's a REAL hole!
    bm_blade = bmesh.new()
    # Full tang strip running through handle
    add_box(bm_blade, (0.012, 0.048, 0.150), loc=(0.0, 0.0, 0.0))
    # Lower main body of blade below hole (z: 0.082 .. 0.294, y: -0.086 .. +0.024)
    add_box(bm_blade, (0.011, 0.110, 0.212), loc=(0.0, -0.031, 0.188))
    # Top strip above hole (z: 0.330 .. 0.365, y: -0.086 .. +0.024)
    add_box(bm_blade, (0.011, 0.110, 0.035), loc=(0.0, -0.031, 0.3475))
    # Back spine strip behind hole (z: 0.294 .. 0.330, y: -0.050 .. +0.024)
    add_box(bm_blade, (0.011, 0.074, 0.036), loc=(0.0, -0.013, 0.312))
    # Front strip in front of hole (z: 0.294 .. 0.330, y: -0.086 .. -0.072)
    add_box(bm_blade, (0.011, 0.014, 0.036), loc=(0.0, -0.079, 0.312))
    # Thickened spine rib along +Y for crisp silhouette
    add_box(bm_blade, (0.015, 0.016, 0.283), loc=(0.0, 0.018, 0.2235))
    new_mesh_object(bpy, "CleaverBladeBody", bm_blade, mat_steel)

    # Gleaming beveled razor cutting edge along -Y (y: -0.086 -> -0.112)
    bm_edge = bmesh.new()
    z0, z1 = 0.082, 0.365
    y_back, y_edge = -0.086, -0.112
    t = 0.0055
    v0l = bm_edge.verts.new((-t, y_back, z0))
    v0r = bm_edge.verts.new((t, y_back, z0))
    v0e = bm_edge.verts.new((0.0, y_edge, z0 + 0.006))
    v1l = bm_edge.verts.new((-t, y_back, z1))
    v1r = bm_edge.verts.new((t, y_back, z1))
    v1e = bm_edge.verts.new((0.0, y_edge, z1 - 0.008))
    bm_edge.faces.new([v0l, v0e, v1e, v1l])
    bm_edge.faces.new([v0r, v1r, v1e, v0e])
    bm_edge.faces.new([v0l, v1l, v1r, v0r])
    bm_edge.faces.new([v0l, v0r, v0e])
    bm_edge.faces.new([v1l, v1e, v1r])
    new_mesh_object(bpy, "CleaverRazorEdge", bm_edge, mat_edge)


def build_machete(bpy: Any) -> None:
    """Heavy broad bush machete, 0.72m tall along +Z, grip centered at origin, edge facing -Y."""
    mat_wrap = make_material(bpy, "MacheteDarkWrap", "#282220", roughness=0.78)
    mat_guard = make_material(bpy, "MacheteSteelGuard", "#565E68", roughness=0.34, metallic=0.78)
    mat_blade = make_material(bpy, "MacheteBladeSteel", "#D2DAE4", roughness=0.22, metallic=0.86)
    mat_edge = make_material(bpy, "MacheteGleamEdge", "#F4F8FC", roughness=0.12, metallic=0.92)

    # Chunky wrapped dark handle centered at z=0 (-0.085 .. +0.085)
    bm_wrap = bmesh.new()
    add_box(bm_wrap, (0.032, 0.044, 0.164), loc=(0.0, 0.0, 0.0))
    # Ribbed leather wrap bands
    for i in range(5):
        z_band = -0.056 + i * 0.028
        add_box(bm_wrap, (0.036, 0.048, 0.014), loc=(0.0, 0.0, z_band), rot=(0.08, 0.0, 0.0))
    new_mesh_object(bpy, "MacheteHandle", bm_wrap, mat_wrap)

    # Steel pommel cap + chunky D-shaped knuckle guard facing -Y
    bm_guard = bmesh.new()
    add_box(bm_guard, (0.038, 0.062, 0.022), loc=(0.0, -0.008, -0.084))  # pommel
    add_box(bm_guard, (0.044, 0.108, 0.022), loc=(0.0, -0.028, 0.088))   # upper crossguard
    # Front knuckle bow bar protecting fingers on -Y side
    add_box(bm_guard, (0.020, 0.018, 0.168), loc=(0.0, -0.074, 0.002))
    add_box(bm_guard, (0.020, 0.052, 0.018), loc=(0.0, -0.052, -0.080))
    # Decorative dark steel fuller strip along blade flats
    add_box(bm_guard, (0.0155, 0.012, 0.340), loc=(0.0, 0.004, 0.310))
    new_mesh_object(bpy, "MacheteGuard", bm_guard, mat_guard)

    # Broad flared bush machete blade rising from z=0.098 to z=0.625 (total height = 0.72m!)
    bm_blade = bmesh.new()
    bm_edge = bmesh.new()

    # Cross-section stations along Z: (z, y_spine, y_bevel_start, y_edge, half_thick)
    stations = [
        (0.098, 0.022, -0.032, -0.052, 0.0070),
        (0.280, 0.024, -0.040, -0.064, 0.0065),
        (0.490, 0.026, -0.056, -0.086, 0.0060),
        (0.575, 0.022, -0.052, -0.080, 0.0052),
        (0.625, -0.004, -0.014, -0.026, 0.0032),
    ]

    body_rings = []
    edge_rings = []
    for z, ys, yb, ye, ht in stations:
        v_sl = bm_blade.verts.new((-ht, ys, z))
        v_sr = bm_blade.verts.new((ht, ys, z))
        v_bl = bm_blade.verts.new((-ht, yb, z))
        v_br = bm_blade.verts.new((ht, yb, z))
        body_rings.append((v_sl, v_sr, v_bl, v_br))

        e_bl = bm_edge.verts.new((-ht, yb, z))
        e_br = bm_edge.verts.new((ht, yb, z))
        e_tip = bm_edge.verts.new((0.0, ye, z))
        edge_rings.append((e_bl, e_br, e_tip))

    for i in range(len(body_rings) - 1):
        sl0, sr0, bl0, br0 = body_rings[i]
        sl1, sr1, bl1, br1 = body_rings[i + 1]
        bm_blade.faces.new([sl0, sl1, sr1, sr0])  # spine
        bm_blade.faces.new([sl0, bl0, bl1, sl1])  # left flat
        bm_blade.faces.new([sr0, sr1, br1, br0])  # right flat
        bm_blade.faces.new([bl0, br0, br1, bl1])  # inner face

        el0, er0, et0 = edge_rings[i]
        el1, er1, et1 = edge_rings[i + 1]
        bm_edge.faces.new([el0, et0, et1, el1])
        bm_edge.faces.new([er0, er1, et1, et0])
        bm_edge.faces.new([el0, el1, er1, er0])

    # Cap bottom & clipped tip
    sl0, sr0, bl0, br0 = body_rings[0]
    bm_blade.faces.new([sl0, sr0, br0, bl0])
    sl_t, sr_t, bl_t, br_t = body_rings[-1]
    bm_blade.faces.new([sl_t, bl_t, br_t, sr_t])

    el0, er0, et0 = edge_rings[0]
    bm_edge.faces.new([el0, er0, et0])
    el_t, er_t, et_t = edge_rings[-1]
    bm_edge.faces.new([el_t, et_t, er_t])

    new_mesh_object(bpy, "MacheteBladeBody", bm_blade, mat_blade)
    new_mesh_object(bpy, "MacheteBladeEdge", bm_edge, mat_edge)


def build_katana(bpy: Any) -> None:
    """Boss Big Red's Katana, 1.08m tall along +Z, grip centered at origin, curved edge facing -Y."""
    mat_wrap = make_material(bpy, "KatanaCrimsonWrap", "#C81924", roughness=0.64)
    mat_samegawa = make_material(bpy, "KatanaRayskin", "#1C1A1F", roughness=0.72)
    mat_gold = make_material(bpy, "KatanaGoldTsuba", "#ECC048", roughness=0.20, metallic=0.90)
    mat_blade = make_material(bpy, "KatanaBladeSteel", "#D8E1EC", roughness=0.18, metallic=0.88)
    mat_hamon = make_material(bpy, "KatanaRazorHamon", "#F6FAFF", roughness=0.10, metallic=0.94)

    # Dark rayskin core of tsuka hilt (z: -0.145 .. +0.105, centered nicely near grip z=0)
    bm_core = bmesh.new()
    add_box(bm_core, (0.024, 0.036, 0.244), loc=(0.0, 0.0, -0.020))
    new_mesh_object(bpy, "KatanaHiltCore", bm_core, mat_samegawa)

    # Crimson diamond-wrapped ito bands along hilt
    bm_wrap = bmesh.new()
    for i in range(8):
        z_i = -0.120 + i * 0.028
        add_box(bm_wrap, (0.0285, 0.041, 0.015), loc=(0.0, 0.0, z_i), rot=(0.18, 0.0, 0.0))
        add_box(bm_wrap, (0.0285, 0.041, 0.015), loc=(0.0, 0.0, z_i), rot=(-0.18, 0.0, 0.0))
    new_mesh_object(bpy, "KatanaCrimsonWrap", bm_wrap, mat_wrap)

    # Gold kashira pommel, fuchi collar, square tsuba handguard, and habaki blade collar
    bm_gold = bmesh.new()
    add_box(bm_gold, (0.030, 0.044, 0.022), loc=(0.0, 0.0, -0.145))  # kashira pommel
    add_box(bm_gold, (0.030, 0.044, 0.018), loc=(0.0, 0.0, 0.098))   # fuchi collar
    # Square ornate tsuba guard
    add_box(bm_gold, (0.088, 0.096, 0.012), loc=(0.0, -0.002, 0.112))
    add_box(bm_gold, (0.096, 0.084, 0.008), loc=(0.0, -0.002, 0.112))
    # Habaki collar gripping base of blade
    add_box(bm_gold, (0.020, 0.046, 0.030), loc=(0.0, -0.004, 0.132))
    new_mesh_object(bpy, "KatanaGoldFittings", bm_gold, mat_gold)

    # Sleek subtly curved silver-edged blade (z: 0.145 .. 0.925 -> total height = 1.08m!)
    bm_blade = bmesh.new()
    bm_hamon = bmesh.new()

    # Subtle backward curve (+Y) toward tip so cutting edge on -Y sweeps forward elegantly
    stations = [
        (0.145, 0.022, -0.012, -0.032, 0.0065),
        (0.340, 0.026, -0.007, -0.027, 0.0062),
        (0.560, 0.034, 0.003, -0.017, 0.0056),
        (0.760, 0.046, 0.017, -0.002, 0.0048),
        (0.870, 0.056, 0.031, 0.014, 0.0040),
        (0.925, 0.062, 0.052, 0.044, 0.0022),
    ]

    body_rings = []
    edge_rings = []
    for z, ys, yb, ye, ht in stations:
        v_sl = bm_blade.verts.new((-ht, ys, z))
        v_sr = bm_blade.verts.new((ht, ys, z))
        v_bl = bm_blade.verts.new((-ht, yb, z))
        v_br = bm_blade.verts.new((ht, yb, z))
        body_rings.append((v_sl, v_sr, v_bl, v_br))

        e_bl = bm_hamon.verts.new((-ht, yb, z))
        e_br = bm_hamon.verts.new((ht, yb, z))
        e_tip = bm_hamon.verts.new((0.0, ye, z))
        edge_rings.append((e_bl, e_br, e_tip))

    for i in range(len(body_rings) - 1):
        sl0, sr0, bl0, br0 = body_rings[i]
        sl1, sr1, bl1, br1 = body_rings[i + 1]
        bm_blade.faces.new([sl0, sl1, sr1, sr0])
        bm_blade.faces.new([sl0, bl0, bl1, sl1])
        bm_blade.faces.new([sr0, sr1, br1, br0])
        bm_blade.faces.new([bl0, br0, br1, bl1])

        el0, er0, et0 = edge_rings[i]
        el1, er1, et1 = edge_rings[i + 1]
        bm_hamon.faces.new([el0, et0, et1, el1])
        bm_hamon.faces.new([er0, er1, et1, et0])
        bm_hamon.faces.new([el0, el1, er1, er0])

    sl0, sr0, bl0, br0 = body_rings[0]
    bm_blade.faces.new([sl0, sr0, br0, bl0])
    sl_t, sr_t, bl_t, br_t = body_rings[-1]
    bm_blade.faces.new([sl_t, bl_t, br_t, sr_t])

    el0, er0, et0 = edge_rings[0]
    bm_hamon.faces.new([el0, er0, et0])
    el_t, er_t, et_t = edge_rings[-1]
    bm_hamon.faces.new([el_t, et_t, er_t])

    new_mesh_object(bpy, "KatanaBladeBody", bm_blade, mat_blade)
    new_mesh_object(bpy, "KatanaBladeEdge", bm_hamon, mat_hamon)


def add_beam(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    width: float,
    thickness: float | None = None,
) -> None:
    """Add a square/rectangular beam connecting p0 to p1 cleanly."""
    v0 = Vector(p0)
    v1 = Vector(p1)
    delta = v1 - v0
    length = delta.length
    if length < 1e-6:
        return
    t = thickness if thickness is not None else width
    mid = (v0 + v1) * 0.5
    quat = Vector((0.0, 0.0, 1.0)).rotation_difference(delta.normalized())
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    bmesh.ops.transform(tmp, matrix=Matrix.Diagonal((width, t, length, 1.0)), verts=tmp.verts)
    xform = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def build_pimp_cane(bpy: Any) -> None:
    """Glossy ebony shaft + ornate golden knob/head + crimson velvet grip + gold ferrule, 0.96m tall."""
    mat_ebony = make_material(bpy, "CaneEbonyShaft", "#1B171D", roughness=0.18, metallic=0.12)
    mat_gold = make_material(bpy, "CaneOrnateGold", "#F5C642", roughness=0.18, metallic=0.92)
    mat_velvet = make_material(bpy, "CaneVelvetGrip", "#8E1944", roughness=0.74)
    mat_gem = make_material(
        bpy,
        "CaneRubyGem",
        "#FF2E54",
        roughness=0.12,
        metallic=0.18,
        emission_hex="#E01E44",
        emission_strength=0.45,
    )

    # Bottom gold ferrule tip (z: 0.000 -> 0.068) + ornate top collar & bold faceted gold orb/diamond head
    bm_gold = bmesh.new()
    add_lofted_rings(
        bm_gold,
        [
            (0.0, 0.0, 0.000, 0.014, 0.014),
            (0.0, 0.0, 0.012, 0.016, 0.016),
            (0.0, 0.0, 0.056, 0.0185, 0.0185),
            (0.0, 0.0, 0.068, 0.0215, 0.0215),
            (0.0, 0.0, 0.076, 0.0190, 0.0190),
        ],
        segments=8,
        angle_offset=math.pi / 8.0,
    )
    # Decorative gold trim rings framing the velvet grip section
    for rz in (0.618, 0.674, 0.730, 0.786):
        add_cylinder(bm_gold, 0.0265, 0.0265, 0.012, segments=8, loc=(0.0, 0.0, rz))

    # Ornate flared neck collar rising into chunky faceted golden cane head (z: 0.790 -> 0.960)
    add_lofted_rings(
        bm_gold,
        [
            (0.0, 0.0, 0.790, 0.023, 0.023),
            (0.0, 0.0, 0.818, 0.032, 0.032),
            (0.0, 0.0, 0.834, 0.026, 0.026),
            (0.0, 0.0, 0.858, 0.044, 0.044),
            (0.0, 0.0, 0.896, 0.052, 0.052),
            (0.0, 0.0, 0.934, 0.042, 0.042),
            (0.0, 0.0, 0.952, 0.026, 0.026),
            (0.0, 0.0, 0.960, 0.012, 0.012),
        ],
        segments=8,
        angle_offset=math.pi / 8.0,
    )
    # Four decorative gold crown ribs around the knob equator for bold 10-foot silhouette
    for i in range(4):
        ang = i * (math.pi / 2.0)
        add_box(
            bm_gold,
            (0.018, 0.018, 0.068),
            loc=(math.cos(ang) * 0.047, math.sin(ang) * 0.047, 0.896),
            rot=(0.0, 0.0, ang),
        )
    new_mesh_object(bpy, "PimpCaneGoldFittings", bm_gold, mat_gold)

    # Glossy tapered dark ebony cane shaft (z: 0.066 -> 0.795)
    bm_ebony = bmesh.new()
    add_lofted_rings(
        bm_ebony,
        [
            (0.0, 0.0, 0.066, 0.0185, 0.0185),
            (0.0, 0.0, 0.420, 0.0205, 0.0205),
            (0.0, 0.0, 0.795, 0.0228, 0.0228),
        ],
        segments=8,
        angle_offset=math.pi / 8.0,
    )
    new_mesh_object(bpy, "PimpCaneEbonyShaft", bm_ebony, mat_ebony)

    # Plush crimson-plum velvet upper grip band (z: 0.620 -> 0.784)
    bm_velvet = bmesh.new()
    add_lofted_rings(
        bm_velvet,
        [
            (0.0, 0.0, 0.620, 0.0246, 0.0246),
            (0.0, 0.0, 0.784, 0.0252, 0.0252),
        ],
        segments=8,
        angle_offset=math.pi / 8.0,
    )
    new_mesh_object(bpy, "PimpCaneVelvetGrip", bm_velvet, mat_velvet)

    # Faceted ruby jewel inlays on the golden knob & top finial
    bm_gem = bmesh.new()
    for i in range(4):
        ang = (math.pi / 4.0) + i * (math.pi / 2.0)
        add_box(
            bm_gem,
            (0.020, 0.020, 0.024),
            loc=(math.cos(ang) * 0.047, math.sin(ang) * 0.047, 0.896),
            rot=(0.0, 0.0, ang),
        )
    add_box(bm_gem, (0.024, 0.024, 0.016), loc=(0.0, 0.0, 0.952), rot=(0.0, 0.0, math.pi / 4.0))
    new_mesh_object(bpy, "PimpCaneRubyGems", bm_gem, mat_gem)


def build_nunchucks(bpy: Any) -> None:
    """Twin lacquered red-mahogany handles joined by chunky steel chain links, 0.48m tall, grip at origin."""
    mat_wood = make_material(bpy, "NunchuckRedMahogany", "#821E18", roughness=0.26)
    mat_grip = make_material(bpy, "NunchuckDarkGrip", "#1C1A1D", roughness=0.76)
    mat_gold = make_material(bpy, "NunchuckGoldBands", "#EEBF44", roughness=0.20, metallic=0.88)
    mat_steel = make_material(bpy, "NunchuckSteelChain", "#DCE5F0", roughness=0.18, metallic=0.90)

    bm_wood = bmesh.new()
    bm_grip = bmesh.new()
    bm_gold = bmesh.new()
    bm_steel = bmesh.new()

    def add_handle(xform: Matrix) -> None:
        """Build a 0.34m octagonal hardwood nunchuck handle along local Z (-0.17..+0.17)."""
        # Main lacquered mahogany body
        tmp_w = bmesh.new()
        add_lofted_rings(
            tmp_w,
            [
                (0.0, 0.0, -0.170, 0.0205, 0.0205),
                (0.0, 0.0, -0.040, 0.0195, 0.0195),
                (0.0, 0.0, 0.148, 0.0168, 0.0168),
            ],
            segments=8,
            angle_offset=math.pi / 8.0,
        )
        bmesh.ops.transform(tmp_w, matrix=xform, verts=tmp_w.verts)
        merge_tmp(bm_wood, tmp_w)

        # Dark ribbed grip bands on lower half
        tmp_g = bmesh.new()
        for gz in (-0.132, -0.098, -0.064, -0.030):
            add_cylinder(tmp_g, 0.0216, 0.0216, 0.014, segments=8, loc=(0.0, 0.0, gz))
        bmesh.ops.transform(tmp_g, matrix=xform, verts=tmp_g.verts)
        merge_tmp(bm_grip, tmp_g)

        # Gold decorative butt cap & upper ferrule collar
        tmp_au = bmesh.new()
        add_lofted_rings(
            tmp_au,
            [
                (0.0, 0.0, -0.180, 0.0180, 0.0180),
                (0.0, 0.0, -0.168, 0.0218, 0.0218),
                (0.0, 0.0, -0.152, 0.0218, 0.0218),
            ],
            segments=8,
            angle_offset=math.pi / 8.0,
        )
        add_lofted_rings(
            tmp_au,
            [
                (0.0, 0.0, 0.118, 0.0185, 0.0185),
                (0.0, 0.0, 0.150, 0.0182, 0.0182),
            ],
            segments=8,
            angle_offset=math.pi / 8.0,
        )
        bmesh.ops.transform(tmp_au, matrix=xform, verts=tmp_au.verts)
        merge_tmp(bm_gold, tmp_au)

        # Steel top cap & chain swivel eyelet
        tmp_st = bmesh.new()
        add_lofted_rings(
            tmp_st,
            [
                (0.0, 0.0, 0.148, 0.0172, 0.0172),
                (0.0, 0.0, 0.168, 0.0150, 0.0150),
            ],
            segments=8,
            angle_offset=math.pi / 8.0,
        )
        add_box(tmp_st, (0.014, 0.010, 0.024), loc=(0.0, 0.0, 0.178))
        bmesh.ops.transform(tmp_st, matrix=xform, verts=tmp_st.verts)
        merge_tmp(bm_steel, tmp_st)

    # Primary held handle centered right at origin (0, 0, 0), upright along +Z
    left_xform = Matrix.Translation(Vector((0.0, 0.0, 0.0)))
    add_handle(left_xform)

    # Swinging second handle offset along +X and tilted outward for iconic nunchuck silhouette
    right_xform = (
        Matrix.Translation(Vector((0.158, 0.0, -0.012)))
        @ Euler((0.0, -0.34, 0.0), "XYZ").to_matrix().to_4x4()
    )
    add_handle(right_xform)

    # Chunky blocky steel chain links arcing cleanly from primary top (0, 0, 0.184) to second top
    p_start = left_xform @ Vector((0.0, 0.0, 0.184))
    p_end = right_xform @ Vector((0.0, 0.0, 0.184))
    p_mid = Vector(((p_start.x + p_end.x) * 0.5, 0.0, max(p_start.z, p_end.z) + 0.118))

    def add_chain_link(center: Vector, tangent: Vector, twist_rad: float) -> None:
        """Chunky faceted open rectangular chain link (4 solid steel bars)."""
        tmp = bmesh.new()
        link_len = 0.044
        link_wid = 0.028
        bar_t = 0.0085
        half_l = (link_len - bar_t) * 0.5
        half_w = (link_wid - bar_t) * 0.5
        add_box(tmp, (bar_t, bar_t, link_len), loc=(-half_w, 0.0, 0.0))
        add_box(tmp, (bar_t, bar_t, link_len), loc=(half_w, 0.0, 0.0))
        add_box(tmp, (link_wid, bar_t, bar_t), loc=(0.0, 0.0, -half_l))
        add_box(tmp, (link_wid, bar_t, bar_t), loc=(0.0, 0.0, half_l))
        quat = Vector((0.0, 0.0, 1.0)).rotation_difference(tangent.normalized())
        twist = Euler((0.0, 0.0, twist_rad), "XYZ").to_matrix().to_4x4()
        xform = Matrix.Translation(center) @ quat.to_matrix().to_4x4() @ twist
        bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
        merge_tmp(bm_steel, tmp)

    # 5 interlocking links sampled along quadratic Bezier arc
    num_links = 5
    for idx in range(num_links):
        t = (idx + 0.5) / num_links
        u = 1.0 - t
        pos = (u * u) * p_start + (2.0 * u * t) * p_mid + (t * t) * p_end
        deriv = 2.0 * u * (p_mid - p_start) + 2.0 * t * (p_end - p_mid)
        twist = 0.0 if idx % 2 == 0 else math.pi * 0.5
        add_chain_link(pos, deriv, twist)

    new_mesh_object(bpy, "NunchuckMahoganyHandles", bm_wood, mat_wood)
    new_mesh_object(bpy, "NunchuckGripBands", bm_grip, mat_grip)
    new_mesh_object(bpy, "NunchuckGoldFerrules", bm_gold, mat_gold)
    new_mesh_object(bpy, "NunchuckSteelChain", bm_steel, mat_steel)


def build_police_baton(bpy: Any) -> None:
    """Classic black rubberized PR-24 tonfa/nightstick, 0.62m tall, side handle facing -Y."""
    mat_shaft = make_material(bpy, "BatonPolymerBlack", "#22252C", roughness=0.38)
    mat_rubber = make_material(bpy, "BatonRubberGrip", "#2E323B", roughness=0.80)
    mat_steel = make_material(bpy, "BatonSteelTip", "#DCE4EE", roughness=0.18, metallic=0.88)
    mat_blue = make_material(bpy, "BatonPoliceBand", "#2E78D8", roughness=0.28, metallic=0.45)

    # Main satin-black striking shaft & T-junction collar (z: 0.025 -> 0.588)
    bm_shaft = bmesh.new()
    add_lofted_rings(
        bm_shaft,
        [
            (0.0, 0.0, 0.025, 0.0205, 0.0205),
            (0.0, 0.0, 0.180, 0.0215, 0.0215),
            (0.0, 0.0, 0.192, 0.0265, 0.0265),
            (0.0, 0.0, 0.232, 0.0265, 0.0265),
            (0.0, 0.0, 0.244, 0.0220, 0.0220),
            (0.0, 0.0, 0.588, 0.0215, 0.0215),
        ],
        segments=8,
        angle_offset=math.pi / 8.0,
    )
    # Reinforced collar block at T-junction supporting side tonfa handle
    add_box(bm_shaft, (0.044, 0.056, 0.048), loc=(0.0, -0.018, 0.212))
    # Side tonfa core stem projecting along -Y (glTF +Z forward)
    add_cylinder(
        bm_shaft,
        0.0175,
        0.0165,
        0.135,
        segments=8,
        loc=(0.0, -0.088, 0.212),
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    new_mesh_object(bpy, "PoliceBatonShaft", bm_shaft, mat_shaft)

    # Ribbed rubberized rear grip & perpendicular tonfa side handle grip + end guard knob
    bm_rubber = bmesh.new()
    # Rear lower handle sleeve + 5 chunky grip ribs
    add_lofted_rings(
        bm_rubber,
        [
            (0.0, 0.0, 0.036, 0.0230, 0.0230),
            (0.0, 0.0, 0.172, 0.0230, 0.0230),
        ],
        segments=8,
        angle_offset=math.pi / 8.0,
    )
    for i in range(5):
        rz = 0.052 + i * 0.026
        add_cylinder(bm_rubber, 0.0252, 0.0252, 0.012, segments=8, loc=(0.0, 0.0, rz))

    # Side handle rubber grip ribs + flared palm guard knob at tip (-Y)
    for i in range(4):
        ry = -0.058 - i * 0.022
        add_cylinder(
            bm_rubber,
            0.0210,
            0.0210,
            0.011,
            segments=8,
            loc=(0.0, ry, 0.212),
            rot=(math.pi * 0.5, 0.0, 0.0),
        )
    # Flared rubber pommel cap on end of side handle
    add_cylinder(
        bm_rubber,
        0.0260,
        0.0220,
        0.024,
        segments=8,
        loc=(0.0, -0.152, 0.212),
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    new_mesh_object(bpy, "PoliceBatonRubberGrips", bm_rubber, mat_rubber)

    # Brushed steel striking tip, lower pommel cap, collar ring & side-handle stud
    bm_steel = bmesh.new()
    # Lower steel pommel resting flush on z=0
    add_lofted_rings(
        bm_steel,
        [
            (0.0, 0.0, 0.000, 0.022, 0.022),
            (0.0, 0.0, 0.016, 0.027, 0.027),
            (0.0, 0.0, 0.032, 0.024, 0.024),
        ],
        segments=8,
        angle_offset=math.pi / 8.0,
    )
    # Brushed steel striking tip cap (z: 0.584 -> 0.620)
    add_lofted_rings(
        bm_steel,
        [
            (0.0, 0.0, 0.584, 0.0226, 0.0226),
            (0.0, 0.0, 0.608, 0.0220, 0.0220),
            (0.0, 0.0, 0.620, 0.0145, 0.0145),
        ],
        segments=8,
        angle_offset=math.pi / 8.0,
    )
    # Steel reinforcement collar above T-junction + side-handle tip button
    add_cylinder(bm_steel, 0.0245, 0.0245, 0.014, segments=8, loc=(0.0, 0.0, 0.248))
    add_cylinder(
        bm_steel,
        0.015,
        0.013,
        0.010,
        segments=8,
        loc=(0.0, -0.166, 0.212),
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    new_mesh_object(bpy, "PoliceBatonSteelHardware", bm_steel, mat_steel)

    # Crisp tactical police-blue identification band above collar
    bm_blue = bmesh.new()
    add_cylinder(bm_blue, 0.0238, 0.0238, 0.020, segments=8, loc=(0.0, 0.0, 0.268))
    new_mesh_object(bpy, "PoliceBatonBlueBand", bm_blue, mat_blue)


def build_cafeteria_tray(bpy: Any) -> None:
    """Stamped brushed-steel institutional cafeteria tray (0.44 x 0.32 x 0.04m) with 5 recessed wells."""
    mat_steel = make_material(bpy, "TrayBrushedSteel", "#C8D0D8", roughness=0.28, metallic=0.82)
    mat_well = make_material(bpy, "TrayRecessedWell", "#8B95A1", roughness=0.42, metallic=0.68)
    mat_rim = make_material(bpy, "TrayRolledRim", "#E4ECF4", roughness=0.16, metallic=0.90)

    w = 0.440
    d = 0.320
    h = 0.040
    wall_t = 0.016

    # Stamped brushed-steel tray body: solid base, perimeter walls, and internal compartment dividers
    bm_steel = bmesh.new()
    # Flat stamped base plate resting flush on z=0
    add_box(bm_steel, (w - 0.032, d - 0.032, 0.010), loc=(0.0, 0.0, 0.005))

    # Outer sloped/stepped perimeter walls (z: 0.006 -> 0.034)
    add_box(bm_steel, (w - 0.014, wall_t, 0.028), loc=(0.0, -d * 0.5 + 0.015, 0.020))
    add_box(bm_steel, (w - 0.014, wall_t, 0.028), loc=(0.0, d * 0.5 - 0.015, 0.020))
    add_box(bm_steel, (wall_t, d - 0.014, 0.028), loc=(-w * 0.5 + 0.015, 0.0, 0.020))
    add_box(bm_steel, (wall_t, d - 0.014, 0.028), loc=(w * 0.5 - 0.015, 0.0, 0.020))

    # Authentic 5-compartment stamped prison tray divider ridges (z: 0.010 -> 0.031)
    # Main horizontal divider separating upper side-dish row (+Y) from lower main entree row (-Y)
    add_box(bm_steel, (w - 0.038, 0.014, 0.021), loc=(0.0, 0.026, 0.0205))
    # Upper row: two vertical dividers creating 3 side/cup compartments
    add_box(bm_steel, (0.014, 0.118, 0.021), loc=(-0.068, 0.088, 0.0205))
    add_box(bm_steel, (0.014, 0.118, 0.021), loc=(0.072, 0.088, 0.0205))
    # Lower row: vertical divider separating big main entree well (left) from utensil/dessert slot (right)
    add_box(bm_steel, (0.014, 0.164, 0.021), loc=(0.072, -0.058, 0.0205))
    new_mesh_object(bpy, "CafeteriaTrayBody", bm_steel, mat_steel)

    # Slightly darker muted-steel recessed well floors for crisp visual separation of compartments
    bm_well = bmesh.new()
    well_specs = [
        # (cx, cy, sx, sy)
        (-0.136, 0.088, 0.116, 0.104),  # top-left side well
        (0.002, 0.088, 0.120, 0.104),   # top-center side well
        (0.138, 0.088, 0.112, 0.104),   # top-right cup/milk well
        (-0.064, -0.058, 0.254, 0.146), # bottom-left main entree well
        (0.138, -0.058, 0.112, 0.146),  # bottom-right silverware/dessert well
    ]
    for wx, wy, sx, sy in well_specs:
        add_box(bm_well, (sx, sy, 0.004), loc=(wx, wy, 0.012))
    new_mesh_object(bpy, "CafeteriaTrayWells", bm_well, mat_well)

    # Crisp rolled polished outer lip rim & side grip flanges (z: 0.032 -> 0.040)
    bm_rim = bmesh.new()
    rim_h = 0.009
    rim_z = h - rim_h * 0.5
    add_box(bm_rim, (w, 0.018, rim_h), loc=(0.0, -d * 0.5 + 0.009, rim_z))
    add_box(bm_rim, (w, 0.018, rim_h), loc=(0.0, d * 0.5 - 0.009, rim_z))
    add_box(bm_rim, (0.018, d, rim_h), loc=(-w * 0.5 + 0.009, 0.0, rim_z))
    add_box(bm_rim, (0.018, d, rim_h), loc=(w * 0.5 - 0.009, 0.0, rim_z))
    # Subtle raised divider caps catching overhead highlights
    add_box(bm_rim, (w - 0.040, 0.008, 0.004), loc=(0.0, 0.026, 0.032))
    add_box(bm_rim, (0.008, 0.116, 0.004), loc=(-0.068, 0.088, 0.032))
    add_box(bm_rim, (0.008, 0.116, 0.004), loc=(0.072, 0.088, 0.032))
    add_box(bm_rim, (0.008, 0.162, 0.004), loc=(0.072, -0.058, 0.032))
    new_mesh_object(bpy, "CafeteriaTrayRim", bm_rim, mat_rim)


def build_dumbbell(bpy: Any) -> None:
    """Heavy cast-iron hexagonal gym dumbbell (0.38m wide), resting flat on hex faces at z=0."""
    mat_iron = make_material(bpy, "DumbbellCastIron", "#2C3038", roughness=0.48, metallic=0.74)
    mat_chrome = make_material(bpy, "DumbbellChromeBar", "#E2E9F2", roughness=0.14, metallic=0.92)
    mat_stripe = make_material(bpy, "DumbbellCrimsonCollar", "#CC2228", roughness=0.38)

    # Flat-bottomed hex radius: circumradius R = 0.090 -> flat-to-flat height = R * sqrt(3) = 0.1559m
    # Center bar at z_c = R * sqrt(3) / 2 = 0.07794 so bottom hex flats sit strictly on z = 0.0!
    hex_r = 0.090
    z_c = hex_r * math.sqrt(3.0) * 0.5

    # Knurled chrome bar running along X (-0.098 .. +0.098) + end bolt caps
    bm_chrome = bmesh.new()
    add_cylinder(
        bm_chrome,
        0.0185,
        0.0185,
        0.196,
        segments=8,
        loc=(0.0, 0.0, z_c),
        rot=(0.0, math.pi * 0.5, 0.0),
    )
    # Raised knurled grip bands along center of handle
    for i in range(7):
        kx = -0.054 + i * 0.018
        add_cylinder(
            bm_chrome,
            0.0212,
            0.0212,
            0.010,
            segments=8,
            loc=(kx, 0.0, z_c),
            rot=(0.0, math.pi * 0.5, 0.0),
        )
    # Chunky chrome locking collars & recessed outer end bolts
    for sx in (-1.0, 1.0):
        add_cylinder(
            bm_chrome,
            0.029,
            0.029,
            0.018,
            segments=8,
            loc=(sx * 0.088, 0.0, z_c),
            rot=(0.0, math.pi * 0.5, 0.0),
        )
        add_cylinder(
            bm_chrome,
            0.022,
            0.022,
            0.014,
            segments=6,
            loc=(sx * 0.188, 0.0, z_c),
            rot=(0.0, math.pi * 0.5, 0.0),
        )
    new_mesh_object(bpy, "DumbbellChromeHandle", bm_chrome, mat_chrome)

    # Bold crimson weight-class accent rings between collar and iron heads
    bm_stripe = bmesh.new()
    for sx in (-1.0, 1.0):
        add_cylinder(
            bm_stripe,
            0.044,
            0.044,
            0.012,
            segments=6,
            loc=(sx * 0.100, 0.0, z_c),
            rot=(0.0, math.pi * 0.5, 0.0),
        )
    new_mesh_object(bpy, "DumbbellCrimsonRings", bm_stripe, mat_stripe)

    # Heavy beveled cast-iron hexagonal weight heads (x: +-0.104 -> +-0.190 -> total width 0.380m)
    bm_iron = bmesh.new()
    for sx in (-1.0, 1.0):
        # Build hex prism along local Z first with vertices at 0, 60, 120... deg
        # After rotating +90 deg around Y, local X -> -Z and local Y -> Y;
        # wait: with angle_offset = pi/6 (30 deg), vertices in local XY have y = +-R, x = +-R*sqrt(3)/2!
        # After rot=(0, pi/2, 0), local X maps to world -Z, so world Z spans [-R*sqrt(3)/2, +R*sqrt(3)/2]
        # giving dead-flat horizontal faces on bottom and top!
        tmp_hex = bmesh.new()
        add_lofted_rings(
            tmp_hex,
            [
                (0.0, 0.0, -0.043, hex_r * 0.80, hex_r * 0.80),
                (0.0, 0.0, -0.032, hex_r, hex_r),
                (0.0, 0.0, 0.032, hex_r, hex_r),
                (0.0, 0.0, 0.043, hex_r * 0.80, hex_r * 0.80),
            ],
            segments=6,
            angle_offset=math.pi / 6.0,
        )
        xform = (
            Matrix.Translation(Vector((sx * 0.147, 0.0, z_c)))
            @ Euler((0.0, math.pi * 0.5, 0.0), "XYZ").to_matrix().to_4x4()
        )
        bmesh.ops.transform(tmp_hex, matrix=xform, verts=tmp_hex.verts)
        merge_tmp(bm_iron, tmp_hex)
    new_mesh_object(bpy, "DumbbellIronWeights", bm_iron, mat_iron)


def build_broken_cue(bpy: Any) -> None:
    """Snapped pool cue lower half with jagged splintered maple spear tip, 0.86m tall, bottom-center."""
    mat_ebony = make_material(bpy, "BrokenCueEbonyButt", "#1C1817", roughness=0.38)
    mat_crimson = make_material(bpy, "BrokenCueCrimsonSplice", "#B81D24", roughness=0.44)
    mat_maple = make_material(bpy, "BrokenCueMapleShaft", "#E0B97E", roughness=0.44)
    mat_ferrule = make_material(bpy, "BrokenCueJointRing", "#F4F2EA", roughness=0.28)
    mat_splinter = make_material(bpy, "BrokenCueRawSplinter", "#F2DAB0", roughness=0.76)

    # Rubber bumper + ebony lower butt (0.00 -> 0.50m)
    bm_ebony = bmesh.new()
    add_lofted_rings(
        bm_ebony,
        [
            (0.0, 0.0, 0.000, 0.020, 0.020),
            (0.0, 0.0, 0.025, 0.024, 0.024),
            (0.0, 0.0, 0.500, 0.0195, 0.0195),
        ],
        segments=8,
    )
    new_mesh_object(bpy, "BrokenCueButt", bm_ebony, mat_ebony)

    # Bold crimson grip wrap & diamond splice collars matching intact pool cue
    bm_crimson = bmesh.new()
    add_lofted_rings(
        bm_crimson,
        [
            (0.0, 0.0, 0.105, 0.0250, 0.0250),
            (0.0, 0.0, 0.340, 0.0225, 0.0225),
        ],
        segments=8,
    )
    for ang_idx in range(4):
        ang = ang_idx * (math.pi / 2.0)
        px = math.cos(ang) * 0.0202
        py = math.sin(ang) * 0.0202
        add_box(bm_crimson, (0.009, 0.009, 0.115), loc=(px, py, 0.485), rot=(0.0, 0.0, ang))
    new_mesh_object(bpy, "BrokenCueSplice", bm_crimson, mat_crimson)

    # White ivory joint collar
    bm_ferrule = bmesh.new()
    add_lofted_rings(
        bm_ferrule,
        [
            (0.0, 0.0, 0.492, 0.0208, 0.0208),
            (0.0, 0.0, 0.516, 0.0208, 0.0208),
        ],
        segments=8,
    )
    new_mesh_object(bpy, "BrokenCueJoint", bm_ferrule, mat_ferrule)

    # Maple shaft rising to snapped break line (0.50 -> 0.72m)
    bm_maple = bmesh.new()
    add_lofted_rings(
        bm_maple,
        [
            (0.0, 0.0, 0.500, 0.0195, 0.0195),
            (0.0, 0.0, 0.690, 0.0175, 0.0175),
            (0.0, 0.0, 0.725, 0.0165, 0.0165),
        ],
        segments=8,
    )
    new_mesh_object(bpy, "BrokenCueShaft", bm_maple, mat_maple)

    # Asymmetric sharp splintered pale-wood spear shards rising from break (0.71 -> 0.86m)
    bm_splinter = bmesh.new()
    # Dominant central dagger spike angled forward (-Y) + 4 jagged secondary splinters
    shard_specs = [
        # (base_x, base_y, z0, tip_x, tip_y, z1, r_base)
        (0.000, -0.006, 0.705, 0.000, -0.011, 0.860, 0.0115),
        (0.009, 0.004, 0.710, 0.013, 0.006, 0.818, 0.0085),
        (-0.009, 0.003, 0.708, -0.014, 0.004, 0.796, 0.0085),
        (0.002, 0.010, 0.712, 0.004, 0.013, 0.774, 0.0075),
        (-0.006, -0.008, 0.710, -0.008, -0.012, 0.788, 0.0065),
    ]
    for bx, by, z0, tx, ty, z1, rb in shard_specs:
        tmp = bmesh.new()
        segs = 4
        base_vs = [
            tmp.verts.new(
                (bx + math.cos(i * math.pi * 0.5) * rb, by + math.sin(i * math.pi * 0.5) * rb, z0)
            )
            for i in range(segs)
        ]
        vtip = tmp.verts.new((tx, ty, z1))
        for i in range(segs):
            ni = (i + 1) % segs
            tmp.faces.new([base_vs[i], base_vs[ni], vtip])
        tmp.faces.new([base_vs[3], base_vs[2], base_vs[1], base_vs[0]])
        merge_tmp(bm_splinter, tmp)
    new_mesh_object(bpy, "BrokenCueSplinters", bm_splinter, mat_splinter)


def build_wood_leg(bpy: Any) -> None:
    """Torn dark-oak chair/table leg club with jagged splintered end & iron hardware, 0.58m tall."""
    mat_oak = make_material(bpy, "WoodLegDarkOak", "#56331D", roughness=0.64)
    mat_splinter = make_material(bpy, "WoodLegRawSplinter", "#CFA066", roughness=0.78)
    mat_iron = make_material(bpy, "WoodLegIronFoot", "#2B2F36", roughness=0.40, metallic=0.80)
    mat_nail = make_material(bpy, "WoodLegSteelNail", "#B8C2CE", roughness=0.28, metallic=0.88)

    # Dark iron foot ferrule cap resting flush at z=0 (matches chair/stool leg caps!)
    bm_iron = bmesh.new()
    add_box(bm_iron, (0.048, 0.048, 0.028), loc=(0.0, 0.0, 0.014))
    # Torn apron corner L-bracket strap clinging near top of leg
    add_box(bm_iron, (0.056, 0.012, 0.068), loc=(0.0, 0.027, 0.440))
    new_mesh_object(bpy, "WoodLegHardware", bm_iron, mat_iron)

    # Chunky slightly tapered square roadhouse timber leg (z: 0.026 -> 0.485)
    bm_oak = bmesh.new()
    add_lofted_rings(
        bm_oak,
        [
            (0.0, 0.0, 0.026, 0.028, 0.028),
            (0.0, 0.0, 0.160, 0.030, 0.030),
            (0.0, 0.0, 0.340, 0.034, 0.034),
            (0.0, 0.0, 0.475, 0.036, 0.036),
        ],
        segments=4,
        angle_offset=math.pi / 4.0,
    )
    # Torn-off stretcher stub block jutting slightly from side (+Y) at mid-shaft
    add_box(bm_oak, (0.026, 0.048, 0.034), loc=(0.0, 0.032, 0.215))
    new_mesh_object(bpy, "WoodLegShaft", bm_oak, mat_oak)

    # Exposed jagged raw pale wood splinters crowning the ripped top (z: 0.465 -> 0.580)
    bm_splinter = bmesh.new()
    splinters = [
        (-0.012, -0.010, 0.468, -0.015, -0.014, 0.580, 0.014),
        (0.012, -0.008, 0.468, 0.014, -0.011, 0.548, 0.013),
        (0.010, 0.012, 0.468, 0.013, 0.015, 0.562, 0.012),
        (-0.011, 0.011, 0.468, -0.013, 0.013, 0.532, 0.012),
        (0.000, 0.000, 0.468, 0.002, -0.003, 0.540, 0.015),
    ]
    for bx, by, z0, tx, ty, z1, rb in splinters:
        tmp = bmesh.new()
        base_vs = [
            tmp.verts.new(
                (bx + math.cos(i * math.pi * 0.5) * rb, by + math.sin(i * math.pi * 0.5) * rb, z0)
            )
            for i in range(4)
        ]
        vtip = tmp.verts.new((tx, ty, z1))
        for i in range(4):
            ni = (i + 1) % 4
            tmp.faces.new([base_vs[i], base_vs[ni], vtip])
        tmp.faces.new([base_vs[3], base_vs[2], base_vs[1], base_vs[0]])
        merge_tmp(bm_splinter, tmp)
    # Raw torn face on the snapped stretcher stub
    add_box(bm_splinter, (0.022, 0.012, 0.028), loc=(0.0, 0.056, 0.215))
    new_mesh_object(bpy, "WoodLegSplinters", bm_splinter, mat_splinter)

    # Exposed gleaming bent steel nails protruding from the smashed head (striking side -Y!)
    bm_nail = bmesh.new()
    add_beam(bm_nail, (0.0, -0.018, 0.490), (0.006, -0.064, 0.514), 0.007, 0.007)
    add_beam(bm_nail, (-0.012, -0.016, 0.452), (-0.018, -0.052, 0.462), 0.006, 0.006)
    # Rivet bolts on bracket
    add_box(bm_nail, (0.014, 0.018, 0.014), loc=(-0.014, 0.032, 0.456))
    add_box(bm_nail, (0.014, 0.018, 0.014), loc=(0.014, 0.032, 0.424))
    new_mesh_object(bpy, "WoodLegNails", bm_nail, mat_nail)


def build_shotgun(bpy: Any) -> None:
    """Chunky roadhouse 12-gauge pump-action shotgun, 0.92m long along -Y (glTF +Z), grip at origin."""
    mat_walnut = make_material(bpy, "ShotgunWalnutStock", "#744221", roughness=0.50)
    mat_gunmetal = make_material(bpy, "ShotgunGunmetal", "#404854", roughness=0.26, metallic=0.82)
    mat_bolt = make_material(bpy, "ShotgunSteelBolt", "#D4DDE8", roughness=0.16, metallic=0.90)
    mat_rubber = make_material(bpy, "ShotgunRubberPad", "#181A1F", roughness=0.84)
    mat_brass = make_material(bpy, "ShotgunBrassAccent", "#E8B946", roughness=0.20, metallic=0.90)

    # 1. Rich walnut buttstock & smooth contoured wrist grip lofted continuously from receiver (+0.00 -> +0.288)
    bm_wood = bmesh.new()
    tmp_stock = bmesh.new()
    stock_rings = [
        # (y, z_top, z_bot, half_w) — flows cleanly downward from rear receiver tang into classic roadhouse stock
        (-0.022, 0.056, -0.002, 0.022),
        (0.036, 0.028, -0.026, 0.020),
        (0.095, 0.018, -0.044, 0.022),
        (0.195, 0.012, -0.074, 0.024),
        (0.288, 0.008, -0.102, 0.026),
    ]
    s_rings = []
    for sy, zt, zb, hw in stock_rings:
        s_rings.append(
            [
                tmp_stock.verts.new((-hw, sy, zb)),
                tmp_stock.verts.new((hw, sy, zb)),
                tmp_stock.verts.new((hw, sy, zt)),
                tmp_stock.verts.new((-hw, sy, zt)),
            ]
        )
    for i in range(len(s_rings) - 1):
        ra, rb = s_rings[i], s_rings[i + 1]
        for k in range(4):
            nk = (k + 1) % 4
            tmp_stock.faces.new([ra[k], ra[nk], rb[nk], rb[k]])
    tmp_stock.faces.new([s_rings[0][3], s_rings[0][2], s_rings[0][1], s_rings[0][0]])
    tmp_stock.faces.new([s_rings[-1][0], s_rings[-1][1], s_rings[-1][2], s_rings[-1][3]])
    merge_tmp(bm_wood, tmp_stock)

    # Chunky grooved pump-action wooden forend slide around under-barrel tube (y: -0.27..-0.47)
    add_box(bm_wood, (0.056, 0.196, 0.052), loc=(0.0, -0.370, 0.012))
    for i in range(6):
        gy = -0.296 - i * 0.030
        add_box(bm_wood, (0.062, 0.016, 0.056), loc=(0.0, gy, 0.012))
    new_mesh_object(bpy, "ShotgunWalnutFurniture", bm_wood, mat_walnut)

    # 2. Dark blued/parkerized steel receiver, long upper barrel, under-barrel mag tube & trigger guard
    bm_metal = bmesh.new()
    # Heavy boxy receiver (y: -0.02..-0.22, z: -0.008..+0.078)
    add_box(bm_metal, (0.052, 0.205, 0.082), loc=(0.0, -0.118, 0.036))
    # Slightly chamfered top receiver ridge
    add_box(bm_metal, (0.042, 0.198, 0.014), loc=(0.0, -0.118, 0.080))
    # Trigger guard loop under receiver/wrist (centered near y=-0.035, z=-0.022)
    add_box(bm_metal, (0.024, 0.064, 0.010), loc=(0.0, -0.034, -0.040))
    add_box(bm_metal, (0.024, 0.010, 0.038), loc=(0.0, -0.064, -0.022))
    add_box(bm_metal, (0.024, 0.010, 0.034), loc=(0.0, -0.004, -0.022))
    # Trigger blade
    add_box(bm_metal, (0.010, 0.012, 0.026), loc=(0.0, -0.030, -0.016), rot=(-0.22, 0.0, 0.0))

    # Long heavy octagonal 12-gauge upper barrel (y: -0.21..-0.618, z: +0.058)
    add_cylinder(
        bm_metal,
        0.019,
        0.0175,
        0.412,
        segments=8,
        loc=(0.0, -0.416, 0.058),
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    # Ventilated top barrel sighting rib for bold iconic silhouette
    add_box(bm_metal, (0.016, 0.396, 0.010), loc=(0.0, -0.412, 0.080))
    for i in range(6):
        py = -0.255 - i * 0.064
        add_box(bm_metal, (0.012, 0.018, 0.010), loc=(0.0, py, 0.072))

    # Under-barrel tubular magazine (y: -0.21..-0.545, z: +0.018)
    add_cylinder(
        bm_metal,
        0.016,
        0.016,
        0.335,
        segments=8,
        loc=(0.0, -0.378, 0.018),
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    # Barrel-to-magazine clamp ring near front of tube
    add_box(bm_metal, (0.040, 0.024, 0.072), loc=(0.0, -0.525, 0.038))
    new_mesh_object(bpy, "ShotgunReceiverAndBarrel", bm_metal, mat_gunmetal)

    # 3. Brushed bright steel ejection bolt carrier, action guide bars, mag cap & rear sight notch
    bm_bolt = bmesh.new()
    # Gleaming side ejection port bolt plate on +X side of receiver
    add_box(bm_bolt, (0.010, 0.082, 0.030), loc=(0.024, -0.135, 0.052))
    # Dual pump action guide bars connecting forend to receiver
    for sx in (-0.025, 0.025):
        add_box(bm_bolt, (0.008, 0.078, 0.010), loc=(sx, -0.242, 0.024))
    # Knurled steel magazine end cap
    add_cylinder(
        bm_bolt,
        0.0185,
        0.0175,
        0.026,
        segments=8,
        loc=(0.0, -0.556, 0.018),
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    # Receiver rear ghost-ring sight & steel muzzle crown lip
    add_box(bm_bolt, (0.024, 0.018, 0.014), loc=(0.0, -0.045, 0.090))
    add_cylinder(
        bm_bolt,
        0.0185,
        0.0185,
        0.010,
        segments=8,
        loc=(0.0, -0.620, 0.058),
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    new_mesh_object(bpy, "ShotgunSteelHardware", bm_bolt, mat_bolt)

    # 4. Matte rubber recoil buttpad + dark recessed muzzle bore
    bm_rubber = bmesh.new()
    add_box(bm_rubber, (0.052, 0.022, 0.112), loc=(0.0, 0.298, -0.044))
    add_cylinder(
        bm_rubber,
        0.012,
        0.012,
        0.008,
        segments=8,
        loc=(0.0, -0.624, 0.058),
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    new_mesh_object(bpy, "ShotgunButtpadAndBore", bm_rubber, mat_rubber)

    # 5. Gleaming brass front bead sight & bottom loading gate accent
    bm_brass = bmesh.new()
    add_box(bm_brass, (0.012, 0.014, 0.014), loc=(0.0, -0.606, 0.092))
    add_box(bm_brass, (0.026, 0.064, 0.008), loc=(0.0, -0.130, -0.006))
    new_mesh_object(bpy, "ShotgunBrassAccents", bm_brass, mat_brass)


def build_pistol(bpy: Any) -> None:
    """Tactical 9mm service handgun, 0.28m long along -Y (glTF +Z), grip centered at origin."""
    mat_slide = make_material(bpy, "PistolSlideSteel", "#545E6C", roughness=0.22, metallic=0.84)
    mat_frame = make_material(bpy, "PistolFrameMatte", "#22262E", roughness=0.58, metallic=0.30)
    mat_grip = make_material(bpy, "PistolGripWalnut", "#683C20", roughness=0.60)
    mat_chrome = make_material(bpy, "PistolChromeAccent", "#E0E9F4", roughness=0.14, metallic=0.92)

    # 1. Brushed dark steel upper slide, rear serrations, iron sights & hammer spur
    bm_slide = bmesh.new()
    # Main blocky voxel slide (y: +0.050..-0.205, z: +0.026..+0.072)
    add_box(bm_slide, (0.036, 0.252, 0.044), loc=(0.0, -0.078, 0.049))
    # Beveled upper slide crown strip
    add_box(bm_slide, (0.028, 0.248, 0.008), loc=(0.0, -0.078, 0.073))
    # Chunky rear cocking serration ribs on both sides
    for i in range(4):
        sy = 0.032 - i * 0.013
        add_box(bm_slide, (0.040, 0.006, 0.030), loc=(0.0, sy, 0.048))
    # Rear twin-notch iron sight posts + front sight blade
    for sx in (-0.010, 0.010):
        add_box(bm_slide, (0.007, 0.014, 0.012), loc=(sx, 0.036, 0.080))
    add_box(bm_slide, (0.007, 0.016, 0.013), loc=(0.0, -0.190, 0.080))
    # Exposed rear hammer spur
    add_box(bm_slide, (0.014, 0.020, 0.018), loc=(0.0, 0.055, 0.044), rot=(-0.45, 0.0, 0.0))
    new_mesh_object(bpy, "PistolSlide", bm_slide, mat_slide)

    # 2. Dark matte lower frame, angled grip core centered at (0,0,0), trigger guard & magazine pad
    bm_frame = bmesh.new()
    # Lower dust cover / accessory rail frame beneath slide (y: +0.046..-0.198, z: +0.008..+0.028)
    add_box(bm_frame, (0.034, 0.244, 0.020), loc=(0.0, -0.076, 0.018))
    # Beavertail tang at back of frame
    add_box(bm_frame, (0.030, 0.026, 0.014), loc=(0.0, 0.052, 0.022))
    # Angled grip frame centered nicely near (0, 0, -0.035)
    add_box(bm_frame, (0.034, 0.060, 0.118), loc=(0.0, 0.004, -0.038), rot=(-0.22, 0.0, 0.0))
    # Snug beveled magazine basepad aligned flush with angled grip bottom (z ~ -0.096)
    add_box(bm_frame, (0.036, 0.060, 0.013), loc=(0.0, -0.009, -0.096), rot=(-0.22, 0.0, 0.0))
    # Square combat trigger guard
    add_box(bm_frame, (0.018, 0.064, 0.009), loc=(0.0, -0.056, -0.024))
    add_box(bm_frame, (0.018, 0.010, 0.038), loc=(0.0, -0.086, -0.006))
    # Curved trigger
    add_box(bm_frame, (0.008, 0.010, 0.024), loc=(0.0, -0.050, -0.002), rot=(-0.25, 0.0, 0.0))
    # Dark recessed muzzle bore inside barrel
    add_cylinder(
        bm_frame,
        0.008,
        0.008,
        0.008,
        segments=8,
        loc=(0.0, -0.214, 0.048),
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    new_mesh_object(bpy, "PistolFrame", bm_frame, mat_frame)

    # 3. Warm walnut side grip panels framing both cheeks of the handle
    bm_grip = bmesh.new()
    for sx in (-0.0175, 0.0175):
        add_box(bm_grip, (0.007, 0.048, 0.092), loc=(sx, 0.004, -0.038), rot=(-0.22, 0.0, 0.0))
    new_mesh_object(bpy, "PistolGripPanels", bm_grip, mat_grip)

    # 4. Gleaming bright chrome barrel hood, muzzle bushing, slide release & 3-dot sight tips
    bm_chrome = bmesh.new()
    # Exposed stainless barrel hood inside ejection port on top/right of slide
    add_box(bm_chrome, (0.026, 0.048, 0.014), loc=(0.006, -0.064, 0.069))
    # Protruding stainless barrel muzzle crown
    add_cylinder(
        bm_chrome,
        0.0125,
        0.0125,
        0.016,
        segments=8,
        loc=(0.0, -0.208, 0.048),
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    # Side slide-stop lever & grip screws
    add_box(bm_chrome, (0.006, 0.034, 0.008), loc=(-0.019, -0.038, 0.024))
    for sx in (-0.021, 0.021):
        add_box(bm_chrome, (0.004, 0.009, 0.009), loc=(sx, -0.002, -0.012))
        add_box(bm_chrome, (0.004, 0.009, 0.009), loc=(sx, 0.010, -0.064))
    # High-contrast front sight dot
    add_box(bm_chrome, (0.008, 0.006, 0.006), loc=(0.0, -0.181, 0.083))
    new_mesh_object(bpy, "PistolChromeDetails", bm_chrome, mat_chrome)


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "beer-bottle"))
    builders = {
        "beer-bottle": build_beer_bottle,
        "broken-bottle": build_broken_bottle,
        "pool-cue": build_pool_cue,
        "broken-cue": build_broken_cue,
        "wood-leg": build_wood_leg,
        "baseball-bat": build_baseball_bat,
        "kitchen-cleaver": build_kitchen_cleaver,
        "machete": build_machete,
        "katana": build_katana,
        "pimp-cane": build_pimp_cane,
        "nunchucks": build_nunchucks,
        "police-baton": build_police_baton,
        "cafeteria-tray": build_cafeteria_tray,
        "dumbbell": build_dumbbell,
        "shotgun": build_shotgun,
        "pistol": build_pistol,
    }
    builder = builders.get(variant)
    if builder is None:
        raise RuntimeError(f"Unknown weapon variant: {variant}")
    builder(bpy)
