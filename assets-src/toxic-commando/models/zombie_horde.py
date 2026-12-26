"""High-fidelity organic sculpted Blender generator for Toxic Commando zombie horde.

Produces 4 articulated, smooth-shaded horror-infected archetypes with clean
anatomical joint pivots for Babylon.js runtime animation:
  - "zombie-roamer"   (~1.76 m): Hunched tattered rust-flannel & muddy denim civilian
                                 infected with exposed bloody ribs, gaunt scarred skull,
                                 ember-orange eyes, and jagged obsidian sludge shards.
  - "zombie-sprinter" (~1.68 m): Lean feral blood-drenched runner in ripped charcoal-crimson
                                 hoodie rags with predatory hunch, dorsal obsidian spikes,
                                 elongated claws, and blazing fiery red-orange eyes.
  - "zombie-nuker"    (~1.88 m): Bloated mutated bio-bomber with charred obsidian crust,
                                 ruptured ribcage, and massive glowing magma pustule
                                 cluster (`NukerSac` node) across chest, belly, and back.
  - "zombie-spitter"  (~1.74 m): Gaunt elongated toxic-infected acid spitter with glowing
                                 distended neon-lime throat/jaw sac (`SpitterSac` node),
                                 dorsal acid pustules, and slimy dark-olive tattered rags.

Coordinate conventions (Blender author space):
  - Faces -Y (front), +X right (ArmR/LegR/EyeR), -X left (ArmL/LegL/EyeL), +Z up.
  - Boot soles sit flat at z = 0.0.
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
# Color & Material Helpers
# ---------------------------------------------------------------------------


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
    roughness: float = 0.6,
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


# ---------------------------------------------------------------------------
# Deterministic Organic Noise Helpers
# ---------------------------------------------------------------------------


def organic_hash(x: float, y: float, z: float, seed: float = 0.0) -> float:
    """Smooth deterministic pseudo-noise in [-1, 1] for organic flesh/cloth variation."""
    v1 = math.sin(x * 13.7 + y * 9.3 + z * 11.1 + seed * 3.17)
    v2 = math.cos(x * 7.1 - y * 15.9 + z * 6.7 + seed * 5.41)
    v3 = math.sin((x + z) * 19.3 - y * 12.1 + seed * 1.93)
    return v1 * 0.48 + v2 * 0.34 + v3 * 0.18


# ---------------------------------------------------------------------------
# Multi-Material Organic BMesh Builder
# ---------------------------------------------------------------------------


class MultiMatBMesh:
    """Accumulates closed smooth/faceted sub-meshes with per-face materials."""

    def __init__(self) -> None:
        self.bm: bmesh.types.BMesh = bmesh.new()
        self.materials: list[Any] = []
        self._mat_map: dict[int, int] = {}

    def mat_index(self, mat: Any) -> int:
        key = id(mat)
        idx = self._mat_map.get(key)
        if idx is None:
            idx = len(self.materials)
            self.materials.append(mat)
            self._mat_map[key] = idx
        return idx

    def merge_closed(
        self,
        tmp: bmesh.types.BMesh,
        mat: Any,
        *,
        smooth: bool = True,
    ) -> None:
        """Recalculate outward normals on `tmp`, tag material & shading, and merge."""
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        m_idx = self.mat_index(mat)
        tmp.verts.index_update()
        vert_map = {v.index: self.bm.verts.new(v.co) for v in tmp.verts}
        for f in tmp.faces:
            try:
                nf = self.bm.faces.new([vert_map[v.index] for v in f.verts])
                nf.material_index = m_idx
                nf.smooth = smooth
            except ValueError:
                pass
        tmp.free()

    def build_object(
        self,
        bpy: Any,
        name: str,
        *,
        location: tuple[float, float, float] = (0.0, 0.0, 0.0),
        parent: Any = None,
        uv_scale: float = 1.65,
        uv_z_offset: float = 0.0,
    ) -> Any:
        pbr.apply_box_uvs(self.bm, scale=uv_scale)
        if abs(uv_z_offset) > 1e-5:
            uv_layer = self.bm.loops.layers.uv.verify()
            for face in self.bm.faces:
                if abs(face.normal.z) < max(abs(face.normal.x), abs(face.normal.y)):
                    for loop in face.loops:
                        u, v = loop[uv_layer].uv
                        loop[uv_layer].uv = (u, v + uv_z_offset)
        mesh = bpy.data.meshes.new(name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for mat in self.materials:
            mesh.materials.append(mat)
        mesh.update()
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
    """Compute twist-free (right, forward, tangent) orthonormal frames along a polyline."""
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
    cap_dome_start: float = 0.0,
    cap_dome_end: float = 0.0,
    smooth: bool = True,
    ref_hint: Vector = Vector((0.0, -1.0, 0.0)),
    profile_fn: Callable[[float, float, int], tuple[float, float]] | None = None,
    noise_amp: float = 0.0,
    noise_seed: float = 0.0,
) -> None:
    """Loft a smooth organic multi-ring tubular mesh along a 3D spine curve."""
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
                n_val = organic_hash(pos.x * 3.5, pos.y * 3.5, pos.z * 3.5, noise_seed)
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
        c0, rx0, ry0 = rings[0]
        right0, fwd0, t0 = frames[0]
        if cap_dome_start > 1e-5:
            apex = tmp.verts.new(c0 - t0 * cap_dome_start)
            r_mid: list[bmesh.types.BMVert] = []
            for s in range(segments):
                theta = (2.0 * math.pi * s) / segments
                pos = (
                    c0
                    - t0 * (cap_dome_start * 0.55)
                    + right0 * (math.cos(theta) * rx0 * 0.58)
                    + fwd0 * (math.sin(theta) * ry0 * 0.58)
                )
                r_mid.append(tmp.verts.new(pos))
            r0 = vert_rings[0]
            for s in range(segments):
                sn = (s + 1) % segments
                tmp.faces.new((r0[sn], r0[s], r_mid[s], r_mid[sn]))
                tmp.faces.new((r_mid[sn], r_mid[s], apex))
        else:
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
            r_mid = []
            for s in range(segments):
                theta = (2.0 * math.pi * s) / segments
                pos = (
                    c1
                    + t1 * (cap_dome_end * 0.55)
                    + right1 * (math.cos(theta) * rx1 * 0.58)
                    + fwd1 * (math.sin(theta) * ry1 * 0.58)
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


def add_smooth_lobe(
    builder: MultiMatBMesh,
    center: tuple[float, float, float],
    scale: tuple[float, float, float],
    mat: Any,
    *,
    seg_u: int = 8,
    seg_v: int = 5,
    noise_amp: float = 0.09,
    noise_seed: float = 1.0,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    smooth: bool = True,
) -> None:
    """Budget-friendly smooth organic lobe/pustule/gore ellipsoid (`seg_u*(seg_v-1)*2` tris)."""
    tmp = bmesh.new()
    rot_m = Euler(rot, "XYZ").to_matrix()
    ctr = Vector(center)
    sc = Vector(scale)

    def place(nx: float, ny: float, nz: float) -> bmesh.types.BMVert:
        n = organic_hash(nx * 2.2, ny * 2.2, nz * 2.2, noise_seed) if noise_amp > 0.0 else 0.0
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
) -> None:
    """Add a razor-sharp faceted obsidian sludge crystal erupting from flesh/cloth."""
    d = Vector(direction).normalized()
    b_pos = Vector(base)
    alt = Vector((0.0, 0.0, 1.0)) if abs(d.z) < 0.85 else Vector((1.0, 0.0, 0.0))
    u = d.cross(alt).normalized()
    v = d.cross(u).normalized()

    tmp = bmesh.new()
    r_root: list[bmesh.types.BMVert] = []
    r_mid: list[bmesh.types.BMVert] = []
    for i in range(sides):
        ang = (2.0 * math.pi * i) / sides + seed * 0.7
        asym = 0.78 + 0.36 * abs(math.sin(ang * 2.3 + seed * 2.1))
        rad_dir = u * math.cos(ang) + v * math.sin(ang)
        r_root.append(tmp.verts.new(b_pos - d * (length * 0.14) + rad_dir * (radius * 0.90 * asym)))
        skew = u * (0.14 * radius * math.sin(seed * 3.1)) + v * (0.12 * radius * math.cos(seed * 2.7))
        r_mid.append(
            tmp.verts.new(b_pos + d * (length * 0.38) + rad_dir * (radius * 0.96 * asym) + skew)
        )

    tip_offset = u * (0.18 * radius * math.sin(seed * 4.3)) + v * (0.15 * radius * math.cos(seed * 1.7))
    tip = tmp.verts.new(b_pos + d * length + tip_offset)
    base_cap = tmp.verts.new(b_pos - d * (length * 0.18))

    for i in range(sides):
        ni = (i + 1) % sides
        tmp.faces.new((r_root[ni], r_root[i], base_cap))
        tmp.faces.new((r_root[i], r_root[ni], r_mid[ni], r_mid[i]))
        tmp.faces.new((r_mid[i], r_mid[ni], tip))

    # Crisp faceted shading on crystals ONLY!
    builder.merge_closed(tmp, mat, smooth=False)


def add_rib_arch(
    builder: MultiMatBMesh,
    side: float,
    z_height: float,
    y_front: float,
    half_width: float,
    y_back: float,
    thickness: float,
    mat: Any,
    *,
    broken_gap: float = 0.0,
) -> None:
    """Sculpt a curved anatomical bone rib wrapping out of the bloody chest cavity."""
    pts: list[tuple[Vector, float, float]] = []
    steps = 4
    max_t = 1.0 - broken_gap
    for i in range(steps):
        t = (i / (steps - 1)) * max_t
        ang = t * math.pi * 0.80
        x = side * (half_width * (0.20 + 0.80 * math.sin(ang)))
        y = y_back + (y_front - y_back) * (0.5 - 0.5 * math.cos(ang * 1.15))
        z = z_height - 0.016 * math.sin(ang) - 0.010 * t
        r_mult = 0.72 if i in (0, steps - 1) else 1.0
        pts.append((Vector((x, y, z)), thickness * r_mult, thickness * 1.38 * r_mult))
    add_lofted_tube(
        builder,
        pts,
        mat,
        segments=4,
        cap_start=True,
        cap_end=True,
        smooth=True,
        ref_hint=Vector((0.0, 0.0, 1.0)),
    )


# ---------------------------------------------------------------------------
# Sculpted Anatomical Head Builder
# ---------------------------------------------------------------------------


def build_head_assembly(
    bpy: Any,
    body_pivot: Any,
    head_pivot_local: tuple[float, float, float],
    mats: dict[str, Any],
    *,
    variant: str,
    head_scale: tuple[float, float, float] = (1.12, 1.12, 1.10),
    jaw_open: float = 0.036,
    head_pitch: float = 0.14,
    head_roll: float = 0.0,
) -> tuple[Any, Any, Any, Any | None]:
    """Build sculpted anatomical cranium, sunken eye sockets, torn jaw, fangs, and eyes.

    Local origin `(0, 0, 0)` is the neck joint pivot.
    Returns `(head_obj, eye_l_obj, eye_r_obj, spitter_sac_obj)`.
    """
    hb = MultiMatBMesh()
    sx, sy, sz = head_scale
    pitch_m = Euler((head_pitch, head_roll, 0.0), "XYZ").to_matrix()

    def xf(pt: Vector) -> Vector:
        return pitch_m @ Vector((pt.x * sx, pt.y * sy, pt.z * sz))

    # 1. Sinewy muscular neck column (anchored deeply into torso so rotations never show gaps)
    neck_r = 0.056 if variant != "zombie-nuker" else 0.074
    if variant == "zombie-spitter":
        neck_r = 0.048
    neck_rings: list[tuple[Vector, float, float]] = [
        (xf(Vector((0.0, 0.018, -0.062))), neck_r * 1.24, neck_r * 1.18),
        (xf(Vector((0.0, 0.002, 0.018))), neck_r * 0.94, neck_r * 0.92),
        (xf(Vector((0.0, -0.008, 0.090))), neck_r * 0.96, neck_r * 0.98),
    ]

    def neck_profile(theta: float, _t: float, _idx: int) -> tuple[float, float]:
        tendon = 1.0 + 0.09 * math.cos(2.0 * theta) + 0.05 * math.sin(3.0 * theta)
        return (tendon, tendon)

    add_lofted_tube(
        hb,
        neck_rings,
        mats["flesh"],
        segments=6,
        cap_start=True,
        cap_end=True,
        smooth=True,
        profile_fn=neck_profile,
        noise_amp=0.003,
        noise_seed=11.0,
    )

    # Torn bloody neck slash wound
    add_smooth_lobe(
        hb,
        tuple(xf(Vector((-0.022, -0.036, 0.020)))),
        (0.028 * sx, 0.020 * sy, 0.036 * sz),
        mats["gore_wet"],
        seg_u=5,
        seg_v=3,
        noise_amp=0.14,
        noise_seed=12.4,
    )

    # 2. High-contour sculpted anatomical cranium & upper face (10 x 7 UV-sphere sculpt)
    cranium_center = Vector((0.0, -0.012, 0.145))
    tmp = bmesh.new()
    seg_u = 10
    seg_v = 7
    grid: list[list[bmesh.types.BMVert]] = []

    for iv in range(1, seg_v):
        phi = (math.pi * iv) / seg_v
        sp = math.sin(phi)
        cp = math.cos(phi)
        row: list[bmesh.types.BMVert] = []
        for iu in range(seg_u):
            # theta=0 -> +X, pi/2 -> -Y (front face!), pi -> -X, 3pi/2 -> +Y (occiput)
            theta = (2.0 * math.pi * iu) / seg_u
            ct = math.cos(theta)
            st = math.sin(theta)

            rx = 0.082
            ry = 0.098
            rz = 0.104

            if cp > 0.15:
                rx *= 0.98 - 0.08 * cp
                ry *= 1.04
            else:
                taper = max(0.56, 1.0 + cp * 0.44)
                rx *= taper
                ry *= 0.92 + 0.10 * max(0.0, st)

            front_w = max(0.0, st)
            # Prominent feral brow ridge overhanging eyes
            brow_band = math.exp(-((cp - 0.30) / 0.13) ** 2)
            brow_push = 0.021 * brow_band * (front_w ** 1.4)

            # Deep sunken dark eye sockets
            eye_l_d = ((ct + 0.42) / 0.27) ** 2 + ((cp - 0.06) / 0.18) ** 2
            eye_r_d = ((ct - 0.42) / 0.27) ** 2 + ((cp - 0.06) / 0.18) ** 2
            socket_in = (math.exp(-eye_l_d) + math.exp(-eye_r_d)) * 0.032 * (front_w ** 1.2)

            # Sharp skeletal cheekbones
            cheek_l = ((ct + 0.62) / 0.25) ** 2 + ((cp + 0.14) / 0.16) ** 2
            cheek_r = ((ct - 0.62) / 0.25) ** 2 + ((cp + 0.14) / 0.16) ** 2
            cheek_out = (math.exp(-cheek_l) + math.exp(-cheek_r)) * 0.017 * (front_w ** 0.8)

            # Gaunt caved-in cheeks
            hollow_l = ((ct + 0.56) / 0.25) ** 2 + ((cp + 0.40) / 0.19) ** 2
            hollow_r = ((ct - 0.56) / 0.25) ** 2 + ((cp + 0.40) / 0.19) ** 2
            hollow_in = (math.exp(-hollow_l) + math.exp(-hollow_r)) * 0.020 * (front_w ** 0.7)

            # Bony nose bridge & torn nasal pit
            nose_bridge = (
                math.exp(-((ct / 0.16) ** 2))
                * math.exp(-((cp - 0.04) / 0.15) ** 2)
                * 0.015
                * (front_w ** 2)
            )
            nose_pit = (
                math.exp(-((ct / 0.15) ** 2))
                * math.exp(-((cp + 0.20) / 0.11) ** 2)
                * 0.015
                * (front_w ** 2)
            )

            # Snarling protruding upper maxilla
            maxilla_push = (
                math.exp(-((ct / 0.45) ** 2))
                * math.exp(-((cp + 0.48) / 0.18) ** 2)
                * 0.017
                * (front_w ** 1.5)
            )

            asym = organic_hash(
                ct * 2.4, st * 2.4, cp * 2.4, 21.0 if variant != "zombie-nuker" else 55.0
            )
            asym_amp = 0.0055 if variant != "zombie-nuker" else 0.010

            px = sp * ct * (rx + cheek_out - hollow_in + asym * asym_amp)
            py = -sp * st * (
                ry + brow_push - socket_in + nose_bridge - nose_pit + maxilla_push + asym * asym_amp
            )
            pz = cp * (rz + asym * asym_amp * 0.6)

            if pz < -0.062:
                pz = -0.062 + (pz + 0.062) * 0.45

            pt = xf(cranium_center + Vector((px, py, pz)))
            row.append(tmp.verts.new(pt))
        grid.append(row)

    top_v = tmp.verts.new(xf(cranium_center + Vector((0.0, 0.004, 0.104))))
    bot_v = tmp.verts.new(xf(cranium_center + Vector((0.0, 0.002, -0.080))))

    for iu in range(seg_u):
        ni = (iu + 1) % seg_u
        tmp.faces.new((top_v, grid[0][iu], grid[0][ni]))
        tmp.faces.new((bot_v, grid[-1][ni], grid[-1][iu]))

    for iv in range(len(grid) - 1):
        for iu in range(seg_u):
            ni = (iu + 1) % seg_u
            tmp.faces.new((grid[iv][iu], grid[iv + 1][iu], grid[iv + 1][ni], grid[iv][ni]))

    hb.merge_closed(tmp, mats["flesh"], smooth=True)

    # Dark bloody orbital socket linings for intense high-contrast glowing eyes
    for side in (-1.0, 1.0):
        add_smooth_lobe(
            hb,
            tuple(xf(Vector((side * 0.035, -0.079, 0.150)))),
            (0.024 * sx, 0.014 * sy, 0.018 * sz),
            mats["gore_wet"],
            seg_u=5,
            seg_v=3,
            noise_amp=0.06,
            noise_seed=30.0 + side,
        )

    # Dark bloody oral cavity behind teeth
    add_smooth_lobe(
        hb,
        tuple(xf(Vector((0.0, -0.072, 0.083 - jaw_open * 0.35)))),
        (0.036 * sx, 0.034 * sy, (0.026 + jaw_open * 0.45) * sz),
        mats["gore_wet"],
        seg_u=5,
        seg_v=3,
        noise_amp=0.08,
        noise_seed=33.0,
    )

    # 3. Sculpted hinged lower mandible (snarling open jaw!)
    jaw_z_front = 0.066 - jaw_open
    jaw_rings: list[tuple[Vector, float, float]] = [
        (xf(Vector((-0.054, -0.026, 0.102))), 0.017 * sx, 0.022 * sy),
        (xf(Vector((-0.036, -0.076, 0.072 - jaw_open * 0.65))), 0.018 * sx, 0.021 * sy),
        (xf(Vector((0.0, -0.104, jaw_z_front - 0.004))), 0.020 * sx, 0.021 * sy),
        (xf(Vector((0.036, -0.076, 0.072 - jaw_open * 0.65))), 0.018 * sx, 0.021 * sy),
        (xf(Vector((0.054, -0.026, 0.102))), 0.017 * sx, 0.022 * sy),
    ]
    add_lofted_tube(
        hb,
        jaw_rings,
        mats["flesh"],
        segments=5,
        cap_start=True,
        cap_end=True,
        smooth=True,
        ref_hint=Vector((0.0, 0.0, 1.0)),
        noise_amp=0.003,
        noise_seed=41.0,
    )

    # Wet crimson gore smearing snarling mouth & chin
    add_smooth_lobe(
        hb,
        tuple(xf(Vector((0.0, -0.096, jaw_z_front + 0.004)))),
        (0.032 * sx, 0.015 * sy, 0.020 * sz),
        mats["gore_wet"],
        seg_u=5,
        seg_v=3,
        noise_amp=0.16,
        noise_seed=44.0,
    )

    # Jagged snarling fangs along upper maxilla and lower mandible (reusing flesh to keep Head lean)
    for idx_t, tx in enumerate((-0.020, 0.0, 0.020)):
        ty = -0.097 + abs(tx) * 0.35
        add_crystal_shard(
            hb,
            tuple(xf(Vector((tx, ty, 0.098)))),
            tuple((pitch_m @ Vector((0.0, -0.15, -1.0))).normalized()),
            0.016 * sz,
            0.0056 * sx,
            mats["flesh"],
            sides=3,
            seed=100.0 + idx_t,
        )
    for idx_t, tx in enumerate((-0.016, 0.016)):
        ty = -0.096 + abs(tx) * 0.35
        add_crystal_shard(
            hb,
            tuple(xf(Vector((tx, ty, jaw_z_front + 0.010)))),
            tuple((pitch_m @ Vector((0.0, -0.18, 1.0))).normalized()),
            0.014 * sz,
            0.0052 * sx,
            mats["flesh"],
            sides=3,
            seed=120.0 + idx_t,
        )

    # Variant-specific realistic horror head details (scarred cranium & asymmetric sludge shards)
    if variant == "zombie-roamer":
        # Tightly hugging charred obsidian sludge crust along back & crown
        add_smooth_lobe(
            hb,
            tuple(xf(Vector((-0.008, 0.024, 0.192)))),
            (0.068 * sx, 0.072 * sy, 0.042 * sz),
            mats["obsidian"],
            seg_u=6,
            seg_v=3,
            noise_amp=0.18,
            noise_seed=5.2,
            smooth=False,
        )
        # Asymmetric obsidian sludge shards erupting from left cheek/jaw & right brow (Ref 07)
        add_crystal_shard(
            hb,
            tuple(xf(Vector((-0.056, -0.052, 0.108)))),
            tuple((pitch_m @ Vector((-0.82, -0.42, -0.14))).normalized()),
            0.068,
            0.014,
            mats["obsidian"],
            sides=4,
            seed=4.1,
        )
        add_crystal_shard(
            hb,
            tuple(xf(Vector((-0.050, -0.064, 0.088)))),
            tuple((pitch_m @ Vector((-0.72, -0.58, -0.30))).normalized()),
            0.050,
            0.011,
            mats["obsidian"],
            sides=4,
            seed=4.8,
        )
        add_crystal_shard(
            hb,
            tuple(xf(Vector((0.062, -0.018, 0.172)))),
            tuple((pitch_m @ Vector((0.88, -0.18, 0.36))).normalized()),
            0.060,
            0.013,
            mats["obsidian"],
            sides=4,
            seed=2.9,
        )
        # Bloody scarred forehead gash
        add_smooth_lobe(
            hb,
            tuple(xf(Vector((-0.022, -0.086, 0.194)))),
            (0.026 * sx, 0.012 * sy, 0.018 * sz),
            mats["gore_wet"],
            seg_u=5,
            seg_v=3,
            noise_amp=0.16,
            noise_seed=6.1,
        )

    elif variant == "zombie-sprinter":
        # Tightly hugging charred occipital crust & swept-back obsidian cheek/back-of-skull shards
        add_smooth_lobe(
            hb,
            tuple(xf(Vector((0.008, 0.032, 0.184)))),
            (0.066 * sx, 0.072 * sy, 0.046 * sz),
            mats["obsidian"],
            seg_u=6,
            seg_v=3,
            noise_amp=0.16,
            noise_seed=8.3,
            smooth=False,
        )
        add_crystal_shard(
            hb,
            tuple(xf(Vector((0.056, -0.044, 0.125)))),
            tuple((pitch_m @ Vector((0.82, -0.35, 0.10))).normalized()),
            0.068,
            0.013,
            mats["obsidian"],
            sides=4,
            seed=9.1,
        )
        add_crystal_shard(
            hb,
            tuple(xf(Vector((-0.032, 0.058, 0.182)))),
            tuple((pitch_m @ Vector((-0.38, 0.85, 0.32))).normalized()),
            0.088,
            0.016,
            mats["obsidian"],
            sides=4,
            seed=7.4,
        )
        add_crystal_shard(
            hb,
            tuple(xf(Vector((0.015, 0.066, 0.160)))),
            tuple((pitch_m @ Vector((0.18, 0.92, 0.22))).normalized()),
            0.076,
            0.014,
            mats["obsidian"],
            sides=4,
            seed=8.6,
        )
        # Blood-drenched snout/jaw
        add_smooth_lobe(
            hb,
            tuple(xf(Vector((0.0, -0.090, 0.112)))),
            (0.040 * sx, 0.018 * sy, 0.028 * sz),
            mats["gore_wet"],
            seg_u=5,
            seg_v=3,
            noise_amp=0.16,
            noise_seed=14.2,
        )

    elif variant == "zombie-nuker":
        # Asymmetric charred obsidian skull crust & bloody temple rupture
        add_smooth_lobe(
            hb,
            tuple(xf(Vector((-0.044, 0.015, 0.182)))),
            (0.054 * sx, 0.065 * sy, 0.058 * sz),
            mats["obsidian"],
            seg_u=6,
            seg_v=3,
            noise_amp=0.22,
            noise_seed=19.3,
            smooth=False,
        )
        add_smooth_lobe(
            hb,
            tuple(xf(Vector((0.056, -0.028, 0.162)))),
            (0.032 * sx, 0.028 * sy, 0.034 * sz),
            mats["gore_wet"],
            seg_u=5,
            seg_v=3,
            noise_amp=0.14,
            noise_seed=22.7,
        )

    elif variant == "zombie-spitter":
        # Stretched necrotic neck tendons cradling the swollen toxic gullet sac
        sac_base = xf(Vector((0.0, -0.048, 0.014)))
        for side in (-1.0, 1.0):
            vein_pts = [
                (sac_base + Vector((side * 0.056, 0.010, 0.032)), 0.014, 0.012),
                (sac_base + Vector((side * 0.054, -0.026, -0.040)), 0.012, 0.011),
                (sac_base + Vector((side * 0.026, -0.040, -0.104)), 0.010, 0.010),
            ]
            add_lofted_tube(hb, vein_pts, mats["flesh"], segments=4, smooth=True)

    head_obj = hb.build_object(bpy, "Head", location=head_pivot_local, parent=body_pivot, uv_scale=2.5)

    # 4. Emissive EyeL (-X) & EyeR (+X) recessed cleanly inside dark eye sockets
    eye_r = 0.0150 if variant != "zombie-spitter" else 0.0168
    eye_l_pos = xf(Vector((-0.035, -0.088, 0.150)))
    eye_r_pos = xf(Vector((0.035, -0.088, 0.150)))

    def make_eye(name: str, pos: Vector) -> Any:
        eb = MultiMatBMesh()
        add_smooth_lobe(
            eb,
            (0.0, 0.0, 0.0),
            (eye_r * sx, eye_r * 0.85 * sy, eye_r * 0.92 * sz),
            mats["eye_glow"],
            seg_u=6,
            seg_v=4,
            noise_amp=0.0,
            smooth=True,
        )
        return eb.build_object(bpy, name, location=tuple(pos), parent=head_obj)

    eye_l_obj = make_eye("EyeL", eye_l_pos)
    eye_r_obj = make_eye("EyeR", eye_r_pos)

    # 5. Optional SpitterSac (parented to Head — distended bulbous acid throat/gullet sac!)
    spitter_sac_obj = None
    if variant == "zombie-spitter":
        sb = MultiMatBMesh()
        # Swollen multi-lobed bioluminescent throat/gullet sac bulging beneath chin & down throat
        lobes = [
            ((0.0, -0.024, -0.042), (0.074, 0.076, 0.086), 1.1),
            ((-0.044, -0.010, -0.026), (0.052, 0.052, 0.058), 2.3),
            ((0.044, -0.010, -0.026), (0.052, 0.052, 0.058), 3.7),
            ((0.0, -0.056, -0.068), (0.060, 0.060, 0.062), 4.9),
            ((0.0, -0.018, -0.104), (0.056, 0.054, 0.054), 8.8),
        ]
        for loc_l, sc_l, sd in lobes:
            add_smooth_lobe(
                sb,
                loc_l,
                sc_l,
                mats["acid_sac"],
                seg_u=5,
                seg_v=3,
                noise_amp=0.13,
                noise_seed=sd,
                smooth=True,
            )
        sac_pivot = tuple(xf(Vector((0.0, -0.048, 0.014))))
        spitter_sac_obj = sb.build_object(
            bpy, "SpitterSac", location=sac_pivot, parent=head_obj, uv_scale=2.8
        )

    return head_obj, eye_l_obj, eye_r_obj, spitter_sac_obj


# ---------------------------------------------------------------------------
# Sculpted Anatomical Arm & Gnarled Clawed Hand Builder
# ---------------------------------------------------------------------------


def build_arm_object(
    bpy: Any,
    name: str,
    side: float,
    body_pivot: Any,
    shoulder_pivot: tuple[float, float, float],
    mats: dict[str, Any],
    *,
    variant: str,
    arm_length: float = 0.64,
    thickness: float = 1.0,
    reach_fwd: float = 0.26,
    elbow_back: float = 0.04,
    sleeve_ratio: float = 0.62,
    asymmetry: float = 0.0,
) -> Any:
    """Build anatomical arm with real bent elbow, torn sleeve cuff, and 4-claw reaching hand.

    Local origin `(0, 0, 0)` is the exact shoulder joint pivot.
    `side = -1.0` for `ArmL`, `+1.0` for `ArmR`.
    """
    ab = MultiMatBMesh()

    upper_len = arm_length * 0.48
    fore_len = arm_length * 0.43
    dz_asym = asymmetry * 0.045
    dy_asym = asymmetry * 0.055

    # Anatomical elbow bend: upper arm slopes naturally down from shoulder, then bends
    # sharply FORWARD (-Y) at the elbow so forearm & claws reach out organically!
    p_root = Vector((-side * 0.046, 0.006, -0.004))  # seated cleanly inside sloped shoulder
    p_delt = Vector((side * 0.010, -0.004, -0.026))
    p_bicep = Vector((side * 0.038, elbow_back * 0.55 - dy_asym * 0.15, -upper_len * 0.56 + dz_asym * 0.25))
    p_elbow = Vector((side * 0.048, elbow_back - dy_asym * 0.25, -upper_len + dz_asym * 0.5))
    p_fore1 = Vector((side * 0.034, elbow_back - reach_fwd * 0.50 - dy_asym * 0.60, -upper_len - fore_len * 0.42 + dz_asym * 0.85))
    p_wrist = Vector((side * 0.010, elbow_back - reach_fwd - dy_asym, -upper_len - fore_len * 0.78 + dz_asym * 1.15))

    r_delt = 0.064 * thickness
    r_bicep = 0.052 * thickness
    r_elbow = 0.045 * thickness
    r_fore = 0.043 * thickness
    r_wrist = 0.032 * thickness

    # 1. Continuous anatomical flesh arm (rounded deltoid -> bicep -> bent elbow -> forearm -> wrist)
    flesh_rings: list[tuple[Vector, float, float]] = [
        (p_root, r_delt * 0.88, r_delt * 0.86),
        (p_delt, r_delt * 0.98, r_delt * 0.96),
        (p_bicep, r_bicep * 1.02, r_bicep * 0.96),
        (p_elbow, r_elbow * 0.96, r_elbow * 1.04),
        (p_fore1, r_fore * 1.02, r_fore * 0.96),
        (p_wrist, r_wrist * 1.04, r_wrist * 0.86),
    ]
    add_lofted_tube(
        ab,
        flesh_rings,
        mats["flesh"],
        segments=6,
        cap_start=True,
        cap_end=True,
        cap_dome_start=0.022,
        smooth=True,
        ref_hint=Vector((0.0, -1.0, 0.0)),
        noise_amp=0.0035,
        noise_seed=51.0 + side * 7.0,
    )

    # 2. Tattered outer cloth sleeve (Roamer wears flannel sleeves; Sprinter/Nuker/Spitter bare arms -> 2 mats/arm!)
    if variant == "zombie-roamer" and sleeve_ratio > 0.08:
        sleeve_pts: list[tuple[Vector, float, float]] = [
            (p_root, r_delt * 0.98, r_delt * 0.96),
            (p_delt, r_delt * 1.12, r_delt * 1.10),
            (p_bicep, r_bicep * 1.20, r_bicep * 1.16),
        ]
        if sleeve_ratio > 0.42:
            sleeve_pts.append((p_elbow, r_elbow * 1.24, r_elbow * 1.20))
        if sleeve_ratio > 0.72:
            sleeve_pts.append((p_fore1, r_fore * 1.22, r_fore * 1.18))
        last_c, last_rx, last_ry = sleeve_pts[-1]
        prev_c = sleeve_pts[-2][0]
        cuff_dir = (last_c - prev_c).normalized()
        sleeve_pts.append((last_c + cuff_dir * 0.034, last_rx * 1.12, last_ry * 1.12))

        def ragged_cuff(theta: float, t: float, _idx: int) -> tuple[float, float]:
            if t > 0.76:
                jag = 1.0 + 0.14 * math.sin(theta * 3.0 + side * 1.4)
                return (jag, jag)
            wrinkle = 1.0 + 0.05 * math.sin(theta * 2.0 + t * 8.0)
            return (wrinkle, wrinkle)

        add_lofted_tube(
            ab,
            sleeve_pts,
            mats["cloth"],
            segments=6,
            cap_start=True,
            cap_end=True,
            cap_dome_start=0.018,
            smooth=True,
            ref_hint=Vector((0.0, -1.0, 0.0)),
            profile_fn=ragged_cuff,
            noise_amp=0.004,
            noise_seed=63.0 + side * 5.0,
        )

    # Variant arm mutations (kept strictly to 2 materials per arm for low draw-call count!)
    if variant == "zombie-nuker":
        for k, (pt_s, d_s, ln_s, rd_s) in enumerate(
            [
                (p_delt + Vector((side * 0.052, 0.012, 0.028)), (side * 0.72, 0.15, 0.68), 0.14, 0.034),
                (p_bicep + Vector((side * 0.048, 0.020, 0.0)), (side * 0.85, 0.35, 0.38), 0.11, 0.028),
                (p_elbow + Vector((side * 0.034, 0.038, 0.005)), (side * 0.65, 0.72, 0.22), 0.10, 0.024),
            ]
        ):
            add_crystal_shard(
                ab,
                tuple(pt_s),
                d_s,
                ln_s,
                rd_s,
                mats["obsidian"],
                sides=4,
                seed=80.0 + k * 3.1 + side,
            )
    elif variant == "zombie-spitter":
        add_smooth_lobe(
            ab,
            tuple(p_delt + Vector((side * 0.034, 0.014, 0.024))),
            (0.030, 0.028, 0.032),
            mats["acid_sac"],
            seg_u=5,
            seg_v=3,
            noise_amp=0.14,
            noise_seed=99.0 + side,
        )

    # 3. Sculpted Clawed Hand (tapered palm + 3 curled claw fingers + opposable thumb)
    hand_dir = (p_wrist - p_fore1).normalized()
    palm_fwd = (hand_dir + Vector((0.0, -0.30, -0.14))).normalized()
    palm_side = Vector((side, 0.0, 0.0))
    palm_in = palm_fwd.cross(palm_side).normalized()
    if palm_in.z > 0.0:
        palm_in = -palm_in

    palm_len = 0.088 * (1.10 if variant in ("zombie-sprinter", "zombie-spitter") else thickness * 0.96)
    palm_w = 0.046 * thickness
    palm_thick = 0.020 * thickness

    palm_mid = p_wrist + palm_fwd * (palm_len * 0.55)
    palm_knuckle = p_wrist + palm_fwd * palm_len + palm_in * 0.010

    palm_rings: list[tuple[Vector, float, float]] = [
        (p_wrist - palm_fwd * 0.008, r_wrist * 0.98, r_wrist * 0.78),
        (palm_mid, palm_w * 0.96, palm_thick * 1.15),
        (palm_knuckle, palm_w * 1.06, palm_thick * 0.92),
    ]
    hand_mat = mats["gore_wet"] if variant == "zombie-sprinter" else mats["flesh"]
    add_lofted_tube(
        ab,
        palm_rings,
        hand_mat,
        segments=5,
        cap_start=True,
        cap_end=True,
        cap_dome_end=0.012,
        smooth=True,
        ref_hint=palm_in,
    )

    claw_scale = 1.22 if variant in ("zombie-sprinter", "zombie-spitter") else 1.0
    if variant == "zombie-spitter":
        claw_mat = mats["acid_sac"]
    elif variant == "zombie-sprinter":
        claw_mat = mats["gore_wet"]
    else:
        claw_mat = mats["flesh"]

    finger_specs = [
        (-0.026 * thickness, 0.082 * claw_scale, 0.0108 * thickness, 0.55),
        (0.0, 0.092 * claw_scale, 0.0112 * thickness, 0.65),
        (0.026 * thickness, 0.078 * claw_scale, 0.0100 * thickness, 0.72),
    ]
    for f_lat, f_len, f_rad, f_curl in finger_specs:
        f_base = palm_knuckle + palm_side * (f_lat * side)
        f_mid = f_base + palm_fwd * (f_len * 0.50) + palm_in * (f_len * 0.28 * f_curl)
        f_tip = f_mid + palm_fwd * (f_len * 0.34) + palm_in * (f_len * 0.58 * f_curl)
        add_lofted_tube(
            ab,
            [
                (f_base, f_rad, f_rad * 0.95),
                (f_mid, f_rad * 0.80, f_rad * 0.76),
                (f_tip, f_rad * 0.36, f_rad * 0.34),
            ],
            claw_mat,
            segments=3,
            cap_start=True,
            cap_end=True,
            smooth=True,
            ref_hint=palm_in,
        )

    th_base = palm_mid - palm_side * (palm_w * 0.78) + palm_in * 0.012
    th_mid = th_base + palm_fwd * 0.034 - palm_side * 0.024 + palm_in * 0.022
    th_tip = th_mid + palm_fwd * 0.022 - palm_side * 0.006 + palm_in * 0.032
    add_lofted_tube(
        ab,
        [
            (th_base, 0.012 * thickness, 0.011 * thickness),
            (th_mid, 0.0095 * thickness, 0.009 * thickness),
            (th_tip, 0.0045 * thickness, 0.0042 * thickness),
        ],
        claw_mat,
        segments=3,
        cap_start=True,
        cap_end=True,
        smooth=True,
        ref_hint=palm_in,
    )

    return ab.build_object(bpy, name, location=shoulder_pivot, parent=body_pivot, uv_scale=1.8)


# ---------------------------------------------------------------------------
# Sculpted Leg & Heavy Grounded Boot Builder
# ---------------------------------------------------------------------------


def build_leg_object(
    bpy: Any,
    name: str,
    side: float,
    hip_pivot: tuple[float, float, float],
    mats: dict[str, Any],
    *,
    variant: str,
    thickness: float = 1.0,
    knee_fwd: float = 0.055,
    stance_splay: float = 0.024,
    torn_knee: bool = False,
) -> Any:
    """Build contoured thigh, knee, calf, and heavy grounded boot resting flat at world z=0."""
    lb = MultiMatBMesh()
    hip_z = hip_pivot[2]
    sole_z = -hip_z

    z_hip_top = 0.050
    z_upper_thigh = -hip_z * 0.16
    z_mid_thigh = -hip_z * 0.34
    z_knee = -hip_z * 0.49
    z_calf = -hip_z * 0.67
    z_ankle = -hip_z * 0.84
    z_boot_top = -hip_z * 0.80
    z_sole_top = sole_z + 0.036

    x_knee = side * (stance_splay * 0.5)
    x_foot = side * stance_splay

    r_hip = 0.096 * thickness
    r_thigh = 0.088 * thickness
    r_knee = 0.068 * thickness
    r_calf = 0.066 * thickness
    r_ankle = 0.048 * thickness

    leg_rings: list[tuple[Vector, float, float]] = [
        (Vector((-side * 0.010, 0.0, z_hip_top)), r_hip * 0.96, r_hip * 0.94),
        (Vector((0.0, -0.006, z_upper_thigh)), r_thigh * 1.02, r_thigh * 1.06),
        (Vector((x_knee, -knee_fwd, z_knee)), r_knee * 0.95, r_knee * 1.02),
        (Vector((x_foot * 0.85, -knee_fwd * 0.25, z_calf)), r_calf * 0.96, r_calf * 1.12),
        (Vector((x_foot, 0.010, z_boot_top)), r_ankle * 1.14, r_ankle * 1.14),
        (Vector((x_foot, 0.010, z_ankle)), r_ankle * 0.92, r_ankle * 0.94),
    ]

    def leg_profile(theta: float, t: float, idx: int) -> tuple[float, float]:
        sn = math.sin(theta)
        wrinkle = 1.0 + 0.048 * math.sin(theta * 3.0 + t * 10.0 + side)
        if idx == 3 and sn < 0.0:
            return (wrinkle, wrinkle * (1.0 + 0.16 * (-sn)))
        if idx == 2 and sn > 0.0:
            return (wrinkle * 0.96, wrinkle * (1.0 + 0.10 * sn))
        return (wrinkle, wrinkle)

    add_lofted_tube(
        lb,
        leg_rings,
        mats["pants"],
        segments=6,
        cap_start=True,
        cap_end=True,
        cap_dome_start=0.032,
        smooth=True,
        ref_hint=Vector((0.0, -1.0, 0.0)),
        profile_fn=leg_profile,
        noise_amp=0.004,
        noise_seed=111.0 + side * 9.0,
    )

    # Heavy Sculpted Work/Combat Boot (legs kept strictly to 2 materials: pants + leather)
    boot_w = 0.058 * max(0.95, thickness * 0.96)
    boot_ankle_rings: list[tuple[Vector, float, float]] = [
        (Vector((x_foot, 0.010, z_boot_top + 0.012)), r_ankle * 1.18, r_ankle * 1.18),
        (Vector((x_foot, 0.006, z_ankle)), r_ankle * 1.06, r_ankle * 1.10),
        (Vector((x_foot, -0.018, z_sole_top + 0.036)), boot_w * 0.94, 0.068 * max(0.95, thickness * 0.95)),
    ]
    add_lofted_tube(
        lb,
        boot_ankle_rings,
        mats["leather"],
        segments=6,
        cap_start=True,
        cap_end=True,
        smooth=True,
        ref_hint=Vector((0.0, -1.0, 0.0)),
    )

    foot_len_fwd = 0.168 * max(0.95, thickness * 0.94)
    heel_y = 0.068 * max(0.95, thickness * 0.94)
    vamp_z = z_sole_top + 0.026
    vamp_rings: list[tuple[Vector, float, float]] = [
        (Vector((x_foot, heel_y, vamp_z + 0.012)), boot_w * 0.84, 0.040),
        (Vector((x_foot, 0.005, vamp_z + 0.022)), boot_w * 0.96, 0.048),
        (Vector((x_foot, -foot_len_fwd * 0.52, vamp_z + 0.008)), boot_w * 1.00, 0.036),
        (Vector((x_foot, -foot_len_fwd, vamp_z - 0.008)), boot_w * 0.56, 0.017),
    ]
    add_lofted_tube(
        lb,
        vamp_rings,
        mats["leather"],
        segments=6,
        cap_start=True,
        cap_end=True,
        cap_dome_end=0.016,
        smooth=True,
        ref_hint=Vector((0.0, 0.0, 1.0)),
    )

    # Thick flat boot sole sitting DEAD FLAT at local z = sole_z (world z = 0.0!)
    sole_pts_xy = [
        (x_foot - boot_w * 0.72, heel_y + 0.008),
        (x_foot + boot_w * 0.72, heel_y + 0.008),
        (x_foot + boot_w * 1.04, -foot_len_fwd * 0.48),
        (x_foot + boot_w * 0.84, -foot_len_fwd * 0.96),
        (x_foot, -foot_len_fwd * 1.08),
        (x_foot - boot_w * 0.84, -foot_len_fwd * 0.96),
        (x_foot - boot_w * 1.04, -foot_len_fwd * 0.48),
    ]
    tmp_s = bmesh.new()
    bot_verts = [tmp_s.verts.new((px, py, sole_z)) for px, py in sole_pts_xy]
    top_verts = [
        tmp_s.verts.new((px * 0.99 + x_foot * 0.01, py * 0.99, z_sole_top)) for px, py in sole_pts_xy
    ]
    n_p = len(sole_pts_xy)
    bc = tmp_s.verts.new((x_foot, -foot_len_fwd * 0.35, sole_z))
    tc = tmp_s.verts.new((x_foot, -foot_len_fwd * 0.35, z_sole_top))
    for i in range(n_p):
        ni = (i + 1) % n_p
        tmp_s.faces.new((bot_verts[ni], bot_verts[i], bc))
        tmp_s.faces.new((top_verts[i], top_verts[ni], tc))
        tmp_s.faces.new((bot_verts[i], bot_verts[ni], top_verts[ni], top_verts[i]))
    lb.merge_closed(tmp_s, mats["leather"], smooth=False)

    return lb.build_object(
        bpy,
        name,
        location=hip_pivot,
        parent=None,
        uv_scale=1.18,
        uv_z_offset=hip_z * 1.18,
    )


# ---------------------------------------------------------------------------
# Sculpted Anatomical Torso, Seamless Tattered Shirt & Exposed Ribcage Builder
# ---------------------------------------------------------------------------


def build_torso_object(
    bpy: Any,
    body_pivot: Any,
    mats: dict[str, Any],
    *,
    variant: str,
    torso_height: float = 0.66,
    hunch_fwd: float = 0.075,
    chest_w: float = 0.215,
    chest_d: float = 0.145,
    waist_w: float = 0.158,
    waist_d: float = 0.120,
    belly_bulge: float = 0.0,
) -> Any:
    """Build seamless hunched torso, tattered clothing, exposed bloody ribcage, and mutations.

    Local origin `(0, 0, 0)` is `BodyPivot` (pelvis/hip center).
    """
    tb = MultiMatBMesh()

    def torso_y(t: float) -> float:
        return -hunch_fwd * (t ** 1.45)

    # 1. Seamless Outer Draped Tattered Shirt/Hoodie/Coveralls Torso Shell
    #    Covers back, shoulders, trapezius, flanks, and waist with ZERO back seam!
    #    The front center chest dips inward slightly so our exposed bloody chest wound
    #    and curved pale ribcage burst right out of the torn shirt!
    shirt_rings: list[tuple[Vector, float, float]] = [
        (
            Vector((0.0, 0.008, -0.044 if variant != "zombie-nuker" else -0.068)),
            waist_w * (1.16 if variant != "zombie-nuker" else 1.06),
            waist_d * (1.14 if variant != "zombie-nuker" else 1.06),
        ),
        (Vector((0.0, 0.004, 0.048)), waist_w * 1.14, waist_d * 1.14),
        (
            Vector((0.0, torso_y(0.24) - belly_bulge * 0.45, torso_height * 0.24)),
            waist_w * (1.06 + belly_bulge * 2.1),
            waist_d * (1.06 + belly_bulge * 2.9),
        ),
        (
            Vector((0.0, torso_y(0.48) - belly_bulge * 0.30, torso_height * 0.48)),
            chest_w * (0.98 + belly_bulge * 1.15),
            chest_d * (1.06 + belly_bulge * 2.0),
        ),
        (Vector((0.0, torso_y(0.72), torso_height * 0.72)), chest_w * 1.12, chest_d * 1.14),
        (Vector((0.0, torso_y(0.90), torso_height * 0.90)), chest_w * 0.96, chest_d * 0.94),
        (Vector((0.0, torso_y(1.00), torso_height * 1.01)), 0.072, 0.072),
    ]

    def shirt_profile(theta: float, t: float, idx: int) -> tuple[float, float]:
        # theta = 0 -> +X, pi/2 -> -Y (front), 3pi/2 -> +Y (back)
        st = math.sin(theta)
        ct = math.cos(theta)
        wrinkle = 1.0 + 0.038 * math.sin(theta * 3.0 + t * 9.0)
        mx = wrinkle
        my = wrinkle
        # Ragged hanging shirt hem flare at bottom
        if idx == 0:
            hem = 1.0 + 0.08 * math.sin(theta * 5.0 + 0.7)
            return (hem, hem)
        # Upper back kyphosis hunch (st < -0.25)
        if 0.48 < t < 0.92 and st < -0.25:
            hump = 0.24 if variant in ("zombie-nuker", "zombie-spitter") else 0.14
            my += hump * (-st)
        # Torn open front chest cavity recess (st > 0.45, mid-to-upper chest)
        if 0.30 < t < 0.88 and st > 0.40:
            chest_win = math.exp(-((t - 0.60) / 0.24) ** 2) * ((st - 0.40) / 0.60)
            my -= 0.14 * chest_win
        # Defined shoulder trapezius slope
        if 0.75 < t < 0.94 and abs(ct) > 0.5:
            mx += 0.05 * abs(ct)
        return (mx, my)

    # Nuker has bare ruptured mutated flesh torso;
    # Roamer/Sprinter/Spitter wear their tattered shirt/hoodie/rags seamlessly over shoulders & waist!
    torso_base_mat = mats["flesh"] if variant == "zombie-nuker" else mats["cloth"]
    add_lofted_tube(
        tb,
        shirt_rings,
        torso_base_mat,
        segments=10,
        cap_start=True,
        cap_end=True,
        cap_dome_start=0.0 if variant != "zombie-nuker" else 0.024,
        smooth=True,
        ref_hint=Vector((0.0, -1.0, 0.0)),
        profile_fn=shirt_profile,
        noise_amp=0.006 if variant != "zombie-nuker" else 0.011,
        noise_seed=201.0,
    )

    if variant in ("zombie-roamer", "zombie-sprinter"):
        # Dark rugged belt reusing obsidian so Torso stays strictly at 4 primitives
        belt_rings: list[tuple[Vector, float, float]] = [
            (Vector((0.0, -0.002, 0.074)), waist_w * 1.16, waist_d * 1.15),
            (Vector((0.0, -0.006, 0.112)), waist_w * 1.15, waist_d * 1.14),
        ]
        add_lofted_tube(tb, belt_rings, mats["obsidian"], segments=8, smooth=False)

    # 2. Torn Shirt Lapels & Sculpted Collar Framing the Open Bloody Chest Cavity!
    collar_z = torso_height * 0.92
    collar_y = torso_y(0.92)
    if variant == "zombie-sprinter":
        # Shredded bunched hood draped around nape & upper shoulders
        hood_pts = [
            (Vector((-0.115, collar_y - 0.052, collar_z - 0.018)), 0.032, 0.026),
            (Vector((-0.125, collar_y + 0.042, collar_z + 0.018)), 0.042, 0.034),
            (Vector((0.0, collar_y + 0.115, collar_z + 0.032)), 0.052, 0.042),
            (Vector((0.125, collar_y + 0.042, collar_z + 0.018)), 0.042, 0.034),
            (Vector((0.115, collar_y - 0.052, collar_z - 0.018)), 0.032, 0.026),
        ]
        add_lofted_tube(tb, hood_pts, mats["cloth"], segments=5, smooth=True, ref_hint=Vector((0.0, 0.0, 1.0)))
    elif variant in ("zombie-roamer", "zombie-spitter"):
        # Sculpted popped flannel/rag collar & torn chest lapel edges framing the bloody sternum!
        collar_pts = [
            (Vector((-0.100, collar_y - 0.056, collar_z - 0.012)), 0.024, 0.016),
            (Vector((-0.105, collar_y + 0.032, collar_z + 0.016)), 0.028, 0.020),
            (Vector((0.0, collar_y + 0.092, collar_z + 0.022)), 0.030, 0.022),
            (Vector((0.105, collar_y + 0.032, collar_z + 0.016)), 0.028, 0.020),
            (Vector((0.100, collar_y - 0.056, collar_z - 0.012)), 0.024, 0.016),
        ]
        add_lofted_tube(tb, collar_pts, mats["cloth"], segments=5, smooth=True, ref_hint=Vector((0.0, 0.0, 1.0)))

    # Sculpted curled torn shirt lapels flanking the chest wound (Roamer / Sprinter / Spitter)
    if variant != "zombie-nuker":
        for side in (-1.0, 1.0):
            lapel_pts = [
                (Vector((side * (chest_w * 0.42), torso_y(0.86) - chest_d * 0.90, torso_height * 0.86)), 0.022, 0.014),
                (Vector((side * (chest_w * 0.56), torso_y(0.66) - chest_d * 1.02, torso_height * 0.66)), 0.026, 0.015),
                (Vector((side * (chest_w * 0.30), torso_y(0.24) - chest_d * 0.92, torso_height * 0.24)), 0.018, 0.012),
            ]
            add_lofted_tube(tb, lapel_pts, mats["cloth"], segments=4, smooth=True)

    # 3. Ruptured Bloody Chest Cavity + Exposed Anatomical Ribcage Arches!
    chest_z_mid = torso_height * 0.58
    chest_y_front = torso_y(0.58) - chest_d * (0.98 + belly_bulge * 1.45)

    # Deep wet crimson gore chest cavity (recessed cleanly behind ribs)
    add_smooth_lobe(
        tb,
        (0.0, chest_y_front + 0.022, chest_z_mid),
        (chest_w * 0.56, 0.048, torso_height * 0.27),
        mats["gore_wet"],
        seg_u=6,
        seg_v=4,
        noise_amp=0.14,
        noise_seed=210.0,
    )
    add_smooth_lobe(
        tb,
        (-0.024, chest_y_front + 0.008, chest_z_mid - 0.048),
        (chest_w * 0.36, 0.032, 0.072),
        mats["gore_wet"],
        seg_u=5,
        seg_v=3,
        noise_amp=0.18,
        noise_seed=215.0,
    )

    # 4 pairs of bold curved anatomical pale bone ribs arching cleanly over the bloody cavity!
    num_ribs = 4
    rib_span_w = chest_w * (0.98 if variant == "zombie-nuker" else 0.66)
    for ir in range(num_ribs):
        t_r = ir / max(1, num_ribs - 1)
        rz = torso_height * (0.40 + t_r * 0.36)
        ry_f = torso_y(0.40 + t_r * 0.36) - chest_d * (1.14 + belly_bulge * 1.48)
        ry_b = torso_y(0.40 + t_r * 0.36) - chest_d * 0.25
        r_width = rib_span_w * (0.86 + 0.16 * math.sin(t_r * math.pi))
        r_thick = 0.015 if variant == "zombie-nuker" else 0.0115
        for side in (-1.0, 1.0):
            gap = 0.28 if variant == "zombie-nuker" else (0.16 if (ir == 1 and side > 0) else 0.08)
            add_rib_arch(
                tb,
                side,
                rz,
                ry_f,
                r_width,
                ry_b,
                r_thick,
                mats["bone"],
                broken_gap=gap,
            )

    # Exposed jagged sternum / collarbone at top of open chest
    if variant != "zombie-nuker":
        sternum_pts = [
            (Vector((0.0, chest_y_front + 0.004, torso_height * 0.54)), 0.015, 0.011),
            (Vector((0.0, torso_y(0.84) - chest_d * 0.86, torso_height * 0.84)), 0.024, 0.013),
        ]
        add_lofted_tube(tb, sternum_pts, mats["bone"], segments=4, smooth=True)

    # 4. Variant-Specific Torso Mutations (Obsidian Shards, Pustules, Charred Carapace)
    if variant == "zombie-roamer":
        # Signature Toxic Commando obsidian sludge shards erupting from shoulder & torn chest
        roamer_shards = [
            ((-0.15, torso_y(0.84) + 0.02, torso_height * 0.86), (-0.52, 0.18, 0.84), 0.135, 0.024, 1.2),
            ((-0.20, torso_y(0.80) + 0.02, torso_height * 0.82), (-0.78, 0.22, 0.58), 0.110, 0.020, 2.4),
            ((0.05, chest_y_front + 0.002, torso_height * 0.68), (0.28, -0.86, 0.42), 0.088, 0.015, 3.6),
            ((-0.04, chest_y_front + 0.003, torso_height * 0.54), (-0.32, -0.88, 0.35), 0.076, 0.014, 4.8),
            ((0.12, torso_y(0.76) + chest_d * 0.88, torso_height * 0.76), (0.42, 0.78, 0.46), 0.110, 0.020, 6.0),
        ]
        for b_p, d_p, ln_p, rd_p, sd_p in roamer_shards:
            add_crystal_shard(tb, b_p, d_p, ln_p, rd_p, mats["obsidian"], sides=4, seed=sd_p)

    elif variant == "zombie-sprinter":
        # Fierce jagged dorsal obsidian crystal ridge erupting down upper spine & shoulder blades!
        for k in range(5):
            tz = 0.48 + k * 0.095
            zy = torso_y(tz) + chest_d * 0.96
            zz = torso_height * tz
            ln = 0.145 + 0.035 * math.sin(k * 0.9)
            add_crystal_shard(
                tb,
                (0.016 * math.sin(k * 2.1), zy, zz),
                (0.10 * math.sin(k * 1.9), 0.78, 0.62),
                ln,
                0.022,
                mats["obsidian"],
                sides=4,
                seed=30.0 + k * 1.7,
            )
        for side in (-1.0, 1.0):
            add_crystal_shard(
                tb,
                (side * 0.155, torso_y(0.82) + 0.03, torso_height * 0.84),
                (side * 0.52, 0.48, 0.70),
                0.155,
                0.023,
                mats["obsidian"],
                sides=4,
                seed=45.0 + side,
            )
            add_crystal_shard(
                tb,
                (side * 0.12, torso_y(0.70) + 0.08, torso_height * 0.72),
                (side * 0.45, 0.76, 0.46),
                0.120,
                0.019,
                mats["obsidian"],
                sides=4,
                seed=49.0 + side,
            )

    elif variant == "zombie-nuker":
        # Ref 05-inspired massive jagged charred-obsidian shoulder spires & dorsal armor plates!
        nuker_carapace = [
            ((-0.24, torso_y(0.84) + 0.05, torso_height * 0.85), (-0.42, 0.22, 0.88), 0.26, 0.054, 51.0),
            ((-0.29, torso_y(0.76) + 0.06, torso_height * 0.76), (-0.78, 0.35, 0.52), 0.20, 0.044, 52.3),
            ((0.25, torso_y(0.84) + 0.05, torso_height * 0.85), (0.45, 0.24, 0.86), 0.28, 0.058, 53.7),
            ((0.30, torso_y(0.76) + 0.06, torso_height * 0.75), (0.80, 0.32, 0.50), 0.21, 0.045, 55.1),
            ((0.14, torso_y(0.74) + chest_d * 1.04, torso_height * 0.74), (0.38, 0.74, 0.55), 0.19, 0.042, 57.8),
            ((-0.14, torso_y(0.62) + chest_d * 1.00, torso_height * 0.62), (-0.36, 0.78, 0.50), 0.17, 0.038, 59.2),
        ]
        for b_p, d_p, ln_p, rd_p, sd_p in nuker_carapace:
            add_crystal_shard(tb, b_p, d_p, ln_p, rd_p, mats["obsidian"], sides=4, seed=sd_p)

        # Asymmetric charred obsidian crust on lower/right upper back (leaving room for NukerSac!)
        add_smooth_lobe(
            tb,
            (0.08, torso_y(0.72) + chest_d * 0.94, torso_height * 0.72),
            (chest_w * 0.62, 0.082, 0.155),
            mats["obsidian"],
            seg_u=6,
            seg_v=4,
            noise_amp=0.22,
            noise_seed=61.0,
            smooth=False,
        )
        # Visceral crimson webbing behind NukerSac (kept on Torso so NukerSac stays 1 primitive!)
        for loc_g, sc_g, sd_g in (
            ((-0.145, -0.055, 0.585), (0.105, 0.082, 0.092), 32.0),
            ((-0.035, 0.140, 0.505), (0.135, 0.078, 0.122), 33.0),
        ):
            add_smooth_lobe(
                tb,
                loc_g,
                sc_g,
                mats["gore_wet"],
                seg_u=5,
                seg_v=3,
                noise_amp=0.16,
                noise_seed=sd_g,
                smooth=True,
            )

    elif variant == "zombie-spitter":
        # Prominent glowing neon-lime acid pustule clusters bursting along hunched spine & shoulders!
        spitter_pustules = [
            ((0.0, torso_y(0.84) + chest_d * 1.04, torso_height * 0.84), (0.064, 0.068, 0.070), 70.1),
            ((-0.058, torso_y(0.78) + chest_d * 0.96, torso_height * 0.78), (0.052, 0.054, 0.056), 71.2),
            ((0.060, torso_y(0.76) + chest_d * 0.96, torso_height * 0.75), (0.054, 0.056, 0.058), 72.3),
            ((0.0, torso_y(0.62) + chest_d * 1.06, torso_height * 0.62), (0.068, 0.070, 0.074), 73.4),
            ((-0.038, torso_y(0.46) + chest_d * 0.96, torso_height * 0.46), (0.048, 0.052, 0.054), 74.5),
            ((-0.148, torso_y(0.82) - 0.01, torso_height * 0.84), (0.048, 0.046, 0.050), 76.7),
            ((0.0, chest_y_front + 0.002, torso_height * 0.64), (0.046, 0.040, 0.048), 78.9),
        ]
        for loc_p, sc_p, sd_p in spitter_pustules:
            add_smooth_lobe(
                tb,
                loc_p,
                sc_p,
                mats["acid_sac"],
                seg_u=5,
                seg_v=3,
                noise_amp=0.14,
                noise_seed=sd_p,
                smooth=True,
            )

    return tb.build_object(bpy, "Torso", location=(0.0, 0.0, 0.0), parent=body_pivot, uv_scale=1.65)


# ---------------------------------------------------------------------------
# Dedicated NukerSac Weak-Spot Cluster Builder
# ---------------------------------------------------------------------------


def build_nuker_sac(
    bpy: Any,
    body_pivot: Any,
    sac_pivot: tuple[float, float, float],
    mats: dict[str, Any],
) -> Any:
    """Build Ref 05-inspired massive glowing ruby-magma raspberry pustule cluster (`NukerSac`).

    Local origin `(0, 0, 0)` is centered on the ruptured chest (`(0, -0.18, 0.34)` in BodyPivot).
    Erupts across chest, belly, upper left shoulder, and upper back so runtime pulse/hide
    dramatically removes the volatile bio-bomb payload!
    """
    nb = MultiMatBMesh()

    # 11 lush fuller organic raspberry-like volatile magma pustules (1 primitive total!)
    chest_lobes = [
        ((0.0, -0.055, 0.010), (0.126, 0.106, 0.128), 1.1),
        ((-0.098, -0.032, 0.056), (0.098, 0.090, 0.102), 2.3),
        ((0.100, -0.036, 0.058), (0.100, 0.092, 0.105), 3.7),
        ((-0.072, -0.056, -0.072), (0.094, 0.088, 0.096), 4.9),
        ((0.076, -0.050, -0.068), (0.096, 0.086, 0.098), 6.1),
        ((0.0, -0.094, -0.092), (0.104, 0.094, 0.090), 7.3),
        ((0.0, -0.094, 0.092), (0.088, 0.082, 0.086), 8.5),
        # Upper left shoulder/collar glowing raspberry cluster (Ref 05 hero silhouette!)
        ((-0.155, 0.115, 0.275), (0.116, 0.110, 0.116), 13.3),
        ((-0.105, 0.155, 0.295), (0.094, 0.092, 0.096), 14.5),
        # Proudly erupting upper-back glowing magma cluster (unoccluded from rear!)
        ((-0.045, 0.365, 0.195), (0.128, 0.116, 0.130), 16.9),
        ((0.060, 0.350, 0.148), (0.104, 0.098, 0.106), 18.1),
    ]
    for loc_l, sc_l, sd_l in chest_lobes:
        add_smooth_lobe(
            nb,
            loc_l,
            sc_l,
            mats["magma_sac"],
            seg_u=5,
            seg_v=3,
            noise_amp=0.13,
            noise_seed=sd_l,
            smooth=True,
        )

    return nb.build_object(bpy, "NukerSac", location=sac_pivot, parent=body_pivot, uv_scale=2.6)


# ---------------------------------------------------------------------------
# Variant Material Palettes (8 Principled BSDF materials per variant)
# ---------------------------------------------------------------------------


def _tint_rgb(rgb: np.ndarray, mult: tuple[float, float, float]) -> np.ndarray:
    m = np.array(mult, dtype=np.float32)[None, None, :]
    return np.clip(rgb * m, 0.0, 1.0).astype(np.float32)


def _overlay_blood_or_slime(
    albedo: np.ndarray,
    seed: int,
    color: tuple[float, float, float],
    amount: float,
) -> np.ndarray:
    n = pbr.gen_fbm(albedo.shape[0], seed, octaves=4, base_freq=6)
    thresh = max(0.25, 0.88 - amount * 0.55)
    t = np.clip((n - thresh) / 0.16, 0.0, 1.0)
    mask = (t * t * (3.0 - 2.0 * t))[..., None]
    ov = np.array(color, dtype=np.float32)[None, None, :]
    return np.clip(albedo * (1.0 - mask * 0.88) + ov * (mask * 0.88), 0.0, 1.0).astype(np.float32)


def build_palette(bpy: Any, variant: str) -> dict[str, Any]:
    """Create rich UV-mapped PS3-era PBR materials tuned per zombie archetype."""
    if variant == "zombie-roamer":
        skin_a, _skin_r, skin_b = pbr.gen_zombie_skin_maps(size=256, seed=11, blood_amount=0.48)
        flannel_a, _flannel_r, flannel_b = pbr.gen_plaid_flannel_maps(
            size=256,
            seed=21,
            primary=(0.48, 0.14, 0.11),
            secondary=(0.12, 0.10, 0.10),
            blood=0.40,
        )
        denim_a, _denim_r, _denim_b = pbr.gen_fabric_denim_maps(
            size=256, seed=31, base=(0.20, 0.28, 0.38), mud=0.52
        )
        bone_a, _bone_r, _bone_b = pbr.gen_stained_bone_maps(size=256, seed=71, blood=0.48)
        obs_a, _obs_r, _obs_b = pbr.gen_obsidian_vein_maps(
            size=256, seed=61, vein_color=(0.76, 0.10, 0.10)
        )
        gore_a, _gore_r, _gore_b = pbr.gen_organic_pustule_maps(
            size=128, seed=87, core=(0.56, 0.04, 0.06), dark=(0.14, 0.015, 0.02)
        )
        boot_a, _boot_r, _boot_b = pbr.gen_fabric_denim_maps(
            size=128, seed=49, base=(0.18, 0.13, 0.10), mud=0.55
        )
        return {
            "flesh": pbr.make_pbr_textured_material(
                "ZombieFlesh", skin_a, bump_map=skin_b, bump_strength=0.42, roughness=0.62, jpeg_quality=82
            ),
            "gore_wet": pbr.make_pbr_textured_material(
                "WetCrimsonGore", gore_a, roughness=0.15, jpeg_quality=80
            ),
            "bone": pbr.make_pbr_textured_material(
                "DirtyBone", bone_a, roughness=0.46, jpeg_quality=80
            ),
            "cloth": pbr.make_pbr_textured_material(
                "TatteredFlannel", flannel_a, bump_map=flannel_b, bump_strength=0.35, roughness=0.84, jpeg_quality=82
            ),
            "pants": pbr.make_pbr_textured_material(
                "MuddyDenim", denim_a, roughness=0.86, jpeg_quality=80
            ),
            "leather": pbr.make_pbr_textured_material(
                "MuddyBoots", boot_a, roughness=0.70, jpeg_quality=78
            ),
            "obsidian": pbr.make_pbr_textured_material(
                "ObsidianSludge", obs_a, roughness=0.22, metallic=0.38, jpeg_quality=80
            ),
            "eye_glow": make_material(
                bpy,
                "EmberEyes",
                "#ff7a18",
                roughness=0.12,
                emission_hex="#ff5a0a",
                emission_strength=5.5,
            ),
        }

    if variant == "zombie-sprinter":
        skin_a, _skin_r, skin_b = pbr.gen_zombie_skin_maps(size=256, seed=13, blood_amount=0.66)
        skin_a = _tint_rgb(skin_a, (0.96, 0.88, 0.86))
        hoodie_a, _hoodie_r, hoodie_b = pbr.gen_fabric_denim_maps(
            size=256, seed=33, base=(0.24, 0.11, 0.12), mud=0.32
        )
        hoodie_a = _overlay_blood_or_slime(hoodie_a, 34, (0.42, 0.03, 0.04), 0.56)
        pants_a, _pants_r, _pants_b = pbr.gen_fabric_denim_maps(
            size=256, seed=35, base=(0.15, 0.16, 0.19), mud=0.48
        )
        bone_a, _bone_r, _bone_b = pbr.gen_stained_bone_maps(size=256, seed=73, blood=0.56)
        obs_a, _obs_r, _obs_b = pbr.gen_obsidian_vein_maps(
            size=256, seed=63, vein_color=(0.84, 0.11, 0.08)
        )
        gore_a, _gore_r, _gore_b = pbr.gen_organic_pustule_maps(
            size=128, seed=88, core=(0.64, 0.04, 0.06), dark=(0.16, 0.015, 0.02)
        )
        boot_a, _boot_r, _boot_b = pbr.gen_fabric_denim_maps(
            size=128, seed=50, base=(0.14, 0.11, 0.10), mud=0.50
        )
        return {
            "flesh": pbr.make_pbr_textured_material(
                "SprinterFlesh", skin_a, bump_map=skin_b, bump_strength=0.42, roughness=0.56, jpeg_quality=82
            ),
            "gore_wet": pbr.make_pbr_textured_material(
                "WetCrimsonGore", gore_a, roughness=0.14, jpeg_quality=80
            ),
            "bone": pbr.make_pbr_textured_material(
                "DirtyBone", bone_a, roughness=0.46, jpeg_quality=80
            ),
            "cloth": pbr.make_pbr_textured_material(
                "ShreddedHoodie", hoodie_a, bump_map=hoodie_b, bump_strength=0.32, roughness=0.80, jpeg_quality=82
            ),
            "pants": pbr.make_pbr_textured_material(
                "DarkRags", pants_a, roughness=0.86, jpeg_quality=80
            ),
            "leather": pbr.make_pbr_textured_material(
                "CharredBoots", boot_a, roughness=0.72, jpeg_quality=78
            ),
            "obsidian": pbr.make_pbr_textured_material(
                "ObsidianSludge", obs_a, roughness=0.20, metallic=0.42, jpeg_quality=80
            ),
            "eye_glow": make_material(
                bpy,
                "FieryEyes",
                "#ff4410",
                roughness=0.10,
                emission_hex="#ff2606",
                emission_strength=6.2,
            ),
        }

    if variant == "zombie-nuker":
        skin_a, _skin_r, skin_b = pbr.gen_zombie_skin_maps(size=256, seed=15, blood_amount=0.58)
        skin_a = _tint_rgb(skin_a, (0.82, 0.74, 0.72))
        pants_a, _pants_r, _pants_b = pbr.gen_fabric_denim_maps(
            size=256, seed=36, base=(0.17, 0.16, 0.15), mud=0.50
        )
        bone_a, _bone_r, _bone_b = pbr.gen_stained_bone_maps(size=256, seed=75, blood=0.54)
        obs_a, _obs_r, _obs_b = pbr.gen_obsidian_vein_maps(
            size=256, seed=65, vein_color=(0.88, 0.14, 0.08)
        )
        gore_a, _gore_r, _gore_b = pbr.gen_organic_pustule_maps(
            size=128, seed=89, core=(0.56, 0.04, 0.06), dark=(0.15, 0.015, 0.02)
        )
        boot_a, _boot_r, _boot_b = pbr.gen_fabric_denim_maps(
            size=128, seed=51, base=(0.15, 0.12, 0.10), mud=0.52
        )
        sac_a, _sac_r, sac_b = pbr.gen_organic_pustule_maps(
            size=256, seed=81, core=(0.95, 0.14, 0.12), dark=(0.22, 0.02, 0.03)
        )
        return {
            "flesh": pbr.make_pbr_textured_material(
                "NukerFlesh", skin_a, bump_map=skin_b, bump_strength=0.45, roughness=0.58, jpeg_quality=82
            ),
            "gore_wet": pbr.make_pbr_textured_material(
                "WetCrimsonGore", gore_a, roughness=0.15, jpeg_quality=80
            ),
            "bone": pbr.make_pbr_textured_material(
                "CharredBone", bone_a, roughness=0.48, jpeg_quality=80
            ),
            "pants": pbr.make_pbr_textured_material(
                "CharredPants", pants_a, roughness=0.86, jpeg_quality=80
            ),
            "leather": pbr.make_pbr_textured_material(
                "HeavyBoots", boot_a, roughness=0.72, jpeg_quality=78
            ),
            "obsidian": pbr.make_pbr_textured_material(
                "CharredObsidian", obs_a, roughness=0.22, metallic=0.36, jpeg_quality=80
            ),
            "eye_glow": make_material(
                bpy,
                "MoltenEyes",
                "#ff6814",
                roughness=0.12,
                emission_hex="#ff4408",
                emission_strength=5.8,
            ),
            "magma_sac": pbr.make_pbr_textured_material(
                "MagmaPustule",
                sac_a,
                bump_map=sac_b,
                bump_strength=0.42,
                roughness=0.14,
                emission_color=(0.95, 0.10, 0.04),
                emission_strength=0.90,
                jpeg_quality=82,
            ),
        }

    # "zombie-spitter"
    skin_a, _skin_r, skin_b = pbr.gen_zombie_skin_maps(size=256, seed=19, blood_amount=0.22)
    skin_a = _tint_rgb(skin_a, (0.86, 1.06, 0.80))
    skin_a = _overlay_blood_or_slime(skin_a, 20, (0.24, 0.62, 0.10), 0.36)
    cloth_a, _cloth_r, cloth_b = pbr.gen_fabric_denim_maps(
        size=256, seed=39, base=(0.22, 0.28, 0.18), mud=0.46
    )
    cloth_a = _overlay_blood_or_slime(cloth_a, 40, (0.26, 0.68, 0.12), 0.42)
    pants_a, _pants_r, _pants_b = pbr.gen_fabric_denim_maps(
        size=256, seed=41, base=(0.16, 0.20, 0.15), mud=0.54
    )
    bone_a, _bone_r, _bone_b = pbr.gen_stained_bone_maps(size=256, seed=79, blood=0.22)
    bone_a = _tint_rgb(bone_a, (0.94, 1.02, 0.84))
    slime_a, _slime_r, _slime_b = pbr.gen_organic_pustule_maps(
        size=128, seed=90, core=(0.34, 0.62, 0.12), dark=(0.10, 0.20, 0.05)
    )
    boot_a, _boot_r, _boot_b = pbr.gen_fabric_denim_maps(
        size=128, seed=52, base=(0.16, 0.15, 0.11), mud=0.56
    )
    sac_a, _sac_r, sac_b = pbr.gen_organic_pustule_maps(
        size=256, seed=83, core=(0.36, 0.94, 0.14), dark=(0.08, 0.28, 0.04)
    )
    return {
        "flesh": pbr.make_pbr_textured_material(
            "SpitterFlesh", skin_a, bump_map=skin_b, bump_strength=0.42, roughness=0.52, jpeg_quality=82
        ),
        "gore_wet": pbr.make_pbr_textured_material(
            "AcidSlimeWet", slime_a, roughness=0.16, jpeg_quality=80
        ),
        "bone": pbr.make_pbr_textured_material(
            "StainedBone", bone_a, roughness=0.50, jpeg_quality=80
        ),
        "cloth": pbr.make_pbr_textured_material(
            "SlimyRags", cloth_a, bump_map=cloth_b, bump_strength=0.34, roughness=0.76, jpeg_quality=82
        ),
        "pants": pbr.make_pbr_textured_material(
            "MuddyOlivePants", pants_a, roughness=0.84, jpeg_quality=80
        ),
        "leather": pbr.make_pbr_textured_material(
            "SwampBoots", boot_a, roughness=0.70, jpeg_quality=78
        ),
        "eye_glow": make_material(
            bpy,
            "AcidEyes",
            "#78ff20",
            roughness=0.10,
            emission_hex="#62ff14",
            emission_strength=5.6,
        ),
        "acid_sac": pbr.make_pbr_textured_material(
            "AcidPustule",
            sac_a,
            bump_map=sac_b,
            bump_strength=0.42,
            roughness=0.14,
            emission_color=(0.28, 0.94, 0.08),
            emission_strength=0.82,
            jpeg_quality=82,
        ),
    }


# ---------------------------------------------------------------------------
# Entrypoint: build_model(bpy, params)
# ---------------------------------------------------------------------------


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "zombie-roamer"))
    if variant not in ("zombie-roamer", "zombie-sprinter", "zombie-nuker", "zombie-spitter"):
        raise ValueError(f"Unsupported zombie variant: {variant}")

    mats = build_palette(bpy, variant)

    if variant == "zombie-roamer":
        hip_z = 0.86
        hip_x = 0.11
        torso_h = 0.65
        head_pivot = (0.0, -0.05, 0.65)
        arm_l_pivot = (-0.24, -0.02, 0.54)
        arm_r_pivot = (0.24, -0.02, 0.54)
        torso_cfg = dict(
            torso_height=torso_h,
            hunch_fwd=0.075,
            chest_w=0.215,
            chest_d=0.145,
            waist_w=0.158,
            waist_d=0.120,
            belly_bulge=0.0,
        )
        head_cfg = dict(head_scale=(1.12, 1.12, 1.10), jaw_open=0.032, head_pitch=0.12, head_roll=0.06)
        arm_cfg = dict(
            arm_length=0.64,
            thickness=1.02,
            reach_fwd=0.27,
            elbow_back=0.045,
            sleeve_ratio=0.64,
        )
        leg_cfg = dict(thickness=1.0, knee_fwd=0.055, stance_splay=0.024)

    elif variant == "zombie-sprinter":
        hip_z = 0.84
        hip_x = 0.105
        torso_h = 0.58
        head_pivot = (0.0, -0.11, 0.58)
        arm_l_pivot = (-0.215, -0.06, 0.48)
        arm_r_pivot = (0.215, -0.06, 0.48)
        torso_cfg = dict(
            torso_height=torso_h,
            hunch_fwd=0.135,
            chest_w=0.195,
            chest_d=0.132,
            waist_w=0.138,
            waist_d=0.105,
            belly_bulge=0.0,
        )
        head_cfg = dict(head_scale=(1.06, 1.14, 1.06), jaw_open=0.046, head_pitch=0.18, head_roll=-0.06)
        arm_cfg = dict(
            arm_length=0.64,
            thickness=0.92,
            reach_fwd=0.31,
            elbow_back=0.055,
            sleeve_ratio=0.38,
        )
        leg_cfg = dict(thickness=0.90, knee_fwd=0.080, stance_splay=0.028)

    elif variant == "zombie-nuker":
        hip_z = 0.86
        hip_x = 0.15
        torso_h = 0.68
        head_pivot = (0.0, -0.09, 0.67)
        arm_l_pivot = (-0.32, -0.02, 0.56)
        arm_r_pivot = (0.32, -0.02, 0.56)
        torso_cfg = dict(
            torso_height=torso_h,
            hunch_fwd=0.105,
            chest_w=0.295,
            chest_d=0.205,
            waist_w=0.235,
            waist_d=0.185,
            belly_bulge=0.095,
        )
        head_cfg = dict(head_scale=(1.22, 1.18, 1.16), jaw_open=0.038, head_pitch=0.16, head_roll=0.06)
        arm_cfg = dict(
            arm_length=0.70,
            thickness=1.28,
            reach_fwd=0.25,
            elbow_back=0.040,
            sleeve_ratio=0.30,
        )
        leg_cfg = dict(thickness=1.24, knee_fwd=0.060, stance_splay=0.034)

    else:  # "zombie-spitter"
        hip_z = 0.86
        hip_x = 0.10
        torso_h = 0.62
        head_pivot = (0.0, -0.09, 0.62)
        arm_l_pivot = (-0.21, -0.03, 0.51)
        arm_r_pivot = (0.21, -0.03, 0.51)
        torso_cfg = dict(
            torso_height=torso_h,
            hunch_fwd=0.110,
            chest_w=0.188,
            chest_d=0.135,
            waist_w=0.136,
            waist_d=0.108,
            belly_bulge=0.0,
        )
        head_cfg = dict(head_scale=(1.08, 1.16, 1.12), jaw_open=0.052, head_pitch=0.14, head_roll=-0.04)
        arm_cfg = dict(
            arm_length=0.66,
            thickness=0.88,
            reach_fwd=0.28,
            elbow_back=0.050,
            sleeve_ratio=0.52,
        )
        leg_cfg = dict(thickness=0.88, knee_fwd=0.060, stance_splay=0.022)

    # Root Empty: BodyPivot (all upper-body parts rotate cleanly around hip/waist pivot)
    body_pivot = bpy.data.objects.new("BodyPivot", None)
    bpy.context.scene.collection.objects.link(body_pivot)
    body_pivot.location = Vector((0.0, 0.0, hip_z))

    # Upper body children of BodyPivot
    build_torso_object(bpy, body_pivot, mats, variant=variant, **torso_cfg)
    build_head_assembly(bpy, body_pivot, head_pivot, mats, variant=variant, **head_cfg)

    build_arm_object(
        bpy,
        "ArmL",
        -1.0,
        body_pivot,
        arm_l_pivot,
        mats,
        variant=variant,
        asymmetry=0.75,
        **arm_cfg,
    )
    build_arm_object(
        bpy,
        "ArmR",
        1.0,
        body_pivot,
        arm_r_pivot,
        mats,
        variant=variant,
        asymmetry=-0.45,
        **arm_cfg,
    )

    if variant == "zombie-nuker":
        build_nuker_sac(bpy, body_pivot, (0.0, -0.18, 0.34), mats)

    # Root-level Legs (exact hip pivot origins, flat boot soles at z = 0.0)
    build_leg_object(
        bpy,
        "LegL",
        -1.0,
        (-hip_x, 0.0, hip_z),
        mats,
        variant=variant,
        torn_knee=True,
        **leg_cfg,
    )
    build_leg_object(
        bpy,
        "LegR",
        1.0,
        (hip_x, 0.0, hip_z),
        mats,
        variant=variant,
        torn_knee=False,
        **leg_cfg,
    )
