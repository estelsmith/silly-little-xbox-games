"""Procedural Blender generators for Night of the Shape town props & foliage.

Variants (via params["variant"]):
  - "kitchen-knife"  : Standalone gleaming chef's kitchen knife for first-person viewmodel
  - "street-lamp"    : Cast-iron suburban streetlamp with glowing sodium-amber globe
  - "autumn-tree"    : Gnarled October oak with burnt-orange & crimson foliage clusters
  - "hedge-row"      : Dense 4.0m suburban privet hedge wall
  - "jack-o-lantern" : Carved Halloween pumpkin with glowing candle core
  - "park-bench"     : Wood-slat and wrought-iron town square bench
  - "wooden-fence"   : Modular 3.0m dark-stained backyard privacy fence section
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
    roughness: float = 0.72,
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
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)), verts=tmp.verts
    )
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
    segments: int = 10,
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
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivisions, radius=radius)
    xform = (
        Matrix.Translation(Vector(loc))
        @ Euler(rot, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
    )
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def build_kitchen_knife(bpy: Any) -> None:
    """Chef's kitchen knife held at origin (grip center) with blade extending toward -Y."""
    mat_handle = make_material(bpy, "HandleWood", (0.10, 0.07, 0.05), roughness=0.62)
    mat_rivet = make_material(bpy, "HandleRivets", (0.72, 0.68, 0.56), roughness=0.25, metallic=0.85)
    mat_steel = make_material(bpy, "BladeSteel", (0.86, 0.89, 0.93), roughness=0.16, metallic=0.92)

    bm_handle = bmesh.new()
    add_box(bm_handle, (0.032, 0.16, 0.044), loc=(0.0, 0.04, 0.0), bevel=0.008)
    new_mesh_object(bpy, "ChefKnifeHandle", bm_handle, mat_handle)

    bm_rivet = bmesh.new()
    for ry in (-0.01, 0.04, 0.09):
        add_cylinder(bm_rivet, 0.006, 0.006, 0.036, segments=8, loc=(0.0, ry, 0.0), rot=(0.0, math.pi / 2, 0.0))
    new_mesh_object(bpy, "ChefKnifeRivets", bm_rivet, mat_rivet)

    bm_blade = bmesh.new()
    add_box(bm_blade, (0.022, 0.024, 0.058), loc=(0.0, -0.045, -0.004), bevel=0.003)
    # Tapered chef blade extending to y = -0.38
    v0l = bm_blade.verts.new((-0.006, -0.05, 0.024))
    v0r = bm_blade.verts.new((0.006, -0.05, 0.024))
    v0b = bm_blade.verts.new((0.0, -0.05, -0.048))
    v1l = bm_blade.verts.new((-0.005, -0.23, 0.024))
    v1r = bm_blade.verts.new((0.005, -0.23, 0.024))
    v1b = bm_blade.verts.new((0.0, -0.23, -0.030))
    vtip = bm_blade.verts.new((0.0, -0.40, 0.018))
    bm_blade.faces.new([v0l, v1l, v1r, v0r])
    bm_blade.faces.new([v0l, v0b, v1b, v1l])
    bm_blade.faces.new([v0r, v1r, v1b, v0b])
    bm_blade.faces.new([v0l, v0r, v0b])
    bm_blade.faces.new([v1l, vtip, v1r])
    bm_blade.faces.new([v1l, v1b, vtip])
    bm_blade.faces.new([v1r, vtip, v1b])
    new_mesh_object(bpy, "ChefKnifeBlade", bm_blade, mat_steel)


def build_street_lamp(bpy: Any) -> None:
    """Cast-iron streetlamp (~4.8m tall) with glowing sodium-amber lantern globe."""
    mat_iron = make_material(bpy, "WroughtIron", (0.09, 0.10, 0.12), roughness=0.52, metallic=0.72)
    mat_glow = make_material(
        bpy,
        "SodiumAmberGlobe",
        (1.0, 0.78, 0.36),
        roughness=0.18,
        emission=(1.0, 0.68, 0.22),
        emission_strength=3.6,
    )

    bm_iron = bmesh.new()
    # Fluted base pedestal
    add_cylinder(bm_iron, 0.24, 0.18, 0.36, segments=8, loc=(0.0, 0.0, 0.18))
    add_cylinder(bm_iron, 0.16, 0.10, 0.70, segments=8, loc=(0.0, 0.0, 0.68))
    # Main post
    add_cylinder(bm_iron, 0.075, 0.055, 3.10, segments=8, loc=(0.0, 0.0, 2.55))
    # Crossbar & lantern frame
    add_box(bm_iron, (0.58, 0.05, 0.05), loc=(0.0, 0.0, 3.85))
    add_cylinder(bm_iron, 0.12, 0.22, 0.16, segments=6, loc=(0.0, 0.0, 4.14))
    # Lantern cap + finial
    add_cylinder(bm_iron, 0.28, 0.04, 0.26, segments=6, loc=(0.0, 0.0, 4.65))
    add_cylinder(bm_iron, 0.03, 0.01, 0.16, segments=6, loc=(0.0, 0.0, 4.82))
    # Vertical lantern ribs
    for i in range(4):
        ang = i * (math.pi / 2) + math.pi / 4
        rx = math.cos(ang) * 0.19
        ry = math.sin(ang) * 0.19
        add_box(bm_iron, (0.03, 0.03, 0.38), loc=(rx, ry, 4.38))
    new_mesh_object(bpy, "LampIron", bm_iron, mat_iron)

    bm_glow = bmesh.new()
    add_cylinder(bm_glow, 0.14, 0.18, 0.36, segments=6, loc=(0.0, 0.0, 4.38))
    new_mesh_object(bpy, "LampGlobe", bm_glow, mat_glow)


def build_autumn_tree(bpy: Any) -> None:
    """Gnarled October oak (~6.8m) with dark bark and burnt-orange/crimson canopy."""
    mat_bark = make_material(bpy, "DarkBark", (0.15, 0.11, 0.09), roughness=0.92)
    mat_orange = make_material(bpy, "AutumnOrange", (0.64, 0.27, 0.09), roughness=0.84)
    mat_crimson = make_material(bpy, "AutumnCrimson", (0.44, 0.13, 0.10), roughness=0.86)
    mat_ochre = make_material(bpy, "AutumnOchre", (0.68, 0.42, 0.12), roughness=0.84)

    bm_bark = bmesh.new()
    # Flared roots + trunk
    add_cylinder(bm_bark, 0.48, 0.28, 1.2, segments=7, loc=(0.0, 0.0, 0.6))
    add_cylinder(bm_bark, 0.28, 0.20, 2.4, segments=7, loc=(0.05, 0.0, 2.3), rot=(0.04, -0.05, 0.0))
    # Major limbs
    add_cylinder(bm_bark, 0.16, 0.08, 2.1, segments=6, loc=(-0.65, 0.25, 3.9), rot=(0.22, -0.58, 0.0))
    add_cylinder(bm_bark, 0.16, 0.08, 2.2, segments=6, loc=(0.70, -0.20, 4.0), rot=(-0.18, 0.56, 0.0))
    add_cylinder(bm_bark, 0.14, 0.07, 1.9, segments=6, loc=(0.08, 0.72, 4.1), rot=(-0.62, 0.08, 0.0))
    add_cylinder(bm_bark, 0.13, 0.07, 1.8, segments=6, loc=(-0.10, -0.68, 3.85), rot=(0.55, -0.10, 0.0))
    new_mesh_object(bpy, "TreeTrunk", bm_bark, mat_bark)

    bm_org = bmesh.new()
    add_icosphere(bm_org, 1.35, subdivisions=2, loc=(0.0, 0.0, 5.45), scale=(1.15, 1.05, 0.85))
    add_icosphere(bm_org, 1.05, subdivisions=2, loc=(-1.35, 0.35, 4.75), scale=(1.05, 0.95, 0.80))
    add_icosphere(bm_org, 1.00, subdivisions=2, loc=(1.35, -0.45, 4.80), scale=(1.0, 1.05, 0.82))
    new_mesh_object(bpy, "FoliageOrange", bm_org, mat_orange)

    bm_crim = bmesh.new()
    add_icosphere(bm_crim, 1.05, subdivisions=2, loc=(0.25, 1.15, 4.95), scale=(1.05, 0.95, 0.82))
    add_icosphere(bm_crim, 0.95, subdivisions=2, loc=(-0.55, -1.10, 4.55), scale=(1.0, 1.0, 0.78))
    new_mesh_object(bpy, "FoliageCrimson", bm_crim, mat_crimson)

    bm_och = bmesh.new()
    add_icosphere(bm_och, 0.88, subdivisions=2, loc=(0.85, 0.65, 5.65), scale=(1.0, 0.95, 0.75))
    add_icosphere(bm_och, 0.82, subdivisions=2, loc=(-0.95, -0.25, 5.55), scale=(0.95, 1.0, 0.75))
    new_mesh_object(bpy, "FoliageOchre", bm_och, mat_ochre)


def build_hedge_row(bpy: Any) -> None:
    """Dense 4.0m suburban privet hedge (4.0m x 1.15m x 1.75m)."""
    mat_dark = make_material(bpy, "HedgeDark", (0.10, 0.21, 0.12), roughness=0.90)
    mat_mid = make_material(bpy, "HedgeMid", (0.14, 0.27, 0.14), roughness=0.88)

    bm_base = bmesh.new()
    add_box(bm_base, (3.92, 1.06, 1.62), loc=(0.0, 0.0, 0.81), bevel=0.14)
    new_mesh_object(bpy, "HedgeCore", bm_base, mat_dark)

    bm_tufts = bmesh.new()
    for i, x in enumerate((-1.55, -0.78, 0.0, 0.78, 1.55)):
        z_jit = 0.06 if i % 2 == 0 else -0.04
        y_jit = 0.10 if i % 2 == 0 else -0.10
        add_icosphere(bm_tufts, 0.56, subdivisions=1, loc=(x, y_jit, 1.42 + z_jit), scale=(1.05, 0.95, 0.70))
        add_icosphere(bm_tufts, 0.48, subdivisions=1, loc=(x + 0.15, -y_jit * 1.4, 0.85), scale=(0.95, 0.90, 0.95))
    new_mesh_object(bpy, "HedgeTufts", bm_tufts, mat_mid)


def build_jack_o_lantern(bpy: Any) -> None:
    """Carved Halloween pumpkin with ribbed orange shell & glowing candle eyes/grin."""
    mat_orange = make_material(bpy, "PumpkinShell", (0.86, 0.36, 0.06), roughness=0.68)
    mat_stem = make_material(bpy, "PumpkinStem", (0.16, 0.28, 0.10), roughness=0.82)
    mat_glow = make_material(
        bpy,
        "CandleGlow",
        (1.0, 0.82, 0.28),
        roughness=0.2,
        emission=(1.0, 0.66, 0.12),
        emission_strength=4.0,
    )

    bm_shell = bmesh.new()
    for i in range(8):
        ang = i * (2 * math.pi / 8)
        rx = math.cos(ang) * 0.075
        ry = math.sin(ang) * 0.075
        add_icosphere(bm_shell, 0.165, subdivisions=2, loc=(rx, ry, 0.18), scale=(0.88, 0.88, 1.02))
    new_mesh_object(bpy, "PumpkinBody", bm_shell, mat_orange)

    bm_stem = bmesh.new()
    add_cylinder(bm_stem, 0.036, 0.022, 0.11, segments=6, loc=(0.01, 0.0, 0.37), rot=(0.15, 0.22, 0.0))
    new_mesh_object(bpy, "PumpkinStem", bm_stem, mat_stem)

    # Glowing eyes, nose & jagged grin nestled flush into front curve (-Y)
    bm_glow = bmesh.new()
    add_box(bm_glow, (0.052, 0.05, 0.044), loc=(-0.068, -0.188, 0.222), rot=(0.0, 0.24, 0.28))
    add_box(bm_glow, (0.052, 0.05, 0.044), loc=(0.068, -0.188, 0.222), rot=(0.0, -0.24, -0.28))
    add_box(bm_glow, (0.032, 0.05, 0.032), loc=(0.0, -0.198, 0.175))
    add_box(bm_glow, (0.125, 0.05, 0.028), loc=(0.0, -0.192, 0.122))
    add_box(bm_glow, (0.044, 0.05, 0.032), loc=(-0.075, -0.174, 0.136), rot=(0.0, -0.32, 0.35))
    add_box(bm_glow, (0.044, 0.05, 0.032), loc=(0.075, -0.174, 0.136), rot=(0.0, 0.32, -0.35))
    new_mesh_object(bpy, "PumpkinFaceGlow", bm_glow, mat_glow)


def build_park_bench(bpy: Any) -> None:
    """Weathered wood & cast-iron park bench (~1.8m wide)."""
    mat_wood = make_material(bpy, "BenchTimber", (0.28, 0.19, 0.12), roughness=0.84)
    mat_iron = make_material(bpy, "BenchIron", (0.10, 0.11, 0.13), roughness=0.55, metallic=0.68)

    bm_wood = bmesh.new()
    for sy in (-0.18, -0.02, 0.14):
        add_box(bm_wood, (1.80, 0.13, 0.045), loc=(0.0, sy, 0.46), bevel=0.006)
    for bz in (0.64, 0.80, 0.94):
        add_box(bm_wood, (1.80, 0.045, 0.12), loc=(0.0, 0.24, bz), rot=(-0.14, 0.0, 0.0), bevel=0.006)
    new_mesh_object(bpy, "BenchSlats", bm_wood, mat_wood)

    bm_iron = bmesh.new()
    for lx in (-0.74, 0.74):
        add_box(bm_iron, (0.07, 0.07, 0.45), loc=(lx, -0.18, 0.225))
        add_box(bm_iron, (0.07, 0.07, 0.96), loc=(lx, 0.22, 0.48))
        add_box(bm_iron, (0.07, 0.50, 0.07), loc=(lx, 0.02, 0.42))
        add_box(bm_iron, (0.07, 0.44, 0.05), loc=(lx, 0.01, 0.62))
    new_mesh_object(bpy, "BenchFrame", bm_iron, mat_iron)


def build_wooden_fence(bpy: Any) -> None:
    """Modular 3.0m dark-stained backyard wooden privacy fence section (1.68m tall)."""
    mat_wood = make_material(bpy, "FenceWood", (0.22, 0.17, 0.13), roughness=0.88)
    mat_post = make_material(bpy, "FencePost", (0.16, 0.12, 0.09), roughness=0.90)

    bm_posts = bmesh.new()
    for px in (-1.46, 1.46):
        add_box(bm_posts, (0.13, 0.13, 1.72), loc=(px, 0.0, 0.86), bevel=0.01)
    add_box(bm_posts, (2.92, 0.07, 0.09), loc=(0.0, 0.04, 0.36))
    add_box(bm_posts, (2.92, 0.07, 0.09), loc=(0.0, 0.04, 1.34))
    new_mesh_object(bpy, "FencePosts", bm_posts, mat_post)

    bm_planks = bmesh.new()
    num_planks = 14
    span = 2.76
    for i in range(num_planks):
        px = -span * 0.5 + (i + 0.5) * (span / num_planks)
        h_var = 1.62 + ((i * 7) % 3) * 0.025
        add_box(bm_planks, (0.175, 0.035, h_var), loc=(px, -0.02, h_var * 0.5))
    new_mesh_object(bpy, "FencePlanks", bm_planks, mat_wood)


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "kitchen-knife"))
    if variant == "kitchen-knife":
        build_kitchen_knife(bpy)
    elif variant == "street-lamp":
        build_street_lamp(bpy)
    elif variant == "autumn-tree":
        build_autumn_tree(bpy)
    elif variant == "hedge-row":
        build_hedge_row(bpy)
    elif variant == "jack-o-lantern":
        build_jack_o_lantern(bpy)
    elif variant == "park-bench":
        build_park_bench(bpy)
    elif variant == "wooden-fence":
        build_wooden_fence(bpy)
    else:
        raise ValueError(f"Unknown prop variant: {variant}")
