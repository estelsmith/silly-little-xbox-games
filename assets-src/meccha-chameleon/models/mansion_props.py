"""Procedural Blender generators for Meccha Chameleon Grand Party Mansion props.

Variants (via params["variant"]):
  - "chandelier"      : Multi-tier grand golden crystal chandelier with glowing candle bulbs
  - "ornate-painting" : Tall gilt-gold museum frame facing -Y with recessed stairwell canvas
  - "grand-piano"     : Glossy black concert grand piano with propped lid, keyboard, brass pedals
  - "velvet-armchair" : Plush burgundy velvet wingback armchair with rolled arms & walnut legs
  - "fluted-column"   : Classical ivory plaster fluted column with plinth base & capital abacus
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
    roughness: float = 0.5,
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


def add_ring(
    bm: bmesh.types.BMesh,
    z: float,
    radius: float,
    tube_r: float,
    segments: int = 14,
) -> None:
    """Horizontal polygonal ring built from tube segments."""
    for i in range(segments):
        a0 = (i / segments) * math.tau
        a1 = ((i + 1) / segments) * math.tau
        p0 = (math.cos(a0) * radius, math.sin(a0) * radius, z)
        p1 = (math.cos(a1) * radius, math.sin(a1) * radius, z)
        add_cylinder_between(bm, p0, p1, tube_r, tube_r, segments=5, cap_ends=False)


def add_extruded_polygon(
    bm: bmesh.types.BMesh,
    pts_2d: list[tuple[float, float]],
    z_bot: float,
    z_top: float,
) -> None:
    """Extrude a CCW 2D polygon in XY from z_bot to z_top."""
    tmp = bmesh.new()
    bot = [tmp.verts.new((x, y, z_bot)) for x, y in pts_2d]
    top = [tmp.verts.new((x, y, z_top)) for x, y in pts_2d]
    n = len(pts_2d)
    for i in range(n):
        j = (i + 1) % n
        tmp.faces.new((bot[i], bot[j], top[j], top[i]))
    tmp.faces.new(list(reversed(bot)))
    tmp.faces.new(top)
    bmesh.ops.triangulate(tmp, faces=[f for f in tmp.faces if len(f.verts) > 4])
    merge_tmp(bm, tmp)


# ---------------------------------------------------------------------------
# 1. CHANDELIER (pivot: center, targetHeight: 1.55, maxTri: 2200, maxMat: 4)
# ---------------------------------------------------------------------------
def build_chandelier(bpy: Any) -> None:
    mat_gold = make_material(bpy, "ChandelierGold", "#C99A2E", roughness=0.26, metallic=0.86)
    mat_gilt = make_material(bpy, "ChandelierBrightGilt", "#ECC458", roughness=0.20, metallic=0.90)
    mat_crystal = make_material(bpy, "ChandelierCrystal", "#FFF2C8", roughness=0.12, metallic=0.12)
    mat_bulb = make_material(
        bpy,
        "ChandelierBulbGlow",
        "#FFF8D6",
        roughness=0.20,
        metallic=0.0,
        emission_hex="#FFD466",
        emission_strength=2.4,
    )

    bm_gold = bmesh.new()
    bm_gilt = bmesh.new()
    bm_crystal = bmesh.new()
    bm_bulb = bmesh.new()

    # Ceiling canopy + hanging stem + ornate central spindle (-0.75 to +0.80)
    add_cylinder_between(bm_gold, (0.0, 0.0, 0.72), (0.0, 0.0, 0.80), 0.14, 0.08, segments=10)
    add_cylinder_between(bm_gold, (0.0, 0.0, -0.52), (0.0, 0.0, 0.73), 0.028, 0.028, segments=8)
    # Decorative central urns
    add_cylinder_between(bm_gilt, (0.0, 0.0, 0.34), (0.0, 0.0, 0.48), 0.075, 0.12, segments=10)
    add_cylinder_between(bm_gilt, (0.0, 0.0, 0.18), (0.0, 0.0, 0.34), 0.11, 0.055, segments=10)
    add_cylinder_between(bm_gilt, (0.0, 0.0, -0.10), (0.0, 0.0, 0.10), 0.13, 0.08, segments=10)

    # Top gilt crown ring
    add_ring(bm_gilt, 0.48, 0.18, 0.018, segments=10)
    # Middle tier hoop (r=0.40, z=0.16)
    add_ring(bm_gold, 0.16, 0.40, 0.022, segments=12)
    # Main wide ballroom tier hoop (r=0.62, z=-0.10)
    add_ring(bm_gold, -0.10, 0.62, 0.028, segments=14)
    # Lower basket ring (r=0.34, z=-0.38)
    add_ring(bm_gilt, -0.38, 0.34, 0.020, segments=12)

    # Faceted crystal basket bowl tiers (suspended below main hoop — iconic Ref #07 silhouette)
    add_cylinder_between(bm_crystal, (0.0, 0.0, -0.36), (0.0, 0.0, -0.12), 0.36, 0.58, segments=12)
    add_cylinder_between(bm_crystal, (0.0, 0.0, -0.58), (0.0, 0.0, -0.38), 0.14, 0.33, segments=12)
    # Bottom crystal finial drop
    add_cylinder_between(bm_crystal, (0.0, 0.0, -0.75), (0.0, 0.0, -0.58), 0.015, 0.085, segments=8)

    # Upper crystal swag strands connecting crown to middle tier (6 strands)
    for i in range(6):
        ang = (i / 6.0) * math.tau
        c, s = math.cos(ang), math.sin(ang)
        add_cylinder_between(
            bm_crystal, (c * 0.17, s * 0.17, 0.47), (c * 0.39, s * 0.39, 0.18), 0.012, 0.012, segments=5
        )
        # Upper tier scrolled candle arms & glowing bulbs
        add_cylinder_between(
            bm_gold, (c * 0.10, s * 0.10, 0.18), (c * 0.44, s * 0.44, 0.16), 0.015, 0.013, segments=5
        )
        # Candle bobeche + sleeve + glowing flame bulb
        bx, by = c * 0.44, s * 0.44
        add_cylinder_between(bm_gilt, (bx, by, 0.15), (bx, by, 0.19), 0.042, 0.024, segments=6)
        add_cylinder_between(bm_bulb, (bx, by, 0.19), (bx, by, 0.31), 0.022, 0.010, segments=6)

    # Main lower tier candle arms (8 arms around r=0.66)
    for i in range(8):
        ang = (i / 8.0) * math.tau + math.pi / 8.0
        c, s = math.cos(ang), math.sin(ang)
        # Spokes from center to outer hoop
        add_cylinder_between(
            bm_gold, (c * 0.11, s * 0.11, -0.06), (c * 0.66, s * 0.66, -0.10), 0.017, 0.014, segments=5
        )
        # Outer candle cup + glowing warm flame bulb
        bx, by = c * 0.66, s * 0.66
        add_cylinder_between(bm_gilt, (bx, by, -0.11), (bx, by, -0.06), 0.048, 0.028, segments=6)
        add_cylinder_between(bm_bulb, (bx, by, -0.06), (bx, by, 0.09), 0.026, 0.011, segments=6)
        # Hanging crystal prism teardrop below each arm
        add_cylinder_between(bm_crystal, (bx, by, -0.25), (bx, by, -0.12), 0.008, 0.026, segments=5)

    new_mesh_object(bpy, "ChandelierFrame", bm_gold, mat_gold)
    new_mesh_object(bpy, "ChandelierGiltTrim", bm_gilt, mat_gilt)
    new_mesh_object(bpy, "ChandelierCrystals", bm_crystal, mat_crystal)
    new_mesh_object(bpy, "ChandelierBulbs", bm_bulb, mat_bulb)


# ---------------------------------------------------------------------------
# 2. ORNATE PAINTING (pivot: bottom-center, targetHeight: 2.15, maxTri: 900, maxMat: 5)
# ---------------------------------------------------------------------------
def build_ornate_painting(bpy: Any) -> None:
    """Tall ornate gilt frame facing -Y with recessed dark stairwell motif (Ref #01)."""
    mat_gold = make_material(bpy, "FrameAntiqueGold", "#E0B23E", roughness=0.28, metallic=0.68)
    mat_dark_gold = make_material(bpy, "FrameBurnishedLip", "#8A6018", roughness=0.38, metallic=0.58)
    mat_wall_paint = make_material(bpy, "CanvasOchreWall", "#808568", roughness=0.82)
    mat_stairs = make_material(bpy, "CanvasStairWood", "#513E2A", roughness=0.85)
    mat_shadow = make_material(bpy, "CanvasHallShadow", "#232821", roughness=0.88)

    w = 1.44
    h = 2.15
    bar = 0.14
    inner_w = w - 2 * bar
    inner_h = h - 2 * bar

    # Outer stepped gilt frame bars
    bm_gold = bmesh.new()
    # Bottom, top, left, right outer molding
    add_box(bm_gold, (w, 0.10, bar), (0.0, 0.0, bar * 0.5))
    add_box(bm_gold, (w, 0.10, bar), (0.0, 0.0, h - bar * 0.5))
    add_box(bm_gold, (bar, 0.10, inner_h), (-w * 0.5 + bar * 0.5, 0.0, h * 0.5))
    add_box(bm_gold, (bar, 0.10, inner_h), (w * 0.5 - bar * 0.5, 0.0, h * 0.5))
    # Raised outer beaded rim (stepping forward toward -Y)
    rim = 0.045
    add_box(bm_gold, (w + 0.04, 0.045, rim), (0.0, -0.048, rim * 0.5))
    add_box(bm_gold, (w + 0.04, 0.045, rim), (0.0, -0.048, h - rim * 0.5))
    add_box(bm_gold, (rim, 0.045, h - 2 * rim), (-w * 0.5 - 0.02 + rim * 0.5, -0.048, h * 0.5))
    add_box(bm_gold, (rim, 0.045, h - 2 * rim), (w * 0.5 + 0.02 - rim * 0.5, -0.048, h * 0.5))
    # Crisp raised corner medallions seated cleanly on frame corners
    for sx in (-1.0, 1.0):
        for sz in (bar * 0.5, h - bar * 0.5):
            add_box(bm_gold, (0.12, 0.032, 0.12), (sx * (w * 0.5 - bar * 0.48), -0.068, sz))
    new_mesh_object(bpy, "PaintingGoldFrame", bm_gold, mat_gold)

    # Inner dark burnished step + solid backing panel
    bm_lip = bmesh.new()
    lip = 0.042
    add_box(bm_lip, (inner_w + 0.02, 0.065, lip), (0.0, -0.012, bar + lip * 0.5))
    add_box(bm_lip, (inner_w + 0.02, 0.065, lip), (0.0, -0.012, h - bar - lip * 0.5))
    add_box(bm_lip, (lip, 0.065, inner_h - 2 * lip), (-inner_w * 0.5 + lip * 0.5, -0.012, h * 0.5))
    add_box(bm_lip, (lip, 0.065, inner_h - 2 * lip), (inner_w * 0.5 - lip * 0.5, -0.012, h * 0.5))
    # Rear wood backing board
    add_box(bm_lip, (w - 0.04, 0.025, h - 0.04), (0.0, 0.045, h * 0.5))
    new_mesh_object(bpy, "PaintingInnerMolding", bm_lip, mat_dark_gold)

    # Recessed canvas base (ochre-sage hallway walls — Ref #01)
    bm_wall = bmesh.new()
    cw = inner_w - 2 * lip + 0.01
    ch = inner_h - 2 * lip + 0.01
    add_box(bm_wall, (cw, 0.020, ch), (0.0, 0.020, h * 0.5))
    new_mesh_object(bpy, "PaintingCanvasBase", bm_wall, mat_wall_paint)

    # Low-relief painted staircase steps on left half of canvas
    bm_stairs = bmesh.new()
    for step_i in range(7):
        sw = 0.56 - step_i * 0.032
        sz = 0.30 + step_i * 0.165
        sx = -cw * 0.5 + sw * 0.5 + 0.02
        add_box(bm_stairs, (sw, 0.014, 0.125), (sx, 0.008, sz))
    # Diagonal handrail motif
    add_box(bm_stairs, (0.045, 0.016, 1.12), (-0.02, 0.006, 0.96), (0.0, 0.24, 0.0))
    new_mesh_object(bpy, "PaintingStairsMotif", bm_stairs, mat_stairs)

    # Deep dark hallway doorway & right paneled corridor shadow motif
    bm_shadow = bmesh.new()
    # Upper landing dark doorway
    add_box(bm_shadow, (0.36, 0.014, 0.42), (-0.18, 0.007, 1.66))
    # Right dark paneled corridor wall receding in perspective
    add_box(bm_shadow, (0.34, 0.014, 1.38), (0.35, 0.007, 1.06))
    # Under-stair shadow triangle block
    add_box(bm_shadow, (0.28, 0.014, 0.48), (0.04, 0.007, 0.88))
    new_mesh_object(bpy, "PaintingHallShadow", bm_shadow, mat_shadow)


# ---------------------------------------------------------------------------
# 3. GRAND PIANO (pivot: bottom-center, targetHeight: 1.45, maxTri: 1800, maxMat: 4)
# ---------------------------------------------------------------------------
def build_grand_piano(bpy: Any) -> None:
    """Glossy black concert grand piano facing -Y (keyboard on -Y side, Ref #07)."""
    mat_ebony = make_material(bpy, "PianoGlossEbony", "#15171D", roughness=0.14, metallic=0.05)
    mat_ivory = make_material(bpy, "PianoIvoryKeys", "#F4F1E8", roughness=0.35, metallic=0.0)
    mat_brass = make_material(bpy, "PianoBrass", "#D1A236", roughness=0.22, metallic=0.88)
    mat_harp = make_material(bpy, "PianoGoldHarp", "#946F2A", roughness=0.40, metallic=0.55)

    bm_ebony = bmesh.new()
    bm_ivory = bmesh.new()
    bm_brass = bmesh.new()
    bm_harp = bmesh.new()

    # Classic concert grand S-curve body outline in XY (front keyboard at y=-0.75, tail at y=+0.95)
    body_pts = [
        (-0.74, -0.58),
        (0.74, -0.58),
        (0.74, -0.18),
        (0.54, 0.06),
        (0.42, 0.36),
        (0.38, 0.68),
        (0.22, 0.90),
        (-0.08, 0.98),
        (-0.42, 0.92),
        (-0.66, 0.72),
        (-0.74, 0.40),
    ]
    add_extruded_polygon(bm_ebony, body_pts, 0.64, 0.95)

    # Interior bronze harp / soundboard slightly recessed on top of rim
    harp_pts = [(x * 0.88, y * 0.88 + 0.04) for x, y in body_pts]
    add_extruded_polygon(bm_harp, harp_pts, 0.91, 0.955)

    # Propped-open hinged grand piano lid (hinged along left straight spine x=-0.74)
    lid_tmp = bmesh.new()
    add_extruded_polygon(lid_tmp, body_pts, 0.0, 0.032)
    # Pivot around (-0.74, 0, 0.955) tilted open by ~32 deg (positive Y rotation raises +X side!)
    tilt_rad = -math.radians(31.0)
    lid_xform = (
        Matrix.Translation(Vector((-0.74, 0.0, 0.96)))
        @ Matrix.Rotation(tilt_rad, 4, "Y")
        @ Matrix.Translation(Vector((0.74, 0.0, 0.0)))
    )
    bmesh.ops.transform(lid_tmp, matrix=lid_xform, verts=lid_tmp.verts)
    merge_tmp(bm_ebony, lid_tmp)

    # Brass lid prop stick supporting the open +X edge
    add_cylinder_between(bm_brass, (0.58, 0.02, 0.94), (0.44, 0.02, 1.56), 0.014, 0.012, segments=6)

    # Front keybed housing extending forward toward -Y
    add_box(bm_ebony, (1.48, 0.34, 0.14), (0.0, -0.72, 0.69))
    # Left & right cheek blocks flanking keys
    add_box(bm_ebony, (0.10, 0.30, 0.13), (-0.69, -0.73, 0.78))
    add_box(bm_ebony, (0.10, 0.30, 0.13), (0.69, -0.73, 0.78))
    # Open key cover fallboard + music desk rack
    add_box(bm_ebony, (1.28, 0.04, 0.16), (0.0, -0.58, 0.86), (-0.18, 0.0, 0.0))
    add_box(bm_ebony, (0.68, 0.025, 0.24), (0.0, -0.48, 1.07), (-0.30, 0.0, 0.0))

    # Crisp white keyboard slab + grouped black sharp keys (10-foot legible!)
    add_box(bm_ivory, (1.24, 0.21, 0.045), (0.0, -0.75, 0.77))
    # Subtle black key clusters (2-3-2-3 pattern across octave groups)
    black_offsets = [-0.52, -0.45, -0.34, -0.27, -0.20, -0.09, -0.02, 0.09, 0.16, 0.23, 0.34, 0.41, 0.52]
    for bx in black_offsets:
        add_box(bm_ebony, (0.032, 0.125, 0.030), (bx, -0.70, 0.802))

    # 3 classic tapered square/octagonal concert legs seated flush at z=0 with brass casters
    leg_positions = [(-0.58, -0.58), (0.58, -0.58), (-0.14, 0.74)]
    for lx, ly in leg_positions:
        add_cylinder_between(bm_ebony, (lx, ly, 0.06), (lx, ly, 0.65), 0.048, 0.072, segments=6)
        add_cylinder_between(bm_brass, (lx, ly, 0.0), (lx, ly, 0.065), 0.034, 0.042, segments=6)

    # Pedal lyre box + 2 vertical struts + 3 gleaming brass pedals
    add_box(bm_ebony, (0.28, 0.10, 0.07), (0.0, -0.40, 0.12))
    add_cylinder_between(bm_ebony, (-0.09, -0.40, 0.15), (-0.11, -0.38, 0.64), 0.020, 0.022, segments=6)
    add_cylinder_between(bm_ebony, (0.09, -0.40, 0.15), (0.11, -0.38, 0.64), 0.020, 0.022, segments=6)
    for px in (-0.075, 0.0, 0.075):
        add_box(bm_brass, (0.032, 0.12, 0.018), (px, -0.47, 0.11))

    new_mesh_object(bpy, "PianoBodyEbony", bm_ebony, mat_ebony)
    new_mesh_object(bpy, "PianoKeysIvory", bm_ivory, mat_ivory)
    new_mesh_object(bpy, "PianoHardwareBrass", bm_brass, mat_brass)
    new_mesh_object(bpy, "PianoHarpGold", bm_harp, mat_harp)


# ---------------------------------------------------------------------------
# 4. VELVET ARMCHAIR (pivot: bottom-center, targetHeight: 1.05, maxTri: 1500, maxMat: 4)
# ---------------------------------------------------------------------------
def build_velvet_armchair(bpy: Any) -> None:
    """Plush burgundy velvet wingback armchair facing -Y."""
    mat_velvet = make_material(bpy, "ArmchairVelvetDeep", "#572121", roughness=0.84)
    mat_cushion = make_material(bpy, "ArmchairVelvetPlush", "#702B2B", roughness=0.80)
    mat_walnut = make_material(bpy, "ArmchairWalnutLegs", "#3B1E12", roughness=0.45)
    mat_brass = make_material(bpy, "ArmchairBrassStuds", "#C99A2E", roughness=0.28, metallic=0.82)

    bm_velvet = bmesh.new()
    bm_cushion = bmesh.new()
    bm_walnut = bmesh.new()
    bm_brass = bmesh.new()

    # 4 carved walnut legs seated flush at z=0
    leg_coords = [(-0.34, -0.30), (0.34, -0.30), (-0.33, 0.30), (0.33, 0.30)]
    for lx, ly in leg_coords:
        add_cylinder_between(bm_walnut, (lx, ly, 0.0), (lx, ly, 0.24), 0.024, 0.044, segments=6)
    # Lower walnut apron frame
    add_box(bm_walnut, (0.76, 0.68, 0.07), (0.0, 0.0, 0.24))

    # Upholstered base deck
    add_box(bm_velvet, (0.80, 0.72, 0.14), (0.0, 0.0, 0.33))

    # Thick plump seat cushion with chamfered top
    add_box(bm_cushion, (0.60, 0.62, 0.15), (0.0, -0.05, 0.47))
    add_box(bm_cushion, (0.54, 0.56, 0.04), (0.0, -0.05, 0.56))

    # Tall tufted slightly-reclined wingback backrest
    add_box(bm_velvet, (0.76, 0.18, 0.72), (0.0, 0.30, 0.69), (-0.12, 0.0, 0.0))
    # Rounded crest crown across top of backrest
    add_cylinder_between(bm_velvet, (-0.36, 0.34, 1.01), (0.36, 0.34, 1.01), 0.085, 0.085, segments=8)
    # Iconic side wing cheeks flaring forward
    for sx in (-1.0, 1.0):
        add_box(bm_velvet, (0.10, 0.24, 0.44), (sx * 0.38, 0.18, 0.80), (0.0, 0.0, sx * 0.18))
        # Side arm walls
        add_box(bm_velvet, (0.14, 0.66, 0.30), (sx * 0.37, -0.02, 0.49))
        # Rolled plush cylindrical armrest tops
        add_cylinder_between(
            bm_cushion, (sx * 0.39, -0.35, 0.64), (sx * 0.39, 0.24, 0.64), 0.095, 0.088, segments=8
        )
        # Decorative brass nailhead trim down front of each armrest
        for bz in (0.36, 0.44, 0.52, 0.60):
            add_box(bm_brass, (0.022, 0.022, 0.022), (sx * 0.39, -0.36, bz))

    # Tufted button dimples on backrest face
    for bx in (-0.18, 0.0, 0.18):
        for bz in (0.66, 0.84):
            add_box(bm_brass, (0.024, 0.022, 0.024), (bx, 0.20, bz))

    new_mesh_object(bpy, "ArmchairVelvetBody", bm_velvet, mat_velvet)
    new_mesh_object(bpy, "ArmchairPlushCushions", bm_cushion, mat_cushion)
    new_mesh_object(bpy, "ArmchairWalnutBase", bm_walnut, mat_walnut)
    new_mesh_object(bpy, "ArmchairBrassStuds", bm_brass, mat_brass)


# ---------------------------------------------------------------------------
# 5. FLUTED COLUMN (pivot: bottom-center, targetHeight: 4.2, maxTri: 1100, maxMat: 3)
# ---------------------------------------------------------------------------
def build_fluted_column(bpy: Any) -> None:
    """Classical white/ivory fluted pillar (Refs #04, #07)."""
    mat_ivory = make_material(bpy, "ColumnPlasterIvory", "#ECEAE4", roughness=0.72)
    mat_stone = make_material(bpy, "ColumnStoneCream", "#D4CFC2", roughness=0.78)
    mat_accent = make_material(bpy, "ColumnTrimWarm", "#C7B590", roughness=0.58)

    bm_ivory = bmesh.new()
    bm_stone = bmesh.new()
    bm_accent = bmesh.new()

    # Stepped square plinth base seated flush at z=0
    add_box(bm_stone, (0.72, 0.72, 0.18), (0.0, 0.0, 0.09))
    add_box(bm_ivory, (0.62, 0.62, 0.12), (0.0, 0.0, 0.24))
    # Lower torus moldings
    add_cylinder_between(bm_stone, (0.0, 0.0, 0.30), (0.0, 0.0, 0.42), 0.30, 0.26, segments=12)
    add_cylinder_between(bm_accent, (0.0, 0.0, 0.42), (0.0, 0.0, 0.48), 0.27, 0.25, segments=12)

    # Tapered fluted shaft (z=0.48 to z=3.70) with 12 crisp alternating vertical ribs
    shaft_tmp = bmesh.new()
    num_flutes = 12
    pts_per_ring = num_flutes * 2  # alternating crest & trough
    z_levels = [
        (0.48, 0.245, 0.215),
        (2.10, 0.232, 0.203),
        (3.70, 0.212, 0.185),
    ]
    rings: list[list[Any]] = []
    for z, r_out, r_in in z_levels:
        ring = []
        for k in range(pts_per_ring):
            ang = (k / pts_per_ring) * math.tau
            rad = r_out if (k % 2 == 0) else r_in
            ring.append(shaft_tmp.verts.new((math.cos(ang) * rad, math.sin(ang) * rad, z)))
        rings.append(ring)
    for idx in range(len(rings) - 1):
        r0 = rings[idx]
        r1 = rings[idx + 1]
        for k in range(pts_per_ring):
            kn = (k + 1) % pts_per_ring
            shaft_tmp.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
    merge_tmp(bm_ivory, shaft_tmp)

    # Necking ring + flared Doric/Ionic echinus capital + top abacus slab (up to z=4.20)
    add_cylinder_between(bm_accent, (0.0, 0.0, 3.70), (0.0, 0.0, 3.77), 0.225, 0.245, segments=12)
    add_cylinder_between(bm_ivory, (0.0, 0.0, 3.77), (0.0, 0.0, 3.96), 0.235, 0.34, segments=12)
    add_box(bm_ivory, (0.68, 0.68, 0.12), (0.0, 0.0, 4.02))
    add_box(bm_stone, (0.76, 0.76, 0.12), (0.0, 0.0, 4.14))

    new_mesh_object(bpy, "ColumnShaftIvory", bm_ivory, mat_ivory)
    new_mesh_object(bpy, "ColumnBaseStone", bm_stone, mat_stone)
    new_mesh_object(bpy, "ColumnAccentRings", bm_accent, mat_accent)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "chandelier")
    if variant == "chandelier":
        build_chandelier(bpy)
    elif variant == "ornate-painting":
        build_ornate_painting(bpy)
    elif variant == "grand-piano":
        build_grand_piano(bpy)
    elif variant == "velvet-armchair":
        build_velvet_armchair(bpy)
    elif variant == "fluted-column":
        build_fluted_column(bpy)
    else:
        raise ValueError(f"Unknown mansion_props variant: {variant!r}")
