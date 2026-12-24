"""Procedural Blender generators for Night of the Shape articulated characters.

Produces smooth-shaded, sculpted 1978 horror characters with named limb pivot
Empties so Babylon.js can animate walking, stalking, head-tilts, knife slashes,
and cinematic kill cams directly without rigging bloat:
  - TorsoPivot, HeadPivot, ArmLeftPivot, ArmRightPivot, LegLeftPivot, LegRightPivot

Variants (via params["variant"]):
  - "the-shape"           : Tall pale-masked slasher in dark navy coveralls + kitchen knife
  - "jason-slasher"       : Broad-shouldered hockey-masked camp slasher in dark utility jacket + machete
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


def new_mixed_mesh_object(
    bpy: Any,
    name: str,
    bm_smooth: bmesh.types.BMesh,
    bm_flat: bmesh.types.BMesh,
    mat: Any,
    parent: Any | None = None,
) -> Any:
    """Combine smooth and flat geometry sharing one material & parent into a single draw call."""
    bmesh.ops.recalc_face_normals(bm_smooth, faces=bm_smooth.faces)
    bmesh.ops.recalc_face_normals(bm_flat, faces=bm_flat.faces)
    for f in bm_smooth.faces:
        f.smooth = True
    for f in bm_flat.faces:
        f.smooth = False
    bm_flat.verts.index_update()
    vert_map = {v.index: bm_smooth.verts.new(v.co) for v in bm_flat.verts}
    for f in bm_flat.faces:
        try:
            nf = bm_smooth.faces.new([vert_map[v.index] for v in f.verts])
            nf.smooth = False
        except ValueError:
            pass
    bm_flat.free()

    mesh = bpy.data.meshes.new(name)
    bm_smooth.to_mesh(mesh)
    bm_smooth.free()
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
            segments=1,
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
    u_seg = 22 if myers_mask else 18
    v_seg = 16 if myers_mask else 13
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
            segments=8,
            rings=6,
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
        segments=8,
        rings=6,
        loc=(lx, ly, lz),
        scale=(0.82, 0.96, 1.12),
    )
    if gripping:
        # Curled fingers wrapped snugly around the kitchen knife handle
        add_uv_sphere(
            bm,
            0.040 * scale,
            segments=8,
            rings=6,
            loc=(lx + x_sign * 0.014 * scale, ly - 0.022 * scale, lz - 0.022 * scale),
            scale=(0.72, 1.08, 0.78),
        )
        # Thumb braced along upper side of handle
        add_uv_sphere(
            bm,
            0.022 * scale,
            segments=6,
            rings=5,
            loc=(lx - x_sign * 0.026 * scale, ly - 0.024 * scale, lz + 0.018 * scale),
            rot=(0.35, 0.0, 0.0),
            scale=(0.75, 1.35, 0.75),
        )
    else:
        # Relaxed slightly curled fingers & thumb
        add_uv_sphere(
            bm,
            0.036 * scale,
            segments=8,
            rings=6,
            loc=(lx, ly - 0.012 * scale, lz - 0.042 * scale),
            scale=(0.78, 0.68, 1.15),
        )
        add_uv_sphere(
            bm,
            0.019 * scale,
            segments=6,
            rings=5,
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


def add_hockey_mask_shell(bm: bmesh.types.BMesh, center_z: float = 0.200) -> None:
    """Sculpt a contoured curved fiberglass hockey mask sitting snugly over the front face (-Y)."""
    u_seg = 18
    v_seg = 14
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=u_seg, v_segments=v_seg, radius=1.0)
    # Keep front hemisphere shell (ny < 0.14) and thicken slightly into a smooth contoured mask plate
    front_verts = [v for v in tmp.verts if v.co.y < 0.22]
    keep_set = set(front_verts)
    del_verts = [v for v in tmp.verts if v not in keep_set]
    if del_verts:
        bmesh.ops.delete(tmp, geom=del_verts, context="VERTS")

    for v in tmp.verts:
        nx, ny, nz = v.co.x, v.co.y, v.co.z
        # Slightly wider oval forehead tapering smoothly to rounded chin
        jaw_t = max(0.0, -nz)
        rx = 0.126 * (1.0 - 0.22 * (jaw_t**1.4))
        ry = 0.144
        rz = 0.160
        x = nx * rx
        y = ny * ry - 0.016
        z = nz * rz
        # Subtle nose dome ridge & slight brow contour
        nose_ridge = math.exp(-((nx / 0.18) ** 2 + ((nz + 0.06) / 0.24) ** 2))
        y -= 0.014 * nose_ridge
        # Bring chin curve slightly forward for authentic curved goalie mask profile
        if nz < -0.2:
            chin_fwd = math.exp(-((nx / 0.55) ** 2 + ((nz + 0.65) / 0.38) ** 2))
            y -= 0.014 * chin_fwd
        v.co.x = x
        v.co.y = y
        v.co.z = z + center_z

    # Solidify the mask shell with crisp ~12mm fiberglass thickness
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    if tmp.faces:
        res = bmesh.ops.extrude_face_region(tmp, geom=list(tmp.faces))
        extruded_verts = [g for g in res["geom"] if isinstance(g, bmesh.types.BMVert)]
        for ev in extruded_verts:
            ev.co.y += 0.014
    merge_tmp(bm, tmp)


def build_jason_slasher(bpy: Any) -> None:
    """Build tall imposing Jason Voorhees-inspired camp slasher facing -Y (~1.96m tall)."""
    mat_jacket = make_material(bpy, "JasonJacket", (0.14, 0.16, 0.12), roughness=0.86)
    mat_shirt = make_material(bpy, "JasonShirt", (0.08, 0.09, 0.11), roughness=0.82)
    mat_pants = make_material(bpy, "JasonPants", (0.13, 0.12, 0.10), roughness=0.84)
    mat_mask = make_material(bpy, "HockeyMask", (0.86, 0.82, 0.72), roughness=0.40)
    mat_chevron = make_material(bpy, "MaskChevronRed", (0.68, 0.08, 0.08), roughness=0.46)
    mat_dark = make_material(bpy, "MaskDark", (0.04, 0.04, 0.05), roughness=0.86)
    mat_skin = make_material(bpy, "JasonSkin", (0.56, 0.54, 0.46), roughness=0.74)
    mat_steel = make_material(
        bpy, "MacheteSteel", (0.78, 0.81, 0.85), roughness=0.22, metallic=0.92
    )

    # Exact same named limb pivots as The Shape so ALL 5 kill cams & animations align seamlessly!
    torso_pivot = make_empty(bpy, "TorsoPivot", (0.0, 0.0, 0.94))
    head_pivot = make_empty(bpy, "HeadPivot", (0.0, 0.0, 0.62), parent=torso_pivot)
    arm_right_pivot = make_empty(bpy, "ArmRightPivot", (-0.28, 0.0, 0.52), parent=torso_pivot)
    arm_left_pivot = make_empty(bpy, "ArmLeftPivot", (0.28, 0.0, 0.52), parent=torso_pivot)
    leg_right_pivot = make_empty(bpy, "LegRightPivot", (-0.125, 0.0, 0.94))
    leg_left_pivot = make_empty(bpy, "LegLeftPivot", (0.125, 0.0, 0.94))

    # --- Inner Charcoal Work Shirt & Broad Open Utility Jacket ---
    bm_shirt = bmesh.new()
    add_lofted_tube(
        bm_shirt,
        [
            (0.0, 0.00, 0.06, 0.205, 0.128),
            (0.0, 0.00, 0.22, 0.210, 0.132),
            (0.0, -0.006, 0.42, 0.238, 0.144),
            (0.0, -0.004, 0.55, 0.220, 0.128),
            (0.0, 0.006, 0.615, 0.118, 0.104),
        ],
        segments=18,
    )
    new_mesh_object(bpy, "JasonUnderShirt", bm_shirt, mat_shirt, parent=torso_pivot, smooth=True)

    # Dark muddy trousers pelvis block bridging cleanly to legs
    bm_pelvis = bmesh.new()
    add_lofted_tube(
        bm_pelvis,
        [
            (0.0, 0.00, -0.06, 0.214, 0.134),
            (0.0, 0.00, 0.06, 0.218, 0.138),
            (0.0, 0.00, 0.15, 0.212, 0.134),
        ],
        segments=18,
    )
    new_mesh_object(bpy, "JasonPelvis", bm_pelvis, mat_pants, parent=torso_pivot, smooth=True)

    # Heavy open olive-brown utility jacket shell (smooth body + crisp flat-beveled front flaps & pockets)
    bm_jacket = bmesh.new()
    add_lofted_tube(
        bm_jacket,
        [
            (0.0, 0.020, 0.02, 0.228, 0.138),
            (0.0, 0.018, 0.20, 0.232, 0.142),
            (0.0, 0.014, 0.38, 0.254, 0.152),
            (0.0, 0.010, 0.52, 0.268, 0.150),
            (0.0, 0.012, 0.585, 0.234, 0.130),
            (0.0, 0.018, 0.635, 0.128, 0.110),
        ],
        segments=20,
    )
    # High turned-up collar behind neck
    add_lofted_tube(
        bm_jacket,
        [
            (0.0, 0.022, 0.60, 0.126, 0.112),
            (0.0, 0.030, 0.685, 0.136, 0.122),
        ],
        segments=14,
    )

    # Crisp canvas front jacket panels, lapels & utility pockets (flat-shaded, merged into JasonUtilityJacket)
    bm_jacket_panels = bmesh.new()
    for sx in (-1.0, 1.0):
        add_box(bm_jacket_panels, (0.148, 0.030, 0.53), loc=(sx * 0.140, -0.140, 0.30), bevel=0.005)
        add_box(
            bm_jacket_panels,
            (0.082, 0.075, 0.095),
            loc=(sx * 0.108, -0.105, 0.595),
            rot=(0.0, 0.0, sx * -0.34),
            bevel=0.006,
        )
        add_box(bm_jacket_panels, (0.104, 0.018, 0.118), loc=(sx * 0.150, -0.158, 0.165), bevel=0.004)
        add_box(bm_jacket_panels, (0.110, 0.022, 0.026), loc=(sx * 0.150, -0.160, 0.222), bevel=0.003)
        add_box(bm_jacket_panels, (0.096, 0.018, 0.100), loc=(sx * 0.140, -0.156, 0.425), bevel=0.004)
        add_box(bm_jacket_panels, (0.102, 0.022, 0.024), loc=(sx * 0.140, -0.158, 0.474), bevel=0.003)
    new_mixed_mesh_object(
        bpy, "JasonUtilityJacket", bm_jacket, bm_jacket_panels, mat_jacket, parent=torso_pivot
    )

    # Heavy belt & buckle around waist
    bm_belt = bmesh.new()
    add_lofted_tube(
        bm_belt,
        [
            (0.0, 0.0, 0.115, 0.220, 0.140),
            (0.0, 0.0, 0.165, 0.220, 0.140),
        ],
        segments=18,
    )
    new_mesh_object(bpy, "JasonBelt", bm_belt, mat_dark, parent=torso_pivot, smooth=False)

    # --- Sculpted Head + Iconic Weathered Hockey Mask ---
    bm_head = bmesh.new()
    add_lofted_tube(
        bm_head,
        [
            (0.0, 0.006, -0.02, 0.086, 0.086),
            (0.0, 0.004, 0.055, 0.082, 0.082),
            (0.0, 0.002, 0.110, 0.086, 0.088),
        ],
        segments=16,
    )
    # Bald imposing scarred skull under the hockey mask
    add_sculpted_head(bm_head, scale=1.03, center_z=0.200, myers_mask=False)
    new_mesh_object(bpy, "JasonHead", bm_head, mat_skin, parent=head_pivot, smooth=True)

    # Contoured aged-ivory fiberglass hockey mask plate
    bm_mask = bmesh.new()
    add_hockey_mask_shell(bm_mask, center_z=0.202)
    new_mesh_object(bpy, "JasonHockeyMask", bm_mask, mat_mask, parent=head_pivot, smooth=True)

    # Classic red forehead chevron + red side cheek chevrons flush on mask surface
    bm_chev = bmesh.new()
    # Forehead inverted chevron (V pointing down between brows)
    add_box(bm_chev, (0.046, 0.018, 0.014), loc=(-0.016, -0.138, 0.282), rot=(0.24, 0.0, 0.62), bevel=0.002)
    add_box(bm_chev, (0.046, 0.018, 0.014), loc=(0.016, -0.138, 0.282), rot=(0.24, 0.0, -0.62), bevel=0.002)
    # Left & right red cheek chevrons angled cleanly along outer cheeks
    for sx in (-1.0, 1.0):
        add_box(
            bm_chev,
            (0.046, 0.018, 0.015),
            loc=(sx * 0.064, -0.129, 0.170),
            rot=(-0.06, sx * -0.44, sx * -0.24),
            bevel=0.002,
        )
    new_mesh_object(bpy, "JasonMaskChevrons", bm_chev, mat_chevron, parent=head_pivot, smooth=False)

    # Dark eye cutouts, hockey mask air-ventilation holes, and contoured elastic head straps
    bm_dark_head = bmesh.new()
    # Deep shadowed almond eye holes
    for sx in (-1.0, 1.0):
        add_uv_sphere(
            bm_dark_head,
            0.028,
            segments=12,
            rings=8,
            loc=(sx * 0.044, -0.148, 0.220),
            rot=(0.0, 0.0, sx * -0.10),
            scale=(1.22, 0.42, 0.68),
        )
    # Iconic hockey mask ventilation hole pattern (brow, cheeks, nose/mouth grid)
    vent_coords = (
        # Upper forehead row
        (-0.042, -0.130, 0.302),
        (0.000, -0.136, 0.308),
        (0.042, -0.130, 0.302),
        # Lower cheek vents
        (-0.062, -0.128, 0.144),
        (-0.042, -0.139, 0.132),
        (0.062, -0.128, 0.144),
        (0.042, -0.139, 0.132),
        # Chin / mouth vent cluster
        (-0.022, -0.147, 0.126),
        (0.000, -0.150, 0.128),
        (0.022, -0.147, 0.126),
        (-0.018, -0.142, 0.104),
        (0.018, -0.142, 0.104),
    )
    for vx, vy, vz in vent_coords:
        add_uv_sphere(bm_dark_head, 0.0085, segments=8, rings=6, loc=(vx, vy, vz), scale=(1.0, 0.55, 1.0))

    # Elastic head harness straps hugging snugly around the skull & crown (zero sticking-out fin!)
    add_lofted_tube(
        bm_dark_head,
        [
            (0.0, 0.006, 0.205, 0.125, 0.135),
            (0.0, 0.006, 0.232, 0.125, 0.135),
        ],
        segments=18,
    )
    # Curved top crown strap hugging the cranium back to the horizontal band
    add_uv_sphere(
        bm_dark_head,
        0.136,
        segments=16,
        rings=12,
        loc=(0.0, 0.012, 0.214),
        scale=(0.14, 0.98, 1.02),
    )
    new_mesh_object(bpy, "JasonMaskDetails", bm_dark_head, mat_dark, parent=head_pivot, smooth=True)

    # --- Left Arm (heavy jacket sleeve + sculpted hand) ---
    bm_arm_l = bmesh.new()
    add_lofted_tube(
        bm_arm_l,
        [
            (-0.046, 0.000, 0.026, 0.044, 0.050),
            (-0.028, 0.000, 0.006, 0.072, 0.078),
            (-0.014, 0.000, -0.035, 0.080, 0.084),
            (-0.006, -0.004, -0.15, 0.076, 0.080),
            (0.000, -0.008, -0.27, 0.070, 0.074),
            (0.004, -0.028, -0.40, 0.064, 0.068),
            (0.006, -0.050, -0.53, 0.054, 0.058),
        ],
        segments=14,
    )
    new_mesh_object(bpy, "ArmLeftSleeve", bm_arm_l, mat_jacket, parent=arm_left_pivot, smooth=True)

    bm_hand_l = bmesh.new()
    add_sculpted_hand(bm_hand_l, loc=(0.006, -0.056, -0.58), scale=1.04, x_sign=1.0, gripping=False)
    new_mesh_object(bpy, "HandLeft", bm_hand_l, mat_skin, parent=arm_left_pivot, smooth=True)

    # --- Right Arm (heavy jacket sleeve gripping heavy steel Camp Machete) ---
    bm_arm_r = bmesh.new()
    add_lofted_tube(
        bm_arm_r,
        [
            (0.046, 0.000, 0.026, 0.044, 0.050),
            (0.028, 0.000, 0.006, 0.072, 0.078),
            (0.014, 0.000, -0.035, 0.080, 0.084),
            (0.002, -0.004, -0.15, 0.076, 0.080),
            (-0.010, -0.006, -0.27, 0.072, 0.076),
            (-0.018, -0.078, -0.39, 0.066, 0.068),
            (-0.025, -0.148, -0.495, 0.056, 0.058),
        ],
        segments=14,
    )
    new_mesh_object(bpy, "ArmRightSleeve", bm_arm_r, mat_jacket, parent=arm_right_pivot, smooth=True)

    bm_hand_r = bmesh.new()
    add_sculpted_hand(bm_hand_r, loc=(-0.025, -0.17, -0.52), scale=1.08, x_sign=-1.0, gripping=True)
    new_mesh_object(bpy, "HandRight", bm_hand_r, mat_skin, parent=arm_right_pivot, smooth=True)

    # Heavy Camp Machete mounted in right hand pointing forward (-Y) along the exact same attack line!
    bm_handle = bmesh.new()
    add_box(bm_handle, (0.036, 0.165, 0.048), loc=(-0.025, -0.178, -0.526), rot=(-0.14, 0.0, 0.0), bevel=0.008)
    new_mesh_object(bpy, "MacheteHandle", bm_handle, mat_dark, parent=arm_right_pivot, smooth=True)

    bm_blade = bmesh.new()
    # Heavy steel cross-guard + broad camp machete blade extending cleanly to y = -0.66
    add_box(bm_blade, (0.042, 0.024, 0.076), loc=(-0.025, -0.262, -0.514), rot=(-0.14, 0.0, 0.0), bevel=0.004)
    v_back_top_l = bm_blade.verts.new((-0.031, -0.268, -0.488))
    v_back_top_r = bm_blade.verts.new((-0.019, -0.268, -0.488))
    v_back_bot = bm_blade.verts.new((-0.025, -0.268, -0.548))
    v_mid_top_l = bm_blade.verts.new((-0.031, -0.535, -0.448))
    v_mid_top_r = bm_blade.verts.new((-0.019, -0.535, -0.448))
    v_mid_bot = bm_blade.verts.new((-0.025, -0.535, -0.532))
    v_tip = bm_blade.verts.new((-0.025, -0.665, -0.446))
    bm_blade.faces.new([v_back_top_l, v_mid_top_l, v_mid_top_r, v_back_top_r])
    bm_blade.faces.new([v_back_top_l, v_back_bot, v_mid_bot, v_mid_top_l])
    bm_blade.faces.new([v_back_top_r, v_mid_top_r, v_mid_bot, v_back_bot])
    bm_blade.faces.new([v_back_top_l, v_back_top_r, v_back_bot])
    bm_blade.faces.new([v_mid_top_l, v_tip, v_mid_top_r])
    bm_blade.faces.new([v_mid_top_l, v_mid_bot, v_tip])
    bm_blade.faces.new([v_mid_top_r, v_tip, v_mid_bot])
    new_mesh_object(bpy, "CampMacheteBlade", bm_blade, mat_steel, parent=arm_right_pivot, smooth=False)

    # --- Heavy Work Trousers & Scuffed Combat Boots (down to -0.94 => world Z = 0) ---
    for side_name, pivot, x_off in (
        ("Right", leg_right_pivot, -0.01),
        ("Left", leg_left_pivot, 0.01),
    ):
        bm_leg = bmesh.new()
        add_lofted_tube(
            bm_leg,
            [
                (x_off, 0.000, 0.01, 0.106, 0.112),
                (x_off, -0.005, -0.22, 0.098, 0.104),
                (x_off, -0.006, -0.43, 0.088, 0.092),
                (x_off, 0.008, -0.62, 0.090, 0.094),
                (x_off, 0.005, -0.80, 0.082, 0.086),
            ],
            segments=16,
        )
        new_mesh_object(bpy, f"Leg{side_name}Pant", bm_leg, mat_pants, parent=pivot, smooth=True)

        bm_boot = bmesh.new()
        add_lofted_tube(
            bm_boot,
            [
                (x_off, 0.002, -0.87, 0.072, 0.078),
                (x_off, 0.005, -0.78, 0.070, 0.076),
            ],
            segments=14,
        )
        add_box(bm_boot, (0.134, 0.242, 0.048), loc=(x_off, -0.036, -0.916), bevel=0.012)
        add_uv_sphere(
            bm_boot,
            0.068,
            segments=12,
            rings=8,
            loc=(x_off, -0.096, -0.876),
            scale=(0.96, 1.25, 0.74),
        )
        add_box(bm_boot, (0.128, 0.168, 0.082), loc=(x_off, -0.012, -0.876), bevel=0.020)
        new_mesh_object(bpy, f"Boot{side_name}", bm_boot, mat_dark, parent=pivot, smooth=True)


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


def add_ghost_mask_shell(
    bm: bmesh.types.BMesh,
    *,
    center_z: float = 0.185,
) -> None:
    """Sculpt an elongated stark white weeping-scream mask facing -Y with hollow cheeks & long chin."""
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=20, v_segments=14, radius=1.0)
    # Keep only the front facial mask shell (rear sits cleanly inside the deep black hood)
    rear_verts = [v for v in tmp.verts if v.co.y > 0.14]
    if rear_verts:
        bmesh.ops.delete(tmp, geom=rear_verts, context="VERTS")

    for v in tmp.verts:
        nx, ny, nz = v.co.x, v.co.y, v.co.z
        # Elongated ghostly proportions: high oval brow, pinched hollow cheeks, long drawn chin
        if nz >= 0.0:
            x = nx * (0.106 - 0.012 * nz * nz)
            z = nz * 0.132
        else:
            # Taper cheeks inward and stretch jaw downward into classic scream silhouette
            lower = -nz
            cheek_pinch = 1.0 - 0.34 * lower - 0.18 * (lower**2)
            x = nx * 0.106 * max(0.36, cheek_pinch)
            z = nz * 0.172

        # Forward mask curvature: prominent cheekbones/brow, subtle hollow under eyes
        frontness = max(0.0, -ny)
        y = ny * 0.122
        # Slight gaunt cheek hollows flanking the elongated scream mouth
        if -0.58 < nz < 0.08 and 0.25 < abs(nx) < 0.78:
            hollow = (1.0 - abs(abs(nx) - 0.50) / 0.28) * (1.0 - abs(nz + 0.24) / 0.36)
            y += max(0.0, hollow) * frontness * 0.018
        # Subtle nose ridge down centerline
        if -0.18 < nz < 0.28 and abs(nx) < 0.22:
            ridge = (1.0 - abs(nx) / 0.22) * (1.0 - abs(nz - 0.04) / 0.26)
            y -= max(0.0, ridge) * frontness * 0.016
        # Slight recessed groove around the elongated mouth
        if -0.78 < nz < -0.18 and abs(nx) < 0.28:
            m_rec = (1.0 - abs(nx) / 0.28) * (1.0 - abs(nz + 0.48) / 0.32)
            y += max(0.0, m_rec) * frontness * 0.014

        v.co.x = x
        v.co.y = y - 0.012
        v.co.z = z + center_z

    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    if tmp.faces:
        res = bmesh.ops.extrude_face_region(tmp, geom=list(tmp.faces))
        extruded_verts = [g for g in res["geom"] if isinstance(g, bmesh.types.BMVert)]
        for ev in extruded_verts:
            ev.co.y += 0.012
    merge_tmp(bm, tmp)


def build_ghost_slasher(bpy: Any) -> None:
    """Build hooded Ghostface-inspired slasher facing -Y (~1.90m tall) with screaming mask & hunting knife."""
    mat_robe = make_material(bpy, "GhostRobe", (0.052, 0.055, 0.068), roughness=0.86)
    mat_trim = make_material(bpy, "GhostRobeTrim", (0.095, 0.102, 0.124), roughness=0.76)
    mat_mask = make_material(bpy, "GhostMaskWhite", (0.93, 0.93, 0.91), roughness=0.36)
    mat_void = make_material(bpy, "GhostVoidBlack", (0.012, 0.012, 0.016), roughness=0.95)
    mat_leather = make_material(bpy, "GhostLeather", (0.075, 0.078, 0.088), roughness=0.40)
    mat_steel = make_material(
        bpy, "HuntingKnifeSteel", (0.88, 0.91, 0.95), roughness=0.12, metallic=0.96
    )

    # Exact same named limb pivots as The Shape & Jason so ALL 5 kill cams & animations align seamlessly!
    torso_pivot = make_empty(bpy, "TorsoPivot", (0.0, 0.0, 0.94))
    head_pivot = make_empty(bpy, "HeadPivot", (0.0, 0.0, 0.62), parent=torso_pivot)
    arm_right_pivot = make_empty(bpy, "ArmRightPivot", (-0.28, 0.0, 0.52), parent=torso_pivot)
    arm_left_pivot = make_empty(bpy, "ArmLeftPivot", (0.28, 0.0, 0.52), parent=torso_pivot)
    leg_right_pivot = make_empty(bpy, "LegRightPivot", (-0.125, 0.0, 0.94))
    leg_left_pivot = make_empty(bpy, "LegLeftPivot", (0.125, 0.0, 0.94))

    # --- Flowing Hooded Black Robe Torso, Smooth Draped Shoulder Shroud & Flared Tunic Skirt ---
    bm_torso = bmesh.new()
    add_lofted_tube(
        bm_torso,
        [
            (0.0, 0.008, -0.36, 0.278, 0.184),  # Flared lower robe skirt hem (mid-thigh drape)
            (0.0, 0.006, -0.18, 0.252, 0.166),  # Upper thigh robe drape
            (0.0, 0.002, 0.02, 0.224, 0.144),   # Hips
            (0.0, 0.000, 0.17, 0.194, 0.126),   # Belted waist cinch
            (0.0, -0.004, 0.36, 0.228, 0.144),  # Chest drape
            (0.0, -0.004, 0.51, 0.260, 0.152),  # Draped cloak shoulders
            (0.0, 0.004, 0.59, 0.214, 0.132),   # Mantle slope
            (0.0, 0.010, 0.64, 0.136, 0.118),   # Wide cowl neck base
        ],
        segments=22,
    )
    # Smooth draped capelet shroud flowing from cowl neck over upper shoulders & upper back
    add_lofted_tube(
        bm_torso,
        [
            (0.0, 0.014, 0.34, 0.285, 0.168),   # Flowing shoulder capelet hem
            (0.0, 0.008, 0.48, 0.276, 0.164),   # Outer deltoid drape
            (0.0, 0.006, 0.58, 0.228, 0.142),   # Upper trapezius curve
            (0.0, 0.010, 0.65, 0.142, 0.124),   # Seamless merge into hood neck
        ],
        segments=22,
    )
    new_mesh_object(bpy, "GhostTorsoRobe", bm_torso, mat_robe, parent=torso_pivot, smooth=True)

    # Belted waist sash & sleek hanging cloth ties catching moonlight
    bm_trim = bmesh.new()
    add_lofted_tube(
        bm_trim,
        [
            (0.0, -0.002, 0.136, 0.204, 0.134),
            (0.0, -0.002, 0.196, 0.204, 0.134),
        ],
        segments=20,
    )
    # Two smooth draped sash tails hanging cleanly down the front-left hip
    add_lofted_tube(
        bm_trim,
        [
            (0.072, -0.168, -0.22, 0.022, 0.010),
            (0.078, -0.152, -0.04, 0.026, 0.012),
            (0.082, -0.132, 0.145, 0.026, 0.012),
        ],
        segments=10,
    )
    add_lofted_tube(
        bm_trim,
        [
            (0.028, -0.172, -0.14, 0.019, 0.009),
            (0.036, -0.154, 0.00, 0.023, 0.011),
            (0.044, -0.134, 0.145, 0.024, 0.012),
        ],
        segments=10,
    )
    new_mesh_object(bpy, "GhostRobeTrim", bm_trim, mat_trim, parent=torso_pivot, smooth=True)

    # --- Deep Black Hooded Cowl & Iconic Elongated White Weeping-Scream Mask ---
    bm_void_head = bmesh.new()
    # Dark shadowed inner head/neck volume seated inside the cowl behind the mask
    add_lofted_tube(
        bm_void_head,
        [
            (0.0, 0.008, -0.02, 0.095, 0.095),
            (0.0, 0.008, 0.08, 0.092, 0.094),
            (0.0, 0.012, 0.20, 0.114, 0.120),
            (0.0, 0.016, 0.30, 0.098, 0.106),
        ],
        segments=14,
    )

    # Outer sculpted deep arched hood wrapping over crown, framing cheeks, and sweeping back smoothly
    bm_hood = bmesh.new()
    tmp_hood = bmesh.new()
    bmesh.ops.create_uvsphere(tmp_hood, u_segments=20, v_segments=14, radius=1.0)
    front_cut = [v for v in tmp_hood.verts if v.co.y < -0.58 and -0.82 < v.co.z < 0.72]
    if front_cut:
        bmesh.ops.delete(tmp_hood, geom=front_cut, context="VERTS")
    for v in tmp_hood.verts:
        nx, ny, nz = v.co.x, v.co.y, v.co.z
        x = nx * (0.146 + max(0.0, -nz) * 0.028)
        y = ny * 0.164 + (0.040 if ny > 0.25 else 0.0)
        z = nz * 0.178 + 0.204
        # Smooth pointed draped hood peak sweeping backward at upper crown
        if ny > 0.35 and nz > 0.12:
            peak = (ny - 0.35) * (1.0 - abs(nz - 0.45) / 0.68)
            y += max(0.0, peak) * 0.092
            z += max(0.0, peak) * 0.028
        v.co.x = x
        v.co.y = y
        v.co.z = z
    bmesh.ops.recalc_face_normals(tmp_hood, faces=tmp_hood.faces)
    if tmp_hood.faces:
        res = bmesh.ops.extrude_face_region(tmp_hood, geom=list(tmp_hood.faces))
        extruded_verts = [g for g in res["geom"] if isinstance(g, bmesh.types.BMVert)]
        for ev in extruded_verts:
            ev.co.x *= 0.90
            ev.co.y = ev.co.y * 0.90 + 0.008
            ev.co.z = 0.204 + (ev.co.z - 0.204) * 0.91
    merge_tmp(bm_hood, tmp_hood)
    # Neck shroud draping down smoothly into collar
    add_lofted_tube(
        bm_hood,
        [
            (0.0, 0.018, -0.02, 0.154, 0.138),
            (0.0, 0.022, 0.06, 0.140, 0.132),
            (0.0, 0.026, 0.13, 0.128, 0.128),
        ],
        segments=14,
    )
    new_mesh_object(bpy, "GhostHood", bm_hood, mat_robe, parent=head_pivot, smooth=True)

    # Stark white elongated ghost mask
    bm_mask = bmesh.new()
    add_ghost_mask_shell(bm_mask, center_z=0.185)
    new_mesh_object(bpy, "GhostMask", bm_mask, mat_mask, parent=head_pivot, smooth=True)

    # Iconic weeping teardrop eyes, small dark nostrils, and tall elongated screaming 'O' mouth
    # Merged into bm_void_head (same head_pivot & mat_void) to save a draw call!
    for sx in (-1.0, 1.0):
        # Upper-inner eye socket + outer drooping weeping teardrop wing
        add_uv_sphere(
            bm_void_head,
            0.026,
            segments=10,
            rings=7,
            loc=(sx * 0.036, -0.124, 0.226),
            rot=(0.0, sx * 0.34, sx * -0.18),
            scale=(1.08, 0.42, 1.18),
        )
        add_uv_sphere(
            bm_void_head,
            0.020,
            segments=8,
            rings=6,
            loc=(sx * 0.056, -0.114, 0.205),
            rot=(0.0, sx * 0.56, sx * -0.30),
            scale=(0.92, 0.40, 1.38),
        )
        # Angled narrow dark nostrils
        add_uv_sphere(
            bm_void_head,
            0.0085,
            segments=6,
            rings=5,
            loc=(sx * 0.013, -0.136, 0.168),
            rot=(0.0, sx * -0.22, 0.0),
            scale=(0.68, 0.44, 1.55),
        )
    # Iconic long narrow screaming oval mouth stretching down the chin
    add_uv_sphere(
        bm_void_head,
        0.034,
        segments=10,
        rings=8,
        loc=(0.0, -0.118, 0.094),
        rot=(-0.10, 0.0, 0.0),
        scale=(0.56, 0.42, 1.98),
    )
    new_mesh_object(bpy, "GhostHeadVoid", bm_void_head, mat_void, parent=head_pivot, smooth=True)

    # --- Left Draped Robe Sleeve + Jagged Hanging Cloth Streamers + Black Gloved Hand ---
    bm_arm_l = bmesh.new()
    add_lofted_tube(
        bm_arm_l,
        [
            (-0.048, 0.000, 0.028, 0.046, 0.052),
            (-0.028, 0.000, 0.004, 0.072, 0.078),
            (-0.012, 0.000, -0.040, 0.080, 0.084),
            (-0.004, -0.004, -0.16, 0.078, 0.084),
            (0.002, -0.010, -0.29, 0.084, 0.090),   # Loose flared robe elbow
            (0.005, -0.032, -0.42, 0.092, 0.096),   # Bell sleeve flare
            (0.006, -0.052, -0.53, 0.074, 0.078),   # Cuff opening
        ],
        segments=14,
    )
    # Two pointed jagged sleeve cloth streamers hanging cleanly beneath the left forearm
    add_cylinder(
        bm_arm_l, 0.068, 0.006, 0.28, segments=6, loc=(0.014, -0.036, -0.52), rot=(math.pi, 0.0, 0.12), scale=(0.45, 1.15, 1.0)
    )
    add_cylinder(
        bm_arm_l, 0.052, 0.006, 0.24, segments=6, loc=(0.020, 0.020, -0.46), rot=(math.pi + 0.14, 0.0, 0.0), scale=(0.42, 1.05, 1.0)
    )
    new_mesh_object(bpy, "GhostArmLeftSleeve", bm_arm_l, mat_robe, parent=arm_left_pivot, smooth=True)

    bm_hand_l = bmesh.new()
    add_sculpted_hand(bm_hand_l, loc=(0.006, -0.058, -0.58), scale=1.0, x_sign=1.0, gripping=False)
    new_mesh_object(bpy, "GhostHandLeft", bm_hand_l, mat_leather, parent=arm_left_pivot, smooth=True)

    # --- Right Draped Robe Sleeve + Jagged Hanging Streamers + Gloved Hand + Buck Hunting Knife ---
    bm_arm_r = bmesh.new()
    add_lofted_tube(
        bm_arm_r,
        [
            (0.048, 0.000, 0.028, 0.046, 0.052),
            (0.028, 0.000, 0.004, 0.072, 0.078),
            (0.012, 0.000, -0.040, 0.080, 0.084),
            (0.002, -0.004, -0.16, 0.078, 0.084),
            (-0.010, -0.008, -0.28, 0.084, 0.090),
            (-0.018, -0.080, -0.40, 0.090, 0.094),
            (-0.025, -0.148, -0.495, 0.072, 0.074),
        ],
        segments=14,
    )
    add_cylinder(
        bm_arm_r, 0.068, 0.006, 0.28, segments=6, loc=(-0.028, -0.098, -0.53), rot=(math.pi, 0.0, -0.10), scale=(0.45, 1.15, 1.0)
    )
    add_cylinder(
        bm_arm_r, 0.052, 0.006, 0.24, segments=6, loc=(-0.032, -0.038, -0.47), rot=(math.pi + 0.14, 0.0, 0.0), scale=(0.42, 1.05, 1.0)
    )
    new_mesh_object(bpy, "GhostArmRightSleeve", bm_arm_r, mat_robe, parent=arm_right_pivot, smooth=True)

    bm_hand_r = bmesh.new()
    add_sculpted_hand(bm_hand_r, loc=(-0.025, -0.17, -0.52), scale=1.05, x_sign=-1.0, gripping=True)
    # Buck 120-style Hunting Knife grip merged into GhostHandRight (same arm_right_pivot & mat_leather)
    add_cylinder(
        bm_hand_r,
        0.019,
        0.017,
        0.135,
        segments=10,
        loc=(-0.025, -0.178, -0.524),
        rot=(math.pi / 2 - 0.14, 0.0, 0.0),
        scale=(0.82, 1.18, 1.0),
    )
    new_mesh_object(bpy, "GhostHandRight", bm_hand_r, mat_leather, parent=arm_right_pivot, smooth=True)

    bm_blade = bmesh.new()
    # Gleaming chrome pommel cap + curved crossguard + slender clip-point hunting blade
    add_box(bm_blade, (0.028, 0.024, 0.044), loc=(-0.025, -0.105, -0.535), rot=(-0.14, 0.0, 0.0), bevel=0.005)
    add_box(bm_blade, (0.034, 0.018, 0.088), loc=(-0.025, -0.254, -0.514), rot=(-0.14, 0.0, 0.0), bevel=0.004)
    # Clip-point Bowie/hunting blade extending smoothly to y = -0.62
    v_b_tl = bm_blade.verts.new((-0.030, -0.262, -0.494))
    v_b_tr = bm_blade.verts.new((-0.020, -0.262, -0.494))
    v_b_bot = bm_blade.verts.new((-0.025, -0.262, -0.542))
    v_m_tl = bm_blade.verts.new((-0.029, -0.465, -0.464))
    v_m_tr = bm_blade.verts.new((-0.021, -0.465, -0.464))
    v_m_bot = bm_blade.verts.new((-0.025, -0.465, -0.514))
    # Concave clip-point dip along spine before sharp upturned point
    v_c_tl = bm_blade.verts.new((-0.0275, -0.545, -0.472))
    v_c_tr = bm_blade.verts.new((-0.0225, -0.545, -0.472))
    v_c_bot = bm_blade.verts.new((-0.025, -0.545, -0.496))
    v_tip = bm_blade.verts.new((-0.025, -0.625, -0.456))
    bm_blade.faces.new([v_b_tl, v_m_tl, v_m_tr, v_b_tr])
    bm_blade.faces.new([v_b_tl, v_b_bot, v_m_bot, v_m_tl])
    bm_blade.faces.new([v_b_tr, v_m_tr, v_m_bot, v_b_bot])
    bm_blade.faces.new([v_b_tl, v_b_tr, v_b_bot])
    bm_blade.faces.new([v_m_tl, v_c_tl, v_c_tr, v_m_tr])
    bm_blade.faces.new([v_m_tl, v_m_bot, v_c_bot, v_c_tl])
    bm_blade.faces.new([v_m_tr, v_c_tr, v_c_bot, v_m_bot])
    bm_blade.faces.new([v_c_tl, v_tip, v_c_tr])
    bm_blade.faces.new([v_c_tl, v_c_bot, v_tip])
    bm_blade.faces.new([v_c_tr, v_tip, v_c_bot])
    new_mesh_object(bpy, "HuntingKnifeBlade", bm_blade, mat_steel, parent=arm_right_pivot, smooth=False)

    # --- Articulated Draped Robe Legs & Sleek Black Combat Boots (down to -0.94 => world Z = 0) ---
    for side_name, pivot, x_off in (
        ("Right", leg_right_pivot, -0.01),
        ("Left", leg_left_pivot, 0.01),
    ):
        bm_leg = bmesh.new()
        add_lofted_tube(
            bm_leg,
            [
                (x_off, 0.000, 0.02, 0.116, 0.122),
                (x_off, -0.004, -0.24, 0.112, 0.118),
                (x_off, -0.004, -0.48, 0.106, 0.112),
                (x_off, 0.004, -0.68, 0.100, 0.106),
                (x_off, 0.004, -0.82, 0.090, 0.094),
            ],
            segments=16,
        )
        new_mesh_object(bpy, f"GhostLeg{side_name}Robe", bm_leg, mat_robe, parent=pivot, smooth=True)

        bm_boot = bmesh.new()
        add_lofted_tube(
            bm_boot,
            [
                (x_off, 0.002, -0.87, 0.068, 0.072),
                (x_off, 0.002, -0.78, 0.072, 0.076),
            ],
            segments=14,
        )
        add_box(
            bm_boot,
            (0.132, 0.246, 0.044),
            loc=(x_off, -0.040, -0.918),
            bevel=0.012,
        )
        add_uv_sphere(
            bm_boot,
            0.065,
            segments=12,
            rings=8,
            loc=(x_off, -0.100, -0.880),
            scale=(0.94, 1.24, 0.76),
        )
        add_box(
            bm_boot,
            (0.128, 0.166, 0.088),
            loc=(x_off, -0.012, -0.878),
            bevel=0.020,
        )
        new_mesh_object(bpy, f"GhostBoot{side_name}", bm_boot, mat_leather, parent=pivot, smooth=True)


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "the-shape"))
    if variant == "the-shape":
        build_the_shape(bpy)
    elif variant == "jason-slasher":
        build_jason_slasher(bpy)
    elif variant == "ghost-slasher":
        build_ghost_slasher(bpy)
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
