"""Procedural Blender generators for Squirrel With a Gun suburban props & collectibles.

All props use crisp flat-shaded low-poly silhouettes, sRGB-to-linear PBR materials,
and `pivot: "bottom-center"` with bases resting cleanly at z = 0.

Variants (via params["variant"]):
  - "golden-acorn" : Gleaming faceted metallic gold acorn with ornate bronze ribbed cap & curved stem
  - "acorn"        : Warm caramel-brown faceted acorn with dark cocoa cap & stem
  - "oak-tree"     : Sunlit suburban low-poly oak tree with flared roots, forked boughs & lush foliage clusters
  - "trash-bin"    : Suburban teal-green wheeled roll-out trash bin with hinged lid, handle & dark wheels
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
    roughness: float = 0.60,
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
    segments: int = 10,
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


def add_icosphere(
    bm: bmesh.types.BMesh,
    radius: float,
    *,
    subdivisions: int = 1,
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    ripple: float = 0.0,
    seed: float = 0.0,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivisions, radius=radius)
    if ripple > 0.0:
        for v in tmp.verts:
            d = v.co.normalized()
            bump = (
                math.sin(d.x * 3.7 + seed) * math.cos(d.y * 4.1 - seed * 0.6)
                + 0.45 * math.sin(d.z * 5.3 + seed * 1.1)
            )
            v.co *= 1.0 + ripple * bump
    xform = (
        Matrix.Translation(Vector(loc))
        @ Euler(rot, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
    )
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_lathe(
    bm: bmesh.types.BMesh,
    profile: list[tuple[float, float]],
    *,
    segments: int = 12,
    rib_amp: float = 0.0,
    twist_step: float = 0.0,
) -> None:
    """Revolve a (radius, z) profile around Z with optional cross-hatch scale ribbing."""
    tmp = bmesh.new()
    rings: list[list[Any]] = []
    for r_idx, (rad, z) in enumerate(profile):
        if rad <= 1e-5:
            rings.append([tmp.verts.new((0.0, 0.0, z))])
            continue
        ring: list[Any] = []
        ang_off = twist_step * r_idx
        for i in range(segments):
            ang = (2.0 * math.pi * i) / segments + ang_off
            scale = 1.0 + (rib_amp if i % 2 == 0 else -rib_amp * 0.5)
            ring.append(tmp.verts.new((math.cos(ang) * rad * scale, math.sin(ang) * rad * scale, z)))
        rings.append(ring)

    for idx in range(len(rings) - 1):
        ra = rings[idx]
        rb = rings[idx + 1]
        if len(ra) == 1 and len(rb) > 1:
            pole = ra[0]
            for i in range(len(rb)):
                ni = (i + 1) % len(rb)
                tmp.faces.new([pole, rb[ni], rb[i]])
        elif len(ra) > 1 and len(rb) == 1:
            pole = rb[0]
            for i in range(len(ra)):
                ni = (i + 1) % len(ra)
                tmp.faces.new([ra[i], ra[ni], pole])
        elif len(ra) == len(rb) and len(ra) > 1:
            for i in range(len(ra)):
                ni = (i + 1) % len(ra)
                tmp.faces.new([ra[i], ra[ni], rb[ni], rb[i]])

    merge_tmp(bm, tmp)


def build_acorn_variant(bpy: Any, *, golden: bool) -> None:
    """Build either the gleaming Golden Acorn (0.64m) or collectible Brown Acorn (0.36m)."""
    if golden:
        mat_nut = make_material(
            bpy,
            "GoldenAcornNut",
            "#ffcf38",
            roughness=0.20,
            metallic=0.84,
            emission_hex="#f0a818",
            emission_strength=0.18,
        )
        mat_cap = make_material(
            bpy,
            "GoldenAcornCap",
            "#cf821b",
            roughness=0.28,
            metallic=0.76,
            emission_hex="#a35e0a",
            emission_strength=0.08,
        )
        mat_stem = make_material(bpy, "GoldenAcornStem", "#a66212", roughness=0.34, metallic=0.70)
        mat_rim = make_material(
            bpy,
            "GoldenAcornRim",
            "#ffe470",
            roughness=0.18,
            metallic=0.90,
            emission_hex="#f5be28",
            emission_strength=0.12,
        )
        seg = 12
    else:
        mat_nut = make_material(bpy, "BrownAcornNut", "#ba6e2c", roughness=0.46, metallic=0.04)
        mat_cap = make_material(bpy, "BrownAcornCap", "#542f16", roughness=0.78)
        mat_stem = make_material(bpy, "BrownAcornStem", "#3d210f", roughness=0.84)
        mat_rim = make_material(bpy, "BrownAcornRim", "#6e3f1e", roughness=0.74)
        seg = 10

    # Plump faceted teardrop acorn nut with crisp bottom tip at z = 0
    bm_nut = bmesh.new()
    nut_profile = [
        (0.0, 0.000),      # Crisp bottom point
        (0.036, 0.028),    # Lower pointed tip
        (0.118, 0.085),    # Lower curve
        (0.178, 0.175),    # Lower belly
        (0.198, 0.285),    # Fullest shoulder
        (0.184, 0.375),    # Tucks cleanly into cap
        (0.140, 0.425),
        (0.0, 0.435),
    ]
    add_lathe(bm_nut, nut_profile, segments=seg)
    new_mesh_object(bpy, "AcornNut", bm_nut, mat_nut)

    # Ornate cross-hatched / diamond-ribbed domed cap overhanging the nut
    bm_cap = bmesh.new()
    cap_profile = [
        (0.172, 0.352),    # Inner underside rim
        (0.228, 0.356),    # Crisp flared outer brim
        (0.236, 0.405),    # Lower textured wall
        (0.220, 0.460),    # Mid dome
        (0.174, 0.506),    # Upper dome
        (0.095, 0.534),    # Crown collar
        (0.0, 0.542),
    ]
    add_lathe(
        bm_cap,
        cap_profile,
        segments=seg,
        rib_amp=0.045 if golden else 0.035,
        twist_step=(math.pi / seg),
    )
    new_mesh_object(bpy, "AcornCap", bm_cap, mat_cap)

    # Sculpted continuous diamond-faceted crown collar around cap brim (clean & jewel-like!)
    bm_rim = bmesh.new()
    rim_profile = [
        (0.188, 0.342),
        (0.244, 0.362),
        (0.248, 0.390),
        (0.226, 0.412),
        (0.190, 0.402),
    ]
    add_lathe(
        bm_rim,
        rim_profile,
        segments=seg,
        rib_amp=0.032 if golden else 0.025,
        twist_step=(math.pi / seg),
    )
    new_mesh_object(bpy, "AcornCapRim", bm_rim, mat_rim)

    # Charming slightly curved woody/metallic stem rising to z = 0.64
    bm_stem = bmesh.new()
    add_cone(bm_stem, 0.036, 0.024, 0.064, segments=7, loc=(0.004, 0.0, 0.562), rot=(0.0, 0.14, 0.0))
    add_cone(bm_stem, 0.024, 0.017, 0.068, segments=7, loc=(0.020, 0.0, 0.614), rot=(0.0, 0.42, 0.0))
    new_mesh_object(bpy, "AcornStem", bm_stem, mat_stem)


def build_oak_tree(bpy: Any) -> None:
    """Sunlit low-poly suburban oak tree (~6.4m tall) with flared roots, forked boughs & multi-cluster canopy."""
    mat_bark = make_material(bpy, "OakBarkMain", "#6e472b", roughness=0.88)
    mat_bark_dark = make_material(bpy, "OakBarkRoots", "#56361f", roughness=0.90)
    mat_leaf_deep = make_material(bpy, "OakLeafEmerald", "#3f8f34", roughness=0.76)
    mat_leaf_mid = make_material(bpy, "OakLeafSunlit", "#5cb340", roughness=0.74)
    mat_leaf_bright = make_material(bpy, "OakLeafLimeCrown", "#82cf4e", roughness=0.72)

    # Sturdy faceted tapered trunk with gentle character lean
    bm_trunk = bmesh.new()
    add_cone(bm_trunk, 0.42, 0.30, 1.55, segments=8, loc=(0.0, 0.0, 0.775))
    add_cone(bm_trunk, 0.30, 0.21, 1.45, segments=8, loc=(0.04, -0.02, 2.20), rot=(0.04, 0.05, 0.0))
    # Four sturdy forked boughs reaching into the canopy
    boughs = [
        ((0.46, 0.18, 3.35), (-0.22, 0.58, 0.35), 0.18, 0.10, 1.55),
        ((-0.48, 0.24, 3.45), (-0.28, -0.56, -0.40), 0.17, 0.09, 1.50),
        ((0.12, -0.46, 3.40), (0.55, 0.14, 0.15), 0.16, 0.09, 1.45),
        ((-0.14, 0.44, 3.60), (-0.50, -0.16, 0.10), 0.15, 0.08, 1.35),
    ]
    for loc, rot, r1, r2, depth in boughs:
        add_cone(bm_trunk, r1, r2, depth, segments=7, loc=loc, rot=rot)
    new_mesh_object(bpy, "OakTrunk", bm_trunk, mat_bark)

    # Sturdy organic buttress roots spreading smoothly into the ground at z = 0
    bm_roots = bmesh.new()
    for idx in range(5):
        ang = (2.0 * math.pi * idx) / 5.0 + 0.25
        rx = math.cos(ang) * 0.38
        ry = math.sin(ang) * 0.38
        add_cone(
            bm_roots,
            0.22,
            0.10,
            0.74,
            segments=6,
            loc=(rx, ry, 0.16),
            rot=(math.sin(ang) * 1.12, -math.cos(ang) * 1.12, ang),
        )
    # Clean base skirt so roots sit flush on ground plane
    add_cone(bm_roots, 0.52, 0.36, 0.34, segments=8, loc=(0.0, 0.0, 0.17))
    new_mesh_object(bpy, "OakRoots", bm_roots, mat_bark_dark)

    # Lush multi-cluster low-poly canopy in 3 sunny layered green tones
    bm_deep = bmesh.new()
    deep_clusters = [
        (0.0, 0.0, 4.15, 1.35, (1.15, 1.10, 0.82), 1.1),
        (1.22, 0.48, 3.85, 1.02, (1.08, 1.02, 0.84), 2.3),
        (-1.26, 0.56, 3.92, 1.06, (1.10, 1.00, 0.85), 3.7),
        (0.32, -1.18, 3.82, 1.00, (1.05, 1.08, 0.82), 4.9),
    ]
    for cx, cy, cz, rad, sc, sd in deep_clusters:
        add_icosphere(bm_deep, rad, subdivisions=2, scale=sc, loc=(cx, cy, cz), ripple=0.08, seed=sd)
    new_mesh_object(bpy, "OakCanopyDeep", bm_deep, mat_leaf_deep)

    bm_mid = bmesh.new()
    mid_clusters = [
        (-0.92, -0.78, 4.35, 1.02, (1.08, 1.05, 0.86), 5.4),
        (0.95, -0.68, 4.42, 0.96, (1.04, 1.06, 0.88), 6.8),
        (-0.22, 1.12, 4.32, 1.05, (1.12, 1.02, 0.85), 7.5),
        (0.86, 0.92, 4.58, 0.92, (1.05, 1.00, 0.88), 8.2),
    ]
    for cx, cy, cz, rad, sc, sd in mid_clusters:
        add_icosphere(bm_mid, rad, subdivisions=2, scale=sc, loc=(cx, cy, cz), ripple=0.09, seed=sd)
    new_mesh_object(bpy, "OakCanopyMid", bm_mid, mat_leaf_mid)

    bm_bright = bmesh.new()
    bright_clusters = [
        (0.05, -0.08, 5.42, 1.10, (1.10, 1.08, 0.88), 9.1),
        (-0.78, 0.24, 5.08, 0.84, (1.06, 1.02, 0.86), 10.4),
        (0.68, -0.22, 5.12, 0.82, (1.04, 1.05, 0.88), 11.6),
    ]
    for cx, cy, cz, rad, sc, sd in bright_clusters:
        add_icosphere(bm_bright, rad, subdivisions=2, scale=sc, loc=(cx, cy, cz), ripple=0.08, seed=sd)
    new_mesh_object(bpy, "OakCanopyBright", bm_bright, mat_leaf_bright)


def build_trash_bin(bpy: Any) -> None:
    """Suburban teal-green wheeled roll-out trash bin (~1.05m tall), matching ref 01."""
    mat_body = make_material(bpy, "TrashBinTeal", "#1d8c6c", roughness=0.46)
    mat_lid = make_material(bpy, "TrashBinLidTeal", "#146e54", roughness=0.44)
    mat_dark = make_material(bpy, "TrashBinHandleBlack", "#1e242c", roughness=0.66)
    mat_tire = make_material(bpy, "TrashBinTireRubber", "#181b20", roughness=0.84)
    mat_hub = make_material(bpy, "TrashBinHubGray", "#9da6b2", roughness=0.40, metallic=0.35)

    # Tapered rectangular bin body (wider at top than bottom, resting above wheel clearance)
    bm_body = bmesh.new()
    tmp = bmesh.new()
    # Bottom ring at z = 0.085, top ring at z = 0.910
    bw, bd = 0.245, 0.265
    tw, td = 0.305, 0.325
    b_verts = [
        tmp.verts.new((-bw, -bd, 0.085)),
        tmp.verts.new((bw, -bd, 0.085)),
        tmp.verts.new((bw, bd, 0.085)),
        tmp.verts.new((-bw, bd, 0.085)),
    ]
    t_verts = [
        tmp.verts.new((-tw, -td, 0.910)),
        tmp.verts.new((tw, -td, 0.910)),
        tmp.verts.new((tw, td, 0.910)),
        tmp.verts.new((-tw, td, 0.910)),
    ]
    tmp.faces.new([b_verts[3], b_verts[2], b_verts[1], b_verts[0]])
    tmp.faces.new([t_verts[0], t_verts[1], t_verts[2], t_verts[3]])
    for i in range(4):
        ni = (i + 1) % 4
        tmp.faces.new([b_verts[i], b_verts[ni], t_verts[ni], t_verts[i]])
    bmesh.ops.bevel(tmp, geom=list(tmp.edges), offset=0.018, segments=1, affect="EDGES", clamp_overlap=True)
    merge_tmp(bm_body, tmp)

    # Reinforced top rim collar
    add_box(bm_body, (0.655, 0.695, 0.056), loc=(0.0, 0.0, 0.900), bevel=0.010)
    # Molded vertical structural side ribs (front/back/sides)
    for rx in (-0.135, 0.0, 0.135):
        add_box(bm_body, (0.032, 0.024, 0.680), loc=(rx, -0.300, 0.505), rot=(0.072, 0.0, 0.0))
    for sx in (-1.0, 1.0):
        for ry in (-0.11, 0.11):
            add_box(bm_body, (0.024, 0.034, 0.680), loc=(sx * 0.280, ry, 0.505), rot=(0.0, sx * -0.072, 0.0))
    # Front molded support feet resting cleanly at z = 0.0 (level with rear wheels!)
    for sx in (-1.0, 1.0):
        add_box(bm_body, (0.088, 0.105, 0.092), loc=(sx * 0.175, -0.195, 0.046), bevel=0.008)
    new_mesh_object(bpy, "TrashBinBody", bm_body, mat_body)

    # Hinged slightly domed top lid (reaches z = 1.05m) with front overhang lip
    bm_lid = bmesh.new()
    add_box(bm_lid, (0.675, 0.715, 0.044), loc=(0.0, 0.0, 0.952), bevel=0.010)
    add_box(bm_lid, (0.585, 0.615, 0.076), loc=(0.0, 0.010, 1.008), bevel=0.022)
    # Front lift tab
    add_box(bm_lid, (0.220, 0.045, 0.028), loc=(0.0, -0.365, 0.946), bevel=0.005)
    # Rear hinge knuckles (+Y side)
    for sx in (-1.0, 1.0):
        add_box(bm_lid, (0.068, 0.095, 0.064), loc=(sx * 0.190, 0.368, 0.935), bevel=0.008)
    new_mesh_object(bpy, "TrashBinLid", bm_lid, mat_lid)

    # Rear push-handle bar & front grab bar
    bm_handle = bmesh.new()
    # Rear handle crossbar
    add_cone(bm_handle, 0.022, 0.022, 0.450, segments=8, loc=(0.0, 0.408, 0.938), rot=(0.0, math.pi / 2, 0.0))
    # Front metal lift catch bar (typical municipal roll-out cart)
    add_cone(bm_handle, 0.014, 0.014, 0.250, segments=8, loc=(0.0, -0.320, 0.560), rot=(0.0, math.pi / 2, 0.0))
    # Rear wheel axle
    add_cone(bm_handle, 0.018, 0.018, 0.640, segments=8, loc=(0.0, 0.225, 0.135), rot=(0.0, math.pi / 2, 0.0))
    new_mesh_object(bpy, "TrashBinHardware", bm_handle, mat_dark)

    # Two chunky rear rubber wheels (radius 0.135 -> bottom sits flush at z = 0.0!)
    bm_tires = bmesh.new()
    for sx in (-1.0, 1.0):
        add_cone(
            bm_tires,
            0.135,
            0.135,
            0.068,
            segments=12,
            loc=(sx * 0.295, 0.225, 0.135),
            rot=(0.0, math.pi / 2, 0.0),
        )
    new_mesh_object(bpy, "TrashBinWheels", bm_tires, mat_tire)

    # Crisp wheel hubs
    bm_hubs = bmesh.new()
    for sx in (-1.0, 1.0):
        add_cone(
            bm_hubs,
            0.068,
            0.068,
            0.076,
            segments=10,
            loc=(sx * 0.295, 0.225, 0.135),
            rot=(0.0, math.pi / 2, 0.0),
        )
    new_mesh_object(bpy, "TrashBinHubs", bm_hubs, mat_hub)


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "golden-acorn"))
    if variant == "golden-acorn":
        build_acorn_variant(bpy, golden=True)
    elif variant == "acorn":
        build_acorn_variant(bpy, golden=False)
    elif variant == "oak-tree":
        build_oak_tree(bpy)
    elif variant == "trash-bin":
        build_trash_bin(bpy)
    else:
        raise ValueError(f"Unknown prop variant: {variant}")
