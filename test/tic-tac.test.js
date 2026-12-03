import assert from 'node:assert/strict';
import test from 'node:test';
import { createTicTac, expireTicTac, playTicTac, ticTacState } from '../server/tic-tac.js';

const state = (game, role, now) => ticTacState(game, now, role);
const numbers = Array.from({ length: 75 }, (_, i) => i + 1);

function hit(game, role, start, elapsed) {
  assert.equal(playTicTac(game, role, 'select', null, start), true);
  const { target } = state(game, role, start);
  assert.equal(playTicTac(game, role, 'find', 99, start), false);
  assert.equal(playTicTac(game, role, 'find', target, start + elapsed), true);
}

test('os cronômetros são individuais e quem atingir 60 s perde', () => {
  const game = createTicTac();
  assert.deepEqual([...game.board].sort((a, b) => a - b), numbers);
  assert.equal(playTicTac(game, 'guest', 'select', null, 1000), false);
  hit(game, 'host', 1000, 3000);

  assert.equal(state(game, 'host', 9000).elapsed, 3000);
  assert.equal(state(game, 'host', 9000).hits, 1);
  assert.equal(state(game, 'guest', 9000).elapsed, 0);
  const hostBoard = state(game, 'host', 9000);
  const guestBoard = state(game, 'guest', 9000);
  assert.deepEqual(hostBoard.board, guestBoard.board);
  assert.equal(hostBoard.marked.length, 1);
  assert.deepEqual(guestBoard.marked, hostBoard.marked);
  assert.deepEqual(hostBoard.completed, []);
  assert.deepEqual(guestBoard.completed, hostBoard.completed);
  assert.equal(Object.hasOwn(hostBoard, 'found'), false);
  assert.equal(state(game, 'guest', 9000).hits, 0);
  assert.equal(expireTicTac(game, 100000), false);
  assert.equal(state(game, 'host', 100000).result, null);

  assert.equal(playTicTac(game, 'guest', 'select', null, 100000), true);
  assert.equal(state(game, 'guest', 101000).elapsed, 1000);
  assert.equal(state(game, 'host', 101000).elapsed, 3000);
  assert.equal(state(game, 'host', 101000).running, false);
  assert.equal(state(game, 'guest', 101000).running, true);
  assert.equal(state(game, 'host', 101000).target, null);
  assert.equal(Object.hasOwn(state(game, 'host', 101000), 'players'), false);
  assert.equal(expireTicTac(game, 159999), false);
  assert.equal(expireTicTac(game, 160000), true);
  assert.equal(state(game, 'guest', 160000).finished, 'timeout');
  assert.equal(state(game, 'guest', 160000).result, 'lost');
  assert.equal(state(game, 'host', 160000).result, 'won');
  assert.equal(playTicTac(game, 'host', 'select', null, 160000), false);
});

test('todos os 75 números são sorteados e vence quem completa com menos tempo', () => {
  const game = createTicTac();
  for (let index = 0; index < numbers.length; index += 1) {
    const start = index * 2000;
    hit(game, 'host', start, 600);
    if (index === numbers.length - 1) {
      assert.equal(state(game, 'host', start + 600).finished, 'complete');
      assert.equal(state(game, 'host', start + 600).result, null);
    }
    hit(game, 'guest', start + 1000, 300);
  }
  const host = state(game, 'host', 150000);
  const guest = state(game, 'guest', 150000);
  assert.equal(host.elapsed, 45000);
  assert.equal(guest.elapsed, 22500);
  assert.equal(host.result, 'lost');
  assert.equal(guest.result, 'won');
  assert.deepEqual([...host.completed].sort((a, b) => a - b), numbers);
  assert.deepEqual(host.completed, guest.completed);
});

test('atingir 60 segundos perde na hora, mesmo com placar empatado', () => {
  const game = createTicTac();
  assert.equal(playTicTac(game, 'host', 'select', null, 0), true);
  assert.equal(expireTicTac(game, 60000), true);
  assert.equal(state(game, 'host', 60000).result, 'lost');
  assert.equal(state(game, 'guest', 60000).result, 'won');
  assert.equal(state(game, 'guest', 60000).elapsed, 0);
  assert.equal(expireTicTac(game, 130000), false);
});
