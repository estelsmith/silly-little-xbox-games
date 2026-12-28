"""UV-Atlas PBR Blender generator for Sludge Squad Wave 2 Vehicle Fleet.

Produces 2 sculpted playable 3D vehicles facing -Y (+X right, +Z up), grounded dead-flat
at z = 0.0 (`pivot: "bottom-center"`), using full 1024x1024 Albedo + ORM + Tangent-Space
Normal PBR texture atlases, smooth shading with 38-degree hard-edge splitting, and
<= 3 Principled BSDF materials per vehicle:

  - `vehicle-thunder` (~5.4 m long):
      Weathered satin olive-lime (`#54A832`) lifted 4x4 crew-cab pickup with contoured
      power-bulge hood, flared curved wheel-arch fenders & wheelhouses, recessed slatted
      grille & quad-LED headlights, winch bullbar, beveled A/B/C pillars with recessed
      smoked glass & interior seat silhouettes, deep-lugged 35" mud tires with 6-lug rims,
      corrugated pickup bed, curved tubular rollcage, twin pressurized napalm tanks with
      braided feed hoses, and articulated rear-bed Flamethrower Turret (`TurretYaw`,
      `TurretPitch`, `FlamerNozzle`) matching `ref-thunder-flamethrower-truck.jpg`.

  - `vehicle-ambulance` (~5.8 m long):
      Type-I heavy commercial Rescue Ambulance `#274` with sloped contoured cab hood,
      recessed commercial grille, armored steel tow bumper with fog pockets, recessed
      smoked windshield & west-coast mirrors, diamond-plate running boards, chamfered
      modular medical rescue box with recessed side equipment compartments & latches,
      sculpted dual rear wheels, roof HVAC shroud, crisp 3D Star-of-Life & rescue cross
      emblems, rear double doors & step bumper, and framed multi-pod `StrobeBar` matching
      `ref-ambulance-squad.jpg`.
"""

from __future__ import annotations

import math
import os
import sys
from typing import Any

import bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector

_MODELS_DIR = os.path.dirname(os.path.abspath(__file__))
if _MODELS_DIR not in sys.path:
    sys.path.insert(0, _MODELS_DIR)

import _pbr_textures as pbr


# ---------------------------------------------------------------------------
# Color, Texture & 1024x1024 UV-Atlas Helpers
# ---------------------------------------------------------------------------


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_srgb(hex_str: str) -> tuple[float, float, float]:
    h = hex_str.lstrip("#")
    return (
        int(h[0:2], 16) / 255.0,
        int(h[2:4], 16) / 255.0,
        int(h[4:6], 16) / 255.0,
    )


def hex_color(hex_str: str) -> tuple[float, float, float]:
    r, g, b = hex_srgb(hex_str)
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b))


def make_emissive_material(
    bpy: Any,
    name: str,
    hex_str: str,
    *,
    emission_hex: str | None = None,
    emission_strength: float = 3.6,
    roughness: float = 0.14,
    metallic: float = 0.05,
) -> Any:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        r, g, b = hex_color(hex_str)
        bsdf.inputs["Base Color"].default_value = (r, g, b, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        er, eg, eb = hex_color(emission_hex or hex_str)
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (er, eg, eb, 1.0)
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def _feather_bump_border(bump: np.ndarray, margin: int = 5) -> np.ndarray:
    out = np.array(bump, dtype=np.float32, copy=True)
    h, w = out.shape
    for i in range(margin):
        alpha = float(i) / float(max(1, margin))
        out[i, :] = 0.5 + (out[i, :] - 0.5) * alpha
        out[h - 1 - i, :] = 0.5 + (out[h - 1 - i, :] - 0.5) * alpha
        out[:, i] = 0.5 + (out[:, i] - 0.5) * alpha
        out[:, w - 1 - i] = 0.5 + (out[:, w - 1 - i] - 0.5) * alpha
    return out


def _apply_unit_uvs(tmp: bmesh.types.BMesh) -> None:
    uv_layer = tmp.loops.layers.uv.verify()
    if len(tmp.verts) == 0 or len(tmp.faces) == 0:
        return
    pbr.apply_box_uvs(tmp, scale=1.0)
    u_min = float("inf")
    u_max = float("-inf")
    v_min = float("inf")
    v_max = float("-inf")
    for face in tmp.faces:
        for loop in face.loops:
            u, v = loop[uv_layer].uv
            if u < u_min:
                u_min = u
            if u > u_max:
                u_max = u
            if v < v_min:
                v_min = v
            if v > v_max:
                v_max = v
    span = max(1e-5, u_max - u_min, v_max - v_min)
    inv_span = 1.0 / span
    u_pad = 0.5 * (1.0 - (u_max - u_min) * inv_span)
    v_pad = 0.5 * (1.0 - (v_max - v_min) * inv_span)
    for face in tmp.faces:
        for loop in face.loops:
            u, v = loop[uv_layer].uv
            nu = (u - u_min) * inv_span + u_pad
            nv = (v - v_min) * inv_span + v_pad
            loop[uv_layer].uv = (max(0.0, min(1.0, nu)), max(0.0, min(1.0, nv)))


def _apply_world_body_uvs(
    tmp: bmesh.types.BMesh,
    z_min: float,
    z_max: float,
    y_min: float,
    y_max: float,
) -> None:
    """Map vehicle body panels so V follows real vehicle height (mud hugs rocker/fender
    lips while hood top & roof stay clean weathered satin paint!)."""
    tmp.normal_update()
    uv_layer = tmp.loops.layers.uv.verify()
    inv_z = 1.0 / max(0.1, z_max - z_min)
    inv_y = 1.0 / max(0.1, y_max - y_min)
    for face in tmp.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        if az >= ax * 0.85 and az >= ay * 0.85:
            # Horizontal top/roof/hood surfaces: map into clean upper satin paint band [0.58..0.95]
            for loop in face.loops:
                co = loop.vert.co
                u = (co.x + 1.25) / 2.50
                v_base = 0.60 + 0.34 * ((co.y - y_min) * inv_y)
                loop[uv_layer].uv = (max(0.02, min(0.98, u)), max(0.56, min(0.96, v_base)))
        elif ax >= ay:
            # Left/right side panels: U along vehicle length, V strictly vehicle height!
            for loop in face.loops:
                co = loop.vert.co
                u = (co.y - y_min) * inv_y
                v = (co.z - z_min) * inv_z
                loop[uv_layer].uv = (max(0.01, min(0.99, u)), max(0.01, min(0.99, v)))
        else:
            # Front/rear panels: U across width, V strictly vehicle height!
            for loop in face.loops:
                co = loop.vert.co
                u = (co.x + 1.25) / 2.50
                v = (co.z - z_min) * inv_z
                loop[uv_layer].uv = (max(0.01, min(0.99, u)), max(0.01, min(0.99, v)))


_ATLAS_RECTS: dict[str, tuple[float, float, float, float]] = {
    "body": (0.014, 0.014, 0.486, 0.486),       # [0:512,   0:512]
    "chassis": (0.514, 0.014, 0.986, 0.486),    # [0:512, 512:1024]
    "steel": (0.024, 0.526, 0.226, 0.974),      # [512:1024,   0:256]
    "accent": (0.274, 0.526, 0.476, 0.974),     # [512:1024, 256:512]
    "stripe": (0.524, 0.526, 0.726, 0.974),     # [512:1024, 512:768]
    "glass": (0.774, 0.526, 0.976, 0.974),      # [512:1024, 768:1024]
}


class SplitPartBuilder:
    """Packs opaque vehicle slots into 1 UV-atlas BMesh with smooth/hard edge splitting."""

    def __init__(
        self,
        *,
        body_z_bounds: tuple[float, float] = (0.72, 2.20),
        body_y_bounds: tuple[float, float] = (-2.60, 2.75),
    ) -> None:
        self._bm = bmesh.new()
        self._uv = self._bm.loops.layers.uv.verify()
        self._body_z = body_z_bounds
        self._body_y = body_y_bounds

    def merge_closed(
        self,
        tmp: bmesh.types.BMesh,
        slot: str,
        *,
        smooth: bool = True,
        world_body_uv: bool | None = None,
    ) -> None:
        bmesh.ops.remove_doubles(tmp, verts=tmp.verts, dist=1e-4)
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        use_world = (slot == "body") if world_body_uv is None else world_body_uv
        if use_world:
            _apply_world_body_uvs(
                tmp,
                self._body_z[0],
                self._body_z[1],
                self._body_y[0],
                self._body_y[1],
            )
        else:
            _apply_unit_uvs(tmp)
        tmp_uv = tmp.loops.layers.uv.verify()
        u0, v0, u1, v1 = _ATLAS_RECTS.get(slot, _ATLAS_RECTS["body"])
        du = u1 - u0
        dv = v1 - v0
        tmp.verts.index_update()
        vert_map = {v.index: self._bm.verts.new(v.co) for v in tmp.verts}
        for f in tmp.faces:
            try:
                nf = self._bm.faces.new([vert_map[v.index] for v in f.verts])
                nf.smooth = smooth
                for src_l, dst_l in zip(f.loops, nf.loops):
                    su, sv = src_l[tmp_uv].uv
                    dst_l[self._uv].uv = (u0 + su * du, v0 + sv * dv)
            except ValueError:
                pass
        tmp.free()

    def build_object(
        self,
        bpy: Any,
        name: str,
        mat: Any,
        *,
        location: tuple[float, float, float] = (0.0, 0.0, 0.0),
        parent: Any = None,
        split_angle_deg: float | None = 38.0,
    ) -> Any:
        if split_angle_deg is not None:
            self._bm.normal_update()
            thresh = math.radians(split_angle_deg)
            sharp_edges = [
                e
                for e in self._bm.edges
                if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > thresh
            ]
            if sharp_edges:
                bmesh.ops.split_edges(self._bm, edges=sharp_edges)
        mesh = bpy.data.meshes.new(name)
        self._bm.to_mesh(mesh)
        self._bm.free()
        mesh.materials.append(mat)
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        if parent is not None:
            obj.parent = parent
            obj.matrix_parent_inverse = Matrix.Identity(4)
        obj.location = Vector(location)
        return obj


# ---------------------------------------------------------------------------
# Sculptural Automotive BMesh Helpers
# ---------------------------------------------------------------------------


def _add_box(
    pb: SplitPartBuilder,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    slot: str,
    *,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
    bevel_segments: int = 1,
    smooth: bool = True,
    world_body_uv: bool | None = None,
) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    sx, sy, sz = size
    for v in tmp.verts:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z *= sz
    if bevel > 1e-5:
        max_b = min(sx, sy, sz) * 0.42
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=min(bevel, max_b),
            segments=bevel_segments,
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )
    xf = Matrix.Translation(Vector(center)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xf, verts=tmp.verts)
    pb.merge_closed(tmp, slot, smooth=smooth, world_body_uv=world_body_uv)


def _add_prism_x(
    pb: SplitPartBuilder,
    yz_profile: list[tuple[float, float]],
    width_x: float,
    x_center: float,
    slot: str,
    *,
    bevel: float = 0.0,
    bevel_segments: int = 2,
    taper_top_x: float = 1.0,
    smooth: bool = True,
    world_body_uv: bool | None = None,
) -> None:
    """Extrude a 2D (y, z) profile along X with optional automotive greenhouse tumblehome taper."""
    tmp = bmesh.new()
    hx = width_x * 0.5
    z_lo = min(z for _, z in yz_profile)
    z_hi = max(z for _, z in yz_profile)
    z_span = max(1e-4, z_hi - z_lo)
    v_l = []
    v_r = []
    for y, z in yz_profile:
        tz = (z - z_lo) / z_span
        sx_scale = 1.0 + (taper_top_x - 1.0) * tz
        v_l.append(tmp.verts.new((x_center - hx * sx_scale, y, z)))
        v_r.append(tmp.verts.new((x_center + hx * sx_scale, y, z)))
    n = len(yz_profile)
    try:
        tmp.faces.new(v_l)
    except ValueError:
        pass
    try:
        tmp.faces.new(list(reversed(v_r)))
    except ValueError:
        pass
    for i in range(n):
        j = (i + 1) % n
        try:
            tmp.faces.new((v_l[j], v_l[i], v_r[i], v_r[j]))
        except ValueError:
            pass
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    if bevel > 1e-5:
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=bevel,
            segments=bevel_segments,
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )
    pb.merge_closed(tmp, slot, smooth=smooth, world_body_uv=world_body_uv)


def _add_loft_y(
    pb: SplitPartBuilder,
    sections: list[tuple[float, list[tuple[float, float]]]],
    slot: str,
    *,
    smooth: bool = True,
    world_body_uv: bool | None = None,
) -> None:
    """Loft a closed sculpted body shell along Y from cross-section (x, z) loops."""
    if len(sections) < 2:
        return
    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for y_pos, xz_loop in sections:
        rings.append([tmp.verts.new((x, y_pos, z)) for (x, z) in xz_loop])
    m = len(rings[0])
    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for k in range(m):
            kn = (k + 1) % m
            try:
                tmp.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            except ValueError:
                pass
    try:
        tmp.faces.new(list(reversed(rings[0])))
    except ValueError:
        pass
    try:
        tmp.faces.new(rings[-1])
    except ValueError:
        pass
    pb.merge_closed(tmp, slot, smooth=smooth, world_body_uv=world_body_uv)


def _add_cylinder_between(
    pb: SplitPartBuilder,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float,
    slot: str,
    *,
    segments: int = 12,
    smooth: bool = True,
    world_body_uv: bool | None = None,
) -> None:
    v0 = Vector(p0)
    v1 = Vector(p1)
    delta = v1 - v0
    length = delta.length
    if length < 1e-5:
        return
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
    rot_q = Vector((0.0, 0.0, 1.0)).rotation_difference(delta.normalized())
    mid = (v0 + v1) * 0.5
    xf = Matrix.Translation(mid) @ rot_q.to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=xf, verts=tmp.verts)
    pb.merge_closed(tmp, slot, smooth=smooth, world_body_uv=world_body_uv)


def _add_tube_path(
    pb: SplitPartBuilder,
    points: list[tuple[float, float, float]],
    radius: float | list[float],
    slot: str,
    *,
    segments: int = 8,
    closed: bool = False,
    smooth: bool = True,
) -> None:
    """Sweep a smooth circular tube along a 3D polyline (rollcages, bullbars, hoses)."""
    n = len(points)
    if n < 2:
        return
    vecs = [Vector(p) for p in points]
    radii = [radius] * n if isinstance(radius, (int, float)) else list(radius)
    tangents: list[Vector] = []
    for i in range(n):
        if closed:
            t = vecs[(i + 1) % n] - vecs[(i - 1) % n]
        elif i == 0:
            t = vecs[1] - vecs[0]
        elif i == n - 1:
            t = vecs[-1] - vecs[-2]
        else:
            t = vecs[i + 1] - vecs[i - 1]
        tangents.append(t.normalized() if t.length > 1e-6 else Vector((0.0, 0.0, 1.0)))

    up_ref = Vector((0.0, 0.0, 1.0)) if abs(tangents[0].z) < 0.92 else Vector((1.0, 0.0, 0.0))
    normal = tangents[0].cross(up_ref).normalized()
    binormal = tangents[0].cross(normal).normalized()

    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for i in range(n):
        if i > 0:
            rot_q = tangents[i - 1].rotation_difference(tangents[i])
            normal = (rot_q @ normal).normalized()
            binormal = tangents[i].cross(normal).normalized()
        r = radii[i]
        ring: list[bmesh.types.BMVert] = []
        for s in range(segments):
            ang = (2.0 * math.pi * s) / segments
            offset = (normal * math.cos(ang) + binormal * math.sin(ang)) * r
            ring.append(tmp.verts.new(vecs[i] + offset))
        rings.append(ring)

    ring_pairs = n if closed else n - 1
    for i in range(ring_pairs):
        r0 = rings[i]
        r1 = rings[(i + 1) % n]
        for s in range(segments):
            sn = (s + 1) % segments
            try:
                tmp.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            except ValueError:
                pass
    if not closed:
        try:
            tmp.faces.new(list(reversed(rings[0])))
        except ValueError:
            pass
        try:
            tmp.faces.new(rings[-1])
        except ValueError:
            pass
    pb.merge_closed(tmp, slot, smooth=smooth)


def _add_lathe_x(
    pb: SplitPartBuilder,
    profile_xr: list[tuple[float, float]],
    center: tuple[float, float, float],
    slot: str,
    *,
    segments: int = 18,
    smooth: bool = True,
) -> None:
    """Revolve a 2D (local_x, radius) profile around X for sculpted tire sidewalls & rims."""
    cx, cy, cz = center
    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for lx, rad in profile_xr:
        ring: list[bmesh.types.BMVert] = []
        for s in range(segments):
            ang = (2.0 * math.pi * s) / segments
            y = cy + math.cos(ang) * rad
            z = cz + math.sin(ang) * rad
            ring.append(tmp.verts.new((cx + lx, y, z)))
        rings.append(ring)
    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for s in range(segments):
            sn = (s + 1) % segments
            try:
                tmp.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            except ValueError:
                pass
    pb.merge_closed(tmp, slot, smooth=smooth)


def _add_curved_arch(
    pb: SplitPartBuilder,
    x_inner: float,
    x_outer: float,
    y_center: float,
    z_center: float,
    r_inner: float,
    r_outer: float,
    slot: str,
    *,
    start_deg: float = 12.0,
    end_deg: float = 168.0,
    steps: int = 10,
) -> None:
    """Build a smooth rounded flared wheel-arch fender over a wheel well."""
    tmp = bmesh.new()
    rings: list[tuple[bmesh.types.BMVert, bmesh.types.BMVert, bmesh.types.BMVert, bmesh.types.BMVert]] = []
    for i in range(steps + 1):
        t = i / steps
        ang = math.radians(start_deg + (end_deg - start_deg) * t)
        cy = math.cos(ang)
        sz = math.sin(ang)
        v0 = tmp.verts.new((x_inner, y_center + cy * r_inner, z_center + sz * r_inner))
        v1 = tmp.verts.new((x_outer, y_center + cy * (r_inner + 0.025), z_center + sz * (r_inner + 0.025)))
        v2 = tmp.verts.new((x_outer * 0.985, y_center + cy * r_outer, z_center + sz * r_outer))
        v3 = tmp.verts.new((x_inner, y_center + cy * (r_outer + 0.02), z_center + sz * (r_outer + 0.02)))
        rings.append((v0, v1, v2, v3))

    for i in range(steps):
        a = rings[i]
        b = rings[i + 1]
        for k in range(4):
            kn = (k + 1) % 4
            try:
                tmp.faces.new((a[k], a[kn], b[kn], b[k]))
            except ValueError:
                pass
    try:
        tmp.faces.new(list(reversed(rings[0])))
        tmp.faces.new(rings[-1])
    except ValueError:
        pass
    pb.merge_closed(tmp, slot, smooth=True)


def _add_wheel(
    pb: SplitPartBuilder,
    center: tuple[float, float, float],
    radius: float,
    width: float,
    *,
    is_left: bool,
    dual: bool = False,
    knobby: bool = True,
) -> None:
    """Build a sculpted lathed rounded-sidewall tire with deep-dish 6-lug rim & tread lugs."""
    cx, cy, cz = center
    sign = -1.0 if is_left else 1.0
    offsets = [-width * 0.56, width * 0.56] if dual else [0.0]
    w_each = width * 0.90 if dual else width
    half_w = w_each * 0.5
    carcass_r = radius - (0.026 if knobby else 0.006)
    rim_r = radius * 0.53

    for dx in offsets:
        wx = cx + dx
        # Smooth revolved rounded-sidewall tire carcass (6-station profile, grounded at cz - radius)
        profile = [
            (-half_w * 0.78, rim_r * 0.96),
            (-half_w * 0.98, rim_r + (carcass_r - rim_r) * 0.56),
            (-half_w * 0.50, carcass_r),
            (half_w * 0.50, carcass_r),
            (half_w * 0.98, rim_r + (carcass_r - rim_r) * 0.56),
            (half_w * 0.78, rim_r * 0.96),
        ]
        _add_lathe_x(pb, profile, (wx, cy, cz), "chassis", segments=12, smooth=True)

        if knobby:
            # 10 chunky shoulder mud-terrain tread lugs alternating left/right chevron
            lug_count = 8
            lug_r = radius - 0.015
            for k in range(lug_count):
                ang = (2.0 * math.pi * k) / lug_count
                side_k = -1.0 if (k % 2 == 0) else 1.0
                ly = cy + math.cos(ang) * lug_r
                lz = cz + math.sin(ang) * lug_r
                _add_box(
                    pb,
                    (wx + side_k * (w_each * 0.14), ly, lz),
                    (w_each * 0.68, 0.105, 0.036),
                    "chassis",
                    rot=(ang + math.pi * 0.5, 0.0, side_k * 0.22),
                    smooth=False,
                )

    # Sculpted deep-dish steel wheel rim on exterior face
    outer_center_x = cx + (sign * width * 0.56 if dual else 0.0)
    outer_face = sign * (half_w * 0.80)
    inner_face = -sign * (half_w * 0.72)
    dish_x = sign * (half_w * 0.26)
    rim_profile = [
        (inner_face, rim_r * 1.02),
        (dish_x, rim_r * 0.30),
        (dish_x, rim_r * 0.86),
        (outer_face, rim_r * 1.00),
    ]
    if sign < 0:
        rim_profile = list(reversed(rim_profile))
    _add_lathe_x(pb, rim_profile, (outer_center_x, cy, cz), "steel", segments=10, smooth=True)

    # Central locking hub & 6 radial steel lug bolts
    _add_cylinder_between(
        pb,
        (outer_center_x + sign * (half_w * 0.22), cy, cz),
        (outer_center_x + sign * (half_w * 0.78), cy, cz),
        rim_r * 0.32,
        rim_r * 0.24,
        "chassis",
        segments=8,
    )
    for b in range(5):
        ang = (2.0 * math.pi * b) / 5.0
        bx = outer_center_x + sign * (half_w * 0.44)
        by = cy + math.cos(ang) * (rim_r * 0.58)
        bz = cz + math.sin(ang) * (rim_r * 0.58)
        _add_box(
            pb,
            (bx + sign * 0.02, by, bz),
            (0.065, 0.036, 0.036),
            "steel",
            smooth=False,
        )


def _add_star_of_life(
    pb: SplitPartBuilder,
    center: tuple[float, float, float],
    normal_axis: str,
    span: float,
    thickness: float,
    slot: str = "stripe",
) -> None:
    """Add a crisp 6-bar 3D Star of Life medical emblem (3 crossed bars at 0/60/120 deg)."""
    cx, cy, cz = center
    bar_w = span * 0.24
    for deg in (0.0, 60.0, 120.0):
        rad = math.radians(deg)
        if normal_axis == "X":
            _add_box(pb, (cx, cy, cz), (thickness, bar_w, span), slot, rot=(rad, 0.0, 0.0), smooth=False)
        elif normal_axis == "Y":
            _add_box(pb, (cx, cy, cz), (bar_w, thickness, span), slot, rot=(0.0, rad, 0.0), smooth=False)
        else:
            _add_box(pb, (cx, cy, cz), (bar_w, span, thickness), slot, rot=(0.0, 0.0, rad), smooth=False)
    # Center medical staff bar
    if normal_axis == "X":
        _add_box(pb, (cx + (0.006 if cx >= 0 else -0.006), cy, cz), (thickness * 0.7, bar_w * 0.34, span * 0.76), "body", smooth=False)
    elif normal_axis == "Y":
        _add_box(pb, (cx, cy + (0.006 if cy >= 0 else -0.006), cz), (bar_w * 0.34, thickness * 0.7, span * 0.76), "body", smooth=False)


def _add_red_cross(
    pb: SplitPartBuilder,
    center: tuple[float, float, float],
    normal_axis: str,
    span: float,
    thickness: float,
    slot: str = "accent",
) -> None:
    """Add a crisp 3D rescue cross emblem."""
    cx, cy, cz = center
    bar_w = span * 0.31
    if normal_axis == "X":
        _add_box(pb, (cx, cy, cz), (thickness, span, bar_w), slot, smooth=False)
        _add_box(pb, (cx, cy, cz), (thickness, bar_w, span), slot, smooth=False)
    elif normal_axis == "Y":
        _add_box(pb, (cx, cy, cz), (span, thickness, bar_w), slot, smooth=False)
        _add_box(pb, (cx, cy, cz), (bar_w, thickness, span), slot, smooth=False)
    else:
        _add_box(pb, (cx, cy, cz), (span, bar_w, thickness), slot, smooth=False)
        _add_box(pb, (cx, cy, cz), (bar_w, span, thickness), slot, smooth=False)


# ---------------------------------------------------------------------------
# Procedural Tile Generators for Non-Flat Top-Row Atlas Quadrants
# ---------------------------------------------------------------------------


def _gen_tinted_glass_tile(h: int, w: int, seed: int, tint_hex: str) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Dark reflective automotive safety glass with subtle wiper-arc sheen & dusty edge grime."""
    yv, xv = np.mgrid[0:h, 0:w].astype(np.float32)
    yn = yv / float(h)
    xn = xv / float(w)
    n_dust = pbr.gen_fbm(max(h, w), seed, octaves=3, base_freq=6)[:h, :w]
    base = np.array(hex_srgb(tint_hex), dtype=np.float32)[None, None, :]
    # Subtle sky-tint gradient + dusty perimeter corners
    edge_dist = np.minimum(np.minimum(xn, 1.0 - xn), np.minimum(yn, 1.0 - yn))
    edge_grime = np.clip(1.0 - edge_dist * 5.2, 0.0, 1.0) * (0.45 + 0.55 * n_dust)
    # Wiper-blade clean arc across center
    rad = np.sqrt((xn - 0.5) ** 2 + (yn - 0.12) ** 2)
    wiper_clean = np.clip(1.0 - np.abs(rad - 0.55) * 4.0, 0.0, 1.0) * 0.65
    dust_mask = np.clip(edge_grime * (1.0 - wiper_clean * 0.7), 0.0, 1.0)

    alb = base * (0.85 + 0.28 * yn[..., None])
    alb = alb * (1.0 - dust_mask[..., None] * 0.55) + np.array([0.24, 0.21, 0.17], dtype=np.float32)[None, None, :] * (dust_mask[..., None] * 0.55)
    rough = np.clip(0.08 + dust_mask * 0.44 + (n_dust - 0.5) * 0.04, 0.06, 0.60).astype(np.float32)
    metal = np.clip(0.38 - dust_mask * 0.28, 0.05, 0.42).astype(np.float32)
    bump = np.clip(0.50 + dust_mask * 0.10, 0.0, 1.0).astype(np.float32)
    return np.clip(alb, 0.0, 1.0), rough, metal, bump


def _gen_diamond_steel_tile(h: int, w: int, seed: int, base_rgb: tuple[float, float, float]) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Brushed automotive chrome/steel with subtle tread-plate grip relief & edge scratches."""
    sz = max(h, w)
    a, r, b = pbr.gen_brushed_metal_maps(size=sz, seed=seed, base=base_rgb, wear=0.40, rust=0.12)
    a, r, b = a[:h, :w, :], r[:h, :w], b[:h, :w]
    yv, xv = np.mgrid[0:h, 0:w].astype(np.float32)
    # Subtle micro-ribbed / diamond plate texture
    gx = np.sin(xv * (2.0 * math.pi * 14.0 / w))
    gy = np.sin(yv * (2.0 * math.pi * 22.0 / h))
    rib = np.clip(gx * gy, 0.0, 1.0) * 0.16
    b = np.clip(b + rib - 0.04, 0.0, 1.0).astype(np.float32)
    m = np.clip(0.84 - (r - 0.30) * 0.45, 0.38, 0.90).astype(np.float32)
    return a, np.clip(r * 0.92, 0.18, 0.72).astype(np.float32), m, b


# ---------------------------------------------------------------------------
# 1. VEHICLE-THUNDER (Sculpted Olive-Lime Flamethrower Pickup, ref-thunder-flamethrower-truck.jpg)
# ---------------------------------------------------------------------------


def _gen_automotive_body_tile(
    size: int,
    seed: int,
    base_rgb: tuple[float, float, float],
    *,
    mud_height_cut: float,
    gore_strength: float,
    rust_strength: float,
    seam_xs: tuple[float, ...],
    seam_ys: tuple[float, ...],
    base_rough: float,
    base_metal: float,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Generate clean weathered automotive paint with lower-body mud splatter, door seams,
    subtle rain streaks & rust chips — ZERO artificial center seam bisecting hood/roof!"""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_paint = pbr.gen_fbm(size, seed, octaves=4, base_freq=5)
    n_micro = pbr.gen_fbm(size, seed + 1, octaves=3, base_freq=20)
    n_mud = pbr.gen_fbm(size, seed + 2, octaves=4, base_freq=9)
    n_splat = pbr.gen_fbm(size, seed + 3, octaves=4, base_freq=14)
    n_rust = pbr.gen_fbm(size, seed + 4, octaves=4, base_freq=12)

    b = np.array(base_rgb, dtype=np.float32)
    lo = np.clip(b * 0.80, 0.0, 1.0)[None, None, :]
    hi = np.clip(b * 1.18, 0.0, 1.0)[None, None, :]
    alb = lo + (hi - lo) * np.clip(n_paint * 0.72 + n_micro * 0.28, 0.0, 1.0)[..., None]

    # Subtle vertical rain grime streaks
    rain_n = pbr.gen_fbm(size, seed + 5, octaves=3, base_freq=12)
    alb *= (1.0 - np.clip((rain_n - 0.62) * 1.8, 0.0, 1.0)[..., None] * 0.16)

    # Crisp recessed automotive door & compartment seams (only on lower/side band v < 0.56!)
    seam_m = np.zeros((size, size), dtype=np.float32)
    side_mask = (yv < 0.55).astype(np.float32)
    for sx_pos in seam_xs:
        seam_m = np.maximum(seam_m, (np.abs(xv - sx_pos) < 0.005).astype(np.float32) * side_mask)
    for sy_pos in seam_ys:
        seam_m = np.maximum(seam_m, (np.abs(yv - sy_pos) < 0.005).astype(np.float32))
    alb = alb * (1.0 - seam_m[..., None] * 0.55)

    # Fine bare-steel edge scratches & stone chips
    chip_m = np.clip((n_splat - 0.78) * 4.5, 0.0, 1.0) * 0.55
    alb = alb * (1.0 - chip_m[..., None]) + np.array([0.62, 0.65, 0.68], dtype=np.float32)[None, None, :] * chip_m[..., None]

    # Lower-body dense mud splatter spraying up from wheel wells (strictly v < mud_height_cut)
    mud_zone = np.clip((mud_height_cut - yv) / max(0.12, mud_height_cut), 0.0, 1.0)
    mud_raw = (n_mud * 0.62 + n_splat * 0.44) * (0.35 + mud_zone * 1.25)
    mud_mask = np.clip((mud_raw - 0.54) * 2.6, 0.0, 1.0) * np.clip((mud_height_cut + 0.08 - yv) * 6.0, 0.0, 1.0)
    mud_col = np.array([0.19, 0.13, 0.085], dtype=np.float32)[None, None, :]
    alb = alb * (1.0 - mud_mask[..., None] * 0.90) + mud_col * (mud_mask[..., None] * 0.90)

    # Optional rust chips along lower arches/rockers
    rust_mask = np.clip((n_rust - 0.68) * 3.8, 0.0, 1.0) * mud_zone * rust_strength
    rust_col = np.array([0.38, 0.15, 0.06], dtype=np.float32)[None, None, :]
    alb = alb * (1.0 - rust_mask[..., None] * 0.78) + rust_col * (rust_mask[..., None] * 0.78)

    # Dried arterial crimson roadkill/splatter wear near lower skirts
    gore_m = np.clip((n_splat - 0.73) * 5.0, 0.0, 1.0) * np.clip(mud_zone * 1.1, 0.0, 1.0) * gore_strength
    gore_col = np.array([0.34, 0.035, 0.035], dtype=np.float32)[None, None, :]
    alb = alb * (1.0 - gore_m[..., None] * 0.84) + gore_col * (gore_m[..., None] * 0.84)

    rough = np.clip(
        base_rough + (n_paint - 0.5) * 0.12 - chip_m * 0.14 + mud_mask * 0.52 + rust_mask * 0.34 - gore_m * 0.15,
        0.16,
        0.92,
    ).astype(np.float32)
    metal = np.clip(
        base_metal + chip_m * 0.48 - mud_mask * (base_metal * 0.9) - rust_mask * (base_metal * 0.7),
        0.02,
        0.72,
    ).astype(np.float32)
    bump = np.clip(
        0.52 + (n_micro - 0.5) * 0.14 - seam_m * 0.36 + mud_mask * 0.26 + rust_mask * 0.16 - chip_m * 0.14,
        0.0,
        1.0,
    ).astype(np.float32)
    return np.clip(alb, 0.0, 1.0).astype(np.float32), rough, metal, bump


def _build_thunder_atlas() -> Any:
    """Build 1024x1024 Albedo + 512x512 ORM (Roughness/Metallic) + 512x512 Normal PBR atlas."""
    def _assemble(sz: int) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        half = sz // 2
        q = sz // 4
        body_a, body_r, body_m, body_b = _gen_automotive_body_tile(
            half,
            611,
            (0.33, 0.66, 0.20),
            mud_height_cut=0.42,
            gore_strength=0.95,
            rust_strength=0.85,
            seam_xs=(0.28, 0.49, 0.69),
            seam_ys=(0.46,),
            base_rough=0.35,
            base_metal=0.28,
        )
        chas_a, chas_r, chas_b = pbr.gen_tire_tread_maps(size=half, seed=612, mud=0.52)
        steel_a, steel_r, steel_m, steel_b = _gen_diamond_steel_tile(half, q, 613, (0.42, 0.46, 0.50))

        acc_a, acc_r, acc_b = pbr.gen_painted_armor_maps(
            size=half, seed=614, base=(0.72, 0.14, 0.11), mud_bottom=0.20, scratches=0.35
        )
        acc_a, acc_r, acc_b = acc_a[:, :q, :], acc_r[:, :q], acc_b[:, :q]
        acc_m = np.full((half, q), 0.28, dtype=np.float32)

        str_a, str_r, str_b = pbr.gen_painted_armor_maps(
            size=half, seed=616, base=(0.86, 0.56, 0.10), mud_bottom=0.16, scratches=0.30
        )
        str_a, str_r, str_b = str_a[:, :q, :], str_r[:, :q], str_b[:, :q]
        sy_g, sx_g = np.mgrid[0:half, 0:q].astype(np.float32)
        diag = ((sx_g / float(q) * 3.0 + sy_g / float(half) * 6.0) % 1.0)
        black_band = ((diag > 0.52) & (diag < 0.88)).astype(np.float32)
        str_a = str_a * (1.0 - black_band[..., None] * 0.84) + np.array([0.09, 0.09, 0.10], dtype=np.float32)[None, None, :] * (black_band[..., None] * 0.84)
        str_m = np.full((half, q), 0.24, dtype=np.float32)

        glass_a, glass_r, glass_m, glass_b = _gen_tinted_glass_tile(half, q, 617, "#16242E")

        albedo = np.zeros((sz, sz, 3), dtype=np.float32)
        rough = np.full((sz, sz), 0.55, dtype=np.float32)
        metal = np.zeros((sz, sz), dtype=np.float32)
        bump = np.full((sz, sz), 0.5, dtype=np.float32)
        margin = 5 if sz >= 1024 else 3

        albedo[0:half, 0:half, :] = body_a
        rough[0:half, 0:half] = body_r
        metal[0:half, 0:half] = body_m
        bump[0:half, 0:half] = _feather_bump_border(body_b, margin=margin)

        albedo[0:half, half:sz, :] = chas_a
        rough[0:half, half:sz] = np.clip(chas_r, 0.34, 0.92)
        metal[0:half, half:sz] = 0.12
        bump[0:half, half:sz] = _feather_bump_border(chas_b, margin=margin)

        tiles = [
            (0, q, steel_a, steel_r, steel_m, steel_b),
            (q, 2 * q, acc_a, np.clip(acc_r * 0.85, 0.24, 0.72), acc_m, acc_b),
            (2 * q, 3 * q, str_a, np.clip(str_r * 0.86, 0.26, 0.76), str_m, str_b),
            (3 * q, sz, glass_a, glass_r, glass_m, glass_b),
        ]
        for x0, x1, ta, tr, tm, tb in tiles:
            albedo[half:sz, x0:x1, :] = np.clip(ta, 0.0, 1.0)
            rough[half:sz, x0:x1] = tr
            metal[half:sz, x0:x1] = tm
            bump[half:sz, x0:x1] = _feather_bump_border(tb, margin=max(2, margin - 1))
        return albedo, rough, metal, bump

    albedo_hi, _, _, _ = _assemble(1024)
    _, rough_512, metal_512, bump_512 = _assemble(512)
    return pbr.make_pbr_textured_material(
        "ThunderAtlas",
        albedo_hi,
        roughness_map=rough_512,
        metallic=metal_512,
        bump_map=bump_512,
        bump_strength=0.44,
        jpeg_quality=64,
    )


def build_vehicle_thunder(bpy: Any) -> None:
    """Build sculpted Thunder olive-lime 4x4 pickup + articulated Flamethrower Turret."""
    mat_atlas = _build_thunder_atlas()
    mat_headlight = make_emissive_material(
        bpy, "ThunderHeadlights", "#F2FAFF", emission_hex="#E6F4FF", emission_strength=4.2
    )
    mat_flame = make_emissive_material(
        bpy, "ThunderFlamerGlow", "#FF6B1A", emission_hex="#FF5500", emission_strength=4.8
    )

    hull = SplitPartBuilder(body_z_bounds=(0.76, 2.12), body_y_bounds=(-2.50, 2.65))

    # --- Lifted 4x4 Stance & Sculpted 35" Mud-Terrain Wheels (grounded at z = 0) ---
    wheel_r = 0.49
    wheel_w = 0.36
    front_y = -1.62
    rear_y = 1.54
    track_x = 0.96

    for wy in (front_y, rear_y):
        _add_wheel(hull, (-track_x, wy, wheel_r), wheel_r, wheel_w, is_left=True, knobby=True)
        _add_wheel(hull, (track_x, wy, wheel_r), wheel_r, wheel_w, is_left=False, knobby=True)
        # Heavy solid axle tube, differential pumpkin & angled coilover shocks
        _add_cylinder_between(hull, (-track_x, wy, wheel_r), (track_x, wy, wheel_r), 0.072, 0.072, "chassis", segments=10)
        _add_box(hull, (0.0, wy, wheel_r), (0.28, 0.26, 0.25), "chassis", bevel=0.05)
        for sx in (-1.0, 1.0):
            _add_cylinder_between(
                hull,
                (sx * 0.72, wy, wheel_r + 0.08),
                (sx * 0.56, wy, 0.92),
                0.042,
                0.042,
                "steel",
                segments=8,
            )

    # Ladder chassis frame rails, rear leaf springs & angled steel front skid plate
    for sx in (-0.48, 0.48):
        _add_box(hull, (sx, 0.02, 0.66), (0.14, 4.72, 0.16), "chassis")
        _add_box(hull, (sx * 1.18, rear_y, 0.60), (0.08, 1.08, 0.07), "chassis")
    _add_box(hull, (0.0, -1.96, 0.62), (1.18, 0.72, 0.09), "steel", rot=(0.28, 0.0, 0.0))

    # --- Sculpted Contoured Hood & Front Fenders (y: -2.44 .. -0.84, hood top z <= 1.52!) ---
    # Lofted tapered nose & contoured fender shoulders for authentic pickup silhouette
    hood_sections = [
        (
            -2.42,
            [
                (-0.92, 0.84),
                (-0.96, 1.24),
                (-0.82, 1.36),
                (-0.36, 1.39),
                (0.36, 1.39),
                (0.82, 1.36),
                (0.96, 1.24),
                (0.92, 0.84),
            ],
        ),
        (
            -2.16,
            [
                (-0.96, 0.82),
                (-1.00, 1.30),
                (-0.86, 1.43),
                (-0.40, 1.46),
                (0.40, 1.46),
                (0.86, 1.43),
                (1.00, 1.30),
                (0.96, 0.82),
            ],
        ),
        (
            -0.84,
            [
                (-0.97, 0.80),
                (-1.01, 1.34),
                (-0.89, 1.47),
                (-0.42, 1.50),
                (0.42, 1.50),
                (0.89, 1.47),
                (1.01, 1.34),
                (0.97, 0.80),
            ],
        ),
    ]
    _add_loft_y(hull, hood_sections, "body", smooth=True)
    # Raised sculpted hood power-bulge & cowl vent strip
    bulge_prof = [
        (-2.22, 1.41),
        (-2.06, 1.48),
        (-0.92, 1.53),
        (-0.84, 1.48),
    ]
    _add_prism_x(hull, bulge_prof, 0.92, 0.0, "body", bevel=0.025, bevel_segments=1, taper_top_x=0.84)
    _add_box(hull, (0.0, -0.92, 1.50), (1.36, 0.14, 0.04), "chassis")

    # Flared rounded off-road wheel-arch fenders with deep inner wheelhouse lip!
    for wy in (front_y, rear_y):
        for sx in (-1.0, 1.0):
            _add_curved_arch(
                hull,
                sx * 0.80,
                sx * 1.13,
                wy,
                wheel_r + 0.05,
                wheel_r + 0.10,
                wheel_r + 0.24,
                "chassis",
                start_deg=12.0,
                end_deg=168.0,
                steps=8,
            )

    # --- Sculpted 4-Door Crew Cab (y: -0.88 .. +0.76, front windshield y = -0.86!) ---
    # Lower sculpted door beltline tub with flared character crease
    cab_lower_sections = [
        (
            -0.86,
            [
                (-0.96, 0.78),
                (-1.02, 1.10),
                (-0.99, 1.44),
                (-0.92, 1.49),
                (0.92, 1.49),
                (0.99, 1.44),
                (1.02, 1.10),
                (0.96, 0.78),
            ],
        ),
        (
            0.76,
            [
                (-0.96, 0.78),
                (-1.02, 1.10),
                (-0.99, 1.44),
                (-0.92, 1.49),
                (0.92, 1.49),
                (0.99, 1.44),
                (1.02, 1.10),
                (0.96, 0.78),
            ],
        ),
    ]
    _add_loft_y(hull, cab_lower_sections, "body", smooth=True)

    # Recessed dark cab interior core + visible headrest/seat silhouettes behind glass!
    _add_box(hull, (0.0, 0.02, 1.71), (1.50, 1.12, 0.44), "chassis")
    for sx in (-0.42, 0.42):
        for sy in (-0.08, 0.42):
            _add_box(hull, (sx, sy, 1.76), (0.34, 0.16, 0.34), "chassis", bevel=0.03)

    # Sculpted cab roof crown & beveled A/B/C pillars framing deeply recessed windows
    _add_prism_x(
        hull,
        [(-0.50, 2.02), (-0.42, 2.11), (0.64, 2.11), (0.72, 2.02)],
        1.70,
        0.0,
        "body",
        bevel=0.035,
        bevel_segments=1,
        taper_top_x=0.92,
    )
    # Front A-pillars (raked cleanly from cowl y=-0.86 to roof y=-0.46)
    for sx in (-1.0, 1.0):
        _add_tube_path(
            hull,
            [(sx * 0.87, -0.84, 1.48), (sx * 0.78, -0.46, 2.04)],
            0.068,
            "body",
            segments=6,
        )
        # B-pillars & rear C-pillars
        _add_box(hull, (sx * 0.86, 0.04, 1.77), (0.11, 0.14, 0.60), "body", rot=(0.0, sx * 0.14, 0.0))
        _add_box(hull, (sx * 0.86, 0.68, 1.77), (0.12, 0.19, 0.60), "body", rot=(-0.10, sx * 0.14, 0.0))
        # Upper door roof header rail
        _add_box(hull, (sx * 0.82, 0.10, 2.04), (0.12, 1.22, 0.10), "body")

    # Recessed dark smoked windshield, rear glass, wipers & 4 side door windows
    _add_box(hull, (0.0, -0.66, 1.77), (1.56, 0.06, 0.62), "glass", rot=(-0.56, 0.0, 0.0))
    _add_box(hull, (0.0, 0.71, 1.78), (1.50, 0.06, 0.50), "glass", rot=(0.12, 0.0, 0.0))
    for wx in (-0.36, 0.34):
        _add_cylinder_between(hull, (wx - 0.12, -0.84, 1.50), (wx + 0.10, -0.74, 1.66), 0.011, 0.009, "chassis", segments=5)
    for sx in (-1.0, 1.0):
        # Front & rear recessed side window panes
        _add_box(hull, (sx * 0.84, -0.27, 1.77), (0.05, 0.54, 0.46), "glass", rot=(0.0, sx * 0.14, 0.0))
        _add_box(hull, (sx * 0.84, 0.35, 1.77), (0.05, 0.48, 0.46), "glass", rot=(0.0, sx * 0.14, 0.0))
        # Exterior recessed door handles (front & rear doors)
        for hy in (-0.06, 0.56):
            _add_box(hull, (sx * 1.01, hy, 1.32), (0.04, 0.15, 0.05), "chassis")
        # Tow mirrors on twin tubular arms
        _add_cylinder_between(hull, (sx * 0.94, -0.64, 1.50), (sx * 1.12, -0.66, 1.54), 0.016, 0.014, "chassis", segments=5)
        _add_cylinder_between(hull, (sx * 0.94, -0.64, 1.60), (sx * 1.12, -0.66, 1.62), 0.016, 0.014, "chassis", segments=5)
        _add_box(hull, (sx * 1.14, -0.66, 1.59), (0.09, 0.12, 0.24), "chassis", bevel=0.02)
        # Tubular steel rock-slider side steps with mounting brackets
        _add_cylinder_between(hull, (sx * 1.04, -0.96, 0.68), (sx * 1.04, 0.84, 0.68), 0.048, 0.048, "chassis", segments=8)
        for by in (-0.64, 0.52):
            _add_cylinder_between(hull, (sx * 0.72, by, 0.68), (sx * 1.04, by, 0.68), 0.030, 0.030, "chassis", segments=5)

    # --- Open Sculpted Pickup Cargo Bed (y: +0.76 .. +2.58) ---
    # Corrugated dark steel bed floor & front bulkhead
    _add_box(hull, (0.0, 1.66, 0.88), (1.92, 1.84, 0.20), "chassis")
    for rx in (-0.60, -0.30, 0.0, 0.30, 0.60):
        _add_box(hull, (rx, 1.66, 0.99), (0.06, 1.72, 0.025), "chassis")
    for sx in (-1.0, 1.0):
        # Sculpted outer bed wall with beveled top rail & body character line
        _add_box(hull, (sx * 0.92, 1.66, 1.24), (0.18, 1.84, 0.58), "body", bevel=0.035, bevel_segments=1)
        _add_box(hull, (sx * 0.94, 1.66, 1.535), (0.17, 1.86, 0.045), "chassis")
    # Sculpted rear tailgate with chrome latch & dark taillight bezels
    _add_box(hull, (0.0, 2.52, 1.23), (1.92, 0.16, 0.56), "body", bevel=0.035, bevel_segments=1)
    _add_box(hull, (0.0, 2.605, 1.40), (0.24, 0.04, 0.07), "chassis")
    for sx in (-0.86, 0.86):
        _add_box(hull, (sx, 2.59, 1.24), (0.16, 0.06, 0.34), "accent")
    # Heavy rear step bumper with tow hitch receiver & corner recovery loops
    _add_box(hull, (0.0, 2.66, 0.80), (2.06, 0.24, 0.24), "steel", bevel=0.03, bevel_segments=1)
    _add_box(hull, (0.0, 2.68, 0.89), (0.96, 0.18, 0.05), "chassis")
    _add_box(hull, (0.0, 2.74, 0.68), (0.16, 0.14, 0.14), "steel")

    # --- Deeply Recessed Slatted Front Grille, Headlight Buckets & Winch Bullbar ---
    # Recessed dark radiator cavity + chrome surround + 3 sculpted horizontal chrome slats
    _add_box(hull, (0.0, -2.41, 1.12), (1.36, 0.10, 0.44), "chassis")
    _add_box(hull, (0.0, -2.435, 1.33), (1.38, 0.07, 0.05), "steel")
    _add_box(hull, (0.0, -2.435, 0.91), (1.38, 0.07, 0.05), "steel")
    for sx in (-0.67, 0.67):
        _add_box(hull, (sx, -2.435, 1.12), (0.06, 0.07, 0.44), "steel")
    for gz in (1.00, 1.12, 1.24):
        _add_box(hull, (0.0, -2.455, gz), (1.22, 0.06, 0.048), "steel")
    # Recessed black headlight reflector housings flanking grille
    for sx in (-0.79, 0.79):
        _add_box(hull, (sx, -2.42, 1.15), (0.34, 0.10, 0.28), "chassis")

    # Heavy off-road steel front bumper with angled approach wings, winch drum & shackles
    _add_box(hull, (0.0, -2.54, 0.82), (1.42, 0.30, 0.26), "steel", bevel=0.035, bevel_segments=1)
    for sx in (-1.0, 1.0):
        _add_box(hull, (sx * 0.84, -2.49, 0.84), (0.44, 0.26, 0.22), "steel", rot=(0.0, 0.0, sx * -0.22), bevel=0.025)
        # Recessed bumper fog lamp bezel
        _add_box(hull, (sx * 0.78, -2.60, 0.82), (0.14, 0.06, 0.10), "chassis", bevel=0.01)
        # Forged recovery D-shackle mounts
        _add_box(hull, (sx * 0.48, -2.68, 0.80), (0.07, 0.12, 0.12), "steel", bevel=0.012)
    # Exposed winch drum, wound cable ribs & fairlead rollers
    _add_cylinder_between(hull, (-0.24, -2.60, 0.88), (0.24, -2.60, 0.88), 0.092, 0.092, "steel", segments=10)
    for kx in (-0.14, 0.0, 0.14):
        _add_cylinder_between(hull, (kx - 0.015, -2.60, 0.88), (kx + 0.015, -2.60, 0.88), 0.102, 0.102, "chassis", segments=8)
    # Swept tubular winch bullbar arch
    bullbar_pts = [
        (-0.74, -2.62, 0.94),
        (-0.68, -2.65, 1.24),
        (-0.56, -2.64, 1.38),
        (0.56, -2.64, 1.38),
        (0.68, -2.65, 1.24),
        (0.74, -2.62, 0.94),
    ]
    _add_tube_path(hull, bullbar_pts, 0.040, "steel", segments=8)
    _add_cylinder_between(hull, (-0.68, -2.65, 1.16), (0.68, -2.65, 1.16), 0.030, 0.030, "steel", segments=6)

    # --- Curved Tubular Rear-Bed Rollcage with Gussets & Roof Light Bar ---
    roll_arch = [
        (-0.84, 0.88, 1.50),
        (-0.82, 0.92, 2.02),
        (-0.70, 0.94, 2.16),
        (0.70, 0.94, 2.16),
        (0.82, 0.92, 2.02),
        (0.84, 0.88, 1.50),
    ]
    _add_tube_path(hull, roll_arch, 0.044, "chassis", segments=10)
    for sx in (-1.0, 1.0):
        _add_tube_path(
            hull,
            [(sx * 0.80, 0.94, 2.08), (sx * 0.82, 1.42, 1.82), (sx * 0.84, 1.92, 1.50)],
            0.040,
            "chassis",
            segments=8,
        )
        # Welded steel gusset brackets
        _add_box(hull, (sx * 0.72, 0.94, 2.06), (0.16, 0.05, 0.14), "steel", rot=(0.0, sx * 0.78, 0.0))
    # Lightbar mount bracket across rollcage top
    _add_box(hull, (0.0, 0.90, 2.21), (1.16, 0.10, 0.06), "chassis", bevel=0.01)

    hull_obj = hull.build_object(bpy, "ThunderHull", mat_atlas, split_angle_deg=38.0)

    # --- Emissive Quad-LED Headlights & Rollcage Flood Pods (1 mesh) ---
    lights = SplitPartBuilder()
    for sx in (-0.79, 0.79):
        _add_box(lights, (sx, -2.47, 1.19), (0.28, 0.04, 0.09), "body", bevel=0.01, world_body_uv=False)
        _add_box(lights, (sx, -2.47, 1.09), (0.28, 0.04, 0.07), "body", bevel=0.01, world_body_uv=False)
    for lx in (-0.42, -0.14, 0.14, 0.42):
        _add_box(lights, (lx, 0.84, 2.24), (0.16, 0.06, 0.09), "body", bevel=0.015, world_body_uv=False)
    lights.build_object(bpy, "ThunderHeadlightsMesh", mat_headlight, split_angle_deg=38.0)

    # --- Articulated Rear-Bed Flamethrower Turret (`TurretYaw` -> `TurretPitch` -> `FlamerNozzle`) ---
    yaw_origin = (0.0, 1.56, 1.00)
    ty = SplitPartBuilder()
    _add_cylinder_between(ty, (0.0, 0.0, 0.0), (0.0, 0.0, 0.08), 0.38, 0.34, "chassis", segments=12)
    _add_cylinder_between(ty, (0.0, 0.0, 0.08), (0.0, 0.0, 0.16), 0.24, 0.18, "steel", segments=10)
    _add_cylinder_between(ty, (0.0, 0.0, 0.14), (0.0, 0.0, 1.14), 0.088, 0.076, "steel", segments=10)
    _add_box(ty, (0.0, 0.0, 1.16), (0.38, 0.16, 0.09), "chassis")
    for sx in (-0.17, 0.17):
        _add_box(ty, (sx, 0.0, 1.28), (0.065, 0.16, 0.25), "chassis")
    for sx in (-0.30, 0.30):
        _add_cylinder_between(ty, (sx, 0.12, 0.14), (sx, 0.12, 0.86), 0.140, 0.140, "accent", segments=10)
        _add_cylinder_between(ty, (sx, 0.12, 0.86), (sx, 0.12, 0.96), 0.140, 0.060, "accent", segments=10)
        _add_cylinder_between(ty, (sx, 0.12, 0.96), (sx, 0.12, 1.06), 0.036, 0.030, "stripe", segments=6)
        _add_cylinder_between(ty, (sx, 0.12, 0.44), (sx, 0.12, 0.58), 0.146, 0.146, "stripe", segments=10)
        for sz_b in (0.28, 0.72):
            _add_cylinder_between(ty, (sx, 0.12, sz_b - 0.025), (sx, 0.12, sz_b + 0.025), 0.148, 0.148, "chassis", segments=8)
        hose_pts = [
            (sx, 0.12, 1.05),
            (sx * 0.82, 0.15, 1.18),
            (sx * 0.14, 0.05, 1.18),
        ]
        _add_tube_path(ty, hose_pts, 0.024, "chassis", segments=5)
    turret_yaw_obj = ty.build_object(
        bpy, "TurretYaw", mat_atlas, location=yaw_origin, parent=hull_obj, split_angle_deg=38.0
    )

    # TurretPitch (child of TurretYaw, pointing -Y forward above rollcage)
    tp = SplitPartBuilder()
    _add_box(tp, (0.0, 0.04, 0.0), (0.26, 0.58, 0.24), "chassis", bevel=0.025, bevel_segments=1)
    _add_box(tp, (0.0, -0.06, 0.13), (0.18, 0.36, 0.05), "steel")
    _add_cylinder_between(tp, (0.0, -0.22, 0.02), (0.0, -1.16, 0.02), 0.088, 0.072, "steel", segments=10)
    for by in (-0.40, -0.66, -0.92):
        _add_cylinder_between(tp, (0.0, by + 0.04, 0.02), (0.0, by - 0.04, 0.02), 0.108, 0.108, "chassis", segments=10)
    _add_cylinder_between(tp, (0.0, -1.05, 0.02), (0.0, -1.18, 0.02), 0.092, 0.114, "stripe", segments=10)
    _add_cylinder_between(tp, (0.0, -0.08, -0.11), (0.0, -1.06, -0.08), 0.038, 0.032, "accent", segments=8)
    _add_cylinder_between(tp, (-0.17, 0.34, 0.0), (0.17, 0.34, 0.0), 0.022, 0.022, "steel", segments=6)
    for sx in (-0.17, 0.17):
        _add_cylinder_between(tp, (sx, 0.34, -0.10), (sx, 0.34, 0.12), 0.026, 0.026, "chassis", segments=6)
    turret_pitch_obj = tp.build_object(
        bpy, "TurretPitch", mat_atlas, location=(0.0, 0.0, 1.32), parent=turret_yaw_obj, split_angle_deg=38.0
    )

    # FlamerNozzle (emissive igniter tip + pilot flame child of TurretPitch)
    fn = SplitPartBuilder()
    _add_cylinder_between(fn, (0.0, 0.04, 0.0), (0.0, -0.11, 0.0), 0.072, 0.046, "body", segments=10, world_body_uv=False)
    _add_cylinder_between(fn, (0.0, -0.08, -0.07), (0.0, -0.11, 0.07), 0.028, 0.012, "body", segments=6, world_body_uv=False)
    fn.build_object(bpy, "FlamerNozzle", mat_flame, location=(0.0, -1.20, 0.02), parent=turret_pitch_obj)


# ---------------------------------------------------------------------------
# 2. VEHICLE-AMBULANCE (Type-I Rescue Ambulance #274, ref-ambulance-squad.jpg)
# ---------------------------------------------------------------------------


def _build_ambulance_atlas() -> Any:
    """Build 1024x1024 Albedo + 512x512 ORM (Roughness/Metallic) + 512x512 Normal PBR atlas."""
    def _assemble(sz: int) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        half = sz // 2
        q = sz // 4
        body_a, body_r, body_m, body_b = _gen_automotive_body_tile(
            half,
            631,
            (0.78, 0.81, 0.84),
            mud_height_cut=0.34,
            gore_strength=0.62,
            rust_strength=0.25,
            seam_xs=(0.24, 0.48, 0.72),
            seam_ys=(0.42,),
            base_rough=0.36,
            base_metal=0.18,
        )
        chas_a, chas_r, chas_b = pbr.gen_tire_tread_maps(size=half, seed=632, mud=0.38)
        steel_a, steel_r, steel_m, steel_b = _gen_diamond_steel_tile(half, q, 633, (0.52, 0.57, 0.62))

        acc_a, acc_r, acc_b = pbr.gen_painted_armor_maps(
            size=half, seed=634, base=(0.82, 0.13, 0.13), mud_bottom=0.14, scratches=0.20
        )
        acc_a, acc_r, acc_b = acc_a[:, :q, :], acc_r[:, :q], acc_b[:, :q]
        acc_m = np.full((half, q), 0.18, dtype=np.float32)

        str_a, str_r, str_b = pbr.gen_painted_armor_maps(
            size=half, seed=636, base=(0.11, 0.23, 0.46), mud_bottom=0.14, scratches=0.18
        )
        str_a, str_r, str_b = str_a[:, :q, :], str_r[:, :q], str_b[:, :q]
        str_m = np.full((half, q), 0.20, dtype=np.float32)

        glass_a, glass_r, glass_m, glass_b = _gen_tinted_glass_tile(half, q, 637, "#111C28")

        albedo = np.zeros((sz, sz, 3), dtype=np.float32)
        rough = np.full((sz, sz), 0.48, dtype=np.float32)
        metal = np.zeros((sz, sz), dtype=np.float32)
        bump = np.full((sz, sz), 0.5, dtype=np.float32)
        margin = 5 if sz >= 1024 else 3

        albedo[0:half, 0:half, :] = body_a
        rough[0:half, 0:half] = body_r
        metal[0:half, 0:half] = body_m
        bump[0:half, 0:half] = _feather_bump_border(body_b, margin=margin)

        albedo[0:half, half:sz, :] = chas_a
        rough[0:half, half:sz] = np.clip(chas_r, 0.34, 0.90)
        metal[0:half, half:sz] = 0.16
        bump[0:half, half:sz] = _feather_bump_border(chas_b, margin=margin)

        tiles = [
            (0, q, steel_a, steel_r, steel_m, steel_b),
            (q, 2 * q, acc_a, np.clip(acc_r * 0.80, 0.22, 0.66), acc_m, acc_b),
            (2 * q, 3 * q, str_a, np.clip(str_r * 0.82, 0.24, 0.68), str_m, str_b),
            (3 * q, sz, glass_a, glass_r, glass_m, glass_b),
        ]
        for x0, x1, ta, tr, tm, tb in tiles:
            albedo[half:sz, x0:x1, :] = np.clip(ta, 0.0, 1.0)
            rough[half:sz, x0:x1] = tr
            metal[half:sz, x0:x1] = tm
            bump[half:sz, x0:x1] = _feather_bump_border(tb, margin=max(2, margin - 1))
        return albedo, rough, metal, bump

    albedo_hi, _, _, _ = _assemble(1024)
    _, rough_512, metal_512, bump_512 = _assemble(512)
    return pbr.make_pbr_textured_material(
        "AmbulanceAtlas",
        albedo_hi,
        roughness_map=rough_512,
        metallic=metal_512,
        bump_map=bump_512,
        bump_strength=0.40,
        jpeg_quality=76,
    )


def build_vehicle_ambulance(bpy: Any) -> None:
    """Build sculpted Type-I Rescue Ambulance #274 with framed multi-pod StrobeBar."""
    mat_atlas = _build_ambulance_atlas()
    mat_headlight = make_emissive_material(
        bpy, "AmbulanceHeadlights", "#F2FAFF", emission_hex="#E8F6FF", emission_strength=4.0
    )
    mat_strobe = make_emissive_material(
        bpy, "AmbulanceStrobeGlow", "#FF2424", emission_hex="#FF2222", emission_strength=4.8
    )

    hull = SplitPartBuilder(body_z_bounds=(0.76, 2.86), body_y_bounds=(-2.82, 2.88))

    # --- Heavy-Duty Commercial Chassis & Dual Rear Wheels (grounded at z = 0) ---
    wheel_r = 0.47
    front_y = -1.94
    rear_y = 1.46
    front_track_x = 0.96
    rear_track_x = 0.88

    _add_wheel(hull, (-front_track_x, front_y, wheel_r), wheel_r, 0.30, is_left=True, dual=False, knobby=False)
    _add_wheel(hull, (front_track_x, front_y, wheel_r), wheel_r, 0.30, is_left=False, dual=False, knobby=False)
    _add_wheel(hull, (-rear_track_x, rear_y, wheel_r), wheel_r, 0.27, is_left=True, dual=True, knobby=False)
    _add_wheel(hull, (rear_track_x, rear_y, wheel_r), wheel_r, 0.27, is_left=False, dual=True, knobby=False)

    # Axles, differentials & frame rails
    for wy in (front_y, rear_y):
        _add_cylinder_between(hull, (-0.94, wy, wheel_r), (0.94, wy, wheel_r), 0.072, 0.072, "chassis", segments=8)
        _add_box(hull, (0.0, wy, wheel_r), (0.28, 0.26, 0.25), "chassis")
    for sx in (-0.50, 0.50):
        _add_box(hull, (sx, 0.02, 0.64), (0.14, 5.16, 0.16), "chassis")

    # --- Sculpted Type-I Heavy Commercial Front Cab (y: -2.76 .. -0.64, windshield y >= -1.52!) ---
    # Lofted contoured commercial truck hood (hood top z <= 1.56 for clear 1P cab view!)
    hood_sections = [
        (
            -2.74,
            [
                (-0.94, 0.80),
                (-0.98, 1.28),
                (-0.84, 1.42),
                (-0.42, 1.45),
                (0.42, 1.45),
                (0.84, 1.42),
                (0.98, 1.28),
                (0.94, 0.80),
            ],
        ),
        (
            -2.46,
            [
                (-0.98, 0.78),
                (-1.02, 1.34),
                (-0.88, 1.49),
                (-0.44, 1.52),
                (0.44, 1.52),
                (0.88, 1.49),
                (1.02, 1.34),
                (0.98, 0.78),
            ],
        ),
        (
            -1.48,
            [
                (-0.99, 0.78),
                (-1.03, 1.38),
                (-0.90, 1.53),
                (-0.46, 1.56),
                (0.46, 1.56),
                (0.90, 1.53),
                (1.03, 1.38),
                (0.99, 0.78),
            ],
        ),
    ]
    _add_loft_y(hull, hood_sections, "body", smooth=True)
    # Sculpted crimson rescue hood stripe & cowl vent
    _add_box(hull, (0.0, -2.10, 1.545), (0.44, 1.08, 0.024), "accent", bevel=0.008)
    _add_box(hull, (0.0, -1.54, 1.56), (1.42, 0.14, 0.035), "chassis", bevel=0.01)

    # Flared curved front fender arches with inner wheelhouse depth
    for sx in (-1.0, 1.0):
        _add_curved_arch(
            hull,
            sx * 0.80,
            sx * 1.13,
            front_y,
            wheel_r + 0.04,
            wheel_r + 0.10,
            wheel_r + 0.23,
            "chassis",
            start_deg=12.0,
            end_deg=168.0,
            steps=8,
        )

    # Lower commercial cab doors & recessed cab interior
    _add_box(hull, (0.0, -1.06, 1.16), (2.02, 0.92, 0.76), "body", bevel=0.04, bevel_segments=1)
    _add_box(hull, (0.0, -1.00, 1.84), (1.64, 0.66, 0.56), "chassis")
    # Cab roof & beveled A/B pillars framing recessed windshield & door windows
    _add_prism_x(
        hull,
        [(-1.20, 2.16), (-1.14, 2.24), (-0.60, 2.24), (-0.60, 2.16)],
        1.84,
        0.0,
        "body",
        bevel=0.035,
        bevel_segments=1,
        taper_top_x=0.94,
    )
    for sx in (-1.0, 1.0):
        _add_tube_path(
            hull,
            [(sx * 0.92, -1.50, 1.53), (sx * 0.86, -1.16, 2.18)],
            0.068,
            "body",
            segments=6,
        )
        _add_box(hull, (sx * 0.92, -0.68, 1.86), (0.12, 0.16, 0.66), "body")
        # Recessed cab side windows & door handles
        _add_box(hull, (sx * 0.93, -1.05, 1.88), (0.05, 0.58, 0.48), "glass", rot=(0.0, sx * 0.08, 0.0))
        _add_box(hull, (sx * 1.02, -0.82, 1.38), (0.04, 0.14, 0.05), "steel")
        # Twin-arm heavy commercial west-coast mirrors
        _add_cylinder_between(hull, (sx * 0.98, -1.34, 1.58), (sx * 1.18, -1.38, 1.62), 0.016, 0.014, "steel", segments=5)
        _add_cylinder_between(hull, (sx * 0.96, -1.26, 1.94), (sx * 1.18, -1.38, 1.90), 0.016, 0.014, "steel", segments=5)
        _add_box(hull, (sx * 1.20, -1.38, 1.76), (0.08, 0.14, 0.34), "chassis")
        # Diamond-plate cab running boards with step cutouts
        _add_box(hull, (sx * 1.07, -1.06, 0.64), (0.20, 0.96, 0.08), "steel")

    # Recessed smoked cab windshield & wiper arms
    _add_box(hull, (0.0, -1.35, 1.88), (1.66, 0.06, 0.62), "glass", rot=(-0.44, 0.0, 0.0))
    for wx in (-0.38, 0.38):
        _add_cylinder_between(hull, (wx - 0.12, -1.49, 1.57), (wx + 0.10, -1.41, 1.74), 0.011, 0.009, "chassis", segments=5)

    # Heavy commercial slatted grille, headlight bezels & armored front steel tow bumper
    _add_box(hull, (0.0, -2.74, 1.15), (1.42, 0.10, 0.50), "chassis")
    for gz in (0.98, 1.09, 1.20, 1.31):
        _add_box(hull, (0.0, -2.78, gz), (1.22, 0.06, 0.045), "steel")
    for sx in (-0.80, 0.80):
        _add_box(hull, (sx, -2.75, 1.18), (0.34, 0.09, 0.28), "chassis")
    # Armored heavy steel tow bumper with cutout fog-lamp pockets & tow hooks
    _add_box(hull, (0.0, -2.87, 0.78), (2.16, 0.32, 0.30), "steel", bevel=0.04, bevel_segments=1)
    _add_box(hull, (0.0, -2.95, 0.78), (1.38, 0.12, 0.15), "chassis")
    for sx in (-0.84, 0.84):
        _add_box(hull, (sx, -2.98, 0.78), (0.22, 0.06, 0.12), "chassis")
    for sx in (-0.42, 0.42):
        _add_box(hull, (sx, -3.02, 0.72), (0.07, 0.14, 0.10), "steel")

    # --- Sculpted Type-I Modular Rescue Box (y: -0.64 .. +2.78, z: 0.76 .. 2.76) ---
    _add_box(hull, (0.0, 1.07, 1.76), (2.28, 3.42, 2.00), "body", bevel=0.07, bevel_segments=2)
    # Aluminum perimeter roof extrusion & louvered roof HVAC / Medical A/C shroud
    _add_box(hull, (0.0, 1.07, 2.76), (2.18, 3.32, 0.06), "steel")
    _add_box(hull, (0.0, 1.54, 2.88), (1.16, 1.24, 0.22), "body", bevel=0.04, bevel_segments=1)
    for ly in (1.20, 1.42, 1.64, 1.86):
        _add_box(hull, (0.0, ly, 2.99), (0.86, 0.07, 0.03), "chassis")

    # Emergency rescue livery stripes, recessed compartment lockers, wheel arches & emblems
    for sx in (-1.0, 1.0):
        _add_box(hull, (sx * 1.142, 1.07, 1.38), (0.028, 3.32, 0.26), "stripe")
        _add_box(hull, (sx * 1.145, 1.07, 1.58), (0.028, 3.32, 0.10), "accent")
        _add_box(hull, (sx * 1.145, 1.07, 0.86), (0.05, 3.34, 0.18), "steel")
        _add_box(hull, (sx * 1.155, 1.07, 0.99), (0.05, 3.34, 0.055), "chassis")
        _add_curved_arch(
            hull,
            sx * 0.76,
            sx * 1.21,
            rear_y,
            wheel_r + 0.05,
            wheel_r + 0.11,
            wheel_r + 0.23,
            "chassis",
            start_deg=12.0,
            end_deg=168.0,
            steps=8,
        )
        # 3 Recessed side utility equipment locker doors with beveled frames & chrome paddle latches
        for cy, cw, ch in ((-0.16, 0.64, 0.88), (0.58, 0.64, 0.66), (2.34, 0.66, 0.88)):
            cz_door = 1.22 if ch > 0.7 else 1.12
            _add_box(hull, (sx * 1.142, cy, cz_door), (0.026, cw, ch), "chassis", bevel=0.008)
            _add_box(hull, (sx * 1.148, cy, cz_door), (0.024, cw - 0.05, ch - 0.05), "body", bevel=0.008)
            _add_box(hull, (sx * 1.162, cy + 0.14, cz_door - 0.06), (0.032, 0.12, 0.08), "steel", bevel=0.008)
        for sy in (0.10, 2.10):
            _add_box(hull, (sx * 1.142, sy, 2.58), (0.04, 0.34, 0.18), "chassis")
        _add_star_of_life(hull, (sx * 1.148, 0.42, 2.16), "X", span=0.58, thickness=0.030, slot="stripe")
        _add_red_cross(hull, (sx * 1.148, 1.94, 2.16), "X", span=0.54, thickness=0.030, slot="accent")

    # Roof aerial Red Cross & front upper box bulkhead Star-of-Life badges (cleanly clear of StrobeBar!)
    _add_red_cross(hull, (0.0, 0.26, 2.80), "Z", span=0.94, thickness=0.03, slot="accent")
    for sx in (-0.88, 0.88):
        _add_star_of_life(hull, (sx, -0.65, 2.34), "Y", span=0.28, thickness=0.024, slot="stripe")

    # Dark aerodynamic lightbar frame housings & pod dividers on Hull (frames StrobeBar lenses!)
    _add_box(hull, (0.0, -0.66, 2.63), (1.74, 0.14, 0.20), "chassis")
    for dx in (-0.56, -0.28, 0.0, 0.28, 0.56):
        _add_box(hull, (dx, -0.71, 2.63), (0.045, 0.14, 0.18), "chassis")
    _add_box(hull, (0.0, -0.96, 2.28), (1.26, 0.24, 0.08), "chassis")
    for dx in (-0.40, 0.0, 0.40):
        _add_box(hull, (dx, -0.96, 2.34), (0.045, 0.22, 0.12), "chassis")

    # Rear Double Medical Doors, Recessed Windows, Hinges, Grab Handles & Diamond-Plate Step Bumper
    _add_box(hull, (0.0, 2.785, 1.76), (0.055, 0.04, 1.78), "chassis")
    for sx in (-1.0, 1.0):
        _add_box(hull, (sx * 0.48, 2.785, 2.16), (0.64, 0.05, 0.62), "chassis")
        _add_box(hull, (sx * 0.48, 2.795, 2.16), (0.56, 0.04, 0.54), "glass")
        _add_box(hull, (sx * 0.50, 2.785, 1.48), (0.82, 0.036, 0.20), "accent")
        _add_box(hull, (sx * 0.50, 2.785, 1.24), (0.82, 0.036, 0.14), "stripe")
        _add_box(hull, (sx * 0.13, 2.815, 1.66), (0.06, 0.06, 0.18), "steel")
        for hz in (1.16, 1.78, 2.38):
            _add_box(hull, (sx * 0.96, 2.80, hz), (0.10, 0.06, 0.08), "steel")
        _add_cylinder_between(hull, (sx * 1.06, 2.82, 1.24), (sx * 1.06, 2.82, 1.92), 0.020, 0.020, "steel", segments=6)
        _add_box(hull, (sx * 0.80, 2.79, 2.58), (0.40, 0.07, 0.18), "chassis")
        _add_box(hull, (sx * 0.94, 2.79, 1.04), (0.18, 0.06, 0.24), "accent")

    # Heavy diamond-plate rear step bumper with rubber dock guards
    _add_box(hull, (0.0, 2.94, 0.72), (2.28, 0.32, 0.18), "steel", bevel=0.025, bevel_segments=1)
    for sx in (-1.00, 1.00):
        _add_box(hull, (sx, 2.98, 0.72), (0.22, 0.34, 0.22), "chassis")

    hull_obj = hull.build_object(bpy, "AmbulanceHull", mat_atlas, split_angle_deg=38.0)

    # --- Emissive Headlights, Fog Lamps & Side Scene Floods (1 mesh) ---
    lights = SplitPartBuilder()
    for sx in (-0.80, 0.80):
        _add_box(lights, (sx, -2.79, 1.22), (0.28, 0.04, 0.10), "body", world_body_uv=False)
        _add_box(lights, (sx, -2.79, 1.11), (0.28, 0.04, 0.07), "body", world_body_uv=False)
        _add_box(lights, (sx * 1.05, -3.00, 0.78), (0.16, 0.04, 0.08), "body", world_body_uv=False)
    for sx in (-1.0, 1.0):
        for sy in (0.10, 2.10):
            _add_box(lights, (sx * 1.158, sy, 2.58), (0.03, 0.26, 0.11), "body", world_body_uv=False)
    lights.build_object(bpy, "AmbulanceHeadlightsMesh", mat_headlight, split_angle_deg=38.0)

    # --- Named `StrobeBar` Multi-Pod Emergency Lightbar (emissive child for runtime pulse) ---
    sb = SplitPartBuilder()
    for lx in (-0.70, -0.42, -0.14, 0.14, 0.42, 0.70):
        _add_box(sb, (lx, -0.73, 2.63), (0.21, 0.10, 0.13), "body", world_body_uv=False)
    for lx in (-0.50, -0.20, 0.20, 0.50):
        _add_box(sb, (lx, -0.96, 2.35), (0.22, 0.18, 0.10), "body", world_body_uv=False)
    for sx in (-0.80, 0.80):
        _add_box(sb, (sx, 2.82, 2.58), (0.32, 0.06, 0.12), "body", world_body_uv=False)
    sb.build_object(bpy, "StrobeBar", mat_strobe, location=(0.0, 0.0, 0.0), parent=hull_obj, split_angle_deg=38.0)


# ---------------------------------------------------------------------------
# Entrypoint: build_model(bpy, params)
# ---------------------------------------------------------------------------


def build_model(bpy: Any, params: dict[str, Any]) -> None:
    variant = str(params.get("variant", "vehicle-thunder"))
    if variant == "vehicle-thunder":
        build_vehicle_thunder(bpy)
    elif variant == "vehicle-ambulance":
        build_vehicle_ambulance(bpy)
    else:
        raise ValueError(f"Unsupported vehicle fleet variant: {variant}")
