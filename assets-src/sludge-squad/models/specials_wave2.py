"""UV-Atlas PBR Blender generator for Sludge Squad Wave 2 Special Infected.

Produces 3 unmistakable, twilight-readable special infected characters facing -Y
(+X right, +Z up), boot soles grounded dead-flat at z = 0.0 (`pivot: "bottom-center"`),
using a 512x512 POT packed texture atlas (`<= 2` Principled BSDF materials, `<= 8`
meshes per model) and the exact 7-node articulated hierarchy compatible with
`entities3d.ts` `findModelNode()` (`BodyPivot` -> `Torso`, `Head`, `ArmL`, `ArmR`;
root `LegL`, `LegR`) plus named weak-spot/emissive child nodes:

  - `zombie-skunk` (1.82 m):
      Bloated hunched hazmat-suited special infected (`#C4A62C` weathered yellow
      bio-suit, torn gas mask with filter canisters, muddy boots) carrying a bulky
      glowing toxic-green/amber dorsal gas tank (`SkunkTank` child under `Torso`).

  - `zombie-snare` (1.92 m):
      Tall, gaunt hunched rooter special infected wrapped in thick obsidian-black
      tendrils with elongated clawed tendril arms and pulsing crimson/violet
      bioluminescent vines (`SnareVines` child under `Torso`).

  - `zombie-stalker` (1.62 m):
      Lean, crouched predator/hunter-sniper infected with elongated limbs, tattered
      ghillie/coat rags, obsidian armor shards, and a blazing crimson glowing ocular
      sniper visor/eye (`StalkerEye` child under `Head`).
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
# Color, Texture & 512x512 POT UV-Atlas Helpers (commandos.py pattern)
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


def make_emissive_material(
    bpy: Any,
    name: str,
    hex_str: str,
    *,
    emission_hex: str | None = None,
    emission_strength: float = 4.2,
    roughness: float = 0.14,
) -> Any:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        r, g, b = hex_color(hex_str)
        bsdf.inputs["Base Color"].default_value = (r, g, b, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = 0.0
        er, eg, eb = hex_color(emission_hex or hex_str)
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (er, eg, eb, 1.0)
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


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


def _apply_unit_uvs(tmp: bmesh.types.BMesh, *, smooth: bool) -> None:
    uv_layer = tmp.loops.layers.uv.verify()
    if len(tmp.verts) == 0 or len(tmp.faces) == 0:
        return
    zs = [v.co.z for v in tmp.verts]
    z_min, z_max = min(zs), max(zs)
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
    "primary": (0.018, 0.018, 0.482, 0.482),  # [0:256,   0:256]
    "dark": (0.518, 0.018, 0.982, 0.482),     # [0:256, 256:512]
    "flesh": (0.040, 0.555, 0.210, 0.945),    # [256:512, 0:128]
    "metal": (0.290, 0.555, 0.460, 0.945),    # [256:512, 128:256]
    "gore": (0.540, 0.555, 0.710, 0.945),     # [256:512, 256:384]
    "bone": (0.790, 0.555, 0.960, 0.945),     # [256:512, 384:512]
}


class SplitPartBuilder:
    """Packs all opaque slots into 1 UV-atlas mesh and separates an optional named emissive child."""

    def __init__(self) -> None:
        self._opaque_bm = bmesh.new()
        self._opaque_uv = self._opaque_bm.loops.layers.uv.verify()
        self._core_bm = bmesh.new()
        self._core_uv = self._core_bm.loops.layers.uv.verify()

    def merge_closed(self, tmp: bmesh.types.BMesh, slot: str, *, smooth: bool = True) -> None:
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
            u0, v0, u1, v1 = _ATLAS_RECTS.get(slot, _ATLAS_RECTS["primary"])

        du = u1 - u0
        dv = v1 - v0
        tmp.verts.index_update()
        vert_map = {v.index: target.verts.new(v.co) for v in tmp.verts}
        for f in tmp.faces:
            try:
                nf = target.faces.new([vert_map[v.index] for v in f.verts])
                nf.smooth = smooth
                for src_l, dst_l in zip(f.loops, nf.loops):
                    su, sv = src_l[tmp_uv].uv
                    dst_l[target_uv].uv = (u0 + su * du, v0 + sv * dv)
            except ValueError:
                pass
        tmp.free()

    def build_pivot(
        self,
        bpy: Any,
        name: str,
        atlas_mat: Any,
        core_mat: Any,
        *,
        location: tuple[float, float, float] = (0.0, 0.0, 0.0),
        parent: Any = None,
        emissive_child_name: str | None = None,
        emissive_child_loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    ) -> Any:
        mesh = bpy.data.meshes.new(name)
        self._opaque_bm.to_mesh(mesh)
        self._opaque_bm.free()
        mesh.materials.append(atlas_mat)
        mesh.update()

        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        if parent is not None:
            obj.parent = parent
            obj.matrix_parent_inverse = Matrix.Identity(4)
        obj.location = Vector(location)

        if len(self._core_bm.faces) > 0:
            cname = emissive_child_name or f"{name}_Glow"
            if emissive_child_loc != (0.0, 0.0, 0.0):
                bmesh.ops.transform(
                    self._core_bm,
                    matrix=Matrix.Translation(-Vector(emissive_child_loc)),
                    verts=self._core_bm.verts,
                )
            cmesh = bpy.data.meshes.new(cname)
            self._core_bm.to_mesh(cmesh)
            cmesh.materials.append(core_mat)
            cmesh.update()
            cobj = bpy.data.objects.new(cname, cmesh)
            bpy.context.scene.collection.objects.link(cobj)
            cobj.parent = obj
            cobj.matrix_parent_inverse = Matrix.Identity(4)
            cobj.location = Vector(emissive_child_loc)

        self._core_bm.free()
        return obj


def _build_special_atlas(
    name: str,
    *,
    primary_albedo: np.ndarray,
    primary_bump: np.ndarray,
    primary_rough: float,
    primary_metal: float,
    dark_albedo: np.ndarray,
    dark_bump: np.ndarray,
    dark_rough: float,
    dark_metal: float,
    flesh_hex: str,
    metal_hex: str,
    gore_hex: str = "#6B1214",
    bone_hex: str = "#C8BEA8",
    bump_strength: float = 0.34,
) -> Any:
    albedo = np.zeros((512, 512, 3), dtype=np.float32)
    rough = np.full((512, 512), 0.60, dtype=np.float32)
    metal = np.zeros((512, 512), dtype=np.float32)
    bump = np.full((512, 512), 0.5, dtype=np.float32)

    albedo[0:256, 0:256, :] = primary_albedo
    rough[0:256, 0:256] = primary_rough
    metal[0:256, 0:256] = primary_metal
    bump[0:256, 0:256] = _feather_bump_border(primary_bump, margin=3)

    albedo[0:256, 256:512, :] = dark_albedo
    rough[0:256, 256:512] = dark_rough
    metal[0:256, 256:512] = dark_metal
    bump[0:256, 256:512] = _feather_bump_border(dark_bump, margin=3)

    top_specs = [
        (0, 128, flesh_hex, 0.54, 0.0),
        (128, 256, metal_hex, 0.32, 0.72),
        (256, 384, gore_hex, 0.22, 0.06),
        (384, 512, bone_hex, 0.46, 0.0),
    ]
    for x0, x1, h_col, r_val, m_val in top_specs:
        albedo[256:512, x0:x1, :] = np.array(hex_srgb(h_col), dtype=np.float32)[None, None, :]
        rough[256:512, x0:x1] = r_val
        metal[256:512, x0:x1] = m_val

    return pbr.make_pbr_textured_material(
        name,
        albedo,
        roughness_map=rough,
        metallic=metal,
        bump_map=bump,
        bump_strength=bump_strength,
        jpeg_quality=76,
    )


# ---------------------------------------------------------------------------
# Organic Low-Poly Character Primitives
# ---------------------------------------------------------------------------


def _add_lofted_tube(
    pb: SplitPartBuilder,
    rings_spec: list[tuple[tuple[float, float, float], float, float]],
    slot: str,
    *,
    segments: int = 8,
    smooth: bool = True,
) -> None:
    """Loft a smooth elliptical limb/torso/tendril tube through (center, rx, ry) rings."""
    n = len(rings_spec)
    if n < 2:
        return
    centers = [Vector(r[0]) for r in rings_spec]
    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    ref = Vector((0.0, -1.0, 0.0))

    for i, ((cx, cy, cz), rx, ry) in enumerate(rings_spec):
        if i == 0:
            tang = (centers[1] - centers[0]).normalized()
        elif i == n - 1:
            tang = (centers[-1] - centers[-2]).normalized()
        else:
            tang = (centers[i + 1] - centers[i - 1]).normalized()
        if tang.length < 1e-5:
            tang = Vector((0.0, 0.0, 1.0))
        fwd = ref - tang * ref.dot(tang)
        if fwd.length < 1e-4:
            alt = Vector((1.0, 0.0, 0.0)) if abs(tang.x) < 0.8 else Vector((0.0, 0.0, 1.0))
            fwd = alt - tang * alt.dot(tang)
        fwd.normalize()
        right = tang.cross(fwd).normalized()
        ref = fwd

        ring: list[bmesh.types.BMVert] = []
        for k in range(segments):
            ang = (2.0 * math.pi * k) / segments
            pt = centers[i] + right * (math.cos(ang) * rx) + fwd * (math.sin(ang) * ry)
            ring.append(tmp.verts.new(pt))
        rings.append(ring)

    for i in range(n - 1):
        for k in range(segments):
            nk = (k + 1) % segments
            tmp.faces.new((rings[i][k], rings[i][nk], rings[i + 1][nk], rings[i + 1][k]))
    tmp.faces.new(list(reversed(rings[0])))
    tmp.faces.new(rings[-1])
    pb.merge_closed(tmp, slot, smooth=smooth)


def _add_ellipsoid(
    pb: SplitPartBuilder,
    center: tuple[float, float, float],
    radii: tuple[float, float, float],
    slot: str,
    *,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    seg_u: int = 8,
    seg_v: int = 6,
    smooth: bool = True,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=seg_u, v_segments=seg_v, radius=1.0)
    rx, ry, rz = radii
    for v in tmp.verts:
        v.co.x *= rx
        v.co.y *= ry
        v.co.z *= rz
    xf = Matrix.Translation(Vector(center)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xf, verts=tmp.verts)
    pb.merge_closed(tmp, slot, smooth=smooth)


def _add_box(
    pb: SplitPartBuilder,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    slot: str,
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
    pb.merge_closed(tmp, slot, smooth=smooth)


def _add_cyl(
    pb: SplitPartBuilder,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float,
    slot: str,
    *,
    segments: int = 10,
    smooth: bool = True,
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
    mid = (v0 + v1) * 0.5
    xf = Matrix.Translation(mid) @ rot_q.to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xf, verts=tmp.verts)
    pb.merge_closed(tmp, slot, smooth=smooth)


def _build_leg(
    bpy: Any,
    name: str,
    side: float,
    hip_loc: tuple[float, float, float],
    atlas_mat: Any,
    core_mat: Any,
    *,
    thickness: float = 1.0,
    knee_fwd: float = 0.06,
    pant_slot: str = "primary",
    boot_slot: str = "dark",
    shin_spikes: bool = False,
) -> Any:
    """Build articulated leg with flat boot sole grounded at world z = 0.0."""
    hip_z = hip_loc[2]
    lb = SplitPartBuilder()
    # Thigh -> knee -> calf -> ankle (local coords relative to hip_loc)
    _add_lofted_tube(
        lb,
        [
            ((0.0, 0.0, 0.02), 0.088 * thickness, 0.092 * thickness),
            ((side * 0.01, -knee_fwd * 0.5, -hip_z * 0.24), 0.078 * thickness, 0.082 * thickness),
            ((side * 0.015, -knee_fwd, -hip_z * 0.48), 0.064 * thickness, 0.068 * thickness),
            ((side * 0.018, -knee_fwd * 0.35, -hip_z * 0.74), 0.056 * thickness, 0.060 * thickness),
            ((side * 0.020, -0.01, -hip_z + 0.11), 0.048 * thickness, 0.052 * thickness),
        ],
        pant_slot,
        segments=8,
    )
    # Chunky boot / claw foot seated flat at local z = -hip_z (world z = 0.0)
    _add_box(lb, (side * 0.022, -0.045, -hip_z + 0.055), (0.105 * thickness, 0.235, 0.110), boot_slot, bevel=0.018)
    _add_box(lb, (side * 0.022, -0.050, -hip_z + 0.018), (0.112 * thickness, 0.248, 0.036), "dark", bevel=0.008)
    if shin_spikes:
        for sz in (-hip_z * 0.44, -hip_z * 0.62):
            _add_cyl(lb, (side * 0.05, -0.04, sz), (side * 0.10, -0.10, sz + 0.04), 0.020, 0.004, "dark", segments=6, smooth=False)
    return lb.build_pivot(bpy, name, atlas_mat, core_mat, location=hip_loc)


# ---------------------------------------------------------------------------
# 1. ZOMBIE-SKUNK (1.82 m — Bloated Hazmat + Detachable Glowing `SkunkTank`)
# ---------------------------------------------------------------------------


def _gen_hazmat_albedo_bump(seed: int = 801) -> tuple[np.ndarray, np.ndarray]:
    yv, xv = np.mgrid[0:256, 0:256].astype(np.float32) / 256.0
    n_f = pbr.gen_fbm(256, seed, octaves=4, base_freq=5)
    n_g = pbr.gen_fbm(256, seed + 1, octaves=4, base_freq=9)
    # Signature weathered hazard-yellow `#C4A62C` bio-suit
    lo = np.array([0.58, 0.48, 0.14], dtype=np.float32)[None, None, :]
    hi = np.array([0.85, 0.75, 0.22], dtype=np.float32)[None, None, :]
    albedo = lo + (hi - lo) * n_f[..., None]
    # Dark rubberized chemical seam tape (subtle, natural)
    seam = ((np.abs((xv * 2.0) % 1.0 - 0.5) < 0.014) | (np.abs((yv * 2.0) % 1.0 - 0.5) < 0.012)).astype(np.float32)
    albedo = albedo * (1.0 - seam[..., None] * 0.42) + np.array([0.18, 0.19, 0.16], dtype=np.float32)[None, None, :] * (seam[..., None] * 0.42)
    # Swamp grime & dark green bio-stains
    mud = np.clip((n_g - 0.56) * 2.2, 0.0, 1.0) * 0.62
    albedo = albedo * (1.0 - mud[..., None]) + np.array([0.20, 0.22, 0.12], dtype=np.float32)[None, None, :] * mud[..., None]
    bump = np.clip(0.48 + (n_f - 0.5) * 0.36 + seam * 0.18, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), bump


def build_zombie_skunk(bpy: Any) -> None:
    haz_a, haz_b = _gen_hazmat_albedo_bump(801)
    obs_a, _obs_r, obs_b = pbr.gen_obsidian_vein_maps(size=256, seed=802)
    atlas_mat = _build_special_atlas(
        "SkunkAtlas",
        primary_albedo=haz_a,
        primary_bump=haz_b,
        primary_rough=0.56,
        primary_metal=0.05,
        dark_albedo=obs_a,
        dark_bump=obs_b,
        dark_rough=0.38,
        dark_metal=0.20,
        flesh_hex="#7E8864",
        metal_hex="#465058",
        gore_hex="#4E1618",
        bone_hex="#C6BA98",
    )
    # Glowing toxic-green/amber dorsal gas tank weak spot!
    core_mat = make_emissive_material(
        bpy, "SkunkToxicGlow", "#68E81E", emission_hex="#76F222", emission_strength=2.2
    )

    hip_z = 0.84
    body_pivot = bpy.data.objects.new("BodyPivot", None)
    bpy.context.scene.collection.objects.link(body_pivot)
    body_pivot.location = Vector((0.0, 0.0, hip_z))

    # --- Torso (bloated yellow hazmat suit + harness + glowing dorsal `SkunkTank`) ---
    tb = SplitPartBuilder()
    _add_lofted_tube(
        tb,
        [
            ((0.0, 0.02, -0.04), 0.21, 0.17),
            ((0.0, -0.02, 0.14), 0.26, 0.22),   # bloated gut
            ((0.0, -0.06, 0.36), 0.27, 0.21),   # wide hunched chest
            ((0.0, -0.09, 0.56), 0.24, 0.17),   # shoulder yoke
            ((0.0, -0.10, 0.64), 0.12, 0.11),   # neck collar
        ],
        "primary",
        segments=10,
    )
    # Torn chest patch revealing necrotic flesh & dark ribs
    _add_ellipsoid(tb, (0.04, -0.23, 0.36), (0.11, 0.045, 0.12), "gore", seg_u=8, seg_v=5)
    for rz in (0.31, 0.36, 0.41):
        _add_box(tb, (0.04, -0.265, rz), (0.13, 0.024, 0.018), "bone", bevel=0.004)
    # Heavy dark rubber backpack harness straps, metal clamp rings & mounting frame on Torso (survives tank pop!)
    for sx in (-0.13, 0.13):
        _add_box(tb, (sx, -0.10, 0.46), (0.046, 0.36, 0.04), "dark", rot=(0.24, 0.0, 0.0))
        _add_box(tb, (sx, -0.22, 0.24), (0.042, 0.04, 0.38), "dark")
    _add_box(tb, (0.0, 0.16, 0.34), (0.34, 0.08, 0.44), "metal", bevel=0.015)
    # Industrial steel retaining bands wrapping around the twin dorsal canisters
    for cz in (0.24, 0.54):
        _add_box(tb, (0.0, 0.29, cz), (0.46, 0.25, 0.036), "metal", bevel=0.008)
    # Rounded shoulder caps for organic suit silhouette
    for sx in (-0.25, 0.25):
        _add_ellipsoid(tb, (sx, -0.05, 0.54), (0.105, 0.105, 0.100), "primary", seg_u=8, seg_v=6)
    # Feed hose running from harness up over shoulder to gas mask
    _add_cyl(tb, (0.16, 0.14, 0.52), (0.11, -0.08, 0.64), 0.026, 0.022, "dark", segments=8)

    # Bulky glowing toxic-green/amber dorsal gas tank -> exported as child `SkunkTank` of `Torso`!
    tank_center = (0.0, 0.29, 0.44)
    # Twin pressurized glowing bio-gas cylinders + central blister core + top valve dome
    for sx in (-0.115, 0.115):
        _add_cyl(tb, (sx, 0.29, 0.14), (sx, 0.29, 0.68), 0.115, 0.110, "core", segments=12)
        _add_ellipsoid(tb, (sx, 0.29, 0.69), (0.108, 0.108, 0.095), "core", seg_u=10, seg_v=6)
    _add_ellipsoid(tb, (0.0, 0.34, 0.44), (0.16, 0.14, 0.22), "core", seg_u=10, seg_v=6)
    # Side vent nozzles on the glowing tank
    for sx in (-0.22, 0.22):
        _add_cyl(tb, (sx * 0.7, 0.29, 0.56), (sx * 1.18, 0.33, 0.68), 0.042, 0.028, "core", segments=8)

    tb.build_pivot(
        bpy,
        "Torso",
        atlas_mat,
        core_mat,
        location=(0.0, 0.0, 0.0),
        parent=body_pivot,
        emissive_child_name="SkunkTank",
        emissive_child_loc=tank_center,
    )

    # --- Head (torn yellow hazmat hood + industrial respirator gas mask) ---
    hb = SplitPartBuilder()
    _add_ellipsoid(hb, (0.0, -0.02, 0.14), (0.125, 0.138, 0.142), "primary", seg_u=10, seg_v=8)
    # Dark rubber gas mask faceplate + snout + twin side filter canisters
    _add_ellipsoid(hb, (0.0, -0.10, 0.11), (0.095, 0.088, 0.105), "dark", seg_u=8, seg_v=6)
    _add_cyl(hb, (0.0, -0.12, 0.08), (0.0, -0.21, 0.05), 0.048, 0.038, "metal", segments=10)
    for sx in (-1.0, 1.0):
        _add_cyl(hb, (sx * 0.075, -0.12, 0.08), (sx * 0.135, -0.16, 0.06), 0.046, 0.044, "metal", segments=10)
        # Cracked toxic-glowing respirator goggles
        _add_cyl(hb, (sx * 0.045, -0.145, 0.155), (sx * 0.048, -0.182, 0.155), 0.030, 0.026, "core", segments=10)
    hb.build_pivot(bpy, "Head", atlas_mat, core_mat, location=(0.0, -0.10, 0.64), parent=body_pivot)

    # --- Arms (chunky yellow hazmat sleeves + dark chemical gloves) ---
    for name, sx in (("ArmL", -1.0), ("ArmR", 1.0)):
        ab = SplitPartBuilder()
        _add_lofted_tube(
            ab,
            [
                ((0.0, 0.0, 0.02), 0.082, 0.082),
                ((sx * 0.06, -0.04, -0.22), 0.072, 0.072),
                ((sx * 0.05, -0.16, -0.44), 0.062, 0.064),
                ((sx * 0.02, -0.28, -0.58), 0.054, 0.058),
            ],
            "primary",
            segments=8,
        )
        # Heavy black hazmat glove & claws
        _add_box(ab, (sx * 0.01, -0.32, -0.61), (0.085, 0.115, 0.095), "dark", bevel=0.015)
        ab.build_pivot(bpy, name, atlas_mat, core_mat, location=(sx * 0.28, -0.05, 0.54), parent=body_pivot)

    # --- Legs (bloated hazmat trousers + muddy boots grounded at z=0) ---
    _build_leg(bpy, "LegL", -1.0, (-0.135, 0.0, hip_z), atlas_mat, core_mat, thickness=1.18, knee_fwd=0.06)
    _build_leg(bpy, "LegR", 1.0, (0.135, 0.0, hip_z), atlas_mat, core_mat, thickness=1.18, knee_fwd=0.06)


# ---------------------------------------------------------------------------
# 2. ZOMBIE-SNARE (1.92 m — Tall Obsidian-Vine Rooter + Emissive `SnareVines`)
# ---------------------------------------------------------------------------


def build_zombie_snare(bpy: Any) -> None:
    obs_a, _obs_r, obs_b = pbr.gen_obsidian_vein_maps(size=256, seed=821)
    bark_a, _bark_r, bark_b = pbr.gen_bark_maps(size=256, seed=822)
    # Darken bark into charred tendril husk
    bark_a = np.clip(bark_a * 0.45, 0.0, 1.0).astype(np.float32)

    atlas_mat = _build_special_atlas(
        "SnareAtlas",
        primary_albedo=obs_a,
        primary_bump=obs_b,
        primary_rough=0.26,
        primary_metal=0.14,
        dark_albedo=bark_a,
        dark_bump=bark_b,
        dark_rough=0.68,
        dark_metal=0.04,
        flesh_hex="#4C3E44",
        metal_hex="#261A28",
        gore_hex="#6A1024",
        bone_hex="#B4A6A0",
    )
    # Pulsing crimson-violet bioluminescent vines (`#E11D48` / `#C026D3`)
    core_mat = make_emissive_material(
        bpy, "SnareVineGlow", "#C81448", emission_hex="#E11D58", emission_strength=2.6
    )

    hip_z = 0.96
    body_pivot = bpy.data.objects.new("BodyPivot", None)
    bpy.context.scene.collection.objects.link(body_pivot)
    body_pivot.location = Vector((0.0, 0.0, hip_z))

    # --- Torso (gaunt hunched ribcage wrapped in obsidian tendrils + `SnareVines` child) ---
    tb = SplitPartBuilder()
    _add_lofted_tube(
        tb,
        [
            ((0.0, 0.02, -0.02), 0.135, 0.115),
            ((0.0, -0.01, 0.18), 0.125, 0.105),   # gaunt pinched waist
            ((0.0, -0.07, 0.44), 0.215, 0.150),   # wide skeletal hunched shoulders
            ((0.0, -0.14, 0.66), 0.185, 0.135),
            ((0.0, -0.17, 0.74), 0.085, 0.085),
        ],
        "flesh",
        segments=8,
    )
    # Exposed ribs & jagged obsidian dorsal vine crest arching above hunched back
    for rz in (0.30, 0.37, 0.44, 0.51):
        _add_box(tb, (0.0, -0.18, rz), (0.24, 0.036, 0.022), "bone", bevel=0.005)
    # Thick coiled obsidian-black tendrils wrapping shoulders and rising like roots
    for side in (-1.0, 1.0):
        _add_lofted_tube(
            tb,
            [
                ((side * 0.10, 0.08, 0.10), 0.038, 0.038),
                ((side * 0.22, 0.10, 0.38), 0.044, 0.040),
                ((side * 0.26, 0.04, 0.68), 0.036, 0.034),
                ((side * 0.32, -0.10, 0.94), 0.022, 0.022),
                ((side * 0.24, -0.22, 1.04), 0.008, 0.008),
            ],
            "primary",
            segments=7,
        )
        _add_lofted_tube(
            tb,
            [
                ((side * 0.05, 0.14, 0.36), 0.034, 0.034),
                ((side * 0.14, 0.24, 0.66), 0.028, 0.028),
                ((side * 0.18, 0.18, 0.92), 0.012, 0.012),
            ],
            "dark",
            segments=6,
        )

    # Glowing crimson-violet bioluminescent vines (`SnareVines` child of Torso!)
    _add_ellipsoid(tb, (0.0, -0.17, 0.42), (0.095, 0.068, 0.125), "core", seg_u=8, seg_v=6)
    for side in (-1.0, 1.0):
        # Coiling glowing vine helices spiraling up torso & over shoulders
        _add_lofted_tube(
            tb,
            [
                ((0.0, -0.18, 0.42), 0.024, 0.024),
                ((side * 0.18, -0.14, 0.50), 0.022, 0.022),
                ((side * 0.26, 0.04, 0.64), 0.020, 0.020),
                ((side * 0.34, -0.06, 0.88), 0.015, 0.015),
                ((side * 0.28, -0.18, 1.00), 0.007, 0.007),
            ],
            "core",
            segments=6,
        )
        _add_lofted_tube(
            tb,
            [
                ((0.0, -0.16, 0.36), 0.020, 0.020),
                ((side * 0.15, -0.08, 0.22), 0.018, 0.018),
                ((side * 0.14, 0.12, 0.14), 0.016, 0.016),
                ((side * 0.04, 0.18, 0.46), 0.018, 0.018),
            ],
            "core",
            segments=6,
        )

    tb.build_pivot(
        bpy,
        "Torso",
        atlas_mat,
        core_mat,
        location=(0.0, 0.0, 0.0),
        parent=body_pivot,
        emissive_child_name="SnareVines",
    )

    # --- Head (elongated gaunt skull bound in obsidian vines + glowing violet-crimson eyes) ---
    hb = SplitPartBuilder()
    _add_ellipsoid(hb, (0.0, -0.04, 0.12), (0.088, 0.116, 0.132), "flesh", seg_u=10, seg_v=7)
    _add_box(hb, (0.0, -0.09, 0.02), (0.072, 0.088, 0.064), "bone", rot=(0.24, 0.0, 0.0), bevel=0.012)
    # Crown of dark vine horns
    for sx in (-0.06, 0.0, 0.06):
        _add_cyl(hb, (sx, 0.01, 0.20), (sx * 1.9, 0.08, 0.36), 0.022, 0.005, "primary", segments=6, smooth=False)
    for sx in (-0.036, 0.036):
        _add_ellipsoid(hb, (sx, -0.142, 0.142), (0.018, 0.014, 0.014), "core", seg_u=6, seg_v=5)
    hb.build_pivot(
        bpy, "Head", atlas_mat, core_mat, location=(0.0, -0.17, 0.72), parent=body_pivot, emissive_child_name="SnareEyes"
    )

    # --- Elongated Tendril Arms (long reach forward with whip-like obsidian claws) ---
    for name, sx in (("ArmL", -1.0), ("ArmR", 1.0)):
        ab = SplitPartBuilder()
        _add_lofted_tube(
            ab,
            [
                ((0.0, 0.0, 0.0), 0.058, 0.058),
                ((sx * 0.07, -0.06, -0.28), 0.046, 0.046),
                ((sx * 0.08, -0.24, -0.56), 0.042, 0.042),
                ((sx * 0.04, -0.44, -0.74), 0.036, 0.036),
            ],
            "primary",
            segments=7,
        )
        # 3 elongated hooked root-claws per hand
        for fi, dx in enumerate((-0.026, 0.0, 0.026)):
            _add_cyl(
                ab,
                (sx * 0.04 + dx, -0.44, -0.74),
                (sx * 0.02 + dx * 1.4, -0.62 - (fi == 1) * 0.05, -0.84),
                0.014,
                0.003,
                "dark",
                segments=5,
                smooth=False,
            )
        ab.build_pivot(bpy, name, atlas_mat, core_mat, location=(sx * 0.24, -0.10, 0.62), parent=body_pivot)

    # --- Long Gaunt Legs grounded at z = 0.0 ---
    _build_leg(
        bpy, "LegL", -1.0, (-0.11, 0.0, hip_z), atlas_mat, core_mat, thickness=0.84, knee_fwd=0.08, pant_slot="primary", shin_spikes=True
    )
    _build_leg(
        bpy, "LegR", 1.0, (0.11, 0.0, hip_z), atlas_mat, core_mat, thickness=0.84, knee_fwd=0.08, pant_slot="primary", shin_spikes=True
    )


# ---------------------------------------------------------------------------
# 3. ZOMBIE-STALKER (1.62 m — Crouched Ghillie Sniper + Glowing `StalkerEye`)
# ---------------------------------------------------------------------------


def build_zombie_stalker(bpy: Any) -> None:
    rag_a, _rag_r, rag_b = pbr.gen_fabric_denim_maps(size=256, seed=841, base=(0.24, 0.28, 0.21), mud=0.44)
    obs_a, _obs_r, obs_b = pbr.gen_obsidian_vein_maps(size=256, seed=842)

    atlas_mat = _build_special_atlas(
        "StalkerAtlas",
        primary_albedo=rag_a,
        primary_bump=rag_b,
        primary_rough=0.76,
        primary_metal=0.04,
        dark_albedo=obs_a,
        dark_bump=obs_b,
        dark_rough=0.22,
        dark_metal=0.28,
        flesh_hex="#686662",
        metal_hex="#363E46",
        gore_hex="#5A1014",
        bone_hex="#BEB6A6",
    )
    # Blazing crimson sniper ocular visor (`StalkerEye` child of Head)
    core_mat = make_emissive_material(
        bpy, "StalkerEyeGlow", "#E61820", emission_hex="#FF141E", emission_strength=3.4
    )

    # Crouched hunter stance (lower hip_z = 0.76, deep knee bend, strong forward hunch)
    hip_z = 0.76
    body_pivot = bpy.data.objects.new("BodyPivot", None)
    bpy.context.scene.collection.objects.link(body_pivot)
    body_pivot.location = Vector((0.0, 0.0, hip_z))

    # --- Torso (lean crouched predator draped in organic tattered ghillie cloak/hood rags) ---
    tb = SplitPartBuilder()
    _add_lofted_tube(
        tb,
        [
            ((0.0, 0.04, -0.02), 0.145, 0.125),
            ((0.0, -0.04, 0.18), 0.155, 0.130),
            ((0.0, -0.14, 0.38), 0.215, 0.155),
            ((0.0, -0.22, 0.54), 0.195, 0.135),
            ((0.0, -0.26, 0.60), 0.095, 0.090),
        ],
        "flesh",
        segments=8,
    )
    # Draped organic ghillie mantle hugging hunched shoulders & sweeping smoothly down the back
    _add_lofted_tube(
        tb,
        [
            ((0.0, -0.20, 0.58), 0.24, 0.17),
            ((0.0, -0.10, 0.44), 0.26, 0.19),
            ((0.0, 0.04, 0.24), 0.23, 0.15),
            ((0.0, 0.14, 0.02), 0.18, 0.09),
            ((0.0, 0.18, -0.14), 0.11, 0.04),
        ],
        "primary",
        segments=9,
    )
    # Tattered lower hem rag tassels hugging the cloak curve (tapered, organic)
    for sx, off_z in ((-0.13, -0.04), (0.0, -0.10), (0.13, -0.05)):
        _add_cyl(tb, (sx, 0.15, 0.06), (sx * 1.15, 0.23, -0.22 + off_z), 0.055, 0.012, "primary", segments=6, smooth=True)
    # Obsidian shoulder carapace shards & dorsal ridge spikes
    for sx in (-1.0, 1.0):
        _add_cyl(tb, (sx * 0.18, -0.12, 0.50), (sx * 0.28, -0.04, 0.64), 0.048, 0.012, "dark", segments=6, smooth=False)
    for i, sz in enumerate((0.28, 0.40, 0.52)):
        _add_cyl(tb, (0.0, 0.02 - i * 0.05, sz), (0.0, 0.16 - i * 0.04, sz + 0.09), 0.024, 0.005, "dark", segments=5, smooth=False)
    tb.build_pivot(bpy, "Torso", atlas_mat, core_mat, location=(0.0, 0.0, 0.0), parent=body_pivot)

    # --- Head (hooded sniper cowl + tactical cyber-optic housing + blazing `StalkerEye`) ---
    hb = SplitPartBuilder()
    # Pointed tattered sniper hood cowling
    _add_ellipsoid(hb, (0.0, 0.01, 0.12), (0.125, 0.145, 0.135), "primary", seg_u=9, seg_v=7)
    # Gaunt dark face recessed inside hood
    _add_ellipsoid(hb, (0.0, -0.07, 0.09), (0.085, 0.092, 0.102), "flesh", seg_u=8, seg_v=6)
    # Dark obsidian tactical optic shroud housing around eye visor
    _add_box(hb, (0.0, -0.14, 0.125), (0.132, 0.068, 0.056), "metal", bevel=0.010)
    # Glowing bright crimson sniper ocular visor (`StalkerEye` child of Head!)
    eye_loc = (0.0, -0.172, 0.125)
    _add_box(hb, eye_loc, (0.108, 0.026, 0.032), "core", bevel=0.006)
    # Focused sniper optic lens protrusion on right eye
    _add_cyl(hb, (0.032, -0.165, 0.125), (0.032, -0.205, 0.125), 0.024, 0.018, "core", segments=10)
    hb.build_pivot(
        bpy,
        "Head",
        atlas_mat,
        core_mat,
        location=(0.0, -0.26, 0.58),
        parent=body_pivot,
        emissive_child_name="StalkerEye",
        emissive_child_loc=eye_loc,
    )

    # --- Arms (lean crouched arms with ragged sleeves & obsidian forearm blades) ---
    for name, sx in (("ArmL", -1.0), ("ArmR", 1.0)):
        ab = SplitPartBuilder()
        _add_lofted_tube(
            ab,
            [
                ((0.0, 0.0, 0.0), 0.056, 0.056),
                ((sx * 0.06, -0.05, -0.22), 0.048, 0.048),
                ((sx * 0.04, -0.22, -0.44), 0.042, 0.042),
                ((sx * 0.01, -0.38, -0.56), 0.036, 0.038),
            ],
            "primary",
            segments=7,
        )
        # Razor obsidian forearm claw spur
        _add_cyl(ab, (sx * 0.03, -0.34, -0.52), (sx * 0.01, -0.54, -0.62), 0.018, 0.004, "dark", segments=5, smooth=False)
        ab.build_pivot(bpy, name, atlas_mat, core_mat, location=(sx * 0.22, -0.18, 0.48), parent=body_pivot)

    # --- Crouched Digitigrade-Feel Legs grounded at z = 0.0 ---
    _build_leg(
        bpy, "LegL", -1.0, (-0.125, 0.04, hip_z), atlas_mat, core_mat, thickness=0.92, knee_fwd=0.14, pant_slot="primary", shin_spikes=True
    )
    _build_leg(
        bpy, "LegR", 1.0, (0.125, 0.04, hip_z), atlas_mat, core_mat, thickness=0.92, knee_fwd=0.14, pant_slot="primary", shin_spikes=True
    )


# ---------------------------------------------------------------------------
# Entrypoint: build_model(bpy, params)
# ---------------------------------------------------------------------------


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "zombie-skunk"))
    if variant == "zombie-skunk":
        build_zombie_skunk(bpy)
    elif variant == "zombie-snare":
        build_zombie_snare(bpy)
    elif variant == "zombie-stalker":
        build_zombie_stalker(bpy)
    else:
        raise ValueError(f"Unsupported wave 2 special infected variant: {variant}")
