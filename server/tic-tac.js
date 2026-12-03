import { randomInt, randomUUID } from 'node:crypto';

const LIMIT_MS = 60_000;
const BOARD_SIZE = 75;
const otherRole = role => role === 'host' ? 'guest' : 'host';

function createPlayer() {
  return { found: [], target: null, startedAt: null, elapsed: 0, finished: null };
}

export function createTicTac(starter = 'host') {
  const board = Array.from({ length: BOARD_SIZE }, (_, index) => index + 1);
  for (let index = board.length - 1; index > 0; index -= 1) {
    const other = randomInt(index + 1);
    [board[index], board[other]] = [board[other], board[index]];
  }
  return {
    id: randomUUID(), board, starter, turn: starter, winner: null,
    players: { host: createPlayer(), guest: createPlayer() },
  };
}

function elapsedTime(player, now) {
  const activeTime = player.startedAt === null ? 0 : Math.max(0, now - player.startedAt);
  return Math.min(LIMIT_MS, player.elapsed + activeTime);
}

function endTurn(game, role, elapsed, finished) {
  const player = game.players[role];
  player.elapsed = elapsed;
  player.startedAt = null;
  player.target = null;
  player.finished = finished;

  const next = otherRole(role);
  if (finished === 'timeout') {
    game.turn = null;
    game.winner = next;
  } else if (!game.players[next].finished) {
    game.turn = next;
  } else if (!finished) {
    game.turn = role;
  } else {
    game.turn = null;
    const { host, guest } = game.players;
    const difference = guest.elapsed - host.elapsed;
    game.winner = difference > 0 ? 'host' : difference < 0 ? 'guest' : 'draw';
  }
}

export function ticTacState(game, now, role) {
  const player = game.players[role];
  const { host, guest } = game.players;
  const marked = [...new Set([...host.found, ...guest.found])];
  const completed = host.found.filter(number => guest.found.includes(number));
  return {
    id: game.id, board: game.board, marked, completed, hits: player.found.length,
    yourTurn: game.turn === role, target: player.target,
    elapsed: elapsedTime(player, now), limit: LIMIT_MS,
    running: player.startedAt !== null, finished: player.finished,
    result: game.winner === 'draw' ? 'draw'
      : game.winner ? (game.winner === role ? 'won' : 'lost') : null,
  };
}

export function expireTicTac(game, now = Date.now()) {
  const role = game.turn;
  const player = game.players[role];
  if (!player || player.startedAt === null || elapsedTime(player, now) < LIMIT_MS) return false;
  endTurn(game, role, LIMIT_MS, 'timeout');
  return true;
}

export function playTicTac(game, role, action, number, now = Date.now()) {
  if (role !== game.turn) return false;
  const player = game.players[role];
  const elapsed = elapsedTime(player, now);
  if (elapsed >= LIMIT_MS) return false;

  if (action === 'select' && player.target === null) {
    const available = game.board.filter(value => !player.found.includes(value));
    player.target = available[randomInt(available.length)];
    player.startedAt = now;
    return true;
  }
  if (action !== 'find' || player.target === null || number !== player.target) return false;

  player.found.push(number);
  endTurn(game, role, elapsed, player.found.length === game.board.length ? 'complete' : null);
  return true;
}
