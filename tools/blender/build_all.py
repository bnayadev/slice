"""Rebuild every SLICE asset and assets/manifest.json in one Blender process.

blender -b --factory-startup --python tools/blender/build_all.py
then: blender -b --factory-startup --python tools/blender/render_preview.py
"""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sl_core as C
import fruits as F
import props as P
import build_fruits as BF


def write_manifest():
    man = {
        "fruits": [
            {"id": fid, "whole": f"fruits/{fid}.glb", "halfA": f"fruits/{fid}_a.glb",
             "halfB": f"fruits/{fid}_b.glb", "juice": F.FRUITS[fid]["juice"], "radius": F.FRUITS[fid]["radius"]}
            for fid in F.ORDER
        ],
        "katana": "katana.glb",
        "bomb": "bomb.glb",
    }
    path = os.path.join(C.ASSETS, "manifest.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(man, f, indent=2)
        f.write("\n")
    print("MANIFEST", path)


if __name__ == "__main__":
    for fid in F.ORDER:
        BF.build(fid)
    C.build_single("katana", P.katana_mesh, P.katana_shader, "katana.glb", center="bbox")
    C.build_single("bomb", P.bomb_mesh, P.bomb_shader, "bomb.glb", center=None)
    write_manifest()
