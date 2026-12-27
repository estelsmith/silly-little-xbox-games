"""Procedural Blender generators for the 5 expanded ARK Island dinosaurs.

Variants (via params["variant"]):
  - "pteranodon" : Swept-crest coastal flyer with articulated Dino_WingL/R & WingFlap anim
  - "stego"      : Arched-spine Stegosaurus with twin diamond dorsal plates & 4-spike thagomizer
  - "anky"       : Wide armored Ankylosaurus carapace with lateral spikes & heavy bony tail club
  - "carno"      : Crimson bull-horned Carnotaurus with stout snout & articulated Dino_Jaw
  - "megalodon"  : Sleek slate-blue apex shark with tall dorsal fin, gill slits & articulated Dino_Jaw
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
    roughness: float = 0.70,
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


class PartBuilder:
    """Articulated dinosaur sub-part built as an Empty parent with welded single-material child meshes."""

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

    def add_extruded_poly_x(
        self,
        mat: Any,
        pts_yz: list[tuple[float, float]],
        cx: float,
        half_thick: float,
    ) -> None:
        """Extrude a 2D (y, z) polygon along X centered at cx with thickness 2*half_thick."""
        tmp = bmesh.new()
        left_v = [tmp.verts.new((cx - half_thick, py, pz)) for py, pz in pts_yz]
        right_v = [tmp.verts.new((cx + half_thick, py, pz)) for py, pz in pts_yz]
        n = len(pts_yz)
        for i in range(n):
            j = (i + 1) % n
            tmp.faces.new((left_v[i], left_v[j], right_v[j], right_v[i]))
        tmp.faces.new(list(reversed(left_v)))
        tmp.faces.new(right_v)
        bmesh.ops.triangulate(tmp, faces=[f for f in tmp.faces if len(f.verts) > 4])
        self._merge(tmp, mat)

    def add_wing_membrane(
        self,
        mat: Any,
        pts_xyz: list[tuple[float, float, float]],
        half_thick: float = 0.022,
    ) -> None:
        """Build a clean solid thin faceted wing panel from a 3D polygon outline."""
        tmp = bmesh.new()
        top_v = [tmp.verts.new((x, y, z + half_thick)) for x, y, z in pts_xyz]
        bot_v = [tmp.verts.new((x, y, z - half_thick)) for x, y, z in pts_xyz]
        n = len(pts_xyz)
        for i in range(n):
            j = (i + 1) % n
            tmp.faces.new((top_v[i], top_v[j], bot_v[j], bot_v[i]))
        tmp.faces.new(top_v)
        tmp.faces.new(list(reversed(bot_v)))
        bmesh.ops.triangulate(tmp, faces=[f for f in tmp.faces if len(f.verts) > 4])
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
            if len(mesh.polygons) > 0:
                mesh.polygons.foreach_set("use_smooth", [False] * len(mesh.polygons))
                mesh.update()
            child = bpy.data.objects.new(mesh_name, mesh)
            child.location = (0.0, 0.0, 0.0)
            child.parent = pivot_obj
            bpy.context.scene.collection.objects.link(child)
            child.data.materials.append(mat)
        self._bms.clear()
        return pivot_obj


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
# 1. PTERANODON (pivot: bottom-center, targetHeight: 1.45, maxTri: 1800)
# ---------------------------------------------------------------------------
def build_pteranodon(bpy: Any) -> None:
    """Iconic ARK Pteranodon facing -Y with swept head crest, Dino_WingL/R & WingFlap anim."""
    mat_hide = make_material(bpy, "PteraHideSlateTeal", "#4A6F76", roughness=0.66)
    mat_belly = make_material(bpy, "PteraBellySand", "#D8CCA8", roughness=0.72)
    mat_wing = make_material(bpy, "PteraWingMembrane", "#C28C4E", roughness=0.64)
    mat_crest = make_material(bpy, "PteraCrestCrimson", "#C84B32", roughness=0.56)
    mat_beak = make_material(bpy, "PteraBeakOchre", "#DFA83E", roughness=0.48)
    mat_eye = make_material(bpy, "PteraEyeAmber", "#FFBE2E", roughness=0.18, emission_hex="#FFBE2E", emission_strength=0.45)

    root = make_root_empty(bpy)

    # --- Dino_Body ---
    body = PartBuilder("Dino_Body", (0.0, 0.0, 0.82), parent=root)
    body.add_loft(
        mat_hide,
        [
            (-0.52, 0.90, 0.18, 0.18),
            (-0.18, 0.86, 0.28, 0.25),
            (0.24, 0.78, 0.24, 0.21),
            (0.62, 0.70, 0.14, 0.13),
            (0.84, 0.66, 0.06, 0.06),
        ],
        OCT_PROFILE,
    )
    body.add_taper(mat_belly, (0.0, -0.42, 0.76), (0.0, 0.45, 0.64), 0.18, 0.10, segments=7, scale_x=0.95)
    body_obj = body.finish(bpy)

    # --- Dino_Head (graceful neck + long spear beak + iconic rearward head crest!) ---
    head = PartBuilder("Dino_Head", (0.0, -0.48, 0.92), parent=root)
    head.add_taper(mat_hide, (0.0, -0.46, 0.90), (0.0, -0.78, 1.12), 0.14, 0.105, segments=7, scale_x=0.80)
    head.add_taper(mat_belly, (0.0, -0.48, 0.82), (0.0, -0.78, 1.04), 0.10, 0.075, segments=6, scale_x=0.75)
    # Narrow aerodynamic cranium
    head.add_box(mat_hide, (0.18, 0.30, 0.18), (0.0, -0.92, 1.15), (0.08, 0.0, 0.0))
    # Long spear-like toothless beak pointing -Y
    head.add_taper(mat_beak, (0.0, -1.04, 1.18), (0.0, -1.86, 1.09), 0.085, 0.012, segments=6, scale_x=0.62)
    head.add_taper(mat_beak, (0.0, -1.02, 1.10), (0.0, -1.78, 1.05), 0.065, 0.010, segments=6, scale_x=0.58)
    # Iconic swept-back crimson-and-ochre cranial crest blade!
    head.add_extruded_poly_x(
        mat_crest,
        [(-0.98, 1.24), (-0.62, 1.42), (-0.18, 1.54), (-0.42, 1.26), (-0.82, 1.16)],
        cx=0.0,
        half_thick=0.032,
    )
    head.add_taper(mat_beak, (0.0, -0.96, 1.24), (0.0, -0.22, 1.52), 0.042, 0.016, segments=5, scale_x=0.65)
    for sx in (-1.0, 1.0):
        head.add_blob(mat_eye, (sx * 0.095, -0.96, 1.19), (0.022, 0.030, 0.028), subdivisions=1)
    head_obj = head.finish(bpy)

    # --- Articulated Dino_WingL / Dino_WingR (wide soaring leathery wings!) ---
    wing_objs: dict[str, Any] = {}
    for wname, sx in (("Dino_WingL", -1.0), ("Dino_WingR", 1.0)):
        wpivot = (sx * 0.24, -0.24, 0.88)
        wing = PartBuilder(wname, wpivot, parent=root)
        # Muscular upper arm + wrist elbow + elongated 4th wing finger spar
        p_sh = (sx * 0.24, -0.24, 0.88)
        p_el = (sx * 0.84, -0.34, 0.96)
        p_wr = (sx * 1.48, -0.46, 1.04)
        p_mid = (sx * 2.15, -0.22, 0.98)
        p_tip = (sx * 2.72, 0.14, 0.86)
        wing.add_taper(mat_hide, p_sh, p_el, 0.088, 0.068, segments=6)
        wing.add_taper(mat_hide, p_el, p_wr, 0.068, 0.056, segments=6)
        wing.add_taper(mat_crest, p_wr, p_mid, 0.050, 0.034, segments=6)
        wing.add_taper(mat_crest, p_mid, p_tip, 0.034, 0.012, segments=5)
        # 3 small hooked wing-wrist perch claws pointing forward (-Y)
        for ci in (-0.03, 0.0, 0.03):
            wing.add_taper(
                mat_beak,
                (p_wr[0] + ci, p_wr[1] - 0.02, p_wr[2]),
                (p_wr[0] + ci, p_wr[1] - 0.14, p_wr[2] - 0.05),
                0.014,
                0.004,
                segments=4,
            )
        # Two-segment solid faceted leathery wing membrane stretching to flank
        inner_poly = [
            p_sh,
            p_el,
            p_wr,
            (sx * 1.25, 0.42, 0.82),
            (sx * 0.56, 0.56, 0.72),
            (sx * 0.20, 0.48, 0.72),
        ]
        outer_poly = [
            p_wr,
            p_mid,
            p_tip,
            (sx * 2.02, 0.36, 0.86),
            (sx * 1.25, 0.42, 0.82),
        ]
        if sx < 0:
            inner_poly = list(reversed(inner_poly))
            outer_poly = list(reversed(outer_poly))
        wing.add_wing_membrane(mat_wing, inner_poly, half_thick=0.020)
        wing.add_wing_membrane(mat_wing, outer_poly, half_thick=0.016)
        wing_objs[wname] = wing.finish(bpy)

    # --- Short rudder tail ---
    tail = PartBuilder("Dino_Tail", (0.0, 0.80, 0.66), parent=root)
    tail.add_taper(mat_hide, (0.0, 0.76, 0.66), (0.0, 1.12, 0.62), 0.075, 0.020, segments=6)
    tail.finish(bpy)

    # --- Dino_LegL / Dino_LegR (slender perched legs resting flush at z=0) ---
    for lname, sx in (("Dino_LegL", -1.0), ("Dino_LegR", 1.0)):
        leg = PartBuilder(lname, (sx * 0.16, 0.42, 0.64), parent=root)
        leg.add_taper(mat_hide, (sx * 0.16, 0.42, 0.64), (sx * 0.18, 0.32, 0.32), 0.072, 0.044, segments=6)
        leg.add_taper(mat_hide, (sx * 0.18, 0.32, 0.32), (sx * 0.18, 0.36, 0.04), 0.042, 0.032, segments=6)
        leg.add_box(mat_beak, (0.11, 0.18, 0.04), (sx * 0.18, 0.30, 0.02))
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
# 2. STEGO (pivot: bottom-center, targetHeight: 2.85, maxTri: 2200)
# ---------------------------------------------------------------------------
def build_stego(bpy: Any) -> None:
    """Iconic arched-back ARK Stegosaurus facing -Y with double dorsal plates & 4-spike thagomizer."""
    mat_hide = make_material(bpy, "StegoHideOlive", "#557448", roughness=0.70)
    mat_belly = make_material(bpy, "StegoBellyTan", "#C8BE96", roughness=0.74)
    mat_plate = make_material(bpy, "StegoPlateCrimson", "#B85334", roughness=0.58)
    mat_plate_trim = make_material(bpy, "StegoPlateOchre", "#DF9D3A", roughness=0.60)
    mat_spike = make_material(bpy, "StegoThagomizerIvory", "#EFE6CC", roughness=0.40)
    mat_hoof = make_material(bpy, "StegoHoofSlate", "#3C4044", roughness=0.74)

    root = make_root_empty(bpy)

    # --- Dino_Body (high arched herbivore spine + twin alternating rows of tall diamond plates!) ---
    body = PartBuilder("Dino_Body", (0.0, 0.0, 1.38), parent=root)
    body.add_loft(
        mat_hide,
        [
            (-1.20, 1.06, 0.36, 0.34),
            (-0.62, 1.38, 0.56, 0.58),
            (0.08, 1.62, 0.64, 0.68),
            (0.76, 1.56, 0.56, 0.60),
            (1.26, 1.34, 0.36, 0.38),
        ],
        OCT_PROFILE,
    )
    body.add_loft(
        mat_belly,
        [
            (-1.00, 0.84, 0.28, 0.16),
            (-0.20, 0.96, 0.48, 0.22),
            (0.65, 1.00, 0.44, 0.20),
            (1.10, 1.08, 0.26, 0.14),
        ],
        OCT_PROFILE,
    )

    # Twin alternating rows of dramatic tall pentagonal/diamond dorsal plates!
    plate_specs = [
        # (y, base_z, height, length, side_x, tilt_y)
        (-1.12, 1.36, 0.42, 0.34, -0.10, -0.16),
        (-0.80, 1.64, 0.60, 0.44, 0.12, 0.16),
        (-0.42, 1.92, 0.82, 0.54, -0.14, -0.14),
        (0.02, 2.16, 0.94, 0.60, 0.14, 0.14),
        (0.46, 2.14, 0.88, 0.56, -0.14, -0.14),
        (0.88, 1.96, 0.72, 0.48, 0.12, 0.16),
        (1.22, 1.66, 0.52, 0.38, -0.10, -0.16),
    ]
    for py, bz, ph, plen, sx_off, _tilt in plate_specs:
        # Outer crimson armor plate diamond
        pts = [
            (py - plen * 0.36, bz - 0.08),
            (py - plen * 0.52, bz + ph * 0.46),
            (py + plen * 0.05, bz + ph),
            (py + plen * 0.50, bz + ph * 0.44),
            (py + plen * 0.34, bz - 0.08),
        ]
        body.add_extruded_poly_x(mat_plate, pts, cx=sx_off, half_thick=0.052)
        # Inner warm ochre spine ridge accent
        inner_pts = [
            (py - plen * 0.22, bz + ph * 0.08),
            (py - plen * 0.30, bz + ph * 0.46),
            (py + plen * 0.04, bz + ph * 0.78),
            (py + plen * 0.28, bz + ph * 0.44),
            (py + plen * 0.20, bz + ph * 0.08),
        ]
        body.add_extruded_poly_x(mat_plate_trim, inner_pts, cx=sx_off, half_thick=0.062)
    body.finish(bpy)

    # --- Dino_Head (low-slung narrow Stegosaurus skull & beak) ---
    head = PartBuilder("Dino_Head", (0.0, -1.16, 1.06), parent=root)
    head.add_taper(mat_hide, (0.0, -1.14, 1.06), (0.0, -1.68, 0.94), 0.28, 0.18, segments=7, scale_x=0.84)
    head.add_taper(mat_hide, (0.0, -1.64, 0.94), (0.0, -2.08, 0.84), 0.17, 0.095, segments=7, scale_x=0.78)
    head.add_taper(mat_hoof, (0.0, -2.04, 0.84), (0.0, -2.22, 0.78), 0.085, 0.045, segments=6, scale_x=0.74)
    head.add_extruded_poly_x(
        mat_plate,
        [(-1.54, 1.12), (-1.40, 1.40), (-1.24, 1.16)],
        cx=0.08,
        half_thick=0.036,
    )
    head.finish(bpy)

    # --- Dino_Tail (muscular horizontal tail + smaller tail plates + iconic 4-spike THAGOMIZER!) ---
    tail = PartBuilder("Dino_Tail", (0.0, 1.22, 1.32), parent=root)
    t_pts = [
        ((0.0, 1.20, 1.32), 0.34),
        ((0.0, 1.82, 1.26), 0.24),
        ((0.0, 2.44, 1.18), 0.16),
        ((0.0, 3.00, 1.14), 0.10),
        ((0.0, 3.36, 1.12), 0.045),
    ]
    for i in range(len(t_pts) - 1):
        p0, r0 = t_pts[i]
        p1, r1 = t_pts[i + 1]
        tail.add_taper(mat_hide, p0, p1, r0, r1, segments=7)
    # Two smaller dorsal plates on upper tail base
    for py, bz, ph, sx_off in ((1.62, 1.46, 0.36, 0.07), (2.06, 1.34, 0.28, -0.07)):
        tail.add_extruded_poly_x(
            mat_plate,
            [(py - 0.14, bz - 0.04), (py, bz + ph), (py + 0.16, bz - 0.04)],
            cx=sx_off,
            half_thick=0.036,
        )
    # Iconic 4 long sharp ivory Thagomizer spikes fanning out from tail tip!
    for sy_base, sp_len, z_lift in ((2.74, 0.72, 0.28), (3.12, 0.64, 0.22)):
        for sx in (-1.0, 1.0):
            tail.add_taper(
                mat_spike,
                (sx * 0.06, sy_base, 1.15),
                (sx * (0.06 + sp_len * 0.86), sy_base + 0.22, 1.15 + z_lift),
                0.064,
                0.012,
                segments=6,
            )
    tail.finish(bpy)

    # --- 4 Quadrupedal Legs (shorter front legs, tall pillar hind legs for authentic Stego arch!) ---
    quad_legs = [
        ("Dino_FrontLegL", -0.44, -0.82, 0.96, 0.19, 0.14),
        ("Dino_FrontLegR", 0.44, -0.82, 0.96, 0.19, 0.14),
        ("Dino_LegL", -0.50, 0.56, 1.44, 0.26, 0.16),
        ("Dino_LegR", 0.50, 0.56, 1.44, 0.26, 0.16),
    ]
    for lname, lx, ly, hip_z, r_top, r_bot in quad_legs:
        leg = PartBuilder(lname, (lx, ly, hip_z), parent=root)
        leg.add_taper(mat_hide, (lx, ly, hip_z), (lx * 1.04, ly + 0.04, hip_z * 0.46), r_top, r_bot * 1.08, segments=7)
        leg.add_taper(mat_hide, (lx * 1.04, ly + 0.04, hip_z * 0.46), (lx, ly, 0.12), r_bot * 1.04, r_bot, segments=7)
        leg.add_taper(mat_hoof, (lx, ly, 0.12), (lx, ly, 0.0), r_bot * 1.08, r_bot * 1.16, segments=7)
        leg.finish(bpy)


# ---------------------------------------------------------------------------
# 3. ANKY (pivot: bottom-center, targetHeight: 1.75, maxTri: 2200)
# ---------------------------------------------------------------------------
def build_anky(bpy: Any) -> None:
    """Heavily armored ARK Ankylosaurus facing -Y with spiked carapace & massive bony tail club."""
    mat_hide = make_material(bpy, "AnkyHideIronRust", "#7E4E38", roughness=0.70)
    mat_shell = make_material(bpy, "AnkyCarapaceCharcoal", "#4C535A", roughness=0.66)
    mat_belly = make_material(bpy, "AnkyBellySand", "#BFA886", roughness=0.74)
    mat_spike = make_material(bpy, "AnkySpikeBone", "#EAE0C4", roughness=0.44)
    mat_club = make_material(bpy, "AnkyClubRidge", "#9A7448", roughness=0.64)
    mat_eye = make_material(bpy, "AnkyEyeAmber", "#E89E28", roughness=0.22)

    root = make_root_empty(bpy)

    # --- Dino_Body (broad low armored turtle-tank carapace + lateral bone spikes!) ---
    body = PartBuilder("Dino_Body", (0.0, 0.0, 0.88), parent=root)
    body.add_loft(
        mat_hide,
        [
            (-1.02, 0.82, 0.52, 0.34),
            (-0.48, 0.94, 0.84, 0.48),
            (0.12, 0.98, 0.92, 0.52),
            (0.72, 0.92, 0.78, 0.44),
            (1.14, 0.82, 0.44, 0.30),
        ],
        OCT_PROFILE,
    )
    body.add_loft(
        mat_belly,
        [
            (-0.84, 0.58, 0.42, 0.14),
            (0.08, 0.54, 0.68, 0.16),
            (0.88, 0.60, 0.44, 0.14),
        ],
        OCT_PROFILE,
    )
    # Heavy charcoal armored dorsal shell plates across back
    body.add_loft(
        mat_shell,
        [
            (-0.92, 1.14, 0.44, 0.16),
            (-0.36, 1.36, 0.78, 0.22),
            (0.18, 1.42, 0.86, 0.24),
            (0.72, 1.32, 0.70, 0.20),
            (1.06, 1.10, 0.38, 0.14),
        ],
        OCT_PROFILE,
    )
    # Rows of dorsal armor bosses & flaring ivory rim spikes along both flanks!
    for sy, rx_rim, sz_top in ((-0.62, 0.76, 1.46), (-0.14, 0.92, 1.58), (0.34, 0.90, 1.56), (0.78, 0.72, 1.42)):
        # Dorsal osteoderm studs
        body.add_blob(mat_club, (0.0, sy, sz_top + 0.04), (0.16, 0.14, 0.11), subdivisions=1)
        for sx in (-1.0, 1.0):
            body.add_blob(mat_club, (sx * (rx_rim * 0.50), sy, sz_top - 0.08), (0.13, 0.13, 0.10), subdivisions=1)
            # Bold outward lateral bone spikes defining unmistakable Anky silhouette!
            body.add_taper(
                mat_spike,
                (sx * (rx_rim - 0.06), sy, 1.04),
                (sx * (rx_rim + 0.34), sy + 0.08, 1.12),
                0.085,
                0.016,
                segments=5,
            )
    body.finish(bpy)

    # --- Dino_Head (wide armored triangular skull with twin rear brow & cheek horns!) ---
    head = PartBuilder("Dino_Head", (0.0, -0.96, 0.86), parent=root)
    head.add_taper(mat_hide, (0.0, -0.92, 0.86), (0.0, -1.32, 0.84), 0.38, 0.34, segments=7, scale_x=1.15)
    head.add_box(mat_shell, (0.64, 0.48, 0.36), (0.0, -1.46, 0.88), (0.08, 0.0, 0.0))
    head.add_taper(mat_hide, (0.0, -1.66, 0.84), (0.0, -2.02, 0.74), 0.28, 0.15, segments=7, scale_x=1.08)
    # 4 iconic armored skull horns (2 upper squamosal + 2 cheek horns)
    for sx in (-1.0, 1.0):
        head.add_taper(mat_spike, (sx * 0.24, -1.38, 1.02), (sx * 0.48, -1.16, 1.24), 0.085, 0.018, segments=5)
        head.add_taper(mat_spike, (sx * 0.28, -1.46, 0.80), (sx * 0.50, -1.34, 0.74), 0.068, 0.016, segments=5)
        head.add_blob(mat_eye, (sx * 0.32, -1.56, 0.90), (0.028, 0.036, 0.032), subdivisions=1)
    head.finish(bpy)

    # --- Dino_Tail (armored rigid handle + MASSIVE fused bony sledgehammer tail club!) ---
    tail = PartBuilder("Dino_Tail", (0.0, 1.08, 0.82), parent=root)
    t_pts = [
        ((0.0, 1.06, 0.82), 0.28),
        ((0.0, 1.62, 0.76), 0.19),
        ((0.0, 2.18, 0.72), 0.13),
        ((0.0, 2.66, 0.70), 0.11),
    ]
    for i in range(len(t_pts) - 1):
        p0, r0 = t_pts[i]
        p1, r1 = t_pts[i + 1]
        tail.add_taper(mat_hide, p0, p1, r0, r1, segments=7)
    # Twin side tail spikes before club
    for sx in (-1.0, 1.0):
        tail.add_taper(mat_spike, (sx * 0.14, 1.72, 0.78), (sx * 0.36, 1.82, 0.84), 0.055, 0.014, segments=5)
    # Massive iconic double-lobed Ankylosaurus bony tail club!
    tail.add_blob(mat_shell, (0.0, 2.94, 0.72), (0.38, 0.42, 0.28), subdivisions=1)
    for sx in (-1.0, 1.0):
        tail.add_blob(mat_club, (sx * 0.26, 2.96, 0.73), (0.24, 0.32, 0.22), subdivisions=1)
        tail.add_taper(mat_spike, (sx * 0.36, 2.96, 0.74), (sx * 0.56, 3.04, 0.78), 0.072, 0.018, segments=5)
    tail.finish(bpy)

    # --- 4 Wide-Set Sturdy Pillar Legs ---
    quad_legs = [
        ("Dino_FrontLegL", -0.60, -0.58, 0.74, 0.19, 0.15),
        ("Dino_FrontLegR", 0.60, -0.58, 0.74, 0.19, 0.15),
        ("Dino_LegL", -0.62, 0.56, 0.78, 0.21, 0.16),
        ("Dino_LegR", 0.62, 0.56, 0.78, 0.21, 0.16),
    ]
    for lname, lx, ly, hip_z, r_top, r_bot in quad_legs:
        leg = PartBuilder(lname, (lx, ly, hip_z), parent=root)
        leg.add_taper(mat_hide, (lx, ly, hip_z), (lx * 1.05, ly, 0.34), r_top, r_bot * 1.08, segments=7)
        leg.add_taper(mat_hide, (lx * 1.05, ly, 0.34), (lx, ly, 0.10), r_bot * 1.04, r_bot, segments=7)
        leg.add_taper(mat_shell, (lx, ly, 0.10), (lx, ly, 0.0), r_bot * 1.08, r_bot * 1.18, segments=7)
        leg.finish(bpy)


# ---------------------------------------------------------------------------
# 4. CARNO (pivot: bottom-center, targetHeight: 3.15, maxTri: 2200)
# ---------------------------------------------------------------------------
def build_carno(bpy: Any) -> None:
    """Bull-horned crimson ARK Carnotaurus facing -Y with stout snout & articulated Dino_Jaw."""
    mat_hide = make_material(bpy, "CarnoHideCrimson", "#8C332B", roughness=0.66)
    mat_belly = make_material(bpy, "CarnoBellyOchre", "#CEAD84", roughness=0.72)
    mat_ridge = make_material(bpy, "CarnoArmorCharcoal", "#3D383A", roughness=0.68)
    mat_horn = make_material(bpy, "CarnoHornIvory", "#ECE2C4", roughness=0.40)
    mat_mouth = make_material(bpy, "CarnoMouthRed", "#7A2424", roughness=0.54)
    mat_eye = make_material(bpy, "CarnoEyeGold", "#FFBA24", roughness=0.18, emission_hex="#FFBA24", emission_strength=0.65)

    root = make_root_empty(bpy)

    # --- Dino_Body (muscular sprint predator barrel + hilariously tiny vestigial arms) ---
    body = PartBuilder("Dino_Body", (0.0, 0.0, 1.82), parent=root)
    body.add_loft(
        mat_hide,
        [
            (-1.18, 1.98, 0.36, 0.38),
            (-0.62, 1.92, 0.54, 0.56),
            (0.06, 1.86, 0.58, 0.58),
            (0.70, 1.82, 0.50, 0.50),
            (1.16, 1.78, 0.34, 0.34),
        ],
        OCT_PROFILE,
    )
    body.add_taper(mat_belly, (0.0, -0.96, 1.56), (0.0, 0.72, 1.46), 0.34, 0.24, segments=7, scale_x=0.86)
    # Charcoal dorsal ridge & spiked back scutes
    for idx, sy in enumerate((-0.94, -0.52, -0.10, 0.32, 0.74, 1.08)):
        sz = 2.48 - idx * 0.04
        body.add_box(mat_ridge, (0.14, 0.22, 0.14), (0.0, sy, sz), (0.16, 0.0, 0.0))
    # Iconic stubby Carnotaurus vestigial arms
    for sx in (-1.0, 1.0):
        body.add_taper(mat_hide, (sx * 0.42, -0.96, 1.72), (sx * 0.48, -1.04, 1.46), 0.085, 0.055, segments=6)
        body.add_blob(mat_hide, (sx * 0.48, -1.05, 1.42), (0.045, 0.055, 0.045), subdivisions=1)
    body.finish(bpy)

    # --- Dino_Head (stout deep bulldog skull + iconic twin curved bull horns!) ---
    head_pivot = (0.0, -1.12, 2.08)
    head = PartBuilder("Dino_Head", head_pivot, parent=root)
    head.add_taper(mat_hide, (0.0, -1.08, 2.04), (0.0, -1.52, 2.46), 0.38, 0.31, segments=8, scale_x=0.84)
    head.add_taper(mat_belly, (0.0, -1.12, 1.84), (0.0, -1.56, 2.18), 0.24, 0.18, segments=6, scale_x=0.82)
    # Deep compact bulldog cranium & short blunt snout (distinct from T-Rex!)
    head.add_box(mat_hide, (0.58, 0.62, 0.62), (0.0, -1.78, 2.54))
    head.add_loft(
        mat_hide,
        [
            (-2.02, 2.56, 0.28, 0.30),
            (-2.34, 2.52, 0.24, 0.26),
            (-2.54, 2.46, 0.18, 0.20),
        ],
        OCT_PROFILE,
    )
    head.add_box(mat_ridge, (0.18, 0.56, 0.12), (0.0, -2.06, 2.86), (0.14, 0.0, 0.0))
    head.add_box(mat_mouth, (0.34, 0.54, 0.10), (0.0, -2.18, 2.28))

    # ICONIC TWIN CURVED BULL HORNS flaring outward & upward from above eyes!
    for sx in (-1.0, 1.0):
        p0 = (sx * 0.24, -1.78, 2.82)
        p1 = (sx * 0.44, -1.84, 3.06)
        p2 = (sx * 0.54, -1.96, 3.24)
        head.add_taper(mat_horn, p0, p1, 0.095, 0.062, segments=6)
        head.add_taper(mat_horn, p1, p2, 0.062, 0.015, segments=6)
        head.add_blob(mat_eye, (sx * 0.30, -1.92, 2.66), (0.044, 0.056, 0.052), subdivisions=1)
        # Upper teeth
        for ty in (-2.04, -2.18, -2.32, -2.44):
            head.add_taper(mat_horn, (sx * 0.20, ty, 2.30), (sx * 0.20, ty - 0.01, 2.16), 0.028, 0.006, segments=4)
    head_obj = head.finish(bpy)

    # --- Articulated Dino_Jaw ---
    jaw_pivot = (0.0, -1.78, 2.22)
    jaw = PartBuilder("Dino_Jaw", jaw_pivot, parent=head_obj, parent_pivot=head_pivot)
    jaw.add_loft(
        mat_hide,
        [
            (-1.82, 2.18, 0.25, 0.15),
            (-2.16, 2.08, 0.20, 0.13),
            (-2.46, 2.00, 0.14, 0.10),
        ],
        OCT_PROFILE,
    )
    jaw.add_box(mat_mouth, (0.28, 0.46, 0.09), (0.0, -2.16, 2.14), (0.18, 0.0, 0.0))
    for sx in (-1.0, 1.0):
        for ty in (-2.02, -2.16, -2.30, -2.42):
            jaw.add_taper(mat_horn, (sx * 0.17, ty, 2.16), (sx * 0.17, ty, 2.26), 0.024, 0.005, segments=4)
    jaw.finish(bpy)

    # --- Dino_Tail ---
    tail = PartBuilder("Dino_Tail", (0.0, 1.12, 1.80), parent=root)
    t_pts = [
        ((0.0, 1.10, 1.80), 0.36),
        ((0.0, 1.88, 1.84), 0.25),
        ((0.0, 2.68, 1.88), 0.16),
        ((0.0, 3.42, 1.92), 0.09),
        ((0.0, 4.02, 1.94), 0.03),
    ]
    for i in range(len(t_pts) - 1):
        p0, r0 = t_pts[i]
        p1, r1 = t_pts[i + 1]
        tail.add_taper(mat_hide, p0, p1, r0, r1, segments=7, scale_x=0.84)
    tail.add_taper(mat_ridge, (0.0, 1.18, 2.14), (0.0, 2.95, 2.04), 0.10, 0.03, segments=6, scale_x=0.70)
    tail.finish(bpy)

    # --- Dino_LegL / Dino_LegR (long powerful sprinter legs flush at z=0) ---
    for lname, sx in (("Dino_LegL", -1.0), ("Dino_LegR", 1.0)):
        leg = PartBuilder(lname, (sx * 0.48, 0.22, 1.72), parent=root)
        leg.add_taper(mat_hide, (sx * 0.48, 0.22, 1.74), (sx * 0.52, -0.06, 0.98), 0.36, 0.22, segments=8, scale_x=0.76)
        leg.add_taper(mat_hide, (sx * 0.52, -0.06, 0.98), (sx * 0.50, 0.24, 0.52), 0.21, 0.13, segments=7)
        leg.add_taper(mat_hide, (sx * 0.50, 0.24, 0.52), (sx * 0.49, 0.08, 0.10), 0.13, 0.13, segments=7)
        leg.add_box(mat_hide, (0.34, 0.32, 0.12), (sx * 0.49, 0.04, 0.06))
        for yaw, tlen in ((-0.32, 0.42), (0.0, 0.50), (0.32, 0.42)):
            tx = sx * 0.49 + math.sin(yaw) * (tlen * 0.55)
            ty = -0.06 - math.cos(yaw) * (tlen * 0.55)
            leg.add_box(mat_hide, (0.10, tlen, 0.095), (tx, ty, 0.048), (0.0, 0.0, -yaw))
            cx = sx * 0.49 + math.sin(yaw) * (tlen + 0.09)
            cy = -0.06 - math.cos(yaw) * (tlen + 0.09)
            leg.add_taper(mat_horn, (tx, ty - 0.10, 0.055), (cx, cy, 0.016), 0.042, 0.010, segments=4)
        leg.finish(bpy)


# ---------------------------------------------------------------------------
# 5. MEGALODON (pivot: bottom-center, targetHeight: 2.10, maxTri: 1800)
# ---------------------------------------------------------------------------
def build_megalodon(bpy: Any) -> None:
    """Apex prehistoric ARK Megalodon facing -Y with tall dorsal fin, gill slits & articulated Dino_Jaw."""
    mat_hide = make_material(bpy, "MegaHideSlateBlue", "#435C6E", roughness=0.46)
    mat_belly = make_material(bpy, "MegaBellySilver", "#CBD6DC", roughness=0.52)
    mat_fin = make_material(bpy, "MegaFinDeepSlate", "#2D404F", roughness=0.48)
    mat_gill = make_material(bpy, "MegaGillDark", "#1D262E", roughness=0.66)
    mat_teeth = make_material(bpy, "MegaTeethIvory", "#F4EFE2", roughness=0.34)
    mat_mouth = make_material(bpy, "MegaMouthCrimson", "#822A2E", roughness=0.50)

    root = make_root_empty(bpy)

    # --- Dino_Body (torpedo apex shark fuselage + tall dorsal fin + sweeping pectorals + 5 gill slits) ---
    body = PartBuilder("Dino_Body", (0.0, 0.0, 0.96), parent=root)
    body.add_loft(
        mat_hide,
        [
            (-1.25, 1.02, 0.56, 0.48),
            (-0.45, 1.06, 0.72, 0.62),
            (0.45, 1.02, 0.64, 0.56),
            (1.25, 0.96, 0.44, 0.40),
            (1.85, 0.94, 0.28, 0.26),
        ],
        OCT_PROFILE,
    )
    # Bright silver-white shark underbelly flush along lower fuselage
    body.add_loft(
        mat_belly,
        [
            (-1.10, 0.72, 0.48, 0.22),
            (-0.30, 0.62, 0.64, 0.24),
            (0.55, 0.66, 0.54, 0.22),
            (1.30, 0.76, 0.34, 0.18),
        ],
        OCT_PROFILE,
    )

    # Towering iconic triangular shark dorsal fin + small rear second dorsal fin
    body.add_extruded_poly_x(
        mat_fin,
        [(-0.45, 1.56), (0.08, 2.38), (0.58, 2.18), (0.34, 1.52)],
        cx=0.0,
        half_thick=0.065,
    )
    body.add_extruded_poly_x(
        mat_fin,
        [(1.25, 1.30), (1.52, 1.62), (1.72, 1.48), (1.60, 1.20)],
        cx=0.0,
        half_thick=0.036,
    )

    # Sweeping broad hydrofoil pectoral fins + pelvic fins
    for sx in (-1.0, 1.0):
        pec_poly = [
            (sx * 0.56, -0.78, 0.68),
            (sx * 1.56, -0.05, 0.40),
            (sx * 1.38, 0.42, 0.46),
            (sx * 0.56, 0.08, 0.62),
        ]
        pel_poly = [
            (sx * 0.36, 0.95, 0.62),
            (sx * 0.84, 1.24, 0.48),
            (sx * 0.72, 1.44, 0.52),
            (sx * 0.32, 1.32, 0.60),
        ]
        if sx < 0:
            pec_poly = list(reversed(pec_poly))
            pel_poly = list(reversed(pel_poly))
        body.add_wing_membrane(mat_fin, pec_poly, half_thick=0.048)
        body.add_wing_membrane(mat_fin, pel_poly, half_thick=0.030)

        # 5 crisp dark gill slits behind the jaw on each flank
        for g in range(5):
            gy = -1.04 + g * 0.12
            body.add_box(mat_gill, (0.06, 0.035, 0.34), (sx * 0.62, gy, 0.92), (0.0, sx * 0.08, 0.0))
    body.finish(bpy)

    # --- Dino_Head (pointed overhanging torpedo shark snout + dark predator eyes + upper shark teeth!) ---
    head_pivot = (0.0, -1.20, 1.02)
    head = PartBuilder("Dino_Head", head_pivot, parent=root)
    head.add_loft(
        mat_hide,
        [
            (-1.18, 1.06, 0.56, 0.46),
            (-1.80, 1.08, 0.46, 0.34),
            (-2.38, 1.08, 0.28, 0.20),
            (-2.78, 1.06, 0.08, 0.08),
        ],
        OCT_PROFILE,
    )
    head.add_box(mat_mouth, (0.64, 0.78, 0.16), (0.0, -1.78, 0.86))
    for sx in (-1.0, 1.0):
        # Piercing dark-black shark eyes
        head.add_blob(mat_gill, (sx * 0.45, -1.86, 1.14), (0.052, 0.068, 0.064), subdivisions=1)
        # Jagged triangular ivory shark teeth along upper jaw arch
        for i, ty in enumerate((-1.56, -1.72, -1.88, -2.04, -2.18)):
            wx = 0.38 - i * 0.055
            head.add_taper(mat_teeth, (sx * wx, ty, 0.84), (sx * wx, ty - 0.02, 0.68), 0.044, 0.006, segments=4)
    head_obj = head.finish(bpy)

    # --- Articulated Dino_Jaw (wide underslung shark jaw with lower teeth!) ---
    jaw_pivot = (0.0, -1.42, 0.76)
    jaw = PartBuilder("Dino_Jaw", jaw_pivot, parent=head_obj, parent_pivot=head_pivot)
    jaw.add_loft(
        mat_belly,
        [
            (-1.38, 0.72, 0.44, 0.20),
            (-1.82, 0.64, 0.34, 0.16),
            (-2.22, 0.62, 0.18, 0.11),
        ],
        OCT_PROFILE,
    )
    jaw.add_box(mat_mouth, (0.52, 0.66, 0.10), (0.0, -1.80, 0.76), (0.14, 0.0, 0.0))
    for sx in (-1.0, 1.0):
        for i, ty in enumerate((-1.60, -1.76, -1.92, -2.08)):
            wx = 0.32 - i * 0.052
            jaw.add_taper(mat_teeth, (sx * wx, ty, 0.74), (sx * wx, ty, 0.86), 0.036, 0.006, segments=4)
    jaw.finish(bpy)

    # --- Dino_Tail (narrow peduncle + towering crescent shark caudal tail fin!) ---
    tail = PartBuilder("Dino_Tail", (0.0, 1.78, 0.94), parent=root)
    tail.add_taper(mat_hide, (0.0, 1.74, 0.94), (0.0, 2.52, 0.94), 0.29, 0.13, segments=7, scale_x=0.72)
    tail.add_extruded_poly_x(
        mat_fin,
        [
            (2.38, 1.04),
            (3.04, 1.98),
            (3.32, 1.92),
            (2.86, 0.96),
            (3.18, 0.14),
            (2.90, 0.10),
            (2.38, 0.82),
        ],
        cx=0.0,
        half_thick=0.058,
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
