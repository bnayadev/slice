"""Validate SLICE GLBs without Blender: size, triangles, images, extensions, attributes, bounds.

python tools/blender/check_glb.py [assets_dir]   (any Python 3; exit code 1 on failure)
"""
import json, os, struct, sys

MAX_KB, MIN_TRI, MAX_TRI = 700, 2000, 6000
# Textures are WebP (EXT_texture_webp, which three.js GLTFLoader supports); nothing else may be required.
ALLOWED_REQUIRED = {"EXT_texture_webp"}
ALLOWED_USED = {"EXT_texture_webp", "KHR_materials_clearcoat"}


def read_glb(path):
    with open(path, "rb") as f:
        data = f.read()
    magic, ver, length = struct.unpack_from("<III", data, 0)
    assert magic == 0x46546C67, "not a GLB"
    off, js, binc = 12, None, b""
    while off < length:
        clen, ctype = struct.unpack_from("<II", data, off)
        chunk = data[off + 8: off + 8 + clen]
        if ctype == 0x4E4F534A:
            js = json.loads(chunk)
        elif ctype == 0x004E4942:
            binc = chunk
        off += 8 + clen
    return js, binc, len(data)


def check(path):
    js, binc, size = read_glb(path)
    errs = []
    tris = 0
    mn, mx = [1e9] * 3, [-1e9] * 3
    attrs = set()
    for mesh in js.get("meshes", []):
        for p in mesh["primitives"]:
            attrs |= set(p["attributes"])
            if p.get("mode", 4) != 4:
                errs.append("non-triangle primitive")
            acc = js["accessors"][p["indices"]] if "indices" in p else js["accessors"][p["attributes"]["POSITION"]]
            tris += acc["count"] // 3
            pa = js["accessors"][p["attributes"]["POSITION"]]
            for i in range(3):
                mn[i] = min(mn[i], pa["min"][i])
                mx[i] = max(mx[i], pa["max"][i])
    imgs = [im.get("mimeType") for im in js.get("images", [])]
    kb = size / 1024
    if kb > MAX_KB:
        errs.append(f"size {kb:.0f} KB > {MAX_KB}")
    if not (MIN_TRI <= tris <= MAX_TRI):
        errs.append(f"tris {tris} outside {MIN_TRI}-{MAX_TRI}")
    if set(js.get("extensionsRequired", [])) - ALLOWED_REQUIRED:
        errs.append(f"extensionsRequired {js['extensionsRequired']}")
    if set(js.get("extensionsUsed", [])) - ALLOWED_USED:
        errs.append(f"extensionsUsed {js['extensionsUsed']}")
    bad = [a for a in attrs if a.startswith("_") or a.startswith("COLOR")]
    if bad:
        errs.append(f"extra attributes {bad}")
    if any(m != "image/webp" for m in imgs):
        errs.append(f"non-webp images {imgs}")
    for n in js.get("nodes", []):
        if any(k in n for k in ("translation", "rotation", "scale")):
            t = n.get("translation", [0, 0, 0])
            if any(abs(v) > 1e-6 for v in t) or "scale" in n:
                errs.append(f"node transform {n}")
    return dict(file=os.path.basename(path), kb=round(kb, 1), tris=tris, images=len(imgs),
                mats=len(js.get("materials", [])), attrs=sorted(attrs),
                bbox_min=[round(v, 4) for v in mn], bbox_max=[round(v, 4) for v in mx], errors=errs)


if __name__ == "__main__":
    root = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "..", "..", "assets")
    files = []
    for dp, _, fns in os.walk(root):
        files += [os.path.join(dp, f) for f in fns if f.endswith(".glb")]
    ok = True
    for f in sorted(files):
        r = check(f)
        ok &= not r["errors"]
        print(("OK  " if not r["errors"] else "FAIL"), json.dumps(r))
    sys.exit(0 if ok else 1)
