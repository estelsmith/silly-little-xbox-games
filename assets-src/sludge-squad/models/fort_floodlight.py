"""Procedural Blender UV-PBR generator for the Sludge Squad Floodlight Generator fortification.

Portable 3.10 m tall tactical military field floodlight tower facing -Y (+X right, +Z up),
grounded cleanly at z = 0.0:
  - Heavy welded steel sled skids with upturned front tow toes, rear axle with twin rugged
    rubber mobility wheels (touching z = 0.0), and corner leveling footpads.
  - Weathered military olive-drab armored diesel generator housing with louvered intake vents,
    yellow/black diagonal hazard bumper band, tubular steel roll-cage rails, ribbed vertical
    muffler exhaust stack, and front tactical control panel with glowing amber power LED.
  - 3-stage telescoping galvanized brushed-steel mast stabilized by 3 angled tripod cross-braces,
    locking collars, hand-crank cable winch, and coiled power conduit.
  - Twin angled hooded industrial rectangular LED floodlight lamp heads with finned rear
    heat-sinks, protective wire guard grilles, crisp cold-white `#BDE5F5` emissive LED emitter
    lenses, and a top-center glowing amber warning strobe beacon at z = 3.10 m.

Budget targets: <= 2,500 tris, <= 6 PBR materials, <= 240 KB .glb.
"""

from __future__ import annotations

import math
import os
import sys
from typing import Any

import bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector

_THIS_DIR = os.path.dirname(os.path.abspath(__file__))
if _THIS_DIR not in sys.path:
    sys.path.insert(0, _THIS_DIR)

import _pbr_textures as pbr


# ---------------------------------------------------------------------------
# Color, Material & Local Procedural Texture Helpers
# ---------------------------------------------------------------------------


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_color(hex_str: str) -> tuple[float, float, float]:
    h = hex_str.lstrip("#")
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b))


def make_solid_material(
    bpy: Any,
    name: str,
    hex_str: str,
    *,
    roughness: float = 0.45,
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
        if emission_hex is not None and "Emission Color" in bsdf.inputs:
            er, eg, eb = hex_color(emission_hex)
            bsdf.inputs["Emission Color"].default_value = (er, eg, eb, 1.0)
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def _smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / max(1e-6, edge1 - edge0), 0.0, 1.0)
    return (t * t * (3.0 - 2.0 * t)).astype(np.float32)


def _lerp_rgb(
    c0: tuple[float, float, float],
    c1: tuple[float, float, float],
    t: np.ndarray,
) -> np.ndarray:
    tt = np.clip(t, 0.0, 1.0)[..., None]
    a = np.array(c0, dtype=np.float32)[None, None, :]
    b = np.array(c1, dtype=np.float32)[None, None, :]
    return (a + (b - a) * tt).astype(np.float32)


def _mix_rgb(
    base_rgb: np.ndarray,
    overlay: tuple[float, float, float] | np.ndarray,
    mask: np.ndarray,
) -> np.ndarray:
    m = np.clip(mask, 0.0, 1.0)[..., None]
    ov = overlay if isinstance(overlay, np.ndarray) else np.array(overlay, dtype=np.float32)[None, None, :]
    return (base_rgb * (1.0 - m) + ov * m).astype(np.float32)


def gen_hazard_stripe_maps(size: int = 256, seed: int = 411) -> tuple[np.ndarray, np.ndarray]:
    """Weathered military yellow/charcoal diagonal warning stripe band with chipped steel edges."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_grime = pbr.gen_fbm(size, seed, octaves=4, base_freq=6)
    n_chip = pbr.gen_fbm(size, seed + 1, octaves=4, base_freq=14)

    stripe = (((xv * 4.0 + yv * 4.0) % 1.0) < 0.52).astype(np.float32)
    yellow = _lerp_rgb((0.76, 0.54, 0.08), (0.96, 0.74, 0.14), n_grime)
    charcoal = _lerp_rgb((0.08, 0.09, 0.10), (0.17, 0.18, 0.20), n_grime)
    albedo = _mix_rgb(charcoal, yellow, stripe)

    chips = _smoothstep(0.72, 0.86, n_chip) * 0.62
    albedo = _mix_rgb(albedo, (0.56, 0.60, 0.64), chips)
    grime = _smoothstep(0.60, 0.88, n_grime) * 0.34
    albedo = _mix_rgb(albedo, (0.15, 0.12, 0.09), grime)

    bump = np.clip(0.50 + stripe * 0.08 - chips * 0.24 + (n_grime - 0.5) * 0.16, 0.0, 1.0).astype(
        np.float32
    )
    return np.clip(albedo, 0.0, 1.0), bump


def gen_led_lens_maps(size: int = 128, seed: int = 419) -> np.ndarray:
    """Crisp industrial multi-diode cold-white (#BDE5F5) LED floodlight emitter array."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_soft = pbr.gen_fbm(size, seed, octaves=2, base_freq=6)

    gx = ((xv * 6.0) % 1.0) - 0.5
    gy = ((yv * 4.0) % 1.0) - 0.5
    dist = np.sqrt(gx * gx + gy * gy)
    diode = 1.0 - _smoothstep(0.24, 0.42, dist)
    grid_line = ((np.abs(gx) > 0.43) | (np.abs(gy) > 0.43)).astype(np.float32)

    albedo = _lerp_rgb((0.58, 0.76, 0.86), (0.90, 0.98, 1.00), diode * 0.85 + n_soft * 0.15)
    albedo = _mix_rgb(albedo, (0.36, 0.50, 0.58), grid_line * 0.65)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32)


# ---------------------------------------------------------------------------
# BMesh Construction Primitives
# ---------------------------------------------------------------------------


def merge_tmp(bm: bmesh.types.BMesh, tmp: bmesh.types.BMesh) -> None:
    tmp.verts.index_update()
    vert_map = {v.index: bm.verts.new(v.co) for v in tmp.verts}
    for f in tmp.faces:
        try:
            bm.faces.new([vert_map[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


def new_mesh_object(
    bpy: Any,
    name: str,
    bm: bmesh.types.BMesh,
    mat: Any,
    *,
    smooth_angle_deg: float | None = 38.0,
    uv_scale: float = 1.0,
) -> Any:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    pbr.apply_box_uvs(bm, scale=uv_scale)
    if smooth_angle_deg is not None:
        thresh = math.radians(smooth_angle_deg)
        sharp_edges = [
            e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > thresh
        ]
        if sharp_edges:
            bmesh.ops.split_edges(bm, edges=sharp_edges)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if len(mesh.polygons) > 0:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
        mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def add_box(
    bm: bmesh.types.BMesh,
    size: tuple[float, float, float],
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)), verts=tmp.verts
    )
    if bevel > 1e-5:
        max_b = min(size[0], size[1], size[2]) * 0.40
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=min(bevel, max_b),
            offset_type="OFFSET",
            segments=1,
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_cylinder_between(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float,
    segments: int = 8,
    cap_ends: bool = True,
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
        cap_ends=cap_ends,
        cap_tris=False,
        segments=segments,
        radius1=r0,
        radius2=r1,
        depth=length,
    )
    xform = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_wheel_x(
    bm_tire: bmesh.types.BMesh,
    bm_hub: bmesh.types.BMesh,
    center: tuple[float, float, float],
    radius: float,
    width: float,
    segments: int = 14,
) -> None:
    """Create a rugged tire + steel wheel hub aligned along the X axle."""
    cx, cy, cz = center
    # Rubber tire cylinder
    add_cylinder_between(
        bm_tire,
        (cx - width * 0.5, cy, cz),
        (cx + width * 0.5, cy, cz),
        radius,
        radius,
        segments=segments,
        cap_ends=True,
    )
    # Recessed steel wheel rim hub protruding slightly on outer/inner faces
    add_cylinder_between(
        bm_hub,
        (cx - width * 0.56, cy, cz),
        (cx + width * 0.56, cy, cz),
        radius * 0.54,
        radius * 0.54,
        segments=10,
        cap_ends=True,
    )


def add_floodlight_head(
    bm_housing: bmesh.types.BMesh,
    bm_steel: bmesh.types.BMesh,
    bm_lens: bmesh.types.BMesh,
    center: tuple[float, float, float],
    yaw_rad: float,
    pitch_down_rad: float,
) -> None:
    """Build one rugged hooded rectangular industrial LED floodlight head facing -Y."""
    xform = (
        Matrix.Translation(Vector(center))
        @ Euler((pitch_down_rad, 0.0, yaw_rad), "XYZ").to_matrix().to_4x4()
    )

    def place_box(
        target_bm: bmesh.types.BMesh,
        size: tuple[float, float, float],
        local_loc: tuple[float, float, float],
        local_rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
        bevel: float = 0.0,
    ) -> None:
        tmp = bmesh.new()
        bmesh.ops.create_cube(tmp, size=1.0)
        bmesh.ops.transform(
            tmp, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)), verts=tmp.verts
        )
        if bevel > 1e-5:
            max_b = min(size[0], size[1], size[2]) * 0.38
            bmesh.ops.bevel(
                tmp,
                geom=list(tmp.edges),
                offset=min(bevel, max_b),
                offset_type="OFFSET",
                segments=1,
                profile=0.5,
                affect="EDGES",
                clamp_overlap=True,
            )
        local_m = Matrix.Translation(Vector(local_loc)) @ Euler(local_rot, "XYZ").to_matrix().to_4x4()
        bmesh.ops.transform(tmp, matrix=xform @ local_m, verts=tmp.verts)
        merge_tmp(target_bm, tmp)

    # Lamp dimensions: 0.44m W x 0.28m H x 0.16m D
    w = 0.44
    h = 0.28
    # Main cast-metal rear body
    place_box(bm_housing, (w, 0.12, h), (0.0, 0.03, 0.0), bevel=0.015)

    # 5 horizontal cooling heat-sink fins on rear (+Y)
    for fi in range(5):
        fz = -h * 0.34 + fi * (h * 0.17)
        place_box(bm_housing, (w * 0.86, 0.045, 0.016), (0.0, 0.105, fz))

    # Flared 4-sided anti-glare hood shroud framing the front (-Y) face
    place_box(bm_housing, (w + 0.02, 0.11, 0.022), (0.0, -0.075, h * 0.50), local_rot=(0.14, 0.0, 0.0))
    place_box(bm_housing, (w + 0.02, 0.08, 0.020), (0.0, -0.060, -h * 0.50), local_rot=(-0.10, 0.0, 0.0))
    place_box(bm_housing, (0.022, 0.095, h + 0.02), (-w * 0.50, -0.068, 0.0), local_rot=(0.0, 0.0, -0.10))
    place_box(bm_housing, (0.022, 0.095, h + 0.02), (w * 0.50, -0.068, 0.0), local_rot=(0.0, 0.0, 0.10))

    # Crisp cold-white glowing LED emitter lens plate recessed slightly inside hood
    place_box(bm_lens, (w - 0.045, 0.018, h - 0.045), (0.0, -0.034, 0.0))

    # Protective steel wire grille bars across front lens
    for gz in (-0.062, 0.0, 0.062):
        place_box(bm_steel, (w - 0.02, 0.012, 0.010), (0.0, -0.056, gz))
    for gx in (-0.11, 0.11):
        place_box(bm_steel, (0.010, 0.012, h - 0.02), (gx, -0.056, 0.0))

    # U-bracket steel mounting yoke ears & tightening side knobs
    for sgn in (-1.0, 1.0):
        place_box(bm_steel, (0.020, 0.060, 0.18), (sgn * (w * 0.53), 0.02, -0.07))
        place_box(bm_housing, (0.036, 0.044, 0.044), (sgn * (w * 0.56), 0.02, 0.0))
    place_box(bm_steel, (w + 0.08, 0.062, 0.024), (0.0, 0.02, -0.155))


# ---------------------------------------------------------------------------
# Entrypoint: build_model(bpy, params)
# ---------------------------------------------------------------------------


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "fort-floodlight"))
    if variant != "fort-floodlight":
        raise ValueError(f"Unsupported fort_floodlight variant: {variant}")

    # 6 PBR Materials (strictly <= 6 budget)
    olive_a, _olive_r, olive_b = pbr.gen_painted_armor_maps(
        size=256, seed=401, base=(0.28, 0.33, 0.20), mud_bottom=0.42, scratches=0.38
    )
    mat_olive = pbr.make_pbr_textured_material(
        "FloodlightOliveArmor",
        olive_a,
        bump_map=olive_b,
        bump_strength=0.36,
        metallic=0.26,
        roughness=0.52,
        jpeg_quality=78,
    )

    galv_a, _galv_r, galv_b = pbr.gen_brushed_metal_maps(
        size=256, seed=403, base=(0.44, 0.48, 0.52), wear=0.45, rust=0.18
    )
    mat_steel = pbr.make_pbr_textured_material(
        "FloodlightGalvSteel",
        galv_a,
        bump_map=galv_b,
        bump_strength=0.32,
        metallic=0.76,
        roughness=0.36,
        jpeg_quality=78,
    )

    haz_a, haz_b = gen_hazard_stripe_maps(size=256, seed=411)
    mat_hazard = pbr.make_pbr_textured_material(
        "FloodlightHazardBand",
        haz_a,
        bump_map=haz_b,
        bump_strength=0.28,
        metallic=0.18,
        roughness=0.48,
        jpeg_quality=78,
    )

    dark_a, _dark_r, dark_b = pbr.gen_brushed_metal_maps(
        size=128, seed=415, base=(0.11, 0.12, 0.14), wear=0.28, rust=0.14
    )
    mat_dark = pbr.make_pbr_textured_material(
        "FloodlightDarkSteelRubber",
        dark_a,
        bump_map=dark_b,
        bump_strength=0.30,
        metallic=0.34,
        roughness=0.66,
        jpeg_quality=76,
    )

    led_a = gen_led_lens_maps(size=128, seed=419)
    mat_led = pbr.make_pbr_textured_material(
        "FloodlightColdWhiteLED",
        led_a,
        metallic=0.0,
        roughness=0.12,
        emission_color=(0.74, 0.90, 0.96),
        emission_strength=4.2,
        jpeg_quality=82,
    )

    mat_amber = make_solid_material(
        bpy,
        "FloodlightAmberStrobe",
        "#FFA018",
        roughness=0.16,
        metallic=0.0,
        emission_hex="#FF8208",
        emission_strength=4.6,
    )

    bm_olive = bmesh.new()
    bm_steel = bmesh.new()
    bm_hazard = bmesh.new()
    bm_dark = bmesh.new()
    bm_led = bmesh.new()
    bm_amber = bmesh.new()

    # ------------------------------------------------------------------
    # 1. Heavy Steel Sled Skids, Corner Leveling Pads & Rear Mobility Wheels (z = 0.0!)
    # ------------------------------------------------------------------
    skid_x = 0.44
    for sgn in (-1.0, 1.0):
        # Grounded steel skid runner (bottom dead-flat at z = 0.00!)
        add_box(bm_steel, (0.095, 1.18, 0.075), (sgn * skid_x, 0.02, 0.0375))
        # Upturned front sled ski toe (-Y)
        add_box(
            bm_steel,
            (0.092, 0.22, 0.068),
            (sgn * skid_x, -0.64, 0.088),
            rot=(0.46, 0.0, 0.0),
        )
        # Wide front & rear leveling outrigger footpads flush at z = 0.00
        add_box(bm_dark, (0.16, 0.16, 0.032), (sgn * (skid_x + 0.08), -0.48, 0.016))
        add_box(bm_dark, (0.16, 0.16, 0.032), (sgn * (skid_x + 0.08), 0.50, 0.016))
        # Vertical outrigger jack posts
        add_cylinder_between(
            bm_steel,
            (sgn * (skid_x + 0.08), -0.48, 0.03),
            (sgn * (skid_x + 0.08), -0.48, 0.24),
            0.024,
            0.024,
            segments=6,
        )
        add_cylinder_between(
            bm_steel,
            (sgn * (skid_x + 0.08), 0.50, 0.03),
            (sgn * (skid_x + 0.08), 0.50, 0.24),
            0.024,
            0.024,
            segments=6,
        )
        # Outrigger horizontal collar bars linking to skid
        add_box(bm_steel, (0.12, 0.06, 0.055), (sgn * (skid_x + 0.04), -0.48, 0.14))
        add_box(bm_steel, (0.12, 0.06, 0.055), (sgn * (skid_x + 0.04), 0.50, 0.14))

    # Cross-chassis steel deck beams connecting the skids
    for cy in (-0.50, 0.0, 0.50):
        add_box(bm_steel, (skid_x * 2.0 + 0.08, 0.10, 0.075), (0.0, cy, 0.1125))

    # Rear mobility axle & twin rugged rubber wheels (wheel radius = 0.19 -> center z = 0.19, touches z = 0.0!)
    wheel_r = 0.19
    wheel_y = 0.34
    add_cylinder_between(
        bm_steel,
        (-0.58, wheel_y, wheel_r),
        (0.58, wheel_y, wheel_r),
        0.026,
        0.026,
        segments=8,
    )
    for sgn in (-1.0, 1.0):
        add_wheel_x(bm_dark, bm_steel, (sgn * 0.56, wheel_y, wheel_r), wheel_r, 0.115, segments=14)

    # Rear fold-out steel push/tow handle bar
    add_cylinder_between(bm_steel, (-0.34, 0.56, 0.64), (-0.34, 0.74, 0.76), 0.018, 0.018, segments=6)
    add_cylinder_between(bm_steel, (0.34, 0.56, 0.64), (0.34, 0.74, 0.76), 0.018, 0.018, segments=6)
    add_cylinder_between(bm_dark, (-0.36, 0.74, 0.76), (0.36, 0.74, 0.76), 0.022, 0.022, segments=6)

    # ------------------------------------------------------------------
    # 2. Weathered Olive-Drab Armored Diesel Generator Housing
    # ------------------------------------------------------------------
    # Main beveled generator body (z = 0.15 .. 0.79)
    add_box(bm_olive, (0.82, 1.08, 0.64), (0.0, 0.0, 0.47), bevel=0.028)
    # Recessed lower hazard-stripe steel bumper skirt wrapping around all 4 sides
    add_box(bm_hazard, (0.855, 1.115, 0.13), (0.0, 0.0, 0.215))
    # Upper overhanging rain-drip canopy roof cap
    add_box(bm_olive, (0.86, 1.12, 0.055), (0.0, 0.0, 0.805), bevel=0.012)

    # Louvered side radiator & engine cooling vents on both +/-X sides
    for sgn in (-1.0, 1.0):
        add_box(bm_dark, (0.030, 0.44, 0.30), (sgn * 0.415, 0.06, 0.51))
        for li in range(4):
            lz = 0.40 + li * 0.072
            add_box(bm_olive, (0.042, 0.41, 0.022), (sgn * 0.422, 0.06, lz), rot=(0.0, sgn * 0.30, 0.0))

    # Protective dark-steel corner roll-cage guard rails framing the generator
    for sx in (-0.45, 0.45):
        add_cylinder_between(bm_dark, (sx, -0.57, 0.15), (sx, -0.57, 0.84), 0.020, 0.020, segments=6)
        add_cylinder_between(bm_dark, (sx, 0.57, 0.15), (sx, 0.57, 0.84), 0.020, 0.020, segments=6)
        add_cylinder_between(bm_dark, (sx, -0.57, 0.84), (sx, 0.57, 0.84), 0.020, 0.020, segments=6)
    add_cylinder_between(bm_dark, (-0.45, -0.57, 0.84), (0.45, -0.57, 0.84), 0.020, 0.020, segments=6)
    add_cylinder_between(bm_dark, (-0.45, 0.57, 0.84), (0.45, 0.57, 0.84), 0.020, 0.020, segments=6)

    # Diesel fuel cap on top-front deck
    add_cylinder_between(bm_dark, (0.28, -0.34, 0.82), (0.28, -0.34, 0.89), 0.052, 0.052, segments=10)

    # Ribbed vertical muffler exhaust stack at rear-left corner
    add_cylinder_between(bm_dark, (-0.28, 0.38, 0.81), (-0.28, 0.38, 1.32), 0.044, 0.044, segments=10)
    add_cylinder_between(bm_steel, (-0.28, 0.38, 0.94), (-0.28, 0.38, 1.24), 0.066, 0.066, segments=10)
    add_cylinder_between(bm_dark, (-0.28, 0.38, 1.31), (-0.33, 0.42, 1.40), 0.042, 0.038, segments=8)

    # Front (-Y) tactical breaker/control panel with glowing amber power status LED
    add_box(bm_dark, (0.46, 0.06, 0.34), (0.0, -0.555, 0.52), bevel=0.010)
    add_box(bm_steel, (0.40, 0.03, 0.28), (0.0, -0.575, 0.52))
    # Breaker toggle switches & power meter bezel
    add_box(bm_dark, (0.14, 0.035, 0.09), (-0.09, -0.590, 0.57))
    add_box(bm_dark, (0.04, 0.045, 0.07), (0.09, -0.592, 0.46))
    add_box(bm_dark, (0.04, 0.045, 0.07), (0.15, -0.592, 0.46))
    # Amber glowing power LED indicator
    add_cylinder_between(bm_amber, (0.12, -0.582, 0.59), (0.12, -0.608, 0.59), 0.024, 0.020, segments=8)

    # ------------------------------------------------------------------
    # 3. Telescoping Galvanized Steel Tripod Mast & Hand-Crank Winch
    # ------------------------------------------------------------------
    # Bolted flanged mast pedestal socket atop the generator roof
    add_box(bm_steel, (0.28, 0.28, 0.07), (0.0, -0.02, 0.855))
    # Stage 1 (lower heavy square/octagonal mast column)
    add_cylinder_between(bm_steel, (0.0, -0.02, 0.88), (0.0, -0.02, 1.64), 0.074, 0.070, segments=8)
    # Locking collar 1
    add_box(bm_hazard, (0.175, 0.175, 0.075), (0.0, -0.02, 1.62))
    # Stage 2 (mid telescoping mast)
    add_cylinder_between(bm_steel, (0.0, -0.02, 1.64), (0.0, -0.02, 2.24), 0.056, 0.054, segments=8)
    # Locking collar 2
    add_box(bm_dark, (0.135, 0.135, 0.065), (0.0, -0.02, 2.22))
    # Stage 3 (upper telescoping mast to T-bar yoke)
    add_cylinder_between(bm_steel, (0.0, -0.02, 2.24), (0.0, -0.02, 2.74), 0.042, 0.040, segments=8)

    # 3 Rugged angled tripod cross-brace struts locking mast to generator deck corners
    tripod_bases = [
        (-0.37, -0.44, 0.82),
        (0.37, -0.44, 0.82),
        (0.0, 0.48, 0.82),
    ]
    for bx, by, bz in tripod_bases:
        add_cylinder_between(bm_steel, (bx, by, bz), (0.0, -0.02, 1.56), 0.026, 0.024, segments=6)
        add_box(bm_dark, (0.085, 0.085, 0.045), (bx, by, bz + 0.015))

    # Side hand-crank mast elevation winch + coiled power conduit rising up mast
    add_box(bm_dark, (0.11, 0.14, 0.14), (0.10, -0.02, 1.18))
    add_cylinder_between(bm_steel, (0.15, -0.02, 1.18), (0.24, -0.02, 1.18), 0.014, 0.014, segments=6)
    add_cylinder_between(bm_steel, (0.24, -0.02, 1.18), (0.24, -0.14, 1.24), 0.012, 0.012, segments=6)
    # Heavy rubber power cable running cleanly from generator to lamp T-bar
    add_cylinder_between(bm_dark, (-0.10, -0.02, 0.82), (-0.085, -0.02, 2.70), 0.014, 0.014, segments=6)

    # ------------------------------------------------------------------
    # 4. Reinforced T-Bar Yoke, Twin Angled Hooded LED Floodlight Heads & Strobe (z = 3.10!)
    # ------------------------------------------------------------------
    tbar_z = 2.74
    # Reinforced horizontal T-bar crossbeam & diagonal gusset braces
    add_box(bm_steel, (1.14, 0.085, 0.075), (0.0, -0.02, tbar_z))
    add_cylinder_between(bm_steel, (0.0, -0.02, 2.52), (-0.36, -0.02, tbar_z - 0.02), 0.018, 0.018, segments=6)
    add_cylinder_between(bm_steel, (0.0, -0.02, 2.52), (0.36, -0.02, tbar_z - 0.02), 0.018, 0.018, segments=6)

    # Twin angled hooded rectangular industrial LED floodlight heads facing -Y
    # Pitched slightly downward (-0.22 rad) and splayed outward (±0.18 rad) for wide tactical beam!
    add_floodlight_head(
        bm_dark,
        bm_steel,
        bm_led,
        center=(-0.38, -0.04, tbar_z + 0.18),
        yaw_rad=0.18,
        pitch_down_rad=-0.22,
    )
    add_floodlight_head(
        bm_dark,
        bm_steel,
        bm_led,
        center=(0.38, -0.04, tbar_z + 0.18),
        yaw_rad=-0.18,
        pitch_down_rad=-0.22,
    )

    # Top-center amber warning strobe beacon finial reaching exact z = 3.10 m!
    add_cylinder_between(bm_dark, (0.0, -0.02, tbar_z + 0.03), (0.0, -0.02, 2.94), 0.042, 0.048, segments=10)
    add_cylinder_between(bm_amber, (0.0, -0.02, 2.94), (0.0, -0.02, 3.07), 0.044, 0.036, segments=10)
    add_cylinder_between(bm_amber, (0.0, -0.02, 3.07), (0.0, -0.02, 3.10), 0.036, 0.016, segments=10)
    # Protective strobe wire cage posts
    for ang_deg in (0.0, 90.0, 180.0, 270.0):
        ang = math.radians(ang_deg)
        ca, sa = math.cos(ang), math.sin(ang)
        add_cylinder_between(
            bm_steel,
            (ca * 0.056, -0.02 + sa * 0.056, 2.93),
            (ca * 0.046, -0.02 + sa * 0.046, 3.095),
            0.006,
            0.006,
            segments=4,
        )

    # ------------------------------------------------------------------
    # Materialized Scene Objects (6 clean meshes -> 6 PBR materials)
    # ------------------------------------------------------------------
    new_mesh_object(bpy, "FloodlightGeneratorBody", bm_olive, mat_olive, uv_scale=1.1)
    new_mesh_object(bpy, "FloodlightMastAndSkids", bm_steel, mat_steel, uv_scale=1.2)
    new_mesh_object(bpy, "FloodlightHazardTrim", bm_hazard, mat_hazard, uv_scale=1.6)
    new_mesh_object(bpy, "FloodlightHousingsAndWheels", bm_dark, mat_dark, uv_scale=1.4)
    new_mesh_object(bpy, "FloodlightLedLenses", bm_led, mat_led, smooth_angle_deg=None, uv_scale=2.2)
    new_mesh_object(bpy, "FloodlightStrobeAndLED", bm_amber, mat_amber, uv_scale=2.0)
