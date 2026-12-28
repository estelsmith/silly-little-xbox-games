"""Procedural Blender UV-PBR generators for medium/large Primal Survival herbivores.

Variants (via params["variant"]):
  - "parasaur" : Smooth-sculpted UV-PBR Parasaurolophus facing -Y with swept-back
                 tubular crest, olive-jade mottled scaly hide, ochre dorsal markings &
                 cream underbelly.
  - "trike"    : Hero-grade smooth-sculpted UV-PBR Triceratops facing -Y for
                 Primal Survival: heavy muscular shoulders/haunches, pebbled
                 terracotta-brown scaly hide, keratin-ridged crimson-striped spiked
                 neck frill, 3 curved ivory horns, hooked parrot beak, 4 clawed
                 pillar legs flush on y=0 & Charge glTF animation.
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Any

import bmesh
from mathutils import Euler, Matrix, Vector

_MODELS_DIR = str(Path(__file__).resolve().parent)
if _MODELS_DIR not in sys.path:
    sys.path.insert(0, _MODELS_DIR)

from _pbr_primal import (  # noqa: E402
    add_surface_displacement,
    auto_uv_box_project,
    auto_uv_cylindrical_project,
    make_dino_armor_pbr,
    make_dino_scale_pbr,
    smooth_mesh_organic,
)


def _srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _hex_linear(hex_str: str) -> tuple[float, float, float]:
    h = hex_str.lstrip("#")
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    return (_srgb_to_linear(r), _srgb_to_linear(g), _srgb_to_linear(b))


def make_glossy_eye_material(
    bpy: Any,
    name: str,
    hex_str: str,
    *,
    roughness: float = 0.12,
    coat_weight: float = 0.85,
) -> Any:
    """Glossy specular reptilian eye material (zero extra texture bloat)."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        r, g, b = _hex_linear(hex_str)
        bsdf.inputs["Base Color"].default_value = (r, g, b, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = 0.0
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = coat_weight
        if "Coat Roughness" in bsdf.inputs:
            bsdf.inputs["Coat Roughness"].default_value = 0.06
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


def make_organic_profile(
    segments: int = 12,
    *,
    dorsal_keel: float = 0.0,
    ventral_fullness: float = 0.0,
    top_flatness: float = 0.0,
) -> list[tuple[float, float]]:
    """Build a smooth closed 2D cross-section profile (x, z) around an ellipse."""
    pts: list[tuple[float, float]] = []
    for i in range(segments):
        # Start at top (+Z) and sweep clockwise around (X, Z)
        ang = (2.0 * math.pi * i) / float(segments)
        sx = math.sin(ang)
        sz = math.cos(ang)
        x = sx
        z = sz
        if sz > 0.0:
            if dorsal_keel > 0.0:
                z += dorsal_keel * (sz**3)
                x *= 1.0 - dorsal_keel * 0.25 * (sz**2)
            if top_flatness > 0.0:
                z = sz * (1.0 - top_flatness * 0.22 * (sz**2))
        else:
            if ventral_fullness > 0.0:
                x *= 1.0 + ventral_fullness * ((-sz) ** 1.4) * 0.22
                z *= 1.0 - ventral_fullness * 0.12
        pts.append((x, z))
    return pts


def _clamp_mesh_floor(obj: Any, min_z_local: float) -> None:
    """Keep displaced vertices from dipping below a floor plane (z = 0 world)."""
    mesh = obj.data
    if mesh is None or len(mesh.vertices) == 0:
        return
    for v in mesh.vertices:
        if v.co.z < min_z_local:
            v.co.z = min_z_local
    mesh.update()


class OrganicPartBuilder:
    """Articulated dinosaur sub-part built as an Empty parent with smooth UV-PBR child meshes."""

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

    def add_ellipsoid(
        self,
        mat: Any,
        loc: tuple[float, float, float],
        scale: tuple[float, float, float],
        rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
        *,
        u_segments: int = 12,
        v_rings: int = 6,
    ) -> None:
        """Smooth sculpted organic ellipsoid (muscle mass, brow boss, cheek, eye, toe pad)."""
        tmp = bmesh.new()
        bmesh.ops.create_uvsphere(
            tmp, u_segments=u_segments, v_segments=v_rings, radius=1.0
        )
        bmesh.ops.transform(
            tmp,
            matrix=Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0)),
            verts=tmp.verts,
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
        cap_start_len: float = 0.08,
        cap_end_len: float = 0.08,
        x_center: float = 0.0,
    ) -> None:
        """Organic loft along Y with optional domed hemispherical end-caps (zero flat bricks)."""
        tmp = bmesh.new()
        rings: list[list[Any]] = []

        def make_ring(y: float, cz: float, rx: float, rz: float) -> list[Any]:
            return [tmp.verts.new((x_center + px * rx, y, cz + pz * rz)) for px, pz in profile]

        # Start domed cap (facing -Y if sections increase in Y)
        y0, cz0, rx0, rz0 = sections[0]
        y1 = sections[1][0] if len(sections) > 1 else y0 + 1.0
        dir_start = -1.0 if y1 >= y0 else 1.0
        start_apex = None
        if cap_start_len > 1e-4:
            rings.append(make_ring(y0 + dir_start * cap_start_len * 0.55, cz0, rx0 * 0.58, rz0 * 0.58))
            start_apex = tmp.verts.new((x_center, y0 + dir_start * cap_start_len, cz0))

        for y, cz, rx, rz in sections:
            rings.append(make_ring(y, cz, rx, rz))

        # End domed cap
        ye, cze, rxe, rze = sections[-1]
        yp = sections[-2][0] if len(sections) > 1 else ye - 1.0
        dir_end = 1.0 if ye >= yp else -1.0
        end_apex = None
        if cap_end_len > 1e-4:
            rings.append(make_ring(ye + dir_end * cap_end_len * 0.55, cze, rxe * 0.58, rze * 0.58))
            end_apex = tmp.verts.new((x_center, ye + dir_end * cap_end_len, cze))

        n = len(profile)
        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for k in range(n):
                kn = (k + 1) % n
                tmp.faces.new((r0[k], r0[kn], r1[kn], r1[k]))

        if start_apex is not None:
            r_first = rings[0]
            for k in range(n):
                kn = (k + 1) % n
                tmp.faces.new((start_apex, r_first[kn], r_first[k]))
        else:
            tmp.faces.new(list(reversed(rings[0])))

        if end_apex is not None:
            r_last = rings[-1]
            for k in range(n):
                kn = (k + 1) % n
                tmp.faces.new((r_last[k], r_last[kn], end_apex))
        else:
            tmp.faces.new(rings[-1])

        bmesh.ops.triangulate(tmp, faces=[f for f in tmp.faces if len(f.verts) > 4])
        self._merge(tmp, mat)

    def add_tube(
        self,
        mat: Any,
        spine: list[tuple[tuple[float, float, float], float, float]],
        *,
        segments: int = 10,
        cap_start: str = "dome",
        cap_end: str = "dome",
        up_hint: tuple[float, float, float] = (0.0, 0.0, 1.0),
    ) -> None:
        """Continuous swept organic tube along a 3D spine: [((x,y,z), rx, rz), ...].

        Uses parallel-transport frames so necks, tails, legs, crests, and curved horns
        have silky smooth cross-sections with ZERO segment kinks or seams.
        """
        if len(spine) < 2:
            return

        pts = [Vector(p) for p, _rx, _rz in spine]
        radii = [(float(rx), float(rz)) for _p, rx, rz in spine]
        m = len(pts)

        # Compute smooth tangents at every spine node
        tangents: list[Vector] = []
        for i in range(m):
            if i == 0:
                t = pts[1] - pts[0]
            elif i == m - 1:
                t = pts[-1] - pts[-2]
            else:
                t = pts[i + 1] - pts[i - 1]
            if t.length < 1e-6:
                t = Vector((0.0, 1.0, 0.0))
            tangents.append(t.normalized())

        # Build parallel-transport frame (side, up) along the curve
        hint = Vector(up_hint).normalized()
        t0 = tangents[0]
        if abs(t0.dot(hint)) > 0.94:
            hint = Vector((1.0, 0.0, 0.0))
        side = t0.cross(hint).normalized()
        up = side.cross(t0).normalized()

        frames: list[tuple[Vector, Vector, Vector]] = [(t0, side, up)]
        for i in range(1, m):
            ti = tangents[i]
            prev_t = frames[i - 1][0]
            rot_q = prev_t.rotation_difference(ti)
            side = (rot_q @ side).normalized()
            # Re-orthogonalize gently to prevent drift
            side = (side - ti * side.dot(ti)).normalized()
            up = side.cross(ti).normalized()
            frames.append((ti, side, up))

        tmp = bmesh.new()
        rings: list[list[Any]] = []
        angles = [(2.0 * math.pi * k) / float(segments) for k in range(segments)]

        def build_ring(
            center: Vector, s_vec: Vector, u_vec: Vector, rx: float, rz: float
        ) -> list[Any]:
            return [
                tmp.verts.new(
                    center + s_vec * (math.sin(a) * rx) + u_vec * (math.cos(a) * rz)
                )
                for a in angles
            ]

        # Optional start dome cap
        start_apex = None
        if cap_start == "dome":
            t0, s0, u0 = frames[0]
            rx0, rz0 = radii[0]
            cap_d = min(rx0, rz0) * 0.55
            rings.append(build_ring(pts[0] - t0 * (cap_d * 0.55), s0, u0, rx0 * 0.58, rz0 * 0.58))
            start_apex = tmp.verts.new(pts[0] - t0 * cap_d)
        elif cap_start == "point":
            t0, _s0, _u0 = frames[0]
            rx0, rz0 = radii[0]
            start_apex = tmp.verts.new(pts[0] - t0 * (max(rx0, rz0) * 0.7))

        for i in range(m):
            _ti, si, ui = frames[i]
            rxi, rzi = radii[i]
            rings.append(build_ring(pts[i], si, ui, rxi, rzi))

        # Optional end dome or horn-point cap
        end_apex = None
        if cap_end == "dome":
            te, se, ue = frames[-1]
            rxe, rze = radii[-1]
            cap_d = min(rxe, rze) * 0.55
            rings.append(build_ring(pts[-1] + te * (cap_d * 0.55), se, ue, rxe * 0.58, rze * 0.58))
            end_apex = tmp.verts.new(pts[-1] + te * cap_d)
        elif cap_end == "point":
            te, _se, _ue = frames[-1]
            rxe, rze = radii[-1]
            end_apex = tmp.verts.new(pts[-1] + te * (max(rxe, rze) * 1.15))

        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for k in range(segments):
                kn = (k + 1) % segments
                tmp.faces.new((r0[k], r0[kn], r1[kn], r1[k]))

        if start_apex is not None:
            r_first = rings[0]
            for k in range(segments):
                kn = (k + 1) % segments
                tmp.faces.new((start_apex, r_first[kn], r_first[k]))
        else:
            tmp.faces.new(list(reversed(rings[0])))

        if end_apex is not None:
            r_last = rings[-1]
            for k in range(segments):
                kn = (k + 1) % segments
                tmp.faces.new((r_last[k], r_last[kn], end_apex))
        else:
            tmp.faces.new(rings[-1])

        bmesh.ops.triangulate(tmp, faces=[f for f in tmp.faces if len(f.verts) > 4])
        self._merge(tmp, mat)

    def add_curved_horn(
        self,
        mat: Any,
        points_r: list[tuple[tuple[float, float, float], float]],
        *,
        segments: int = 8,
        ridge_amp: float = 0.07,
    ) -> None:
        """Curved keratin horn or spike with subtle growth-ring ridges & sharp apex."""
        spine: list[tuple[tuple[float, float, float], float, float]] = []
        n = len(points_r)
        for i, (pt, r) in enumerate(points_r):
            # Subtle keratin growth ring swell along base/mid sections
            if ridge_amp > 0.0 and 0 < i < n - 1:
                mod = 1.0 + (ridge_amp if (i % 2 == 1) else -ridge_amp * 0.45)
            else:
                mod = 1.0
            spine.append((pt, r * mod, r * mod))
        self.add_tube(mat, spine, segments=segments, cap_start="flat", cap_end="point")

    def finish(
        self,
        bpy: Any,
        *,
        uv_scale: float = 1.15,
        uv_modes: dict[str, tuple[str, float]] | None = None,
        crease_angle_deg: float = 52.0,
        displace_mats: dict[str, tuple[float, float, int]] | None = None,
        clamp_floor_z: bool = False,
    ) -> Any:
        """Finalize smooth-shaded UV-mapped child meshes parented to this articulated Empty."""
        pivot_obj = bpy.data.objects.new(self.name, None)
        pivot_obj.location = self.pivot - self.parent_pivot
        if self.parent is not None:
            pivot_obj.parent = self.parent
        bpy.context.scene.collection.objects.link(pivot_obj)

        modes = uv_modes or {}
        disps = displace_mats or {}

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

            # Optional subtle organic skin/muscle displacement before smoothing
            if key in disps:
                amp, freq, seed = disps[key]
                add_surface_displacement(child, amplitude=amp, freq=freq, seed=seed)
                if clamp_floor_z:
                    _clamp_mesh_floor(child, -self.pivot.z)

            # Smooth shading with clean crease angles (zero faceted bricks!)
            smooth_mesh_organic(child, subdiv=0, bevel_width=0.0, crease_angle_deg=crease_angle_deg)

            # Clean deterministic UV unwrap on EVERY mesh part
            uv_mode, sc = modes.get(key, ("box", uv_scale))
            if uv_mode == "cyl_x":
                auto_uv_cylindrical_project(child, axis="X", scale_u=sc, scale_v=sc)
            elif uv_mode == "cyl_y":
                auto_uv_cylindrical_project(child, axis="Y", scale_u=sc, scale_v=sc)
            elif uv_mode == "cyl_z":
                auto_uv_cylindrical_project(child, axis="Z", scale_u=sc, scale_v=sc)
            else:
                auto_uv_box_project(child, scale=sc)

        self._bms.clear()
        return pivot_obj


# ---------------------------------------------------------------------------
# 1. PARASAUR (pivot: bottom-center, targetHeight: 2.35, maxTri <= 4800, maxMat <= 6)
# ---------------------------------------------------------------------------
def build_parasaur(bpy: Any) -> None:
    """Smooth-sculpted UV-PBR Parasaurolophus facing -Y with olive-jade scales & ochre crest."""
    # 6 PBR materials (primary hide name contains "Hide" for color-region tinting)
    mat_hide = make_dino_scale_pbr(
        bpy,
        "ParasaurHideJade",
        "#4E7F46",
        "#2D5231",
        belly_hex=None,
        scale_freq=22.0,
        roughness=0.56,
        bump=0.82,
        seed=201,
        size=512,
    )
    mat_stripe = make_dino_scale_pbr(
        bpy,
        "ParasaurPatternOchre",
        "#CEA040",
        "#8A6426",
        belly_hex=None,
        scale_freq=21.0,
        roughness=0.56,
        bump=0.72,
        seed=202,
        size=256,
    )
    mat_belly = make_dino_scale_pbr(
        bpy,
        "ParasaurBellyCream",
        "#C8C49A",
        "#8E986D",
        belly_hex=None,
        scale_freq=23.0,
        roughness=0.64,
        bump=0.60,
        seed=203,
        size=256,
    )
    mat_crest = make_dino_armor_pbr(
        bpy,
        "ParasaurCrestTerra",
        "#B0542D",
        "#DC8D44",
        roughness=0.46,
        bump=0.78,
        seed=204,
        size=256,
    )
    mat_hoof = make_dino_armor_pbr(
        bpy,
        "ParasaurHoofDark",
        "#3A332D",
        "#5D5146",
        roughness=0.60,
        bump=0.76,
        seed=205,
        size=256,
    )
    mat_eye = make_glossy_eye_material(bpy, "ParasaurEyeAmber", "#241910", roughness=0.10)

    root = make_root_empty(bpy)

    torso_prof = make_organic_profile(14, dorsal_keel=0.06, ventral_fullness=0.30)
    belly_prof = make_organic_profile(14, dorsal_keel=0.0, ventral_fullness=0.22)
    ridge_prof = make_organic_profile(12, dorsal_keel=0.14, ventral_fullness=0.0)

    # --- Dino_Body ---
    body = OrganicPartBuilder("Dino_Body", (0.0, 0.0, 1.24), parent=root)
    # Smooth sculpted hadrosaur torso: deep muscular chest, broad saddle-ready back, rounded rump
    body.add_loft(
        mat_hide,
        [
            (-0.96, 1.38, 0.25, 0.27),
            (-0.72, 1.35, 0.39, 0.42),
            (-0.38, 1.34, 0.48, 0.49),
            (-0.02, 1.35, 0.51, 0.51),
            (0.34, 1.36, 0.50, 0.50),
            (0.66, 1.33, 0.42, 0.43),
            (0.94, 1.27, 0.29, 0.30),
        ],
        torso_prof,
        cap_start_len=0.14,
        cap_end_len=0.14,
    )
    # Smooth curved sage-cream underbelly hugging the ribcage cleanly (zero grazing seam!)
    body.add_loft(
        mat_belly,
        [
            (-0.74, 1.07, 0.20, 0.130),
            (-0.42, 0.99, 0.29, 0.145),
            (-0.04, 0.97, 0.34, 0.155),
            (0.30, 0.99, 0.31, 0.145),
            (0.60, 1.04, 0.22, 0.125),
        ],
        belly_prof,
        cap_start_len=0.10,
        cap_end_len=0.10,
    )
    # Proud sculpted warm-ochre dorsal saddle ridge cleanly seated along spine (zero sawtooth clip!)
    body.add_loft(
        mat_stripe,
        [
            (-0.88, 1.67, 0.095, 0.068),
            (-0.60, 1.78, 0.145, 0.076),
            (-0.24, 1.84, 0.185, 0.080),
            (0.14, 1.85, 0.185, 0.080),
            (0.50, 1.80, 0.148, 0.074),
            (0.78, 1.69, 0.105, 0.064),
            (0.96, 1.56, 0.075, 0.052),
        ],
        ridge_prof,
        cap_start_len=0.08,
        cap_end_len=0.08,
    )
    # Softly blended shoulder & hip muscle masses tucked seamlessly into torso contour
    for sx in (-1.0, 1.0):
        body.add_ellipsoid(
            mat_hide,
            (sx * 0.28, -0.58, 1.24),
            (0.20, 0.30, 0.26),
            rot=(0.18, sx * -0.10, sx * 0.10),
            u_segments=10,
            v_rings=5,
        )
        body.add_ellipsoid(
            mat_hide,
            (sx * 0.30, 0.40, 1.31),
            (0.24, 0.36, 0.30),
            rot=(-0.14, sx * 0.10, sx * -0.06),
            u_segments=10,
            v_rings=5,
        )

    body.finish(
        bpy,
        uv_scale=1.25,
        crease_angle_deg=56.0,
        displace_mats={"ParasaurHideJade": (0.004, 2.8, 211)},
    )

    # --- Dino_Head (graceful S-curved neck, sculpted duck-bill snout, iconic swept tubular crest) ---
    head = OrganicPartBuilder("Dino_Head", (0.0, -0.88, 1.40), parent=root)

    # Continuous graceful S-curved neck sweeping smoothly up to the cranium
    head.add_tube(
        mat_hide,
        [
            ((0.0, -0.82, 1.39), 0.24, 0.28),
            ((0.0, -1.04, 1.56), 0.19, 0.23),
            ((0.0, -1.21, 1.77), 0.16, 0.19),
            ((0.0, -1.32, 1.97), 0.15, 0.17),
            ((0.0, -1.42, 2.04), 0.15, 0.16),
        ],
        segments=12,
        cap_start="dome",
        cap_end="dome",
    )
    # Ochre dorsal mane stripe along the curved neck
    head.add_tube(
        mat_stripe,
        [
            ((0.0, -0.80, 1.60), 0.085, 0.055),
            ((0.0, -1.00, 1.77), 0.072, 0.048),
            ((0.0, -1.16, 1.94), 0.062, 0.044),
            ((0.0, -1.28, 2.09), 0.052, 0.038),
        ],
        segments=8,
        cap_start="dome",
        cap_end="dome",
    )
    # Soft cream throat dewlap under the neck
    head.add_tube(
        mat_belly,
        [
            ((0.0, -0.88, 1.24), 0.14, 0.12),
            ((0.0, -1.11, 1.48), 0.115, 0.10),
            ((0.0, -1.28, 1.74), 0.095, 0.085),
            ((0.0, -1.41, 1.91), 0.085, 0.075),
        ],
        segments=8,
        cap_start="dome",
        cap_end="dome",
    )

    # Smooth sculpted hadrosaur skull + flared duck-bill snout (zero cubes!)
    skull_prof = make_organic_profile(12, dorsal_keel=0.10, ventral_fullness=0.18)
    head.add_loft(
        mat_hide,
        [
            (-1.28, 2.01, 0.155, 0.145),
            (-1.44, 2.02, 0.170, 0.148),
            (-1.60, 1.99, 0.138, 0.126),
            (-1.78, 1.93, 0.118, 0.098),
            (-1.95, 1.87, 0.122, 0.072),
            (-2.05, 1.84, 0.108, 0.048),
        ],
        skull_prof,
        cap_start_len=0.08,
        cap_end_len=0.06,
    )
    # Flared keratin duck-bill tip & lower jaw
    head.add_loft(
        mat_crest,
        [
            (-1.82, 1.87, 0.112, 0.054),
            (-1.98, 1.83, 0.128, 0.046),
            (-2.09, 1.81, 0.106, 0.032),
        ],
        make_organic_profile(10, top_flatness=0.35),
        cap_start_len=0.04,
        cap_end_len=0.05,
    )
    head.add_loft(
        mat_belly,
        [
            (-1.42, 1.89, 0.125, 0.068),
            (-1.68, 1.85, 0.104, 0.058),
            (-1.94, 1.80, 0.098, 0.042),
            (-2.05, 1.79, 0.082, 0.028),
        ],
        make_organic_profile(10),
        cap_start_len=0.05,
        cap_end_len=0.04,
    )

    # Iconic swept-back tubular Parasaurolophus acoustic crest (seamless cranial sweep!)
    head.add_tube(
        mat_crest,
        [
            ((0.0, -1.78, 1.99), 0.072, 0.092),
            ((0.0, -1.52, 2.13), 0.074, 0.112),
            ((0.0, -1.24, 2.27), 0.064, 0.102),
            ((0.0, -0.96, 2.38), 0.054, 0.088),
        ],
        segments=10,
        cap_start="dome",
        cap_end="dome",
    )
    head.add_tube(
        mat_stripe,
        [
            ((0.0, -1.04, 2.35), 0.055, 0.090),
            ((0.0, -0.82, 2.43), 0.047, 0.077),
            ((0.0, -0.62, 2.47), 0.038, 0.060),
            ((0.0, -0.47, 2.46), 0.024, 0.036),
        ],
        segments=10,
        cap_start="dome",
        cap_end="dome",
    )

    # Sculpted brow ridges, nostril mounds & glossy amber-dark eyes
    for sx in (-1.0, 1.0):
        head.add_ellipsoid(
            mat_hide,
            (sx * 0.145, -1.48, 2.11),
            (0.042, 0.075, 0.036),
            rot=(0.12, sx * -0.18, sx * 0.14),
            u_segments=8,
            v_rings=5,
        )
        head.add_ellipsoid(
            mat_stripe,
            (sx * 0.156, -1.49, 2.06),
            (0.024, 0.038, 0.033),
            u_segments=8,
            v_rings=5,
        )
        head.add_ellipsoid(
            mat_eye,
            (sx * 0.168, -1.50, 2.06),
            (0.020, 0.026, 0.025),
            u_segments=10,
            v_rings=6,
        )
        # Subtle flared nostril ridge on snout
        head.add_ellipsoid(
            mat_hide,
            (sx * 0.075, -1.86, 1.94),
            (0.030, 0.052, 0.024),
            u_segments=6,
            v_rings=4,
        )

    head.finish(
        bpy,
        uv_scale=1.50,
        uv_modes={"ParasaurCrestTerra": ("box", 1.35)},
        crease_angle_deg=52.0,
    )

    # --- Dino_Tail (sinuous laterally-compressed hadrosaur tail) ---
    tail = OrganicPartBuilder("Dino_Tail", (0.0, 0.90, 1.25), parent=root)
    tail.add_tube(
        mat_hide,
        [
            ((0.0, 0.84, 1.26), 0.24, 0.30),
            ((0.0, 1.24, 1.24), 0.19, 0.25),
            ((0.0, 1.66, 1.20), 0.145, 0.20),
            ((0.0, 2.08, 1.15), 0.105, 0.15),
            ((0.0, 2.50, 1.11), 0.070, 0.105),
            ((0.0, 2.90, 1.09), 0.042, 0.064),
            ((0.0, 3.24, 1.08), 0.018, 0.026),
        ],
        segments=10,
        cap_start="dome",
        cap_end="point",
    )
    tail.add_tube(
        mat_stripe,
        [
            ((0.0, 0.88, 1.50), 0.095, 0.058),
            ((0.0, 1.38, 1.44), 0.074, 0.046),
            ((0.0, 1.88, 1.34), 0.052, 0.036),
            ((0.0, 2.38, 1.22), 0.030, 0.024),
        ],
        segments=8,
        cap_start="dome",
        cap_end="point",
    )
    tail.finish(
        bpy,
        uv_scale=1.35,
        uv_modes={"ParasaurHideJade": ("cyl_y", 1.8)},
        crease_angle_deg=54.0,
    )

    # --- Dino_LegL / Dino_LegR (muscular digitigrade hind legs + 3-toed hooves flush at z=0) ---
    for name, sx in (("Dino_LegL", -1.0), ("Dino_LegR", 1.0)):
        leg = OrganicPartBuilder(name, (sx * 0.37, 0.38, 1.24), parent=root)
        # Continuous sculpted leg tube tucked seamlessly up into the pelvis haunch
        leg.add_tube(
            mat_hide,
            [
                ((sx * 0.33, 0.40, 1.32), 0.22, 0.29),
                ((sx * 0.38, 0.34, 1.08), 0.20, 0.26),
                ((sx * 0.40, 0.22, 0.80), 0.145, 0.185),
                ((sx * 0.40, 0.19, 0.60), 0.120, 0.140),
                ((sx * 0.39, 0.35, 0.34), 0.095, 0.112),
                ((sx * 0.39, 0.27, 0.13), 0.092, 0.104),
                ((sx * 0.39, 0.24, 0.05), 0.104, 0.114),
            ],
            segments=10,
            cap_start="dome",
            cap_end="flat",
        )
        # Foot pad & 3 sculpted splayed hadrosaur toes with hoof caps flush on z = 0.0
        leg.add_tube(
            mat_hoof,
            [
                ((sx * 0.39, 0.24, 0.10), 0.115, 0.125),
                ((sx * 0.39, 0.23, 0.00), 0.130, 0.140),
            ],
            segments=10,
            cap_start="dome",
            cap_end="flat",
        )
        for tx_off, ty_len, toe_w in ((-0.095, 0.19, 0.044), (0.0, 0.23, 0.050), (0.095, 0.19, 0.044)):
            leg.add_tube(
                mat_hoof,
                [
                    ((sx * 0.39 + tx_off * 0.75, 0.17, 0.052), toe_w, 0.042),
                    ((sx * 0.39 + tx_off, 0.17 - ty_len * 0.55, 0.040), toe_w * 0.92, 0.036),
                    ((sx * 0.39 + tx_off * 1.05, 0.17 - ty_len, 0.026), toe_w * 0.72, 0.026),
                ],
                segments=8,
                cap_start="dome",
                cap_end="dome",
            )
        leg.finish(bpy, uv_scale=1.40, crease_angle_deg=54.0, clamp_floor_z=True)

    # --- Dino_FrontLegL / Dino_FrontLegR (slender athletic forelimbs flush at z=0) ---
    for name, sx in (("Dino_FrontLegL", -1.0), ("Dino_FrontLegR", 1.0)):
        fleg = OrganicPartBuilder(name, (sx * 0.33, -0.62, 1.20), parent=root)
        fleg.add_tube(
            mat_hide,
            [
                ((sx * 0.29, -0.58, 1.28), 0.165, 0.190),
                ((sx * 0.34, -0.64, 1.04), 0.132, 0.150),
                ((sx * 0.37, -0.71, 0.74), 0.098, 0.112),
                ((sx * 0.37, -0.67, 0.46), 0.082, 0.090),
                ((sx * 0.36, -0.72, 0.22), 0.075, 0.080),
                ((sx * 0.36, -0.74, 0.10), 0.072, 0.076),
            ],
            segments=10,
            cap_start="dome",
            cap_end="flat",
        )
        # Compact rounded mitten-hoof flush on z = 0.0
        fleg.add_tube(
            mat_hoof,
            [
                ((sx * 0.36, -0.74, 0.11), 0.076, 0.082),
                ((sx * 0.36, -0.76, 0.00), 0.088, 0.096),
            ],
            segments=10,
            cap_start="dome",
            cap_end="flat",
        )
        for tx_off in (-0.042, 0.042):
            fleg.add_ellipsoid(
                mat_hoof,
                (sx * 0.36 + tx_off, -0.83, 0.032),
                (0.034, 0.052, 0.032),
                u_segments=8,
                v_rings=4,
            )
        fleg.finish(bpy, uv_scale=1.50, crease_angle_deg=54.0, clamp_floor_z=True)


# ---------------------------------------------------------------------------
# 2. TRIKE (pivot: bottom-center, targetHeight: 2.65, maxTri <= 5800, maxMat <= 6)
# ---------------------------------------------------------------------------
def build_trike(bpy: Any) -> None:
    """Hero-grade sculpted Triceratops facing -Y with ribbed crimson spiked frill & Charge anim."""
    # 6 PBR materials (primary hide name contains "Hide" for color-region tinting)
    mat_hide = make_dino_scale_pbr(
        bpy,
        "TrikeHideTerracotta",
        "#8E5236",
        "#5B3626",
        belly_hex=None,
        scale_freq=19.0,
        roughness=0.58,
        bump=0.86,
        seed=301,
        size=512,
    )
    mat_belly = make_dino_scale_pbr(
        bpy,
        "TrikeBellyTan",
        "#C89A6A",
        "#9A7048",
        belly_hex=None,
        scale_freq=22.0,
        roughness=0.66,
        bump=0.66,
        seed=302,
        size=256,
    )
    mat_armor = make_dino_armor_pbr(
        bpy,
        "TrikeArmorSlate",
        "#464E54",
        "#6E7478",
        roughness=0.54,
        bump=0.90,
        seed=303,
        size=256,
    )
    mat_frill = make_dino_armor_pbr(
        bpy,
        "TrikeFrillCrimson",
        "#9C3836",
        "#D8684C",
        roughness=0.46,
        bump=0.92,
        seed=304,
        size=256,
    )
    mat_horn = make_dino_armor_pbr(
        bpy,
        "TrikeHornIvory",
        "#C8B690",
        "#F3E9CE",
        roughness=0.40,
        bump=0.80,
        seed=305,
        size=256,
    )
    mat_eye = make_glossy_eye_material(bpy, "TrikeEyeAmber", "#E89B22", roughness=0.12)

    root = make_root_empty(bpy)

    torso_prof = make_organic_profile(14, dorsal_keel=0.07, ventral_fullness=0.32)
    belly_prof = make_organic_profile(10, ventral_fullness=0.18)
    ridge_prof = make_organic_profile(8, dorsal_keel=0.22)

    # --- Dino_Body (heavy muscular ceratopsian barrel torso, high shoulder hump & osteoderms) ---
    body = OrganicPartBuilder("Dino_Body", (0.0, 0.0, 1.38), parent=root)
    body.add_loft(
        mat_hide,
        [
            (-1.08, 1.39, 0.47, 0.48),
            (-0.78, 1.50, 0.65, 0.65),
            (-0.40, 1.57, 0.73, 0.71),
            (0.06, 1.59, 0.76, 0.72),
            (0.50, 1.55, 0.70, 0.66),
            (0.86, 1.46, 0.56, 0.54),
            (1.16, 1.36, 0.39, 0.39),
        ],
        torso_prof,
        cap_start_len=0.14,
        cap_end_len=0.14,
    )
    # Smoothly curved sandy-tan underbelly hugging the barrel torso (zero boxy plank edges!)
    body.add_loft(
        mat_belly,
        [
            (-0.90, 1.15, 0.30, 0.13),
            (-0.56, 0.99, 0.45, 0.16),
            (-0.12, 0.93, 0.53, 0.18),
            (0.32, 0.95, 0.50, 0.17),
            (0.72, 1.05, 0.37, 0.14),
            (0.98, 1.17, 0.24, 0.10),
        ],
        belly_prof,
        cap_start_len=0.12,
        cap_end_len=0.12,
    )
    # Armored slate dorsal spine keel
    body.add_loft(
        mat_armor,
        [
            (-0.96, 1.85, 0.18, 0.068),
            (-0.52, 2.17, 0.25, 0.088),
            (0.06, 2.29, 0.27, 0.095),
            (0.56, 2.19, 0.23, 0.082),
            (0.96, 1.94, 0.16, 0.064),
            (1.18, 1.72, 0.12, 0.050),
        ],
        ridge_prof,
        cap_start_len=0.08,
        cap_end_len=0.08,
    )
    # Blended heavy ceratopsian shoulder & haunch muscle masses + armored flank osteoderms
    for sx in (-1.0, 1.0):
        body.add_ellipsoid(
            mat_hide,
            (sx * 0.44, -0.62, 1.36),
            (0.30, 0.38, 0.40),
            rot=(0.14, sx * -0.14, sx * 0.08),
            u_segments=8,
            v_rings=5,
        )
        body.add_ellipsoid(
            mat_hide,
            (sx * 0.44, 0.56, 1.39),
            (0.31, 0.40, 0.40),
            rot=(-0.12, sx * 0.14, sx * -0.06),
            u_segments=8,
            v_rings=5,
        )
        # Sculpted lateral armor scutes along upper flanks
        for sy, sz, rx_f in (
            (-0.62, 1.66, 0.68),
            (-0.18, 1.74, 0.74),
            (0.26, 1.73, 0.72),
            (0.68, 1.62, 0.63),
        ):
            body.add_ellipsoid(
                mat_armor,
                (sx * rx_f, sy, sz),
                (0.072, 0.155, 0.082),
                rot=(0.06, sx * 0.24, 0.0),
                u_segments=7,
                v_rings=4,
            )
    # Raised dorsal spine scute bosses along midline
    for sy, sz, sc in ((-0.74, 2.04, 0.90), (-0.32, 2.25, 1.05), (0.12, 2.34, 1.12), (0.54, 2.25, 1.00), (0.90, 2.02, 0.85)):
        body.add_ellipsoid(
            mat_armor,
            (0.0, sy, sz),
            (0.095 * sc, 0.15 * sc, 0.095 * sc),
            u_segments=7,
            v_rings=4,
        )

    body_obj = body.finish(
        bpy,
        uv_scale=1.15,
        crease_angle_deg=56.0,
        displace_mats={"TrikeHideTerracotta": (0.013, 2.5, 311)},
    )

    # --- Dino_Head (sculpted keratin-ridged crimson spiked frill, 3 curved ivory horns, hooked beak) ---
    head = OrganicPartBuilder("Dino_Head", (0.0, -1.00, 1.42), parent=root)

    # Thick muscular ceratopsian neck bridging body to skull
    head.add_tube(
        mat_hide,
        [
            ((0.0, -0.90, 1.41), 0.48, 0.48),
            ((0.0, -1.16, 1.43), 0.43, 0.44),
            ((0.0, -1.44, 1.44), 0.37, 0.38),
        ],
        segments=10,
        cap_start="dome",
        cap_end="dome",
    )

    # --- Sculpted 3D Curved & Ribbed Neck Frill (inspired directly by ref-dinos-trike.jpg!) ---
    frill_tilt = 0.34
    frill_center = Vector((0.0, -1.36, 1.88))
    cos_t = math.cos(frill_tilt)
    sin_t = math.sin(frill_tilt)

    def frill_pt(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
        # Add subtle dish/cupping curvature so frill wraps around neck organically
        dish_y = 0.14 * (lx * lx) + 0.08 * max(0.0, lz) ** 2
        local_y = ly + dish_y
        wy = frill_center.y + local_y * cos_t + lz * sin_t
        wz = frill_center.z - local_y * sin_t + lz * cos_t
        return (frill_center.x + lx, wy, wz)

    def add_sculpted_frill_shield(
        mat: Any,
        rx: float,
        rz_top: float,
        rz_bot: float,
        front_thick: float,
        back_thick: float,
        *,
        rib_depth: float = 0.0,
        n_radial: int = 14,
        n_rings: int = 3,
    ) -> None:
        """Build a 3D contoured, domed, horizontally-ribbed solid ceratopsian frill shield."""
        tmp = bmesh.new()
        angles = [math.radians(-118.0 + i * (236.0 / float(n_radial - 1))) for i in range(n_radial)]
        # Close bottom edge across the neck
        angles_ring = angles + [math.radians(150.0), math.radians(-150.0)]
        m_ang = len(angles_ring)

        front_rings: list[list[Any]] = []
        back_rings: list[list[Any]] = []

        # Center hub vertices (front & back)
        c_front = tmp.verts.new(frill_pt(0.0, -front_thick * 1.25, 0.04))
        c_back = tmp.verts.new(frill_pt(0.0, back_thick * 1.20, 0.04))

        for r_idx in range(1, n_rings + 1):
            frac = r_idx / float(n_rings)
            # Taper thickness gently toward scalloped rim
            tf = front_thick * (1.20 - 0.55 * (frac**1.3))
            tb = back_thick * (1.15 - 0.50 * (frac**1.3))
            f_ring: list[Any] = []
            b_ring: list[Any] = []
            for a in angles_ring:
                sa = math.sin(a)
                ca = math.cos(a)
                crown_flare = 1.0 + 0.14 * max(0.0, ca) * (abs(sa) ** 1.2)
                scallop = 1.0 + (0.045 * math.cos(a * 9.0) if r_idx == n_rings else 0.0)
                lx = sa * rx * frac * crown_flare * scallop
                lz = (ca * rz_top if ca >= 0.0 else ca * rz_bot) * frac * scallop

                rib_off = 0.0
                if rib_depth > 0.0 and lz > -0.18:
                    rib_wave = 0.5 + 0.5 * math.cos(lz * 19.0)
                    keel = max(0.0, 1.0 - abs(lx) / 0.14) * 0.045
                    rib_off = -rib_depth * rib_wave - keel

                f_ring.append(tmp.verts.new(frill_pt(lx, -tf + rib_off, lz)))
                b_ring.append(tmp.verts.new(frill_pt(lx, tb, lz)))
            front_rings.append(f_ring)
            back_rings.append(b_ring)

        for k in range(m_ang):
            kn = (k + 1) % m_ang
            tmp.faces.new((c_front, front_rings[0][kn], front_rings[0][k]))
            tmp.faces.new((c_back, back_rings[0][k], back_rings[0][kn]))

        for r_idx in range(n_rings - 1):
            fr0, fr1 = front_rings[r_idx], front_rings[r_idx + 1]
            br0, br1 = back_rings[r_idx], back_rings[r_idx + 1]
            for k in range(m_ang):
                kn = (k + 1) % m_ang
                tmp.faces.new((fr0[k], fr0[kn], fr1[kn], fr1[k]))
                tmp.faces.new((br0[kn], br0[k], br1[k], br1[kn]))

        fr_out = front_rings[-1]
        br_out = back_rings[-1]
        for k in range(m_ang):
            kn = (k + 1) % m_ang
            tmp.faces.new((fr_out[k], fr_out[kn], br_out[kn], br_out[k]))

        head._merge(tmp, mat)

    # Heavy weathered slate-charcoal armored outer frill shield (both front rim & solid armored back!)
    add_sculpted_frill_shield(
        mat_armor,
        rx=0.84,
        rz_top=0.76,
        rz_bot=0.42,
        front_thick=0.105,
        back_thick=0.115,
        rib_depth=0.015,
        n_radial=14,
        n_rings=3,
    )
    # Dramatic crimson-striped horizontally-ribbed keratin crest plate seated cleanly on FRONT face only!
    add_sculpted_frill_shield(
        mat_frill,
        rx=0.64,
        rz_top=0.64,
        rz_bot=0.22,
        front_thick=0.122,
        back_thick=0.045,
        rib_depth=0.044,
        n_radial=12,
        n_rings=3,
    )
    # Central armored vertical frill spine
    head.add_tube(
        mat_armor,
        [
            (frill_pt(0.0, -0.08, -0.16), 0.085, 0.075),
            (frill_pt(0.0, -0.12, 0.16), 0.075, 0.070),
            (frill_pt(0.0, -0.11, 0.48), 0.062, 0.060),
            (frill_pt(0.0, -0.07, 0.74), 0.048, 0.045),
        ],
        segments=7,
        cap_start="dome",
        cap_end="dome",
    )
    # Thick armored occipital brow crest bar
    head.add_tube(
        mat_armor,
        [
            ((-0.56, -1.52, 1.62), 0.10, 0.11),
            ((-0.28, -1.58, 1.70), 0.125, 0.13),
            ((0.0, -1.60, 1.72), 0.135, 0.135),
            ((0.28, -1.58, 1.70), 0.125, 0.13),
            ((0.56, -1.52, 1.62), 0.10, 0.11),
        ],
        segments=7,
        cap_start="dome",
        cap_end="dome",
    )

    # --- Iconic Primal Survival Trike Graduated Frill Spikes (matching ref-dinos-trike.jpg!) ---
    for sx in (-1.0, 1.0):
        a = math.radians(sx * 26.0)
        sa, ca = math.sin(a), math.cos(a)
        head.add_curved_horn(
            mat_horn,
            [
                (frill_pt(sa * 0.78, -0.01, ca * 0.70), 0.082),
                (frill_pt(sa * 0.94, -0.02, ca * 0.94), 0.056),
                (frill_pt(sa * 1.04, -0.06, ca * 1.18), 0.030),
                (frill_pt(sa * 1.08, -0.11, ca * 1.38), 0.011),
            ],
            segments=7,
            ridge_amp=0.06,
        )
    head.add_curved_horn(
        mat_horn,
        [
            (frill_pt(0.0, -0.02, 0.72), 0.070),
            (frill_pt(0.0, -0.04, 0.92), 0.044),
            (frill_pt(0.0, -0.07, 1.10), 0.013),
        ],
        segments=6,
        ridge_amp=0.05,
    )
    side_spike_specs = [
        (52.0, 0.28, 0.064),
        (72.0, 0.24, 0.058),
        (92.0, 0.21, 0.054),
        (110.0, 0.18, 0.050),
    ]
    for deg, length, base_r in side_spike_specs:
        for sx in (-1.0, 1.0):
            ang = math.radians(sx * deg)
            sa, ca = math.sin(ang), math.cos(ang)
            rx_e = 0.84 * (1.0 + 0.14 * max(0.0, ca) * (abs(sa) ** 1.2))
            rz_e = 0.74 if ca >= 0.0 else 0.46
            p0 = frill_pt(sa * (rx_e - 0.04), -0.01, ca * (rz_e - 0.04))
            p1 = frill_pt(sa * (rx_e + length * 0.55), -0.04, ca * (rz_e + length * 0.50))
            p2 = frill_pt(sa * (rx_e + length), -0.08, ca * (rz_e + length * 0.92))
            head.add_curved_horn(
                mat_horn,
                [(p0, base_r), (p1, base_r * 0.60), (p2, 0.012)],
                segments=6,
                ridge_amp=0.05,
            )

    # --- Sculpted Ceratopsian Skull, Snout, Cheek Flanges & Hooked Parrot Beak ---
    skull_prof = make_organic_profile(12, dorsal_keel=0.14, ventral_fullness=0.12)
    head.add_loft(
        mat_hide,
        [
            (-1.42, 1.46, 0.36, 0.31),
            (-1.68, 1.45, 0.34, 0.29),
            (-1.96, 1.40, 0.27, 0.24),
            (-2.22, 1.32, 0.20, 0.19),
            (-2.42, 1.24, 0.14, 0.14),
        ],
        skull_prof,
        cap_start_len=0.10,
        cap_end_len=0.08,
    )
    head.add_loft(
        mat_frill,
        [
            (-1.64, 1.66, 0.16, 0.075),
            (-1.92, 1.60, 0.14, 0.070),
            (-2.18, 1.49, 0.115, 0.060),
            (-2.36, 1.38, 0.085, 0.048),
        ],
        make_organic_profile(8, dorsal_keel=0.20),
        cap_start_len=0.05,
        cap_end_len=0.05,
    )
    head.add_tube(
        mat_armor,
        [
            ((0.0, -2.26, 1.28), 0.165, 0.145),
            ((0.0, -2.44, 1.22), 0.135, 0.135),
            ((0.0, -2.56, 1.11), 0.085, 0.105),
            ((0.0, -2.59, 0.99), 0.036, 0.052),
        ],
        segments=8,
        cap_start="dome",
        cap_end="point",
    )
    head.add_loft(
        mat_belly,
        [
            (-1.64, 1.19, 0.24, 0.13),
            (-1.96, 1.15, 0.19, 0.11),
            (-2.26, 1.12, 0.135, 0.085),
            (-2.44, 1.09, 0.085, 0.058),
        ],
        make_organic_profile(8),
        cap_start_len=0.06,
        cap_end_len=0.05,
    )

    for sx in (-1.0, 1.0):
        head.add_ellipsoid(
            mat_armor,
            (sx * 0.26, -1.74, 1.66),
            (0.14, 0.18, 0.12),
            rot=(0.14, sx * -0.18, sx * 0.16),
            u_segments=8,
            v_rings=4,
        )
        head.add_curved_horn(
            mat_armor,
            [
                ((sx * 0.34, -1.64, 1.32), 0.105),
                ((sx * 0.48, -1.68, 1.26), 0.068),
                ((sx * 0.56, -1.72, 1.22), 0.020),
            ],
            segments=6,
            ridge_amp=0.04,
        )
        head.add_curved_horn(
            mat_horn,
            [
                ((sx * 0.25, -1.72, 1.67), 0.125),
                ((sx * 0.34, -2.02, 1.72), 0.102),
                ((sx * 0.42, -2.34, 1.79), 0.080),
                ((sx * 0.46, -2.64, 1.91), 0.056),
                ((sx * 0.45, -2.88, 2.08), 0.032),
                ((sx * 0.42, -3.02, 2.24), 0.012),
            ],
            segments=8,
            ridge_amp=0.075,
        )
        head.add_ellipsoid(
            mat_armor,
            (sx * 0.32, -1.84, 1.54),
            (0.048, 0.074, 0.036),
            rot=(0.10, sx * -0.22, 0.0),
            u_segments=7,
            v_rings=4,
        )
        head.add_ellipsoid(
            mat_eye,
            (sx * 0.345, -1.84, 1.49),
            (0.036, 0.046, 0.042),
            u_segments=8,
            v_rings=5,
        )

    head.add_curved_horn(
        mat_horn,
        [
            ((0.0, -2.24, 1.38), 0.105),
            ((0.0, -2.36, 1.54), 0.076),
            ((0.0, -2.44, 1.70), 0.044),
            ((0.0, -2.47, 1.84), 0.014),
        ],
        segments=8,
        ridge_amp=0.07,
    )

    head_obj = head.finish(
        bpy,
        uv_scale=1.25,
        uv_modes={
            "TrikeFrillCrimson": ("box", 1.15),
            "TrikeHornIvory": ("cyl_y", 2.2),
        },
        crease_angle_deg=48.0,
    )

    # --- Dino_Tail (thick tapered muscular tail + armored slate dorsal ridge) ---
    tail = OrganicPartBuilder("Dino_Tail", (0.0, 1.12, 1.34), parent=root)
    tail.add_tube(
        mat_hide,
        [
            ((0.0, 1.06, 1.35), 0.36, 0.38),
            ((0.0, 1.46, 1.29), 0.28, 0.30),
            ((0.0, 1.88, 1.20), 0.21, 0.23),
            ((0.0, 2.30, 1.11), 0.145, 0.16),
            ((0.0, 2.70, 1.04), 0.088, 0.098),
            ((0.0, 3.04, 1.00), 0.042, 0.046),
            ((0.0, 3.24, 0.99), 0.016, 0.018),
        ],
        segments=9,
        cap_start="dome",
        cap_end="point",
    )
    tail.add_tube(
        mat_armor,
        [
            ((0.0, 1.12, 1.67), 0.115, 0.068),
            ((0.0, 1.60, 1.52), 0.085, 0.052),
            ((0.0, 2.08, 1.35), 0.058, 0.038),
            ((0.0, 2.52, 1.20), 0.034, 0.025),
        ],
        segments=7,
        cap_start="dome",
        cap_end="point",
    )
    tail_obj = tail.finish(
        bpy,
        uv_scale=1.25,
        uv_modes={"TrikeHideTerracotta": ("cyl_y", 1.8)},
        crease_angle_deg=54.0,
    )

    # --- 4 Stout Muscular Pillar Legs with Clawed Hooves Flush on z = 0.0 ---
    quad_legs = [
        ("Dino_FrontLegL", -0.54, -0.64, 1.24, 0.26, 0.175, -0.05),
        ("Dino_FrontLegR", 0.54, -0.64, 1.24, 0.26, 0.175, -0.05),
        ("Dino_LegL", -0.55, 0.60, 1.32, 0.29, 0.185, 0.06),
        ("Dino_LegR", 0.55, 0.60, 1.32, 0.29, 0.185, 0.06),
    ]
    leg_objs: dict[str, Any] = {}
    for lname, lx, ly, hip_z, r_top, r_bot, knee_y_off in quad_legs:
        leg = OrganicPartBuilder(lname, (lx, ly, hip_z), parent=root)
        # Continuous sculpted pillar leg tucked seamlessly up into the shoulder/haunch
        leg.add_tube(
            mat_hide,
            [
                ((lx * 0.90, ly, hip_z + 0.10), r_top * 1.08, r_top * 1.16),
                ((lx * 1.00, ly, hip_z - 0.14), r_top * 0.96, r_top * 1.04),
                ((lx * 1.04, ly + knee_y_off, hip_z * 0.58), r_top * 0.80, r_top * 0.85),
                ((lx * 1.03, ly + knee_y_off * 0.60, 0.44), r_bot * 1.10, r_bot * 1.14),
                ((lx, ly, 0.16), r_bot * 1.02, r_bot * 1.06),
            ],
            segments=9,
            cap_start="dome",
            cap_end="flat",
        )
        # Armored elephantine foot cushion flush on z = 0.0
        leg.add_tube(
            mat_armor,
            [
                ((lx, ly, 0.19), r_bot * 1.06, r_bot * 1.10),
                ((lx, ly - 0.01, 0.08), r_bot * 1.18, r_bot * 1.22),
                ((lx, ly - 0.01, 0.00), r_bot * 1.22, r_bot * 1.26),
            ],
            segments=9,
            cap_start="dome",
            cap_end="flat",
        )
        # 3 sculpted rounded ivory hoof claws facing forward (-Y), resting flush on z = 0.0
        for tx_off, ty_adj in ((-0.10, 0.025), (0.0, 0.0), (0.10, 0.025)):
            claw_y = ly - r_bot * 1.06 + ty_adj
            leg.add_tube(
                mat_horn,
                [
                    ((lx + tx_off * 0.85, claw_y + 0.03, 0.068), 0.044, 0.048),
                    ((lx + tx_off, claw_y - 0.04, 0.046), 0.042, 0.042),
                    ((lx + tx_off * 1.04, claw_y - 0.085, 0.024), 0.028, 0.024),
                ],
                segments=6,
                cap_start="dome",
                cap_end="dome",
            )
        leg_objs[lname] = leg.finish(
            bpy,
            uv_scale=1.30,
            crease_angle_deg=54.0,
            clamp_floor_z=True,
        )

    # --- Charge glTF animation (24 frames @ 24fps): lowered horns + heavy stampede gallop ---
    add_unified_rotation_action(
        bpy,
        "Charge",
        [
            (
                head_obj,
                [
                    (1, (0.0, 0.0, 0.0)),
                    (7, (0.28, 0.0, 0.04)),
                    (13, (0.24, 0.0, -0.04)),
                    (19, (0.28, 0.0, 0.03)),
                    (25, (0.0, 0.0, 0.0)),
                ],
            ),
            (
                body_obj,
                [
                    (1, (0.0, 0.0, 0.0)),
                    (7, (0.07, 0.0, 0.0)),
                    (13, (0.02, 0.0, 0.0)),
                    (19, (0.07, 0.0, 0.0)),
                    (25, (0.0, 0.0, 0.0)),
                ],
            ),
            (
                tail_obj,
                [
                    (1, (0.0, 0.0, 0.0)),
                    (7, (-0.12, 0.0, 0.08)),
                    (13, (-0.08, 0.0, -0.08)),
                    (19, (-0.12, 0.0, 0.06)),
                    (25, (0.0, 0.0, 0.0)),
                ],
            ),
            (
                leg_objs["Dino_FrontLegL"],
                [
                    (1, (0.0, 0.0, 0.0)),
                    (7, (0.36, 0.0, 0.0)),
                    (13, (0.0, 0.0, 0.0)),
                    (19, (-0.34, 0.0, 0.0)),
                    (25, (0.0, 0.0, 0.0)),
                ],
            ),
            (
                leg_objs["Dino_FrontLegR"],
                [
                    (1, (0.0, 0.0, 0.0)),
                    (7, (-0.34, 0.0, 0.0)),
                    (13, (0.0, 0.0, 0.0)),
                    (19, (0.36, 0.0, 0.0)),
                    (25, (0.0, 0.0, 0.0)),
                ],
            ),
            (
                leg_objs["Dino_LegL"],
                [
                    (1, (0.0, 0.0, 0.0)),
                    (7, (-0.34, 0.0, 0.0)),
                    (13, (0.0, 0.0, 0.0)),
                    (19, (0.36, 0.0, 0.0)),
                    (25, (0.0, 0.0, 0.0)),
                ],
            ),
            (
                leg_objs["Dino_LegR"],
                [
                    (1, (0.0, 0.0, 0.0)),
                    (7, (0.36, 0.0, 0.0)),
                    (13, (0.0, 0.0, 0.0)),
                    (19, (-0.34, 0.0, 0.0)),
                    (25, (0.0, 0.0, 0.0)),
                ],
            ),
        ],
    )


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "parasaur")
    if variant == "parasaur":
        build_parasaur(bpy)
    elif variant == "trike":
        build_trike(bpy)
    else:
        raise ValueError(f"Unknown dinos_herbivores variant: {variant!r}")
