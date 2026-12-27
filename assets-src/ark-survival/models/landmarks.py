"""Procedural Blender generators for iconic ARK sci-fi landmarks.

Variants (via params["variant"]):
  - "alien-obelisk" : Stepped hexagonal Tribute Pedestal, 6 outward-tilted plaza monoliths,
                      floating faceted gunmetal spire with split upper armor wings and
                      glowing crystalline emerald-cyan plasma core (no baked rings — animated
                      rings are driven at runtime by worldBuilder.ts).
  - "supply-beacon" : Octagonal alien metallic supply crate on 4 splayed landing legs with
                      faceted glowing cyan diamond prism core & top telemetry fins.
  - "explorer-note" : Weathered ancient stone ruin chest on carved pedestal with ajar lid,
                      glowing cyan Ark glyph seal & illuminated parchment dossier scroll.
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
    roughness: float = 0.48,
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
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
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
    segments: int = 8,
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


def add_poly_ring(
    bm: bmesh.types.BMesh,
    z: float,
    radius: float,
    width: float,
    height: float,
    sides: int = 6,
    rot_z: float = 0.0,
    tilt_x: float = 0.0,
    tilt_y: float = 0.0,
) -> None:
    """Solid beveled polygonal ring built from closed trapezoidal prism segments."""
    r_in = max(0.05, radius - width * 0.5)
    r_out = radius + width * 0.5
    hz = height * 0.5
    tmp = bmesh.new()
    ring_verts: list[tuple[Any, Any, Any, Any]] = []
    for i in range(sides):
        ang = (i / sides) * math.tau + rot_z
        ca, sa = math.cos(ang), math.sin(ang)
        v_ib = tmp.verts.new((ca * r_in, sa * r_in, -hz))
        v_ob = tmp.verts.new((ca * r_out, sa * r_out, -hz))
        v_ot = tmp.verts.new((ca * r_out, sa * r_out, hz))
        v_it = tmp.verts.new((ca * r_in, sa * r_in, hz))
        ring_verts.append((v_ib, v_ob, v_ot, v_it))
    for i in range(sides):
        j = (i + 1) % sides
        a_ib, a_ob, a_ot, a_it = ring_verts[i]
        b_ib, b_ob, b_ot, b_it = ring_verts[j]
        tmp.faces.new((a_ib, b_ib, b_ob, a_ob))
        tmp.faces.new((a_ot, b_ot, b_it, a_it))
        tmp.faces.new((a_ob, b_ob, b_ot, a_ot))
        tmp.faces.new((b_ib, a_ib, a_it, b_it))
    xform = (
        Matrix.Translation(Vector((0.0, 0.0, z)))
        @ Euler((tilt_x, tilt_y, 0.0), "XYZ").to_matrix().to_4x4()
    )
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_crystal_prism(
    bm: bmesh.types.BMesh,
    r_low_rad: float,
    r_high_rad: float,
    z_bot: float,
    z_mid_low: float,
    z_mid_high: float,
    z_top: float,
    sides: int = 4,
    rot_z: float = 0.0,
) -> None:
    """Faceted crystalline obelisk spire or diamond prism."""
    tmp = bmesh.new()
    v_bot = tmp.verts.new((0.0, 0.0, z_bot))
    v_top = tmp.verts.new((0.0, 0.0, z_top))
    r_low: list[Any] = []
    r_high: list[Any] = []
    for i in range(sides):
        ang = (i / sides) * math.tau + rot_z
        ca, sa = math.cos(ang), math.sin(ang)
        r_low.append(tmp.verts.new((ca * r_low_rad, sa * r_low_rad, z_mid_low)))
        r_high.append(tmp.verts.new((ca * r_high_rad, sa * r_high_rad, z_mid_high)))
    for i in range(sides):
        j = (i + 1) % sides
        tmp.faces.new((v_bot, r_low[j], r_low[i]))
        tmp.faces.new((r_low[i], r_low[j], r_high[j], r_high[i]))
        tmp.faces.new((r_high[i], r_high[j], v_top))
    merge_tmp(bm, tmp)


# ---------------------------------------------------------------------------
# 1. ALIEN OBELISK (pivot: bottom-center, targetHeight: 24.0, maxTri: 2000, maxMat: 5)
# ---------------------------------------------------------------------------
def build_alien_obelisk(bpy: Any) -> None:
    """Colossal ARK Alien Obelisk: angled monolith plaza, gunmetal ribs & glowing emerald core.

    Intentionally omits baked floating rings so worldBuilder.ts's 3 runtime counter-rotating
    energy rings orbit cleanly with zero ring duplication or clipping.
    """
    mat_gunmetal = make_material(bpy, "ObeliskGunmetal", "#33424F", roughness=0.42, metallic=0.48)
    mat_stone = make_material(bpy, "ObeliskBasaltBase", "#4E5A65", roughness=0.72, metallic=0.14)
    mat_trim = make_material(bpy, "ObeliskTekSteel", "#7A90A2", roughness=0.38, metallic=0.48)
    mat_emerald = make_material(
        bpy,
        "ObeliskEmeraldPlasma",
        "#2EE8B8",
        roughness=0.18,
        metallic=0.06,
        emission_hex="#34F5BE",
        emission_strength=3.6,
    )
    mat_core = make_material(
        bpy,
        "ObeliskCoreIce",
        "#B0FFF2",
        roughness=0.14,
        metallic=0.0,
        emission_hex="#8CFFEE",
        emission_strength=4.4,
    )

    bm_gun = bmesh.new()
    bm_stone = bmesh.new()
    bm_trim = bmesh.new()
    bm_em = bmesh.new()
    bm_core = bmesh.new()

    # 1. Stepped Hexagonal Tribute Pedestal resting flush at z=0
    add_cylinder_between(bm_stone, (0.0, 0.0, 0.0), (0.0, 0.0, 0.65), 4.75, 4.35, segments=6)
    add_cylinder_between(bm_stone, (0.0, 0.0, 0.65), (0.0, 0.0, 1.32), 3.75, 3.35, segments=6)
    add_cylinder_between(bm_trim, (0.0, 0.0, 1.32), (0.0, 0.0, 1.82), 2.80, 2.45, segments=6)
    # Glowing emerald-cyan energy pool on top of platform
    add_cylinder_between(bm_em, (0.0, 0.0, 1.82), (0.0, 0.0, 1.96), 1.80, 1.62, segments=6)
    add_cylinder_between(bm_core, (0.0, 0.0, 1.96), (0.0, 0.0, 2.08), 0.95, 0.72, segments=6)

    # 6 outward-tilted angled plaza monoliths ringing the Tribute Platform (inspired by ARK sunset ref)
    for i in range(6):
        ang = (i / 6.0) * math.tau + math.pi / 6.0
        ca, sa = math.cos(ang), math.sin(ang)
        # Dramatic outward-leaning basalt-and-gunmetal standing stones flanking the plaza
        add_cylinder_between(
            bm_stone,
            (ca * 4.25, sa * 4.25, 0.0),
            (ca * 5.45, sa * 5.45, 3.15),
            0.66,
            0.18,
            segments=4,
        )
        # Inner Tek spine rib bracing each monolith back toward the pedestal
        add_cylinder_between(
            bm_trim,
            (ca * 3.80, sa * 3.80, 0.55),
            (ca * 4.88, sa * 4.88, 2.65),
            0.22,
            0.10,
            segments=4,
        )
        # Glowing emerald energy vein facing inward on each monolith
        add_cylinder_between(
            bm_em,
            (ca * 3.92, sa * 3.92, 0.90),
            (ca * 4.78, sa * 4.78, 2.55),
            0.11,
            0.06,
            segments=4,
        )

    # Front Tribute Console stand facing -Y
    add_box(bm_trim, (1.02, 0.56, 1.28), (0.0, -3.55, 1.26), (0.18, 0.0, 0.0))
    add_box(bm_em, (0.72, 0.14, 0.44), (0.0, -3.76, 1.64), (0.35, 0.0, 0.0))

    # 2. Colossal Floating Faceted Gunmetal Obelisk Spire (hovering z=3.7 to z=24.0)
    # Lower inverted crystalline armored hull (z=3.7 .. 12.2)
    add_crystal_prism(bm_gun, 2.10, 1.68, 3.7, 6.8, 12.2, 13.4, sides=4, rot_z=math.pi / 4.0)
    # Upper split cathedral spire crown (z=16.0 .. 24.0)
    add_crystal_prism(bm_gun, 1.56, 0.96, 15.2, 16.8, 20.6, 24.0, sides=4, rot_z=math.pi / 4.0)

    # Exposed glowing crystalline emerald plasma core running straight through the open waist (z=8.4 .. 20.4)
    add_crystal_prism(bm_em, 0.92, 0.72, 8.2, 11.4, 17.2, 20.8, sides=6, rot_z=0.0)
    add_crystal_prism(bm_core, 0.52, 0.36, 10.6, 12.6, 16.4, 18.8, sides=4, rot_z=math.pi / 4.0)
    # Razor-thin glowing plasma spire needle piercing the very tip
    add_cylinder_between(bm_core, (0.0, 0.0, 21.8), (0.0, 0.0, 24.0), 0.18, 0.03, segments=4)

    # 4 heavy tapered gunmetal + Tek armor ribs bridging lower hull to upper spire around the glowing core
    for i in range(4):
        ang = (i / 4.0) * math.tau + math.pi / 4.0
        ca, sa = math.cos(ang), math.sin(ang)
        # Main vertical corner armor fin spanning full spire height
        add_cylinder_between(
            bm_gun,
            (ca * 2.38, sa * 2.38, 6.2),
            (ca * 1.98, sa * 1.98, 17.6),
            0.52,
            0.34,
            segments=4,
        )
        # Lower tapered fin tip hanging past the crystal keel
        add_cylinder_between(
            bm_gun,
            (ca * 2.38, sa * 2.38, 6.2),
            (ca * 1.85, sa * 1.85, 4.1),
            0.50,
            0.12,
            segments=4,
        )
        # Upper soaring fin spire crowning the top
        add_cylinder_between(
            bm_gun,
            (ca * 1.98, sa * 1.98, 17.6),
            (ca * 1.10, sa * 1.10, 22.1),
            0.34,
            0.08,
            segments=4,
        )
        # Brushed Tek steel outer spine ridge catching sunlight & IBL highlights
        add_cylinder_between(
            bm_trim,
            (ca * 2.62, sa * 2.62, 7.2),
            (ca * 2.18, sa * 2.18, 17.2),
            0.22,
            0.14,
            segments=4,
        )

        # Inlaid emerald energy conduit veins along the 4 recessed faces
        f_ang = (i / 4.0) * math.tau
        fca, fsa = math.cos(f_ang), math.sin(f_ang)
        add_cylinder_between(
            bm_em,
            (fca * 1.56, fsa * 1.56, 7.4),
            (fca * 1.18, fsa * 1.18, 19.6),
            0.15,
            0.09,
            segments=4,
        )

    # Outer floating shoulder blade shards flanking mid-spire for unmistakable ARK silhouette
    for i in range(4):
        ang = (i / 4.0) * math.tau + math.pi / 4.0
        ca, sa = math.cos(ang), math.sin(ang)
        add_cylinder_between(
            bm_trim,
            (ca * 3.12, sa * 3.12, 11.4),
            (ca * 2.52, sa * 2.52, 16.4),
            0.42,
            0.10,
            segments=4,
        )
        add_cylinder_between(
            bm_gun,
            (ca * 3.12, sa * 3.12, 11.4),
            (ca * 2.74, sa * 2.74, 8.6),
            0.42,
            0.12,
            segments=4,
        )

    new_mesh_object(bpy, "ObeliskSpire", bm_gun, mat_gunmetal)
    new_mesh_object(bpy, "ObeliskPedestal", bm_stone, mat_stone)
    new_mesh_object(bpy, "ObeliskTekTrim", bm_trim, mat_trim)
    new_mesh_object(bpy, "ObeliskEmeraldEnergy", bm_em, mat_emerald)
    new_mesh_object(bpy, "ObeliskCoreGlow", bm_core, mat_core)


# ---------------------------------------------------------------------------
# 2. SUPPLY BEACON (pivot: bottom-center, targetHeight: 2.3, maxTri: 1400, maxMat: 4)
# ---------------------------------------------------------------------------
def build_supply_beacon(bpy: Any) -> None:
    """Octagonal alien metallic ARK Supply Crate on 4 splayed struts with diamond prism crystal."""
    mat_hull = make_material(bpy, "BeaconHullGunmetal", "#3B4D5F", roughness=0.38, metallic=0.45)
    mat_trim = make_material(bpy, "BeaconTrimAlloy", "#889DB0", roughness=0.36, metallic=0.48)
    mat_glow = make_material(
        bpy,
        "BeaconCoreCyan",
        "#4CE4FF",
        roughness=0.16,
        metallic=0.05,
        emission_hex="#4CE4FF",
        emission_strength=3.4,
    )
    mat_gold = make_material(
        bpy,
        "BeaconGoldAccent",
        "#F5C445",
        roughness=0.34,
        metallic=0.48,
        emission_hex="#F5C445",
        emission_strength=0.65,
    )

    bm_hull = bmesh.new()
    bm_trim = bmesh.new()
    bm_glow = bmesh.new()
    bm_gold = bmesh.new()

    # 4 splayed metallic landing struts resting flush at z=0
    for i in range(4):
        ang = (i / 4.0) * math.tau + math.pi / 4.0
        ca, sa = math.cos(ang), math.sin(ang)
        # Beveled alloy foot pad flush at z=0
        add_cylinder_between(
            bm_trim,
            (ca * 0.78, sa * 0.78, 0.0),
            (ca * 0.78, sa * 0.78, 0.08),
            0.16,
            0.13,
            segments=6,
        )
        # Lower armored strut
        add_cylinder_between(
            bm_hull,
            (ca * 0.78, sa * 0.78, 0.06),
            (ca * 0.62, sa * 0.62, 0.54),
            0.085,
            0.105,
            segments=6,
        )
        # Gold knee joint collar
        add_cylinder_between(
            bm_gold,
            (ca * 0.64, sa * 0.64, 0.50),
            (ca * 0.60, sa * 0.60, 0.60),
            0.115,
            0.115,
            segments=6,
        )
        # Upper alloy strut joining octagonal hull
        add_cylinder_between(
            bm_trim,
            (ca * 0.60, sa * 0.60, 0.58),
            (ca * 0.44, sa * 0.44, 0.92),
            0.095,
            0.085,
            segments=6,
        )

    # Lower octagonal base chassis
    add_cylinder_between(bm_hull, (0.0, 0.0, 0.40), (0.0, 0.0, 0.86), 0.30, 0.58, segments=8)
    add_poly_ring(bm_trim, z=0.86, radius=0.58, width=0.13, height=0.10, sides=8)

    # Faceted glowing diamond prism crystal core (iconic ARK supply drop crystal!)
    add_crystal_prism(bm_glow, 0.44, 0.44, 0.74, 1.06, 1.38, 1.70, sides=6, rot_z=0.0)
    add_poly_ring(bm_gold, z=1.22, radius=0.48, width=0.07, height=0.07, sides=8)

    # 4 vertical armored corner cage ribs framing the crystal chamber
    for i in range(4):
        ang = (i / 4.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        add_box(bm_hull, (0.14, 0.16, 0.76), (ca * 0.54, sa * 0.54, 1.22), (0.0, 0.0, ang))
        add_box(bm_trim, (0.08, 0.19, 0.64), (ca * 0.57, sa * 0.57, 1.22), (0.0, 0.0, ang))
        add_box(bm_gold, (0.05, 0.12, 0.42), (ca * 0.60, sa * 0.60, 1.22), (0.0, 0.0, ang))

    # Upper octagonal armored cap
    add_poly_ring(bm_trim, z=1.58, radius=0.58, width=0.13, height=0.10, sides=8)
    add_cylinder_between(bm_hull, (0.0, 0.0, 1.60), (0.0, 0.0, 1.94), 0.56, 0.28, segments=8)

    # Top sci-fi beacon crown fins + glowing crystal tip
    add_cylinder_between(bm_trim, (0.0, 0.0, 1.94), (0.0, 0.0, 2.22), 0.15, 0.06, segments=6)
    add_crystal_prism(bm_glow, 0.10, 0.07, 2.12, 2.20, 2.26, 2.34, sides=6, rot_z=0.0)
    for i in range(4):
        ang = (i / 4.0) * math.tau + math.pi / 4.0
        ca, sa = math.cos(ang), math.sin(ang)
        add_box(
            bm_trim,
            (0.06, 0.26, 0.34),
            (ca * 0.22, sa * 0.22, 2.00),
            (0.0, 0.0, ang + math.pi / 2.0),
        )

    new_mesh_object(bpy, "BeaconHull", bm_hull, mat_hull)
    new_mesh_object(bpy, "BeaconTrim", bm_trim, mat_trim)
    new_mesh_object(bpy, "BeaconCoreGlow", bm_glow, mat_glow)
    new_mesh_object(bpy, "BeaconGoldBands", bm_gold, mat_gold)


# ---------------------------------------------------------------------------
# 3. EXPLORER NOTE (pivot: bottom-center, targetHeight: 1.05, maxTri: 900)
# ---------------------------------------------------------------------------
def build_explorer_note(bpy: Any) -> None:
    """Weathered ancient stone ruin chest with glowing cyan Ark glyph seal & dossier scroll."""
    mat_stone = make_material(bpy, "NoteRuinBasalt", "#697178", roughness=0.78)
    mat_sandstone = make_material(bpy, "NoteCarvedTrim", "#8F8776", roughness=0.76)
    mat_bronze = make_material(bpy, "NoteBronzeClasp", "#5A625B", roughness=0.44, metallic=0.46)
    mat_scroll = make_material(bpy, "NoteParchmentScroll", "#E6D4A6", roughness=0.62)
    mat_glyph = make_material(
        bpy,
        "NoteCyanGlyphSeal",
        "#4FE8FF",
        roughness=0.16,
        emission_hex="#4FE8FF",
        emission_strength=3.2,
    )

    bm_stone = bmesh.new()
    bm_trim = bmesh.new()
    bm_bronze = bmesh.new()
    bm_scroll = bmesh.new()
    bm_glyph = bmesh.new()

    # 1. Stepped ancient weathered ruin stone plinth seated flush at z=0
    add_box(bm_stone, (1.16, 0.84, 0.14), (0.0, 0.0, 0.07))
    add_box(bm_trim, (1.02, 0.72, 0.12), (0.0, 0.0, 0.20))

    # 2. Carved rectangular ancient stone reliquary chest body (z = 0.26 .. 0.68)
    add_box(bm_stone, (0.90, 0.58, 0.42), (0.0, 0.0, 0.47))
    # Carved relief pilasters at all 4 corners & top stone cornice
    for sx in (-0.43, 0.43):
        for sy in (-0.27, 0.27):
            add_box(bm_trim, (0.12, 0.12, 0.44), (sx, sy, 0.47))
            add_box(bm_bronze, (0.14, 0.14, 0.08), (sx, sy, 0.66))
    add_box(bm_trim, (0.96, 0.64, 0.07), (0.0, 0.0, 0.68))

    # 3. Ornate front Ark diamond glyph tablet facing -Y
    add_box(bm_bronze, (0.28, 0.06, 0.28), (0.0, -0.30, 0.48))
    add_box(bm_glyph, (0.14, 0.04, 0.14), (0.0, -0.335, 0.48), (0.0, math.pi / 4.0, 0.0))
    # Recessed front glow strip beneath chest lip
    add_box(bm_glyph, (0.64, 0.04, 0.045), (0.0, -0.295, 0.64))

    # 4. Heavy stone reliquary lid hinged at rear (+Y) angled invitingly open toward viewer (-Y)
    add_box(bm_stone, (0.94, 0.62, 0.13), (0.0, 0.14, 0.88), (-0.62, 0.0, 0.0))
    add_box(bm_trim, (0.86, 0.46, 0.08), (0.0, 0.20, 0.96), (-0.62, 0.0, 0.0))
    for sx in (-0.30, 0.30):
        add_box(bm_bronze, (0.08, 0.64, 0.15), (sx, 0.14, 0.89), (-0.62, 0.0, 0.0))

    # 5. Glowing cyan energy cradle + rolled Helena/Rockwell parchment dossier scroll nestled inside!
    add_box(bm_glyph, (0.72, 0.40, 0.05), (0.0, -0.02, 0.69))
    add_cylinder_between(bm_scroll, (-0.28, -0.08, 0.76), (0.28, -0.04, 0.78), 0.064, 0.064, segments=8)
    add_box(bm_scroll, (0.44, 0.24, 0.028), (0.0, -0.15, 0.72), (-0.16, 0.0, 0.06))
    add_box(bm_bronze, (0.06, 0.14, 0.14), (0.0, -0.06, 0.77))
    # Floating cyan Ark diamond beacon crystal hovering cleanly above open chest
    add_crystal_prism(bm_glyph, 0.11, 0.09, 0.85, 0.93, 0.98, 1.06, sides=4, rot_z=math.pi / 4.0)

    new_mesh_object(bpy, "NoteRuinStone", bm_stone, mat_stone)
    new_mesh_object(bpy, "NoteCarvedTrim", bm_trim, mat_sandstone)
    new_mesh_object(bpy, "NoteBronzeClasp", bm_bronze, mat_bronze)
    new_mesh_object(bpy, "NoteDossierScroll", bm_scroll, mat_scroll)
    new_mesh_object(bpy, "NoteCyanGlyph", bm_glyph, mat_glyph)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "alien-obelisk")
    if variant == "alien-obelisk":
        build_alien_obelisk(bpy)
    elif variant == "supply-beacon":
        build_supply_beacon(bpy)
    elif variant == "explorer-note":
        build_explorer_note(bpy)
    else:
        raise ValueError(f"Unknown landmarks variant: {variant!r}")
