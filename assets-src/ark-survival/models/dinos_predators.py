"""Procedural Blender generators for apex ARK predators.

Variants (via params["variant"]):
  - "raptor" : Sleek horizontal sprinting theropod with sunset-orange feathers & curved sickle claws
  - "trex"   : Towering moss-olive Apex T-Rex with massive blocky jaw, ivory teeth & dorsal osteoderms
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
    roughness: float = 0.72,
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
        if emission_hex is not None and emission_strength > 0.0:
            er, eg, eb = hex_color(emission_hex)
            if "Emission Color" in bsdf.inputs:
                bsdf.inputs["Emission Color"].default_value = (er, eg, eb, 1.0)
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emission_strength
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
    (-0.48, 1.0),
    (0.48, 1.0),
    (1.0, 0.45),
    (1.0, -0.45),
    (0.50, -1.0),
    (-0.50, -1.0),
    (-1.0, -0.45),
    (-1.0, 0.45),
]


# ---------------------------------------------------------------------------
# 1. RAPTOR (pivot: bottom-center, targetHeight: 1.85, maxTri: 2200, maxMat: 6)
# ---------------------------------------------------------------------------
def build_raptor(bpy: Any) -> None:
    """Sleek horizontal ARK Utahraptor facing -Y with sunset-orange feathers & sickle claws."""
    mat_body = make_material(bpy, "RaptorHideCrimson", "#7C3644", roughness=0.66)
    mat_belly = make_material(bpy, "RaptorBellySand", "#D2BA9F", roughness=0.74)
    mat_feather = make_material(bpy, "RaptorFeatherOrange", "#FA922E", roughness=0.58)
    mat_stripe = make_material(bpy, "RaptorSlateStripe", "#3A3D4A", roughness=0.68)
    mat_claw = make_material(bpy, "RaptorClawIvory", "#F2E8CC", roughness=0.38)
    mat_eye = make_material(bpy, "RaptorEyeGold", "#FFCC22", roughness=0.18, emission_hex="#FFCC22", emission_strength=0.45)

    # --- Dino_Body ---
    body = PartBuilder("Dino_Body", (0.0, 0.0, 1.08))
    # Lean horizontal sprinter torso
    body.add_loft(
        mat_body,
        [
            (-0.72, 1.18, 0.19, 0.21),
            (-0.36, 1.14, 0.28, 0.29),
            (0.08, 1.12, 0.30, 0.30),
            (0.46, 1.12, 0.26, 0.26),
            (0.74, 1.11, 0.18, 0.18),
        ],
        OCT_PROFILE,
    )
    # Sand underbelly tucked smoothly along torso underside
    body.add_taper(mat_belly, (0.0, -0.54, 1.01), (0.0, 0.36, 0.99), 0.16, 0.11, segments=7, scale_x=0.88)
    # Sleek flush contoured dorsal tiger-stripe saddle ridges hugging the back profile
    body.add_loft(
        mat_stripe,
        [
            (-0.58, 1.38, 0.12, 0.032),
            (-0.22, 1.42, 0.17, 0.038),
            (0.14, 1.41, 0.17, 0.036),
            (0.50, 1.37, 0.13, 0.030),
        ],
        OCT_PROFILE,
    )
    for sy, rx_s, sz_s in ((-0.32, 0.25, 1.32), (0.04, 0.27, 1.31), (0.38, 0.24, 1.29)):
        for sx in (-1.0, 1.0):
            body.add_taper(
                mat_stripe,
                (sx * 0.10, sy - 0.04, sz_s + 0.08),
                (sx * rx_s, sy + 0.06, sz_s - 0.05),
                0.038,
                0.022,
                segments=5,
            )

    # Feathered grasping forelimbs with long curved claws
    for sx in (-1.0, 1.0):
        body.add_taper(mat_body, (sx * 0.24, -0.52, 1.04), (sx * 0.30, -0.66, 0.78), 0.075, 0.052, segments=6)
        body.add_taper(mat_body, (sx * 0.30, -0.66, 0.78), (sx * 0.27, -0.88, 0.80), 0.052, 0.038, segments=6)
        # Sunset-orange arm plumage
        for k in range(3):
            fy = -0.70 - k * 0.07
            body.add_box(
                mat_feather,
                (0.036, 0.13, 0.075),
                (sx * 0.31, fy, 0.74),
                (0.28, sx * 0.15, 0.0),
            )
        # 3 long raptor hand claws
        for ci in (-0.028, 0.0, 0.028):
            body.add_taper(
                mat_claw,
                (sx * 0.27 + ci, -0.88, 0.80),
                (sx * 0.27 + ci, -0.99, 0.71),
                0.016,
                0.004,
                segments=4,
            )
    body.finish(bpy)

    # --- Dino_Head (lean toothy snout + vibrant swept sunset-orange head plume!) ---
    head = PartBuilder("Dino_Head", (0.0, -0.68, 1.24))
    # Muscular S-curve neck
    head.add_taper(mat_body, (0.0, -0.66, 1.22), (0.0, -0.88, 1.44), 0.17, 0.135, segments=7, scale_x=0.82)
    head.add_taper(mat_body, (0.0, -0.88, 1.44), (0.0, -1.04, 1.56), 0.135, 0.125, segments=7, scale_x=0.84)
    # Cranium
    head.add_box(mat_body, (0.24, 0.32, 0.24), (0.0, -1.16, 1.57))
    # Lean predatory upper snout
    head.add_taper(mat_body, (0.0, -1.28, 1.59), (0.0, -1.66, 1.52), 0.125, 0.068, segments=7, scale_x=0.80)
    # Slightly open lower jaw
    head.add_taper(mat_body, (0.0, -1.22, 1.46), (0.0, -1.60, 1.39), 0.098, 0.052, segments=6, scale_x=0.78)
    # Sharp ivory teeth along upper & lower jaw
    for sx in (-1.0, 1.0):
        for ty in (-1.34, -1.43, -1.52, -1.60):
            head.add_taper(mat_claw, (sx * 0.064, ty, 1.53), (sx * 0.064, ty - 0.01, 1.46), 0.014, 0.003, segments=4)
            head.add_taper(mat_claw, (sx * 0.054, ty + 0.03, 1.44), (sx * 0.054, ty + 0.02, 1.49), 0.012, 0.003, segments=4)

    # Iconic ARK swept-back sunset-orange head & nape feather crest!
    for k in range(5):
        fy = -1.08 + k * 0.09
        fz = 1.72 - k * 0.04
        flen = 0.26 - k * 0.02
        head.add_box(mat_feather, (0.075, flen, 0.11), (0.0, fy, fz), (0.48, 0.0, 0.0))
        if k < 3:
            for sx in (-1.0, 1.0):
                head.add_box(
                    mat_feather,
                    (0.055, flen * 0.85, 0.08),
                    (sx * 0.07, fy + 0.04, fz - 0.03),
                    (0.42, sx * -0.22, sx * 0.14),
                )

    # Fierce glowing golden eyes beneath brow ridge
    for sx in (-1.0, 1.0):
        head.add_box(mat_stripe, (0.05, 0.12, 0.04), (sx * 0.11, -1.24, 1.67))
        head.add_blob(mat_eye, (sx * 0.125, -1.23, 1.61), (0.024, 0.032, 0.030), subdivisions=1)
    head.finish(bpy)

    # --- Dino_Tail (stiff horizontal balance rod + wide vibrant sunset-orange tail fan plume!) ---
    tail = PartBuilder("Dino_Tail", (0.0, 0.72, 1.12))
    t_pts = [
        ((0.0, 0.70, 1.12), 0.185),
        ((0.0, 1.24, 1.14), 0.130),
        ((0.0, 1.80, 1.17), 0.088),
        ((0.0, 2.34, 1.20), 0.056),
        ((0.0, 2.78, 1.22), 0.024),
    ]
    for i in range(len(t_pts) - 1):
        p0, r0 = t_pts[i]
        p1, r1 = t_pts[i + 1]
        tail.add_taper(mat_body, p0, p1, r0, r1, segments=7)
    # Sleek flush dark dorsal stripe tapering cleanly along upper tail
    tail.add_taper(mat_stripe, (0.0, 0.78, 1.27), (0.0, 1.98, 1.26), 0.075, 0.025, segments=6, scale_x=0.72)
    # Wide iconic sunset-orange feathered tail fan at tip
    for sx in (-1.0, 1.0):
        for k in range(4):
            fy = 2.02 + k * 0.21
            fw = 0.14 + (0.08 if k in (1, 2) else 0.0)
            tail.add_box(
                mat_feather,
                (fw, 0.28, 0.055),
                (sx * (fw * 0.55 + 0.02), fy, 1.21),
                (0.0, sx * 0.08, sx * -0.22),
            )
    tail.add_box(mat_feather, (0.14, 0.26, 0.06), (0.0, 2.86, 1.22))
    tail.finish(bpy)

    # --- Dino_LegL / Dino_LegR (powerful sprinter hind legs + iconic curved sickle claws!) ---
    for name, sx in (("Dino_LegL", -1.0), ("Dino_LegR", 1.0)):
        leg = PartBuilder(name, (sx * 0.27, 0.14, 1.02))
        # Muscular thigh
        leg.add_taper(mat_body, (sx * 0.27, 0.14, 1.04), (sx * 0.29, -0.05, 0.62), 0.19, 0.115, segments=8, scale_x=0.76)
        # Calf
        leg.add_taper(mat_body, (sx * 0.29, -0.05, 0.62), (sx * 0.28, 0.16, 0.34), 0.11, 0.066, segments=7)
        # Metatarsus
        leg.add_taper(mat_body, (sx * 0.28, 0.16, 0.34), (sx * 0.28, 0.04, 0.05), 0.064, 0.056, segments=7)
        # Foot pad flush on z=0
        leg.add_box(mat_body, (0.16, 0.15, 0.054), (sx * 0.28, 0.02, 0.027))
        # Outer weight-bearing toes flat on z=0
        for yaw, tlen in ((sx * 0.04, 0.24), (sx * 0.34, 0.20)):
            tx = sx * 0.28 + math.sin(yaw) * (tlen * 0.55)
            ty = -0.04 - math.cos(yaw) * (tlen * 0.55)
            leg.add_box(mat_body, (0.048, tlen, 0.046), (tx, ty, 0.023), (0.0, 0.0, -yaw))
            cx = sx * 0.28 + math.sin(yaw) * (tlen + 0.04)
            cy = -0.04 - math.cos(yaw) * (tlen + 0.04)
            leg.add_taper(mat_claw, (tx, ty - 0.06, 0.028), (cx, cy, 0.010), 0.020, 0.005, segments=4)
        # ICONIC RAISED CURVED SICKLE CLAW on inner toe!
        inner_x = sx * 0.20
        leg.add_taper(mat_body, (inner_x, -0.02, 0.05), (inner_x, -0.11, 0.16), 0.032, 0.026, segments=5)
        leg.add_taper(mat_claw, (inner_x, -0.11, 0.16), (inner_x, -0.22, 0.22), 0.028, 0.018, segments=5)
        leg.add_taper(mat_claw, (inner_x, -0.22, 0.22), (inner_x, -0.27, 0.10), 0.018, 0.004, segments=5)
        leg.finish(bpy)


# ---------------------------------------------------------------------------
# 2. T-REX (pivot: bottom-center, targetHeight: 4.8, maxTri: 3400, maxMat: 6)
# ---------------------------------------------------------------------------
def build_trex(bpy: Any) -> None:
    """Towering ARK Apex T-Rex facing -Y (grounded in Steam Ref #01 & #08)."""
    mat_hide = make_material(bpy, "RexHideMossOlive", "#3D5630", roughness=0.68)
    mat_belly = make_material(bpy, "RexBellySage", "#7D8B62", roughness=0.72)
    mat_plates = make_material(bpy, "RexOsteodermsTan", "#8A775E", roughness=0.66)
    mat_teeth = make_material(bpy, "RexTeethIvory", "#E6DCB8", roughness=0.40)
    mat_mouth = make_material(bpy, "RexMouthCrimson", "#7C2E28", roughness=0.54)
    mat_eye = make_material(bpy, "RexEyeFieryAmber", "#FFA628", roughness=0.18, emission_hex="#FFA628", emission_strength=0.70)

    # --- Dino_Body (massive muscular barrel torso + dorsal tan osteoderms + tiny 2-finger arms) ---
    body = PartBuilder("Dino_Body", (0.0, 0.0, 2.75))
    body.add_loft(
        mat_hide,
        [
            (-1.90, 3.10, 0.56, 0.60),
            (-1.15, 2.96, 0.84, 0.90),
            (-0.15, 2.86, 0.94, 0.98),
            (0.85, 2.80, 0.86, 0.88),
            (1.55, 2.76, 0.60, 0.62),
        ],
        OCT_PROFILE,
    )
    # Lighter underbelly keel
    body.add_loft(
        mat_belly,
        [
            (-1.60, 2.55, 0.44, 0.24),
            (-0.65, 2.08, 0.66, 0.30),
            (0.35, 2.05, 0.64, 0.28),
            (1.25, 2.28, 0.44, 0.22),
        ],
        OCT_PROFILE,
    )
    # Iconic ARK tan dorsal & lateral osteoderm ridges hugging back & hips smoothly
    for idx, sy in enumerate((-1.52, -1.08, -0.62, -0.16, 0.30, 0.76, 1.20)):
        sz = 3.80 - idx * 0.055
        body.add_blob(
            mat_plates,
            (0.0, sy, sz),
            (0.20, 0.22, 0.11),
            rot=(0.14, 0.0, 0.0),
            subdivisions=1,
        )
        if 1 <= idx <= 5:
            for sx in (-1.0, 1.0):
                body.add_blob(
                    mat_plates,
                    (sx * (0.72 if idx <= 3 else 0.60), sy + 0.06, sz - 0.36),
                    (0.11, 0.18, 0.10),
                    subdivisions=1,
                )

    # Iconic tiny muscular 2-finger T-Rex arms tucked under massive chest
    for sx in (-1.0, 1.0):
        body.add_taper(mat_hide, (sx * 0.64, -1.52, 2.54), (sx * 0.72, -1.78, 2.12), 0.16, 0.11, segments=6)
        body.add_taper(mat_hide, (sx * 0.72, -1.78, 2.12), (sx * 0.66, -2.06, 2.04), 0.105, 0.075, segments=6)
        for ci in (-0.04, 0.04):
            body.add_taper(
                mat_teeth,
                (sx * 0.66 + ci, -2.06, 2.04),
                (sx * 0.66 + ci, -2.20, 1.94),
                0.032,
                0.008,
                segments=4,
            )
    body.finish(bpy)

    # --- Dino_Head (colossal square-jawed skull, gaping maw, rows of ivory fangs, fiery amber eyes) ---
    head = PartBuilder("Dino_Head", (0.0, -1.75, 3.22))
    # Thick powerful bull-neck rising into towering apex skull
    head.add_taper(mat_hide, (0.0, -1.70, 3.16), (0.0, -2.35, 3.64), 0.62, 0.52, segments=8, scale_x=0.88)
    # Neck osteoderm ridge
    for k in range(3):
        head.add_box(mat_plates, (0.28, 0.24, 0.18), (0.0, -1.85 - k * 0.28, 3.74 + k * 0.18), (-0.30, 0.0, 0.0))

    # Massive blocky cranium
    head.add_box(mat_hide, (0.94, 0.96, 0.88), (0.0, -2.76, 3.86))
    # Prominent armored brow horns / supraorbital crests
    for sx in (-1.0, 1.0):
        head.add_box(mat_plates, (0.20, 0.48, 0.20), (sx * 0.42, -2.86, 4.30), (0.12, sx * -0.18, 0.0))
        # Fiery amber eyes set deep under brow
        head.add_blob(mat_eye, (sx * 0.47, -2.92, 4.04), (0.075, 0.10, 0.09), subdivisions=1)

    # Broad deep upper snout facing -Y
    head.add_loft(
        mat_hide,
        [
            (-3.12, 3.92, 0.44, 0.40),
            (-3.65, 3.88, 0.36, 0.36),
            (-4.15, 3.80, 0.28, 0.30),
            (-4.38, 3.74, 0.22, 0.22),
        ],
        OCT_PROFILE,
    )
    # Nose ridge tan scutes
    head.add_box(mat_plates, (0.22, 0.86, 0.12), (0.0, -3.66, 4.24), (0.10, 0.0, 0.0))

    # Dark crimson inner mouth / palate & tongue
    head.add_box(mat_mouth, (0.52, 1.05, 0.18), (0.0, -3.52, 3.48), (0.12, 0.0, 0.0))

    # Heavy roaring lower jaw angled open ~18°
    head.add_loft(
        mat_hide,
        [
            (-2.85, 3.32, 0.40, 0.24),
            (-3.45, 3.16, 0.31, 0.20),
            (-3.98, 2.98, 0.23, 0.16),
            (-4.24, 2.92, 0.17, 0.12),
        ],
        OCT_PROFILE,
    )
    # Pale throat under-jaw
    head.add_taper(mat_belly, (0.0, -2.30, 3.12), (0.0, -3.50, 2.98), 0.36, 0.20, segments=6, scale_x=0.82)

    # Iconic formidable rows of banana-sized ivory teeth (upper & lower!)
    for sx in (-1.0, 1.0):
        for i, ty in enumerate((-3.24, -3.44, -3.64, -3.84, -4.04, -4.22)):
            w_off = 0.35 - i * 0.032
            # Upper fangs pointing down
            head.add_taper(
                mat_teeth,
                (sx * w_off, ty, 3.56 - i * 0.02),
                (sx * w_off, ty - 0.02, 3.30 - i * 0.015),
                0.048,
                0.010,
                segments=4,
            )
            # Lower fangs pointing up
            head.add_taper(
                mat_teeth,
                (sx * (w_off * 0.86), ty + 0.08, 3.32 - i * 0.06),
                (sx * (w_off * 0.86), ty + 0.06, 3.52 - i * 0.05),
                0.040,
                0.008,
                segments=4,
            )
    head.finish(bpy)

    # --- Dino_Tail (colossal muscular horizontal counterweight tail extending +Y) ---
    tail = PartBuilder("Dino_Tail", (0.0, 1.50, 2.78))
    t_pts = [
        ((0.0, 1.48, 2.78), 0.62),
        ((0.0, 2.65, 2.86), 0.46),
        ((0.0, 3.85, 2.92), 0.32),
        ((0.0, 5.05, 2.98), 0.20),
        ((0.0, 6.15, 3.04), 0.11),
        ((0.0, 6.95, 3.08), 0.04),
    ]
    for i in range(len(t_pts) - 1):
        p0, r0 = t_pts[i]
        p1, r1 = t_pts[i + 1]
        tail.add_taper(mat_hide, p0, p1, r0, r1, segments=8, scale_x=0.84)
    # Tail dorsal osteoderms (low-profile tapered scutes)
    for sy, sz, sc in ((2.05, 3.30, 1.0), (2.75, 3.30, 0.85), (3.45, 3.24, 0.72), (4.20, 3.18, 0.56)):
        tail.add_blob(mat_plates, (0.0, sy, sz), (0.14 * sc, 0.20 * sc, 0.09 * sc), subdivisions=1)
    tail.finish(bpy)

    # --- Dino_LegL / Dino_LegR (massive muscular theropod thighs & 3-toed clawed feet flush on z=0) ---
    for name, sx in (("Dino_LegL", -1.0), ("Dino_LegR", 1.0)):
        leg = PartBuilder(name, (sx * 0.78, 0.34, 2.52))
        # Colossal muscular thigh
        leg.add_taper(mat_hide, (sx * 0.78, 0.34, 2.56), (sx * 0.84, -0.06, 1.48), 0.62, 0.36, segments=8, scale_x=0.78)
        # Calf sweeping back to ankle
        leg.add_taper(mat_hide, (sx * 0.84, -0.06, 1.48), (sx * 0.82, 0.38, 0.78), 0.34, 0.21, segments=8)
        # Heavy metatarsus down to foot pad
        leg.add_taper(mat_hide, (sx * 0.82, 0.38, 0.78), (sx * 0.80, 0.14, 0.16), 0.21, 0.22, segments=7)
        # Broad foot pad flush at z=0
        leg.add_box(mat_hide, (0.54, 0.48, 0.18), (sx * 0.80, 0.10, 0.09))
        # 3 massive forward toes + dark ivory claws flush on z=0
        for yaw, tlen in ((-0.34, 0.64), (0.0, 0.78), (0.34, 0.64)):
            tx = sx * 0.80 + math.sin(yaw) * (tlen * 0.55)
            ty = -0.08 - math.cos(yaw) * (tlen * 0.55)
            leg.add_box(mat_hide, (0.16, tlen, 0.15), (tx, ty, 0.075), (0.0, 0.0, -yaw))
            cx = sx * 0.80 + math.sin(yaw) * (tlen + 0.15)
            cy = -0.08 - math.cos(yaw) * (tlen + 0.15)
            leg.add_taper(mat_teeth, (tx, ty - 0.16, 0.085), (cx, cy, 0.024), 0.065, 0.016, segments=5)
        # Rear dewclaw
        leg.add_box(mat_hide, (0.12, 0.24, 0.11), (sx * 0.80, 0.40, 0.16), (-0.30, 0.0, 0.0))
        leg.finish(bpy)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "raptor")
    if variant == "raptor":
        build_raptor(bpy)
    elif variant == "trex":
        build_trex(bpy)
    else:
        raise ValueError(f"Unknown dinos_predators variant: {variant!r}")
