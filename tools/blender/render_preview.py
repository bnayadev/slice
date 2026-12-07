"""Studio preview of the exported GLBs (re-imports them, so it also validates the files).

blender -b --factory-startup --python tools/blender/render_preview.py
    -> assets/preview.png (all models from assets/manifest.json)
blender -b --factory-startup --python tools/blender/render_preview.py -- --out x.png --fruits watermelon apple [--quick]
"""
import sys, os, json, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
from mathutils import Vector, Matrix, Euler
import sl_core as C

CELL = 1.25


def imp(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    for o in new:
        if o.type != "MESH":
            for m in meshes:
                if m.parent == o:
                    mw = m.matrix_world.copy()
                    m.parent = None
                    m.matrix_world = mw
            bpy.data.objects.remove(o)
    return meshes[0]


def world_bbox(o):
    bpy.context.view_layer.update()
    ws = [o.matrix_world @ v.co for v in o.data.vertices]
    mn = Vector((min(v.x for v in ws), min(v.y for v in ws), min(v.z for v in ws)))
    mx = Vector((max(v.x for v in ws), max(v.y for v in ws), max(v.z for v in ws)))
    return mn, mx


def place(o, scale, rot, xy, lift=0.0):
    o.scale = (scale,) * 3
    o.rotation_mode = "QUATERNION"
    o.rotation_quaternion = rot
    o.location = (0, 0, 0)
    mn, mx = world_bbox(o)
    c = (mn + mx) / 2
    o.location = (xy[0] - c.x, xy[1] - c.y, -mn.z + lift)


def label(text, xy, size=0.085):
    cu = bpy.data.curves.new("lbl", "FONT")
    cu.body = text.upper()
    cu.size = size
    cu.align_x = "CENTER"
    cu.align_y = "CENTER"
    cu.extrude = 0.002
    ob = bpy.data.objects.new("lbl_" + text, cu)
    ob.location = (xy[0], xy[1], 0.001)
    bpy.context.scene.collection.objects.link(ob)
    m = bpy.data.materials.new("lbl")
    m.use_nodes = True if m.node_tree is None else True
    p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    p.inputs["Base Color"].default_value = C.hexc("#cfc4b2")
    p.inputs["Roughness"].default_value = 0.6
    cu.materials.append(m)


def fruit_group(fid, cx, cy, half_turn=True):
    base = os.path.join(C.ASSETS, "fruits")
    w = imp(os.path.join(base, f"{fid}.glb"))
    a = imp(os.path.join(base, f"{fid}_a.glb"))
    b = imp(os.path.join(base, f"{fid}_b.glb"))
    mn, mx = world_bbox(w)
    s = (0.56 if fid == "pineapple" else 0.5) / max((mx - mn))
    dx = 0.36 if fid == "pineapple" else 0.28
    place(w, s, Euler((0, 0, math.radians(-25))).to_quaternion(), (cx, cy + (0.12 if fid == "pineapple" else 0.2)))
    tgt = Vector((0.0, -1.0, 1.5)).normalized()
    qa = Vector((1, 0, 0)).rotation_difference(tgt)
    qb = Vector((-1, 0, 0)).rotation_difference(tgt)
    ta = Matrix.Rotation(math.radians(20), 4, tgt).to_quaternion()
    tb = Matrix.Rotation(math.radians(-20), 4, tgt).to_quaternion()
    place(a, s, ta @ qa, (cx - dx, cy - 0.24))
    place(b, s, tb @ qb, (cx + dx, cy - 0.24))
    label(fid, (cx, cy - 0.52))


def studio(quick):
    sc = bpy.context.scene
    # cyclorama backdrop
    bm = bmesh.new()
    prof = [(-6.0, 0.0)]
    for i in range(13):
        a = i / 12 * math.pi / 2
        prof.append((1.4 + math.sin(a) * 1.5, 1.5 - math.cos(a) * 1.5))
    prof.append((2.9, 6.0))
    rows = []
    for (y, z) in prof:
        rows.append([bm.verts.new((x, y, z)) for x in (-12.0, 12.0)])
    for r0, r1 in zip(rows[:-1], rows[1:]):
        f = bm.faces.new((r0[0], r0[1], r1[1], r1[0]))
        f.smooth = True
    bg = C.obj_from_bm("backdrop", bm)
    m = bpy.data.materials.new("backdrop")
    if m.node_tree is None:
        m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    p.inputs["Base Color"].default_value = C.hexc("#3b322c")   # warm dark, like the game's wooden wall
    p.inputs["Roughness"].default_value = 0.7
    bg.data.materials.append(m)

    def area(name, loc, size, energy, color, target=(0, 0.1, 0.1)):
        L = bpy.data.lights.new(name, "AREA")
        L.size = size
        L.energy = energy
        L.color = color
        o = bpy.data.objects.new(name, L)
        o.location = loc
        d = Vector(target) - Vector(loc)
        o.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
        sc.collection.objects.link(o)

    # Compact lights: wet cut faces mirror them as small highlights instead of a sheet of glare.
    area("key", (-3.0, -3.2, 4.2), 1.0, 700, (1.0, 0.93, 0.84))
    area("fill", (4.0, -2.5, 1.8), 1.6, 160, (0.85, 0.9, 1.0))
    area("rim", (0.5, 3.5, 3.5), 1.5, 650, (1.0, 0.86, 0.66))       # warm lantern rim
    area("top", (0.6, -0.9, 5.0), 0.35, 90, (1.0, 0.97, 0.92))      # small hot light: crisp glints on the wet cut faces
    wd = bpy.data.worlds.new("w")
    sc.world = wd
    if wd.node_tree is None:
        wd.use_nodes = True
    bgn = next(n for n in wd.node_tree.nodes if n.type == "BACKGROUND")
    bgn.inputs["Color"].default_value = (0.03, 0.025, 0.022, 1)
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 24 if quick else 160
    sc.cycles.use_denoising = True
    for vt in ("Khronos PBR Neutral", "Standard"):
        try:
            sc.view_settings.view_transform = vt
            sc.view_settings.exposure = -0.55
            break
        except TypeError:
            continue


def camera(cols, rows, quick):
    sc = bpy.context.scene
    cam = bpy.data.cameras.new("cam")
    cam.lens = 70
    o = bpy.data.objects.new("cam", cam)
    sc.collection.objects.link(o)
    sc.camera = o
    w = cols * CELL
    h = rows * CELL
    tgt = Vector((0, -0.05 * rows, 0.12))
    dist = (w / 2 * 1.04) / math.tan(math.atan(18 / cam.lens))
    d = Vector((0, -1.0, 0.85)).normalized()
    o.location = tgt + d * dist
    o.rotation_euler = (tgt - o.location).to_track_quat("-Z", "Y").to_euler()
    sc.render.resolution_x = 1000 if quick else 2000
    sc.render.resolution_y = int(sc.render.resolution_x * (rows * 1.0 + 0.25) / (cols * 1.0) * 1.05) if rows > 1 else int(sc.render.resolution_x * 0.42)


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    quick = "--quick" in argv
    out = os.path.join(C.ASSETS, "preview.png")
    fids, extra = None, []
    if "--out" in argv:
        out = os.path.abspath(argv[argv.index("--out") + 1])
    if "--fruits" in argv:
        i = argv.index("--fruits") + 1
        fids = []
        while i < len(argv) and not argv[i].startswith("--"):
            fids.append(argv[i]); i += 1
    if "--extra" in argv:
        i = argv.index("--extra") + 1
        while i < len(argv) and not argv[i].startswith("--"):
            extra.append(argv[i]); i += 1
    C.reset()
    if fids is None:
        man = json.load(open(os.path.join(C.ASSETS, "manifest.json")))
        fids = [f["id"] for f in man["fruits"]]
        extra = ["katana", "bomb"]
    cells = fids + extra
    cols = min(4, len(cells))
    rows = math.ceil(len(cells) / cols)
    for i, cid in enumerate(cells):
        r, c = divmod(i, cols)
        cx = (c - (cols - 1) / 2) * CELL
        cy = ((rows - 1) / 2 - r) * CELL
        if cid in ("katana", "bomb"):
            o = imp(os.path.join(C.ASSETS, f"{cid}.glb"))
            mn, mx = world_bbox(o)
            if cid == "katana":
                s = 1.05 / max(mx - mn)
                q = Euler((math.radians(90), math.radians(-28), 0)).to_quaternion()
                q = Euler((0, 0, math.radians(-12)), "XYZ").to_quaternion() @ Euler((math.radians(-90), 0, math.radians(90))).to_quaternion() @ Euler((0, math.radians(0), 0)).to_quaternion()
                place(o, s, q, (cx, cy - 0.02), lift=0.0)
            else:
                s = 0.5 / max(mx - mn)
                place(o, s, Euler((0, 0, math.radians(20))).to_quaternion(), (cx, cy + 0.02))
            label(cid, (cx, cy - 0.52))
        else:
            fruit_group(cid, cx, cy)
    studio(quick)
    camera(cols, rows, quick)
    sc = bpy.context.scene
    sc.render.filepath = out
    sc.render.image_settings.file_format = "PNG"
    bpy.ops.render.render(write_still=True)
    print("PREVIEW", out)


main()
