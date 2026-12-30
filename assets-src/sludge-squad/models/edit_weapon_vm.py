"""Blender viewmodel surgery editScript for Sludge Squad Hunyuan3D firearms.

Upgrades monolithic Hunyuan3D viewmodels (`assault-rifle`, `holo-shotgun`, `vm-smg`) with:
  1. Full edit_ai_hero.py normalization & decimation baked cleanly into vertices
     with exact targetMaxExtent preservation (pivot="preserve" compatible).
  2. Surgical excision of the solid opaque Hunyuan3D optic lump down to the top
     receiver rail, replaced with a 100% hollow, see-through chamfered PBR
     EOTech holographic sight hood at exact frozen Section 3.1 coordinates,
     verified by a hard script-level zero-blocking-vertex/face assertion.
  3. Articulated reload & pump sub-parts matching viewmodels.ts contracts:
       - vm-smg: SmgBody > SmgMagazine (pivot Blender (0.0, -0.122, -0.031)) and SmgOpticHood
       - assault-rifle:
           * ARMagazine (detached curved STANAG mag keeping Hunyuan3D UV-PBR
             material, capped upper feed lips/follower, recessed dark magwell
             pocket on receiver; pivot Blender (0.0, -0.095, 0.004) -> glTF (0.0, 0.004, 0.095))
           * ARChargingHandle (machined gunmetal T-latch; pivot Blender
             (0.0, 0.065, 0.075) -> glTF (0.0, 0.075, -0.065))
       - holo-shotgun:
           * ShotgunReloadShell (12ga crimson ribbed hull + machined brass rim,
             60mm along -Y, radius 9.5mm; pivot Blender (0.0, -0.065, 0.020) -> glTF (0.0, 0.020, 0.065))
           * ShotgunPumpForend (detached ribbed pump forend keeping Hunyuan3D
             UV-PBR material + inner gunmetal mag-tube/action-bar sleeve behind
             it; pivot Blender (0.0, -0.28, 0.045) -> glTF (0.0, 0.045, 0.28))

Invoked automatically by scripts/assets3d/blender_runner.py via edit_model(bpy, params),
or directly via headless Blender CLI for standalone verification:
    blender --background --factory-startup --python assets-src/sludge-squad/models/edit_weapon_vm.py -- \\
        --input assets-src/sludge-squad/models/ai-raw/assault-rifle.raw.glb \\
        --output /tmp/test-weapon-vm/assault-rifle.glb \\
        --variant assault-rifle
"""

from __future__ import annotations

from collections import deque
import importlib.util
import math
import os
from pathlib import Path
import sys
from typing import Any

import bmesh
from mathutils import Euler, Matrix, Vector


# ==============================================================================
# Frozen Section 3.1 Coordinates & Budgets (Blender Z-up; glTF = (X, Z, -Y))
# ==============================================================================

OPTIC_SPECS: dict[str, dict[str, float]] = {
    "assault-rifle": {
        # glTF (0.0, 0.120, 0.060) -> Blender (0.0, -0.060, 0.120)
        "center_x": 0.0,
        "center_y": -0.060,
        "center_z": 0.120,
        "inner_w": 0.044,
        "inner_h": 0.036,
        "outer_w": 0.052,
        "outer_h": 0.044,
        "outer_d": 0.048,
        "corner_r": 0.0036,
        # Excision region on Hunyuan3D mesh (above flat top rail)
        "cut_z": 0.086,
        "cut_y_min": -0.136,
        "cut_y_max": -0.020,
        "rail_seat_z": 0.077,
        "battery_y_front": -0.114,
        "default_extent": 0.72,
    },
    "holo-shotgun": {
        # glTF (0.0, 0.141, 0.070) -> Blender (0.0, -0.070, 0.141)
        "center_x": 0.0,
        "center_y": -0.070,
        "center_z": 0.141,
        "inner_w": 0.046,
        "inner_h": 0.038,
        "outer_w": 0.054,
        "outer_h": 0.046,
        "outer_d": 0.050,
        "corner_r": 0.0038,
        # Excision region on Hunyuan3D mesh (strictly above Z=0.095 side shell saddle!)
        "cut_z": 0.110,
        "cut_y_min": -0.138,
        "cut_y_max": -0.004,
        "rail_seat_z": 0.103,
        "battery_y_front": -0.124,
        "default_extent": 0.78,
    },
    "vm-smg": {
        # glTF (0.0, 0.078, 0.082) -> Blender (0.0, -0.082, 0.078)
        "center_x": 0.0,
        "center_y": -0.082,
        "center_z": 0.078,
        "inner_w": 0.040,
        "inner_h": 0.032,
        "outer_w": 0.047,
        "outer_h": 0.039,
        "outer_d": 0.046,
        "corner_r": 0.0034,
        "cut_z": 0.048,
        "cut_y_min": -0.122,
        "cut_y_max": -0.045,
        "rail_seat_z": 0.043,
        "battery_y_front": -0.128,
        "default_extent": 0.54,
    },
}

# Magazine cuts: the plane at the magwell mouth, the Y span searched below it (`y_min_slope` follows a
# raked magazine so a foregrip in front stays put), how far the neck reaches up, and the node pivot.
MAGAZINE_SPECS: dict[str, dict[str, Any]] = {
    "assault-rifle": {
        "name": "ARMagazine", "cut_z": -0.014, "y_min": -0.148, "y_max": -0.046, "y_min_slope": 0.0,
        "neck": 0.018, "neck_taper": (0.88, 0.90), "pocket": 0.020, "pivot": (0.0, -0.095, 0.004),
    },
    "vm-smg": {
        "name": "SmgMagazine", "cut_z": -0.0545, "y_min": -0.149, "y_max": -0.0985, "y_min_slope": 0.19,
        "neck": 0.0235, "neck_taper": (0.70, 0.80), "pocket": 0.022, "pivot": (0.0, -0.122, -0.031),
    },
}

DEFAULT_STANDALONE_PARAMS: dict[str, dict[str, Any]] = {
    "assault-rifle": {
        "weaponRole": "assault-rifle",
        "maxTextureSize": 1024,
        "minIslandFraction": 0.003,
        "targetTriangles": 7000,
        "bakeTargetMaxExtent": 0.72,
        "postCenterAndOffset": [0.0, -0.1, 0.004],
        "preRotationDeg": [0, 0, 90],
    },
    "holo-shotgun": {
        "weaponRole": "holo-shotgun",
        "maxTextureSize": 1024,
        "minIslandFraction": 0.003,
        "targetTriangles": 7000,
        "bakeTargetMaxExtent": 0.78,
        "postCenterAndOffset": [0.0, -0.12, 0.048],
        "preRotationDeg": [0, 0, 90],
    },
}


# ==============================================================================
# Module & Material Helpers
# ==============================================================================


def _load_edit_ai_hero() -> Any:
    hero_path = Path(__file__).resolve().parent / "edit_ai_hero.py"
    spec = importlib.util.spec_from_file_location("_slxg_edit_ai_hero", str(hero_path))
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Unable to load edit_ai_hero.py at {hero_path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules["_slxg_edit_ai_hero"] = module
    spec.loader.exec_module(module)
    return module


def _hex_to_linear(hex_str: str) -> tuple[float, float, float, float]:
    s = hex_str.lstrip("#")
    r = int(s[0:2], 16) / 255.0
    g = int(s[2:4], 16) / 255.0
    b = int(s[4:6], 16) / 255.0

    def to_lin(c: float) -> float:
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    return (to_lin(r), to_lin(g), to_lin(b), 1.0)


def _make_pbr_material(
    bpy: Any,
    name: str,
    color_hex: str,
    roughness: float,
    metallic: float,
) -> Any:
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name=name)
    if mat.node_tree is None:
        mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        bsdf.inputs["Base Color"].default_value = _hex_to_linear(color_hex)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
    mat.use_backface_culling = True
    return mat


def _find_dark_albedo_uv(mesh_obj: Any) -> tuple[float, float]:
    """Find a dark charcoal texel UV in the Hunyuan3D albedo texture for seamless cap faces."""
    default_uv = (0.05, 0.05)
    if mesh_obj.data is None or not mesh_obj.data.materials:
        return default_uv
    mat = mesh_obj.data.materials[0]
    if mat is None or mat.node_tree is None:
        return default_uv
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is None:
        return default_uv
    base_in = bsdf.inputs.get("Base Color")
    if base_in is None or not base_in.is_linked:
        return default_uv
    node = base_in.links[0].from_node
    img = getattr(node, "image", None)
    if img is None or img.size[0] <= 0 or img.size[1] <= 0:
        return default_uv

    w, h = img.size[0], img.size[1]
    pixels = img.pixels[:]
    if len(pixels) < w * h * 4:
        return default_uv

    best_uv = default_uv
    best_score = 1e9
    grid = 32
    for gy in range(2, grid - 2):
        py = int((gy + 0.5) * h / grid)
        for gx in range(2, grid - 2):
            px = int((gx + 0.5) * w / grid)
            idx = (py * w + px) * 4
            r, g, b, a = pixels[idx], pixels[idx + 1], pixels[idx + 2], pixels[idx + 3]
            if a < 0.9:
                continue
            lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
            sat = max(r, g, b) - min(r, g, b)
            # Prefer deep dark neutral gunmetal (lum around 0.03-0.08, low saturation)
            score = abs(lum - 0.045) + sat * 2.5
            if score < best_score:
                best_score = score
                best_uv = ((px + 0.5) / float(w), (py + 0.5) / float(h))
    return best_uv


def _apply_modifiers_and_recheck_extent(
    bpy: Any,
    mesh_objs: list[Any],
    target_extent: float | None,
) -> None:
    """Apply pending decimate modifiers into mesh data and preserve exact targetMaxExtent."""
    bpy.ops.object.select_all(action="DESELECT")
    for obj in mesh_objs:
        if obj.type != "MESH" or not obj.modifiers:
            continue
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        for mod in list(obj.modifiers):
            bpy.ops.object.modifier_apply(modifier=mod.name)
        obj.select_set(False)
    bpy.context.view_layer.update()

    if target_extent is not None and target_extent > 1e-5:
        min_v = Vector((math.inf, math.inf, math.inf))
        max_v = Vector((-math.inf, -math.inf, -math.inf))
        for obj in mesh_objs:
            if obj.data is None:
                continue
            mw = obj.matrix_world
            for v in obj.data.vertices:
                co = mw @ v.co
                min_v.x = min(min_v.x, co.x)
                min_v.y = min(min_v.y, co.y)
                min_v.z = min(min_v.z, co.z)
                max_v.x = max(max_v.x, co.x)
                max_v.y = max(max_v.y, co.y)
                max_v.z = max(max_v.z, co.z)
        dims = max_v - min_v
        max_dim = max(dims.x, dims.y, dims.z)
        if max_dim > 1e-6:
            sf = float(target_extent) / max_dim
            if abs(sf - 1.0) > 1e-6:
                center = (min_v + max_v) * 0.5
                t1 = Matrix.Translation(-center)
                s = Matrix.Scale(sf, 4)
                t2 = Matrix.Translation(center)
                mat = t2 @ s @ t1
                for obj in mesh_objs:
                    if obj.data is not None:
                        obj.data.transform(mat)
                        obj.data.update()


# ==============================================================================
# BMesh Primitives (Clean Normals, Bevels, Multi-Material & Hollow Frames)
# ==============================================================================


def _merge_tmp(dst: bmesh.types.BMesh, tmp: bmesh.types.BMesh, mat_index: int = 0) -> None:
    bmesh.ops.recalc_face_normals(tmp, faces=list(tmp.faces))
    vert_map: dict[bmesh.types.BMVert, bmesh.types.BMVert] = {}
    for v in tmp.verts:
        vert_map[v] = dst.verts.new(v.co)
    for f in tmp.faces:
        try:
            nf = dst.faces.new([vert_map[v] for v in f.verts])
            nf.material_index = mat_index
            nf.smooth = f.smooth
        except ValueError:
            pass
    tmp.free()


def _add_box(
    bm: bmesh.types.BMesh,
    size: tuple[float, float, float],
    center: tuple[float, float, float],
    rot_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
    bevel_segments: int = 1,
    mat_index: int = 0,
    smooth: bool = False,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    sx, sy, sz = size
    for v in tmp.verts:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z *= sz
    if bevel > 1e-6:
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=bevel,
            segments=bevel_segments,
            affect="EDGES",
            clamp_overlap=True,
        )
    rot_m = Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    trans_m = Matrix.Translation(Vector(center))
    bmesh.ops.transform(tmp, matrix=trans_m @ rot_m, verts=list(tmp.verts))
    for f in tmp.faces:
        f.smooth = smooth
    _merge_tmp(bm, tmp, mat_index=mat_index)


def _add_lathe_y(
    bm: bmesh.types.BMesh,
    profile_yr: list[tuple[float, float]],
    center_xz: tuple[float, float] = (0.0, 0.0),
    segments: int = 16,
    cap_start: bool = True,
    cap_end: bool = True,
    flute_amp: float = 0.0,
    flute_count: int = 0,
    flute_y_range: tuple[float, float] | None = None,
    mat_index: int = 0,
    smooth: bool = True,
) -> None:
    """Revolves a (y, radius) profile around the Y axis centered at center_xz."""
    tmp = bmesh.new()
    cx, cz = center_xz
    rings: list[list[bmesh.types.BMVert]] = []
    for py, pr in profile_yr:
        in_flute = (
            flute_amp > 1e-7
            and flute_count > 0
            and (flute_y_range is None or flute_y_range[0] <= py <= flute_y_range[1])
        )
        ring: list[bmesh.types.BMVert] = []
        for s in range(segments):
            ang = (2.0 * math.pi * s) / segments
            r = pr + (flute_amp * math.cos(ang * flute_count) if in_flute else 0.0)
            ring.append(tmp.verts.new((cx + math.cos(ang) * r, py, cz + math.sin(ang) * r)))
        rings.append(ring)

    for k in range(len(rings) - 1):
        ra = rings[k]
        rb = rings[k + 1]
        for s in range(segments):
            sn = (s + 1) % segments
            try:
                f = tmp.faces.new((ra[s], ra[sn], rb[sn], rb[s]))
                f.smooth = smooth
            except ValueError:
                pass

    if cap_start and rings:
        center_v = tmp.verts.new((cx, profile_yr[0][0], cz))
        r0 = rings[0]
        for s in range(segments):
            sn = (s + 1) % segments
            try:
                f = tmp.faces.new((center_v, r0[sn], r0[s]))
                f.smooth = False
            except ValueError:
                pass

    if cap_end and rings:
        center_v = tmp.verts.new((cx, profile_yr[-1][0], cz))
        rl = rings[-1]
        for s in range(segments):
            sn = (s + 1) % segments
            try:
                f = tmp.faces.new((center_v, rl[s], rl[sn]))
                f.smooth = False
            except ValueError:
                pass

    _merge_tmp(bm, tmp, mat_index=mat_index)


def _add_cylinder_x(
    bm: bmesh.types.BMesh,
    x0: float,
    x1: float,
    cy: float,
    cz: float,
    radius: float,
    segments: int = 10,
    mat_index: int = 0,
    smooth: bool = True,
) -> None:
    tmp = bmesh.new()
    r0 = [
        tmp.verts.new((x0, cy + math.cos(2 * math.pi * s / segments) * radius, cz + math.sin(2 * math.pi * s / segments) * radius))
        for s in range(segments)
    ]
    r1 = [
        tmp.verts.new((x1, cy + math.cos(2 * math.pi * s / segments) * radius, cz + math.sin(2 * math.pi * s / segments) * radius))
        for s in range(segments)
    ]
    for s in range(segments):
        sn = (s + 1) % segments
        try:
            f = tmp.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            f.smooth = smooth
        except ValueError:
            pass
    c0 = tmp.verts.new((x0, cy, cz))
    c1 = tmp.verts.new((x1, cy, cz))
    for s in range(segments):
        sn = (s + 1) % segments
        try:
            tmp.faces.new((c0, r0[sn], r0[s])).smooth = False
            tmp.faces.new((c1, r1[s], r1[sn])).smooth = False
        except ValueError:
            pass
    _merge_tmp(bm, tmp, mat_index=mat_index)


def _add_rounded_hollow_frame_y(
    bm: bmesh.types.BMesh,
    y_back: float,
    y_front: float,
    x_center: float,
    z_center: float,
    half_w_in: float,
    half_h_in: float,
    thickness_x: float,
    thickness_z_top: float,
    thickness_z_bot: float,
    corner_r: float = 0.0036,
    corner_segs: int = 3,
    bevel_y: float = 0.0020,
    mat_index: int = 0,
) -> None:
    """Adds a true 100% open-through rounded rectangular EOTech holo-sight hood along Y."""

    def rounded_rect_pts(hw: float, hh: float, r: float, zc: float) -> list[tuple[float, float]]:
        cr = min(r, hw * 0.8, hh * 0.8)
        corners = [
            (x_center + hw - cr, zc + hh - cr, 0.0, math.pi * 0.5),
            (x_center - (hw - cr), zc + hh - cr, math.pi * 0.5, math.pi),
            (x_center - (hw - cr), zc - (hh - cr), math.pi, math.pi * 1.5),
            (x_center + hw - cr, zc - (hh - cr), math.pi * 1.5, math.pi * 2.0),
        ]
        pts: list[tuple[float, float]] = []
        for cx, cz, a0, a1 in corners:
            for s in range(corner_segs + 1):
                a = a0 + (a1 - a0) * (s / corner_segs)
                pts.append((cx + math.cos(a) * cr, cz + math.sin(a) * cr))
        return pts

    inner_pts = rounded_rect_pts(half_w_in, half_h_in, corner_r, z_center)
    out_zc = z_center + (thickness_z_top - thickness_z_bot) * 0.5
    out_hh = half_h_in + (thickness_z_top + thickness_z_bot) * 0.5
    out_hw = half_w_in + thickness_x
    outer_pts = rounded_rect_pts(out_hw, out_hh, corner_r + thickness_x * 0.6, out_zc)

    if bevel_y > 1e-6:
        lip_pts = rounded_rect_pts(
            out_hw - bevel_y * 0.55,
            out_hh - bevel_y * 0.55,
            corner_r + thickness_x * 0.4,
            out_zc,
        )
        loop_profiles = [
            (y_back, inner_pts),
            (y_back, lip_pts),
            (y_back - bevel_y, outer_pts),
            (y_front + bevel_y, outer_pts),
            (y_front, lip_pts),
            (y_front, inner_pts),
        ]
    else:
        loop_profiles = [
            (y_back, inner_pts),
            (y_back, outer_pts),
            (y_front, outer_pts),
            (y_front, inner_pts),
        ]

    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for y_val, pts in loop_profiles:
        rings.append([tmp.verts.new((px, y_val, pz)) for px, pz in pts])

    n_rings = len(rings)
    n_pts = len(inner_pts)
    for k in range(n_rings):
        ra = rings[k]
        rb = rings[(k + 1) % n_rings]
        for i in range(n_pts):
            j = (i + 1) % n_pts
            try:
                f = tmp.faces.new((ra[i], ra[j], rb[j], rb[i]))
                f.smooth = False
            except ValueError:
                pass

    _merge_tmp(bm, tmp, mat_index=mat_index)


def _create_mesh_object(
    bpy: Any,
    name: str,
    bm: bmesh.types.BMesh,
    materials: list[Any],
    pivot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    parent: Any = None,
) -> Any:
    """Create a Blender mesh object from BMesh with exact world-space pivot origin."""
    px, py, pz = pivot
    if abs(px) > 1e-8 or abs(py) > 1e-8 or abs(pz) > 1e-8:
        bmesh.ops.transform(
            bm,
            matrix=Matrix.Translation(Vector((-px, -py, -pz))),
            verts=list(bm.verts),
        )
    bmesh.ops.triangulate(bm, faces=list(bm.faces))

    mesh = bpy.data.meshes.new(name)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-6, edges=list(bm.edges))
    bm.to_mesh(mesh)
    bm.free()
    mesh.validate(verbose=False)
    mesh.update()

    for mat in materials:
        mesh.materials.append(mat)

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = Vector((px, py, pz))
    obj.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
    obj.scale = Vector((1.0, 1.0, 1.0))
    if parent is not None:
        obj.parent = parent
    return obj


def _assign_uvs_to_faces(
    bm: bmesh.types.BMesh,
    faces: list[bmesh.types.BMFace],
    uv_val: tuple[float, float],
) -> None:
    uv_layer = bm.loops.layers.uv.active
    if uv_layer is None:
        return
    u, v = uv_val
    for f in faces:
        for loop in f.loops:
            loop[uv_layer].uv = (u, v)


def _cap_open_boundary_loops(
    bm: bmesh.types.BMesh,
    boundary_edges: list[bmesh.types.BMEdge],
    dark_uv: tuple[float, float],
    recess_dz: float = 0.0,
    taper: tuple[float, float] = (0.88, 0.90),
) -> None:
    """Cap open boundary loops cleanly (optionally extruding a dark recessed pocket first)."""
    valid_edges = [e for e in boundary_edges if e.is_valid and len(e.link_faces) == 1]
    if not valid_edges:
        return

    fill_edges = valid_edges
    if abs(recess_dz) > 1e-6:
        ret = bmesh.ops.extrude_edge_only(bm, edges=valid_edges)
        new_verts = [g for g in ret["geom"] if isinstance(g, bmesh.types.BMVert)]
        new_edges = [g for g in ret["geom"] if isinstance(g, bmesh.types.BMEdge)]
        new_faces = [g for g in ret["geom"] if isinstance(g, bmesh.types.BMFace)]
        if new_verts:
            cx = sum(v.co.x for v in new_verts) / len(new_verts)
            cy = sum(v.co.y for v in new_verts) / len(new_verts)
            for v in new_verts:
                # Slight inward taper so pocket never pokes outside receiver walls
                v.co.x = cx + (v.co.x - cx) * taper[0]
                v.co.y = cy + (v.co.y - cy) * taper[1]
                v.co.z += recess_dz
        _assign_uvs_to_faces(bm, new_faces, dark_uv)
        fill_edges = [e for e in new_edges if e.is_valid and len(e.link_faces) == 1]

    if fill_edges:
        res = bmesh.ops.holes_fill(bm, edges=fill_edges, sides=0)
        filled = [f for f in res.get("faces", []) if f.is_valid]
        if filled:
            tri = bmesh.ops.triangulate(bm, faces=filled)
            tri_faces = [f for f in tri.get("faces", []) if f.is_valid]
            _assign_uvs_to_faces(bm, tri_faces, dark_uv)
            for f in tri_faces:
                f.smooth = False
            bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))


# ==============================================================================
# Surgical Operations
# ==============================================================================


def _excise_solid_optic(
    receiver_obj: Any,
    spec: dict[str, float],
    dark_uv: tuple[float, float],
) -> None:
    """Slice away the opaque Hunyuan3D optic lump cleanly down to the flat top rail."""
    mesh = receiver_obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()

    cut_z = spec["cut_z"]
    y_min = spec["cut_y_min"]
    y_max = spec["cut_y_max"]

    # Collect geometry near/above the rail cut plane within the optic Y span
    region_faces = [
        f
        for f in bm.faces
        if (
            any(y_min <= v.co.y <= y_max for v in f.verts)
            and any(v.co.z > cut_z - 0.012 for v in f.verts)
        )
    ]
    if region_faces:
        geom: set[Any] = set(region_faces)
        for f in region_faces:
            geom.update(f.edges)
            geom.update(f.verts)
        bmesh.ops.bisect_plane(
            bm,
            geom=list(geom),
            plane_co=Vector((0.0, 0.0, cut_z)),
            plane_no=Vector((0.0, 0.0, 1.0)),
            dist=1e-5,
            clear_inner=False,
            clear_outer=False,
        )

    bm.faces.ensure_lookup_table()
    to_delete = [
        f
        for f in bm.faces
        if (
            f.calc_center_median().z > cut_z + 0.0004
            and y_min - 0.004 <= f.calc_center_median().y <= y_max + 0.004
        )
    ]
    if to_delete:
        bmesh.ops.delete(bm, geom=to_delete, context="FACES")

    loose_verts = [v for v in bm.verts if len(v.link_faces) == 0]
    if loose_verts:
        bmesh.ops.delete(bm, geom=loose_verts, context="VERTS")

    # Cap the excised top rail seam cleanly so the rail is watertight underneath the clamp
    top_boundary = [
        e
        for e in bm.edges
        if len(e.link_faces) == 1
        and all(
            abs(v.co.z - cut_z) < 0.006 and (y_min - 0.008 <= v.co.y <= y_max + 0.008)
            for v in e.verts
        )
    ]
    _cap_open_boundary_loops(bm, top_boundary, dark_uv, recess_dz=0.0)

    bmesh.ops.dissolve_degenerate(bm, dist=1e-6, edges=list(bm.edges))
    bm.to_mesh(mesh)
    mesh.validate(verbose=False)
    mesh.update()
    bm.free()


def _build_hollow_eotech_hood_bmesh(
    bm: bmesh.types.BMesh,
    spec: dict[str, float],
) -> None:
    """Build a crisp dual-shell chamfered hollow PBR EOTech holographic sight hood."""
    cx = spec["center_x"]
    cy = spec["center_y"]
    cz = spec["center_z"]
    hw_in = spec["inner_w"] * 0.5
    hh_in = spec["inner_h"] * 0.5
    hw_out = spec["outer_w"] * 0.5
    hh_out = spec["outer_h"] * 0.5
    half_d = spec["outer_d"] * 0.5
    corner_r = spec["corner_r"]

    y_back = cy + half_d
    y_front = cy - half_d
    tx = hw_out - hw_in
    tz = hh_out - hh_in

    # 1. Inner optical frame sleeve (full depth, exact inner clear aperture!)
    inner_wall = min(tx * 0.58, 0.0024)
    _add_rounded_hollow_frame_y(
        bm,
        y_back=y_back,
        y_front=y_front,
        x_center=cx,
        z_center=cz,
        half_w_in=hw_in,
        half_h_in=hh_in,
        thickness_x=inner_wall,
        thickness_z_top=inner_wall,
        thickness_z_bot=inner_wall,
        corner_r=corner_r,
        corner_segs=3,
        bevel_y=0.0,
    )

    # 2. Armored chamfered outer EOTech protective shroud (exact outer W x H x D!)
    outer_inset = 0.0018
    shroud_tx = hw_out - (hw_in + inner_wall * 0.72)
    shroud_tz = hh_out - (hh_in + inner_wall * 0.72)
    _add_rounded_hollow_frame_y(
        bm,
        y_back=y_back - outer_inset,
        y_front=y_front + outer_inset,
        x_center=cx,
        z_center=cz,
        half_w_in=hw_in + inner_wall * 0.72,
        half_h_in=hh_in + inner_wall * 0.72,
        thickness_x=shroud_tx,
        thickness_z_top=shroud_tz,
        thickness_z_bot=shroud_tz,
        corner_r=corner_r + inner_wall * 0.55,
        corner_segs=3,
        bevel_y=0.0020,
    )

    # 3. Picatinny rail clamp base (strictly below inner aperture bottom!)
    window_bot = cz - hh_in
    hood_bot = cz - hh_out
    rail_seat = spec["rail_seat_z"]
    base_top = min(hood_bot + 0.0025, window_bot - 0.002)
    base_h = max(0.008, base_top - rail_seat)
    base_cz = rail_seat + base_h * 0.5
    batt_y_front = spec["battery_y_front"]
    base_y_back = y_back + 0.006
    base_len = base_y_back - batt_y_front
    base_cy = (base_y_back + batt_y_front) * 0.5
    _add_box(
        bm,
        (spec["outer_w"] * 0.86, base_len, base_h),
        (cx, base_cy, base_cz),
        bevel=0.0018,
    )

    # 4. Front CR123 battery housing & cylindrical end cap (strictly below window_bot!)
    batt_top = window_bot - 0.0018
    batt_bot = max(rail_seat + 0.003, base_top - 0.006)
    batt_h = max(0.007, batt_top - batt_bot)
    batt_cz = batt_bot + batt_h * 0.5
    batt_len = max(0.018, y_front - batt_y_front + 0.006)
    batt_cy = batt_y_front + batt_len * 0.5
    _add_box(
        bm,
        (spec["outer_w"] * 0.78, batt_len, batt_h),
        (cx, batt_cy, batt_cz),
        bevel=0.0020,
    )
    # Transverse CR123 cylinder nose cap on the front of the battery housing
    cap_r = min(batt_h * 0.44, 0.0075)
    cap_cz = min(batt_cz, window_bot - cap_r - 0.0018)
    _add_cylinder_x(
        bm,
        cx - spec["outer_w"] * 0.43,
        cx + spec["outer_w"] * 0.43,
        batt_y_front + cap_r * 0.75,
        cap_cz,
        cap_r,
        segments=12,
    )

    # 5. Rear brightness control pad & twin tactile buttons (strictly below window_bot!)
    pad_top = window_bot - 0.0020
    pad_h = min(0.011, max(0.006, pad_top - rail_seat - 0.002))
    pad_cz = pad_top - pad_h * 0.5
    _add_box(
        bm,
        (spec["outer_w"] * 0.68, 0.007, pad_h),
        (cx, y_back + 0.003, pad_cz),
        bevel=0.0012,
    )
    for sx in (-0.0075, 0.0075):
        _add_box(
            bm,
            (0.006, 0.003, 0.0045),
            (cx + sx, y_back + 0.0072, pad_cz),
            bevel=0.0006,
        )

    # 6. QD throw lever (-X) & windage/elevation adjuster dials (+X) outside aperture width
    _add_box(
        bm,
        (0.0055, 0.032, 0.009),
        (cx - spec["outer_w"] * 0.46, cy - 0.004, base_cz),
        bevel=0.0012,
    )
    for dy in (-0.010, 0.010):
        _add_cylinder_x(
            bm,
            cx + hw_out - 0.002,
            cx + hw_out + 0.0022,
            cy + dy,
            cz - hh_in * 0.35,
            0.0042,
            segments=10,
        )


def _detach_magazine(
    bpy: Any,
    receiver_obj: Any,
    dark_uv: tuple[float, float],
    mag_spec: dict[str, Any],
) -> Any:
    """Detach the scanned magazine into its own node, preserving Hunyuan3D UVs/material."""
    mesh = receiver_obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()

    # Cut right at the flared magwell mouth so the receiver keeps its collar & trigger guard, while
    # the magazine keeps its whole body + a dark-capped neck reaching up into the well
    name = str(mag_spec["name"])
    cut_z = float(mag_spec["cut_z"])
    y_min = float(mag_spec["y_min"])
    y_max = float(mag_spec["y_max"])
    slope = float(mag_spec["y_min_slope"])

    mag_region_faces = [
        f
        for f in bm.faces
        if (
            any(y_min <= v.co.y <= y_max for v in f.verts)
            and any(v.co.z < cut_z + 0.016 for v in f.verts)
        )
    ]
    if mag_region_faces:
        geom: set[Any] = set(mag_region_faces)
        for f in mag_region_faces:
            geom.update(f.edges)
            geom.update(f.verts)
        bmesh.ops.bisect_plane(
            bm,
            geom=list(geom),
            plane_co=Vector((0.0, 0.0, cut_z)),
            plane_no=Vector((0.0, 0.0, 1.0)),
            dist=1e-5,
            clear_inner=False,
            clear_outer=False,
        )

    bm.faces.ensure_lookup_table()
    candidate_faces = [
        f
        for f in bm.faces
        if (
            f.calc_center_median().z < cut_z - 0.0003
            and y_min + (f.calc_center_median().z - cut_z) * slope <= f.calc_center_median().y <= y_max
        )
    ]
    if not candidate_faces:
        bm.free()
        raise RuntimeError(f"Failed to find {name} faces in the weapon mesh")

    # Connected component BFS on candidate faces: keep only the main magazine body,
    # discard any tiny detached slivers so nothing floats behind on reload!
    cand_set = set(candidate_faces)
    visited: set[bmesh.types.BMFace] = set()
    components: list[list[bmesh.types.BMFace]] = []
    for f in candidate_faces:
        if f in visited:
            continue
        comp: list[bmesh.types.BMFace] = []
        q: deque[bmesh.types.BMFace] = deque([f])
        visited.add(f)
        while q:
            cur = q.popleft()
            comp.append(cur)
            for e in cur.edges:
                for lf in e.link_faces:
                    if lf in cand_set and lf not in visited:
                        visited.add(lf)
                        q.append(lf)
        components.append(comp)

    components.sort(key=len, reverse=True)
    mag_faces = components[0]
    mag_face_set = set(mag_faces)
    stray_faces = [f for comp in components[1:] for f in comp]

    # Copy mag faces + exact UVs into a new BMesh
    uv_src = bm.loops.layers.uv.active
    bm_mag = bmesh.new()
    uv_dst = bm_mag.loops.layers.uv.new(uv_src.name if uv_src else "UVMap")
    v_map: dict[bmesh.types.BMVert, bmesh.types.BMVert] = {}
    for f in mag_faces:
        new_verts: list[bmesh.types.BMVert] = []
        for v in f.verts:
            nv = v_map.get(v)
            if nv is None:
                nv = bm_mag.verts.new(v.co)
                v_map[v] = nv
            new_verts.append(nv)
        try:
            nf = bm_mag.faces.new(new_verts)
            nf.smooth = f.smooth
            nf.material_index = f.material_index
            if uv_src is not None:
                for loop_s, loop_d in zip(f.loops, nf.loops):
                    loop_d[uv_dst].uv = loop_s[uv_src].uv.copy()
        except ValueError:
            pass

    # Extrude the magazine neck up into the magwell + cap feed lips
    bm_mag.edges.ensure_lookup_table()
    top_open_edges = [
        e
        for e in bm_mag.edges
        if len(e.link_faces) == 1 and all(abs(v.co.z - cut_z) < 0.008 for v in e.verts)
    ]
    _cap_open_boundary_loops(bm_mag, top_open_edges, dark_uv, recess_dz=float(mag_spec["neck"]), taper=mag_spec["neck_taper"])

    # Delete magazine faces + any tiny stray slivers from receiver mesh
    bmesh.ops.delete(bm, geom=list(mag_face_set) + stray_faces, context="FACES")
    loose_v = [v for v in bm.verts if len(v.link_faces) == 0]
    if loose_v:
        bmesh.ops.delete(bm, geom=loose_v, context="VERTS")

    # Cap receiver magwell underside with a recessed dark pocket
    bm.edges.ensure_lookup_table()
    magwell_open_edges = [
        e
        for e in bm.edges
        if len(e.link_faces) == 1
        and all(
            abs(v.co.z - cut_z) < 0.008 and (y_min - 0.008 <= v.co.y <= y_max + 0.008)
            for v in e.verts
        )
    ]
    _cap_open_boundary_loops(bm, magwell_open_edges, dark_uv, recess_dz=float(mag_spec["pocket"]))

    bmesh.ops.dissolve_degenerate(bm, dist=1e-6, edges=list(bm.edges))
    bm.to_mesh(mesh)
    mesh.validate(verbose=False)
    mesh.update()
    bm.free()

    mag_obj = _create_mesh_object(
        bpy,
        name,
        bm_mag,
        list(receiver_obj.data.materials),
        pivot=mag_spec["pivot"],
        parent=receiver_obj,
    )
    return mag_obj


def _repaint_ar_stock(bpy: Any, receiver_obj: Any) -> None:
    """Replace the smeared bare-metal scan texture of the stock with matte polymer and a rubber pad."""
    models_dir = str(Path(__file__).resolve().parent)
    if models_dir not in sys.path:
        sys.path.insert(0, models_dir)
    import numpy as np

    import _pbr_textures as pbr
    from edit_ai_vehicle import _BodyPainter

    painter = _BodyPainter(bpy, receiver_obj)
    y, z = painter.pos[..., 1], painter.pos[..., 2]
    grain = pbr.gen_fbm(256, 641, octaves=4, base_freq=6)
    n = grain[(z * 900.0).astype(int) % 256, (y * 900.0).astype(int) % 256]
    # Keep a little of the scan's own shading so slots and edges still read
    lum = painter.albedo[..., :3].mean(axis=-1)
    stock = np.clip((y - 0.104) / 0.006, 0.0, 1.0)
    tone = np.median(lum[painter.valid & (stock > 0.5)])
    shade = np.clip(0.90 + (lum - tone) * 0.55, 0.62, 1.10) * (0.92 + 0.16 * n)
    painter.fill(stock, np.asarray((0.170, 0.175, 0.182), dtype=np.float32) * shade[..., None], 0.66, 0.0)
    pad = np.clip((y - 0.2475) / 0.002, 0.0, 1.0)
    rib = 0.80 + 0.20 * (np.sin(z * 2.0 * np.pi / 0.0085) > -0.3)
    painter.fill(pad, np.asarray((0.085, 0.086, 0.088), dtype=np.float32) * rib[..., None], 0.88, 0.0)
    painter.commit()


def _build_ar_charging_handle(
    bpy: Any,
    receiver_obj: Any,
    mat_gunmetal: Any,
) -> Any:
    """Build machined gunmetal M4 T-latch charging handle at frozen pivot (0.0, 0.065, 0.075)."""
    bm = bmesh.new()
    # Pivot is Blender (0.0, 0.065, 0.075) -> glTF (0.0, 0.075, -0.065)
    # Build in world coords; _create_mesh_object transforms into local pivot space.
    # 1. Forward guide stem extending solidly into the rear upper receiver channel
    _add_box(bm, (0.012, 0.062, 0.0085), (0.0, 0.034, 0.0735), bevel=0.0012)
    # 2. Lower neck lug bridging cleanly onto the receiver/buffer-tube top ledge
    _add_box(bm, (0.015, 0.026, 0.0140), (0.0, 0.052, 0.0695), bevel=0.0016)
    # 3. Ambidextrous beveled T-handle crossbar wings
    _add_box(bm, (0.046, 0.011, 0.0105), (0.0, 0.065, 0.075), bevel=0.0020)
    # 4. Raised rear latch grip ridges & left-side (-X) release lever hook
    _add_box(bm, (0.015, 0.014, 0.0115), (-0.019, 0.062, 0.075), (0.0, 0.0, -0.20), bevel=0.0018)
    _add_box(bm, (0.014, 0.012, 0.0110), (0.018, 0.064, 0.075), (0.0, 0.0, 0.14), bevel=0.0018)
    # 5. Center spine reinforce lug
    _add_box(bm, (0.015, 0.016, 0.0120), (0.0, 0.059, 0.0755), bevel=0.0016)

    return _create_mesh_object(
        bpy,
        "ARChargingHandle",
        bm,
        [mat_gunmetal],
        pivot=(0.0, 0.065, 0.075),
        parent=receiver_obj,
    )


def _build_shotgun_reload_shell(
    bpy: Any,
    receiver_obj: Any,
    mat_red: Any,
    mat_brass: Any,
) -> Any:
    """Build 60mm 12-gauge crimson ribbed hull + machined brass rim shell at frozen pivot."""
    # Frozen pivot: Blender (0.0, -0.065, 0.020) -> glTF (0.0, 0.020, 0.065)
    # Local geometry spans Y in [-0.030, +0.030] (exact 60mm along -Y), radius 9.5mm.
    bm = bmesh.new()

    # 1. Ribbed crimson 12ga hull (mat_index = 0, Y in [-0.030, +0.013])
    hull_profile = [
        (-0.0300, 0.0068),  # star-crimp nose tip
        (-0.0285, 0.0088),  # tapered roll crimp lip
        (-0.0265, 0.0095),  # full hull radius 9.5mm
        (-0.0100, 0.0095),
        (+0.0125, 0.0095),
        (+0.0135, 0.0092),  # tucks cleanly into brass head
    ]
    _add_lathe_y(
        bm,
        hull_profile,
        center_xz=(0.0, 0.0),
        segments=20,
        cap_start=True,
        cap_end=False,
        flute_amp=0.00028,
        flute_count=10,
        flute_y_range=(-0.026, +0.012),
        mat_index=0,
        smooth=True,
    )

    # 2. Machined high-brass head + extraction rim + primer pocket (mat_index = 1, Y in [+0.013, +0.030])
    brass_profile = [
        (+0.0128, 0.0092),
        (+0.0134, 0.0097),  # brass cup step
        (+0.0225, 0.0097),
        (+0.0235, 0.0093),  # machined extraction groove
        (+0.0248, 0.0097),
        (+0.0272, 0.0097),
        (+0.0278, 0.0108),  # flared 12ga extraction rim
        (+0.0295, 0.0108),
        (+0.0300, 0.0102),  # beveled rear rim face
        (+0.0300, 0.0032),  # primer recess edge
        (+0.0293, 0.0030),  # recessed brass primer cap
    ]
    _add_lathe_y(
        bm,
        brass_profile,
        center_xz=(0.0, 0.0),
        segments=20,
        cap_start=False,
        cap_end=True,
        mat_index=1,
        smooth=True,
    )

    # Already centered around (0, 0, 0); set pivot=(0,0,0) then assign exact world location!
    shell_obj = _create_mesh_object(
        bpy,
        "ShotgunReloadShell",
        bm,
        [mat_red, mat_brass],
        pivot=(0.0, 0.0, 0.0),
        parent=receiver_obj,
    )
    shell_obj.location = Vector((0.0, -0.065, 0.020))
    return shell_obj


def _detach_shotgun_pump_forend(
    bpy: Any,
    receiver_obj: Any,
    bm_gunmetal: bmesh.types.BMesh,
    dark_uv: tuple[float, float],
) -> Any:
    """Detach ribbed pump forend into ShotgunPumpForend and sleeve the inner mag-tube."""
    mesh = receiver_obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()

    # Exact measured seam between ribbed pump forend and perforated barrel shroud above:
    # Forend spans Y in [-0.390, -0.210], Z < 0.067
    y_front = -0.390
    y_back = -0.210
    z_top = 0.067

    # Cleanly bisect along the three box planes (Z=z_top, Y=y_back, Y=y_front) inside local region
    for plane_co, plane_no, face_pred in [
        (
            Vector((0.0, 0.0, z_top)),
            Vector((0.0, 0.0, 1.0)),
            lambda f: any(y_front - 0.015 <= v.co.y <= y_back + 0.015 for v in f.verts)
            and any(z_top - 0.020 <= v.co.z <= z_top + 0.020 for v in f.verts),
        ),
        (
            Vector((0.0, y_back, 0.0)),
            Vector((0.0, 1.0, 0.0)),
            lambda f: any(v.co.z < z_top + 0.010 for v in f.verts)
            and any(y_back - 0.020 <= v.co.y <= y_back + 0.020 for v in f.verts),
        ),
        (
            Vector((0.0, y_front, 0.0)),
            Vector((0.0, -1.0, 0.0)),
            lambda f: any(v.co.z < z_top + 0.010 for v in f.verts)
            and any(y_front - 0.020 <= v.co.y <= y_front + 0.020 for v in f.verts),
        ),
    ]:
        bm.faces.ensure_lookup_table()
        region = [f for f in bm.faces if face_pred(f)]
        if region:
            geom: set[Any] = set(region)
            for f in region:
                geom.update(f.edges)
                geom.update(f.verts)
            bmesh.ops.bisect_plane(
                bm,
                geom=list(geom),
                plane_co=plane_co,
                plane_no=plane_no,
                dist=1e-5,
                clear_inner=False,
                clear_outer=False,
            )

    bm.faces.ensure_lookup_table()
    cand_faces = [
        f
        for f in bm.faces
        if (
            y_front + 0.0003 <= f.calc_center_median().y <= y_back - 0.0003
            and f.calc_center_median().z < z_top - 0.0003
        )
    ]
    if not cand_faces:
        bm.free()
        raise RuntimeError("Failed to find ShotgunPumpForend faces in holo-shotgun mesh")

    # Largest connected component = ribbed pump forend body (discard stray slivers)
    cand_set = set(cand_faces)
    visited: set[bmesh.types.BMFace] = set()
    components: list[list[bmesh.types.BMFace]] = []
    for f in cand_faces:
        if f in visited:
            continue
        comp: list[bmesh.types.BMFace] = []
        q: deque[bmesh.types.BMFace] = deque([f])
        visited.add(f)
        while q:
            cur = q.popleft()
            comp.append(cur)
            for e in cur.edges:
                for lf in e.link_faces:
                    if lf in cand_set and lf not in visited:
                        visited.add(lf)
                        q.append(lf)
        components.append(comp)

    components.sort(key=len, reverse=True)
    pump_faces = components[0]
    pump_set = set(pump_faces)
    stray_faces = [f for comp in components[1:] for f in comp]

    uv_src = bm.loops.layers.uv.active
    bm_pump = bmesh.new()
    uv_dst = bm_pump.loops.layers.uv.new(uv_src.name if uv_src else "UVMap")
    v_map: dict[bmesh.types.BMVert, bmesh.types.BMVert] = {}
    for f in pump_faces:
        new_verts: list[bmesh.types.BMVert] = []
        for v in f.verts:
            nv = v_map.get(v)
            if nv is None:
                nv = bm_pump.verts.new(v.co)
                v_map[v] = nv
            new_verts.append(nv)
        try:
            nf = bm_pump.faces.new(new_verts)
            nf.smooth = f.smooth
            nf.material_index = f.material_index
            if uv_src is not None:
                for loop_s, loop_d in zip(f.loops, nf.loops):
                    loop_d[uv_dst].uv = loop_s[uv_src].uv.copy()
        except ValueError:
            pass

    # Cap open seams on detached ShotgunPumpForend cleanly with dark-UV faces
    bm_pump.edges.ensure_lookup_table()
    pump_open = [e for e in bm_pump.edges if len(e.link_faces) == 1]
    _cap_open_boundary_loops(bm_pump, pump_open, dark_uv, recess_dz=0.0)

    # Remove forend faces from receiver and cap open barrel-shroud underside
    bmesh.ops.delete(bm, geom=list(pump_set) + stray_faces, context="FACES")
    loose_v = [v for v in bm.verts if len(v.link_faces) == 0]
    if loose_v:
        bmesh.ops.delete(bm, geom=loose_v, context="VERTS")

    bm.edges.ensure_lookup_table()
    recv_open = [
        e
        for e in bm.edges
        if len(e.link_faces) == 1
        and all(
            (y_front - 0.010 <= v.co.y <= y_back + 0.010) and v.co.z <= z_top + 0.008
            for v in e.verts
        )
    ]
    _cap_open_boundary_loops(bm, recv_open, dark_uv, recess_dz=0.0)

    bmesh.ops.dissolve_degenerate(bm, dist=1e-6, edges=list(bm.edges))
    bm.to_mesh(mesh)
    mesh.validate(verbose=False)
    mesh.update()
    bm.free()

    # Add solid gunmetal inner magazine tube & twin action bars behind pump forend
    # so sliding -0.095m along glTF Z (+0.095m Blender Y) exposes a solid tube with zero holes!
    _add_lathe_y(
        bm_gunmetal,
        [
            (-0.428, 0.0132),
            (-0.135, 0.0132),
        ],
        center_xz=(0.001, 0.051),
        segments=14,
        cap_start=True,
        cap_end=True,
        smooth=True,
    )
    # Twin steel action bars flanking the magazine tube
    for sx in (-0.0135, 0.0155):
        _add_box(bm_gunmetal, (0.0038, 0.240, 0.0065), (sx, -0.255, 0.056), bevel=0.0008)
    # Under-barrel heat-shroud backing plate covering Z=0.067 seam cleanly
    _add_box(bm_gunmetal, (0.028, 0.210, 0.008), (0.001, -0.300, 0.067), bevel=0.0012)

    # Frozen Section 3.1 pivot: Blender (0.0, -0.28, 0.045) -> glTF (0.0, 0.045, 0.28)
    pump_obj = _create_mesh_object(
        bpy,
        "ShotgunPumpForend",
        bm_pump,
        list(receiver_obj.data.materials),
        pivot=(0.0, -0.28, 0.045),
        parent=receiver_obj,
    )
    return pump_obj


# ==============================================================================
# Sightline & Contract Verification (Runs Every Build!)
# ==============================================================================


def _assert_clear_optic_aperture(bpy: Any, spec: dict[str, float], role: str) -> None:
    """Assert ZERO vertices or face centroids occupy the clear inner optic window."""
    bpy.context.view_layer.update()
    cx = spec["center_x"]
    cy = spec["center_y"]
    cz = spec["center_z"]
    half_x = spec["inner_w"] * 0.46
    half_z = spec["inner_h"] * 0.46
    y_lo = cy - 0.035
    y_hi = cy + 0.035

    blocking_verts = 0
    blocking_faces = 0
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH" or obj.data is None:
            continue
        mw = obj.matrix_world
        for v in obj.data.vertices:
            co = mw @ v.co
            if (
                abs(co.x - cx) < half_x
                and abs(co.z - cz) < half_z
                and y_lo <= co.y <= y_hi
            ):
                blocking_verts += 1
        for p in obj.data.polygons:
            c = mw @ p.center
            if (
                abs(c.x - cx) < half_x
                and abs(c.z - cz) < half_z
                and y_lo <= c.y <= y_hi
            ):
                blocking_faces += 1

    if blocking_verts > 0 or blocking_faces > 0:
        raise RuntimeError(
            f"[{role}] Hollow optic sightline blocked! "
            f"Found {blocking_verts} vertices and {blocking_faces} face centers inside "
            f"inner aperture |X|<{half_x:.4f}, |Z-{cz:.3f}|<{half_z:.4f}, Y in [{y_lo:.3f}, {y_hi:.3f}]"
        )


# ==============================================================================
# Main editScript Entry Point (blender_runner.py Contract)
# ==============================================================================


def edit_model(bpy: Any, params: dict[str, Any]) -> None:
    role = str(params.get("weaponRole") or params.get("variant") or "").strip().lower()
    if role not in OPTIC_SPECS:
        raise RuntimeError(
            f"edit_weapon_vm.py requires params['weaponRole'] in {sorted(OPTIC_SPECS.keys())}, got {role!r}"
        )

    spec = OPTIC_SPECS[role]
    edit_ai_hero = _load_edit_ai_hero()

    # Reserve ~1,400 tris for hollow optic hood, caps & articulated sub-parts under manifest maxTriangles
    hero_params = dict(params)
    raw_target = int(hero_params.get("targetTriangles", 7000))
    reserve = 1500 if role == "holo-shotgun" else 1400
    if raw_target > 5000:
        hero_params["targetTriangles"] = max(4800, raw_target - reserve)
    if "bakeTargetMaxExtent" not in hero_params:
        hero_params["bakeTargetMaxExtent"] = spec["default_extent"]

    # 1. Run standard Hunyuan3D normalization (texture downscale, preRotation, weld, scale/offset, decimate)
    edit_ai_hero.edit_model(bpy, hero_params)

    mesh_objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not mesh_objs:
        raise RuntimeError(f"[{role}] No mesh objects found after edit_ai_hero normalization")

    # Apply decimate modifier immediately so surgical cuts operate on exact final topology
    target_extent = hero_params.get("bakeTargetMaxExtent")
    _apply_modifiers_and_recheck_extent(
        bpy,
        mesh_objs,
        float(target_extent) if target_extent is not None else None,
    )

    # Identify primary receiver mesh
    receiver_obj = max(mesh_objs, key=lambda o: len(o.data.polygons) if o.data else 0)
    if role == "assault-rifle":
        _repaint_ar_stock(bpy, receiver_obj)
    dark_uv = _find_dark_albedo_uv(receiver_obj)

    # Shared brushed weathered parkerized gunmetal PBR material (1 extra mat for optic/hardware)
    mat_gunmetal = _make_pbr_material(
        bpy,
        "WeaponOpticGunmetal",
        "#252A30",
        roughness=0.40,
        metallic=0.78,
    )

    # 2. Excise solid opaque Hunyuan3D optic block down to top rail
    _excise_solid_optic(receiver_obj, spec, dark_uv)

    # 3. Build 100% hollow, see-through PBR EOTech holographic sight hood
    bm_hood = bmesh.new()
    _build_hollow_eotech_hood_bmesh(bm_hood, spec)

    # 4. Weapon-specific articulated reload & pump sub-parts
    if role == "assault-rifle":
        _detach_magazine(bpy, receiver_obj, dark_uv, MAGAZINE_SPECS[role])
        _build_ar_charging_handle(bpy, receiver_obj, mat_gunmetal)
        _create_mesh_object(
            bpy,
            "AROpticHood",
            bm_hood,
            [mat_gunmetal],
            pivot=(0.0, 0.0, 0.0),
            parent=receiver_obj,
        )
    elif role == "vm-smg":
        receiver_obj.name = "SmgBody"
        receiver_obj.data.name = "SmgBody"
        _detach_magazine(bpy, receiver_obj, dark_uv, MAGAZINE_SPECS[role])
        _create_mesh_object(
            bpy,
            "SmgOpticHood",
            bm_hood,
            [mat_gunmetal],
            pivot=(0.0, 0.0, 0.0),
            parent=receiver_obj,
        )
    elif role == "holo-shotgun":
        mat_shell_red = _make_pbr_material(
            bpy,
            "ShotgunShellRed",
            "#C81E22",
            roughness=0.26,
            metallic=0.06,
        )
        mat_shell_brass = _make_pbr_material(
            bpy,
            "ShotgunShellBrass",
            "#D6A84A",
            roughness=0.22,
            metallic=0.90,
        )
        _detach_shotgun_pump_forend(bpy, receiver_obj, bm_hood, dark_uv)
        _build_shotgun_reload_shell(bpy, receiver_obj, mat_shell_red, mat_shell_brass)
        _create_mesh_object(
            bpy,
            "ShotgunOpticHood",
            bm_hood,
            [mat_gunmetal],
            pivot=(0.0, 0.0, 0.0),
            parent=receiver_obj,
        )

    # 5. Enforce backface culling and verify 0 blocking vertices/faces inside optic window!
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH" and obj.data is not None:
            for mat in obj.data.materials:
                if mat is not None:
                    mat.use_backface_culling = True

    _assert_clear_optic_aperture(bpy, spec, role)
    bpy.context.view_layer.update()


# ==============================================================================
# Standalone CLI Entry Point (for isolated testing outside models.json)
# ==============================================================================


def _parse_cli_args(argv: list[str]) -> dict[str, str]:
    args: dict[str, str] = {}
    i = 0
    while i < len(argv):
        tok = argv[i]
        if tok.startswith("--") and i + 1 < len(argv):
            args[tok[2:]] = argv[i + 1]
            i += 2
        else:
            i += 1
    return args


def _run_standalone_cli() -> None:
    import bpy  # type: ignore[import-not-found]

    if "--" not in sys.argv:
        raise RuntimeError(
            "Standalone usage: blender --background --factory-startup --python edit_weapon_vm.py -- "
            "--input <raw.glb> --output <out.glb> --variant <assault-rifle|holo-shotgun>"
        )
    cli = _parse_cli_args(sys.argv[sys.argv.index("--") + 1 :])
    in_path = cli.get("input", "")
    out_path = cli.get("output", "")
    variant = (cli.get("variant") or cli.get("role") or "").strip().lower()
    if not in_path or not out_path or variant not in DEFAULT_STANDALONE_PARAMS:
        raise RuntimeError(f"Missing or invalid CLI args: {cli}")

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(in_path))

    params = dict(DEFAULT_STANDALONE_PARAMS[variant])
    edit_model(bpy, params)

    # Mirror blender_runner.py export pipeline (pivot="preserve", targetMaxExtent)
    runner_path = Path(__file__).resolve().parents[3] / "scripts" / "assets3d" / "blender_runner.py"
    spec = importlib.util.spec_from_file_location("_slxg_runner", str(runner_path))
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Unable to load blender_runner.py at {runner_path}")
    runner = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(runner)

    objects = runner.collect_export_objects()
    runner.apply_normalization(
        objects,
        {
            "pivot": "preserve",
            "targetMaxExtent": params["bakeTargetMaxExtent"],
            "flatShading": False,
        },
    )
    runner.export_glb(objects, os.path.abspath(out_path), False, set())
    print(f"[edit_weapon_vm] Exported {variant} -> {out_path} ({os.path.getsize(out_path)} bytes)")


if __name__ == "__main__":
    _run_standalone_cli()
