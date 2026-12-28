"""High-craft sculpted UV-Atlas PBR Blender generator for Sludge Squad Wave 2 Special Infected.

Produces 3 unmistakable, twilight-readable special infected characters facing -Y
(+X right, +Z up), boot soles grounded dead-flat at z = 0.0 (`pivot: "bottom-center"`),
using smooth organic sculpting with deterministic hard-edge splitting (`bmesh.ops.split_edges`),
a 512x512 POT full PBR Albedo + ORM (per-pixel Roughness & Metallic) + Tangent-Space Normal
atlas (`<= 2` Principled BSDF materials, `<= 8` meshes per model), and the exact 7-node
articulated hierarchy compatible with `entities3d.ts` `findModelNode()`:
(`BodyPivot` -> `Torso`, `Head`, `ArmL`, `ArmR`; root `LegL`, `LegR`) plus exact named
weak-spot / emissive child nodes:

  - `zombie-skunk` (1.82 m):
      Anatomical hunched bulky infected wearing a creased, tattered weathered yellow
      bio-hazmat suit (`#B89A28`, cloth-fold normal map, matte fabric roughness),
      sculpted hooded shoulders, M40-style ribbed respirator gas mask with dual filter
      canisters & cracked glowing goggles, clawed chemical gloves, mud-caked heavy
      chemical boots, ruptured ribcage tear, and a riveted pressurized cylindrical
      dorsal bio-tank assembly (`SkunkTank` child under `Torso`) with steel mounting
      straps, pressure gauge, hoses, and glowing toxic-green/amber glass sight tubes.

  - `zombie-snare` (1.92 m):
      Gaunt, sinewy ribcage-exposed infected with hunched spinal vertebrae, sculpted
      fanged skull & root crown, elongated sinewy arms ending in curved hooked root-claws,
      organically sweeping multi-strand twisted charred-bark/obsidian tendrils coiling
      around torso & shoulders, and pulsing crimson-violet bioluminescent vines
      (`SnareVines` child under `Torso`, `SnareEyes` child under `Head`).

  - `zombie-stalker` (1.62 m):
      Predatory lean crouched hunter with sculpted musculature, multi-layered draped
      tattered ghillie hood & curved folded torn coat strips (real wavy mesh ribbons,
      zero boxes!), jagged obsidian shoulder carapace & forearm hunter blades, sculpted
      bony skull-mask jaw, and recessed glowing crimson tactical optic eye
      (`StalkerEye` child under `Head`).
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
# Color, Material & Procedural Micro-Tile PBR Helpers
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
    m = min(margin, h // 4, w // 4)
    for i in range(m):
        alpha = float(i) / float(max(1, m))
        out[i, :] = 0.5 + (out[i, :] - 0.5) * alpha
        out[h - 1 - i, :] = 0.5 + (out[h - 1 - i, :] - 0.5) * alpha
        out[:, i] = 0.5 + (out[:, i] - 0.5) * alpha
        out[:, w - 1 - i] = 0.5 + (out[:, w - 1 - i] - 0.5) * alpha
    return out


def _crop_tile(arr: np.ndarray, h: int, w: int) -> np.ndarray:
    if arr.ndim == 3:
        return arr[:h, :w, :].copy()
    return arr[:h, :w].copy()


def _gen_hazmat_maps(size: int = 256, seed: int = 801) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Creased, rumpled weathered yellow bio-hazmat cloth with swamp grime & high matte roughness."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_f = pbr.gen_fbm(size, seed, octaves=4, base_freq=5)
    n_g = pbr.gen_fbm(size, seed + 1, octaves=4, base_freq=10)
    n_weave = pbr.gen_fbm(size, seed + 2, octaves=2, base_freq=28)

    # Diagonal organic fabric fold creases baked into both albedo AO and normal map!
    fold_a = 0.5 + 0.5 * np.sin((xv * 5.0 + yv * 7.0 + n_f * 2.4) * 2.0 * math.pi)
    fold_b = 0.5 + 0.5 * np.sin((xv * 8.0 - yv * 4.0 + n_g * 1.8) * 2.0 * math.pi)
    creases = np.clip(fold_a * 0.60 + fold_b * 0.40, 0.0, 1.0)

    lo = np.array([0.50, 0.41, 0.11], dtype=np.float32)[None, None, :]
    hi = np.array([0.82, 0.70, 0.19], dtype=np.float32)[None, None, :]
    albedo = lo + (hi - lo) * np.clip(n_f * 0.55 + creases * 0.45, 0.0, 1.0)[..., None]

    # Heat-welded dark chemical seam tape
    seam = ((np.abs((xv * 2.0) % 1.0 - 0.5) < 0.015) | (np.abs((yv * 2.0) % 1.0 - 0.5) < 0.013)).astype(np.float32)
    albedo = albedo * (1.0 - seam[..., None] * 0.45) + np.array([0.16, 0.17, 0.14], dtype=np.float32)[None, None, :] * (seam[..., None] * 0.45)

    # Swamp grime, dried mud & bio-sludge stains
    mud = np.clip((n_g - 0.52) * 2.1, 0.0, 1.0) * 0.68
    albedo = albedo * (1.0 - mud[..., None]) + np.array([0.18, 0.19, 0.11], dtype=np.float32)[None, None, :] * mud[..., None]

    # Matte cloth roughness (0.76..0.90) — zero shiny rubber balloon look!
    rough = np.clip(0.80 + (1.0 - creases) * 0.10 + (n_weave - 0.5) * 0.08 - mud * 0.12, 0.62, 0.94).astype(np.float32)
    metal = np.full((size, size), 0.02, dtype=np.float32)
    bump = np.clip(0.28 + creases * 0.48 + seam * 0.16 + (n_weave - 0.5) * 0.12, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough, metal, bump


def _gen_neoprene_mud_maps(size: int = 256, seed: int = 805) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Weathered vulcanized black chemical rubber & mud-caked heavy neoprene (for Skunk boots/gloves/mask)."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_rub = pbr.gen_fbm(size, seed, octaves=4, base_freq=10)
    n_mud = pbr.gen_fbm(size, seed + 1, octaves=4, base_freq=6)
    rib = 0.5 + 0.5 * np.sin((yv * 18.0 + n_rub * 0.8) * 2.0 * math.pi)

    albedo = np.array([0.09, 0.10, 0.11], dtype=np.float32)[None, None, :] * (0.72 + 0.46 * n_rub + 0.16 * rib)[..., None]
    # Heavy bottom mud splatter crusting
    mud_m = np.clip((1.0 - yv * 1.4) * 0.55 + (n_mud - 0.48) * 1.4, 0.0, 1.0)
    mud_col = np.array([0.20, 0.16, 0.10], dtype=np.float32)[None, None, :] * (0.80 + 0.35 * n_mud[..., None])
    albedo = albedo * (1.0 - mud_m[..., None] * 0.72) + mud_col * (mud_m[..., None] * 0.72)

    rough = np.clip(0.68 + mud_m * 0.22 - rib * 0.08, 0.52, 0.94).astype(np.float32)
    metal = np.full((size, size), 0.06, dtype=np.float32)
    bump = np.clip(0.36 + rib * 0.24 + (n_rub - 0.5) * 0.26 + mud_m * 0.16, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough, metal, bump


def _gen_ghillie_camo_maps(size: int = 256, seed: int = 841) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Weathered PNW olive/moss/charcoal tattered ghillie burlap & ripstop fabric."""
    den_a, den_r, den_b = pbr.gen_fabric_denim_maps(size=size, seed=seed, base=(0.20, 0.25, 0.18), mud=0.46)
    n_camo = pbr.gen_fbm(size, seed + 4, octaves=4, base_freq=5)
    n_fray = pbr.gen_fbm(size, seed + 5, octaves=3, base_freq=22)

    dark_patch = np.clip((n_camo - 0.54) * 2.6, 0.0, 1.0)
    moss_patch = np.clip((0.44 - n_camo) * 2.4, 0.0, 1.0)
    albedo = den_a * (1.0 - dark_patch[..., None] * 0.55) + np.array([0.08, 0.10, 0.09], dtype=np.float32)[None, None, :] * (dark_patch[..., None] * 0.55)
    albedo = albedo * (1.0 - moss_patch[..., None] * 0.42) + np.array([0.25, 0.30, 0.16], dtype=np.float32)[None, None, :] * (moss_patch[..., None] * 0.42)

    rough = np.clip(den_r * 0.95 + 0.08 + (n_fray - 0.5) * 0.06, 0.66, 0.95).astype(np.float32)
    metal = np.full((size, size), 0.03, dtype=np.float32)
    bump = np.clip(den_b * 0.72 + n_fray * 0.28, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough, metal, bump


# ---------------------------------------------------------------------------
# UV-Atlas Mapping & Smooth + Hard-Edge Split Part Builder
# ---------------------------------------------------------------------------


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
    """Packs opaque slots into 1 UV-atlas mesh with smooth + 42 deg edge-split and an emissive child."""

    def __init__(self, *, default_split_deg: float = 42.0) -> None:
        self._opaque_bm = bmesh.new()
        self._opaque_uv = self._opaque_bm.loops.layers.uv.verify()
        self._core_bm = bmesh.new()
        self._core_uv = self._core_bm.loops.layers.uv.verify()
        self._default_split_deg = float(default_split_deg)

    def merge_closed(
        self,
        tmp: bmesh.types.BMesh,
        slot: str,
        *,
        smooth: bool = True,
        split_angle_deg: float | None = None,
    ) -> None:
        bmesh.ops.remove_doubles(tmp, verts=tmp.verts, dist=1e-4)
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        angle = self._default_split_deg if split_angle_deg is None else split_angle_deg
        if smooth and angle > 0.0:
            tmp.normal_update()
            thresh = math.radians(angle)
            sharp = [
                e for e in tmp.edges if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > thresh
            ]
            if sharp:
                bmesh.ops.split_edges(tmp, edges=sharp)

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
    primary_rough: float | np.ndarray,
    primary_metal: float | np.ndarray,
    dark_albedo: np.ndarray,
    dark_bump: np.ndarray,
    dark_rough: float | np.ndarray,
    dark_metal: float | np.ndarray,
    flesh_tint: tuple[float, float, float],
    metal_hex: str,
    gore_core: tuple[float, float, float] = (0.46, 0.04, 0.05),
    bone_blood: float = 0.42,
    bump_strength: float = 0.42,
    seed: int = 800,
    jpeg_quality: int = 76,
) -> Any:
    albedo = np.zeros((512, 512, 3), dtype=np.float32)
    rough = np.full((512, 512), 0.65, dtype=np.float32)
    metal = np.zeros((512, 512), dtype=np.float32)
    bump = np.full((512, 512), 0.5, dtype=np.float32)

    # Bottom-left: primary (256x256)
    albedo[0:256, 0:256, :] = primary_albedo
    rough[0:256, 0:256] = primary_rough
    metal[0:256, 0:256] = primary_metal
    bump[0:256, 0:256] = _feather_bump_border(primary_bump, margin=3)

    # Bottom-right: dark (256x256)
    albedo[0:256, 256:512, :] = dark_albedo
    rough[0:256, 256:512] = dark_rough
    metal[0:256, 256:512] = dark_metal
    bump[0:256, 256:512] = _feather_bump_border(dark_bump, margin=3)

    # Top row: 4 REAL procedural PBR textures (zero flat solid quadrants!)
    # 1. Mottled necrotic flesh [256:512, 0:128]
    fl_a, fl_r, fl_b = pbr.gen_zombie_skin_maps(size=256, seed=seed + 10, blood_amount=0.36)
    ft = np.array(flesh_tint, dtype=np.float32)[None, None, :]
    fl_a = np.clip(_crop_tile(fl_a, 256, 128) * ft, 0.0, 1.0)
    fl_r = np.clip(_crop_tile(fl_r, 256, 128), 0.24, 0.92)
    fl_b = _crop_tile(fl_b, 256, 128)
    fl_m = np.full((256, 128), 0.02, dtype=np.float32)

    # 2. Weathered rusted metal [256:512, 128:256]
    mt_a, mt_r, mt_b = pbr.gen_brushed_metal_maps(size=256, seed=seed + 20, base=hex_srgb(metal_hex), wear=0.42, rust=0.28)
    mt_a = _crop_tile(mt_a, 256, 128)
    mt_r = _crop_tile(mt_r, 256, 128)
    mt_b = _crop_tile(mt_b, 256, 128)
    mt_m = np.clip(0.84 - np.clip((mt_r - 0.40) * 1.4, 0.0, 0.65), 0.16, 0.88).astype(np.float32)

    # 3. Glossy wet dark-crimson viscera/gore [256:512, 256:384]
    gr_a, gr_r, gr_b = pbr.gen_organic_pustule_maps(
        size=256, seed=seed + 30, core=gore_core, dark=(0.14, 0.02, 0.03)
    )
    gr_a = _crop_tile(gr_a, 256, 128)
    gr_r = np.clip(_crop_tile(gr_r, 256, 128), 0.12, 0.34)
    gr_b = _crop_tile(gr_b, 256, 128)
    gr_m = np.full((256, 128), 0.05, dtype=np.float32)

    # 4. Aged cracked ivory bone [256:512, 384:512]
    bn_a, bn_r, bn_b = pbr.gen_stained_bone_maps(size=256, seed=seed + 40, blood=bone_blood)
    bn_a = _crop_tile(bn_a, 256, 128)
    bn_r = np.clip(_crop_tile(bn_r, 256, 128), 0.24, 0.78)
    bn_b = _crop_tile(bn_b, 256, 128)
    bn_m = np.full((256, 128), 0.02, dtype=np.float32)

    top_tiles = [
        (0, 128, fl_a, fl_r, fl_m, fl_b),
        (128, 256, mt_a, mt_r, mt_m, mt_b),
        (256, 384, gr_a, gr_r, gr_m, gr_b),
        (384, 512, bn_a, bn_r, bn_m, bn_b),
    ]
    for x0, x1, ta, tr, tm, tb in top_tiles:
        albedo[256:512, x0:x1, :] = ta
        rough[256:512, x0:x1] = tr
        metal[256:512, x0:x1] = tm
        bump[256:512, x0:x1] = _feather_bump_border(tb, margin=3)

    return pbr.make_pbr_textured_material(
        name,
        albedo,
        roughness_map=rough,
        metallic=metal,
        bump_map=bump,
        bump_strength=bump_strength,
        jpeg_quality=jpeg_quality,
    )


# ---------------------------------------------------------------------------
# Organic Sculpted Character Primitives
# ---------------------------------------------------------------------------


def _add_lofted_tube(
    pb: SplitPartBuilder,
    rings_spec: list[tuple[tuple[float, float, float], float, float]],
    slot: str,
    *,
    segments: int = 10,
    smooth: bool = True,
    split_angle_deg: float | None = None,
    ripple_amp: float = 0.0,
    ripple_freq: float = 3.0,
) -> None:
    """Loft a smooth organic elliptical limb/torso/tendril tube with optional muscle/cloth ripples."""
    n = len(rings_spec)
    if n < 2:
        return
    centers = [Vector(r[0]) for r in rings_spec]
    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    ref = Vector((0.0, -1.0, 0.0))

    for i, ((_cx, _cy, _cz), rx, ry) in enumerate(rings_spec):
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
        t_frac = i / float(max(1, n - 1))
        for k in range(segments):
            ang = (2.0 * math.pi * k) / float(segments)
            mod = 1.0
            if ripple_amp > 1e-5 and 0 < i < n - 1:
                mod += ripple_amp * math.sin(ang * ripple_freq + t_frac * 5.2)
            pt = centers[i] + right * (math.cos(ang) * rx * mod) + fwd * (math.sin(ang) * ry * mod)
            ring.append(tmp.verts.new(pt))
        rings.append(ring)

    for i in range(n - 1):
        for k in range(segments):
            nk = (k + 1) % segments
            tmp.faces.new((rings[i][k], rings[i][nk], rings[i + 1][nk], rings[i + 1][k]))
    tmp.faces.new(list(reversed(rings[0])))
    tmp.faces.new(rings[-1])
    pb.merge_closed(tmp, slot, smooth=smooth, split_angle_deg=split_angle_deg)


def _add_cloth_strip(
    pb: SplitPartBuilder,
    stations: list[tuple[tuple[float, float, float], float, float, float]],
    slot: str,
    *,
    thickness: float = 0.012,
    smooth: bool = True,
) -> None:
    """Sculpt a real folded double-sided tattered cloth/coat strip (zero flat boxes!).

    Each station is `(center, half_width_x, arch_y, twist_rad)`.
    """
    n = len(stations)
    if n < 2:
        return
    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    ht = thickness * 0.5
    for (cx, cy, cz), hw, arch_y, twist in stations:
        ct, st = math.cos(twist), math.sin(twist)
        # 6-point closed curved ribbon cross-section (arched front + recessed back)
        local_pts = [
            (-hw, arch_y * 0.4, ht * 0.7),
            (0.0, arch_y, ht),
            (hw, arch_y * 0.4, ht * 0.7),
            (hw, arch_y * 0.4, -ht * 0.7),
            (0.0, arch_y, -ht),
            (-hw, arch_y * 0.4, -ht * 0.7),
        ]
        ring = []
        for lx, ly, lz in local_pts:
            rx = lx * ct - ly * st
            ry = lx * st + ly * ct
            ring.append(tmp.verts.new((cx + rx, cy + ry + lz * 0.5, cz + lz * 0.85)))
        rings.append(ring)

    for i in range(n - 1):
        for k in range(6):
            nk = (k + 1) % 6
            tmp.faces.new((rings[i][k], rings[i][nk], rings[i + 1][nk], rings[i + 1][k]))
    tmp.faces.new(list(reversed(rings[0])))
    tmp.faces.new(rings[-1])
    pb.merge_closed(tmp, slot, smooth=smooth, split_angle_deg=48.0)


def _add_ellipsoid(
    pb: SplitPartBuilder,
    center: tuple[float, float, float],
    radii: tuple[float, float, float],
    slot: str,
    *,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    seg_u: int = 10,
    seg_v: int = 7,
    smooth: bool = True,
    split_angle_deg: float | None = None,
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
    pb.merge_closed(tmp, slot, smooth=smooth, split_angle_deg=split_angle_deg)


def _add_box(
    pb: SplitPartBuilder,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    slot: str,
    *,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
    bevel_segs: int = 1,
    smooth: bool = True,
    split_angle_deg: float | None = 36.0,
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
            segments=bevel_segs,
            affect="EDGES",
            clamp_overlap=True,
        )
    xf = Matrix.Translation(Vector(center)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xf, verts=tmp.verts)
    pb.merge_closed(tmp, slot, smooth=smooth, split_angle_deg=split_angle_deg)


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
    split_angle_deg: float | None = 38.0,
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
    pb.merge_closed(tmp, slot, smooth=smooth, split_angle_deg=split_angle_deg)


def _add_curved_rib(
    pb: SplitPartBuilder,
    z_height: float,
    y_back: float,
    y_front: float,
    half_width: float,
    side: float,
    radius: float,
    slot: str = "bone",
) -> None:
    """Sculpt an anatomically curved rib arcing around the chest cavity."""
    pts = [
        ((side * half_width * 0.35, y_back, z_height + 0.014), radius * 0.85, radius * 0.72),
        ((side * half_width * 0.92, (y_back + y_front) * 0.5, z_height + 0.008), radius, radius * 0.82),
        ((side * half_width * 0.85, y_front + 0.024, z_height - 0.004), radius * 0.95, radius * 0.78),
        ((side * half_width * 0.24, y_front, z_height - 0.012), radius * 0.72, radius * 0.60),
    ]
    _add_lofted_tube(pb, pts, slot, segments=6, smooth=True, split_angle_deg=55.0)


def _build_sculpted_leg(
    bpy: Any,
    name: str,
    side: float,
    hip_loc: tuple[float, float, float],
    atlas_mat: Any,
    core_mat: Any,
    *,
    thickness: float = 1.0,
    knee_fwd: float = 0.07,
    pant_slot: str = "primary",
    boot_slot: str = "dark",
    style: str = "hazmat",
) -> Any:
    """Build anatomical sculpted leg with multi-part boot/root-foot seated dead-flat at world z = 0.0."""
    hip_z = hip_loc[2]
    lb = SplitPartBuilder(default_split_deg=42.0)

    # Anatomical thigh -> sculpted knee bulge -> muscular calf -> tapered ankle cuff
    if style == "hazmat":
        rings = [
            ((0.0, 0.0, 0.03), 0.105 * thickness, 0.108 * thickness),
            ((side * 0.008, -knee_fwd * 0.45, -hip_z * 0.22), 0.092 * thickness, 0.096 * thickness),
            ((side * 0.014, -knee_fwd * 1.05, -hip_z * 0.45), 0.078 * thickness, 0.086 * thickness),  # knee cloth fold
            ((side * 0.016, -knee_fwd * 0.72, -hip_z * 0.56), 0.082 * thickness, 0.084 * thickness),  # sagging knee bag
            ((side * 0.018, -knee_fwd * 0.22, -hip_z * 0.74), 0.068 * thickness, 0.072 * thickness),  # calf crease
            ((side * 0.020, -0.012, -hip_z + 0.14), 0.064 * thickness, 0.068 * thickness),           # boot cuff blouse
        ]
        _add_lofted_tube(lb, rings, pant_slot, segments=10, ripple_amp=0.07, ripple_freq=3.0)
        # Sculpted knee pad & boot cuff strap
        _add_ellipsoid(lb, (side * 0.015, -knee_fwd * 1.18 - 0.038, -hip_z * 0.46), (0.056 * thickness, 0.030, 0.062), "dark", seg_u=8, seg_v=6)
        _add_cyl(lb, (side * 0.020, -0.012, -hip_z + 0.105), (side * 0.020, -0.012, -hip_z + 0.158), 0.068 * thickness, 0.064 * thickness, boot_slot, segments=10)
    elif style == "snare":
        # Sinewy gaunt muscular thigh & calf with knotted root tendrils wrapping shin
        rings = [
            ((0.0, 0.0, 0.02), 0.078 * thickness, 0.080 * thickness),
            ((side * 0.008, -knee_fwd * 0.55, -hip_z * 0.25), 0.066 * thickness, 0.070 * thickness),
            ((side * 0.014, -knee_fwd * 1.15, -hip_z * 0.48), 0.054 * thickness, 0.058 * thickness),
            ((side * 0.016, -knee_fwd * 0.35, -hip_z * 0.68), 0.058 * thickness, 0.062 * thickness),  # sinewy calf swell
            ((side * 0.018, -0.010, -hip_z + 0.10), 0.038 * thickness, 0.042 * thickness),
        ]
        _add_lofted_tube(lb, rings, pant_slot, segments=9, ripple_amp=0.08, ripple_freq=4.0)
        # Coiling dark bark/obsidian shin tendril + barbed knee spur
        _add_lofted_tube(
            lb,
            [
                ((side * 0.04, -knee_fwd * 0.6, -hip_z * 0.36), 0.016, 0.016),
                ((side * 0.06, -knee_fwd * 1.15, -hip_z * 0.50), 0.018, 0.018),
                ((-side * 0.02, -knee_fwd * 0.5, -hip_z * 0.68), 0.014, 0.014),
                ((side * 0.05, -0.04, -hip_z + 0.14), 0.012, 0.012),
            ],
            "dark",
            segments=6,
        )
    else:
        # Stalker athletic crouched digitigrade-feel leg with wrapped shin bindings & obsidian spurs
        rings = [
            ((0.0, 0.0, 0.02), 0.088 * thickness, 0.094 * thickness),
            ((side * 0.008, -knee_fwd * 0.65, -hip_z * 0.24), 0.076 * thickness, 0.082 * thickness),
            ((side * 0.014, -knee_fwd * 1.18, -hip_z * 0.46), 0.060 * thickness, 0.066 * thickness),
            ((side * 0.018, -knee_fwd * 0.22, -hip_z * 0.72), 0.056 * thickness, 0.062 * thickness),
            ((side * 0.020, 0.005, -hip_z + 0.10), 0.044 * thickness, 0.048 * thickness),
        ]
        _add_lofted_tube(lb, rings, pant_slot, segments=9, ripple_amp=0.05, ripple_freq=3.0)
        # Tactical knee cap & obsidian shin blade spur
        _add_ellipsoid(lb, (side * 0.014, -knee_fwd * 1.25 - 0.028, -hip_z * 0.46), (0.046 * thickness, 0.028, 0.052), "dark", seg_u=8, seg_v=5)
        _add_cyl(lb, (side * 0.052, -0.025, -hip_z * 0.60), (side * 0.092, -0.072, -hip_z * 0.50), 0.018, 0.003, "dark", segments=6, split_angle_deg=34.0)

    # Sculpted grounded boot / root-claw foot (sole dead-flat at local z = -hip_z -> world z = 0.0!)
    bx = side * 0.022
    # Lugged sole slab flush with z = -hip_z
    _add_box(lb, (bx, -0.048, -hip_z + 0.016), (0.098 * thickness, 0.232, 0.032), "dark", bevel=0.007, split_angle_deg=36.0)
    # Contoured arched vamp + rounded reinforced toe box + heel counter
    _add_lofted_tube(
        lb,
        [
            ((bx, 0.054, -hip_z + 0.062), 0.048 * thickness, 0.042),
            ((bx, -0.012, -hip_z + 0.068), 0.052 * thickness, 0.046),
            ((bx, -0.088, -hip_z + 0.052), 0.049 * thickness, 0.034),
            ((bx, -0.156, -hip_z + 0.038), 0.036 * thickness, 0.020),
        ],
        boot_slot,
        segments=9,
    )
    if style == "snare":
        # Curled root toe-claws gripping ground
        for dx in (-0.026, 0.0, 0.026):
            _add_cyl(lb, (bx + dx, -0.140, -hip_z + 0.030), (bx + dx * 1.25, -0.205, -hip_z + 0.010), 0.011, 0.003, "dark", segments=6)

    return lb.build_pivot(bpy, name, atlas_mat, core_mat, location=hip_loc)


# ---------------------------------------------------------------------------
# 1. ZOMBIE-SKUNK (1.82 m — Bloated Creased Hazmat + Riveted Dorsal `SkunkTank`)
# ---------------------------------------------------------------------------


def build_zombie_skunk(bpy: Any) -> None:
    haz_a, haz_r, haz_m, haz_b = _gen_hazmat_maps(size=256, seed=801)
    neo_a, neo_r, neo_m, neo_b = _gen_neoprene_mud_maps(size=256, seed=805)

    atlas_mat = _build_special_atlas(
        "SkunkAtlas",
        primary_albedo=haz_a,
        primary_bump=haz_b,
        primary_rough=haz_r,
        primary_metal=haz_m,
        dark_albedo=neo_a,
        dark_bump=neo_b,
        dark_rough=neo_r,
        dark_metal=neo_m,
        flesh_tint=(0.82, 0.88, 0.72),
        metal_hex="#4A545E",
        gore_core=(0.48, 0.04, 0.05),
        bone_blood=0.45,
        bump_strength=0.46,
        seed=801,
        jpeg_quality=76,
    )
    # Glowing toxic-green/amber pressurized dorsal bio-tank fluid core (`SkunkTank`)
    core_mat = make_emissive_material(
        bpy, "SkunkToxicGlow", "#7AE81C", emission_hex="#92F626", emission_strength=2.5
    )

    hip_z = 0.84
    body_pivot = bpy.data.objects.new("BodyPivot", None)
    bpy.context.scene.collection.objects.link(body_pivot)
    body_pivot.location = Vector((0.0, 0.0, hip_z))

    # --- Torso (anatomical hunched bulky hazmat torso + ruptured ribcage + riveted bio-tank cradle) ---
    tb = SplitPartBuilder(default_split_deg=42.0)
    # Sculpted bloated hunched torso with organic cloth folds & drooping belly crease
    _add_lofted_tube(
        tb,
        [
            ((0.0, 0.02, -0.05), 0.215, 0.175),
            ((0.0, -0.03, 0.08), 0.268, 0.235),   # heavy sagging bio-belly
            ((0.0, -0.04, 0.22), 0.278, 0.242),   # mid-gut bulge
            ((0.0, -0.07, 0.39), 0.282, 0.220),   # broad hunched ribcage
            ((0.0, -0.10, 0.54), 0.258, 0.188),   # hunched trapezius yoke
            ((0.0, -0.12, 0.64), 0.145, 0.128),   # rumpled hood collar base
        ],
        "primary",
        segments=12,
        ripple_amp=0.065,
        ripple_freq=4.0,
    )
    # Sculpted cloth waist cinch fold & hunched upper-back suit cowl folds
    _add_lofted_tube(
        tb,
        [
            ((-0.24, -0.06, 0.55), 0.065, 0.055),
            ((-0.14, 0.02, 0.63), 0.072, 0.062),
            ((0.0, 0.06, 0.65), 0.078, 0.068),
            ((0.14, 0.02, 0.63), 0.072, 0.062),
            ((0.24, -0.06, 0.55), 0.065, 0.055),
        ],
        "primary",
        segments=8,
    )
    # Broad rounded hazmat shoulder pauldrons/draped sleeves
    for sx in (-1.0, 1.0):
        _add_ellipsoid(tb, (sx * 0.255, -0.06, 0.53), (0.118, 0.112, 0.108), "primary", seg_u=10, seg_v=7)

    # Ruptured ragged chest tear exposing wet dark viscera & 4 pairs of curved anatomical ribs!
    _add_ellipsoid(tb, (0.02, -0.258, 0.34), (0.120, 0.056, 0.130), "gore", seg_u=8, seg_v=6)
    _add_ellipsoid(tb, (-0.01, -0.268, 0.28), (0.082, 0.044, 0.072), "flesh", seg_u=8, seg_v=5)
    for rz in (0.28, 0.33, 0.38, 0.43):
        for sx in (-1.0, 1.0):
            _add_curved_rib(tb, rz, y_back=-0.21, y_front=-0.305, half_width=0.118, side=sx, radius=0.011, slot="bone")

    # Heavy rubberized backpack harness straps, chest buckle & waist belt
    for sx in (-0.135, 0.135):
        _add_lofted_tube(
            tb,
            [
                ((sx, 0.15, 0.56), 0.026, 0.014),
                ((sx, -0.05, 0.61), 0.028, 0.014),
                ((sx * 1.08, -0.24, 0.46), 0.026, 0.014),
                ((sx * 1.05, -0.26, 0.16), 0.025, 0.014),
            ],
            "dark",
            segments=6,
        )
    _add_box(tb, (0.0, -0.255, 0.16), (0.28, 0.036, 0.044), "dark", bevel=0.008)
    _add_box(tb, (0.0, -0.274, 0.16), (0.068, 0.024, 0.052), "metal", bevel=0.006)

    # Riveted Industrial Steel Dorsal Bio-Tank Cradle, Straps, Pressure Gauge & Corrugated Hoses (on Torso!)
    _add_box(tb, (0.0, 0.165, 0.37), (0.36, 0.075, 0.48), "metal", bevel=0.016, bevel_segs=1)
    # Upper & lower riveted steel tank caps + vertical protective cage struts framing glowing glass sight tubes
    for sx in (-0.118, 0.118):
        # Bottom & top heavy riveted steel tank end-caps
        _add_cyl(tb, (sx, 0.30, 0.12), (sx, 0.30, 0.20), 0.122, 0.120, "metal", segments=12)
        _add_cyl(tb, (sx, 0.30, 0.60), (sx, 0.30, 0.68), 0.120, 0.104, "metal", segments=12)
        _add_ellipsoid(tb, (sx, 0.30, 0.69), (0.100, 0.100, 0.068), "metal", seg_u=10, seg_v=5)
        # Top valve neck & handwheel
        _add_cyl(tb, (sx, 0.30, 0.74), (sx, 0.30, 0.80), 0.024, 0.020, "metal", segments=8)
        _add_cyl(tb, (sx, 0.30, 0.79), (sx, 0.30, 0.81), 0.048, 0.048, "dark", segments=8)
        # 3 protective vertical cage bars framing the glowing glass sight tube
        for ang_deg in (45.0, 135.0, 270.0):
            rad = math.radians(ang_deg)
            bx = sx + math.cos(rad) * 0.114
            by = 0.30 + math.sin(rad) * 0.114
            _add_cyl(tb, (bx, by, 0.18), (bx, by, 0.62), 0.012, 0.012, "metal", segments=6)

    # Riveted twin steel horizontal retaining straps + central pressure manifold + circular pressure gauge dial
    for cz in (0.24, 0.54):
        _add_box(tb, (0.0, 0.30, cz), (0.485, 0.255, 0.032), "metal", bevel=0.008, bevel_segs=1)
    _add_cyl(tb, (-0.118, 0.30, 0.77), (0.118, 0.30, 0.77), 0.022, 0.022, "metal", segments=8)
    # Circular pressure gauge facing up/back
    _add_cyl(tb, (0.0, 0.31, 0.77), (0.0, 0.37, 0.82), 0.044, 0.044, "metal", segments=10)
    _add_cyl(tb, (0.0, 0.365, 0.816), (0.0, 0.380, 0.828), 0.034, 0.034, "bone", segments=10)
    # Curved ribbed rubber bio-feed hoses arching over both shoulders!
    _add_lofted_tube(
        tb,
        [
            ((0.12, 0.28, 0.74), 0.022, 0.022),
            ((0.19, 0.14, 0.68), 0.023, 0.023),
            ((0.16, -0.04, 0.64), 0.022, 0.022),
            ((0.08, -0.14, 0.66), 0.018, 0.018),
        ],
        "dark",
        segments=7,
        ripple_amp=0.10,
        ripple_freq=6.0,
    )
    _add_lofted_tube(
        tb,
        [
            ((-0.12, 0.28, 0.72), 0.020, 0.020),
            ((-0.18, 0.12, 0.62), 0.020, 0.020),
            ((-0.14, -0.08, 0.56), 0.018, 0.018),
        ],
        "dark",
        segments=7,
        ripple_amp=0.10,
        ripple_freq=6.0,
    )

    # Glowing Pressurized Toxic-Green/Amber Glass Sight-Tube Core -> exported as child `SkunkTank` of `Torso`!
    tank_center = (0.0, 0.30, 0.42)
    for sx in (-0.118, 0.118):
        _add_cyl(tb, (sx, 0.30, 0.19), (sx, 0.30, 0.61), 0.108, 0.108, "core", segments=12)
    # Central glowing bio-sludge sight tube & pressurized blister dome between twin cylinders
    _add_cyl(tb, (0.0, 0.35, 0.22), (0.0, 0.35, 0.60), 0.072, 0.068, "core", segments=10)
    _add_ellipsoid(tb, (0.0, 0.36, 0.42), (0.115, 0.095, 0.165), "core", seg_u=10, seg_v=6)
    # Side glowing pressure vent nozzles
    for sx in (-0.23, 0.23):
        _add_cyl(tb, (sx * 0.72, 0.30, 0.56), (sx * 1.15, 0.34, 0.66), 0.036, 0.022, "core", segments=8)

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

    # --- Head (creased draped yellow hazmat hood + M40 industrial respirator gas mask + dual filters + cracked goggles) ---
    hb = SplitPartBuilder(default_split_deg=44.0)
    # Sculpted draped hazmat hood cranium with overhanging brow fold
    _add_ellipsoid(hb, (0.0, -0.01, 0.14), (0.132, 0.146, 0.148), "primary", seg_u=10, seg_v=7)
    _add_lofted_tube(
        hb,
        [
            ((0.0, 0.02, 0.02), 0.125, 0.118),
            ((0.0, -0.02, 0.12), 0.136, 0.148),
            ((0.0, -0.04, 0.23), 0.118, 0.136),
            ((0.0, 0.02, 0.28), 0.068, 0.088),
        ],
        "primary",
        segments=9,
        ripple_amp=0.05,
        ripple_freq=3.0,
    )
    # Sculpted black rubber respirator gas mask faceplate + nose bridge + voice emitter snout
    _add_ellipsoid(hb, (0.0, -0.105, 0.112), (0.098, 0.092, 0.108), "dark", seg_u=8, seg_v=6)
    _add_cyl(hb, (0.0, -0.125, 0.075), (0.0, -0.215, 0.042), 0.046, 0.036, "metal", segments=10)
    _add_cyl(hb, (0.0, -0.205, 0.046), (0.0, -0.224, 0.039), 0.040, 0.032, "dark", segments=10)
    # Dual angled ribbed side filter canisters with metallic end rings
    for sx in (-1.0, 1.0):
        _add_cyl(hb, (sx * 0.074, -0.120, 0.082), (sx * 0.138, -0.168, 0.058), 0.044, 0.046, "dark", segments=10)
        _add_cyl(hb, (sx * 0.128, -0.161, 0.062), (sx * 0.148, -0.176, 0.054), 0.048, 0.044, "metal", segments=10)
        # Metal goggle bezel housing + recessed glowing cracked toxic-green lenses
        _add_cyl(hb, (sx * 0.046, -0.140, 0.156), (sx * 0.049, -0.178, 0.156), 0.036, 0.034, "metal", segments=10)
        _add_cyl(hb, (sx * 0.046, -0.166, 0.156), (sx * 0.049, -0.184, 0.156), 0.028, 0.026, "core", segments=10)
    hb.build_pivot(bpy, "Head", atlas_mat, core_mat, location=(0.0, -0.11, 0.64), parent=body_pivot)

    # --- Arms (bulky creased yellow hazmat sleeves + cuffed chemical gloves with articulated claws) ---
    for name, sx in (("ArmL", -1.0), ("ArmR", 1.0)):
        ab = SplitPartBuilder(default_split_deg=44.0)
        _add_lofted_tube(
            ab,
            [
                ((0.0, 0.0, 0.02), 0.088, 0.088),
                ((sx * 0.055, -0.04, -0.18), 0.080, 0.082),   # bulky upper sleeve
                ((sx * 0.062, -0.10, -0.32), 0.072, 0.076),   # bunched elbow fold
                ((sx * 0.042, -0.21, -0.46), 0.066, 0.068),   # thick forearm sleeve
                ((sx * 0.018, -0.29, -0.56), 0.058, 0.060),   # wrist cuff
            ],
            "primary",
            segments=8,
            ripple_amp=0.065,
            ripple_freq=3.0,
        )
        # Flared black chemical glove cuff + sculpted palm + curved thumb & 3 clawed fingers
        _add_cyl(ab, (sx * 0.022, -0.27, -0.54), (sx * 0.015, -0.32, -0.59), 0.062, 0.054, "dark", segments=8)
        _add_ellipsoid(ab, (sx * 0.010, -0.34, -0.62), (0.048, 0.058, 0.046), "dark", seg_u=7, seg_v=5)
        # Thumb
        _add_cyl(ab, (sx * -0.028, -0.34, -0.62), (sx * -0.045, -0.41, -0.65), 0.016, 0.009, "dark", segments=5)
        # 3 curled gloved fingers
        for dx in (-0.024, 0.0, 0.024):
            _add_cyl(ab, (sx * 0.010 + dx, -0.37, -0.64), (sx * 0.006 + dx * 1.1, -0.43, -0.71), 0.014, 0.008, "dark", segments=5)
        ab.build_pivot(bpy, name, atlas_mat, core_mat, location=(sx * 0.28, -0.05, 0.54), parent=body_pivot)

    # --- Legs (creased bulky hazmat trousers + mud-caked heavy rubber boots grounded at z = 0.0) ---
    _build_sculpted_leg(bpy, "LegL", -1.0, (-0.14, 0.0, hip_z), atlas_mat, core_mat, thickness=1.18, knee_fwd=0.065, pant_slot="primary", boot_slot="dark", style="hazmat")
    _build_sculpted_leg(bpy, "LegR", 1.0, (0.14, 0.0, hip_z), atlas_mat, core_mat, thickness=1.18, knee_fwd=0.065, pant_slot="primary", boot_slot="dark", style="hazmat")


# ---------------------------------------------------------------------------
# 2. ZOMBIE-SNARE (1.92 m — Gaunt Ribcage Rooter + Twisted Bark/Obsidian + `SnareVines`)
# ---------------------------------------------------------------------------


def build_zombie_snare(bpy: Any) -> None:
    # Wet striated obsidian-black tar sinew with moody subtle crimson-violet veins + furrowed wet charred bark
    obs_a, obs_r, obs_b = pbr.gen_flowing_sludge_tar_maps(
        size=256,
        seed=821,
        vein_color=(0.34, 0.045, 0.14),
        amber_accent=(0.48, 0.08, 0.28),
        vein_density=0.22,
        roughness_min=0.32,
        roughness_max=0.58,
    )
    bark_a, bark_r, bark_b = pbr.gen_bark_maps(size=256, seed=822, moss=0.14)
    bark_a = np.clip(bark_a * 0.50, 0.0, 1.0).astype(np.float32)

    atlas_mat = _build_special_atlas(
        "SnareAtlas",
        primary_albedo=obs_a,
        primary_bump=obs_b,
        primary_rough=obs_r,
        primary_metal=0.12,
        dark_albedo=bark_a,
        dark_bump=bark_b,
        dark_rough=bark_r,
        dark_metal=0.04,
        flesh_tint=(0.66, 0.58, 0.62),
        metal_hex="#261A28",
        gore_core=(0.52, 0.05, 0.14),
        bone_blood=0.48,
        bump_strength=0.48,
        seed=821,
        jpeg_quality=74,
    )
    # Pulsing crimson-violet bioluminescent vines (`#E11D48` / `#C026D3`)
    core_mat = make_emissive_material(
        bpy, "SnareVineGlow", "#D2164E", emission_hex="#EA2068", emission_strength=2.8
    )

    hip_z = 0.94
    body_pivot = bpy.data.objects.new("BodyPivot", None)
    bpy.context.scene.collection.objects.link(body_pivot)
    body_pivot.location = Vector((0.0, 0.0, hip_z))

    # --- Torso (gaunt hunched ribcage + pelvic cradle + spine vertebrae + sweeping coiled tendrils + `SnareVines`) ---
    tb = SplitPartBuilder(default_split_deg=46.0)
    # Sculpted pelvic root-cradle seamlessly connecting hip sockets to LegL/LegR (zero gap!)
    _add_ellipsoid(tb, (0.0, 0.01, -0.02), (0.165, 0.118, 0.088), "dark", seg_u=10, seg_v=6)
    _add_lofted_tube(
        tb,
        [
            ((0.0, 0.02, -0.03), 0.142, 0.115),
            ((0.0, 0.00, 0.14), 0.112, 0.094),   # severely pinched skeletal waist
            ((0.0, -0.05, 0.34), 0.174, 0.135),  # flared lower ribcage
            ((0.0, -0.10, 0.52), 0.222, 0.155),  # wide skeletal hunched shoulders
            ((0.0, -0.15, 0.66), 0.182, 0.132),
            ((0.0, -0.18, 0.74), 0.084, 0.082),
        ],
        "flesh",
        segments=10,
        ripple_amp=0.06,
        ripple_freq=5.0,
    )
    # Deep recessed wet dark viscera cavity + 5 pairs of sculpted curved anatomical ribs!
    _add_ellipsoid(tb, (0.0, -0.155, 0.42), (0.120, 0.052, 0.145), "gore", seg_u=9, seg_v=6)
    for rz in (0.31, 0.365, 0.42, 0.475, 0.53):
        for sx in (-1.0, 1.0):
            _add_curved_rib(tb, rz, y_back=-0.06, y_front=-0.205, half_width=0.148, side=sx, radius=0.011, slot="bone")
    # Protruding hunched dorsal spine vertebrae bumps along curved back
    for vy, vz in ((0.10, 0.18), (0.08, 0.28), (0.04, 0.38), (0.00, 0.48), (-0.04, 0.58), (-0.09, 0.67)):
        _add_ellipsoid(tb, (0.0, vy, vz), (0.026, 0.036, 0.022), "bone", rot=(0.45, 0.0, 0.0), seg_u=6, seg_v=4)

    # Organically twisted smooth sweeping multi-strand bark/obsidian tendrils wrapping torso & arching overhead (10-step curves!)
    for side in (-1.0, 1.0):
        _add_lofted_tube(
            tb,
            [
                ((side * 0.09, 0.06, 0.00), 0.040, 0.038),
                ((side * 0.16, 0.12, 0.14), 0.044, 0.040),
                ((side * 0.22, 0.10, 0.30), 0.046, 0.042),
                ((side * 0.25, 0.02, 0.46), 0.044, 0.040),
                ((side * 0.27, -0.02, 0.62), 0.038, 0.036),
                ((side * 0.31, 0.03, 0.76), 0.032, 0.030),
                ((side * 0.34, 0.00, 0.89), 0.024, 0.022),
                ((side * 0.31, -0.10, 0.99), 0.016, 0.015),
                ((side * 0.24, -0.20, 1.04), 0.009, 0.009),
                ((side * 0.17, -0.26, 1.02), 0.004, 0.004),
            ],
            "dark",
            segments=7,
            ripple_amp=0.09,
            ripple_freq=3.0,
        )
        # Secondary intertwined obsidian tendril weaving across lower ribs & erupting from shoulder blade
        _add_lofted_tube(
            tb,
            [
                ((side * 0.04, 0.10, 0.16), 0.032, 0.030),
                ((side * 0.12, 0.18, 0.32), 0.034, 0.032),
                ((side * 0.18, 0.23, 0.50), 0.030, 0.028),
                ((side * 0.21, 0.21, 0.68), 0.024, 0.022),
                ((side * 0.19, 0.14, 0.84), 0.015, 0.014),
                ((side * 0.13, 0.05, 0.95), 0.006, 0.006),
            ],
            "primary",
            segments=6,
            ripple_amp=0.08,
            ripple_freq=3.0,
        )

    # Pulsing Crimson-Violet Bioluminescent Vines (`SnareVines` child of Torso!) — buttery smooth sinuous helices + spore pods
    _add_ellipsoid(tb, (0.0, -0.172, 0.42), (0.072, 0.052, 0.105), "core", seg_u=9, seg_v=6)
    for side in (-1.0, 1.0):
        _add_lofted_tube(
            tb,
            [
                ((0.0, -0.18, 0.42), 0.020, 0.020),
                ((side * 0.11, -0.17, 0.47), 0.019, 0.019),
                ((side * 0.22, -0.11, 0.54), 0.018, 0.018),
                ((side * 0.27, 0.02, 0.64), 0.017, 0.017),
                ((side * 0.33, 0.05, 0.76), 0.015, 0.015),
                ((side * 0.35, -0.02, 0.89), 0.012, 0.012),
                ((side * 0.30, -0.13, 0.99), 0.009, 0.009),
                ((side * 0.21, -0.23, 1.03), 0.004, 0.004),
            ],
            "core",
            segments=6,
        )
        _add_ellipsoid(tb, (side * 0.31, 0.03, 0.76), (0.030, 0.026, 0.042), "core", seg_u=7, seg_v=5)
        _add_lofted_tube(
            tb,
            [
                ((0.0, -0.16, 0.34), 0.016, 0.016),
                ((side * 0.13, -0.11, 0.24), 0.015, 0.015),
                ((side * 0.15, 0.04, 0.16), 0.014, 0.014),
                ((side * 0.10, 0.15, 0.30), 0.015, 0.015),
                ((side * 0.05, 0.17, 0.50), 0.012, 0.012),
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

    # --- Head (gaunt sculpted skull + open fanged jaw + twisted root crown + glowing `SnareEyes`) ---
    hb = SplitPartBuilder(default_split_deg=46.0)
    # Gaunt skull cranium & sunken brow ridge
    _add_ellipsoid(hb, (0.0, -0.035, 0.135), (0.088, 0.118, 0.125), "flesh", seg_u=10, seg_v=7)
    for sx in (-0.052, 0.052):
        _add_ellipsoid(hb, (sx, -0.102, 0.100), (0.024, 0.024, 0.020), "flesh", seg_u=6, seg_v=4)
    # Sculpted open skeletal jawbone
    _add_lofted_tube(
        hb,
        [
            ((0.0, -0.05, 0.068), 0.060, 0.042),
            ((0.0, -0.10, 0.024), 0.046, 0.038),
            ((0.0, -0.125, -0.004), 0.030, 0.024),
        ],
        "bone",
        segments=8,
    )
    # Curved asymmetric obsidian/bark root horn crown
    for sx, h_top, y_tip in ((-0.065, 0.34, 0.06), (-0.022, 0.38, 0.09), (0.028, 0.36, 0.07), (0.068, 0.32, 0.04)):
        _add_lofted_tube(
            hb,
            [
                ((sx, 0.00, 0.21), 0.022, 0.020),
                ((sx * 1.45, y_tip * 0.5, 0.28), 0.015, 0.014),
                ((sx * 1.95, y_tip, h_top), 0.004, 0.004),
            ],
            "dark",
            segments=6,
        )
    # Sunken glowing crimson-violet eyes (`SnareEyes`)
    for sx in (-0.034, 0.034):
        _add_ellipsoid(hb, (sx, -0.136, 0.144), (0.016, 0.012, 0.012), "core", seg_u=7, seg_v=5)
    hb.build_pivot(
        bpy, "Head", atlas_mat, core_mat, location=(0.0, -0.18, 0.72), parent=body_pivot, emissive_child_name="SnareEyes"
    )

    # --- Elongated Sinewy Tendril Arms with Curled Scythe-Like Hooked Root Claws ---
    for name, sx in (("ArmL", -1.0), ("ArmR", 1.0)):
        ab = SplitPartBuilder(default_split_deg=46.0)
        _add_ellipsoid(ab, (0.0, 0.0, 0.01), (0.070, 0.066, 0.066), "dark", seg_u=8, seg_v=5)
        _add_lofted_tube(
            ab,
            [
                ((0.0, 0.0, 0.0), 0.058, 0.056),
                ((sx * 0.055, -0.05, -0.16), 0.048, 0.052),
                ((sx * 0.072, -0.08, -0.32), 0.042, 0.044),
                ((sx * 0.078, -0.24, -0.52), 0.046, 0.048),
                ((sx * 0.042, -0.42, -0.70), 0.034, 0.036),
            ],
            "primary",
            segments=8,
            ripple_amp=0.09,
            ripple_freq=4.0,
        )
        # Twisting bark vine coiling down forearm
        _add_lofted_tube(
            ab,
            [
                ((sx * 0.08, -0.06, -0.24), 0.016, 0.016),
                ((sx * 0.11, -0.20, -0.44), 0.015, 0.015),
                ((sx * 0.02, -0.34, -0.60), 0.013, 0.013),
                ((sx * 0.06, -0.44, -0.71), 0.010, 0.010),
            ],
            "dark",
            segments=6,
        )
        # Sculpted gaunt palm + 4 multi-segment curved hooked scythe root-claws!
        _add_ellipsoid(ab, (sx * 0.036, -0.46, -0.73), (0.042, 0.052, 0.034), "dark", seg_u=7, seg_v=5)
        for fi, dx in enumerate((-0.030, -0.010, 0.012, 0.032)):
            extra = 0.045 if fi in (1, 2) else 0.0
            _add_lofted_tube(
                ab,
                [
                    ((sx * 0.036 + dx, -0.47, -0.74), 0.012, 0.012),
                    ((sx * 0.024 + dx * 1.25, -0.56 - extra * 0.5, -0.79), 0.0085, 0.0085),
                    ((sx * 0.012 + dx * 1.45, -0.64 - extra, -0.88 - extra * 0.3), 0.0025, 0.0025),
                ],
                "dark",
                segments=5,
            )
        ab.build_pivot(bpy, name, atlas_mat, core_mat, location=(sx * 0.23, -0.10, 0.62), parent=body_pivot)

    # --- Long Gaunt Sinewy Legs grounded at z = 0.0 ---
    _build_sculpted_leg(bpy, "LegL", -1.0, (-0.102, 0.0, hip_z), atlas_mat, core_mat, thickness=0.84, knee_fwd=0.085, pant_slot="primary", boot_slot="dark", style="snare")
    _build_sculpted_leg(bpy, "LegR", 1.0, (0.102, 0.0, hip_z), atlas_mat, core_mat, thickness=0.84, knee_fwd=0.085, pant_slot="primary", boot_slot="dark", style="snare")


# ---------------------------------------------------------------------------
# 3. ZOMBIE-STALKER (1.62 m — Draped Ghillie Hunter + Bony Skull Mask + `StalkerEye`)
# ---------------------------------------------------------------------------


def build_zombie_stalker(bpy: Any) -> None:
    rag_a, rag_r, rag_m, rag_b = _gen_ghillie_camo_maps(size=256, seed=841)
    # Matte-satin weathered charcoal stealth leather/obsidian armor & muddy tactical boots (zero red sneakers!)
    armor_a, armor_r, armor_m, armor_b = _gen_neoprene_mud_maps(size=256, seed=842)
    armor_a = np.clip(armor_a * np.array([0.82, 0.88, 0.96], dtype=np.float32)[None, None, :], 0.0, 1.0)
    armor_r = np.clip(armor_r * 0.88, 0.42, 0.88).astype(np.float32)
    armor_m = np.full((256, 256), 0.18, dtype=np.float32)

    atlas_mat = _build_special_atlas(
        "StalkerAtlas",
        primary_albedo=rag_a,
        primary_bump=rag_b,
        primary_rough=rag_r,
        primary_metal=rag_m,
        dark_albedo=armor_a,
        dark_bump=armor_b,
        dark_rough=armor_r,
        dark_metal=armor_m,
        flesh_tint=(0.74, 0.72, 0.68),
        metal_hex="#343C46",
        gore_core=(0.48, 0.04, 0.06),
        bone_blood=0.34,
        bump_strength=0.46,
        seed=841,
        jpeg_quality=74,
    )
    # Recessed glowing crimson tactical optic eye (`StalkerEye` child of Head)
    core_mat = make_emissive_material(
        bpy, "StalkerEyeGlow", "#EE1822", emission_hex="#FF1824", emission_strength=3.6
    )

    # Crouched predatory hunter stance (hip_z = 0.76, deep knee bend, lean forward hunch)
    hip_z = 0.76
    body_pivot = bpy.data.objects.new("BodyPivot", None)
    bpy.context.scene.collection.objects.link(body_pivot)
    body_pivot.location = Vector((0.0, 0.0, hip_z))

    # --- Torso (lean muscular predator + multi-layered folded ghillie mantle & tattered coat strips!) ---
    tb = SplitPartBuilder(default_split_deg=44.0)
    # Pelvic tactical belt & draped hip wrap bridging cleanly into LegL/LegR (zero hip gap!)
    _add_ellipsoid(tb, (0.0, 0.02, -0.02), (0.172, 0.130, 0.088), "primary", seg_u=10, seg_v=6)
    # Athletic lean hunched torso musculature
    _add_lofted_tube(
        tb,
        [
            ((0.0, 0.04, -0.02), 0.145, 0.122),
            ((0.0, -0.02, 0.14), 0.140, 0.118),   # lean athletic waist
            ((0.0, -0.10, 0.32), 0.195, 0.145),   # sculpted ribcage & lats
            ((0.0, -0.19, 0.48), 0.212, 0.150),   # hunched predator chest
            ((0.0, -0.25, 0.58), 0.112, 0.100),   # tense forward neck
        ],
        "flesh",
        segments=10,
        ripple_amp=0.05,
        ripple_freq=4.0,
    )
    # Draped cloth collar cowl wrapping shoulders & neck seam seamlessly into hood
    _add_lofted_tube(
        tb,
        [
            ((0.0, -0.14, 0.44), 0.245, 0.185),
            ((0.0, -0.21, 0.54), 0.220, 0.162),
            ((0.0, -0.25, 0.62), 0.145, 0.128),
        ],
        "primary",
        segments=10,
        ripple_amp=0.07,
        ripple_freq=4.0,
    )
    # Crossed tactical chest bandolier straps & dark buckle
    for sx in (-1.0, 1.0):
        _add_lofted_tube(
            tb,
            [
                ((sx * 0.16, -0.22, 0.52), 0.022, 0.010),
                ((0.0, -0.24, 0.34), 0.024, 0.012),
                ((-sx * 0.14, -0.06, 0.10), 0.022, 0.010),
            ],
            "dark",
            segments=6,
        )

    # Multi-layered draped folded ghillie mantle & 9 overlapping tattered coat strips (real wavy cloth ribbons!)
    _add_cloth_strip(
        tb,
        [
            ((0.0, -0.22, 0.58), 0.23, 0.048, 0.0),
            ((0.0, -0.11, 0.48), 0.28, 0.062, 0.0),
            ((0.0, 0.03, 0.32), 0.26, 0.058, 0.0),
            ((0.0, 0.13, 0.12), 0.22, 0.048, 0.0),
            ((0.0, 0.18, -0.04), 0.17, 0.032, 0.0),
        ],
        "primary",
        thickness=0.024,
    )
    # Lower coat-tail tattered strips (5 long organic wave ribbons)
    strip_specs = [
        (-0.19, 0.46, 0.04, -0.24, 0.068, -0.22),
        (-0.095, 0.42, 0.10, -0.32, 0.072, -0.10),
        (0.00, 0.44, 0.13, -0.36, 0.078, 0.00),
        (0.095, 0.42, 0.10, -0.30, 0.072, 0.10),
        (0.19, 0.46, 0.04, -0.22, 0.068, 0.22),
    ]
    for sx, z_top, y_mid, z_bot, hw, twist in strip_specs:
        _add_cloth_strip(
            tb,
            [
                ((sx * 0.85, -0.08 + abs(sx) * 0.2, z_top), hw * 0.95, 0.024, twist),
                ((sx * 1.02, y_mid, (z_top + z_bot) * 0.5 + 0.06), hw * 1.05, 0.032, twist * 1.1),
                ((sx * 1.15, y_mid + 0.11, (z_top + z_bot) * 0.5 - 0.12), hw * 0.80, 0.026, twist * 1.2),
                ((sx * 1.24, y_mid + 0.19, z_bot), hw * 0.26, 0.012, twist * 1.3),
            ],
            "primary",
            thickness=0.015,
        )
    # Second overlapping upper-back ghillie mantle fringe layer (4 staggered shorter fluttering strips!)
    for sx, z_bot, twist in ((-0.14, 0.12, -0.18), (-0.045, 0.06, -0.06), (0.045, 0.08, 0.06), (0.14, 0.14, 0.18)):
        _add_cloth_strip(
            tb,
            [
                ((sx * 0.9, -0.12, 0.54), 0.056, 0.028, twist),
                ((sx * 1.08, 0.06, 0.34), 0.062, 0.036, twist * 1.1),
                ((sx * 1.18, 0.18, z_bot), 0.020, 0.016, twist * 1.2),
            ],
            "primary",
            thickness=0.013,
        )
    # Torn front chest ghillie shoulder drape strips
    for sx in (-1.0, 1.0):
        _add_cloth_strip(
            tb,
            [
                ((sx * 0.18, -0.19, 0.52), 0.068, -0.022, sx * 0.35),
                ((sx * 0.20, -0.24, 0.36), 0.060, -0.020, sx * 0.45),
                ((sx * 0.17, -0.21, 0.20), 0.030, -0.012, sx * 0.50),
            ],
            "primary",
            thickness=0.014,
        )

    # Jagged overlapping obsidian-slate shoulder carapace plates & dorsal predator ridge fins
    for sx in (-1.0, 1.0):
        _add_lofted_tube(
            tb,
            [
                ((sx * 0.17, -0.14, 0.50), 0.048, 0.032),
                ((sx * 0.25, -0.09, 0.58), 0.034, 0.022),
                ((sx * 0.31, -0.02, 0.66), 0.008, 0.006),
            ],
            "dark",
            segments=6,
            split_angle_deg=36.0,
        )
    for i, sz in enumerate((0.26, 0.38, 0.50)):
        _add_cyl(tb, (0.0, 0.04 - i * 0.06, sz), (0.0, 0.18 - i * 0.05, sz + 0.08), 0.022, 0.004, "dark", segments=6, split_angle_deg=36.0)

    tb.build_pivot(bpy, "Torso", atlas_mat, core_mat, location=(0.0, 0.0, 0.0), parent=body_pivot)

    # --- Head (deeply draped tattered ghillie hood + bony skull-mask jaw + recessed crimson `StalkerEye`) ---
    hb = SplitPartBuilder(default_split_deg=44.0)
    # Sculpted overhanging pointed predator sniper hood cowl (draped cloth cone curving back)
    _add_lofted_tube(
        hb,
        [
            ((0.0, -0.140, 0.105), 0.122, 0.122),   # overhanging hood rim framing face
            ((0.0, -0.045, 0.128), 0.138, 0.140),   # draped hood dome
            ((0.0, 0.065, 0.136), 0.122, 0.120),
            ((0.0, 0.155, 0.112), 0.072, 0.070),    # pointed hood tail
            ((0.0, 0.205, 0.078), 0.022, 0.022),
        ],
        "primary",
        segments=11,
        ripple_amp=0.06,
        ripple_freq=4.0,
    )
    # Torn hood shoulder drape flaps framing neck seamlessly down onto torso cowl
    for sx in (-1.0, 1.0):
        _add_cloth_strip(
            hb,
            [
                ((sx * 0.095, -0.04, 0.07), 0.048, 0.015, sx * 0.3),
                ((sx * 0.115, -0.01, -0.03), 0.042, 0.014, sx * 0.35),
                ((sx * 0.105, 0.04, -0.11), 0.022, 0.008, sx * 0.4),
            ],
            "primary",
            thickness=0.012,
        )

    # Gaunt sunken face + sculpted bony skull-like respirator jaw mask!
    _add_ellipsoid(hb, (0.0, -0.075, 0.098), (0.084, 0.088, 0.098), "flesh", seg_u=9, seg_v=6)
    _add_lofted_tube(
        hb,
        [
            ((0.0, -0.090, 0.068), 0.076, 0.055),
            ((0.0, -0.135, 0.038), 0.062, 0.048),
            ((0.0, -0.145, 0.004), 0.040, 0.030),
        ],
        "bone",
        segments=8,
        split_angle_deg=40.0,
    )
    for sx in (-0.054, 0.054):
        _add_ellipsoid(hb, (sx, -0.128, 0.088), (0.030, 0.030, 0.020), "bone", seg_u=6, seg_v=4)

    # Machined recessed dark-gunmetal tactical optic shroud + brow hood visor (deeply recessing `StalkerEye`!)
    _add_box(hb, (0.0, -0.138, 0.132), (0.128, 0.062, 0.052), "metal", bevel=0.010, bevel_segs=1, split_angle_deg=44.0)
    # Protective overhanging optic brow flange
    _add_box(hb, (0.0, -0.164, 0.155), (0.136, 0.048, 0.013), "metal", rot=(0.14, 0.0, 0.0), bevel=0.004)
    # Side cyber-optic monocular lens housing barrel on right eye
    _add_cyl(hb, (0.034, -0.142, 0.128), (0.034, -0.194, 0.128), 0.027, 0.023, "metal", segments=12)

    # Recessed glowing crimson tactical optic eye & narrow predator slit visor (`StalkerEye` child of Head!)
    eye_loc = (0.0, -0.172, 0.128)
    _add_box(hb, (0.0, -0.166, 0.128), (0.092, 0.014, 0.012), "core", bevel=0.002)
    # Glowing crimson sniper monocular lens deeply recessed inside right-side optic tube
    _add_cyl(hb, (0.034, -0.178, 0.128), (0.034, -0.196, 0.128), 0.018, 0.016, "core", segments=10)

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

    # --- Arms (lean muscular crouched limbs with draped sleeve rags, clawed hands & curved obsidian forearm blades) ---
    for name, sx in (("ArmL", -1.0), ("ArmR", 1.0)):
        ab = SplitPartBuilder(default_split_deg=44.0)
        _add_ellipsoid(ab, (0.0, 0.0, 0.01), (0.070, 0.068, 0.066), "primary", seg_u=8, seg_v=6)
        _add_lofted_tube(
            ab,
            [
                ((0.0, 0.0, 0.0), 0.058, 0.058),
                ((sx * 0.055, -0.04, -0.16), 0.052, 0.054),
                ((sx * 0.062, -0.09, -0.28), 0.044, 0.046),
                ((sx * 0.045, -0.23, -0.44), 0.046, 0.048),
                ((sx * 0.015, -0.37, -0.56), 0.034, 0.036),
            ],
            "primary",
            segments=9,
            ripple_amp=0.06,
            ripple_freq=3.0,
        )
        # Hanging tattered sleeve rag tassel from elbow
        _add_cloth_strip(
            ab,
            [
                ((sx * 0.06, -0.08, -0.28), 0.042, 0.014, sx * 0.25),
                ((sx * 0.07, -0.04, -0.42), 0.032, 0.012, sx * 0.35),
                ((sx * 0.06, 0.00, -0.54), 0.012, 0.006, sx * 0.40),
            ],
            "primary",
            thickness=0.011,
        )
        # Sculpted dark leather glove/hand with 3 articulated claws + curved razor obsidian forearm blade spur
        _add_ellipsoid(ab, (sx * 0.012, -0.40, -0.59), (0.038, 0.046, 0.032), "dark", seg_u=8, seg_v=5)
        for dx in (-0.018, 0.0, 0.018):
            _add_cyl(ab, (sx * 0.012 + dx, -0.42, -0.60), (sx * 0.008 + dx * 1.2, -0.49, -0.66), 0.009, 0.0025, "metal", segments=5)
        # Curved dark-steel/obsidian hunter blade sweeping past wrist
        _add_lofted_tube(
            ab,
            [
                ((sx * 0.052, -0.26, -0.46), 0.014, 0.022),
                ((sx * 0.042, -0.42, -0.57), 0.012, 0.020),
                ((sx * 0.022, -0.58, -0.66), 0.003, 0.005),
            ],
            "metal",
            segments=6,
            split_angle_deg=36.0,
        )
        ab.build_pivot(bpy, name, atlas_mat, core_mat, location=(sx * 0.22, -0.18, 0.48), parent=body_pivot)

    # --- Athletic Crouched Digitigrade-Feel Legs grounded dead-flat at z = 0.0 ---
    _build_sculpted_leg(bpy, "LegL", -1.0, (-0.110, 0.04, hip_z), atlas_mat, core_mat, thickness=0.92, knee_fwd=0.14, pant_slot="primary", boot_slot="dark", style="stalker")
    _build_sculpted_leg(bpy, "LegR", 1.0, (0.110, 0.04, hip_z), atlas_mat, core_mat, thickness=0.92, knee_fwd=0.14, pant_slot="primary", boot_slot="dark", style="stalker")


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
