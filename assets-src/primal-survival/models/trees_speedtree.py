"""Photorealistic SpeedTree-style 3D flora generators for Primal Survival.

Uses AI-authored 512x512 PBR bark albedo/normal maps and chroma-keyed RGBA alpha-cutout
foliage cards from `assets-src/primal-survival/models/tex/`, exporting glTF 2.0 materials
with `alphaMode: "MASK"` (`alphaCutoff: 0.45`) and `doubleSided: true` (configured via
`doubleSidedMaterials` in `models.json`).

Variants (via params["variant"]):
  - "palm-tree"   : S-curved ringed coconut palm trunk, flared root base, 4 coconuts & 16 V-folded curved fronds
  - "jungle-tree" : Gnarled tropical hardwood trunk, 5 buttress roots, 5 limbs, 10 boughs & 48 layered canopy clusters
  - "berry-bush"  : Woody forked shrub stems, 18 curved broadleaf clusters & 18 crimson/sapphire berry clusters
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any

import bmesh
from mathutils import Euler, Matrix, Vector

TEX_DIR = Path(__file__).resolve().parent / "tex"


# ---------------------------------------------------------------------------
# Color & Material Utilities (Packed PNG PBR + glTF MASK Alpha Cutout)
# ---------------------------------------------------------------------------


def _srgb_to_linear(c: float) -> float:
    c = max(0.0, min(1.0, float(c)))
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _hex_to_linear_rgba(hex_str: str) -> tuple[float, float, float, float]:
    h = hex_str.strip().lstrip("#")
    r = _srgb_to_linear(int(h[0:2], 16) / 255.0)
    g = _srgb_to_linear(int(h[2:4], 16) / 255.0)
    b = _srgb_to_linear(int(h[4:6], 16) / 255.0)
    return (r, g, b, 1.0)


def _srgb_tuple_to_linear_rgba(rgb: tuple[float, float, float]) -> tuple[float, float, float, float]:
    return (
        _srgb_to_linear(rgb[0]),
        _srgb_to_linear(rgb[1]),
        _srgb_to_linear(rgb[2]),
        1.0,
    )


def _load_packed_image(bpy: Any, filename: str, *, colorspace: str = "sRGB") -> Any:
    path = TEX_DIR / filename
    if not path.is_file():
        raise FileNotFoundError(f"Missing SpeedTree texture: {path}")
    img = bpy.data.images.load(str(path), check_existing=True)
    img.colorspace_settings.name = colorspace
    if img.packed_file is None:
        img.pack()
    img.colorspace_settings.name = colorspace
    return img


def _make_bark_material(
    bpy: Any,
    name: str,
    albedo_file: str,
    normal_file: str,
    *,
    roughness: float = 0.88,
    normal_strength: float = 0.95,
    use_vertex_color: bool = True,
) -> Any:
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    mat = bpy.data.materials.new(name=name)
    if not getattr(mat, "use_nodes", True):
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    albedo_tex = nt.nodes.new("ShaderNodeTexImage")
    albedo_tex.image = _load_packed_image(bpy, albedo_file, colorspace="sRGB")
    albedo_tex.location = (-560, 260)

    if use_vertex_color:
        vc = nt.nodes.new("ShaderNodeVertexColor")
        vc.layer_name = "Col"
        vc.location = (-560, 40)

        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.location = (-260, 220)
        nt.links.new(albedo_tex.outputs["Color"], mix.inputs[6])
        nt.links.new(vc.outputs["Color"], mix.inputs[7])
        nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    else:
        nt.links.new(albedo_tex.outputs["Color"], bsdf.inputs["Base Color"])

    nrm_tex = nt.nodes.new("ShaderNodeTexImage")
    nrm_tex.image = _load_packed_image(bpy, normal_file, colorspace="Non-Color")
    nrm_tex.location = (-560, -240)

    nrm_map = nt.nodes.new("ShaderNodeNormalMap")
    nrm_map.inputs["Strength"].default_value = float(normal_strength)
    nrm_map.location = (-260, -240)
    nt.links.new(nrm_tex.outputs["Color"], nrm_map.inputs["Color"])
    nt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Roughness"].default_value = float(roughness)
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.25

    return mat


def _make_foliage_material(
    bpy: Any,
    name: str,
    cutout_file: str,
    *,
    roughness: float = 0.66,
    alpha_cutoff: float = 0.45,
    use_vertex_color: bool = True,
) -> Any:
    """Create a double-sided glTF alpha-MASK foliage material from an RGBA cutout PNG."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    mat = bpy.data.materials.new(name=name)
    if not getattr(mat, "use_nodes", True):
        mat.use_nodes = True
    mat.use_backface_culling = False
    if hasattr(mat, "blend_method"):
        mat.blend_method = "CLIP"
    if hasattr(mat, "alpha_threshold"):
        mat.alpha_threshold = float(alpha_cutoff)

    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = _load_packed_image(bpy, cutout_file, colorspace="sRGB")
    tex.extension = "CLIP"
    tex.location = (-560, 220)

    if use_vertex_color:
        vc = nt.nodes.new("ShaderNodeVertexColor")
        vc.layer_name = "Col"
        vc.location = (-560, -40)

        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.location = (-260, 200)
        nt.links.new(tex.outputs["Color"], mix.inputs[6])
        nt.links.new(vc.outputs["Color"], mix.inputs[7])
        nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    else:
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])

    # Math GREATER_THAN drives Blender 4.2+/5.x glTF exporter to emit alphaMode="MASK" + alphaCutoff
    gt = nt.nodes.new("ShaderNodeMath")
    gt.operation = "GREATER_THAN"
    gt.inputs[1].default_value = float(alpha_cutoff)
    gt.location = (-260, -140)
    nt.links.new(tex.outputs["Alpha"], gt.inputs[0])
    nt.links.new(gt.outputs["Value"], bsdf.inputs["Alpha"])

    bsdf.inputs["Roughness"].default_value = float(roughness)
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.38

    return mat


def _make_berry_material(bpy: Any, name: str = "BerryMat", *, roughness: float = 0.22) -> Any:
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    mat = bpy.data.materials.new(name=name)
    if not getattr(mat, "use_nodes", True):
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    vc = nt.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Col"
    vc.location = (-320, 180)
    nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])

    bsdf.inputs["Roughness"].default_value = float(roughness)
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.68

    return mat


# ---------------------------------------------------------------------------
# BMesh Organic Geometry & Seam-Free UV / Vertex-Color Helpers
# ---------------------------------------------------------------------------


def _ensure_layers(bm: bmesh.types.BMesh) -> tuple[Any, Any]:
    uv_layer = bm.loops.layers.uv.verify()
    col_layer = bm.loops.layers.color.get("Col")
    if col_layer is None:
        col_layer = bm.loops.layers.color.new("Col")
    return uv_layer, col_layer


def _finalize_speedtree_mesh(
    bpy: Any,
    name: str,
    bm: bmesh.types.BMesh,
    mat: Any,
    *,
    recalc_normals: bool = True,
    flatten_bottom_z: float | None = None,
) -> Any:
    if recalc_normals:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    if flatten_bottom_z is not None:
        zf = float(flatten_bottom_z)
        for v in bm.verts:
            if v.co.z < zf:
                v.co.z = zf

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    if len(mesh.polygons) > 0:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def _add_uv_tube(
    bm: bmesh.types.BMesh,
    stations: list[tuple[float, float, float, float]],
    *,
    segments: int = 10,
    uv_u_tiles: float = 1.0,
    uv_v_per_meter: float = 0.75,
    uv_v_offset: float = 0.0,
    cap_start: bool = True,
    cap_end: bool = True,
    flatten_bottom_z: float | None = None,
    flute_count: int = 0,
    flute_amp: float = 0.0,
    flute_decay_t: float = 0.25,
    ring_swell: float = 0.0,
    twist_total: float = 0.0,
    oval_x: float = 1.0,
    oval_y: float = 1.0,
    station_colors: list[tuple[float, float, float, float]] | None = None,
) -> None:
    """Lofted organic bark tube with seam-free cylindrical UVs and per-ring vertex colors."""
    if len(stations) < 2:
        return
    uv_layer, col_layer = _ensure_layers(bm)

    pts = [Vector((s[0], s[1], s[2])) for s in stations]
    rads = [float(s[3]) for s in stations]
    n = len(stations)

    # Cumulative arc length for distortion-free V tiling
    arc_lens = [0.0]
    for i in range(1, n):
        arc_lens.append(arc_lens[-1] + (pts[i] - pts[i - 1]).length)

    t0 = (pts[1] - pts[0]).normalized()
    ref = Vector((0.0, 0.0, 1.0)) if abs(t0.z) < 0.92 else Vector((1.0, 0.0, 0.0))
    u_vec = t0.cross(ref).normalized()
    v_vec = t0.cross(u_vec).normalized()
    prev_t = t0

    rings: list[list[Any]] = []
    ring_cols: list[tuple[float, float, float, float]] = []
    default_col = (1.0, 1.0, 1.0, 1.0)

    for idx, (pt, r) in enumerate(zip(pts, rads)):
        frac = idx / float(max(1, n - 1))
        if idx == 0:
            tangent = (pts[1] - pts[0]).normalized()
        elif idx == n - 1:
            tangent = (pts[-1] - pts[-2]).normalized()
        else:
            tangent = (pts[idx + 1] - pts[idx - 1]).normalized()
            if tangent.length < 1e-6:
                tangent = prev_t

        rot_q = prev_t.rotation_difference(tangent)
        u_vec = (rot_q @ u_vec).normalized()
        v_vec = tangent.cross(u_vec).normalized()
        prev_t = tangent

        swell = 1.0 + ring_swell * (1.0 if idx % 2 == 1 else -0.55) if ring_swell > 0.0 else 1.0
        flute_w = max(0.0, 1.0 - frac / max(1e-4, flute_decay_t)) if flute_count > 0 else 0.0
        twist = twist_total * frac

        ring: list[Any] = []
        for s in range(segments):
            ang = (s / float(segments)) * math.tau + twist
            flute = 1.0 + flute_amp * flute_w * math.cos(flute_count * ang)
            ca = math.cos(ang) * oval_x
            sa = math.sin(ang) * oval_y
            co = pt + (u_vec * ca + v_vec * sa) * (r * swell * flute)
            if flatten_bottom_z is not None and co.z < flatten_bottom_z:
                co.z = flatten_bottom_z
            ring.append(bm.verts.new(co))
        rings.append(ring)
        ring_cols.append(station_colors[idx] if station_colors is not None else default_col)

    for i in range(n - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        v0 = uv_v_offset + arc_lens[i] * uv_v_per_meter
        v1 = uv_v_offset + arc_lens[i + 1] * uv_v_per_meter
        c0 = ring_cols[i]
        c1 = ring_cols[i + 1]
        for s in range(segments):
            sn = (s + 1) % segments
            u0 = (s / float(segments)) * uv_u_tiles
            u1 = ((s + 1) / float(segments)) * uv_u_tiles
            f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            uvs = ((u0, v0), (u1, v0), (u1, v1), (u0, v1))
            cols = (c0, c0, c1, c1)
            for loop, uv, col in zip(f.loops, uvs, cols):
                loop[uv_layer].uv = uv
                loop[col_layer] = col

    if cap_start:
        f_bot = bm.faces.new(list(reversed(rings[0])))
        for s_idx, loop in enumerate(f_bot.loops):
            ang = (s_idx / float(segments)) * math.tau
            loop[uv_layer].uv = (0.5 + 0.35 * math.cos(ang), 0.5 + 0.35 * math.sin(ang))
            loop[col_layer] = ring_cols[0]

    if cap_end:
        f_top = bm.faces.new(rings[-1])
        for s_idx, loop in enumerate(f_top.loops):
            ang = (s_idx / float(segments)) * math.tau
            loop[uv_layer].uv = (0.5 + 0.35 * math.cos(ang), 0.5 + 0.35 * math.sin(ang))
            loop[col_layer] = ring_cols[-1]


def _add_colored_uv_orb(
    bm: bmesh.types.BMesh,
    loc: tuple[float, float, float],
    scale: tuple[float, float, float],
    rot: tuple[float, float, float],
    color_linear: tuple[float, float, float, float],
    *,
    u_segments: int = 8,
    v_segments: int = 5,
) -> None:
    """Add a smooth UV-mapped ellipsoid (e.g., coconut) with explicit vertex color."""
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=u_segments, v_segments=v_segments, radius=1.0)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0)), verts=tmp.verts
    )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)

    uv_layer, col_layer = _ensure_layers(bm)
    tmp.verts.index_update()
    vmap = {v.index: bm.verts.new(v.co) for v in tmp.verts}
    center = Vector(loc)
    for f in tmp.faces:
        nf = bm.faces.new([vmap[v.index] for v in f.verts])
        for loop in nf.loops:
            d = (loop.vert.co - center).normalized()
            u = 0.5 + math.atan2(d.y, d.x) / math.tau
            v_coord = 0.5 + math.asin(max(-1.0, min(1.0, d.z))) / math.pi
            loop[uv_layer].uv = (u, v_coord)
            loop[col_layer] = color_linear
    tmp.free()


def _add_berry_orb(
    bm: bmesh.types.BMesh,
    loc: tuple[float, float, float],
    radius: float,
    color_linear: tuple[float, float, float, float],
) -> None:
    """Compact 20-tri smooth-shaded glossy berry icosphere with vertex color."""
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=1, radius=float(radius))
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(Vector(loc)), verts=tmp.verts)
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)

    uv_layer, col_layer = _ensure_layers(bm)
    tmp.verts.index_update()
    vmap = {v.index: bm.verts.new(v.co) for v in tmp.verts}
    for f in tmp.faces:
        nf = bm.faces.new([vmap[v.index] for v in f.verts])
        for loop in nf.loops:
            loop[uv_layer].uv = (0.5, 0.5)
            loop[col_layer] = color_linear
    tmp.free()


def _add_palm_frond_card(
    bm: bmesh.types.BMesh,
    origin: Vector,
    az_rad: float,
    length: float,
    width: float,
    arch_lift: float,
    droop_end: float,
    *,
    roll_rad: float = 0.0,
    v_fold: float = 0.24,
    side_curve: float = 0.0,
    flip_u: bool = False,
    base_col: tuple[float, float, float, float] = (0.68, 0.72, 0.60, 1.0),
    tip_col: tuple[float, float, float, float] = (1.0, 1.0, 0.96, 1.0),
) -> None:
    """4x2 curved quad palm frond card (16 tris) with V-folded rachis spine along u=0.5."""
    uv_layer, col_layer = _ensure_layers(bm)

    ca, sa = math.cos(az_rad), math.sin(az_rad)
    fwd = Vector((ca, sa, 0.0))
    side_flat = Vector((-sa, ca, 0.0))
    up_world = Vector((0.0, 0.0, 1.0))

    cr, sr = math.cos(roll_rad), math.sin(roll_rad)
    side_vec = side_flat * cr + up_world * sr
    up_vec = up_world * cr - side_flat * sr

    # 4 length segments (5 rows) x 2 width segments (3 cols) = 8 quads = 16 tris
    t_steps = (0.0, 0.22, 0.48, 0.74, 1.0)
    u_steps = (1.0, 0.5, 0.0) if flip_u else (0.0, 0.5, 1.0)
    half_w = width * 0.5

    grid: list[list[Any]] = []
    row_cols: list[tuple[float, float, float, float]] = []

    for t in t_steps:
        dz = arch_lift * math.sin(math.pi * (t**0.76)) + droop_end * (t**1.85)
        lat_bend = side_curve * (t * t)
        center = origin + fwd * (t * length) + side_flat * lat_bend + Vector((0.0, 0.0, dz))

        # Subtle natural twist along outer tip
        tip_twist = roll_rad * 0.35 * t
        ct, st = math.cos(tip_twist), math.sin(tip_twist)
        s_v = side_vec * ct + up_vec * st
        u_v = up_vec * ct - side_vec * st

        # V-fold cross section: spine raised at u=0.5, leaflet edges droop along sides
        spine_lift = 0.045 * half_w * math.sin(math.pi * max(0.05, t))
        edge_drop = v_fold * half_w * (0.42 + 0.58 * t)

        v_left = bm.verts.new(center - s_v * half_w - u_v * edge_drop)
        v_mid = bm.verts.new(center + u_v * spine_lift)
        v_right = bm.verts.new(center + s_v * half_w - u_v * edge_drop)
        grid.append([v_left, v_mid, v_right])

        ct_mix = min(1.0, t * 1.15)
        row_cols.append(
            (
                base_col[0] + (tip_col[0] - base_col[0]) * ct_mix,
                base_col[1] + (tip_col[1] - base_col[1]) * ct_mix,
                base_col[2] + (tip_col[2] - base_col[2]) * ct_mix,
                1.0,
            )
        )

    for r in range(4):
        v0 = t_steps[r]
        v1 = t_steps[r + 1]
        c0 = row_cols[r]
        c1 = row_cols[r + 1]
        for c in range(2):
            u0 = u_steps[c]
            u1 = u_steps[c + 1]
            f = bm.faces.new((grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]))
            uvs = ((u0, v0), (u1, v0), (u1, v1), (u0, v1))
            cols = (c0, c0, c1, c1)
            for loop, uv, col in zip(f.loops, uvs, cols):
                loop[uv_layer].uv = uv
                loop[col_layer] = col


def _add_domed_foliage_card(
    bm: bmesh.types.BMesh,
    anchor: Vector,
    fwd: Vector,
    up_hint: Vector,
    width: float,
    length: float,
    *,
    dome: float = 0.22,
    arch_drop: float = 0.14,
    roll_rad: float = 0.0,
    flip_u: bool = False,
    v_min: float = 0.0,
    base_col: tuple[float, float, float, float] = (0.72, 0.80, 0.68, 1.0),
    tip_col: tuple[float, float, float, float] = (1.0, 1.0, 0.95, 1.0),
) -> None:
    """2x2 gently domed curved broadleaf spray card (8 tris) anchored at its stem base."""
    uv_layer, col_layer = _ensure_layers(bm)

    f_dir = fwd.normalized()
    right_raw = f_dir.cross(up_hint)
    if right_raw.length < 1e-5:
        right_raw = f_dir.cross(Vector((1.0, 0.0, 0.0)))
    right0 = right_raw.normalized()
    up0 = right0.cross(f_dir).normalized()

    cr, sr = math.cos(roll_rad), math.sin(roll_rad)
    right = right0 * cr + up0 * sr
    up = up0 * cr - right0 * sr

    u_local = (-1.0, 0.0, 1.0)
    v_local = (0.0, 0.5, 1.0)
    u_uvs = (1.0, 0.5, 0.0) if flip_u else (0.0, 0.5, 1.0)
    v_uvs = (v_min, 0.5 * (v_min + 1.0), 1.0)

    half_w = width * 0.5
    grid: list[list[Any]] = []
    row_cols: list[tuple[float, float, float, float]] = []

    for j, vl in enumerate(v_local):
        row: list[Any] = []
        # Slight upward arch in middle, gentle gravity droop toward outer tip
        arch_z = dome * math.sin(math.pi * vl) - arch_drop * (vl * vl)
        for ul in u_local:
            # Convex pillow dome across width so light wraps smoothly across leaves
            cross_dome = dome * 0.55 * (1.0 - ul * ul) * (0.35 + 0.65 * math.sin(math.pi * max(0.15, vl)))
            co = (
                anchor
                + f_dir * (vl * length)
                + right * (ul * half_w)
                + up * (arch_z + cross_dome)
            )
            row.append(bm.verts.new(co))
        grid.append(row)

        t_col = vl
        row_cols.append(
            (
                base_col[0] + (tip_col[0] - base_col[0]) * t_col,
                base_col[1] + (tip_col[1] - base_col[1]) * t_col,
                base_col[2] + (tip_col[2] - base_col[2]) * t_col,
                1.0,
            )
        )

    for j in range(2):
        v0, v1 = v_uvs[j], v_uvs[j + 1]
        c0, c1 = row_cols[j], row_cols[j + 1]
        for i in range(2):
            u0, u1 = u_uvs[i], u_uvs[i + 1]
            f = bm.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]))
            uvs = ((u0, v0), (u1, v0), (u1, v1), (u0, v1))
            cols = (c0, c0, c1, c1)
            for loop, uv, col in zip(f.loops, uvs, cols):
                loop[uv_layer].uv = uv
                loop[col_layer] = col


# ---------------------------------------------------------------------------
# 1. PALM TREE (targetHeight: 7.4m, <= 2800 tris, 2 materials)
# ---------------------------------------------------------------------------


def build_palm_tree(bpy: Any) -> None:
    """Photorealistic SpeedTree-style coastal coconut palm with 16 arching V-folded fronds."""
    mat_bark = _make_bark_material(
        bpy,
        "PalmBarkMat",
        "palm_bark_albedo.png",
        "palm_bark_normal.png",
        roughness=0.88,
        normal_strength=0.92,
        use_vertex_color=True,
    )
    mat_frond = _make_foliage_material(
        bpy,
        "PalmFrondMat",
        "palm_frond_cutout.png",
        roughness=0.65,
        alpha_cutoff=0.45,
        use_vertex_color=True,
    )

    bm_bark = bmesh.new()
    bm_frond = bmesh.new()

    # 1. Gently S-curved organic tapering trunk (12-sided, 15 rings = 14 bands)
    # Flared sandy root base at z=0, subtle growth-ring swells, compact crown collar at top
    trunk_h = 6.08
    ring_count = 15
    stations: list[tuple[float, float, float, float]] = []
    trunk_cols: list[tuple[float, float, float, float]] = []

    for i in range(ring_count):
        t = i / float(ring_count - 1)
        z = t * trunk_h
        # Graceful coastal S-curve leaning gently out and recovering slightly near crown
        x = 0.72 * math.sin(t * math.pi * 0.88) + 0.14 * (t * t)
        y = -0.28 * math.sin(t * math.pi * 1.12) + 0.08 * t

        # Taper with flared sandy root base and subtle crown leaf-base swell
        if t < 0.12:
            flare = ((0.12 - t) / 0.12) ** 1.65
            r = 0.255 + 0.195 * flare
        elif t > 0.92:
            crown_bulge = math.sin(((t - 0.92) / 0.08) * math.pi * 0.85)
            r = 0.148 + 0.042 * crown_bulge
        else:
            r = 0.255 * ((1.0 - t) ** 0.42) + 0.055 * (1.0 - t)
            r = max(0.146, r)

        stations.append((x, y, z, r))

        # Subtle root grounding AO at bottom & gentle crown shadow right under fronds
        if t < 0.12:
            ao = 0.85 + 0.15 * (t / 0.12)
        elif t > 0.90:
            ao = 1.0 - 0.16 * ((t - 0.90) / 0.10)
        else:
            ao = 1.0
        trunk_cols.append(_srgb_tuple_to_linear_rgba((ao, ao * 0.98, ao * 0.95)))

    _add_uv_tube(
        bm_bark,
        stations,
        segments=12,
        uv_u_tiles=1.0,
        uv_v_per_meter=0.72,
        cap_start=True,
        cap_end=True,
        flatten_bottom_z=0.0,
        flute_count=5,
        flute_amp=0.14,
        flute_decay_t=0.16,
        ring_swell=0.026,
        twist_total=0.25,
        station_colors=trunk_cols,
    )

    crown_pt = Vector((stations[-1][0], stations[-1][1], stations[-1][2] - 0.06))

    # 2. Cluster of 4 dark textured coconuts tucked visibly right under the frond crown
    coco_col = _srgb_tuple_to_linear_rgba((0.44, 0.31, 0.21))
    coco_specs = (
        (0.22, 0.13, -0.26, (0.165, 0.152, 0.198), (0.28, -0.22, 0.4)),
        (-0.20, 0.17, -0.28, (0.158, 0.160, 0.192), (-0.24, 0.30, 1.8)),
        (-0.05, -0.24, -0.25, (0.168, 0.154, 0.200), (0.32, 0.12, 3.3)),
        (0.15, -0.17, -0.40, (0.152, 0.146, 0.184), (-0.18, -0.28, 4.9)),
    )
    for dx, dy, dz, sc, rot in coco_specs:
        _add_colored_uv_orb(
            bm_bark,
            (crown_pt.x + dx, crown_pt.y + dy, crown_pt.z + dz),
            sc,
            rot,
            coco_col,
            u_segments=8,
            v_segments=5,
        )

    # 3. 16 arching curved V-folded palm frond cards (6 upper rising + 10 lower sweeping)
    # Upper tier: 6 young vibrant rising fronds emerging tightly from crown heart (no top-down center hole)
    for i in range(6):
        az = (i / 6.0) * math.tau + 0.18 + 0.14 * math.sin(i * 2.3)
        length = 2.48 + 0.26 * math.sin(i * 1.9 + 0.4)
        width = length * 0.60  # Matches cropped palm_frond_cutout natural aspect ratio (~0.62)
        arch_lift = 1.42 + 0.24 * math.cos(i * 1.7)
        droop_end = 0.62 + 0.28 * math.sin(i * 2.1)
        roll = math.radians(10.0 * math.sin(i * 2.7))
        side_curve = 0.14 * math.cos(i * 1.8)

        # Slightly fresher sunlit tropical green on rising upper fronds
        tint_var = 0.94 + 0.06 * math.sin(i * 2.1)
        base_c = _srgb_tuple_to_linear_rgba((0.82 * tint_var, 0.90 * tint_var, 0.74 * tint_var))
        tip_c = _srgb_tuple_to_linear_rgba((1.0 * tint_var, 1.0, 0.92))

        # Start right at the crown heart (slightly overlapping center) so HIGH TOP view is lush & closed
        origin = crown_pt + Vector((-math.cos(az) * 0.06, -math.sin(az) * 0.06, 0.09))
        _add_palm_frond_card(
            bm_frond,
            origin,
            az,
            length,
            width,
            arch_lift,
            droop_end,
            roll_rad=roll,
            v_fold=0.21,
            side_curve=side_curve,
            flip_u=(i % 2 == 1),
            base_col=base_c,
            tip_col=tip_c,
        )

    # Lower tier: 10 lush sweeping mature fronds arching gracefully outward & drooping down
    for i in range(10):
        az = (i / 10.0) * math.tau + 0.31 + 0.12 * math.cos(i * 2.7)
        length = 3.05 + 0.40 * math.sin(i * 1.6 + 0.8)
        width = length * 0.60
        arch_lift = 1.06 + 0.24 * math.cos(i * 2.1)
        droop_end = -0.84 - 0.46 * (0.5 + 0.5 * math.sin(i * 1.9 + 0.5))
        roll = math.radians(13.0 * math.sin(i * 1.7 + 0.6))
        side_curve = 0.18 * math.sin(i * 2.4)

        # Alternate slightly deeper rich palm green & sunlit olive fronds
        warm = 0.92 + 0.08 * math.cos(i * 1.5)
        base_c = _srgb_tuple_to_linear_rgba((0.76 * warm, 0.84 * warm, 0.68 * warm))
        tip_c = _srgb_tuple_to_linear_rgba((0.98 * warm, 1.0, 0.90))

        origin = crown_pt + Vector((math.cos(az) * 0.04, math.sin(az) * 0.04, -0.02 - 0.04 * (i % 2)))
        _add_palm_frond_card(
            bm_frond,
            origin,
            az,
            length,
            width,
            arch_lift,
            droop_end,
            roll_rad=roll,
            v_fold=0.24,
            side_curve=side_curve,
            flip_u=(i % 2 == 0),
            base_col=base_c,
            tip_col=tip_c,
        )

    _finalize_speedtree_mesh(bpy, "PalmTrunk", bm_bark, mat_bark, flatten_bottom_z=0.0)
    _finalize_speedtree_mesh(bpy, "PalmFronds", bm_frond, mat_frond, recalc_normals=False)


# ---------------------------------------------------------------------------
# 2. JUNGLE TREE (targetHeight: 9.2m, <= 3800 tris, 2 materials)
# ---------------------------------------------------------------------------


def build_jungle_tree(bpy: Any) -> None:
    """Photorealistic SpeedTree-style rainforest hardwood tree with 48 layered canopy clusters."""
    mat_bark = _make_bark_material(
        bpy,
        "JungleBarkMat",
        "jungle_bark_albedo.png",
        "jungle_bark_normal.png",
        roughness=0.90,
        normal_strength=1.05,
        use_vertex_color=True,
    )
    mat_canopy = _make_foliage_material(
        bpy,
        "JungleCanopyMat",
        "jungle_canopy_cutout.png",
        roughness=0.64,
        alpha_cutoff=0.45,
        use_vertex_color=True,
    )

    bm_bark = bmesh.new()
    bm_canopy = bmesh.new()

    # 1. Thick gnarled rainforest hardwood trunk (z = 0.0 to 5.45m)
    trunk_stations = [
        (0.00, 0.00, 0.00, 0.64),
        (0.03, -0.02, 0.65, 0.54),
        (0.09, -0.05, 1.45, 0.46),
        (0.14, 0.02, 2.35, 0.42),
        (0.10, 0.09, 3.30, 0.39),
        (0.02, 0.08, 4.25, 0.36),
        (-0.04, 0.03, 5.10, 0.31),
        (-0.06, 0.00, 5.65, 0.22),
    ]
    trunk_cols = [
        _srgb_tuple_to_linear_rgba((0.68, 0.72, 0.64)),
        _srgb_tuple_to_linear_rgba((0.82, 0.85, 0.78)),
        _srgb_tuple_to_linear_rgba((0.94, 0.95, 0.90)),
        _srgb_tuple_to_linear_rgba((0.98, 0.98, 0.95)),
        _srgb_tuple_to_linear_rgba((0.96, 0.96, 0.93)),
        _srgb_tuple_to_linear_rgba((0.88, 0.90, 0.85)),
        _srgb_tuple_to_linear_rgba((0.82, 0.84, 0.78)),
        _srgb_tuple_to_linear_rgba((0.78, 0.80, 0.74)),
    ]
    _add_uv_tube(
        bm_bark,
        trunk_stations,
        segments=10,
        uv_u_tiles=1.4,
        uv_v_per_meter=0.58,
        cap_start=True,
        cap_end=True,
        flatten_bottom_z=0.0,
        flute_count=5,
        flute_amp=0.16,
        flute_decay_t=0.40,
        twist_total=0.55,
        station_colors=trunk_cols,
    )

    # 2. 5 sculpted flared buttress roots seated flush on z = 0
    buttress_specs = (
        (0.12, 1.48, 2.05, 0.25),
        (1.38, 1.32, 1.85, 0.23),
        (2.62, 1.54, 2.15, 0.26),
        (3.94, 1.28, 1.78, 0.22),
        (5.16, 1.42, 1.95, 0.24),
    )
    buttress_cols = [
        _srgb_tuple_to_linear_rgba((0.88, 0.90, 0.84)),
        _srgb_tuple_to_linear_rgba((0.84, 0.86, 0.80)),
        _srgb_tuple_to_linear_rgba((0.76, 0.79, 0.72)),
        _srgb_tuple_to_linear_rgba((0.68, 0.72, 0.64)),
        _srgb_tuple_to_linear_rgba((0.62, 0.66, 0.58)),
    ]
    for i, (az, reach, h_start, r_base) in enumerate(buttress_specs):
        ca, sa = math.cos(az), math.sin(az)
        swirl = 0.14 * (1.0 if i % 2 == 0 else -1.0)
        sx, sy = -sa * swirl, ca * swirl
        b_stations = [
            (ca * 0.26, sa * 0.26, h_start, r_base * 0.62),
            (ca * (reach * 0.36) + sx * 0.4, sa * (reach * 0.36) + sy * 0.4, h_start * 0.62, r_base * 0.92),
            (ca * (reach * 0.65) + sx, sa * (reach * 0.65) + sy, h_start * 0.28, r_base * 0.88),
            (ca * (reach * 0.88) + sx * 0.6, sa * (reach * 0.88) + sy * 0.6, 0.11, r_base * 0.62),
            (ca * reach, sa * reach, 0.0, r_base * 0.34),
        ]
        _add_uv_tube(
            bm_bark,
            b_stations,
            segments=7,
            uv_u_tiles=0.75,
            uv_v_per_meter=0.72,
            cap_start=True,
            cap_end=True,
            flatten_bottom_z=0.0,
            oval_x=0.68,
            oval_y=1.35,
            station_colors=buttress_cols,
        )

    # 3. 5 twisting primary limbs + 10 upper spreading boughs
    # Collect anchor nodes (pos, outward_dir, canopy_tier) for organic canopy placement
    canopy_anchors: list[tuple[Vector, Vector, str, float]] = []

    limb_specs = (
        # (az_rad, start_z, mid_r, mid_z, tip_r, tip_z, bend_sign)
        (0.28, 4.35, 1.25, 5.55, 2.48, 6.75, 1.0),
        (1.52, 4.65, 1.18, 5.95, 2.32, 7.25, -1.0),
        (2.76, 4.45, 1.32, 5.65, 2.62, 6.85, 1.0),
        (4.02, 4.80, 1.15, 6.08, 2.28, 7.45, -1.0),
        (5.28, 4.55, 1.28, 5.82, 2.52, 7.02, 1.0),
    )

    limb_cols = [
        _srgb_tuple_to_linear_rgba((0.86, 0.88, 0.82)),
        _srgb_tuple_to_linear_rgba((0.88, 0.90, 0.84)),
        _srgb_tuple_to_linear_rgba((0.86, 0.88, 0.82)),
        _srgb_tuple_to_linear_rgba((0.82, 0.84, 0.78)),
    ]

    for idx, (az, z0, r_mid, z_mid, r_tip, z_tip, sgn) in enumerate(limb_specs):
        ca, sa = math.cos(az), math.sin(az)
        tx, ty = -sa * sgn, ca * sgn

        p0 = Vector((0.02 + ca * 0.14, 0.04 + sa * 0.14, z0))
        p1 = Vector((ca * (r_mid * 0.55) + tx * 0.18, sa * (r_mid * 0.55) + ty * 0.18, z0 + (z_mid - z0) * 0.55))
        p2 = Vector((ca * r_mid + tx * 0.24, sa * r_mid + ty * 0.24, z_mid))
        p3 = Vector((ca * r_tip + tx * 0.12, sa * r_tip + ty * 0.12, z_tip))

        _add_uv_tube(
            bm_bark,
            [
                (p0.x, p0.y, p0.z, 0.24),
                (p1.x, p1.y, p1.z, 0.19),
                (p2.x, p2.y, p2.z, 0.15),
                (p3.x, p3.y, p3.z, 0.105),
            ],
            segments=7,
            uv_u_tiles=0.8,
            uv_v_per_meter=0.78,
            cap_start=True,
            cap_end=True,
            station_colors=limb_cols,
        )

        # Mid-limb canopy anchor
        canopy_anchors.append((p2, (p2 - p0).normalized(), "mid", 2.25))
        canopy_anchors.append((p3, (p3 - p2).normalized(), "outer", 2.45))

        # 2 upper spreading boughs per primary limb (10 boughs total):
        # Bough A: wide lateral spreading bough
        az_a = az + sgn * 0.42
        ca_a, sa_a = math.cos(az_a), math.sin(az_a)
        b_a0 = p2.lerp(p3, 0.42)
        b_a1 = b_a0 + Vector((ca_a * 0.78, sa_a * 0.78, 0.52))
        b_a2 = b_a0 + Vector((ca_a * 1.48, sa_a * 1.48, 0.82))
        _add_uv_tube(
            bm_bark,
            [
                (b_a0.x, b_a0.y, b_a0.z, 0.115),
                (b_a1.x, b_a1.y, b_a1.z, 0.082),
                (b_a2.x, b_a2.y, b_a2.z, 0.052),
            ],
            segments=6,
            uv_u_tiles=0.65,
            uv_v_per_meter=0.85,
            cap_start=True,
            cap_end=True,
            station_colors=limb_cols[:3],
        )
        canopy_anchors.append((b_a1, (b_a1 - b_a0).normalized(), "mid", 2.20))
        canopy_anchors.append((b_a2, (b_a2 - b_a1).normalized(), "outer", 2.40))

        # Bough B: upper rising crown bough
        az_b = az - sgn * 0.36
        ca_b, sa_b = math.cos(az_b), math.sin(az_b)
        b_b0 = p2.lerp(p3, 0.72)
        b_b1 = b_b0 + Vector((ca_b * 0.56, sa_b * 0.56, 0.78))
        b_b2 = b_b0 + Vector((ca_b * 0.96, sa_b * 0.96, 1.38))
        _add_uv_tube(
            bm_bark,
            [
                (b_b0.x, b_b0.y, b_b0.z, 0.105),
                (b_b1.x, b_b1.y, b_b1.z, 0.075),
                (b_b2.x, b_b2.y, b_b2.z, 0.048),
            ],
            segments=6,
            uv_u_tiles=0.65,
            uv_v_per_meter=0.85,
            cap_start=True,
            cap_end=True,
            station_colors=limb_cols[:3],
        )
        canopy_anchors.append((b_b1, (b_b1 - b_b0).normalized(), "upper", 2.35))
        canopy_anchors.append((b_b2, (b_b2 - b_b1).normalized(), "crown", 2.30))

    # Central crown leader stem rising from trunk apex so upper crown has grounded wood support
    leader_pts = [
        (-0.04, 0.02, 5.20, 0.20),
        (0.06, -0.05, 6.45, 0.145),
        (-0.05, 0.04, 7.60, 0.098),
        (0.02, 0.02, 8.55, 0.055),
    ]
    _add_uv_tube(
        bm_bark,
        leader_pts,
        segments=6,
        uv_u_tiles=0.7,
        uv_v_per_meter=0.82,
        cap_start=True,
        cap_end=True,
        station_colors=limb_cols,
    )

    # 4. 48 curved intersecting broadleaf canopy branch clusters (each = volumetric crossed pair of 2x2 domed cards)
    # Build deterministic list of 48 cluster placements creating a majestic rounded rainforest dome with airy gaps!
    cluster_specs: list[tuple[Vector, Vector, float, float]] = []

    # 30 clusters directly anchored along the 30 limb/bough nodes (1 per anchor)
    for idx, (pt, out_dir, tier, base_sz) in enumerate(canopy_anchors):
        # Pull anchor slightly inward along limb so stem sits solidly on wood
        anchor = pt - out_dir * 0.28
        sz = base_sz * 1.18 * (0.92 + 0.20 * math.sin(idx * 2.17 + 0.5))
        # Tilt organically outward & upward for lush multi-tiered umbrella layering
        z_lift = 0.56 if tier in ("upper", "crown") else 0.24
        dir_v = (out_dir + Vector((0.0, 0.0, z_lift))).normalized()
        roll = math.radians(22.0 * math.sin(idx * 1.93))
        cluster_specs.append((anchor, dir_v, sz, roll))

    # 8 wider outer canopy skirt & mid-interior gap-filling clusters
    for i in range(8):
        az = (i / 8.0) * math.tau + 0.44 + 0.14 * math.sin(i * 2.7)
        rad = 1.65 + 0.72 * (0.5 + 0.5 * math.cos(i * 1.9))
        z = 5.75 + 0.95 * (0.5 + 0.5 * math.sin(i * 2.3 + 0.6))
        anchor = Vector((math.cos(az) * rad, math.sin(az) * rad, z))
        dir_v = Vector((math.cos(az) * 0.88, math.sin(az) * 0.88, 0.24 + 0.22 * math.sin(i * 1.7))).normalized()
        sz = 2.45 + 0.48 * (0.5 + 0.5 * math.cos(i * 2.5))
        roll = math.radians(26.0 * math.cos(i * 2.1))
        cluster_specs.append((anchor, dir_v, sz, roll))

    # 10 sunlit upper dome crown clusters crowning the central leader (tall rounded dome reaching ~9.5m before scale)
    for i in range(10):
        if i == 0:
            anchor = Vector((0.0, 0.0, 7.65))
            dir_v = Vector((0.10, -0.06, 0.99)).normalized()
            sz = 2.95
        elif i == 1:
            anchor = Vector((-0.18, 0.16, 7.25))
            dir_v = Vector((-0.26, 0.22, 0.94)).normalized()
            sz = 2.75
        else:
            k = i - 2
            az = (k / 8.0) * math.tau + 0.28
            rad = 0.65 + 0.68 * (k % 2)
            z = 7.15 + 0.72 * ((k % 3) * 0.5)
            anchor = Vector((math.cos(az) * rad, math.sin(az) * rad, z))
            dir_v = Vector((math.cos(az) * 0.54, math.sin(az) * 0.54, 0.84)).normalized()
            sz = 2.45 + 0.42 * (0.5 + 0.5 * math.sin(k * 2.3))
        roll = math.radians(20.0 * math.sin(i * 2.9))
        cluster_specs.append((anchor, dir_v, sz, roll))

    assert len(cluster_specs) == 48

    canopy_center = Vector((0.0, 0.0, 6.85))
    for idx, (anchor, dir_v, sz, roll) in enumerate(cluster_specs):
        # Gentle spherical canopy AO shading (bright enough so sunlit emerald reads richly on TV)
        rel = anchor - canopy_center
        h_norm = max(0.0, min(1.0, (anchor.z - 5.3) / 3.4))
        r_norm = max(0.0, min(1.0, Vector((rel.x, rel.y, 0.0)).length / 3.4))
        sun = max(0.0, min(1.0, 0.46 + 0.40 * h_norm + 0.20 * r_norm))
        hue_j = 0.05 * math.sin(idx * 2.71)

        base_c = _srgb_tuple_to_linear_rgba(
            (
                max(0.62, min(1.0, (0.68 + 0.22 * sun) + hue_j)),
                max(0.70, min(1.0, (0.76 + 0.18 * sun))),
                max(0.56, min(1.0, (0.62 + 0.20 * sun) - hue_j * 0.5)),
            )
        )
        tip_c = _srgb_tuple_to_linear_rgba(
            (
                max(0.78, min(1.0, (0.84 + 0.16 * sun) + hue_j)),
                max(0.84, min(1.0, (0.90 + 0.10 * sun))),
                max(0.70, min(1.0, (0.76 + 0.16 * sun) - hue_j * 0.5)),
            )
        )

        # Primary outward/upward domed broadleaf spray card (8 tris)
        _add_domed_foliage_card(
            bm_canopy,
            anchor,
            dir_v,
            Vector((0.0, 0.0, 1.0)),
            width=sz * 1.04,
            length=sz * 0.96,
            dome=sz * 0.14,
            arch_drop=sz * 0.08,
            roll_rad=roll,
            flip_u=(idx % 2 == 0),
            v_min=0.02,
            base_col=base_c,
            tip_col=tip_c,
        )

        # Companion intersecting curved card tilted ~62 deg around the stem axis for full 3D volume from all views (8 tris)
        cross_roll = roll + math.radians(62.0 if idx % 2 == 0 else -62.0)
        # Slightly yaw the companion card so leaf silhouettes interleave naturally instead of forming a rigid +
        yaw_q = Euler((0.0, 0.0, math.radians(18.0 if idx % 2 == 0 else -18.0)), "XYZ").to_matrix()
        dir_v2 = (yaw_q @ dir_v).normalized()
        _add_domed_foliage_card(
            bm_canopy,
            anchor + dir_v * (sz * 0.06),
            dir_v2,
            Vector((0.0, 0.0, 1.0)),
            width=sz * 0.92,
            length=sz * 0.88,
            dome=sz * 0.12,
            arch_drop=sz * 0.06,
            roll_rad=cross_roll,
            flip_u=(idx % 2 == 1),
            v_min=0.06,
            base_col=base_c,
            tip_col=tip_c,
        )

    _finalize_speedtree_mesh(bpy, "JungleTrunk", bm_bark, mat_bark, flatten_bottom_z=0.0)
    _finalize_speedtree_mesh(bpy, "JungleCanopy", bm_canopy, mat_canopy, recalc_normals=False)


# ---------------------------------------------------------------------------
# 3. BERRY BUSH (targetHeight: 1.15m, <= 2200 tris, 3 materials)
# ---------------------------------------------------------------------------


def build_berry_bush(bpy: Any) -> None:
    """Lush SpeedTree-style tropical berry bush with woody stems, 18 leaf clusters & 18 berry clusters."""
    mat_bark = _make_bark_material(
        bpy,
        "BushBarkMat",
        "jungle_bark_albedo.png",
        "jungle_bark_normal.png",
        roughness=0.88,
        normal_strength=0.90,
        use_vertex_color=True,
    )
    mat_foliage = _make_foliage_material(
        bpy,
        "BushFoliageMat",
        "jungle_canopy_cutout.png",
        roughness=0.62,
        alpha_cutoff=0.45,
        use_vertex_color=True,
    )
    mat_berry = _make_berry_material(bpy, "BerryMat", roughness=0.22)

    bm_bark = bmesh.new()
    bm_foliage = bmesh.new()
    bm_berries = bmesh.new()

    # 1. Grounded woody root crown & 6 forked spreading shrub stems seated broadly & flush on z = 0
    stem_cols = [
        _srgb_tuple_to_linear_rgba((0.84, 0.85, 0.80)),
        _srgb_tuple_to_linear_rgba((0.90, 0.91, 0.86)),
        _srgb_tuple_to_linear_rgba((0.94, 0.95, 0.90)),
        _srgb_tuple_to_linear_rgba((0.88, 0.90, 0.85)),
    ]
    # Compact low woody root collar hidden neatly inside lower foliage skirt
    _add_uv_tube(
        bm_bark,
        [
            (0.0, 0.0, 0.0, 0.125),
            (0.01, -0.01, 0.10, 0.092),
            (0.00, 0.01, 0.22, 0.058),
        ],
        segments=7,
        uv_u_tiles=1.0,
        uv_v_per_meter=1.8,
        cap_start=True,
        cap_end=True,
        flatten_bottom_z=0.0,
        station_colors=stem_cols[:3],
    )

    for i in range(6):
        az = (i / 6.0) * math.tau + 0.22 + 0.14 * math.sin(i * 2.1)
        ca, sa = math.cos(az), math.sin(az)
        reach = 0.44 + 0.08 * math.cos(i * 1.9)
        top_z = 0.52 + 0.12 * (i % 2)
        swirl = 0.05 * (1.0 if i % 2 == 0 else -1.0)
        stations = [
            (ca * 0.07, sa * 0.07, 0.00, 0.048),
            (ca * (reach * 0.45) - sa * swirl, sa * (reach * 0.45) + ca * swirl, top_z * 0.36, 0.036),
            (ca * (reach * 0.80), sa * (reach * 0.80), top_z * 0.74, 0.025),
            (ca * reach, sa * reach, top_z, 0.015),
        ]
        _add_uv_tube(
            bm_bark,
            stations,
            segments=5,
            uv_u_tiles=0.7,
            uv_v_per_meter=1.9,
            cap_start=True,
            cap_end=True,
            flatten_bottom_z=0.0,
            station_colors=stem_cols,
        )

        # Forked secondary twig off mid-stem
        az_f = az + (0.48 if i % 2 == 0 else -0.48)
        cf, sf = math.cos(az_f), math.sin(az_f)
        p_mid = Vector((stations[1][0], stations[1][1], stations[1][2]))
        p_tip = p_mid + Vector((cf * 0.28, sf * 0.28, 0.24))
        _add_uv_tube(
            bm_bark,
            [
                (p_mid.x, p_mid.y, p_mid.z, 0.025),
                (p_tip.x, p_tip.y, p_tip.z, 0.012),
            ],
            segments=5,
            uv_u_tiles=0.6,
            uv_v_per_meter=2.0,
            cap_start=True,
            cap_end=True,
            station_colors=stem_cols[1:3],
        )

    # 2. 18 curved overlapping broadleaf foliage cards (lush deep tropical shrub green hugging down to ground!)
    # Track outer leaf positions so berry clusters nestle directly on real leaves!
    berry_hosts: list[tuple[Vector, Vector]] = []

    bush_clusters: list[tuple[Vector, Vector, float, float, float]] = []
    for i in range(9):
        az = (i / 9.0) * math.tau + 0.14 + 0.12 * math.sin(i * 2.3)
        ca, sa = math.cos(az), math.sin(az)
        # Low-hugging skirt base near z=0.06..0.11 so foliage grounds naturally with no peg-leg gap
        anchor = Vector((ca * 0.10, sa * 0.10, 0.06 + 0.04 * (i % 2)))
        dir_v = Vector((ca * 0.94, sa * 0.94, 0.28 + 0.10 * math.cos(i * 1.7))).normalized()
        sz = 0.78 + 0.09 * math.sin(i * 1.9)
        roll = math.radians(15.0 * math.sin(i * 2.5))
        bush_clusters.append((anchor, dir_v, sz, roll, 0.82))

        # Nestle 1 berry cluster visibly on the sunlit outer surface of each lower/outer foliage spray
        b_pos = anchor + dir_v * (sz * 0.66) + Vector((0.0, 0.0, 0.14))
        berry_hosts.append((b_pos, dir_v))

    for i in range(6):
        az = (i / 6.0) * math.tau + 0.48 + 0.15 * math.cos(i * 2.1)
        ca, sa = math.cos(az), math.sin(az)
        anchor = Vector((ca * 0.08, sa * 0.08, 0.22 + 0.05 * (i % 2)))
        dir_v = Vector((ca * 0.68, sa * 0.68, 0.73 + 0.08 * math.sin(i * 2.2))).normalized()
        sz = 0.78 + 0.08 * math.cos(i * 1.6)
        roll = math.radians(20.0 * math.cos(i * 1.8))
        bush_clusters.append((anchor, dir_v, sz, roll, 0.93))

        b_pos = anchor + dir_v * (sz * 0.70) + Vector((ca * 0.08, sa * 0.08, 0.04))
        berry_hosts.append((b_pos, dir_v))

    for i in range(3):
        az = (i / 3.0) * math.tau + 0.85
        ca, sa = math.cos(az), math.sin(az)
        anchor = Vector((ca * 0.05, sa * 0.05, 0.36))
        dir_v = Vector((ca * 0.34, sa * 0.34, 0.94)).normalized()
        sz = 0.74 + 0.05 * (i % 2)
        roll = math.radians(24.0 * math.sin(i * 2.4 + 0.5))
        bush_clusters.append((anchor, dir_v, sz, roll, 1.0))

        b_pos = anchor + dir_v * (sz * 0.68) + Vector((ca * 0.12, sa * 0.12, 0.02))
        berry_hosts.append((b_pos, dir_v))

    assert len(bush_clusters) == 18
    assert len(berry_hosts) == 18

    for idx, (anchor, dir_v, sz, roll, sun) in enumerate(bush_clusters):
        # Rich deep lush tropical shrub green tint (clear leaf veins on TV, distinct from canopy)
        hue_j = 0.04 * math.sin(idx * 2.3)
        base_c = _srgb_tuple_to_linear_rgba(
            (
                (0.58 + 0.14 * sun) + hue_j,
                (0.74 + 0.14 * sun),
                (0.52 + 0.12 * sun) - hue_j * 0.5,
            )
        )
        tip_c = _srgb_tuple_to_linear_rgba(
            (
                (0.74 + 0.14 * sun) + hue_j,
                (0.92 + 0.08 * sun),
                (0.66 + 0.12 * sun) - hue_j * 0.5,
            )
        )

        # Primary cupped curved card (8 tris)
        _add_domed_foliage_card(
            bm_foliage,
            anchor,
            dir_v,
            Vector((0.0, 0.0, 1.0)),
            width=sz * 1.04,
            length=sz * 0.96,
            dome=sz * 0.18,
            arch_drop=sz * 0.08,
            roll_rad=roll,
            flip_u=(idx % 2 == 0),
            v_min=0.06,
            base_col=base_c,
            tip_col=tip_c,
        )

        # Intersecting companion curved card for solid 360-degree shrub fullness (8 tris)
        cross_roll = roll + math.radians(58.0 if idx % 2 == 0 else -58.0)
        yaw_q = Euler((0.0, 0.0, math.radians(16.0 if idx % 2 == 0 else -16.0)), "XYZ").to_matrix()
        dir_v2 = (yaw_q @ dir_v).normalized()
        _add_domed_foliage_card(
            bm_foliage,
            anchor + dir_v * 0.04,
            dir_v2,
            Vector((0.0, 0.0, 1.0)),
            width=sz * 0.90,
            length=sz * 0.86,
            dome=sz * 0.14,
            arch_drop=sz * 0.05,
            roll_rad=cross_roll,
            flip_u=(idx % 2 == 1),
            v_min=0.10,
            base_col=base_c,
            tip_col=tip_c,
        )

    # 3. 18 small glossy Crimson Berry (#D82E3E) & Sapphire Berry (#3B66E8) clusters nestled among outer leaves
    crimson_col = _hex_to_linear_rgba("#D82E3E")
    sapphire_col = _hex_to_linear_rgba("#3B66E8")

    for idx, (b_pos, out_dir) in enumerate(berry_hosts):
        b_col = crimson_col if (idx % 2 == 0) else sapphire_col
        right_b = out_dir.cross(Vector((0.0, 0.0, 1.0)))
        if right_b.length < 1e-4:
            right_b = Vector((1.0, 0.0, 0.0))
        else:
            right_b.normalize()
        up_b = right_b.cross(out_dir).normalized()

        # Tight cluster of 3 glossy berries per cluster (3 x 20 tris = 60 tris x 18 = 1080 tris)
        offsets = (
            (0.0, 0.0, 0.0, 0.036),
            (0.042, 0.022, 0.014, 0.032),
            (-0.036, 0.026, -0.016, 0.031),
        )
        for ox, oy, oz, rad in offsets:
            pos = b_pos + right_b * ox + up_b * oy + out_dir * oz
            _add_berry_orb(bm_berries, (pos.x, pos.y, max(0.08, pos.z)), rad, b_col)

    _finalize_speedtree_mesh(bpy, "BerryBushStems", bm_bark, mat_bark, flatten_bottom_z=0.0)
    _finalize_speedtree_mesh(
        bpy, "BerryBushFoliage", bm_foliage, mat_foliage, recalc_normals=False, flatten_bottom_z=0.02
    )
    _finalize_speedtree_mesh(bpy, "BerryBushBerries", bm_berries, mat_berry)


# ---------------------------------------------------------------------------
# Entrypoint
# ---------------------------------------------------------------------------


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "palm-tree")
    if variant == "palm-tree":
        build_palm_tree(bpy)
    elif variant == "jungle-tree":
        build_jungle_tree(bpy)
    elif variant == "berry-bush":
        build_berry_bush(bpy)
    else:
        raise ValueError(f"Unknown trees_speedtree variant: {variant!r}")
