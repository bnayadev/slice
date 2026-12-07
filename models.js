import * as T from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';

const mat = (color, roughness = 0.44, metalness = 0) =>
  new T.MeshStandardMaterial({ color, roughness, metalness });
function mesh(geometry, material) {
  const m = new T.Mesh(geometry, material);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
function texture(draw, w = 256, h = 256) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}
function rind(color, melon) {
  const map = texture((c, w, h) => {
    c.fillStyle = color;
    c.fillRect(0, 0, w, h);
    if (melon)
      for (let i = 0; i < 14; i++) {
        c.beginPath();
        for (let y = 0; y <= h; y += 4) {
          const x = (i * w) / 14 + Math.sin(y * 0.035 + i) * 2 + Math.sin(y * 0.16) * 1.4;
          c.lineTo(x, y);
        }
        c.lineWidth = 7;
        c.strokeStyle = '#385e26';
        c.stroke();
      }
    for (let i = 0; i < 4300; i++) {
      c.fillStyle = i % 2 ? '#fff2' : '#0002';
      c.fillRect(Math.random() * w, Math.random() * h, 1.2, 1.2);
    }
  });
  return new T.MeshStandardMaterial({ map, roughness: 0.38 });
}
function fruit(id, skin, juice, radius) {
  const whole = new T.Group(),
    shell = rind(skin, id === 'melon'),
    flesh = mat(juice, 0.5);
  whole.add(mesh(new T.SphereGeometry(1, 26, 20), shell));
  if (id !== 'melon') {
    const stem = mesh(new T.CylinderGeometry(0.045, 0.065, 0.26, 7), mat('#635235'));
    stem.position.y = 1;
    stem.rotation.z = -0.23;
    whole.add(stem);
    const leaf = mesh(new T.SphereGeometry(1, 10, 6), mat('#64a43a'));
    leaf.scale.set(0.24, 0.055, 0.09);
    leaf.position.set(0.15, 1.09, 0);
    leaf.rotation.z = 0.32;
    whole.add(leaf);
  }
  function half(sign) {
    const g = new T.Group();
    g.add(mesh(new T.SphereGeometry(1, 26, 14, 0, Math.PI * 2, 0, Math.PI / 2), shell));
    const cap = mesh(new T.CircleGeometry(1, 32), flesh);
    cap.rotation.x = Math.PI / 2;
    g.add(cap);
    const pith = mesh(new T.RingGeometry(0.91, 1, 32), mat(id === 'melon' ? '#c4dc80' : '#f4d898'));
    pith.rotation.x = Math.PI / 2;
    pith.position.y = -0.004;
    g.add(pith);
    const seeds = new T.InstancedMesh(
      new T.SphereGeometry(1, 6, 4),
      mat(id === 'melon' ? '#532329' : '#fff1bb'),
      8
    );
    const seed = new T.Object3D();
    seed.scale.set(0.032, 0.014, 0.07);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + 0.2;
      seed.position.set(Math.sin(a) * 0.53, -0.012, Math.cos(a) * 0.53);
      seed.rotation.y = a;
      seed.updateMatrix();
      seeds.setMatrixAt(i, seed.matrix);
    }
    g.add(seeds);
    // Same convention as the Blender halves: cut on x = 0, A is the -X side, B the +X side.
    g.rotation.z = sign > 0 ? Math.PI / 2 : -Math.PI / 2;
    return g;
  }
  return { id, whole, halfA: half(1), halfB: half(-1), juice, radius };
}
function sword() {
  const g = new T.Group(),
    blade = new T.Shape();
  blade.moveTo(-0.41, -0.055);
  blade.quadraticCurveTo(0.65, -0.066, 1.55, 0.18);
  blade.quadraticCurveTo(1.48, 0.17, 1.32, 0.16);
  blade.quadraticCurveTo(0.54, 0.045, -0.41, 0.067);
  blade.closePath();
  const steel = mesh(
    new T.ExtrudeGeometry(blade, {
      depth: 0.022,
      bevelEnabled: true,
      bevelSegments: 1,
      steps: 1,
      bevelSize: 0.012,
      bevelThickness: 0.008,
    }),
    mat('#c7e3ea', 0.26, 0.5)
  );
  g.add(steel);
  function fitting(x, r, length, material) {
    const m = mesh(new T.CylinderGeometry(r, r, length, 16), material);
    m.rotation.z = Math.PI / 2;
    m.position.x = x;
    g.add(m);
    return m;
  }
  const brass = mat('#cba56a', 0.33, 0.65),
    wrap = mat('#16343c', 0.65),
    black = mat('#10151c', 0.55);
  fitting(-0.43, 0.143, 0.045, brass);
  fitting(-0.37, 0.074, 0.1, brass);
  fitting(-0.77, 0.069, 0.64, black);
  for (let i = 0; i < 9; i++) {
    const band = fitting(-0.51 - i * 0.064, 0.076, 0.036, wrap);
    band.rotation.y = 0.35;
  }
  fitting(-1.09, 0.076, 0.044, brass);
  return g;
}
function bombModel() {
  const g = new T.Group();
  g.add(mesh(new T.SphereGeometry(1, 24, 18), mat('#202833', 0.32, 0.52)));
  const collar = mesh(new T.CylinderGeometry(0.21, 0.25, 0.23, 10), mat('#b48e52'));
  collar.position.y = 1;
  g.add(collar);
  const fuse = mesh(new T.CylinderGeometry(0.052, 0.055, 0.39, 8), mat('#ac8451'));
  fuse.position.set(0.05, 1.26, 0);
  fuse.rotation.z = -0.24;
  g.add(fuse);
  return g;
}
// Hit shape for Round: the model's most outlying vertices in fruit space (1 = the fruit's radius),
// picked by farthest-point sampling, plus how far the model reaches. Crowns and stems count.
export function hullPoints(group, count = 40) {
  group.updateMatrixWorld(true);
  const all = [], v = new T.Vector3();
  group.traverse((m) => {
    if (!m.isMesh) return;
    const p = m.geometry.attributes.position,
      step = Math.max(1, Math.floor(p.count / 1500));
    for (let i = 0; i < p.count; i += step) {
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
      all.push([v.x, v.y, v.z]);
    }
  });
  if (!all.length) return { hull: null, reach: 1 };
  const far = all.map((q) => Math.hypot(...q));
  let pick = far.indexOf(Math.max(...far));
  const near = all.map(() => Infinity), hull = [];
  for (let k = 0; k < Math.min(count, all.length); k++) {
    const q = all[pick];
    hull.push(q.map((c) => Math.round(c * 1000) / 1000));
    let best = -1;
    for (let i = 0; i < all.length; i++) {
      const d = Math.hypot(all[i][0] - q[0], all[i][1] - q[1], all[i][2] - q[2]);
      if (d < near[i]) near[i] = d;
      // Prefer far-out points: they define the silhouette.
      const score = near[i] * (0.4 + far[i]);
      if (score > best) {
        best = score;
        pick = i;
      }
    }
  }
  return { hull, reach: Math.max(1, ...hull.map((q) => Math.hypot(...q))) };
}
const withHull = (def) => Object.assign(def, hullPoints(def.whole));
export function placeholders() {
  return {
    fruits: [
      fruit('melon', '#79a746', '#fd4e65', 0.6),
      fruit('orange', '#ff9226', '#ffaf32', 0.49),
      fruit('apple', '#e83f51', '#ff6863', 0.52),
      fruit('lime', '#91be39', '#d8eb60', 0.43),
    ].map(withHull),
    katana: sword(),
    bomb: bombModel(),
    bombTip: { x: 0, y: 1.4, z: 0 },
  };
}
const root = new URL('./assets/', import.meta.url);
function localPath(path) {
  if (typeof path !== 'string' || !path.length) throw Error('Missing model path');
  const url = new URL(path.replace(/^(?:\.\/)?assets\//, ''), root);
  if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname))
    throw Error('Model outside asset folder');
  return url.href;
}
const manager = new T.LoadingManager();
manager.setURLModifier((url) =>
  url.startsWith('blob:') || url.startsWith('data:') ? url : localPath(url)
);
const loader = new GLTFLoader(manager),
  cache = new Map();
async function source(path) {
  const url = localPath(path);
  if (!cache.has(url))
    cache.set(
      url,
      loader
        .loadAsync(url)
        .then((g) => g.scene)
        .catch((err) => {
          cache.delete(url);
          throw err;
        })
    );
  return (await cache.get(url)).clone(true);
}
function fit(obj, scale, center) {
  const wrapper = new T.Group();
  obj.position.sub(center);
  wrapper.add(obj);
  wrapper.scale.setScalar(scale);
  obj.traverse((m) => {
    if (m.isMesh) {
      m.castShadow = m.receiveShadow = true;
    }
  });
  return wrapper;
}
function extent(obj) {
  const box = new T.Box3().setFromObject(obj);
  if (box.isEmpty()) throw Error('Model contains no geometry');
  const size = box.getSize(new T.Vector3());
  return { size, center: box.getCenter(new T.Vector3()), span: Math.max(size.x, size.y, size.z) };
}
// Blender manifests give real sizes in metres (models are 1 unit = 1 m, origin at the fruit centre,
// halves cut on x = 0 sharing the whole's origin). Map those sizes onto the 10-unit playfield,
// keeping big fruit bigger without letting a kiwi become unhittable.
const METRES = 0.3;
export const playRadius = (r) => (r < METRES ? 0.38 + 1.6 * r : r);
const ORIGIN = new T.Vector3();
async function loadCatalog(json) {
  if (!Array.isArray(json.fruits) || !json.fruits.length) throw Error('Missing fruit list');
  const metric = json.fruits.every((d) => d.radius < METRES);
  const fruits = await Promise.all(
    json.fruits.map(async (d) => {
      if (
        typeof d.id !== 'string' ||
        !/^#[0-9a-f]{6}$/i.test(d.juice) ||
        !(Number.isFinite(d.radius) && d.radius > 0)
      )
        throw Error('Invalid fruit entry');
      const [whole, a, b] = await Promise.all([d.whole, d.halfA, d.halfB].map(source));
      share(whole, a, b);
      const bounds = extent(whole);
      // Metric models: unit radius in fruit space, halves keep the whole's origin so they line up.
      const scale = metric ? 1 / d.radius : 2 / bounds.span;
      return withHull({
        id: d.id,
        radius: playRadius(d.radius),
        juice: d.juice,
        whole: fit(whole, scale, metric ? ORIGIN : bounds.center),
        halfA: fit(a, scale, metric ? ORIGIN : extent(a).center),
        halfB: fit(b, scale, metric ? ORIGIN : extent(b).center),
      });
    })
  );
  const [katana, bomb] = await Promise.all([source(json.katana), source(json.bomb)]);
  if (smallScreen()) await shrinkTextures([...fruits.flatMap((f) => [f.whole, f.halfA, f.halfB]), katana, bomb]);
  const k = extent(katana),
    b = extent(bomb),
    mounted = fit(katana, 2.65 / k.span, k.center);
  if (k.size.y === k.span) mounted.rotation.z = -Math.PI / 2;
  else if (k.size.z === k.span) mounted.rotation.y = Math.PI / 2;
  const holder = new T.Group();
  holder.add(mounted);
  // The bomb's sphere (not its fuse) should match the hit radius: use the horizontal size.
  const ball = Math.max(b.size.x, b.size.z) / 2,
    bombScale = metric ? 1 / ball : 2 / b.span;
  const tip = metric ? fuseTip(bomb) : null;
  return {
    fruits,
    katana: holder,
    bomb: fit(bomb, bombScale, metric ? ORIGIN : b.center),
    bombTip: tip ? { x: tip.x / ball, y: tip.y / ball, z: tip.z / ball } : { x: 0, y: 1.4, z: 0 },
  };
}
// Each GLB carries its own copy of the fruit's skin (and both halves the same cut face). Point the
// halves at the whole fruit's skin and at one shared cut-face material, so each texture reaches the
// GPU once: 42 textures in all instead of 90.
const TEXTURE_SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'clearcoatMap', 'clearcoatRoughnessMap'];
function materialsOf(obj) {
  const out = [];
  obj.traverse((m) => {
    if (m.isMesh) out.push(...(Array.isArray(m.material) ? m.material : [m.material]));
  });
  return out;
}
function share(whole, ...halves) {
  const byName = new Map(materialsOf(whole).map((m) => [m.name, m]));
  for (const half of halves)
    half.traverse((mesh) => {
      if (!mesh.isMesh) return;
      const swap = (m) => {
        if (!m.name) return m;
        if (!byName.has(m.name)) byName.set(m.name, m);
        return byName.get(m.name);
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
    });
}
// Phones and tablets show a fruit under ~130 px across: 512 px textures look the same there and use
// a quarter of the GPU memory. Desktops and TVs keep the full 1024 px bakes.
const smallScreen = () =>
  typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
async function shrinkTextures(objects, size = 512) {
  const seen = new Set();
  const jobs = [];
  for (const obj of objects)
    for (const m of materialsOf(obj))
      for (const slot of TEXTURE_SLOTS) {
        const tex = m[slot],
          img = tex?.image;
        if (!img || seen.has(tex) || !(img.width > size) || typeof createImageBitmap !== 'function') continue;
        seen.add(tex);
        jobs.push(
          createImageBitmap(img, {
            resizeWidth: size,
            resizeHeight: size,
            resizeQuality: 'high',
            colorSpaceConversion: 'none',
            premultiplyAlpha: 'none',
          })
            .then((small) => {
              img.close?.();
              tex.image = small;
              tex.needsUpdate = true;
            })
            .catch(() => {})
        );
      }
  await Promise.all(jobs);
}
// How the models are lit, applied once to every template (spawned objects are clones sharing these
// materials):
// - skins get a soft Fresnel rim, warmer on the lantern side, so fruit and bombs stand off the dark wall;
// - cut faces keep the GLB's clearcoat (the baked wet mask) and let the film follow the flesh's bumps,
//   reflecting the lantern room for small wet highlights;
// - the kiwi's fuzz becomes sheen; every texture gets anisotropic filtering for grazing angles.
const RIM = { rimColor: { value: new T.Color('#ffd8a6') }, rimStrength: { value: 0.62 } };
function rimShader(s) {
  Object.assign(s.uniforms, RIM);
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform vec3 rimColor;\nuniform float rimStrength;')
    .replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      {
        float rim = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 2.4);
        float lantern = 0.45 + 0.55 * saturate(dot(normalize(geometryNormal.xy + vec2(1e-4)), vec2(0.8, 0.6)));
        totalEmissiveRadiance += rimColor * (rimStrength * rim * lantern) * (0.3 + diffuseColor.rgb);
      }`
    );
}
const rimKey = () => 'slice-rim';
function look(m, kind, envMap, anisotropy, swaps) {
  if (swaps.has(m)) return swaps.get(m);
  let out = m;
  if (kind === 'fruit' && m.name === 'kiwi_skin' && !m.isMeshPhysicalMaterial) {
    out = new T.MeshPhysicalMaterial({
      name: m.name,
      map: m.map,
      normalMap: m.normalMap,
      normalScale: m.normalScale,
      roughnessMap: m.roughnessMap,
      metalnessMap: m.metalnessMap,
      roughness: m.roughness,
      metalness: m.metalness,
      sheen: 1,
      sheenColor: new T.Color('#c8a272'),
      sheenRoughness: 0.55,
    });
  }
  const flesh = out.isMeshPhysicalMaterial && out.clearcoat > 0;
  if (flesh && out.normalMap && !out.clearcoatNormalMap) {
    out.clearcoatNormalMap = out.normalMap;
    out.clearcoatNormalScale = out.normalScale.clone().multiplyScalar(0.55);
  }
  if (!flesh && kind !== 'katana') {
    out.onBeforeCompile = rimShader;
    out.customProgramCacheKey = rimKey;
  }
  if (envMap && out.isMeshStandardMaterial) {
    out.envMap = envMap;
    out.envMapIntensity = flesh ? 0.8 : kind === 'katana' ? 1.15 : kind === 'bomb' ? 0.85 : 0.35;
  }
  for (const slot of TEXTURE_SLOTS)
    if (out[slot] && out[slot].anisotropy !== anisotropy) {
      out[slot].anisotropy = anisotropy;
      out[slot].needsUpdate = true;
    }
  out.needsUpdate = true;
  swaps.set(m, out);
  return out;
}
export function dress(models, { envMap = null, anisotropy = 1 } = {}) {
  const swaps = new Map();
  const apply = (obj, kind) =>
    obj.traverse((mesh) => {
      if (!mesh.isMesh) return;
      const one = (m) => look(m, kind, envMap, anisotropy, swaps);
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(one) : one(mesh.material);
    });
  for (const f of models.fruits) for (const obj of [f.whole, f.halfA, f.halfB]) apply(obj, 'fruit');
  apply(models.katana, 'katana');
  apply(models.bomb, 'bomb');
  return [...new Set(swaps.values())];
}
// Burning end of the fuse (model space, metres): of the vertices well above the sphere, the one
// furthest from the vertical axis (the fuse arcs over and ends sideways).
function fuseTip(obj) {
  const b = extent(obj),
    ball = Math.max(b.size.x, b.size.z) / 2;
  let best = null,
    far = -1;
  const v = new T.Vector3();
  obj.updateMatrixWorld(true);
  obj.traverse((m) => {
    if (!m.isMesh) return;
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
      const d = Math.hypot(v.x, v.z);
      if (v.y > ball * 1.3 && d > far) {
        far = d;
        best = v.clone();
      }
    }
  });
  return best;
}
export function watchModels(ready) {
  let timer;
  async function attempt() {
    try {
      const res = await fetch(new URL('manifest.json', root), { cache: 'no-store' });
      if (!res.ok) throw Error('Manifest pending');
      const models = await loadCatalog(await res.json());
      ready(models);
    } catch {
      timer = setTimeout(attempt, 8000);
    }
  }
  attempt();
  return () => clearTimeout(timer);
}
