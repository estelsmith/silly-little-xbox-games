"""Procedural Blender generators for the 3 underground utility pipes.

Variants (via params["variant"]):
  - "pipe-fiber" : Safety-orange fiber optic conduit with corrugated sleeves & dark couplers
  - "pipe-water" : Cast-iron blue sprinkler water main with bolted flanges & red shutoff valve wheel
  - "pipe-trunk" : High-vis yellow unmarked 811 trunk line with black hazard bands & junction box

Coordinate convention:
  - Pipe runs 8.5m along Blender X (-4.25 to +4.25), centered on origin (pivot="center").
  - In Babylon: axis="x" uses rotation.y = 0; axis="z" uses rotation.y = Math.PI / 2.
"""

from __future__ import annotations

import math
from typing import Any

import bmesh
from mathutils import Euler, Matrix, Vector

PIPE_LENGTH = 8.5


def make_material(
    bpy: Any,
    name: str,
    color: tuple[float, float, float],
    *,
    roughness: float = 0.50,
    metallic: float = 0.15,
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


def build_pipe_fiber(bpy: Any) -> None:
    orange_mat = make_material(
        bpy,
        "FiberOrange",
        (0.96, 0.44, 0.10),
        roughness=0.45,
        emission=(0.24, 0.10, 0.02),
        emission_strength=0.4,
    )
    coupler_mat = make_material(bpy, "FiberCouplerDark", (0.16, 0.18, 0.22), roughness=0.55, metallic=0.25)
    stripe_mat = make_material(bpy, "FiberWhiteStripe", (0.94, 0.94, 0.92), roughness=0.50)

    # Main orange conduit + ribbed reinforcement collars
    pipe_bm = bmesh.new()
    add_cylinder(
        pipe_bm, 0.155, 0.155, PIPE_LENGTH, segments=12, rot=(0.0, math.pi / 2.0, 0.0)
    )
    for rx in (-3.2, -1.6, 0.0, 1.6, 3.2):
        for off in (-0.12, 0.0, 0.12):
            add_cylinder(
                pipe_bm, 0.182, 0.182, 0.055, segments=12, loc=(rx + off, 0.0, 0.0), rot=(0.0, math.pi / 2.0, 0.0)
            )
    new_mesh_object(bpy, "FiberConduit", pipe_bm, orange_mat)

    # Heavy black waterproof splice couplers + clamp bolts
    coupler_bm = bmesh.new()
    for cx in (-2.4, 0.8, 2.4):
        add_cylinder(
            coupler_bm, 0.21, 0.21, 0.42, segments=10, loc=(cx, 0.0, 0.0), rot=(0.0, math.pi / 2.0, 0.0)
        )
    # Central fiber splice enclosure box
    add_box(coupler_bm, (0.58, 0.44, 0.44), loc=(-0.75, 0.0, 0.0), bevel=0.03)
    new_mesh_object(bpy, "FiberCouplers", coupler_bm, coupler_mat)

    # White warning bands
    stripe_bm = bmesh.new()
    for sx in (-3.6, -0.75, 1.9, 3.6):
        add_cylinder(
            stripe_bm, 0.168, 0.168, 0.16, segments=12, loc=(sx, 0.0, 0.0), rot=(0.0, math.pi / 2.0, 0.0)
        )
    new_mesh_object(bpy, "FiberBands", stripe_bm, stripe_mat)


def build_pipe_water(bpy: Any) -> None:
    blue_mat = make_material(
        bpy,
        "WaterMainBlue",
        (0.16, 0.58, 0.94),
        roughness=0.40,
        metallic=0.28,
        emission=(0.04, 0.14, 0.26),
        emission_strength=0.4,
    )
    iron_mat = make_material(bpy, "WaterFlangeIron", (0.28, 0.34, 0.42), roughness=0.48, metallic=0.40)
    valve_mat = make_material(bpy, "WaterValveRed", (0.90, 0.16, 0.14), roughness=0.38, metallic=0.20)

    # Main cast-iron water pipe
    pipe_bm = bmesh.new()
    add_cylinder(pipe_bm, 0.165, 0.165, PIPE_LENGTH, segments=12, rot=(0.0, math.pi / 2.0, 0.0))
    # Central T-bonnet rising upward
    add_cylinder(pipe_bm, 0.125, 0.105, 0.34, segments=10, loc=(0.0, 0.0, 0.18))
    new_mesh_object(bpy, "WaterPipeBody", pipe_bm, blue_mat)

    # Heavy bolted flange rings along the pipe
    flange_bm = bmesh.new()
    for fx in (-3.4, -1.7, 0.0, 1.7, 3.4):
        if abs(fx) > 0.1:
            add_cylinder(
                flange_bm, 0.245, 0.245, 0.12, segments=12, loc=(fx, 0.0, 0.0), rot=(0.0, math.pi / 2.0, 0.0)
            )
    # Valve stem + top flange
    add_cylinder(flange_bm, 0.14, 0.14, 0.06, segments=10, loc=(0.0, 0.0, 0.34))
    add_cylinder(flange_bm, 0.032, 0.032, 0.16, segments=8, loc=(0.0, 0.0, 0.44))
    new_mesh_object(bpy, "WaterFlanges", flange_bm, iron_mat)

    # Classic red shutoff valve wheel on top
    valve_bm = bmesh.new()
    wheel_z = 0.50
    wheel_r = 0.21
    for i in range(8):
        a = (i / 8) * math.pi * 2.0
        add_box(
            valve_bm,
            (0.042, 0.175, 0.042),
            loc=(math.cos(a) * wheel_r, math.sin(a) * wheel_r, wheel_z),
            rot=(0.0, 0.0, a),
            bevel=0.006,
        )
    for i in range(4):
        a = (i / 4) * math.pi * 2.0
        add_cylinder(
            valve_bm,
            0.02,
            0.02,
            wheel_r * 2.0,
            segments=6,
            loc=(0.0, 0.0, wheel_z),
            rot=(0.0, math.pi / 2.0, a),
        )
    add_cylinder(valve_bm, 0.052, 0.046, 0.07, segments=8, loc=(0.0, 0.0, wheel_z))
    new_mesh_object(bpy, "WaterValveWheel", valve_bm, valve_mat)


def build_pipe_trunk(bpy: Any) -> None:
    yellow_mat = make_material(
        bpy,
        "TrunkHazardYellow",
        (0.98, 0.80, 0.14),
        roughness=0.40,
        metallic=0.18,
        emission=(0.26, 0.20, 0.02),
        emission_strength=0.45,
    )
    dark_mat = make_material(bpy, "TrunkHazardBlack", (0.14, 0.16, 0.20), roughness=0.52, metallic=0.30)
    steel_mat = make_material(bpy, "TrunkBoxSteel", (0.58, 0.62, 0.68), roughness=0.42, metallic=0.40)

    # Heavy armored 811 trunk conduit
    pipe_bm = bmesh.new()
    add_cylinder(pipe_bm, 0.17, 0.17, PIPE_LENGTH, segments=12, rot=(0.0, math.pi / 2.0, 0.0))
    new_mesh_object(bpy, "TrunkConduit", pipe_bm, yellow_mat)

    # Alternating black hazard collar bands + heavy cable clamps
    dark_bm = bmesh.new()
    for bx in (-3.6, -2.6, -1.6, 1.6, 2.6, 3.6):
        add_cylinder(
            dark_bm, 0.195, 0.195, 0.24, segments=12, loc=(bx, 0.0, 0.0), rot=(0.0, math.pi / 2.0, 0.0)
        )
    # Armored junction box body at center
    add_box(dark_bm, (0.76, 0.54, 0.50), loc=(0.0, 0.0, 0.04), bevel=0.03)
    new_mesh_object(bpy, "TrunkHazardBands", dark_bm, dark_mat)

    # Bolted steel access plate + warning top ribs on junction box
    steel_bm = bmesh.new()
    add_box(steel_bm, (0.62, 0.58, 0.36), loc=(0.0, 0.0, 0.04), bevel=0.02)
    add_box(steel_bm, (0.52, 0.38, 0.08), loc=(0.0, 0.0, 0.31), bevel=0.015)
    new_mesh_object(bpy, "TrunkAccessPlate", steel_bm, steel_mat)


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "pipe-fiber"))
    if variant == "pipe-fiber":
        build_pipe_fiber(bpy)
    elif variant == "pipe-water":
        build_pipe_water(bpy)
    elif variant == "pipe-trunk":
        build_pipe_trunk(bpy)
    else:
        raise ValueError(f"Unknown pipe variant: {variant}")
