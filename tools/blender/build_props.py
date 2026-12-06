"""Build katana.glb and bomb.glb.

blender -b --factory-startup --python tools/blender/build_props.py [-- katana bomb]
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib
import sl_core as C
import props as P
importlib.reload(C); importlib.reload(P)

if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    which = argv or ["katana", "bomb"]
    if "katana" in which:
        C.build_single("katana", P.katana_mesh, P.katana_shader, "katana.glb", center="bbox")
    if "bomb" in which:
        C.build_single("bomb", P.bomb_mesh, P.bomb_shader, "bomb.glb", center=None)
