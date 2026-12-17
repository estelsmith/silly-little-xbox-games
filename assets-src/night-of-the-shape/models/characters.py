"""Procedural Blender generators for Night of the Shape articulated characters.

Produces smooth-shaded, sculpted 1978 horror characters with named limb pivot
Empties so Babylon.js can animate walking, stalking, head-tilts, knife slashes,
and cinematic kill cams directly without rigging bloat:
  - TorsoPivot, HeadPivot, ArmLeftPivot, ArmRightPivot, LegLeftPivot, LegRightPivot

Variants (via params["variant"]):
  - "the-shape"           : Tall pale-masked slasher in dark navy coveralls + kitchen knife
  - "townsperson-jacket"  : 1970s varsity jacket & jeans
  - "townsperson-coat"    : Warm camel autumn coat, scarf & knit beanie
  - "townsperson-sweater" : Teal knit sweater & corduroy trousers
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


def make_empty(
    bpy: Any,
    name: str,
    location: tuple[float, float, float],
    parent: Any | None = None,
) -> Any:
    obj = bpy.data.objects.new(name, None)
    obj.empty_display_size = 0.1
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
            tmp,
            geom=list(tmp.edges),
            offset=bevel,
            segments=2,
            affect="EDGES",
            clamp_overlap=True,
        )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_uv_sphere(
    bm: bmesh.types.BMesh,
    radius: float,
    *,
    segments: int = 16,
    rings: int = 12,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=segments, v_segments=rings, radius=radius)
    xform = (
        Matrix.Translation(Vector(loc))
        @ Euler(rot, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
    )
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


def add_lofted_tube(
    bm: bmesh.types.BMesh,
    rings: list[tuple[float, float, float, float, float]],
    *,
    segments: int = 16,
    cap_bottom: bool = True,
    cap_top: bool = True,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    """Loft a smooth organic tube through elliptical cross-sections (cx, cy, cz, rx, ry)."""
    tmp = bmesh.new()
    vert_rings: list[list[Any]] = []
    for cx, cy, cz, rx, ry in rings:
        ring_verts: list[Any] = []
        for i in range(segments):
            ang = (2.0 * math.pi * i) / segments
            ring_verts.append(
                tmp.verts.new((cx + math.cos(ang) * rx, cy + math.sin(ang) * ry, cz))
            )
        vert_rings.append(ring_verts)

    for r_idx in range(len(vert_rings) - 1):
        r0 = vert_rings[r_idx]
        r1 = vert_rings[r_idx + 1]
        for i in range(segments):
            ni = (i + 1) % segments
            tmp.faces.new([r0[i], r0[ni], r1[ni], r1[i]])

    if cap_bottom and vert_rings:
        first = rings[0]
        c_bot = tmp.verts.new((first[0], first[1], first[2]))
        r0 = vert_rings[0]
        for i in range(segments):
            ni = (i + 1) % segments
            tmp.faces.new([r0[ni], r0[i], c_bot])

    if cap_top and vert_rings:
        last = rings[-1]
        c_top = tmp.verts.new((last[0], last[1], last[2]))
        rn = vert_rings[-1]
        for i in range(segments):
            ni = (i + 1) % segments
            tmp.faces.new([rn[i], rn[ni], c_top])

    if loc != (0.0, 0.0, 0.0) or rot != (0.0, 0.0, 0.0):
        xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
        bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_sculpted_head(
    bm: bmesh.types.BMesh,
    *,
    scale: float = 1.0,
    center_z: float = 0.175,
    myers_mask: bool = False,
) -> None:
    """Create a continuous, smooth-sculpted anatomical head (or eerie 1978 Myers mask).

    Uses analytical 3D Gaussian deformations on a subdivided UV sphere so the facial plane,
    brow ridge, recessed eye sockets, cheekbones, nose bridge, lips, and jaw align cleanly
    in both 3/4 and side profile with zero box seams.
    """
    u_seg = 30 if myers_mask else 24
    v_seg = 22 if myers_mask else 18
    base_rx = (0.118 if myers_mask else 0.114) * scale
    base_ry = (0.130 if myers_mask else 0.122) * scale
    base_rz = (0.156 if myers_mask else 0.140) * scale

    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=u_seg, v_segments=v_seg, radius=1.0)

    for v in tmp.verts:
        nx, ny, nz = v.co.x, v.co.y, v.co.z
        # Initial ellipsoid in normalized head coordinates
        x = nx * base_rx
        y = ny * base_ry
        z = nz * base_rz

        # Taper lower face into realistic jaw & chin (nz < 0)
        if nz < 0.0:
            jaw_t = min(1.0, -nz)
            width_taper = 1.0 - (0.30 if myers_mask else 0.28) * (jaw_t**1.4)
            x *= width_taper
            # Bring the lower facial plane & chin forward (-Y) so side profile is upright, not receding!
            if ny < 0.05:
                front_lower = max(0.0, min(1.0, (-ny + 0.05) / 0.55))
                lower_plane = math.exp(-((nx / 0.65) ** 2 + ((nz + 0.48) / 0.42) ** 2))
                chin_pad = math.exp(-((nx / 0.36) ** 2 + ((nz + 0.78) / 0.22) ** 2))
                y -= (0.016 * lower_plane + (0.022 if myers_mask else 0.018) * chin_pad) * scale * front_lower
            # Crisp underside of jaw
            if nz < -0.82:
                z = -0.82 * base_rz + (z + 0.82 * base_rz) * 0.55

        # Mandibular jaw angles at sides
        jaw_angle = math.exp(
            -(((abs(nx) - 0.66) / 0.25) ** 2 + ((nz + 0.42) / 0.26) ** 2 + ((ny + 0.05) / 0.42) ** 2)
        )
        x += math.copysign((0.012 if myers_mask else 0.008) * scale * jaw_angle, nx)

        # Front face sculpting (ny < 0.15)
        if ny < 0.15:
            front_mask = max(0.0, min(1.0, (-ny + 0.15) / 0.45))

            # Vertical forehead fullness so upper face doesn't slope back
            forehead = math.exp(-((nx / 0.62) ** 2 + ((nz - 0.52) / 0.28) ** 2))
            y -= (0.014 if myers_mask else 0.011) * scale * forehead * front_mask

            # Strong brow ridge overhanging orbital sockets (iconic blank Myers brow)
            brow = math.exp(-(((abs(nx) - 0.34) / 0.34) ** 2 + ((nz - 0.25) / 0.12) ** 2))
            y -= (0.017 if myers_mask else 0.009) * scale * brow * front_mask

            # Recessed orbital eye sockets (deep haunting hollows on Myers mask)
            eye_socket = math.exp(-(((abs(nx) - 0.35) / 0.21) ** 2 + ((nz - 0.09) / 0.12) ** 2))
            y += (0.024 if myers_mask else 0.010) * scale * eye_socket * front_mask

            # Sculpted cheekbones below outer eyes
            cheek = math.exp(-(((abs(nx) - 0.54) / 0.24) ** 2 + ((nz + 0.10) / 0.17) ** 2))
            y -= (0.012 if myers_mask else 0.008) * scale * cheek * front_mask
            x += math.copysign((0.006 if myers_mask else 0.004) * scale * cheek * front_mask, nx)

            # Subtle gaunt hollow cheeks on The Shape's mask
            if myers_mask:
                hollow = math.exp(-(((abs(nx) - 0.46) / 0.22) ** 2 + ((nz + 0.34) / 0.17) ** 2))
                y += 0.011 * scale * hollow * front_mask

            # Defined straight nose bridge + sharp tip
            nose_bridge = math.exp(-((nx / 0.12) ** 2 + ((nz - 0.00) / 0.22) ** 2))
            nose_tip = math.exp(-((nx / 0.15) ** 2 + ((nz + 0.18) / 0.10) ** 2))
            y -= (0.020 * nose_bridge + 0.022 * nose_tip) * scale * front_mask
            z -= 0.005 * scale * nose_tip * front_mask

            # Sculpted upper & lower lips with clear mouth crease
            upper_lip = math.exp(-((nx / 0.23) ** 2 + ((nz + 0.39) / 0.065) ** 2))
            lower_lip = math.exp(-((nx / 0.21) ** 2 + ((nz + 0.50) / 0.068) ** 2))
            mouth_seam = math.exp(-((nx / 0.26) ** 2 + ((nz + 0.445) / 0.038) ** 2))
            y -= (0.009 * upper_lip + 0.008 * lower_lip - 0.008 * mouth_seam) * scale * front_mask

        # Fuller back of cranium
        if ny > 0.2 and nz > -0.1:
            occiput = math.exp(-((nx / 0.72) ** 2 + ((nz - 0.18) / 0.45) ** 2))
            y += 0.012 * scale * occiput

        v.co.x = x
        v.co.y = y - 0.004 * scale
        v.co.z = z + center_z * scale

    merge_tmp(bm, tmp)

    # Smooth sculpted ears tucked naturally against temples
    ear_x = (0.114 if myers_mask else 0.108) * scale
    for sx in (-1.0, 1.0):
        add_uv_sphere(
            bm,
            0.030 * scale,
            segments=10,
            rings=8,
            loc=(sx * ear_x, 0.012 * scale, (center_z - 0.008) * scale),
            rot=(0.0, sx * 0.16, sx * -0.18),
            scale=(0.36, 0.70, 1.22),
        )


def add_sculpted_hand(
    bm: bmesh.types.BMesh,
    *,
    loc: tuple[float, float, float],
    scale: float = 1.0,
    x_sign: float = -1.0,
    gripping: bool = False,
) -> None:
    """Rounded palm + curled fingers & thumb (no boxy blocks)."""
    lx, ly, lz = loc
    # Palm
    add_uv_sphere(
        bm,
        0.046 * scale,
        segments=12,
        rings=10,
        loc=(lx, ly, lz),
        scale=(0.82, 0.96, 1.12),
    )
    if gripping:
        # Curled fingers wrapped snugly around the kitchen knife handle
        add_uv_sphere(
            bm,
            0.040 * scale,
            segments=10,
            rings=8,
            loc=(lx + x_sign * 0.014 * scale, ly - 0.022 * scale, lz - 0.022 * scale),
            scale=(0.72, 1.08, 0.78),
        )
        # Thumb braced along upper side of handle
        add_uv_sphere(
            bm,
            0.022 * scale,
            segments=8,
            rings=6,
            loc=(lx - x_sign * 0.026 * scale, ly - 0.024 * scale, lz + 0.018 * scale),
            rot=(0.35, 0.0, 0.0),
            scale=(0.75, 1.35, 0.75),
        )
    else:
        # Relaxed slightly curled fingers & thumb
        add_uv_sphere(
            bm,
            0.036 * scale,
            segments=10,
            rings=8,
            loc=(lx, ly - 0.012 * scale, lz - 0.042 * scale),
            scale=(0.78, 0.68, 1.15),
        )
        add_uv_sphere(
            bm,
            0.019 * scale,
            segments=8,
            rings=6,
            loc=(lx - x_sign * 0.032 * scale, ly - 0.020 * scale, lz - 0.008 * scale),
            rot=(0.2, 0.0, x_sign * 0.35),
            scale=(0.75, 0.85, 1.35),
        )


def build_the_shape(bpy: Any) -> None:
    """Build tall smooth-sculpted Michael Myers-inspired slasher facing -Y (~1.92m tall)."""
    mat_suit = make_material(bpy, "CoverallsNavy", (0.10, 0.14, 0.21), roughness=0.80)
    mat_suit_dark = make_material(bpy, "CoverallsTrim", (0.06, 0.08, 0.13), roughness=0.76)
    mat_mask = make_material(bpy, "PaleMask", (0.87, 0.85, 0.81), roughness=0.46)
    mat_hollow = make_material(bpy, "MaskHollow", (0.02, 0.02, 0.03), roughness=0.92)
    mat_hair = make_material(bpy, "SweptBrownHair", (0.19, 0.12, 0.07), roughness=0.80)
    mat_skin = make_material(bpy, "HandSkin", (0.76, 0.63, 0.55), roughness=0.66)
    mat_boot = make_material(bpy, "WorkBootLeather", (0.13, 0.09, 0.06), roughness=0.62)
    mat_steel = make_material(
        bpy, "KitchenKnifeSteel", (0.84, 0.87, 0.91), roughness=0.14, metallic=0.95
    )

    # Articulated pivots (EXACT coordinates preserved for all kill cams & animation!)
    torso_pivot = make_empty(bpy, "TorsoPivot", (0.0, 0.0, 0.94))
    head_pivot = make_empty(bpy, "HeadPivot", (0.0, 0.0, 0.62), parent=torso_pivot)
    arm_right_pivot = make_empty(bpy, "ArmRightPivot", (-0.28, 0.0, 0.52), parent=torso_pivot)
    arm_left_pivot = make_empty(bpy, "ArmLeftPivot", (0.28, 0.0, 0.52), parent=torso_pivot)
    leg_right_pivot = make_empty(bpy, "LegRightPivot", (-0.125, 0.0, 0.94))
    leg_left_pivot = make_empty(bpy, "LegLeftPivot", (0.125, 0.0, 0.94))

    # --- Sculpted Mechanic Coveralls Torso (smooth lofted broad-shouldered silhouette) ---
    bm_torso = bmesh.new()
    add_lofted_tube(
        bm_torso,
        [
            (0.0, 0.00, -0.05, 0.210, 0.132),  # Pelvis overlap over legs
            (0.0, 0.00, 0.07, 0.214, 0.136),   # Hips
            (0.0, 0.00, 0.18, 0.205, 0.130),   # Mechanic waist taper
            (0.0, -0.004, 0.35, 0.236, 0.146), # Ribcage flare
            (0.0, -0.006, 0.50, 0.258, 0.148), # Broad athletic chest
            (0.0, 0.00, 0.565, 0.228, 0.128),  # Natural trapezius shoulder slope
            (0.0, 0.008, 0.615, 0.118, 0.102), # Neckline collar base
        ],
        segments=20,
    )
    # Popped mechanic collar framing neck cleanly
    add_lofted_tube(
        bm_torso,
        [
            (0.0, 0.010, 0.59, 0.114, 0.104),
            (0.0, 0.016, 0.665, 0.124, 0.112),
        ],
        segments=16,
    )
    new_mesh_object(bpy, "TorsoSuit", bm_torso, mat_suit, parent=torso_pivot, smooth=True)

    # Coveralls trim: waist belt, crisp zipper placket, flat-beveled chest pockets & collar points
    bm_trim = bmesh.new()
    add_lofted_tube(
        bm_trim,
        [
            (0.0, 0.0, 0.140, 0.212, 0.136),
            (0.0, 0.0, 0.192, 0.212, 0.136),
        ],
        segments=20,
    )
    add_box(bm_trim, (0.036, 0.022, 0.40), loc=(0.0, -0.146, 0.37), bevel=0.004)
    for px in (-0.115, 0.115):
        add_box(bm_trim, (0.105, 0.018, 0.115), loc=(px, -0.144, 0.43), bevel=0.004)
        add_box(bm_trim, (0.112, 0.022, 0.026), loc=(px, -0.148, 0.482), bevel=0.003)
    add_box(bm_trim, (0.068, 0.095, 0.068), loc=(-0.092, -0.058, 0.605), rot=(0.0, 0.0, 0.38), bevel=0.006)
    add_box(bm_trim, (0.068, 0.095, 0.068), loc=(0.092, -0.058, 0.605), rot=(0.0, 0.0, -0.38), bevel=0.006)
    new_mesh_object(bpy, "TorsoDetails", bm_trim, mat_suit_dark, parent=torso_pivot, smooth=False)

    # --- Sculpted Iconic Pale Myers Mask (smooth continuous anatomy!) ---
    bm_mask = bmesh.new()
    # Mask neck extension tucked smoothly into collar
    add_lofted_tube(
        bm_mask,
        [
            (0.0, 0.005, -0.02, 0.080, 0.080),
            (0.0, 0.002, 0.05, 0.074, 0.076),
            (0.0, 0.000, 0.105, 0.078, 0.082),
        ],
        segments=16,
    )
    add_sculpted_head(bm_mask, scale=1.0, center_z=0.195, myers_mask=True)
    new_mesh_object(bpy, "ShapeMask", bm_mask, mat_mask, parent=head_pivot, smooth=True)

    # Deep shadowed almond eye hollows nestled right inside the sculpted orbital sockets + grim mouth slit
    bm_hollow = bmesh.new()
    for sx in (-1.0, 1.0):
        add_uv_sphere(
            bm_hollow,
            0.027,
            segments=12,
            rings=8,
            loc=(sx * 0.043, -0.112, 0.210),
            rot=(0.0, 0.0, sx * -0.10),
            scale=(1.28, 0.56, 0.64),
        )
    add_uv_sphere(
        bm_hollow,
        0.030,
        segments=10,
        rings=6,
        loc=(0.0, -0.123, 0.126),
        scale=(1.32, 0.36, 0.18),
    )
    new_mesh_object(bpy, "MaskHollows", bm_hollow, mat_hollow, parent=head_pivot, smooth=True)

    # Layered tousled swept brown hair (smooth organic crown + curved locks & sideburns)
    bm_hair = bmesh.new()
    # Main hair cap wrapping crown & back of skull
    add_uv_sphere(
        bm_hair,
        0.130,
        segments=18,
        rings=12,
        loc=(0.0, 0.022, 0.270),
        rot=(0.14, 0.0, 0.0),
        scale=(0.98, 1.06, 0.72),
    )
    # Swept back hair volume down to nape
    add_lofted_tube(
        bm_hair,
        [
            (0.0, 0.090, 0.115, 0.094, 0.044),
            (0.0, 0.082, 0.175, 0.114, 0.066),
            (0.0, 0.062, 0.245, 0.124, 0.086),
            (0.0, 0.032, 0.300, 0.110, 0.084),
        ],
        segments=16,
    )
    # Feathered sideburns & temple sweeps
    for sx in (-1.0, 1.0):
        add_uv_sphere(
            bm_hair,
            0.054,
            segments=10,
            rings=8,
            loc=(sx * 0.110, 0.022, 0.232),
            rot=(0.24, sx * 0.15, 0.0),
            scale=(0.54, 1.15, 1.30),
        )
        add_uv_sphere(
            bm_hair,
            0.034,
            segments=8,
            rings=6,
            loc=(sx * 0.104, 0.012, 0.172),
            rot=(0.12, 0.0, 0.0),
            scale=(0.42, 0.85, 1.25),
        )
    # Tousled sculpted crown locks swept back
    for lx, ly, lz, rx, ry, rz, sc in (
        (-0.046, -0.012, 0.330, 0.28, 0.16, 0.12, (0.95, 1.35, 0.52)),
        (0.046, -0.014, 0.326, 0.24, -0.18, -0.10, (0.90, 1.30, 0.50)),
        (0.002, -0.026, 0.336, 0.32, 0.04, 0.0, (0.88, 1.25, 0.46)),
        (-0.070, 0.048, 0.296, 0.42, 0.28, 0.18, (0.74, 1.25, 0.60)),
        (0.072, 0.048, 0.296, 0.42, -0.28, -0.18, (0.74, 1.25, 0.60)),
    ):
        add_uv_sphere(bm_hair, 0.050, segments=10, rings=8, loc=(lx, ly, lz), rot=(rx, ry, rz), scale=sc)
    new_mesh_object(bpy, "ShapeHair", bm_hair, mat_hair, parent=head_pivot, smooth=True)

    # --- Left Arm (seamless deltoid-to-wrist sleeve tucked naturally into shoulder) ---
    bm_arm_l = bmesh.new()
    add_lofted_tube(
        bm_arm_l,
        [
            (-0.046, 0.000, 0.026, 0.040, 0.046),  # Seamless shoulder dome flush with trapezius
            (-0.028, 0.000, 0.006, 0.066, 0.072),  # Upper deltoid curve
            (-0.014, 0.000, -0.035, 0.074, 0.078), # Shoulder crease
            (-0.006, -0.004, -0.15, 0.070, 0.074), # Bicep
            (0.000, -0.008, -0.27, 0.065, 0.068),  # Elbow
            (0.004, -0.028, -0.40, 0.060, 0.064),  # Forearm angled slightly forward (-Y)
            (0.006, -0.050, -0.53, 0.050, 0.054),  # Wrist cuff
        ],
        segments=14,
    )
    new_mesh_object(bpy, "ArmLeftSleeve", bm_arm_l, mat_suit, parent=arm_left_pivot, smooth=True)

    bm_hand_l = bmesh.new()
    add_sculpted_hand(bm_hand_l, loc=(0.006, -0.056, -0.58), scale=1.0, x_sign=1.0, gripping=False)
    new_mesh_object(bpy, "HandLeft", bm_hand_l, mat_skin, parent=arm_left_pivot, smooth=True)

    # --- Right Arm (seamless deltoid-to-wrist sleeve curving naturally to exact knife grip) ---
    bm_arm_r = bmesh.new()
    add_lofted_tube(
        bm_arm_r,
        [
            (0.046, 0.000, 0.026, 0.040, 0.046),   # Seamless shoulder dome flush with trapezius
            (0.028, 0.000, 0.006, 0.066, 0.072),   # Upper deltoid curve
            (0.014, 0.000, -0.035, 0.074, 0.078),  # Shoulder crease
            (0.002, -0.004, -0.15, 0.070, 0.074),  # Bicep
            (-0.010, -0.006, -0.27, 0.066, 0.070), # Natural low elbow joint
            (-0.018, -0.078, -0.39, 0.062, 0.064), # Forearm sweeping naturally forward (-Y)
            (-0.025, -0.148, -0.495, 0.052, 0.054),# Wrist cuff meeting knife hand
        ],
        segments=14,
    )
    new_mesh_object(bpy, "ArmRightSleeve", bm_arm_r, mat_suit, parent=arm_right_pivot, smooth=True)

    bm_hand_r = bmesh.new()
    add_sculpted_hand(bm_hand_r, loc=(-0.025, -0.17, -0.52), scale=1.05, x_sign=-1.0, gripping=True)
    new_mesh_object(bpy, "HandRight", bm_hand_r, mat_skin, parent=arm_right_pivot, smooth=True)

    # Kitchen knife mounted in right hand pointing forward (-Y) & slightly up (EXACT geometry preserved!)
    bm_handle = bmesh.new()
    add_box(bm_handle, (0.032, 0.145, 0.042), loc=(-0.025, -0.18, -0.525), rot=(-0.14, 0.0, 0.0), bevel=0.007)
    new_mesh_object(bpy, "KnifeHandle", bm_handle, mat_boot, parent=arm_right_pivot, smooth=True)

    bm_blade = bmesh.new()
    # Bolster + razor-sharp flat-shaded stainless chef's knife blade
    add_box(bm_blade, (0.024, 0.022, 0.052), loc=(-0.025, -0.26, -0.512), rot=(-0.14, 0.0, 0.0), bevel=0.003)
    v_back_top_l = bm_blade.verts.new((-0.031, -0.265, -0.485))
    v_back_top_r = bm_blade.verts.new((-0.019, -0.265, -0.485))
    v_back_bot = bm_blade.verts.new((-0.025, -0.265, -0.555))
    v_mid_top_l = bm_blade.verts.new((-0.030, -0.44, -0.460))
    v_mid_top_r = bm_blade.verts.new((-0.020, -0.44, -0.460))
    v_mid_bot = bm_blade.verts.new((-0.025, -0.44, -0.518))
    v_tip = bm_blade.verts.new((-0.025, -0.60, -0.448))
    bm_blade.faces.new([v_back_top_l, v_mid_top_l, v_mid_top_r, v_back_top_r])
    bm_blade.faces.new([v_back_top_l, v_back_bot, v_mid_bot, v_mid_top_l])
    bm_blade.faces.new([v_back_top_r, v_mid_top_r, v_mid_bot, v_back_bot])
    bm_blade.faces.new([v_back_top_l, v_back_top_r, v_back_bot])
    bm_blade.faces.new([v_mid_top_l, v_tip, v_mid_top_r])
    bm_blade.faces.new([v_mid_top_l, v_mid_bot, v_tip])
    bm_blade.faces.new([v_mid_top_r, v_tip, v_mid_bot])
    new_mesh_object(bpy, "KitchenKnifeBlade", bm_blade, mat_steel, parent=arm_right_pivot, smooth=False)

    # --- Tapered Coveralls Legs & Rounded Heavy Work Boots (down to -0.94 => world Z = 0) ---
    for side_name, pivot, x_off in (
        ("Right", leg_right_pivot, -0.01),
        ("Left", leg_left_pivot, 0.01),
    ):
        bm_leg = bmesh.new()
        add_lofted_tube(
            bm_leg,
            [
                (x_off, 0.000, 0.01, 0.102, 0.108),   # Upper hip/thigh
                (x_off, -0.005, -0.22, 0.095, 0.100), # Mid thigh
                (x_off, -0.006, -0.43, 0.084, 0.088), # Knee
                (x_off, 0.008, -0.62, 0.086, 0.090),  # Calf
                (x_off, 0.005, -0.80, 0.078, 0.082),  # Trouser hem cuff
            ],
            segments=16,
        )
        new_mesh_object(bpy, f"Leg{side_name}Pant", bm_leg, mat_suit, parent=pivot, smooth=True)

        bm_boot = bmesh.new()
        # Tailored heavy work boot resting cleanly at -0.94
        add_lofted_tube(
            bm_boot,
            [
                (x_off, 0.002, -0.87, 0.068, 0.074),
                (x_off, 0.005, -0.78, 0.066, 0.072),
            ],
            segments=14,
        )
        add_box(bm_boot, (0.128, 0.236, 0.044), loc=(x_off, -0.036, -0.918), bevel=0.012)
        add_uv_sphere(
            bm_boot,
            0.066,
            segments=12,
            rings=8,
            loc=(x_off, -0.095, -0.878),
            scale=(0.94, 1.24, 0.72),
        )
        add_box(bm_boot, (0.124, 0.162, 0.080), loc=(x_off, -0.012, -0.878), bevel=0.020)
        new_mesh_object(bpy, f"Boot{side_name}", bm_boot, mat_boot, parent=pivot, smooth=True)


def build_townsperson(
    bpy: Any,
    *,
    height_scale: float,
    top_color: tuple[float, float, float],
    sleeve_color: tuple[float, float, float],
    pants_color: tuple[float, float, float],
    hair_color: tuple[float, float, float],
    skin_color: tuple[float, float, float],
    shoe_color: tuple[float, float, float],
    accent_color: tuple[float, float, float],
    long_coat: bool = False,
    beanie: bool = False,
) -> None:
    """Build smooth-shaded, sculpted 1978 townsperson facing -Y with feet at Z=0."""
    mat_top = make_material(bpy, "OutfitTop", top_color, roughness=0.76)
    mat_sleeve = make_material(bpy, "OutfitSleeve", sleeve_color, roughness=0.76)
    mat_pants = make_material(bpy, "OutfitPants", pants_color, roughness=0.82)
    mat_hair = make_material(bpy, "Hair", hair_color, roughness=0.78)
    mat_skin = make_material(bpy, "Skin", skin_color, roughness=0.64)
    mat_shoe = make_material(bpy, "Shoes", shoe_color, roughness=0.68)
    mat_accent = make_material(bpy, "Accent", accent_color, roughness=0.70)
    mat_eye = make_material(bpy, "Eyes", (0.05, 0.05, 0.07), roughness=0.25)

    s = height_scale
    hip_z = 0.86 * s

    # Articulated pivots (EXACT coordinates preserved!)
    torso_pivot = make_empty(bpy, "TorsoPivot", (0.0, 0.0, hip_z))
    head_pivot = make_empty(bpy, "HeadPivot", (0.0, 0.0, 0.56 * s), parent=torso_pivot)
    arm_right_pivot = make_empty(bpy, "ArmRightPivot", (-0.24 * s, 0.0, 0.47 * s), parent=torso_pivot)
    arm_left_pivot = make_empty(bpy, "ArmLeftPivot", (0.24 * s, 0.0, 0.47 * s), parent=torso_pivot)
    leg_right_pivot = make_empty(bpy, "LegRightPivot", (-0.11 * s, 0.0, hip_z))
    leg_left_pivot = make_empty(bpy, "LegLeftPivot", (0.11 * s, 0.0, hip_z))

    # --- Sculpted Lofted Torso ---
    bm_torso = bmesh.new()
    if long_coat:
        add_lofted_tube(
            bm_torso,
            [
                (0.0, 0.0, -0.22 * s, 0.232 * s, 0.150 * s),       # Flared autumn coat hem
                (0.0, 0.0, 0.02 * s, 0.212 * s, 0.136 * s),        # Hips
                (0.0, 0.0, 0.18 * s, 0.194 * s, 0.126 * s),        # Waist
                (0.0, -0.004 * s, 0.36 * s, 0.214 * s, 0.134 * s), # Chest
                (0.0, 0.0, 0.49 * s, 0.210 * s, 0.122 * s),        # Natural shoulder slope
                (0.0, 0.006 * s, 0.555 * s, 0.106 * s, 0.096 * s), # Neckline
            ],
            segments=18,
        )
    else:
        # Jacket / sweater terminates cleanly at the waist hem (trouser pelvis sits below!)
        add_lofted_tube(
            bm_torso,
            [
                (0.0, 0.0, 0.10 * s, 0.192 * s, 0.126 * s),        # Waist hem
                (0.0, 0.0, 0.20 * s, 0.196 * s, 0.128 * s),        # Lower torso
                (0.0, -0.004 * s, 0.35 * s, 0.212 * s, 0.132 * s), # Ribcage / chest
                (0.0, 0.0, 0.48 * s, 0.206 * s, 0.120 * s),        # Natural shoulder slope
                (0.0, 0.006 * s, 0.555 * s, 0.104 * s, 0.094 * s), # Collar base
            ],
            segments=18,
        )
    new_mesh_object(bpy, "TownTorso", bm_torso, mat_top, parent=torso_pivot, smooth=True)

    # Matching trouser pelvis hip block bridging cleanly into legs (prevents leotard/gap look)
    if not long_coat:
        bm_pelvis = bmesh.new()
        add_lofted_tube(
            bm_pelvis,
            [
                (0.0, 0.0, -0.06 * s, 0.194 * s, 0.118 * s),
                (0.0, 0.0, 0.04 * s, 0.198 * s, 0.124 * s),
                (0.0, 0.0, 0.13 * s, 0.192 * s, 0.122 * s),
            ],
            segments=18,
        )
        new_mesh_object(bpy, "TownPelvis", bm_pelvis, mat_pants, parent=torso_pivot, smooth=True)

    # Collar / Scarf / Jacket trim
    bm_acc = bmesh.new()
    if long_coat:
        # Plush wrapped knit scarf + draped front tail
        add_lofted_tube(
            bm_acc,
            [
                (0.0, 0.0, 0.515 * s, 0.130 * s, 0.120 * s),
                (0.0, 0.0, 0.565 * s, 0.138 * s, 0.126 * s),
                (0.0, 0.0, 0.602 * s, 0.124 * s, 0.114 * s),
            ],
            segments=16,
        )
        add_box(
            bm_acc,
            (0.080 * s, 0.032 * s, 0.23 * s),
            loc=(0.072 * s, -0.134 * s, 0.42 * s),
            rot=(0.06, 0.0, -0.08),
            bevel=0.010 * s,
        )
    else:
        # Ribbed knit collar + ribbed waist hem band
        add_lofted_tube(
            bm_acc,
            [
                (0.0, 0.005 * s, 0.53 * s, 0.112 * s, 0.102 * s),
                (0.0, 0.005 * s, 0.585 * s, 0.108 * s, 0.098 * s),
            ],
            segments=16,
        )
        add_lofted_tube(
            bm_acc,
            [
                (0.0, 0.0, 0.095 * s, 0.198 * s, 0.130 * s),
                (0.0, 0.0, 0.148 * s, 0.198 * s, 0.130 * s),
            ],
            segments=18,
        )
    new_mesh_object(bpy, "TownAccent", bm_acc, mat_accent, parent=torso_pivot, smooth=True)

    # --- Smooth Sculpted Head ---
    bm_head = bmesh.new()
    add_lofted_tube(
        bm_head,
        [
            (0.0, 0.0, -0.01 * s, 0.066 * s, 0.068 * s),
            (0.0, 0.0, 0.06 * s, 0.062 * s, 0.064 * s),
            (0.0, 0.0, 0.10 * s, 0.066 * s, 0.068 * s),
        ],
        segments=14,
    )
    add_sculpted_head(bm_head, scale=s, center_z=0.175, myers_mask=False)
    new_mesh_object(bpy, "TownHead", bm_head, mat_skin, parent=head_pivot, smooth=True)

    # Expressive smooth dark eyes & subtle brows resting cleanly on sculpted orbital sockets
    bm_eyes = bmesh.new()
    for sx in (-1.0, 1.0):
        add_uv_sphere(
            bm_eyes,
            0.017 * s,
            segments=10,
            rings=8,
            loc=(sx * 0.042 * s, -0.113 * s, 0.188 * s),
            scale=(1.08, 0.68, 0.96),
        )
        add_uv_sphere(
            bm_eyes,
            0.015 * s,
            segments=8,
            rings=6,
            loc=(sx * 0.042 * s, -0.118 * s, 0.212 * s),
            rot=(0.0, 0.0, sx * 0.26),
            scale=(1.32, 0.40, 0.24),
        )
    new_mesh_object(bpy, "TownEyes", bm_eyes, mat_eye, parent=head_pivot, smooth=True)

    # --- Sculpted Hair or Knit Beanie ---
    bm_hair = bmesh.new()
    if beanie:
        # Raised slightly on forehead so eyes & brows remain completely visible
        add_uv_sphere(
            bm_hair,
            0.125 * s,
            segments=18,
            rings=12,
            loc=(0.0, 0.012 * s, 0.258 * s),
            rot=(0.12, 0.0, 0.0),
            scale=(0.98, 1.04, 0.82),
        )
        # Rolled beanie cuff hugging the forehead cleanly above the brows (no origin-pivot visor shift!)
        add_lofted_tube(
            bm_hair,
            [
                (0.0, 0.010 * s, 0.226 * s, 0.122 * s, 0.130 * s),
                (0.0, 0.012 * s, 0.250 * s, 0.128 * s, 0.136 * s),
                (0.0, 0.014 * s, 0.272 * s, 0.122 * s, 0.130 * s),
            ],
            segments=18,
        )
        # Soft knit pom-pom
        add_uv_sphere(bm_hair, 0.042 * s, segments=12, rings=10, loc=(0.0, 0.026 * s, 0.368 * s))
        new_mesh_object(bpy, "TownBeanie", bm_hair, mat_accent, parent=head_pivot, smooth=True)
    else:
        # Cohesive 1970s parted swept hair silhouette (no temple nubs!)
        add_uv_sphere(
            bm_hair,
            0.130 * s,
            segments=18,
            rings=12,
            loc=(0.0, 0.018 * s, 0.234 * s),
            rot=(0.14, 0.0, 0.0),
            scale=(0.98, 1.06, 0.78),
        )
        # Soft swept fringe across forehead
        add_uv_sphere(
            bm_hair,
            0.095 * s,
            segments=14,
            rings=10,
            loc=(0.012 * s, -0.028 * s, 0.278 * s),
            rot=(0.24, -0.10, 0.08),
            scale=(1.18, 0.96, 0.56),
        )
        # Layered back hair & feathered side sweeps
        add_lofted_tube(
            bm_hair,
            [
                (0.0, 0.078 * s, 0.105 * s, 0.098 * s, 0.048 * s),
                (0.0, 0.072 * s, 0.175 * s, 0.118 * s, 0.072 * s),
                (0.0, 0.046 * s, 0.255 * s, 0.122 * s, 0.088 * s),
            ],
            segments=16,
        )
        for sx in (-1.0, 1.0):
            add_uv_sphere(
                bm_hair,
                0.052 * s,
                segments=10,
                rings=8,
                loc=(sx * 0.105 * s, 0.016 * s, 0.200 * s),
                rot=(0.18, sx * 0.14, 0.0),
                scale=(0.54, 1.12, 1.36),
            )
        new_mesh_object(bpy, "TownHair", bm_hair, mat_hair, parent=head_pivot, smooth=True)

    # --- Seamless Deltoid-to-Wrist Tapered Arms tucked into shoulders ---
    for side_name, pivot, x_sign in (
        ("Right", arm_right_pivot, -1.0),
        ("Left", arm_left_pivot, 1.0),
    ):
        bm_arm = bmesh.new()
        add_lofted_tube(
            bm_arm,
            [
                (-x_sign * 0.040 * s, 0.000, 0.018 * s, 0.036 * s, 0.042 * s),   # Seamless shoulder dome
                (-x_sign * 0.024 * s, 0.000, 0.002 * s, 0.056 * s, 0.060 * s),   # Upper deltoid
                (-x_sign * 0.010 * s, 0.000, -0.035 * s, 0.062 * s, 0.066 * s),  # Shoulder crease
                (-x_sign * 0.004 * s, -0.004 * s, -0.14 * s, 0.058 * s, 0.062 * s),
                (0.000, -0.008 * s, -0.24 * s, 0.054 * s, 0.058 * s),
                (x_sign * 0.002 * s, -0.022 * s, -0.36 * s, 0.050 * s, 0.053 * s),
                (x_sign * 0.004 * s, -0.036 * s, -0.47 * s, 0.042 * s, 0.044 * s),
            ],
            segments=12,
        )
        new_mesh_object(bpy, f"TownArm{side_name}", bm_arm, mat_sleeve, parent=pivot, smooth=True)

        bm_hand = bmesh.new()
        add_sculpted_hand(
            bm_hand,
            loc=(x_sign * 0.004 * s, -0.040 * s, -0.51 * s),
            scale=0.88 * s,
            x_sign=x_sign,
            gripping=False,
        )
        new_mesh_object(bpy, f"TownHand{side_name}", bm_hand, mat_skin, parent=pivot, smooth=True)

    # --- Tapered Trousers & Rounded Sneakers/Shoes (soles flush at world Z = 0) ---
    for side_name, pivot, x_off in (
        ("Right", leg_right_pivot, -0.006 * s),
        ("Left", leg_left_pivot, 0.006 * s),
    ):
        bm_leg = bmesh.new()
        add_lofted_tube(
            bm_leg,
            [
                (x_off, 0.000, 0.02 * s, 0.088 * s, 0.094 * s),
                (x_off, -0.004 * s, -0.20 * s, 0.082 * s, 0.086 * s),
                (x_off, -0.004 * s, -0.40 * s, 0.072 * s, 0.076 * s),
                (x_off, 0.006 * s, -0.58 * s, 0.074 * s, 0.078 * s),
                (x_off, 0.004 * s, -hip_z + 0.10 * s, 0.064 * s, 0.068 * s),
            ],
            segments=14,
        )
        new_mesh_object(bpy, f"TownLeg{side_name}", bm_leg, mat_pants, parent=pivot, smooth=True)

        bm_shoe = bmesh.new()
        sole_z = -hip_z
        add_box(
            bm_shoe,
            (0.112 * s, 0.208 * s, 0.036 * s),
            loc=(x_off, -0.032 * s, sole_z + 0.018 * s),
            bevel=0.010 * s,
        )
        add_uv_sphere(
            bm_shoe,
            0.056 * s,
            segments=12,
            rings=8,
            loc=(x_off, -0.084 * s, sole_z + 0.052 * s),
            scale=(0.94, 1.24, 0.72),
        )
        add_box(
            bm_shoe,
            (0.108 * s, 0.140 * s, 0.072 * s),
            loc=(x_off, -0.008 * s, sole_z + 0.052 * s),
            bevel=0.018 * s,
        )
        new_mesh_object(bpy, f"TownShoe{side_name}", bm_shoe, mat_shoe, parent=pivot, smooth=True)


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "the-shape"))
    if variant == "the-shape":
        build_the_shape(bpy)
    elif variant == "townsperson-jacket":
        build_townsperson(
            bpy,
            height_scale=0.98,
            top_color=(0.64, 0.13, 0.16),
            sleeve_color=(0.86, 0.80, 0.66),
            pants_color=(0.16, 0.24, 0.40),
            hair_color=(0.24, 0.14, 0.07),
            skin_color=(0.84, 0.67, 0.56),
            shoe_color=(0.86, 0.84, 0.80),
            accent_color=(0.88, 0.74, 0.24),
        )
    elif variant == "townsperson-coat":
        build_townsperson(
            bpy,
            height_scale=1.02,
            top_color=(0.66, 0.48, 0.24),
            sleeve_color=(0.62, 0.44, 0.22),
            pants_color=(0.16, 0.15, 0.18),
            hair_color=(0.16, 0.12, 0.10),
            skin_color=(0.56, 0.39, 0.29),
            shoe_color=(0.18, 0.12, 0.08),
            accent_color=(0.68, 0.20, 0.16),
            long_coat=True,
            beanie=True,
        )
    elif variant == "townsperson-sweater":
        build_townsperson(
            bpy,
            height_scale=0.94,
            top_color=(0.14, 0.44, 0.42),
            sleeve_color=(0.14, 0.44, 0.42),
            pants_color=(0.40, 0.27, 0.17),
            hair_color=(0.56, 0.34, 0.14),
            skin_color=(0.86, 0.70, 0.60),
            shoe_color=(0.22, 0.16, 0.12),
            accent_color=(0.84, 0.78, 0.68),
        )
    else:
        raise ValueError(f"Unknown character variant: {variant}")
