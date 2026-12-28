"""UV-Atlas PBR Blender generator for Sludge Squad Wave 2 Hero Landmarks.

Produces `landmark-church` (St. Godard's Gothic Church, 16.0 m tall, facing -Y,
grounded dead-flat at z = 0.0, `pivot: "bottom-center"`), strictly <= 2 materials
and 2 meshes (`ChurchStructure` + `ChurchStainedGlass`) for only 2 draw calls:

  - Weathered mossy PNW ashlar stone nave with chamfered exterior buttresses.
  - Steeply pitched dark weathered slate-shingle gable roof + stone gable coping.
  - Prominent front Gothic facade (-Y): open pointed-arch entrance portal with
    double dark-timber doors, stone entrance steps, and a circular stained-glass
    Rose Window with radial stone tracery mullions.
  - Tall Gothic Bell-Tower Steeple rising to 16.0 m with louvered belfry openings,
    octagonal slate spire, and wrought-iron Gothic Cross at the apex.
  - Glowing warm amber/crimson stained-glass Rose Window & tall side Gothic
    lancet windows (`ChurchStainedGlass` emissive mesh).
"""

from __future__ import annotations

import math
import os
import sys
from typing import Any

import bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector

_MODELS_DIR = os.path.dirname(os.path.abspath(__file__))
if _MODELS_DIR not in sys.path:
    sys.path.insert(0, _MODELS_DIR)

import _pbr_textures as pbr


# ---------------------------------------------------------------------------
# Color, Texture & 512x512 POT UV-Atlas Helpers
# ---------------------------------------------------------------------------


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_srgb(hex_str: str) -> tuple[float, float, float]:
    h = hex_str.lstrip("#")
    return (
        int(h[0:2], 16) / 255.0,
        int(h[2:4], 16) / 255.0,
        int(h[4:6], 16) / 255.0,
    )


def hex_color(hex_str: str) -> tuple[float, float, float]:
    r, g, b = hex_srgb(hex_str)
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b))


def _feather_bump_border(bump: np.ndarray, margin: int = 3) -> np.ndarray:
    out = np.array(bump, dtype=np.float32, copy=True)
    h, w = out.shape
    for i in range(margin):
        alpha = float(i) / float(max(1, margin))
        out[i, :] = 0.5 + (out[i, :] - 0.5) * alpha
        out[h - 1 - i, :] = 0.5 + (out[h - 1 - i, :] - 0.5) * alpha
        out[:, i] = 0.5 + (out[:, i] - 0.5) * alpha
        out[:, w - 1 - i] = 0.5 + (out[:, w - 1 - i] - 0.5) * alpha
    return out


def _apply_unit_uvs(tmp: bmesh.types.BMesh) -> None:
    uv_layer = tmp.loops.layers.uv.verify()
    if len(tmp.verts) == 0 or len(tmp.faces) == 0:
        return
    pbr.apply_box_uvs(tmp, scale=1.0)
    u_min = float("inf")
    u_max = float("-inf")
    v_min = float("inf")
    v_max = float("-inf")
    for face in tmp.faces:
        for loop in face.loops:
            u, v = loop[uv_layer].uv
            u_min = min(u_min, u)
            u_max = max(u_max, u)
            v_min = min(v_min, v)
            v_max = max(v_max, v)
    span = max(1e-5, u_max - u_min, v_max - v_min)
    inv_span = 1.0 / span
    u_pad = 0.5 * (1.0 - (u_max - u_min) * inv_span)
    v_pad = 0.5 * (1.0 - (v_max - v_min) * inv_span)
    for face in tmp.faces:
        for loop in face.loops:
            u, v = loop[uv_layer].uv
            nu = (u - u_min) * inv_span + u_pad
            nv = (v - v_min) * inv_span + v_pad
            loop[uv_layer].uv = (max(0.0, min(1.0, nu)), max(0.0, min(1.0, nv)))


_ATLAS_RECTS: dict[str, tuple[float, float, float, float]] = {
    "stone": (0.018, 0.018, 0.482, 0.482),    # [0:256,   0:256] ashlar cut stone + moss
    "slate": (0.518, 0.018, 0.982, 0.482),    # [0:256, 256:512] dark slate roof shingles
    "timber": (0.040, 0.555, 0.210, 0.945),   # [256:512, 0:128] weathered dark church oak
    "trim": (0.290, 0.555, 0.460, 0.945),     # [256:512, 128:256] pale limestone quoins/tracery
    "iron": (0.540, 0.555, 0.710, 0.945),     # [256:512, 256:384] wrought iron cross/hinges
    "interior": (0.790, 0.555, 0.960, 0.945), # [256:512, 384:512] deep shadow nave recess
}


class SplitPartBuilder:
    def __init__(self) -> None:
        self._bm = bmesh.new()
        self._uv = self._bm.loops.layers.uv.verify()

    def merge_closed(self, tmp: bmesh.types.BMesh, slot: str, *, smooth: bool = False) -> None:
        bmesh.ops.remove_doubles(tmp, verts=tmp.verts, dist=1e-4)
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        _apply_unit_uvs(tmp)
        tmp_uv = tmp.loops.layers.uv.verify()
        u0, v0, u1, v1 = _ATLAS_RECTS.get(slot, _ATLAS_RECTS["stone"])
        du = u1 - u0
        dv = v1 - v0
        tmp.verts.index_update()
        vert_map = {v.index: self._bm.verts.new(v.co) for v in tmp.verts}
        for f in tmp.faces:
            try:
                nf = self._bm.faces.new([vert_map[v.index] for v in f.verts])
                nf.smooth = smooth
                for src_l, dst_l in zip(f.loops, nf.loops):
                    su, sv = src_l[tmp_uv].uv
                    dst_l[self._uv].uv = (u0 + su * du, v0 + sv * dv)
            except ValueError:
                pass
        tmp.free()

    def build_object(self, bpy: Any, name: str, mat: Any) -> Any:
        mesh = bpy.data.meshes.new(name)
        self._bm.to_mesh(mesh)
        self._bm.free()
        mesh.materials.append(mat)
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj


def _gen_gothic_stone_maps(size: int = 256, seed: int = 901) -> tuple[np.ndarray, np.ndarray]:
    """Weathered Pacific Northwest ashlar church masonry with mortar lines and damp moss."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_s = pbr.gen_fbm(size, seed, octaves=4, base_freq=6)
    n_m = pbr.gen_fbm(size, seed + 1, octaves=4, base_freq=5)

    # Staggered ashlar stone courses (8 rows x 4 columns)
    row_f = yv * 8.0
    row_i = np.floor(row_f).astype(np.int32)
    col_f = xv * 4.0 + (row_i % 2) * 0.5
    mortar_h = (np.abs((row_f % 1.0) - 0.5) > 0.455).astype(np.float32)
    mortar_v = (np.abs((col_f % 1.0) - 0.5) > 0.465).astype(np.float32)
    mortar = np.maximum(mortar_h, mortar_v)

    # Per-block value variation
    block_hash = (np.sin(row_i * 12.9898 + np.floor(col_f) * 78.233) * 43758.5453) % 1.0
    lo = np.array([0.36, 0.37, 0.36], dtype=np.float32)[None, None, :]
    hi = np.array([0.56, 0.57, 0.54], dtype=np.float32)[None, None, :]
    stone = lo + (hi - lo) * np.clip(n_s * 0.65 + block_hash * 0.35, 0.0, 1.0)[..., None]

    # Dark recessed mortar joints
    stone = stone * (1.0 - mortar[..., None] * 0.45) + np.array([0.16, 0.17, 0.16], dtype=np.float32)[None, None, :] * (mortar[..., None] * 0.45)

    # Damp Pacific Northwest moss creeping up from base
    moss_m = np.clip((n_m - 0.54) * 2.4, 0.0, 1.0) * np.clip(1.15 - yv * 1.45, 0.0, 1.0)
    moss_col = np.array([0.22, 0.30, 0.16], dtype=np.float32)[None, None, :]
    albedo = stone * (1.0 - moss_m[..., None] * 0.65) + moss_col * (moss_m[..., None] * 0.65)

    bump = np.clip(0.55 + (n_s - 0.5) * 0.32 - mortar * 0.36, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), bump


def _gen_slate_roof_maps(size: int = 256, seed: int = 902) -> tuple[np.ndarray, np.ndarray]:
    """Dark weathered slate church roof shingles."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_s = pbr.gen_fbm(size, seed, octaves=4, base_freq=7)
    row_f = yv * 12.0
    row_i = np.floor(row_f).astype(np.int32)
    col_f = xv * 8.0 + (row_i % 2) * 0.5
    edge = np.maximum(
        (np.abs((row_f % 1.0) - 0.5) > 0.44).astype(np.float32),
        (np.abs((col_f % 1.0) - 0.5) > 0.46).astype(np.float32),
    )
    lo = np.array([0.14, 0.17, 0.21], dtype=np.float32)[None, None, :]
    hi = np.array([0.26, 0.30, 0.34], dtype=np.float32)[None, None, :]
    albedo = lo + (hi - lo) * n_s[..., None]
    albedo *= (1.0 - edge[..., None] * 0.38)
    bump = np.clip(0.54 + (row_f % 1.0) * 0.22 - edge * 0.34, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), bump


def _gen_stained_glass_mat(bpy: Any) -> Any:
    """Warm amber/gold/crimson gothic stained-glass emissive PBR material."""
    size = 128
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    cx = xv - 0.5
    cy = yv - 0.5
    rad = np.sqrt(cx * cx + cy * cy)
    ang = np.atan2(cy, cx)
    # Lead came mullions + colored glass panes
    spokes = (np.abs(np.sin(ang * 4.0)) < 0.10).astype(np.float32)
    rings = ((np.abs(rad - 0.22) < 0.025) | (np.abs(rad - 0.40) < 0.025)).astype(np.float32)
    lead = np.maximum(spokes, rings)

    gold = np.array([0.96, 0.70, 0.22], dtype=np.float32)[None, None, :]
    crimson = np.array([0.82, 0.18, 0.16], dtype=np.float32)[None, None, :]
    cobalt = np.array([0.22, 0.42, 0.78], dtype=np.float32)[None, None, :]

    mix_r = np.clip((rad - 0.18) * 3.5, 0.0, 1.0)[..., None]
    pane = gold * (1.0 - mix_r) + crimson * mix_r
    outer = np.clip((rad - 0.36) * 5.0, 0.0, 1.0)[..., None]
    pane = pane * (1.0 - outer * 0.55) + cobalt * (outer * 0.55)

    albedo = pane * (1.0 - lead[..., None] * 0.85) + np.array([0.08, 0.08, 0.09], dtype=np.float32)[None, None, :] * (lead[..., None] * 0.85)
    mat = pbr.make_pbr_textured_material(
        "ChurchStainedGlass",
        albedo,
        roughness=0.18,
        metallic=0.08,
        jpeg_quality=80,
    )
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is not None and "Emission Color" in bsdf.inputs:
        # Wire stained glass texture into emission so lancets & rose window glow warmly
        for node in nt.nodes:
            if node.type == "TEX_IMAGE":
                nt.links.new(node.outputs["Color"], bsdf.inputs["Emission Color"])
                break
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = 2.6
    return mat


def _build_church_atlas() -> Any:
    stone_a, stone_b = _gen_gothic_stone_maps(256, 901)
    slate_a, slate_b = _gen_slate_roof_maps(256, 902)

    albedo = np.zeros((512, 512, 3), dtype=np.float32)
    rough = np.full((512, 512), 0.78, dtype=np.float32)
    metal = np.zeros((512, 512), dtype=np.float32)
    bump = np.full((512, 512), 0.5, dtype=np.float32)

    albedo[0:256, 0:256, :] = stone_a
    rough[0:256, 0:256] = 0.82
    bump[0:256, 0:256] = _feather_bump_border(stone_b, margin=3)

    albedo[0:256, 256:512, :] = slate_a
    rough[0:256, 256:512] = 0.64
    bump[0:256, 256:512] = _feather_bump_border(slate_b, margin=3)

    top_specs = [
        (0, 128, "#3C2B20", 0.78, 0.04),      # timber
        (128, 256, "#86847A", 0.76, 0.02),    # pale stone trim / quoins / tracery
        (256, 384, "#24282E", 0.40, 0.78),    # wrought iron cross & hardware
        (384, 512, "#0E1014", 0.92, 0.0),     # dark vestibule interior
    ]
    for x0, x1, h_col, r_val, m_val in top_specs:
        albedo[256:512, x0:x1, :] = np.array(hex_srgb(h_col), dtype=np.float32)[None, None, :]
        rough[256:512, x0:x1] = r_val
        metal[256:512, x0:x1] = m_val

    return pbr.make_pbr_textured_material(
        "ChurchStoneAtlas",
        albedo,
        roughness=0.76,
        metallic=0.06,
        bump_map=bump[::2, ::2],
        bump_strength=0.36,
        jpeg_quality=72,
    )


# ---------------------------------------------------------------------------
# Architectural BMesh Primitives
# ---------------------------------------------------------------------------


def _add_box(
    pb: SplitPartBuilder,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    slot: str,
    *,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    sx, sy, sz = size
    for v in tmp.verts:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z *= sz
    if bevel > 1e-5:
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=bevel,
            segments=1,
            affect="EDGES",
            clamp_overlap=True,
        )
    xf = Matrix.Translation(Vector(center)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xf, verts=tmp.verts)
    pb.merge_closed(tmp, slot, smooth=False)


def _add_prism_y(
    pb: SplitPartBuilder,
    xz_pts: list[tuple[float, float]],
    y0: float,
    y1: float,
    slot: str,
) -> None:
    """Extrude a 2D (x, z) cross-section along Y from y0 to y1."""
    tmp = bmesh.new()
    vf = [tmp.verts.new((x, y0, z)) for (x, z) in xz_pts]
    vb = [tmp.verts.new((x, y1, z)) for (x, z) in xz_pts]
    n = len(xz_pts)
    try:
        tmp.faces.new(vf)
    except ValueError:
        pass
    try:
        tmp.faces.new(list(reversed(vb)))
    except ValueError:
        pass
    for i in range(n):
        j = (i + 1) % n
        try:
            tmp.faces.new((vf[j], vf[i], vb[i], vb[j]))
        except ValueError:
            pass
    pb.merge_closed(tmp, slot, smooth=False)


def _add_pyramid_spire(
    pb: SplitPartBuilder,
    center_xy: tuple[float, float],
    z_base: float,
    z_tip: float,
    r_base: float,
    segments: int,
    slot: str,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cone(
        tmp,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=r_base,
        radius2=0.06,
        depth=(z_tip - z_base),
    )
    xf = Matrix.Translation(Vector((center_xy[0], center_xy[1], (z_base + z_tip) * 0.5)))
    bmesh.ops.transform(tmp, matrix=xf, verts=tmp.verts)
    pb.merge_closed(tmp, slot, smooth=False)


def _add_cyl(
    pb: SplitPartBuilder,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float,
    slot: str,
    *,
    segments: int = 12,
) -> None:
    v0 = Vector(p0)
    v1 = Vector(p1)
    delta = v1 - v0
    length = delta.length
    if length < 1e-5:
        return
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
    rot_q = Vector((0.0, 0.0, 1.0)).rotation_difference(delta.normalized())
    xf = Matrix.Translation((v0 + v1) * 0.5) @ rot_q.to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xf, verts=tmp.verts)
    pb.merge_closed(tmp, slot, smooth=False)


def _add_lancet_window(
    struct_pb: SplitPartBuilder,
    glass_pb: SplitPartBuilder,
    center: tuple[float, float, float],
    normal_axis: str,
    w: float,
    h: float,
) -> None:
    """Add a pointed Gothic lancet stone frame + glowing stained-glass pane."""
    cx, cy, cz = center
    frame_d = 0.24
    if normal_axis == "X":
        sign = 1.0 if cx >= 0 else -1.0
        # Stone jambs & sill
        _add_box(struct_pb, (cx, cy, cz - h * 0.5), (frame_d, w + 0.34, 0.20), "trim")
        for sy in (-1.0, 1.0):
            _add_box(struct_pb, (cx, cy + sy * (w * 0.5 + 0.09), cz), (frame_d, 0.18, h), "trim")
        # Pointed Gothic top gable hood
        _add_box(struct_pb, (cx, cy - w * 0.24, cz + h * 0.52), (frame_d, w * 0.65, 0.16), "trim", rot=(0.56, 0.0, 0.0))
        _add_box(struct_pb, (cx, cy + w * 0.24, cz + h * 0.52), (frame_d, w * 0.65, 0.16), "trim", rot=(-0.56, 0.0, 0.0))
        # Center vertical mullion
        _add_box(struct_pb, (cx + sign * 0.04, cy, cz), (0.10, 0.09, h + 0.16), "trim")
        # Glowing stained glass pane recessed inside stone frame
        _add_box(glass_pb, (cx - sign * 0.02, cy, cz + 0.06), (0.08, w * 0.94, h * 0.96), "stone")
    else:
        sign = -1.0 if cy <= 0 else 1.0
        _add_box(struct_pb, (cx, cy, cz - h * 0.5), (w + 0.34, frame_d, 0.20), "trim")
        for sx in (-1.0, 1.0):
            _add_box(struct_pb, (cx + sx * (w * 0.5 + 0.09), cy, cz), (0.18, frame_d, h), "trim")
        _add_box(struct_pb, (cx - w * 0.24, cy, cz + h * 0.52), (w * 0.65, frame_d, 0.16), "trim", rot=(0.0, -0.56, 0.0))
        _add_box(struct_pb, (cx + w * 0.24, cy, cz + h * 0.52), (w * 0.65, frame_d, 0.16), "trim", rot=(0.0, 0.56, 0.0))
        _add_box(glass_pb, (cx, cy - sign * 0.02, cz + 0.06), (w * 0.94, 0.08, h * 0.96), "stone")


# ---------------------------------------------------------------------------
# Build St. Godard's Gothic Church (16.0 m tall, 2 mats, 2 draw calls)
# ---------------------------------------------------------------------------


def build_landmark_church(bpy: Any) -> None:
    mat_atlas = _build_church_atlas()
    mat_glass = _gen_stained_glass_mat(bpy)

    st = SplitPartBuilder()
    gl = SplitPartBuilder()

    # Grounded foundation plinth & front entrance stone steps (z: 0.0 .. 0.60)
    _add_box(st, (0.0, 0.2, 0.30), (9.8, 15.8, 0.60), "trim")
    # 3 descending wide entrance steps facing -Y
    _add_box(st, (0.0, -7.95, 0.22), (4.6, 0.90, 0.44), "trim")
    _add_box(st, (0.0, -8.50, 0.14), (5.0, 0.60, 0.28), "trim")
    _add_box(st, (0.0, -8.90, 0.06), (5.4, 0.45, 0.12), "trim")

    # Main Gothic Nave Stone Walls (x: -4.4..+4.4, y: -7.2..+7.6, z: 0.60..6.60)
    # Left & Right Nave Walls + Rear Apse Wall
    _add_box(st, (-4.05, 0.2, 3.60), (0.70, 14.8, 6.00), "stone")
    _add_box(st, (4.05, 0.2, 3.60), (0.70, 14.8, 6.00), "stone")
    _add_box(st, (0.0, 7.25, 3.60), (8.80, 0.70, 6.00), "stone")
    # Dark interior floor & rear backdrop visible through open front archway
    _add_box(st, (0.0, 0.4, 0.62), (7.6, 14.0, 0.08), "interior")
    _add_box(st, (0.0, -3.5, 2.40), (3.8, 0.20, 3.60), "interior")

    # Front Facade Stone Wall (-Y = -7.2) with open central archway portal (x: -1.4..+1.4, z: 0.6..3.8)
    _add_box(st, (-2.90, -7.20, 3.60), (3.00, 0.80, 6.00), "stone")
    _add_box(st, (2.90, -7.20, 3.60), (3.00, 0.80, 6.00), "stone")
    _add_box(st, (0.0, -7.20, 5.20), (3.20, 0.80, 2.80), "stone")

    # Pointed Gothic Archway Entrance Portal Frame & Open Heavy Timber Double Doors
    for sx in (-1.45, 1.45):
        _add_box(st, (sx, -7.52, 2.10), (0.34, 0.56, 3.00), "trim", bevel=0.04)
    # Pointed stone arch voussoirs flanking doorway top
    _add_box(st, (-0.72, -7.56, 3.88), (1.72, 0.58, 0.34), "trim", rot=(0.0, -0.44, 0.0), bevel=0.04)
    _add_box(st, (0.72, -7.56, 3.88), (1.72, 0.58, 0.34), "trim", rot=(0.0, 0.44, 0.0), bevel=0.04)
    # Propped-open weathered dark oak church doors angled inward
    _add_box(st, (-1.22, -6.58, 2.05), (0.14, 1.25, 2.90), "timber", rot=(0.0, 0.0, 0.38))
    _add_box(st, (1.22, -6.58, 2.05), (0.14, 1.25, 2.90), "timber", rot=(0.0, 0.0, -0.38))

    # Gable End Triangular Walls (Front & Rear) + Steeply Pitched Dark Slate Roof
    gable_pts = [(-4.40, 6.55), (4.40, 6.55), (0.0, 10.60)]
    _add_prism_y(st, gable_pts, -7.60, -6.80, "stone")
    _add_prism_y(st, gable_pts, 6.90, 7.60, "stone")

    # Two pitched dark slate roof slopes with generous Gothic overhang
    slope_len = math.hypot(4.85, 4.30)
    slope_ang = math.atan2(4.30, 4.85)
    _add_box(st, (-2.42, 0.2, 8.65), (slope_len, 15.8, 0.32), "slate", rot=(0.0, -slope_ang, 0.0))
    _add_box(st, (2.42, 0.2, 8.65), (slope_len, 15.8, 0.32), "slate", rot=(0.0, slope_ang, 0.0))
    # Roof ridge beam & front/rear stone gable coping
    _add_box(st, (0.0, 0.2, 10.75), (0.42, 16.0, 0.36), "trim")
    for gy in (-7.62, 7.62):
        _add_box(st, (-2.38, gy, 8.68), (slope_len + 0.15, 0.36, 0.36), "trim", rot=(0.0, -slope_ang, 0.0))
        _add_box(st, (2.38, gy, 8.68), (slope_len + 0.15, 0.36, 0.36), "trim", rot=(0.0, slope_ang, 0.0))

    # Stepped Chamfered Exterior Gothic Stone Buttresses along both nave sides & corners
    for by in (-6.8, -3.4, 0.2, 3.8, 7.2):
        for sx in (-1.0, 1.0):
            _add_box(st, (sx * 4.72, by, 2.10), (0.88, 0.72, 3.00), "stone", bevel=0.05)
            _add_box(st, (sx * 4.56, by, 4.60), (0.58, 0.62, 2.40), "stone", bevel=0.05)
            _add_box(st, (sx * 4.64, by, 3.62), (0.76, 0.76, 0.20), "trim")
            _add_box(st, (sx * 4.54, by, 5.86), (0.64, 0.66, 0.22), "trim")

    # Prominent Circular Gothic Stained-Glass Rose Window on Front Facade (y = -7.60, z = 6.20)
    rose_y = -7.60
    rose_z = 6.20
    # Outer circular stone ring bezel (seated slightly behind glass face so glass is unobstructed!)
    _add_cyl(st, (0.0, rose_y + 0.14, rose_z), (0.0, rose_y - 0.12, rose_z), 1.44, 1.38, "trim", segments=16)
    # Glowing Rose Window stained-glass disc proud of bezel face
    _add_cyl(gl, (0.0, rose_y - 0.08, rose_z), (0.0, rose_y - 0.20, rose_z), 1.24, 1.24, "stone", segments=16)
    # Radial Gothic stone tracery spokes & center boss in front of the glowing stained glass
    for k in range(4):
        ang = (math.pi * k) / 4.0
        _add_box(st, (0.0, rose_y - 0.23, rose_z), (2.46, 0.09, 0.10), "trim", rot=(0.0, ang, 0.0))
    _add_cyl(st, (0.0, rose_y - 0.18, rose_z), (0.0, rose_y - 0.27, rose_z), 0.30, 0.26, "trim", segments=12)

    # Tall Pointed Gothic Stained-Glass Lancet Windows along Nave Sides (3 per side) + Rear Apse
    for wy in (-5.1, -1.6, 2.0, 5.5):
        _add_lancet_window(st, gl, (-4.42, wy, 3.70), "X", w=1.05, h=2.90)
        _add_lancet_window(st, gl, (4.42, wy, 3.70), "X", w=1.05, h=2.90)
    _add_lancet_window(st, gl, (0.0, 7.62, 4.10), "Y", w=1.40, h=3.40)

    # --- Tall Gothic Bell-Tower Steeple & Spire (centered on front-mid bay, y = -4.2, z up to 16.0m) ---
    tw_y = -4.20
    # Square masonry tower shaft rising above nave roof (z: 6.4 .. 11.8)
    _add_box(st, (0.0, tw_y, 9.10), (3.10, 3.10, 5.40), "stone", bevel=0.05)
    # Corner stone quoins & horizontal string-course cornice bands
    for sx in (-1.52, 1.52):
        for sy in (-1.52, 1.52):
            _add_box(st, (sx, tw_y + sy, 9.10), (0.34, 0.34, 5.45), "trim")
    _add_box(st, (0.0, tw_y, 9.65), (3.42, 3.42, 0.28), "trim")
    _add_box(st, (0.0, tw_y, 11.78), (3.52, 3.52, 0.34), "trim")

    # Louvered Belfry Openings on all 4 sides of upper tower (z: 10.65)
    for b_side in (-1.0, 1.0):
        # Front/rear belfry arches
        _add_box(st, (0.0, tw_y + b_side * 1.56, 10.70), (1.35, 0.24, 1.55), "interior")
        for lz in (10.15, 10.50, 10.85, 11.20):
            _add_box(st, (0.0, tw_y + b_side * 1.62, lz), (1.22, 0.14, 0.12), "timber")
        # Left/right belfry arches
        _add_box(st, (b_side * 1.56, tw_y, 10.70), (0.24, 1.35, 1.55), "interior")
        for lz in (10.15, 10.50, 10.85, 11.20):
            _add_box(st, (b_side * 1.62, tw_y, lz), (0.14, 1.22, 0.12), "timber")

    # Steep Octagonal Dark Slate Steeple Spire (z: 11.90 .. 15.10)
    _add_pyramid_spire(st, (0.0, tw_y), z_base=11.90, z_tip=15.15, r_base=1.78, segments=8, slot="slate")
    # 4 corner Gothic pinnacles around spire base
    for sx in (-1.45, 1.45):
        for sy in (-1.45, 1.45):
            _add_pyramid_spire(st, (sx, tw_y + sy), z_base=11.90, z_tip=12.85, r_base=0.26, segments=4, slot="trim")

    # Bold Wrought-Iron Gothic Cross crowning the steeple apex (z: 15.10 .. 16.00)
    _add_box(st, (0.0, tw_y, 15.52), (0.12, 0.12, 0.96), "iron")
    _add_box(st, (0.0, tw_y, 15.68), (0.64, 0.11, 0.12), "iron")

    st.build_object(bpy, "ChurchStructure", mat_atlas)
    gl.build_object(bpy, "ChurchStainedGlass", mat_glass)


# ---------------------------------------------------------------------------
# Entrypoint: build_model(bpy, params)
# ---------------------------------------------------------------------------


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "landmark-church"))
    if variant == "landmark-church":
        build_landmark_church(bpy)
    else:
        raise ValueError(f"Unsupported wave 2 landmark variant: {variant}")
