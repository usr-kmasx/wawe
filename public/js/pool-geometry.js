import { BALL_RADIUS, CUE_PULL_DISTANCE, MOST_BALLS, POOL_GROUPS, POOL_HEIGHT, POOL_WIDTH } from './pool-table.js';

const CONTACT_DISTANCE = 2 * BALL_RADIUS;
const PREVIEW_LENGTH = 58;
const MIN_PULL = 0.08;

function railDistance([x, y], dx, dy) {
  const horizontal = dx ? ((dx > 0 ? POOL_WIDTH - BALL_RADIUS : BALL_RADIUS) - x) / dx : Infinity;
  const vertical = dy ? ((dy > 0 ? POOL_HEIGHT - BALL_RADIUS : BALL_RADIUS) - y) / dy : Infinity;
  return Math.max(0, Math.min(horizontal, vertical));
}

export function aimPreview(balls, angle, mode, role) {
  const [x, y] = balls[0];
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  let distance = railDistance(balls[0], dx, dy);
  let hit = null;
  for (let number = 1; number < balls.length; number += 1) {
    const ball = balls[number];
    if (!ball) continue;
    const bx = ball[0] - x;
    const by = ball[1] - y;
    const along = bx * dx + by * dy;
    const across = bx * dy - by * dx;
    if (along <= 0 || Math.abs(across) >= CONTACT_DISTANCE) continue;
    const impact = Math.max(0, along - Math.sqrt(CONTACT_DISTANCE ** 2 - across ** 2));
    if (impact < distance) {
      distance = impact;
      hit = number;
    }
  }

  const contact = [x + distance * dx, y + distance * dy];
  if (hit === null) return { contact, target: null };
  const group = POOL_GROUPS[role];
  const canTarget = mode === MOST_BALLS || group.includes(hit) || (hit === 8 && group.every(number => !balls[number]));
  if (!canTarget) return { contact, target: null };

  const ball = balls[hit];
  const normalX = ball[0] - contact[0];
  const normalY = ball[1] - contact[1];
  const length = Math.hypot(normalX, normalY);
  const nx = normalX / length;
  const ny = normalY / length;
  const end = Math.min(PREVIEW_LENGTH, railDistance(ball, nx, ny));
  const start = BALL_RADIUS + 2;
  if (end <= start + 4) return { contact, target: null };
  return {
    contact,
    target: { from: [ball[0] + nx * start, ball[1] + ny * start], to: [ball[0] + nx * end, ball[1] + ny * end] },
  };
}

export function pullCue(angle, grip, dx, dy) {
  const x = dx - Math.cos(angle) * grip;
  const y = dy - Math.sin(angle) * grip;
  const length = Math.hypot(x, y);
  const strength = Math.min(1, (length - grip) / CUE_PULL_DISTANCE);
  return {
    angle: length > 1 ? (Math.atan2(-y, -x) || 0) : angle,
    power: strength >= MIN_PULL ? strength : 0,
  };
}

// The surface orientation is a unit quaternion in table coordinates, with +Z facing the viewer.
export const UPRIGHT = Object.freeze([1, 0, 0, 0]);

export function rollBall(orientation, dx, dy) {
  const distance = Math.hypot(dx, dy);
  if (!distance) return orientation;
  const halfTurn = distance / (2 * BALL_RADIUS);
  const cos = Math.cos(halfTurn);
  const sin = Math.sin(halfTurn) / distance;
  const a = -dy * sin;
  const b = dx * sin;
  const [w, x, y, z] = orientation;
  return [cos * w - a * x - b * y, cos * x + a * w + b * z, cos * y + b * w - a * z, cos * z + a * y - b * x];
}

export function rotateBallVector([w, a, b, c], [x, y, z]) {
  const tx = 2 * (b * z - c * y);
  const ty = 2 * (c * x - a * z);
  const tz = 2 * (a * y - b * x);
  return [x + w * tx + b * tz - c * ty, y + w * ty + c * tx - a * tz, z + w * tz + a * ty - b * tx];
}

export function rollFrame(before, after, orientations) {
  return after.map((point, number) => {
    const previous = before[number];
    if (!point || !previous) return UPRIGHT;
    return rollBall(orientations[number], point[0] - previous[0], point[1] - previous[1]);
  });
}
