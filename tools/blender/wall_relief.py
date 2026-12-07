"""Give the painted wooden wall depth: a normal map from its grain, relit by the paper lantern.

blender -b --factory-startup --python-exit-code 1 --python tools/blender/wall_relief.py

Reads media/wall.webp (the painted source, left untouched) and writes:
  media/wall-lit.webp   the wall with relief shading: grain and plank seams lit from the lantern
                        (warm, falling off with distance) and faintly from the cool window on the left
  media/wall-glow.webp  the lantern's light alone (black elsewhere); style.css screens it over the
                        wall and flickers its opacity, so the light breathes without any per-frame work
  media/wall-normal.webp the derived tangent-space normal map (reference; not loaded by the game)
"""
import os
import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
MEDIA = os.path.abspath(os.path.join(HERE, "..", "..", "media"))

LANTERN = (0.962, 0.30)        # lantern centre, as a fraction of width / height (see wall.webp)
LANTERN_Z = 0.20               # lantern distance in front of the wall, as a fraction of width
FALLOFF = 0.30                 # distance (fraction of width) at which the lantern's light halves
WARM = np.array([1.0, 0.62, 0.30], np.float32)
COOL = np.array([0.45, 0.70, 0.85], np.float32)


def load(name):
    im = bpy.data.images.load(os.path.join(MEDIA, name))
    im.colorspace_settings.name = "Non-Color"   # raw sRGB values in and out, no conversion
    w, h = im.size
    px = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(px)
    return px.reshape(h, w, 4)[::-1, :, :3].copy(), (w, h)   # top row first


def save(rgb, name, size, quality=82):
    w, h = size
    im = bpy.data.images.new(name, w, h, alpha=False)
    im.colorspace_settings.name = "Non-Color"
    px = np.ones((h, w, 4), np.float32)
    px[..., :3] = np.clip(rgb, 0, 1)[::-1]
    im.pixels.foreach_set(px.ravel())
    sc = bpy.context.scene
    sc.render.image_settings.file_format = "WEBP"
    sc.render.image_settings.quality = quality
    sc.render.image_settings.color_mode = "RGB"
    path = os.path.join(MEDIA, name)
    im.save_render(path, scene=sc)
    print("WROTE", path, os.path.getsize(path) // 1024, "KB")


def blur(a, r, ry=None):
    """Separable box blur, three passes (close to a Gaussian of sigma ~ r); ry: other radius for rows."""
    out = a
    for _ in range(3):
        for axis in (0, 1):
            k = 2 * int(r if axis == 1 or ry is None else ry) + 1
            pad = [(0, 0)] * out.ndim
            pad[axis] = (k // 2, k // 2)
            c = np.cumsum(np.pad(out, pad, mode="edge"), axis=axis, dtype=np.float64)
            c = np.concatenate([np.zeros_like(np.take(c, [0], axis=axis)), c], axis=axis)
            n = out.shape[axis]
            out = ((np.take(c, range(k, k + n), axis=axis) - np.take(c, range(0, n), axis=axis)) / k).astype(np.float32)
    return out


def main():
    src, size = load("wall.webp")
    w, h = size
    lum = src @ np.array([0.3, 0.59, 0.11], np.float32)
    # Height: grain and seams (dark = low). The planks run horizontally, so the grain is smoothed
    # along x and kept sharp across it; normalised by local contrast so the dim left side gets as
    # much relief as the bright lantern side.
    fine = blur(lum, 5, ry=0)
    detail = fine - blur(lum, 16)
    contrast = blur(np.abs(detail), 24) + 0.015
    height = np.tanh(detail / contrast * 0.5)
    gy, gx = np.gradient(height)
    n = np.dstack([-gx * 0.5, gy * 1.6, np.ones_like(gx)])      # x right, y up, z out of the wall
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    save(n * 0.5 + 0.5, "wall-normal.webp", size, 90)

    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    lx, ly = LANTERN[0] * w, LANTERN[1] * h
    to = np.dstack([lx - xs, -(ly - ys), np.full_like(xs, LANTERN_Z * w)])
    dist = np.linalg.norm(to, axis=2, keepdims=True)
    L = to / dist
    flat = L[..., 2:3]                                             # what a flat wall would get
    lambert = np.clip((n * L).sum(axis=2, keepdims=True), 0, None)
    reach = 1.0 / (1.0 + (np.hypot(lx - xs, ly - ys)[..., None] / (FALLOFF * w)) ** 2)
    relief = lambert / np.maximum(flat, 0.05)                      # >1 on grain facing the lantern

    window = np.array([-0.75, 0.25, 0.6], np.float32)
    window /= np.linalg.norm(window)
    side = np.clip((n * window).sum(axis=2, keepdims=True), 0, None) / window[2]
    left = np.clip(1.15 - xs[..., None] / w * 1.6, 0, 1)

    # Base: seams and grain shaded by the relief everywhere, a little more where the light is.
    shade = 1.0 + (relief - 1.0) * (0.12 + 0.38 * reach) + (side - 1.0) * 0.1 * left
    lit = src * np.clip(shade, 0.55, 1.6)
    lit = lit * (0.86 + 0.14 * reach)                              # slightly deeper away from the lantern
    save(lit, "wall-lit.webp", size, 92)

    # Lantern light alone: warm, falling off with distance, raking across the grain.
    albedo = np.clip(src / (blur(lum, 40)[..., None] + 0.08), 0, 2.5) * 0.35
    glow = albedo * WARM * reach * (lambert * 1.5) ** 1.2
    glow += WARM * 0.05 * reach ** 2                               # soft haze near the lantern
    save(glow, "wall-glow.webp", size, 80)


main()
