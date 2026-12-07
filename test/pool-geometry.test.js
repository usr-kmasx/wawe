import assert from 'node:assert/strict';
import test from 'node:test';
import { EIGHT_BALL, MOST_BALLS } from '../public/js/pool-table.js';
import { aimPreview, pullCue, rollBall, rotateBallVector, UPRIGHT } from '../public/js/pool-geometry.js';

test('a primeira bola recebe uma projeção curta somente quando pode ser jogada', () => {
  const balls = [[100, 100], [230, 100], ...Array(7).fill(null), [175, 100]];
  const host = aimPreview(balls, 0, EIGHT_BALL, 'host');
  assert.deepEqual(host.contact, [157, 100]);
  assert.equal(host.target, null);

  const guest = aimPreview(balls, 0, EIGHT_BALL, 'guest');
  assert.deepEqual(guest.target, { from: [186, 100], to: [233, 100] });
  assert.deepEqual(aimPreview(balls, 0, MOST_BALLS, 'host').target, guest.target);
});

test('o ângulo do impacto define a saída e a bola 8 só recebe projeção depois do grupo', () => {
  const balls = [[100, 100], [200, 109], ...Array(6).fill(null), [300, 100]];
  const { contact, target } = aimPreview(balls, 0, EIGHT_BALL, 'host');
  assert.ok(Math.abs(contact[0] - (200 - Math.sqrt(243))) < 1e-8);
  assert.equal(contact[1], 100);
  assert.equal(target.to[1], 138);

  balls[8] = [160, 100];
  assert.equal(aimPreview(balls, 0, EIGHT_BALL, 'host').target, null);
  balls[1] = null;
  assert.deepEqual(aimPreview(balls, 0, EIGHT_BALL, 'host').target.from, [171, 100]);
});

test('puxar o taco ajusta a potência e gira a tacada no sentido oposto ao puxão', () => {
  assert.deepEqual(pullCue(0, 40, 0, 0), { angle: 0, power: 0 });
  assert.deepEqual(pullCue(0, 40, -50, 0), { angle: 0, power: 0.5 });
  assert.deepEqual(pullCue(0, 40, 0, 20), { angle: -Math.atan2(20, 40), power: 0 });
  assert.equal(pullCue(0, 0, 0, 200).angle, -Math.PI / 2);
  assert.equal(pullCue(0, 0, 0, 200).power, 1);
});

test('o desenho da bola gira conforme a distância e o sentido da rolagem', () => {
  const front = [0, 0, 1];
  const quarterTurn = Math.PI * 9 / 2;
  const right = rollBall(UPRIGHT, quarterTurn, 0);
  const [x, y, z] = rotateBallVector(right, front);
  assert.ok(Math.abs(x - 1) < 1e-8 && Math.abs(y) < 1e-8 && Math.abs(z) < 1e-8);
  const reversed = rollBall(right, -quarterTurn, 0);
  assert.deepEqual(rotateBallVector(reversed, front), front);
});
