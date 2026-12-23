"""Procedural Blender generators for Squirrel With a Gun's 4 oversized low-poly firearms.

All weapons use crisp flat-shaded faceted silhouettes, sRGB-to-linear PBR materials,
and `pivot: "preserve"` with grip origin at (0, 0, 0), muzzle pointing toward -Y
(which exports to +Z forward in glTF/Babylon.js), and top sights toward +Z (+Y up).

Variants (via params["variant"]):
  - "pistol"  : ~0.52m glossy blued 9mm semi-auto pistol with walnut grip panels
  - "smg"     : ~0.56m chunky matte-black Uzi SMG with extended stick mag & folding stock
  - "shotgun" : ~0.76m sawed-off double-barrel coach shotgun with brass bead & walnut stock
  - "rocket"  : ~0.86m olive-drab rocket launcher tube with hazard-yellow band & crimson warhead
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
    roughness: float = 0.42,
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


def new_mesh_object(bpy: Any, name: str, bm: bmesh.types.BMesh, mat: Any) -> Any:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if len(mesh.polygons) > 0:
        mesh.polygons.foreach_set("use_smooth", [False] * len(mesh.polygons))
        mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def merge_tmp(bm: bmesh.types.BMesh, tmp: bmesh.types.BMesh) -> None:
    tmp.verts.index_update()
    vert_map = {v.index: bm.verts.new(v.co) for v in tmp.verts}
    for f in tmp.faces:
        try:
            bm.faces.new([vert_map[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


def add_box(
    bm: bmesh.types.BMesh,
    size: tuple[float, float, float],
    *,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    bmesh.ops.transform(
        tmp, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)), verts=tmp.verts
    )
    if bevel > 0.0:
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=bevel,
            segments=1,
            affect="EDGES",
            clamp_overlap=True,
        )
    xform = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def add_cone(
    bm: bmesh.types.BMesh,
    radius1: float,
    radius2: float,
    depth: float,
    *,
    segments: int = 10,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cone(
        tmp,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius1,
        radius2=radius2,
        depth=depth,
    )
    xform = (
        Matrix.Translation(Vector(loc))
        @ Euler(rot, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
    )
    bmesh.ops.transform(tmp, matrix=xform, verts=tmp.verts)
    merge_tmp(bm, tmp)


def build_pistol(bpy: Any) -> None:
    """Oversized ~0.52m blued-steel 9mm pistol with walnut grip panels, grip at (0,0,0), muzzle at -Y."""
    mat_slide = make_material(bpy, "PistolSlideBlued", "#2e394b", roughness=0.22, metallic=0.82)
    mat_frame = make_material(bpy, "PistolFrameSteel", "#3e4859", roughness=0.34, metallic=0.70)
    mat_walnut = make_material(bpy, "PistolWalnutGrip", "#7b4623", roughness=0.52)
    mat_chrome = make_material(bpy, "PistolChamberSteel", "#c2ccd9", roughness=0.18, metallic=0.92)
    mat_bore = make_material(bpy, "PistolBoreDark", "#090b0f", roughness=0.88)

    # Bold beveled top slide (y from +0.105 rear to -0.415 muzzle -> 0.52m total length!)
    bm_slide = bmesh.new()
    add_box(bm_slide, (0.072, 0.512, 0.088), loc=(0.0, -0.152, 0.144), bevel=0.012)
    # Rear slide serration ribs
    for idx in range(5):
        sy = 0.072 - idx * 0.020
        add_box(bm_slide, (0.078, 0.008, 0.056), loc=(0.0, sy, 0.140))
    # Rear notched iron sights (left & right posts)
    for sx in (-1.0, 1.0):
        add_box(bm_slide, (0.016, 0.024, 0.022), loc=(sx * 0.017, 0.078, 0.194))
    # Front blade iron sight
    add_box(bm_slide, (0.014, 0.026, 0.024), loc=(0.0, -0.388, 0.196))
    new_mesh_object(bpy, "PistolSlide", bm_slide, mat_slide)

    # Lower receiver frame, grip core, trigger guard, trigger & hammer
    bm_frame = bmesh.new()
    # Lower dust cover / rail under slide
    add_box(bm_frame, (0.062, 0.435, 0.046), loc=(0.0, -0.125, 0.086), bevel=0.006)
    # Angled grip frame centered at origin (0, 0, 0)
    add_box(bm_frame, (0.060, 0.102, 0.215), loc=(0.0, 0.010, -0.010), rot=(-0.22, 0.0, 0.0), bevel=0.008)
    # Magazine baseplate seated flush with bottom of angled grip
    add_box(bm_frame, (0.066, 0.110, 0.020), loc=(0.0, -0.014, -0.118), rot=(-0.22, 0.0, 0.0), bevel=0.004)
    # Beavertail tang & exposed hammer at rear
    add_box(bm_frame, (0.044, 0.042, 0.026), loc=(0.0, 0.104, 0.100))
    add_box(bm_frame, (0.020, 0.034, 0.042), loc=(0.0, 0.114, 0.132), rot=(-0.45, 0.0, 0.0))
    # Trigger guard (bottom bar + front vertical strut)
    add_box(bm_frame, (0.032, 0.118, 0.015), loc=(0.0, -0.106, -0.004))
    add_box(bm_frame, (0.032, 0.016, 0.086), loc=(0.0, -0.162, 0.036), rot=(0.14, 0.0, 0.0))
    # Curved trigger inside guard
    add_box(bm_frame, (0.014, 0.016, 0.056), loc=(0.0, -0.095, 0.044), rot=(0.35, 0.0, 0.0))
    new_mesh_object(bpy, "PistolFrame", bm_frame, mat_frame)

    # Rich faceted walnut wooden grip panels on both sides (iconic ref 01 silhouette!)
    bm_wood = bmesh.new()
    for sx in (-1.0, 1.0):
        add_box(
            bm_wood,
            (0.016, 0.088, 0.172),
            loc=(sx * 0.032, 0.010, -0.014),
            rot=(-0.22, 0.0, 0.0),
            bevel=0.005,
        )
    new_mesh_object(bpy, "PistolWalnutGrips", bm_wood, mat_walnut)

    # Bright brushed-steel chamber ejection port & barrel muzzle ring
    bm_chrome = bmesh.new()
    add_box(bm_chrome, (0.074, 0.076, 0.038), loc=(0.0, -0.135, 0.158))
    add_cone(bm_chrome, 0.024, 0.024, 0.024, segments=10, loc=(0.0, -0.410, 0.148), rot=(math.pi / 2, 0.0, 0.0))
    # Bright grip screw medallions
    for sx in (-1.0, 1.0):
        for gz in (0.032, -0.058):
            add_cone(bm_chrome, 0.008, 0.008, 0.008, segments=8, loc=(sx * 0.040, 0.010 - gz * 0.22, gz), rot=(0.0, math.pi / 2, 0.0))
    new_mesh_object(bpy, "PistolSteelAccents", bm_chrome, mat_chrome)

    # Dark recessed muzzle bore
    bm_bore = bmesh.new()
    add_cone(bm_bore, 0.016, 0.016, 0.014, segments=8, loc=(0.0, -0.418, 0.148), rot=(math.pi / 2, 0.0, 0.0))
    new_mesh_object(bpy, "PistolBore", bm_bore, mat_bore)


def build_smg(bpy: Any) -> None:
    """Chunky ~0.56m matte-black Uzi SMG with extended stick mag & stub barrel, grip at (0,0,0), muzzle at -Y."""
    mat_receiver = make_material(bpy, "SmgReceiverBlack", "#2c323e", roughness=0.38, metallic=0.62)
    mat_polymer = make_material(bpy, "SmgPolymerGrip", "#38404d", roughness=0.68)
    mat_barrel = make_material(bpy, "SmgBarrelSteel", "#3c4452", roughness=0.28, metallic=0.82)
    mat_accent = make_material(bpy, "SmgBrassAccent", "#d6a438", roughness=0.28, metallic=0.86)
    mat_bore = make_material(bpy, "SmgBoreDark", "#090b0f", roughness=0.90)

    # Chunky boxy stamped-steel Uzi upper receiver
    bm_rec = bmesh.new()
    add_box(bm_rec, (0.076, 0.355, 0.096), loc=(0.0, -0.048, 0.128), bevel=0.008)
    # Top dust cover & cocking knob
    add_box(bm_rec, (0.052, 0.250, 0.018), loc=(0.0, -0.045, 0.180), bevel=0.004)
    add_box(bm_rec, (0.036, 0.036, 0.026), loc=(0.0, 0.035, 0.198), bevel=0.004)
    # Hooded front & rear iron sight wings
    for sy in (-0.205, 0.105):
        for sx in (-1.0, 1.0):
            add_box(bm_rec, (0.010, 0.028, 0.032), loc=(sx * 0.022, sy, 0.190))
        add_box(bm_rec, (0.010, 0.010, 0.024), loc=(0.0, sy, 0.186))
    # Trigger guard & trigger
    add_box(bm_rec, (0.034, 0.088, 0.014), loc=(0.0, -0.078, 0.006))
    add_box(bm_rec, (0.034, 0.014, 0.072), loc=(0.0, -0.118, 0.042))
    add_box(bm_rec, (0.014, 0.016, 0.046), loc=(0.0, -0.074, 0.048), rot=(0.25, 0.0, 0.0))
    # Compact folding rear skeletal stock struts (+Y side, to y = +0.195)
    for sx in (-1.0, 1.0):
        add_box(bm_rec, (0.014, 0.092, 0.024), loc=(sx * 0.028, 0.155, 0.132))
    add_box(bm_rec, (0.072, 0.024, 0.118), loc=(0.0, 0.192, 0.092), bevel=0.005)
    new_mesh_object(bpy, "SmgReceiver", bm_rec, mat_receiver)

    # Ribbed polymer pistol grip at (0,0,0) & chunky forward handguard
    bm_poly = bmesh.new()
    add_box(bm_poly, (0.062, 0.078, 0.165), loc=(0.0, 0.0, 0.005), rot=(-0.08, 0.0, 0.0), bevel=0.008)
    # Chunky Uzi ribbed forend under front receiver
    add_box(bm_poly, (0.082, 0.135, 0.062), loc=(0.0, -0.155, 0.076), bevel=0.008)
    for idx in range(4):
        fy = -0.105 - idx * 0.030
        add_box(bm_poly, (0.088, 0.010, 0.048), loc=(0.0, fy, 0.076))
    new_mesh_object(bpy, "SmgPolymerGrips", bm_poly, mat_polymer)

    # Extended 32-round stick magazine protruding cleanly below grip + stubby barrel & nut
    bm_bar = bmesh.new()
    # Extended stick mag (iconic Uzi T-silhouette!)
    add_box(bm_bar, (0.042, 0.056, 0.245), loc=(0.0, 0.006, -0.175), rot=(-0.08, 0.0, 0.0), bevel=0.004)
    add_box(bm_bar, (0.048, 0.064, 0.018), loc=(0.0, 0.016, -0.296), rot=(-0.08, 0.0, 0.0))
    # Knurled barrel nut & protruding stub barrel pointing -Y (tip at y = -0.365 -> total ~0.56m!)
    add_cone(bm_bar, 0.034, 0.032, 0.042, segments=8, loc=(0.0, -0.244, 0.128), rot=(math.pi / 2, 0.0, 0.0))
    add_cone(bm_bar, 0.020, 0.018, 0.115, segments=10, loc=(0.0, -0.312, 0.128), rot=(math.pi / 2, 0.0, 0.0))
    new_mesh_object(bpy, "SmgBarrelMag", bm_bar, mat_barrel)

    # Gold/brass side emblem & bolt accent (matching ref 03!)
    bm_acc = bmesh.new()
    add_box(bm_acc, (0.080, 0.048, 0.026), loc=(0.0, -0.055, 0.132))
    new_mesh_object(bpy, "SmgAccents", bm_acc, mat_accent)

    # Dark muzzle bore
    bm_bore = bmesh.new()
    add_cone(bm_bore, 0.013, 0.013, 0.012, segments=8, loc=(0.0, -0.368, 0.128), rot=(math.pi / 2, 0.0, 0.0))
    new_mesh_object(bpy, "SmgBore", bm_bore, mat_bore)


def build_shotgun(bpy: Any) -> None:
    """Oversized ~0.76m sawed-off double-barrel shotgun, grip at (0,0,0), twin muzzles at -Y."""
    mat_barrels = make_material(bpy, "ShotgunBarrelsBlued", "#26303d", roughness=0.24, metallic=0.86)
    mat_receiver = make_material(bpy, "ShotgunReceiverSteel", "#586272", roughness=0.30, metallic=0.80)
    mat_walnut = make_material(bpy, "ShotgunWalnutWood", "#7a421e", roughness=0.50)
    mat_brass = make_material(bpy, "ShotgunBrassBead", "#ebb838", roughness=0.20, metallic=0.92)
    mat_bore = make_material(bpy, "ShotgunBoreDark", "#080a0e", roughness=0.90)

    # Twin side-by-side blued-steel barrels (from breech y = -0.10 to muzzle y = -0.56!)
    bm_bar = bmesh.new()
    for sx in (-1.0, 1.0):
        add_cone(
            bm_bar,
            0.032,
            0.028,
            0.470,
            segments=10,
            loc=(sx * 0.033, -0.328, 0.122),
            rot=(math.pi / 2, 0.0, 0.0),
        )
    # Raised center sight rib running between twin barrels
    add_box(bm_bar, (0.022, 0.458, 0.026), loc=(0.0, -0.326, 0.144), bevel=0.004)
    new_mesh_object(bpy, "ShotgunBarrels", bm_bar, mat_barrels)

    # Break-action steel receiver, exposed twin hammers, top lever & dual-trigger guard
    bm_rec = bmesh.new()
    add_box(bm_rec, (0.104, 0.152, 0.088), loc=(0.0, -0.048, 0.104), bevel=0.010)
    # Top break-action opening lever
    add_box(bm_rec, (0.022, 0.072, 0.018), loc=(0.0, 0.015, 0.154), rot=(0.0, 0.0, -0.15), bevel=0.003)
    # Twin iconic external coach-gun hammers
    for sx in (-1.0, 1.0):
        add_box(bm_rec, (0.016, 0.042, 0.052), loc=(sx * 0.044, 0.008, 0.156), rot=(-0.48, 0.0, 0.0), bevel=0.003)
    # Trigger guard & dual triggers
    add_box(bm_rec, (0.036, 0.118, 0.014), loc=(0.0, -0.058, 0.012))
    add_box(bm_rec, (0.036, 0.016, 0.058), loc=(0.0, -0.114, 0.042))
    add_box(bm_rec, (0.036, 0.016, 0.052), loc=(0.0, 0.002, 0.038))
    add_box(bm_rec, (0.012, 0.014, 0.042), loc=(0.0, -0.074, 0.046), rot=(0.25, 0.0, 0.0))
    add_box(bm_rec, (0.012, 0.014, 0.040), loc=(0.0, -0.046, 0.044), rot=(0.25, 0.0, 0.0))
    new_mesh_object(bpy, "ShotgunReceiver", bm_rec, mat_receiver)

    # Sculpted continuous curved walnut sawed-off pistol-grip stock (+Y to +0.20) & rounded forend
    bm_wood = bmesh.new()
    # Continuous lofted curved sawed-off stock (no staircase seam!)
    stock_profile = [
        (0.015, 0.095, 0.036, 0.038),   # Receiver tang join
        (0.065, 0.065, 0.033, 0.036),   # Slim wrist grip around (0,0,0)
        (0.118, 0.020, 0.036, 0.044),   # Curved palm swell
        (0.172, -0.036, 0.040, 0.052),  # Flared sawed-off buttstock end
    ]
    tmp_stock = bmesh.new()
    s_rings: list[list[Any]] = []
    segs = 8
    for idx, (sy, sz, rx, rz) in enumerate(stock_profile):
        if idx == 0:
            dy, dz = stock_profile[1][0] - sy, stock_profile[1][1] - sz
        elif idx == len(stock_profile) - 1:
            dy, dz = sy - stock_profile[idx - 1][0], sz - stock_profile[idx - 1][1]
        else:
            dy, dz = stock_profile[idx + 1][0] - stock_profile[idx - 1][0], stock_profile[idx + 1][1] - stock_profile[idx - 1][1]
        ln = max(1e-5, math.hypot(dy, dz))
        ty, tz = dy / ln, dz / ln
        ny, nz = -tz, ty
        ring: list[Any] = []
        for i in range(segs):
            ang = (2.0 * math.pi * i) / segs + math.pi / segs
            px = math.cos(ang) * rx
            pn = math.sin(ang) * rz
            ring.append(tmp_stock.verts.new((px, sy + ny * pn, sz + nz * pn)))
        s_rings.append(ring)
    for r_i in range(len(s_rings) - 1):
        ra, rb = s_rings[r_i], s_rings[r_i + 1]
        for i in range(segs):
            ni = (i + 1) % segs
            tmp_stock.faces.new([ra[i], ra[ni], rb[ni], rb[i]])
    tmp_stock.faces.new(list(reversed(s_rings[0])))
    tmp_stock.faces.new(s_rings[-1])
    merge_tmp(bm_wood, tmp_stock)

    # Chunky walnut splinter forend under twin barrels
    add_box(bm_wood, (0.098, 0.215, 0.056), loc=(0.0, -0.225, 0.086), bevel=0.012)
    new_mesh_object(bpy, "ShotgunWalnutStock", bm_wood, mat_walnut)

    # Gleaming brass front bead sight, receiver hinge pin & flush buttstock endplate
    bm_brass = bmesh.new()
    add_cone(bm_brass, 0.011, 0.011, 0.020, segments=8, loc=(0.0, -0.542, 0.164))
    add_cone(bm_brass, 0.014, 0.014, 0.114, segments=8, loc=(0.0, -0.088, 0.096), rot=(0.0, math.pi / 2, 0.0))
    # Flush angled brass butt cap seated cleanly against sawed-off stock end
    add_box(bm_brass, (0.072, 0.016, 0.094), loc=(0.0, 0.178, -0.042), rot=(-0.78, 0.0, 0.0), bevel=0.004)
    new_mesh_object(bpy, "ShotgunBrass", bm_brass, mat_brass)

    # Twin dark shotgun bores
    bm_bore = bmesh.new()
    for sx in (-1.0, 1.0):
        add_cone(
            bm_bore,
            0.022,
            0.022,
            0.014,
            segments=8,
            loc=(sx * 0.033, -0.560, 0.122),
            rot=(math.pi / 2, 0.0, 0.0),
        )
    new_mesh_object(bpy, "ShotgunBores", bm_bore, mat_bore)


def build_rocket(bpy: Any) -> None:
    """Chunky ~0.86m olive-drab rocket launcher with hazard-yellow band & crimson warhead poking out -Y."""
    mat_olive = make_material(bpy, "RocketTubeOlive", "#495d30", roughness=0.56, metallic=0.24)
    mat_yellow = make_material(bpy, "RocketHazardYellow", "#f0b418", roughness=0.40, metallic=0.10)
    mat_dark = make_material(bpy, "RocketMetalDark", "#21262e", roughness=0.40, metallic=0.68)
    mat_warhead = make_material(bpy, "RocketWarheadRed", "#cf2a2a", roughness=0.34, metallic=0.22)
    mat_silver = make_material(bpy, "RocketFuseSilver", "#d6dde6", roughness=0.20, metallic=0.88)
    mat_bore = make_material(bpy, "RocketVenturiDark", "#090b0f", roughness=0.90)

    # Main olive-drab octagonal launcher tube (y from +0.26 to -0.35)
    bm_tube = bmesh.new()
    add_cone(bm_tube, 0.074, 0.074, 0.600, segments=10, loc=(0.0, -0.045, 0.145), rot=(math.pi / 2, 0.0, 0.0))
    # Reinforced front muzzle collar
    add_cone(bm_tube, 0.088, 0.084, 0.056, segments=10, loc=(0.0, -0.340, 0.145), rot=(math.pi / 2, 0.0, 0.0))
    # Rear collar & flared venturi exhaust bell (reaches y = +0.365)
    add_cone(bm_tube, 0.098, 0.072, 0.125, segments=10, loc=(0.0, 0.305, 0.145), rot=(math.pi / 2, 0.0, 0.0))
    new_mesh_object(bpy, "RocketTube", bm_tube, mat_olive)

    # High-contrast hazard-yellow identification band near muzzle & rear ring
    bm_yel = bmesh.new()
    add_cone(bm_yel, 0.078, 0.078, 0.068, segments=10, loc=(0.0, -0.255, 0.145), rot=(math.pi / 2, 0.0, 0.0))
    add_cone(bm_yel, 0.078, 0.078, 0.032, segments=10, loc=(0.0, 0.215, 0.145), rot=(math.pi / 2, 0.0, 0.0))
    new_mesh_object(bpy, "RocketHazardBands", bm_yel, mat_yellow)

    # Dark gunmetal grips, trigger assembly, shoulder rest & side optical scope
    bm_dark = bmesh.new()
    # Main pistol grip centered cleanly at (0, 0, 0)
    add_box(bm_dark, (0.054, 0.074, 0.148), loc=(0.0, 0.0, 0.010), rot=(-0.18, 0.0, 0.0), bevel=0.008)
    # Under-tube mounting rail
    add_box(bm_dark, (0.058, 0.320, 0.034), loc=(0.0, -0.055, 0.072), bevel=0.005)
    # Front support grip
    add_box(bm_dark, (0.048, 0.060, 0.116), loc=(0.0, -0.195, 0.012), rot=(0.12, 0.0, 0.0), bevel=0.007)
    # Trigger guard
    add_box(bm_dark, (0.030, 0.080, 0.014), loc=(0.0, -0.068, 0.014))
    add_box(bm_dark, (0.030, 0.014, 0.056), loc=(0.0, -0.104, 0.042))
    # Rear shoulder pad
    add_box(bm_dark, (0.078, 0.110, 0.038), loc=(0.0, 0.115, 0.066), bevel=0.008)
    # Side optical sight tube & bracket (on -X side)
    add_box(bm_dark, (0.058, 0.042, 0.028), loc=(-0.088, -0.095, 0.178))
    add_cone(bm_dark, 0.032, 0.036, 0.155, segments=8, loc=(-0.115, -0.105, 0.185), rot=(math.pi / 2, 0.0, 0.0))
    # Top carrying handle arch
    add_box(bm_dark, (0.032, 0.165, 0.022), loc=(0.0, -0.045, 0.258), bevel=0.004)
    for hy in (-0.115, 0.025):
        add_box(bm_dark, (0.030, 0.024, 0.052), loc=(0.0, hy, 0.232))
    new_mesh_object(bpy, "RocketHardware", bm_dark, mat_dark)

    # Iconic crimson conical RPG warhead poking boldly FORWARD out the -Y muzzle (tip at y = -0.51!)
    # Note: rot=(+pi/2, 0, 0) maps local +Z (radius2) to -Y (forward)!
    bm_war = bmesh.new()
    # Rear warhead skirt expanding out of muzzle (y = -0.35 to -0.405)
    add_cone(bm_war, 0.062, 0.098, 0.062, segments=10, loc=(0.0, -0.378, 0.145), rot=(math.pi / 2, 0.0, 0.0))
    # Bold forward-pointing crimson conical warhead nose (y = -0.405 to -0.495)
    add_cone(bm_war, 0.098, 0.024, 0.096, segments=10, loc=(0.0, -0.454, 0.145), rot=(math.pi / 2, 0.0, 0.0))
    new_mesh_object(bpy, "RocketWarhead", bm_war, mat_warhead)

    # Bright metallic nose fuse tip pointing -Y & scope lens rim
    bm_silv = bmesh.new()
    add_cone(bm_silv, 0.024, 0.008, 0.028, segments=8, loc=(0.0, -0.512, 0.145), rot=(math.pi / 2, 0.0, 0.0))
    add_cone(bm_silv, 0.026, 0.026, 0.010, segments=8, loc=(-0.115, -0.182, 0.185), rot=(math.pi / 2, 0.0, 0.0))
    new_mesh_object(bpy, "RocketFuseTip", bm_silv, mat_silver)

    # Dark rear venturi interior bore
    bm_bore = bmesh.new()
    add_cone(bm_bore, 0.082, 0.060, 0.022, segments=10, loc=(0.0, 0.362, 0.145), rot=(math.pi / 2, 0.0, 0.0))
    new_mesh_object(bpy, "RocketVenturiBore", bm_bore, mat_bore)


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "pistol"))
    if variant == "pistol":
        build_pistol(bpy)
    elif variant == "smg":
        build_smg(bpy)
    elif variant == "shotgun":
        build_shotgun(bpy)
    elif variant == "rocket":
        build_rocket(bpy)
    else:
        raise ValueError(f"Unknown weapon variant: {variant}")
