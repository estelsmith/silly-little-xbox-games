"""High-fidelity UV-PBR Blender generator for the Sludge Squad Goon (Crystal Brute) mini-boss.

Inspired by Reference Panel 4 (Goon: Obsidian Armor, Ember Pips & Spike Crown):
  - Hulking 2.35 m tall predatory hunched broad-shouldered brute facing -Y (+X right, +Z up).
  - Striated wet dark-obsidian rock-plate carapace armor (lifted charcoal/bronze-slate for
    crisp twilight readability) with tight glowing magma fissures over charred sinewy muscle.
  - Densely studded across hunched pauldrons, trapezius, upper chest, and armored gauntlets
    with swept angled fiery arterial-crimson / molten-orange crystal pips.
  - Topped by an unmistakable towering jagged multi-tiered glowing crimson-amber
    `CrystalCrown` weak spot parented directly under `Head` (so `headPopped` cleanly
    detaches both the head and its crystal crown at runtime).
  - Blazing molten amber-orange eyes (`EyeL`, `EyeR`) recessed beneath a heavy obsidian brow.

Articulated Node Hierarchy (100% compatible with entities3d.ts zombie rig):
  - `BodyPivot` (Empty at `(0.0, 0.0, 1.00)`)
      - `Torso` (local `(0.0, 0.0, 0.0)`)
      - `Head`  (local `(0.0, -0.14, 0.68)`)
          - `CrystalCrown` (local `(0.0, 0.01, 0.16)`)
          - `EyeL`
          - `EyeR`
      - `ArmL`  (local `(-0.39, -0.06, 0.56)`)
      - `ArmR`  (local `(0.39, -0.06, 0.56)`)
  - `LegL` (root-level hip pivot at `(-0.18, 0.02, 1.00)`, foot sole flat at world `z = 0.0`)
  - `LegR` (root-level hip pivot at `(0.18, 0.02, 1.00)`, foot sole flat at world `z = 0.0`)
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
    roughness: float = 0.45,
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


def _smoothstep_np(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / max(1e-6, edge1 - edge0), 0.0, 1.0)
    return (t * t * (3.0 - 2.0 * t)).astype(np.float32)


def _gen_goon_obsidian_carapace_maps(
    size: int = 256,
    seed: int = 307,
) -> tuple[np.ndarray, np.ndarray]:
    """Sculpted dark volcanic obsidian-slate rock armor with crisp bronze-ash ridges & tight ember cracks."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    wx = pbr.gen_fbm(size, seed, octaves=3, base_freq=3)
    wy = pbr.gen_fbm(size, seed + 1, octaves=3, base_freq=3)
    n_plate = pbr.gen_fbm(size, seed + 2, octaves=4, base_freq=5)
    n_fine = pbr.gen_fbm(size, seed + 3, octaves=3, base_freq=16)

    # Organic muscular striated rock-plate carapace (charcoal #15151A -> warm obsidian slate #342E31)
    u_w = xv + (wx - 0.5) * 0.22
    v_w = yv + (wy - 0.5) * 0.16
    striation = 0.5 + 0.5 * np.sin((v_w * 10.0 + u_w * 2.0 + wx * 1.6) * 2.0 * math.pi)
    ridge = np.clip(striation * 0.54 + n_plate * 0.30 + n_fine * 0.16, 0.0, 1.0)

    c_lo = np.array([0.085, 0.085, 0.102], dtype=np.float32)[None, None, :]
    c_hi = np.array([0.235, 0.205, 0.210], dtype=np.float32)[None, None, :]
    albedo = c_lo + (c_hi - c_lo) * ridge[..., None]

    # Subtle weathered basalt/bronze mineral sheen on raised plate ridges (Panel 4 look!)
    crest = _smoothstep_np(0.64, 0.94, ridge) * (0.45 + 0.55 * n_fine)
    crest_col = np.array([0.36, 0.29, 0.26], dtype=np.float32)[None, None, :]
    albedo = albedo * (1.0 - crest[..., None] * 0.50) + crest_col * (crest[..., None] * 0.50)

    # Tight, narrow volcanic-ember fissures ONLY in the deepest crevices (~10% coverage, zero red camo!)
    crack_field = 1.0 - np.abs(2.0 * pbr.gen_fbm(size, seed + 4, octaves=4, base_freq=7) - 1.0)
    fissure = _smoothstep_np(0.89, 0.975, crack_field) * _smoothstep_np(0.55, 0.18, ridge)
    ember_col = np.array([0.78, 0.16, 0.05], dtype=np.float32)[None, None, :]
    albedo = albedo * (1.0 - fissure[..., None] * 0.85) + ember_col * (fissure[..., None] * 0.85)

    bump = np.clip(0.26 + ridge * 0.58 + (n_fine - 0.5) * 0.16 - fissure * 0.34, 0.0, 1.0).astype(
        np.float32
    )
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), bump


def _gen_goon_muscle_maps(size: int = 256, seed: int = 313) -> tuple[np.ndarray, np.ndarray]:
    """Dark charred crimson-umber sinewy mutant muscle fibers for joints & under-armor."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_base = pbr.gen_fbm(size, seed, octaves=4, base_freq=5)
    n_fine = pbr.gen_fbm(size, seed + 1, octaves=3, base_freq=14)
    fibers = 0.5 + 0.5 * np.sin((xv * 14.0 + n_base * 2.2 + yv * 1.5) * 2.0 * math.pi)
    t = np.clip(fibers * 0.48 + n_base * 0.36 + n_fine * 0.16, 0.0, 1.0)

    c_lo = np.array([0.11, 0.075, 0.075], dtype=np.float32)[None, None, :]
    c_hi = np.array([0.28, 0.15, 0.13], dtype=np.float32)[None, None, :]
    albedo = c_lo + (c_hi - c_lo) * t[..., None]

    # Subtle glowing arterial ember veins in deep muscle folds
    vein = _smoothstep_np(0.89, 0.97, 1.0 - np.abs(2.0 * n_base - 1.0))
    vein_col = np.array([0.74, 0.13, 0.07], dtype=np.float32)[None, None, :]
    albedo = albedo * (1.0 - vein[..., None] * 0.65) + vein_col * (vein[..., None] * 0.65)

    bump = np.clip(0.32 + fibers * 0.44 + (n_fine - 0.5) * 0.20, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), bump


def _gen_crystal_maps(
    size: int = 256,
    seed: int = 317,
    *,
    is_crown: bool = False,
) -> tuple[np.ndarray, np.ndarray]:
    """Deep volcanic arterial-crimson to molten-orange-amber faceted crystal texture (high contrast!)."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_facet = pbr.gen_fbm(size, seed, octaves=4, base_freq=6)
    n_streaks = pbr.gen_fbm(size, seed + 1, octaves=3, base_freq=14)

    heat = np.clip(yv * 0.58 + n_facet * 0.42, 0.0, 1.0)
    ridge = 1.0 - np.abs(2.0 * n_streaks - 1.0)

    if is_crown:
        # Deep jagged obsidian-crimson root (#9A001F) -> arterial crimson (#EB1618) -> molten amber tips
        c_base = np.array([0.24, 0.02, 0.04], dtype=np.float32)[None, None, :]
        c_mid = np.array([0.78, 0.05, 0.09], dtype=np.float32)[None, None, :]
        c_tip = np.array([0.96, 0.24, 0.09], dtype=np.float32)[None, None, :]
    else:
        # Dark jagged obsidian-crimson shard (#180408 -> #9A001F -> #EB1618 glowing vein crests)
        c_base = np.array([0.10, 0.025, 0.04], dtype=np.float32)[None, None, :]
        c_mid = np.array([0.60, 0.01, 0.12], dtype=np.float32)[None, None, :]
        c_tip = np.array([0.92, 0.09, 0.10], dtype=np.float32)[None, None, :]

    albedo = c_base + (c_mid - c_base) * _smoothstep_np(0.20, 0.66, heat)[..., None]
    hot = _smoothstep_np(0.60, 0.94, heat * 0.68 + ridge * 0.38)[..., None]
    albedo = albedo * (1.0 - hot * 0.78) + c_tip * (hot * 0.78)

    # Dark volcanic obsidian glass striations for sharp crystalline depth
    vein_dark = _smoothstep_np(0.74, 0.92, (1.0 - n_streaks) * 0.68 + (1.0 - yv) * 0.48) * 0.58
    root_col = np.array([0.07, 0.015, 0.025], dtype=np.float32)[None, None, :]
    albedo = albedo * (1.0 - vein_dark[..., None]) + root_col * vein_dark[..., None]

    bump = np.clip(0.32 + ridge * 0.54 + (n_facet - 0.5) * 0.18, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), bump


# ---------------------------------------------------------------------------
# Deterministic Organic Noise & UV-Atlas Single-Mesh Bone Builder
# ---------------------------------------------------------------------------
#
# GoonBodyAtlas (512x512 2x2 POT UV atlas — Albedo + ORM + Normal + Emissive):
#   [  0:256,   0:256] -> "obsidian"  (charcoal volcanic carapace armor)
#   [  0:256, 256:512] -> "muscle"    (charred crimson-umber mutant flesh)
#   [256:512,   0:256] -> "claws"     (dark obsidian claws, fangs, foot sole)
#   [256:512, 256:512] -> "ember_pip" (emissive arterial-crimson body crystal pips)
#
# GoonCrystalGlow (256x128 2-tile POT Emissive PBR — Albedo + ORM + Normal + Emissive):
#   [  0:128,   0:128] -> "crown_crystal" (jagged glowing crimson-amber CrystalCrown)
#   [  0:128, 128:256] -> "eye_glow"      (blazing molten amber EyeL / EyeR)

_BODY_ATLAS_RECTS: dict[str, tuple[float, float, float, float]] = {
    "obsidian": (0.020, 0.020, 0.480, 0.480),
    "muscle": (0.520, 0.020, 0.980, 0.480),
    "claws": (0.040, 0.540, 0.460, 0.960),
    "ember_pip": (0.520, 0.520, 0.980, 0.980),
}

_CRYSTAL_ATLAS_RECTS: dict[str, tuple[float, float, float, float]] = {
    "crown_crystal": (0.025, 0.040, 0.475, 0.960),
    "eye_glow": (0.560, 0.080, 0.940, 0.920),
}


def _feather_bump_border(bump: np.ndarray, margin: int = 3) -> np.ndarray:
    """Blend outer border pixels of a height tile toward 0.5 to prevent Sobel edge bleed."""
    out = np.array(bump, dtype=np.float32, copy=True)
    h, w = out.shape
    for i in range(margin):
        alpha = float(i) / float(max(1, margin))
        out[i, :] = 0.5 + (out[i, :] - 0.5) * alpha
        out[h - 1 - i, :] = 0.5 + (out[h - 1 - i, :] - 0.5) * alpha
        out[:, i] = 0.5 + (out[:, i] - 0.5) * alpha
        out[:, w - 1 - i] = 0.5 + (out[:, w - 1 - i] - 0.5) * alpha
    return out


def _attach_emissive_map(
    mat: Any,
    tex_name: str,
    emissive_srgb: np.ndarray,
    *,
    strength: float,
    jpeg_quality: int = 74,
) -> None:
    """Attach an sRGB emissive texture + emission strength to a Principled BSDF material."""
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None or "Emission Color" not in bsdf.inputs:
        return
    emit_img = pbr.pack_numpy_texture(
        tex_name,
        emissive_srgb,
        jpeg_quality=jpeg_quality,
        colorspace="sRGB",
    )
    emit_node = nt.nodes.new("ShaderNodeTexImage")
    emit_node.image = emit_img
    emit_node.location = (-520, -600)
    nt.links.new(emit_node.outputs["Color"], bsdf.inputs["Emission Color"])
    if "Emission Strength" in bsdf.inputs:
        bsdf.inputs["Emission Strength"].default_value = float(strength)


def _apply_unit_uvs(tmp: bmesh.types.BMesh, *, smooth: bool) -> None:
    """Assign strictly [0..1]x[0..1] UVs to a closed primitive with zero wrap-seam spillover."""
    uv_layer = tmp.loops.layers.uv.verify()
    if len(tmp.verts) == 0 or len(tmp.faces) == 0:
        return

    zs = [v.co.z for v in tmp.verts]
    z_min = min(zs)
    z_max = max(zs)
    z_span = z_max - z_min

    if smooth and z_span > 0.03:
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


def organic_hash(x: float, y: float, z: float, seed: float = 0.0) -> float:
    v1 = math.sin(x * 13.7 + y * 9.3 + z * 11.1 + seed * 3.17)
    v2 = math.cos(x * 7.1 - y * 15.9 + z * 6.7 + seed * 5.41)
    v3 = math.sin((x + z) * 19.3 - y * 12.1 + seed * 1.93)
    return v1 * 0.48 + v2 * 0.34 + v3 * 0.18


class MultiMatBMesh:
    """Packs all primitives of an articulated bone into ONE single-material UV-atlas mesh."""

    def __init__(self, *, use_crystal_atlas: bool = False) -> None:
        self._use_crystal_atlas = use_crystal_atlas
        self._bm = bmesh.new()
        self._uv = self._bm.loops.layers.uv.verify()

    def merge_closed(self, tmp: bmesh.types.BMesh, mat: Any, *, smooth: bool = True) -> None:
        slot = str(mat)
        bmesh.ops.remove_doubles(tmp, verts=tmp.verts, dist=1e-4)
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)

        _apply_unit_uvs(tmp, smooth=smooth)
        tmp_uv = tmp.loops.layers.uv.verify()

        if self._use_crystal_atlas:
            u0, v0, u1, v1 = _CRYSTAL_ATLAS_RECTS.get(slot, _CRYSTAL_ATLAS_RECTS["crown_crystal"])
        else:
            u0, v0, u1, v1 = _BODY_ATLAS_RECTS.get(slot, _BODY_ATLAS_RECTS["obsidian"])

        du = u1 - u0
        dv = v1 - v0
        tmp.verts.index_update()
        vert_map = {v.index: self._bm.verts.new(v.co) for v in tmp.verts}
        for f in tmp.faces:
            try:
                nf = self._bm.faces.new([vert_map[v.index] for v in f.verts])
                nf.smooth = smooth
                for src_loop, dst_loop in zip(f.loops, nf.loops):
                    su, sv = src_loop[tmp_uv].uv
                    dst_loop[self._uv].uv = (u0 + su * du, v0 + sv * dv)
            except ValueError:
                pass
        tmp.free()

    def build_mesh(self, bpy: Any, mesh_name: str, mats: dict[str, Any]) -> Any:
        mesh = bpy.data.meshes.new(mesh_name)
        self._bm.to_mesh(mesh)
        self._bm.free()
        mat = mats["_crystal_mat"] if self._use_crystal_atlas else mats["_body_mat"]
        mesh.materials.append(mat)
        mesh.update()
        return mesh

    def build_object(
        self,
        bpy: Any,
        name: str,
        mats: dict[str, Any],
        *,
        location: tuple[float, float, float] = (0.0, 0.0, 0.0),
        parent: Any = None,
    ) -> Any:
        mesh = self.build_mesh(bpy, name, mats)
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        if parent is not None:
            obj.parent = parent
            obj.matrix_parent_inverse = Matrix.Identity(4)
        obj.location = Vector(location)
        return obj


# ---------------------------------------------------------------------------
# Organic Sculpting Primitives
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


def add_lofted_tube(
    builder: MultiMatBMesh,
    rings: list[tuple[Vector, float, float]],
    mat: Any,
    *,
    segments: int = 10,
    cap_start: bool = True,
    cap_end: bool = True,
    cap_dome_end: float = 0.0,
    smooth: bool = True,
    ref_hint: Vector = Vector((0.0, -1.0, 0.0)),
    profile_fn: Callable[[float, float, int], tuple[float, float]] | None = None,
    noise_amp: float = 0.0,
    noise_seed: float = 0.0,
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
        ring_verts: list[bmesh.types.BMVert] = []
        for s in range(segments):
            theta = (2.0 * math.pi * s) / segments
            mx, my = 1.0, 1.0
            if profile_fn is not None:
                mx, my = profile_fn(theta, t, r_idx)
            c = math.cos(theta)
            sn = math.sin(theta)
            pos = center + right * (c * rx * mx) + fwd * (sn * ry * my)
            if noise_amp > 0.0:
                n_val = organic_hash(pos.x * 3.0, pos.y * 3.0, pos.z * 3.0, noise_seed)
                radial = (right * c + fwd * sn).normalized()
                pos = pos + radial * (n_val * noise_amp)
            ring_verts.append(tmp.verts.new(pos))
        vert_rings.append(ring_verts)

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
        c0 = rings[0][0]
        apex = tmp.verts.new(c0)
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
                theta = (2.0 * math.pi * s) / segments
                pos = (
                    c1
                    + t1 * (cap_dome_end * 0.52)
                    + right1 * (math.cos(theta) * rx1 * 0.56)
                    + fwd1 * (math.sin(theta) * ry1 * 0.56)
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


def add_sculpted_plate(
    builder: MultiMatBMesh,
    center: tuple[float, float, float],
    scale: tuple[float, float, float],
    mat: Any,
    *,
    seg_u: int = 8,
    seg_v: int = 4,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    noise_amp: float = 0.08,
    noise_seed: float = 1.0,
    smooth: bool = True,
) -> None:
    """Budget-friendly sculpted armored carapace lobe/plate."""
    tmp = bmesh.new()
    rot_m = Euler(rot, "XYZ").to_matrix()
    ctr = Vector(center)
    sc = Vector(scale)

    def place(nx: float, ny: float, nz: float) -> bmesh.types.BMVert:
        n = organic_hash(nx * 2.4, ny * 2.4, nz * 2.4, noise_seed) if noise_amp > 0.0 else 0.0
        r = 1.0 + n * noise_amp
        p = Vector((nx * sc.x * r, ny * sc.y * r, nz * sc.z * r))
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


def add_crystal_shard(
    builder: MultiMatBMesh,
    base: tuple[float, float, float],
    direction: tuple[float, float, float],
    length: float,
    radius: float,
    mat: Any,
    *,
    sides: int = 4,
    seed: float = 0.0,
    mid_ratio: float = 0.38,
    taper_mid: float = 0.90,
) -> None:
    """Sharp faceted volcanic crystal shard/pip erupting from armored carapace."""
    d = Vector(direction).normalized()
    b_pos = Vector(base)
    alt = Vector((0.0, 0.0, 1.0)) if abs(d.z) < 0.85 else Vector((1.0, 0.0, 0.0))
    u = d.cross(alt).normalized()
    v = d.cross(u).normalized()

    tmp = bmesh.new()
    r_root: list[bmesh.types.BMVert] = []
    r_mid: list[bmesh.types.BMVert] = []
    for i in range(sides):
        ang = (2.0 * math.pi * i) / sides + seed * 0.65
        asym = 0.80 + 0.34 * abs(math.sin(ang * 2.1 + seed * 1.7))
        rad_dir = u * math.cos(ang) + v * math.sin(ang)
        r_root.append(tmp.verts.new(b_pos - d * (length * 0.18) + rad_dir * (radius * 0.92 * asym)))
        skew = u * (0.12 * radius * math.sin(seed * 3.1)) + v * (0.10 * radius * math.cos(seed * 2.3))
        r_mid.append(
            tmp.verts.new(
                b_pos + d * (length * mid_ratio) + rad_dir * (radius * taper_mid * asym) + skew
            )
        )

    tip_offset = u * (0.15 * radius * math.sin(seed * 4.1)) + v * (0.12 * radius * math.cos(seed * 1.9))
    tip = tmp.verts.new(b_pos + d * length + tip_offset)
    base_cap = tmp.verts.new(b_pos - d * (length * 0.24))

    for i in range(sides):
        ni = (i + 1) % sides
        tmp.faces.new((r_root[ni], r_root[i], base_cap))
        tmp.faces.new((r_root[i], r_root[ni], r_mid[ni], r_mid[i]))
        tmp.faces.new((r_mid[i], r_mid[ni], tip))

    builder.merge_closed(tmp, mat, smooth=False)


# ---------------------------------------------------------------------------
# Material Palette (Strictly 2 UV-Atlas PBR Materials: GoonBodyAtlas + GoonCrystalGlow)
# ---------------------------------------------------------------------------


def build_goon_palette(_bpy: Any) -> dict[str, Any]:
    obs_a, obs_b = _gen_goon_obsidian_carapace_maps(size=256, seed=307)
    mus_a, mus_b = _gen_goon_muscle_maps(size=256, seed=313)
    pip_a, pip_b = _gen_crystal_maps(size=256, seed=317, is_crown=False)
    crn_a, crn_b = _gen_crystal_maps(size=128, seed=331, is_crown=True)

    # 1. GoonBodyAtlas (512x512 2x2 UV atlas for obsidian, muscle, claws, and emissive body ember_pips)
    body_albedo = np.zeros((512, 512, 3), dtype=np.float32)
    body_rough = np.full((512, 512), 0.35, dtype=np.float32)
    body_metal = np.zeros((512, 512), dtype=np.float32)
    body_bump = np.full((512, 512), 0.5, dtype=np.float32)
    body_emit = np.zeros((512, 512, 3), dtype=np.float32)

    # Bottom-left: obsidian carapace
    body_albedo[0:256, 0:256, :] = obs_a
    body_rough[0:256, 0:256] = 0.26
    body_metal[0:256, 0:256] = 0.20
    body_bump[0:256, 0:256] = _feather_bump_border(obs_b, margin=3)

    # Bottom-right: muscular under-flesh
    body_albedo[0:256, 256:512, :] = mus_a
    body_rough[0:256, 256:512] = 0.46
    body_metal[0:256, 256:512] = 0.06
    body_bump[0:256, 256:512] = _feather_bump_border(mus_b, margin=3)

    # Top-left: obsidian claws / fangs / foot sole
    body_albedo[256:512, 0:256, :] = np.array(hex_srgb("#3B3230"), dtype=np.float32)[None, None, :]
    body_rough[256:512, 0:256] = 0.30
    body_metal[256:512, 0:256] = 0.36

    # Top-right: glowing crimson ember crystal pips
    body_albedo[256:512, 256:512, :] = pip_a
    body_rough[256:512, 256:512] = 0.16
    body_metal[256:512, 256:512] = 0.14
    body_bump[256:512, 256:512] = _feather_bump_border(pip_b, margin=3)
    pip_heat = np.clip(0.84 + 0.16 * pip_a[:, :, 0:1], 0.0, 1.0)
    body_emit[256:512, 256:512, :] = np.clip(
        np.array([0.80, 0.07, 0.10], dtype=np.float32)[None, None, :] * pip_heat,
        0.0,
        1.0,
    )

    body_mat = pbr.make_pbr_textured_material(
        "GoonBodyAtlas",
        body_albedo,
        roughness_map=body_rough,
        metallic=body_metal,
        bump_map=body_bump,
        bump_strength=0.42,
        jpeg_quality=76,
    )
    _attach_emissive_map(body_mat, "GoonBodyAtlas_emit", body_emit, strength=1.10, jpeg_quality=72)

    # 2. GoonCrystalGlow (256x128 2-tile emissive PBR for CrystalCrown + EyeL/EyeR)
    crys_albedo = np.zeros((128, 256, 3), dtype=np.float32)
    crys_rough = np.full((128, 256), 0.12, dtype=np.float32)
    crys_metal = np.zeros((128, 256), dtype=np.float32)
    crys_bump = np.full((128, 256), 0.5, dtype=np.float32)
    crys_emit = np.zeros((128, 256, 3), dtype=np.float32)

    # Left half [0:128, 0:128]: fiery arterial-crimson CrystalCrown
    crys_albedo[:, 0:128, :] = crn_a
    crys_rough[:, 0:128] = 0.12
    crys_metal[:, 0:128] = 0.10
    crys_bump[:, 0:128] = _feather_bump_border(crn_b, margin=3)
    crn_heat = np.clip(0.82 + 0.24 * crn_a[:, :, 0:1], 0.0, 1.0)
    # Encoded for Emission Strength = 6.5 so crown glows at ~1.45 effective linear radiance
    crys_emit[:, 0:128, :] = np.clip(
        np.array([0.49, 0.045, 0.045], dtype=np.float32)[None, None, :] * crn_heat,
        0.0,
        1.0,
    )

    # Right half [0:128, 128:256]: blazing molten amber EyeL / EyeR
    crys_albedo[:, 128:256, :] = np.array(hex_srgb("#FFAA18"), dtype=np.float32)[None, None, :]
    crys_rough[:, 128:256] = 0.10
    crys_metal[:, 128:256] = 0.0
    crys_emit[:, 128:256, :] = np.array(hex_srgb("#FF6E08"), dtype=np.float32)[None, None, :]

    crystal_mat = pbr.make_pbr_textured_material(
        "GoonCrystalGlow",
        crys_albedo,
        roughness_map=crys_rough,
        metallic=crys_metal,
        bump_map=crys_bump,
        bump_strength=0.38,
        jpeg_quality=76,
    )
    _attach_emissive_map(crystal_mat, "GoonCrystalGlow_emit", crys_emit, strength=6.5, jpeg_quality=74)

    return {
        "_body_mat": body_mat,
        "_crystal_mat": crystal_mat,
        "obsidian": "obsidian",
        "muscle": "muscle",
        "claws": "claws",
        "ember_pip": "ember_pip",
        "crown_crystal": "crown_crystal",
        "eye_glow": "eye_glow",
    }


# ---------------------------------------------------------------------------
# Articulated Body Part Builders
# ---------------------------------------------------------------------------


def build_torso(bpy: Any, body_pivot: Any, mats: dict[str, Any]) -> Any:
    """Predatory hunched broad-shouldered obsidian carapace torso densely studded with ember pips."""
    tb = MultiMatBMesh()

    # Hunched forward gorilla-brute muscular trunk (pelvis -> solid waist -> massive forward-leaning chest)
    torso_rings: list[tuple[Vector, float, float]] = [
        (Vector((0.0, 0.03, -0.07)), 0.255, 0.195),
        (Vector((0.0, 0.01, 0.10)), 0.235, 0.185),
        (Vector((0.0, -0.03, 0.28)), 0.295, 0.220),
        (Vector((0.0, -0.08, 0.48)), 0.395, 0.255),
        (Vector((0.0, -0.11, 0.65)), 0.380, 0.235),
        (Vector((0.0, -0.10, 0.77)), 0.240, 0.175),
    ]

    def torso_profile(theta: float, t: float, _idx: int) -> tuple[float, float]:
        c = math.cos(theta)
        s = math.sin(theta)
        lat = 1.0 + 0.14 * (c * c) * max(0.0, t - 0.22)
        pec = 1.0 + 0.12 * max(0.0, s) * math.exp(-((t - 0.68) / 0.24) ** 2)
        hunch = 1.0 + 0.16 * max(0.0, -s) * (0.35 + 0.65 * t)
        return (lat, pec * hunch)

    add_lofted_tube(
        tb,
        torso_rings,
        mats["muscle"],
        segments=10,
        cap_start=True,
        cap_end=True,
        smooth=True,
        profile_fn=torso_profile,
        noise_amp=0.012,
        noise_seed=17.0,
    )

    # Heavy overlapping sculpted obsidian carapace armor plates across chest, traps, ribs & back
    for side in (-1.0, 1.0):
        # Armored pectoral shelf plate
        add_sculpted_plate(
            tb,
            (side * 0.165, -0.245, 0.49),
            (0.178, 0.102, 0.142),
            mats["obsidian"],
            seg_u=7,
            seg_v=4,
            rot=(0.18, side * -0.18, side * 0.28),
            noise_amp=0.11,
            noise_seed=21.0 + side,
        )
        # Massive hunched trapezius / collar-ridge carapace (eliminates neck gap, Panel 4 bulk!)
        add_sculpted_plate(
            tb,
            (side * 0.245, -0.055, 0.68),
            (0.215, 0.200, 0.155),
            mats["obsidian"],
            seg_u=7,
            seg_v=4,
            rot=(0.24, side * -0.34, side * 0.16),
            noise_amp=0.12,
            noise_seed=25.0 + side,
        )
        # Heavy dorsal scapula carapace hump
        add_sculpted_plate(
            tb,
            (side * 0.170, 0.145, 0.56),
            (0.185, 0.135, 0.185),
            mats["obsidian"],
            seg_u=6,
            seg_v=4,
            rot=(-0.22, side * 0.18, side * -0.18),
            noise_amp=0.11,
            noise_seed=29.0 + side,
        )
        # Armored oblique & flank plates
        add_sculpted_plate(
            tb,
            (side * 0.235, -0.09, 0.27),
            (0.112, 0.138, 0.128),
            mats["obsidian"],
            seg_u=6,
            seg_v=3,
            rot=(0.08, side * -0.12, side * 0.20),
            noise_amp=0.09,
            noise_seed=33.0 + side,
        )
        # Overlapping obsidian hip-fauld armor bridging waist smoothly into thighs
        add_sculpted_plate(
            tb,
            (side * 0.185, 0.00, -0.04),
            (0.145, 0.168, 0.118),
            mats["obsidian"],
            seg_u=6,
            seg_v=3,
            rot=(0.05, side * -0.18, 0.0),
            noise_amp=0.09,
            noise_seed=37.0 + side,
        )

    # Segmented armored abdominal & rib-guard plates
    for row_idx, (az, ay, aw, ah) in enumerate(
        [
            (0.32, -0.225, 0.162, 0.076),
            (0.19, -0.205, 0.152, 0.072),
            (0.06, -0.185, 0.156, 0.074),
        ]
    ):
        add_sculpted_plate(
            tb,
            (0.0, ay, az),
            (aw, 0.072, ah),
            mats["obsidian"],
            seg_u=6,
            seg_v=3,
            noise_amp=0.09,
            noise_seed=40.0 + row_idx,
        )

    # Heavy rear dorsal hunch ridge & pelvic armor plate
    add_sculpted_plate(
        tb,
        (0.0, 0.13, 0.66),
        (0.19, 0.14, 0.15),
        mats["obsidian"],
        seg_u=6,
        seg_v=3,
        noise_amp=0.11,
        noise_seed=44.0,
    )
    add_sculpted_plate(
        tb,
        (0.0, 0.01, -0.04),
        (0.275, 0.205, 0.125),
        mats["obsidian"],
        seg_u=7,
        seg_v=3,
        noise_amp=0.09,
        noise_seed=45.0,
    )

    # Dense swept directional fiery ember crystal pips across shoulders, traps, pecs & back
    # (Tightly clustered & swept upward/back like Panel 4's volcanic-ember shoulder ridge!)
    shoulder_pips: list[tuple[tuple[float, float, float], tuple[float, float, float], float, float]] = [
        # Swept shoulder/trapezius volcanic crest (dense layered cluster!)
        ((0.16, -0.07, 0.77), (0.28, 0.12, 0.95), 0.155, 0.036),
        ((0.24, -0.06, 0.76), (0.45, 0.14, 0.88), 0.170, 0.038),
        ((0.32, -0.04, 0.72), (0.60, 0.16, 0.78), 0.175, 0.038),
        ((0.38, 0.00, 0.66), (0.72, 0.20, 0.66), 0.165, 0.036),
        ((0.20, 0.04, 0.78), (0.34, 0.34, 0.88), 0.155, 0.035),
        ((0.29, 0.06, 0.74), (0.52, 0.36, 0.77), 0.165, 0.036),
        ((0.36, 0.08, 0.66), (0.66, 0.38, 0.64), 0.150, 0.033),
        # Upper chest & collarbone ember pips (angled forward-upward like Panel 4!)
        ((0.22, -0.25, 0.58), (0.40, -0.70, 0.58), 0.110, 0.028),
        ((0.12, -0.28, 0.53), (0.20, -0.80, 0.56), 0.095, 0.025),
        ((0.29, -0.20, 0.52), (0.62, -0.58, 0.52), 0.115, 0.028),
        ((0.17, -0.28, 0.43), (0.30, -0.84, 0.44), 0.088, 0.024),
        # Dorsal back-plate ember crystal spurs
        ((0.19, 0.21, 0.61), (0.36, 0.70, 0.62), 0.145, 0.032),
        ((0.14, 0.23, 0.46), (0.26, 0.80, 0.52), 0.125, 0.028),
    ]
    for side in (-1.0, 1.0):
        for idx, (pos, direc, length, rad) in enumerate(shoulder_pips):
            s_pos = (pos[0] * side, pos[1], pos[2])
            s_dir = (direc[0] * side, direc[1], direc[2])
            var = 1.0 + (0.08 if side > 0 else -0.06) * math.sin(idx * 2.1)
            add_crystal_shard(
                tb,
                s_pos,
                s_dir,
                length * var,
                rad,
                mats["ember_pip"],
                sides=4,
                seed=60.0 + idx * 3.7 + (11.0 if side > 0 else 0.0),
            )

    # Central dorsal spine crystal ridge (4 jagged volcanic spikes sweeping up the hunch)
    for idx, (sz, sy, slen) in enumerate(
        [(0.74, 0.14, 0.16), (0.62, 0.20, 0.165), (0.48, 0.21, 0.145), (0.34, 0.19, 0.115)]
    ):
        add_crystal_shard(
            tb,
            (0.0, sy, sz),
            (0.0, 0.62, 0.78),
            slen,
            0.034,
            mats["ember_pip"],
            sides=4,
            seed=92.0 + idx * 4.3,
        )

    return tb.build_object(bpy, "Torso", mats, location=(0.0, 0.0, 0.0), parent=body_pivot)


def build_head_and_crown(
    bpy: Any,
    body_pivot: Any,
    head_pivot_local: tuple[float, float, float],
    mats: dict[str, Any],
) -> tuple[Any, Any, Any, Any]:
    """Build armored obsidian brute head + towering blazing CrystalCrown child + molten eyes."""
    hb = MultiMatBMesh()

    # Thick armored muscular bull-neck buried deep into the hunched traps
    neck_rings: list[tuple[Vector, float, float]] = [
        (Vector((0.0, 0.04, -0.09)), 0.155, 0.145),
        (Vector((0.0, 0.01, 0.01)), 0.130, 0.125),
        (Vector((0.0, -0.01, 0.10)), 0.122, 0.122),
    ]
    add_lofted_tube(
        hb,
        neck_rings,
        mats["obsidian"],
        segments=7,
        cap_start=True,
        cap_end=True,
        smooth=True,
        noise_amp=0.008,
        noise_seed=101.0,
    )

    # Armored obsidian cranium & ferocious heavy angular brow
    add_sculpted_plate(
        hb,
        (0.0, -0.015, 0.158),
        (0.132, 0.152, 0.140),
        mats["obsidian"],
        seg_u=9,
        seg_v=5,
        noise_amp=0.11,
        noise_seed=105.0,
    )
    for side in (-1.0, 1.0):
        # Heavy angular overhanging brow plates
        add_sculpted_plate(
            hb,
            (side * 0.058, -0.122, 0.192),
            (0.068, 0.054, 0.040),
            mats["obsidian"],
            seg_u=5,
            seg_v=3,
            rot=(0.26, side * -0.22, side * 0.18),
            noise_amp=0.08,
            noise_seed=110.0 + side,
        )
        # Armored cheekbone ridges
        add_sculpted_plate(
            hb,
            (side * 0.082, -0.086, 0.120),
            (0.052, 0.062, 0.048),
            mats["obsidian"],
            seg_u=5,
            seg_v=3,
            rot=(0.08, side * 0.16, side * 0.28),
            noise_amp=0.08,
            noise_seed=114.0 + side,
        )

    # Brutish open roaring obsidian lower jaw
    jaw_rings: list[tuple[Vector, float, float]] = [
        (Vector((-0.086, -0.036, 0.122)), 0.028, 0.034),
        (Vector((-0.058, -0.114, 0.052)), 0.030, 0.032),
        (Vector((0.0, -0.148, 0.036)), 0.038, 0.034),
        (Vector((0.058, -0.114, 0.052)), 0.030, 0.032),
        (Vector((0.086, -0.036, 0.122)), 0.028, 0.034),
    ]
    add_lofted_tube(
        hb,
        jaw_rings,
        mats["obsidian"],
        segments=5,
        cap_start=True,
        cap_end=True,
        smooth=True,
        ref_hint=Vector((0.0, 0.0, 1.0)),
    )

    # Inner dark crimson roar cavity
    add_sculpted_plate(
        hb,
        (0.0, -0.098, 0.086),
        (0.058, 0.054, 0.048),
        mats["muscle"],
        seg_u=5,
        seg_v=3,
        noise_amp=0.06,
        noise_seed=118.0,
    )

    # Jagged fangs along upper & lower roaring jaws
    for idx_t, tx in enumerate((-0.038, -0.013, 0.013, 0.038)):
        add_crystal_shard(
            hb,
            (tx, -0.132 + abs(tx) * 0.4, 0.106),
            (0.0, -0.18, -1.0),
            0.028,
            0.0085,
            mats["claws"],
            sides=3,
            seed=120.0 + idx_t,
        )
        add_crystal_shard(
            hb,
            (tx * 0.85, -0.130 + abs(tx) * 0.4, 0.050),
            (0.0, -0.22, 1.0),
            0.024,
            0.0075,
            mats["claws"],
            sides=3,
            seed=130.0 + idx_t,
        )

    head_obj = hb.build_object(
        bpy, "Head", mats, location=head_pivot_local, parent=body_pivot
    )

    # Blazing Molten Amber Eyes sharing 1 single GoonEyeMesh datablock (batches EyeL+EyeR into 1 draw!)
    eb = MultiMatBMesh(use_crystal_atlas=True)
    add_sculpted_plate(
        eb,
        (0.0, 0.0, 0.0),
        (0.026, 0.022, 0.019),
        mats["eye_glow"],
        seg_u=6,
        seg_v=4,
        noise_amp=0.0,
        smooth=True,
    )
    eye_mesh = eb.build_mesh(bpy, "GoonEyeMesh", mats)

    def make_eye(name: str, pos: tuple[float, float, float]) -> Any:
        eye_obj = bpy.data.objects.new(name, eye_mesh)
        bpy.context.scene.collection.objects.link(eye_obj)
        eye_obj.parent = head_obj
        eye_obj.matrix_parent_inverse = Matrix.Identity(4)
        eye_obj.location = Vector(pos)
        return eye_obj

    eye_l = make_eye("EyeL", (-0.050, -0.136, 0.158))
    eye_r = make_eye("EyeR", (0.050, -0.136, 0.158))

    # Signature Towering Jagged Glowing Crimson-Amber CrystalCrown (Weak Spot child of Head!)
    # Matches Panel 4: fierce flame-crest volcanic crystal spires sweeping up & slightly back!
    cb = MultiMatBMesh(use_crystal_atlas=True)
    add_sculpted_plate(
        cb,
        (0.0, 0.005, 0.035),
        (0.125, 0.135, 0.072),
        mats["crown_crystal"],
        seg_u=7,
        seg_v=4,
        noise_amp=0.14,
        noise_seed=140.0,
        smooth=False,
    )

    # 15 jagged volcanic crystal spires (tallest reaches world z = 1.00 + 0.68 + 0.16 + 0.51 = 2.35m!)
    crown_spires: list[tuple[tuple[float, float, float], tuple[float, float, float], float, float]] = [
        # Towering central apex flame-spires
        ((0.00, 0.01, 0.05), (0.01, 0.12, 0.99), 0.46, 0.050),
        ((-0.036, -0.022, 0.05), (-0.08, 0.04, 0.99), 0.41, 0.044),
        ((0.038, -0.016, 0.05), (0.10, 0.06, 0.99), 0.40, 0.044),
        ((0.00, 0.055, 0.04), (0.00, 0.26, 0.96), 0.39, 0.045),
        ((-0.028, 0.046, 0.04), (-0.12, 0.22, 0.97), 0.36, 0.040),
        ((0.030, 0.048, 0.04), (0.14, 0.24, 0.96), 0.35, 0.040),
        # Swept mid-ring crest spires
        ((-0.078, -0.048, 0.03), (-0.24, -0.06, 0.96), 0.32, 0.038),
        ((0.080, -0.044, 0.03), (0.26, -0.04, 0.96), 0.31, 0.038),
        ((-0.088, 0.026, 0.03), (-0.30, 0.18, 0.93), 0.32, 0.038),
        ((0.088, 0.030, 0.03), (0.31, 0.20, 0.93), 0.33, 0.038),
        ((-0.052, 0.086, 0.02), (-0.18, 0.40, 0.90), 0.29, 0.036),
        ((0.054, 0.088, 0.02), (0.20, 0.42, 0.89), 0.28, 0.036),
        # Forward brow-horn spikes & temple spurs
        ((0.00, -0.092, 0.02), (0.00, -0.28, 0.96), 0.27, 0.034),
        ((-0.102, -0.012, 0.00), (-0.46, -0.04, 0.88), 0.23, 0.032),
        ((0.102, -0.010, 0.00), (0.46, -0.02, 0.88), 0.23, 0.032),
    ]
    for idx, (pos, direc, length, rad) in enumerate(crown_spires):
        add_crystal_shard(
            cb,
            pos,
            direc,
            length,
            rad,
            mats["crown_crystal"],
            sides=4,
            seed=150.0 + idx * 3.1,
            mid_ratio=0.36,
            taper_mid=0.86,
        )

    crown_obj = cb.build_object(
        bpy, "CrystalCrown", mats, location=(0.0, 0.01, 0.16), parent=head_obj
    )
    return head_obj, crown_obj, eye_l, eye_r


def build_arm(
    bpy: Any,
    name: str,
    side: float,
    body_pivot: Any,
    shoulder_pivot: tuple[float, float, float],
    mats: dict[str, Any],
) -> Any:
    """Massive hunched obsidian-armored gorilla brute arm with swept shoulder & gauntlet crystal spikes."""
    ab = MultiMatBMesh()

    # Intimidating forward-bent athletic brute arm posture (ready to smash!)
    arm_rings: list[tuple[Vector, float, float]] = [
        (Vector((side * -0.05, 0.02, 0.03)), 0.135, 0.135),
        (Vector((side * 0.07, -0.01, -0.04)), 0.148, 0.142),
        (Vector((side * 0.16, 0.04, -0.25)), 0.120, 0.118),
        (Vector((side * 0.19, 0.06, -0.43)), 0.118, 0.120),
        (Vector((side * 0.16, -0.10, -0.64)), 0.138, 0.134),
        (Vector((side * 0.12, -0.26, -0.80)), 0.104, 0.100),
    ]
    add_lofted_tube(
        ab,
        arm_rings,
        mats["muscle"],
        segments=8,
        cap_start=True,
        cap_end=True,
        smooth=True,
        noise_amp=0.008,
        noise_seed=200.0 + side * 7.0,
    )

    # Massive obsidian pauldron / deltoid carapace shell
    add_sculpted_plate(
        ab,
        (side * 0.07, 0.00, 0.03),
        (0.185, 0.178, 0.160),
        mats["obsidian"],
        seg_u=7,
        seg_v=4,
        rot=(0.12, side * 0.28, 0.0),
        noise_amp=0.12,
        noise_seed=210.0 + side,
    )
    # Armored bicep plate
    add_sculpted_plate(
        ab,
        (side * 0.17, 0.03, -0.24),
        (0.124, 0.128, 0.155),
        mats["obsidian"],
        seg_u=6,
        seg_v=4,
        noise_amp=0.10,
        noise_seed=215.0 + side,
    )
    # Oversized gauntlet-like armored obsidian forearm carapace
    add_sculpted_plate(
        ab,
        (side * 0.17, -0.10, -0.62),
        (0.144, 0.150, 0.225),
        mats["obsidian"],
        seg_u=7,
        seg_v=4,
        rot=(-0.60, side * -0.10, 0.0),
        noise_amp=0.12,
        noise_seed=220.0 + side,
    )

    # Swept directional glowing ember crystal spikes across pauldron & outer forearm gauntlet!
    # (Angled upward/back along the musculature like Panel 4, not straight sideways!)
    arm_pips: list[tuple[tuple[float, float, float], tuple[float, float, float], float, float]] = [
        # Dense pauldron shoulder crest spikes
        ((side * 0.11, -0.02, 0.14), (side * 0.52, 0.14, 0.84), 0.18, 0.038),
        ((side * 0.18, 0.02, 0.08), (side * 0.68, 0.22, 0.70), 0.175, 0.037),
        ((side * 0.21, 0.06, -0.01), (side * 0.78, 0.30, 0.55), 0.155, 0.034),
        ((side * 0.18, -0.09, 0.04), (side * 0.68, -0.34, 0.65), 0.145, 0.032),
        ((side * 0.12, -0.11, 0.09), (side * 0.48, -0.44, 0.76), 0.135, 0.030),
        # Outer bicep & elbow spurs (swept back-upward)
        ((side * 0.24, 0.05, -0.22), (side * 0.76, 0.34, 0.55), 0.135, 0.029),
        ((side * 0.25, 0.12, -0.42), (side * 0.64, 0.66, 0.39), 0.155, 0.032),
        # Forearm gauntlet crystal crest (highly visible during slam windup!)
        ((side * 0.24, -0.02, -0.54), (side * 0.74, 0.22, 0.64), 0.160, 0.033),
        ((side * 0.23, -0.12, -0.66), (side * 0.72, 0.08, 0.69), 0.150, 0.031),
        ((side * 0.20, -0.22, -0.75), (side * 0.68, -0.16, 0.71), 0.130, 0.028),
    ]
    for idx, (pos, direc, length, rad) in enumerate(arm_pips):
        add_crystal_shard(
            ab,
            pos,
            direc,
            length,
            rad,
            mats["ember_pip"],
            sides=4,
            seed=230.0 + idx * 2.9 + (5.0 if side > 0 else 0.0),
        )

    # Heavy brute armored fist + 4 curling obsidian claws
    hand_ctr = Vector((side * 0.10, -0.30, -0.86))
    add_sculpted_plate(
        ab,
        tuple(hand_ctr),
        (0.095, 0.104, 0.092),
        mats["obsidian"],
        seg_u=6,
        seg_v=3,
        noise_amp=0.09,
        noise_seed=260.0 + side,
    )
    for f_idx, f_off in enumerate((-0.048, -0.016, 0.016, 0.048)):
        c_base = (
            hand_ctr.x + side * 0.012 + f_off * 0.58,
            hand_ctr.y - 0.062 + abs(f_off) * 0.26,
            hand_ctr.z - 0.048,
        )
        c_dir = (-side * 0.24, -0.50, -0.83)
        add_crystal_shard(
            ab,
            c_base,
            c_dir,
            0.098,
            0.019,
            mats["claws"],
            sides=4,
            seed=270.0 + f_idx,
        )

    return ab.build_object(bpy, name, mats, location=shoulder_pivot, parent=body_pivot)


def build_leg(
    bpy: Any,
    name: str,
    side: float,
    hip_pivot: tuple[float, float, float],
    mats: dict[str, Any],
) -> Any:
    """Thick armored brute leg in athletic power stance grounded dead-flat at world z = 0.0."""
    lb = MultiMatBMesh()
    hip_z = hip_pivot[2]
    sole_z = -hip_z  # world z = 0.0
    sole_top_z = sole_z + 0.068

    # Muscular brute leg column with powerful slightly-bent athletic stance
    x_knee = side * 0.065
    x_foot = side * 0.088
    leg_rings: list[tuple[Vector, float, float]] = [
        (Vector((0.0, 0.01, 0.06)), 0.155, 0.155),
        (Vector((x_knee * 0.55, -0.04, -0.22)), 0.148, 0.150),
        (Vector((x_knee, -0.10, -0.45)), 0.124, 0.128),
        (Vector((x_foot * 0.92, 0.01, -0.71)), 0.120, 0.124),
        (Vector((x_foot, 0.00, sole_top_z + 0.04)), 0.102, 0.108),
    ]
    add_lofted_tube(
        lb,
        leg_rings,
        mats["muscle"],
        segments=8,
        cap_start=True,
        cap_end=True,
        smooth=True,
        noise_amp=0.008,
        noise_seed=300.0 + side * 5.0,
    )

    # Armored thigh plate, heavy angular knee guard, and shin greave
    add_sculpted_plate(
        lb,
        (x_knee * 0.65, -0.045, -0.22),
        (0.148, 0.156, 0.185),
        mats["obsidian"],
        seg_u=6,
        seg_v=4,
        noise_amp=0.10,
        noise_seed=310.0 + side,
    )
    add_sculpted_plate(
        lb,
        (x_knee, -0.145, -0.45),
        (0.104, 0.094, 0.104),
        mats["obsidian"],
        seg_u=6,
        seg_v=3,
        noise_amp=0.09,
        noise_seed=314.0 + side,
    )
    add_sculpted_plate(
        lb,
        (x_foot * 0.92, 0.00, -0.71),
        (0.122, 0.130, 0.170),
        mats["obsidian"],
        seg_u=6,
        seg_v=4,
        noise_amp=0.10,
        noise_seed=318.0 + side,
    )

    # Glowing ember crystal knee & outer thigh spurs
    add_crystal_shard(
        lb,
        (x_knee + side * 0.04, -0.17, -0.42),
        (side * 0.34, -0.76, 0.55),
        0.115,
        0.025,
        mats["ember_pip"],
        sides=4,
        seed=325.0 + side,
    )
    add_crystal_shard(
        lb,
        (x_knee * 0.7 + side * 0.12, -0.03, -0.21),
        (side * 0.78, -0.14, 0.61),
        0.125,
        0.027,
        mats["ember_pip"],
        sides=4,
        seed=330.0 + side,
    )

    # Heavy armored brute foot sitting DEAD FLAT at local z = sole_z (world z = 0.0!)
    foot_w = 0.130
    foot_fwd = 0.25
    heel_y = 0.108
    vamp_rings: list[tuple[Vector, float, float]] = [
        (Vector((x_foot, heel_y, sole_top_z + 0.034)), foot_w * 0.86, 0.062),
        (Vector((x_foot, 0.00, sole_top_z + 0.046)), foot_w * 0.98, 0.072),
        (Vector((x_foot, -foot_fwd * 0.56, sole_top_z + 0.024)), foot_w * 1.05, 0.054),
        (Vector((x_foot, -foot_fwd, sole_top_z - 0.005)), foot_w * 0.68, 0.026),
    ]
    add_lofted_tube(
        lb,
        vamp_rings,
        mats["obsidian"],
        segments=7,
        cap_start=True,
        cap_end=True,
        cap_dome_end=0.022,
        smooth=True,
        ref_hint=Vector((0.0, 0.0, 1.0)),
    )

    # Flat grounded obsidian footpad slab (exact world z = 0.00)
    sole_pts_xy = [
        (x_foot - foot_w * 0.78, heel_y + 0.015),
        (x_foot + foot_w * 0.78, heel_y + 0.015),
        (x_foot + foot_w * 1.08, -foot_fwd * 0.48),
        (x_foot + foot_w * 0.90, -foot_fwd * 0.98),
        (x_foot, -foot_fwd * 1.12),
        (x_foot - foot_w * 0.90, -foot_fwd * 0.98),
        (x_foot - foot_w * 1.08, -foot_fwd * 0.48),
    ]
    tmp_s = bmesh.new()
    bot_v = [tmp_s.verts.new((px, py, sole_z)) for px, py in sole_pts_xy]
    top_v = [tmp_s.verts.new((px * 0.98 + x_foot * 0.02, py * 0.98, sole_top_z)) for px, py in sole_pts_xy]
    n_p = len(sole_pts_xy)
    bc = tmp_s.verts.new((x_foot, -foot_fwd * 0.32, sole_z))
    tc = tmp_s.verts.new((x_foot, -foot_fwd * 0.32, sole_top_z))
    for i in range(n_p):
        ni = (i + 1) % n_p
        tmp_s.faces.new((bot_v[ni], bot_v[i], bc))
        tmp_s.faces.new((top_v[i], top_v[ni], tc))
        tmp_s.faces.new((bot_v[i], bot_v[ni], top_v[ni], top_v[i]))
    lb.merge_closed(tmp_s, mats["claws"], smooth=False)

    return lb.build_object(bpy, name, mats, location=hip_pivot, parent=None)


# ---------------------------------------------------------------------------
# Entrypoint: build_model(bpy, params)
# ---------------------------------------------------------------------------


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "zombie-goon"))
    if variant != "zombie-goon":
        raise ValueError(f"Unsupported zombie_goon variant: {variant}")

    mats = build_goon_palette(bpy)

    hip_z = 1.00
    hip_x = 0.180

    # Root Empty: BodyPivot (all upper-body parts articulate cleanly around waist/hips)
    body_pivot = bpy.data.objects.new("BodyPivot", None)
    bpy.context.scene.collection.objects.link(body_pivot)
    body_pivot.location = Vector((0.0, 0.0, hip_z))

    build_torso(bpy, body_pivot, mats)
    build_head_and_crown(bpy, body_pivot, (0.0, -0.14, 0.68), mats)
    build_arm(bpy, "ArmL", -1.0, body_pivot, (-0.39, -0.06, 0.56), mats)
    build_arm(bpy, "ArmR", 1.0, body_pivot, (0.39, -0.06, 0.56), mats)

    build_leg(bpy, "LegL", -1.0, (-hip_x, 0.02, hip_z), mats)
    build_leg(bpy, "LegR", 1.0, (hip_x, 0.02, hip_z), mats)
