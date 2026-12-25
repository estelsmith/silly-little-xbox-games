"""Procedural Blender generator for Toxic Commando's Operator Drone and Slob Abomination Boss.

Variants (via params["variant"]):
  - "operator-drone": Ref 01 & 07 sleek matte-black stealth drone with 4 vertical hazard-amber fins,
                      twin outrigger rotor booms, and glowing amber sensor eye (pivot: center).
  - "slob-boss":      Ref 05 towering 4.1m hunched obsidian-bone titan with exposed pale ribcage,
                      jagged dark shoulder armor, gnarled clawed arms, and blazing crimson pustule
                      weak-spot clusters on shoulders & upper torso (pivot: bottom-center).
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


def add_icosphere(
    bm: bmesh.types.BMesh,
    radius: float,
    loc: tuple[float, float, float],
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
    subdivisions: int = 1,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdivisions, radius=radius)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0)), verts=tmp.verts
    )
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(loc)), verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_prism_yz(
    bm: bmesh.types.BMesh,
    pts_yz: list[tuple[float, float]],
    x_min: float,
    x_max: float,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    offset: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    tmp = bmesh.new()
    left = [tmp.verts.new((x_min, y, z)) for y, z in pts_yz]
    right = [tmp.verts.new((x_max, y, z)) for y, z in pts_yz]
    n = len(pts_yz)
    tmp.faces.new(list(reversed(left)))
    tmp.faces.new(right)
    for i in range(n):
        j = (i + 1) % n
        tmp.faces.new((left[i], left[j], right[j], right[i]))
    xform = Matrix.Translation(Vector(offset)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def build_operator_drone(bpy: Any) -> None:
    """Ref 01 & 07 Operator Combat/Repair Drone facing -Y."""
    # 4 materials (<= 5 budget)
    mat_black = make_material(bpy, "DroneMatteBlack", "#1E2226", roughness=0.36, metallic=0.58)
    mat_amber = make_material(bpy, "DroneHazardAmber", "#F59E20", roughness=0.32, metallic=0.14)
    mat_steel = make_material(bpy, "DroneRotorSteel", "#768494", roughness=0.28, metallic=0.84)
    mat_glow = make_material(
        bpy,
        "DroneAmberSensor",
        "#FFD866",
        roughness=0.12,
        metallic=0.0,
        emission_hex="#FFB82E",
        emission_strength=3.8,
    )

    bm_black = bmesh.new()
    # Sleek angular stealth diamond fuselage pointing -Y with lower pointed chin beak (Ref 07!)
    add_prism_yz(
        bm_black,
        [
            (-0.34, 0.02),
            (-0.14, 0.14),
            (0.24, 0.12),
            (0.32, -0.02),
            (0.06, -0.18),
            (-0.18, -0.24),
        ],
        -0.13,
        0.13,
    )
    # Armored side cheek pods
    for sx in (-1.0, 1.0):
        add_box(bm_black, (0.075, 0.34, 0.12), (sx * 0.14, 0.02, 0.02), (0.0, sx * 0.22, 0.0))
        # Swept-out twin rotor booms (-X and +X)
        add_cylinder_between(
            bm_black, (sx * 0.14, 0.02, 0.04), (sx * 0.44, -0.04, 0.10), 0.032, 0.024, segments=8
        )
        # Motor pod housing
        add_cylinder_between(
            bm_black, (sx * 0.44, -0.04, 0.04), (sx * 0.44, -0.04, 0.14), 0.052, 0.048, segments=10
        )
        # Underside weapon/repair laser emitter pod
        add_cylinder_between(
            bm_black, (sx * 0.08, -0.08, -0.14), (sx * 0.08, -0.26, -0.14), 0.024, 0.018, segments=8
        )
    new_mesh_object(bpy, "DroneFuselage", bm_black, mat_black)

    bm_amber = bmesh.new()
    # 4 iconic vertical swept Hazard-Amber dorsal stabilizer fins (Ref 07 crown silhouette!)
    fin_specs = [
        (-0.11, -0.02, 0.10, -0.28, 0.16),
        (-0.045, 0.06, 0.11, -0.10, 0.12),
        (0.045, 0.06, 0.11, 0.10, 0.12),
        (0.11, -0.02, 0.10, 0.28, 0.16),
    ]
    for fx, fy, fz, roll, pitch in fin_specs:
        add_prism_yz(
            bm_amber,
            [
                (-0.06, 0.0),
                (0.04, 0.0),
                (0.12, 0.24),
                (0.03, 0.28),
            ],
            -0.012,
            0.012,
            rot=(pitch, roll, 0.0),
            offset=(fx, fy, fz),
        )
    # Amber racing accents on rotor booms
    for sx in (-1.0, 1.0):
        add_box(bm_amber, (0.14, 0.048, 0.028), (sx * 0.29, -0.01, 0.078), (0.0, sx * -0.18, 0.0))
    new_mesh_object(bpy, "DroneAmberFins", bm_amber, mat_amber)

    bm_steel = bmesh.new()
    # Twin rotor hub caps & sweeping crossed rotor blades on left & right pods
    for sx in (-1.0, 1.0):
        rx, ry, rz = sx * 0.44, -0.04, 0.155
        add_cylinder_between(bm_steel, (rx, ry, 0.135), (rx, ry, 0.175), 0.024, 0.016, segments=8)
        for ang_deg in (20.0, 110.0):
            ang = math.radians(ang_deg)
            add_box(bm_steel, (0.38, 0.036, 0.008), (rx, ry, rz), (0.0, 0.0, ang))
    # Rear exhaust nozzle ring
    add_cylinder_between(bm_steel, (0.0, 0.26, 0.03), (0.0, 0.34, 0.03), 0.055, 0.045, segments=10)
    new_mesh_object(bpy, "DroneRotors", bm_steel, mat_steel)

    bm_glow = bmesh.new()
    # Glowing front amber optic sensor eye (-Y nose)
    add_icosphere(bm_glow, 0.052, (0.0, -0.32, 0.00), scale=(1.1, 0.75, 0.85), subdivisions=1)
    # Glowing underside emitter lenses & rear thruster glow
    for sx in (-0.08, 0.08):
        add_cylinder_between(bm_glow, (sx, -0.255, -0.14), (sx, -0.275, -0.14), 0.014, 0.012, segments=8)
    add_cylinder_between(bm_glow, (0.0, 0.32, 0.03), (0.0, 0.345, 0.03), 0.036, 0.030, segments=8)
    new_mesh_object(bpy, "DroneSensorGlow", bm_glow, mat_glow)


def build_slob_boss(bpy: Any) -> None:
    """Ref 05 Towering 4.1m Slob Abomination Boss facing -Y, seated flush at z=0.

    Features massive jagged obsidian shoulder carapace, wide pale exposed bone ribcage,
    grotesque hunched skull, long gnarled clawed ape arms, and blazing crimson pustule
    weak-spot clusters crowning the upper torso & shoulder (matching y in [2.5, 4.1] crit zone).
    """
    # 6 materials (exact budget: 6)
    mat_obsidian = make_material(bpy, "SlobObsidianCarapace", "#261E22", roughness=0.46, metallic=0.24)
    mat_spike = make_material(bpy, "SlobJaggedCrystal", "#3B2830", roughness=0.35, metallic=0.38)
    mat_bone = make_material(bpy, "SlobPaleRibcage", "#E5DDD0", roughness=0.62, metallic=0.04)
    mat_flesh = make_material(bpy, "SlobVisceralCore", "#521A20", roughness=0.50, metallic=0.06)
    mat_pustule = make_material(
        bpy,
        "SlobCrimsonPustule",
        "#C80D16",
        roughness=0.20,
        metallic=0.0,
        emission_hex="#FF141E",
        emission_strength=1.85,
    )
    mat_eyes = make_material(
        bpy,
        "SlobEyeGlow",
        "#FF6E0A",
        roughness=0.15,
        metallic=0.0,
        emission_hex="#FF6A00",
        emission_strength=2.4,
    )

    # 1. Obsidian Carapace: Massive hunched torso shell, pillar legs, gnarled long arms & claws
    bm_obs = bmesh.new()
    # Heavy planted monstrous legs resting flush at z=0
    for sx in (-1.0, 1.0):
        # Broad clawed feet at z = 0..0.24
        add_box(bm_obs, (0.52, 0.72, 0.24), (sx * 0.62, -0.06, 0.12))
        # Lower shin pillars
        add_cylinder_between(
            bm_obs, (sx * 0.62, 0.0, 0.20), (sx * 0.68, 0.12, 1.02), 0.27, 0.30, segments=8
        )
        # Upper thick thighs
        add_cylinder_between(
            bm_obs, (sx * 0.68, 0.12, 0.96), (sx * 0.54, 0.18, 1.72), 0.32, 0.36, segments=8
        )
    # Pelvis & hunched spine column
    add_box(bm_obs, (1.38, 0.92, 0.62), (0.0, 0.16, 1.72))
    # Huge hunched obsidian back carapace & high asymmetric shoulder cowls
    add_icosphere(bm_obs, 1.05, (0.0, 0.38, 2.66), scale=(1.18, 0.86, 1.02), subdivisions=1)
    # Left & Right towering shoulder pauldrons
    add_icosphere(bm_obs, 0.72, (-1.06, 0.16, 3.16), scale=(0.95, 0.92, 1.12), subdivisions=1)
    add_icosphere(bm_obs, 0.76, (1.10, 0.20, 3.28), scale=(1.02, 0.96, 1.18), subdivisions=1)

    # Long gnarled ape-like arms reaching outward & forward menacingly
    # Right arm (-X in Blender, viewed on right from front)
    add_cylinder_between(bm_obs, (-1.12, 0.10, 3.05), (-1.92, -0.18, 2.25), 0.34, 0.24, segments=8)
    add_cylinder_between(bm_obs, (-1.92, -0.18, 2.25), (-2.18, -0.68, 1.18), 0.24, 0.19, segments=8)
    # Clawed fist (-X)
    add_icosphere(bm_obs, 0.24, (-2.22, -0.76, 1.06), scale=(1.0, 1.2, 0.9), subdivisions=1)
    for c in (-0.12, 0.0, 0.12):
        add_cylinder_between(
            bm_obs,
            (-2.22 + c, -0.82, 1.02),
            (-2.18 + c * 1.3, -1.04, 0.72),
            0.055,
            0.015,
            segments=5,
        )

    # Left arm (+X in Blender)
    add_cylinder_between(bm_obs, (1.15, 0.12, 3.10), (1.96, -0.16, 2.34), 0.36, 0.26, segments=8)
    add_cylinder_between(bm_obs, (1.96, -0.16, 2.34), (2.24, -0.64, 1.24), 0.26, 0.20, segments=8)
    # Clawed fist (+X)
    add_icosphere(bm_obs, 0.25, (2.28, -0.72, 1.10), scale=(1.0, 1.2, 0.9), subdivisions=1)
    for c in (-0.12, 0.0, 0.12):
        add_cylinder_between(
            bm_obs,
            (2.28 + c, -0.78, 1.06),
            (2.24 + c * 1.3, -1.00, 0.76),
            0.055,
            0.015,
            segments=5,
        )
    new_mesh_object(bpy, "SlobCarapace", bm_obs, mat_obsidian)

    # 2. Jagged Obsidian Shoulder Spikes & Dorsal Crests (Ref 05 asymmetric silhouette!)
    bm_spike = bmesh.new()
    spike_specs = [
        # Huge jagged obsidian spire fins erupting off +X shoulder (iconic Ref 05 asymmetric crest!)
        ((0.72, 0.24, 3.35), (0.56, 0.14, 4.48), 0.30, 0.04),
        ((1.10, 0.28, 3.35), (1.42, 0.30, 4.32), 0.28, 0.04),
        ((1.42, 0.16, 3.05), (1.98, 0.02, 3.72), 0.24, 0.03),
        ((0.92, -0.05, 3.30), (0.88, -0.35, 4.18), 0.22, 0.03),
        # Asymmetric jagged ridge on -X shoulder flanking the pustule sac
        ((-0.56, 0.32, 3.35), (-0.42, 0.36, 4.12), 0.22, 0.04),
        ((-1.26, 0.24, 3.10), (-1.72, 0.16, 3.78), 0.22, 0.03),
        # Dorsal spine blades down the hunched back (+Y)
        ((0.0, 0.88, 3.15), (0.0, 1.46, 3.72), 0.22, 0.03),
        ((0.0, 0.94, 2.55), (0.0, 1.48, 2.92), 0.20, 0.03),
        # Forearm armor spines
        ((-2.02, -0.22, 2.02), (-2.44, -0.18, 2.34), 0.13, 0.02),
        ((2.04, -0.20, 2.10), (2.48, -0.16, 2.44), 0.13, 0.02),
    ]
    for p0, p1, r0, r1 in spike_specs:
        add_cylinder_between(bm_spike, p0, p1, r0, r1, segments=6)
    new_mesh_object(bpy, "SlobSpikes", bm_spike, mat_spike)

    # 3. Deep Visceral Inner Chest Cavity (behind exposed pale ribs for brutal contrast)
    bm_flesh = bmesh.new()
    add_icosphere(bm_flesh, 0.82, (0.0, -0.12, 2.22), scale=(1.05, 0.72, 1.05), subdivisions=1)
    add_cylinder_between(bm_flesh, (0.0, -0.28, 2.60), (0.0, -0.58, 2.66), 0.34, 0.28, segments=8)
    new_mesh_object(bpy, "SlobInnerChest", bm_flesh, mat_flesh)

    # 4. Exposed Pale Bone Ribcage, Sternum Spine & Grotesque Hunched Skull (Ref 05 centerpiece!)
    bm_bone = bmesh.new()
    # Central vertical exposed vertebral/sternum spine on front chest (-Y)
    for i in range(6):
        sz = 1.62 + i * 0.18
        add_box(bm_bone, (0.18, 0.14, 0.12), (0.0, -0.68, sz))
    # 5 pairs of sweeping curved exposed pale ribs wrapping the chest!
    for i in range(5):
        rz = 1.72 + i * 0.20
        span = 0.62 + i * 0.08
        for sx in (-1.0, 1.0):
            # Inner chest rib segment
            add_cylinder_between(
                bm_bone,
                (sx * 0.08, -0.70, rz),
                (sx * (span * 0.62), -0.64, rz + 0.08),
                0.068,
                0.060,
                segments=6,
            )
            # Outer curving rib wrap
            add_cylinder_between(
                bm_bone,
                (sx * (span * 0.62), -0.64, rz + 0.08),
                (sx * span, -0.22, rz + 0.16),
                0.060,
                0.048,
                segments=6,
            )
    # Grotesque pale hunched skull head nestled under the upper crimson pustule cluster
    add_icosphere(bm_bone, 0.34, (0.0, -0.64, 2.84), scale=(0.92, 1.02, 1.08), subdivisions=1)
    # Gaping jagged lower jawbone
    add_box(bm_bone, (0.34, 0.28, 0.18), (0.0, -0.70, 2.52), (0.28, 0.0, 0.0))
    # Jagged skull teeth
    for tx in (-0.11, -0.04, 0.04, 0.11):
        add_cylinder_between(
            bm_bone, (tx, -0.82, 2.66), (tx, -0.84, 2.56), 0.025, 0.008, segments=5
        )
    new_mesh_object(bpy, "SlobBoneRibcage", bm_bone, mat_bone)

    # 5. BLAZING CRIMSON PUSTULE WEAK-SPOT CLUSTERS (Ref 05 iconic target zones, z ~ 2.9..3.95!)
    bm_pustule = bmesh.new()
    # Cluster A: Giant central neck/collarbone berry pustule sac directly above skull
    central_lobes = [
        (0.0, -0.34, 3.42, 0.34),
        (-0.24, -0.30, 3.36, 0.26),
        (0.24, -0.30, 3.38, 0.26),
        (0.0, -0.52, 3.26, 0.24),
        (-0.14, -0.14, 3.60, 0.24),
        (0.16, -0.14, 3.58, 0.23),
        (0.0, -0.22, 3.72, 0.22),
    ]
    # Cluster B: Towering right-shoulder (-X) blazing crimson pustule cluster
    shoulder_lobes = [
        (-0.98, -0.02, 3.66, 0.32),
        (-1.22, 0.08, 3.56, 0.26),
        (-0.78, 0.10, 3.78, 0.25),
        (-1.04, -0.20, 3.52, 0.24),
        (-1.14, 0.24, 3.76, 0.23),
        (-0.88, -0.14, 3.84, 0.21),
    ]
    # Cluster C: Upper back (+Y) glowing crimson sac so rear/3-4 rear views also pop dramatically!
    back_lobes = [
        (0.24, 0.72, 3.48, 0.30),
        (-0.18, 0.74, 3.44, 0.28),
        (0.04, 0.86, 3.32, 0.25),
    ]
    for lx, ly, lz, lr in central_lobes + shoulder_lobes + back_lobes:
        add_icosphere(bm_pustule, lr, (lx, ly, lz), subdivisions=1)
    new_mesh_object(bpy, "SlobCrimsonPustules", bm_pustule, mat_pustule)

    # 6. Glowing Orange-Red Eyes on the pale hunched skull
    bm_eyes = bmesh.new()
    for sx in (-0.11, 0.11):
        add_icosphere(bm_eyes, 0.055, (sx, -0.94, 2.88), scale=(1.2, 0.7, 0.85), subdivisions=1)
    new_mesh_object(bpy, "SlobEyes", bm_eyes, mat_eyes)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "operator-drone")
    if variant == "operator-drone":
        build_operator_drone(bpy)
    elif variant == "slob-boss":
        build_slob_boss(bpy)
    else:
        raise ValueError(f"Unknown enemies_and_drone variant: {variant!r}")
