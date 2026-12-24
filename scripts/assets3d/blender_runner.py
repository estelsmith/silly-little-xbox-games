"""Headless Blender runner for Silly Little Xbox Games 3D asset pipeline.

Invoked via:
    blender --background --factory-startup --python scripts/assets3d/blender_runner.py -- <config.json>

Supports procedural Python generators (.py), existing Blender projects (.blend),
and raw glTF/GLB imports (.glb/.gltf) with optional post-processing edit scripts.
Exports a clean, normalized glTF 2.0 binary (.glb) and renders 4 studio turntable
views (plus an optional high-res hero beauty render) for visual inspection.
"""

from __future__ import annotations

import importlib.util
import json
import math
import os
import sys
from pathlib import Path
from typing import Any

import bpy
from mathutils import Euler, Vector


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def load_python_module(script_path: str, module_name: str) -> Any:
    spec = importlib.util.spec_from_file_location(module_name, script_path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Unable to load Python script: {script_path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[module_name] = module
    spec.loader.exec_module(module)
    return module


def load_source(source_path: str, params: dict[str, Any]) -> None:
    ext = Path(source_path).suffix.lower()
    if ext == ".py":
        clear_scene()
        module = load_python_module(source_path, "_slxg_model_source")
        build_fn = getattr(module, "build_model", None)
        if callable(build_fn):
            build_fn(bpy, params)
    elif ext == ".blend":
        bpy.ops.wm.open_mainfile(filepath=source_path)
    elif ext in (".glb", ".gltf"):
        clear_scene()
        bpy.ops.import_scene.gltf(filepath=source_path)
    else:
        raise RuntimeError(f"Unsupported 3D source extension: {ext}")


def run_edit_script(edit_script_path: str, params: dict[str, Any]) -> None:
    module = load_python_module(edit_script_path, "_slxg_model_edit")
    edit_fn = getattr(module, "edit_model", None)
    if callable(edit_fn):
        edit_fn(bpy, params)


def collect_export_objects() -> list[bpy.types.Object]:
    """Collect mesh, armature, and ancestor empty objects (excluding cameras/lights)."""
    keep: set[bpy.types.Object] = set()
    for obj in bpy.context.scene.objects:
        if obj.type in ("MESH", "ARMATURE"):
            keep.add(obj)
            parent = obj.parent
            while parent is not None:
                if parent.type in ("EMPTY", "MESH", "ARMATURE"):
                    keep.add(parent)
                parent = parent.parent
    return sorted(keep, key=lambda o: o.name)


def get_root_objects(objects: list[bpy.types.Object]) -> list[bpy.types.Object]:
    obj_set = set(objects)
    return [obj for obj in objects if obj.parent is None or obj.parent not in obj_set]


def compute_world_bounds(objects: list[bpy.types.Object]) -> tuple[Vector, Vector]:
    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()

    min_v = Vector((math.inf, math.inf, math.inf))
    max_v = Vector((-math.inf, -math.inf, -math.inf))
    found_any = False

    for obj in objects:
        if obj.type != "MESH":
            continue
        eval_obj = obj.evaluated_get(depsgraph)
        mesh = eval_obj.to_mesh()
        try:
            if not mesh.vertices:
                continue
            mat = eval_obj.matrix_world
            for vert in mesh.vertices:
                co = mat @ vert.co
                min_v.x = min(min_v.x, co.x)
                min_v.y = min(min_v.y, co.y)
                min_v.z = min(min_v.z, co.z)
                max_v.x = max(max_v.x, co.x)
                max_v.y = max(max_v.y, co.y)
                max_v.z = max(max_v.z, co.z)
                found_any = True
        finally:
            eval_obj.to_mesh_clear()

    if not found_any:
        raise RuntimeError("No mesh vertices found in exported model objects")
    return min_v, max_v


def apply_normalization(objects: list[bpy.types.Object], config: dict[str, Any]) -> None:
    roots = get_root_objects(objects)

    facing_deg = float(config.get("facingRotationDeg", 0.0))
    if abs(facing_deg) > 1e-6:
        rot = Euler((0.0, 0.0, math.radians(facing_deg)), "XYZ").to_matrix().to_4x4()
        for obj in roots:
            obj.matrix_world = rot @ obj.matrix_world

    decimate_ratio = float(config.get("decimateRatio", 1.0))
    if 0.0 < decimate_ratio < 0.9999:
        for obj in objects:
            if obj.type != "MESH":
                continue
            mod = obj.modifiers.new(name="_SLXG_Decimate", type="DECIMATE")
            mod.decimate_type = "COLLAPSE"
            mod.ratio = decimate_ratio

    if bool(config.get("flatShading", False)):
        for obj in objects:
            if obj.type == "MESH" and obj.data and len(obj.data.polygons) > 0:
                obj.data.polygons.foreach_set(
                    "use_smooth", [False] * len(obj.data.polygons)
                )
                obj.data.update()

    target_height = config.get("targetHeight")
    target_max_extent = config.get("targetMaxExtent")
    if target_height is not None or target_max_extent is not None:
        min_v, max_v = compute_world_bounds(objects)
        dims = max_v - min_v
        scale_factor = 1.0
        if target_height is not None and dims.z > 1e-6:
            scale_factor = float(target_height) / dims.z
        elif target_max_extent is not None:
            max_dim = max(dims.x, dims.y, dims.z)
            if max_dim > 1e-6:
                scale_factor = float(target_max_extent) / max_dim
        if abs(scale_factor - 1.0) > 1e-6:
            for obj in roots:
                obj.location *= scale_factor
                obj.scale *= scale_factor

    pivot = str(config.get("pivot", "bottom-center"))
    if pivot in ("bottom-center", "center"):
        min_v, max_v = compute_world_bounds(objects)
        cx = (min_v.x + max_v.x) * 0.5
        cy = (min_v.y + max_v.y) * 0.5
        cz = min_v.z if pivot == "bottom-center" else (min_v.z + max_v.z) * 0.5
        offset = Vector((-cx, -cy, -cz))
        for obj in roots:
            obj.location += offset

    bpy.context.view_layer.update()


def configure_material_backface_culling(
    objects: list[bpy.types.Object],
    double_sided_materials: set[str],
) -> None:
    """Enable backface culling by default so glTF exports omit doubleSided: true on solid meshes."""
    seen: set[bpy.types.Material] = set()
    for obj in objects:
        if obj.type != "MESH" or obj.data is None:
            continue
        for mat in obj.data.materials:
            if mat is None or mat in seen:
                continue
            seen.add(mat)
            mat.use_backface_culling = mat.name not in double_sided_materials


def export_glb(
    objects: list[bpy.types.Object],
    out_glb_path: str,
    export_animations: bool,
    double_sided_materials: set[str],
) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(out_glb_path)), exist_ok=True)
    configure_material_backface_culling(objects, double_sided_materials)

    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    if objects:
        bpy.context.view_layer.objects.active = objects[0]

    has_armature = any(obj.type == "ARMATURE" for obj in objects)
    has_shape_keys = any(
        obj.type == "MESH" and obj.data is not None and obj.data.shape_keys is not None
        for obj in objects
    )
    has_uvs = any(
        obj.type == "MESH" and obj.data is not None and len(obj.data.uv_layers) > 0
        for obj in objects
    )
    has_vertex_colors = any(
        obj.type == "MESH"
        and obj.data is not None
        and len(getattr(obj.data, "color_attributes", ())) > 0
        for obj in objects
    )

    export_kwargs: dict[str, Any] = {
        "filepath": out_glb_path,
        "export_format": "GLB",
        "use_selection": True,
        "export_yup": True,
        "export_apply": not export_animations and not has_armature and not has_shape_keys,
        "export_materials": "EXPORT",
        "export_normals": True,
        "export_texcoords": has_uvs,
        "export_tangents": False,
        "export_skins": export_animations or has_armature,
        "export_morph": export_animations or has_shape_keys,
        "export_animations": export_animations,
        "export_cameras": False,
        "export_lights": False,
    }

    supported_props = {
        prop.identifier for prop in bpy.ops.export_scene.gltf.get_rna_type().properties
    }
    if "export_vertex_color" in supported_props:
        export_kwargs["export_vertex_color"] = "MATERIAL" if has_vertex_colors else "NONE"
    if "export_shared_accessors" in supported_props:
        export_kwargs["export_shared_accessors"] = True

    bpy.ops.export_scene.gltf(**export_kwargs)


def create_sun_light(
    name: str,
    energy: float,
    color: tuple[float, float, float],
    azimuth_deg: float,
    elevation_deg: float,
    angle_deg: float,
) -> bpy.types.Object:
    light_data = bpy.data.lights.new(name=name, type="SUN")
    light_data.energy = energy
    light_data.color = color
    light_data.angle = math.radians(angle_deg)
    light_obj = bpy.data.objects.new(name=name, object_data=light_data)
    bpy.context.scene.collection.objects.link(light_obj)

    az = math.radians(azimuth_deg)
    el = math.radians(elevation_deg)
    direction = Vector(
        (
            math.cos(el) * math.sin(az),
            -math.cos(el) * math.cos(az),
            math.sin(el),
        )
    )
    light_obj.rotation_euler = (-direction).to_track_quat("-Z", "Y").to_euler()
    return light_obj


def setup_studio_and_render(
    objects: list[bpy.types.Object],
    views_dir: str,
    hero_out_path: str | None,
) -> list[dict[str, str]]:
    scene = bpy.context.scene
    min_v, max_v = compute_world_bounds(objects)
    center = (min_v + max_v) * 0.5
    dims = max_v - min_v
    radius = max(0.08, dims.length * 0.5)

    # Remove any lights/cameras left over from .blend files so renders are consistent
    for obj in list(scene.objects):
        if obj.type in ("CAMERA", "LIGHT"):
            bpy.data.objects.remove(obj, do_unlink=True)

    # Dark slate studio world with gentle ambient fill
    world = bpy.data.worlds.new("_SLXG_StudioWorld")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    if nt is not None:
        bg = nt.nodes.get("Background")
        if bg is not None:
            bg.inputs[0].default_value = (0.085, 0.115, 0.175, 1.0)
            bg.inputs[1].default_value = 0.55

    # Subtle matte studio pedestal disc right beneath model base
    floor_radius = max(radius * 4.5, 2.0)
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=64,
        radius=floor_radius,
        depth=max(0.02, radius * 0.04),
        location=(center.x, center.y, min_v.z - max(0.01, radius * 0.02) - 0.002),
    )
    floor_obj = bpy.context.active_object
    floor_obj.name = "_SLXG_StudioFloor"
    floor_mat = bpy.data.materials.new("_SLXG_StudioFloorMat")
    floor_mat.use_nodes = True
    bsdf = floor_mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        bsdf.inputs["Base Color"].default_value = (0.12, 0.16, 0.23, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.88
    floor_obj.data.materials.append(floor_mat)

    # Scale-invariant 3-point sun lighting rig
    create_sun_light("_SLXG_KeyLight", 3.4, (1.0, 0.96, 0.88), -38.0, 44.0, 10.0)
    create_sun_light("_SLXG_FillLight", 1.15, (0.78, 0.88, 1.0), 118.0, 26.0, 28.0)
    create_sun_light("_SLXG_RimLight", 1.65, (0.88, 0.95, 1.0), 152.0, 50.0, 14.0)

    # Render engine settings
    scene.render.engine = "BLENDER_EEVEE"
    if hasattr(scene, "eevee"):
        if hasattr(scene.eevee, "taa_render_samples"):
            scene.eevee.taa_render_samples = 24
        if hasattr(scene.eevee, "use_shadows"):
            scene.eevee.use_shadows = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.film_transparent = False
    scene.view_settings.exposure = 0.05

    cam_data = bpy.data.cameras.new("_SLXG_StudioCamera")
    cam_data.lens = 50.0
    cam_data.sensor_width = 36.0
    cam_obj = bpy.data.objects.new("_SLXG_StudioCamera", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    hfov = 2.0 * math.atan((cam_data.sensor_width * 0.5) / cam_data.lens)
    base_dist = (radius / math.sin(hfov * 0.5)) * 1.18
    cam_data.clip_start = max(0.005, base_dist * 0.02)
    cam_data.clip_end = max(100.0, base_dist * 12.0)

    def aim_camera(azimuth_deg: float, elevation_deg: float, dist_scale: float = 1.0) -> None:
        az = math.radians(azimuth_deg)
        el = math.radians(elevation_deg)
        d = base_dist * dist_scale
        # Blender default front is -Y, right is +X, up is +Z
        cam_pos = center + Vector(
            (
                d * math.cos(el) * math.sin(az),
                -d * math.cos(el) * math.cos(az),
                d * math.sin(el),
            )
        )
        cam_obj.location = cam_pos
        cam_obj.rotation_euler = (center - cam_pos).to_track_quat("-Z", "Y").to_euler()

    os.makedirs(views_dir, exist_ok=True)
    scene.render.resolution_x = 512
    scene.render.resolution_y = 512
    scene.render.resolution_percentage = 100

    view_specs = [
        ("hero_front", "3/4 FRONT", 34.0, 22.0, 1.0),
        ("hero_rear", "3/4 REAR", -142.0, 22.0, 1.0),
        ("side_profile", "SIDE PROFILE", 90.0, 6.0, 1.04),
        ("top_view", "HIGH TOP", 24.0, 62.0, 1.06),
    ]

    rendered: list[dict[str, str]] = []
    for slug, label, az, el, scale in view_specs:
        aim_camera(az, el, scale)
        out_png = os.path.join(views_dir, f"{slug}.png")
        scene.render.filepath = out_png
        bpy.ops.render.render(write_still=True)
        rendered.append({"slug": slug, "label": label, "path": out_png})

    if hero_out_path:
        os.makedirs(os.path.dirname(os.path.abspath(hero_out_path)), exist_ok=True)
        scene.render.resolution_x = 1280
        scene.render.resolution_y = 720
        cam_data.lens = 52.0
        aim_camera(36.0, 20.0, 0.94)
        scene.render.filepath = hero_out_path
        bpy.ops.render.render(write_still=True)

    return rendered


def main() -> None:
    if "--" not in sys.argv:
        raise RuntimeError("Missing '-- <config.json>' argument")
    idx = sys.argv.index("--")
    if idx + 1 >= len(sys.argv):
        raise RuntimeError("Missing config.json path after '--'")

    config_path = sys.argv[idx + 1]
    with open(config_path, "r", encoding="utf-8") as fh:
        config = json.load(fh)

    source_path = os.path.abspath(config["sourcePath"])
    params = config.get("params") or {}
    if not isinstance(params, dict):
        params = {}

    load_source(source_path, params)

    edit_script = config.get("editScriptPath")
    if edit_script:
        run_edit_script(os.path.abspath(edit_script), params)

    objects = collect_export_objects()
    if not objects:
        raise RuntimeError(f"No mesh objects created or loaded from {source_path}")

    double_sided_raw = config.get("doubleSidedMaterials") or []
    double_sided_materials = {
        str(name) for name in double_sided_raw if isinstance(name, str) and name
    }

    apply_normalization(objects, config)
    export_glb(
        objects,
        config["outGlbPath"],
        bool(config.get("exportAnimations", False)),
        double_sided_materials,
    )

    views_dir = config.get("viewsDir")
    hero_out_path = config.get("heroOutPath")
    if views_dir:
        setup_studio_and_render(objects, views_dir, hero_out_path)


if __name__ == "__main__":
    main()
