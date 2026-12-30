"""Blender post-processing editScript for Hunyuan3D-2.1-mlx generated hero models in Primal Survival.

Normalizes imported AI PBR .glb assets for Babylon.js + Xbox Series X|S WebView2:
  - Welds coincident UV-seam vertices via bmesh.ops.remove_doubles (preserving per-loop UVs!)
    so meshes are watertight for smooth normals, island filtering, and clean decimation.
  - Strips genuinely detached tiny floating dust/speck islands via bmesh BFS component filter.
  - Downscales oversized 2048px+ packed textures to target maxTextureSize (default 1024px)
    before KTX2/Basis Universal compression.
  - Applies optional XYZ Euler pre-rotation (in degrees), optional primary mesh naming,
    roughness/metallic scaling, and optional emissiveStrength/emissiveColor boost (e.g.
    glowing alien obelisk core, campfire embers, or smelting forge mouth).
"""

from __future__ import annotations

from collections import deque
import math
from typing import Any

import bmesh
from mathutils import Euler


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


def edit_model(bpy: Any, params: dict[str, Any]) -> None:
    max_tex = int(params.get("maxTextureSize", 1024))
    max_orm_tex = int(params.get("maxOrmTextureSize", min(512, max_tex) if max_tex > 0 else 512))
    pre_rot = params.get("preRotationDeg")  # optional [rx, ry, rz] in degrees
    primary_mesh_name = params.get("primaryMeshName")
    min_island_frac = float(params.get("minIslandFraction", 0.005))
    roughness_mult = float(params.get("roughnessScale", 1.0))
    metallic_mult = float(params.get("metallicScale", 1.0))
    emissive_strength = float(params.get("emissiveStrength", 0.0))
    emissive_color = params.get("emissiveColor")  # optional [r, g, b] in linear 0..1
    trim_bottom_frac = float(params.get("trimBottomFraction", 0.0))

    # 1. Downscale packed textures cleanly before export + KTX2 encoding.
    #    Keep sRGB Base Color maps at maxTextureSize (1024px) for crisp silhouette/surface detail,
    #    while downscaling linear Non-Color ORM maps to maxOrmTextureSize (512px) for 4x smaller
    #    download, 4x faster KTX2 WASM transcode, and 4x lower VRAM with zero visual loss.
    if max_tex > 0:
        color_images: set[Any] = set()
        for mat in bpy.data.materials:
            if not mat or not mat.use_nodes or not mat.node_tree:
                continue
            for node in mat.node_tree.nodes:
                if node.type == "TEX_IMAGE" and node.image is not None:
                    for link in node.outputs["Color"].links:
                        if link.to_socket.name in ("Base Color", "Emission Color"):
                            color_images.add(node.image)

        for img in bpy.data.images:
            w, h = img.size[0], img.size[1]
            is_color = img in color_images or img.colorspace_settings.name == "sRGB"
            limit = max_tex if is_color else min(max_tex, max_orm_tex)
            if limit > 0 and (w > limit or h > limit):
                scale = min(limit / float(w), limit / float(h))
                nw = max(64, int(round(w * scale)))
                nh = max(64, int(round(h * scale)))
                nw = max(64, (nw // 4) * 4)
                nh = max(64, (nh // 4) * 4)
                img.scale(nw, nh)
                img.pack()

    # 2. Optional pre-rotation on root objects before runner's facingRotationDeg / targetHeight
    mesh_objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    roots = [
        o
        for o in bpy.context.scene.objects
        if o.parent is None and o.type in ("MESH", "EMPTY", "ARMATURE")
    ]
    if isinstance(pre_rot, list) and len(pre_rot) == 3:
        rx, ry, rz = (math.radians(float(v)) for v in pre_rot)
        rot_mat = Euler((rx, ry, rz), "XYZ").to_matrix().to_4x4()
        for obj in roots:
            obj.matrix_world = rot_mat @ obj.matrix_world

    # 3. Weld UV-seam verts, strip stray floater specks, enforce smooth shading, rename primary mesh
    largest_mesh = None
    largest_polys = -1
    for obj in mesh_objs:
        mesh = obj.data
        if mesh is None:
            continue
        weld_and_clean_mesh(mesh, min_island_frac)

        # Optional clean bottom-skirt trim (e.g. removes wispy root skirts on AI palms so trunks plant cleanly in sand)
        if trim_bottom_frac > 0.0 and len(mesh.vertices) > 16:
            zs = [(obj.matrix_world @ v.co).z for v in mesh.vertices]
            z_min, z_max = min(zs), max(zs)
            z_cut = z_min + (z_max - z_min) * trim_bottom_frac
            bm_cut = bmesh.new()
            bm_cut.from_mesh(mesh)
            bm_cut.verts.ensure_lookup_table()
            mw = obj.matrix_world
            del_verts = [v for v in bm_cut.verts if (mw @ v.co).z < z_cut]
            if del_verts and len(del_verts) < len(bm_cut.verts) - 16:
                bmesh.ops.delete(bm_cut, geom=del_verts, context="VERTS")
                bm_cut.to_mesh(mesh)
                mesh.update()
            bm_cut.free()

        poly_count = len(mesh.polygons)
        if poly_count > 0:
            mesh.polygons.foreach_set("use_smooth", [True] * poly_count)
            mesh.update()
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

    if isinstance(primary_mesh_name, str) and primary_mesh_name and largest_mesh is not None:
        largest_mesh.name = primary_mesh_name

    bpy.context.view_layer.update()
