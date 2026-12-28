"""Procedural Blender generators for small Primal Survival dinosaurs (smooth UV-PBR).

Variants (via params["variant"]):
  - "dodo"        : Plump slate-teal feathered Dodo with hooked amber beak & orange webbed feet
  - "dilophosaur" : Agile emerald-teal Dilophosaur with articulated Dino_FrillL/R & FrillFlare anim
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

from _pbr_primal import (  # noqa: E402
    _build_pbr_material,
    _parse_hex_srgb,
    _scale_rgb,
    auto_uv_box_project,
    auto_uv_cylindrical_project,
    make_dino_armor_pbr,
    make_dino_feather_pbr,
    make_dino_scale_pbr,
    make_wing_membrane_pbr,
    smooth_mesh_organic,
)


def make_eye_pbr(
    bpy: Any,
    name: str,
    iris_hex: str,
    rim_hex: str,
    *,
    slit_pupil: bool = False,
    emission_strength: float = 0.0,
    size: int = 128,
) -> Any:
    """Glossy radial iris + crisp pupil PBR eye material (circular bird eye or vertical reptile slit)."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    sz = int(size)
    iris_c = _parse_hex_srgb(iris_hex)
    rim_c = _parse_hex_srgb(rim_hex)
    hi_c = _scale_rgb(iris_c, 1.22, 0.06)
    pupil_c = (0.018, 0.022, 0.028)
    sclera_c = _scale_rgb(rim_c, 0.28)

    yv, xv = np.mgrid[0:sz, 0:sz].astype(np.float32) / float(sz)
    dx = xv - 0.5
    dy = yv - 0.5
    rad = np.sqrt(dx * dx + dy * dy)
    ang = np.arctan2(dy, dx)

    # Subtle iris radial fibers
    fibers = 0.5 + 0.5 * np.sin(ang * 22.0 + rad * 18.0) * np.cos(ang * 11.0 - rad * 9.0)
    iris_t = np.clip((rad - 0.16) / 0.28, 0.0, 1.0)
    iris_rgb = np.zeros((sz, sz, 3), dtype=np.float32)
    for ch in range(3):
        base_grad = hi_c[ch] * (1.0 - iris_t) + rim_c[ch] * iris_t
        iris_rgb[:, :, ch] = np.clip(base_grad * (0.88 + 0.22 * fibers), 0.0, 1.0)

    # Limbal dark ring & outer sclera border
    outer_mask = np.clip((rad - 0.39) / 0.07, 0.0, 1.0)[..., None]
    albedo = iris_rgb * (1.0 - outer_mask) + np.array(sclera_c, dtype=np.float32) * outer_mask

    # Crisp pupil mask (circular for Dodo, narrow vertical slit for Dilophosaur)
    if slit_pupil:
        p_dist = np.sqrt((dx / 0.078) ** 2 + (dy / 0.275) ** 2)
        pupil_mask = 1.0 - np.clip((p_dist - 0.82) / 0.18, 0.0, 1.0)
    else:
        pupil_mask = 1.0 - np.clip((rad - 0.185) / 0.032, 0.0, 1.0)

    pm = pupil_mask[..., None]
    albedo = albedo * (1.0 - pm) + np.array(pupil_c, dtype=np.float32) * pm

    # Glossy wet cornea roughness
    rough_map = np.full((sz, sz), 0.08, dtype=np.float32)

    emissive = None
    if emission_strength > 0.0:
        iris_glow = np.clip(1.0 - outer_mask[:, :, 0], 0.0, 1.0) * (1.0 - pupil_mask)
        emissive = albedo * iris_glow[..., None]

    return _build_pbr_material(
        bpy,
        name,
        np.clip(albedo, 0.0, 1.0),
        roughness_map=rough_map,
        height_map=None,
        normal_strength=0.0,
        metallic=0.02,
        emission_rgb=emissive,
        emission_strength=float(emission_strength),
        jpeg_quality=86,
    )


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


def make_organic_profile(
    segments: int = 12,
    *,
    top_pinch: float = 0.0,
    belly_drop: float = 0.0,
    bottom_flat: float = 0.0,
) -> list[tuple[float, float]]:
    """Generate a smooth closed 2D cross-section profile (px, pz) in [-1..1]."""
    pts: list[tuple[float, float]] = []
    for k in range(segments):
        # Start at top (0, +1) and go clockwise
        theta = (2.0 * math.pi * k) / float(segments)
        px = math.sin(theta)
        pz = math.cos(theta)
        if pz > 0.0 and top_pinch != 0.0:
            px *= 1.0 - top_pinch * (pz**1.5)
        if pz < 0.0 and belly_drop != 0.0:
            pz *= 1.0 + belly_drop * ((-pz) ** 1.2)
            px *= 1.0 + belly_drop * 0.35 * ((-pz) ** 1.2)
        if pz < 0.0 and bottom_flat > 0.0:
            pz = pz * (1.0 - bottom_flat) - bottom_flat * 0.35 * (1.0 - abs(px))
        pts.append((px, pz))
    return pts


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
        self._order: list[str] = []
        self._uv_opts: dict[str, dict[str, Any]] = {}
        self._smooth_opts: dict[str, dict[str, Any]] = {}

    def _get_bm(self, mat: Any) -> bmesh.types.BMesh:
        key = mat.name
        if key not in self._bms:
            self._bms[key] = bmesh.new()
            self._mats[key] = mat
            self._order.append(key)
        return self._bms[key]

    def set_material_uv(
        self,
        mat: Any,
        *,
        mode: str = "box",
        scale: float = 1.6,
        axis: str = "Y",
        scale_u: float = 1.0,
        scale_v: float = 1.6,
    ) -> None:
        self._uv_opts[mat.name] = {
            "mode": mode,
            "scale": scale,
            "axis": axis,
            "scale_u": scale_u,
            "scale_v": scale_v,
        }

    def set_material_smooth(
        self,
        mat: Any,
        *,
        subdiv: int = 0,
        crease_angle_deg: float = 68.0,
    ) -> None:
        self._smooth_opts[mat.name] = {
            "subdiv": subdiv,
            "crease_angle_deg": crease_angle_deg,
        }

    def _merge(self, tmp: bmesh.types.BMesh, mat: Any, *, preserve_uv: bool = False) -> None:
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        dst = self._get_bm(mat)
        tmp.verts.index_update()
        vert_map = {v.index: dst.verts.new(v.co - self.pivot) for v in tmp.verts}
        src_uv = tmp.loops.layers.uv.active if preserve_uv else None
        dst_uv = dst.loops.layers.uv.verify() if src_uv is not None else None
        for f in tmp.faces:
            try:
                nf = dst.faces.new([vert_map[v.index] for v in f.verts])
                nf.smooth = True
                if src_uv is not None and dst_uv is not None:
                    for sl, dl in zip(f.loops, nf.loops):
                        dl[dst_uv].uv = sl[src_uv].uv.copy()
            except ValueError:
                pass
        tmp.free()

    def add_sphere(
        self,
        mat: Any,
        loc: tuple[float, float, float],
        scale: tuple[float, float, float],
        rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
        *,
        segments: int = 12,
        ring_count: int = 8,
    ) -> None:
        tmp = bmesh.new()
        bmesh.ops.create_uvsphere(tmp, u_segments=segments, v_segments=ring_count, radius=1.0)
        bmesh.ops.transform(
            tmp, matrix=Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0)), verts=tmp.verts
        )
        xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
        bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
        self._merge(tmp, mat)

    def add_eye(
        self,
        mat: Any,
        loc: tuple[float, float, float],
        radius: tuple[float, float, float],
        gaze_dir: tuple[float, float, float],
        *,
        segments: int = 12,
        ring_count: int = 8,
    ) -> None:
        """Create a glossy eyeball oriented along gaze_dir with centered iris+pupil planar UVs."""
        gaze = Vector(gaze_dir).normalized()
        up_ref = Vector((0.0, 0.0, 1.0))
        if abs(gaze.dot(up_ref)) > 0.96:
            up_ref = Vector((0.0, -1.0, 0.0))
        right = gaze.cross(up_ref).normalized()
        up = right.cross(gaze).normalized()

        tmp = bmesh.new()
        bmesh.ops.create_uvsphere(tmp, u_segments=segments, v_segments=ring_count, radius=1.0)
        uv_layer = tmp.loops.layers.uv.verify()
        # Local +Z is front of eye (gaze); project (x, y) onto iris UV centered at (0.5, 0.5)
        for face in tmp.faces:
            for loop in face.loops:
                co = loop.vert.co
                if co.z >= -0.15:
                    u = 0.5 + co.x * 0.48
                    v = 0.5 + co.y * 0.48
                else:
                    # Back of eyeball maps safely to dark sclera rim
                    u = 0.04
                    v = 0.04
                loop[uv_layer].uv = (u, v)

        bmesh.ops.transform(
            tmp,
            matrix=Matrix.Diagonal((radius[0], radius[1], radius[2], 1.0)),
            verts=tmp.verts,
        )
        # Basis matrix mapping local (X, Y, Z) -> (right, up, gaze)
        basis = Matrix(
            (
                (right.x, up.x, gaze.x, loc[0]),
                (right.y, up.y, gaze.y, loc[1]),
                (right.z, up.z, gaze.z, loc[2]),
                (0.0, 0.0, 0.0, 1.0),
            )
        )
        bmesh.ops.transform(tmp, matrix=basis, verts=tmp.verts)
        self._merge(tmp, mat, preserve_uv=True)

    def add_loft(
        self,
        mat: Any,
        sections: list[tuple[float, float, float, float]],
        profile: list[tuple[float, float]],
        *,
        dome_start: float = 0.04,
        dome_end: float = 0.04,
    ) -> None:
        """Smooth organic loft along Y with optional rounded dome caps: sections = [(y, cz, rx, rz), ...]."""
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

        # Smooth dome-capped start & end poles (avoids flat chopped ends)
        y0, cz0, _rx0, _rz0 = sections[0]
        y1, cz1, _rx1, _rz1 = sections[-1]
        dy_dir = 1.0 if y1 >= y0 else -1.0
        v_start = tmp.verts.new((0.0, y0 - dy_dir * dome_start, cz0))
        v_end = tmp.verts.new((0.0, y1 + dy_dir * dome_end, cz1))
        for k in range(n):
            kn = (k + 1) % n
            tmp.faces.new((rings[0][kn], rings[0][k], v_start))
            tmp.faces.new((rings[-1][k], rings[-1][kn], v_end))

        self._merge(tmp, mat)

    def add_curved_tube(
        self,
        mat: Any,
        stations: list[tuple[tuple[float, float, float], float, float]],
        *,
        segments: int = 10,
        profile: list[tuple[float, float]] | None = None,
        cap_start: float = 0.55,
        cap_end: float = 0.55,
    ) -> None:
        """Smooth parallel-transport tube loft through 3D stations = [((x,y,z), rx, rz), ...]."""
        if len(stations) < 2:
            return
        prof = profile if profile is not None else make_organic_profile(segments)
        n = len(prof)
        pts = [Vector(s[0]) for s in stations]

        # Compute tangents
        tangents: list[Vector] = []
        for i in range(len(pts)):
            if i == 0:
                t = pts[1] - pts[0]
            elif i == len(pts) - 1:
                t = pts[-1] - pts[-2]
            else:
                t = (pts[i + 1] - pts[i]).normalized() + (pts[i] - pts[i - 1]).normalized()
            if t.length < 1e-6:
                t = Vector((0.0, 1.0, 0.0))
            else:
                t.normalize()
            tangents.append(t)

        # Initial orthonormal frame (right, up) perpendicular to tangent[0]
        t0 = tangents[0]
        if abs(t0.x) < 0.85:
            right = Vector((1.0, 0.0, 0.0)) - t0 * t0.x
            right.normalize()
            up = t0.cross(right).normalized()
            if up.z < 0.0 and abs(t0.z) < 0.9:
                up = -up
                right = up.cross(t0).normalized()
        else:
            up = Vector((0.0, 0.0, 1.0)) - t0 * t0.z
            up.normalize()
            right = up.cross(t0).normalized()

        frames: list[tuple[Vector, Vector]] = [(right, up)]
        for i in range(1, len(pts)):
            q = tangents[i - 1].rotation_difference(tangents[i])
            r_prev, u_prev = frames[-1]
            r_next = (q @ r_prev).normalized()
            u_next = (q @ u_prev).normalized()
            frames.append((r_next, u_next))

        tmp = bmesh.new()
        rings: list[list[Any]] = []
        for (pt, rx, rz), (r_ax, u_ax) in zip(stations, frames):
            p_vec = Vector(pt)
            ring = [tmp.verts.new(p_vec + r_ax * (px * rx) + u_ax * (pz * rz)) for px, pz in prof]
            rings.append(ring)

        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for k in range(n):
                kn = (k + 1) % n
                tmp.faces.new((r0[k], r0[kn], r1[kn], r1[k]))

        # Rounded dome caps proportional to end radius
        r_start_avg = 0.5 * (stations[0][1] + stations[0][2])
        r_end_avg = 0.5 * (stations[-1][1] + stations[-1][2])
        p_cap0 = pts[0] - tangents[0] * (r_start_avg * cap_start)
        p_cap1 = pts[-1] + tangents[-1] * (r_end_avg * cap_end)
        v_s = tmp.verts.new(p_cap0)
        v_e = tmp.verts.new(p_cap1)
        for k in range(n):
            kn = (k + 1) % n
            tmp.faces.new((rings[0][kn], rings[0][k], v_s))
            tmp.faces.new((rings[-1][k], rings[-1][kn], v_e))

        self._merge(tmp, mat)

    def add_feather_blade(
        self,
        mat: Any,
        base: tuple[float, float, float],
        tip: tuple[float, float, float],
        width: float,
        thickness: float,
        *,
        arch_vec: tuple[float, float, float] = (0.0, 0.0, 0.025),
        roll_rad: float = 0.0,
        steps: int = 4,
    ) -> None:
        """Sculpted curved organic feather plume / dorsal fin blade (zero blocky boxes)."""
        p0 = Vector(base)
        p1 = Vector(tip)
        arch = Vector(arch_vec)
        delta = p1 - p0
        if delta.length < 1e-5:
            return
        fwd = delta.normalized()
        up_hint = arch.normalized() if arch.length > 1e-5 else Vector((0.0, 0.0, 1.0))
        if abs(fwd.dot(up_hint)) > 0.96:
            up_hint = Vector((1.0, 0.0, 0.0))
        side = fwd.cross(up_hint).normalized()
        up = side.cross(fwd).normalized()
        if abs(roll_rad) > 1e-5:
            q_roll = Matrix.Rotation(roll_rad, 3, fwd)
            side = (q_roll @ side).normalized()
            up = (q_roll @ up).normalized()

        # 6-point diamond-lenticular blade cross-section (sharp soft edges, full spine)
        blade_prof = [
            (0.0, 1.0),
            (0.65, 0.52),
            (1.0, 0.0),
            (0.65, -0.52),
            (0.0, -1.0),
            (-0.65, -0.52),
            (-1.0, 0.0),
            (-0.65, 0.52),
        ]
        tmp = bmesh.new()
        rings: list[list[Any]] = []
        for i in range(steps):
            t = (i + 0.35) / float(steps + 0.25)
            center = p0.lerp(p1, t) + arch * (4.0 * t * (1.0 - t))
            # Natural teardrop feather width profile (widest at 42% length, tapered to tip)
            w_scale = math.sin(math.pi * (t**0.72))
            rx = max(0.003, width * 0.5 * (0.32 + 0.68 * w_scale))
            rz = max(0.002, thickness * 0.5 * (1.0 - 0.55 * t))
            ring = [tmp.verts.new(center + side * (px * rx) + up * (pz * rz)) for px, pz in blade_prof]
            rings.append(ring)

        n = len(blade_prof)
        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for k in range(n):
                kn = (k + 1) % n
                tmp.faces.new((r0[k], r0[kn], r1[kn], r1[k]))

        v_base = tmp.verts.new(p0)
        v_tip = tmp.verts.new(p1)
        for k in range(n):
            kn = (k + 1) % n
            tmp.faces.new((rings[0][kn], rings[0][k], v_base))
            tmp.faces.new((rings[-1][k], rings[-1][kn], v_tip))

        self._merge(tmp, mat)

    def add_webbing(
        self,
        mat: Any,
        root_pt: tuple[float, float, float],
        toe_a: tuple[float, float, float],
        toe_b: tuple[float, float, float],
        thickness: float = 0.009,
    ) -> None:
        """Thin closed scalloped foot webbing triangle between two adjacent toes."""
        p0 = Vector(root_pt)
        pa = Vector(toe_a)
        pb = Vector(toe_b)
        mid_ab = (pa + pb) * 0.5
        scallop = mid_ab.lerp(p0, 0.22)
        hz = thickness * 0.5
        top_pts = [p0 + Vector((0, 0, hz)), pa + Vector((0, 0, hz)), scallop + Vector((0, 0, hz)), pb + Vector((0, 0, hz))]
        bot_pts = [p0 - Vector((0, 0, hz)), pa - Vector((0, 0, hz)), scallop - Vector((0, 0, hz)), pb - Vector((0, 0, hz))]
        tmp = bmesh.new()
        tv = [tmp.verts.new(p) for p in top_pts]
        bv = [tmp.verts.new(p) for p in bot_pts]
        tmp.faces.new((tv[0], tv[1], tv[2]))
        tmp.faces.new((tv[0], tv[2], tv[3]))
        tmp.faces.new((bv[2], bv[1], bv[0]))
        tmp.faces.new((bv[3], bv[2], bv[0]))
        for k in range(4):
            kn = (k + 1) % 4
            tmp.faces.new((tv[k], bv[k], bv[kn], tv[kn]))
        self._merge(tmp, mat)

    def add_crescent_crest(
        self,
        mat: Any,
        side: float,
        base_pts: list[tuple[float, float, float]],
        top_pts: list[tuple[float, float, float]],
        base_thick: float = 0.016,
        top_thick: float = 0.005,
    ) -> None:
        """Sculpted smooth double-walled semicircular head crest rooted into the skull."""
        n = len(base_pts)
        if n < 3 or len(top_pts) != n:
            return
        tmp = bmesh.new()
        # 3-row thickness loft (base -> mid -> thin crest ridge) on inner & outer walls
        outer_rows: list[list[Any]] = []
        inner_rows: list[list[Any]] = []
        lat = Vector((side, 0.0, 0.0))
        for row_t, th in ((0.0, base_thick), (0.52, (base_thick + top_thick) * 0.56), (1.0, top_thick)):
            o_row: list[Any] = []
            i_row: list[Any] = []
            for bp, tp in zip(base_pts, top_pts):
                p = Vector(bp).lerp(Vector(tp), row_t)
                # Gentle outward flare as crest rises
                p.x += side * 0.014 * (row_t**1.3)
                o_row.append(tmp.verts.new(p + lat * th))
                i_row.append(tmp.verts.new(p - lat * th))
            outer_rows.append(o_row)
            inner_rows.append(i_row)

        # Outer & inner sculpted walls
        for r in range(2):
            for c in range(n - 1):
                tmp.faces.new((outer_rows[r][c], outer_rows[r][c + 1], outer_rows[r + 1][c + 1], outer_rows[r + 1][c]))
                tmp.faces.new((inner_rows[r][c + 1], inner_rows[r][c], inner_rows[r + 1][c], inner_rows[r + 1][c + 1]))
        # Top rounded crest rim & bottom root cap
        for c in range(n - 1):
            tmp.faces.new((outer_rows[2][c], outer_rows[2][c + 1], inner_rows[2][c + 1], inner_rows[2][c]))
            tmp.faces.new((inner_rows[0][c], inner_rows[0][c + 1], outer_rows[0][c + 1], outer_rows[0][c]))
        # Front & rear narrow end caps
        for r in range(2):
            tmp.faces.new((inner_rows[r][0], outer_rows[r][0], outer_rows[r + 1][0], inner_rows[r + 1][0]))
            tmp.faces.new((outer_rows[r][-1], inner_rows[r][-1], inner_rows[r + 1][-1], outer_rows[r + 1][-1]))

        self._merge(tmp, mat)

    def add_scalloped_frill(
        self,
        mat: Any,
        origin: tuple[float, float, float],
        side: float,
        rib_angles_deg: list[float],
        rib_lengths: list[float],
        *,
        sub_per_bay: int = 3,
        scallop_depth: float = 0.17,
        forward_cup: float = 0.068,
    ) -> None:
        """Continuous closed thin 3D scalloped patagium hood with clean radial membrane UVs."""
        org = Vector(origin)
        n_bays = len(rib_angles_deg) - 1
        ray_angles: list[float] = []
        ray_radii: list[float] = []

        for b in range(n_bays):
            a0 = rib_angles_deg[b]
            a1 = rib_angles_deg[b + 1]
            r0 = rib_lengths[b]
            r1 = rib_lengths[b + 1]
            count = sub_per_bay + (1 if b == n_bays - 1 else 0)
            for s in range(count):
                u = s / float(sub_per_bay)
                ang = a0 + (a1 - a0) * u
                base_r = r0 + (r1 - r0) * u
                # Graceful concave scallop dip between supporting cartilage ribs
                dip = math.sin(math.pi * u) * scallop_depth
                ray_angles.append(math.radians(ang))
                ray_radii.append(base_r * (1.0 - dip))

        n_rays = len(ray_angles)
        radial_t = (0.14, 0.56, 1.0)
        half_th = (0.011, 0.007, 0.0035)

        tmp = bmesh.new()
        front_grid: list[list[Any]] = []
        back_grid: list[list[Any]] = []
        uv_grid: list[list[tuple[float, float]]] = []

        for j in range(n_rays):
            ang = ray_angles[j]
            r_max = ray_radii[j]
            f_row: list[Any] = []
            b_row: list[Any] = []
            u_row: list[tuple[float, float]] = []
            for t, ht in zip(radial_t, half_th):
                rad = r_max * t
                dx = side * math.cos(ang) * rad
                dz = math.sin(ang) * rad
                # Cup gently forward (-Y) as membrane fans outward
                dy = -forward_cup * (t**1.45) - 0.014 * math.sin(ang) * t
                pt = Vector((org.x + dx, org.y + dy, org.z + dz))
                f_row.append(tmp.verts.new(pt + Vector((0.0, -ht, 0.0))))
                b_row.append(tmp.verts.new(pt + Vector((0.0, ht, 0.0))))
                # Radial planar UV so crimson membrane veins branch vividly from neck root
                uu = 0.5 + math.cos(ang) * t * 0.52
                vv = 0.5 + math.sin(ang) * t * 0.52
                u_row.append((uu * 1.95, vv * 1.95))
            front_grid.append(f_row)
            back_grid.append(b_row)
            uv_grid.append(u_row)

        uv_layer = tmp.loops.layers.uv.verify()

        def make_quad(
            v0: Any,
            v1: Any,
            v2: Any,
            v3: Any,
            uvs: tuple[tuple[float, float], tuple[float, float], tuple[float, float], tuple[float, float]],
        ) -> None:
            f = tmp.faces.new((v0, v1, v2, v3))
            f.smooth = True
            for lp, uv in zip(f.loops, uvs):
                lp[uv_layer].uv = uv

        # Front & back membrane sheets
        for j in range(n_rays - 1):
            for s in range(len(radial_t) - 1):
                uv00, uv10 = uv_grid[j][s], uv_grid[j + 1][s]
                uv11, uv01 = uv_grid[j + 1][s + 1], uv_grid[j][s + 1]
                make_quad(front_grid[j][s], front_grid[j + 1][s], front_grid[j + 1][s + 1], front_grid[j][s + 1], (uv00, uv10, uv11, uv01))
                make_quad(back_grid[j + 1][s], back_grid[j][s], back_grid[j][s + 1], back_grid[j + 1][s + 1], (uv10, uv00, uv01, uv11))

        # Outer scalloped rim & inner root seam
        for j in range(n_rays - 1):
            make_quad(
                front_grid[j][-1],
                front_grid[j + 1][-1],
                back_grid[j + 1][-1],
                back_grid[j][-1],
                (uv_grid[j][-1], uv_grid[j + 1][-1], uv_grid[j + 1][-1], uv_grid[j][-1]),
            )
            make_quad(
                back_grid[j][0],
                back_grid[j + 1][0],
                front_grid[j + 1][0],
                front_grid[j][0],
                (uv_grid[j][0], uv_grid[j + 1][0], uv_grid[j + 1][0], uv_grid[j][0]),
            )

        # Bottom & top radial end caps
        for s in range(len(radial_t) - 1):
            make_quad(
                back_grid[0][s],
                front_grid[0][s],
                front_grid[0][s + 1],
                back_grid[0][s + 1],
                (uv_grid[0][s], uv_grid[0][s], uv_grid[0][s + 1], uv_grid[0][s + 1]),
            )
            make_quad(
                front_grid[-1][s],
                back_grid[-1][s],
                back_grid[-1][s + 1],
                front_grid[-1][s + 1],
                (uv_grid[-1][s], uv_grid[-1][s], uv_grid[-1][s + 1], uv_grid[-1][s + 1]),
            )

        self._merge(tmp, mat, preserve_uv=True)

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

            s_opt = self._smooth_opts.get(key, {})
            smooth_mesh_organic(
                child,
                subdiv=int(s_opt.get("subdiv", 0)),
                bevel_width=0.0,
                crease_angle_deg=float(s_opt.get("crease_angle_deg", 68.0)),
            )

            u_opt = self._uv_opts.get(key, {"mode": "box", "scale": 1.6})
            mode = str(u_opt.get("mode", "box"))
            if mode == "cylindrical":
                auto_uv_cylindrical_project(
                    child,
                    axis=str(u_opt.get("axis", "Y")),
                    scale_u=float(u_opt.get("scale_u", 1.0)),
                    scale_v=float(u_opt.get("scale_v", 1.6)),
                )
            elif mode == "preserve":
                # Keep custom hand-authored UVs (e.g., glossy iris eyes & radial scalloped frills)
                if len(child.data.uv_layers) == 0:
                    auto_uv_box_project(child, scale=1.6)
            else:
                auto_uv_box_project(child, scale=float(u_opt.get("scale", 1.6)))

        self._bms.clear()
        return pivot_obj


# ---------------------------------------------------------------------------
# 1. DODO (pivot: bottom-center, targetHeight: 0.92, maxTri: 3200, maxMat: 5)
# ---------------------------------------------------------------------------
def build_dodo(bpy: Any) -> None:
    """Plump organic feathered Primal Survival Dodo facing -Y with hooked amber beak, glossy yellow eyes & webbed feet."""
    mat_body = make_dino_feather_pbr(
        bpy,
        "DodoFeathers",
        "#4E7484",
        "#648C9B",
        roughness=0.74,
        bump=0.62,
        seed=101,
        size=512,
    )
    mat_belly = make_dino_feather_pbr(
        bpy,
        "DodoBellyCream",
        "#DFD7C2",
        "#ECE6D6",
        roughness=0.76,
        bump=0.48,
        seed=102,
        size=512,
    )
    mat_beak = make_dino_armor_pbr(
        bpy,
        "DodoBeakAmber",
        "#E2A82A",
        "#F6D65E",
        roughness=0.36,
        bump=0.42,
        seed=103,
        size=256,
    )
    mat_feet = make_dino_scale_pbr(
        bpy,
        "DodoFeetOrange",
        "#E4842E",
        "#BA5E1C",
        scale_freq=22.0,
        roughness=0.56,
        bump=0.62,
        seed=104,
        size=256,
    )
    mat_eye = make_eye_pbr(
        bpy,
        "DodoEyeYellow",
        "#FFD628",
        "#D48616",
        slit_pupil=False,
        emission_strength=0.14,
        size=128,
    )

    root = make_root_empty(bpy)
    body_prof = make_organic_profile(14, top_pinch=0.05, belly_drop=0.15)
    belly_prof = make_organic_profile(12, top_pinch=0.06, belly_drop=0.12)

    # --- Dino_Body: plump pear-shaped feathered torso + layered sculpted wings ---
    body = PartBuilder("Dino_Body", (0.0, 0.0, 0.44), parent=root)
    body.set_material_uv(mat_body, mode="cylindrical", axis="Y", scale_u=2.6, scale_v=1.55)
    body.set_material_uv(mat_belly, mode="box", scale=2.9)
    body.set_material_smooth(mat_body, subdiv=0, crease_angle_deg=76.0)
    body.set_material_smooth(mat_belly, subdiv=0, crease_angle_deg=76.0)

    body.add_loft(
        mat_body,
        [
            (-0.30, 0.49, 0.125, 0.130),
            (-0.19, 0.45, 0.220, 0.205),
            (-0.04, 0.43, 0.272, 0.246),
            (0.11, 0.44, 0.268, 0.242),
            (0.25, 0.47, 0.212, 0.198),
            (0.36, 0.51, 0.118, 0.112),
        ],
        body_prof,
        dome_start=0.048,
        dome_end=0.052,
    )
    # Full warm cream breast & plump under-belly plumage clearly visible from front & side
    body.add_loft(
        mat_belly,
        [
            (-0.31, 0.46, 0.125, 0.115),
            (-0.19, 0.37, 0.205, 0.165),
            (-0.02, 0.315, 0.238, 0.168),
            (0.14, 0.335, 0.205, 0.145),
            (0.26, 0.395, 0.122, 0.095),
        ],
        belly_prof,
        dome_start=0.040,
        dome_end=0.040,
    )

    # Sculpted layered stubby Dodo wings (covert pad + 3 lush overlapping curved feather blades)
    for sx in (-1.0, 1.0):
        body.add_sphere(
            mat_body,
            (sx * 0.242, 0.01, 0.475),
            (0.068, 0.145, 0.095),
            (-0.14, sx * 0.22, sx * -0.10),
            segments=8,
            ring_count=6,
        )
        wing_specs = [
            ((sx * 0.244, -0.05, 0.502), (sx * 0.276, 0.185, 0.476), 0.082, 0.025, (sx * 0.026, 0.0, 0.012), mat_body),
            ((sx * 0.248, -0.01, 0.458), (sx * 0.280, 0.220, 0.430), 0.080, 0.023, (sx * 0.028, 0.0, 0.008), mat_body),
            ((sx * 0.234, 0.03, 0.422), (sx * 0.258, 0.242, 0.402), 0.068, 0.020, (sx * 0.022, 0.0, 0.006), mat_belly),
        ]
        for b_pt, t_pt, w, th, arch, f_mat in wing_specs:
            body.add_feather_blade(
                f_mat,
                b_pt,
                t_pt,
                w,
                th,
                arch_vec=arch,
                roll_rad=sx * 0.25,
                steps=3,
            )
    body.finish(bpy)

    # --- Dino_Head: smooth S-curved neck, plump head, crown tuft, hooked amber beak, glossy yellow eyes ---
    head = PartBuilder("Dino_Head", (0.0, -0.22, 0.54), parent=root)
    head.set_material_uv(mat_body, mode="box", scale=2.9)
    head.set_material_uv(mat_belly, mode="box", scale=3.0)
    head.set_material_uv(mat_beak, mode="box", scale=1.15)
    head.set_material_uv(mat_eye, mode="preserve")
    head.set_material_smooth(mat_body, subdiv=0, crease_angle_deg=74.0)
    head.set_material_smooth(mat_beak, subdiv=0, crease_angle_deg=60.0)
    head.set_material_smooth(mat_eye, subdiv=0, crease_angle_deg=85.0)

    # Graceful thick S-curved neck blending broadly into shoulders & cranium
    head.add_curved_tube(
        mat_body,
        [
            ((0.0, -0.18, 0.47), 0.150, 0.148),
            ((0.0, -0.24, 0.57), 0.125, 0.124),
            ((0.0, -0.28, 0.67), 0.108, 0.108),
            ((0.0, -0.31, 0.74), 0.112, 0.112),
        ],
        segments=10,
        cap_start=0.35,
        cap_end=0.35,
    )
    # Full warm cream front throat plumage blending down to cream chest
    head.add_curved_tube(
        mat_belly,
        [
            ((0.0, -0.24, 0.47), 0.118, 0.100),
            ((0.0, -0.29, 0.57), 0.098, 0.088),
            ((0.0, -0.33, 0.66), 0.078, 0.072),
            ((0.0, -0.35, 0.72), 0.052, 0.048),
        ],
        segments=8,
        cap_start=0.35,
        cap_end=0.40,
    )
    # Smooth sculpted round Dodo head cranium
    head.add_sphere(
        mat_body,
        (0.0, -0.33, 0.785),
        (0.130, 0.146, 0.130),
        (0.08, 0.0, 0.0),
        segments=12,
        ring_count=9,
    )
    # Charming compact 3-feather swept crown tuft
    for dx, dz, yaw in ((-0.020, 0.0, -0.16), (0.0, 0.012, 0.0), (0.020, 0.0, 0.16)):
        head.add_feather_blade(
            mat_belly,
            (dx, -0.30, 0.875 + dz),
            (dx * 1.35, -0.21, 0.928 + dz),
            0.052,
            0.022,
            arch_vec=(dx * 0.25, 0.0, 0.022),
            roll_rad=yaw,
            steps=3,
        )

    # Iconic oversized sculpted hooked Primal Survival Dodo beak (continuous curved culmen loft!)
    beak_prof = make_organic_profile(10, top_pinch=0.20, bottom_flat=0.36)
    head.add_curved_tube(
        mat_beak,
        [
            ((0.0, -0.415, 0.785), 0.074, 0.070),
            ((0.0, -0.490, 0.790), 0.068, 0.066),
            ((0.0, -0.568, 0.782), 0.066, 0.070),
            ((0.0, -0.628, 0.752), 0.054, 0.058),
            ((0.0, -0.662, 0.706), 0.032, 0.036),
            ((0.0, -0.672, 0.662), 0.011, 0.014),
        ],
        segments=10,
        profile=beak_prof,
        cap_start=0.25,
        cap_end=0.85,
    )
    # Sculpted lower mandible tucked beneath upper bill
    jaw_prof = make_organic_profile(8, top_pinch=0.10, bottom_flat=0.15)
    head.add_curved_tube(
        mat_beak,
        [
            ((0.0, -0.415, 0.735), 0.056, 0.034),
            ((0.0, -0.505, 0.722), 0.046, 0.030),
            ((0.0, -0.592, 0.708), 0.030, 0.022),
            ((0.0, -0.630, 0.696), 0.013, 0.011),
        ],
        segments=8,
        profile=jaw_prof,
        cap_start=0.25,
        cap_end=0.65,
    )
    # Crisp glossy yellow eyes with dark pupil on both sides of the face
    for sx in (-1.0, 1.0):
        head.add_sphere(
            mat_body,
            (sx * 0.104, -0.372, 0.828),
            (0.028, 0.042, 0.022),
            (0.0, sx * 0.25, 0.0),
            segments=8,
            ring_count=5,
        )
        head.add_eye(
            mat_eye,
            (sx * 0.114, -0.382, 0.810),
            (0.034, 0.034, 0.032),
            (sx * 0.82, -0.55, 0.12),
            segments=10,
            ring_count=7,
        )
    head.finish(bpy)

    # --- Dino_Tail: lush fluffy cream rump cushion & full curling pom-pom tail plumes ---
    tail = PartBuilder("Dino_Tail", (0.0, 0.34, 0.52), parent=root)
    tail.set_material_uv(mat_belly, mode="box", scale=3.0)
    tail.set_material_smooth(mat_belly, subdiv=0, crease_angle_deg=74.0)

    tail.add_sphere(
        mat_belly,
        (0.0, 0.395, 0.558),
        (0.112, 0.102, 0.110),
        (0.24, 0.0, 0.0),
        segments=10,
        ring_count=7,
    )
    # 5 fuller overlapping upturned curling tail plumes (plush pom-pom fan)
    plume_specs = [
        ((-0.042, 0.40, 0.56), (-0.095, 0.485, 0.635), 0.076, 0.028, (-0.015, 0.018, 0.028)),
        ((-0.020, 0.41, 0.58), (-0.048, 0.505, 0.678), 0.080, 0.030, (-0.008, 0.020, 0.032)),
        ((0.0, 0.415, 0.59), (0.0, 0.515, 0.695), 0.084, 0.030, (0.0, 0.022, 0.034)),
        ((0.020, 0.41, 0.58), (0.048, 0.505, 0.678), 0.080, 0.030, (0.008, 0.020, 0.032)),
        ((0.042, 0.40, 0.56), (0.095, 0.485, 0.635), 0.076, 0.028, (0.015, 0.018, 0.028)),
    ]
    for bp, tp, w, th, arch in plume_specs:
        tail.add_feather_blade(mat_belly, bp, tp, w, th, arch_vec=arch, steps=3)
    tail.finish(bpy)

    # --- Dino_LegL / Dino_LegR: feathered drumstick, scaly orange tarsus, organic webbed feet ---
    for name, sx in (("Dino_LegL", -1.0), ("Dino_LegR", 1.0)):
        leg = PartBuilder(name, (sx * 0.12, 0.02, 0.28), parent=root)
        leg.set_material_uv(mat_body, mode="box", scale=2.9)
        leg.set_material_uv(mat_feet, mode="box", scale=3.0)
        leg.set_material_smooth(mat_body, subdiv=0, crease_angle_deg=72.0)
        leg.set_material_smooth(mat_feet, subdiv=0, crease_angle_deg=66.0)

        leg.add_curved_tube(
            mat_body,
            [
                ((sx * 0.12, 0.01, 0.33), 0.084, 0.090),
                ((sx * 0.12, 0.03, 0.25), 0.064, 0.068),
                ((sx * 0.12, 0.04, 0.185), 0.044, 0.044),
            ],
            segments=8,
            cap_start=0.30,
            cap_end=0.35,
        )
        leg.add_curved_tube(
            mat_feet,
            [
                ((sx * 0.12, 0.04, 0.205), 0.035, 0.035),
                ((sx * 0.12, 0.03, 0.115), 0.031, 0.032),
                ((sx * 0.12, 0.01, 0.040), 0.036, 0.034),
                ((sx * 0.12, -0.01, 0.018), 0.050, 0.018),
            ],
            segments=8,
            cap_start=0.35,
            cap_end=0.35,
        )

        foot_root = (sx * 0.12, -0.01, 0.018)
        toe_tips: list[tuple[float, float, float]] = []
        for toe_yaw, toe_len in ((-0.38, 0.145), (0.0, 0.165), (0.38, 0.145)):
            dx = math.sin(toe_yaw)
            dy = -math.cos(toe_yaw)
            p_base = (sx * 0.12 + dx * 0.025, -0.01 + dy * 0.025, 0.018)
            p_mid = (sx * 0.12 + dx * (toe_len * 0.58), -0.01 + dy * (toe_len * 0.58), 0.016)
            p_tip = (sx * 0.12 + dx * toe_len, -0.01 + dy * toe_len, 0.010)
            toe_tips.append((sx * 0.12 + dx * (toe_len * 0.80), -0.01 + dy * (toe_len * 0.80), 0.012))
            leg.add_curved_tube(
                mat_feet,
                [
                    (p_base, 0.022, 0.018),
                    (p_mid, 0.018, 0.015),
                    (p_tip, 0.010, 0.009),
                ],
                segments=6,
                cap_start=0.30,
                cap_end=0.65,
            )
        leg.add_webbing(mat_feet, foot_root, toe_tips[0], toe_tips[1], thickness=0.009)
        leg.add_webbing(mat_feet, foot_root, toe_tips[1], toe_tips[2], thickness=0.009)
        leg.add_curved_tube(
            mat_feet,
            [
                ((sx * 0.12, 0.018, 0.018), 0.018, 0.015),
                ((sx * 0.12, 0.082, 0.011), 0.010, 0.009),
            ],
            segments=6,
            cap_start=0.30,
            cap_end=0.55,
        )
        leg.finish(bpy)


# ---------------------------------------------------------------------------
# 2. DILOPHOSAUR (pivot: bottom-center, targetHeight: 1.38, maxTri: 4200, maxMat: 6)
# ---------------------------------------------------------------------------
def build_dilophosaur(bpy: Any) -> None:
    """Sinewy UV-PBR emerald-teal Primal Survival Dilophosaur with veined Dino_FrillL/R & FrillFlare anim."""
    mat_hide = make_dino_scale_pbr(
        bpy,
        "DiloHideEmerald",
        "#2F7A5B",
        "#184738",
        scale_freq=18.0,
        roughness=0.56,
        bump=0.78,
        seed=201,
        size=512,
    )
    mat_belly = make_dino_scale_pbr(
        bpy,
        "DiloBellyPale",
        "#C4D2A4",
        "#94AA76",
        scale_freq=22.0,
        roughness=0.64,
        bump=0.58,
        seed=202,
        size=256,
    )
    mat_crest = make_dino_armor_pbr(
        bpy,
        "DiloCrestCrimson",
        "#D84022",
        "#F68B3C",
        roughness=0.44,
        bump=0.54,
        seed=203,
        size=256,
    )
    mat_frill = make_wing_membrane_pbr(
        bpy,
        "DiloFrillLime",
        "#C8F438",
        "#D82E1C",
        roughness=0.46,
        bump=0.72,
        seed=204,
        size=512,
    )
    mat_teeth = make_dino_armor_pbr(
        bpy,
        "DiloTeethIvory",
        "#EAE0C4",
        "#FAF4E4",
        roughness=0.34,
        bump=0.45,
        seed=205,
        size=256,
    )
    mat_eye = make_eye_pbr(
        bpy,
        "DiloEyeAmber",
        "#FFC424",
        "#E06810",
        slit_pupil=True,
        emission_strength=0.60,
        size=128,
    )

    root = make_root_empty(bpy)
    torso_prof = make_organic_profile(12, top_pinch=0.14, belly_drop=0.06)
    belly_prof = make_organic_profile(10, top_pinch=0.10, belly_drop=0.08)

    # --- Dino_Body: sinewy predator torso, dorsal crest ridge, muscular clawed arms ---
    body = PartBuilder("Dino_Body", (0.0, 0.0, 0.72), parent=root)
    body.set_material_uv(mat_hide, mode="box", scale=1.25)
    body.set_material_uv(mat_belly, mode="box", scale=1.50)
    body.set_material_uv(mat_crest, mode="box", scale=2.2)
    body.set_material_uv(mat_teeth, mode="box", scale=4.0)
    body.set_material_smooth(mat_hide, subdiv=0, crease_angle_deg=70.0)
    body.set_material_smooth(mat_belly, subdiv=0, crease_angle_deg=70.0)
    body.set_material_smooth(mat_crest, subdiv=0, crease_angle_deg=55.0)
    body.set_material_smooth(mat_teeth, subdiv=0, crease_angle_deg=50.0)

    body.add_loft(
        mat_hide,
        [
            (-0.48, 0.81, 0.125, 0.130),
            (-0.34, 0.79, 0.180, 0.185),
            (-0.14, 0.76, 0.220, 0.215),
            (0.06, 0.75, 0.225, 0.210),
            (0.24, 0.75, 0.205, 0.190),
            (0.39, 0.74, 0.165, 0.155),
            (0.51, 0.74, 0.122, 0.122),
        ],
        torso_prof,
        dome_start=0.04,
        dome_end=0.04,
    )
    # Pale sage ventral chest & ribcage under-contour clearly visible from side & 3/4 front
    body.add_loft(
        mat_belly,
        [
            (-0.43, 0.72, 0.105, 0.080),
            (-0.22, 0.64, 0.160, 0.108),
            (0.02, 0.625, 0.162, 0.100),
            (0.24, 0.64, 0.128, 0.082),
            (0.41, 0.665, 0.082, 0.060),
        ],
        belly_prof,
        dome_start=0.03,
        dome_end=0.03,
    )
    # Sleek swept-back sculpted crimson dorsal ridge fins along the spine
    for sy, h_scute in ((-0.32, 0.065), (-0.15, 0.078), (0.02, 0.082), (0.19, 0.074), (0.35, 0.062)):
        z_back = 0.942 - sy * 0.065
        body.add_feather_blade(
            mat_crest,
            (0.0, sy - 0.045, z_back - 0.032),
            (0.0, sy + 0.085, z_back + h_scute),
            0.036,
            0.022,
            arch_vec=(0.0, -0.012, 0.018),
            steps=3,
        )

    # Agile predatory forearms & curved 3-clawed hands
    for sx in (-1.0, 1.0):
        body.add_curved_tube(
            mat_hide,
            [
                ((sx * 0.16, -0.34, 0.74), 0.056, 0.060),
                ((sx * 0.21, -0.41, 0.63), 0.044, 0.046),
                ((sx * 0.22, -0.46, 0.56), 0.036, 0.038),
                ((sx * 0.20, -0.56, 0.53), 0.028, 0.028),
            ],
            segments=8,
            cap_start=0.35,
            cap_end=0.45,
        )
        for ci, dz in ((-0.022, -0.005), (0.0, 0.004), (0.022, -0.005)):
            body.add_curved_tube(
                mat_teeth,
                [
                    ((sx * 0.20 + ci, -0.56, 0.53 + dz), 0.011, 0.011),
                    ((sx * 0.20 + ci * 1.15, -0.61, 0.515 + dz), 0.008, 0.008),
                    ((sx * 0.20 + ci * 1.25, -0.645, 0.475 + dz), 0.0025, 0.0025),
                ],
                segments=5,
                cap_start=0.25,
                cap_end=0.65,
            )
    body.finish(bpy)

    # --- Dino_Head: sinuous neck, sculpted theropod skull, twin crimson crests, fangs & slit eyes ---
    head_pivot = (0.0, -0.42, 0.84)
    head = PartBuilder("Dino_Head", head_pivot, parent=root)
    head.set_material_uv(mat_hide, mode="box", scale=1.45)
    head.set_material_uv(mat_belly, mode="box", scale=1.70)
    head.set_material_uv(mat_crest, mode="box", scale=1.25)
    head.set_material_uv(mat_teeth, mode="box", scale=4.5)
    head.set_material_uv(mat_eye, mode="preserve")
    head.set_material_smooth(mat_hide, subdiv=0, crease_angle_deg=68.0)
    head.set_material_smooth(mat_crest, subdiv=0, crease_angle_deg=55.0)
    head.set_material_smooth(mat_eye, subdiv=0, crease_angle_deg=85.0)

    # Sinuous S-curved predator neck
    head.add_curved_tube(
        mat_hide,
        [
            ((0.0, -0.40, 0.80), 0.125, 0.128),
            ((0.0, -0.49, 0.91), 0.106, 0.108),
            ((0.0, -0.57, 1.03), 0.094, 0.096),
            ((0.0, -0.65, 1.13), 0.088, 0.090),
            ((0.0, -0.71, 1.16), 0.092, 0.092),
        ],
        segments=10,
        cap_start=0.30,
        cap_end=0.30,
    )
    # Pale throat underside strip
    head.add_curved_tube(
        mat_belly,
        [
            ((0.0, -0.45, 0.76), 0.082, 0.064),
            ((0.0, -0.54, 0.88), 0.068, 0.056),
            ((0.0, -0.63, 1.01), 0.058, 0.048),
            ((0.0, -0.71, 1.10), 0.048, 0.040),
        ],
        segments=8,
        cap_start=0.30,
        cap_end=0.35,
    )

    # Sculpted theropod skull & tapered upper snout (continuous smooth loft!)
    skull_prof = make_organic_profile(12, top_pinch=0.18, bottom_flat=0.32)
    head.add_loft(
        mat_hide,
        [
            (-0.66, 1.165, 0.088, 0.088),
            (-0.74, 1.175, 0.108, 0.102),
            (-0.83, 1.175, 0.092, 0.088),
            (-0.93, 1.168, 0.072, 0.068),
            (-1.03, 1.152, 0.056, 0.054),
            (-1.11, 1.132, 0.036, 0.036),
        ],
        skull_prof,
        dome_start=0.035,
        dome_end=0.032,
    )
    # Slightly open menacing lower jaw
    jaw_prof = make_organic_profile(10, top_pinch=0.08, bottom_flat=0.22)
    head.add_curved_tube(
        mat_hide,
        [
            ((0.0, -0.73, 1.095), 0.078, 0.048),
            ((0.0, -0.83, 1.078), 0.062, 0.042),
            ((0.0, -0.95, 1.050), 0.046, 0.034),
            ((0.0, -1.06, 1.022), 0.030, 0.024),
        ],
        segments=10,
        profile=jaw_prof,
        cap_start=0.30,
        cap_end=0.55,
    )

    # Sculpted supraorbital brow ridges, fiery amber slit eyes & sharp fangs
    for sx in (-1.0, 1.0):
        # Predator brow ridge overhanging eye
        head.add_curved_tube(
            mat_hide,
            [
                ((sx * 0.088, -0.75, 1.225), 0.024, 0.020),
                ((sx * 0.094, -0.805, 1.232), 0.026, 0.020),
                ((sx * 0.076, -0.855, 1.216), 0.018, 0.016),
            ],
            segments=7,
            cap_start=0.35,
            cap_end=0.45,
        )
        # Glossy glowing amber eye with vertical slit pupil
        head.add_eye(
            mat_eye,
            (sx * 0.086, -0.798, 1.196),
            (0.024, 0.024, 0.023),
            (sx * 0.86, -0.48, 0.14),
            segments=10,
            ring_count=7,
        )
        # Rows of sharp curved ivory predator teeth
        for ty, t_len in ((-0.875, 0.046), (-0.935, 0.048), (-0.995, 0.042), (-1.045, 0.032)):
            # Upper fang
            head.add_curved_tube(
                mat_teeth,
                [
                    ((sx * 0.046, ty, 1.132), 0.009, 0.009),
                    ((sx * 0.045, ty + 0.004, 1.132 - t_len), 0.002, 0.002),
                ],
                segments=5,
                cap_start=0.2,
                cap_end=0.6,
            )
            # Lower tooth
            head.add_curved_tube(
                mat_teeth,
                [
                    ((sx * 0.038, ty + 0.024, 1.060), 0.008, 0.008),
                    ((sx * 0.038, ty + 0.020, 1.060 + t_len * 0.72), 0.002, 0.002),
                ],
                segments=5,
                cap_start=0.2,
                cap_end=0.6,
            )

        # Twin iconic sleek semicircular crimson-orange Dilophosaurus head crests (V-fanned twin plates)
        crest_base = [
            (sx * 0.044, -0.745, 1.224),
            (sx * 0.046, -0.825, 1.226),
            (sx * 0.042, -0.910, 1.210),
            (sx * 0.035, -0.995, 1.186),
            (sx * 0.026, -1.065, 1.158),
        ]
        crest_top = [
            (sx * 0.062, -0.725, 1.275),
            (sx * 0.068, -0.815, 1.338),
            (sx * 0.064, -0.910, 1.345),
            (sx * 0.054, -1.002, 1.298),
            (sx * 0.036, -1.076, 1.210),
        ]
        head.add_crescent_crest(mat_crest, sx, crest_base, crest_top, base_thick=0.010, top_thick=0.0035)
    head_obj = head.finish(bpy)

    # --- Articulated Dino_FrillL / Dino_FrillR (parented under Dino_Head for FrillFlare!) ---
    frill_objs: dict[str, Any] = {}
    frill_center = Vector((0.0, -0.60, 1.08))
    rib_angles = [-66.0, -34.0, -2.0, 30.0, 60.0]
    rib_lengths = [0.31, 0.39, 0.42, 0.38, 0.30]

    for fname, side in (("Dino_FrillL", -1.0), ("Dino_FrillR", 1.0)):
        fpivot = (side * 0.06, -0.60, 1.08)
        frill = PartBuilder(fname, fpivot, parent=head_obj, parent_pivot=head_pivot)
        frill.set_material_uv(mat_frill, mode="preserve")
        frill.set_material_uv(mat_crest, mode="box", scale=2.6)
        frill.set_material_smooth(mat_frill, subdiv=0, crease_angle_deg=65.0)
        frill.set_material_smooth(mat_crest, subdiv=0, crease_angle_deg=62.0)

        # Continuous scalloped veined lime-yellow & crimson patagium hood
        frill.add_scalloped_frill(
            mat_frill,
            (frill_center.x + side * 0.025, frill_center.y, frill_center.z),
            side,
            rib_angles,
            rib_lengths,
            sub_per_bay=3,
            scallop_depth=0.16,
            forward_cup=0.068,
        )
        # 5 curved crimson supporting cartilage ribs fanning cleanly along the membrane
        for ang_deg, rlen in zip(rib_angles, rib_lengths):
            ang = math.radians(ang_deg)
            pts: list[tuple[tuple[float, float, float], float, float]] = []
            for t, rad_r in ((0.12, 0.020), (0.55, 0.014), (1.03, 0.007)):
                rad = rlen * t
                dx = side * math.cos(ang) * rad
                dz = math.sin(ang) * rad
                dy = -0.068 * (t**1.45) - 0.014 * math.sin(ang) * t
                pts.append(
                    (
                        (frill_center.x + side * 0.025 + dx, frill_center.y + dy, frill_center.z + dz),
                        rad_r,
                        rad_r,
                    )
                )
            frill.add_curved_tube(mat_crest, pts, segments=6, cap_start=0.35, cap_end=0.65)
        frill_objs[fname] = frill.finish(bpy)

    # --- Dino_Tail: sinuous curved predator tail with pale underside & base dorsal scutes ---
    tail = PartBuilder("Dino_Tail", (0.0, 0.48, 0.74), parent=root)
    tail.set_material_uv(mat_hide, mode="cylindrical", axis="Y", scale_u=1.1, scale_v=2.2)
    tail.set_material_uv(mat_belly, mode="cylindrical", axis="Y", scale_u=1.1, scale_v=2.0)
    tail.set_material_uv(mat_crest, mode="box", scale=2.5)
    tail.set_material_smooth(mat_hide, subdiv=0, crease_angle_deg=72.0)

    tail.add_curved_tube(
        mat_hide,
        [
            ((0.0, 0.44, 0.74), 0.132, 0.135),
            ((0.0, 0.68, 0.75), 0.106, 0.112),
            ((0.0, 0.96, 0.78), 0.082, 0.086),
            ((0.0, 1.26, 0.82), 0.060, 0.064),
            ((0.0, 1.56, 0.87), 0.040, 0.042),
            ((0.0, 1.82, 0.90), 0.023, 0.024),
            ((0.0, 2.02, 0.91), 0.009, 0.010),
        ],
        segments=10,
        cap_start=0.30,
        cap_end=0.80,
    )
    tail.add_curved_tube(
        mat_belly,
        [
            ((0.0, 0.46, 0.67), 0.072, 0.048),
            ((0.0, 0.80, 0.70), 0.052, 0.036),
            ((0.0, 1.18, 0.76), 0.034, 0.024),
            ((0.0, 1.52, 0.83), 0.018, 0.014),
        ],
        segments=8,
        cap_start=0.25,
        cap_end=0.55,
    )
    for ty, tz, h_sc in ((0.60, 0.86, 0.058), (0.80, 0.87, 0.048), (1.02, 0.88, 0.038)):
        tail.add_feather_blade(
            mat_crest,
            (0.0, ty - 0.025, tz - 0.018),
            (0.0, ty + 0.055, tz + h_sc),
            0.024,
            0.018,
            arch_vec=(0.0, -0.010, 0.014),
            steps=3,
        )
    tail.finish(bpy)

    # --- Dino_LegL / Dino_LegR: continuous digitigrade sprinter hind legs + clawed 3-toed feet ---
    for name, sx in (("Dino_LegL", -1.0), ("Dino_LegR", 1.0)):
        leg = PartBuilder(name, (sx * 0.19, 0.08, 0.68), parent=root)
        leg.set_material_uv(mat_hide, mode="box", scale=1.55)
        leg.set_material_uv(mat_teeth, mode="box", scale=4.2)
        leg.set_material_smooth(mat_hide, subdiv=0, crease_angle_deg=70.0)
        leg.set_material_smooth(mat_teeth, subdiv=0, crease_angle_deg=50.0)

        # Continuous sculpted muscular thigh -> knee -> calf -> ankle -> metatarsus -> foot pad
        leg.add_curved_tube(
            mat_hide,
            [
                ((sx * 0.175, 0.11, 0.72), 0.112, 0.142),
                ((sx * 0.195, 0.04, 0.58), 0.094, 0.114),
                ((sx * 0.208, -0.025, 0.45), 0.068, 0.078),
                ((sx * 0.208, 0.025, 0.33), 0.056, 0.062),
                ((sx * 0.200, 0.090, 0.22), 0.043, 0.046),
                ((sx * 0.200, 0.055, 0.12), 0.036, 0.038),
                ((sx * 0.200, 0.010, 0.032), 0.044, 0.032),
            ],
            segments=10,
            cap_start=0.35,
            cap_end=0.35,
        )
        # Fleshy foot pad seated flush on z=0
        leg.add_sphere(
            mat_hide,
            (sx * 0.20, -0.01, 0.024),
            (0.056, 0.058, 0.024),
            segments=8,
            ring_count=6,
        )
        # 3 sculpted splayed predator toes with curved ivory sickle claws flush on z=0
        for yaw, tlen in ((-0.32, 0.165), (0.0, 0.195), (0.32, 0.165)):
            dx = math.sin(yaw)
            dy = -math.cos(yaw)
            p0 = (sx * 0.20 + dx * 0.025, -0.01 + dy * 0.025, 0.022)
            p1 = (sx * 0.20 + dx * (tlen * 0.55), -0.01 + dy * (tlen * 0.55), 0.020)
            p2 = (sx * 0.20 + dx * tlen, -0.01 + dy * tlen, 0.016)
            leg.add_curved_tube(
                mat_hide,
                [
                    (p0, 0.022, 0.020),
                    (p1, 0.019, 0.018),
                    (p2, 0.014, 0.013),
                ],
                segments=7,
                cap_start=0.30,
                cap_end=0.35,
            )
            # Curved ivory toe claw
            c_mid = (sx * 0.20 + dx * (tlen + 0.026), -0.01 + dy * (tlen + 0.026), 0.018)
            c_tip = (sx * 0.20 + dx * (tlen + 0.054), -0.01 + dy * (tlen + 0.054), 0.004)
            leg.add_curved_tube(
                mat_teeth,
                [
                    (p2, 0.013, 0.013),
                    (c_mid, 0.009, 0.010),
                    (c_tip, 0.0025, 0.0025),
                ],
                segments=5,
                cap_start=0.25,
                cap_end=0.65,
            )
        # Small inner dewclaw
        leg.add_curved_tube(
            mat_hide,
            [
                ((sx * 0.17, 0.035, 0.060), 0.014, 0.014),
                ((sx * 0.155, 0.075, 0.036), 0.010, 0.010),
            ],
            segments=6,
            cap_start=0.25,
            cap_end=0.35,
        )
        leg.add_curved_tube(
            mat_teeth,
            [
                ((sx * 0.155, 0.075, 0.036), 0.009, 0.009),
                ((sx * 0.150, 0.098, 0.016), 0.0025, 0.0025),
            ],
            segments=5,
            cap_start=0.25,
            cap_end=0.65,
        )
        leg.finish(bpy)

    # --- FrillFlare glTF animation (20 frames @ 24fps): dramatic frill snap-flare & rattle ---
    add_unified_rotation_action(
        bpy,
        "FrillFlare",
        [
            (
                frill_objs["Dino_FrillL"],
                [
                    (1, (0.0, 0.0, 0.0)),
                    (5, (0.0, 0.0, 0.36)),
                    (9, (0.0, 0.0, 0.22)),
                    (13, (0.0, 0.0, 0.38)),
                    (17, (0.0, 0.0, 0.24)),
                    (21, (0.0, 0.0, 0.0)),
                ],
            ),
            (
                frill_objs["Dino_FrillR"],
                [
                    (1, (0.0, 0.0, 0.0)),
                    (5, (0.0, 0.0, -0.36)),
                    (9, (0.0, 0.0, -0.22)),
                    (13, (0.0, 0.0, -0.38)),
                    (17, (0.0, 0.0, -0.24)),
                    (21, (0.0, 0.0, 0.0)),
                ],
            ),
            (
                head_obj,
                [
                    (1, (0.0, 0.0, 0.0)),
                    (6, (-0.16, 0.0, 0.0)),
                    (14, (0.14, 0.0, 0.0)),
                    (21, (0.0, 0.0, 0.0)),
                ],
            ),
        ],
    )


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "dodo")
    if variant == "dodo":
        build_dodo(bpy)
    elif variant == "dilophosaur":
        build_dilophosaur(bpy)
    else:
        raise ValueError(f"Unknown dinos_small variant: {variant!r}")
