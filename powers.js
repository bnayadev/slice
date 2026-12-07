export const POWERS = {
  double: { name: 'Double Blade', icon: 'Ⅱ', color: '#8affed', duration: 8 },
  magnet: { name: 'Magnet', icon: '⊃', color: '#cf98ff', duration: 5 },
  shield: { name: 'Bomb Shield', icon: '⬡', color: '#87dfff' },
  fire: { name: 'Fire Slash', icon: '♨', color: '#ff9352', duration: 7 },
};
export const DOUBLE_OFFSET = 0.78;
export const BOSSES = ['watermelon', 'pineapple', 'orange'];
export const BOSS_NAMES = {
  watermelon: 'Giant Watermelon',
  pineapple: 'Pineapple King',
  orange: 'Golden Orange',
};
export function pineappleZone(f, a, b) {
  const tilt = Math.sin(f.angle) * 0.18,
    cs = Math.cos(tilt),
    sn = Math.sin(tilt);
  function local(p) {
    const x = (p.x - f.x) / f.radius,
      y = (p.y - f.y) / f.radius;
    return [x * cs + y * sn, -x * sn + y * cs];
  }
  const [x, y] = local(a),
    [u, v] = local(b);
  function enter(cy, rx, ry) {
    const px = x / rx,
      py = (y - cy) / ry,
      dx = (u - x) / rx,
      dy = (v - y) / ry;
    const c = px * px + py * py - 1;
    if (c <= 0) return 0;
    const aa = dx * dx + dy * dy,
      bb = px * dx + py * dy,
      disc = bb * bb - aa * c;
    if (!aa || disc < 0) return Infinity;
    const t = (-bb - Math.sqrt(disc)) / aa;
    return t >= 0 && t <= 1 ? t : Infinity;
  }
  const body = enter(0, 0.6, 0.98),
    crown = enter(1.77, 0.88, 0.88);
  return crown < body ? 'crown' : Number.isFinite(body) ? 'body' : null;
}
