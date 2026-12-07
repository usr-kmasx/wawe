import { randomUUID } from 'node:crypto';
import { cleanText } from './security.js';
import {
  DRAWING_ATTEMPTS, DRAWING_BATCH_LIMIT, DRAWING_COLORS, DRAWING_HEIGHT, DRAWING_POINT_LIMIT,
  DRAWING_SIZES, DRAWING_STROKE_LIMIT, DRAWING_TEXT_LIMIT, DRAWING_WIDTH,
} from '../public/js/drawing-tools.js';

export const otherDrawingPlayer = role => role === 'host' ? 'guest' : 'host';

function blankBoard() {
  return { strokes: [], points: 0 };
}

export function createDrawingRound(guide) {
  return {
    id: randomUUID(), guide, theme: null, answer: null, attempts: 0, winner: null, reason: null,
    boards: { host: blankBoard(), guest: blankBoard() },
  };
}

export function drawingState(round, role, { includeBoard = false } = {}) {
  const isGuide = role === round.guide;
  return {
    id: round.id, isGuide, phase: round.winner ? 'finished' : round.theme ? 'drawing' : 'theme',
    attemptsLeft: DRAWING_ATTEMPTS - round.attempts,
    result: round.winner ? (round.winner === role ? 'won' : 'lost') : null, reason: round.reason,
    ...(isGuide || round.winner ? { theme: round.theme } : {}),
    ...(includeBoard || round.winner ? { board: round.boards[role].strokes } : {}),
    ...(round.winner ? { peerBoard: round.boards[otherDrawingPlayer(role)].strokes } : {}),
  };
}

function readAnswer(value) {
  if (typeof value !== 'string' || value.length > DRAWING_TEXT_LIMIT) return null;
  const text = cleanText(value, DRAWING_TEXT_LIMIT);
  const normalized = text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return normalized ? { text, normalized } : null;
}

export function chooseDrawingTheme(round, role, payload) {
  if (round.id !== payload?.id || role !== round.guide || round.theme) return false;
  const theme = readAnswer(payload.theme);
  if (!theme) return false;
  round.theme = theme.text;
  round.answer = theme.normalized;
  return true;
}

function isDrawing(round, payload) {
  return round.id === payload?.id && round.theme !== null && round.winner === null;
}

export function guessDrawingTheme(round, role, payload) {
  if (!isDrawing(round, payload) || role === round.guide || payload.attempt !== round.attempts) return false;
  const guess = readAnswer(payload.guess);
  if (!guess) return false;

  round.attempts += 1;
  if (guess.normalized === round.answer) {
    round.winner = role;
    round.reason = 'correct';
  } else if (round.attempts === DRAWING_ATTEMPTS) {
    round.winner = round.guide;
    round.reason = 'attempts';
  }
  return true;
}

export function surrenderDrawing(round, role, payload) {
  if (!isDrawing(round, payload) || role === round.guide) return false;
  round.winner = round.guide;
  round.reason = 'surrender';
  return true;
}

export function addDrawingStroke(round, role, payload) {
  if (!isDrawing(round, payload)) return false;
  const { color, size, points } = payload;
  const board = round.boards[role];
  if (typeof color !== 'string' || (color !== 'eraser' && !Object.hasOwn(DRAWING_COLORS, color))
    || !DRAWING_SIZES.includes(size) || !Array.isArray(points) || points.length === 0
    || points.length > DRAWING_BATCH_LIMIT || board.points + points.length > DRAWING_POINT_LIMIT
    || board.strokes.length >= DRAWING_STROKE_LIMIT) return false;

  for (const point of points) {
    if (!Array.isArray(point) || point.length !== 2) return false;
    const [x, y] = point;
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x > DRAWING_WIDTH || y < 0 || y > DRAWING_HEIGHT) return false;
  }
  board.strokes.push({ color, size, points });
  board.points += points.length;
  return true;
}

export function clearDrawingBoard(round, role, payload) {
  if (!isDrawing(round, payload)) return false;
  round.boards[role] = blankBoard();
  return true;
}
