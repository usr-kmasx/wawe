import { randomUUID } from 'node:crypto';
import { rollFrame, UPRIGHT } from '../public/js/pool-geometry.js';
import {
  BALL_RADIUS, CUE_STRIKE_MS, EIGHT_BALL, FRAME_MS, MOST_BALLS,
  POCKET_RADIUS, POCKETS, POOL_GROUPS, POOL_HEIGHT, POOL_WIDTH,
} from '../public/js/pool-table.js';

const DIAMETER = 2 * BALL_RADIUS;
const SUBSTEPS = 6;
const DT = FRAME_MS / SUBSTEPS / 1000;
const MAX_FRAMES = 180;
const other = role => role === 'host' ? 'guest' : 'host';

export function createPool(starter = 'host', mode = EIGHT_BALL) {
  const balls = Array(16);
  const order = [1, 9, 2, 10, 8, 3, 4, 11, 5, 12, 7, 13, 6, 14, 15];
  const spacing = DIAMETER + 0.35;
  let index = 0;
  balls[0] = [POOL_WIDTH / 4, POOL_HEIGHT / 2];
  for (let row = 0; row < 5; row += 1) {
    for (let column = 0; column <= row; column += 1) {
      balls[order[index++]] = [
        POOL_WIDTH * 0.71 + row * spacing * Math.sqrt(3) / 2,
        POOL_HEIGHT / 2 + (column - row / 2) * spacing,
      ];
    }
  }
  return {
    id: randomUUID(), step: 0, mode, starter, turn: starter, balls, rotations: balls.map(() => UPRIGHT),
    winner: null, scratch: false, motion: null, scores: { host: 0, guest: 0 },
  };
}

export function activePoolMotion(game, now) {
  const motion = game.motion;
  return motion && now - motion.started < CUE_STRIKE_MS + (motion.frames.length - 1) * FRAME_MS ? motion : null;
}

export function poolState(game, role, now = Date.now()) {
  const motion = activePoolMotion(game, now);
  const count = player => POOL_GROUPS[player].filter(number => game.balls[number]).length;
  return {
    id: game.id, step: game.step, balls: game.balls, rotations: game.rotations, scratch: game.scratch,
    remaining: count(role), opponentRemaining: count(other(role)),
    score: game.scores[role], opponentScore: game.scores[other(role)],
    yourTurn: game.turn === role && !game.winner,
    result: game.winner ? (game.winner === role ? 'won' : 'lost') : null,
    motion: motion ? {
      frames: motion.frames, startRotations: motion.startRotations, angle: motion.angle, power: motion.power,
      elapsed: Math.max(0, now - motion.started),
    } : null,
  };
}

export function playPool(game, role, shot, now = Date.now()) {
  if (game.winner || game.turn !== role || shot?.id !== game.id || shot.step !== game.step
    || activePoolMotion(game, now)) return false;
  const { angle, power } = shot;
  if (!Number.isFinite(angle) || Math.abs(angle) > Math.PI
    || !Number.isFinite(power) || power < 0.05 || power > 1) return false;

  const before = game.balls;
  const startRotations = game.rotations;
  const { balls, frames } = simulateShot(before, angle, power);
  game.rotations = frames.slice(1).reduce((rotations, frame, index) => rollFrame(frames[index], frame, rotations),
    startRotations);
  game.scratch = !balls[0];
  if (game.scratch) balls[0] = respotCue(balls);

  const pocketed = before.flatMap((ball, number) => number && ball && !balls[number] ? [number] : []);
  if (game.mode === MOST_BALLS) {
    game.scores[role] += pocketed.length;
    if (game.scores.host + game.scores.guest === 15) {
      game.winner = game.scores.host > game.scores.guest ? 'host' : 'guest';
    }
  } else if (pocketed.includes(8)) {
    const cleared = POOL_GROUPS[role].every(number => !before[number]);
    game.winner = cleared && !game.scratch ? role : other(role);
  }

  const scored = game.mode === MOST_BALLS ? pocketed.length > 0 : pocketed.some(number => POOL_GROUPS[role].includes(number));
  if (game.scratch || !scored) game.turn = other(role);
  game.balls = balls;
  game.motion = { started: now, frames, startRotations, angle, power };
  game.step += 1;
  return true;
}

function simulateShot(positions, angle, power) {
  const balls = positions.map(position => position && { x: position[0], y: position[1], vx: 0, vy: 0 });
  const speed = 1000 * power;
  balls[0].vx = Math.cos(angle) * speed;
  balls[0].vy = Math.sin(angle) * speed;
  const frames = [positions];
  const positionOf = ball => ball && [ball.x, ball.y];
  do {
    for (let step = 0; step < SUBSTEPS; step += 1) {
      for (let i = 0; i < balls.length; i += 1) {
        const ball = balls[i];
        if (!ball) continue;
        if (!advance(ball)) balls[i] = null;
      }

      for (let i = 0; i < balls.length; i += 1) {
        if (!balls[i]) continue;
        for (let j = i + 1; j < balls.length; j += 1) {
          if (balls[j]) collide(balls[i], balls[j]);
        }
      }
    }
    frames.push(balls.map(ball => ball && [Math.round(ball.x * 10) / 10, Math.round(ball.y * 10) / 10]));
  } while (frames.length < MAX_FRAMES && balls.some(ball => ball && (ball.vx || ball.vy)));

  return { balls: balls.map(positionOf), frames };
}

function advance(ball) {
  ball.x += ball.vx * DT;
  ball.y += ball.vy * DT;
  if (POCKETS.some(([x, y]) => (ball.x - x) ** 2 + (ball.y - y) ** 2 < POCKET_RADIUS ** 2)) return false;

  if (ball.x < BALL_RADIUS || ball.x > POOL_WIDTH - BALL_RADIUS) {
    ball.x = Math.max(BALL_RADIUS, Math.min(POOL_WIDTH - BALL_RADIUS, ball.x));
    ball.vx *= -0.8;
  }
  if (ball.y < BALL_RADIUS || ball.y > POOL_HEIGHT - BALL_RADIUS) {
    ball.y = Math.max(BALL_RADIUS, Math.min(POOL_HEIGHT - BALL_RADIUS, ball.y));
    ball.vy *= -0.8;
  }
  const speed = Math.hypot(ball.vx, ball.vy);
  const drag = speed > 0 ? Math.max(0, 1 - DT * (0.45 + 170 / speed)) : 0;
  ball.vx *= drag;
  ball.vy *= drag;
  return true;
}

function collide(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const distanceSquared = dx * dx + dy * dy;
  if (distanceSquared >= DIAMETER * DIAMETER) return;

  const distance = Math.sqrt(distanceSquared);
  const nx = distance ? dx / distance : 1;
  const ny = distance ? dy / distance : 0;
  const overlap = (DIAMETER - distance) / 2;
  a.x -= overlap * nx;
  a.y -= overlap * ny;
  b.x += overlap * nx;
  b.y += overlap * ny;

  const closingSpeed = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  if (closingSpeed <= 0) return;
  const impulse = closingSpeed * 0.97;
  a.vx -= impulse * nx;
  a.vy -= impulse * ny;
  b.vx += impulse * nx;
  b.vy += impulse * ny;
}

function respotCue(balls) {
  const y = POOL_HEIGHT / 2;
  // Each ball can block at most one spot, and there are more spots than balls.
  for (let x = POOL_WIDTH / 4; x < POOL_WIDTH - BALL_RADIUS; x += 2 * DIAMETER + 1) {
    if (balls.every(ball => !ball || Math.hypot(x - ball[0], y - ball[1]) >= DIAMETER + 0.1)) return [x, y];
  }
}
