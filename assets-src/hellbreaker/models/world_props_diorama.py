"""Procedural Blender generators for Hellbreaker World Props & Title Slayer Diorama.

Variants (via params["variant"]):
  - "prop-sentinel-shrine" : 3.40m stepped octagonal upgrade altar w/ pointed rune arch & FloatingEmblem
  - "prop-gothic-arch"     : 7.50m monumental wet-basalt gothic viaduct arch w/ iron clamps & spires
  - "prop-brazier"         : 1.65m splayed iron tripod fire brazier w/ bronze bowl & glowing EmberBed
  - "prop-war-banner"      : 4.20m horned iron pike w/ forked wind-billowed tattered pennant & gold crest
  - "slayer-diorama"       : 2.35m live 3D title Slayer statue on skull-strewn plinth w/ Shield & Flail

Coordinate convention (Blender Z-up, -Y forward -> glTF Y-up, +Z forward):
  - pivot="bottom-center": base planted flush at z=0 in Blender -> y=0 in glTF.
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
    roughness: float = 0.65,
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


# ---------------------------------------------------------------------------
# 1. prop-sentinel-shrine
# ---------------------------------------------------------------------------
def build_prop_sentinel_shrine(bpy: Any) -> None:
    mat_plinth = make_material(bpy, "ShrineBasaltPlinth", "#2B2E32", roughness=0.76, metallic=0.05)
    mat_stone = make_material(bpy, "ShrineArchBasalt", "#3C3F44", roughness=0.68, metallic=0.08)
    mat_bronze = make_material(bpy, "ShrineAgedBronze", "#8A6330", roughness=0.36, metallic=0.84)
    mat_rune = make_material(
        bpy,
        "ShrineRuneGold",
        "#F5B935",
        roughness=0.22,
        metallic=0.10,
        emission_hex="#F5B935",
        emission_strength=2.6,
    )
    mat_emblem = make_material(
        bpy,
        "ShrineHoloEmblem",
        "#FFE58F",
        roughness=0.18,
        metallic=0.15,
        emission_hex="#FFE58F",
        emission_strength=3.2,
    )

    # 1) BasaltPlinth: stepped octagonal dark carved stone altar flush on z = 0
    bm_pl = bmesh.new()
    add_cone(bm_pl, 1.15, 1.05, 0.24, segments=8, loc=(0.0, 0.0, 0.12), mat_index=0)
    add_cone(bm_pl, 0.96, 0.88, 0.22, segments=8, loc=(0.0, 0.0, 0.35), mat_index=0)
    # Central raised altar table
    add_box(bm_pl, (1.12, 0.78, 0.56), loc=(0.0, 0.04, 0.72), bevel=0.04, mat_index=0)
    add_box(bm_pl, (1.24, 0.88, 0.12), loc=(0.0, 0.04, 1.04), bevel=0.02, mat_index=1)
    # Front bronze Sentinel relief plate
    add_box(bm_pl, (0.68, 0.06, 0.34), loc=(0.0, -0.37, 0.72), bevel=0.01, mat_index=1)
    new_mesh_object(bpy, "BasaltPlinth", bm_pl, [mat_plinth, mat_bronze])

    # 2) GothicArchFrame: twin fluted basalt pilasters rising to a sharp pointed lancet arch + bronze trim
    bm_arch = bmesh.new()
    for s in (-1.0, 1.0):
        # Fluted pilaster column
        add_box(bm_arch, (0.34, 0.46, 1.85), loc=(s * 0.82, 0.08, 1.38), bevel=0.03, mat_index=0)
        add_box(bm_arch, (0.40, 0.52, 0.18), loc=(s * 0.82, 0.08, 2.30), bevel=0.02, mat_index=1)
        # Bronze clamp bands along pilasters
        for bz in (0.95, 1.55, 2.05):
            add_box(bm_arch, (0.38, 0.50, 0.07), loc=(s * 0.82, 0.08, bz), bevel=0.01, mat_index=1)
        # Side buttress fins
        add_box(
            bm_arch,
            (0.16, 0.32, 1.15),
            loc=(s * 1.02, 0.12, 1.02),
            rot=(0.0, s * -0.14, 0.0),
            bevel=0.02,
            mat_index=0,
        )
        # Pointed lancet arch segments meeting at apex (z = 3.22)
        p0 = (s * 0.82, 0.08, 2.34)
        p1 = (s * 0.54, 0.08, 2.86)
        p2 = (0.0, 0.08, 3.22)
        add_cylinder_between(bm_arch, p0, p1, 0.22, 0.20, 6, mat_index=0)
        add_cylinder_between(bm_arch, p1, p2, 0.20, 0.17, 6, mat_index=0)
        # Bronze outer arch edge trim
        add_cylinder_between(bm_arch, (s * 0.94, 0.02, 2.34), (s * 0.62, 0.02, 2.92), 0.06, 0.055, 6, mat_index=1)
        add_cylinder_between(bm_arch, (s * 0.62, 0.02, 2.92), (0.0, 0.02, 3.30), 0.055, 0.045, 6, mat_index=1)
    # Crown spire finial
    add_cone(bm_arch, 0.14, 0.015, 0.42, segments=4, loc=(0.0, 0.08, 3.42), rot=(0.0, 0.0, math.pi * 0.25), mat_index=1)
    new_mesh_object(bpy, "GothicArchFrame", bm_arch, [mat_stone, mat_bronze])

    # 3) RuneArchGlow: recessed golden Sentinel glyph band tracing the inner pointed arch
    bm_rune = bmesh.new()
    for s in (-1.0, 1.0):
        # Vertical inner pilaster light bars
        add_box(bm_rune, (0.05, 0.12, 1.15), loc=(s * 0.64, 0.04, 1.72))
        # Inner pointed arch glow segments
        add_cylinder_between(bm_rune, (s * 0.64, 0.04, 2.28), (s * 0.42, 0.04, 2.74), 0.045, 0.042, 6)
        add_cylinder_between(bm_rune, (s * 0.42, 0.04, 2.74), (0.0, 0.04, 3.04), 0.042, 0.036, 6)
    # Pedestal rune ring
    add_box(bm_rune, (0.72, 0.05, 0.06), loc=(0.0, -0.39, 0.94))
    new_mesh_object(bpy, "RuneArchGlow", bm_rune, mat_rune)

    # 4) FloatingEmblem: central holographic golden Sentinel triangle/sigil hovering inside arch
    bm_emb = bmesh.new()
    ez = 1.98
    # Outer diamond/triangular Sentinel frame
    add_cylinder_between(bm_emb, (0.0, 0.0, ez + 0.44), (-0.34, 0.0, ez - 0.24), 0.042, 0.042, 6)
    add_cylinder_between(bm_emb, (0.0, 0.0, ez + 0.44), (0.34, 0.0, ez - 0.24), 0.042, 0.042, 6)
    add_cylinder_between(bm_emb, (-0.34, 0.0, ez - 0.24), (0.34, 0.0, ez - 0.24), 0.042, 0.042, 6)
    # Inner inverted sigil crystal core
    add_cone(bm_emb, 0.14, 0.01, 0.28, segments=4, loc=(0.0, 0.0, ez + 0.12), rot=(0.0, 0.0, math.pi * 0.25))
    add_cone(bm_emb, 0.14, 0.01, 0.28, segments=4, loc=(0.0, 0.0, ez - 0.12), rot=(math.pi, 0.0, math.pi * 0.25))
    new_mesh_object(bpy, "FloatingEmblem", bm_emb, mat_emblem)


# ---------------------------------------------------------------------------
# 2. prop-gothic-arch
# ---------------------------------------------------------------------------
def build_prop_gothic_arch(bpy: Any) -> None:
    mat_pillar = make_material(bpy, "ArchWetBasalt", "#383A3D", roughness=0.58, metallic=0.06)
    mat_voussoir = make_material(bpy, "ArchDarkStone", "#2C2E30", roughness=0.64, metallic=0.05)
    mat_iron = make_material(bpy, "ArchClampIron", "#222528", roughness=0.40, metallic=0.82)
    mat_bronze = make_material(bpy, "ArchBronzeCrest", "#6E502A", roughness=0.40, metallic=0.80)

    # 1) StonePillars: massive chamfered wet-basalt piers + stepped bases + iron buttress clamps
    bm_pil = bmesh.new()
    for s in (-1.0, 1.0):
        px = s * 2.45
        # Stepped ground plinth flush on z = 0
        add_box(bm_pil, (1.58, 2.02, 0.56), loc=(px, 0.0, 0.28), bevel=0.06, mat_index=0)
        add_box(bm_pil, (1.36, 1.76, 0.42), loc=(px, 0.0, 0.74), bevel=0.05, mat_index=0)
        # Main vertical chamfered pier shaft
        add_box(bm_pil, (1.16, 1.52, 3.65), loc=(px, 0.0, 2.75), bevel=0.08, mat_index=0)
        # Outer gothic buttress shoulder
        add_box(bm_pil, (0.46, 1.15, 3.10), loc=(px + s * 0.68, 0.0, 2.25), bevel=0.05, mat_index=0)
        # Capital cornice block
        add_box(bm_pil, (1.42, 1.78, 0.36), loc=(px, 0.0, 4.65), bevel=0.05, mat_index=0)
        # Heavy forged-iron clamp straps wrapping the piers
        for cz in (1.75, 3.15, 4.25):
            add_box(bm_pil, (1.24, 1.60, 0.16), loc=(px, 0.0, cz), bevel=0.02, mat_index=1)
    new_mesh_object(bpy, "StonePillars", bm_pil, [mat_pillar, mat_iron])

    # 2) PointedVoussoirs: interlocking stepped gothic keystone arch spanning 6m
    bm_v = bmesh.new()
    for s in (-1.0, 1.0):
        # 5 interlocking stone arch blocks curving cleanly to pointed apex at z = 6.55
        pts = [
            (s * 2.32, 4.78),
            (s * 2.02, 5.42),
            (s * 1.52, 5.98),
            (s * 0.88, 6.38),
            (s * 0.24, 6.62),
        ]
        for i in range(len(pts) - 1):
            x0, z0 = pts[i]
            x1, z1 = pts[i + 1]
            mx, mz = (x0 + x1) * 0.5, (z0 + z1) * 0.5
            ang = math.atan2(z1 - z0, x1 - x0)
            seg_len = math.hypot(x1 - x0, z1 - z0) + 0.16
            add_box(
                bm_v,
                (seg_len, 1.48, 0.72),
                loc=(mx, 0.0, mz),
                rot=(0.0, -ang, 0.0),
                bevel=0.05,
                mat_index=0,
            )
    # Massive central pointed keystone & heavy crenellated lintel bridge above
    add_box(bm_v, (0.68, 1.66, 1.08), loc=(0.0, 0.0, 6.68), bevel=0.06, mat_index=0)
    add_box(bm_v, (5.80, 1.38, 0.52), loc=(0.0, 0.0, 6.95), bevel=0.05, mat_index=0)
    # Broken gothic parapet battlements atop the lintel
    for bx in (-2.45, -1.35, 0.0, 1.35, 2.45):
        add_box(bm_v, (0.68, 1.44, 0.48), loc=(bx, 0.0, 7.36), bevel=0.04, mat_index=0)
    # Iron keystone clamp
    add_box(bm_v, (0.76, 1.72, 0.16), loc=(0.0, 0.0, 6.72), bevel=0.02, mat_index=1)
    new_mesh_object(bpy, "PointedVoussoirs", bm_v, [mat_voussoir, mat_iron])

    # 3) SpireFinials: twin dark-iron horned spire finials crowning the arch shoulders
    bm_sp = bmesh.new()
    for s in (-1.0, 1.0):
        sx = s * 2.45
        add_cone(bm_sp, 0.26, 0.02, 1.15, segments=4, loc=(sx, 0.0, 8.05), rot=(0.0, 0.0, math.pi * 0.25))
        # Side barb spikes
        add_cone(
            bm_sp,
            0.12,
            0.01,
            0.55,
            segments=4,
            loc=(sx + s * 0.28, 0.0, 7.72),
            rot=(0.0, s * 0.45, math.pi * 0.25),
        )
    new_mesh_object(bpy, "SpireFinials", bm_sp, mat_iron)

    # 4) BronzeReliefTrim: weathered bronze crest plaques on both faces above keystone
    bm_br = bmesh.new()
    for sy in (-0.86, 0.86):
        add_box(bm_br, (0.58, 0.08, 0.82), loc=(0.0, sy, 6.70), bevel=0.02)
        add_cone(
            bm_br,
            0.22,
            0.02,
            0.32,
            segments=4,
            loc=(0.0, sy + (0.04 if sy > 0 else -0.04), 6.24),
            rot=(math.pi, 0.0, math.pi * 0.25),
        )
    new_mesh_object(bpy, "BronzeReliefTrim", bm_br, mat_bronze)


# ---------------------------------------------------------------------------
# 3. prop-brazier
# ---------------------------------------------------------------------------
def build_prop_brazier(bpy: Any) -> None:
    mat_iron = make_material(bpy, "BrazierForgedIron", "#262A2E", roughness=0.40, metallic=0.84)
    mat_bronze = make_material(bpy, "BrazierBronzeBowl", "#6E4B32", roughness=0.38, metallic=0.80)
    mat_coal = make_material(
        bpy,
        "BrazierEmberCore",
        "#FF5A1A",
        roughness=0.26,
        metallic=0.05,
        emission_hex="#FF5A1A",
        emission_strength=2.8,
    )
    mat_peak = make_material(
        bpy,
        "BrazierEmberPeak",
        "#FFE07D",
        roughness=0.20,
        metallic=0.05,
        emission_hex="#FFE07D",
        emission_strength=3.4,
    )

    # 1) IronTripod: three splayed forged-iron legs + spiked ring guard grounded cleanly on z = 0
    bm_tri = bmesh.new()
    # Lower stabilizing ring & upper bowl cradle ring
    for rz, r_ring in [(0.42, 0.34), (1.06, 0.44)]:
        for i in range(12):
            a0 = (2.0 * math.pi * i) / 12
            a1 = (2.0 * math.pi * (i + 1)) / 12
            add_cylinder_between(
                bm_tri,
                (r_ring * math.cos(a0), r_ring * math.sin(a0), rz),
                (r_ring * math.cos(a1), r_ring * math.sin(a1), rz),
                0.030,
                0.030,
                6,
            )
    # 3 splayed legs with spiked gothic claws & upper bowl horns
    for i in range(3):
        a = (2.0 * math.pi * i) / 3 + math.pi / 6
        ca, sa = math.cos(a), math.sin(a)
        foot = (ca * 0.50, sa * 0.50, 0.04)
        knee = (ca * 0.34, sa * 0.34, 0.52)
        cradle = (ca * 0.46, sa * 0.46, 1.24)
        horn = (ca * 0.56, sa * 0.56, 1.54)
        add_box(bm_tri, (0.14, 0.14, 0.08), loc=(foot[0], foot[1], 0.04), rot=(0.0, 0.0, a), bevel=0.01)
        add_cylinder_between(bm_tri, foot, knee, 0.052, 0.046, 6)
        add_cylinder_between(bm_tri, knee, cradle, 0.046, 0.044, 6)
        add_cylinder_between(bm_tri, cradle, horn, 0.040, 0.008, 5)
    # 6 spikes around the upper ring guard
    for i in range(6):
        a = (2.0 * math.pi * i) / 6
        add_cone(
            bm_tri,
            0.034,
            0.004,
            0.16,
            segments=4,
            loc=(math.cos(a) * 0.52, math.sin(a) * 0.52, 1.12),
            rot=(0.0, math.radians(65), a),
        )
    new_mesh_object(bpy, "IronTripod", bm_tri, mat_iron)

    # 2) BronzeBowl: shallow faceted fire basin with riveted bronze rim
    bm_bowl = bmesh.new()
    add_cone(bm_bowl, 0.22, 0.46, 0.34, segments=10, loc=(0.0, 0.0, 1.14))
    add_cone(bm_bowl, 0.46, 0.50, 0.11, segments=10, loc=(0.0, 0.0, 1.35))
    # Rivet studs around outer rim
    for i in range(10):
        a = (2.0 * math.pi * i) / 10
        add_blob(bm_bowl, (math.cos(a) * 0.49, math.sin(a) * 0.49, 1.35), (0.025, 0.025, 0.025), subdivisions=1)
    new_mesh_object(bpy, "BronzeBowl", bm_bowl, mat_bronze)

    # 3) EmberBed: jagged glowing cracked coal mound peaking brightly at center
    bm_em = bmesh.new()
    add_blob(bm_em, (0.0, 0.0, 1.38), (0.40, 0.40, 0.15), subdivisions=2, mat_index=0)
    # Jagged glowing ember coal chunks & bright central flame peaks
    chunks = [
        (-0.18, -0.10, 1.46, 0.12, 0),
        (0.18, -0.08, 1.47, 0.11, 0),
        (0.04, 0.18, 1.45, 0.13, 0),
        (-0.12, 0.14, 1.44, 0.10, 0),
    ]
    for cx, cy, cz, cr, mi in chunks:
        add_blob(bm_em, (cx, cy, cz), (cr, cr * 0.9, cr * 0.8), subdivisions=1, mat_index=mi)
    # Bright white-gold ember flame peaks
    add_cone(bm_em, 0.14, 0.02, 0.34, segments=5, loc=(0.0, 0.0, 1.56), mat_index=1)
    add_cone(bm_em, 0.09, 0.01, 0.26, segments=5, loc=(-0.11, -0.06, 1.52), rot=(0.15, -0.18, 0.0), mat_index=1)
    add_cone(bm_em, 0.09, 0.01, 0.24, segments=5, loc=(0.12, 0.04, 1.51), rot=(-0.12, 0.16, 0.0), mat_index=1)
    new_mesh_object(bpy, "EmberBed", bm_em, [mat_coal, mat_peak])


# ---------------------------------------------------------------------------
# 4. prop-war-banner
# ---------------------------------------------------------------------------
def build_prop_war_banner(bpy: Any) -> None:
    mat_iron = make_material(bpy, "BannerIronPike", "#30353A", roughness=0.38, metallic=0.84)
    mat_cloth = make_material(bpy, "BannerCrimsonCloth", "#7A281E", roughness=0.88, metallic=0.0)
    mat_ochre = make_material(bpy, "BannerOchreTrim", "#8C4A1E", roughness=0.86, metallic=0.0)
    mat_gold = make_material(bpy, "BannerGoldCrest", "#C89B3C", roughness=0.58, metallic=0.45)

    # 1) IronPike: tall forged pole grounded cleanly on z = 0, horned spearhead finial & crossbar
    bm_pike = bmesh.new()
    # Ground anchor base socket flush on z = 0
    add_cone(bm_pike, 0.22, 0.12, 0.18, segments=6, loc=(0.0, 0.0, 0.09))
    # Main vertical forged pike shaft
    add_cylinder_between(bm_pike, (0.0, 0.0, 0.16), (0.0, 0.0, 3.72), 0.042, 0.036, 8)
    # Heavy horizontal banner crossbar
    add_cylinder_between(bm_pike, (-0.56, 0.0, 3.44), (0.56, 0.0, 3.44), 0.030, 0.030, 8)
    for sx in (-0.58, 0.58):
        add_cone(bm_pike, 0.048, 0.006, 0.16, segments=5, loc=(sx, 0.0, 3.44), rot=(0.0, sx * 1.57, 0.0))
    # Horned gothic spearhead finial
    add_cone(bm_pike, 0.09, 0.008, 0.52, segments=4, loc=(0.0, 0.0, 3.96), rot=(0.0, 0.0, math.pi * 0.25))
    for sx in (-1.0, 1.0):
        add_cylinder_between(
            bm_pike, (sx * 0.05, 0.0, 3.68), (sx * 0.24, 0.0, 3.96), 0.034, 0.006, 5
        )
    new_mesh_object(bpy, "IronPike", bm_pike, mat_iron)

    # 2) TatteredCloth: forked, wind-curved medieval pennant hung cleanly forward of the pike (no pole clip!)
    bm_cl = bmesh.new()
    rows_z = [3.40, 2.95, 2.50, 2.05, 1.60, 1.18]
    rows_y = [-0.06, -0.10, -0.13, -0.11, -0.08, -0.12]
    rows_w = [0.46, 0.45, 0.43, 0.41, 0.38, 0.36]
    thick = 0.022

    # Upper contiguous cloth body (rows 0..3)
    for r in range(3):
        z0, z1 = rows_z[r], rows_z[r + 1]
        y0, y1 = rows_y[r], rows_y[r + 1]
        w = (rows_w[r] + rows_w[r + 1]) * 0.5
        mid_z = (z0 + z1) * 0.5
        mid_y = (y0 + y1) * 0.5
        tilt = math.atan2(y1 - y0, z0 - z1)
        h = math.hypot(z0 - z1, y1 - y0) + 0.02
        add_box(bm_cl, (w * 2.0, thick, h), loc=(0.0, mid_y, mid_z), rot=(tilt, 0.0, 0.0), mat_index=0)
        # Side ochre border trims
        for s in (-1.0, 1.0):
            add_box(
                bm_cl,
                (0.08, thick + 0.008, h),
                loc=(s * (w - 0.04), mid_y, mid_z),
                rot=(tilt, 0.0, 0.0),
                mat_index=1,
            )

    # Forked tattered twin swallowtails at bottom (rows 3..5)
    for s in (-1.0, 1.0):
        for r in (3, 4):
            z0, z1 = rows_z[r], rows_z[r + 1]
            y0, y1 = rows_y[r], rows_y[r + 1]
            mid_z = (z0 + z1) * 0.5
            mid_y = (y0 + y1) * 0.5
            tilt = math.atan2(y1 - y0, z0 - z1)
            h = math.hypot(z0 - z1, y1 - y0) + 0.02
            tail_w = 0.28 if r == 3 else 0.18
            tail_x = s * (0.24 if r == 3 else 0.28)
            add_box(bm_cl, (tail_w, thick, h), loc=(tail_x, mid_y, mid_z), rot=(tilt, 0.0, 0.0), mat_index=0)
        # Torn dagger tip
        add_cylinder_between(
            bm_cl,
            (s * 0.28, -0.12, 1.18),
            (s * 0.29, -0.16, 0.84),
            0.09,
            0.008,
            segments=4,
            mat_index=0,
        )
    new_mesh_object(bpy, "TatteredCloth", bm_cl, [mat_cloth, mat_ochre])

    # 3) BannerCrest: raised faded gold geometric Sentinel emblem on both sides of banner
    bm_cr = bmesh.new()
    for sy in (-0.132, -0.088):
        # Vertical Sentinel sword crest
        add_box(bm_cr, (0.065, 0.016, 0.68), loc=(0.0, sy, 2.72))
        add_box(bm_cr, (0.38, 0.016, 0.062), loc=(0.0, sy, 2.88))
        add_box(bm_cr, (0.26, 0.016, 0.052), loc=(0.0, sy, 2.60))
        add_box(bm_cr, (0.055, 0.016, 0.28), loc=(-0.18, sy, 2.76), rot=(0.0, 0.35, 0.0))
        add_box(bm_cr, (0.055, 0.016, 0.28), loc=(0.18, sy, 2.76), rot=(0.0, -0.35, 0.0))
    new_mesh_object(bpy, "BannerCrest", bm_cr, mat_gold)


# ---------------------------------------------------------------------------
# 5. slayer-diorama (ref-01 & ref-02!)
# ---------------------------------------------------------------------------
def build_slayer_diorama(bpy: Any) -> None:
    mat_mud = make_material(bpy, "DioramaMudBasalt", "#242120", roughness=0.82, metallic=0.05)
    mat_skull = make_material(bpy, "DioramaBoneSkull", "#8F8272", roughness=0.78, metallic=0.0)
    mat_olive = make_material(bpy, "SlayerPraetorOlive", "#4A542F", roughness=0.48, metallic=0.55)
    mat_gunmetal = make_material(bpy, "SlayerGunmetal", "#444B52", roughness=0.34, metallic=0.84)
    mat_steel = make_material(bpy, "SlayerSteelSpikes", "#8E98A0", roughness=0.22, metallic=0.94)
    mat_bronze = make_material(bpy, "SlayerBronzeTrim", "#7A562B", roughness=0.36, metallic=0.82)
    mat_crimson = make_material(
        bpy,
        "SlayerCrimsonCore",
        "#8C231B",
        roughness=0.42,
        metallic=0.25,
        emission_hex="#B82A1E",
        emission_strength=1.5,
    )
    mat_fur = make_material(bpy, "SlayerFurCape", "#161414", roughness=0.92, metallic=0.0)

    # 1) MudSkullPlinth: cragged wet basalt/mud mound flush on z = 0 embedded with 3 weathered skulls
    bm_pl = bmesh.new()
    add_cone(bm_pl, 0.78, 0.64, 0.26, segments=12, loc=(0.0, 0.0, 0.13), mat_index=0)
    # Jagged mud/rock ledges
    rocks = [
        (-0.42, -0.26, 0.16, (0.28, 0.24, 0.15)),
        (0.44, -0.18, 0.17, (0.30, 0.26, 0.16)),
        (0.05, 0.34, 0.18, (0.42, 0.28, 0.17)),
        (-0.28, 0.28, 0.15, (0.26, 0.22, 0.14)),
    ]
    for rx, ry, rz, rsc in rocks:
        add_blob(bm_pl, (rx, ry, rz), rsc, subdivisions=1, mat_index=0)
    # 3 weathered skulls embedded around the front edge of the plinth (ref-01!)
    skulls = [
        (0.26, -0.50, 0.24, 0.25),
        (-0.36, -0.46, 0.22, -0.45),
        (0.48, -0.32, 0.25, 0.75),
    ]
    for sx, sy, sz, srot in skulls:
        add_blob(bm_pl, (sx, sy, sz), (0.095, 0.110, 0.098), rot=(0.15, 0.0, srot), subdivisions=1, mat_index=1)
        add_box(bm_pl, (0.100, 0.088, 0.056), loc=(sx, sy - 0.045, sz - 0.055), rot=(0.0, 0.0, srot), mat_index=1)
    new_mesh_object(bpy, "MudSkullPlinth", bm_pl, [mat_mud, mat_skull], smooth=False)

    # Base foot level sits cleanly atop the plinth at z = 0.26
    z0 = 0.26

    # 2) PraetorArmor: heroic broad-shouldered olive-drab plate armor, spiked pauldrons & armored boots
    bm_arm = bmesh.new()
    # Heavy planted armored boots & greaves
    for s, fy in [(-1.0, -0.06), (1.0, 0.04)]:
        lx = s * 0.20
        add_box(bm_arm, (0.16, 0.28, 0.12), loc=(lx, fy - 0.05, z0 + 0.06), bevel=0.015, mat_index=1)
        add_cylinder_between(bm_arm, (lx, fy, z0 + 0.10), (lx * 1.05, fy - 0.02, z0 + 0.56), 0.105, 0.118, 8, 0)
        add_box(bm_arm, (0.16, 0.12, 0.14), loc=(lx * 1.05, fy - 0.10, z0 + 0.56), bevel=0.02, mat_index=1)
        add_cylinder_between(bm_arm, (lx * 1.05, fy - 0.02, z0 + 0.56), (s * 0.16, 0.0, z0 + 0.98), 0.118, 0.132, 8, 0)
    # Armored belt, tassets & massive barrel chestplate
    add_box(bm_arm, (0.44, 0.28, 0.18), loc=(0.0, 0.0, z0 + 1.00), bevel=0.025, mat_index=1)
    add_box(bm_arm, (0.14, 0.06, 0.24), loc=(0.0, -0.15, z0 + 0.88), bevel=0.01, mat_index=1)
    add_box(bm_arm, (0.56, 0.34, 0.52), loc=(0.0, -0.02, z0 + 1.36), bevel=0.045, mat_index=0)
    # Layered olive-drab pectoral plates
    for s in (-1.0, 1.0):
        add_box(bm_arm, (0.24, 0.12, 0.22), loc=(s * 0.14, -0.16, z0 + 1.44), bevel=0.02, mat_index=0)
    # Iconic glowing crimson circular chest core (ref-02!)
    add_cone(
        bm_arm,
        0.055,
        0.045,
        0.05,
        segments=10,
        loc=(0.14, -0.22, z0 + 1.44),
        rot=(math.pi * 0.5, 0.0, 0.0),
        mat_index=1,
    )
    add_blob(bm_arm, (0.14, -0.24, z0 + 1.44), (0.036, 0.025, 0.036), subdivisions=1, mat_index=3)
    # Twin massive olive-drab spiked pauldrons (6 steel spikes per shoulder! ref-01/02)
    for s in (-1.0, 1.0):
        px = s * 0.38
        add_blob(bm_arm, (px, -0.02, z0 + 1.56), (0.18, 0.18, 0.16), subdivisions=2, mat_index=0)
        add_box(bm_arm, (0.18, 0.24, 0.06), loc=(px + s * 0.05, -0.02, z0 + 1.66), rot=(0.0, s * 0.35, 0.0), bevel=0.01, mat_index=1)
        for row_y in (-0.07, 0.07):
            for col in range(3):
                ang = 0.25 + col * 0.38
                add_cone(
                    bm_arm,
                    0.018,
                    0.002,
                    0.095,
                    segments=4,
                    loc=(px + s * (0.14 + col * 0.03), row_y, z0 + 1.66 - col * 0.06),
                    rot=(0.0, s * ang, 0.0),
                    mat_index=2,
                )
    # Muscular armored arms: right arm holding Flail down-out, left arm holding Shield Saw forward-out
    # Right arm (-X in Slayer's right when facing -Y! Wait: facing -Y -> character's RIGHT is -X, LEFT is +X!)
    # Check ref-01: Slayer faces us (-Y). His right hand (viewer's left, -X) holds the Flail;
    # his left arm (viewer's right, +X) carries the Shield Saw!
    # Right arm (-X):
    add_cylinder_between(bm_arm, (-0.38, -0.02, z0 + 1.50), (-0.48, -0.04, z0 + 1.18), 0.095, 0.082, 8, 1)
    add_cylinder_between(bm_arm, (-0.48, -0.04, z0 + 1.18), (-0.54, -0.14, z0 + 0.88), 0.092, 0.078, 8, 0)
    add_blob(bm_arm, (-0.54, -0.15, z0 + 0.84), (0.068, 0.072, 0.068), subdivisions=1, mat_index=1)
    # Left arm (+X):
    add_cylinder_between(bm_arm, (0.38, -0.02, z0 + 1.50), (0.48, -0.06, z0 + 1.22), 0.095, 0.082, 8, 1)
    add_cylinder_between(bm_arm, (0.48, -0.06, z0 + 1.22), (0.44, -0.22, z0 + 1.16), 0.092, 0.078, 8, 0)
    new_mesh_object(bpy, "PraetorArmor", bm_arm, [mat_olive, mat_gunmetal, mat_steel, mat_crimson], smooth=False)

    # 3) SlayerHelmet: iconic tapered gunmetal helm w/ 3 crest spikes & armored dark visor (ref-02!)
    bm_hlm = bmesh.new()
    hz = z0 + 1.82
    add_blob(bm_hlm, (0.0, -0.04, hz), (0.155, 0.175, 0.175), subdivisions=2, mat_index=0)
    # Iconic flared brow guard & chin respirator mouthpiece
    add_box(bm_hlm, (0.24, 0.14, 0.072), loc=(0.0, -0.14, hz + 0.07), bevel=0.015, mat_index=0)
    add_box(bm_hlm, (0.18, 0.14, 0.105), loc=(0.0, -0.15, hz - 0.075), bevel=0.016, mat_index=0)
    # Dark obsidian T-visor recess
    add_box(bm_hlm, (0.21, 0.08, 0.072), loc=(0.0, -0.18, hz + 0.008), bevel=0.008, mat_index=2)
    # 3 iconic helmet crest spikes (ref-02!)
    for sy, sz in [(-0.08, hz + 0.18), (0.01, hz + 0.19), (0.10, hz + 0.16)]:
        add_cone(
            bm_hlm,
            0.018,
            0.002,
            0.072,
            segments=4,
            loc=(0.0, sy, sz),
            rot=(0.15, 0.0, math.pi * 0.25),
            mat_index=1,
        )
    new_mesh_object(bpy, "SlayerHelmet", bm_hlm, [mat_gunmetal, mat_steel, mat_fur], smooth=False)

    # 4) FurCape: sweeping layered shaggy dark fur mantle draping from shoulders behind legs (ref-01/02!)
    bm_cape = bmesh.new()
    # Thick shaggy fur collar around neck & shoulders
    add_blob(bm_cape, (0.0, 0.08, z0 + 1.66), (0.44, 0.24, 0.14), subdivisions=2)
    # Layered draped fur cloak panels flaring behind the Slayer
    layers = [
        (0.0, 0.20, z0 + 1.38, 0.68, 0.10, 0.56, 0.14),
        (0.0, 0.27, z0 + 0.90, 0.78, 0.09, 0.58, 0.12),
        (0.0, 0.34, z0 + 0.44, 0.88, 0.08, 0.48, 0.10),
    ]
    for cx, cy, cz, wx, dy, hz_l, tilt in layers:
        add_box(bm_cape, (wx, dy, hz_l), loc=(cx, cy, cz), rot=(tilt, 0.0, 0.0), bevel=0.025)
    # Ragged cloak hem tufts
    for tx in (-0.34, -0.14, 0.10, 0.32):
        add_cone(bm_cape, 0.11, 0.015, 0.34, segments=5, loc=(tx, 0.37, z0 + 0.16), rot=(math.pi + 0.12, 0.0, 0.0))
    new_mesh_object(bpy, "FurCape", bm_cape, mat_fur, smooth=False)

    # 5) DioramaShield: angled olive-bronze Shield Saw mounted on left forearm (+X) w/ crimson Slayer's Mark
    bm_sh = bmesh.new()
    # Build in local space then transform to left forearm pose matching ref-01!
    tmp_sh = bmesh.new()
    # Olive dome
    add_cone(tmp_sh, 0.36, 0.12, 0.11, segments=16, loc=(0.0, -0.04, 0.0), rot=(math.pi * 0.5, 0.0, 0.0), mat_index=0)
    # Bronze rim ring
    add_cone(tmp_sh, 0.39, 0.39, 0.045, segments=16, loc=(0.0, 0.0, 0.0), rot=(math.pi * 0.5, 0.0, 0.0), mat_index=1)
    # Crimson Slayer's Mark relief (vertical sword + crossbar + angled wings)
    add_box(tmp_sh, (0.026, 0.025, 0.21), loc=(0.0, -0.095, 0.0), mat_index=3)
    add_box(tmp_sh, (0.145, 0.025, 0.024), loc=(0.0, -0.095, 0.048), mat_index=3)
    add_box(tmp_sh, (0.022, 0.025, 0.10), loc=(-0.068, -0.095, 0.012), rot=(0.0, 0.42, 0.0), mat_index=3)
    add_box(tmp_sh, (0.022, 0.025, 0.10), loc=(0.068, -0.095, 0.012), rot=(0.0, -0.42, 0.0), mat_index=3)
    # 10 steel saw teeth around perimeter
    for i in range(10):
        a = (2.0 * math.pi * i) / 10
        ca, sa = math.cos(a), math.sin(a)
        add_cone(
            tmp_sh,
            0.036,
            0.005,
            0.105,
            segments=4,
            loc=(ca * 0.42, 0.0, sa * 0.42),
            rot=(0.0, -(a - math.pi * 0.5) - 0.35, 0.0),
            mat_index=2,
        )
    sh_xform = (
        Matrix.Translation(Vector((0.52, -0.22, z0 + 1.24)))
        @ Euler((math.radians(8), math.radians(-12), math.radians(38)), "XYZ").to_matrix().to_4x4()
    )
    bmesh.ops.transform(tmp_sh, matrix=sh_xform, verts=tmp_sh.verts)
    for f in tmp_sh.faces:
        pass
    # Preserve per-face material indices during transform
    tmp_sh.verts.index_update()
    vmap = {v.index: bm_sh.verts.new(v.co) for v in tmp_sh.verts}
    for f in tmp_sh.faces:
        try:
            nf = bm_sh.faces.new([vmap[v.index] for v in f.verts])
            nf.material_index = f.material_index
        except ValueError:
            pass
    tmp_sh.free()
    new_mesh_object(bpy, "DioramaShield", bm_sh, [mat_olive, mat_bronze, mat_steel, mat_crimson], smooth=False)

    # 6) DioramaFlail: spiked iron flail dangling from right fist (-X) resting beside boots on plinth (ref-01!)
    bm_fl = bmesh.new()
    # Haft gripped in right hand
    add_cylinder_between(bm_fl, (-0.50, -0.10, z0 + 0.96), (-0.64, -0.22, z0 + 0.68), 0.024, 0.026, 8, mat_index=0)
    # Chain hanging straight down to plinth
    for i in range(5):
        cz = z0 + 0.62 - i * 0.095
        add_box(
            bm_fl,
            (0.034, 0.018, 0.075),
            loc=(-0.64, -0.23, cz),
            rot=(0.0, 0.0, 0.0 if i % 2 == 0 else math.pi * 0.5),
            bevel=0.005,
            mat_index=0,
        )
    # Heavy spiked iron morningstar ball resting on plinth mud
    fc = Vector((-0.60, -0.24, z0 + 0.14))
    add_blob(bm_fl, tuple(fc), (0.115, 0.115, 0.115), subdivisions=2, mat_index=0)
    for dx, dy, dz in [
        (1, 0, 0),
        (-1, 0, 0),
        (0, -1, 0),
        (0, 1, 0),
        (0, 0, 1),
        (0.7, -0.7, 0.5),
        (-0.7, -0.7, 0.5),
        (0.7, 0.7, 0.5),
        (-0.7, 0.7, 0.5),
    ]:
        d = Vector((dx, dy, dz)).normalized()
        add_cylinder_between(bm_fl, tuple(fc + d * 0.10), tuple(fc + d * 0.19), 0.022, 0.003, 5, mat_index=1)
    new_mesh_object(bpy, "DioramaFlail", bm_fl, [mat_gunmetal, mat_steel], smooth=False)


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "prop-sentinel-shrine"))
    builders = {
        "prop-sentinel-shrine": build_prop_sentinel_shrine,
        "prop-gothic-arch": build_prop_gothic_arch,
        "prop-brazier": build_prop_brazier,
        "prop-war-banner": build_prop_war_banner,
        "slayer-diorama": build_slayer_diorama,
    }
    fn = builders.get(variant)
    if fn is None:
        raise ValueError(f"Unknown world prop/diorama variant: {variant}")
    fn(bpy)
