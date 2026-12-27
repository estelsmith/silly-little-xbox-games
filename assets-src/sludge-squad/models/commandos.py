"""High-contrast UV-PBR Blender generator for Sludge Squad playable Commandos & Hub NPC.

Produces 5 articulated, twilight-readable 3D characters facing -Y (+X right, +Z up),
grounded dead-flat at world z = 0.0 (`pivot: "bottom-center"`), strictly <= 3,000 tris
and strictly 2 Principled BSDF materials each (1 packed 512x512 UV-atlas PBR material
for all opaque cloth/armor/skin/gear/weapons + 1 emissive material for the glowing
Sludge-Core chest medallion or Leon's amber datapad screen), exporting 7 single-material
meshes per character for minimal WebGL2 draw calls:

  - `commando-walter` (1.82 m): Strike leader — rugged olive tactical plate carrier,
      rolled camo sleeves, heavy striker pauldrons, rugged beard + comms headset,
      glowing cyan `#32F5C8` Sludge-Core chest medallion, compact M4 carbine on `ArmR`.
  - `commando-ruby`   (1.74 m): Operator — crimson-accent cropped flight/bomber jacket,
      charcoal combat pants, operator tech backpack + dual antennae, glowing cyan
      `#32F5C8` Sludge-Core chest medallion, compact tactical SMG on `ArmR`.
  - `commando-cato`   (1.86 m): Defender — heavy broad-shouldered slate-blue breacher
      armor plates, enclosed combat helmet with reflective ballistic visor, glowing cyan
      `#32F5C8` Sludge-Core chest medallion, heavy breacher shotgun on `ArmR`.
  - `commando-astrid` (1.72 m): Medic — weathered white & tactical-teal field parka,
      back-mounted trauma med-pack with bold crimson red cross, hair bun + headset,
      glowing cyan `#32F5C8` Sludge-Core chest medallion, compact carbine on `ArmR`.
  - `npc-leon`        (1.78 m): Obsidian Group scientist — weathered white-grey lab coat
      over charcoal slacks & dark tie, glasses, rugged comms datapad/clipboard with
      glowing amber screen held in `ArmL` (no Sludge-Core medallion).

Articulated Node Hierarchy (100% compatible with `entities3d.ts` `findModelNode`):
  - `BodyPivot` (Empty at hip height `(0, 0, hip_z)`)
      - `Torso` (Mesh at `(0, 0, 0)`, carrying `SludgeCoreMedallion` on commandos)
      - `Head`  (Mesh at `(0, head_y, head_z)`)
      - `ArmL`  (Mesh at `(-shoulder_x, shoulder_y, shoulder_z)`, carrying `LeonDatapadGlow` on Leon)
      - `ArmR`  (Mesh at `(+shoulder_x, shoulder_y, shoulder_z)`)
  - `LegL` (root-level Mesh at `(-hip_x, 0, hip_z)`, sole grounded at world `z = 0.0`)
  - `LegR` (root-level Mesh at `(+hip_x, 0, hip_z)`, sole grounded at world `z = 0.0`)
"""

from __future__ import annotations

import math
import os
import sys
from typing import Any, Callable

import bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector

_MODELS_DIR = os.path.dirname(os.path.abspath(__file__))
if _MODELS_DIR not in sys.path:
    sys.path.insert(0, _MODELS_DIR)

import _pbr_textures as pbr


# ---------------------------------------------------------------------------
# Color, Material & Local Procedural Texture Helpers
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


def make_solid_material(
    bpy: Any,
    name: str,
    hex_str: str,
    *,
    roughness: float = 0.55,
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


def _smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / max(1e-6, edge1 - edge0), 0.0, 1.0)
    return (t * t * (3.0 - 2.0 * t)).astype(np.float32)


def _gen_tactical_fabric_maps(
    size: int = 256,
    seed: int = 401,
    *,
    base: tuple[float, float, float],
    camo_col: tuple[float, float, float] | None = None,
    mud: float = 0.25,
    wear: float = 0.22,
) -> tuple[np.ndarray, np.ndarray]:
    """Ripstop military weave / jacket cloth with subtle panel seams, optional camo, and mud hem."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_cloth = pbr.gen_fbm(size, seed, octaves=4, base_freq=5)
    n_camo = pbr.gen_fbm(size, seed + 1, octaves=3, base_freq=4)
    n_grime = pbr.gen_fbm(size, seed + 2, octaves=4, base_freq=8)
    iy, ix = np.mgrid[0:size, 0:size]
    ripstop = (((ix % 8) == 0) | ((iy % 8) == 0)).astype(np.float32)

    b = np.array(base, dtype=np.float32)[None, None, :]
    lo = np.clip(b * 0.78, 0.0, 1.0)
    hi = np.clip(b * 1.22 + 0.03, 0.0, 1.0)
    albedo = lo + (hi - lo) * n_cloth[..., None]
    albedo *= (0.95 + 0.09 * ripstop)[..., None]

    if camo_col is not None:
        cm = _smoothstep(0.48, 0.64, n_camo)[..., None]
        cc = np.array(camo_col, dtype=np.float32)[None, None, :]
        albedo = albedo * (1.0 - cm * 0.65) + cc * (cm * 0.65)

    # Subtle stitched seam grid
    u2 = (xv * 2.0) % 1.0
    v2 = (yv * 2.0) % 1.0
    seam = ((np.abs(u2 - 0.5) < 0.012) | (np.abs(v2 - 0.5) < 0.012)).astype(np.float32)
    albedo *= (1.0 - seam * 0.24)[..., None]

    # Edge wear / grime
    if wear > 0.01:
        w_mask = _smoothstep(0.62, 0.86, n_grime) * wear
        albedo = albedo * (1.0 - w_mask[..., None]) + np.clip(b * 1.38 + 0.05, 0.0, 1.0) * w_mask[..., None]

    if mud > 0.01:
        mud_field = np.clip(1.0 - yv * 1.8, 0.0, 1.0) * 0.55 + n_grime * 0.55
        mud_mask = _smoothstep(0.86 - mud * 0.55, 0.96 - mud * 0.40, mud_field)
        mud_col = np.array([0.20, 0.15, 0.10], dtype=np.float32)[None, None, :]
        albedo = albedo * (1.0 - mud_mask[..., None] * 0.72) + mud_col * (mud_mask[..., None] * 0.72)

    bump = np.clip(0.46 + ripstop * 0.14 + (n_cloth - 0.5) * 0.24 - seam * 0.20, 0.0, 1.0).astype(
        np.float32
    )
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), bump


def _gen_armor_plate_maps(
    size: int = 256,
    seed: int = 431,
    *,
    base: tuple[float, float, float],
) -> tuple[np.ndarray, np.ndarray]:
    """Ballistic matte painted steel armor plates with panel seams, scuffs, and metallic chips."""
    albedo, _rough, bump = pbr.gen_painted_armor_maps(
        size=size,
        seed=seed,
        base=base,
        mud_bottom=0.22,
        scratches=0.36,
    )
    return np.clip(albedo * 1.15 + 0.02, 0.0, 1.0).astype(np.float32), bump


# ---------------------------------------------------------------------------
# Packed 512x512 UV-Atlas Builder (1 Opaque Atlas + 1 Emissive Core = 7 Meshes!)
# ---------------------------------------------------------------------------
#
# Atlas tile layout (512x512 POT, all boundaries on multiples of 128px):
#   Bottom-left  [  0:256,   0:256] -> "primary"  (256x256 full-res fabric/armor)
#   Bottom-right [  0:256, 256:512] -> "dark"     (256x256 full-res dark cloth/pants)
#   Top-0        [256:512,   0:128] -> "accent"   (128x256 gear/visor/cross/hair)
#   Top-1        [256:512, 128:256] -> "skin"     (128x256 skin tone)
#   Top-2        [256:512, 256:384] -> "gunmetal" (128x256 metallic weapon/hardware)
#   Top-3        [256:512, 384:512] -> "badge"    (128x256 warm amber ID badge)

_ATLAS_UV_RECTS: dict[str, tuple[float, float, float, float]] = {
    "primary": (0.018, 0.018, 0.482, 0.482),
    "dark": (0.518, 0.018, 0.982, 0.482),
    "accent": (0.045, 0.560, 0.205, 0.940),
    "skin": (0.295, 0.560, 0.455, 0.940),
    "gunmetal": (0.545, 0.560, 0.705, 0.940),
    "badge": (0.795, 0.560, 0.955, 0.940),
}


def _feather_bump_border(bump: np.ndarray, margin: int = 3) -> np.ndarray:
    """Blend outer border pixels of a height tile toward neutral 0.5 to avoid Sobel seam bleed."""
    out = np.array(bump, dtype=np.float32, copy=True)
    h, w = out.shape
    for i in range(margin):
        alpha = float(i) / float(max(1, margin))
        out[i, :] = 0.5 + (out[i, :] - 0.5) * alpha
        out[h - 1 - i, :] = 0.5 + (out[h - 1 - i, :] - 0.5) * alpha
        out[:, i] = 0.5 + (out[:, i] - 0.5) * alpha
        out[:, w - 1 - i] = 0.5 + (out[:, w - 1 - i] - 0.5) * alpha
    return out


def _apply_unit_uvs(tmp: bmesh.types.BMesh, *, smooth: bool) -> None:
    """Assign strictly [0..1]x[0..1] UVs to a closed primitive with zero wrap-seam spillover."""
    uv_layer = tmp.loops.layers.uv.verify()
    if len(tmp.verts) == 0 or len(tmp.faces) == 0:
        return

    zs = [v.co.z for v in tmp.verts]
    z_min = min(zs)
    z_max = max(zs)
    z_span = z_max - z_min

    if smooth and z_span > 0.025:
        inv_n = 1.0 / float(len(tmp.verts))
        cx = sum(v.co.x for v in tmp.verts) * inv_n
        cy = sum(v.co.y for v in tmp.verts) * inv_n
        inv_pi = 1.0 / math.pi
        inv_z = 1.0 / max(1e-5, z_span)
        for face in tmp.faces:
            for loop in face.loops:
                co = loop.vert.co
                u = abs(math.atan2(co.y - cy, co.x - cx)) * inv_pi
                v = (co.z - z_min) * inv_z
                loop[uv_layer].uv = (max(0.0, min(1.0, u)), max(0.0, min(1.0, v)))
        return

    pbr.apply_box_uvs(tmp, scale=1.0)
    u_min = float("inf")
    u_max = float("-inf")
    v_min = float("inf")
    v_max = float("-inf")
    for face in tmp.faces:
        for loop in face.loops:
            u, v = loop[uv_layer].uv
            if u < u_min:
                u_min = u
            if u > u_max:
                u_max = u
            if v < v_min:
                v_min = v
            if v > v_max:
                v_max = v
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


class SplitPartBuilder:
    """Packs all opaque slots into 1 UV-atlas BMesh and separates only the emissive core."""

    def __init__(self) -> None:
        self._opaque_bm = bmesh.new()
        self._opaque_uv = self._opaque_bm.loops.layers.uv.verify()
        self._core_bm = bmesh.new()
        self._core_uv = self._core_bm.loops.layers.uv.verify()

    def merge_closed(self, tmp: bmesh.types.BMesh, mat: Any, *, smooth: bool = True) -> None:
        slot = str(mat)
        bmesh.ops.remove_doubles(tmp, verts=tmp.verts, dist=1e-4)
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)

        _apply_unit_uvs(tmp, smooth=smooth)
        tmp_uv = tmp.loops.layers.uv.verify()

        if slot == "core":
            target = self._core_bm
            target_uv = self._core_uv
            u0, v0, u1, v1 = (0.05, 0.05, 0.95, 0.95)
        else:
            target = self._opaque_bm
            target_uv = self._opaque_uv
            u0, v0, u1, v1 = _ATLAS_UV_RECTS.get(slot, _ATLAS_UV_RECTS["primary"])

        du = u1 - u0
        dv = v1 - v0
        tmp.verts.index_update()
        vert_map = {v.index: target.verts.new(v.co) for v in tmp.verts}
        for f in tmp.faces:
            try:
                nf = target.faces.new([vert_map[v.index] for v in f.verts])
                nf.smooth = smooth
                for src_loop, dst_loop in zip(f.loops, nf.loops):
                    su, sv = src_loop[tmp_uv].uv
                    dst_loop[target_uv].uv = (u0 + su * du, v0 + sv * dv)
            except ValueError:
                pass
        tmp.free()

    def build_pivot(
        self,
        bpy: Any,
        name: str,
        mats: dict[str, Any],
        *,
        location: tuple[float, float, float] = (0.0, 0.0, 0.0),
        parent: Any = None,
        emissive_child_name: str | None = None,
    ) -> Any:
        mesh = bpy.data.meshes.new(name)
        self._opaque_bm.to_mesh(mesh)
        self._opaque_bm.free()
        mesh.materials.append(mats["_atlas_mat"])
        mesh.update()

        part_obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(part_obj)
        if parent is not None:
            part_obj.parent = parent
            part_obj.matrix_parent_inverse = Matrix.Identity(4)
        part_obj.location = Vector(location)

        if len(self._core_bm.faces) > 0:
            core_name = emissive_child_name or f"{name}_Core"
            core_mesh = bpy.data.meshes.new(core_name)
            self._core_bm.to_mesh(core_mesh)
            core_mesh.materials.append(mats["_core_mat"])
            core_mesh.update()
            core_obj = bpy.data.objects.new(core_name, core_mesh)
            bpy.context.scene.collection.objects.link(core_obj)
            core_obj.parent = part_obj
            core_obj.matrix_parent_inverse = Matrix.Identity(4)
            core_obj.location = Vector((0.0, 0.0, 0.0))

        self._core_bm.free()
        return part_obj


# ---------------------------------------------------------------------------
# Clean Low-Poly Character Primitives
# ---------------------------------------------------------------------------


def _compute_ring_frames(
    centers: list[Vector],
    ref_hint: Vector = Vector((0.0, -1.0, 0.0)),
) -> list[tuple[Vector, Vector, Vector]]:
    n = len(centers)
    frames: list[tuple[Vector, Vector, Vector]] = []
    prev_fwd = ref_hint.normalized()
    for i in range(n):
        if i == 0:
            tang = (centers[1] - centers[0]).normalized()
        elif i == n - 1:
            tang = (centers[-1] - centers[-2]).normalized()
        else:
            t1 = (centers[i] - centers[i - 1]).normalized()
            t2 = (centers[i + 1] - centers[i]).normalized()
            tang = t1 + t2
            tang = tang.normalized() if tang.length > 1e-6 else t2

        fwd = prev_fwd - tang * prev_fwd.dot(tang)
        if fwd.length < 1e-5:
            alt = Vector((1.0, 0.0, 0.0)) if abs(tang.x) < 0.8 else Vector((0.0, 0.0, 1.0))
            fwd = alt - tang * alt.dot(tang)
        fwd.normalize()
        right = fwd.cross(tang).normalized()
        fwd = tang.cross(right).normalized()
        frames.append((right, fwd, tang))
        prev_fwd = fwd
    return frames


def add_loft(
    builder: SplitPartBuilder,
    rings: list[tuple[Vector, float, float]],
    mat: Any,
    *,
    segments: int = 8,
    cap_start: bool = True,
    cap_end: bool = True,
    cap_dome_end: float = 0.0,
    smooth: bool = True,
    ref_hint: Vector = Vector((0.0, -1.0, 0.0)),
    profile_fn: Callable[[float, float], tuple[float, float]] | None = None,
) -> None:
    if len(rings) < 2:
        return
    centers = [r[0] for r in rings]
    frames = _compute_ring_frames(centers, ref_hint=ref_hint)
    tmp = bmesh.new()
    vert_rings: list[list[bmesh.types.BMVert]] = []
    n_rings = len(rings)

    for r_idx, ((center, rx, ry), (right, fwd, _tang)) in enumerate(zip(rings, frames)):
        t = r_idx / max(1, n_rings - 1)
        row: list[bmesh.types.BMVert] = []
        for s in range(segments):
            th = (2.0 * math.pi * s) / segments
            mx, my = profile_fn(th, t) if profile_fn is not None else (1.0, 1.0)
            pos = center + right * (math.cos(th) * rx * mx) + fwd * (math.sin(th) * ry * my)
            row.append(tmp.verts.new(pos))
        vert_rings.append(row)

    for r_idx in range(n_rings - 1):
        r0 = vert_rings[r_idx]
        r1 = vert_rings[r_idx + 1]
        for s in range(segments):
            sn = (s + 1) % segments
            try:
                tmp.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            except ValueError:
                pass

    if cap_start:
        apex = tmp.verts.new(rings[0][0])
        r0 = vert_rings[0]
        for s in range(segments):
            sn = (s + 1) % segments
            tmp.faces.new((r0[sn], r0[s], apex))

    if cap_end:
        c1, rx1, ry1 = rings[-1]
        right1, fwd1, t1 = frames[-1]
        if cap_dome_end > 1e-5:
            apex = tmp.verts.new(c1 + t1 * cap_dome_end)
            r_mid: list[bmesh.types.BMVert] = []
            for s in range(segments):
                th = (2.0 * math.pi * s) / segments
                pos = (
                    c1
                    + t1 * (cap_dome_end * 0.55)
                    + right1 * (math.cos(th) * rx1 * 0.56)
                    + fwd1 * (math.sin(th) * ry1 * 0.56)
                )
                r_mid.append(tmp.verts.new(pos))
            rl = vert_rings[-1]
            for s in range(segments):
                sn = (s + 1) % segments
                tmp.faces.new((rl[s], rl[sn], r_mid[sn], r_mid[s]))
                tmp.faces.new((r_mid[s], r_mid[sn], apex))
        else:
            apex = tmp.verts.new(c1)
            rl = vert_rings[-1]
            for s in range(segments):
                sn = (s + 1) % segments
                tmp.faces.new((rl[s], rl[sn], apex))

    builder.merge_closed(tmp, mat, smooth=smooth)


def add_ellipsoid(
    builder: SplitPartBuilder,
    center: tuple[float, float, float],
    radii: tuple[float, float, float],
    mat: Any,
    *,
    seg_u: int = 8,
    seg_v: int = 5,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    smooth: bool = True,
    deform_fn: Callable[[float, float, float], tuple[float, float, float]] | None = None,
) -> None:
    tmp = bmesh.new()
    rot_m = Euler(rot, "XYZ").to_matrix()
    ctr = Vector(center)
    sc = Vector(radii)

    def place(nx: float, ny: float, nz: float) -> bmesh.types.BMVert:
        if deform_fn is not None:
            px, py, pz = deform_fn(nx, ny, nz)
            p = Vector((px * sc.x, py * sc.y, pz * sc.z))
        else:
            p = Vector((nx * sc.x, ny * sc.y, nz * sc.z))
        return tmp.verts.new(ctr + (rot_m @ p))

    top_v = place(0.0, 0.0, 1.0)
    bot_v = place(0.0, 0.0, -1.0)
    grid: list[list[bmesh.types.BMVert]] = []
    for iv in range(1, seg_v):
        phi = (math.pi * iv) / seg_v
        sp = math.sin(phi)
        cp = math.cos(phi)
        row: list[bmesh.types.BMVert] = []
        for iu in range(seg_u):
            th = (2.0 * math.pi * iu) / seg_u
            row.append(place(sp * math.cos(th), sp * math.sin(th), cp))
        grid.append(row)

    for iu in range(seg_u):
        ni = (iu + 1) % seg_u
        tmp.faces.new((top_v, grid[0][iu], grid[0][ni]))
        tmp.faces.new((bot_v, grid[-1][ni], grid[-1][iu]))

    for iv in range(len(grid) - 1):
        for iu in range(seg_u):
            ni = (iu + 1) % seg_u
            tmp.faces.new((grid[iv][iu], grid[iv + 1][iu], grid[iv + 1][ni], grid[iv][ni]))

    builder.merge_closed(tmp, mat, smooth=smooth)


def add_box(
    builder: SplitPartBuilder,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    mat: Any,
    *,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
    smooth: bool = False,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    sx, sy, sz = size
    for v in tmp.verts:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z *= sz
    if bevel > 1e-4:
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=min(bevel, min(sx, sy, sz) * 0.32),
            segments=1,
            affect="EDGES",
            clamp_overlap=True,
        )
    rot_m = Euler(rot, "XYZ").to_matrix()
    ctr = Vector(center)
    for v in tmp.verts:
        v.co = ctr + (rot_m @ v.co)
    builder.merge_closed(tmp, mat, smooth=smooth)


def add_cylinder(
    builder: SplitPartBuilder,
    center: tuple[float, float, float],
    radius_bottom: float,
    radius_top: float,
    depth: float,
    mat: Any,
    *,
    segments: int = 8,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    smooth: bool = True,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cone(
        tmp,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius_bottom,
        radius2=radius_top,
        depth=depth,
    )
    rot_m = Euler(rot, "XYZ").to_matrix()
    ctr = Vector(center)
    for v in tmp.verts:
        v.co = ctr + (rot_m @ v.co)
    builder.merge_closed(tmp, mat, smooth=smooth)


# ---------------------------------------------------------------------------
# Per-Character 2-Material Palettes (1 Packed 512x512 UV Atlas + 1 Emissive Core)
# ---------------------------------------------------------------------------


def _build_atlas_material(
    atlas_name: str,
    *,
    primary_albedo: np.ndarray,
    primary_bump: np.ndarray,
    primary_rough: float,
    primary_metal: float,
    dark_albedo: np.ndarray,
    dark_bump: np.ndarray,
    dark_rough: float,
    dark_metal: float,
    accent_hex: str,
    accent_rough: float,
    accent_metal: float,
    skin_hex: str,
    skin_rough: float,
    gunmetal_hex: str,
    gunmetal_rough: float,
    gunmetal_metal: float,
    badge_hex: str = "#F5A623",
    badge_rough: float = 0.25,
    badge_metal: float = 0.15,
    bump_strength: float = 0.32,
) -> Any:
    """Stitch all opaque character PBR materials into a single 512x512 POT atlas."""
    albedo = np.zeros((512, 512, 3), dtype=np.float32)
    rough = np.full((512, 512), 0.72, dtype=np.float32)
    metal = np.zeros((512, 512), dtype=np.float32)
    bump = np.full((512, 512), 0.5, dtype=np.float32)

    # Bottom-left 256x256: primary fabric / armor
    albedo[0:256, 0:256, :] = primary_albedo
    rough[0:256, 0:256] = primary_rough
    metal[0:256, 0:256] = primary_metal
    bump[0:256, 0:256] = _feather_bump_border(primary_bump, margin=3)

    # Bottom-right 256x256: dark pants / undersuit / teal yoke
    albedo[0:256, 256:512, :] = dark_albedo
    rough[0:256, 256:512] = dark_rough
    metal[0:256, 256:512] = dark_metal
    bump[0:256, 256:512] = _feather_bump_border(dark_bump, margin=3)

    # Top row: 4 x 128x256 solid PBR blocks (exact multiples of 128px / 16px JPEG blocks!)
    top_specs = [
        (0, 128, accent_hex, accent_rough, accent_metal),
        (128, 256, skin_hex, skin_rough, 0.0),
        (256, 384, gunmetal_hex, gunmetal_rough, gunmetal_metal),
        (384, 512, badge_hex, badge_rough, badge_metal),
    ]
    for x0, x1, h_col, r_val, m_val in top_specs:
        albedo[256:512, x0:x1, :] = np.array(hex_srgb(h_col), dtype=np.float32)[None, None, :]
        rough[256:512, x0:x1] = r_val
        metal[256:512, x0:x1] = m_val

    return pbr.make_pbr_textured_material(
        atlas_name,
        albedo,
        roughness_map=rough,
        metallic=metal,
        bump_map=bump,
        bump_strength=bump_strength,
        jpeg_quality=76,
    )


def _palette_dict(atlas_mat: Any, core_mat: Any) -> dict[str, Any]:
    return {
        "_atlas_mat": atlas_mat,
        "_core_mat": core_mat,
        "primary": "primary",
        "dark": "dark",
        "accent": "accent",
        "skin": "skin",
        "gunmetal": "gunmetal",
        "badge": "badge",
        "core": "core",
    }


def build_palette(bpy: Any, variant: str) -> dict[str, Any]:
    if variant == "commando-walter":
        olive_a, olive_b = _gen_tactical_fabric_maps(
            size=256,
            seed=411,
            base=(0.29, 0.34, 0.22),
            camo_col=(0.17, 0.21, 0.14),
            mud=0.22,
            wear=0.24,
        )
        dark_a, dark_b = _gen_tactical_fabric_maps(
            size=256,
            seed=412,
            base=(0.18, 0.19, 0.17),
            mud=0.35,
            wear=0.18,
        )
        atlas = _build_atlas_material(
            "WalterAtlas",
            primary_albedo=olive_a,
            primary_bump=olive_b,
            primary_rough=0.76,
            primary_metal=0.0,
            dark_albedo=dark_a,
            dark_bump=dark_b,
            dark_rough=0.78,
            dark_metal=0.0,
            accent_hex="#7A6444",
            accent_rough=0.72,
            accent_metal=0.0,
            skin_hex="#C89270",
            skin_rough=0.62,
            gunmetal_hex="#3B4249",
            gunmetal_rough=0.34,
            gunmetal_metal=0.72,
            bump_strength=0.32,
        )
        core = make_solid_material(
            bpy, "SludgeCoreCyan", "#32F5C8", roughness=0.12, emission_hex="#32F5C8", emission_strength=4.6
        )
        return _palette_dict(atlas, core)

    if variant == "commando-ruby":
        crim_a, crim_b = _gen_tactical_fabric_maps(
            size=256,
            seed=421,
            base=(0.56, 0.15, 0.17),
            camo_col=(0.36, 0.09, 0.11),
            mud=0.18,
            wear=0.26,
        )
        dark_a, dark_b = _gen_tactical_fabric_maps(
            size=256,
            seed=422,
            base=(0.17, 0.19, 0.22),
            mud=0.30,
            wear=0.18,
        )
        atlas = _build_atlas_material(
            "RubyAtlas",
            primary_albedo=crim_a,
            primary_bump=crim_b,
            primary_rough=0.62,
            primary_metal=0.0,
            dark_albedo=dark_a,
            dark_bump=dark_b,
            dark_rough=0.76,
            dark_metal=0.0,
            accent_hex="#F0A030",
            accent_rough=0.32,
            accent_metal=0.20,
            skin_hex="#BE8666",
            skin_rough=0.60,
            gunmetal_hex="#454D56",
            gunmetal_rough=0.32,
            gunmetal_metal=0.74,
            bump_strength=0.30,
        )
        core = make_solid_material(
            bpy, "SludgeCoreCyan", "#32F5C8", roughness=0.12, emission_hex="#32F5C8", emission_strength=4.6
        )
        return _palette_dict(atlas, core)

    if variant == "commando-cato":
        armor_a, armor_b = _gen_armor_plate_maps(
            size=256,
            seed=431,
            base=(0.24, 0.34, 0.45),
        )
        dark_a, dark_b = _gen_tactical_fabric_maps(
            size=256,
            seed=432,
            base=(0.16, 0.18, 0.21),
            mud=0.32,
            wear=0.16,
        )
        atlas = _build_atlas_material(
            "CatoAtlas",
            primary_albedo=armor_a,
            primary_bump=armor_b,
            primary_rough=0.46,
            primary_metal=0.34,
            dark_albedo=dark_a,
            dark_bump=dark_b,
            dark_rough=0.78,
            dark_metal=0.0,
            accent_hex="#2EA8C6",
            accent_rough=0.14,
            accent_metal=0.72,
            skin_hex="#7D523B",
            skin_rough=0.58,
            gunmetal_hex="#3E4750",
            gunmetal_rough=0.30,
            gunmetal_metal=0.76,
            bump_strength=0.36,
        )
        core = make_solid_material(
            bpy, "SludgeCoreCyan", "#32F5C8", roughness=0.12, emission_hex="#32F5C8", emission_strength=4.6
        )
        return _palette_dict(atlas, core)

    if variant == "commando-astrid":
        white_a, white_b = _gen_tactical_fabric_maps(
            size=256,
            seed=441,
            base=(0.80, 0.84, 0.82),
            mud=0.08,
            wear=0.12,
        )
        teal_a, teal_b = _gen_tactical_fabric_maps(
            size=256,
            seed=442,
            base=(0.17, 0.44, 0.47),
            mud=0.18,
            wear=0.16,
        )
        atlas = _build_atlas_material(
            "AstridAtlas",
            primary_albedo=white_a,
            primary_bump=white_b,
            primary_rough=0.70,
            primary_metal=0.0,
            dark_albedo=teal_a,
            dark_bump=teal_b,
            dark_rough=0.74,
            dark_metal=0.0,
            accent_hex="#DC2626",
            accent_rough=0.40,
            accent_metal=0.0,
            skin_hex="#D8A88A",
            skin_rough=0.60,
            gunmetal_hex="#2F363E",
            gunmetal_rough=0.38,
            gunmetal_metal=0.48,
            bump_strength=0.28,
        )
        core = make_solid_material(
            bpy, "SludgeCoreCyan", "#32F5C8", roughness=0.12, emission_hex="#32F5C8", emission_strength=4.6
        )
        return _palette_dict(atlas, core)

    # "npc-leon" — Obsidian Group scientist (2 mats: LeonAtlas + LeonDatapadGlow)
    coat_a, coat_b = _gen_tactical_fabric_maps(
        size=256,
        seed=451,
        base=(0.79, 0.81, 0.79),
        mud=0.05,
        wear=0.10,
    )
    slacks_a, slacks_b = _gen_tactical_fabric_maps(
        size=256,
        seed=452,
        base=(0.18, 0.20, 0.24),
        mud=0.10,
        wear=0.10,
    )
    atlas = _build_atlas_material(
        "LeonAtlas",
        primary_albedo=coat_a,
        primary_bump=coat_b,
        primary_rough=0.74,
        primary_metal=0.0,
        dark_albedo=slacks_a,
        dark_bump=slacks_b,
        dark_rough=0.78,
        dark_metal=0.0,
        accent_hex="#3A4048",
        accent_rough=0.68,
        accent_metal=0.0,
        skin_hex="#D2A386",
        skin_rough=0.62,
        gunmetal_hex="#566370",
        gunmetal_rough=0.30,
        gunmetal_metal=0.68,
        badge_hex="#F5A623",
        badge_rough=0.22,
        badge_metal=0.12,
        bump_strength=0.26,
    )
    core = make_solid_material(
        bpy, "LeonDatapadGlow", "#F59E0B", roughness=0.16, emission_hex="#F59E0B", emission_strength=3.2
    )
    return _palette_dict(atlas, core)


# ---------------------------------------------------------------------------
# Signature Gear Helpers
# ---------------------------------------------------------------------------


def add_sludge_core_medallion(
    tb: SplitPartBuilder,
    center: tuple[float, float, float],
    mats: dict[str, Any],
    *,
    radius: float = 0.048,
) -> None:
    """Signature glowing cyan `#32F5C8` Sludge-Core chest medallion (ref-ambulance-squad.jpg)."""
    cx, cy, cz = center
    # Beveled dark gunmetal bezel ring seated flush on the sternum plate (facing -Y)
    add_cylinder(
        tb,
        (cx, cy, cz),
        radius * 1.18,
        radius * 1.06,
        0.024,
        mats["gunmetal"],
        segments=10,
        rot=(math.pi * 0.5, 0.0, 0.0),
        smooth=False,
    )
    # Glowing electric-cyan crystalline core disc protruding slightly proud of the bezel
    add_cylinder(
        tb,
        (cx, cy - 0.011, cz),
        radius * 0.86,
        radius * 0.72,
        0.016,
        mats["core"],
        segments=10,
        rot=(math.pi * 0.5, 0.0, 0.0),
        smooth=False,
    )
    # Twin compact power-harness lugs flanking the medallion
    for side in (-1.0, 1.0):
        add_box(
            tb,
            (cx + side * (radius * 1.24), cy + 0.004, cz),
            (0.022, 0.016, 0.032),
            mats["gunmetal"],
            bevel=0.003,
        )


def add_commando_weapon(
    ab: SplitPartBuilder,
    hand_pos: Vector,
    variant: str,
    mats: dict[str, Any],
) -> None:
    """Build a crisp compact firearm mounted in `ArmR` pointing forward (-Y)."""
    # Positioned slightly forward-inward of the right gloved hand, tilted slightly down-forward
    gx, gy, gz = hand_pos.x - 0.015, hand_pos.y - 0.04, hand_pos.z - 0.015
    pitch = -0.14  # slight natural tactical low-ready cant forward
    rot_w = (pitch, 0.0, 0.06)
    rm = Euler(rot_w, "XYZ").to_matrix()

    def wpos(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
        p = Vector((gx, gy, gz)) + (rm @ Vector((lx, ly, lz)))
        return (p.x, p.y, p.z)

    if variant == "commando-cato":
        # Heavy Breacher Shotgun: chunky receiver, long barrel + underbarrel mag tube, ribbed forend, stock
        add_box(ab, wpos(0.0, -0.10, 0.02), (0.044, 0.24, 0.066), mats["gunmetal"], rot=rot_w, bevel=0.006)
        add_box(ab, wpos(0.0, 0.10, -0.005), (0.038, 0.18, 0.060), mats["dark"], rot=rot_w, bevel=0.006)
        add_box(ab, wpos(0.0, -0.01, -0.038), (0.030, 0.045, 0.085), mats["dark"], rot=(pitch + 0.28, 0.0, 0.06))
        # Upper heavy barrel + lower tubular magazine
        add_cylinder(
            ab, wpos(0.0, -0.34, 0.034), 0.016, 0.015, 0.34, mats["gunmetal"], segments=8, rot=(math.pi * 0.5 + pitch, 0.0, 0.06)
        )
        add_cylinder(
            ab, wpos(0.0, -0.31, 0.004), 0.014, 0.014, 0.28, mats["gunmetal"], segments=8, rot=(math.pi * 0.5 + pitch, 0.0, 0.06)
        )
        # Pump forend
        add_box(ab, wpos(0.0, -0.27, 0.006), (0.046, 0.14, 0.044), mats["primary"], rot=rot_w, bevel=0.005)
        # Compact holo sight
        add_box(ab, wpos(0.0, -0.09, 0.068), (0.030, 0.065, 0.032), mats["dark"], rot=rot_w, bevel=0.004)
        return

    if variant == "commando-ruby":
        # Compact Operator SMG/PDW: sleek receiver, suppressor barrel, angled mag, mini reflex optic
        add_box(ab, wpos(0.0, -0.09, 0.02), (0.038, 0.22, 0.060), mats["gunmetal"], rot=rot_w, bevel=0.005)
        add_box(ab, wpos(0.0, 0.07, 0.012), (0.032, 0.12, 0.050), mats["dark"], rot=rot_w, bevel=0.005)
        add_box(ab, wpos(0.0, -0.01, -0.035), (0.026, 0.038, 0.078), mats["dark"], rot=(pitch + 0.25, 0.0, 0.06))
        add_box(ab, wpos(0.0, -0.14, -0.055), (0.022, 0.034, 0.115), mats["dark"], rot=(pitch - 0.18, 0.0, 0.06))
        add_cylinder(
            ab, wpos(0.0, -0.27, 0.022), 0.016, 0.016, 0.17, mats["gunmetal"], segments=8, rot=(math.pi * 0.5 + pitch, 0.0, 0.06)
        )
        add_box(ab, wpos(0.0, -0.09, 0.062), (0.024, 0.050, 0.028), mats["accent"], rot=rot_w, bevel=0.003)
        return

    # Walter (M4 Tactical Carbine) & Astrid (Compact Field Carbine)
    barrel_len = 0.26 if variant == "commando-walter" else 0.20
    add_box(ab, wpos(0.0, -0.10, 0.022), (0.040, 0.24, 0.062), mats["gunmetal"], rot=rot_w, bevel=0.005)
    add_box(ab, wpos(0.0, -0.24, 0.024), (0.036, 0.15, 0.044), mats["dark"], rot=rot_w, bevel=0.005)
    add_box(ab, wpos(0.0, 0.10, 0.014), (0.032, 0.16, 0.056), mats["dark"], rot=rot_w, bevel=0.005)
    add_box(ab, wpos(0.0, -0.01, -0.036), (0.026, 0.038, 0.080), mats["dark"], rot=(pitch + 0.26, 0.0, 0.06))
    # Curved tactical magazine
    add_box(ab, wpos(0.0, -0.13, -0.058), (0.024, 0.044, 0.115), mats["dark"], rot=(pitch - 0.20, 0.0, 0.06))
    # Barrel + flash hider
    add_cylinder(
        ab,
        wpos(0.0, -0.28 - barrel_len * 0.45, 0.026),
        0.012,
        0.011,
        barrel_len,
        mats["gunmetal"],
        segments=8,
        rot=(math.pi * 0.5 + pitch, 0.0, 0.06),
    )
    # Reflex optic
    add_box(ab, wpos(0.0, -0.10, 0.066), (0.028, 0.064, 0.032), mats["gunmetal"], rot=rot_w, bevel=0.004)


# ---------------------------------------------------------------------------
# Articulated Body Part Builders
# ---------------------------------------------------------------------------


def build_torso(
    bpy: Any,
    body_pivot: Any,
    variant: str,
    mats: dict[str, Any],
    *,
    bulk: float,
    torso_h: float,
) -> Any:
    tb = SplitPartBuilder()
    is_leon = variant == "npc-leon"
    is_cato = variant == "commando-cato"
    is_astrid = variant == "commando-astrid"
    is_ruby = variant == "commando-ruby"
    is_walter = variant == "commando-walter"

    w_hip = 0.155 * bulk
    w_waist = 0.145 * bulk
    w_chest = (0.205 if is_cato else 0.185) * bulk
    d_hip = 0.108 * bulk
    d_waist = 0.102 * bulk
    d_chest = (0.138 if is_cato else 0.122) * bulk

    # 1. Core torso trunk loft
    trunk_mat = mats["dark"] if is_leon else mats["primary"]
    torso_rings: list[tuple[Vector, float, float]] = [
        (Vector((0.0, 0.005, -0.05)), w_hip * 0.96, d_hip * 0.96),
        (Vector((0.0, 0.000, torso_h * 0.12)), w_hip, d_hip),
        (Vector((0.0, -0.005, torso_h * 0.38)), w_waist, d_waist),
        (Vector((0.0, -0.012, torso_h * 0.72)), w_chest, d_chest),
        (Vector((0.0, -0.008, torso_h * 0.95)), w_chest * 0.88, d_chest * 0.84),
    ]

    def torso_prof(th: float, t: float) -> tuple[float, float]:
        c = math.cos(th)
        s = math.sin(th)
        # Flatten front/back slightly for broad athletic humanoid chest
        return (1.0 + 0.08 * c * c * t, 0.94 + 0.08 * max(0.0, s) * t)

    add_loft(tb, torso_rings, trunk_mat, segments=10, profile_fn=torso_prof, smooth=True)

    # 2. Variant-specific outer garment, armor plates & back gear
    if is_leon:
        # Clean tailored Obsidian Group lab coat: back/sides shell + twin left/right open front panels (zero z-fighting!)
        coat_back_rings = [
            (Vector((0.0, 0.032, -0.22)), w_hip * 1.18, d_hip * 0.96),
            (Vector((0.0, 0.026, -0.02)), w_hip * 1.12, d_hip * 0.94),
            (Vector((0.0, 0.022, torso_h * 0.36)), w_waist * 1.10, d_waist * 0.94),
            (Vector((0.0, 0.018, torso_h * 0.74)), w_chest * 1.07, d_chest * 0.94),
            (Vector((0.0, 0.012, torso_h * 0.96)), w_chest * 0.90, d_chest * 0.86),
        ]
        add_loft(tb, coat_back_rings, mats["primary"], segments=10, smooth=True)
        # Clean left & right open front coat flaps & lapels framing the dark inner vest/shirt & tie
        for side in (-1.0, 1.0):
            add_box(
                tb,
                (side * 0.098, -d_chest * 0.62, torso_h * 0.26),
                (0.118, 0.088, torso_h * 1.06),
                mats["primary"],
                rot=(0.0, 0.0, side * -0.10),
                bevel=0.014,
            )
            add_box(
                tb,
                (side * 0.072, -d_chest * 1.04, torso_h * 0.78),
                (0.044, 0.024, 0.16),
                mats["primary"],
                rot=(0.0, side * -0.18, side * 0.12),
                bevel=0.005,
            )
            # Lab coat front pockets
            add_box(
                tb,
                (side * 0.105, -d_chest * 0.96, -0.02),
                (0.068, 0.024, 0.090),
                mats["primary"],
                bevel=0.005,
            )
        # Inner charcoal shirt V-front & crisp tie cleanly recessed between the two coat flaps
        add_box(tb, (0.0, -d_chest * 0.94, torso_h * 0.56), (0.084, 0.030, torso_h * 0.68), mats["dark"], bevel=0.005)
        add_box(tb, (0.0, -d_chest * 1.06, torso_h * 0.58), (0.024, 0.014, torso_h * 0.44), mats["accent"], bevel=0.003)
        # Lab coat standing collar around neck
        add_loft(
            tb,
            [
                (Vector((0.0, 0.004, torso_h * 0.90)), 0.092, 0.084),
                (Vector((0.0, 0.006, torso_h * 1.01)), 0.098, 0.090),
            ],
            mats["primary"],
            segments=10,
            smooth=True,
        )
        # Obsidian Group metallic chest ID badge on left coat lapel (packed into atlas badge slot)
        add_box(tb, (-0.092, -d_chest * 1.08, torso_h * 0.72), (0.036, 0.014, 0.048), mats["gunmetal"], bevel=0.002)
        add_box(tb, (-0.092, -d_chest * 1.13, torso_h * 0.73), (0.026, 0.006, 0.018), mats["badge"])
    else:
        # Utility tactical belt + side/front ammo pouches
        belt_rings = [
            (Vector((0.0, -0.002, torso_h * 0.07)), w_hip * 1.08, d_hip * 1.10),
            (Vector((0.0, -0.002, torso_h * 0.18)), w_hip * 1.08, d_hip * 1.10),
        ]
        add_loft(tb, belt_rings, mats["dark"] if not is_astrid else mats["gunmetal"], segments=10, smooth=False)
        pouch_mat = mats["accent"] if is_walter else (mats["gunmetal"] if is_astrid else mats["dark"])
        for side in (-1.0, 1.0):
            add_box(tb, (side * w_hip * 1.04, -0.02, torso_h * 0.12), (0.052, 0.068, 0.086), pouch_mat, bevel=0.008)
            add_box(tb, (side * 0.082, -d_hip * 1.14, torso_h * 0.13), (0.058, 0.040, 0.074), pouch_mat, bevel=0.007)

        if is_walter:
            # Heavy tactical plate carrier front & back + coyote shoulder straps + striker pauldrons + rear pack
            add_box(tb, (0.0, -d_chest * 0.96, torso_h * 0.62), (0.24, 0.058, 0.27), mats["primary"], bevel=0.014)
            add_box(tb, (0.0, d_chest * 0.92, torso_h * 0.64), (0.23, 0.052, 0.26), mats["primary"], bevel=0.014)
            # Triple front mag pouches on plate carrier belly
            for mx in (-0.068, 0.0, 0.068):
                add_box(tb, (mx, -d_chest * 1.16, torso_h * 0.44), (0.050, 0.042, 0.088), mats["accent"], bevel=0.006)
            for side in (-1.0, 1.0):
                add_box(tb, (side * 0.105, -0.008, torso_h * 0.96), (0.056, 0.175, 0.034), mats["accent"], bevel=0.006)
                # Compact striker shoulder plates
                add_ellipsoid(
                    tb,
                    (side * (w_chest * 1.02), -0.01, torso_h * 0.86),
                    (0.072, 0.088, 0.062),
                    mats["primary"],
                    seg_u=7,
                    seg_v=4,
                    rot=(0.0, side * 0.28, 0.0),
                )
            # Rear tactical field pack
            add_box(tb, (0.0, d_chest * 1.38, torso_h * 0.62), (0.22, 0.11, 0.25), mats["accent"], bevel=0.018)
            add_sludge_core_medallion(tb, (0.0, -d_chest * 1.18, torso_h * 0.72), mats, radius=0.048)

        elif is_ruby:
            # Crimson cropped bomber jacket collar/lapels + charcoal tactical harness + operator tech backpack & dual antennae!
            add_loft(
                tb,
                [
                    (Vector((0.0, -0.005, torso_h * 0.90)), 0.102, 0.094),
                    (Vector((0.0, -0.005, torso_h * 1.02)), 0.112, 0.102),
                ],
                mats["dark"],
                segments=10,
                smooth=True,
            )
            # Chest harness cross-straps
            for side in (-1.0, 1.0):
                add_box(tb, (side * 0.085, -d_chest * 0.98, torso_h * 0.64), (0.036, 0.022, 0.26), mats["dark"], bevel=0.004)
                add_box(tb, (side * 0.085, d_chest * 0.96, torso_h * 0.64), (0.036, 0.022, 0.26), mats["dark"], bevel=0.004)
            # Operator Tech Backpack (chunky drone-dock housing + amber accent plate + twin whip antennae)
            add_box(tb, (0.0, d_chest * 1.44, torso_h * 0.62), (0.23, 0.125, 0.28), mats["dark"], bevel=0.018)
            add_box(tb, (0.0, d_chest * 1.94, torso_h * 0.64), (0.16, 0.034, 0.16), mats["accent"], bevel=0.008)
            add_box(tb, (0.0, d_chest * 1.54, torso_h * 0.86), (0.19, 0.075, 0.060), mats["gunmetal"], bevel=0.008)
            # Dual radio/drone antennae rising sharply behind left & right shoulders (iconic silhouette!)
            add_cylinder(tb, (-0.082, d_chest * 1.56, torso_h * 1.24), 0.009, 0.005, 0.36, mats["gunmetal"], segments=6)
            add_cylinder(tb, (0.076, d_chest * 1.56, torso_h * 1.14), 0.008, 0.005, 0.22, mats["gunmetal"], segments=6)
            add_ellipsoid(tb, (-0.082, d_chest * 1.56, torso_h * 1.55), (0.014, 0.014, 0.014), mats["accent"], seg_u=6, seg_v=4)
            add_sludge_core_medallion(tb, (0.0, -d_chest * 1.06, torso_h * 0.72), mats, radius=0.046)

        elif is_cato:
            # Heavy Slate-Blue Breacher Armor: sculpted chest breastplate, armored gorget collar, massive pauldrons, back pack!
            add_box(tb, (0.0, -d_chest * 1.02, torso_h * 0.64), (0.31, 0.082, 0.31), mats["primary"], bevel=0.022)
            add_box(tb, (0.0, d_chest * 0.98, torso_h * 0.64), (0.29, 0.076, 0.30), mats["primary"], bevel=0.020)
            # Heavy ballistic armored neck gorget collar
            add_loft(
                tb,
                [
                    (Vector((0.0, -0.010, torso_h * 0.90)), 0.135, 0.125),
                    (Vector((0.0, -0.012, torso_h * 1.04)), 0.145, 0.132),
                ],
                mats["primary"],
                segments=10,
                smooth=False,
            )
            # Massive broad breacher pauldrons + dark gunmetal latches
            for side in (-1.0, 1.0):
                add_ellipsoid(
                    tb,
                    (side * (w_chest * 1.10), -0.008, torso_h * 0.84),
                    (0.098, 0.118, 0.094),
                    mats["primary"],
                    seg_u=8,
                    seg_v=5,
                    rot=(0.0, side * 0.32, 0.0),
                )
                add_box(tb, (side * 0.115, -d_chest * 1.24, torso_h * 0.80), (0.044, 0.024, 0.056), mats["gunmetal"], bevel=0.004)
            # Breacher rear shield-generator / breaching charge pack
            add_box(tb, (0.0, d_chest * 1.48, torso_h * 0.64), (0.26, 0.13, 0.30), mats["dark"], bevel=0.020)
            add_box(tb, (0.0, d_chest * 1.98, torso_h * 0.66), (0.18, 0.036, 0.20), mats["primary"], bevel=0.010)
            add_sludge_core_medallion(tb, (0.0, -d_chest * 1.32, torso_h * 0.72), mats, radius=0.052)

        elif is_astrid:
            # White/Teal Medic Field Parka: flared lower parka skirt, teal shoulder yoke & collar, white trauma med-pack w/ RED CROSS!
            # Flared white parka lower skirt over hips
            skirt_rings = [
                (Vector((0.0, 0.004, -0.14)), w_hip * 1.16, d_hip * 1.12),
                (Vector((0.0, 0.002, torso_h * 0.06)), w_hip * 1.08, d_hip * 1.08),
            ]
            add_loft(tb, skirt_rings, mats["primary"], segments=10, smooth=True)
            # Teal tactical shoulder yoke & high parka storm collar
            yoke_rings = [
                (Vector((0.0, -0.008, torso_h * 0.74)), w_chest * 1.04, d_chest * 1.04),
                (Vector((0.0, -0.006, torso_h * 0.94)), w_chest * 0.94, d_chest * 0.92),
            ]
            add_loft(tb, yoke_rings, mats["dark"], segments=10, smooth=True)
            add_loft(
                tb,
                [
                    (Vector((0.0, -0.004, torso_h * 0.92)), 0.098, 0.092),
                    (Vector((0.0, -0.004, torso_h * 1.04)), 0.108, 0.100),
                ],
                mats["dark"],
                segments=10,
                smooth=True,
            )
            # Prominent white & teal Trauma Med-Pack on back with unmistakable 3D Crimson RED CROSS!
            pack_y = d_chest * 1.48
            add_box(tb, (0.0, pack_y, torso_h * 0.62), (0.24, 0.13, 0.29), mats["primary"], bevel=0.022)
            add_box(tb, (0.0, pack_y - 0.02, torso_h * 0.86), (0.22, 0.11, 0.055), mats["dark"], bevel=0.010)
            # Bold 3D Red Cross bars proud of rear med-pack face
            cross_y = pack_y + 0.068
            add_box(tb, (0.0, cross_y, torso_h * 0.62), (0.044, 0.020, 0.145), mats["accent"], bevel=0.003)
            add_box(tb, (0.0, cross_y, torso_h * 0.62), (0.145, 0.020, 0.044), mats["accent"], bevel=0.003)
            # Front harness straps + Sludge-Core medallion
            for side in (-1.0, 1.0):
                add_box(tb, (side * 0.088, -d_chest * 1.02, torso_h * 0.56), (0.034, 0.022, 0.26), mats["gunmetal"], bevel=0.004)
            add_sludge_core_medallion(tb, (0.0, -d_chest * 1.08, torso_h * 0.72), mats, radius=0.046)

    return tb.build_pivot(
        bpy,
        "Torso",
        mats,
        location=(0.0, 0.0, 0.0),
        parent=body_pivot,
        emissive_child_name="SludgeCoreMedallion",
    )


def build_head(
    bpy: Any,
    body_pivot: Any,
    head_pivot: tuple[float, float, float],
    variant: str,
    mats: dict[str, Any],
) -> Any:
    hb = SplitPartBuilder()

    # 1. Muscular neck anchored down into torso collar (zero rotation gaps)
    add_loft(
        hb,
        [
            (Vector((0.0, 0.004, -0.055)), 0.058, 0.056),
            (Vector((0.0, 0.000, 0.015)), 0.050, 0.050),
            (Vector((0.0, -0.004, 0.075)), 0.052, 0.052),
        ],
        mats["skin"],
        segments=8,
        smooth=True,
    )

    # 2. Sculpted anatomical human head (subtle jawline taper, nose bridge, brow)
    def head_deform(nx: float, ny: float, nz: float) -> tuple[float, float, float]:
        # Front is -Y (ny < 0)
        front = max(0.0, -ny)
        jaw_taper = 1.0 if nz >= 0.0 else max(0.68, 1.0 + nz * 0.34)
        chin_fwd = 0.14 * front * math.exp(-((nz + 0.62) / 0.28) ** 2) * math.exp(-((nx / 0.45) ** 2))
        nose_fwd = 0.16 * front * math.exp(-((nz + 0.06) / 0.20) ** 2) * math.exp(-((nx / 0.18) ** 2))
        return (nx * jaw_taper, ny - chin_fwd - nose_fwd, nz)

    add_ellipsoid(
        hb,
        (0.0, -0.008, 0.155),
        (0.088, 0.102, 0.112),
        mats["skin"],
        seg_u=10,
        seg_v=7,
        deform_fn=head_deform,
        smooth=True,
    )

    # 3. Variant-specific headgear, hair, beard, visor, headset, glasses + crisp stylized eyes/brows
    if variant != "commando-cato":
        eye_mat = mats["gunmetal"] if variant == "commando-astrid" else (mats["accent"] if variant == "npc-leon" else mats["dark"])
        for side in (-1.0, 1.0):
            # Subtle dark recessed eyes & resolute eyebrows for lively character faces
            add_ellipsoid(hb, (side * 0.032, -0.100, 0.164), (0.010, 0.008, 0.008), eye_mat, seg_u=6, seg_v=4)
            add_box(
                hb,
                (side * 0.033, -0.102, 0.180),
                (0.028, 0.010, 0.007),
                eye_mat,
                rot=(0.0, side * -0.10, side * 0.14),
            )

    if variant == "commando-walter":
        # Short military crew-cut hair cap
        add_ellipsoid(hb, (0.0, 0.008, 0.195), (0.092, 0.104, 0.084), mats["dark"], seg_u=10, seg_v=5)
        # Rugged sculpted beard + jaw coverage
        add_ellipsoid(hb, (0.0, -0.036, 0.095), (0.078, 0.084, 0.058), mats["dark"], seg_u=8, seg_v=5)
        # Tactical comms headset band + twin ear cups + boom microphone
        add_loft(
            hb,
            [
                (Vector((-0.095, -0.002, 0.162)), 0.012, 0.018),
                (Vector((-0.082, 0.000, 0.242)), 0.012, 0.018),
                (Vector((0.0, 0.002, 0.275)), 0.012, 0.020),
                (Vector((0.082, 0.000, 0.242)), 0.012, 0.018),
                (Vector((0.095, -0.002, 0.162)), 0.012, 0.018),
            ],
            mats["gunmetal"],
            segments=6,
            smooth=False,
        )
        for side in (-1.0, 1.0):
            add_cylinder(
                hb, (side * 0.098, -0.004, 0.154), 0.032, 0.028, 0.028, mats["gunmetal"], segments=8, rot=(0.0, math.pi * 0.5, 0.0)
            )
        # Boom mic sweeping toward mouth
        add_loft(
            hb,
            [
                (Vector((-0.096, -0.024, 0.136)), 0.006, 0.006),
                (Vector((-0.074, -0.098, 0.108)), 0.006, 0.006),
                (Vector((-0.028, -0.118, 0.102)), 0.010, 0.009),
            ],
            mats["gunmetal"],
            segments=5,
            smooth=False,
        )

    elif variant == "commando-ruby":
        # Sleek swept operator hair + undercut side
        add_ellipsoid(hb, (0.0, 0.010, 0.194), (0.094, 0.108, 0.088), mats["dark"], seg_u=10, seg_v=5)
        add_ellipsoid(hb, (-0.022, -0.038, 0.226), (0.072, 0.078, 0.044), mats["dark"], seg_u=8, seg_v=4, rot=(0.12, 0.18, 0.0))
        # Compact tactical amber-lit operator eyepiece/comms visor on right temple
        add_box(hb, (0.056, -0.092, 0.172), (0.068, 0.024, 0.030), mats["accent"], rot=(0.0, 0.0, -0.22), bevel=0.004)
        add_cylinder(hb, (0.092, -0.008, 0.158), 0.024, 0.022, 0.020, mats["gunmetal"], segments=8, rot=(0.0, math.pi * 0.5, 0.0))

    elif variant == "commando-cato":
        # Heavy enclosed Slate-Blue Breacher Combat Helmet + ear armor + angled reflective ballistic visor!
        add_ellipsoid(hb, (0.0, 0.004, 0.192), (0.116, 0.128, 0.114), mats["primary"], seg_u=10, seg_v=6)
        # Top helmet tactical rail crest + NVG front mount
        add_box(hb, (0.0, -0.005, 0.296), (0.042, 0.155, 0.026), mats["gunmetal"], bevel=0.005)
        add_box(hb, (0.0, -0.116, 0.236), (0.056, 0.034, 0.038), mats["gunmetal"], bevel=0.004)
        # Heavy reflective slate-cyan ballistic visor wrapping across eyes/brow
        add_ellipsoid(hb, (0.0, -0.052, 0.168), (0.106, 0.086, 0.050), mats["accent"], seg_u=10, seg_v=5)
        # Armored cheek/ear guards flanking jaw
        for side in (-1.0, 1.0):
            add_box(
                hb,
                (side * 0.106, -0.012, 0.140),
                (0.032, 0.088, 0.082),
                mats["primary"],
                rot=(0.0, side * -0.10, 0.0),
                bevel=0.006,
            )

    elif variant == "commando-astrid":
        # Tidy swept field hair + rear tactical bun + slim comms ear cup
        add_ellipsoid(hb, (0.0, 0.012, 0.190), (0.092, 0.106, 0.088), mats["gunmetal"], seg_u=10, seg_v=5)
        add_ellipsoid(hb, (0.0, 0.112, 0.172), (0.046, 0.046, 0.044), mats["gunmetal"], seg_u=8, seg_v=5)
        # Slim field comms ear cup & headband
        add_cylinder(hb, (-0.094, -0.004, 0.154), 0.024, 0.022, 0.020, mats["dark"], segments=8, rot=(0.0, math.pi * 0.5, 0.0))
        add_loft(
            hb,
            [
                (Vector((-0.094, -0.002, 0.160)), 0.009, 0.013),
                (Vector((-0.076, 0.006, 0.244)), 0.009, 0.013),
                (Vector((0.0, 0.012, 0.272)), 0.009, 0.014),
                (Vector((0.076, 0.006, 0.244)), 0.009, 0.013),
            ],
            mats["dark"],
            segments=5,
            smooth=False,
        )

    else:  # npc-leon
        # Neat scientist salt-and-pepper hair
        add_ellipsoid(hb, (0.0, 0.014, 0.194), (0.093, 0.106, 0.084), mats["accent"], seg_u=10, seg_v=5)
        # Crisp glasses: twin rectangular metallic lenses + dark frames + nose bridge + side temples!
        for side in (-1.0, 1.0):
            add_box(hb, (side * 0.038, -0.106, 0.168), (0.046, 0.014, 0.028), mats["accent"], bevel=0.002)
            add_box(hb, (side * 0.038, -0.112, 0.168), (0.036, 0.006, 0.020), mats["gunmetal"])
            add_box(hb, (side * 0.082, -0.056, 0.168), (0.008, 0.096, 0.008), mats["accent"])
        add_box(hb, (0.0, -0.108, 0.172), (0.026, 0.010, 0.008), mats["accent"])

    return hb.build_pivot(bpy, "Head", mats, location=head_pivot, parent=body_pivot)


def build_arm(
    bpy: Any,
    name: str,
    side: float,
    body_pivot: Any,
    shoulder_pivot: tuple[float, float, float],
    variant: str,
    mats: dict[str, Any],
    *,
    bulk: float,
) -> Any:
    """Build articulated arm (`side = -1` for ArmL, `+1` for ArmR) + weapon (ArmR) or datapad (Leon ArmL)."""
    ab = SplitPartBuilder()
    is_leon = variant == "npc-leon"
    is_walter = variant == "commando-walter"
    is_cato = variant == "commando-cato"
    is_astrid = variant == "commando-astrid"

    r_up = (0.068 if is_cato else 0.056) * bulk
    r_mid = (0.058 if is_cato else 0.048) * bulk
    r_wri = (0.048 if is_cato else 0.040) * bulk

    # Natural combat-ready or datapad-holding arm pose
    if is_leon and side < 0.0:
        # Leon ArmL bent cleanly forward holding the Obsidian Group comms datapad
        upper_pts = [
            (Vector((-side * 0.02, 0.0, 0.01)), r_up * 1.02, r_up * 1.02),
            (Vector((side * 0.04, 0.00, -0.14)), r_up * 0.94, r_up * 0.94),
            (Vector((side * 0.06, 0.02, -0.28)), r_mid, r_mid),
        ]
        fore_pts = [
            (Vector((side * 0.06, 0.02, -0.28)), r_mid * 0.98, r_mid * 0.98),
            (Vector((side * 0.02, -0.14, -0.32)), r_mid * 0.88, r_mid * 0.88),
            (Vector((-side * 0.03, -0.27, -0.31)), r_wri, r_wri),
        ]
        hand_pos = Vector((-side * 0.04, -0.30, -0.31))
    elif is_leon and side > 0.0:
        # Leon ArmR relaxed natural posture
        upper_pts = [
            (Vector((-side * 0.02, 0.0, 0.01)), r_up, r_up),
            (Vector((side * 0.04, 0.00, -0.16)), r_up * 0.92, r_up * 0.92),
            (Vector((side * 0.05, 0.01, -0.31)), r_mid, r_mid),
        ]
        fore_pts = [
            (Vector((side * 0.05, 0.01, -0.31)), r_mid * 0.96, r_mid * 0.96),
            (Vector((side * 0.05, -0.04, -0.46)), r_mid * 0.86, r_mid * 0.86),
            (Vector((side * 0.04, -0.07, -0.58)), r_wri, r_wri),
        ]
        hand_pos = Vector((side * 0.04, -0.08, -0.61))
    elif side > 0.0:
        # Commando ArmR: tactical ready posture holding compact firearm pointing -Y!
        upper_pts = [
            (Vector((-side * 0.02, 0.0, 0.01)), r_up * 1.05, r_up * 1.05),
            (Vector((side * 0.05, -0.01, -0.15)), r_up * 0.94, r_up * 0.94),
            (Vector((side * 0.07, 0.01, -0.29)), r_mid, r_mid),
        ]
        fore_pts = [
            (Vector((side * 0.07, 0.01, -0.29)), r_mid * 0.98, r_mid * 0.98),
            (Vector((side * 0.05, -0.14, -0.35)), r_mid * 0.88, r_mid * 0.88),
            (Vector((side * 0.03, -0.26, -0.38)), r_wri, r_wri),
        ]
        hand_pos = Vector((side * 0.02, -0.29, -0.39))
    else:
        # Commando ArmL: athletic forward-angled tactical support posture
        upper_pts = [
            (Vector((-side * 0.02, 0.0, 0.01)), r_up * 1.05, r_up * 1.05),
            (Vector((side * 0.05, 0.00, -0.16)), r_up * 0.94, r_up * 0.94),
            (Vector((side * 0.07, 0.02, -0.30)), r_mid, r_mid),
        ]
        fore_pts = [
            (Vector((side * 0.07, 0.02, -0.30)), r_mid * 0.98, r_mid * 0.98),
            (Vector((side * 0.06, -0.09, -0.43)), r_mid * 0.88, r_mid * 0.88),
            (Vector((side * 0.05, -0.18, -0.52)), r_wri, r_wri),
        ]
        hand_pos = Vector((side * 0.05, -0.21, -0.54))

    upper_mat = mats["primary"]
    shoulder_cap_mat = mats["dark"] if is_astrid else mats["primary"]
    # Walter has rolled camo sleeves exposing weathered forearms!
    fore_mat = mats["skin"] if is_walter else (mats["dark"] if is_cato else mats["primary"])
    hand_mat = mats["skin"] if is_leon else (mats["gunmetal"] if is_astrid else mats["dark"])

    # Smooth tailored deltoid shoulder cap seated at exact pivot (flush on coats/jackets, fuller on armor)
    cap_scale = 1.12 if is_cato else (1.06 if is_walter else 0.98)
    cap_z = 0.002 if is_cato else -0.012
    add_ellipsoid(
        ab,
        (side * 0.006, 0.000, cap_z),
        (r_up * cap_scale, r_up * cap_scale, r_up * (cap_scale * 0.94)),
        shoulder_cap_mat,
        seg_u=8,
        seg_v=5,
    )
    add_loft(ab, upper_pts, upper_mat, segments=8, smooth=True)
    add_loft(ab, fore_pts, fore_mat, segments=8, smooth=True)

    # Rolled sleeve cuff (Walter) or armored forearm bracer (Cato) or medic armband (Astrid)
    if is_walter:
        add_ellipsoid(ab, tuple(upper_pts[-1][0]), (r_mid * 1.18, r_mid * 1.18, 0.030), mats["primary"], seg_u=8, seg_v=4)
    elif is_cato:
        add_ellipsoid(
            ab,
            tuple((fore_pts[0][0] + fore_pts[2][0]) * 0.5),
            (r_mid * 1.24, r_mid * 1.24, 0.095),
            mats["primary"],
            seg_u=7,
            seg_v=4,
            rot=(0.75, 0.0, 0.0),
        )
    elif is_astrid and side < 0.0:
        # Crimson medic armband on Astrid's left upper sleeve
        add_ellipsoid(ab, tuple(upper_pts[1][0]), (r_up * 1.08, r_up * 1.08, 0.036), mats["accent"], seg_u=8, seg_v=4)

    # Gloved/bare hand
    add_ellipsoid(ab, tuple(hand_pos), (0.042 * bulk, 0.052 * bulk, 0.038 * bulk), hand_mat, seg_u=7, seg_v=4)

    # Mounted gear: Commandos carry firearm on ArmR; Leon carries glowing amber datapad/clipboard on ArmL!
    if not is_leon and side > 0.0:
        add_commando_weapon(ab, hand_pos, variant, mats)
    elif is_leon and side < 0.0:
        pad_pos = (hand_pos.x - 0.01, hand_pos.y - 0.05, hand_pos.z + 0.025)
        pad_rot = (0.56, 0.12, 0.22)
        add_box(ab, pad_pos, (0.165, 0.215, 0.016), mats["gunmetal"], rot=pad_rot, bevel=0.004)
        rm = Euler(pad_rot, "XYZ").to_matrix()
        scr_pos = Vector(pad_pos) + (rm @ Vector((0.0, 0.0, 0.010)))
        add_box(ab, tuple(scr_pos), (0.135, 0.175, 0.005), mats["core"], rot=pad_rot)

    return ab.build_pivot(
        bpy,
        name,
        mats,
        location=shoulder_pivot,
        parent=body_pivot,
        emissive_child_name="LeonDatapadGlow",
    )


def build_leg(
    bpy: Any,
    name: str,
    side: float,
    hip_pivot: tuple[float, float, float],
    variant: str,
    mats: dict[str, Any],
    *,
    bulk: float,
) -> Any:
    """Build articulated leg grounded DEAD FLAT at world z = 0.0 (`local z = -hip_z`)."""
    lb = SplitPartBuilder()
    hip_z = hip_pivot[2]
    sole_z = -hip_z
    sole_top = sole_z + 0.044

    is_cato = variant == "commando-cato"
    is_leon = variant == "npc-leon"
    is_astrid = variant == "commando-astrid"

    r_thigh = (0.098 if is_cato else 0.082) * bulk
    r_knee = (0.078 if is_cato else 0.066) * bulk
    r_calf = (0.072 if is_cato else 0.062) * bulk
    r_ankle = (0.056 if is_cato else 0.048) * bulk

    x_out = side * 0.025
    leg_rings: list[tuple[Vector, float, float]] = [
        (Vector((0.0, 0.00, 0.04)), r_thigh * 1.04, r_thigh * 1.02),
        (Vector((x_out * 0.5, -0.01, -hip_z * 0.25)), r_thigh * 0.94, r_thigh * 0.96),
        (Vector((x_out * 0.85, -0.02, -hip_z * 0.50)), r_knee, r_knee * 1.02),
        (Vector((x_out, 0.01, -hip_z * 0.72)), r_calf, r_calf * 1.04),
        (Vector((x_out, 0.00, sole_top + 0.06)), r_ankle, r_ankle * 1.04),
    ]
    add_loft(lb, leg_rings, mats["dark"], segments=8, smooth=True)

    # Armor thigh plate / tactical kneepad
    if is_cato:
        add_ellipsoid(
            lb, (x_out * 0.55 + side * 0.02, -0.025, -hip_z * 0.26), (0.092, 0.096, 0.135), mats["primary"], seg_u=7, seg_v=4
        )
        add_box(lb, (x_out * 0.85, -0.088, -hip_z * 0.50), (0.096, 0.042, 0.105), mats["primary"], bevel=0.012)
    elif not is_leon:
        kp_mat = mats["accent"] if variant == "commando-walter" else mats["gunmetal"]
        add_box(lb, (x_out * 0.85, -0.072, -hip_z * 0.50), (0.076, 0.032, 0.084), kp_mat, bevel=0.010)
        # Side cargo pocket on thigh
        add_box(lb, (x_out * 0.5 + side * r_thigh * 0.88, -0.005, -hip_z * 0.28), (0.030, 0.082, 0.110), mats["dark"], bevel=0.006)

    # Boot shaft + vamp + DEAD FLAT grounded sole at exact world z = 0.0!
    boot_mat = mats["gunmetal"] if is_astrid else (mats["accent"] if is_leon else mats["dark"])
    sole_mat = mats["gunmetal"]
    boot_w = (0.068 if is_cato else 0.056) * bulk
    boot_fwd = (0.175 if is_cato else 0.155) * bulk
    heel_y = 0.065 * bulk

    add_loft(
        lb,
        [
            (Vector((x_out, heel_y, sole_top + 0.024)), boot_w * 0.88, 0.046),
            (Vector((x_out, 0.00, sole_top + 0.032)), boot_w * 0.98, 0.052),
            (Vector((x_out, -boot_fwd * 0.58, sole_top + 0.018)), boot_w * 1.02, 0.040),
            (Vector((x_out, -boot_fwd, sole_top - 0.002)), boot_w * 0.72, 0.022),
        ],
        boot_mat,
        segments=7,
        cap_dome_end=0.018,
        smooth=True,
        ref_hint=Vector((0.0, 0.0, 1.0)),
    )

    # Flat sole prism sitting precisely on local z = sole_z (world z = 0.0)
    sole_xy = [
        (x_out - boot_w * 0.82, heel_y + 0.010),
        (x_out + boot_w * 0.82, heel_y + 0.010),
        (x_out + boot_w * 1.05, -boot_fwd * 0.50),
        (x_out + boot_w * 0.85, -boot_fwd * 1.02),
        (x_out, -boot_fwd * 1.12),
        (x_out - boot_w * 0.85, -boot_fwd * 1.02),
        (x_out - boot_w * 1.05, -boot_fwd * 0.50),
    ]
    tmp_s = bmesh.new()
    bv = [tmp_s.verts.new((px, py, sole_z)) for px, py in sole_xy]
    tv = [tmp_s.verts.new((px * 0.98 + x_out * 0.02, py * 0.98, sole_top)) for px, py in sole_xy]
    bc = tmp_s.verts.new((x_out, -boot_fwd * 0.30, sole_z))
    tc = tmp_s.verts.new((x_out, -boot_fwd * 0.30, sole_top))
    n_p = len(sole_xy)
    for i in range(n_p):
        ni = (i + 1) % n_p
        tmp_s.faces.new((bv[ni], bv[i], bc))
        tmp_s.faces.new((tv[i], tv[ni], tc))
        tmp_s.faces.new((bv[i], bv[ni], tv[ni], tv[i]))
    lb.merge_closed(tmp_s, sole_mat, smooth=False)

    return lb.build_pivot(bpy, name, mats, location=hip_pivot, parent=None)


# ---------------------------------------------------------------------------
# Entrypoint: build_model(bpy, params)
# ---------------------------------------------------------------------------


_VARIANT_PROPORTIONS: dict[str, dict[str, float]] = {
    "commando-walter": {"hip_z": 0.93, "torso_h": 0.60, "hip_x": 0.112, "sh_x": 0.204, "bulk": 1.04},
    "commando-ruby": {"hip_z": 0.89, "torso_h": 0.56, "hip_x": 0.102, "sh_x": 0.178, "bulk": 0.92},
    "commando-cato": {"hip_z": 0.95, "torso_h": 0.61, "hip_x": 0.124, "sh_x": 0.236, "bulk": 1.14},
    "commando-astrid": {"hip_z": 0.88, "torso_h": 0.55, "hip_x": 0.100, "sh_x": 0.174, "bulk": 0.91},
    "npc-leon": {"hip_z": 0.91, "torso_h": 0.58, "hip_x": 0.106, "sh_x": 0.186, "bulk": 0.96},
}


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "commando-walter"))
    cfg = _VARIANT_PROPORTIONS.get(variant)
    if cfg is None:
        raise ValueError(f"Unsupported commandos.py variant: {variant}")

    mats = build_palette(bpy, variant)

    hip_z = cfg["hip_z"]
    torso_h = cfg["torso_h"]
    hip_x = cfg["hip_x"]
    sh_x = cfg["sh_x"]
    bulk = cfg["bulk"]

    # Root Empty: BodyPivot at hip height
    body_pivot = bpy.data.objects.new("BodyPivot", None)
    bpy.context.scene.collection.objects.link(body_pivot)
    body_pivot.location = Vector((0.0, 0.0, hip_z))

    build_torso(bpy, body_pivot, variant, mats, bulk=bulk, torso_h=torso_h)
    build_head(bpy, body_pivot, (0.0, -0.012, torso_h + 0.01), variant, mats)
    build_arm(bpy, "ArmL", -1.0, body_pivot, (-sh_x, -0.008, torso_h * 0.88), variant, mats, bulk=bulk)
    build_arm(bpy, "ArmR", 1.0, body_pivot, (sh_x, -0.008, torso_h * 0.88), variant, mats, bulk=bulk)

    build_leg(bpy, "LegL", -1.0, (-hip_x, 0.0, hip_z), variant, mats, bulk=bulk)
    build_leg(bpy, "LegR", 1.0, (hip_x, 0.0, hip_z), variant, mats, bulk=bulk)
