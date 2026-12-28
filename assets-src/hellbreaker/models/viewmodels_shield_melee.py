"""Procedural Blender generators for Hellbreaker Shield Saw & Melee Viewmodels.

Variants (via params["variant"]):
  - "vm-shield-saw"     : Domed olive-iron Shield Saw with 10-blade rotatable SawTeethRing
  - "vm-melee-flail"    : Heavy spiked morningstar flail with interlocking forged chain
  - "vm-melee-gauntlet" : Articulated dark-gunmetal gothic Power Gauntlet with crimson slits

Coordinate convention (Blender Z-up, -Y forward -> glTF Y-up, +Z forward):
  - pivot="preserve": primary grip/hub centered at (0, 0, 0), aiming/shield front along -Y.
  - On vm-shield-saw, SawTeethRing lies in the X-Z plane centered at (0, 0, 0) around the Y axis
    so in glTF/Babylon.js rotating SawTeethRing.rotation.z spins all 10 blades cleanly around
    the shield normal and scaling (s, s, 1) retracts/extends the teeth.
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


def add_cone(
    bm: bmesh.types.BMesh,
    r1: float,
    r2: float,
    depth: float,
    segments: int = 12,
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


def add_ring_prism(
    bm: bmesh.types.BMesh,
    r_inner: float,
    r_outer: float,
    y_back: float,
    y_front: float,
    segments: int = 24,
    mat_index: int = 0,
) -> None:
    """Create a solid cylindrical ring lying in the X-Z plane along Y."""
    tmp = bmesh.new()
    ring_bi = []
    ring_bo = []
    ring_fi = []
    ring_fo = []
    for i in range(segments):
        a = (2.0 * math.pi * i) / segments
        ca = math.cos(a)
        sa = math.sin(a)
        ring_bi.append(tmp.verts.new((r_inner * ca, y_back, r_inner * sa)))
        ring_bo.append(tmp.verts.new((r_outer * ca, y_back, r_outer * sa)))
        ring_fi.append(tmp.verts.new((r_inner * ca, y_front, r_inner * sa)))
        ring_fo.append(tmp.verts.new((r_outer * ca, y_front, r_outer * sa)))
    for i in range(segments):
        j = (i + 1) % segments
        tmp.faces.new([ring_fi[i], ring_fo[i], ring_fo[j], ring_fi[j]])
        tmp.faces.new([ring_bo[i], ring_bi[i], ring_bi[j], ring_bo[j]])
        tmp.faces.new([ring_fo[i], ring_bo[i], ring_bo[j], ring_fo[j]])
        tmp.faces.new([ring_bi[i], ring_fi[i], ring_fi[j], ring_bi[j]])
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_extruded_polygon_xz(
    bm: bmesh.types.BMesh,
    pts_xz: list[tuple[float, float]],
    y_front: float,
    y_back: float,
    mat_index: int = 0,
) -> None:
    """Extrude a 2D polygon in the X-Z plane along Y."""
    tmp = bmesh.new()
    front = [tmp.verts.new((x, y_front, z)) for x, z in pts_xz]
    back = [tmp.verts.new((x, y_back, z)) for x, z in pts_xz]
    tmp.faces.new(front)
    tmp.faces.new(list(reversed(back)))
    n = len(pts_xz)
    for i in range(n):
        j = (i + 1) % n
        tmp.faces.new([front[i], back[i], back[j], front[j]])
    merge_tmp(bm, tmp, mat_index=mat_index)


def add_torus_link(
    bm: bmesh.types.BMesh,
    center: tuple[float, float, float],
    rot: tuple[float, float, float],
    rx: float,
    rz: float,
    tube_r: float,
    seg_ring: int = 12,
    seg_tube: int = 6,
    mat_index: int = 0,
) -> None:
    """Build an elongated forged chain link."""
    tmp = bmesh.new()
    rings: list[list[Any]] = []
    for i in range(seg_ring):
        t = (2.0 * math.pi * i) / seg_ring
        ct = math.cos(t)
        st = math.sin(t)
        cx = rx * ct
        cz = rz * st
        tx = -rx * st
        tz = rz * ct
        tlen = math.hypot(tx, tz) or 1.0
        nx = tz / tlen
        nz = -tx / tlen
        ring = []
        for k in range(seg_tube):
            u = (2.0 * math.pi * k) / seg_tube
            cu = math.cos(u)
            su = math.sin(u)
            vx = cx + nx * tube_r * cu
            vy = tube_r * su
            vz = cz + nz * tube_r * cu
            ring.append(tmp.verts.new((vx, vy, vz)))
        rings.append(ring)
    for i in range(seg_ring):
        j = (i + 1) % seg_ring
        for k in range(seg_tube):
            l = (k + 1) % seg_tube
            tmp.faces.new([rings[i][k], rings[j][k], rings[j][l], rings[i][l]])
    xform = Matrix.Translation(Vector(center)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp, mat_index=mat_index)


# ---------------------------------------------------------------------------
# 1. vm-shield-saw
# ---------------------------------------------------------------------------
def build_vm_shield_saw(bpy: Any) -> None:
    mat_olive = make_material(bpy, "ShieldOliveIron", "#4D543D", roughness=0.46, metallic=0.60)
    mat_bronze = make_material(bpy, "ShieldBronzeTrim", "#7A562B", roughness=0.36, metallic=0.82)
    mat_crimson = make_material(
        bpy,
        "SlayerMarkCrimson",
        "#8C231B",
        roughness=0.52,
        metallic=0.25,
        emission_hex="#B82A1E",
        emission_strength=0.45,
    )
    mat_saw_body = make_material(bpy, "SawDarkSteel", "#5A6165", roughness=0.28, metallic=0.90)
    mat_saw_edge = make_material(bpy, "SawHonedEdge", "#A6B0B6", roughness=0.20, metallic=0.95)
    mat_harness = make_material(bpy, "ShieldIronHarness", "#24282C", roughness=0.45, metallic=0.76)

    # 1) ShieldDome: hammered convex circular buckler facing -Y (glTF +Z)
    bm_dome = bmesh.new()
    segs = 18
    # Profile rings from outer rim (r=0.355) to central boss (r=0.0)
    profile = [
        (0.355, -0.020),
        (0.305, -0.058),
        (0.220, -0.098),
        (0.125, -0.128),
        (0.055, -0.142),
    ]
    front_rings: list[list[Any]] = []
    for r, y in profile:
        ring = []
        for i in range(segs):
            a = (2.0 * math.pi * i) / segs
            ring.append(bm_dome.verts.new((r * math.cos(a), y, r * math.sin(a))))
        front_rings.append(ring)
    apex_front = bm_dome.verts.new((0.0, -0.148, 0.0))

    # Inner concave back shell
    back_profile = [
        (0.355, 0.015),
        (0.280, -0.015),
        (0.160, -0.045),
        (0.060, -0.060),
    ]
    back_rings: list[list[Any]] = []
    for r, y in back_profile:
        ring = []
        for i in range(segs):
            a = (2.0 * math.pi * i) / segs
            ring.append(bm_dome.verts.new((r * math.cos(a), y, r * math.sin(a))))
        back_rings.append(ring)
    apex_back = bm_dome.verts.new((0.0, -0.065, 0.0))

    for ri in range(len(front_rings) - 1):
        r0, r1 = front_rings[ri], front_rings[ri + 1]
        for i in range(segs):
            j = (i + 1) % segs
            bm_dome.faces.new([r0[i], r0[j], r1[j], r1[i]])
    for i in range(segs):
        j = (i + 1) % segs
        bm_dome.faces.new([front_rings[-1][i], front_rings[-1][j], apex_front])

    # Rim connecting outer front to outer back
    for i in range(segs):
        j = (i + 1) % segs
        bm_dome.faces.new([front_rings[0][i], back_rings[0][i], back_rings[0][j], front_rings[0][j]])

    for ri in range(len(back_rings) - 1):
        r0, r1 = back_rings[ri], back_rings[ri + 1]
        for i in range(segs):
            j = (i + 1) % segs
            bm_dome.faces.new([r0[j], r0[i], r1[i], r1[j]])
    for i in range(segs):
        j = (i + 1) % segs
        bm_dome.faces.new([back_rings[-1][j], back_rings[-1][i], apex_back])

    # Subtle radial forged ribs on the dome
    for k in range(4):
        ang = math.radians(45 + 90 * k)
        cx, cz = math.cos(ang), math.sin(ang)
        add_box(
            bm_dome,
            (0.024, 0.022, 0.145),
            loc=(cx * 0.255, -0.072, cz * 0.255),
            rot=(0.0, -(ang - math.pi * 0.5), 0.0),
            bevel=0.004,
        )
    new_mesh_object(bpy, "ShieldDome", bm_dome, mat_olive, smooth=False)

    # 2) BronzeBevelRing: stepped riveted aged bronze collar + 6 heavy clamp brackets
    bm_bronze = bmesh.new()
    add_ring_prism(bm_bronze, 0.312, 0.378, 0.018, -0.044, segments=18)
    add_ring_prism(bm_bronze, 0.348, 0.386, 0.024, -0.024, segments=18)
    # 12 chunky rivets around the bronze bezel
    for i in range(12):
        a = (2.0 * math.pi * i) / 12
        rx = 0.346 * math.cos(a)
        rz = 0.346 * math.sin(a)
        add_cone(
            bm_bronze,
            0.015,
            0.009,
            0.016,
            segments=6,
            loc=(rx, -0.050, rz),
            rot=(math.pi * 0.5, 0.0, 0.0),
        )
    # 6 heavy notched clamp lugs straddling the rim
    for i in range(6):
        a = (2.0 * math.pi * i) / 6 + math.radians(15)
        cx, cz = math.cos(a), math.sin(a)
        add_box(
            bm_bronze,
            (0.050, 0.076, 0.055),
            loc=(cx * 0.365, -0.016, cz * 0.365),
            rot=(0.0, -(a - math.pi * 0.5), 0.0),
            bevel=0.005,
        )
    new_mesh_object(bpy, "BronzeBevelRing", bm_bronze, mat_bronze, smooth=False)

    # 3) SlayerMark: crisp raised crimson rune relief centered on the front dome
    bm_mark = bmesh.new()
    # Central vertical sword spine
    add_box(bm_mark, (0.024, 0.018, 0.210), loc=(0.0, -0.136, -0.005), bevel=0.003)
    # Sharp bottom spear point
    add_cone(
        bm_mark,
        0.020,
        0.002,
        0.048,
        segments=4,
        loc=(0.0, -0.132, -0.125),
        rot=(math.pi, 0.0, math.pi * 0.25),
    )
    # Upper horned crossbar
    add_box(bm_mark, (0.145, 0.018, 0.022), loc=(0.0, -0.135, 0.048), bevel=0.003)
    # Left/right angled rune wings
    add_box(
        bm_mark, (0.022, 0.018, 0.105), loc=(-0.068, -0.132, 0.010), rot=(0.0, 0.42, 0.0), bevel=0.003
    )
    add_box(
        bm_mark, (0.022, 0.018, 0.105), loc=(0.068, -0.132, 0.010), rot=(0.0, -0.42, 0.0), bevel=0.003
    )
    # Lower horizontal slash
    add_box(
        bm_mark, (0.108, 0.018, 0.018), loc=(0.0, -0.134, -0.042), rot=(0.0, 0.16, 0.0), bevel=0.003
    )
    new_mesh_object(bpy, "SlayerMark", bm_mark, mat_crimson, smooth=False)

    # 4) SawTeethRing: rotor track + 10 curved backward-hooked steel saw blades
    bm_saw = bmesh.new()
    # Rotor steel track ring nested just behind the bronze rim
    add_ring_prism(bm_saw, 0.352, 0.394, 0.026, -0.006, segments=18, mat_index=0)
    num_teeth = 10
    for i in range(num_teeth):
        base_a = (2.0 * math.pi * i) / num_teeth
        ca = math.cos(base_a)
        sa = math.sin(base_a)
        # Local basis: radial = (ca, 0, sa), tangent (CCW) = (-sa, 0, ca)
        # Build dark steel blade root (mat_index=0) and bright honed cutting tip (mat_index=1)
        def pt(rad: float, tang: float) -> tuple[float, float]:
            return (rad * ca - tang * sa, rad * sa + tang * ca)

        body_pts = [
            pt(0.365, -0.055),
            pt(0.415, -0.048),
            pt(0.435, 0.032),
            pt(0.410, 0.088),
            pt(0.382, 0.046),
            pt(0.365, 0.030),
        ]
        add_extruded_polygon_xz(bm_saw, body_pts, y_front=-0.010, y_back=0.020, mat_index=0)

        # Honed outer swept cutting blade edge (slightly thinner & protruding farther)
        edge_pts = [
            pt(0.412, -0.045),
            pt(0.448, -0.015),
            pt(0.456, 0.058),
            pt(0.416, 0.128),
            pt(0.402, 0.085),
            pt(0.428, 0.032),
        ]
        add_extruded_polygon_xz(bm_saw, edge_pts, y_front=-0.004, y_back=0.014, mat_index=1)

    new_mesh_object(bpy, "SawTeethRing", bm_saw, [mat_saw_body, mat_saw_edge], smooth=False)

    # 5) ForearmHarness: heavy bolted dark-iron forearm cradle & dual grip handles at y >= 0
    bm_har = bmesh.new()
    # Central bolted back hub plate
    add_cone(
        bm_har,
        0.135,
        0.120,
        0.042,
        segments=8,
        loc=(0.0, 0.018, 0.0),
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    # Cross steel struts bracing the back of the dome
    add_box(bm_har, (0.48, 0.024, 0.055), loc=(0.0, 0.022, 0.0), bevel=0.004)
    add_box(bm_har, (0.055, 0.024, 0.44), loc=(0.0, 0.022, 0.0), bevel=0.004)
    # Forearm iron cradle brackets & grip bar
    add_box(bm_har, (0.045, 0.085, 0.13), loc=(-0.11, 0.068, 0.0), bevel=0.005)
    add_box(bm_har, (0.045, 0.085, 0.13), loc=(0.11, 0.068, 0.0), bevel=0.005)
    add_cylinder_between(bm_har, (0.11, 0.095, -0.075), (0.11, 0.095, 0.075), 0.018, 0.018, 8)
    add_cylinder_between(bm_har, (-0.11, 0.095, -0.065), (-0.11, 0.095, 0.065), 0.022, 0.022, 8)
    new_mesh_object(bpy, "ForearmHarness", bm_har, mat_harness, smooth=False)


# ---------------------------------------------------------------------------
# 2. vm-melee-flail
# ---------------------------------------------------------------------------
def build_vm_melee_flail(bpy: Any) -> None:
    mat_iron = make_material(bpy, "FlailDarkSteel", "#2E3338", roughness=0.38, metallic=0.86)
    mat_leather = make_material(bpy, "FlailLeatherWrap", "#4A3020", roughness=0.78, metallic=0.0)
    mat_chain = make_material(bpy, "FlailChainIron", "#4A5056", roughness=0.34, metallic=0.88)
    mat_spike = make_material(bpy, "FlailSpikeSteel", "#8C969E", roughness=0.22, metallic=0.94)
    mat_ember = make_material(
        bpy,
        "FlailEmberCore",
        "#FF7A1C",
        roughness=0.30,
        metallic=0.10,
        emission_hex="#FF7A1C",
        emission_strength=2.4,
    )

    # 1) IronHaft: grip centered near origin, extending forward along -Y
    bm_haft = bmesh.new()
    # Main steel shaft
    add_cylinder_between(bm_haft, (0.0, 0.18, 0.0), (0.0, -0.34, 0.0), 0.024, 0.028, 10, mat_index=0)
    # Wrapped leather grip rings near origin
    for idx in range(6):
        y = 0.11 - idx * 0.042
        add_cone(
            bm_haft,
            0.031,
            0.029,
            0.032,
            segments=8,
            loc=(0.0, y, 0.0),
            rot=(math.pi * 0.5, 0.0, 0.0),
            mat_index=1,
        )
    # Flared gothic cross-guard collar & flange plates
    add_box(bm_haft, (0.115, 0.036, 0.052), loc=(0.0, -0.17, 0.0), bevel=0.005, mat_index=0)
    add_box(bm_haft, (0.072, 0.065, 0.072), loc=(0.0, -0.32, 0.0), bevel=0.006, mat_index=0)
    # Spiked steel pommel at rear (+Y)
    add_cone(
        bm_haft,
        0.042,
        0.024,
        0.045,
        segments=8,
        loc=(0.0, 0.19, 0.0),
        rot=(math.pi * 0.5, 0.0, 0.0),
        mat_index=0,
    )
    add_cone(
        bm_haft,
        0.022,
        0.003,
        0.055,
        segments=6,
        loc=(0.0, 0.235, 0.0),
        rot=(-math.pi * 0.5, 0.0, 0.0),
        mat_index=2,
    )
    # Heavy shackle loop at front of haft
    add_torus_link(
        bm_haft,
        (0.0, -0.365, 0.0),
        (math.pi * 0.5, 0.0, 0.0),
        0.032,
        0.026,
        0.009,
        seg_ring=8,
        seg_tube=5,
        mat_index=0,
    )
    new_mesh_object(bpy, "IronHaft", bm_haft, [mat_iron, mat_leather, mat_spike], smooth=False)

    # 2) ChainSegment: 5 chunky interlocking forged iron links drooping slightly forward-down
    bm_chain = bmesh.new()
    link_positions = [
        (0.0, -0.415, -0.010, (math.pi * 0.5, 0.0, 0.0)),
        (0.0, -0.460, -0.035, (math.pi * 0.5, math.pi * 0.5, 0.22)),
        (0.0, -0.500, -0.068, (math.pi * 0.5, 0.0, 0.35)),
        (0.0, -0.535, -0.108, (math.pi * 0.5, math.pi * 0.5, 0.45)),
        (0.0, -0.562, -0.152, (math.pi * 0.5, 0.0, 0.52)),
    ]
    for lx, ly, lz, lrot in link_positions:
        add_torus_link(bm_chain, (lx, ly, lz), lrot, 0.030, 0.019, 0.0085, seg_ring=8, seg_tube=5)
    new_mesh_object(bpy, "ChainSegment", bm_chain, mat_chain, smooth=False)

    # 3) FlailHead: faceted iron morningstar sphere + 12 brutal steel spikes + ember core slits
    bm_head = bmesh.new()
    hc = Vector((0.0, -0.595, -0.235))
    # Faceted iron body (subdiv 2 icosphere)
    tmp_body = bmesh.new()
    bmesh.ops.create_icosphere(tmp_body, subdivisions=2, radius=0.095)
    bmesh.ops.transform(tmp_body, matrix=Matrix.Translation(hc), verts=tmp_body.verts)
    merge_tmp(bm_head, tmp_body, mat_index=0)

    # Equatorial iron reinforcing bands
    for rot_band in [(0.0, 0.0, 0.0), (math.pi * 0.5, 0.0, 0.0), (0.0, math.pi * 0.5, 0.0)]:
        add_torus_link(
            bm_head,
            (hc.x, hc.y, hc.z),
            rot_band,
            0.097,
            0.097,
            0.012,
            seg_ring=10,
            seg_tube=5,
            mat_index=0,
        )

    # Molten ember vents peeking between armor bands
    ember_dirs = [
        (0.7, 0.7, 0.0),
        (-0.7, 0.7, 0.0),
        (0.7, -0.7, 0.0),
        (-0.7, -0.7, 0.0),
        (0.0, 0.7, 0.7),
        (0.0, -0.7, -0.7),
    ]
    for dx, dy, dz in ember_dirs:
        d = Vector((dx, dy, dz)).normalized()
        p = hc + d * 0.092
        q = d.to_track_quat("Z", "Y").to_euler()
        add_box(bm_head, (0.032, 0.016, 0.020), loc=(p.x, p.y, p.z), rot=(q.x, q.y, q.z), mat_index=2)

    # 12 sharp conical steel spikes radiating cleanly from icosahedron directions
    phi = (1.0 + math.sqrt(5.0)) * 0.5
    spike_dirs = [
        (0, 1, phi),
        (0, -1, phi),
        (0, 1, -phi),
        (0, -1, -phi),
        (1, phi, 0),
        (-1, phi, 0),
        (1, -phi, 0),
        (-1, -phi, 0),
        (phi, 0, 1),
        (-phi, 0, 1),
        (phi, 0, -1),
        (-phi, 0, -1),
    ]
    for dx, dy, dz in spike_dirs:
        d = Vector((dx, dy, dz)).normalized()
        base = hc + d * 0.088
        tip = hc + d * 0.172
        add_cylinder_between(bm_head, tuple(base), tuple(tip), 0.022, 0.002, segments=6, mat_index=1)

    new_mesh_object(bpy, "FlailHead", bm_head, [mat_iron, mat_spike, mat_ember], smooth=False)


# ---------------------------------------------------------------------------
# 3. vm-melee-gauntlet
# ---------------------------------------------------------------------------
def build_vm_melee_gauntlet(bpy: Any) -> None:
    mat_plate = make_material(bpy, "GauntletGunmetal", "#3A4248", roughness=0.34, metallic=0.86)
    mat_steel = make_material(bpy, "GauntletSteelSpikes", "#96A0A8", roughness=0.22, metallic=0.94)
    mat_mail = make_material(bpy, "GauntletChainmail", "#1E2124", roughness=0.56, metallic=0.66)
    mat_slit = make_material(
        bpy,
        "GauntletHydraulicRed",
        "#E83224",
        roughness=0.25,
        metallic=0.10,
        emission_hex="#E83224",
        emission_strength=2.2,
    )

    # 1) ChainmailUnder: inner forearm & wrist under-sleeve (wrist near y=0, fist toward -Y)
    bm_mail = bmesh.new()
    add_cylinder_between(bm_mail, (0.0, 0.25, -0.01), (0.0, -0.08, 0.0), 0.072, 0.056, 12)
    # Palm block inside clenched fist
    add_box(bm_mail, (0.105, 0.115, 0.082), loc=(0.0, -0.14, -0.01), bevel=0.012)
    new_mesh_object(bpy, "ChainmailUnder", bm_mail, mat_mail, smooth=False)

    # 2) VambracePlates: layered overlapping gothic forearm plates + armored hand & clenched fingers
    bm_plate = bmesh.new()
    # 3 tiered overlapping forearm armor lames (wider toward elbow +Y)
    lames = [
        (0.18, 0.165, 0.105, 0.142, 0.06),
        (0.08, 0.150, 0.095, 0.128, 0.04),
        (-0.01, 0.136, 0.088, 0.115, 0.02),
    ]
    for ly, wx, ly_len, hz, tilt in lames:
        add_box(bm_plate, (wx, ly_len, hz), loc=(0.0, ly, 0.005), rot=(tilt, 0.0, 0.0), bevel=0.012)
    # Swept gothic elbow fin flare
    add_box(
        bm_plate, (0.052, 0.11, 0.085), loc=(0.0, 0.23, 0.058), rot=(-0.38, 0.0, 0.0), bevel=0.008
    )
    # Armored back-of-hand plate (metacarpal shield)
    add_box(bm_plate, (0.132, 0.125, 0.068), loc=(0.0, -0.125, 0.028), rot=(0.08, 0.0, 0.0), bevel=0.010)
    # Armored knuckle bar across front of fist
    add_box(bm_plate, (0.142, 0.048, 0.062), loc=(0.0, -0.195, 0.016), bevel=0.008)

    # 4 clenched articulated armored fingers curled under palm
    for i in range(4):
        fx = -0.048 + i * 0.032
        # Proximal phalanx pointing slightly down-forward
        add_box(
            bm_plate,
            (0.029, 0.062, 0.038),
            loc=(fx, -0.220, -0.018),
            rot=(-0.65, 0.0, 0.0),
            bevel=0.005,
        )
        # Curled lower phalanx tucked back toward palm
        add_box(
            bm_plate,
            (0.027, 0.058, 0.034),
            loc=(fx, -0.196, -0.056),
            rot=(-1.55, 0.0, 0.0),
            bevel=0.004,
        )
    # Armored thumb locked across knuckles on inner (-X) side
    add_box(
        bm_plate,
        (0.046, 0.088, 0.042),
        loc=(-0.072, -0.145, -0.022),
        rot=(0.15, 0.35, -0.45),
        bevel=0.006,
    )
    add_box(
        bm_plate,
        (0.064, 0.044, 0.038),
        loc=(-0.042, -0.195, -0.046),
        rot=(0.10, 0.0, -0.20),
        bevel=0.005,
    )
    new_mesh_object(bpy, "VambracePlates", bm_plate, mat_plate, smooth=False)

    # 3) KnuckleSpikes: 4 brutal pyramidal steel knuckle spikes + 3 forearm ridge spikes
    bm_spikes = bmesh.new()
    for i in range(4):
        fx = -0.048 + i * 0.032
        # Forward-angled knuckle pyramids pointing cleanly along -Y
        add_cylinder_between(
            bm_spikes,
            (fx, -0.210, 0.020),
            (fx, -0.275, 0.034),
            0.017,
            0.002,
            segments=4,
        )
    # 3 aggressive forearm spine spikes
    for sy, sz in [(0.02, 0.082), (0.10, 0.090), (0.18, 0.098)]:
        add_cone(
            bm_spikes,
            0.015,
            0.002,
            0.052,
            segments=4,
            loc=(0.0, sy, sz),
            rot=(math.radians(-18), 0.0, math.pi * 0.25),
        )
    # Outer edge steel rivets
    for sy in (-0.01, 0.08, 0.17):
        add_cone(
            bm_spikes,
            0.010,
            0.006,
            0.012,
            segments=6,
            loc=(0.080, sy, 0.015),
            rot=(0.0, math.pi * 0.5, 0.0),
        )
    new_mesh_object(bpy, "KnuckleSpikes", bm_spikes, mat_steel, smooth=False)

    # 4) HydraulicSlits: glowing crimson power slots along top & side of forearm vambrace
    bm_slits = bmesh.new()
    for sy, sz in [(0.02, 0.066), (0.09, 0.073), (0.16, 0.080)]:
        add_box(bm_slits, (0.042, 0.016, 0.010), loc=(-0.036, sy, sz), bevel=0.001)
        add_box(bm_slits, (0.042, 0.016, 0.010), loc=(0.036, sy, sz), bevel=0.001)
    # Wrist power slit
    add_box(bm_slits, (0.072, 0.016, 0.012), loc=(0.0, -0.058, 0.062), bevel=0.001)
    new_mesh_object(bpy, "HydraulicSlits", bm_slits, mat_slit, smooth=False)


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "vm-shield-saw"))
    if variant == "vm-shield-saw":
        build_vm_shield_saw(bpy)
    elif variant == "vm-melee-flail":
        build_vm_melee_flail(bpy)
    elif variant == "vm-melee-gauntlet":
        build_vm_melee_gauntlet(bpy)
    else:
        raise ValueError(f"Unknown shield/melee viewmodel variant: {variant}")
