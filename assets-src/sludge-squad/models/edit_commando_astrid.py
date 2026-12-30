"""Astrid: repaint the scan's red-cross emblems before the shared character rig runs.

The red cross on white is a legally protected emblem, so her helmet, chest pouch and sleeves carry
a neutral first-aid mark instead: a white cross on a green patch.
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from typing import Any

import numpy as np

PATCH_GREEN = (0.045, 0.400, 0.235)
CROSS_WHITE = (0.900, 0.905, 0.890)
BODY_HEIGHT_M = 1.72
# The vehicle painter softens edges over 7 mm; a figure needs a finer edge
AA_SHARPEN = 3.0


def _load_sibling(name: str) -> Any:
    path = Path(__file__).resolve().parent / f"{name}.py"
    spec = importlib.util.spec_from_file_location(f"_slxg_astrid_{name}", str(path))
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Unable to load {path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def _body_space(painter: Any, obj: Any) -> np.ndarray:
    """Texel positions in metres (feet at z=0, facing -Y)."""
    world = np.array(obj.matrix_world, dtype=np.float32)
    pos = painter.pos @ world[:3, :3].T + world[:3, 3]
    used = pos[painter.valid]
    low, high = used.min(axis=0), used.max(axis=0)
    centre = np.array([(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, low[2]], dtype=np.float32)
    return (pos - centre) * (BODY_HEIGHT_M / (high[2] - low[2]))


def _widen_gutter(painter: Any, pixels: int) -> None:
    """The later decimation slides triangles past their old chart edges, so paint well beyond them."""
    for _ in range(pixels):
        for axis, step in ((0, 1), (0, -1), (1, 1), (1, -1)):
            src = np.roll(painter.valid, step, axis=axis) & ~painter.valid
            painter.pos[src] = np.roll(painter.pos, step, axis=axis)[src]
            painter.valid |= src


def _repaint_emblems(bpy: Any) -> None:
    vehicle = _load_sibling("edit_ai_vehicle")
    bpy.context.view_layer.update()
    obj = max((o for o in bpy.context.scene.objects if o.type == "MESH"), key=lambda o: len(o.data.polygons))
    painter = vehicle._BodyPainter(bpy, obj)
    _widen_gutter(painter, 14)
    pos = _body_space(painter, obj)
    x, y, z = pos[..., 0], pos[..., 1], pos[..., 2]
    rgb = painter.albedo[..., :3]
    red = (rgb[..., 0] > 0.30) & (rgb[..., 0] > 1.25 * np.maximum(rgb[..., 1], rgb[..., 2]))

    def mark(u: np.ndarray, v: np.ndarray, near: np.ndarray, radius: float) -> None:
        dist = np.hypot(u, v)
        painter.fill((red & near & (dist < radius * 1.7)).astype(np.float32), CROSS_WHITE, 0.6, 0.0)
        painter.fill(vehicle._cover((dist - radius) * AA_SHARPEN) * near, PATCH_GREEN, 0.6, 0.0)
        long, wide = radius * 0.68, radius * 0.22
        arm_u = np.maximum(np.abs(u) - long, np.abs(v) - wide)
        arm_v = np.maximum(np.abs(v) - long, np.abs(u) - wide)
        cross = np.minimum(arm_u, arm_v)
        painter.fill(vehicle._cover(cross * AA_SHARPEN) * near, CROSS_WHITE, 0.6, 0.0)

    # Helmet front, chest pouch, both sleeves
    mark(x, z - 1.660, (y < -0.10) & (z > 1.57), 0.070)
    mark(x, z - 1.088, (y < -0.235), 0.092)
    for side in (-1.0, 1.0):
        sleeve = (x * side > 0.19) & (y < 0.045)
        mark(y + 0.055, z - 1.303, sleeve, 0.055)
    painter.commit()


def edit_model(bpy: Any, params: dict[str, Any]) -> None:
    _repaint_emblems(bpy)
    _load_sibling("rig_sludge_characters").edit_model(bpy, params)
