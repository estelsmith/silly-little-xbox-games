"""Procedural Blender generators for Night of the Shape town props & foliage.

Produces hybrid smooth/flat-shaded 1978 Halloween props, organic gnarled October trees,
sculpted privet hedges, ribbed glowing jack-o'-lanterns, fluted streetlamps, and a
contoured first-person chef's knife.

Variants (via params["variant"]):
  - "kitchen-knife"  : Standalone gleaming chef's kitchen knife for first-person viewmodel
  - "camp-machete"   : Heavy weathered camp machete for Jason's first-person viewmodel
  - "street-lamp"    : Ornate fluted cast-iron streetlamp with glowing sodium-amber globe
  - "autumn-tree"    : Gnarled October oak with flared roots, curved branches & layered canopy
  - "hedge-row"      : Dense 4.0m organic suburban privet hedge wall
  - "jack-o-lantern" : Sculpted 12-ribbed Halloween pumpkin with twisted stem & carved glowing face
  - "park-bench"     : Contoured wood-slat and curved wrought-iron scroll town square bench
  - "wooden-fence"   : Modular 3.0m dark-stained backyard privacy fence with pyramid-capped posts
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


def new_mesh_object(
    bpy: Any,
    name: str,
    bm: bmesh.types.BMesh,
    mat: Any,
    *,
    smooth: bool = True,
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
    bevel: float = 0.0,
    bevel_segments: int = 1,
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
            segments=bevel_segments,
            affect="EDGES",
            clamp_overlap=True,
        )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_cylinder(
    bm: bmesh.types.BMesh,
    radius1: float,
    radius2: float,
    depth: float,
    segments: int = 14,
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


def add_uv_sphere(
    bm: bmesh.types.BMesh,
    radius: float,
    *,
    segments: int = 14,
    rings: int = 10,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    organic_ripple: float = 0.0,
    seed: float = 0.0,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=segments, v_segments=rings, radius=radius)
    if organic_ripple > 0.0:
        for v in tmp.verts:
            d = v.co.normalized()
            bump = (
                math.sin(d.x * 4.2 + seed) * math.cos(d.y * 3.8 - seed * 0.7)
                + 0.55 * math.sin(d.z * 5.1 + seed * 1.3)
            )
            v.co *= 1.0 + organic_ripple * bump
    xform = (
        Matrix.Translation(Vector(loc))
        @ Euler(rot, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
    )
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_lofted_tube(
    bm: bmesh.types.BMesh,
    rings: list[tuple[float, float, float, float, float]],
    *,
    segments: int = 14,
    axis: str = "Z",
    cap_bottom: bool = True,
    cap_top: bool = True,
) -> None:
    """Loft a smooth organic tube along Z or Y through elliptical rings."""
    tmp = bmesh.new()
    vert_rings: list[list[Any]] = []
    for c0, c1, c2, r0, r1 in rings:
        ring_verts: list[Any] = []
        for i in range(segments):
            ang = (2.0 * math.pi * i) / segments
            ca, sa = math.cos(ang), math.sin(ang)
            if axis == "Y":
                # (cx, cy, cz, rx, rz)
                ring_verts.append(tmp.verts.new((c0 + ca * r0, c1, c2 + sa * r1)))
            else:
                # (cx, cy, cz, rx, ry)
                ring_verts.append(tmp.verts.new((c0 + ca * r0, c1 + sa * r1, c2)))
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


def build_kitchen_knife(bpy: Any) -> None:
    """Ergonomically contoured chef's kitchen knife at origin (grip center), blade extending toward -Y."""
    mat_handle = make_material(bpy, "HandleWood", (0.11, 0.07, 0.045), roughness=0.56)
    mat_rivet = make_material(bpy, "HandleRivets", (0.76, 0.70, 0.54), roughness=0.22, metallic=0.88)
    mat_steel = make_material(bpy, "BladeSteel", (0.87, 0.90, 0.94), roughness=0.14, metallic=0.94)

    # Smooth contoured walnut handle with subtle palm swell & flared pommel
    bm_handle = bmesh.new()
    add_lofted_tube(
        bm_handle,
        [
            (0.0, -0.042, -0.002, 0.014, 0.020),  # Bolster neck
            (0.0, -0.008, -0.001, 0.016, 0.021),  # Front finger grip
            (0.0, 0.036, 0.001, 0.018, 0.023),    # Ergonomic palm swell
            (0.0, 0.088, -0.002, 0.017, 0.022),   # Rear grip
            (0.0, 0.122, -0.008, 0.016, 0.025),   # Flared chef's pommel
            (0.0, 0.130, -0.010, 0.009, 0.014),   # Rounded butt cap
        ],
        segments=14,
        axis="Y",
    )
    new_mesh_object(bpy, "ChefKnifeHandle", bm_handle, mat_handle, smooth=True)

    # Three recessed gleaming brass handle rivets
    bm_rivet = bmesh.new()
    for ry, rz in ((-0.008, -0.001), (0.040, 0.001), (0.090, -0.003)):
        add_cylinder(
            bm_rivet, 0.0065, 0.0065, 0.038, segments=12, loc=(0.0, ry, rz), rot=(0.0, math.pi / 2, 0.0)
        )
    new_mesh_object(bpy, "ChefKnifeRivets", bm_rivet, mat_rivet, smooth=True)

    # Sculpted steel bolster, visible full tang spine & razor-sharp flat-shaded chef's blade
    bm_blade = bmesh.new()
    add_box(bm_blade, (0.024, 0.026, 0.056), loc=(0.0, -0.046, -0.004), bevel=0.005, bevel_segments=2)
    # Full tang steel strip gleaming along top & bottom of handle
    add_box(bm_blade, (0.006, 0.160, 0.046), loc=(0.0, 0.042, -0.001))
    # Tapered 10-inch chef blade extending cleanly to y = -0.40
    v0l = bm_blade.verts.new((-0.0065, -0.052, 0.024))
    v0r = bm_blade.verts.new((0.0065, -0.052, 0.024))
    v0b = bm_blade.verts.new((0.0, -0.052, -0.050))
    v1l = bm_blade.verts.new((-0.0052, -0.23, 0.024))
    v1r = bm_blade.verts.new((0.0052, -0.23, 0.024))
    v1b = bm_blade.verts.new((0.0, -0.23, -0.032))
    v2l = bm_blade.verts.new((-0.0032, -0.33, 0.022))
    v2r = bm_blade.verts.new((0.0032, -0.33, 0.022))
    v2b = bm_blade.verts.new((0.0, -0.33, -0.008))
    vtip = bm_blade.verts.new((0.0, -0.405, 0.018))
    bm_blade.faces.new([v0l, v1l, v1r, v0r])
    bm_blade.faces.new([v0l, v0b, v1b, v1l])
    bm_blade.faces.new([v0r, v1r, v1b, v0b])
    bm_blade.faces.new([v0l, v0r, v0b])
    bm_blade.faces.new([v1l, v2l, v2r, v1r])
    bm_blade.faces.new([v1l, v1b, v2b, v2l])
    bm_blade.faces.new([v1r, v2r, v2b, v1b])
    bm_blade.faces.new([v2l, vtip, v2r])
    bm_blade.faces.new([v2l, v2b, vtip])
    bm_blade.faces.new([v2r, vtip, v2b])
    new_mesh_object(bpy, "ChefKnifeBlade", bm_blade, mat_steel, smooth=False)


def build_camp_machete(bpy: Any) -> None:
    """Heavy weathered camp machete at origin (grip center) with broad blade extending toward -Y."""
    mat_handle = make_material(bpy, "MacheteGrip", (0.09, 0.08, 0.07), roughness=0.72)
    mat_rivet = make_material(bpy, "MacheteRivets", (0.68, 0.64, 0.56), roughness=0.28, metallic=0.85)
    mat_steel = make_material(bpy, "MacheteBladeSteel", (0.78, 0.81, 0.85), roughness=0.22, metallic=0.92)

    bm_handle = bmesh.new()
    add_lofted_tube(
        bm_handle,
        [
            (0.0, -0.044, -0.002, 0.015, 0.022),
            (0.0, -0.004, 0.000, 0.018, 0.024),
            (0.0, 0.044, 0.001, 0.019, 0.025),
            (0.0, 0.098, -0.003, 0.018, 0.024),
            (0.0, 0.134, -0.010, 0.017, 0.028),
            (0.0, 0.142, -0.012, 0.010, 0.016),
        ],
        segments=14,
        axis="Y",
    )
    new_mesh_object(bpy, "MacheteHandle", bm_handle, mat_handle, smooth=True)

    bm_rivet = bmesh.new()
    for ry, rz in ((-0.006, 0.0), (0.046, 0.001), (0.098, -0.004)):
        add_cylinder(
            bm_rivet, 0.007, 0.007, 0.040, segments=12, loc=(0.0, ry, rz), rot=(0.0, math.pi / 2, 0.0)
        )
    new_mesh_object(bpy, "MacheteRivets", bm_rivet, mat_rivet, smooth=True)

    bm_blade = bmesh.new()
    # Heavy steel finger-guard + full tang + broad flared camp machete blade extending to y = -0.45
    add_box(bm_blade, (0.036, 0.022, 0.072), loc=(0.0, -0.048, -0.006), bevel=0.004, bevel_segments=2)
    add_box(bm_blade, (0.007, 0.172, 0.050), loc=(0.0, 0.046, -0.001))
    v0l = bm_blade.verts.new((-0.0065, -0.054, 0.022))
    v0r = bm_blade.verts.new((0.0065, -0.054, 0.022))
    v0b = bm_blade.verts.new((0.0, -0.054, -0.038))
    v1l = bm_blade.verts.new((-0.0058, -0.25, 0.026))
    v1r = bm_blade.verts.new((0.0058, -0.25, 0.026))
    v1b = bm_blade.verts.new((0.0, -0.25, -0.048))
    v2l = bm_blade.verts.new((-0.0042, -0.37, 0.028))
    v2r = bm_blade.verts.new((0.0042, -0.37, 0.028))
    v2b = bm_blade.verts.new((0.0, -0.37, -0.054))
    vtip = bm_blade.verts.new((0.0, -0.455, 0.022))
    bm_blade.faces.new([v0l, v1l, v1r, v0r])
    bm_blade.faces.new([v0l, v0b, v1b, v1l])
    bm_blade.faces.new([v0r, v1r, v1b, v0b])
    bm_blade.faces.new([v0l, v0r, v0b])
    bm_blade.faces.new([v1l, v2l, v2r, v1r])
    bm_blade.faces.new([v1l, v1b, v2b, v2l])
    bm_blade.faces.new([v1r, v2r, v2b, v1b])
    bm_blade.faces.new([v2l, vtip, v2r])
    bm_blade.faces.new([v2l, v2b, vtip])
    bm_blade.faces.new([v2r, vtip, v2b])
    new_mesh_object(bpy, "MacheteBlade", bm_blade, mat_steel, smooth=False)


def build_hunting_knife(bpy: Any) -> None:
    """Classic Buck-style clip-point hunting knife at origin (grip center) extending toward -Y."""
    mat_handle = make_material(bpy, "HuntingGripBlack", (0.055, 0.058, 0.066), roughness=0.28)
    mat_spacer = make_material(bpy, "HuntingSpacer", (0.72, 0.74, 0.78), roughness=0.22, metallic=0.88)
    mat_steel = make_material(bpy, "HuntingBladeChrome", (0.89, 0.92, 0.96), roughness=0.11, metallic=0.96)

    # Glossy black contoured phenolic grip
    bm_handle = bmesh.new()
    add_lofted_tube(
        bm_handle,
        [
            (0.0, -0.036, -0.001, 0.013, 0.018),
            (0.0, 0.002, 0.000, 0.016, 0.021),
            (0.0, 0.044, 0.001, 0.017, 0.022),
            (0.0, 0.088, -0.001, 0.015, 0.020),
            (0.0, 0.112, -0.003, 0.016, 0.022),
        ],
        segments=14,
        axis="Y",
    )
    new_mesh_object(bpy, "HuntingHandle", bm_handle, mat_handle, smooth=True)

    # Signature silver spacer rings + gleaming sculpted chrome pommel butt cap
    bm_pommel = bmesh.new()
    for py in (-0.030, 0.106):
        add_lofted_tube(
            bm_pommel,
            [
                (0.0, py - 0.004, -0.001, 0.016, 0.022),
                (0.0, py + 0.004, -0.001, 0.016, 0.022),
            ],
            segments=14,
            axis="Y",
        )
    add_lofted_tube(
        bm_pommel,
        [
            (0.0, 0.112, -0.003, 0.016, 0.022),
            (0.0, 0.134, -0.007, 0.017, 0.026),
            (0.0, 0.144, -0.009, 0.010, 0.016),
        ],
        segments=14,
        axis="Y",
    )
    new_mesh_object(bpy, "HuntingPommel", bm_pommel, mat_spacer, smooth=True)

    # Curved silver double crossguard + slender gleaming clip-point Bowie blade to y = -0.43
    bm_blade = bmesh.new()
    add_box(bm_blade, (0.028, 0.018, 0.082), loc=(0.0, -0.044, -0.004), bevel=0.004, bevel_segments=2)
    # Clip-point blade with distinct concave spine clip & upturned point
    v0l = bm_blade.verts.new((-0.0055, -0.052, 0.019))
    v0r = bm_blade.verts.new((0.0055, -0.052, 0.019))
    v0b = bm_blade.verts.new((0.0, -0.052, -0.032))
    v1l = bm_blade.verts.new((-0.0048, -0.255, 0.021))
    v1r = bm_blade.verts.new((0.0048, -0.255, 0.021))
    v1b = bm_blade.verts.new((0.0, -0.255, -0.030))
    # Concave clip-point dip along upper spine
    v2l = bm_blade.verts.new((-0.0032, -0.345, 0.009))
    v2r = bm_blade.verts.new((0.0032, -0.345, 0.009))
    v2b = bm_blade.verts.new((0.0, -0.345, -0.016))
    # Swept upturned needle tip
    vtip = bm_blade.verts.new((0.0, -0.430, 0.022))
    bm_blade.faces.new([v0l, v1l, v1r, v0r])
    bm_blade.faces.new([v0l, v0b, v1b, v1l])
    bm_blade.faces.new([v0r, v1r, v1b, v0b])
    bm_blade.faces.new([v0l, v0r, v0b])
    bm_blade.faces.new([v1l, v2l, v2r, v1r])
    bm_blade.faces.new([v1l, v1b, v2b, v2l])
    bm_blade.faces.new([v1r, v2r, v2b, v1b])
    bm_blade.faces.new([v2l, vtip, v2r])
    bm_blade.faces.new([v2l, v2b, vtip])
    bm_blade.faces.new([v2r, vtip, v2b])
    new_mesh_object(bpy, "HuntingKnifeBlade", bm_blade, mat_steel, smooth=False)


def build_street_lamp(bpy: Any) -> None:
    """Ornate cast-iron suburban streetlamp (~4.8m tall) with fluted base, scroll arms & glowing globe."""
    mat_iron = make_material(bpy, "WroughtIron", (0.09, 0.10, 0.12), roughness=0.46, metallic=0.76)
    mat_glow = make_material(
        bpy,
        "SodiumAmberGlobe",
        (1.0, 0.78, 0.36),
        roughness=0.18,
        emission=(1.0, 0.68, 0.22),
        emission_strength=3.6,
    )

    bm_iron = bmesh.new()
    # Smooth turned Victorian cast-iron pedestal & tapered post
    add_lofted_tube(
        bm_iron,
        [
            (0.0, 0.0, 0.00, 0.26, 0.26),
            (0.0, 0.0, 0.14, 0.25, 0.25),
            (0.0, 0.0, 0.24, 0.20, 0.20),
            (0.0, 0.0, 0.42, 0.18, 0.18),
            (0.0, 0.0, 0.56, 0.13, 0.13),
            (0.0, 0.0, 1.05, 0.095, 0.095),
            (0.0, 0.0, 1.12, 0.115, 0.115),  # Molded collar ring
            (0.0, 0.0, 1.18, 0.082, 0.082),
            (0.0, 0.0, 3.85, 0.056, 0.056),
            (0.0, 0.0, 3.96, 0.085, 0.085),  # Upper capital collar
            (0.0, 0.0, 4.10, 0.14, 0.14),
            (0.0, 0.0, 4.18, 0.22, 0.22),    # Lantern cup base
        ],
        segments=14,
    )
    # Ladder rest crossbar with spherical end finials + clean V-support brackets
    add_cylinder(bm_iron, 0.022, 0.022, 0.66, segments=10, loc=(0.0, 0.0, 3.74), rot=(0.0, math.pi / 2, 0.0))
    for sx in (-0.34, 0.34):
        add_uv_sphere(bm_iron, 0.036, segments=10, rings=8, loc=(sx, 0.0, 3.74))
        add_box(
            bm_iron,
            (0.024, 0.024, 0.28),
            loc=(sx * 0.42, 0.0, 3.63),
            rot=(0.0, 0.62 if sx > 0 else -0.62, 0.0),
        )
    # Hexagonal lantern cage ribs
    for i in range(6):
        ang = i * (math.pi / 3)
        rx = math.cos(ang) * 0.205
        ry = math.sin(ang) * 0.205
        add_cylinder(bm_iron, 0.015, 0.014, 0.42, segments=6, loc=(rx, ry, 4.38))
    # Layered lantern pagoda hood + spire finial
    add_cylinder(bm_iron, 0.27, 0.23, 0.06, segments=12, loc=(0.0, 0.0, 4.59))
    add_cylinder(bm_iron, 0.24, 0.06, 0.22, segments=12, loc=(0.0, 0.0, 4.72))
    add_uv_sphere(bm_iron, 0.042, segments=10, rings=8, loc=(0.0, 0.0, 4.85))
    add_cylinder(bm_iron, 0.022, 0.006, 0.15, segments=8, loc=(0.0, 0.0, 4.94))
    new_mesh_object(bpy, "LampIron", bm_iron, mat_iron, smooth=True)

    # Warm glowing sodium-amber glass lantern globe
    bm_glow = bmesh.new()
    add_lofted_tube(
        bm_glow,
        [
            (0.0, 0.0, 4.18, 0.13, 0.13),
            (0.0, 0.0, 4.34, 0.175, 0.175),
            (0.0, 0.0, 4.52, 0.185, 0.185),
            (0.0, 0.0, 4.58, 0.15, 0.15),
        ],
        segments=14,
    )
    new_mesh_object(bpy, "LampGlobe", bm_glow, mat_glow, smooth=True)


def build_autumn_tree(bpy: Any) -> None:
    """Gnarled October oak (~6.8m) with organic flared roots, curved branches & lush layered canopy."""
    mat_bark = make_material(bpy, "DarkBark", (0.15, 0.11, 0.085), roughness=0.92)
    mat_orange = make_material(bpy, "AutumnOrange", (0.64, 0.27, 0.09), roughness=0.84)
    mat_crimson = make_material(bpy, "AutumnCrimson", (0.44, 0.12, 0.09), roughness=0.86)
    mat_ochre = make_material(bpy, "AutumnOchre", (0.68, 0.42, 0.12), roughness=0.84)

    bm_bark = bmesh.new()
    # Organic curved trunk with flared root buttresses
    add_lofted_tube(
        bm_bark,
        [
            (0.00, 0.00, 0.00, 0.50, 0.48),
            (0.02, -0.02, 0.45, 0.34, 0.32),
            (0.05, -0.03, 1.35, 0.26, 0.25),
            (0.08, 0.02, 2.35, 0.22, 0.21),
            (0.04, 0.05, 3.25, 0.18, 0.18),
            (0.00, 0.02, 4.20, 0.12, 0.12),
        ],
        segments=12,
    )
    # Four flared buttress root toes gripping the autumn lawn
    for i in range(4):
        ang = i * (math.pi / 2) + 0.35
        dx, dy = math.cos(ang), math.sin(ang)
        add_lofted_tube(
            bm_bark,
            [
                (dx * 0.62, dy * 0.62, 0.00, 0.12, 0.12),
                (dx * 0.38, dy * 0.38, 0.26, 0.16, 0.16),
                (dx * 0.16, dy * 0.16, 0.72, 0.15, 0.15),
            ],
            segments=8,
        )
    # Sweeping curved oak limbs reaching into the foliage crown
    for bx, by, bz_start, bz_end in (
        (-1.25, 0.40, 2.95, 4.55),
        (1.30, -0.35, 3.05, 4.65),
        (0.25, 1.15, 3.20, 4.80),
        (-0.35, -1.05, 2.85, 4.45),
        (0.75, 0.70, 3.55, 5.25),
    ):
        add_lofted_tube(
            bm_bark,
            [
                (0.04, 0.02, bz_start, 0.15, 0.15),
                (bx * 0.48, by * 0.48, (bz_start + bz_end) * 0.5, 0.11, 0.11),
                (bx, by, bz_end, 0.065, 0.065),
            ],
            segments=8,
        )
    new_mesh_object(bpy, "TreeTrunk", bm_bark, mat_bark, smooth=True)

    # Lush layered organic autumn canopy (smooth rippled spheres, zero spiky facet look!)
    bm_org = bmesh.new()
    for lx, ly, lz, rad, sc, sd in (
        (0.0, 0.0, 5.55, 1.25, (1.18, 1.08, 0.82), 1.1),
        (-1.32, 0.35, 4.78, 1.02, (1.08, 0.96, 0.78), 2.3),
        (1.32, -0.42, 4.86, 0.98, (1.02, 1.06, 0.80), 3.7),
        (-0.55, 0.85, 5.25, 0.90, (1.05, 0.98, 0.78), 4.9),
        (0.45, -0.95, 5.10, 0.88, (1.00, 1.04, 0.76), 5.6),
    ):
        add_uv_sphere(
            bm_org, rad, segments=14, rings=10, loc=(lx, ly, lz), scale=sc, organic_ripple=0.075, seed=sd
        )
    new_mesh_object(bpy, "FoliageOrange", bm_org, mat_orange, smooth=True)

    bm_crim = bmesh.new()
    for lx, ly, lz, rad, sc, sd in (
        (0.28, 1.18, 4.95, 1.02, (1.06, 0.96, 0.80), 6.2),
        (-0.58, -1.12, 4.58, 0.94, (1.02, 1.00, 0.78), 7.4),
        (-1.15, -0.58, 5.15, 0.82, (0.98, 1.02, 0.76), 8.1),
        (1.05, 0.55, 4.65, 0.84, (1.02, 0.96, 0.76), 9.3),
    ):
        add_uv_sphere(
            bm_crim, rad, segments=14, rings=10, loc=(lx, ly, lz), scale=sc, organic_ripple=0.08, seed=sd
        )
    new_mesh_object(bpy, "FoliageCrimson", bm_crim, mat_crimson, smooth=True)

    bm_och = bmesh.new()
    for lx, ly, lz, rad, sc, sd in (
        (0.82, 0.62, 5.72, 0.88, (1.02, 0.95, 0.74), 10.5),
        (-0.92, -0.22, 5.62, 0.82, (0.96, 1.02, 0.74), 11.8),
        (0.05, 0.15, 6.18, 0.76, (1.12, 1.05, 0.68), 12.9),
    ):
        add_uv_sphere(
            bm_och, rad, segments=14, rings=10, loc=(lx, ly, lz), scale=sc, organic_ripple=0.075, seed=sd
        )
    new_mesh_object(bpy, "FoliageOchre", bm_och, mat_ochre, smooth=True)


def build_hedge_row(bpy: Any) -> None:
    """Dense 4.0m sculpted suburban privet hedge (4.0m x 1.15m x 1.75m hiding footprint)."""
    mat_dark = make_material(bpy, "HedgeDark", (0.09, 0.19, 0.11), roughness=0.90)
    mat_mid = make_material(bpy, "HedgeMid", (0.14, 0.26, 0.13), roughness=0.88)
    mat_olive = make_material(bpy, "HedgeHighlight", (0.18, 0.30, 0.14), roughness=0.86)
    mat_stem = make_material(bpy, "HedgeStem", (0.16, 0.12, 0.08), roughness=0.92)

    # Subtle woody base stems tucked underneath the dense shrub skirt
    bm_stem = bmesh.new()
    for sx in (-1.35, -0.45, 0.45, 1.35):
        add_cylinder(bm_stem, 0.07, 0.05, 0.40, segments=8, loc=(sx, 0.0, 0.20))
    new_mesh_object(bpy, "HedgeStems", bm_stem, mat_stem, smooth=True)

    # Softly rounded dark inner foliage core tucked cleanly inside lush outer clusters
    bm_base = bmesh.new()
    add_box(bm_base, (3.48, 0.78, 1.24), loc=(0.0, 0.0, 0.88), bevel=0.26, bevel_segments=2)
    new_mesh_object(bpy, "HedgeCore", bm_base, mat_dark, smooth=True)

    # Overlapping smooth rippled privet shrub clusters along length, lower skirt, sides & crown
    bm_mid = bmesh.new()
    for i, x in enumerate((-1.60, -0.96, -0.32, 0.32, 0.96, 1.60)):
        y_off = 0.14 if i % 2 == 0 else -0.14
        z_off = 0.05 if i % 2 == 0 else -0.04
        add_uv_sphere(
            bm_mid,
            0.52,
            segments=12,
            rings=8,
            loc=(x, y_off, 1.30 + z_off),
            scale=(1.08, 0.96, 0.78),
            organic_ripple=0.07,
            seed=i * 1.9,
        )
        add_uv_sphere(
            bm_mid,
            0.50,
            segments=12,
            rings=8,
            loc=(x, -y_off * 1.05, 0.72),
            scale=(1.08, 0.94, 0.96),
            organic_ripple=0.07,
            seed=i * 2.7 + 4.0,
        )
        add_uv_sphere(
            bm_mid,
            0.44,
            segments=10,
            rings=8,
            loc=(x, y_off * 0.9, 0.56),
            scale=(1.12, 0.92, 0.82),
            organic_ripple=0.06,
            seed=i * 1.4 + 7.5,
        )
    new_mesh_object(bpy, "HedgeTufts", bm_mid, mat_mid, smooth=True)

    bm_hi = bmesh.new()
    for i, x in enumerate((-1.28, -0.42, 0.46, 1.28)):
        add_uv_sphere(
            bm_hi,
            0.42,
            segments=10,
            rings=8,
            loc=(x, -0.08 if i % 2 == 0 else 0.08, 1.48),
            scale=(1.12, 0.92, 0.66),
            organic_ripple=0.06,
            seed=i * 3.1 + 9.0,
        )
    new_mesh_object(bpy, "HedgeCrown", bm_hi, mat_olive, smooth=True)


def build_jack_o_lantern(bpy: Any) -> None:
    """Smooth 12-ribbed Halloween pumpkin with twisted gnarled stem & carved glowing grin."""
    mat_orange = make_material(bpy, "PumpkinShell", (0.86, 0.35, 0.05), roughness=0.62)
    mat_stem = make_material(bpy, "PumpkinStem", (0.16, 0.27, 0.09), roughness=0.84)
    mat_glow = make_material(
        bpy,
        "CandleGlow",
        (1.0, 0.84, 0.28),
        roughness=0.18,
        emission=(1.0, 0.68, 0.12),
        emission_strength=4.2,
    )

    # Continuous sculpted 12-ribbed pumpkin gourd (zero faceted icosphere look!)
    bm_shell = bmesh.new()
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=36, v_segments=18, radius=1.0)
    for v in tmp.verts:
        nx, ny, nz = v.co.x, v.co.y, v.co.z
        theta = math.atan2(ny, nx)
        horiz = math.hypot(nx, ny)
        # 12 realistic gourd ribs bulging between creases
        rib = 1.0 + 0.085 * abs(math.cos(6.0 * theta)) * (horiz**0.7)
        # Sunken top stem dimple & flat seated base
        z_scale = 0.86
        z = nz * 0.195 * z_scale
        if nz > 0.62:
            dimple = ((nz - 0.62) / 0.38) ** 2
            z -= 0.036 * dimple
        elif nz < -0.78:
            z = -0.78 * 0.195 * z_scale + (z + 0.78 * 0.195 * z_scale) * 0.35
        r_xy = 0.215 * rib
        v.co.x = nx * r_xy
        v.co.y = ny * r_xy
        v.co.z = z + 0.165
    merge_tmp(bm_shell, tmp)
    new_mesh_object(bpy, "PumpkinBody", bm_shell, mat_orange, smooth=True)

    # Organically curved gnarled stem sprouting from top dimple
    bm_stem = bmesh.new()
    add_lofted_tube(
        bm_stem,
        [
            (0.000, 0.000, 0.295, 0.048, 0.046),
            (0.005, 0.004, 0.335, 0.030, 0.028),
            (0.022, 0.012, 0.380, 0.022, 0.020),
            (0.046, 0.016, 0.415, 0.015, 0.014),
        ],
        segments=8,
    )
    new_mesh_object(bpy, "PumpkinStem", bm_stem, mat_stem, smooth=True)

    # Crisp glowing triangular eyes, nose & jagged toothy grin nestled flush into front curve (-Y)
    bm_glow = bmesh.new()
    # Triangular eyes (3-sided prisms tucked right against the curved ribs)
    for sx in (-1.0, 1.0):
        add_cylinder(
            bm_glow,
            0.038,
            0.038,
            0.042,
            segments=3,
            loc=(sx * 0.068, -0.189, 0.206),
            rot=(math.pi / 2, 0.0, sx * 0.32),
        )
    # Triangular nose
    add_cylinder(
        bm_glow,
        0.026,
        0.026,
        0.044,
        segments=3,
        loc=(0.0, -0.218, 0.158),
        rot=(math.pi / 2, 0.0, 0.0),
    )
    # Curved toothy Halloween grin following the pumpkin shell curvature
    add_box(bm_glow, (0.120, 0.040, 0.026), loc=(0.0, -0.196, 0.106))
    add_box(bm_glow, (0.046, 0.040, 0.030), loc=(-0.075, -0.178, 0.122), rot=(0.0, -0.34, 0.42))
    add_box(bm_glow, (0.046, 0.040, 0.030), loc=(0.075, -0.178, 0.122), rot=(0.0, 0.34, -0.42))
    new_mesh_object(bpy, "PumpkinFaceGlow", bm_glow, mat_glow, smooth=False)


def build_park_bench(bpy: Any) -> None:
    """Weathered contoured wood-slat & curved wrought-iron scroll park bench (~1.8m wide)."""
    mat_wood = make_material(bpy, "BenchTimber", (0.28, 0.19, 0.12), roughness=0.82)
    mat_iron = make_material(bpy, "BenchIron", (0.10, 0.11, 0.13), roughness=0.48, metallic=0.72)

    bm_wood = bmesh.new()
    # Gently contoured 4-slat seat & 3-slat reclined backrest
    for sy, sz, rx in (
        (-0.20, 0.445, 0.08),
        (-0.07, 0.455, 0.02),
        (0.06, 0.450, -0.04),
        (0.18, 0.460, -0.10),
    ):
        add_box(bm_wood, (1.84, 0.105, 0.038), loc=(0.0, sy, sz), rot=(rx, 0.0, 0.0), bevel=0.008)
    for by, bz in ((0.22, 0.62), (0.245, 0.77), (0.27, 0.92)):
        add_box(bm_wood, (1.84, 0.038, 0.115), loc=(0.0, by, bz), rot=(-0.16, 0.0, 0.0), bevel=0.008)
    new_mesh_object(bpy, "BenchSlats", bm_wood, mat_wood, smooth=False)

    bm_iron = bmesh.new()
    # Curved cast-iron end frames, scroll armrests & center reinforcement strap
    for lx in (-0.74, 0.74):
        # Front & rear curved legs with foot pads
        add_box(bm_iron, (0.06, 0.06, 0.46), loc=(lx, -0.18, 0.23), rot=(0.08, 0.0, 0.0), bevel=0.008)
        add_box(bm_iron, (0.06, 0.06, 0.98), loc=(lx, 0.21, 0.49), rot=(-0.12, 0.0, 0.0), bevel=0.008)
        add_box(bm_iron, (0.09, 0.11, 0.03), loc=(lx, -0.20, 0.015))
        add_box(bm_iron, (0.09, 0.11, 0.03), loc=(lx, 0.16, 0.015))
        # Seat cross support & diagonal brace
        add_box(bm_iron, (0.055, 0.48, 0.055), loc=(lx, 0.01, 0.41), bevel=0.008)
        add_box(bm_iron, (0.04, 0.36, 0.04), loc=(lx, 0.01, 0.24), rot=(0.45, 0.0, 0.0))
        # Rolled armrest bar & front scroll volute
        add_box(bm_iron, (0.06, 0.44, 0.045), loc=(lx, 0.02, 0.64), bevel=0.010)
        add_box(bm_iron, (0.05, 0.05, 0.24), loc=(lx, -0.18, 0.52), bevel=0.008)
        add_cylinder(bm_iron, 0.048, 0.048, 0.06, segments=12, loc=(lx, -0.20, 0.62), rot=(0.0, math.pi / 2, 0.0))
    # Center under-seat iron tie strap
    add_box(bm_iron, (0.04, 0.44, 0.035), loc=(0.0, 0.01, 0.42))
    add_box(bm_iron, (0.04, 0.035, 0.46), loc=(0.0, 0.23, 0.72), rot=(-0.16, 0.0, 0.0))
    new_mesh_object(bpy, "BenchFrame", bm_iron, mat_iron, smooth=False)


def build_wooden_fence(bpy: Any) -> None:
    """Modular 3.0m dark-stained backyard wooden privacy fence section (1.68m tall)."""
    mat_wood = make_material(bpy, "FenceWood", (0.22, 0.17, 0.13), roughness=0.88)
    mat_post = make_material(bpy, "FencePost", (0.15, 0.11, 0.085), roughness=0.90)

    bm_posts = bmesh.new()
    for px in (-1.46, 1.46):
        add_box(bm_posts, (0.13, 0.13, 1.72), loc=(px, 0.0, 0.86), bevel=0.010)
        # Beveled pyramid finial post cap
        add_box(bm_posts, (0.17, 0.17, 0.05), loc=(px, 0.0, 1.73), bevel=0.008)
        add_cylinder(bm_posts, 0.105, 0.015, 0.07, segments=4, loc=(px, 0.0, 1.785), rot=(0.0, 0.0, math.pi / 4))
    add_box(bm_posts, (2.92, 0.07, 0.095), loc=(0.0, 0.04, 0.36), bevel=0.006)
    add_box(bm_posts, (2.92, 0.07, 0.095), loc=(0.0, 0.04, 1.36), bevel=0.006)
    new_mesh_object(bpy, "FencePosts", bm_posts, mat_post, smooth=False)

    bm_planks = bmesh.new()
    num_planks = 14
    span = 2.76
    for i in range(num_planks):
        px = -span * 0.5 + (i + 0.5) * (span / num_planks)
        h_var = 1.62 + ((i * 7) % 3) * 0.028
        tilt = (((i * 5) % 3) - 1) * 0.012
        add_box(
            bm_planks,
            (0.175, 0.036, h_var),
            loc=(px, -0.02, h_var * 0.5),
            rot=(0.0, tilt, 0.0),
            bevel=0.006,
        )
    new_mesh_object(bpy, "FencePlanks", bm_planks, mat_wood, smooth=False)


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "kitchen-knife"))
    if variant == "kitchen-knife":
        build_kitchen_knife(bpy)
    elif variant == "camp-machete":
        build_camp_machete(bpy)
    elif variant == "hunting-knife":
        build_hunting_knife(bpy)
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
