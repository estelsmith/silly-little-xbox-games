"""Procedural Blender generators for iconic ARK sci-fi landmarks.

Variants (via params["variant"]):
  - "alien-obelisk" : Stepped hexagonal Tribute Pedestal, floating faceted obsidian spire,
                      glowing cyan crystalline veins & 3 floating geometric halo rings
  - "supply-beacon" : Octagonal alien metallic supply crate on 4 splayed landing legs with
                      glowing cyan core crystal chamber & top beacon fin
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
    roughness: float = 0.50,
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
        tmp.faces.new((a_ib, b_ib, b_ob, a_ob))  # bottom
        tmp.faces.new((a_ot, b_ot, b_it, a_it))  # top
        tmp.faces.new((a_ob, b_ob, b_ot, a_ot))  # outer
        tmp.faces.new((b_ib, a_ib, a_it, b_it))  # inner
    xform = Matrix.Translation(Vector((0.0, 0.0, z))) @ Euler((tilt_x, tilt_y, 0.0), "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_crystal_prism(
    bm: bmesh.types.BMesh,
    center_z: float,
    r_mid: float,
    z_bot: float,
    z_mid_low: float,
    z_mid_high: float,
    z_top: float,
    sides: int = 4,
    rot_z: float = 0.0,
) -> None:
    """Faceted crystalline obelisk spire (pointed bottom & towering pointed apex)."""
    tmp = bmesh.new()
    v_bot = tmp.verts.new((0.0, 0.0, z_bot))
    v_top = tmp.verts.new((0.0, 0.0, z_top))
    r_low: list[Any] = []
    r_high: list[Any] = []
    for i in range(sides):
        ang = (i / sides) * math.tau + rot_z
        ca, sa = math.cos(ang), math.sin(ang)
        r_low.append(tmp.verts.new((ca * r_mid, sa * r_mid, z_mid_low)))
        r_high.append(tmp.verts.new((ca * (r_mid * 0.72), sa * (r_mid * 0.72), z_mid_high)))
    for i in range(sides):
        j = (i + 1) % sides
        tmp.faces.new((v_bot, r_low[j], r_low[i]))
        tmp.faces.new((r_low[i], r_low[j], r_high[j], r_high[i]))
        tmp.faces.new((r_high[i], r_high[j], v_top))
    # Unused parameter kept for readability if shifted
    _ = center_z
    merge_tmp(bm, tmp)


# ---------------------------------------------------------------------------
# 1. ALIEN OBELISK (pivot: bottom-center, targetHeight: 24.0, maxTri: 2000, maxMat: 5)
# ---------------------------------------------------------------------------
def build_alien_obelisk(bpy: Any) -> None:
    """Colossal ARK Alien Obelisk: hexagonal Tribute Pedestal, floating obsidian spire & cyan halo rings."""
    mat_obsidian = make_material(bpy, "ObeliskObsidian", "#1E2730", roughness=0.38, metallic=0.55)
    mat_stone = make_material(bpy, "ObeliskBasaltBase", "#3A444D", roughness=0.78, metallic=0.12)
    mat_trim = make_material(bpy, "ObeliskTekSteel", "#5C6D7B", roughness=0.36, metallic=0.72)
    mat_cyan = make_material(
        bpy,
        "ObeliskEnergyCyan",
        "#40D8FF",
        roughness=0.18,
        metallic=0.1,
        emission_hex="#40D8FF",
        emission_strength=3.2,
    )
    mat_core = make_material(
        bpy,
        "ObeliskCoreIce",
        "#B8F4FF",
        roughness=0.14,
        metallic=0.0,
        emission_hex="#9CEEFF",
        emission_strength=4.0,
    )

    bm_obs = bmesh.new()
    bm_stone = bmesh.new()
    bm_trim = bmesh.new()
    bm_cyan = bmesh.new()
    bm_core = bmesh.new()

    # 1. Stepped Hexagonal Tribute Pedestal resting flush at z=0
    add_cylinder_between(bm_stone, (0.0, 0.0, 0.0), (0.0, 0.0, 0.65), 4.6, 4.2, segments=6)
    add_cylinder_between(bm_stone, (0.0, 0.0, 0.65), (0.0, 0.0, 1.35), 3.7, 3.3, segments=6)
    add_cylinder_between(bm_trim, (0.0, 0.0, 1.35), (0.0, 0.0, 1.85), 2.75, 2.45, segments=6)
    # Glowing cyan energy pool on top of platform
    add_cylinder_between(bm_cyan, (0.0, 0.0, 1.85), (0.0, 0.0, 1.98), 1.75, 1.60, segments=6)
    add_cylinder_between(bm_core, (0.0, 0.0, 1.98), (0.0, 0.0, 2.08), 0.90, 0.72, segments=6)

    # 6 angled Tek buttress pylons ringing the pedestal
    for i in range(6):
        ang = (i / 6.0) * math.tau + math.pi / 6.0
        ca, sa = math.cos(ang), math.sin(ang)
        add_cylinder_between(
            bm_obs,
            (ca * 4.0, sa * 4.0, 0.0),
            (ca * 2.55, sa * 2.55, 2.55),
            0.46,
            0.26,
            segments=4,
        )
        # Glowing cyan terminal strip on each pylon
        add_cylinder_between(
            bm_cyan,
            (ca * 3.35, sa * 3.35, 0.95),
            (ca * 2.58, sa * 2.58, 2.45),
            0.12,
            0.09,
            segments=4,
        )

    # Front Tribute Console stand facing -Y
    add_box(bm_trim, (0.95, 0.55, 1.25), (0.0, -3.55, 1.25), (0.18, 0.0, 0.0))
    add_box(bm_cyan, (0.68, 0.14, 0.42), (0.0, -3.76, 1.62), (0.35, 0.0, 0.0))

    # 2. Colossal Floating Faceted Obsidian Obelisk Spire (hovering dramatically above z=3.4 to z=24.0!)
    # Main 4-sided crystal obelisk body
    add_crystal_prism(bm_obs, 13.5, 2.25, 3.6, 8.2, 18.2, 24.0, sides=4, rot_z=math.pi / 4.0)
    # 4 recessed Tek corner armor ribs framing the floating monolith
    for i in range(4):
        ang = (i / 4.0) * math.tau + math.pi / 4.0
        ca, sa = math.cos(ang), math.sin(ang)
        add_cylinder_between(
            bm_trim,
            (ca * 2.10, sa * 2.10, 7.6),
            (ca * 1.55, sa * 1.55, 18.4),
            0.34,
            0.20,
            segments=4,
        )
        # Glowing crystalline cyan energy veins inlaid along the 4 faces!
        f_ang = (i / 4.0) * math.tau
        fca, fsa = math.cos(f_ang), math.sin(f_ang)
        add_cylinder_between(
            bm_cyan,
            (fca * 1.64, fsa * 1.64, 8.0),
            (fca * 1.18, fsa * 1.18, 18.2),
            0.18,
            0.12,
            segments=4,
        )
        add_cylinder_between(
            bm_core,
            (fca * 1.72, fsa * 1.72, 9.2),
            (fca * 1.32, fsa * 1.32, 16.5),
            0.09,
            0.06,
            segments=4,
        )

    # Split floating crown shards flanking the upper waist for iconic ARK silhouette (Ref #01!)
    for i in range(4):
        ang = (i / 4.0) * math.tau + math.pi / 4.0
        ca, sa = math.cos(ang), math.sin(ang)
        add_cylinder_between(
            bm_obs,
            (ca * 3.10, sa * 3.10, 10.6),
            (ca * 2.40, sa * 2.40, 15.8),
            0.48,
            0.10,
            segments=4,
        )
        add_cylinder_between(
            bm_obs,
            (ca * 3.10, sa * 3.10, 10.6),
            (ca * 2.65, sa * 2.65, 8.2),
            0.48,
            0.12,
            segments=4,
        )

    # 3. Three Floating Geometric Glowing Cyan Halo Rings orbiting the spire
    add_poly_ring(bm_cyan, z=6.2, radius=3.35, width=0.34, height=0.26, sides=8, tilt_x=0.14, tilt_y=-0.08)
    add_poly_ring(bm_core, z=12.6, radius=4.15, width=0.32, height=0.24, sides=8, rot_z=0.38, tilt_x=-0.16, tilt_y=0.12)
    add_poly_ring(bm_cyan, z=18.8, radius=2.75, width=0.28, height=0.22, sides=6, tilt_x=0.18, tilt_y=0.10)

    new_mesh_object(bpy, "ObeliskSpire", bm_obs, mat_obsidian)
    new_mesh_object(bpy, "ObeliskPedestal", bm_stone, mat_stone)
    new_mesh_object(bpy, "ObeliskTekTrim", bm_trim, mat_trim)
    new_mesh_object(bpy, "ObeliskCyanEnergy", bm_cyan, mat_cyan)
    new_mesh_object(bpy, "ObeliskCoreGlow", bm_core, mat_core)


# ---------------------------------------------------------------------------
# 2. SUPPLY BEACON (pivot: bottom-center, targetHeight: 2.3, maxTri: 1400, maxMat: 4)
# ---------------------------------------------------------------------------
def build_supply_beacon(bpy: Any) -> None:
    """Octagonal alien metallic ARK Supply Crate on 4 splayed legs with glowing core crystal."""
    mat_hull = make_material(bpy, "BeaconHullDark", "#25313D", roughness=0.36, metallic=0.72)
    mat_trim = make_material(bpy, "BeaconTrimSilver", "#687B8C", roughness=0.30, metallic=0.82)
    mat_glow = make_material(
        bpy,
        "BeaconCoreCyan",
        "#40D8FF",
        roughness=0.16,
        metallic=0.1,
        emission_hex="#40D8FF",
        emission_strength=3.0,
    )
    mat_gold = make_material(
        bpy,
        "BeaconGoldAccent",
        "#F5C445",
        roughness=0.28,
        metallic=0.78,
        emission_hex="#F5C445",
        emission_strength=0.8,
    )

    bm_hull = bmesh.new()
    bm_trim = bmesh.new()
    bm_glow = bmesh.new()
    bm_gold = bmesh.new()

    # 4 splayed metallic landing legs resting flush at z=0
    for i in range(4):
        ang = (i / 4.0) * math.tau + math.pi / 4.0
        ca, sa = math.cos(ang), math.sin(ang)
        # Foot pad flush at z=0
        add_box(bm_trim, (0.26, 0.26, 0.08), (ca * 0.78, sa * 0.78, 0.04), (0.0, 0.0, ang))
        # Lower strut
        add_cylinder_between(
            bm_hull,
            (ca * 0.78, sa * 0.78, 0.06),
            (ca * 0.62, sa * 0.62, 0.56),
            0.085,
            0.105,
            segments=6,
        )
        # Upper knee strut joining octagonal hull
        add_cylinder_between(
            bm_trim,
            (ca * 0.62, sa * 0.62, 0.56),
            (ca * 0.44, sa * 0.44, 0.94),
            0.095,
            0.085,
            segments=6,
        )

    # Lower octagonal base chassis
    add_cylinder_between(bm_hull, (0.0, 0.0, 0.44), (0.0, 0.0, 0.88), 0.34, 0.58, segments=8)
    add_poly_ring(bm_trim, z=0.88, radius=0.58, width=0.12, height=0.10, sides=8)

    # Glowing central octagonal crystal core chamber (visible between 4 armored cage ribs)
    add_cylinder_between(bm_glow, (0.0, 0.0, 0.88), (0.0, 0.0, 1.54), 0.44, 0.44, segments=8)
    add_poly_ring(bm_gold, z=1.21, radius=0.49, width=0.07, height=0.08, sides=8)

    # 4 vertical armored corner ribs protecting the crystal core
    for i in range(4):
        ang = (i / 4.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        add_box(bm_hull, (0.15, 0.16, 0.72), (ca * 0.52, sa * 0.52, 1.21), (0.0, 0.0, ang))
        add_box(bm_gold, (0.06, 0.18, 0.46), (ca * 0.56, sa * 0.56, 1.21), (0.0, 0.0, ang))

    # Upper octagonal armored cap
    add_poly_ring(bm_trim, z=1.56, radius=0.58, width=0.12, height=0.10, sides=8)
    add_cylinder_between(bm_hull, (0.0, 0.0, 1.58), (0.0, 0.0, 1.94), 0.56, 0.28, segments=8)

    # Top sci-fi beacon crown fin + glowing tip
    add_cylinder_between(bm_trim, (0.0, 0.0, 1.94), (0.0, 0.0, 2.26), 0.14, 0.05, segments=6)
    add_cylinder_between(bm_glow, (0.0, 0.0, 2.16), (0.0, 0.0, 2.34), 0.09, 0.02, segments=6)
    for i in range(4):
        ang = (i / 4.0) * math.tau + math.pi / 4.0
        ca, sa = math.cos(ang), math.sin(ang)
        add_box(bm_hull, (0.06, 0.24, 0.34), (ca * 0.22, sa * 0.22, 2.02), (0.0, 0.0, ang + math.pi / 2.0))

    new_mesh_object(bpy, "BeaconHull", bm_hull, mat_hull)
    new_mesh_object(bpy, "BeaconTrim", bm_trim, mat_trim)
    new_mesh_object(bpy, "BeaconCoreGlow", bm_glow, mat_glow)
    new_mesh_object(bpy, "BeaconGoldBands", bm_gold, mat_gold)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "alien-obelisk")
    if variant == "alien-obelisk":
        build_alien_obelisk(bpy)
    elif variant == "supply-beacon":
        build_supply_beacon(bpy)
    else:
        raise ValueError(f"Unknown landmarks variant: {variant!r}")
