"""Procedural Blender generator for the Squirrel With a Gun hero squirrel.

Creates a crisp, flat-shaded low-poly articulated squirrel (~0.44m tall) facing -Y
(which exports to +Z forward in glTF/Babylon.js) with feet resting cleanly at z = 0.

Exported named TransformNode pivots & sockets:
  - BodyPivot      : Root body pivot (torso + cream belly)
  - HeadPivot      : Child of BodyPivot (snout, cheeks, ears, glossy eyes, catchlights, nose)
  - TailPivot      : Child of BodyPivot (oversized fluffy S-curved segmented low-poly tail)
  - ArmLeftPivot   : Child of BodyPivot (left forelimb & clutching paw, +X side)
  - ArmRightPivot  : Child of BodyPivot (right forelimb & clutching paw, -X side)
  - GunSocket      : Child of BodyPivot (weapon grip attachment point between paws)
  - LegLeftPivot   : Root hip pivot (left hind leg & grounded foot, +X side)
  - LegRightPivot  : Root hip pivot (right hind leg & grounded foot, -X side)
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
    roughness: float = 0.78,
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


def make_empty(
    bpy: Any,
    name: str,
    location: tuple[float, float, float],
    parent: Any | None = None,
) -> Any:
    obj = bpy.data.objects.new(name, None)
    obj.empty_display_size = 0.05
    obj.location = Vector(location)
    bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def new_mesh_object(
    bpy: Any,
    name: str,
    bm: bmesh.types.BMesh,
    mat: Any,
    parent: Any | None = None,
) -> Any:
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
    if parent is not None:
        obj.parent = parent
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


def add_ellipsoid(
    bm: bmesh.types.BMesh,
    radii: tuple[float, float, float],
    *,
    segments: int = 10,
    rings: int = 7,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=segments, v_segments=rings, radius=1.0)
    xform = (
        Matrix.Translation(Vector(loc))
        @ Euler(rot, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((radii[0], radii[1], radii[2], 1.0))
    )
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_icosphere(
    bm: bmesh.types.BMesh,
    radius: float,
    *,
    subdivisions: int = 1,
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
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


def add_cone(
    bm: bmesh.types.BMesh,
    radius1: float,
    radius2: float,
    depth: float,
    *,
    segments: int = 8,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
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
    xform = (
        Matrix.Translation(Vector(loc))
        @ Euler(rot, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
    )
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_box(
    bm: bmesh.types.BMesh,
    size: tuple[float, float, float],
    *,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    xform = (
        Matrix.Translation(Vector(loc))
        @ Euler(rot, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    )
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_lofted_tube(
    bm: bmesh.types.BMesh,
    rings: list[tuple[float, float, float, float, float]],
    *,
    segments: int = 10,
    cap_bottom: bool = True,
    cap_top: bool = True,
) -> None:
    """Loft a faceted tube along Z through elliptical rings (cx, cy, cz, rx, ry)."""
    tmp = bmesh.new()
    vert_rings: list[list[Any]] = []
    for cx, cy, cz, rx, ry in rings:
        ring: list[Any] = []
        for i in range(segments):
            ang = (2.0 * math.pi * i) / segments
            ring.append(tmp.verts.new((cx + math.cos(ang) * rx, cy + math.sin(ang) * ry, cz)))
        vert_rings.append(ring)

    for idx in range(len(vert_rings) - 1):
        ra = vert_rings[idx]
        rb = vert_rings[idx + 1]
        for i in range(segments):
            ni = (i + 1) % segments
            tmp.faces.new([ra[i], ra[ni], rb[ni], rb[i]])

    if cap_bottom and vert_rings:
        c = rings[0]
        c_bot = tmp.verts.new((c[0], c[1], c[2]))
        ra = vert_rings[0]
        for i in range(segments):
            ni = (i + 1) % segments
            tmp.faces.new([ra[ni], ra[i], c_bot])

    if cap_top and vert_rings:
        c = rings[-1]
        c_top = tmp.verts.new((c[0], c[1], c[2]))
        rn = vert_rings[-1]
        for i in range(segments):
            ni = (i + 1) % segments
            tmp.faces.new([rn[i], rn[ni], c_top])

    merge_tmp(bm, tmp)


def add_curved_tail_loft(
    bm: bmesh.types.BMesh,
    spine: list[tuple[float, float, float, float, float]],
    *,
    segments: int = 10,
    phase: float = 0.0,
) -> None:
    """Loft a fluffy curved tail along a 3D spine in the YZ plane: (y, z, rx, r_perp, puff)."""
    tmp = bmesh.new()
    vert_rings: list[list[Any]] = []
    n = len(spine)
    for idx, (cy, cz, rx, r_perp, puff) in enumerate(spine):
        if idx == 0:
            dy = spine[1][0] - cy
            dz = spine[1][1] - cz
        elif idx == n - 1:
            dy = cy - spine[idx - 1][0]
            dz = cz - spine[idx - 1][1]
        else:
            dy = spine[idx + 1][0] - spine[idx - 1][0]
            dz = spine[idx + 1][1] - spine[idx - 1][1]
        length = max(1e-5, math.hypot(dy, dz))
        ty, tz = dy / length, dz / length
        # Normal in YZ plane pointing roughly "outward/up" from curve
        ny, nz = -tz, ty

        ring: list[Any] = []
        for i in range(segments):
            ang = (2.0 * math.pi * i) / segments
            fluff = 1.0 + puff * (0.14 if i % 2 == 0 else -0.07) * math.cos(ang * 2.0 + phase + idx)
            px = math.cos(ang) * rx * fluff
            p_n = math.sin(ang) * r_perp * fluff
            ring.append(tmp.verts.new((px, cy + ny * p_n, cz + nz * p_n)))
        vert_rings.append(ring)

    for idx in range(len(vert_rings) - 1):
        ra = vert_rings[idx]
        rb = vert_rings[idx + 1]
        for i in range(segments):
            ni = (i + 1) % segments
            tmp.faces.new([ra[i], ra[ni], rb[ni], rb[i]])

    if vert_rings:
        first = spine[0]
        c_bot = tmp.verts.new((0.0, first[0], first[1]))
        ra = vert_rings[0]
        for i in range(segments):
            ni = (i + 1) % segments
            tmp.faces.new([ra[ni], ra[i], c_bot])

        last = spine[-1]
        # Slightly pointed fluffy tail tip
        dy = spine[-1][0] - spine[-2][0]
        dz = spine[-1][1] - spine[-2][1]
        length = max(1e-5, math.hypot(dy, dz))
        c_top = tmp.verts.new((0.0, last[0] + (dy / length) * 0.025, last[1] + (dz / length) * 0.025))
        rn = vert_rings[-1]
        for i in range(segments):
            ni = (i + 1) % segments
            tmp.faces.new([rn[i], rn[ni], c_top])

    merge_tmp(bm, tmp)


def build_model(bpy: Any, _params: dict[str, Any]) -> None:
    """Build articulated low-poly hero squirrel (~0.44m tall, feet grounded at z = 0)."""
    mat_fur = make_material(bpy, "SquirrelFur", "#9e5c30", roughness=0.82)
    mat_fur_light = make_material(bpy, "SquirrelFurHighlight", "#cc8e52", roughness=0.84)
    mat_fur_dark = make_material(bpy, "SquirrelFurDark", "#673619", roughness=0.85)
    mat_belly = make_material(bpy, "SquirrelBellyCream", "#f2e4cc", roughness=0.86)
    mat_paw = make_material(bpy, "SquirrelPaw", "#c9977a", roughness=0.72)
    mat_eye = make_material(bpy, "SquirrelEyeBlack", "#0d1016", roughness=0.10, metallic=0.05)
    mat_glint = make_material(
        bpy, "SquirrelEyeCatchlight", "#ffffff", roughness=0.06, emission_hex="#ffffff", emission_strength=0.25
    )

    # ------------------------------------------------------------------
    # Named Articulation Pivots (Exact names required by plan.md)
    # ------------------------------------------------------------------
    body_pivot = make_empty(bpy, "BodyPivot", (0.0, 0.0, 0.125))
    head_pivot = make_empty(bpy, "HeadPivot", (0.0, -0.044, 0.140), parent=body_pivot)
    tail_pivot = make_empty(bpy, "TailPivot", (0.0, 0.072, -0.004), parent=body_pivot)
    arm_left_pivot = make_empty(bpy, "ArmLeftPivot", (0.064, -0.026, 0.092), parent=body_pivot)
    arm_right_pivot = make_empty(bpy, "ArmRightPivot", (-0.064, -0.026, 0.092), parent=body_pivot)
    gun_socket = make_empty(bpy, "GunSocket", (0.0, -0.148, 0.072), parent=body_pivot)
    leg_left_pivot = make_empty(bpy, "LegLeftPivot", (0.054, 0.014, 0.115))
    leg_right_pivot = make_empty(bpy, "LegRightPivot", (-0.054, 0.014, 0.115))

    # Tiny hidden anchor inside GunSocket so collect_export_objects() always exports GunSocket!
    bm_socket = bmesh.new()
    add_box(bm_socket, (0.002, 0.002, 0.002), loc=(0.0, 0.0, 0.0))
    new_mesh_object(bpy, "GunSocketAnchor", bm_socket, mat_fur_dark, parent=gun_socket)

    # ------------------------------------------------------------------
    # 1. Torso & Cream Belly (parented to BodyPivot)
    # ------------------------------------------------------------------
    bm_torso = bmesh.new()
    add_lofted_tube(
        bm_torso,
        [
            (0.0, 0.028, -0.055, 0.048, 0.044),  # Lower rump
            (0.0, 0.022, -0.022, 0.076, 0.072),  # Plump squirrel haunches
            (0.0, 0.008, 0.024, 0.078, 0.072),   # Mid-belly fullness
            (0.0, -0.012, 0.072, 0.068, 0.062),  # Chest leaning eagerly forward
            (0.0, -0.028, 0.114, 0.056, 0.052),  # Upper shoulders
            (0.0, -0.038, 0.144, 0.040, 0.038),  # Neck base
        ],
        segments=10,
    )
    # Subtle dorsal ridge fur accent along back
    add_ellipsoid(bm_torso, (0.048, 0.036, 0.065), segments=8, rings=6, loc=(0.0, 0.035, 0.045), rot=(0.25, 0.0, 0.0))
    new_mesh_object(bpy, "SquirrelTorso", bm_torso, mat_fur, parent=body_pivot)

    bm_belly = bmesh.new()
    add_lofted_tube(
        bm_belly,
        [
            (0.0, -0.024, -0.032, 0.038, 0.020),
            (0.0, -0.044, 0.018, 0.054, 0.028),
            (0.0, -0.056, 0.068, 0.048, 0.025),
            (0.0, -0.062, 0.112, 0.036, 0.020),
            (0.0, -0.058, 0.138, 0.024, 0.014),
        ],
        segments=8,
    )
    new_mesh_object(bpy, "SquirrelBelly", bm_belly, mat_belly, parent=body_pivot)

    # (Torso silhouette kept completely sleek & clean from behind — no protruding back bump!)

    # ------------------------------------------------------------------
    # 2. Head, Snout, Tufted Ears, Expressive Glossy Eyes (HeadPivot)
    # ------------------------------------------------------------------
    bm_head = bmesh.new()
    # Rounded-faceted cranium
    add_ellipsoid(bm_head, (0.064, 0.068, 0.058), segments=10, rings=7, loc=(0.0, -0.008, 0.045))
    # Cute forward snout & bridge
    add_ellipsoid(bm_head, (0.038, 0.048, 0.032), segments=8, rings=6, loc=(0.0, -0.064, 0.034), rot=(0.14, 0.0, 0.0))
    # Subtle mischievous brow ridges above eyes
    for sx in (-1.0, 1.0):
        add_box(
            bm_head,
            (0.026, 0.024, 0.011),
            loc=(sx * 0.042, -0.048, 0.066),
            rot=(0.18, sx * -0.18, sx * 0.28),
        )
    # Prominent rounded squirrel ears standing tall & slightly angled outward
    for sx in (-1.0, 1.0):
        add_cone(
            bm_head,
            0.023,
            0.008,
            0.066,
            segments=7,
            loc=(sx * 0.043, 0.014, 0.114),
            rot=(-0.12, sx * 0.24, sx * -0.16),
            scale=(0.82, 0.60, 1.0),
        )
    new_mesh_object(bpy, "SquirrelHead", bm_head, mat_fur, parent=head_pivot)

    # Cute tawny ear-tip tufts & crown cheek highlights
    bm_head_hi = bmesh.new()
    for sx in (-1.0, 1.0):
        add_cone(
            bm_head_hi,
            0.010,
            0.002,
            0.026,
            segments=5,
            loc=(sx * 0.051, 0.016, 0.150),
            rot=(-0.10, sx * 0.28, 0.0),
        )
    new_mesh_object(bpy, "SquirrelEarTufts", bm_head_hi, mat_fur_light, parent=head_pivot)

    # Cream cheeks, chin, muzzle underside & inner-ear cups
    bm_head_cream = bmesh.new()
    for sx in (-1.0, 1.0):
        # Puffy chipmunk/squirrel cheeks
        add_ellipsoid(
            bm_head_cream,
            (0.032, 0.034, 0.024),
            segments=8,
            rings=5,
            loc=(sx * 0.038, -0.042, 0.022),
        )
        # Inner ear cream recess
        add_cone(
            bm_head_cream,
            0.014,
            0.004,
            0.044,
            segments=6,
            loc=(sx * 0.041, 0.004, 0.110),
            rot=(-0.12, sx * 0.24, sx * -0.16),
            scale=(0.75, 0.45, 1.0),
        )
    # Lower jaw / cream chin
    add_ellipsoid(bm_head_cream, (0.028, 0.038, 0.018), segments=8, rings=5, loc=(0.0, -0.058, 0.014))
    new_mesh_object(bpy, "SquirrelCheeks", bm_head_cream, mat_belly, parent=head_pivot)

    # Large glossy black eyes + shiny button nose
    bm_eyes = bmesh.new()
    for sx in (-1.0, 1.0):
        add_ellipsoid(
            bm_eyes,
            (0.015, 0.017, 0.018),
            segments=8,
            rings=6,
            loc=(sx * 0.046, -0.046, 0.050),
        )
    # Cute dark nose at snout tip
    add_ellipsoid(bm_eyes, (0.015, 0.012, 0.011), segments=7, rings=5, loc=(0.0, -0.108, 0.036))
    new_mesh_object(bpy, "SquirrelEyesNose", bm_eyes, mat_eye, parent=head_pivot)

    # Crisp white eye catchlights (and tiny buck teeth!)
    bm_glint = bmesh.new()
    for sx in (-1.0, 1.0):
        add_ellipsoid(
            bm_glint,
            (0.005, 0.005, 0.006),
            segments=6,
            rings=4,
            loc=(sx * 0.052, -0.058, 0.056),
        )
    # Tiny adorable buck teeth below nose
    add_box(bm_glint, (0.012, 0.006, 0.011), loc=(0.0, -0.094, 0.017), rot=(0.15, 0.0, 0.0))
    new_mesh_object(bpy, "SquirrelEyeCatchlights", bm_glint, mat_glint, parent=head_pivot)

    # ------------------------------------------------------------------
    # 3. Huge Fluffy S-Curved Low-Poly Tail (TailPivot)
    # ------------------------------------------------------------------
    # Sweeps backward (+Y), rises tall behind the squirrel up to world z ≈ 0.44m, and curls stylishly at the tip!
    tail_spine = [
        (0.000, 0.000, 0.026, 0.026, 0.3),  # Tail root at rump
        (0.048, 0.008, 0.042, 0.044, 0.6),  # Sweeps back & swells fluffy
        (0.098, 0.042, 0.058, 0.064, 0.9),  # Big fluffy lower curve
        (0.132, 0.105, 0.066, 0.072, 1.0),  # Rising full plume
        (0.138, 0.180, 0.068, 0.074, 1.0),  # Tall lush mid-plume
        (0.114, 0.244, 0.060, 0.066, 0.9),  # Arching forward over back
        (0.072, 0.285, 0.046, 0.052, 0.8),  # Curling upper crest (world z ~0.41m)
        (0.036, 0.296, 0.028, 0.032, 0.6),  # Fluffy curled tip (world z ~0.44m)
    ]
    bm_tail = bmesh.new()
    add_curved_tail_loft(bm_tail, tail_spine, segments=10, phase=0.4)
    new_mesh_object(bpy, "SquirrelTailMain", bm_tail, mat_fur, parent=tail_pivot)

    # Fluffy golden-tawny curled outer plume & frosted tail tip (swept seamlessly, zero bumpy dots!)
    bm_tail_hi = bmesh.new()
    tail_hi_spine = [
        (0.088, 0.036, 0.036, 0.034, 0.5),
        (0.146, 0.105, 0.046, 0.046, 0.7),
        (0.156, 0.184, 0.048, 0.050, 0.7),
        (0.130, 0.252, 0.044, 0.046, 0.7),
        (0.082, 0.296, 0.038, 0.040, 0.6),
        (0.036, 0.304, 0.028, 0.030, 0.5),
    ]
    add_curved_tail_loft(bm_tail_hi, tail_hi_spine, segments=8, phase=1.2)
    new_mesh_object(bpy, "SquirrelTailFluff", bm_tail_hi, mat_fur_light, parent=tail_pivot)

    # Dark chestnut tail underside stripe for rich depth
    bm_tail_dark = bmesh.new()
    add_ellipsoid(bm_tail_dark, (0.036, 0.046, 0.054), segments=8, rings=5, loc=(0.0, 0.088, 0.145), rot=(0.25, 0.0, 0.0))
    add_ellipsoid(bm_tail_dark, (0.032, 0.042, 0.046), segments=8, rings=5, loc=(0.0, 0.084, 0.215), rot=(-0.35, 0.0, 0.0))
    new_mesh_object(bpy, "SquirrelTailUnder", bm_tail_dark, mat_fur_dark, parent=tail_pivot)

    # ------------------------------------------------------------------
    # 4. Forearms & Clutching Paws (ArmLeftPivot / ArmRightPivot)
    # ------------------------------------------------------------------
    for side_name, pivot, sx in (
        ("Left", arm_left_pivot, 1.0),
        ("Right", arm_right_pivot, -1.0),
    ):
        bm_arm = bmesh.new()
        # Continuous tapered arm sweeping seamlessly from shoulder (0,0,0) -> elbow -> wrist
        shoulder = Vector((0.0, 0.0, 0.0))
        elbow = Vector((sx * 0.008, -0.046, -0.018))
        wrist = Vector((sx * -0.022, -0.098, -0.022))

        def add_limb_segment(p0: Vector, p1: Vector, r0: float, r1: float) -> None:
            vec = p1 - p0
            dist = vec.length
            mid = (p0 + p1) * 0.5
            q = vec.normalized().to_track_quat("Z", "Y")
            eul = q.to_euler("XYZ")
            add_cone(bm_arm, r0, r1, dist, segments=7, loc=(mid.x, mid.y, mid.z), rot=(eul.x, eul.y, eul.z))

        add_ellipsoid(bm_arm, (0.023, 0.023, 0.023), segments=7, rings=5, loc=(0.0, 0.0, 0.0))
        add_limb_segment(shoulder, elbow, 0.022, 0.017)
        add_ellipsoid(bm_arm, (0.018, 0.018, 0.018), segments=7, rings=5, loc=(elbow.x, elbow.y, elbow.z))
        add_limb_segment(elbow, wrist, 0.017, 0.013)
        new_mesh_object(bpy, f"SquirrelArm{side_name}", bm_arm, mat_fur, parent=pivot)

        bm_paw = bmesh.new()
        # Little squirrel paw seamlessly attached at wrist clutching forward
        add_ellipsoid(
            bm_paw,
            (0.015, 0.019, 0.013),
            segments=7,
            rings=5,
            loc=(wrist.x + sx * -0.004, wrist.y - 0.010, wrist.z),
        )
        # Three little clutching finger toes
        for toe_i in (-1, 0, 1):
            add_box(
                bm_paw,
                (0.0055, 0.015, 0.006),
                loc=(wrist.x + sx * -0.006 + toe_i * 0.0055, wrist.y - 0.024, wrist.z + abs(toe_i) * 0.002),
                rot=(0.12, 0.0, sx * 0.16),
            )
        new_mesh_object(bpy, f"SquirrelPaw{side_name}", bm_paw, mat_paw, parent=pivot)

    # ------------------------------------------------------------------
    # 5. Hind Legs & Grounded Feet (LegLeftPivot / LegRightPivot, z = 0)
    # ------------------------------------------------------------------
    for side_name, pivot, sx in (
        ("Left", leg_left_pivot, 1.0),
        ("Right", leg_right_pivot, -1.0),
    ):
        bm_leg = bmesh.new()
        # Plump squirrel thigh haunch
        add_ellipsoid(
            bm_leg,
            (0.034, 0.044, 0.046),
            segments=8,
            rings=6,
            loc=(sx * 0.004, 0.004, -0.012),
            rot=(0.25, 0.0, 0.0),
        )
        # Bent lower shin angled slightly back to ankle
        add_cone(
            bm_leg,
            0.021,
            0.015,
            0.072,
            segments=7,
            loc=(sx * 0.004, 0.012, -0.068),
            rot=(-0.35, 0.0, 0.0),
        )
        new_mesh_object(bpy, f"SquirrelLeg{side_name}", bm_leg, mat_fur, parent=pivot)

        # Long grounded hind foot & 3 toes resting cleanly on z = 0.0 (local z = -0.115)
        bm_foot = bmesh.new()
        # Sole rests from local z = -0.115 to -0.095 -> world z = 0.0 to 0.020
        add_box(
            bm_foot,
            (0.032, 0.066, 0.020),
            loc=(sx * 0.006, -0.016, -0.105),
        )
        # Heel pad rounded back
        add_ellipsoid(
            bm_foot,
            (0.017, 0.020, 0.012),
            segments=7,
            rings=5,
            loc=(sx * 0.006, 0.016, -0.103),
        )
        # Three distinct front toes grounded at z = 0
        for toe_i in (-1, 0, 1):
            add_box(
                bm_foot,
                (0.0085, 0.024, 0.013),
                loc=(sx * 0.006 + toe_i * 0.011, -0.056, -0.1085),
            )
        new_mesh_object(bpy, f"SquirrelFoot{side_name}", bm_foot, mat_paw, parent=pivot)
