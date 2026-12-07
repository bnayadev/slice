"""SLICE asset toolkit: node DSL, mesh helpers, bake pipeline, halving, GLB export.

Runs inside Blender 5.x (background). Blender is Z-up; the glTF exporter converts to +Y up
(Blender X -> glTF X, Blender Z -> glTF Y, Blender -Y -> glTF Z).
"""
import bpy, bmesh, math, os, json
import numpy as np
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
ASSETS = os.environ.get("SLICE_ASSETS") or os.path.join(ROOT, "assets")
TEX = int(os.environ.get("SLICE_TEX", "1024"))
JPEG_Q = int(os.environ.get("SLICE_JPEG_Q", "82"))
# WebP (EXT_texture_webp) keeps 1024 px base + ORM + normal maps under the 700 KB per-GLB budget.
IMG_FMT = os.environ.get("SLICE_IMG", "WEBP")
IMG_Q = int(os.environ.get("SLICE_IMG_Q", "85"))


# ----------------------------------------------------------------------------- utils
def hexc(h):
    """sRGB hex -> linear RGBA tuple (what Blender colour sockets expect)."""
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)


def reset():
    for coll in (bpy.data.objects, bpy.data.meshes, bpy.data.materials, bpy.data.images,
                 bpy.data.curves, bpy.data.lights, bpy.data.cameras, bpy.data.node_groups,
                 bpy.data.worlds, bpy.data.textures):
        for b in list(coll):
            coll.remove(b)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.use_denoising = False
    return sc


def select_only(obj):
    bpy.context.view_layer.update()
    for o in bpy.context.scene.objects:
        if o is not None:
            o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def obj_from_bm(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def tri_count(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


# ----------------------------------------------------------------------------- node DSL
class S:
    """Wraps a node output socket; arithmetic creates Math nodes."""

    def __init__(self, g, s):
        self.g, self.s = g, s

    def _b(self, op, o, rev=False):
        return self.g.math(op, o, self) if rev else self.g.math(op, self, o)

    def __add__(self, o): return self._b("ADD", o)
    def __radd__(self, o): return self._b("ADD", o, True)
    def __sub__(self, o): return self._b("SUBTRACT", o)
    def __rsub__(self, o): return self._b("SUBTRACT", o, True)
    def __mul__(self, o): return self._b("MULTIPLY", o)
    def __rmul__(self, o): return self._b("MULTIPLY", o, True)
    def __truediv__(self, o): return self._b("DIVIDE", o)
    def __rtruediv__(self, o): return self._b("DIVIDE", o, True)
    def __pow__(self, o): return self._b("POWER", o)
    def __neg__(self): return self._b("MULTIPLY", -1.0)
    def sqrt(self): return self.g.math("SQRT", self)
    def abs(self): return self.g.math("ABSOLUTE", self)
    def sin(self): return self.g.math("SINE", self)
    def cos(self): return self.g.math("COSINE", self)
    def fract(self): return self.g.math("FRACT", self)
    def floor(self): return self.g.math("FLOOR", self)
    def min(self, o): return self.g.math("MINIMUM", self, o)
    def max(self, o): return self.g.math("MAXIMUM", self, o)
    def clamp(self): return self.g.math("ADD", self, 0.0, clamp=True)
    def sq(self): return self.g.math("MULTIPLY", self, self)


class G:
    """Builds a shader graph. g.x/g.y/g.z are object-space coordinates in metres."""

    def __init__(self, mat):
        if mat.node_tree is None:
            mat.use_nodes = True
        self.mat = mat
        self.nt = mat.node_tree
        self.nt.nodes.clear()
        self.out = self.nt.nodes.new("ShaderNodeOutputMaterial")
        tc = self.nt.nodes.new("ShaderNodeTexCoord")
        sep = self.nt.nodes.new("ShaderNodeSeparateXYZ")
        self.nt.links.new(tc.outputs["Object"], sep.inputs[0])
        self.obj = S(self, tc.outputs["Object"])
        self.uv = S(self, tc.outputs["UV"])
        self.x, self.y, self.z = (S(self, sep.outputs[i]) for i in range(3))

    def set(self, sock, v):
        if isinstance(v, S):
            v = v.s
        if isinstance(v, bpy.types.NodeSocket):
            self.nt.links.new(v, sock)
            return
        if isinstance(v, str):
            v = hexc(v)
        if sock.type == "RGBA":
            if isinstance(v, (int, float)):
                v = (v, v, v, 1.0)
            elif len(v) == 3:
                v = tuple(v) + (1.0,)
        elif sock.type == "VECTOR" and isinstance(v, (int, float)):
            v = (v, v, v)
        sock.default_value = v

    def node(self, t, **props):
        n = self.nt.nodes.new(t)
        for k, v in props.items():
            setattr(n, k, v)
        return n

    def math(self, op, *args, clamp=False):
        n = self.node("ShaderNodeMath", operation=op, use_clamp=clamp)
        for i, a in enumerate(args):
            self.set(n.inputs[i], a)
        return S(self, n.outputs[0])

    def atan2(self, y, x): return self.math("ARCTAN2", y, x)
    def cmp(self, a, b, eps=0.1): return self.math("COMPARE", a, b, eps)
    def gt(self, a, b): return self.math("GREATER_THAN", a, b)
    def lt(self, a, b): return self.math("LESS_THAN", a, b)

    def lerp(self, a, b, f):
        if isinstance(a, (int, float)) and isinstance(b, (int, float)):
            return f * (b - a) + a
        return (b - a) * f + a if not isinstance(a, (int, float)) else a + (b - a) * f

    def smooth(self, e0, e1, x):
        """smoothstep from e0 (->0) to e1 (->1); e0 > e1 gives the inverse ramp."""
        n = self.node("ShaderNodeMapRange", interpolation_type="SMOOTHSTEP", clamp=True)
        for i, v in enumerate((x, e0, e1, 0.0, 1.0)):
            self.set(n.inputs[i], v)
        return S(self, n.outputs[0])

    def remap(self, x, a0, a1, b0, b1, clamp=True):
        n = self.node("ShaderNodeMapRange", interpolation_type="LINEAR", clamp=clamp)
        for i, v in enumerate((x, a0, a1, b0, b1)):
            self.set(n.inputs[i], v)
        return S(self, n.outputs[0])

    def mix(self, f, a, b):
        n = self.node("ShaderNodeMix", data_type="RGBA", clamp_factor=True)
        ins = {s.identifier: s for s in n.inputs}
        self.set(ins["Factor_Float"], f)
        self.set(ins["A_Color"], a)
        self.set(ins["B_Color"], b)
        return S(self, {s.identifier: s for s in n.outputs}["Result_Color"])

    def ramp(self, f, stops, interp="LINEAR"):
        n = self.node("ShaderNodeValToRGB")
        cr = n.color_ramp
        cr.interpolation = interp
        while len(cr.elements) < len(stops):
            cr.elements.new(0.5)
        for el, (p, c) in zip(cr.elements, stops):
            el.position = p
            el.color = hexc(c) if isinstance(c, str) else c
        self.set(n.inputs[0], f)
        return S(self, n.outputs["Color"])

    def combine(self, x, y, z):
        n = self.node("ShaderNodeCombineXYZ")
        for i, v in enumerate((x, y, z)):
            self.set(n.inputs[i], v)
        return S(self, n.outputs[0])

    def sep(self, v):
        n = self.node("ShaderNodeSeparateXYZ")
        self.set(n.inputs[0], v)
        return tuple(S(self, n.outputs[i]) for i in range(3))

    def noise(self, vec=None, scale=5.0, detail=2.0, rough=0.5, distortion=0.0, dims="3D", w=None):
        n = self.node("ShaderNodeTexNoise", noise_dimensions=dims)
        self.set(n.inputs["Vector"], vec if vec is not None else self.obj)
        self.set(n.inputs["Scale"], scale)
        self.set(n.inputs["Detail"], detail)
        self.set(n.inputs["Roughness"], rough)
        self.set(n.inputs["Distortion"], distortion)
        if w is not None:
            self.set(n.inputs["W"], w)
        return S(self, n.outputs["Fac"])

    def voronoi(self, vec=None, scale=5.0, feature="F1", rand=1.0, dims="3D"):
        n = self.node("ShaderNodeTexVoronoi", feature=feature, voronoi_dimensions=dims)
        self.set(n.inputs["Vector"], vec if vec is not None else self.obj)
        self.set(n.inputs["Scale"], scale)
        self.set(n.inputs["Randomness"], rand)
        o = {s.name: s for s in n.outputs if s.enabled}
        return {k: S(self, v) for k, v in o.items()}

    def white(self, w):
        n = self.node("ShaderNodeTexWhiteNoise", noise_dimensions="1D")
        self.set(n.inputs["W"], w)
        return S(self, n.outputs["Value"])

    def attr(self, name):
        n = self.node("ShaderNodeAttribute", attribute_type="GEOMETRY", attribute_name=name)
        return S(self, n.outputs["Fac"])

    def img(self, image, vec=None, interp="Linear"):
        n = self.node("ShaderNodeTexImage", interpolation=interp, extension="EXTEND")
        n.image = image
        self.set(n.inputs["Vector"], vec if vec is not None else self.uv)
        return S(self, n.outputs["Color"])

    def dot2(self, a, b):  # length of 2D vector
        return (a.sq() + b.sq()).sqrt() if isinstance(a, S) else None


# ----------------------------------------------------------------------------- geometry helpers
def layers(bm):
    part = bm.faces.layers.float.get("part") or bm.faces.layers.float.new("part")
    piece = bm.faces.layers.int.get("piece") or bm.faces.layers.int.new("piece")
    return part, piece


def uv_sphere(bm, segs, rings, fn, pole="Z", part=0.0, piece=0):
    """UV sphere whose unit directions are mapped through fn(d: Vector) -> Vector."""
    pl, pc = layers(bm)
    ret = bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0)
    verts = ret["verts"]
    rot = {"Z": Matrix.Identity(3),
           "X": Matrix.Rotation(math.radians(90), 3, "Y"),
           "Y": Matrix.Rotation(math.radians(-90), 3, "X")}[pole]
    for v in verts:
        d = (rot @ v.co).normalized()
        v.co = fn(d)
    faces = {f for v in verts for f in v.link_faces}
    for f in faces:
        f[pl] = part
        f[pc] = piece
        f.smooth = True
    return verts, faces


def tube(bm, pts, rx, ry=None, sides=8, up=(0, 0, 1), part=0.0, piece=1, twist=0.0, closed_ends=True):
    """Generalised tube along polyline pts with elliptical section (rx, ry per point).
    A radius of 0 at an end collapses to a tip vertex."""
    pl, pc = layers(bm)
    pts = [Vector(p) for p in pts]
    ry = ry if ry is not None else rx
    n = len(pts)
    up = Vector(up).normalized()
    rings = []
    N_prev = None
    for i, p in enumerate(pts):
        if i == 0:
            T = (pts[1] - pts[0]).normalized()
        elif i == n - 1:
            T = (pts[-1] - pts[-2]).normalized()
        else:
            T = (pts[i + 1] - pts[i - 1]).normalized()
        if N_prev is None:
            N = up - T * up.dot(T)
            if N.length < 1e-6:
                N = Vector((1, 0, 0)) - T * T.x
            N.normalize()
        else:
            N = (N_prev - T * N_prev.dot(T)).normalized()
        N_prev = N
        B = T.cross(N)
        a0 = twist * i / max(1, n - 1)
        if max(rx[i], ry[i]) < 1e-7:
            rings.append([bm.verts.new(p)])
            continue
        ring = []
        for k in range(sides):
            a = 2 * math.pi * k / sides + a0
            ring.append(bm.verts.new(p + N * (math.cos(a) * rx[i]) + B * (math.sin(a) * ry[i])))
        rings.append(ring)
    faces = []
    for r0, r1 in zip(rings[:-1], rings[1:]):
        if len(r0) == 1 and len(r1) == 1:
            continue
        if len(r0) == 1:
            for k in range(sides):
                faces.append(bm.faces.new((r0[0], r1[k], r1[(k + 1) % sides])))
        elif len(r1) == 1:
            for k in range(sides):
                faces.append(bm.faces.new((r0[k], r1[0], r0[(k + 1) % sides])))
        else:
            for k in range(sides):
                faces.append(bm.faces.new((r0[k], r1[k], r1[(k + 1) % sides], r0[(k + 1) % sides])))
    if closed_ends:
        if len(rings[0]) > 1:
            faces.append(bm.faces.new(list(reversed(rings[0]))))
        if len(rings[-1]) > 1:
            faces.append(bm.faces.new(rings[-1]))
    for f in faces:
        f[pl] = part
        f[pc] = piece
        f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    return faces


def finish_mesh(obj, sharp_angle=50.0):
    me = obj.data
    try:
        me.set_sharp_from_angle(angle=math.radians(sharp_angle))
    except Exception as e:  # pragma: no cover
        print("set_sharp_from_angle failed", e)


def smart_uv(obj, margin=0.012):
    select_only(obj)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=margin,
                             area_weight=0.0, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")


# ----------------------------------------------------------------------------- baking
def _new_img(name, colorspace, size=TEX, float_buffer=False):
    im = bpy.data.images.new(name, size, size, alpha=False, float_buffer=float_buffer)
    im.colorspace_settings.name = colorspace
    return im


def _pixels(im):
    a = np.empty(im.size[0] * im.size[1] * 4, dtype=np.float32)
    im.pixels.foreach_get(a)
    return a.reshape(im.size[1], im.size[0], 4)


def bake(obj, g, spec, name, ao=False, samples=8, size=TEX, margin=12):
    """spec: dict base (colour), rough (float), metal (float, optional), height (float, optional),
    wet (float, optional), bump_dist, bump_strength, ao_strength. Returns dict of final packed images
    base/orm/normal. ORM channels: R wet mask (clearcoat weight; 1 when no mask), G roughness, B metal."""
    sc = bpy.context.scene
    select_only(obj)
    nt = g.nt
    imgn = nt.nodes.new("ShaderNodeTexImage")
    for n in nt.nodes:
        n.select = False
    imgn.select = True
    nt.nodes.active = imgn
    emis = nt.nodes.new("ShaderNodeEmission")
    pr = nt.nodes.new("ShaderNodeBsdfPrincipled")
    surf = g.out.inputs["Surface"]
    if spec.get("height") is not None:
        bn = nt.nodes.new("ShaderNodeBump")
        g.set(bn.inputs["Height"], spec["height"])
        g.set(bn.inputs["Distance"], spec.get("bump_dist", 0.001))
        g.set(bn.inputs["Strength"], spec.get("bump_strength", 1.0))
        nt.links.new(bn.outputs["Normal"], pr.inputs["Normal"])

    def run(kind, btype, src=None, cs="Non-Color", smp=samples):
        im = _new_img(f"__bake_{name}_{kind}", cs, size)
        imgn.image = im
        if btype == "EMIT":
            g.set(emis.inputs["Color"], src)
            nt.links.new(emis.outputs[0], surf)
        else:
            nt.links.new(pr.outputs[0], surf)
        sc.cycles.samples = smp
        bpy.ops.object.bake(type=btype, margin=margin, margin_type="EXTEND", use_clear=True,
                            normal_space="TANGENT", target="IMAGE_TEXTURES")
        px = _pixels(im)
        bpy.data.images.remove(im)
        return px

    base = run("base", "EMIT", spec["base"], "sRGB")
    rough = run("rough", "EMIT", spec.get("rough", 0.5))
    metal = run("metal", "EMIT", spec["metal"]) if isinstance(spec.get("metal"), S) else None
    nrm = run("normal", "NORMAL") if spec.get("height") is not None else None
    wet = run("wet", "EMIT", spec["wet"]) if spec.get("wet") is not None else None
    if ao:
        aop = run("ao", "AO", smp=48)
        k = spec.get("ao_strength", 0.45)
        f = (1.0 - k) + k * aop[..., :1]
        base[..., :3] *= f
    out = {}
    out["base"] = _final_img(f"{name}_base", base, "sRGB")
    orm = np.ones_like(base)
    if wet is not None:
        orm[..., 0] = wet[..., 0]
        out["wet"] = True
    orm[..., 1] = rough[..., 0]
    mv = spec.get("metal", 0.0)
    orm[..., 2] = metal[..., 0] if metal is not None else (mv if isinstance(mv, (int, float)) else 0.0)
    out["orm"] = _final_img(f"{name}_orm", orm, "Non-Color")
    if nrm is not None:
        out["normal"] = _final_img(f"{name}_normal", nrm, "Non-Color")
    # restore graph for preview renders (principled with baked-like look)
    nt.links.new(pr.outputs[0], surf)
    return out


def _final_img(name, px, cs):
    im = _new_img(name, cs, px.shape[0])
    px = px.copy()
    px[..., 3] = 1.0
    im.pixels.foreach_set(np.clip(px, 0, 1).ravel())
    im.pack()
    return im


def export_material(name, maps, double_sided=False, normal_strength=1.0):
    m = bpy.data.materials.new(name)
    if m.node_tree is None:
        m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    pr = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(pr.outputs[0], out.inputs["Surface"])
    tb = nt.nodes.new("ShaderNodeTexImage")
    tb.image = maps["base"]
    nt.links.new(tb.outputs["Color"], pr.inputs["Base Color"])
    to = nt.nodes.new("ShaderNodeTexImage")
    to.image = maps["orm"]
    sp = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(to.outputs["Color"], sp.inputs[0])
    nt.links.new(sp.outputs[1], pr.inputs["Roughness"])
    nt.links.new(sp.outputs[2], pr.inputs["Metallic"])
    if "normal" in maps:
        tn = nt.nodes.new("ShaderNodeTexImage")
        tn.image = maps["normal"]
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = normal_strength
        nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], pr.inputs["Normal"])
    if maps.get("wet"):
        # Juice film: glTF clearcoat (KHR_materials_clearcoat), weight from the ORM red channel.
        nt.links.new(sp.outputs[0], pr.inputs["Coat Weight"])
        pr.inputs["Coat Roughness"].default_value = 0.06
    m.use_backface_culling = not double_sided
    return m


# ----------------------------------------------------------------------------- halving
def make_half(whole, side, name):
    """side=-1 keeps x<0 (half A, cut face looks +X); side=+1 keeps x>0 (half B, cut face -X).
    Body (piece 0) is bisected and capped (material index 1); attachments go whole to the
    half their centroid is in. Origin stays at the whole fruit's centre."""
    bm = bmesh.new()
    bm.from_mesh(whole.data)
    pl, pc = layers(bm)
    pieces = {}
    for f in bm.faces:
        pieces.setdefault(f[pc], []).append(f)
    kill = []
    for pid, fs in pieces.items():
        if pid == 0:
            continue
        cx = sum(f.calc_center_median().x for f in fs) / len(fs)
        if cx * side < 0:
            kill.extend(fs)
    if kill:
        vs = {v for f in kill for v in f.verts}
        bmesh.ops.delete(bm, geom=list(vs), context="VERTS")
    body = [f for f in bm.faces if f[pc] == 0]
    geom = list({v for f in body for v in f.verts}) + list({e for f in body for e in f.edges}) + body
    bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-7, plane_co=(0, 0, 0), plane_no=(1, 0, 0),
                           clear_outer=(side < 0), clear_inner=(side > 0))
    rim = [e for e in bm.edges if e.is_boundary and all(abs(v.co.x) < 1e-5 for v in e.verts)
           and all(f[pc] == 0 for f in e.link_faces)]
    res = bmesh.ops.holes_fill(bm, edges=rim, sides=0)
    caps = res["faces"]
    want = Vector((-side, 0, 0))
    flip = [f for f in caps if f.normal.dot(want) < 0]
    if flip:
        bmesh.ops.reverse_faces(bm, faces=flip)
    pk = bmesh.ops.poke(bm, faces=caps)
    capf = pk["faces"]
    uvl = bm.loops.layers.uv.active
    segs = [((e.verts[0].co.y, e.verts[0].co.z), (e.verts[1].co.y, e.verts[1].co.z)) for e in rim]
    ext = max(max(abs(v.co.y), abs(v.co.z)) for e in rim for v in e.verts) * 1.03
    for f in capf:
        f.material_index = 1
        f.smooth = False
        f[pl] = -1.0
        for l in f.loops:
            l[uvl].uv = (0.5 + l.vert.co.y / (2 * ext), 0.5 + l.vert.co.z / (2 * ext))
    for e in rim:
        e.smooth = False
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(None)
    me.materials.append(None)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    finish_mesh(ob)
    return ob, segs, ext


def cap_plane(ext):
    bm = bmesh.new()
    vs = [bm.verts.new((0, a, b)) for a, b in ((-ext, -ext), (ext, -ext), (ext, ext), (-ext, ext))]
    f = bm.faces.new(vs)
    uvl = bm.loops.layers.uv.new("UVMap")
    for l, uv in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        l[uvl].uv = uv
    ob = obj_from_bm("__cap_plane", bm)
    bm.free()
    return ob


def distance_image(segs, ext, size=TEX, name="__capdist"):
    """Signed distance (m) to the cut outline, positive inside, in the cap plane's UV space."""
    c = (np.arange(size) + 0.5) / size * 2 * ext - ext
    py, pz = np.meshgrid(c, c)  # rows = z (v), cols = y (u)
    dmin = np.full(py.shape, 1e9)
    inside = np.zeros(py.shape, dtype=bool)
    for (ay, az), (by, bz) in segs:
        dy, dz = by - ay, bz - az
        L2 = dy * dy + dz * dz + 1e-18
        t = np.clip(((py - ay) * dy + (pz - az) * dz) / L2, 0, 1)
        d = np.hypot(py - (ay + t * dy), pz - (az + t * dz))
        np.minimum(dmin, d, out=dmin)
        cond = (az > pz) != (bz > pz)
        with np.errstate(divide="ignore", invalid="ignore"):
            xint = (by - ay) * (pz - az) / (bz - az + 1e-18) + ay
        inside ^= cond & (py < xint)
    sd = np.where(inside, dmin, -dmin).astype(np.float32)
    im = bpy.data.images.new(name, size, size, alpha=False, float_buffer=True)
    im.colorspace_settings.name = "Non-Color"
    px = np.ones((size, size, 4), dtype=np.float32)
    px[..., 0] = px[..., 1] = px[..., 2] = sd
    im.pixels.foreach_set(px.ravel())
    return im


# ----------------------------------------------------------------------------- export
_GLTF_PROPS = None


def export_glb(obj, path):
    global _GLTF_PROPS
    if _GLTF_PROPS is None:
        _GLTF_PROPS = {p.identifier for p in bpy.ops.export_scene.gltf.get_rna_type().properties}
    # strip helper attributes so nothing custom leaks
    for an in ("part", "piece"):
        a = obj.data.attributes.get(an)
        if a:
            obj.data.attributes.remove(a)
    select_only(obj)
    kw = dict(filepath=path, export_format="GLB", use_selection=True, export_yup=True,
              export_apply=True, export_image_format=IMG_FMT, export_image_quality=IMG_Q,
              export_jpeg_quality=JPEG_Q, export_materials="EXPORT", export_texcoords=True,
              export_normals=True, export_tangents=False, export_attributes=False,
              export_vertex_color="NONE", export_animations=False, export_cameras=False,
              export_lights=False, export_extras=False, export_draco_mesh_compression_enable=False)
    kw = {k: v for k, v in kw.items() if k == "filepath" or k in _GLTF_PROPS}
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(**kw)
    return os.path.getsize(path)


def lathe(bm, profile, rx=1.0, ry=None, sides=32, part=0.0, piece=0, center=(0.0, 0.0), disp=None, a0=0.0):
    """Surface of revolution (elliptical) around Z. profile: [(r, z), ...] with r scaled by rx/ry.
    r == 0 collapses to a pole vertex. disp(a, z) -> extra radial offset in metres (optional)."""
    pl, pc = layers(bm)
    ry = rx if ry is None else ry
    rings = []
    for r, z in profile:
        if r < 1e-9:
            rings.append([bm.verts.new((center[0], center[1], z))])
            continue
        ring = []
        for k in range(sides):
            a = TAU_ * k / sides + a0
            ca, sa = math.cos(a), math.sin(a)
            dr = disp(a, z) if disp else 0.0
            ring.append(bm.verts.new((center[0] + ca * (r * rx + dr), center[1] + sa * (r * ry + dr), z)))
        rings.append(ring)
    faces = []
    for r0, r1 in zip(rings[:-1], rings[1:]):
        if len(r0) == 1 and len(r1) == 1:
            continue
        if len(r0) == 1:
            faces += [bm.faces.new((r0[0], r1[(k + 1) % sides], r1[k])) for k in range(sides)]
        elif len(r1) == 1:
            faces += [bm.faces.new((r0[k], r0[(k + 1) % sides], r1[0])) for k in range(sides)]
        else:
            faces += [bm.faces.new((r0[k], r0[(k + 1) % sides], r1[(k + 1) % sides], r1[k])) for k in range(sides)]
    for f in faces:
        f[pl] = part
        f[pc] = piece
        f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    return faces


TAU_ = 2 * math.pi


def catmull(pts, n):
    """Resample a polyline with Catmull-Rom into n points."""
    P = [Vector(p) for p in pts]
    P = [P[0] * 2 - P[1]] + P + [P[-1] * 2 - P[-2]]
    out = []
    segs = len(P) - 3
    for i in range(n):
        t = i / (n - 1) * segs
        k = min(int(t), segs - 1)
        u = t - k
        p0, p1, p2, p3 = P[k:k + 4]
        out.append(0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u
                          + (-p0 + 3 * p1 - 3 * p2 + p3) * u ** 3))
    return out


def recenter(obj, center=None):
    """Move mesh so `center` (default: bbox centre) is the origin."""
    me = obj.data
    if center is None:
        xs = [v.co for v in me.vertices]
        mn = Vector((min(c.x for c in xs), min(c.y for c in xs), min(c.z for c in xs)))
        mx = Vector((max(c.x for c in xs), max(c.y for c in xs), max(c.z for c in xs)))
        center = (mn + mx) / 2
    me.transform(Matrix.Translation(-Vector(center)))
    me.update()
    return center


def build_single(name, mesh_fn, shader_fn, out_rel, center="bbox", sharp=40.0):
    """Generic one-material prop: mesh -> smart UV -> bake (with AO) -> export GLB."""
    reset()
    bm = bmesh.new()
    mesh_fn(bm)
    ob = obj_from_bm(name, bm)
    bm.free()
    finish_mesh(ob, sharp)
    smart_uv(ob, margin=0.008)
    proc = bpy.data.materials.new(name + "_proc")
    g = G(proc)
    spec = shader_fn(g)
    ob.data.materials.append(proc)
    maps = bake(ob, g, spec, name, ao=True)
    ob.data.materials[0] = export_material(name, maps)
    if center == "bbox":
        recenter(ob)
    tris = tri_count(ob)
    size = export_glb(ob, os.path.join(ASSETS, out_rel))
    print("RESULT", name, json.dumps({out_rel: dict(tris=tris, kb=round(size / 1024, 1))}))
    return ob
