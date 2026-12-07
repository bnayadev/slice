export const LOOKS = [
  { id: 'steel', name: 'Steel', type: 'trail', level: 1, color: '#75fff0' },
  { id: 'night', name: 'Night Dojo', type: 'theme', level: 1, color: '#f4bd78', image: 'wall-lit' },
  { id: 'flame', name: 'Flame', type: 'trail', level: 2, color: '#ff823d' },
  { id: 'ice', name: 'Ice', type: 'trail', level: 4, color: '#89e9ff' },
  { id: 'cherry', name: 'Cherry Blossom Garden', type: 'theme', level: 6, color: '#ffaccb', image: 'cherry' },
  { id: 'lightning', name: 'Lightning', type: 'trail', level: 9, color: '#c2aaff' },
  { id: 'snow', name: 'Snowy Temple', type: 'theme', level: 12, color: '#c6eaff', image: 'snow' },
  { id: 'sakura', name: 'Sakura petals', type: 'trail', level: 15, color: '#ff92ba' },
  { id: 'neon', name: 'Neon City', type: 'theme', level: 19, color: '#69f6ef', image: 'neon' },
  { id: 'gold', name: 'Gold', type: 'trail', level: 24, color: '#ffdc65' },
  { id: 'aurora', name: 'Aurora', type: 'trail', level: 30, color: '#92ffc9' },
];
export const look = (id) => LOOKS.find((item) => item.id === id);
export const threshold = (level) => Math.round((level - 1) * (31 + 4 * level));
const cap = threshold(30),
  key = 'slice.progress.1';
export function levelAt(xp) {
  let level = 1;
  while (level < 30 && xp >= threshold(level + 1)) level++;
  return level;
}
export function validateProfile(raw) {
  const xp = Number.isSafeInteger(raw?.xp) && raw.xp >= 0 ? Math.min(cap, raw.xp) : 0;
  const level = levelAt(xp);
  const pick = (type, fallback) =>
    LOOKS.some((l) => l.type === type && l.id === raw?.[type] && l.level <= level) ? raw[type] : fallback;
  return {
    xp,
    trail: pick('trail', 'steel'),
    theme: pick('theme', 'night'),
    boss: Number.isInteger(raw?.boss) && raw.boss >= 0 && raw.boss < 3 ? raw.boss : 0,
  };
}
export function loadProfile() {
  try {
    return validateProfile(JSON.parse(localStorage.getItem(key)));
  } catch {
    return validateProfile(null);
  }
}
export function saveProfile(profile) {
  try {
    localStorage.setItem(key, JSON.stringify(validateProfile(profile)));
  } catch {}
}
export function earn(profile, score, comboXP) {
  const before = profile.xp,
    points = 5 + score + comboXP;
  profile.xp = Math.min(cap, before + points);
  saveProfile(profile);
  return {
    before,
    after: profile.xp,
    points,
    unlocks: LOOKS.filter((l) => l.level > levelAt(before) && l.level <= levelAt(profile.xp)),
  };
}
// The same embellishments paint the preview and the live, collidable ribbon.
export function accents(c, id, points, project, width, now) {
  if (id === 'steel' || points.length < 2) return;
  const item = look(id);
  if (!item) return;
  c.save();
  c.fillStyle = c.strokeStyle = item.color;
  c.lineWidth = Math.max(1, width * 0.46);
  let prev = null;
  const stride = Math.max(1, Math.ceil(points.length / 17));
  for (let i = 0; i < points.length; i += stride) {
    const p = points[i],
      age = now - p.t;
    if (age > 0.13 || p.start) {
      prev = null;
      continue;
    }
    const [x, y] = project(p.x, p.y),
      noise = Math.sin(p.t * 1301) * 0.5 + 0.5,
      dy = (noise - 0.5) * width * 5;
    c.globalAlpha = Math.max(0, 1 - age / 0.13);
    c.beginPath();
    switch (id) {
      case 'lightning':
        if (prev) {
          c.moveTo(...prev);
          c.lineTo((prev[0] + x) / 2, (prev[1] + y) / 2 + dy);
          c.lineTo(x, y);
          c.stroke();
        }
        break;
      case 'flame':
        c.moveTo(x - width, y);
        c.quadraticCurveTo(x + width, y - width, x + dy, y - width * (2 + noise * 3));
        c.lineTo(x + width, y);
        c.fill();
        break;
      case 'sakura':
        c.ellipse(x + dy, y + width + age * 45, width * 0.9, width * 0.45, noise * 4, 0, Math.PI * 2);
        c.fill();
        break;
      case 'ice':
      case 'gold': {
        const s = width * (id === 'ice' ? 1.2 : 0.75);
        c.moveTo(x + dy, y - s * 2);
        c.lineTo(x + dy + s * 0.48, y);
        c.lineTo(x + dy, y + s);
        c.lineTo(x + dy - s * 0.48, y);
        c.closePath();
        c.fill();
        break;
      }
      case 'aurora':
        if (prev) {
          c.strokeStyle = 'hsl(' + ((p.t * 130 + i * 5) % 360) + ' 95% 74%)';
          c.moveTo(prev[0], prev[1] + width);
          c.quadraticCurveTo(x, y + dy, x, y - width);
          c.stroke();
        }
        break;
    }
    prev = [x, y];
  }
  c.restore();
}
function preview(item, secret = false) {
  const el = document.createElement('div');
  el.className = 'look-preview';
  if (secret) {
    el.textContent = '?';
    return el;
  }
  if (item.image) {
    el.style.backgroundImage = 'url("./media/' + item.image + '.webp")';
    return el;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 360;
  canvas.height = 82;
  el.append(canvas);
  const c = canvas.getContext('2d'),
    points = [];
  for (let i = 0; i < 42; i++) {
    const u = i / 41;
    points.push({ x: 28 + 302 * u, y: 57 - 27 * u + 13 * Math.sin(u * Math.PI * 1.8), t: 0.01 + 0.12 * u });
  }
  c.lineCap = 'round';
  for (const [w, col] of [
    [8, item.color],
    [2, 'white'],
  ]) {
    c.beginPath();
    c.strokeStyle = col;
    c.lineWidth = w;
    points.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
    c.stroke();
  }
  accents(c, item.id, points, (x, y) => [x, y], 3, 0.13);
  return el;
}
export function wardrobe(profile, onPick) {
  const box = document.createElement('div');
  box.className = 'wardrobe';
  for (const [type, title] of [
    ['trail', 'Blade trails'],
    ['theme', 'Dojo themes'],
  ]) {
    const h = document.createElement('h3');
    h.textContent = title;
    box.append(h);
    const grid = document.createElement('div');
    grid.className = 'look-grid';
    box.append(grid);
    for (const item of LOOKS.filter((i) => i.type === type)) {
      const button = document.createElement('button'),
        locked = levelAt(profile.xp) < item.level,
        secret = locked && item.level === 30;
      button.disabled = locked;
      button.setAttribute('aria-pressed', String(profile[type] === item.id));
      const name = document.createElement('strong');
      name.textContent = secret ? 'Secret trail' : item.name;
      const meta = document.createElement('small');
      meta.textContent = locked ? 'Level ' + item.level : profile[type] === item.id ? 'Equipped' : 'Equip';
      button.append(preview(item, secret), name, meta);
      grid.append(button);
      button.onclick = () => {
        profile[type] = item.id;
        saveProfile(profile);
        onPick();
        for (const b of grid.children)
          if (!b.disabled) {
            b.setAttribute('aria-pressed', String(b === button));
            b.lastChild.textContent = b === button ? 'Equipped' : 'Equip';
          }
      };
    }
  }
  return box;
}
export function xpPanel(award) {
  const el = document.createElement('div');
  el.className = 'xp-panel';
  const heading = document.createElement('strong'),
    gain = document.createElement('span'),
    bar = document.createElement('progress');
  gain.textContent = '+' + award.points + ' XP';
  bar.setAttribute('aria-label', 'Level progress');
  el.append(heading, gain, bar);
  function paint(xp) {
    const lv = levelAt(xp);
    heading.textContent = 'Level ' + lv + ' / 30';
    bar.max = lv === 30 ? 1 : threshold(lv + 1) - threshold(lv);
    bar.value = lv === 30 ? 1 : xp - threshold(lv);
  }
  paint(award.before);
  const start = performance.now();
  function tick(now) {
    if (!el.isConnected) return;
    const t = Math.min(1, (now - start) / 1050);
    paint(Math.floor(award.before + (award.after - award.before) * (1 - (1 - t) ** 3)));
    if (t < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  return el;
}
export function unlockPanel(items) {
  const box = document.createElement('section');
  box.className = 'unlock-pop';
  box.hidden = true;
  box.setAttribute('role', 'status');
  const h = document.createElement('h3');
  h.textContent = 'NEW UNLOCK!';
  box.append(h);
  for (const item of items) {
    const name = document.createElement('strong');
    name.textContent = item.name;
    box.append(preview(item), name);
  }
  const done = document.createElement('button');
  done.className = 'primary';
  done.textContent = 'Continue';
  box.append(done);
  box.tabIndex = -1;
  done.onclick = () => {
    document.querySelector('#dialog-actions').inert = false;
    box.remove();
    document.querySelector('#dialog-actions button')?.focus();
  };
  setTimeout(() => {
    if (!box.closest('dialog[open]')) return;
    box.hidden = false;
    document.querySelector('#dialog-actions').inert = true;
    done.focus();
  }, 1080);
  return box;
}
