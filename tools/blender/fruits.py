"""Fruit definitions: shape (bmesh), skin shader, cross-section (flesh) shader, metadata.

Coordinates are Blender (Z up). Cut plane is x = 0; the flesh shader paints the section in
object-space (y, z) and receives `d`, the signed distance in metres to the cut outline.
Parts: 0 body skin, 1 stem, 2 leaf/calyx/crown.
"""
import math
from mathutils import Vector, noise as mn
import sl_core as C
from sl_core import hexc

TAU = 2 * math.pi


def seed_ring(g, theta, q, q0, n, reff, half_len, half_w, seed=0.0, drop=0.12, jitter=0.06, taper=0.35, full=False):
    """Teardrop seeds on a ring at normalised radius q0 (polar coords theta, q). Returns the mask, or
    with full=True (mask, dome, pocket): dome rises to 1 at the seed centre (depth for the normal map),
    pocket is the wet hollow just around the seed."""
    t = theta * (n / TAU) + 0.5
    cell = t.floor()
    f = t.fract() - 0.5
    r1 = g.white(cell + seed)
    r2 = g.white(cell + seed + 37.0)
    r3 = g.white(cell + seed + 71.0)
    u = (f + (r3 - 0.5) * 0.25) * (TAU * q0 * reff / n)
    v = (q - q0 - (r1 - 0.5) * jitter) * reff
    w = (v * (taper / half_len) + 1.0) * half_w
    e = (u / w).sq() + (v / half_len).sq()
    m = g.smooth(1.0, 0.7, e)
    keep = g.gt(r2, drop)
    if not full:
        return m * keep
    dome = (1.0 - e).max(0.0).sqrt() * keep
    pocket = g.smooth(2.1, 1.05, e) * (1.0 - m) * keep
    return m * keep, dome, pocket


# ============================================================================ WATERMELON
WM_A = (0.148, 0.19, 0.145)


def wm_mesh(bm):
    def shape(d):
        n = mn.noise(d * 1.7 + Vector((3.1, 0.2, 7.7))) * 0.012
        return Vector((d.x * WM_A[0], d.y * WM_A[1], d.z * WM_A[2])) * (1 + n)
    C.uv_sphere(bm, 64, 40, shape, pole="Y")
    C.tube(bm, [(0.003, 0.184, 0.0), (0.004, 0.196, 0.001), (0.006, 0.204, 0.006), (0.004, 0.207, 0.012)],
           [0.0065, 0.005, 0.004, 0.0032], sides=8, part=1.0, piece=1)


def wm_skin(g):
    x, y, z = g.x, g.y, g.z
    part = g.attr("part")
    phi = g.atan2(z, x)
    n1 = g.noise(scale=5.0, detail=3)
    n2 = g.noise(scale=22.0, detail=5, rough=0.6)
    n3 = g.noise(scale=70.0, detail=4, rough=0.6)
    s = (phi * 9.0 + (n1 - 0.5) * 6.0 + (n2 - 0.5) * 2.4 + (n3 - 0.5) * 0.9).sin()
    stripe = g.smooth(-0.2, 0.35, s)          # feathered edge
    core = g.smooth(0.3, 0.85, s)             # darkest heart of each stripe
    mott = g.noise(scale=90.0, detail=6, rough=0.65)
    tone = g.noise(scale=9.0, detail=2)       # slow light/dark drift across the melon
    veins = g.smooth(0.045, 0.0, g.voronoi(scale=150.0, feature="DISTANCE_TO_EDGE")["Distance"])
    light = g.ramp(mott * 0.7 + tone * 0.3, [(0.25, "#8dbd5c"), (0.5, "#76aa48"), (0.75, "#5e9238")])
    mid = g.ramp(mott, [(0.3, "#2f6828"), (0.7, "#3d7832")])
    dark = g.ramp(mott, [(0.3, "#143c15"), (0.7, "#1f4d1d")])
    col = g.mix(veins * (1.0 - stripe) * 0.45, light, "#4f8a34")
    col = g.mix(stripe, col, mid)
    col = g.mix(core * 0.85, col, dark)
    bloom = g.smooth(0.55, 0.8, g.noise(scale=140.0, detail=3))
    zn = z / WM_A[2]
    spot = g.smooth(-0.45, -0.9, zn) * g.smooth(0.35, 0.65, g.noise(scale=12, detail=3))
    col = g.mix(spot * 0.85, col, g.ramp(mott, [(0.3, "#d9c873"), (0.7, "#c2b55a")]))
    rp = (x.sq() + z.sq()).sqrt()
    scar = g.smooth(0.016, 0.006, rp)
    col = g.mix(scar * g.gt(y, 0.0), col, "#7a6a3a")
    col = g.mix(scar * g.lt(y, 0.0) * 0.9, col, "#5b4a2a")
    stem = g.cmp(part, 1.0)
    col = g.mix(stem, col, g.ramp(g.noise(scale=400, detail=3), [(0.3, "#6c7a35"), (0.8, "#8a8a45")]))
    rough = 0.34 + stripe * 0.05 + mott * 0.1 + bloom * 0.16 + stem * 0.3
    height = mott * 0.5 + n2 * 0.35 + veins * 0.25 + stem * g.noise(scale=900, detail=2)
    return dict(base=col, rough=rough, height=height, bump_dist=0.0006, ao_strength=0.4)


def wm_flesh(g, d):
    y, z = g.y, g.z
    yn, zn = y / WM_A[1], z / WM_A[2]
    q = (yn.sq() + zn.sq()).sqrt()
    theta = g.atan2(zn, yn)
    grain = g.voronoi(scale=480.0, feature="F1")["Distance"]
    gn = g.noise(scale=45.0, detail=4)
    red = g.ramp(q + (gn - 0.5) * 0.18, [(0.0, "#b80d2c"), (0.5, "#d0162f"), (0.82, "#df2a3e"), (0.97, "#ec5866")])
    red = g.mix(g.smooth(0.12, 0.45, grain) * 0.18, red, "#f0707a")
    rind = g.ramp(g.remap(d, 0.002, 0.017, 0.0, 1.0), [(0.0, "#2c6a2a"), (0.1, "#76ad52"), (0.4, "#c9e3a6"), (1.0, "#f2f5d8")])
    tflesh = g.smooth(0.0135, 0.022, d + (gn - 0.5) * 0.005)
    col = g.mix(tflesh, rind, red)
    skin = g.smooth(0.003, 0.0019, d)
    col = g.mix(skin, col, "#1c4a1a")
    reff = 0.165
    s1, d1, p1 = seed_ring(g, theta, q, 0.6, 20, reff, 0.0085, 0.0048, seed=1.0, jitter=0.16, drop=0.1, full=True)
    s2, d2, p2 = seed_ring(g, theta + 0.15, q, 0.38, 12, reff, 0.0075, 0.0043, seed=9.0, drop=0.2, jitter=0.14, full=True)
    s4, d4, p4 = seed_ring(g, theta + 0.3, q, 0.5, 16, reff, 0.0078, 0.0045, seed=4.0, drop=0.6, jitter=0.12, full=True)
    s3 = seed_ring(g, theta + 0.12, q, 0.74, 26, reff, 0.0045, 0.0026, seed=21.0, drop=0.6)
    seeds = s1.max(s2).max(s4)
    dome = d1.max(d2).max(d4)
    pocket = p1.max(p2).max(p4)
    pale = s3
    col = g.mix(pocket * tflesh * 0.55, col, "#9e0a24")          # darker, wetter hollow round each seed
    sparkle = g.smooth(0.08, 0.0, grain) * tflesh
    col = g.mix(sparkle * 0.22, col, "#ff8f98")                   # juice beads catching light
    seedcol = g.ramp(dome * 0.7 + g.noise(scale=700) * 0.3, [(0.15, "#070403"), (0.55, "#1d110b"), (0.9, "#3a2416")])
    col = g.mix(pale, col, "#efe6c8")
    col = g.mix(seeds, col, seedcol)
    rough = g.lerp(0.55, 0.3, tflesh) + grain * 0.12 - seeds * 0.1
    height = (1.0 - grain) * 0.3 * tflesh + dome * 1.2 - pocket * 0.5 + pale * 0.4 + gn * 0.15
    return dict(base=col, rough=rough, height=height, bump_dist=0.0007, wet=tflesh * (1.0 - pale * 0.6))


# ============================================================================ CITRUS (shared)
def pores(g, scale):
    v = g.voronoi(scale=scale, feature="F1")
    return v["Distance"]


def citrus_skin(g, R, base_stops, pore_scale, stem_tint, part_cols):
    x = g.x
    part = g.attr("part")
    mott = g.noise(scale=55.0, detail=4, rough=0.6)
    drift = g.noise(scale=7.0, detail=2)
    pd = pores(g, pore_scale)
    pd2 = pores(g, pore_scale * 2.3)
    pit = g.smooth(0.3, 0.04, pd)
    gland = g.smooth(0.35, 0.65, pd)                 # the raised skin between pores
    col = g.ramp(mott * 0.7 + drift * 0.3, base_stops)
    col = g.mix(pit * 0.45, col, base_stops[0][1])
    col = g.mix(gland * 0.12, col, base_stops[-1][1])
    xn = x / R
    tint = g.smooth(0.82, 0.98, xn) * g.smooth(0.3, 0.7, g.noise(scale=180, detail=3))
    col = g.mix(tint * 0.75, col, stem_tint)
    navel = g.smooth(-0.96, -0.995, xn)
    col = g.mix(navel * 0.8, col, "#8a6a2a")
    stem = g.cmp(part, 1.0)
    calyx = g.cmp(part, 2.0)
    col = g.mix(stem, col, part_cols[0])
    col = g.mix(calyx, col, g.ramp(g.noise(scale=500), [(0.3, part_cols[1]), (0.8, "#6f8a2c")]))
    rough = 0.3 + pit * 0.24 - gland * 0.06 + mott * 0.08 + (stem + calyx) * 0.25
    height = pd.min(0.42) * 1.0 + pd2.min(0.4) * 0.25 + mott * 0.25 + navel * -0.6
    return dict(base=col, rough=rough, height=height, bump_dist=0.00035, ao_strength=0.45)


def citrus_flesh(g, d, R, nseg, zest_w, pith_w, flesh_stops, zest_col, pith_col, memb_col, core_r,
                 seeds=False, seed_col="#efe3b0"):
    y, z = g.y, g.z
    r = (y.sq() + z.sq()).sqrt()
    th = g.atan2(z, y)
    off = 0.5 if nseg % 2 else 0.0
    warp = g.noise(scale=90.0, detail=2)
    t = th * (nseg / TAU) + off
    tw = t + (warp - 0.5) * 0.18
    f = tw.fract()
    edge = f.min(1.0 - f) * (TAU / nseg) * r
    memb = g.smooth(0.0006, 0.00015, edge)
    vec = g.combine(t * 5.0, r * (1.0 / 0.0032), 0.0)
    cells = g.voronoi(vec, scale=1.0, feature="F1", dims="2D", rand=0.85)
    wallv = g.voronoi(vec, scale=1.0, feature="DISTANCE_TO_EDGE", dims="2D", rand=0.85)["Distance"]
    cf = g.math("ADD", cells["Color"], 0.0)
    wall = g.smooth(0.16, 0.03, wallv)
    ves = g.smooth(0.02, 0.3, wallv)                  # rises toward each vesicle's middle
    glint = g.smooth(0.4, 0.47, wallv) * g.gt(cf, 0.8)   # a few tiny wet specks; the clearcoat does the rest
    rn = r / R
    flesh = g.ramp(cf * 0.55 + rn * 0.45, flesh_stops)
    flesh = g.mix(wall * 0.4, flesh, memb_col)
    flesh = g.mix(g.smooth(0.3, 0.55, wallv) * 0.12, flesh, "#ffffff")
    flesh = g.mix(glint * 0.35, flesh, "#fff4d8")
    inner = zest_w + pith_w
    col = g.mix(memb, flesh, memb_col)
    seg_outer = g.smooth(inner + 0.0009, inner + 0.0002, d)
    col = g.mix(seg_outer * 0.8, col, memb_col)
    star = (th * nseg).cos() * 0.25 + 1.0
    core = g.smooth(core_r * 1.25, core_r * 0.9, r / star)
    col = g.mix(core, col, pith_col)
    sm = None
    if seeds:
        sm = seed_ring(g, th + (0.5 - off) * TAU / nseg, r / R, 0.32, nseg, R, R * 0.09, R * 0.045,
                       seed=3.0, drop=0.45, jitter=0.05, taper=-0.35)
        col = g.mix(sm, col, seed_col)
    pith = g.smooth(inner + 0.0002, inner - 0.0004, d)
    pithc = g.ramp(g.remap(d, zest_w, inner, 0.0, 1.0), [(0.0, zest_col), (0.18, pith_col), (1.0, pith_col)])
    col = g.mix(pith, col, pithc)
    zest = g.smooth(zest_w + 0.0002, zest_w - 0.0002, d)
    col = g.mix(zest, col, zest_col)
    juicy = (1.0 - pith) * (1.0 - core)
    rough = 0.55 - juicy * 0.25 + wall * 0.12
    height = ves * 0.8 * juicy - memb * 0.5 + pith * 0.3 + core * 0.2
    if sm is not None:
        height = height + sm * 0.8
        rough = rough - sm * 0.1
    return dict(base=col, rough=rough, height=height, bump_dist=0.0005, wet=juicy * (1.0 - wall * 0.3))


def calyx(bm, x0, R, nlobes=5, piece=1, stem_len=0.004, stem_r=0.0016, lobe_len=None, xdir=1.0):
    """Star-shaped calyx (part 2) and short stem (part 1) on the +X (or -X) pole."""
    lobe_len = lobe_len or R * 0.22
    for k in range(nlobes):
        a = TAU * k / nlobes + 0.3
        dv = Vector((0, math.cos(a), math.sin(a)))
        pts = []
        for i in range(4):
            t = i / 3
            p = Vector((x0 * xdir - xdir * (t * t) * lobe_len * 0.35, 0, 0)) + dv * (t * lobe_len)
            pts.append(p)
        C.tube(bm, pts, [0.0006, 0.0005, 0.0004, 0.0], [lobe_len * 0.22, lobe_len * 0.2, lobe_len * 0.12, 0.0],
               sides=4, up=(xdir, 0, 0), part=2.0, piece=piece)
    C.tube(bm, [(x0 * xdir - xdir * 0.0008, 0, 0), (x0 * xdir + xdir * stem_len * 0.6, 0.0002, 0.0003),
                (x0 * xdir + xdir * stem_len, 0.0005, 0.0008)],
           [stem_r, stem_r * 0.9, stem_r * 0.8], sides=8, part=1.0, piece=piece)


# ============================================================================ ORANGE
OR_R = 0.04


def or_mesh(bm):
    def shape(d):
        n = mn.noise(d * 2.3 + Vector((1.3, 4.2, 0.7))) * 0.012
        p = Vector((d.x * 0.94, d.y, d.z)) * OR_R * (1 + n)
        if d.x > 0.97:
            p.x -= OR_R * 0.06 * (d.x - 0.97) / 0.03
        return p
    C.uv_sphere(bm, 64, 40, shape, pole="X")
    calyx(bm, OR_R * 0.94 - OR_R * 0.06 + 0.0004, OR_R, nlobes=5, piece=1)


def or_skin(g):
    return citrus_skin(g, OR_R * 0.94, [(0.25, "#e06200"), (0.6, "#ef7600"), (0.85, "#f78c10")], 1050.0,
                       "#c8a22a", ("#6b6a2a", "#4e6b22"))


def or_flesh(g, d):
    return citrus_flesh(g, d, OR_R, 11, 0.0016, 0.0032,
                        [(0.0, "#e85a00"), (0.45, "#f06c00"), (0.8, "#f78410"), (1.0, "#fb9a24")],
                        "#ef6f00", "#fbefd2", "#ffc27a", 0.0042)


# ============================================================================ LEMON
LE_L, LE_R = 0.05, 0.034


def le_mesh(bm):
    def shape(d):
        n = mn.noise(d * 2.1 + Vector((5.3, 1.2, 2.7))) * 0.015
        ax = abs(d.x)
        tip = max(0.0, (ax - 0.86) / 0.14) ** 2 * 0.22
        rad = 1.0 - 0.1 * ax ** 4
        p = Vector((d.x * (1 + tip) * LE_L, d.y * LE_R * rad, d.z * LE_R * rad)) * (1 + n)
        return p
    C.uv_sphere(bm, 64, 40, shape, pole="X")
    calyx(bm, LE_L * 1.22 - 0.001, LE_R, nlobes=5, piece=1, lobe_len=0.005, stem_len=0.003, stem_r=0.0013)


def le_skin(g):
    return citrus_skin(g, LE_L * 1.22, [(0.25, "#e6bc00"), (0.6, "#f2cf10"), (0.85, "#f8de3a")], 1250.0,
                       "#b8b830", ("#7a7a32", "#6a7a2a"))


def le_flesh(g, d):
    return citrus_flesh(g, d, LE_R, 9, 0.0014, 0.0042,
                        [(0.0, "#efcb22"), (0.45, "#f4d83a"), (0.8, "#f8e25a"), (1.0, "#fbea7a")],
                        "#ecc81c", "#fbf6e2", "#fdf0b0", 0.0055, seeds=True, seed_col="#f1e7c0")


# ============================================================================ APPLE
AP_R = 0.04


def ap_mesh(bm):
    def shape(d):
        c = d.z
        al = math.acos(max(-1.0, min(1.0, c)))
        phi = math.atan2(d.y, d.x)
        lobe = 1 + 0.035 * math.cos(5 * phi) * max(0.0, -c) ** 1.5
        wide = (1 + 0.09 * c - 0.05 * c * c) * lobe
        n = mn.noise(d * 1.9 + Vector((2.2, 3.3, 9.1))) * 0.02
        p = Vector((d.x * wide, d.y * wide, d.z * 0.9)) * AP_R * (1 + n)
        p.z -= AP_R * 0.42 * math.exp(-(al / 0.42) ** 2)
        p.z += AP_R * 0.22 * math.exp(-((math.pi - al) / 0.38) ** 2)
        return p
    C.uv_sphere(bm, 64, 40, shape, pole="Z")
    top = AP_R * 0.9 - AP_R * 0.42
    C.tube(bm, [(0.0012, 0.0, top - 0.002), (0.0016, 0.0003, top + 0.008), (0.0026, 0.0006, top + 0.017),
                (0.0046, 0.001, top + 0.024)], [0.0016, 0.0013, 0.0012, 0.0013], sides=8, part=1.0, piece=1)
    # leaf grows from the stem (same piece, so it stays attached in whichever half gets it)
    base = Vector((0.0024, 0.0006, top + 0.016))
    pts, w, th = [], [], []
    for i in range(7):
        t = i / 6
        pts.append(base + Vector((-0.04 * t, 0.006 * math.sin(t * 3), 0.012 * t - 0.012 * t * t)))
        w.append(0.0125 * math.sin(math.pi * min(1, t * 1.05)) ** 0.7 if 0 < t < 1 else (0.001 if t == 0 else 0.0))
        th.append(0.0009 * (1 - t) + 0.0002 if t < 1 else 0.0)
    C.tube(bm, pts, th, w, sides=4, up=(0, 0, 1), part=2.0, piece=1)


def ap_skin(g):
    x, y, z = g.x, g.y, g.z
    part = g.attr("part")
    zn = z / AP_R
    streak = g.noise(g.combine(x * 90.0, y * 90.0, z * 9.0), scale=1.0, detail=5, rough=0.6)
    blot = g.noise(scale=30.0, detail=3)
    red = g.ramp(streak * 0.7 + blot * 0.3, [(0.25, "#6e0818"), (0.5, "#9c0f27"), (0.7, "#c0172e"), (0.88, "#dc3d36")])
    ground = g.ramp(blot, [(0.3, "#c9b441"), (0.7, "#b4b24a")])
    # blush: full on the sunny shoulder, fading softly toward the base and into the stem cavity
    blush = g.smooth(-0.95, -0.2, zn) * g.smooth(0.62, 0.35, zn) + (g.noise(scale=6.0, detail=2) - 0.5) * 0.5
    blush = (blush + g.smooth(0.3, 0.7, streak) * 0.25).clamp()
    col = g.mix(blush.sqrt(), ground, red)
    lv = g.voronoi(scale=230.0, feature="F1", rand=0.9)
    size = g.math("ADD", lv["Color"], 0.0) * 0.05 + 0.02
    dots = g.smooth(size, size * 0.4, lv["Distance"]) * g.smooth(-0.8, -0.3, zn)
    col = g.mix(dots * (blush * 0.5 + 0.35), col, "#efd59a")
    stem = g.cmp(part, 1.0)
    leaf = g.cmp(part, 2.0)
    col = g.mix(stem, col, g.ramp(g.noise(scale=600, detail=3), [(0.3, "#4a2c14"), (0.8, "#6e4a24")]))
    col = g.mix(leaf, col, g.ramp(g.noise(scale=150, detail=3), [(0.3, "#3c7a22"), (0.8, "#5c9a2c")]))
    rough = 0.24 + streak * 0.08 + dots * 0.2 + (1.0 - blush) * 0.06 + stem * 0.4 + leaf * 0.2
    height = streak * 0.15 + dots * 0.5 + g.noise(scale=400, detail=3) * 0.2
    return dict(base=col, rough=rough, height=height, bump_dist=0.0003, ao_strength=0.5)


def ap_flesh(g, d):
    y, z = g.y, g.z
    gn = g.noise(scale=180.0, detail=4)
    cell = g.voronoi(scale=900.0, feature="F1")["Distance"]
    col = g.ramp(g.remap(d, 0.001, 0.014, 0.0, 1.0) + (gn - 0.5) * 0.2,
                 [(0.0, "#efe0a0"), (0.4, "#f7ecc4"), (1.0, "#fbf3d6")])
    col = g.mix(g.smooth(0.1, 0.35, cell) * 0.15, col, "#fff8e4")
    cz = z - 0.001
    e = ((y / 0.0125).sq() + (cz / 0.017).sq()).sqrt()
    core_line = g.smooth(0.07, 0.0, (e - 1.0).abs())
    core_in = g.smooth(1.0, 0.9, e)
    col = g.mix(core_in * 0.55, col, "#efe3ae")
    col = g.mix(core_line * 0.6, col, "#cdbf78")
    vline = g.smooth(0.0009, 0.0002, y.abs()) * g.smooth(0.014, 0.018, z) * 0.5
    col = g.mix(vline, col, "#d8c888")
    seeds = None
    for sx in (-1.0, 1.0):
        cy, czz = sx * 0.0052, -0.0005
        u = (y - cy)
        v = (z - czz)
        cav = ((u / 0.0042).sq() + (v / 0.0075).sq())
        cavm = g.smooth(1.0, 0.85, cav)
        col = g.mix(cavm, col, "#e9dca4")
        w = (v * (-0.35 / 0.0055) + 1.0) * 0.0026
        se = (u / w).sq() + (v / 0.0055).sq()
        sm = g.smooth(1.0, 0.75, se)
        hl = g.smooth(0.5, 0.1, ((u + 0.0008) / w).sq() + ((v - 0.0015) / 0.003).sq()) * sm
        col = g.mix(sm, col, "#4a2410")
        col = g.mix(hl * 0.5, col, "#8a5a32")
        seeds = sm if seeds is None else seeds.max(sm)
    skin = g.smooth(0.0011, 0.0005, d)
    col = g.mix(skin, col, "#a0102a")
    rough = 0.32 - seeds * 0.12 + cell * 0.12 + core_in * 0.08
    height = (1.0 - cell) * 0.3 + gn * 0.2 + seeds * 1.0 - core_line * 0.3
    return dict(base=col, rough=rough, height=height, bump_dist=0.0004, wet=(1.0 - skin) * 0.75)


# ============================================================================ KIWI
KI_A = (0.034, 0.026, 0.0245)


def ki_mesh(bm):
    def shape(d):
        n = mn.noise(d * 2.0 + Vector((7.1, 0.3, 3.3))) * 0.02
        ax = abs(d.x)
        p = Vector((d.x * KI_A[0] * (1 - 0.06 * ax ** 6), d.y * KI_A[1], d.z * KI_A[2])) * (1 + n)
        return p
    C.uv_sphere(bm, 64, 40, shape, pole="X")
    x0 = KI_A[0] * 0.94
    C.tube(bm, [(x0 - 0.0008, 0, 0), (x0 + 0.0015, 0.0001, 0.0002), (x0 + 0.0026, 0.0003, 0.0004)],
           [0.0022, 0.0018, 0.0014], sides=8, part=1.0, piece=1)


def ki_skin(g):
    x = g.x
    part = g.attr("part")
    fuzz = g.noise(g.combine(g.x * 2000.0, g.y * 600.0, g.z * 600.0), scale=1.0, detail=6, rough=0.7)
    fuzz2 = g.noise(scale=1500.0, detail=4, rough=0.7)
    hair = g.noise(g.combine(g.x * 300.0 + g.y * 900.0, g.y * 2400.0, g.z * 2400.0), scale=1.0, detail=4, rough=0.75)
    tufts = g.smooth(0.6, 0.75, hair)
    mott = g.noise(scale=60.0, detail=4)
    col = g.ramp(mott * 0.5 + fuzz * 0.3 + fuzz2 * 0.2, [(0.25, "#5a3f22"), (0.5, "#7a5b33"), (0.75, "#9c7c4c")])
    col = g.mix(tufts * 0.4, col, "#b8996a")
    xn = x / KI_A[0]
    ends = g.smooth(0.85, 0.99, xn.abs())
    col = g.mix(ends * 0.6, col, "#4a3418")
    tip = g.smooth(-0.95, -0.99, xn)
    col = g.mix(tip, col, "#2e2010")
    stem = g.cmp(part, 1.0)
    col = g.mix(stem, col, "#5a4426")
    rough = 0.82 + fuzz * 0.12
    height = fuzz * 0.6 + fuzz2 * 0.45 + tufts * 0.4 + mott * 0.25
    return dict(base=col, rough=rough, height=height, bump_dist=0.00025, ao_strength=0.45)


def ki_flesh(g, d):
    y, z = g.y, g.z
    yn, zn = y / KI_A[1], z / KI_A[2]
    q = (yn.sq() + zn.sq()).sqrt()
    th = g.atan2(zn, yn)
    rays = g.noise(g.combine(th.cos() * 3.0, th.sin() * 3.0, q * 0.6), scale=6.0, detail=3)
    rays2 = g.noise(g.combine(th.cos() * 9.0, th.sin() * 9.0, q * 1.5), scale=4.0, detail=2)
    col = g.ramp(q + (rays - 0.5) * 0.12, [(0.0, "#f4f0c6"), (0.26, "#eef0b8"), (0.34, "#a9d85a"),
                                          (0.6, "#78bc2e"), (0.9, "#5fa322"), (1.0, "#4f8a1c")])
    col = g.mix(g.smooth(0.55, 0.75, rays2) * g.smooth(0.3, 0.45, q) * 0.4, col, "#b6e070")
    corel = g.smooth(0.26, 0.2, q + (rays2 - 0.5) * 0.06)
    col = g.mix(corel * g.smooth(0.4, 0.7, rays2) * 0.3, col, "#ffffff")
    s1, d1, p1 = seed_ring(g, th, q, 0.43, 44, 0.025, 0.0014, 0.00075, seed=2.0, drop=0.15, jitter=0.07, taper=-0.3, full=True)
    s2, d2, p2 = seed_ring(g, th + 0.07, q, 0.5, 40, 0.025, 0.0012, 0.00065, seed=5.0, drop=0.35, jitter=0.07, taper=-0.3, full=True)
    seeds = s1.max(s2)
    dome = d1.max(d2)
    col = g.mix(p1.max(p2) * 0.35, col, "#5d9a1e")
    col = g.mix(seeds, col, g.ramp(dome, [(0.2, "#070403"), (0.9, "#2a1a0e")]))
    skin = g.smooth(0.0012, 0.0006, d)
    col = g.mix(skin, col, "#6a4e2c")
    rough = 0.3 + skin * 0.4 + rays2 * 0.08 - seeds * 0.12 + corel * 0.06
    height = rays2 * 0.35 + rays * 0.15 + dome * 1.2 + corel * 0.2
    return dict(base=col, rough=rough, height=height, bump_dist=0.0004, wet=1.0 - skin)


# ============================================================================ PINEAPPLE
PI_R, PI_H = 0.058, 0.098
N8, N13 = 8, 13


def pi_lattice(phi, zn):
    u = phi / TAU * N8 + zn * 4.0
    v = phi / TAU * N13 - zn * 6.5
    return u, v


def pi_mesh(bm):
    def shape(d):
        rho = math.hypot(d.x, d.y)
        phi = math.atan2(d.y, d.x)
        z = d.z
        r = PI_R * (1 - z * z) ** 0.28 * (1 - 0.06 * z)
        u, v = pi_lattice(phi, z)
        bump = (0.5 - 0.5 * math.cos(TAU * u)) * (0.5 - 0.5 * math.cos(TAU * v))
        r *= 1 + 0.035 * bump * (1 - abs(z) ** 6)
        if rho < 1e-9:
            return Vector((0, 0, z * PI_H))
        return Vector((d.x / rho * r, d.y / rho * r, z * PI_H))
    C.uv_sphere(bm, 60, 36, shape, pole="Z")
    nl = 22
    for k in range(nl):
        t = k / (nl - 1)
        phi = k * math.radians(137.5)
        beta = math.radians(10 + 58 * t)
        L = 0.17 - 0.08 * t + 0.015 * math.sin(k * 1.7)
        r0 = 0.004 + 0.012 * t
        out = Vector((math.cos(phi), math.sin(phi), 0))
        base = out * r0 + Vector((0, 0, PI_H - 0.006))
        pts, w, th = [], [], []
        for i in range(6):
            s = i / 5
            droop = 0.25 * t * s * s * L
            p = base + out * (math.sin(beta) * L * s + 0.15 * L * s * s * t) + Vector((0, 0, math.cos(beta) * L * s - droop))
            pts.append(p)
            w.append((0.0085 - 0.002 * t) * (1 - s) ** 0.8 if s < 1 else 0.0)
            th.append(0.0022 * (1 - s) + 0.0004 if s < 1 else 0.0)
        C.tube(bm, pts, th, w, sides=4, up=tuple(out), part=2.0, piece=k + 1)


def pi_skin(g):
    x, y, z = g.x, g.y, g.z
    part = g.attr("part")
    phi = g.atan2(y, x)
    zn = z / PI_H
    u = phi * (N8 / TAU) + zn * 4.0
    v = phi * (N13 / TAU) - zn * 6.5
    fu = u.fract() - 0.5
    fv = v.fract() - 0.5
    cell = g.white(u.floor() * 7.31 + v.floor() * 1.97)
    e = (fu.sq() + fv.sq()).sqrt() * 2.0
    fib = (g.atan2(fv, fu) * 18.0).sin() * (1.0 - e).clamp()
    ridge = g.smooth(0.55, 0.95, fu.abs().max(fv.abs()) * 2.0)
    mott = g.noise(scale=70.0, detail=4)
    body = g.ramp(e + (mott - 0.5) * 0.3 + (cell - 0.5) * 0.25, [(0.0, "#f4b232"), (0.45, "#dc8a1c"), (0.75, "#ac6614"), (1.0, "#5e4e16")])
    body = g.mix((cell - 0.55).max(0.0) * 1.2, body, "#8c9a3a")
    body = g.mix(fib * 0.18, body, "#7a4a12")
    body = g.mix(g.smooth(0.25, 0.85, zn) * 0.5, body, "#9a9a3a")
    body = g.mix(g.smooth(-0.3, -0.9, zn) * 0.4, body, "#c27a22")
    spike = g.smooth(0.16, 0.06, ((fu - fv) * 0.7).sq().sqrt().max(((fu + fv - 0.28)).abs() * 0.9))
    body = g.mix(spike, body, "#4a2e14")
    body = g.mix(ridge * 0.7, body, "#5c6a22")
    hair = g.noise(scale=900.0, detail=3)
    leafc = g.ramp(g.noise(g.combine(x * 300.0, y * 300.0, z * 40.0), scale=1.0, detail=3) * 0.5 + zn * 0.25,
                   [(0.2, "#2f5e2a"), (0.5, "#3f7a3a"), (0.8, "#6a9a5e")])
    leaf = g.cmp(part, 2.0)
    tipb = g.smooth(0.17, 0.26, z) * leaf
    leafc = g.mix(tipb * 0.6, leafc, "#8a7a3a")
    col = g.mix(leaf, body, leafc)
    rough = 0.42 + ridge * 0.2 + hair * 0.1 + e * 0.08 - leaf * 0.05
    height = ((1.0 - e).clamp().sqrt() * 0.9 + fib * 0.08) * (1.0 - leaf) - ridge * 0.5 + spike * 0.6 + hair * 0.15
    return dict(base=col, rough=rough, height=height, bump_dist=0.0012, ao_strength=0.6)


def pi_flesh(g, d):
    y, z = g.y, g.z
    zn = z / PI_H
    fib = g.noise(g.combine(y * 260.0, z * 25.0, 0.0), scale=1.0, detail=5, rough=0.6)
    fib2 = g.noise(g.combine(y * 900.0, z * 60.0, 3.0), scale=1.0, detail=3)
    col = g.ramp(fib * 0.6 + g.remap(d, 0.006, 0.04, 0.0, 1.0) * 0.4,
                 [(0.0, "#f0a800"), (0.4, "#f6bc10"), (0.75, "#fbcc28"), (1.0, "#fdd84a")])
    cw = 0.0115 * (1 - 0.35 * zn.sq())
    core = g.smooth(cw * 1.15, cw * 0.85, y.abs() + (fib2 - 0.5) * 0.002)
    col = g.mix(core, col, g.ramp(fib2, [(0.3, "#f3e2a0"), (0.8, "#fbefc4")]))
    eyes_v = g.voronoi(g.combine(y, z, 0.0), scale=70.0, feature="F1", dims="2D")["Distance"]
    band = g.smooth(0.003, 0.005, d) * g.smooth(0.012, 0.008, d)
    eyes = g.smooth(0.22, 0.12, eyes_v) * band
    col = g.mix(eyes, col, "#6a4a1e")
    col = g.mix(band * 0.3, col, "#e6b24a")
    rind = g.smooth(0.0042, 0.0028, d)
    col = g.mix(rind, col, g.ramp(fib2, [(0.3, "#8a5a1e"), (0.8, "#b27a2a")]))
    skin = g.smooth(0.0012, 0.0005, d)
    col = g.mix(skin, col, "#5a4a1a")
    rough = 0.3 + rind * 0.35 + core * 0.12 + fib2 * 0.08
    height = fib * 0.55 + fib2 * 0.4 - eyes * 0.6 + rind * 0.3
    return dict(base=col, rough=rough, height=height, bump_dist=0.0006, wet=(1.0 - rind) * (1.0 - core * 0.3))


FRUITS = {
    "watermelon": dict(mesh=wm_mesh, skin=wm_skin, flesh=wm_flesh, juice="#e8384f", radius=0.16),
    "orange": dict(mesh=or_mesh, skin=or_skin, flesh=or_flesh, juice="#ff9a1f", radius=0.04),
    "lemon": dict(mesh=le_mesh, skin=le_skin, flesh=le_flesh, juice="#f7e04a", radius=0.042),
    "apple": dict(mesh=ap_mesh, skin=ap_skin, flesh=ap_flesh, juice="#f3e3a6", radius=0.042),
    "kiwi": dict(mesh=ki_mesh, skin=ki_skin, flesh=ki_flesh, juice="#8cc63f", radius=0.032),
    "pineapple": dict(mesh=pi_mesh, skin=pi_skin, flesh=pi_flesh, juice="#ffd23f", radius=0.1),
}
ORDER = ["watermelon", "orange", "lemon", "apple", "kiwi", "pineapple"]
