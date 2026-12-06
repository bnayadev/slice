"""Build fruit GLBs (whole + half A + half B).

blender -b --factory-startup --python tools/blender/build_fruits.py [-- watermelon orange ...]
"""
import sys, os, json, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib
import bpy, bmesh
import sl_core as C
import fruits as F
importlib.reload(C); importlib.reload(F)


def build(fid):
    t0 = time.time()
    fd = F.FRUITS[fid]
    C.reset()
    bm = bmesh.new()
    fd["mesh"](bm)
    whole = C.obj_from_bm(fid, bm)
    bm.free()
    C.finish_mesh(whole)
    C.smart_uv(whole)

    skin_proc = bpy.data.materials.new(f"{fid}_skin_proc")
    g = C.G(skin_proc)
    spec = fd["skin"](g)
    whole.data.materials.append(skin_proc)
    skin_maps = C.bake(whole, g, spec, f"{fid}_skin", ao=True)
    skin_mat = C.export_material(f"{fid}_skin", skin_maps)

    half_a, segs, ext = C.make_half(whole, -1, f"{fid}_a")
    half_b, _, _ = C.make_half(whole, +1, f"{fid}_b")

    plane = C.cap_plane(ext)
    dimg = C.distance_image(segs, ext)
    flesh_proc = bpy.data.materials.new(f"{fid}_flesh_proc")
    g2 = C.G(flesh_proc)
    d = g2.img(dimg, interp="Linear")
    d = g2.math("ADD", d, 0.0)  # colour -> float
    spec2 = fd["flesh"](g2, d)
    plane.data.materials.append(flesh_proc)
    flesh_maps = C.bake(plane, g2, spec2, f"{fid}_flesh", ao=False)
    flesh_mat = C.export_material(f"{fid}_flesh", flesh_maps)
    bpy.data.objects.remove(plane)

    whole.data.materials[0] = skin_mat
    for h in (half_a, half_b):
        h.data.materials[0] = skin_mat
        h.data.materials[1] = flesh_mat

    out = {}
    for ob, rel in ((whole, f"fruits/{fid}.glb"), (half_a, f"fruits/{fid}_a.glb"), (half_b, f"fruits/{fid}_b.glb")):
        tris = C.tri_count(ob)
        size = C.export_glb(ob, os.path.join(C.ASSETS, rel))
        out[rel] = dict(tris=tris, kb=round(size / 1024, 1))
    print("RESULT", fid, json.dumps(out), f"{time.time() - t0:.1f}s")
    return out


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ids = argv or [f for f in F.ORDER if f in F.FRUITS]
    for fid in ids:
        build(fid)
