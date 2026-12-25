"""Procedural Blender generators for small ARK dinosaurs.

Variants (via params["variant"]):
  - "dodo"        : Plump slate-teal feathered Dodo with hooked amber beak & orange webbed feet
  - "dilophosaur" : Agile emerald-teal Dilophosaur with twin crimson head crests & flared neck frill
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
        """Loft an octagonal/polygonal body along Y: sections = [(y, cz, rx, rz), ...]."""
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
# 1. DODO (pivot: bottom-center, targetHeight: 0.92, maxTri: 1400, maxMat: 5)
# ---------------------------------------------------------------------------
def build_dodo(bpy: Any) -> None:
    """Plump iconic ARK Dodo facing -Y with hooked amber beak, stubby wings & webbed feet."""
    mat_body = make_material(bpy, "DodoFeathers", "#4A6B78", roughness=0.78)
    mat_belly = make_material(bpy, "DodoBellyCream", "#D9D2BE", roughness=0.80)
    mat_beak = make_material(bpy, "DodoBeakAmber", "#E8B838", roughness=0.45)
    mat_feet = make_material(bpy, "DodoFeetOrange", "#DF7E2A", roughness=0.68)
    mat_eye = make_material(bpy, "DodoEyeDark", "#1A1E24", roughness=0.18)

    # --- Dino_Body ---
    body = PartBuilder("Dino_Body", (0.0, 0.0, 0.44))
    # Plump pear-shaped bird torso (chest at -Y, rump high at +Y)
    body.add_loft(
        mat_body,
        [
            (-0.28, 0.46, 0.14, 0.15),
            (-0.18, 0.44, 0.22, 0.21),
            (0.02, 0.43, 0.26, 0.24),
            (0.22, 0.46, 0.23, 0.22),
            (0.35, 0.50, 0.14, 0.14),
        ],
        OCT_PROFILE,
    )
    # Soft cream belly & breast patch hugging underside
    body.add_blob(mat_belly, (0.0, -0.05, 0.34), (0.21, 0.25, 0.16), subdivisions=1)
    body.add_blob(mat_belly, (0.0, -0.22, 0.43), (0.15, 0.12, 0.14), subdivisions=1)

    # Stubby flightless folded wings on flanks
    for sx in (-1.0, 1.0):
        body.add_box(
            mat_body,
            (0.075, 0.26, 0.17),
            (sx * 0.255, 0.03, 0.46),
            (-0.14, sx * 0.16, sx * -0.10),
        )
        # Wing feather tips in cream accent
        body.add_box(
            mat_belly,
            (0.055, 0.12, 0.11),
            (sx * 0.25, 0.16, 0.45),
            (-0.18, sx * 0.16, sx * -0.08),
        )
    body.finish(bpy)

    # --- Dino_Head (pivot at neck base) ---
    head = PartBuilder("Dino_Head", (0.0, -0.22, 0.54))
    # Thick S-curved neck
    head.add_taper(mat_body, (0.0, -0.22, 0.52), (0.0, -0.29, 0.72), 0.125, 0.095, segments=8)
    head.add_taper(mat_belly, (0.0, -0.26, 0.52), (0.0, -0.32, 0.69), 0.09, 0.068, segments=7)
    # Chunky rounded head
    head.add_blob(mat_body, (0.0, -0.32, 0.78), (0.125, 0.135, 0.125), subdivisions=1)
    # Little head tuft feathers
    head.add_box(mat_belly, (0.04, 0.10, 0.05), (0.0, -0.26, 0.89), (0.45, 0.0, 0.0))

    # Oversized iconic hooked yellow-amber Dodo beak pointing -Y
    head.add_taper(
        mat_beak,
        (0.0, -0.41, 0.78),
        (0.0, -0.60, 0.75),
        0.072,
        0.056,
        segments=7,
        scale_x=0.82,
    )
    # Bulbous hooked tip curving downward
    head.add_taper(
        mat_beak,
        (0.0, -0.58, 0.75),
        (0.0, -0.66, 0.67),
        0.058,
        0.018,
        segments=7,
        scale_x=0.78,
    )
    # Lower jaw mandible
    head.add_taper(
        mat_beak,
        (0.0, -0.41, 0.73),
        (0.0, -0.59, 0.71),
        0.052,
        0.032,
        segments=6,
        scale_x=0.80,
    )
    # Prominent bright yellow eye rings + dark glossy pupils
    for sx in (-1.0, 1.0):
        head.add_blob(mat_beak, (sx * 0.112, -0.37, 0.81), (0.028, 0.034, 0.034), subdivisions=1)
        head.add_blob(mat_eye, (sx * 0.128, -0.38, 0.81), (0.018, 0.022, 0.022), subdivisions=1)
    head.finish(bpy)

    # --- Dino_Tail (fluffy cream & slate plume tuft at rump) ---
    tail = PartBuilder("Dino_Tail", (0.0, 0.34, 0.52))
    tail.add_blob(mat_belly, (0.0, 0.40, 0.56), (0.11, 0.10, 0.11), subdivisions=1)
    for angle, dx, dz in ((-0.32, -0.05, 0.04), (0.0, 0.0, 0.07), (0.32, 0.05, 0.04)):
        tail.add_box(
            mat_belly,
            (0.055, 0.13, 0.065),
            (dx, 0.44, 0.56 + dz),
            (0.55, 0.0, angle),
        )
    tail.finish(bpy)

    # --- Dino_LegL / Dino_LegR (sturdy orange legs + webbed 3-toe feet flush on z=0) ---
    for name, sx in (("Dino_LegL", -1.0), ("Dino_LegR", 1.0)):
        leg = PartBuilder(name, (sx * 0.12, 0.02, 0.28))
        # Feathered upper drumstick
        leg.add_taper(mat_body, (sx * 0.12, 0.02, 0.30), (sx * 0.12, 0.04, 0.19), 0.075, 0.048, segments=7)
        # Orange lower shank
        leg.add_taper(mat_feet, (sx * 0.12, 0.04, 0.20), (sx * 0.12, 0.01, 0.03), 0.036, 0.032, segments=6)
        # Flat sole pad flush at z=0
        leg.add_box(mat_feet, (0.11, 0.09, 0.032), (sx * 0.12, -0.01, 0.016))
        # 3 forward toes + 1 rear spur resting flat on z=0
        for toe_yaw, toe_len in ((-0.36, 0.13), (0.0, 0.15), (0.36, 0.13)):
            tx = sx * 0.12 + math.sin(toe_yaw) * (toe_len * 0.55)
            ty = -0.03 - math.cos(toe_yaw) * (toe_len * 0.55)
            leg.add_box(mat_feet, (0.036, toe_len, 0.028), (tx, ty, 0.014), (0.0, 0.0, -toe_yaw))
        leg.add_box(mat_feet, (0.032, 0.07, 0.026), (sx * 0.12, 0.055, 0.013))
        leg.finish(bpy)


# ---------------------------------------------------------------------------
# 2. DILOPHOSAUR (pivot: bottom-center, targetHeight: 1.38, maxTri: 1800, maxMat: 6)
# ---------------------------------------------------------------------------
def build_dilophosaur(bpy: Any) -> None:
    """Agile emerald-teal ARK Dilophosaur facing -Y with twin red crests & flared neck frill."""
    mat_hide = make_material(bpy, "DiloHideEmerald", "#2F6E54", roughness=0.72)
    mat_belly = make_material(bpy, "DiloBellyPale", "#B8C79B", roughness=0.76)
    mat_crest = make_material(bpy, "DiloCrestCrimson", "#D94B2B", roughness=0.58)
    mat_frill = make_material(bpy, "DiloFrillLime", "#B6E83A", roughness=0.54)
    mat_teeth = make_material(bpy, "DiloTeethIvory", "#F0E7CC", roughness=0.40)
    mat_eye = make_material(bpy, "DiloEyeAmber", "#FFB822", roughness=0.22, emission_hex="#FFB822", emission_strength=0.35)

    # --- Dino_Body ---
    body = PartBuilder("Dino_Body", (0.0, 0.0, 0.72))
    # Lean horizontal-tilted theropod torso
    body.add_loft(
        mat_hide,
        [
            (-0.46, 0.80, 0.14, 0.14),
            (-0.24, 0.77, 0.21, 0.21),
            (0.05, 0.75, 0.23, 0.22),
            (0.32, 0.74, 0.20, 0.19),
            (0.50, 0.73, 0.13, 0.13),
        ],
        OCT_PROFILE,
    )
    # Pale belly keel tucked cleanly along torso underside
    body.add_taper(mat_belly, (0.0, -0.34, 0.69), (0.0, 0.22, 0.65), 0.11, 0.08, segments=7, scale_x=0.88)
    # Dorsal dark-reddish ridge spines down back
    for sy in (-0.28, -0.10, 0.08, 0.26, 0.42):
        body.add_box(mat_crest, (0.045, 0.10, 0.08), (0.0, sy, 0.96 - sy * 0.08), (0.28, 0.0, 0.0))

    # Slender clawed forelimbs tucked at chest
    for sx in (-1.0, 1.0):
        body.add_taper(mat_hide, (sx * 0.17, -0.34, 0.72), (sx * 0.22, -0.44, 0.56), 0.055, 0.036, segments=6)
        body.add_taper(mat_hide, (sx * 0.22, -0.44, 0.56), (sx * 0.20, -0.56, 0.54), 0.036, 0.026, segments=6)
        for ci in (-0.022, 0.0, 0.022):
            body.add_taper(
                mat_teeth,
                (sx * 0.20 + ci, -0.56, 0.54),
                (sx * 0.20 + ci, -0.63, 0.49),
                0.012,
                0.003,
                segments=4,
            )
    body.finish(bpy)

    # --- Dino_Head (with iconic twin crimson head crests + dramatic flared ribbed neck frill!) ---
    head = PartBuilder("Dino_Head", (0.0, -0.42, 0.84))
    # Graceful S-curved neck rising forward
    head.add_taper(mat_hide, (0.0, -0.42, 0.82), (0.0, -0.56, 1.02), 0.125, 0.095, segments=7)
    head.add_taper(mat_hide, (0.0, -0.56, 1.02), (0.0, -0.68, 1.15), 0.095, 0.082, segments=7)

    # Flared ribbed neck frill behind skull (iconic ARK Dilophosaur silhouette!)
    # Built as solid thick fan-like radiating lobes around neck at y=-0.62, z=1.10
    frill_center = Vector((0.0, -0.60, 1.08))
    for side in (-1.0, 1.0):
        # 5 radiating solid membrane petals + crimson spine ribs on each side
        for k in range(5):
            ang = math.radians(-58.0 + k * 29.0)  # fan from lower-side up to top-side
            rad_len = 0.28 + 0.05 * math.cos(ang * 1.4)
            dx = side * math.cos(ang) * rad_len
            dz = math.sin(ang) * rad_len
            tip = (frill_center.x + dx, frill_center.y - 0.04, frill_center.z + dz)
            mid = (frill_center.x + dx * 0.55, frill_center.y - 0.02, frill_center.z + dz * 0.55)
            # Thick solid lime-yellow membrane petal
            head.add_box(
                mat_frill,
                (rad_len * 0.88, 0.032, 0.11),
                mid,
                (0.0, -side * ang, side * -0.14),
            )
            # Crimson rib spine framing the petal
            head.add_taper(mat_crest, (frill_center.x + side * 0.05, frill_center.y, frill_center.z), tip, 0.022, 0.010, segments=5)

    # Narrow predatory skull & gaping toothy jaws facing -Y
    head.add_box(mat_hide, (0.17, 0.24, 0.16), (0.0, -0.76, 1.16))
    # Upper snout
    head.add_taper(mat_hide, (0.0, -0.84, 1.17), (0.0, -1.08, 1.13), 0.088, 0.048, segments=6, scale_x=0.82)
    # Lower jaw slightly open in a hiss
    head.add_taper(mat_hide, (0.0, -0.80, 1.09), (0.0, -1.04, 1.03), 0.070, 0.036, segments=6, scale_x=0.78)
    # Sharp ivory teeth along upper & lower jaw
    for sx in (-1.0, 1.0):
        for ty in (-0.88, -0.94, -1.00):
            head.add_taper(mat_teeth, (sx * 0.042, ty, 1.13), (sx * 0.042, ty - 0.01, 1.08), 0.011, 0.002, segments=4)
            head.add_taper(mat_teeth, (sx * 0.036, ty + 0.02, 1.06), (sx * 0.036, ty + 0.01, 1.10), 0.010, 0.002, segments=4)

    # Twin semicircular crimson-orange head crests (distinctive double ridge!)
    for sx in (-1.0, 1.0):
        head.add_box(
            mat_crest,
            (0.028, 0.22, 0.12),
            (sx * 0.046, -0.87, 1.27),
            (0.18, sx * -0.12, 0.0),
        )
        head.add_box(
            mat_crest,
            (0.026, 0.14, 0.09),
            (sx * 0.044, -0.97, 1.24),
            (0.36, sx * -0.12, 0.0),
        )
        # Glowing fierce amber eyes
        head.add_blob(mat_eye, (sx * 0.086, -0.80, 1.19), (0.020, 0.026, 0.024), subdivisions=1)
    head.finish(bpy)

    # --- Dino_Tail (long counterbalancing whip tail extending +Y) ---
    tail = PartBuilder("Dino_Tail", (0.0, 0.48, 0.74))
    tail_pts = [
        ((0.0, 0.46, 0.74), 0.135),
        ((0.0, 0.84, 0.76), 0.095),
        ((0.0, 1.24, 0.80), 0.064),
        ((0.0, 1.62, 0.85), 0.038),
        ((0.0, 1.94, 0.88), 0.014),
    ]
    for i in range(len(tail_pts) - 1):
        p0, r0 = tail_pts[i]
        p1, r1 = tail_pts[i + 1]
        tail.add_taper(mat_hide, p0, p1, r0, r1, segments=7)
    tail.finish(bpy)

    # --- Dino_LegL / Dino_LegR (digitigrade running legs flush on z=0) ---
    for name, sx in (("Dino_LegL", -1.0), ("Dino_LegR", 1.0)):
        leg = PartBuilder(name, (sx * 0.19, 0.08, 0.68))
        # Muscular thigh
        leg.add_taper(mat_hide, (sx * 0.19, 0.08, 0.69), (sx * 0.21, -0.04, 0.42), 0.125, 0.075, segments=7, scale_x=0.80)
        # Calf back to ankle
        leg.add_taper(mat_hide, (sx * 0.21, -0.04, 0.42), (sx * 0.20, 0.10, 0.22), 0.072, 0.044, segments=6)
        # Metatarsus down to foot
        leg.add_taper(mat_hide, (sx * 0.20, 0.10, 0.22), (sx * 0.20, 0.02, 0.04), 0.042, 0.038, segments=6)
        # 3 clawed toes resting flat on z=0
        leg.add_box(mat_hide, (0.11, 0.10, 0.04), (sx * 0.20, 0.01, 0.02))
        for yaw, tlen in ((-0.32, 0.16), (0.0, 0.19), (0.32, 0.16)):
            tx = sx * 0.20 + math.sin(yaw) * (tlen * 0.55)
            ty = -0.03 - math.cos(yaw) * (tlen * 0.55)
            leg.add_box(mat_hide, (0.034, tlen, 0.034), (tx, ty, 0.017), (0.0, 0.0, -yaw))
            cx = sx * 0.20 + math.sin(yaw) * (tlen + 0.025)
            cy = -0.03 - math.cos(yaw) * (tlen + 0.025)
            leg.add_taper(mat_teeth, (tx, ty - 0.04, 0.020), (cx, cy, 0.008), 0.014, 0.004, segments=4)
        leg.finish(bpy)


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    variant = (params or {}).get("variant", "dodo")
    if variant == "dodo":
        build_dodo(bpy)
    elif variant == "dilophosaur":
        build_dilophosaur(bpy)
    else:
        raise ValueError(f"Unknown dinos_small variant: {variant!r}")
