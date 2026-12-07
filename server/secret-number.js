import { randomInt, randomUUID } from 'node:crypto';

const other = role => role === 'host' ? 'guest' : 'host';

export function createSecretNumber() {
  return {
    id: randomUUID(), step: 0, turn: randomInt(2) ? 'host' : 'guest', winner: null,
    numbers: { host: randomInt(101), guest: randomInt(101) },
    hearts: { host: 5, guest: 5 },
  };
}

export function secretNumberState(game, role) {
  return {
    id: game.id, step: game.step, number: game.numbers[other(role)],
    hearts: game.hearts[role], opponentHearts: game.hearts[other(role)],
    yourTurn: game.turn === role && !game.winner,
    result: game.winner ? (game.winner === role ? 'won' : 'lost') : null,
  };
}

function canPlayTurn(game, role, payload) {
  return !game.winner && game.turn === role && payload?.id === game.id && payload.step === game.step;
}

function advanceTurn(game, role) {
  game.turn = other(role);
  game.step += 1;
}

export function guessSecretNumber(game, role, payload) {
  if (!canPlayTurn(game, role, payload)) return false;
  const guess = payload.guess;
  if (!Number.isInteger(guess) || guess < 0 || guess > 100) return false;
  if (guess === game.numbers[role]) {
    const next = randomInt(100);
    game.numbers[role] = next < guess ? next : next + 1;
  } else if (--game.hearts[role] === 0) {
    game.winner = other(role);
  }
  advanceTurn(game, role);
  return true;
}

export function skipSecretNumber(game, role, payload) {
  if (!canPlayTurn(game, role, payload)) return false;
  advanceTurn(game, role);
  return true;
}
