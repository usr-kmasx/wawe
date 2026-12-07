import assert from 'node:assert/strict';
import test from 'node:test';
import { createPool, playPool, poolState } from '../server/pool.js';
import { rollFrame, UPRIGHT } from '../public/js/pool-geometry.js';

function shoot(game, role = 'host', options = {}, now = 1000) {
  return playPool(game, role, { id: game.id, step: game.step, angle: 0, power: 0.7, ...options }, now);
}

function table(...balls) {
  const game = createPool();
  game.balls.fill(null);
  for (const [number, x, y] of balls) game.balls[number] = [x, y];
  return game;
}

test('a abertura espalha as bolas e os dois recebem a mesma mesa', () => {
  const game = createPool();
  const initial = poolState(game, 'host', 1000);
  assert.equal(initial.balls.filter(Boolean).length, 16);
  assert.equal(initial.yourTurn, true);
  assert.equal(shoot(game, 'guest'), false);
  assert.equal(shoot(game, 'host', { id: 'rodada antiga' }), false);
  assert.equal(shoot(game, 'host', { power: Infinity }), false);
  assert.equal(shoot(game, 'host', { angle: '0' }), false);
  assert.equal(shoot(game), true);

  const host = poolState(game, 'host', 1000);
  const guest = poolState(game, 'guest', 1000);
  assert.deepEqual(host.balls, guest.balls);
  assert.deepEqual(host.motion, guest.motion);
  assert.deepEqual(host.motion.frames[0], initial.balls);
  assert.notDeepEqual(host.balls[1], initial.balls[1]);
  assert.equal(shoot(game, game.turn, { step: 0 }, 10_000), false);
  assert.equal(shoot(game, game.turn, {}, 1001), false);
  assert.equal(poolState(game, 'host', 10_000).motion, null);
});

test('uma puxada fraca move pouco a branca e preserva a rotação ao terminar', () => {
  const game = table([0, 200, 200], [8, 600, 200]);
  assert.equal(shoot(game, 'host', { power: 0.08 }), true);
  const { motion } = poolState(game, 'host', 1000);
  const final = poolState(game, 'guest', 10_000);
  assert.ok(final.balls[0][0] > 205 && final.balls[0][0] < 225);
  assert.deepEqual(motion.startRotations[0], UPRIGHT);
  const replay = motion.frames.slice(1).reduce((rotations, frame, index) =>
    rollFrame(motion.frames[index], frame, rotations), motion.startRotations);
  assert.notDeepEqual(replay[0], UPRIGHT);
  assert.deepEqual(final.rotations, replay);
});

test('encaçapar a própria bola conserva a vez e atualiza a contagem', () => {
  const game = table([0, 400, 140], [1, 400, 60], [2, 550, 150], [8, 550, 100], [9, 550, 300]);
  assert.equal(shoot(game, 'host', { angle: -Math.PI / 2 }), true);
  const state = poolState(game, 'host', 10_000);
  assert.equal(state.balls[1], null);
  assert.equal(state.remaining, 1);
  assert.equal(state.yourTurn, true);
});

test('encaçapar a branca repõe a bola e entrega a vez', () => {
  const game = table([0, 400, 85], [8, 550, 100]);
  assert.equal(shoot(game, 'host', { angle: -Math.PI / 2 }), true);
  const state = poolState(game, 'guest', 10_000);
  assert.deepEqual(state.balls[0], [200, 200]);
  assert.equal(state.scratch, true);
  assert.equal(state.yourTurn, true);
});

test('a bola 8 decide a partida conforme o grupo e a queda da branca', () => {
  const cases = [
    { balls: [[0, 400, 90], [8, 400, 45]], scratch: false, result: 'won' },
    { balls: [[0, 400, 90], [8, 400, 45], [1, 550, 150]], scratch: false, result: 'lost' },
    { balls: [[0, 600, 250], [8, 610, 185]], scratch: true, result: 'lost' },
  ];
  for (const { balls, scratch, result } of cases) {
    const game = table(...balls);
    assert.equal(shoot(game, 'host', { angle: -Math.PI / 2, power: 1 }), true);
    const state = poolState(game, 'host', 10_000);
    assert.equal(state.balls[8], null);
    assert.equal(state.scratch, scratch);
    assert.equal(state.result, result);
    assert.equal(shoot(game, 'host', {}, 10_000), false);
  }
});

test('no Encaçapa mais a bola 8 vale um ponto e o placar decide ao limpar a mesa', () => {
  const game = createPool('host', 'most-balls');
  game.balls.fill(null);
  game.balls[0] = [400, 90];
  game.balls[8] = [400, 45];
  game.balls[9] = [550, 100];
  game.scores = { host: 6, guest: 7 };

  assert.equal(shoot(game, 'host', { angle: -Math.PI / 2 }), true);
  const middle = poolState(game, 'host', 10_000);
  assert.equal(middle.balls[8], null);
  assert.equal(middle.score, 7);
  assert.equal(middle.result, null);
  assert.equal(middle.yourTurn, true);

  game.balls[0] = [400, 90];
  game.balls[9] = [400, 45];
  assert.equal(shoot(game, 'host', { angle: -Math.PI / 2 }, 10_000), true);
  const guest = poolState(game, 'guest', 20_000);
  assert.equal(guest.score, 7);
  assert.equal(guest.opponentScore, 8);
  assert.equal(guest.result, 'lost');
});
