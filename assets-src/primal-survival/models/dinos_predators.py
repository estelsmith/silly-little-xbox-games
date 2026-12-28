"""Procedural Blender generators for apex Primal Survival predators (Hero UV-PBR Edition).

Variants (via params["variant"]):
  - "raptor" : Sleek athletic tiger-striped Utahraptor with sunset-orange head crest, forearm &
               tail fan plumes, curved sickle killing-claws, fierce amber eyes & Stride anim.
  - "trex"   : Iconic cover-art Apex T-Rex with deep sculpted boxy-brow theropod skull, fiery
               amber eyes under overhanging brows, articulated Dino_Jaw + tongue + varied curved
               serrated fangs, forest-olive scaly hide, dense dorsal crest scutes & organic flank
               osteoderms, hyper-muscular haunches, tiny clawed forelimbs & Roar anim.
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
    make_dino_armor_pbr,
    make_dino_feather_pbr,
    make_dino_scale_pbr,
    make_emissive_crystal_pbr,
    make_wing_membrane_pbr,
    smooth_mesh_organic,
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
    """Create a single slotted Blender Action + NLA strips so glTF exports one unified clip."""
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
# Organic Cross-Section Profiles (Normalized X, Z in [-1..1])
# ---------------------------------------------------------------------------


def make_ellipse_profile(
    n: int = 12,
    *,
    top_ridge: float = 0.0,
    bottom_flat: float = 0.0,
    pear: float = 0.0,
) -> list[tuple[float, float]]:
    """Generate a smooth closed 2D anatomical profile starting from top (+Z)."""
    pts: list[tuple[float, float]] = []
    for i in range(n):
        theta = (2.0 * math.pi * i) / n
        px = math.sin(theta)
        pz = math.cos(theta)
        if pear != 0.0:
            # Broader muscular upper back, leaner ventral keel (or vice versa)
            px *= 1.0 + pear * pz
        if top_ridge > 0.0 and pz > 0.0:
            pz += top_ridge * (pz ** 3)
        if bottom_flat > 0.0 and pz < -0.2:
            t = min(1.0, (-pz - 0.2) / 0.8)
            pz = pz * (1.0 - bottom_flat * 0.35 * t)
        pts.append((px, pz))
    return pts


def make_boxy_snout_profile(n: int = 14) -> list[tuple[float, float]]:
    """Sculpted theropod snout cross-section: muscular boxy brow/nasal bridge & flared maxilla."""
    pts: list[tuple[float, float]] = []
    for i in range(n):
        theta = (2.0 * math.pi * i) / n
        sx = math.sin(theta)
        cz = math.cos(theta)
        px = math.copysign(abs(sx) ** 0.76, sx)
        pz = math.copysign(abs(cz) ** 0.82, cz)
        # Raised narrower dorsal nasal ridge with proud supra-orbital shoulders
        if pz > 0.40:
            t = (pz - 0.40) / 0.60
            px *= 1.0 - 0.22 * t
            pz += 0.10 * (t * t)
        # Slight inward tuck along lower gumline
        if pz < -0.45:
            px *= 0.88
        pts.append((px, pz))
    return pts


def make_jaw_profile(n: int = 12) -> list[tuple[float, float]]:
    """Heavy sculpted theropod mandible: broad upper gum deck & deep rounded muscular chin."""
    pts: list[tuple[float, float]] = []
    for i in range(n):
        theta = (2.0 * math.pi * i) / n
        sx = math.sin(theta)
        cz = math.cos(theta)
        px = math.copysign(abs(sx) ** 0.80, sx)
        pz = cz * (0.58 if cz > 0.0 else 1.08)
        if pz < -0.25:
            px *= 0.86
        pts.append((px, pz))
    return pts


TORSO_PROFILE_12 = make_ellipse_profile(12, top_ridge=0.10, bottom_flat=0.12, pear=0.06)
TORSO_PROFILE_16 = make_ellipse_profile(16, top_ridge=0.11, bottom_flat=0.12, pear=0.08)
BELLY_PROFILE_10 = make_ellipse_profile(10, top_ridge=0.0, bottom_flat=0.14)
SNOUT_PROFILE_14 = make_boxy_snout_profile(14)
JAW_PROFILE_12 = make_jaw_profile(12)


class OrganicPartBuilder:
    """Articulated dinosaur sub-part built as an Empty parent with smooth UV-PBR child meshes.

    Keeps one welded mesh per material so glTF avoids duplicate-accessor bloat and
    runtime variant-tinting (`isPrimaryHideMaterial`) works cleanly on Empty targets.
    """

    def __init__(
        self,
        name: str,
        pivot: tuple[float, float, float],
        *,
        parent: Any = None,
        parent_pivot: tuple[float, float, float] = (0.0, 0.0, 0.0),
        default_uv_scale: float = 0.85,
    ) -> None:
        self.name = name
        self.pivot = Vector(pivot)
        self.parent = parent
        self.parent_pivot = Vector(parent_pivot)
        self.default_uv_scale = float(default_uv_scale)
        self._bms: dict[str, bmesh.types.BMesh] = {}
        self._mats: dict[str, Any] = {}
        self._order: list[str] = []
        self._has_custom_uv: dict[str, bool] = {}

    def _get_bm(self, mat: Any) -> bmesh.types.BMesh:
        key = mat.name
        if key not in self._bms:
            self._bms[key] = bmesh.new()
            self._mats[key] = mat
            self._order.append(key)
            self._has_custom_uv[key] = False
        return self._bms[key]

    def _merge(self, tmp: bmesh.types.BMesh, mat: Any, *, preserve_uv: bool = False) -> None:
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        dst = self._get_bm(mat)
        tmp.verts.index_update()
        vert_map = {v.index: dst.verts.new(v.co - self.pivot) for v in tmp.verts}

        src_uv = tmp.loops.layers.uv.active if preserve_uv else None
        dst_uv = dst.loops.layers.uv.verify() if src_uv is not None else None
        if src_uv is not None:
            self._has_custom_uv[mat.name] = True

        for f in tmp.faces:
            try:
                nf = dst.faces.new([vert_map[v.index] for v in f.verts])
                if src_uv is not None and dst_uv is not None:
                    for sl, dl in zip(f.loops, nf.loops):
                        dl[dst_uv].uv = sl[src_uv].uv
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
        """Smooth UV-sphere sculpted volume (eyes, orbital rims, musculature, foot pads)."""
        tmp = bmesh.new()
        bmesh.ops.create_uvsphere(tmp, u_segments=segments, v_segments=ring_count, radius=1.0)
        bmesh.ops.transform(
            tmp, matrix=Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0)), verts=tmp.verts
        )
        xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
        bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
        self._merge(tmp, mat)

    def add_scute(
        self,
        mat: Any,
        loc: tuple[float, float, float],
        scale: tuple[float, float, float],
        rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
        *,
        pointed: bool = True,
    ) -> None:
        """Sculpted keratinous osteoderm ridge scute or flush oval flank plate."""
        tmp = bmesh.new()
        n = 6
        base_ring: list[Any] = []
        mid_ring: list[Any] = []
        for i in range(n):
            ang = (2.0 * math.pi * i) / n
            cx = math.sin(ang)
            cy = math.cos(ang)
            base_ring.append(tmp.verts.new((cx * 1.0, cy * 1.0, -0.40)))
            mid_ring.append(
                tmp.verts.new(
                    (
                        cx * (0.56 if pointed else 0.78),
                        cy * (0.74 if pointed else 0.84),
                        0.42 if pointed else 0.34,
                    )
                )
            )
        top_v = tmp.verts.new((0.0, 0.24 if pointed else 0.0, 1.0 if pointed else 0.72))
        bot_v = tmp.verts.new((0.0, 0.0, -0.50))

        for i in range(n):
            inext = (i + 1) % n
            tmp.faces.new((base_ring[i], base_ring[inext], mid_ring[inext], mid_ring[i]))
            tmp.faces.new((mid_ring[i], mid_ring[inext], top_v))
            tmp.faces.new((bot_v, base_ring[inext], base_ring[i]))

        bmesh.ops.transform(
            tmp, matrix=Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0)), verts=tmp.verts
        )
        xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
        bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
        self._merge(tmp, mat)

    def add_loft(
        self,
        mat: Any,
        sections: list[tuple[float, float, float, float]],
        profile: list[tuple[float, float]],
        *,
        x_center: float = 0.0,
        dome_caps: bool = True,
    ) -> None:
        """Smooth anatomical loft along Y with optional domed pole caps (zero flat-cap pinch)."""
        tmp = bmesh.new()
        rings: list[list[Any]] = []
        for y, cz, rx, rz in sections:
            rings.append([tmp.verts.new((x_center + px * rx, y, cz + pz * rz)) for px, pz in profile])
        n = len(profile)
        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for k in range(n):
                kn = (k + 1) % n
                tmp.faces.new((r0[k], r0[kn], r1[kn], r1[k]))

        if dome_caps and len(sections) >= 2:
            y0, cz0, rx0, rz0 = sections[0]
            y1, cz1, _, _ = sections[1]
            dy0 = y0 - y1
            dir0 = 1.0 if dy0 >= 0.0 else -1.0
            dome0 = min(abs(dy0) * 0.45, max(rx0, rz0) * 0.48)
            p0 = tmp.verts.new((x_center, y0 + dir0 * dome0, cz0 + (cz0 - cz1) * 0.15))
            for k in range(n):
                kn = (k + 1) % n
                tmp.faces.new((rings[0][kn], rings[0][k], p0))

            yl, czl, rxl, rzl = sections[-1]
            yp, czp, _, _ = sections[-2]
            dyl = yl - yp
            dirl = 1.0 if dyl >= 0.0 else -1.0
            domel = min(abs(dyl) * 0.45, max(rxl, rzl) * 0.48)
            pl = tmp.verts.new((x_center, yl + dirl * domel, czl + (czl - czp) * 0.15))
            for k in range(n):
                kn = (k + 1) % n
                tmp.faces.new((rings[-1][k], rings[-1][kn], pl))
        else:
            tmp.faces.new(list(reversed(rings[0])))
            tmp.faces.new(rings[-1])
            bmesh.ops.triangulate(tmp, faces=[f for f in tmp.faces if len(f.verts) > 4])

        self._merge(tmp, mat)

    def add_spline_tube(
        self,
        mat: Any,
        stations: list[tuple[tuple[float, float, float], float, float]],
        *,
        segments: int = 10,
        dome_start: bool = True,
        dome_end: bool = True,
        top_ridge: float = 0.0,
        pear: float = 0.0,
    ) -> None:
        """Sweep a smooth elliptical cross-section along an arbitrary 3D polyline with parallel-transport frames."""
        if len(stations) < 2:
            return
        tmp = bmesh.new()
        pts = [Vector(s[0]) for s in stations]
        n = max(4, int(segments))
        prof = make_ellipse_profile(n, top_ridge=top_ridge, pear=pear)

        tangents: list[Vector] = []
        for i in range(len(pts)):
            if i == 0:
                t = pts[1] - pts[0]
            elif i == len(pts) - 1:
                t = pts[-1] - pts[-2]
            else:
                t = (pts[i + 1] - pts[i - 1]) * 0.5
            if t.length < 1e-6:
                t = Vector((0.0, 1.0, 0.0))
            else:
                t = t.normalized()
            tangents.append(t)

        rings: list[list[Any]] = []
        prev_right: Vector | None = None
        for (_, r_side, r_up), pt, tan in zip(stations, pts, tangents):
            if prev_right is None:
                ref_x = Vector((1.0, 0.0, 0.0))
                if abs(tan.dot(ref_x)) > 0.92:
                    ref_x = Vector((0.0, 1.0, 0.0))
                up = tan.cross(ref_x).normalized()
                right = up.cross(tan).normalized()
            else:
                proj = prev_right - tan * prev_right.dot(tan)
                if proj.length < 1e-5:
                    ref_x = Vector((1.0, 0.0, 0.0))
                    if abs(tan.dot(ref_x)) > 0.92:
                        ref_x = Vector((0.0, 1.0, 0.0))
                    up = tan.cross(ref_x).normalized()
                    right = up.cross(tan).normalized()
                else:
                    right = proj.normalized()
                    up = tan.cross(right).normalized()
            prev_right = right

            ring = [
                tmp.verts.new(pt + right * (px * r_side) + up * (pz * r_up))
                for px, pz in prof
            ]
            rings.append(ring)

        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for k in range(n):
                kn = (k + 1) % n
                tmp.faces.new((r0[k], r0[kn], r1[kn], r1[k]))

        if dome_start:
            _, r_s0, r_u0 = stations[0]
            cap_dist = min(0.52 * max(r_s0, r_u0), (pts[1] - pts[0]).length * 0.45)
            p0 = tmp.verts.new(pts[0] - tangents[0] * cap_dist)
            for k in range(n):
                kn = (k + 1) % n
                tmp.faces.new((rings[0][kn], rings[0][k], p0))
        else:
            tmp.faces.new(list(reversed(rings[0])))

        if dome_end:
            _, r_sl, r_ul = stations[-1]
            cap_dist = min(0.52 * max(r_sl, r_ul), (pts[-1] - pts[-2]).length * 0.45)
            pl = tmp.verts.new(pts[-1] + tangents[-1] * cap_dist)
            for k in range(n):
                kn = (k + 1) % n
                tmp.faces.new((rings[-1][k], rings[-1][kn], pl))
        else:
            tmp.faces.new(rings[-1])

        bmesh.ops.triangulate(tmp, faces=[f for f in tmp.faces if len(f.verts) > 4])
        self._merge(tmp, mat)

    def add_curved_claw(
        self,
        mat: Any,
        base: tuple[float, float, float],
        mid: tuple[float, float, float],
        tip: tuple[float, float, float],
        r_base: float,
        *,
        r_mid: float | None = None,
        segments: int = 6,
        side_squash: float = 0.68,
    ) -> None:
        """Sculpted curved bone claw or serrated predator fang with sharp tapered tip."""
        p0 = Vector(base)
        p1 = Vector(mid)
        p2 = Vector(tip)
        rm = r_base * 0.62 if r_mid is None else r_mid

        def bez(t: float) -> Vector:
            u = 1.0 - t
            return p0 * (u * u) + p1 * (2.0 * u * t) + p2 * (t * t)

        stations = [
            (tuple(bez(0.0)), r_base * side_squash, r_base),
            (tuple(bez(0.35)), (r_base * 0.78 + rm * 0.22) * side_squash, r_base * 0.78 + rm * 0.22),
            (tuple(bez(0.72)), rm * 0.54 * side_squash, rm * 0.54),
            (tuple(bez(1.0)), max(0.0025, r_base * 0.12), max(0.0025, r_base * 0.12)),
        ]
        self.add_spline_tube(mat, stations, segments=segments, dome_start=False, dome_end=True)

    def add_feather_plume(
        self,
        mat: Any,
        base_pos: tuple[float, float, float],
        tip_pos: tuple[float, float, float],
        width: float,
        *,
        thickness: float = 0.018,
        arch_vec: tuple[float, float, float] = (0.0, 0.0, 0.03),
        roll_deg: float = 0.0,
        steps: int = 4,
    ) -> None:
        """Sculpted aerodynamic feathered plume with raised central rachis & plume-aligned UVs."""
        p0 = Vector(base_pos)
        p2 = Vector(tip_pos)
        p1 = (p0 + p2) * 0.5 + Vector(arch_vec)
        chord = p2 - p0
        if chord.length < 1e-5:
            return
        fwd = chord.normalized()
        up_ref = Vector((0.0, 0.0, 1.0))
        if abs(fwd.dot(up_ref)) > 0.94:
            up_ref = Vector((0.0, 1.0, 0.0))
        side = fwd.cross(up_ref).normalized()
        normal = side.cross(fwd).normalized()
        if abs(roll_deg) > 1e-3:
            rot_m = Matrix.Rotation(math.radians(roll_deg), 3, fwd)
            side = (rot_m @ side).normalized()
            normal = (rot_m @ normal).normalized()

        tmp = bmesh.new()
        uv_layer = tmp.loops.layers.uv.verify()

        rings: list[list[Any]] = []
        v_coords: list[float] = []
        for i in range(steps + 1):
            t = i / float(steps)
            u = 1.0 - t
            center = p0 * (u * u) + p1 * (2.0 * u * t) + p2 * (t * t)
            w_profile = math.sin(math.pi * (0.14 + 0.82 * t)) ** 0.68
            if i == steps:
                w_profile = 0.12
            hw = width * 0.5 * w_profile
            ht = thickness * 0.5 * (1.0 - 0.52 * t)
            ring = [
                tmp.verts.new(center - side * hw),
                tmp.verts.new(center + normal * ht),
                tmp.verts.new(center + side * hw),
                tmp.verts.new(center - normal * ht),
            ]
            rings.append(ring)
            v_coords.append(t)

        u_ring = [0.0, 0.5, 1.0, 0.5]
        for i in range(steps):
            r0, r1 = rings[i], rings[i + 1]
            v0, v1 = v_coords[i], v_coords[i + 1]
            for k in range(4):
                kn = (k + 1) % 4
                face = tmp.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
                face.loops[0][uv_layer].uv = (u_ring[k], v0)
                face.loops[1][uv_layer].uv = (u_ring[kn], v0)
                face.loops[2][uv_layer].uv = (u_ring[kn], v1)
                face.loops[3][uv_layer].uv = (u_ring[k], v1)

        tip_v = tmp.verts.new(p2 + fwd * (width * 0.16))
        for k in range(4):
            kn = (k + 1) % 4
            face = tmp.faces.new((rings[-1][k], rings[-1][kn], tip_v))
            face.loops[0][uv_layer].uv = (u_ring[k], 0.94)
            face.loops[1][uv_layer].uv = (u_ring[kn], 0.94)
            face.loops[2][uv_layer].uv = (0.5, 1.0)

        base_v = tmp.verts.new(p0 - fwd * (thickness * 0.4))
        for k in range(4):
            kn = (k + 1) % 4
            face = tmp.faces.new((rings[0][kn], rings[0][k], base_v))
            face.loops[0][uv_layer].uv = (u_ring[kn], 0.05)
            face.loops[1][uv_layer].uv = (u_ring[k], 0.05)
            face.loops[2][uv_layer].uv = (0.5, 0.0)

        self._merge(tmp, mat, preserve_uv=True)

    def finish(
        self,
        bpy: Any,
        *,
        uv_scales: dict[str, float] | None = None,
        crease_angles: dict[str, float] | None = None,
        displace: dict[str, tuple[float, float, int]] | None = None,
    ) -> Any:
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

            if displace and key in displace:
                amp, freq, seed = displace[key]
                add_surface_displacement(child, amplitude=amp, freq=freq, seed=seed)

            crease_deg = (crease_angles or {}).get(key, 66.0)
            smooth_mesh_organic(child, subdiv=0, crease_angle_deg=crease_deg)

            if not self._has_custom_uv.get(key, False):
                scale = (uv_scales or {}).get(key, self.default_uv_scale)
                auto_uv_box_project(child, scale=scale)

        self._bms.clear()
        return pivot_obj


# ---------------------------------------------------------------------------
# 1. RAPTOR (pivot: bottom-center, targetHeight: 1.85, maxTri: 5200, maxMat: 6)
# ---------------------------------------------------------------------------
def build_raptor(bpy: Any) -> None:
    """Hero smooth-shaded UV-PBR Primal Survival Utahraptor facing -Y with seamless tiger-striped
    rust-ochre scales, feathered crest/arm/tail plumes, curved sickle claws, amber eyes & Stride."""
    # NOTE: belly_hex=None avoids horizontal UV-wrap bands on triplanar flanks;
    # sculpted RaptorBellySand handles clean anatomical ventral counter-shading.
    mat_hide = make_dino_scale_pbr(
        bpy,
        "RaptorHideRust",
        "#9C442B",
        "#2A1E22",
        belly_hex=None,
        scale_freq=22.0,
        roughness=0.52,
        bump=0.82,
        seed=101,
        size=512,
    )
    mat_belly = make_dino_scale_pbr(
        bpy,
        "RaptorBellySand",
        "#D8BE95",
        "#B08C60",
        belly_hex=None,
        scale_freq=20.0,
        roughness=0.66,
        bump=0.52,
        seed=102,
        size=256,
    )
    mat_stripe = make_dino_scale_pbr(
        bpy,
        "RaptorStripeSlate",
        "#292731",
        "#582A22",
        belly_hex=None,
        scale_freq=24.0,
        roughness=0.56,
        bump=0.72,
        seed=103,
        size=256,
    )
    mat_feather = make_dino_feather_pbr(
        bpy,
        "RaptorFeatherOrange",
        "#ED6A18",
        "#FFBC38",
        roughness=0.58,
        bump=0.78,
        seed=104,
        size=256,
    )
    mat_claw = make_dino_armor_pbr(
        bpy,
        "RaptorClawIvory",
        "#DDD0B0",
        "#F8F2E2",
        roughness=0.34,
        bump=0.70,
        seed=105,
        size=256,
    )
    mat_eye = make_emissive_crystal_pbr(
        bpy,
        "RaptorEyeAmber",
        "#FFAA14",
        strength=1.10,
        roughness=0.12,
        seed=106,
        size=128,
    )

    uv_map = {
        mat_hide.name: 0.92,
        mat_belly.name: 1.05,
        mat_stripe.name: 1.05,
        mat_claw.name: 1.40,
        mat_eye.name: 2.00,
    }
    crease_map = {
        mat_hide.name: 68.0,
        mat_belly.name: 66.0,
        mat_stripe.name: 62.0,
        mat_feather.name: 44.0,
        mat_claw.name: 54.0,
        mat_eye.name: 72.0,
    }

    root = make_root_empty(bpy)

    # --- Dino_Body ---
    body = OrganicPartBuilder("Dino_Body", (0.0, 0.0, 1.08), parent=root, default_uv_scale=0.92)
    # Athletic curved-spine predator torso: deep chest, lean waist, arched muscular pelvis
    body.add_loft(
        mat_hide,
        [
            (-0.80, 1.19, 0.17, 0.20),
            (-0.56, 1.13, 0.27, 0.30),
            (-0.26, 1.09, 0.30, 0.32),
            (0.04, 1.11, 0.27, 0.28),
            (0.34, 1.16, 0.29, 0.29),
            (0.60, 1.16, 0.25, 0.24),
            (0.80, 1.15, 0.19, 0.19),
        ],
        TORSO_PROFILE_12,
    )
    # Sculpted sandy-cream ventral sternum & belly keel
    body.add_loft(
        mat_belly,
        [
            (-0.66, 0.96, 0.15, 0.11),
            (-0.30, 0.85, 0.21, 0.13),
            (0.06, 0.89, 0.18, 0.11),
            (0.42, 0.98, 0.14, 0.09),
        ],
        BELLY_PROFILE_10,
    )
    # Sleek, flush dark dorsal spine ridge + crisp contoured tiger-stripe bands across ribs
    body.add_spline_tube(
        mat_stripe,
        [
            ((0.0, -0.66, 1.385), 0.055, 0.030),
            ((0.0, -0.26, 1.430), 0.072, 0.032),
            ((0.0, 0.06, 1.410), 0.068, 0.030),
            ((0.0, 0.36, 1.468), 0.068, 0.030),
            ((0.0, 0.74, 1.355), 0.048, 0.024),
        ],
        segments=8,
        top_ridge=0.14,
    )
    # 5 crisp arched tiger stripes hugging the exact torso contour cleanly (no buried blotches)
    for sy, rx_t, cz_t, rz_t in (
        (-0.52, 0.275, 1.13, 0.305),
        (-0.26, 0.305, 1.09, 0.325),
        (0.00, 0.278, 1.11, 0.288),
        (0.26, 0.292, 1.15, 0.295),
        (0.52, 0.262, 1.16, 0.255),
    ):
        for sx in (-1.0, 1.0):
            # Sample 4 angles along the upper-to-mid flank so each tiger stripe hugs the hide
            stripe_pts: list[tuple[tuple[float, float, float], float, float]] = []
            for k, ang in enumerate((0.18, 0.56, 0.96, 1.32)):
                px = sx * math.sin(ang) * (rx_t * 1.015)
                pz = cz_t + math.cos(ang) * (rz_t * 1.015)
                py = sy + k * 0.036
                rad = 0.026 - k * 0.0045
                stripe_pts.append(((px, py, pz), rad, rad * 0.72))
            body.add_spline_tube(mat_stripe, stripe_pts, segments=5)

    # Articulated predatory forearms with layered sunset-orange wing plumes & sharp curved talons
    for sx in (-1.0, 1.0):
        body.add_spline_tube(
            mat_hide,
            [
                ((sx * 0.22, -0.54, 1.03), 0.092, 0.098),
                ((sx * 0.29, -0.63, 0.84), 0.062, 0.066),
                ((sx * 0.31, -0.72, 0.73), 0.052, 0.054),
                ((sx * 0.28, -0.90, 0.78), 0.042, 0.042),
                ((sx * 0.25, -0.98, 0.76), 0.035, 0.029),
            ],
            segments=8,
        )
        # 5 lush overlapping sunset-orange forearm flight-plumes
        for k in range(5):
            t = k / 4.0
            bx = sx * (0.31 - t * 0.04)
            by = -0.70 - t * 0.22
            bz = 0.75 + t * 0.03
            plen = 0.24 - t * 0.03
            body.add_feather_plume(
                mat_feather,
                (bx, by, bz),
                (bx + sx * 0.05, by + plen * 0.84, bz - plen * 0.56),
                width=0.082 - t * 0.008,
                thickness=0.015,
                arch_vec=(sx * 0.02, 0.01, -0.02),
                roll_deg=sx * 24.0,
                steps=3,
            )
        # 3 sharp curved grasping hand claws
        for ci, dz, reach in ((-0.026, 0.006, 0.115), (0.0, 0.0, 0.145), (0.026, -0.006, 0.105)):
            fx = sx * 0.25 + ci
            body.add_curved_claw(
                mat_claw,
                (fx, -0.97, 0.76 + dz),
                (fx, -0.97 - reach * 0.62, 0.76 + dz - 0.02),
                (fx, -0.97 - reach, 0.76 + dz - 0.105),
                0.015,
                segments=5,
            )

    body_obj = body.finish(
        bpy,
        uv_scales=uv_map,
        crease_angles=crease_map,
        displace={mat_hide.name: (0.0045, 3.8, 111)},
    )

    # --- Dino_Head ---
    head = OrganicPartBuilder("Dino_Head", (0.0, -0.68, 1.24), parent=root, default_uv_scale=0.95)
    # Graceful muscular S-curved predator neck blending seamlessly into chest
    head.add_spline_tube(
        mat_hide,
        [
            ((0.0, -0.60, 1.17), 0.185, 0.215),
            ((0.0, -0.78, 1.33), 0.150, 0.174),
            ((0.0, -0.94, 1.50), 0.132, 0.152),
            ((0.0, -1.07, 1.61), 0.128, 0.144),
        ],
        segments=10,
        top_ridge=0.08,
    )
    # Pale throat underside sweeping cleanly up to jaw
    head.add_spline_tube(
        mat_belly,
        [
            ((0.0, -0.64, 1.04), 0.115, 0.080),
            ((0.0, -0.86, 1.28), 0.092, 0.068),
            ((0.0, -1.06, 1.48), 0.078, 0.056),
        ],
        segments=8,
    )
    # Sculpted aerodynamic predator cranium & tapered upper snout
    head.add_loft(
        mat_hide,
        [
            (-1.02, 1.61, 0.138, 0.138),
            (-1.20, 1.63, 0.146, 0.145),
            (-1.35, 1.62, 0.120, 0.124),
            (-1.52, 1.60, 0.095, 0.100),
            (-1.68, 1.57, 0.072, 0.076),
            (-1.79, 1.54, 0.048, 0.050),
        ],
        SNOUT_PROFILE_14,
    )
    # Sleek sculpted lower mandible (parted in fierce snarl)
    head.add_loft(
        mat_hide,
        [
            (-1.14, 1.50, 0.112, 0.068),
            (-1.33, 1.45, 0.094, 0.058),
            (-1.54, 1.41, 0.072, 0.046),
            (-1.73, 1.38, 0.045, 0.034),
        ],
        JAW_PROFILE_12,
    )
    # Dark tiger nasal crest, angry overhanging brow ridges & recessed sockets
    head.add_spline_tube(
        mat_stripe,
        [
            ((0.0, -1.08, 1.74), 0.040, 0.024),
            ((0.0, -1.39, 1.72), 0.032, 0.020),
            ((0.0, -1.68, 1.63), 0.020, 0.015),
        ],
        segments=6,
    )
    for sx in (-1.0, 1.0):
        # Swept angry brow ridge overhanging eye socket
        head.add_spline_tube(
            mat_stripe,
            [
                ((sx * 0.106, -1.16, 1.72), 0.032, 0.028),
                ((sx * 0.128, -1.27, 1.71), 0.034, 0.028),
                ((sx * 0.102, -1.38, 1.67), 0.022, 0.020),
            ],
            segments=6,
        )
        # Dark recessed orbital socket cup
        head.add_sphere(mat_stripe, (sx * 0.118, -1.27, 1.645), (0.030, 0.046, 0.042), segments=8, ring_count=6)
        # Fierce glowing golden-amber eye tucked cleanly beneath brow
        head.add_sphere(mat_eye, (sx * 0.128, -1.278, 1.644), (0.020, 0.030, 0.028), segments=8, ring_count=6)
        # Sculpted nostril ridge
        head.add_sphere(mat_stripe, (sx * 0.042, -1.70, 1.59), (0.015, 0.022, 0.014), segments=6, ring_count=4)

        # Curved razor-sharp upper & lower teeth
        for i, ty in enumerate((-1.35, -1.43, -1.51, -1.59, -1.67)):
            w_u = 0.082 - i * 0.0085
            z_u = 1.545 - i * 0.011
            tlen = 0.070 - i * 0.005
            head.add_curved_claw(
                mat_claw,
                (sx * w_u, ty, z_u),
                (sx * w_u, ty + 0.008, z_u - tlen * 0.52),
                (sx * (w_u * 0.94), ty + 0.018, z_u - tlen),
                0.013 - i * 0.001,
                segments=4,
            )
            if i < 4:
                w_l = 0.068 - i * 0.007
                z_l = 1.460 - i * 0.014
                head.add_curved_claw(
                    mat_claw,
                    (sx * w_l, ty - 0.02, z_l),
                    (sx * w_l, ty - 0.012, z_l + 0.026),
                    (sx * (w_l * 0.95), ty - 0.004, z_l + 0.048),
                    0.010,
                    segments=4,
                )

    # Lush dramatic swept-back sunset-orange head crest plumes + cheek tufts
    for k in range(6):
        t = k / 5.0
        by = -1.19 + t * 0.28
        bz = 1.73 - t * 0.16
        plen = 0.42 - t * 0.06
        head.add_feather_plume(
            mat_feather,
            (0.0, by, bz),
            (0.0, by + plen * 0.86, bz + plen * 0.44 - t * 0.08),
            width=0.115 - t * 0.012,
            thickness=0.020,
            arch_vec=(0.0, 0.02, 0.065),
            steps=3,
        )
        if k < 4:
            for sx in (-1.0, 1.0):
                head.add_feather_plume(
                    mat_feather,
                    (sx * (0.068 - t * 0.01), by + 0.02, bz - 0.03),
                    (sx * (0.155 - t * 0.02), by + plen * 0.80, bz + plen * 0.28 - t * 0.06),
                    width=0.082 - t * 0.008,
                    thickness=0.015,
                    arch_vec=(sx * 0.02, 0.01, 0.045),
                    roll_deg=sx * -26.0,
                    steps=3,
                )

    head_obj = head.finish(
        bpy,
        uv_scales=uv_map,
        crease_angles=crease_map,
        displace={mat_hide.name: (0.003, 4.2, 112)},
    )

    # --- Dino_Tail ---
    tail = OrganicPartBuilder("Dino_Tail", (0.0, 0.72, 1.12), parent=root, default_uv_scale=0.92)
    tail.add_spline_tube(
        mat_hide,
        [
            ((0.0, 0.66, 1.15), 0.195, 0.200),
            ((0.0, 1.04, 1.16), 0.148, 0.160),
            ((0.0, 1.44, 1.18), 0.110, 0.120),
            ((0.0, 1.84, 1.20), 0.078, 0.086),
            ((0.0, 2.24, 1.22), 0.052, 0.056),
            ((0.0, 2.60, 1.24), 0.032, 0.034),
            ((0.0, 2.90, 1.25), 0.015, 0.015),
        ],
        segments=10,
        top_ridge=0.07,
    )
    # Sleek dorsal tiger stripe + 3 saddle chevron bands trailing down tail
    tail.add_spline_tube(
        mat_stripe,
        [
            ((0.0, 0.72, 1.345), 0.050, 0.024),
            ((0.0, 1.32, 1.310), 0.036, 0.020),
            ((0.0, 1.92, 1.280), 0.024, 0.015),
            ((0.0, 2.40, 1.275), 0.014, 0.011),
        ],
        segments=6,
    )
    for sy, rx_t, cz_t, rz_t in (
        (0.96, 0.158, 1.16, 0.168),
        (1.36, 0.118, 1.175, 0.128),
        (1.76, 0.086, 1.195, 0.094),
    ):
        for sx in (-1.0, 1.0):
            tail.add_spline_tube(
                mat_stripe,
                [
                    ((sx * 0.02, sy, cz_t + rz_t * 1.01), 0.020, 0.014),
                    ((sx * (rx_t * 0.84), sy + 0.04, cz_t + rz_t * 0.52), 0.018, 0.013),
                    ((sx * (rx_t * 1.01), sy + 0.08, cz_t - rz_t * 0.06), 0.012, 0.009),
                ],
                segments=4,
            )
    # Cohesive overlapping aerodynamic sunset-orange tail fan (tighter overlap, lush diamond silhouette!)
    for sx in (-1.0, 1.0):
        for k in range(5):
            t = k / 4.0
            by = 2.02 + t * 0.68
            bz = 1.21 + t * 0.04
            fan_w = 0.21 + 0.15 * math.sin(math.pi * (0.16 + 0.68 * t))
            tail.add_feather_plume(
                mat_feather,
                (sx * 0.020, by, bz),
                (sx * fan_w, by + 0.42, bz + 0.012),
                width=0.165,
                thickness=0.018,
                arch_vec=(sx * 0.018, 0.02, 0.022),
                roll_deg=sx * 6.0,
                steps=3,
            )
    tail.add_feather_plume(
        mat_feather,
        (0.0, 2.74, 1.24),
        (0.0, 3.22, 1.26),
        width=0.195,
        thickness=0.020,
        arch_vec=(0.0, 0.0, 0.02),
        steps=3,
    )
    tail_obj = tail.finish(
        bpy,
        uv_scales=uv_map,
        crease_angles=crease_map,
        displace={mat_hide.name: (0.0035, 3.8, 113)},
    )

    # --- Dino_LegL / Dino_LegR ---
    leg_objs: dict[str, Any] = {}
    for name, sx in (("Dino_LegL", -1.0), ("Dino_LegR", 1.0)):
        leg = OrganicPartBuilder(name, (sx * 0.27, 0.14, 1.02), parent=root, default_uv_scale=0.95)
        # Continuous sculpted digitigrade sprinter leg merging organically into the pelvis!
        leg.add_spline_tube(
            mat_hide,
            [
                ((sx * 0.15, 0.24, 1.14), 0.178, 0.242),
                ((sx * 0.25, 0.11, 0.90), 0.155, 0.212),
                ((sx * 0.295, -0.04, 0.65), 0.110, 0.132),
                ((sx * 0.29, 0.07, 0.50), 0.092, 0.105),
                ((sx * 0.28, 0.19, 0.35), 0.064, 0.070),
                ((sx * 0.28, 0.11, 0.18), 0.054, 0.058),
                ((sx * 0.28, 0.04, 0.06), 0.058, 0.050),
            ],
            segments=10,
        )
        # Sculpted foot pad flush on Z = 0
        leg.add_sphere(mat_hide, (sx * 0.28, 0.02, 0.038), (0.088, 0.095, 0.038), segments=8, ring_count=6)

        # 2 weight-bearing forward articulated toes + curved claws
        for yaw, tlen in ((sx * 0.03, 0.25), (sx * 0.30, 0.21)):
            sin_y, cos_y = math.sin(yaw), math.cos(yaw)
            p_base = (sx * 0.28 + sin_y * 0.04, -0.02 - cos_y * 0.04, 0.036)
            p_mid = (sx * 0.28 + sin_y * (tlen * 0.55), -0.02 - cos_y * (tlen * 0.55), 0.032)
            p_end = (sx * 0.28 + sin_y * tlen, -0.02 - cos_y * tlen, 0.026)
            leg.add_spline_tube(
                mat_hide,
                [(p_base, 0.030, 0.028), (p_mid, 0.027, 0.026), (p_end, 0.022, 0.022)],
                segments=6,
            )
            c_mid = (sx * 0.28 + sin_y * (tlen + 0.05), -0.02 - cos_y * (tlen + 0.05), 0.030)
            c_tip = (sx * 0.28 + sin_y * (tlen + 0.10), -0.02 - cos_y * (tlen + 0.10), 0.006)
            leg.add_curved_claw(mat_claw, p_end, c_mid, c_tip, 0.022, segments=5)

        # Rear hallux dewclaw
        leg.add_curved_claw(
            mat_claw,
            (sx * 0.28, 0.10, 0.065),
            (sx * 0.28, 0.16, 0.052),
            (sx * 0.28, 0.19, 0.020),
            0.016,
            segments=5,
        )

        # Iconic hyper-curved raptor SICKLE KILLING-CLAW on the elevated inner toe!
        inner_x = sx * 0.190
        leg.add_spline_tube(
            mat_hide,
            [
                ((inner_x + sx * 0.05, 0.01, 0.052), 0.036, 0.034),
                ((inner_x, -0.08, 0.135), 0.032, 0.032),
                ((inner_x, -0.155, 0.198), 0.028, 0.030),
            ],
            segments=7,
        )
        leg.add_curved_claw(
            mat_claw,
            (inner_x, -0.150, 0.195),
            (inner_x, -0.315, 0.278),
            (inner_x, -0.345, 0.062),
            0.034,
            r_mid=0.025,
            segments=6,
            side_squash=0.48,
        )

        leg_objs[name] = leg.finish(
            bpy,
            uv_scales=uv_map,
            crease_angles=crease_map,
            displace={mat_hide.name: (0.0035, 4.0, 114)},
        )

    # --- Looped glTF Stride animation (24 frames @ 24fps = 1.0s sprint cycle) ---
    add_unified_rotation_action(
        bpy,
        "Stride",
        [
            (leg_objs["Dino_LegL"], [(1, (0.0, 0.0, 0.0)), (7, (0.48, 0.0, 0.0)), (13, (0.0, 0.0, 0.0)), (19, (-0.44, 0.0, 0.0)), (25, (0.0, 0.0, 0.0))]),
            (leg_objs["Dino_LegR"], [(1, (0.0, 0.0, 0.0)), (7, (-0.44, 0.0, 0.0)), (13, (0.0, 0.0, 0.0)), (19, (0.48, 0.0, 0.0)), (25, (0.0, 0.0, 0.0))]),
            (body_obj, [(1, (0.0, 0.0, 0.0)), (7, (0.06, 0.0, 0.04)), (13, (-0.03, 0.0, 0.0)), (19, (0.06, 0.0, -0.04)), (25, (0.0, 0.0, 0.0))]),
            (head_obj, [(1, (0.0, 0.0, 0.0)), (7, (-0.07, 0.0, -0.04)), (13, (0.04, 0.0, 0.0)), (19, (-0.07, 0.0, 0.04)), (25, (0.0, 0.0, 0.0))]),
            (tail_obj, [(1, (0.0, 0.0, 0.0)), (7, (-0.04, 0.0, -0.14)), (13, (0.02, 0.0, 0.0)), (19, (-0.04, 0.0, 0.14)), (25, (0.0, 0.0, 0.0))]),
        ],
    )


# ---------------------------------------------------------------------------
# 2. T-REX (pivot: bottom-center, targetHeight: 4.8, maxTri: 7500, maxMat: 6)
# ---------------------------------------------------------------------------
def build_trex(bpy: Any) -> None:
    """Iconic cover-art Primal Survival Apex T-Rex facing -Y (faithful to ref-dinos-herd.jpg):
    deep sculpted boxy-brow theropod skull, sunken fiery golden-amber eyes, articulated Dino_Jaw
    + curved serrated fangs + muscular tongue, seamless forest-olive scaly hide, arched muscular
    neck with serrated dorsal crest, organic flank/hip osteoderms, massive haunches & Roar anim."""
    # Seamless deep forest-olive scaly hide (belly_hex=None eliminates triplanar horizontal bands!)
    mat_hide = make_dino_scale_pbr(
        bpy,
        "RexHideMossOlive",
        "#38522B",
        "#1D2C16",
        belly_hex=None,
        scale_freq=18.0,
        roughness=0.56,
        bump=0.88,
        seed=201,
        size=512,
    )
    mat_belly = make_dino_scale_pbr(
        bpy,
        "RexBellySage",
        "#949970",
        "#64724B",
        belly_hex=None,
        scale_freq=16.0,
        roughness=0.66,
        bump=0.60,
        seed=202,
        size=256,
    )
    mat_plates = make_dino_armor_pbr(
        bpy,
        "RexOsteodermsTan",
        "#685B47",
        "#9E8C72",
        roughness=0.52,
        bump=0.92,
        seed=203,
        size=256,
    )
    mat_teeth = make_dino_armor_pbr(
        bpy,
        "RexTeethIvory",
        "#DCD0AE",
        "#F7F1DC",
        roughness=0.34,
        bump=0.68,
        seed=204,
        size=256,
    )
    mat_mouth = make_wing_membrane_pbr(
        bpy,
        "RexMouthCrimson",
        "#661F1E",
        "#9A3834",
        roughness=0.36,
        bump=0.54,
        seed=205,
        size=256,
    )
    mat_eye = make_emissive_crystal_pbr(
        bpy,
        "RexEyeFieryAmber",
        "#FF8E10",
        strength=1.40,
        roughness=0.10,
        seed=206,
        size=128,
    )

    uv_map = {
        mat_hide.name: 0.44,
        mat_belly.name: 0.52,
        mat_plates.name: 0.72,
        mat_teeth.name: 0.95,
        mat_mouth.name: 0.68,
        mat_eye.name: 1.60,
    }
    crease_map = {
        mat_hide.name: 68.0,
        mat_belly.name: 66.0,
        mat_plates.name: 52.0,
        mat_teeth.name: 54.0,
        mat_mouth.name: 62.0,
        mat_eye.name: 72.0,
    }

    root = make_root_empty(bpy)

    # --- Dino_Body ---
    body = OrganicPartBuilder("Dino_Body", (0.0, 0.0, 2.75), parent=root, default_uv_scale=0.44)
    # Iconic Primal Survival T-Rex muscular silhouette: deep barrel chest, slight saddle dip, high muscular pelvis
    body.add_loft(
        mat_hide,
        [
            (-1.98, 3.04, 0.62, 0.68),
            (-1.46, 2.94, 0.84, 0.92),
            (-0.82, 2.86, 0.98, 1.04),
            (-0.14, 2.88, 1.00, 1.04),
            (0.48, 3.00, 1.02, 1.04),
            (1.06, 2.98, 0.90, 0.92),
            (1.64, 2.88, 0.70, 0.72),
        ],
        TORSO_PROFILE_16,
    )
    # Sculpted sage-cream chest keel & ventral belly counter-shading (clearly visible below flanks!)
    body.add_loft(
        mat_belly,
        [
            (-1.76, 2.34, 0.46, 0.26),
            (-1.04, 1.88, 0.72, 0.32),
            (-0.18, 1.84, 0.75, 0.32),
            (0.62, 2.02, 0.64, 0.28),
            (1.36, 2.30, 0.46, 0.22),
        ],
        BELLY_PROFILE_10,
    )
    # Bold serrated dorsal osteoderm spine ridge running along the arched back (ref-dinos-herd.jpg!)
    dorsal_nodes = [
        (-1.66, 3.74, 0.98),
        (-1.32, 3.84, 1.08),
        (-0.96, 3.90, 1.15),
        (-0.60, 3.92, 1.16),
        (-0.24, 3.94, 1.16),
        (0.12, 4.00, 1.22),
        (0.48, 4.05, 1.24),
        (0.84, 3.99, 1.14),
        (1.20, 3.84, 1.00),
        (1.54, 3.66, 0.88),
    ]
    for sy, sz, sc in dorsal_nodes:
        body.add_scute(
            mat_plates,
            (0.0, sy, sz),
            (0.13 * sc, 0.19 * sc, 0.19 * sc),
            rot=(0.22, 0.0, 0.0),
            pointed=True,
        )
    # Organic armored flank, shoulder & pelvic osteoderm plates (staggered like ref-dinos-herd.jpg!)
    flank_osteoderms = [
        (0.76, -1.32, 3.44, 0.15),
        (0.88, -0.96, 3.24, 0.13),
        (0.90, -0.56, 3.46, 0.16),
        (0.94, -0.18, 3.22, 0.14),
        (0.90, 0.24, 3.58, 0.18),
        (0.96, 0.62, 3.38, 0.16),
        (0.84, 1.06, 3.44, 0.15),
        (0.70, 1.44, 3.24, 0.13),
        (0.88, -0.78, 2.94, 0.11),
        (0.90, 0.42, 3.04, 0.13),
    ]
    for ox, oy, oz, osz in flank_osteoderms:
        for sx in (-1.0, 1.0):
            body.add_scute(
                mat_plates,
                (sx * ox, oy, oz),
                (osz * 0.60, osz * 1.38, osz * 0.92),
                rot=(0.08, sx * 1.18, 0.0),
                pointed=False,
            )

    # Iconic tiny muscular 2-clawed T-Rex forelimbs tucked under the massive chest
    for sx in (-1.0, 1.0):
        body.add_spline_tube(
            mat_hide,
            [
                ((sx * 0.64, -1.52, 2.48), 0.18, 0.19),
                ((sx * 0.74, -1.72, 2.18), 0.125, 0.130),
                ((sx * 0.76, -1.90, 2.02), 0.095, 0.095),
                ((sx * 0.70, -2.14, 1.98), 0.072, 0.068),
            ],
            segments=8,
        )
        for ci in (-0.038, 0.038):
            body.add_curved_claw(
                mat_teeth,
                (sx * 0.70 + ci, -2.14, 1.97),
                (sx * 0.70 + ci, -2.26, 1.96),
                (sx * 0.70 + ci, -2.33, 1.84),
                0.030,
                segments=5,
            )

    body_obj = body.finish(
        bpy,
        uv_scales=uv_map,
        crease_angles=crease_map,
        displace={mat_hide.name: (0.018, 1.7, 211), mat_plates.name: (0.010, 3.2, 212)},
    )

    # --- Dino_Head (arched muscular S-neck, deep sculpted boxy-brow skull, upper fangs & fiery eyes) ---
    head_pivot = (0.0, -1.75, 3.22)
    head = OrganicPartBuilder("Dino_Head", head_pivot, parent=root, default_uv_scale=0.46)
    # Massive, proudly arched S-curved T-Rex neck sweeping up from broad shoulders into cranium
    head.add_spline_tube(
        mat_hide,
        [
            ((0.0, -1.66, 3.06), 0.62, 0.72),
            ((0.0, -2.06, 3.44), 0.56, 0.68),
            ((0.0, -2.48, 3.84), 0.52, 0.64),
            ((0.0, -2.84, 4.00), 0.52, 0.58),
        ],
        segments=14,
        top_ridge=0.12,
        pear=0.06,
    )
    # Muscular sage-cream ventral throat fold
    head.add_spline_tube(
        mat_belly,
        [
            ((0.0, -1.78, 2.42), 0.38, 0.26),
            ((0.0, -2.28, 2.86), 0.34, 0.24),
            ((0.0, -2.76, 3.24), 0.30, 0.20),
        ],
        segments=8,
    )
    # Dense iconic serrated dorsal neck crest spines (exact silhouette from ref-dinos-herd.jpg!)
    for k in range(7):
        t = k / 6.0
        ny = -1.76 - t * 1.18
        nz = 3.82 + math.sin(t * math.pi * 0.65) * 0.74
        head.add_scute(
            mat_plates,
            (0.0, ny, nz),
            (0.13, 0.19, 0.23 - t * 0.03),
            rot=(-0.34 + t * 0.26, 0.0, 0.0),
            pointed=True,
        )
    # Lateral neck osteoderm nodules
    for k in range(3):
        t = k / 2.0
        for sx in (-1.0, 1.0):
            head.add_scute(
                mat_plates,
                (sx * (0.54 - t * 0.06), -1.96 - t * 0.58, 3.44 + t * 0.40),
                (0.08, 0.16, 0.11),
                rot=(0.0, sx * 1.20, 0.0),
                pointed=False,
            )

    # HERO SCULPTED T-REX SKULL: deep boxy cranium, massive cheeks, arched snout & bold nasal bridge!
    head.add_loft(
        mat_hide,
        [
            (-2.68, 4.02, 0.52, 0.52),
            (-2.98, 4.10, 0.60, 0.58),
            (-3.28, 4.10, 0.52, 0.54),
            (-3.62, 4.06, 0.46, 0.50),
            (-4.00, 4.00, 0.41, 0.46),
            (-4.38, 3.92, 0.35, 0.40),
            (-4.70, 3.84, 0.27, 0.31),
            (-4.88, 3.76, 0.17, 0.20),
        ],
        SNOUT_PROFILE_14,
    )
    # Sculpted corrugated dark-olive & horn nasal bridge ridge along top of snout
    head.add_spline_tube(
        mat_hide,
        [
            ((0.0, -3.26, 4.54), 0.18, 0.14),
            ((0.0, -3.76, 4.46), 0.16, 0.13),
            ((0.0, -4.28, 4.32), 0.14, 0.11),
            ((0.0, -4.64, 4.14), 0.10, 0.08),
        ],
        segments=8,
        top_ridge=0.14,
    )
    for k in range(4):
        t = k / 3.0
        head.add_scute(
            mat_plates,
            (0.0, -3.40 - t * 1.02, 4.56 - t * 0.24),
            (0.11 - t * 0.015, 0.20, 0.10 - t * 0.015),
            rot=(0.16, 0.0, 0.0),
            pointed=False,
        )

    # Sculpted heavy overhanging lacrimal brows (olive hide base + weathered horn crest),
    # massive jaw-adductor cheeks, deeply recessed orbital sockets & fierce fiery amber eyes!
    for sx in (-1.0, 1.0):
        # Heavy sculpted olive-hide supra-orbital brow overhang (seamless with skull!)
        head.add_spline_tube(
            mat_hide,
            [
                ((sx * 0.40, -2.92, 4.52), 0.15, 0.14),
                ((sx * 0.50, -3.18, 4.56), 0.16, 0.15),
                ((sx * 0.42, -3.46, 4.46), 0.12, 0.11),
            ],
            segments=8,
        )
        # Subtle weathered keratin horn boss crowning just the peak of the brow
        head.add_scute(
            mat_plates,
            (sx * 0.48, -3.20, 4.64),
            (0.09, 0.20, 0.09),
            rot=(0.10, sx * 0.45, 0.0),
            pointed=False,
        )
        # Massive jaw-adductor cheekbone / jugal muscle arch framing the rear skull & jaw hinge
        head.add_spline_tube(
            mat_hide,
            [
                ((sx * 0.54, -2.84, 3.74), 0.19, 0.24),
                ((sx * 0.54, -3.18, 3.82), 0.16, 0.19),
                ((sx * 0.46, -3.50, 3.82), 0.12, 0.14),
            ],
            segments=8,
        )
        # Recessed orbital rim tucked directly beneath overhanging brow
        head.add_sphere(mat_hide, (sx * 0.47, -3.22, 4.24), (0.095, 0.15, 0.13), segments=8, ring_count=6)
        # Intense fierce glowing golden-amber eye recessed inside socket (menacing, not bug-eyed!)
        head.add_sphere(mat_eye, (sx * 0.525, -3.24, 4.235), (0.056, 0.082, 0.072), segments=8, ring_count=6)
        # Flared sculpted nostril arch near snout tip
        head.add_sphere(mat_hide, (sx * 0.20, -4.58, 4.02), (0.085, 0.13, 0.085), segments=8, ring_count=6)

    # Fleshy dark crimson inner upper palate & gumline
    head.add_loft(
        mat_mouth,
        [
            (-3.16, 3.64, 0.36, 0.10),
            (-3.72, 3.62, 0.31, 0.09),
            (-4.26, 3.58, 0.24, 0.08),
            (-4.68, 3.54, 0.15, 0.06),
        ],
        BELLY_PROFILE_10,
    )

    # 16 curved serrated ivory upper fangs (8 per side, organic killer-predator size variation!)
    for sx in (-1.0, 1.0):
        upper_teeth = [
            (-3.40, 0.41, 3.64, 0.22, 0.042),
            (-3.60, 0.39, 3.63, 0.30, 0.050),
            (-3.82, 0.37, 3.62, 0.34, 0.054),
            (-4.02, 0.35, 3.60, 0.27, 0.046),
            (-4.22, 0.32, 3.58, 0.32, 0.050),
            (-4.40, 0.28, 3.56, 0.25, 0.044),
            (-4.56, 0.23, 3.55, 0.21, 0.038),
            (-4.70, 0.17, 3.54, 0.17, 0.032),
        ]
        for ty, wx, tz, tlen, rad in upper_teeth:
            head.add_curved_claw(
                mat_teeth,
                (sx * wx, ty, tz),
                (sx * wx, ty + 0.028, tz - tlen * 0.54),
                (sx * (wx * 0.91), ty + 0.070, tz - tlen),
                rad,
                segments=5,
                side_squash=0.72,
            )

    head_obj = head.finish(
        bpy,
        uv_scales=uv_map,
        crease_angles=crease_map,
        displace={mat_hide.name: (0.015, 2.1, 213), mat_plates.name: (0.009, 3.4, 214)},
    )

    # --- Articulated Dino_Jaw (parented under Dino_Head at jaw hinge!) ---
    jaw_pivot = (0.0, -2.96, 3.48)
    jaw = OrganicPartBuilder("Dino_Jaw", jaw_pivot, parent=head_obj, parent_pivot=head_pivot, default_uv_scale=0.48)
    # Powerful sculpted heavy lower mandible tapering cleanly to a rugged blocky chin
    jaw.add_loft(
        mat_hide,
        [
            (-2.90, 3.50, 0.48, 0.30),
            (-3.36, 3.35, 0.41, 0.27),
            (-3.84, 3.20, 0.34, 0.24),
            (-4.30, 3.08, 0.26, 0.20),
            (-4.66, 3.02, 0.18, 0.15),
        ],
        JAW_PROFILE_12,
    )
    # Pale sage underside of lower mandible / chin
    jaw.add_loft(
        mat_belly,
        [
            (-2.98, 3.24, 0.32, 0.12),
            (-3.62, 3.04, 0.24, 0.10),
            (-4.28, 2.91, 0.16, 0.08),
        ],
        BELLY_PROFILE_10,
    )
    # Dark crimson inner mouth floor + sculpted curved muscular tongue (gleams during Roar!)
    jaw.add_loft(
        mat_mouth,
        [
            (-3.08, 3.52, 0.34, 0.09),
            (-3.72, 3.33, 0.26, 0.08),
            (-4.38, 3.17, 0.17, 0.06),
        ],
        BELLY_PROFILE_10,
    )
    jaw.add_spline_tube(
        mat_mouth,
        [
            ((0.0, -3.14, 3.56), 0.21, 0.11),
            ((0.0, -3.66, 3.42), 0.17, 0.09),
            ((0.0, -4.18, 3.28), 0.12, 0.065),
            ((0.0, -4.48, 3.22), 0.055, 0.035),
        ],
        segments=8,
    )
    # 14 curved serrated ivory lower fangs curving upward to interlock with upper jaw
    for sx in (-1.0, 1.0):
        lower_teeth = [
            (-3.44, 0.33, 3.44, 0.20, 0.036),
            (-3.64, 0.31, 3.38, 0.25, 0.042),
            (-3.86, 0.28, 3.31, 0.26, 0.043),
            (-4.06, 0.25, 3.24, 0.22, 0.039),
            (-4.26, 0.22, 3.18, 0.23, 0.039),
            (-4.44, 0.18, 3.13, 0.19, 0.034),
            (-4.58, 0.13, 3.10, 0.15, 0.029),
        ]
        for ty, wx, tz, tlen, rad in lower_teeth:
            jaw.add_curved_claw(
                mat_teeth,
                (sx * wx, ty, tz),
                (sx * wx, ty + 0.022, tz + tlen * 0.56),
                (sx * (wx * 0.90), ty + 0.055, tz + tlen),
                rad,
                segments=5,
                side_squash=0.72,
            )

    jaw_obj = jaw.finish(
        bpy,
        uv_scales=uv_map,
        crease_angles=crease_map,
        displace={mat_hide.name: (0.012, 2.3, 215)},
    )

    # --- Dino_Tail ---
    tail = OrganicPartBuilder("Dino_Tail", (0.0, 1.50, 2.78), parent=root, default_uv_scale=0.44)
    # Massive muscular counterbalancing tail flowing seamlessly out of the pelvis!
    tail.add_spline_tube(
        mat_hide,
        [
            ((0.0, 1.38, 2.90), 0.72, 0.76),
            ((0.0, 2.24, 2.86), 0.55, 0.62),
            ((0.0, 3.16, 2.88), 0.41, 0.48),
            ((0.0, 4.10, 2.91), 0.30, 0.36),
            ((0.0, 5.04, 2.94), 0.21, 0.25),
            ((0.0, 5.96, 2.97), 0.13, 0.16),
            ((0.0, 6.78, 3.00), 0.072, 0.086),
            ((0.0, 7.45, 3.02), 0.030, 0.034),
        ],
        segments=14,
        top_ridge=0.09,
        pear=0.05,
    )
    # Pale sage ventral tail underside
    tail.add_spline_tube(
        mat_belly,
        [
            ((0.0, 1.58, 2.32), 0.38, 0.20),
            ((0.0, 2.74, 2.42), 0.27, 0.15),
            ((0.0, 3.98, 2.60), 0.18, 0.10),
            ((0.0, 5.20, 2.76), 0.11, 0.06),
        ],
        segments=8,
    )
    # Diminishing dorsal spine scutes + organic oval lateral tail osteoderms (ref-dinos-herd.jpg!)
    for idx, (sy, sz, sc) in enumerate(
        (
            (1.94, 3.54, 0.80),
            (2.46, 3.44, 0.72),
            (3.00, 3.36, 0.64),
            (3.56, 3.28, 0.56),
            (4.16, 3.22, 0.48),
            (4.78, 3.16, 0.40),
            (5.40, 3.12, 0.32),
        )
    ):
        tail.add_scute(
            mat_plates,
            (0.0, sy, sz),
            (0.12 * sc, 0.20 * sc, 0.17 * sc),
            rot=(0.22, 0.0, 0.0),
            pointed=True,
        )
        if idx < 4:
            lat_x = 0.50 - idx * 0.085
            for sx in (-1.0, 1.0):
                tail.add_scute(
                    mat_plates,
                    (sx * lat_x, sy + 0.18, sz - 0.36 + idx * 0.05),
                    (0.08 * sc, 0.19 * sc, 0.11 * sc),
                    rot=(0.06, sx * 1.18, 0.0),
                    pointed=False,
                )

    tail_obj = tail.finish(
        bpy,
        uv_scales=uv_map,
        crease_angles=crease_map,
        displace={mat_hide.name: (0.015, 1.9, 216)},
    )

    # --- Dino_LegL / Dino_LegR ---
    for name, sx in (("Dino_LegL", -1.0), ("Dino_LegR", 1.0)):
        leg = OrganicPartBuilder(name, (sx * 0.78, 0.34, 2.52), parent=root, default_uv_scale=0.46)
        # Seamless hyper-muscular T-Rex haunch deeply anchored into pelvis -> bulging thigh ->
        # powerful knee -> swept-back muscular calf -> thick columnar ankle (ref-dinos-herd.jpg!)
        leg.add_spline_tube(
            mat_hide,
            [
                ((sx * 0.46, 0.56, 2.94), 0.56, 0.74),
                ((sx * 0.71, 0.36, 2.52), 0.58, 0.74),
                ((sx * 0.83, 0.16, 2.02), 0.49, 0.60),
                ((sx * 0.86, -0.02, 1.56), 0.36, 0.40),
                ((sx * 0.85, 0.14, 1.24), 0.33, 0.36),
                ((sx * 0.83, 0.38, 0.84), 0.24, 0.26),
                ((sx * 0.81, 0.24, 0.48), 0.21, 0.22),
                ((sx * 0.80, 0.12, 0.18), 0.24, 0.23),
            ],
            segments=12,
        )
        # Organic armored osteoderm plates across the outer muscular thigh (ref-dinos-herd.jpg!)
        for ty, tz, sc in ((0.44, 2.66, 0.15), (0.18, 2.22, 0.14), (0.04, 1.82, 0.11)):
            leg.add_scute(
                mat_plates,
                (sx * 1.26, ty, tz),
                (sc * 0.58, sc * 1.24, sc * 0.92),
                rot=(0.0, sx * 1.28, 0.0),
                pointed=False,
            )

        # Heavy sculpted heel/metatarsal pad seated flush on Z = 0
        leg.add_sphere(mat_hide, (sx * 0.80, 0.10, 0.128), (0.32, 0.33, 0.128), segments=10, ring_count=6)

        # 3 massive splayed weight-bearing toes + thick curved talons gripping Z = 0
        for yaw, tlen, trad in ((-0.32, 0.70, 0.095), (0.0, 0.84, 0.108), (0.32, 0.70, 0.095)):
            sin_y, cos_y = math.sin(yaw), math.cos(yaw)
            p_base = (sx * 0.80 + sin_y * 0.12, -0.04 - cos_y * 0.12, 0.118)
            p_mid = (sx * 0.80 + sin_y * (tlen * 0.58), -0.04 - cos_y * (tlen * 0.58), 0.104)
            p_end = (sx * 0.80 + sin_y * tlen, -0.04 - cos_y * tlen, 0.090)
            leg.add_spline_tube(
                mat_hide,
                [(p_base, trad, trad * 0.96), (p_mid, trad * 0.92, trad * 0.90), (p_end, trad * 0.78, trad * 0.76)],
                segments=8,
            )
            c_mid = (sx * 0.80 + sin_y * (tlen + 0.15), -0.04 - cos_y * (tlen + 0.15), 0.100)
            c_tip = (sx * 0.80 + sin_y * (tlen + 0.29), -0.04 - cos_y * (tlen + 0.29), 0.015)
            leg.add_curved_claw(mat_teeth, p_end, c_mid, c_tip, trad * 0.75, segments=5)

        # Heavy rear hallux dewclaw
        leg.add_spline_tube(
            mat_hide,
            [
                ((sx * 0.80, 0.32, 0.22), 0.068, 0.064),
                ((sx * 0.80, 0.46, 0.15), 0.052, 0.050),
            ],
            segments=6,
        )
        leg.add_curved_claw(
            mat_teeth,
            (sx * 0.80, 0.46, 0.15),
            (sx * 0.80, 0.56, 0.12),
            (sx * 0.80, 0.62, 0.04),
            0.045,
            segments=5,
        )

        leg.finish(
            bpy,
            uv_scales=uv_map,
            crease_angles=crease_map,
            displace={mat_hide.name: (0.014, 2.1, 217)},
        )

    # --- Iconic Apex Roar animation (30 frames @ 24fps = 1.25s) ---
    add_unified_rotation_action(
        bpy,
        "Roar",
        [
            (head_obj, [(1, (0.0, 0.0, 0.0)), (8, (-0.26, 0.0, 0.05)), (16, (-0.22, 0.0, -0.06)), (24, (-0.12, 0.0, 0.02)), (31, (0.0, 0.0, 0.0))]),
            (jaw_obj, [(1, (0.0, 0.0, 0.0)), (7, (0.44, 0.0, 0.0)), (18, (0.38, 0.0, 0.0)), (25, (0.18, 0.0, 0.0)), (31, (0.0, 0.0, 0.0))]),
            (body_obj, [(1, (0.0, 0.0, 0.0)), (10, (-0.09, 0.0, 0.0)), (22, (-0.05, 0.0, 0.0)), (31, (0.0, 0.0, 0.0))]),
            (tail_obj, [(1, (0.0, 0.0, 0.0)), (10, (0.06, 0.0, 0.12)), (22, (0.04, 0.0, -0.10)), (31, (0.0, 0.0, 0.0))]),
        ],
    )


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "raptor")
    if variant == "raptor":
        build_raptor(bpy)
    elif variant == "trex":
        build_trex(bpy)
    else:
        raise ValueError(f"Unknown dinos_predators variant: {variant!r}")
