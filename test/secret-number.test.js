import assert from 'node:assert/strict';
import test from 'node:test';
import { createSecretNumber, guessSecretNumber, secretNumberState } from '../server/secret-number.js';

test('número secreto troca só o número acertado e perde um coração apenas no erro', () => {
  const game = createSecretNumber();
  assert.ok(['host', 'guest'].includes(game.turn));
  game.turn = 'host';
  game.numbers = { host: 0, guest: 100 };
  assert.equal(secretNumberState(game, 'host').number, 100);
  assert.equal(secretNumberState(game, 'guest').number, 0);
  assert.equal('numbers' in secretNumberState(game, 'guest'), false);
  const play = (role, guess) => guessSecretNumber(game, role, { id: game.id, step: game.step, guess });
  assert.equal(play('guest', 100), false);
  assert.equal(play('host', 101), false);
  assert.equal(play('host', 0), true);
  assert.equal(game.hearts.host, 5);
  assert.notEqual(secretNumberState(game, 'guest').number, 0);
  assert.equal(secretNumberState(game, 'host').number, 100);
  assert.equal(guessSecretNumber(game, 'guest', { id: game.id, step: 0, guess: 100 }), false);
  for (let hearts = 4; hearts >= 0; hearts -= 1) {
    assert.equal(play('guest', 99), true);
    assert.equal(secretNumberState(game, 'guest').hearts, hearts);
    assert.equal(secretNumberState(game, 'host').opponentHearts, hearts);
    assert.equal(secretNumberState(game, 'host').hearts, 5);
    assert.equal(secretNumberState(game, 'guest').opponentHearts, 5);
    if (hearts) assert.equal(play('host', game.numbers.host), true);
  }
  assert.equal(game.numbers.guest, 100);
  assert.equal(secretNumberState(game, 'host').result, 'won');
  assert.equal(secretNumberState(game, 'guest').result, 'lost');
  assert.equal(play('host', 0), false);
});
