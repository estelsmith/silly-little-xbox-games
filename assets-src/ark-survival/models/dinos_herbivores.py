"""Procedural Blender generators for medium/large ARK herbivores.

Variants (via params["variant"]):
  - "parasaur" : Swept-back tubular crest Parasaurolophus with olive-jade hide & ochre dorsal stripe
  - "trike"    : Armored Triceratops with scalloped studded frill, 3 long ivory horns & 4 pillar legs
"""

from __future__ import annotations

import math
from typing import Any

import bmesh
from mathutils import Euler, Matrix, Vector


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
    roughness: float = 0.74,
    metallic: float = 0.0,
) -> Any:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        r, g, b = hex_color(hex_str)
        bsdf.inputs["Base Color"].default_value = (r, g, b, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
    return mat


class PartBuilder:
    """Multi-material bmesh builder for an articulated dinosaur sub-part."""

    def __init__(self, name: str, pivot: tuple[float, float, float]) -> None:
        self.name = name
        self.pivot = Vector(pivot)
        self.bm = bmesh.new()
        self.materials: list[Any] = []
        self._mat_index: dict[str, int] = {}

    def _idx(self, mat: Any) -> int:
        key = mat.name
        if key not in self._mat_index:
            self._mat_index[key] = len(self.materials)
            self.materials.append(mat)
        return self._mat_index[key]

    def _merge(self, tmp: bmesh.types.BMesh, mat: Any) -> None:
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        mat_idx = self._idx(mat)
        tmp.verts.index_update()
        vert_map = {v.index: self.bm.verts.new(v.co - self.pivot) for v in tmp.verts}
        for f in tmp.faces:
            try:
                nf = self.bm.faces.new([vert_map[v.index] for v in f.verts])
                nf.material_index = mat_idx
            except ValueError:
                pass
        tmp.free()

    def add_box(
        self,
        mat: Any,
        size: tuple[float, float, float],
        loc: tuple[float, float, float],
        rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    ) -> None:
        tmp = bmesh.new()
        bmesh.ops.create_cube(tmp, size=1.0)
        bmesh.ops.transform(
            tmp, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)), verts=tmp.verts
        )
        xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
        bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
        self._merge(tmp, mat)

    def add_blob(
        self,
        mat: Any,
        loc: tuple[float, float, float],
        scale: tuple[float, float, float],
        rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
        subdivisions: int = 1,
    ) -> None:
        tmp = bmesh.new()
        bmesh.ops.create_icosphere(tmp, subdivisions=subdivisions, radius=1.0)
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
        segments: int = 8,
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
            cap_tris=False,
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

    def add_loft(
        self,
        mat: Any,
        sections: list[tuple[float, float, float, float]],
        profile: list[tuple[float, float]],
    ) -> None:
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
        tmp.faces.new(list(reversed(rings[0])))
        tmp.faces.new(rings[-1])
        bmesh.ops.triangulate(tmp, faces=[f for f in tmp.faces if len(f.verts) > 4])
        self._merge(tmp, mat)

    def finish(self, bpy: Any) -> Any:
        mesh = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        if len(mesh.polygons) > 0:
            mesh.polygons.foreach_set("use_smooth", [False] * len(mesh.polygons))
            mesh.update()
        obj = bpy.data.objects.new(self.name, mesh)
        obj.location = self.pivot.copy()
        bpy.context.scene.collection.objects.link(obj)
        for mat in self.materials:
            obj.data.materials.append(mat)
        return obj


OCT_PROFILE = [
    (-0.50, 1.0),
    (0.50, 1.0),
    (1.0, 0.45),
    (1.0, -0.45),
    (0.52, -1.0),
    (-0.52, -1.0),
    (-1.0, -0.45),
    (-1.0, 0.45),
]


# ---------------------------------------------------------------------------
# 1. PARASAUR (pivot: bottom-center, targetHeight: 2.35, maxTri: 2200, maxMat: 6)
# ---------------------------------------------------------------------------
def build_parasaur(bpy: Any) -> None:
    """Iconic swept-crest Parasaurolophus facing -Y in olive-jade with ochre dorsal stripe."""
    mat_hide = make_material(bpy, "ParasaurHideJade", "#56824C", roughness=0.68)
    mat_stripe = make_material(bpy, "ParasaurStripeOchre", "#DDA93A", roughness=0.64)
    mat_belly = make_material(bpy, "ParasaurBellyCream", "#DED4AE", roughness=0.74)
    mat_crest = make_material(bpy, "ParasaurCrestAccent", "#B55E34", roughness=0.58)
    mat_hoof = make_material(bpy, "ParasaurHoofDark", "#3E3832", roughness=0.72)
    mat_eye = make_material(bpy, "ParasaurEyeDark", "#1D1B17", roughness=0.18)

    # --- Dino_Body ---
    body = PartBuilder("Dino_Body", (0.0, 0.0, 1.25))
    # Deep saddle-ready hadrosaur barrel torso
    body.add_loft(
        mat_hide,
        [
            (-0.95, 1.38, 0.28, 0.30),
            (-0.52, 1.34, 0.44, 0.46),
            (0.04, 1.32, 0.48, 0.49),
            (0.58, 1.30, 0.44, 0.44),
            (0.95, 1.26, 0.28, 0.30),
        ],
        OCT_PROFILE,
    )
    # Pale cream underbelly
    body.add_loft(
        mat_belly,
        [
            (-0.82, 1.15, 0.22, 0.14),
            (-0.32, 0.98, 0.34, 0.18),
            (0.22, 0.96, 0.36, 0.18),
            (0.70, 1.05, 0.26, 0.15),
        ],
        OCT_PROFILE,
    )
    # Flush contoured warm ochre-gold dorsal ridge hugging the back silhouette cleanly
    body.add_loft(
        mat_stripe,
        [
            (-0.84, 1.63, 0.12, 0.045),
            (-0.46, 1.77, 0.21, 0.055),
            (0.04, 1.79, 0.23, 0.055),
            (0.54, 1.71, 0.19, 0.050),
            (0.90, 1.54, 0.11, 0.040),
        ],
        OCT_PROFILE,
    )

    # Slender forelegs touching down/poised forward (semi-bipedal/quadrupedal Parasaur stance)
    for sx in (-1.0, 1.0):
        body.add_taper(mat_hide, (sx * 0.34, -0.68, 1.18), (sx * 0.37, -0.78, 0.66), 0.13, 0.085, segments=7)
        body.add_taper(mat_hide, (sx * 0.37, -0.78, 0.66), (sx * 0.36, -0.72, 0.12), 0.082, 0.068, segments=7)
        body.add_taper(mat_hoof, (sx * 0.36, -0.72, 0.12), (sx * 0.36, -0.74, 0.0), 0.072, 0.082, segments=7)
    body.finish(bpy)

    # --- Dino_Head (swept-back tubular crest + duck-billed snout) ---
    head = PartBuilder("Dino_Head", (0.0, -0.88, 1.44))
    # Arching strong neck
    head.add_taper(mat_hide, (0.0, -0.86, 1.42), (0.0, -1.16, 1.74), 0.25, 0.18, segments=8, scale_x=0.80)
    head.add_taper(mat_hide, (0.0, -1.16, 1.74), (0.0, -1.34, 1.98), 0.18, 0.15, segments=8, scale_x=0.82)
    # Ochre neck crest stripe
    head.add_taper(mat_stripe, (0.0, -0.82, 1.58), (0.0, -1.18, 1.96), 0.09, 0.07, segments=6, scale_x=0.65)
    # Cream throat
    head.add_taper(mat_belly, (0.0, -0.92, 1.32), (0.0, -1.34, 1.88), 0.15, 0.09, segments=6, scale_x=0.75)

    # Cranium
    head.add_box(mat_hide, (0.28, 0.34, 0.25), (0.0, -1.44, 2.02), (0.12, 0.0, 0.0))
    # Duck-billed hadrosaur snout facing -Y
    head.add_taper(mat_hide, (0.0, -1.56, 1.98), (0.0, -1.94, 1.86), 0.135, 0.095, segments=7, scale_x=1.05)
    head.add_box(mat_belly, (0.21, 0.22, 0.09), (0.0, -1.88, 1.82), (0.22, 0.0, 0.0))

    # ICONIC SWEPT-BACK TUBULAR HEAD CREST (extending dramatically back + up!)
    head.add_taper(
        mat_crest,
        (0.0, -1.48, 2.10),
        (0.0, -0.96, 2.38),
        0.105,
        0.072,
        segments=7,
        scale_x=0.58,
    )
    head.add_taper(
        mat_stripe,
        (0.0, -0.96, 2.38),
        (0.0, -0.64, 2.46),
        0.072,
        0.036,
        segments=7,
        scale_x=0.55,
    )
    # Eyes
    for sx in (-1.0, 1.0):
        head.add_blob(mat_stripe, (sx * 0.145, -1.48, 2.07), (0.025, 0.036, 0.032), subdivisions=1)
        head.add_blob(mat_eye, (sx * 0.160, -1.49, 2.07), (0.018, 0.024, 0.024), subdivisions=1)
    head.finish(bpy)

    # --- Dino_Tail (deep laterally-flattened counterbalancing tail) ---
    tail = PartBuilder("Dino_Tail", (0.0, 0.90, 1.26))
    t_pts = [
        ((0.0, 0.88, 1.26), 0.28),
        ((0.0, 1.48, 1.20), 0.20),
        ((0.0, 2.08, 1.14), 0.13),
        ((0.0, 2.66, 1.10), 0.075),
        ((0.0, 3.12, 1.08), 0.026),
    ]
    for i in range(len(t_pts) - 1):
        p0, r0 = t_pts[i]
        p1, r1 = t_pts[i + 1]
        tail.add_taper(mat_hide, p0, p1, r0, r1, segments=7, scale_x=0.68)
    # Ochre dorsal tail band
    tail.add_taper(mat_stripe, (0.0, 0.92, 1.46), (0.0, 2.25, 1.23), 0.11, 0.04, segments=6, scale_x=0.55)
    tail.finish(bpy)

    # --- Dino_LegL / Dino_LegR (sturdy muscular hind legs flush at z=0) ---
    for name, sx in (("Dino_LegL", -1.0), ("Dino_LegR", 1.0)):
        leg = PartBuilder(name, (sx * 0.39, 0.36, 1.18))
        # Broad muscular thigh
        leg.add_taper(mat_hide, (sx * 0.39, 0.36, 1.18), (sx * 0.41, 0.18, 0.68), 0.25, 0.16, segments=8, scale_x=0.76)
        # Calf
        leg.add_taper(mat_hide, (sx * 0.41, 0.18, 0.68), (sx * 0.40, 0.36, 0.30), 0.15, 0.10, segments=7)
        # Lower shin
        leg.add_taper(mat_hide, (sx * 0.40, 0.36, 0.30), (sx * 0.40, 0.24, 0.08), 0.10, 0.10, segments=7)
        # Broad 3-toed hoofed foot flush at z=0
        leg.add_box(mat_hoof, (0.24, 0.26, 0.09), (sx * 0.40, 0.20, 0.045))
        for tx_off in (-0.08, 0.0, 0.08):
            leg.add_box(mat_hoof, (0.072, 0.14, 0.075), (sx * 0.40 + tx_off, 0.05, 0.0375))
        leg.finish(bpy)


# ---------------------------------------------------------------------------
# 2. TRIKE (pivot: bottom-center, targetHeight: 2.65, maxTri: 2600, maxMat: 6)
# ---------------------------------------------------------------------------
def build_trike(bpy: Any) -> None:
    """Armored stocky Triceratops facing -Y with wide scalloped frill, 3 horns & 4 pillar legs."""
    mat_hide = make_material(bpy, "TrikeHideTerracotta", "#9A5A3A", roughness=0.70)
    mat_belly = make_material(bpy, "TrikeBellyTan", "#CFA272", roughness=0.74)
    mat_ridge = make_material(bpy, "TrikeArmorSlate", "#545C62", roughness=0.68)
    mat_horn = make_material(bpy, "TrikeHornIvory", "#F2E8CC", roughness=0.44)
    mat_frill_paint = make_material(bpy, "TrikeFrillAccent", "#C4743A", roughness=0.62)
    mat_eye = make_material(bpy, "TrikeEyeAmber", "#E8A22C", roughness=0.20)

    # --- Dino_Body (barrel-chested armored body + front legs) ---
    body = PartBuilder("Dino_Body", (0.0, 0.0, 1.38))
    body.add_loft(
        mat_hide,
        [
            (-1.05, 1.34, 0.48, 0.48),
            (-0.55, 1.48, 0.68, 0.66),
            (0.10, 1.54, 0.72, 0.68),
            (0.72, 1.48, 0.64, 0.60),
            (1.18, 1.36, 0.40, 0.40),
        ],
        OCT_PROFILE,
    )
    # Warm tan underside
    body.add_loft(
        mat_belly,
        [
            (-0.88, 1.02, 0.40, 0.20),
            (-0.20, 0.94, 0.56, 0.24),
            (0.55, 0.98, 0.50, 0.22),
            (1.00, 1.12, 0.32, 0.16),
        ],
        OCT_PROFILE,
    )
    # Flush sloped armored dorsal ridge crest & sleek low-profile flank osteoderm scutes
    body.add_loft(
        mat_ridge,
        [
            (-0.92, 1.84, 0.16, 0.055),
            (-0.46, 2.13, 0.23, 0.075),
            (0.10, 2.21, 0.25, 0.080),
            (0.68, 2.07, 0.20, 0.068),
            (1.10, 1.75, 0.12, 0.048),
        ],
        OCT_PROFILE,
    )
    for idx, (sy, sz, rx_f) in enumerate(
        ((-0.56, 1.62, 0.65), (-0.12, 1.68, 0.70), (0.34, 1.66, 0.67), (0.76, 1.56, 0.60))
    ):
        for sx in (-1.0, 1.0):
            body.add_blob(
                mat_ridge,
                (sx * rx_f, sy, sz),
                (0.065, 0.16, 0.085),
                rot=(0.0, sx * 0.22, 0.0),
                subdivisions=1,
            )
        _ = idx
    body.finish(bpy)

    # --- Dino_Head (massive scalloped frill + 2 long brow horns + 1 nasal horn + parrot beak) ---
    head = PartBuilder("Dino_Head", (0.0, -1.00, 1.42))
    # Thick neck
    head.add_taper(mat_hide, (0.0, -0.96, 1.38), (0.0, -1.42, 1.42), 0.44, 0.36, segments=8)

    # Wide iconic scalloped curved bone frill flaring upward & outward behind skull!
    # Built as a solid curved fan shield (7-station arched arc in local XZ, extruded along thickness Y)
    frill_tilt = 0.34
    frill_center = Vector((0.0, -1.36, 1.88))
    cos_t = math.cos(frill_tilt)
    sin_t = math.sin(frill_tilt)

    def frill_pt(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
        # Rotate (ly, lz) by frill_tilt around X and translate to frill_center
        wy = frill_center.y + ly * cos_t + lz * sin_t
        wz = frill_center.z - ly * sin_t + lz * cos_t
        return (frill_center.x + lx, wy, wz)

    def add_frill_fan(mat: Any, rx: float, rz_top: float, rz_bot: float, half_thick: float) -> None:
        # 9 points around a rounded fan arch
        arch_angles = [math.radians(-110.0 + i * (220.0 / 8.0)) for i in range(9)]
        pts_xz = [(math.sin(a) * rx, math.cos(a) * rz_top) for a in arch_angles]
        pts_xz.append((0.36 * rx, -rz_bot))
        pts_xz.append((-0.36 * rx, -rz_bot))
        tmp = bmesh.new()
        front_v = [tmp.verts.new(frill_pt(px, -half_thick, pz)) for px, pz in pts_xz]
        back_v = [tmp.verts.new(frill_pt(px, half_thick, pz)) for px, pz in pts_xz]
        n = len(pts_xz)
        for i in range(n):
            j = (i + 1) % n
            tmp.faces.new((front_v[i], front_v[j], back_v[j], back_v[i]))
        tmp.faces.new(list(reversed(front_v)))
        tmp.faces.new(back_v)
        bmesh.ops.triangulate(tmp, faces=[f for f in tmp.faces if len(f.verts) > 4])
        head._merge(tmp, mat)

    add_frill_fan(mat_hide, rx=0.80, rz_top=0.72, rz_bot=0.38, half_thick=0.10)
    add_frill_fan(mat_frill_paint, rx=0.64, rz_top=0.56, rz_bot=0.26, half_thick=0.115)
    # Dark slate reinforced brow bar across frill base
    head.add_box(mat_ridge, (1.16, 0.24, 0.20), (0.0, -1.46, 1.66), (0.30, 0.0, 0.0))

    # Scalloped ivory epoccipital hornlets radiating cleanly right out of the curved frill rim!
    num_studs = 11
    for i in range(num_studs):
        t = i / (num_studs - 1)
        ang = math.radians(-105.0 + t * 210.0)
        rx_edge = 0.78
        rz_edge = 0.70
        p_base = frill_pt(math.sin(ang) * (rx_edge - 0.03), 0.0, math.cos(ang) * (rz_edge - 0.03))
        p_tip = frill_pt(math.sin(ang) * (rx_edge + 0.16), -0.02, math.cos(ang) * (rz_edge + 0.16))
        head.add_taper(mat_horn, p_base, p_tip, 0.068, 0.016, segments=5)

    # Heavy blocky skull & hooked herbivore beak facing -Y
    head.add_box(mat_hide, (0.64, 0.64, 0.52), (0.0, -1.72, 1.44), (0.14, 0.0, 0.0))
    head.add_taper(mat_hide, (0.0, -1.98, 1.38), (0.0, -2.38, 1.24), 0.28, 0.15, segments=7, scale_x=0.88)
    # Hard curved beak tip
    head.add_taper(mat_ridge, (0.0, -2.32, 1.25), (0.0, -2.52, 1.12), 0.15, 0.07, segments=6, scale_x=0.80)
    # Lower jaw
    head.add_taper(mat_belly, (0.0, -1.86, 1.16), (0.0, -2.34, 1.11), 0.21, 0.11, segments=6, scale_x=0.85)

    # 2 LONG DRAMATIC CURVED BROW HORNS (sweeping forward toward -Y and slightly up!)
    for sx in (-1.0, 1.0):
        p0 = (sx * 0.25, -1.70, 1.66)
        p1 = (sx * 0.38, -2.26, 1.78)
        p2 = (sx * 0.42, -2.84, 1.98)
        head.add_taper(mat_horn, p0, p1, 0.115, 0.075, segments=7)
        head.add_taper(mat_horn, p1, p2, 0.075, 0.016, segments=7)
        # Fierce amber eyes tucked beneath armored brow ridge
        head.add_blob(mat_eye, (sx * 0.33, -1.80, 1.50), (0.036, 0.048, 0.042), subdivisions=1)

    # 1 STOUT NASAL HORN on snout tip
    head.add_taper(mat_horn, (0.0, -2.24, 1.36), (0.0, -2.42, 1.72), 0.095, 0.018, segments=6)
    head.finish(bpy)

    # --- Dino_Tail (thick tapering armored tail extending +Y) ---
    tail = PartBuilder("Dino_Tail", (0.0, 1.12, 1.34))
    tail_pts = [
        ((0.0, 1.10, 1.34), 0.36),
        ((0.0, 1.68, 1.24), 0.24),
        ((0.0, 2.24, 1.12), 0.15),
        ((0.0, 2.74, 1.04), 0.07),
        ((0.0, 3.04, 1.00), 0.025),
    ]
    for i in range(len(tail_pts) - 1):
        p0, r0 = tail_pts[i]
        p1, r1 = tail_pts[i + 1]
        tail.add_taper(mat_hide, p0, p1, r0, r1, segments=7)
    tail.add_taper(mat_ridge, (0.0, 1.18, 1.66), (0.0, 2.38, 1.24), 0.11, 0.035, segments=6, scale_x=0.65)
    tail.finish(bpy)

    # --- 4 Stout Pillar Legs (Dino_LegL & Dino_LegR each group a side or hind/front so walk animation works cleanly!) ---
    # Front-left + Hind-left vs Front-right + Hind-right? Better: Dino_LegL (hind-left + front-right diagonal pair) OR
    # keep all 4 distinct: Dino_LegL (hind-left), Dino_LegR (hind-right), Dino_FrontLegL, Dino_FrontLegR!
    quad_legs = [
        ("Dino_FrontLegL", -0.54, -0.66, 1.12, 0.22, 0.16),
        ("Dino_FrontLegR", 0.54, -0.66, 1.12, 0.22, 0.16),
        ("Dino_LegL", -0.56, 0.62, 1.24, 0.26, 0.17),
        ("Dino_LegR", 0.56, 0.62, 1.24, 0.26, 0.17),
    ]
    for lname, lx, ly, hip_z, r_top, r_bot in quad_legs:
        leg = PartBuilder(lname, (lx, ly, hip_z))
        # Upper stout pillar
        leg.add_taper(mat_hide, (lx, ly, hip_z), (lx * 1.04, ly + 0.04, 0.52), r_top, r_bot * 1.08, segments=8)
        # Lower pillar
        leg.add_taper(mat_hide, (lx * 1.04, ly + 0.04, 0.52), (lx, ly, 0.14), r_bot * 1.05, r_bot, segments=8)
        # Broad elephantine foot pad + ivory hoof toes flush at z=0
        leg.add_taper(mat_ridge, (lx, ly, 0.14), (lx, ly, 0.0), r_bot * 1.08, r_bot * 1.18, segments=8)
        for tx_off in (-0.09, 0.0, 0.09):
            leg.add_box(mat_horn, (0.068, 0.09, 0.075), (lx + tx_off, ly - r_bot * 1.05, 0.0375))
        leg.finish(bpy)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "parasaur")
    if variant == "parasaur":
        build_parasaur(bpy)
    elif variant == "trike":
        build_trike(bpy)
    else:
        raise ValueError(f"Unknown dinos_herbivores variant: {variant!r}")
