"""Procedural Blender generators for ARK crafting & metal-tier processing stations.

Variants (via params["variant"]):
  - "mortar-pestle"  : Carved dark basalt stone bowl, green herb paste & angled hardwood-stone pestle
  - "refining-forge" : Conical mortared stone-and-clay kiln smelter with glowing molten hearth & bellows
  - "smithy"         : Heavy timber blacksmith workbench with forged iron horn anvil, hammer & tool rack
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


def new_mesh_object(bpy: Any, name: str, bm: bmesh.types.BMesh, mat: Any) -> Any:
    if len(bm.verts) > 0:
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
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


def add_blob(
    bm: bmesh.types.BMesh,
    loc: tuple[float, float, float],
    scale: tuple[float, float, float],
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    subdivisions: int = 1,
    flatten_bottom_z: float | None = None,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivisions, radius=1.0)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0)), verts=tmp.verts
    )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    if flatten_bottom_z is not None:
        for v in tmp.verts:
            if v.co.z < flatten_bottom_z:
                v.co.z = flatten_bottom_z
    merge_tmp(bm, tmp)


def add_cylinder_between(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float,
    segments: int = 8,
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
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=r0,
        radius2=r1,
        depth=length,
    )
    xform = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_hollow_ring(
    bm: bmesh.types.BMesh,
    z0: float,
    z1: float,
    r_in0: float,
    r_out0: float,
    r_in1: float,
    r_out1: float,
    segments: int = 12,
) -> None:
    """Closed hollow thick-walled cylinder/bowl rim segment."""
    tmp = bmesh.new()
    rings: list[tuple[Any, Any, Any, Any]] = []
    for i in range(segments):
        ang = (i / segments) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        v_ib = tmp.verts.new((ca * r_in0, sa * r_in0, z0))
        v_ob = tmp.verts.new((ca * r_out0, sa * r_out0, z0))
        v_ot = tmp.verts.new((ca * r_out1, sa * r_out1, z1))
        v_it = tmp.verts.new((ca * r_in1, sa * r_in1, z1))
        rings.append((v_ib, v_ob, v_ot, v_it))
    for i in range(segments):
        j = (i + 1) % segments
        a_ib, a_ob, a_ot, a_it = rings[i]
        b_ib, b_ob, b_ot, b_it = rings[j]
        tmp.faces.new((a_ib, b_ib, b_ob, a_ob))
        tmp.faces.new((a_ot, b_ot, b_it, a_it))
        tmp.faces.new((a_ob, b_ob, b_ot, a_ot))
        tmp.faces.new((b_ib, a_ib, a_it, b_it))
    merge_tmp(bm, tmp)


# ---------------------------------------------------------------------------
# 1. MORTAR & PESTLE (pivot: bottom-center, targetHeight: 0.56, maxTri: 700)
# ---------------------------------------------------------------------------
def build_mortar_pestle(bpy: Any) -> None:
    """Carved basalt stone mortar bowl filled with crushed narcotic herbs & angled pestle."""
    mat_stone = make_material(bpy, "MortarBasaltDark", "#5A636B", roughness=0.76)
    mat_rim = make_material(bpy, "MortarStoneTrim", "#7D858C", roughness=0.72)
    mat_pestle = make_material(bpy, "MortarPestleWood", "#8C623B", roughness=0.70)
    mat_herb = make_material(bpy, "MortarHerbPaste", "#4E9C48", roughness=0.66)

    bm_stone = bmesh.new()
    bm_rim = bmesh.new()
    bm_pestle = bmesh.new()
    bm_herb = bmesh.new()

    # Solid carved stone foot & solid bowl bottom flush at z=0
    add_cylinder_between(bm_stone, (0.0, 0.0, 0.0), (0.0, 0.0, 0.08), 0.22, 0.20, segments=12)
    add_cylinder_between(bm_stone, (0.0, 0.0, 0.08), (0.0, 0.0, 0.16), 0.20, 0.27, segments=12)
    # Thick curved hollow stone bowl walls (z = 0.16 .. 0.38)
    add_hollow_ring(bm_stone, 0.16, 0.32, 0.17, 0.27, 0.23, 0.32, segments=12)
    add_hollow_ring(bm_rim, 0.32, 0.38, 0.23, 0.32, 0.22, 0.33, segments=12)

    # 4 carved ornamental side lug grips around bowl exterior
    for i in range(4):
        ang = (i / 4.0) * math.tau + math.pi / 4.0
        add_box(bm_rim, (0.07, 0.07, 0.08), (math.cos(ang) * 0.30, math.sin(ang) * 0.30, 0.28), (0.0, 0.0, ang))

    # Crushed green narcotic herbs & berry mash nestled inside mortar basin
    add_cylinder_between(bm_herb, (0.0, 0.0, 0.16), (0.0, 0.0, 0.23), 0.19, 0.21, segments=10)
    for dx, dy in ((-0.07, 0.05), (0.06, -0.05), (0.02, 0.08)):
        add_blob(bm_herb, (dx, dy, 0.23), (0.055, 0.050, 0.028), subdivisions=1)

    # Heavy angled grinding pestle resting naturally inside the bowl & leaning over rim
    add_cylinder_between(bm_rim, (-0.06, -0.04, 0.21), (0.04, 0.02, 0.34), 0.068, 0.048, segments=8)
    add_cylinder_between(bm_pestle, (0.04, 0.02, 0.34), (0.20, 0.11, 0.56), 0.046, 0.058, segments=8)
    add_blob(bm_pestle, (0.21, 0.12, 0.57), (0.060, 0.060, 0.048), subdivisions=1)

    new_mesh_object(bpy, "MortarBowl", bm_stone, mat_stone)
    new_mesh_object(bpy, "MortarRimAndTip", bm_rim, mat_rim)
    new_mesh_object(bpy, "MortarPestle", bm_pestle, mat_pestle)
    new_mesh_object(bpy, "MortarHerbs", bm_herb, mat_herb)


# ---------------------------------------------------------------------------
# 2. REFINING FORGE (pivot: bottom-center, targetHeight: 2.15, maxTri: 1400)
# ---------------------------------------------------------------------------
def build_refining_forge(bpy: Any) -> None:
    """Iconic ARK conical stone-and-clay smelting kiln with glowing coal hearth & leather bellows."""
    mat_stone = make_material(bpy, "ForgeKilnStone", "#6B7279", roughness=0.80)
    mat_clay = make_material(bpy, "ForgeBakedClay", "#926A48", roughness=0.78)
    mat_iron = make_material(bpy, "ForgeIronBands", "#464F59", roughness=0.42, metallic=0.52)
    mat_wood = make_material(bpy, "ForgeBellowsWood", "#7A5232", roughness=0.78)
    mat_ember = make_material(
        bpy,
        "ForgeMoltenHearth",
        "#FF6A14",
        roughness=0.28,
        emission_hex="#FF7A18",
        emission_strength=2.2,
    )

    bm_stone = bmesh.new()
    bm_clay = bmesh.new()
    bm_iron = bmesh.new()
    bm_wood = bmesh.new()
    bm_ember = bmesh.new()

    # 1. Heavy mortared basalt plinth base flush at z=0
    add_cylinder_between(bm_stone, (0.0, 0.0, 0.0), (0.0, 0.0, 0.30), 0.88, 0.82, segments=10)
    for i in range(10):
        ang = (i / 10.0) * math.tau
        add_blob(
            bm_stone,
            (math.cos(ang) * 0.78, math.sin(ang) * 0.78, 0.14),
            (0.20, 0.18, 0.15),
            rot=(0.0, 0.0, ang),
            subdivisions=1,
            flatten_bottom_z=0.0,
        )

    # 2. Conical domed clay smelter body & tapered chimney flue (z = 0.28 .. 2.15)
    add_cylinder_between(bm_clay, (0.0, 0.0, 0.28), (0.0, 0.0, 1.05), 0.76, 0.56, segments=10)
    add_cylinder_between(bm_clay, (0.0, 0.0, 1.05), (0.0, 0.0, 1.65), 0.56, 0.34, segments=10)
    add_hollow_ring(bm_stone, 1.65, 2.08, 0.20, 0.34, 0.18, 0.31, segments=10)

    # Forged iron reinforcing tension hoops & vented chimney crown
    add_hollow_ring(bm_iron, 0.94, 1.04, 0.54, 0.64, 0.52, 0.62, segments=10)
    add_hollow_ring(bm_iron, 1.56, 1.66, 0.32, 0.42, 0.30, 0.40, segments=10)
    add_hollow_ring(bm_iron, 2.04, 2.15, 0.18, 0.36, 0.18, 0.37, segments=10)

    # 3. Arched stone front firemouth facing -Y + recessed glowing molten coal hearth!
    add_box(bm_stone, (0.18, 0.36, 0.64), (-0.34, -0.68, 0.60))
    add_box(bm_stone, (0.18, 0.36, 0.64), (0.34, -0.68, 0.60))
    add_box(bm_stone, (0.86, 0.38, 0.18), (0.0, -0.68, 0.96))
    # Iron firebox grate bars across mouth
    for gx in (-0.16, 0.0, 0.16):
        add_box(bm_iron, (0.04, 0.05, 0.52), (gx, -0.78, 0.60))
    # Glowing molten coal bed & heat core visible inside firemouth + chimney glow
    add_box(bm_ember, (0.52, 0.42, 0.44), (0.0, -0.58, 0.56))
    add_cylinder_between(bm_ember, (0.0, 0.0, 1.88), (0.0, 0.0, 2.02), 0.17, 0.14, segments=8)

    # 4. Side timber-and-iron hand bellows mounted at +X
    add_box(bm_wood, (0.46, 0.36, 0.10), (0.92, -0.04, 0.42), (0.0, -0.18, 0.0))
    add_box(bm_wood, (0.46, 0.36, 0.10), (0.92, -0.04, 0.64), (0.0, 0.24, 0.0))
    add_box(bm_clay, (0.38, 0.30, 0.20), (0.90, -0.04, 0.53))
    add_cylinder_between(bm_iron, (0.64, -0.04, 0.52), (0.76, -0.04, 0.52), 0.075, 0.055, segments=6)
    add_box(bm_wood, (0.28, 0.10, 0.07), (1.22, -0.04, 0.72), (0.0, 0.24, 0.0))

    new_mesh_object(bpy, "ForgeStonework", bm_stone, mat_stone)
    new_mesh_object(bpy, "ForgeClayKiln", bm_clay, mat_clay)
    new_mesh_object(bpy, "ForgeIronBands", bm_iron, mat_iron)
    new_mesh_object(bpy, "ForgeBellows", bm_wood, mat_wood)
    new_mesh_object(bpy, "ForgeEmberCore", bm_ember, mat_ember)


# ---------------------------------------------------------------------------
# 3. SMITHY (pivot: bottom-center, targetHeight: 1.45, maxTri: 1400)
# ---------------------------------------------------------------------------
def build_smithy(bpy: Any) -> None:
    """Heavy ARK timber blacksmith workbench with forged iron horn anvil, hammer & rear tool rack."""
    mat_timber = make_material(bpy, "SmithyTimberMain", "#825A36", roughness=0.78)
    mat_beam = make_material(bpy, "SmithyTimberDark", "#5C3C22", roughness=0.82)
    mat_iron = make_material(bpy, "SmithyAnvilIron", "#454F5A", roughness=0.40, metallic=0.55)
    mat_steel = make_material(bpy, "SmithySteelTools", "#9AA8B6", roughness=0.32, metallic=0.62)
    mat_ingot = make_material(
        bpy,
        "SmithyHotIngot",
        "#F28422",
        roughness=0.34,
        metallic=0.35,
        emission_hex="#FF7E1A",
        emission_strength=1.1,
    )

    bm_timber = bmesh.new()
    bm_beam = bmesh.new()
    bm_iron = bmesh.new()
    bm_steel = bmesh.new()
    bm_ingot = bmesh.new()

    # 1. Heavy braced timber workbench frame (1.65m wide X, 0.90m deep Y, 0.86m bench height)
    bench_h = 0.84
    for sx in (-0.72, 0.72):
        for sy in (-0.36, 0.36):
            add_box(bm_beam, (0.14, 0.14, bench_h), (sx, sy, bench_h * 0.5))
        # Side crossbars
        add_box(bm_beam, (0.10, 0.72, 0.10), (sx, 0.0, 0.26))
    # Lower storage plank shelf
    add_box(bm_timber, (1.44, 0.72, 0.06), (0.0, 0.0, 0.26))
    # Thick workbench tabletop
    add_box(bm_timber, (1.68, 0.92, 0.10), (0.0, 0.0, bench_h + 0.03))
    # Forged iron corner straps on bench tabletop
    for sx in (-0.82, 0.82):
        add_box(bm_iron, (0.05, 0.94, 0.11), (sx, 0.0, bench_h + 0.03))

    # 2. Iconic Forged Iron Horn Anvil seated on right bench top (+X)
    ax, ay, az = 0.40, -0.02, bench_h + 0.08
    # Broad anvil foot base
    add_box(bm_iron, (0.48, 0.28, 0.08), (ax, ay, az + 0.04))
    # Tapered waist
    add_box(bm_iron, (0.30, 0.20, 0.16), (ax, ay, az + 0.15))
    # Heavy flat steel anvil working face
    add_box(bm_steel, (0.50, 0.24, 0.10), (ax, ay, az + 0.27))
    # Pointed conical anvil horn jutting left (-X)
    add_cylinder_between(bm_iron, (ax - 0.22, ay, az + 0.27), (ax - 0.54, ay, az + 0.27), 0.095, 0.018, segments=7)
    # Rear heel step
    add_box(bm_iron, (0.16, 0.22, 0.08), (ax + 0.28, ay, az + 0.26))

    # 3. Blacksmith Hammer + Glowing Forged Metal Ingot & Tongs on left bench surface
    add_cylinder_between(bm_beam, (-0.52, -0.18, bench_h + 0.11), (-0.16, -0.08, bench_h + 0.11), 0.024, 0.022, segments=6)
    add_box(bm_iron, (0.09, 0.16, 0.08), (-0.18, -0.08, bench_h + 0.12), (0.0, 0.0, 0.28))
    # Freshly forged glowing iron ingot bar + stacked raw metal ingots on lower shelf
    add_box(bm_ingot, (0.24, 0.10, 0.06), (-0.42, 0.10, bench_h + 0.11), (0.0, 0.0, -0.16))
    for k in range(3):
        add_box(bm_steel, (0.26, 0.11, 0.06), (-0.36 + k * 0.28, 0.0, 0.32))

    # 4. Rear Upright Timber Tool Rack (+Y) holding forged steel blades & tongs
    for sx in (-0.68, 0.68):
        add_box(bm_beam, (0.10, 0.10, 0.62), (sx, 0.40, bench_h + 0.34))
    add_box(bm_timber, (1.50, 0.08, 0.12), (0.0, 0.40, bench_h + 0.56))
    add_box(bm_timber, (1.46, 0.07, 0.08), (0.0, 0.40, bench_h + 0.30))
    # Hung forged steel tools (cleaver, spearhead, tongs) on rack facing -Y
    add_box(bm_steel, (0.14, 0.03, 0.26), (-0.36, 0.35, bench_h + 0.42))
    add_cylinder_between(bm_steel, (0.0, 0.35, bench_h + 0.24), (0.0, 0.35, bench_h + 0.54), 0.045, 0.008, segments=4)
    add_box(bm_iron, (0.05, 0.04, 0.30), (0.34, 0.35, bench_h + 0.42), (0.0, 0.10, 0.0))
    add_box(bm_iron, (0.05, 0.04, 0.30), (0.40, 0.35, bench_h + 0.42), (0.0, -0.10, 0.0))

    new_mesh_object(bpy, "SmithyTimber", bm_timber, mat_timber)
    new_mesh_object(bpy, "SmithyBeams", bm_beam, mat_beam)
    new_mesh_object(bpy, "SmithyAnvilIron", bm_iron, mat_iron)
    new_mesh_object(bpy, "SmithySteel", bm_steel, mat_steel)
    new_mesh_object(bpy, "SmithyHotIngot", bm_ingot, mat_ingot)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "mortar-pestle")
    if variant == "mortar-pestle":
        build_mortar_pestle(bpy)
    elif variant == "refining-forge":
        build_refining_forge(bpy)
    elif variant == "smithy":
        build_smithy(bpy)
    else:
        raise ValueError(f"Unknown stations_metal variant: {variant!r}")
