"""Reusable Blender post-processing helpers for AI-generated / imported PBR .glb meshes.

Designed for Babylon.js + Xbox Series X|S WebView2 asset pipelines:
  - Flattens glTF importer wrapper hierarchies and bakes world transforms + optional pre-rotation
    directly into mesh vertices so exported nodes retain clean identity transforms.
  - Welds coincident UV-seam vertices via `bmesh.ops.remove_doubles` (preserving per-loop UVs)
    and strips detached floating dust/speck islands via connected-component BFS.
  - Downscales oversized packed textures to a 4px-aligned `maxTextureSize` before KTX2 encoding.
  - Normalizes scale (`targetHeight` / `targetMaxExtent`) and pivot (`bottom-center` / `center`
    / explicit `postCenterAndOffset`) directly into vertices.
  - Decimates dense meshes to an exact `targetTriangles` budget (or explicit `decimateRatio`).

Can be imported by game-specific Blender scripts or referenced directly as an `editScript`
(exposes `edit_model(bpy, params)`).
"""

from __future__ import annotations

from collections import deque
import math
from typing import Any

import bmesh
from mathutils import Euler, Matrix, Vector


def weld_and_strip_floaters(
    mesh: Any,
    *,
    weld_dist: float = 1e-5,
    min_face_fraction: float = 0.005,
    min_faces_floor: int = 8,
) -> int:
    """Weld coincident UV-split vertices (preserving loop UVs) and remove tiny floater islands.

    Returns the number of deleted floater faces.
    """
    if len(mesh.polygons) < 32:
        return 0
    bm = bmesh.new()
    bm.from_mesh(mesh)

    # Blender stores UVs per face-corner loop, so welding coincident vertices makes geometry
    # watertight for smooth normals, BFS island filtering, and decimation without breaking UV seams.
    if weld_dist > 0.0:
        bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=float(weld_dist))
    bm.faces.ensure_lookup_table()

    removed = 0
    if min_face_fraction > 0.0 and len(bm.faces) >= 32:
        total_faces = len(bm.faces)
        min_faces = max(int(min_faces_floor), int(total_faces * min_face_fraction))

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


def downscale_packed_textures(
    bpy: Any,
    max_texture_size: int = 1024,
    *,
    min_dim: int = 64,
    align_multiple: int = 4,
) -> int:
    """Downscale packed Blender images exceeding `max_texture_size` (4px-aligned for KTX2).

    Returns the number of resized images.
    """
    if max_texture_size <= 0:
        return 0
    resized = 0
    align = max(1, int(align_multiple))
    floor_dim = max(align, int(min_dim))

    for img in bpy.data.images:
        w, h = int(img.size[0]), int(img.size[1])
        if w <= 0 or h <= 0:
            continue
        if w > max_texture_size or h > max_texture_size:
            scale = min(max_texture_size / float(w), max_texture_size / float(h))
            nw = max(floor_dim, int(round(w * scale)))
            nh = max(floor_dim, int(round(h * scale)))
            nw = max(floor_dim, (nw // align) * align)
            nh = max(floor_dim, (nh // align) * align)
            img.scale(nw, nh)
            img.pack()
            resized += 1
    return resized


def compute_mesh_bounds(mesh_objs: list[Any]) -> tuple[Vector, Vector]:
    """Compute world-space axis-aligned bounding box across `mesh_objs`."""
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


def bake_world_transforms(
    bpy: Any,
    mesh_objs: list[Any],
    *,
    pre_rotation_deg: list[float] | tuple[float, float, float] | None = None,
) -> None:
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

    for obj in list(bpy.context.scene.objects):
        if obj.type == "EMPTY" and len(obj.children) == 0:
            bpy.data.objects.remove(obj, do_unlink=True)

    if pre_rotation_deg is not None and len(pre_rotation_deg) == 3:
        rx, ry, rz = (math.radians(float(v)) for v in pre_rotation_deg)
        rot_mat = Euler((rx, ry, rz), "XYZ").to_matrix().to_4x4()
        for obj in mesh_objs:
            if obj.data is not None:
                obj.data.transform(rot_mat)
                obj.data.update()

    bpy.context.view_layer.update()


def trim_mesh_bottom(mesh: Any, trim_bottom_fraction: float) -> int:
    """Remove vertices in the bottom `trim_bottom_fraction` of Z height (e.g. stray plinth/base)."""
    if trim_bottom_fraction <= 0.0 or len(mesh.vertices) <= 16:
        return 0
    zs = [v.co.z for v in mesh.vertices]
    z_min, z_max = min(zs), max(zs)
    z_cut = z_min + (z_max - z_min) * float(trim_bottom_fraction)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    del_verts = [v for v in bm.verts if v.co.z < z_cut]
    removed = 0
    if del_verts and len(del_verts) < len(bm.verts) - 16:
        removed = len(del_verts)
        bmesh.ops.delete(bm, geom=del_verts, context="VERTS")
        bm.to_mesh(mesh)
        mesh.update()
    bm.free()
    return removed


def normalize_scale_and_pivot(
    mesh_objs: list[Any],
    *,
    target_height: float | None = None,
    target_max_extent: float | None = None,
    pivot: str | None = None,
    center_offset: list[float] | tuple[float, float, float] | None = None,
) -> None:
    """Bake uniform scale and pivot alignment directly into mesh vertices."""
    if not mesh_objs:
        return
    if (
        target_height is None
        and target_max_extent is None
        and pivot is None
        and center_offset is None
    ):
        return

    min_v, max_v = compute_mesh_bounds(mesh_objs)
    if not math.isfinite(min_v.x):
        return
    dims = max_v - min_v
    scale_factor = 1.0
    if target_height is not None and dims.z > 1e-6:
        scale_factor = float(target_height) / dims.z
    elif target_max_extent is not None:
        max_dim = max(dims.x, dims.y, dims.z)
        if max_dim > 1e-6:
            scale_factor = float(target_max_extent) / max_dim

    if abs(scale_factor - 1.0) > 1e-6:
        scale_mat = Matrix.Scale(scale_factor, 4)
        for obj in mesh_objs:
            if obj.data is not None:
                obj.data.transform(scale_mat)
                obj.data.update()
        min_v, max_v = compute_mesh_bounds(mesh_objs)

    shift: Vector | None = None
    if center_offset is not None and len(center_offset) == 3:
        center = (min_v + max_v) * 0.5
        target_c = Vector((float(center_offset[0]), float(center_offset[1]), float(center_offset[2])))
        shift = target_c - center
    elif pivot in ("bottom-center", "center"):
        cx = (min_v.x + max_v.x) * 0.5
        cy = (min_v.y + max_v.y) * 0.5
        cz = min_v.z if pivot == "bottom-center" else (min_v.z + max_v.z) * 0.5
        shift = Vector((-cx, -cy, -cz))

    if shift is not None and shift.length > 1e-7:
        t_mat = Matrix.Translation(shift)
        for obj in mesh_objs:
            if obj.data is not None:
                obj.data.transform(t_mat)
                obj.data.update()


def apply_target_triangle_decimate(
    mesh_objs: list[Any],
    *,
    target_triangles: int = 0,
    decimate_ratio: float = 1.0,
    min_polys: int = 64,
    apply_modifier: bool = False,
    bpy: Any | None = None,
) -> float:
    """Attach (and optionally apply) a Collapse Decimate modifier to hit `target_triangles`.

    Returns the effective decimation ratio in (0, 1].
    """
    total_tris = 0
    for obj in mesh_objs:
        mesh = obj.data
        if mesh is None:
            continue
        total_tris += sum(max(1, len(p.vertices) - 2) for p in mesh.polygons)

    ratio = 1.0
    if target_triangles > 0 and total_tris > target_triangles:
        ratio = max(0.03, min(0.99, float(target_triangles) / float(total_tris)))
    elif 0.0 < decimate_ratio < 0.9999:
        ratio = float(decimate_ratio)

    if 0.0 < ratio < 0.9999:
        for obj in mesh_objs:
            if obj.data is None or len(obj.data.polygons) < min_polys:
                continue
            mod = obj.modifiers.new(name="_SLXG_Decimate", type="DECIMATE")
            mod.decimate_type = "COLLAPSE"
            mod.ratio = ratio
            if hasattr(mod, "use_collapse_triangulate"):
                mod.use_collapse_triangulate = True
            if apply_modifier and bpy is not None:
                bpy.ops.object.select_all(action="DESELECT")
                obj.select_set(True)
                bpy.context.view_layer.objects.active = obj
                bpy.ops.object.modifier_apply(modifier=mod.name)

    return ratio


def tune_principled_materials(
    mesh_objs: list[Any],
    *,
    roughness_scale: float = 1.0,
    metallic_scale: float = 1.0,
    emissive_strength: float = 0.0,
    emissive_color: list[float] | tuple[float, float, float] | None = None,
) -> None:
    """Adjust scalar roughness, metallic, and emission parameters on Principled BSDF materials."""
    seen: set[int] = set()
    for obj in mesh_objs:
        if obj.data is None:
            continue
        for mat in obj.data.materials:
            if mat is None or id(mat) in seen or not mat.use_nodes or mat.node_tree is None:
                continue
            seen.add(id(mat))
            bsdf = mat.node_tree.nodes.get("Principled BSDF")
            if bsdf is None:
                continue
            if abs(roughness_scale - 1.0) > 1e-4 and not bsdf.inputs["Roughness"].is_linked:
                bsdf.inputs["Roughness"].default_value = max(
                    0.05, min(1.0, bsdf.inputs["Roughness"].default_value * roughness_scale)
                )
            if abs(metallic_scale - 1.0) > 1e-4 and not bsdf.inputs["Metallic"].is_linked:
                bsdf.inputs["Metallic"].default_value = max(
                    0.0, min(1.0, bsdf.inputs["Metallic"].default_value * metallic_scale)
                )
            if emissive_strength > 0.0 and "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = float(emissive_strength)
                emission_color_input = bsdf.inputs.get("Emission Color")
                if emission_color_input is not None:
                    if emissive_color is not None and len(emissive_color) == 3:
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


def cleanup_ai_mesh(bpy: Any, params: dict[str, Any]) -> list[Any]:
    """Run the standard AI-mesh cleanup pipeline and return the scene's mesh objects."""
    max_tex = int(params.get("maxTextureSize", 1024))
    pre_rot = params.get("preRotationDeg")
    primary_mesh_name = params.get("primaryMeshName")
    min_island_frac = float(params.get("minIslandFraction", 0.005))
    target_triangles = int(params.get("targetTriangles", 0))
    explicit_decimate = float(params.get("decimateRatio", 1.0))
    roughness_scale = float(params.get("roughnessScale", 1.0))
    metallic_scale = float(params.get("metallicScale", 1.0))
    emissive_strength = float(params.get("emissiveStrength", 0.0))
    emissive_color = params.get("emissiveColor")
    trim_bottom_frac = float(params.get("trimBottomFraction", 0.0))
    bake_target_height = params.get("bakeTargetHeight")
    bake_target_max_extent = params.get("bakeTargetMaxExtent")
    bake_pivot = params.get("bakePivot")
    post_center_offset = params.get("postCenterAndOffset")
    apply_decimate = bool(params.get("applyDecimate", False))

    downscale_packed_textures(bpy, max_texture_size=max_tex)

    mesh_objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bake_world_transforms(
        bpy,
        mesh_objs,
        pre_rotation_deg=pre_rot if isinstance(pre_rot, list) else None,
    )

    largest_mesh = None
    largest_polys = -1
    for obj in mesh_objs:
        mesh = obj.data
        if mesh is None:
            continue
        weld_and_strip_floaters(mesh, min_face_fraction=min_island_frac)
        if trim_bottom_frac > 0.0:
            trim_mesh_bottom(mesh, trim_bottom_frac)

        poly_count = len(mesh.polygons)
        if poly_count > 0:
            mesh.polygons.foreach_set("use_smooth", [True] * poly_count)
            mesh.update()
        if poly_count > largest_polys:
            largest_polys = poly_count
            largest_mesh = obj

    tune_principled_materials(
        mesh_objs,
        roughness_scale=roughness_scale,
        metallic_scale=metallic_scale,
        emissive_strength=emissive_strength,
        emissive_color=emissive_color if isinstance(emissive_color, list) else None,
    )

    normalize_scale_and_pivot(
        mesh_objs,
        target_height=float(bake_target_height) if bake_target_height is not None else None,
        target_max_extent=(
            float(bake_target_max_extent) if bake_target_max_extent is not None else None
        ),
        pivot=str(bake_pivot) if bake_pivot is not None else None,
        center_offset=post_center_offset if isinstance(post_center_offset, list) else None,
    )

    apply_target_triangle_decimate(
        mesh_objs,
        target_triangles=target_triangles,
        decimate_ratio=explicit_decimate,
        apply_modifier=apply_decimate,
        bpy=bpy,
    )

    if isinstance(primary_mesh_name, str) and primary_mesh_name and largest_mesh is not None:
        largest_mesh.name = primary_mesh_name

    bpy.context.view_layer.update()
    return mesh_objs


def edit_model(bpy: Any, params: dict[str, Any]) -> None:
    """Direct `editScript` entrypoint for `models.json`."""
    cleanup_ai_mesh(bpy, params)
