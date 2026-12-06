"""Katana and bomb: meshes + procedural shaders (baked by sl_core.build_single).

Blender coordinates (Z up). Katana: blade points +Z (glTF +Y), cutting edge faces +X, flats face
+-Y (glTF +-Z). Bomb: fuse on top (+Z / glTF +Y), origin at the sphere centre.
Parts (face attribute 'part'): katana 0 blade, 1 gold, 2 tsuba iron, 3 handle wrap, 4 black metal;
bomb 0 body, 1 band + rivets, 2 cap, 3 fuse.
"""
import math
import bmesh
from mathutils import Vector, noise as mn
import sl_core as C

TAU = 2 * math.pi

# ============================================================================ KATANA
KL, KK, SORI = 0.70, 0.055, 0.018
H_RX, H_RY, H_P = 0.0135, 0.0113, 0.0235     # handle ellipse radii and wrap pitch
H_Z0, H_Z1 = -0.019, -0.255


def k_width(s):
    return 0.031 - 0.0075 * (s / KL)


def k_cx(s):
    return -SORI * (s / KL) ** 2


def blade_ring(s):
    w = k_width(s)
    cx = k_cx(s)
    t = s / KL
    ht = 0.0034 * (1 - 0.3 * t)
    hs = 0.0027 * (1 - 0.35 * t)
    m = 0.0009
    xe, xs, xsp = w / 2, -w / 2 + 0.3 * w, -w / 2
    if s > KL - KK:
        u = (s - (KL - KK)) / KK
        xe = -w / 2 + w * math.sqrt(max(0.0, 1 - u * u))
        xs = min(xs, xe - 0.0006 * (1 - u))
        f = (1 - u) ** 0.6
        ht, hs, m = ht * f, hs * f, m * (1 - u)
    pts = [(xe, 0), (xs, ht), (xsp, hs), (xsp - m, 0), (xsp, -hs), (xs, -ht)]
    return [Vector((cx + x, y, s)) for x, y in pts]


def katana_mesh(bm):
    pl, pc = C.layers(bm)
    # ---- blade
    stations = [0.0016 + (KL - KK - 0.0016) * i / 33 for i in range(34)]
    stations += [KL - KK + KK * (1 - (1 - i / 10) ** 1.3) for i in range(1, 10)]
    rings = [[bm.verts.new(p) for p in blade_ring(s)] for s in stations]
    w = k_width(KL)
    tip = bm.verts.new((k_cx(KL) - w / 2, 0, KL))
    faces = []
    for r0, r1 in zip(rings[:-1], rings[1:]):
        for k in range(6):
            faces.append(bm.faces.new((r0[k], r0[(k + 1) % 6], r1[(k + 1) % 6], r1[k])))
    for k in range(6):
        faces.append(bm.faces.new((rings[-1][k], rings[-1][(k + 1) % 6], tip)))
    faces.append(bm.faces.new(list(reversed(rings[0]))))
    for f in faces:
        f[pl] = 0.0
        f[pc] = 0
        f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    bm.edges.ensure_lookup_table()
    sharp_v = set()
    for r in rings:
        sharp_v |= {r[0], r[1], r[5], r[3]}
    for f in faces:
        for e in f.edges:
            if e.verts[0] in sharp_v and e.verts[1] in sharp_v:
                a, b = e.verts
                ia = next((r.index(a) for r in rings if a in r), None)
                ib = next((r.index(b) for r in rings if b in r), None)
                if ia is not None and ia == ib:
                    e.smooth = False
    # ---- habaki (gold collar)
    C.lathe(bm, [(0.0, 0.0017), (1.0, 0.0017), (1.0, 0.028), (0.93, 0.034), (0.0, 0.034)],
            rx=0.0185, ry=0.0064, sides=24, part=1.0, piece=1, center=(-0.0005, 0))
    # ---- seppa (washers)
    for z0, z1 in ((0.0001, 0.0016), (-0.0076, -0.0061)):
        C.lathe(bm, [(0.0, z0), (1.0, z0), (1.0, z1), (0.0, z1)], rx=0.0195, ry=0.0148, sides=32,
                part=1.0, piece=2)
    # ---- tsuba
    C.lathe(bm, [(0.0, -0.006), (0.84, -0.006), (0.9, -0.0068), (1.0, -0.0066), (1.0, 0.0006),
                 (0.9, 0.0008), (0.84, 0.0), (0.0, 0.0)], rx=0.040, ry=0.037, sides=48, part=2.0, piece=3)
    # ---- fuchi
    C.lathe(bm, [(0.0, -0.0076), (1.0, -0.0076), (1.03, -0.012), (1.0, -0.0195), (0.0, -0.0195)],
            rx=0.0152, ry=0.0128, sides=24, part=4.0, piece=4)
    # ---- handle with raised ito wrap
    def waist(z):
        t = (z - H_Z0) / (H_Z1 - H_Z0)
        return 1.0 - 0.045 * math.sin(math.pi * t) + 0.02 * t

    def wrap_disp(a, z):
        s = -z
        u = s / H_P + (a - math.pi / 2) / TAU
        v = s / H_P - (a - math.pi / 2) / TAU
        du = abs((u % 1.0) - 0.5)
        dv = abs((v % 1.0) - 0.5)
        m = min(du, dv)
        win = min(1.0, max(0.0, (m - 0.30) / 0.06))
        return 0.0011 * (1 - win)

    prof = []
    n = 60
    for i in range(n):
        z = H_Z0 + 0.002 - (H_Z0 - H_Z1 + 0.004) * i / (n - 1)
        prof.append((waist(z), z))
    C.lathe(bm, prof, rx=H_RX, ry=H_RY, sides=24, part=3.0, piece=5, disp=wrap_disp)
    # ---- kashira (pommel)
    C.lathe(bm, [(0.0, -0.2535), (1.0, -0.2535), (1.04, -0.262), (0.96, -0.2695), (0.62, -0.2728),
                 (0.0, -0.2738)], rx=H_RX * 1.04, ry=H_RY * 1.04, sides=24, part=4.0, piece=6)
    # ---- menuki (gold ornaments peeking through the wrap windows)
    for sgn, zc in ((1, -5 * H_P), (-1, -5.5 * H_P)):
        ry = H_RY * waist(zc)

        def shape(d, sgn=sgn, zc=zc, ry=ry):
            lobe = 1 + 0.25 * math.cos(3 * math.atan2(d.y, d.x))
            return Vector((d.x * 0.0034 * lobe, sgn * (ry - 0.0002) + d.z * 0.0022 * sgn, zc + d.y * 0.0062 * lobe))
        C.uv_sphere(bm, 12, 8, shape, pole="Z", part=1.0, piece=7)


def katana_shader(g):
    x, y, z = g.x, g.y, g.z
    part = g.attr("part")
    is_bl = g.cmp(part, 0.0)
    is_au = g.cmp(part, 1.0)
    is_ts = g.cmp(part, 2.0)
    is_wr = g.cmp(part, 3.0)
    is_bk = g.cmp(part, 4.0)
    # --- blade
    t = z / KL
    xr = x + t.sq() * SORI
    w = t * -0.0075 + 0.031
    uk = g.remap(z, KL - KK, KL, 0.0, 1.0)
    xe = (1.0 - uk.sq()).max(0.0).sqrt() * w - w * 0.5
    de = xe - xr
    hn = g.noise(g.combine(z * 30.0, 0.0, 0.0), scale=1.0, detail=3)
    hl = (z * 150.0 + hn * 5.0).sin() * 0.0018 + (z * 430.0).sin() * 0.0009 + 0.0062 + (hn - 0.5) * 0.0024
    hl = hl * (1.0 - uk * 0.35)
    hard = g.smooth(0.0009, -0.0009, de - hl)
    nie = g.smooth(0.0016, 0.0, (de - hl).abs()) * g.smooth(0.25, 0.05, g.voronoi(scale=2200.0)["Distance"])
    xs = w * -0.2
    shin = g.smooth(0.0004, -0.0004, xr - xs)
    hada = g.noise(g.combine(x * 900.0, y * 900.0, z * 40.0), scale=1.0, detail=6, rough=0.65)
    ji = g.ramp(hada, [(0.3, "#8b9199"), (0.7, "#a7adb5")])
    bl = g.mix(hard, ji, g.ramp(hada, [(0.3, "#d9dde2"), (0.7, "#eef0f3")]))
    bl = g.mix(shin, bl, "#6c727b")
    bl = g.mix(nie * 0.8, bl, "#ffffff")
    xg = w * -0.35
    hi = g.smooth(0.0026, 0.0016, (xr - xg).abs()) * g.smooth(0.03, 0.05, z) * g.smooth(KL - KK - 0.02, KL - KK - 0.05, z)
    bl_rough = 0.14 + hard * 0.2 - shin * 0.06 + hada * 0.06 + nie * 0.05
    # --- gold
    gn = g.noise(scale=300.0, detail=4)
    au = g.ramp(gn, [(0.3, "#a8822c"), (0.7, "#d6ae4e")])
    # --- tsuba (polar engraved pattern)
    rr = ((x / 0.040).sq() + (y / 0.037).sq()).sqrt()
    th = g.atan2(y / 0.037, x / 0.040)
    petal = g.smooth(0.2, 0.08, (th * 4.0).sin().abs() * 0.5 + ((rr - 0.64) / 0.16).abs() * 0.5 - 0.15)
    ring = g.smooth(0.018, 0.006, (rr - 0.86).abs())
    pat = g.noise(scale=140.0, detail=5, rough=0.7)
    ts = g.ramp(pat, [(0.3, "#1e1c1b"), (0.6, "#2f2b28"), (0.85, "#4a3324")])
    ts = g.mix(petal, ts, "#121110")
    ts = g.mix(ring, ts, "#c39a3e")
    # --- wrap
    s = -z
    a = g.atan2(y / H_RY, x / H_RX)
    u = s * (1.0 / H_P) + (a - math.pi / 2) * (1.0 / TAU)
    v = s * (1.0 / H_P) - (a - math.pi / 2) * (1.0 / TAU)
    du = (u.fract() - 0.5).abs()
    dv = (v.fract() - 0.5).abs()
    win = g.smooth(0.30, 0.36, du.min(dv))
    thread = g.noise(g.combine((u - v) * 40.0, (u + v) * 3.0, 0.0), scale=1.0, detail=2)
    which = g.gt(du, dv)
    thread2 = g.noise(g.combine((u + v) * 40.0, (u - v) * 3.0, 0.0), scale=1.0, detail=2)
    thr = g.lerp(thread, thread2, which)
    silk = g.ramp(thr, [(0.3, "#14161f"), (0.6, "#23273a"), (0.8, "#363c58")])
    same_v = g.voronoi(scale=1800.0, feature="F1")["Distance"]
    same = g.ramp(same_v, [(0.0, "#f4eedd"), (0.4, "#e3dac2"), (0.7, "#b9ad90")])
    wr = g.mix(win, silk, same)
    # --- black metal
    bk = g.ramp(g.noise(scale=200.0, detail=4), [(0.3, "#141416"), (0.7, "#26262a")])
    bkr = g.smooth(0.0145, 0.0152, ((x / 1.0).sq() + (y * (H_RX / H_RY)).sq()).sqrt()) * 0.0
    col = g.mix(is_au, bl, au)
    col = g.mix(is_ts, col, ts)
    col = g.mix(is_wr, col, wr)
    col = g.mix(is_bk, col, bk)
    rough = (is_bl * bl_rough + is_au * (0.26 + gn * 0.12) + is_ts * (0.55 + pat * 0.15 - ring * 0.25)
             + is_wr * (g.lerp(0.62, 0.48, win) + thr * 0.1) + is_bk * 0.32)
    metal = is_bl + is_au + is_ts * (0.75 - ring * 0.0 + ring * 0.25) + is_bk * 0.8
    height = (is_bl * (hada * 0.08 - hi * 1.0) + is_au * gn * 0.3 + is_ts * (pat * 0.4 - petal * 0.8 + ring * 0.3)
              + is_wr * ((1.0 - win) * thr * 0.6 + win * (1.0 - same_v) * 0.5) + is_bk * 0.0)
    return dict(base=col, rough=rough, metal=metal, height=height, bump_dist=0.0006, ao_strength=0.5)


# ============================================================================ BOMB
BR = 0.09


def bomb_mesh(bm):
    def shape(d):
        n = mn.noise(d * 3.0) * 0.004
        return d * BR * (1 + n)
    C.uv_sphere(bm, 48, 32, shape, pole="Z", part=0.0, piece=0)
    C.lathe(bm, [(0.975, -0.016), (1.035, -0.0135), (1.05, -0.009), (1.05, 0.009), (1.035, 0.0135), (0.975, 0.016)],
            rx=BR, sides=48, part=1.0, piece=1)
    for k in range(12):
        a = TAU * k / 12 + TAU / 24
        c = Vector((math.cos(a), math.sin(a), 0)) * BR * 1.05
        nrm = Vector((math.cos(a), math.sin(a), 0))

        def shape(d, c=c, nrm=nrm):
            return c + d * 0.0042 - nrm * 0.0015
        C.uv_sphere(bm, 10, 6, shape, pole="Z", part=1.0, piece=2 + k)
    C.lathe(bm, [(0.0, 0.08), (0.028, 0.08), (0.028, 0.096), (0.033, 0.0985), (0.033, 0.106), (0.029, 0.1085),
                 (0.021, 0.1085), (0.016, 0.105), (0.0, 0.104)], rx=1.0, sides=24, part=2.0, piece=20)
    path = C.catmull([(0, 0, 0.098), (0.001, 0, 0.122), (0.008, 0.004, 0.143), (0.022, 0.007, 0.157),
                      (0.038, 0.006, 0.162), (0.052, 0.002, 0.157), (0.06, -0.002, 0.149)], 22)
    rad = [0.0048 - 0.0008 * i / 21 for i in range(22)]
    rad[-1] = 0.0026
    C.tube(bm, path, rad, sides=8, part=3.0, piece=21)


FUSE_TIP = (0.06, -0.002, 0.149)


def bomb_shader(g):
    x, y, z = g.x, g.y, g.z
    part = g.attr("part")
    is_b = g.cmp(part, 0.0)
    is_band = g.cmp(part, 1.0)
    is_cap = g.cmp(part, 2.0)
    is_f = g.cmp(part, 3.0)
    dents = g.voronoi(scale=55.0, feature="SMOOTH_F1")["Distance"]
    scr = g.noise(g.combine(x * 30.0, y * 30.0, z * 900.0), scale=1.0, detail=4)
    scr2 = g.noise(g.combine(z * 30.0, x * 900.0, y * 30.0), scale=1.0, detail=4)
    lines = g.smooth(0.62, 0.7, scr).max(g.smooth(0.64, 0.72, scr2))
    mott = g.noise(scale=25.0, detail=5)
    body = g.ramp(mott, [(0.3, "#1b1d21"), (0.7, "#2c3036")])
    body = g.mix(lines * 0.5, body, "#6a6f78")
    body = g.mix(g.smooth(0.55, 0.8, g.noise(scale=12.0, detail=3)) * 0.35, body, "#3a2a22")
    bn = g.noise(scale=220.0, detail=4)
    brass = g.ramp(bn * 0.7 + mott * 0.3, [(0.25, "#6f5524"), (0.55, "#a8823a"), (0.8, "#caa458")])
    steel = g.ramp(bn, [(0.3, "#4a4e55"), (0.7, "#6f747c")])
    rope_s = ((x + y) * 520.0 + z * 700.0).sin()
    rope = g.ramp(rope_s * 0.35 + 0.5 + (g.noise(scale=900.0) - 0.5) * 0.3,
                  [(0.2, "#6e5230"), (0.55, "#a98a58"), (0.85, "#c9ad7a")])
    tdist = ((x - FUSE_TIP[0]).sq() + (y - FUSE_TIP[1]).sq() + (z - FUSE_TIP[2]).sq()).sqrt()
    char = g.smooth(0.012, 0.004, tdist)
    rope = g.mix(char, rope, "#17110c")
    rope = g.mix(g.smooth(0.003, 0.0, tdist), rope, "#e2552a")
    col = g.mix(is_band, body, brass)
    col = g.mix(is_cap, col, steel)
    col = g.mix(is_f, col, rope)
    rough = (is_b * (0.38 + mott * 0.12 - lines * 0.1 + dents * 0.1) + is_band * (0.3 + bn * 0.15)
             + is_cap * 0.36 + is_f * 0.9)
    metal = is_b * 0.85 + is_band + is_cap
    height = is_b * (dents * 0.8 - lines * 0.15) + is_band * bn * 0.3 + is_cap * bn * 0.2 + is_f * (rope_s * 0.5 + 0.5)
    return dict(base=col, rough=rough, metal=metal, height=height, bump_dist=0.0007, ao_strength=0.55)
