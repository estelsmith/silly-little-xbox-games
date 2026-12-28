"""Procedural Blender UV-PBR organic generators for the 5 expanded Primal Survival dinosaurs.

Variants (via params["variant"]):
  - "pteranodon" : Sleek swept-crest coastal flyer with veined patagium Dino_WingL/R & WingFlap anim
  - "stego"      : Arched-spine Stegosaurus with sculpted ridged dorsal plates & 4 curved thagomizer spikes
  - "anky"       : Low wide armored Ankylosaurus carapace with side spikes & heavy fused bony tail club
  - "carno"      : Deep-snouted crimson bull-horned Carnotaurus with articulated Dino_Jaw & serrated teeth
  - "megalodon"  : Hydrodynamic counter-shaded apex shark with wet skin, gill slits, fins & articulated Dino_Jaw
"""

from __future__ import annotations

import math
import os
import sys
from typing import Any

import bmesh
from mathutils import Euler, Matrix, Vector

_MODELS_DIR = os.path.dirname(os.path.abspath(__file__))
if _MODELS_DIR not in sys.path:
    sys.path.insert(0, _MODELS_DIR)

from _pbr_primal import (  # noqa: E402
    add_surface_displacement,
    auto_uv_box_project,
    auto_uv_cylindrical_project,
    make_dino_armor_pbr,
    make_dino_scale_pbr,
    make_shark_skin_pbr,
    make_wing_membrane_pbr,
    smooth_mesh_organic,
)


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
    roughness: float = 0.50,
    metallic: float = 0.0,
    emission_hex: str | None = None,
    emission_strength: float = 0.0,
) -> Any:
    """Lightweight Principled BSDF for tiny glossy accents (eyes, enamel teeth, mouth interior, gills)."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        r, g, b = hex_color(hex_str)
        bsdf.inputs["Base Color"].default_value = (r, g, b, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if emission_hex is not None and emission_strength > 0.0:
            er, eg, eb = hex_color(emission_hex)
            if "Emission Color" in bsdf.inputs:
                bsdf.inputs["Emission Color"].default_value = (er, eg, eb, 1.0)
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def make_root_empty(bpy: Any, name: str = "Dino_Root") -> Any:
    root = bpy.data.objects.new(name, None)
    root.location = (0.0, 0.0, 0.0)
    bpy.context.scene.collection.objects.link(root)
    return root


def add_unified_rotation_action(
    bpy: Any,
    clip_name: str,
    tracks: list[tuple[Any, list[tuple[int, tuple[float, float, float]]]]],
    *,
    fps: int = 24,
) -> None:
    bpy.context.scene.render.fps = fps
    action = bpy.data.actions.new(name=clip_name)
    for obj, keyframes in tracks:
        if obj.animation_data is None:
            obj.animation_data_create()
        obj.animation_data.action = action
        slot = None
        if hasattr(action, "slots"):
            slot = action.slots.new(id_type="OBJECT", name=obj.name)
            obj.animation_data.action_slot = slot
        for frame, euler in keyframes:
            obj.rotation_euler = euler
            obj.keyframe_insert(data_path="rotation_euler", frame=frame)
        obj.rotation_euler = keyframes[0][1]
        nla_track = obj.animation_data.nla_tracks.new()
        nla_track.name = clip_name
        strip = nla_track.strips.new(clip_name, int(keyframes[0][0]), action)
        strip.name = clip_name
        if slot is not None and hasattr(strip, "action_slot"):
            strip.action_slot = slot
        obj.animation_data.action = None


# ---------------------------------------------------------------------------
# Specialized Organic UV Projection Helpers (Headless-Safe BMesh)
# ---------------------------------------------------------------------------


def _eval_piecewise_z(y_val: float, curve: list[tuple[float, float]]) -> float:
    if len(curve) == 1:
        return curve[0][1]
    if y_val <= curve[0][0]:
        return curve[0][1]
    if y_val >= curve[-1][0]:
        return curve[-1][1]
    for i in range(len(curve) - 1):
        y0, z0 = curve[i]
        y1, z1 = curve[i + 1]
        if y0 <= y_val <= y1:
            t = (y_val - y0) / max(1e-6, y1 - y0)
            return z0 + (z1 - z0) * t
    return curve[-1][1]


def apply_meridian_uvs(
    obj: Any,
    *,
    pivot_world: Vector,
    center_z_curve: list[tuple[float, float]] | None = None,
    scale_u: float = 0.55,
    v_min: float = 0.04,
    v_max: float = 0.96,
) -> Any:
    """Seam-free belly-to-dorsal meridian UV unwrap along Y (v=v_min belly -> v=v_max dorsal)."""
    if obj is None or getattr(obj, "type", None) != "MESH" or obj.data is None:
        return obj
    if len(obj.data.polygons) == 0:
        return obj
    bm = bmesh.new()
    try:
        bm.from_mesh(obj.data)
        uv_layer = bm.loops.layers.uv.verify()
        inv_pi = 1.0 / math.pi
        v_span = v_max - v_min
        for face in bm.faces:
            for loop in face.loops:
                co = loop.vert.co
                wx = co.x + pivot_world.x
                wy = co.y + pivot_world.y
                wz = co.z + pivot_world.z
                cz = _eval_piecewise_z(wy, center_z_curve) if center_z_curve else pivot_world.z
                dz = wz - cz
                theta = math.atan2(abs(wx), -dz)  # 0 at belly (-Z), pi at dorsal (+Z)
                u = wy * scale_u
                v = v_min + v_span * (theta * inv_pi)
                loop[uv_layer].uv = (u, v)
        bm.to_mesh(obj.data)
    finally:
        bm.free()
    obj.data.update()
    return obj


def apply_planar_xy_uvs(
    obj: Any,
    *,
    scale_u: float = 0.55,
    scale_v: float = 0.55,
    mirror_x: bool = True,
) -> Any:
    """Smooth top-down planar UV unwrap (ideal for Pteranodon wing patagium & shark pectorals)."""
    if obj is None or getattr(obj, "type", None) != "MESH" or obj.data is None:
        return obj
    if len(obj.data.polygons) == 0:
        return obj
    bm = bmesh.new()
    try:
        bm.from_mesh(obj.data)
        uv_layer = bm.loops.layers.uv.verify()
        for face in bm.faces:
            for loop in face.loops:
                co = loop.vert.co
                ux = abs(co.x) if mirror_x else co.x
                loop[uv_layer].uv = (ux * scale_u, co.y * scale_v)
        bm.to_mesh(obj.data)
    finally:
        bm.free()
    obj.data.update()
    return obj


def apply_planar_yz_uvs(
    obj: Any,
    *,
    scale_u: float = 0.9,
    scale_v: float = 0.9,
) -> Any:
    """Side-profile planar UV unwrap (ideal for Stego plates, Pteranodon crest, shark dorsal/caudal fins)."""
    if obj is None or getattr(obj, "type", None) != "MESH" or obj.data is None:
        return obj
    if len(obj.data.polygons) == 0:
        return obj
    bm = bmesh.new()
    try:
        bm.from_mesh(obj.data)
        uv_layer = bm.loops.layers.uv.verify()
        for face in bm.faces:
            for loop in face.loops:
                co = loop.vert.co
                loop[uv_layer].uv = (co.y * scale_u, co.z * scale_v)
        bm.to_mesh(obj.data)
    finally:
        bm.free()
    obj.data.update()
    return obj


def make_organic_profile(
    segments: int = 12,
    *,
    dorsal_peak: float = 0.0,
    ventral_flat: float = 0.0,
    lateral_keel: float = 0.0,
) -> list[tuple[float, float]]:
    """Generate a smooth closed anatomical cross-section profile in [-1..1] x [-1..1]."""
    pts: list[tuple[float, float]] = []
    for i in range(segments):
        ang = (2.0 * math.pi * i) / segments
        px = math.sin(ang)
        pz = math.cos(ang)
        if pz > 0.0 and dorsal_peak != 0.0:
            pz += dorsal_peak * (pz ** 2.2)
        if pz < 0.0 and ventral_flat > 0.0:
            pz *= 1.0 - ventral_flat * ((-pz) ** 1.6)
        if lateral_keel != 0.0:
            px *= 1.0 + lateral_keel * (1.0 - abs(pz)) ** 2
        pts.append((px, pz))
    return pts


TORSO_ARCH_12 = make_organic_profile(12, dorsal_peak=0.06, ventral_flat=0.08)
SHARK_BODY_12 = make_organic_profile(12, dorsal_peak=0.08, ventral_flat=0.14, lateral_keel=0.04)
ANKY_DOME_12 = make_organic_profile(12, dorsal_peak=0.12, ventral_flat=0.22)
CARNO_TORSO_12 = make_organic_profile(12, dorsal_peak=0.05, ventral_flat=0.06)
CARNO_SNOUT_12 = make_organic_profile(12, dorsal_peak=0.03, ventral_flat=0.38)
CARNO_JAW_12 = make_organic_profile(12, dorsal_peak=-0.16, ventral_flat=0.22)


class PartBuilder:
    """Articulated dinosaur sub-part built as an Empty parent with smooth UV-mapped child meshes."""

    def __init__(
        self,
        name: str,
        pivot: tuple[float, float, float],
        *,
        parent: Any = None,
        parent_pivot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    ) -> None:
        self.name = name
        self.pivot = Vector(pivot)
        self.parent = parent
        self.parent_pivot = Vector(parent_pivot)
        self._bms: dict[str, bmesh.types.BMesh] = {}
        self._mats: dict[str, Any] = {}
        self._opts: dict[str, dict[str, Any]] = {}
        self._order: list[str] = []

    def configure_material(
        self,
        mat: Any,
        *,
        subdiv: int = 0,
        bevel_width: float = 0.0,
        crease_deg: float = 54.0,
        uv_mode: str = "box",
        uv_scale: float = 0.85,
        uv_scale_v: float | None = None,
        center_z_curve: list[tuple[float, float]] | None = None,
        disp_amp: float = 0.0,
        disp_freq: float = 4.5,
        disp_seed: int = 1,
    ) -> None:
        """Configure per-material organic smoothing, displacement & UV projection options."""
        self._opts[mat.name] = {
            "subdiv": subdiv,
            "bevel_width": bevel_width,
            "crease_deg": crease_deg,
            "uv_mode": uv_mode,
            "uv_scale": uv_scale,
            "uv_scale_v": uv_scale_v if uv_scale_v is not None else uv_scale,
            "center_z_curve": center_z_curve,
            "disp_amp": disp_amp,
            "disp_freq": disp_freq,
            "disp_seed": disp_seed,
        }

    def _get_bm(self, mat: Any) -> bmesh.types.BMesh:
        key = mat.name
        if key not in self._bms:
            self._bms[key] = bmesh.new()
            self._mats[key] = mat
            self._order.append(key)
        return self._bms[key]

    def _merge(self, tmp: bmesh.types.BMesh, mat: Any) -> None:
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        dst = self._get_bm(mat)
        tmp.verts.index_update()
        vert_map = {v.index: dst.verts.new(v.co - self.pivot) for v in tmp.verts}
        for f in tmp.faces:
            try:
                dst.faces.new([vert_map[v.index] for v in f.verts])
            except ValueError:
                pass
        tmp.free()

    def add_blob(
        self,
        mat: Any,
        loc: tuple[float, float, float],
        scale: tuple[float, float, float],
        rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
        subdivisions: int = 2,
    ) -> None:
        tmp = bmesh.new()
        bmesh.ops.create_icosphere(tmp, subdivisions=subdivisions, radius=1.0)
        bmesh.ops.transform(
            tmp, matrix=Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0)), verts=tmp.verts
        )
        xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
        bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
        self._merge(tmp, mat)

    def add_scute_boss(
        self,
        mat: Any,
        loc: tuple[float, float, float],
        scale: tuple[float, float, float],
        rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
        ridge_peak: float = 0.38,
    ) -> None:
        """Sculpted keeled osteoderm boss (broad domed base rising to a subtle longitudinal keel)."""
        tmp = bmesh.new()
        segs = 8
        rings_spec = [
            (0.0, 1.00, 1.00),
            (0.45, 0.72, 0.84),
            (0.86, 0.28, 0.54),
        ]
        rings: list[list[Any]] = []
        for z_frac, rx, ry in rings_spec:
            ring = []
            for i in range(segs):
                a = (2.0 * math.pi * i) / segs
                ring.append(tmp.verts.new((math.sin(a) * rx, math.cos(a) * ry, z_frac)))
            rings.append(ring)
        for r_idx in range(len(rings) - 1):
            r0, r1 = rings[r_idx], rings[r_idx + 1]
            for i in range(segs):
                inext = (i + 1) % segs
                tmp.faces.new((r0[i], r0[inext], r1[inext], r1[i]))
        top_v = tmp.verts.new((0.0, 0.0, 1.0 + ridge_peak))
        bot_v = tmp.verts.new((0.0, 0.0, -0.15))
        for i in range(segs):
            inext = (i + 1) % segs
            tmp.faces.new((rings[-1][i], rings[-1][inext], top_v))
            tmp.faces.new((rings[0][inext], rings[0][i], bot_v))
        bmesh.ops.transform(
            tmp, matrix=Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0)), verts=tmp.verts
        )
        xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
        bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
        self._merge(tmp, mat)

    def add_taper(
        self,
        mat: Any,
        p0: tuple[float, float, float],
        p1: tuple[float, float, float],
        r0: float,
        r1: float,
        segments: int = 10,
        scale_x: float = 1.0,
    ) -> None:
        v0 = Vector(p0)
        v1 = Vector(p1)
        delta = v1 - v0
        length = delta.length
        if length < 1e-6:
            return
        mid = (v0 + v1) * 0.5
        quat = Vector((0.0, 0.0, 1.0)).rotation_difference(delta.normalized())
        tmp = bmesh.new()
        bmesh.ops.create_cone(
            tmp,
            cap_ends=True,
            cap_tris=True,
            segments=segments,
            radius1=r0,
            radius2=r1,
            depth=length,
        )
        if abs(scale_x - 1.0) > 1e-4:
            bmesh.ops.transform(
                tmp, matrix=Matrix.Diagonal((scale_x, 1.0, 1.0, 1.0)), verts=tmp.verts
            )
        xform = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
        bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
        self._merge(tmp, mat)

    def add_vertical_limb(
        self,
        mat: Any,
        stations: list[tuple[tuple[float, float, float], float, float]],
        *,
        segments: int = 10,
    ) -> None:
        """Loft a smooth leg chain with world-aligned horizontal cross-sections [(pos, rx_width, ry_depth)]."""
        if len(stations) < 2:
            return
        tmp = bmesh.new()
        rings: list[list[Any]] = []
        for (px, py, pz), rx, ry in stations:
            ring = []
            for k in range(segments):
                ang = (2.0 * math.pi * k) / segments
                ring.append(tmp.verts.new((px + math.cos(ang) * rx, py + math.sin(ang) * ry, pz)))
            rings.append(ring)
        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for k in range(segments):
                kn = (k + 1) % segments
                tmp.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
        p0, rx0, ry0 = stations[0]
        p1, rx1, ry1 = stations[-1]
        top_pole = tmp.verts.new((p0[0], p0[1], p0[2] + min(rx0, ry0) * 0.45))
        bot_pole = tmp.verts.new((p1[0], p1[1], p1[2] - min(rx1, ry1) * 0.12))
        for k in range(segments):
            kn = (k + 1) % segments
            tmp.faces.new((rings[0][k], rings[0][kn], top_pole))
            tmp.faces.new((rings[-1][kn], rings[-1][k], bot_pole))
        self._merge(tmp, mat)

    def add_curved_tube(
        self,
        mat: Any,
        stations: list[tuple[tuple[float, float, float], float, float]],
        *,
        segments: int = 10,
        cap_start: bool = True,
        cap_end: bool = True,
        end_tip_extend: float = 0.0,
    ) -> None:
        """Loft a smooth continuous curved organic tube through [(pos_xyz, rx, rz), ...]."""
        if len(stations) < 2:
            return
        tmp = bmesh.new()
        pts = [Vector(s[0]) for s in stations]
        n_st = len(pts)

        tangents: list[Vector] = []
        for i in range(n_st):
            if i == 0:
                t = pts[1] - pts[0]
            elif i == n_st - 1:
                t = pts[-1] - pts[-2]
            else:
                t = pts[i + 1] - pts[i - 1]
            t = t.normalized() if t.length >= 1e-6 else Vector((0.0, 1.0, 0.0))
            tangents.append(t)

        t0 = tangents[0]
        ref = Vector((0.0, 0.0, 1.0)) if abs(t0.z) < 0.92 else Vector((1.0, 0.0, 0.0))
        right = t0.cross(ref).normalized()
        up = right.cross(t0).normalized()

        rings: list[list[Any]] = []
        for i, ((_p, rx, rz), pt, tang) in enumerate(zip(stations, pts, tangents)):
            if i > 0:
                q = tangents[i - 1].rotation_difference(tang)
                right = (q @ right).normalized()
                up = tang.cross(right).normalized()
                right = up.cross(tang).normalized()
            ring = []
            for k in range(segments):
                ang = (2.0 * math.pi * k) / segments
                offset = right * (math.cos(ang) * rx) + up * (math.sin(ang) * rz)
                ring.append(tmp.verts.new(pt + offset))
            rings.append(ring)

        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for k in range(segments):
                kn = (k + 1) % segments
                tmp.faces.new((r0[k], r0[kn], r1[kn], r1[k]))

        if cap_start:
            pole0 = tmp.verts.new(pts[0] - tangents[0] * (min(stations[0][1], stations[0][2]) * 0.22))
            for k in range(segments):
                kn = (k + 1) % segments
                tmp.faces.new((rings[0][kn], rings[0][k], pole0))
        if cap_end:
            ext = end_tip_extend if end_tip_extend > 0.0 else min(stations[-1][1], stations[-1][2]) * 0.30
            pole1 = tmp.verts.new(pts[-1] + tangents[-1] * ext)
            for k in range(segments):
                kn = (k + 1) % segments
                tmp.faces.new((rings[-1][k], rings[-1][kn], pole1))

        self._merge(tmp, mat)

    def add_loft(
        self,
        mat: Any,
        sections: list[tuple[float, float, float, float]],
        profile: list[tuple[float, float]],
        *,
        bulge_front: float = 0.08,
        bulge_rear: float = 0.08,
    ) -> None:
        """Loft a smooth organic body along Y with domed rounded end-caps (zero n-gon pinching)."""
        tmp = bmesh.new()
        rings: list[list[Any]] = []
        for y, cz, rx, rz in sections:
            rings.append([tmp.verts.new((px * rx, y, cz + pz * rz)) for px, pz in profile])
        n = len(profile)
        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for k in range(n):
                kn = (k + 1) % n
                tmp.faces.new((r0[k], r0[kn], r1[kn], r1[k]))

        y0, cz0, rx0, rz0 = sections[0]
        dir_front = -1.0 if sections[-1][0] >= sections[0][0] else 1.0
        mid_f = [
            tmp.verts.new((px * rx0 * 0.56, y0 + dir_front * bulge_front * 0.65, cz0 + pz * rz0 * 0.56))
            for px, pz in profile
        ]
        pole_f = tmp.verts.new((0.0, y0 + dir_front * bulge_front, cz0))
        for k in range(n):
            kn = (k + 1) % n
            tmp.faces.new((rings[0][kn], rings[0][k], mid_f[k], mid_f[kn]))
            tmp.faces.new((mid_f[kn], mid_f[k], pole_f))

        y1, cz1, rx1, rz1 = sections[-1]
        dir_rear = -dir_front
        mid_r = [
            tmp.verts.new((px * rx1 * 0.56, y1 + dir_rear * bulge_rear * 0.65, cz1 + pz * rz1 * 0.56))
            for px, pz in profile
        ]
        pole_r = tmp.verts.new((0.0, y1 + dir_rear * bulge_rear, cz1))
        for k in range(n):
            kn = (k + 1) % n
            tmp.faces.new((rings[-1][k], rings[-1][kn], mid_r[kn], mid_r[k]))
            tmp.faces.new((mid_r[k], mid_r[kn], pole_r))

        self._merge(tmp, mat)

    def add_sculpted_plate(
        self,
        mat: Any,
        pts_yz: list[tuple[float, float]],
        cx: float,
        base_half_thick: float,
        rim_half_thick: float = 0.012,
        *,
        tilt_x: float = 0.0,
    ) -> None:
        """Build a 3D beveled armor plate / dorsal fin / cranial crest with raised central spine ridge."""
        tmp = bmesh.new()
        n = len(pts_yz)
        cy = sum(p[0] for p in pts_yz) / n
        cz = sum(p[1] for p in pts_yz) / n
        z_min = min(p[1] for p in pts_yz)
        z_max = max(p[1] for p in pts_yz)
        z_span = max(1e-5, z_max - z_min)

        outer_l: list[Any] = []
        outer_r: list[Any] = []
        inner_l: list[Any] = []
        inner_r: list[Any] = []

        for py, pz in pts_yz:
            frac_h = (pz - z_min) / z_span
            x_shift = tilt_x * (pz - z_min)
            ht = rim_half_thick * (1.35 - 0.55 * frac_h)
            outer_l.append(tmp.verts.new((cx + x_shift - ht, py, pz)))
            outer_r.append(tmp.verts.new((cx + x_shift + ht, py, pz)))

            iy = cy + (py - cy) * 0.46
            iz = cz + (pz - cz) * 0.46
            ifrac = (iz - z_min) / z_span
            ix_shift = tilt_x * (iz - z_min)
            iht = base_half_thick * (1.08 - 0.38 * ifrac)
            inner_l.append(tmp.verts.new((cx + ix_shift - iht, iy, iz)))
            inner_r.append(tmp.verts.new((cx + ix_shift + iht, iy, iz)))

        center_x = cx + tilt_x * (cz - z_min)
        hub_l = tmp.verts.new((center_x - base_half_thick * 1.12, cy, cz))
        hub_r = tmp.verts.new((center_x + base_half_thick * 1.12, cy, cz))

        for i in range(n):
            j = (i + 1) % n
            tmp.faces.new((outer_l[i], outer_l[j], outer_r[j], outer_r[i]))
            tmp.faces.new((outer_l[j], outer_l[i], inner_l[i], inner_l[j]))
            tmp.faces.new((outer_r[i], outer_r[j], inner_r[j], inner_r[i]))
            tmp.faces.new((inner_l[j], inner_l[i], hub_l))
            tmp.faces.new((inner_r[i], inner_r[j], hub_r))

        self._merge(tmp, mat)

    def add_cambered_wing_grid(
        self,
        mat: Any,
        lead_pts: list[tuple[float, float, float]],
        trail_pts: list[tuple[float, float, float]],
        *,
        chord_steps: int = 3,
        camber_z: float = 0.055,
        thick_lead: float = 0.022,
        thick_trail: float = 0.007,
    ) -> None:
        """Build a solid cambered airfoil membrane grid between leading & trailing edge polylines."""
        n_span = len(lead_pts)
        if n_span < 2 or len(trail_pts) != n_span:
            return
        tmp = bmesh.new()
        top_grid: list[list[Any]] = []
        bot_grid: list[list[Any]] = []

        for s in range(n_span):
            p_l = Vector(lead_pts[s])
            p_t = Vector(trail_pts[s])
            span_t = s / float(n_span - 1)
            span_scale = 1.0 - 0.45 * (span_t ** 1.4)
            row_t: list[Any] = []
            row_b: list[Any] = []
            for c in range(chord_steps + 1):
                u = c / float(chord_steps)
                pos = p_l.lerp(p_t, u)
                arch = math.sin(u * math.pi) * (1.0 - 0.3 * u) * camber_z * span_scale
                ht = (thick_lead * (1.0 - u) + thick_trail * u) * (0.75 + 0.25 * span_scale)
                row_t.append(tmp.verts.new((pos.x, pos.y, pos.z + arch + ht)))
                row_b.append(tmp.verts.new((pos.x, pos.y, pos.z + arch - ht)))
            top_grid.append(row_t)
            bot_grid.append(row_b)

        for s in range(n_span - 1):
            for c in range(chord_steps):
                tmp.faces.new((
                    top_grid[s][c],
                    top_grid[s + 1][c],
                    top_grid[s + 1][c + 1],
                    top_grid[s][c + 1],
                ))
                tmp.faces.new((
                    bot_grid[s][c],
                    bot_grid[s][c + 1],
                    bot_grid[s + 1][c + 1],
                    bot_grid[s + 1][c],
                ))

        for s in range(n_span - 1):
            tmp.faces.new((top_grid[s][0], bot_grid[s][0], bot_grid[s + 1][0], top_grid[s + 1][0]))
            tmp.faces.new((
                top_grid[s + 1][chord_steps],
                bot_grid[s + 1][chord_steps],
                bot_grid[s][chord_steps],
                top_grid[s][chord_steps],
            ))
        for c in range(chord_steps):
            tmp.faces.new((top_grid[0][c + 1], bot_grid[0][c + 1], bot_grid[0][c], top_grid[0][c]))
            tmp.faces.new((
                top_grid[n_span - 1][c],
                bot_grid[n_span - 1][c],
                bot_grid[n_span - 1][c + 1],
                top_grid[n_span - 1][c + 1],
            ))

        self._merge(tmp, mat)

    def add_shark_tooth(
        self,
        mat: Any,
        base_pos: tuple[float, float, float],
        tip_pos: tuple[float, float, float],
        width: float,
        thick: float,
    ) -> None:
        """Sculpted triangular bladed shark/theropod tooth tapering to a sharp point."""
        v0 = Vector(base_pos)
        v1 = Vector(tip_pos)
        axis = v1 - v0
        if axis.length < 1e-6:
            return
        tang = axis.normalized()
        side = Vector((0.0, 1.0, 0.0))
        if abs(tang.dot(side)) > 0.9:
            side = Vector((1.0, 0.0, 0.0))
        perp = tang.cross(side).normalized()
        blade = perp.cross(tang).normalized()

        tmp = bmesh.new()
        b_f = tmp.verts.new(v0 + blade * (width * 0.5))
        b_o = tmp.verts.new(v0 + perp * (thick * 0.5))
        b_r = tmp.verts.new(v0 - blade * (width * 0.5))
        b_i = tmp.verts.new(v0 - perp * (thick * 0.5))
        tip = tmp.verts.new(v1)
        base_c = tmp.verts.new(v0 - tang * (thick * 0.3))

        ring = [b_f, b_o, b_r, b_i]
        for k in range(4):
            kn = (k + 1) % 4
            tmp.faces.new((ring[k], ring[kn], tip))
            tmp.faces.new((ring[kn], ring[k], base_c))
        self._merge(tmp, mat)

    def finish(self, bpy: Any) -> Any:
        pivot_obj = bpy.data.objects.new(self.name, None)
        pivot_obj.location = self.pivot - self.parent_pivot
        if self.parent is not None:
            pivot_obj.parent = self.parent
        bpy.context.scene.collection.objects.link(pivot_obj)

        for idx, key in enumerate(self._order):
            bm = self._bms[key]
            mat = self._mats[key]
            if len(bm.verts) > 0:
                bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
                bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            mesh_name = f"{self.name}_{idx}_{key}"
            mesh = bpy.data.meshes.new(mesh_name)
            bm.to_mesh(mesh)
            bm.free()

            child = bpy.data.objects.new(mesh_name, mesh)
            child.location = (0.0, 0.0, 0.0)
            child.parent = pivot_obj
            bpy.context.scene.collection.objects.link(child)
            child.data.materials.append(mat)

            opts = self._opts.get(key, {})
            subdiv = int(opts.get("subdiv", 0))
            bevel_width = float(opts.get("bevel_width", 0.0))
            crease_deg = float(opts.get("crease_deg", 56.0))
            disp_amp = float(opts.get("disp_amp", 0.0))
            disp_freq = float(opts.get("disp_freq", 4.5))
            disp_seed = int(opts.get("disp_seed", 1))
            uv_mode = str(opts.get("uv_mode", "box"))
            uv_scale = float(opts.get("uv_scale", 0.85))
            uv_scale_v = float(opts.get("uv_scale_v", uv_scale))
            center_z_curve = opts.get("center_z_curve")

            smooth_mesh_organic(
                child,
                subdiv=subdiv,
                bevel_width=bevel_width,
                crease_angle_deg=crease_deg,
            )
            if disp_amp > 1e-6:
                add_surface_displacement(child, amplitude=disp_amp, freq=disp_freq, seed=disp_seed)
                smooth_mesh_organic(child, subdiv=0, bevel_width=0.0, crease_angle_deg=crease_deg)

            if uv_mode == "meridian":
                apply_meridian_uvs(
                    child,
                    pivot_world=self.pivot,
                    center_z_curve=center_z_curve,
                    scale_u=uv_scale,
                )
            elif uv_mode == "planar_xy":
                apply_planar_xy_uvs(child, scale_u=uv_scale, scale_v=uv_scale_v)
            elif uv_mode == "planar_yz":
                apply_planar_yz_uvs(child, scale_u=uv_scale, scale_v=uv_scale_v)
            elif uv_mode == "cyl_z":
                auto_uv_cylindrical_project(child, axis="Z", scale_u=uv_scale, scale_v=uv_scale_v)
            else:
                auto_uv_box_project(child, scale=uv_scale)

        self._bms.clear()
        return pivot_obj


# ---------------------------------------------------------------------------
# 1. PTERANODON (pivot: bottom-center, targetHeight: 1.45, maxTri: 5000)
# ---------------------------------------------------------------------------
def build_pteranodon(bpy: Any) -> None:
    """Sleek smooth UV-PBR Primal Survival Pteranodon facing -Y with swept crest, veined wings & WingFlap anim."""
    mat_hide = make_dino_scale_pbr(
        bpy,
        "PteraHideSlateTeal",
        "#426B74",
        "#27464E",
        belly_hex="#D8CBA6",
        scale_freq=22.0,
        roughness=0.56,
        bump=0.72,
        seed=41,
        size=512,
    )
    mat_wing = make_wing_membrane_pbr(
        bpy,
        "PteraWingMembrane",
        "#C28848",
        "#763D22",
        roughness=0.56,
        bump=0.68,
        seed=42,
        size=256,
    )
    mat_crest = make_dino_armor_pbr(
        bpy,
        "PteraCrestCrimson",
        "#B83C26",
        "#E68440",
        roughness=0.46,
        bump=0.74,
        seed=43,
        size=256,
    )
    mat_beak = make_dino_armor_pbr(
        bpy,
        "PteraBeakOchre",
        "#D89B2E",
        "#F2D272",
        roughness=0.38,
        bump=0.56,
        seed=44,
        size=256,
    )
    mat_eye = make_material(
        bpy,
        "PteraEyeAmber",
        "#FFBE2E",
        roughness=0.14,
        emission_hex="#FFB020",
        emission_strength=0.55,
    )

    root = make_root_empty(bpy)

    # --- Dino_Body (aerodynamic keel-chested pterosaur fuselage) ---
    body = PartBuilder("Dino_Body", (0.0, 0.0, 0.82), parent=root)
    body.configure_material(
        mat_hide,
        subdiv=1,
        crease_deg=60.0,
        uv_mode="meridian",
        uv_scale=0.85,
        center_z_curve=[(-0.55, 0.89), (-0.15, 0.86), (0.30, 0.77), (0.85, 0.66)],
        disp_amp=0.004,
        disp_freq=5.0,
        disp_seed=401,
    )
    body.add_loft(
        mat_hide,
        [
            (-0.56, 0.90, 0.17, 0.18),
            (-0.34, 0.88, 0.26, 0.25),
            (-0.08, 0.85, 0.29, 0.26),
            (0.24, 0.78, 0.24, 0.21),
            (0.56, 0.71, 0.16, 0.14),
            (0.84, 0.66, 0.08, 0.08),
        ],
        TORSO_ARCH_12,
        bulge_front=0.07,
        bulge_rear=0.06,
    )
    body_obj = body.finish(bpy)

    # --- Dino_Head (graceful S-curved neck, sleek cranium, long spear beak & dramatic swept crest) ---
    head = PartBuilder("Dino_Head", (0.0, -0.48, 0.92), parent=root)
    head.configure_material(
        mat_hide,
        subdiv=1,
        crease_deg=58.0,
        uv_mode="meridian",
        uv_scale=0.95,
        center_z_curve=[(-1.12, 1.15), (-0.78, 1.08), (-0.30, 0.88)],
    )
    head.configure_material(mat_beak, subdiv=0, crease_deg=52.0, uv_mode="box", uv_scale=1.2)
    head.configure_material(mat_crest, subdiv=0, crease_deg=48.0, uv_mode="planar_yz", uv_scale=0.85)
    head.configure_material(mat_eye, subdiv=0, crease_deg=70.0, uv_mode="box", uv_scale=2.0)

    # Deeply overlapped neck root inside chest -> zero pinch seam!
    head.add_curved_tube(
        mat_hide,
        [
            ((0.0, -0.32, 0.87), 0.175, 0.185),
            ((0.0, -0.52, 0.94), 0.130, 0.142),
            ((0.0, -0.72, 1.08), 0.104, 0.118),
            ((0.0, -0.88, 1.15), 0.106, 0.120),
            ((0.0, -1.06, 1.15), 0.088, 0.098),
        ],
        segments=10,
    )
    for sx in (-1.0, 1.0):
        head.add_blob(mat_hide, (sx * 0.082, -0.95, 1.21), (0.032, 0.075, 0.028), subdivisions=1)

    # Razor-sleek elongated spear beak
    head.add_curved_tube(
        mat_beak,
        [
            ((0.0, -0.98, 1.175), 0.066, 0.070),
            ((0.0, -1.28, 1.160), 0.044, 0.052),
            ((0.0, -1.62, 1.132), 0.024, 0.030),
            ((0.0, -1.98, 1.095), 0.008, 0.011),
        ],
        segments=10,
        end_tip_extend=0.04,
    )
    head.add_curved_tube(
        mat_beak,
        [
            ((0.0, -0.96, 1.100), 0.054, 0.048),
            ((0.0, -1.26, 1.092), 0.036, 0.036),
            ((0.0, -1.58, 1.080), 0.020, 0.022),
            ((0.0, -1.90, 1.068), 0.007, 0.008),
        ],
        segments=8,
        end_tip_extend=0.03,
    )

    # Dramatic swept-back crimson-amber cranial crest blade + reinforced crest spine
    head.add_sculpted_plate(
        mat_crest,
        [
            (-1.04, 1.22),
            (-0.74, 1.40),
            (-0.38, 1.54),
            (-0.02, 1.65),
            (-0.28, 1.34),
            (-0.64, 1.21),
            (-0.90, 1.14),
        ],
        cx=0.0,
        base_half_thick=0.042,
        rim_half_thick=0.010,
    )
    head.add_curved_tube(
        mat_beak,
        [
            ((0.0, -1.00, 1.23), 0.028, 0.034),
            ((0.0, -0.58, 1.42), 0.022, 0.028),
            ((0.0, -0.06, 1.63), 0.010, 0.014),
        ],
        segments=8,
        end_tip_extend=0.03,
    )
    for sx in (-1.0, 1.0):
        head.add_blob(mat_eye, (sx * 0.095, -0.96, 1.185), (0.024, 0.032, 0.030), subdivisions=2)
    head_obj = head.finish(bpy)

    # --- Articulated Dino_WingL / Dino_WingR (wide veined cambered leathery wings!) ---
    wing_objs: dict[str, Any] = {}
    for wname, sx in (("Dino_WingL", -1.0), ("Dino_WingR", 1.0)):
        wpivot = (sx * 0.24, -0.24, 0.88)
        wing = PartBuilder(wname, wpivot, parent=root)
        wing.configure_material(mat_hide, subdiv=0, crease_deg=58.0, uv_mode="box", uv_scale=1.0)
        wing.configure_material(mat_crest, subdiv=0, crease_deg=56.0, uv_mode="box", uv_scale=1.0)
        wing.configure_material(mat_beak, subdiv=0, crease_deg=50.0, uv_mode="box", uv_scale=1.4)
        wing.configure_material(
            mat_wing,
            subdiv=1,
            crease_deg=50.0,
            uv_mode="planar_xy",
            uv_scale=0.45,
            uv_scale_v=0.90,
        )

        # Deep shoulder anchor inside torso -> seamless wing root!
        p_in = (sx * 0.14, -0.22, 0.87)
        p_sh = (sx * 0.26, -0.25, 0.89)
        p_el = (sx * 0.82, -0.34, 0.96)
        p_wr = (sx * 1.46, -0.46, 1.05)
        p_mid = (sx * 2.14, -0.20, 0.98)
        p_tip = (sx * 2.78, 0.16, 0.86)

        wing.add_curved_tube(
            mat_hide,
            [
                (p_in, 0.102, 0.090),
                (p_sh, 0.090, 0.080),
                ((sx * 0.54, -0.29, 0.92), 0.076, 0.068),
                (p_el, 0.068, 0.062),
                ((sx * 1.14, -0.40, 1.01), 0.062, 0.056),
                (p_wr, 0.054, 0.050),
            ],
            segments=9,
        )
        wing.add_curved_tube(
            mat_crest,
            [
                ((sx * 1.40, -0.45, 1.04), 0.052, 0.048),
                (p_wr, 0.048, 0.044),
                ((sx * 1.80, -0.35, 1.03), 0.040, 0.036),
                (p_mid, 0.031, 0.028),
                ((sx * 2.48, -0.02, 0.92), 0.020, 0.018),
                (p_tip, 0.010, 0.010),
            ],
            segments=8,
            end_tip_extend=0.04,
        )

        # 3 small hooked wrist perch claws pointing forward (-Y)
        for ci in (-0.034, 0.0, 0.034):
            wing.add_curved_tube(
                mat_beak,
                [
                    ((p_wr[0] + ci, p_wr[1] - 0.02, p_wr[2]), 0.014, 0.014),
                    ((p_wr[0] + ci * 1.1, p_wr[1] - 0.09, p_wr[2] - 0.01), 0.010, 0.010),
                    ((p_wr[0] + ci * 1.2, p_wr[1] - 0.15, p_wr[2] - 0.06), 0.004, 0.004),
                ],
                segments=6,
                end_tip_extend=0.015,
            )

        lead_line = [
            p_in,
            (sx * 0.54, -0.29, 0.92),
            p_el,
            (sx * 1.14, -0.40, 1.01),
            p_wr,
            (sx * 1.80, -0.35, 1.03),
            p_mid,
            (sx * 2.48, -0.02, 0.92),
            p_tip,
        ]
        trail_line = [
            (sx * 0.14, 0.48, 0.72),
            (sx * 0.46, 0.56, 0.72),
            (sx * 0.76, 0.50, 0.75),
            (sx * 1.10, 0.43, 0.80),
            (sx * 1.40, 0.44, 0.82),
            (sx * 1.76, 0.37, 0.84),
            (sx * 2.08, 0.34, 0.86),
            (sx * 2.44, 0.27, 0.86),
            (sx * 2.76, 0.20, 0.86),
        ]
        if sx < 0:
            lead_line = list(reversed(lead_line))
            trail_line = list(reversed(trail_line))
        wing.add_cambered_wing_grid(
            mat_wing,
            lead_line,
            trail_line,
            chord_steps=3,
            camber_z=0.060,
            thick_lead=0.022,
            thick_trail=0.007,
        )
        wing_objs[wname] = wing.finish(bpy)

    # --- Short rudder tail (deeply overlapped inside rump) ---
    tail = PartBuilder("Dino_Tail", (0.0, 0.80, 0.66), parent=root)
    tail.configure_material(mat_hide, subdiv=0, crease_deg=58.0, uv_mode="box", uv_scale=1.1)
    tail.add_curved_tube(
        mat_hide,
        [
            ((0.0, 0.62, 0.69), 0.095, 0.088),
            ((0.0, 0.88, 0.65), 0.056, 0.050),
            ((0.0, 1.14, 0.62), 0.016, 0.014),
        ],
        segments=8,
        end_tip_extend=0.03,
    )
    tail.finish(bpy)

    # --- Dino_LegL / Dino_LegR (slender perched legs with 3 splayed toes flush at z=0) ---
    for lname, sx in (("Dino_LegL", -1.0), ("Dino_LegR", 1.0)):
        leg = PartBuilder(lname, (sx * 0.16, 0.42, 0.64), parent=root)
        leg.configure_material(mat_hide, subdiv=0, crease_deg=58.0, uv_mode="cyl_z", uv_scale=1.0)
        leg.configure_material(mat_beak, subdiv=0, crease_deg=52.0, uv_mode="box", uv_scale=1.4)
        leg.add_vertical_limb(
            mat_hide,
            [
                ((sx * 0.14, 0.42, 0.70), 0.074, 0.084),
                ((sx * 0.18, 0.34, 0.44), 0.052, 0.058),
                ((sx * 0.18, 0.32, 0.24), 0.038, 0.042),
                ((sx * 0.18, 0.34, 0.04), 0.034, 0.036),
            ],
            segments=8,
        )
        leg.add_blob(mat_beak, (sx * 0.18, 0.34, 0.032), (0.048, 0.052, 0.032), subdivisions=1)
        for yaw in (-0.36, 0.0, 0.36):
            tx = sx * 0.18 + math.sin(yaw) * 0.13
            ty = 0.32 - math.cos(yaw) * 0.13
            leg.add_taper(mat_beak, (sx * 0.18, 0.32, 0.026), (tx, ty, 0.016), 0.018, 0.008, segments=6)
        leg.finish(bpy)

    # --- WingFlap glTF animation (24 frames @ 24fps): powerful soaring downstroke & upstroke ---
    add_unified_rotation_action(
        bpy,
        "WingFlap",
        [
            (wing_objs["Dino_WingL"], [(1, (0.0, 0.0, 0.0)), (7, (0.0, 0.46, -0.06)), (13, (0.0, 0.0, 0.0)), (19, (0.0, -0.54, 0.08)), (25, (0.0, 0.0, 0.0))]),
            (wing_objs["Dino_WingR"], [(1, (0.0, 0.0, 0.0)), (7, (0.0, -0.46, 0.06)), (13, (0.0, 0.0, 0.0)), (19, (0.0, 0.54, -0.08)), (25, (0.0, 0.0, 0.0))]),
            (body_obj, [(1, (0.0, 0.0, 0.0)), (7, (0.06, 0.0, 0.0)), (19, (-0.08, 0.0, 0.0)), (25, (0.0, 0.0, 0.0))]),
            (head_obj, [(1, (0.0, 0.0, 0.0)), (7, (-0.05, 0.0, 0.0)), (19, (0.06, 0.0, 0.0)), (25, (0.0, 0.0, 0.0))]),
        ],
    )


# ---------------------------------------------------------------------------
# 2. STEGO (pivot: bottom-center, targetHeight: 2.85, maxTri: 6800)
# ---------------------------------------------------------------------------
def build_stego(bpy: Any) -> None:
    """Smooth UV-PBR arched-back Primal Survival Stegosaurus with ridged terracotta plates & 4 curved thagomizer spikes."""
    mat_hide = make_dino_scale_pbr(
        bpy,
        "StegoHideOlive",
        "#4E6E42",
        "#324B2B",
        belly_hex="#C6BA92",
        scale_freq=20.0,
        roughness=0.60,
        bump=0.80,
        seed=51,
        size=512,
    )
    mat_plate = make_dino_armor_pbr(
        bpy,
        "StegoPlateTerracotta",
        "#B44B2A",
        "#E59C3C",
        roughness=0.48,
        bump=0.82,
        seed=52,
        size=256,
    )
    mat_spike = make_dino_armor_pbr(
        bpy,
        "StegoThagomizerIvory",
        "#D6C8A2",
        "#F4EED8",
        roughness=0.38,
        bump=0.66,
        seed=53,
        size=256,
    )
    mat_hoof = make_dino_armor_pbr(
        bpy,
        "StegoHoofSlate",
        "#3A3F44",
        "#5E656B",
        roughness=0.68,
        bump=0.70,
        seed=54,
        size=256,
    )
    mat_eye = make_material(
        bpy,
        "StegoEyeAmber",
        "#DC9E2A",
        roughness=0.16,
        emission_hex="#C88218",
        emission_strength=0.28,
    )

    root = make_root_empty(bpy)

    # --- Dino_Body (broad arched herbivore barrel + double alternating rows of sculpted ridged dorsal plates) ---
    body = PartBuilder("Dino_Body", (0.0, 0.0, 1.38), parent=root)
    body.configure_material(
        mat_hide,
        subdiv=1,
        crease_deg=60.0,
        uv_mode="meridian",
        uv_scale=0.52,
        center_z_curve=[(-1.26, 1.04), (-0.64, 1.36), (0.08, 1.58), (0.78, 1.52), (1.30, 1.32)],
        disp_amp=0.008,
        disp_freq=4.0,
        disp_seed=501,
    )
    body.configure_material(
        mat_plate,
        subdiv=0,
        crease_deg=42.0,
        uv_mode="planar_yz",
        uv_scale=0.52,
        uv_scale_v=0.62,
    )

    body.add_loft(
        mat_hide,
        [
            (-1.22, 1.05, 0.36, 0.35),
            (-0.86, 1.25, 0.50, 0.51),
            (-0.40, 1.46, 0.61, 0.64),
            (0.12, 1.62, 0.67, 0.70),
            (0.64, 1.58, 0.61, 0.63),
            (1.04, 1.44, 0.49, 0.50),
            (1.34, 1.34, 0.38, 0.39),
        ],
        TORSO_ARCH_12,
        bulge_front=0.12,
        bulge_rear=0.10,
    )

    # Double alternating rows of bold broad pentagonal kite dorsal plates!
    plate_specs = [
        (-1.12, 1.28, 0.46, 0.38, -0.10, -0.09),
        (-0.84, 1.48, 0.62, 0.48, 0.12, 0.09),
        (-0.50, 1.74, 0.84, 0.58, -0.14, -0.10),
        (-0.14, 1.96, 0.98, 0.66, 0.15, 0.10),
        (0.24, 2.10, 1.06, 0.68, -0.15, -0.10),
        (0.60, 2.06, 0.96, 0.64, 0.15, 0.10),
        (0.94, 1.88, 0.78, 0.54, -0.13, -0.09),
        (1.24, 1.64, 0.60, 0.44, 0.11, 0.09),
    ]
    for py, bz, ph, plen, sx_off, tilt_x in plate_specs:
        pts = [
            (py - plen * 0.34, bz - 0.14),
            (py - plen * 0.52, bz + ph * 0.38),
            (py - plen * 0.22, bz + ph * 0.84),
            (py + plen * 0.06, bz + ph),
            (py + plen * 0.36, bz + ph * 0.76),
            (py + plen * 0.50, bz + ph * 0.36),
            (py + plen * 0.32, bz - 0.14),
        ]
        body.add_sculpted_plate(
            mat_plate,
            pts,
            cx=sx_off,
            base_half_thick=0.058,
            rim_half_thick=0.011,
            tilt_x=tilt_x,
        )
    body.finish(bpy)

    # --- Dino_Head (deeply overlapped grazing neck, sculpted narrow skull, horny beak & neck plates) ---
    head = PartBuilder("Dino_Head", (0.0, -1.16, 1.06), parent=root)
    head.configure_material(
        mat_hide,
        subdiv=1,
        crease_deg=58.0,
        uv_mode="meridian",
        uv_scale=0.72,
        center_z_curve=[(-2.12, 0.84), (-1.64, 0.95), (-0.84, 1.18)],
    )
    head.configure_material(mat_hoof, subdiv=0, crease_deg=50.0, uv_mode="box", uv_scale=1.1)
    head.configure_material(mat_plate, subdiv=0, crease_deg=42.0, uv_mode="planar_yz", uv_scale=0.60)
    head.configure_material(mat_eye, subdiv=0, crease_deg=70.0, uv_mode="box", uv_scale=2.0)

    head.add_curved_tube(
        mat_hide,
        [
            ((0.0, -0.84, 1.16), 0.33, 0.35),
            ((0.0, -1.16, 1.06), 0.27, 0.29),
            ((0.0, -1.46, 0.99), 0.20, 0.23),
            ((0.0, -1.74, 0.93), 0.155, 0.175),
            ((0.0, -1.96, 0.88), 0.125, 0.140),
            ((0.0, -2.14, 0.84), 0.088, 0.095),
        ],
        segments=10,
    )
    head.add_curved_tube(
        mat_hoof,
        [
            ((0.0, -2.06, 0.84), 0.078, 0.082),
            ((0.0, -2.20, 0.80), 0.052, 0.056),
            ((0.0, -2.30, 0.76), 0.022, 0.024),
        ],
        segments=8,
        end_tip_extend=0.025,
    )
    for sx in (-1.0, 1.0):
        head.add_blob(mat_eye, (sx * 0.118, -1.92, 0.93), (0.026, 0.034, 0.032), subdivisions=1)
    for py, bz, ph, sx_off, tx in ((-1.46, 1.10, 0.32, 0.08, 0.08), (-1.70, 1.02, 0.24, -0.07, -0.08)):
        head.add_sculpted_plate(
            mat_plate,
            [(py - 0.13, bz - 0.06), (py - 0.15, bz + ph * 0.45), (py + 0.02, bz + ph), (py + 0.15, bz + ph * 0.42), (py + 0.12, bz - 0.06)],
            cx=sx_off,
            base_half_thick=0.036,
            rim_half_thick=0.009,
            tilt_x=tx,
        )
    head.finish(bpy)

    # --- Dino_Tail (deeply overlapped muscular tail + 3 tail plates + 4 CURVED ivory thagomizer spikes!) ---
    tail = PartBuilder("Dino_Tail", (0.0, 1.22, 1.32), parent=root)
    tail.configure_material(
        mat_hide,
        subdiv=1,
        crease_deg=60.0,
        uv_mode="meridian",
        uv_scale=0.60,
        center_z_curve=[(0.82, 1.44), (1.70, 1.28), (3.44, 1.12)],
    )
    tail.configure_material(mat_plate, subdiv=0, crease_deg=42.0, uv_mode="planar_yz", uv_scale=0.60)
    tail.configure_material(mat_spike, subdiv=0, crease_deg=54.0, uv_mode="box", uv_scale=1.10)

    # Start tail deeply inside the rump at y=0.84 -> 100% seamless transition with ZERO pinch!
    tail.add_curved_tube(
        mat_hide,
        [
            ((0.0, 0.84, 1.44), 0.42, 0.43),
            ((0.0, 1.24, 1.34), 0.35, 0.36),
            ((0.0, 1.68, 1.27), 0.26, 0.28),
            ((0.0, 2.12, 1.22), 0.19, 0.20),
            ((0.0, 2.58, 1.17), 0.14, 0.15),
            ((0.0, 3.02, 1.14), 0.095, 0.10),
            ((0.0, 3.42, 1.12), 0.042, 0.045),
        ],
        segments=10,
        end_tip_extend=0.08,
    )
    for py, bz, ph, sx_off, tx in (
        (1.58, 1.48, 0.44, -0.09, -0.08),
        (1.94, 1.38, 0.36, 0.08, 0.08),
        (2.28, 1.30, 0.28, -0.06, -0.07),
    ):
        tail.add_sculpted_plate(
            mat_plate,
            [(py - 0.15, bz - 0.08), (py - 0.18, bz + ph * 0.42), (py + 0.02, bz + ph), (py + 0.18, bz + ph * 0.40), (py + 0.14, bz - 0.08)],
            cx=sx_off,
            base_half_thick=0.038,
            rim_half_thick=0.009,
            tilt_x=tx,
        )

    # 4 iconic long CURVED ivory thagomizer spikes fanning outward & upward!
    for sy_base, sp_len, z_lift, r_base in ((2.66, 0.82, 0.36, 0.072), (3.08, 0.72, 0.30, 0.062)):
        for sx in (-1.0, 1.0):
            tail.add_curved_tube(
                mat_spike,
                [
                    ((sx * 0.04, sy_base, 1.16), r_base, r_base),
                    ((sx * (0.04 + sp_len * 0.36), sy_base + 0.08, 1.16 + z_lift * 0.30), r_base * 0.74, r_base * 0.74),
                    ((sx * (0.04 + sp_len * 0.68), sy_base + 0.18, 1.16 + z_lift * 0.66), r_base * 0.44, r_base * 0.44),
                    ((sx * (0.04 + sp_len * 0.92), sy_base + 0.30, 1.16 + z_lift * 1.08), 0.012, 0.012),
                ],
                segments=8,
                end_tip_extend=0.06,
            )
    tail.finish(bpy)

    # --- 4 Quadrupedal Legs (blended cleanly into shoulders/hips via world-aligned vertical lofts!) ---
    quad_legs = [
        ("Dino_FrontLegL", -0.44, -0.82, 1.12, 0.21, 0.145),
        ("Dino_FrontLegR", 0.44, -0.82, 1.12, 0.21, 0.145),
        ("Dino_LegL", -0.48, 0.56, 1.56, 0.26, 0.165),
        ("Dino_LegR", 0.48, 0.56, 1.56, 0.26, 0.165),
    ]
    for lname, lx, ly, hip_z, r_top, r_bot in quad_legs:
        leg = PartBuilder(lname, (lx, ly, hip_z - 0.12), parent=root)
        leg.configure_material(mat_hide, subdiv=0, crease_deg=60.0, uv_mode="cyl_z", uv_scale=0.65)
        leg.configure_material(mat_hoof, subdiv=0, crease_deg=50.0, uv_mode="box", uv_scale=1.1)
        leg.add_vertical_limb(
            mat_hide,
            [
                ((lx * 0.76, ly, hip_z), r_top * 0.96, r_top * 1.18),
                ((lx * 0.96, ly + 0.02, hip_z * 0.76), r_top * 0.92, r_top * 1.08),
                ((lx * 1.02, ly + 0.05, hip_z * 0.46), r_bot * 1.14, r_bot * 1.24),
                ((lx * 1.00, ly + 0.02, hip_z * 0.22), r_bot * 1.04, r_bot * 1.08),
                ((lx, ly, 0.10), r_bot * 1.06, r_bot * 1.08),
            ],
            segments=10,
        )
        leg.add_taper(mat_hoof, (lx, ly, 0.12), (lx, ly, 0.0), r_bot * 1.08, r_bot * 1.16, segments=10)
        for toe_yaw in (-0.42, 0.0, 0.42):
            tx = lx + math.sin(toe_yaw) * (r_bot * 0.95)
            ty = ly - math.cos(toe_yaw) * (r_bot * 0.95)
            leg.add_blob(mat_hoof, (tx, ty, 0.045), (0.052, 0.068, 0.045), (0.0, 0.0, -toe_yaw), subdivisions=1)
        leg.finish(bpy)


# ---------------------------------------------------------------------------
# 3. ANKY (pivot: bottom-center, targetHeight: 1.75, maxTri: 6800)
# ---------------------------------------------------------------------------
def build_anky(bpy: Any) -> None:
    """Heavily armored smooth UV-PBR Primal Survival Ankylosaurus with osteoderm dome carapace, side spikes & tail club."""
    mat_hide = make_dino_scale_pbr(
        bpy,
        "AnkyHideIronRust",
        "#7E4D36",
        "#4E2D1E",
        belly_hex="#C0A682",
        scale_freq=22.0,
        roughness=0.62,
        bump=0.84,
        seed=61,
        size=512,
    )
    mat_shell = make_dino_armor_pbr(
        bpy,
        "AnkyCarapaceCharcoal",
        "#464E56",
        "#8D7F6E",
        roughness=0.52,
        bump=0.92,
        seed=62,
        size=256,
    )
    mat_spike = make_dino_armor_pbr(
        bpy,
        "AnkySpikeBone",
        "#D2C29E",
        "#F4ECD6",
        roughness=0.40,
        bump=0.72,
        seed=63,
        size=256,
    )
    mat_club = make_dino_armor_pbr(
        bpy,
        "AnkyClubRidge",
        "#84613E",
        "#C29E6E",
        roughness=0.56,
        bump=0.84,
        seed=64,
        size=256,
    )
    mat_eye = make_material(
        bpy,
        "AnkyEyeAmber",
        "#E89E28",
        roughness=0.16,
        emission_hex="#D68A18",
        emission_strength=0.28,
    )

    root = make_root_empty(bpy)

    # --- Dino_Body (low wide tank torso + domed osteoderm carapace + sculpted bosses + flaring side spikes) ---
    body = PartBuilder("Dino_Body", (0.0, 0.0, 0.88), parent=root)
    body.configure_material(
        mat_hide,
        subdiv=1,
        crease_deg=60.0,
        uv_mode="meridian",
        uv_scale=0.60,
        center_z_curve=[(-1.04, 0.78), (0.12, 0.90), (1.16, 0.80)],
    )
    body.configure_material(
        mat_shell,
        subdiv=1,
        crease_deg=48.0,
        uv_mode="box",
        uv_scale=0.52,
        disp_amp=0.012,
        disp_freq=5.0,
        disp_seed=602,
    )
    body.configure_material(mat_club, subdiv=0, crease_deg=48.0, uv_mode="box", uv_scale=0.88)
    body.configure_material(mat_spike, subdiv=0, crease_deg=54.0, uv_mode="box", uv_scale=1.15)

    # Broad low-slung muscular tank underbody
    body.add_loft(
        mat_hide,
        [
            (-1.02, 0.80, 0.52, 0.33),
            (-0.56, 0.88, 0.80, 0.42),
            (0.08, 0.92, 0.90, 0.46),
            (0.68, 0.88, 0.78, 0.40),
            (1.14, 0.80, 0.45, 0.29),
        ],
        TORSO_ARCH_12,
        bulge_front=0.10,
        bulge_rear=0.10,
    )
    # Heavily sculpted domed osteoderm carapace armor plating across the entire back
    body.add_loft(
        mat_shell,
        [
            (-0.98, 1.06, 0.48, 0.18),
            (-0.56, 1.24, 0.82, 0.26),
            (-0.08, 1.34, 0.96, 0.30),
            (0.42, 1.32, 0.92, 0.28),
            (0.84, 1.18, 0.72, 0.22),
            (1.12, 1.04, 0.42, 0.15),
        ],
        ANKY_DOME_12,
        bulge_front=0.08,
        bulge_rear=0.08,
    )

    # Sculpted keeled osteoderm scute rows (on mat_club, subdiv=0 -> crisp & lean!) + 5 pairs of side spikes!
    scute_rows = [
        (-0.74, 0.72, 1.34, 0.28),
        (-0.34, 0.92, 1.50, 0.38),
        (0.08, 0.98, 1.56, 0.42),
        (0.48, 0.92, 1.52, 0.40),
        (0.86, 0.72, 1.36, 0.32),
    ]
    for sy, rx_rim, sz_top, sp_len in scute_rows:
        body.add_scute_boss(mat_club, (0.0, sy, sz_top + 0.01), (0.14, 0.16, 0.14))
        for sx in (-1.0, 1.0):
            body.add_scute_boss(
                mat_club,
                (sx * (rx_rim * 0.46), sy, sz_top - 0.09),
                (0.12, 0.15, 0.12),
                (0.0, sx * 0.28, 0.0),
            )
            body.add_scute_boss(
                mat_club,
                (sx * (rx_rim * 0.76), sy, sz_top - 0.25),
                (0.095, 0.12, 0.095),
                (0.0, sx * 0.56, 0.0),
            )
            # Bold curved outward-and-rearward ivory bone side spikes embedded into the carapace rim!
            body.add_curved_tube(
                mat_spike,
                [
                    ((sx * (rx_rim - 0.18), sy, 1.05), 0.092, 0.078),
                    ((sx * (rx_rim + sp_len * 0.48), sy + 0.05, 1.10), 0.056, 0.048),
                    ((sx * (rx_rim + sp_len), sy + 0.15, 1.16), 0.014, 0.012),
                ],
                segments=7,
                end_tip_extend=0.04,
            )
    body.finish(bpy)

    # --- Dino_Head (deeply overlapped armored neck + triangular skull + 4 curved skull horns!) ---
    head = PartBuilder("Dino_Head", (0.0, -0.96, 0.86), parent=root)
    head.configure_material(
        mat_hide,
        subdiv=0,
        crease_deg=58.0,
        uv_mode="meridian",
        uv_scale=0.80,
        center_z_curve=[(-2.04, 0.74), (-1.46, 0.86), (-0.70, 0.84)],
    )
    head.configure_material(mat_shell, subdiv=0, crease_deg=48.0, uv_mode="box", uv_scale=0.72)
    head.configure_material(mat_spike, subdiv=0, crease_deg=54.0, uv_mode="box", uv_scale=1.2)
    head.configure_material(mat_eye, subdiv=0, crease_deg=70.0, uv_mode="box", uv_scale=2.0)

    # Deeply anchored neck inside chest -> seamless neck/shoulder junction!
    head.add_curved_tube(
        mat_hide,
        [
            ((0.0, -0.68, 0.85), 0.44, 0.34),
            ((0.0, -0.96, 0.86), 0.39, 0.31),
            ((0.0, -1.24, 0.86), 0.36, 0.28),
            ((0.0, -1.48, 0.84), 0.33, 0.25),
            ((0.0, -1.80, 0.78), 0.25, 0.19),
            ((0.0, -2.04, 0.74), 0.14, 0.11),
        ],
        segments=12,
    )
    head.add_loft(
        mat_shell,
        [
            (-1.12, 0.98, 0.36, 0.16),
            (-1.50, 1.00, 0.38, 0.18),
            (-1.82, 0.90, 0.28, 0.14),
            (-2.04, 0.82, 0.15, 0.08),
        ],
        ANKY_DOME_12,
        bulge_front=0.05,
        bulge_rear=0.05,
    )
    for sx in (-1.0, 1.0):
        head.add_curved_tube(
            mat_spike,
            [
                ((sx * 0.22, -1.36, 1.00), 0.088, 0.080),
                ((sx * 0.40, -1.26, 1.15), 0.054, 0.050),
                ((sx * 0.54, -1.10, 1.27), 0.015, 0.014),
            ],
            segments=7,
            end_tip_extend=0.04,
        )
        head.add_curved_tube(
            mat_spike,
            [
                ((sx * 0.26, -1.46, 0.80), 0.068, 0.062),
                ((sx * 0.42, -1.40, 0.76), 0.042, 0.038),
                ((sx * 0.54, -1.28, 0.73), 0.014, 0.012),
            ],
            segments=7,
            end_tip_extend=0.03,
        )
        head.add_blob(mat_eye, (sx * 0.31, -1.58, 0.88), (0.030, 0.038, 0.034), subdivisions=1)
    head.finish(bpy)

    # --- Dino_Tail (deeply overlapped armored handle + side spikes + MASSIVE bone tail club!) ---
    tail = PartBuilder("Dino_Tail", (0.0, 1.08, 0.82), parent=root)
    tail.configure_material(
        mat_hide,
        subdiv=0,
        crease_deg=60.0,
        uv_mode="meridian",
        uv_scale=0.70,
        center_z_curve=[(0.72, 0.84), (2.70, 0.70)],
    )
    tail.configure_material(mat_shell, subdiv=0, crease_deg=50.0, uv_mode="box", uv_scale=0.72)
    tail.configure_material(mat_club, subdiv=0, crease_deg=50.0, uv_mode="box", uv_scale=0.72)
    tail.configure_material(mat_spike, subdiv=0, crease_deg=54.0, uv_mode="box", uv_scale=1.15)

    # Start tail deeply inside the rear torso at y=0.72 -> ZERO pinch!
    tail.add_curved_tube(
        mat_hide,
        [
            ((0.0, 0.72, 0.85), 0.38, 0.30),
            ((0.0, 1.12, 0.81), 0.29, 0.25),
            ((0.0, 1.56, 0.77), 0.21, 0.19),
            ((0.0, 2.06, 0.73), 0.15, 0.14),
            ((0.0, 2.66, 0.71), 0.13, 0.12),
        ],
        segments=12,
    )
    for sy, sc in ((1.46, 0.10), (1.88, 0.085), (2.28, 0.075)):
        tail.add_scute_boss(mat_shell, (0.0, sy, 0.94 - (sy - 1.46) * 0.12), (sc, sc * 1.1, sc * 0.85))
    for sx in (-1.0, 1.0):
        tail.add_curved_tube(
            mat_spike,
            [
                ((sx * 0.12, 1.66, 0.77), 0.056, 0.050),
                ((sx * 0.36, 1.78, 0.83), 0.014, 0.012),
            ],
            segments=7,
            end_tip_extend=0.03,
        )

    # Massive iconic sculpted fused bone sledgehammer tail club (subdivisions=2 with subdiv=0 -> sleek & lean!)
    tail.add_blob(mat_shell, (0.0, 2.94, 0.72), (0.36, 0.44, 0.26), subdivisions=2)
    for sx in (-1.0, 1.0):
        tail.add_blob(mat_club, (sx * 0.28, 2.96, 0.73), (0.28, 0.36, 0.24), (0.0, 0.0, sx * 0.14), subdivisions=2)
        tail.add_scute_boss(mat_spike, (sx * 0.46, 2.98, 0.75), (0.14, 0.16, 0.15), (0.0, sx * 1.32, 0.0))
    tail.add_scute_boss(mat_club, (0.0, 3.24, 0.73), (0.16, 0.18, 0.14), (1.28, 0.0, 0.0))
    tail.finish(bpy)

    # --- 4 Wide-Set Thick Pebbled Scaly Tank Legs ---
    quad_legs = [
        ("Dino_FrontLegL", -0.58, -0.58, 0.82, 0.22, 0.155),
        ("Dino_FrontLegR", 0.58, -0.58, 0.82, 0.22, 0.155),
        ("Dino_LegL", -0.60, 0.56, 0.86, 0.24, 0.165),
        ("Dino_LegR", 0.60, 0.56, 0.86, 0.24, 0.165),
    ]
    for lname, lx, ly, hip_z, r_top, r_bot in quad_legs:
        leg = PartBuilder(lname, (lx, ly, hip_z - 0.06), parent=root)
        leg.configure_material(mat_hide, subdiv=0, crease_deg=60.0, uv_mode="cyl_z", uv_scale=0.80)
        leg.configure_material(mat_shell, subdiv=0, crease_deg=50.0, uv_mode="box", uv_scale=0.95)
        leg.add_vertical_limb(
            mat_hide,
            [
                ((lx * 0.82, ly, hip_z), r_top * 1.02, r_top * 1.12),
                ((lx * 1.02, ly + 0.02, hip_z * 0.56), r_bot * 1.20, r_bot * 1.24),
                ((lx * 1.02, ly, 0.10), r_bot * 1.08, r_bot * 1.10),
            ],
            segments=10,
        )
        leg.add_taper(mat_shell, (lx, ly, 0.11), (lx, ly, 0.0), r_bot * 1.10, r_bot * 1.18, segments=10)
        for toe_yaw in (-0.44, 0.0, 0.44):
            tx = lx + math.sin(toe_yaw) * (r_bot * 0.96)
            ty = ly - math.cos(toe_yaw) * (r_bot * 0.96)
            leg.add_blob(mat_shell, (tx, ty, 0.042), (0.055, 0.070, 0.042), (0.0, 0.0, -toe_yaw), subdivisions=1)
        leg.finish(bpy)


# ---------------------------------------------------------------------------
# 4. CARNO (pivot: bottom-center, targetHeight: 3.15, maxTri: 6800)
# ---------------------------------------------------------------------------
def build_carno(bpy: Any) -> None:
    """Smooth UV-PBR crimson bull-horned Primal Survival Carnotaurus with deep snout, curved horns & Dino_Jaw."""
    mat_hide = make_dino_scale_pbr(
        bpy,
        "CarnoHideCrimson",
        "#8E3128",
        "#4D1B18",
        belly_hex="#CBA87E",
        scale_freq=20.0,
        roughness=0.58,
        bump=0.82,
        seed=71,
        size=512,
    )
    mat_horn = make_dino_armor_pbr(
        bpy,
        "CarnoHornIvory",
        "#CFC09A",
        "#F4ECD4",
        roughness=0.40,
        bump=0.78,
        seed=72,
        size=256,
    )
    mat_ridge = make_dino_armor_pbr(
        bpy,
        "CarnoArmorCharcoal",
        "#363236",
        "#645B5E",
        roughness=0.58,
        bump=0.86,
        seed=73,
        size=256,
    )
    mat_teeth = make_material(bpy, "CarnoTeethEnamel", "#F4EFE2", roughness=0.24)
    mat_mouth = make_material(bpy, "CarnoMouthRed", "#761F22", roughness=0.34)
    mat_eye = make_material(
        bpy,
        "CarnoEyeGold",
        "#F0A820",
        roughness=0.14,
        emission_hex="#E89214",
        emission_strength=0.40,
    )

    root = make_root_empty(bpy)

    # --- Dino_Body (muscular horizontal sprinter barrel + dorsal scutes + tiny vestigial arms) ---
    body = PartBuilder("Dino_Body", (0.0, 0.0, 1.82), parent=root)
    body.configure_material(
        mat_hide,
        subdiv=1,
        crease_deg=60.0,
        uv_mode="meridian",
        uv_scale=0.52,
        center_z_curve=[(-1.20, 1.98), (0.06, 1.85), (1.18, 1.78)],
        disp_amp=0.009,
        disp_freq=4.2,
        disp_seed=701,
    )
    body.configure_material(mat_ridge, subdiv=0, crease_deg=48.0, uv_mode="box", uv_scale=1.0)

    body.add_loft(
        mat_hide,
        [
            (-1.20, 1.98, 0.38, 0.42),
            (-0.72, 1.94, 0.53, 0.57),
            (-0.18, 1.88, 0.59, 0.61),
            (0.36, 1.84, 0.56, 0.57),
            (0.84, 1.81, 0.48, 0.48),
            (1.22, 1.79, 0.38, 0.39),
        ],
        CARNO_TORSO_12,
        bulge_front=0.10,
        bulge_rear=0.10,
    )
    for idx, sy in enumerate((-0.98, -0.62, -0.26, 0.10, 0.46, 0.82, 1.12)):
        sz = 2.48 - idx * 0.044
        body.add_scute_boss(mat_ridge, (0.0, sy, sz), (0.095, 0.14, 0.11), (-0.18, 0.0, 0.0))
        if 1 <= idx <= 4:
            for sx in (-1.0, 1.0):
                body.add_scute_boss(mat_ridge, (sx * 0.24, sy, sz - 0.10), (0.065, 0.10, 0.07), (0.0, sx * 0.45, 0.0))

    # Hilariously tiny sculpted Carnotaurus vestigial arms!
    for sx in (-1.0, 1.0):
        body.add_curved_tube(
            mat_hide,
            [
                ((sx * 0.40, -0.94, 1.72), 0.084, 0.084),
                ((sx * 0.47, -1.03, 1.54), 0.056, 0.056),
                ((sx * 0.48, -1.06, 1.42), 0.042, 0.042),
            ],
            segments=8,
        )
    body.finish(bpy)

    # --- Dino_Head (deeply overlapped bull neck + compact bulldog snout + PROMINENT CURVED BULL HORNS!) ---
    head_pivot = (0.0, -1.12, 2.08)
    head = PartBuilder("Dino_Head", head_pivot, parent=root)
    head.configure_material(
        mat_hide,
        subdiv=1,
        crease_deg=56.0,
        uv_mode="meridian",
        uv_scale=0.68,
        center_z_curve=[(-2.58, 2.48), (-1.82, 2.54), (-1.40, 2.34), (-0.76, 1.98)],
    )
    head.configure_material(mat_horn, subdiv=0, crease_deg=52.0, uv_mode="box", uv_scale=1.15)
    head.configure_material(mat_ridge, subdiv=0, crease_deg=48.0, uv_mode="box", uv_scale=1.1)
    head.configure_material(mat_teeth, subdiv=0, crease_deg=42.0, uv_mode="box", uv_scale=2.0)
    head.configure_material(mat_mouth, subdiv=0, crease_deg=60.0, uv_mode="box", uv_scale=1.2)
    head.configure_material(mat_eye, subdiv=0, crease_deg=70.0, uv_mode="box", uv_scale=2.0)

    # Thick bull-neck deeply anchored inside front torso at y=-0.76 -> ZERO seam pinch!
    head.add_curved_tube(
        mat_hide,
        [
            ((0.0, -0.76, 1.97), 0.42, 0.46),
            ((0.0, -1.08, 2.08), 0.37, 0.41),
            ((0.0, -1.36, 2.28), 0.32, 0.36),
            ((0.0, -1.60, 2.48), 0.30, 0.35),
            ((0.0, -1.82, 2.55), 0.30, 0.35),
        ],
        segments=10,
    )
    # Deep sculpted predator Carnotaurus skull & sleeker tapered snout (less bulbous!)
    head.add_loft(
        mat_hide,
        [
            (-1.58, 2.55, 0.30, 0.34),
            (-1.86, 2.58, 0.29, 0.33),
            (-2.14, 2.56, 0.24, 0.29),
            (-2.38, 2.52, 0.19, 0.23),
            (-2.58, 2.47, 0.135, 0.175),
        ],
        CARNO_SNOUT_12,
        bulge_front=0.04,
        bulge_rear=0.07,
    )
    head.add_scute_boss(mat_ridge, (0.0, -2.10, 2.75), (0.075, 0.24, 0.055), (-0.22, 0.0, 0.0))
    head.add_blob(mat_mouth, (0.0, -2.14, 2.34), (0.16, 0.33, 0.070), subdivisions=1)

    # PROMINENT CURVED BULL HORNS flaring outward, upward & forward from heavy brow bosses!
    for sx in (-1.0, 1.0):
        head.add_blob(mat_ridge, (sx * 0.23, -1.80, 2.81), (0.12, 0.14, 0.10), (0.0, sx * 0.35, 0.0), subdivisions=1)
        head.add_curved_tube(
            mat_horn,
            [
                ((sx * 0.21, -1.80, 2.79), 0.115, 0.108),
                ((sx * 0.39, -1.85, 2.98), 0.086, 0.082),
                ((sx * 0.52, -1.96, 3.16), 0.056, 0.054),
                ((sx * 0.59, -2.10, 3.34), 0.022, 0.022),
            ],
            segments=10,
            end_tip_extend=0.07,
        )
        # Sculpted supraorbital brow ridge shelf overhanging the recessed predator eye socket
        head.add_blob(
            mat_ridge,
            (sx * 0.228, -1.94, 2.725),
            (0.068, 0.135, 0.046),
            (0.14, sx * 0.24, -sx * 0.10),
            subdivisions=1,
        )
        head.add_blob(mat_eye, (sx * 0.224, -1.93, 2.642), (0.036, 0.048, 0.042), subdivisions=2)
        # Fierce broad triangular serrated upper theropod fangs seated cleanly along maxillary rim
        upper_teeth = (
            (-1.95, 0.220, 0.082, 0.052),
            (-2.06, 0.205, 0.098, 0.058),
            (-2.18, 0.188, 0.112, 0.062),
            (-2.30, 0.168, 0.114, 0.062),
            (-2.42, 0.144, 0.104, 0.058),
            (-2.52, 0.115, 0.090, 0.050),
        )
        for ty, wx, tlen, tw in upper_teeth:
            head.add_shark_tooth(
                mat_teeth,
                (sx * wx, ty, 2.365),
                (sx * (wx * 0.92), ty + 0.022, 2.365 - tlen),
                width=tw,
                thick=0.026,
            )
    head_obj = head.finish(bpy)

    # --- Articulated Dino_Jaw (sleek hinged lower jaw pitched into a fierce snarling gape!) ---
    jaw_pivot = (0.0, -1.76, 2.24)
    jaw = PartBuilder("Dino_Jaw", jaw_pivot, parent=head_obj, parent_pivot=head_pivot)
    jaw.configure_material(
        mat_hide,
        subdiv=1,
        crease_deg=56.0,
        uv_mode="meridian",
        uv_scale=0.75,
        center_z_curve=[(-2.52, 2.07), (-1.70, 2.21)],
    )
    jaw.configure_material(mat_mouth, subdiv=0, crease_deg=60.0, uv_mode="box", uv_scale=1.2)
    jaw.configure_material(mat_teeth, subdiv=0, crease_deg=42.0, uv_mode="box", uv_scale=2.0)

    jaw.add_loft(
        mat_hide,
        [
            (-1.70, 2.21, 0.23, 0.135),
            (-2.02, 2.15, 0.19, 0.112),
            (-2.30, 2.10, 0.145, 0.092),
            (-2.50, 2.06, 0.10, 0.070),
        ],
        CARNO_JAW_12,
        bulge_front=0.035,
        bulge_rear=0.055,
    )
    jaw.add_blob(mat_mouth, (0.0, -2.10, 2.17), (0.135, 0.30, 0.045), (0.12, 0.0, 0.0), subdivisions=1)
    for sx in (-1.0, 1.0):
        # Interlocking broad triangular lower fangs with crisp dark mouth gap above them
        lower_teeth = (
            (-2.01, 0.172, 2.18, 0.072, 0.046),
            (-2.13, 0.156, 2.15, 0.082, 0.050),
            (-2.25, 0.138, 2.13, 0.086, 0.052),
            (-2.37, 0.118, 2.11, 0.082, 0.048),
            (-2.47, 0.094, 2.09, 0.072, 0.044),
        )
        for ty, wx, bz, tlen, tw in lower_teeth:
            jaw.add_shark_tooth(
                mat_teeth,
                (sx * wx, ty, bz),
                (sx * (wx * 0.93), ty + 0.014, bz + tlen),
                width=tw,
                thick=0.022,
            )
    jaw.finish(bpy)

    # --- Dino_Tail (deeply overlapped muscular counter-balance tail with charcoal dorsal ridge) ---
    tail = PartBuilder("Dino_Tail", (0.0, 1.12, 1.80), parent=root)
    tail.configure_material(
        mat_hide,
        subdiv=1,
        crease_deg=60.0,
        uv_mode="meridian",
        uv_scale=0.58,
        center_z_curve=[(0.66, 1.81), (2.50, 1.88), (4.16, 1.95)],
    )
    tail.configure_material(mat_ridge, subdiv=0, crease_deg=50.0, uv_mode="box", uv_scale=1.0)

    # Start tail deeply inside pelvis at y=0.66 -> 100% seamless muscular transition!
    tail.add_curved_tube(
        mat_hide,
        [
            ((0.0, 0.66, 1.81), 0.44, 0.46),
            ((0.0, 1.16, 1.80), 0.37, 0.40),
            ((0.0, 1.74, 1.83), 0.26, 0.30),
            ((0.0, 2.42, 1.87), 0.18, 0.21),
            ((0.0, 3.14, 1.91), 0.11, 0.13),
            ((0.0, 3.84, 1.94), 0.05, 0.06),
            ((0.0, 4.18, 1.95), 0.02, 0.025),
        ],
        segments=10,
        end_tip_extend=0.08,
    )
    for sy, sc in ((1.48, 0.085), (1.92, 0.072), (2.36, 0.060), (2.80, 0.048)):
        tail.add_scute_boss(mat_ridge, (0.0, sy, 2.12 - (sy - 1.48) * 0.05), (sc * 0.7, sc * 1.2, sc))
    tail.finish(bpy)

    # --- Dino_LegL / Dino_LegR (world-aligned muscular digitigrade sprinter legs with curved talons!) ---
    for lname, sx in (("Dino_LegL", -1.0), ("Dino_LegR", 1.0)):
        leg = PartBuilder(lname, (sx * 0.48, 0.22, 1.72), parent=root)
        leg.configure_material(mat_hide, subdiv=0, crease_deg=60.0, uv_mode="cyl_z", uv_scale=0.62)
        leg.configure_material(mat_horn, subdiv=0, crease_deg=52.0, uv_mode="box", uv_scale=1.25)

        # World-aligned horizontal cross-sections: rx=lateral width, ry=fore-aft muscle depth (ZERO twist!)
        leg.add_vertical_limb(
            mat_hide,
            [
                ((sx * 0.36, 0.24, 1.82), 0.24, 0.38),
                ((sx * 0.46, 0.16, 1.44), 0.23, 0.35),
                ((sx * 0.50, -0.02, 1.04), 0.18, 0.24),
                ((sx * 0.50, 0.08, 0.78), 0.15, 0.19),
                ((sx * 0.49, 0.20, 0.52), 0.125, 0.145),
                ((sx * 0.49, 0.12, 0.28), 0.115, 0.125),
                ((sx * 0.49, 0.06, 0.08), 0.125, 0.135),
            ],
            segments=10,
        )
        leg.add_blob(mat_hide, (sx * 0.49, 0.02, 0.07), (0.16, 0.18, 0.07), subdivisions=1)
        for yaw, tlen in ((-0.34, 0.42), (0.0, 0.50), (0.34, 0.42)):
            p_base = (sx * 0.49, -0.02, 0.055)
            p_mid = (sx * 0.49 + math.sin(yaw) * (tlen * 0.55), -0.02 - math.cos(yaw) * (tlen * 0.55), 0.048)
            p_end = (sx * 0.49 + math.sin(yaw) * tlen, -0.02 - math.cos(yaw) * tlen, 0.042)
            leg.add_curved_tube(
                mat_hide,
                [(p_base, 0.058, 0.052), (p_mid, 0.050, 0.046), (p_end, 0.038, 0.036)],
                segments=8,
            )
            c_tip = (sx * 0.49 + math.sin(yaw) * (tlen + 0.15), -0.02 - math.cos(yaw) * (tlen + 0.15), 0.010)
            c_mid = (sx * 0.49 + math.sin(yaw) * (tlen + 0.07), -0.02 - math.cos(yaw) * (tlen + 0.07), 0.042)
            leg.add_curved_tube(
                mat_horn,
                [(p_end, 0.036, 0.038), (c_mid, 0.024, 0.026), (c_tip, 0.008, 0.008)],
                segments=6,
                end_tip_extend=0.02,
            )
        leg.finish(bpy)


# ---------------------------------------------------------------------------
# 5. MEGALODON (pivot: bottom-center, targetHeight: 2.10, maxTri: 5500)
# ---------------------------------------------------------------------------
def build_megalodon(bpy: Any) -> None:
    """Hydrodynamic smooth UV-PBR Primal Survival Megalodon with wet counter-shaded skin, gill slits, fins & Dino_Jaw."""
    mat_hide = make_shark_skin_pbr(
        bpy,
        "MegaHideSlateBlue",
        "#345268",
        "#D4DEE4",
        roughness=0.28,
        bump=0.46,
        seed=81,
        size=512,
    )
    mat_fin = make_shark_skin_pbr(
        bpy,
        "MegaFinDeepSlate",
        "#253B4C",
        "#365062",
        roughness=0.30,
        bump=0.42,
        seed=82,
        size=256,
    )
    mat_belly = make_shark_skin_pbr(
        bpy,
        "MegaBellySilver",
        "#B8C8D2",
        "#DDE5EA",
        roughness=0.30,
        bump=0.36,
        seed=83,
        size=256,
    )
    mat_gill = make_material(bpy, "MegaGillDark", "#161F27", roughness=0.38)
    mat_teeth = make_material(bpy, "MegaTeethIvory", "#F4EFE2", roughness=0.22)
    mat_mouth = make_material(bpy, "MegaMouthCrimson", "#84242A", roughness=0.28)

    root = make_root_empty(bpy)

    # --- Dino_Body (hydrodynamic fusiform torpedo body + sweeping dorsal/pectoral/pelvic fins + 5 gill slits) ---
    body = PartBuilder("Dino_Body", (0.0, 0.0, 0.96), parent=root)
    body.configure_material(
        mat_hide,
        subdiv=1,
        crease_deg=62.0,
        uv_mode="meridian",
        uv_scale=0.44,
        center_z_curve=[(-1.30, 1.00), (-0.40, 1.02), (0.50, 1.00), (1.88, 0.94)],
    )
    body.configure_material(
        mat_fin,
        subdiv=1,
        crease_deg=48.0,
        uv_mode="box",
        uv_scale=0.65,
    )
    body.configure_material(mat_gill, subdiv=0, crease_deg=50.0, uv_mode="box", uv_scale=1.2)

    body.add_loft(
        mat_hide,
        [
            (-1.34, 1.02, 0.56, 0.48),
            (-0.80, 1.05, 0.69, 0.59),
            (-0.22, 1.06, 0.74, 0.64),
            (0.42, 1.02, 0.65, 0.56),
            (1.04, 0.97, 0.49, 0.43),
            (1.56, 0.95, 0.35, 0.31),
            (1.94, 0.94, 0.27, 0.25),
        ],
        SHARK_BODY_12,
        bulge_front=0.14,
        bulge_rear=0.10,
    )

    # Towering sweeping triangular primary dorsal fin + rear 2nd dorsal + ventral anal fin (deeply embedded roots!)
    body.add_sculpted_plate(
        mat_fin,
        [
            (-0.56, 1.40),
            (-0.18, 2.02),
            (0.14, 2.48),
            (0.48, 2.40),
            (0.42, 1.94),
            (0.56, 1.38),
            (0.08, 1.36),
        ],
        cx=0.0,
        base_half_thick=0.092,
        rim_half_thick=0.012,
    )
    body.add_sculpted_plate(
        mat_fin,
        [
            (1.18, 1.08),
            (1.48, 1.56),
            (1.74, 1.50),
            (1.66, 1.06),
        ],
        cx=0.0,
        base_half_thick=0.048,
        rim_half_thick=0.008,
    )
    body.add_sculpted_plate(
        mat_fin,
        [
            (1.26, 0.80),
            (1.56, 0.46),
            (1.76, 0.52),
            (1.64, 0.82),
        ],
        cx=0.0,
        base_half_thick=0.040,
        rim_half_thick=0.008,
    )

    # Sweeping curved hydrofoil pectoral fins + pelvic fins (roots deeply embedded inside fuselage!)
    for sx in (-1.0, 1.0):
        pec_lead = [
            (sx * 0.36, -0.82, 0.72),
            (sx * 0.88, -0.52, 0.56),
            (sx * 1.34, -0.18, 0.42),
            (sx * 1.66, 0.06, 0.36),
        ]
        pec_trail = [
            (sx * 0.34, 0.14, 0.66),
            (sx * 0.84, 0.24, 0.54),
            (sx * 1.26, 0.34, 0.44),
            (sx * 1.60, 0.24, 0.38),
        ]
        if sx < 0:
            pec_lead = list(reversed(pec_lead))
            pec_trail = list(reversed(pec_trail))
        body.add_cambered_wing_grid(
            mat_fin,
            pec_lead,
            pec_trail,
            chord_steps=2,
            camber_z=0.032,
            thick_lead=0.056,
            thick_trail=0.010,
        )

        pel_lead = [
            (sx * 0.22, 0.86, 0.68),
            (sx * 0.58, 1.08, 0.54),
            (sx * 0.88, 1.28, 0.46),
        ]
        pel_trail = [
            (sx * 0.20, 1.34, 0.66),
            (sx * 0.54, 1.40, 0.54),
            (sx * 0.82, 1.42, 0.48),
        ]
        if sx < 0:
            pel_lead = list(reversed(pel_lead))
            pel_trail = list(reversed(pel_trail))
        body.add_cambered_wing_grid(
            mat_fin,
            pel_lead,
            pel_trail,
            chord_steps=2,
            camber_z=0.014,
            thick_lead=0.036,
            thick_trail=0.008,
        )

        # 5 anatomical curved gill slits contoured along the flank behind the jaw
        for g in range(5):
            gy = -1.08 + g * 0.115
            gx = 0.61 + math.sin((g / 4.0) * math.pi * 0.75) * 0.075
            g_h = 0.34 - g * 0.014
            body.add_curved_tube(
                mat_gill,
                [
                    ((sx * (gx - 0.03), gy + 0.015, 0.94 + g_h * 0.48), 0.016, 0.022),
                    ((sx * (gx + 0.02), gy, 0.93), 0.022, 0.028),
                    ((sx * (gx - 0.03), gy + 0.015, 0.92 - g_h * 0.48), 0.016, 0.022),
                ],
                segments=6,
            )
    body.finish(bpy)

    # --- Dino_Head (seamless overlapped torpedo snout + dark predator eyes + triangular shark teeth!) ---
    head_pivot = (0.0, -1.20, 1.02)
    head = PartBuilder("Dino_Head", head_pivot, parent=root)
    head.configure_material(
        mat_hide,
        subdiv=1,
        crease_deg=62.0,
        uv_mode="meridian",
        uv_scale=0.46,
        center_z_curve=[(-2.86, 1.05), (-1.90, 1.06), (-0.86, 1.04)],
    )
    head.configure_material(mat_mouth, subdiv=0, crease_deg=60.0, uv_mode="box", uv_scale=1.2)
    head.configure_material(mat_gill, subdiv=0, crease_deg=70.0, uv_mode="box", uv_scale=2.0)
    head.configure_material(mat_teeth, subdiv=0, crease_deg=40.0, uv_mode="box", uv_scale=2.0)

    # Start head at y=-0.88 inside Dino_Body -> ZERO neck seam!
    head.add_loft(
        mat_hide,
        [
            (-0.88, 1.04, 0.64, 0.54),
            (-1.26, 1.05, 0.57, 0.47),
            (-1.66, 1.07, 0.49, 0.37),
            (-2.10, 1.09, 0.38, 0.27),
            (-2.50, 1.08, 0.23, 0.17),
            (-2.82, 1.06, 0.09, 0.08),
        ],
        SHARK_BODY_12,
        bulge_front=0.10,
        bulge_rear=0.08,
    )
    head.add_blob(mat_mouth, (0.0, -1.80, 0.87), (0.34, 0.42, 0.10), subdivisions=1)

    for sx in (-1.0, 1.0):
        head.add_blob(mat_gill, (sx * 0.44, -1.88, 1.14), (0.048, 0.068, 0.062), subdivisions=2)
        for i, (ty, wx) in enumerate((
            (-1.54, 0.40),
            (-1.68, 0.36),
            (-1.82, 0.31),
            (-1.96, 0.25),
            (-2.10, 0.18),
            (-2.22, 0.09),
        )):
            t_len = 0.145 - i * 0.007
            head.add_shark_tooth(
                mat_teeth,
                (sx * wx, ty, 0.86),
                (sx * (wx * 0.94), ty - 0.012, 0.86 - t_len),
                width=0.082 - i * 0.004,
                thick=0.026,
            )
    head_obj = head.finish(bpy)

    # --- Articulated Dino_Jaw (smoothly blended underslung jaw with serrated triangular lower teeth!) ---
    jaw_pivot = (0.0, -1.42, 0.78)
    jaw = PartBuilder("Dino_Jaw", jaw_pivot, parent=head_obj, parent_pivot=head_pivot)
    jaw.configure_material(
        mat_belly,
        subdiv=1,
        crease_deg=60.0,
        uv_mode="meridian",
        uv_scale=0.55,
        center_z_curve=[(-2.26, 0.68), (-1.10, 0.76)],
    )
    jaw.configure_material(mat_mouth, subdiv=0, crease_deg=60.0, uv_mode="box", uv_scale=1.2)
    jaw.configure_material(mat_teeth, subdiv=0, crease_deg=40.0, uv_mode="box", uv_scale=2.0)

    # Extend jaw rear smoothly into throat at y=-1.10 -> clean integrated jawline!
    jaw.add_loft(
        mat_belly,
        [
            (-1.10, 0.76, 0.48, 0.22),
            (-1.46, 0.73, 0.43, 0.19),
            (-1.82, 0.69, 0.35, 0.16),
            (-2.10, 0.66, 0.25, 0.13),
            (-2.28, 0.65, 0.14, 0.08),
        ],
        SHARK_BODY_12,
        bulge_front=0.06,
        bulge_rear=0.08,
    )
    jaw.add_blob(mat_mouth, (0.0, -1.80, 0.78), (0.28, 0.34, 0.06), (0.10, 0.0, 0.0), subdivisions=1)
    for sx in (-1.0, 1.0):
        for i, (ty, wx) in enumerate((
            (-1.58, 0.34),
            (-1.72, 0.30),
            (-1.86, 0.24),
            (-2.00, 0.17),
            (-2.12, 0.08),
        )):
            jaw.add_shark_tooth(
                mat_teeth,
                (sx * wx, ty, 0.76),
                (sx * (wx * 0.94), ty + 0.01, 0.88),
                width=0.070 - i * 0.004,
                thick=0.024,
            )
    jaw.finish(bpy)

    # --- Dino_Tail (deeply overlapped streamlined peduncle + towering crescent lunate caudal fin!) ---
    tail = PartBuilder("Dino_Tail", (0.0, 1.78, 0.94), parent=root)
    tail.configure_material(
        mat_hide,
        subdiv=1,
        crease_deg=62.0,
        uv_mode="meridian",
        uv_scale=0.52,
        center_z_curve=[(1.42, 0.95), (2.68, 0.94)],
    )
    tail.configure_material(
        mat_fin,
        subdiv=1,
        crease_deg=48.0,
        uv_mode="box",
        uv_scale=0.65,
    )

    # Start tail deeply inside body rear at y=1.42 -> ZERO hourglass pinch!
    tail.add_curved_tube(
        mat_hide,
        [
            ((0.0, 1.42, 0.95), 0.38, 0.34),
            ((0.0, 1.82, 0.94), 0.28, 0.26),
            ((0.0, 2.22, 0.94), 0.20, 0.18),
            ((0.0, 2.66, 0.94), 0.13, 0.12),
        ],
        segments=12,
    )
    # Towering swept crescent lunate shark caudal tail fin (embedded cleanly onto peduncle!)
    tail.add_sculpted_plate(
        mat_fin,
        [
            (2.34, 1.06),
            (2.74, 1.58),
            (3.14, 2.12),
            (3.42, 2.02),
            (3.12, 1.46),
            (2.88, 0.96),
            (3.10, 0.44),
            (3.26, 0.12),
            (2.94, 0.06),
            (2.64, 0.48),
            (2.34, 0.82),
        ],
        cx=0.0,
        base_half_thick=0.080,
        rim_half_thick=0.011,
    )
    tail.finish(bpy)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "pteranodon")
    if variant == "pteranodon":
        build_pteranodon(bpy)
    elif variant == "stego":
        build_stego(bpy)
    elif variant == "anky":
        build_anky(bpy)
    elif variant == "carno":
        build_carno(bpy)
    elif variant == "megalodon":
        build_megalodon(bpy)
    else:
        raise ValueError(f"Unknown dinos_expanded variant: {variant!r}")
