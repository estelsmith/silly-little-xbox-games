"""Blender post-processing editScript for Hunyuan3D-2.1-mlx hero models in Sludge Squad.

Normalizes imported AI PBR .glb assets for Babylon.js + Xbox Series X|S WebView2:
  - Bakes importer node hierarchies and optional preRotationDeg directly into mesh vertices
    so every exported mesh (including BodyPivot for zombies/commandos) has clean identity
    node transforms (position=(0,0,0), rotation=(0,0,0), scale=(1,1,1)) in glTF.
  - Welds coincident UV-seam vertices via bmesh.ops.remove_doubles (preserving per-loop UVs!)
    so meshes are watertight for smooth normals, island filtering, and clean decimation.
  - Strips genuinely detached tiny floating dust/speck islands via bmesh BFS component filter.
  - Auto-decimates dense Hunyuan3D meshes to an exact targetTriangles budget (or explicit
    decimateRatio) via Blender's Collapse Decimate modifier while preserving UVs and smooth shading.
  - Downscales oversized 2048px+ packed textures to target maxTextureSize (default 1024px)
    before KTX2/Basis Universal compression.
  - Supports normalized bakeTargetHeight / bakeTargetMaxExtent + postCenterAndOffset for
    pivot="preserve" first-person weapon viewmodels and identity-transform BodyPivot characters.
  - Supports roughnessScale, metallicScale, emissiveStrength, emissiveColor, and primaryMeshName.
"""

from __future__ import annotations

from collections import deque
import math
from typing import Any

import bmesh
from mathutils import Euler, Matrix, Vector


def weld_and_clean_mesh(mesh: Any, min_face_fraction: float) -> int:
    """Weld coincident UV-split vertices (preserving loop UVs) and strip tiny floater islands."""
    if len(mesh.polygons) < 32:
        return 0
    bm = bmesh.new()
    bm.from_mesh(mesh)

    # Weld duplicate vertices along xatlas UV chart seams; Blender stores UVs per face-corner
    # loop so welding vertices preserves every UV seam intact while making geometry watertight.
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
    bm.faces.ensure_lookup_table()

    removed = 0
    if min_face_fraction > 0.0 and len(bm.faces) >= 32:
        total_faces = len(bm.faces)
        min_faces = max(8, int(total_faces * min_face_fraction))

        visited: set[int] = set()
        components: list[list[Any]] = []
        for face in bm.faces:
            if face.index in visited:
                continue
            comp: list[Any] = []
            queue: deque[Any] = deque([face])
            visited.add(face.index)
            while queue:
                cur = queue.popleft()
                comp.append(cur)
                for edge in cur.edges:
                    for linked in edge.link_faces:
                        if linked.index not in visited:
                            visited.add(linked.index)
                            queue.append(linked)
            components.append(comp)

        if len(components) > 1:
            largest = max(len(c) for c in components)
            to_delete: list[Any] = []
            for comp in components:
                if len(comp) < min_faces and len(comp) < largest:
                    to_delete.extend(comp)
            removed = len(to_delete)
            if removed > 0:
                bmesh.ops.delete(bm, geom=to_delete, context="FACES")
                loose_verts = [v for v in bm.verts if len(v.link_faces) == 0]
                if loose_verts:
                    bmesh.ops.delete(bm, geom=loose_verts, context="VERTS")

    bm.to_mesh(mesh)
    mesh.update()
    bm.free()
    return removed


def _compute_mesh_bounds(mesh_objs: list[Any]) -> tuple[Vector, Vector]:
    min_v = Vector((math.inf, math.inf, math.inf))
    max_v = Vector((-math.inf, -math.inf, -math.inf))
    for obj in mesh_objs:
        mesh = obj.data
        if mesh is None or not mesh.vertices:
            continue
        mw = obj.matrix_world
        for v in mesh.vertices:
            co = mw @ v.co
            min_v.x = min(min_v.x, co.x)
            min_v.y = min(min_v.y, co.y)
            min_v.z = min(min_v.z, co.z)
            max_v.x = max(max_v.x, co.x)
            max_v.y = max(max_v.y, co.y)
            max_v.z = max(max_v.z, co.z)
    return min_v, max_v


def _bake_world_transforms(bpy: Any, mesh_objs: list[Any]) -> None:
    """Flatten glTF importer wrapper hierarchies and bake world transforms into mesh vertices."""
    bpy.context.view_layer.update()
    for obj in mesh_objs:
        mesh = obj.data
        if mesh is None:
            continue
        mw = obj.matrix_world.copy()
        obj.parent = None
        obj.matrix_world = Matrix.Identity(4)
        mesh.transform(mw)
        mesh.update()

    # Remove now-unused empty wrapper nodes from glTF import
    for obj in list(bpy.context.scene.objects):
        if obj.type == "EMPTY" and len(obj.children) == 0:
            bpy.data.objects.remove(obj, do_unlink=True)
    bpy.context.view_layer.update()


def edit_model(bpy: Any, params: dict[str, Any]) -> None:
    max_tex = int(params.get("maxTextureSize", 1024))
    pre_rot = params.get("preRotationDeg")  # optional [rx, ry, rz] in degrees
    primary_mesh_name = params.get("primaryMeshName")
    min_island_frac = float(params.get("minIslandFraction", 0.005))
    target_triangles = int(params.get("targetTriangles", 0))
    explicit_decimate = float(params.get("decimateRatio", 1.0))
    roughness_mult = float(params.get("roughnessScale", 1.0))
    metallic_mult = float(params.get("metallicScale", 1.0))
    emissive_strength = float(params.get("emissiveStrength", 0.0))
    emissive_color = params.get("emissiveColor")  # optional [r, g, b] in linear 0..1
    trim_bottom_frac = float(params.get("trimBottomFraction", 0.0))
    bake_target_height = params.get("bakeTargetHeight")  # optional float in meters
    bake_target_max_extent = params.get("bakeTargetMaxExtent")  # optional float in meters
    bake_pivot = params.get("bakePivot")  # optional "bottom-center" | "center"
    post_center_offset = params.get("postCenterAndOffset")  # optional [ox, oy, oz] in meters

    # 1. Downscale packed textures cleanly before export + KTX2 encoding
    if max_tex > 0:
        for img in bpy.data.images:
            w, h = img.size[0], img.size[1]
            if w > max_tex or h > max_tex:
                scale = min(max_tex / float(w), max_tex / float(h))
                nw = max(64, int(round(w * scale)))
                nh = max(64, int(round(h * scale)))
                nw = max(64, (nw // 4) * 4)
                nh = max(64, (nh // 4) * 4)
                img.scale(nw, nh)
                img.pack()

    # 2. Flatten importer hierarchy and bake world transforms + preRotationDeg into vertices
    mesh_objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    _bake_world_transforms(bpy, mesh_objs)

    if isinstance(pre_rot, list) and len(pre_rot) == 3:
        rx, ry, rz = (math.radians(float(v)) for v in pre_rot)
        rot_mat = Euler((rx, ry, rz), "XYZ").to_matrix().to_4x4()
        for obj in mesh_objs:
            if obj.data is not None:
                obj.data.transform(rot_mat)
                obj.data.update()

    # 3. Weld UV-seam verts, strip stray floater specks, enforce smooth shading, tune materials
    largest_mesh = None
    largest_polys = -1
    total_tris = 0

    for obj in mesh_objs:
        mesh = obj.data
        if mesh is None:
            continue
        weld_and_clean_mesh(mesh, min_island_frac)

        if trim_bottom_frac > 0.0 and len(mesh.vertices) > 16:
            zs = [v.co.z for v in mesh.vertices]
            z_min, z_max = min(zs), max(zs)
            z_cut = z_min + (z_max - z_min) * trim_bottom_frac
            bm_cut = bmesh.new()
            bm_cut.from_mesh(mesh)
            bm_cut.verts.ensure_lookup_table()
            del_verts = [v for v in bm_cut.verts if v.co.z < z_cut]
            if del_verts and len(del_verts) < len(bm_cut.verts) - 16:
                bmesh.ops.delete(bm_cut, geom=del_verts, context="VERTS")
                bm_cut.to_mesh(mesh)
                mesh.update()
            bm_cut.free()

        poly_count = len(mesh.polygons)
        if poly_count > 0:
            mesh.polygons.foreach_set("use_smooth", [True] * poly_count)
            mesh.update()
            tri_est = sum(max(1, len(p.vertices) - 2) for p in mesh.polygons)
            total_tris += tri_est
        if poly_count > largest_polys:
            largest_polys = poly_count
            largest_mesh = obj

        for mat in mesh.materials:
            if mat is None or not mat.use_nodes or mat.node_tree is None:
                continue
            bsdf = mat.node_tree.nodes.get("Principled BSDF")
            if bsdf is None:
                continue
            if abs(roughness_mult - 1.0) > 1e-4 and not bsdf.inputs["Roughness"].is_linked:
                bsdf.inputs["Roughness"].default_value = max(
                    0.05, min(1.0, bsdf.inputs["Roughness"].default_value * roughness_mult)
                )
            if abs(metallic_mult - 1.0) > 1e-4 and not bsdf.inputs["Metallic"].is_linked:
                bsdf.inputs["Metallic"].default_value = max(
                    0.0, min(1.0, bsdf.inputs["Metallic"].default_value * metallic_mult)
                )
            if emissive_strength > 0.0 and "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emissive_strength
                emission_color_input = bsdf.inputs.get("Emission Color")
                if emission_color_input is not None:
                    if isinstance(emissive_color, list) and len(emissive_color) == 3:
                        emission_color_input.default_value = (
                            float(emissive_color[0]),
                            float(emissive_color[1]),
                            float(emissive_color[2]),
                            1.0,
                        )
                    elif not emission_color_input.is_linked:
                        base_color_input = bsdf.inputs.get("Base Color")
                        if base_color_input is not None and base_color_input.is_linked:
                            src_socket = base_color_input.links[0].from_socket
                            mat.node_tree.links.new(src_socket, emission_color_input)
                        elif base_color_input is not None:
                            emission_color_input.default_value = base_color_input.default_value

    # 4. Bake normalized scale & pivot directly into vertices so glTF nodes keep identity transform
    if mesh_objs and (
        bake_target_height is not None
        or bake_target_max_extent is not None
        or bake_pivot is not None
        or post_center_offset is not None
    ):
        min_v, max_v = _compute_mesh_bounds(mesh_objs)
        dims = max_v - min_v
        sf = 1.0
        if bake_target_height is not None and dims.z > 1e-6:
            sf = float(bake_target_height) / dims.z
        elif bake_target_max_extent is not None:
            max_dim = max(dims.x, dims.y, dims.z)
            if max_dim > 1e-6:
                sf = float(bake_target_max_extent) / max_dim
        if abs(sf - 1.0) > 1e-6:
            scale_mat = Matrix.Scale(sf, 4)
            for obj in mesh_objs:
                if obj.data is not None:
                    obj.data.transform(scale_mat)
                    obj.data.update()
            min_v, max_v = _compute_mesh_bounds(mesh_objs)

        shift: Vector | None = None
        if isinstance(post_center_offset, list) and len(post_center_offset) == 3:
            center = (min_v + max_v) * 0.5
            target_c = Vector(
                (
                    float(post_center_offset[0]),
                    float(post_center_offset[1]),
                    float(post_center_offset[2]),
                )
            )
            shift = target_c - center
        elif bake_pivot in ("bottom-center", "center"):
            cx = (min_v.x + max_v.x) * 0.5
            cy = (min_v.y + max_v.y) * 0.5
            cz = min_v.z if bake_pivot == "bottom-center" else (min_v.z + max_v.z) * 0.5
            shift = Vector((-cx, -cy, -cz))

        if shift is not None and shift.length > 1e-7:
            t_mat = Matrix.Translation(shift)
            for obj in mesh_objs:
                if obj.data is not None:
                    obj.data.transform(t_mat)
                    obj.data.update()

    # 5. Exact targetTriangles (or explicit decimateRatio) Collapse Decimation preserving UVs & smooth normals
    ratio = 1.0
    if target_triangles > 0 and total_tris > target_triangles:
        ratio = max(0.03, min(0.99, float(target_triangles) / float(total_tris)))
    elif 0.0 < explicit_decimate < 0.9999:
        ratio = explicit_decimate

    if 0.0 < ratio < 0.9999:
        for obj in mesh_objs:
            if obj.data is None or len(obj.data.polygons) < 64:
                continue
            mod = obj.modifiers.new(name="_SLXG_EditDecimate", type="DECIMATE")
            mod.decimate_type = "COLLAPSE"
            mod.ratio = ratio
            if hasattr(mod, "use_collapse_triangulate"):
                mod.use_collapse_triangulate = True

    if isinstance(primary_mesh_name, str) and primary_mesh_name and largest_mesh is not None:
        largest_mesh.name = primary_mesh_name

    bpy.context.view_layer.update()
