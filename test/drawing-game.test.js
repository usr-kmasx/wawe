import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createDrawingRound, drawingState, chooseDrawingTheme, guessDrawingTheme, surrenderDrawing,
  addDrawingStroke, clearDrawingBoard,
} from '../server/drawing-game.js';

const stroke = { color: 'blue', size: 6, points: [[17, 20], [43, 51]] };

function playRound(guide = 'host') {
  const round = createDrawingRound(guide);
  assert.equal(chooseDrawingTheme(round, guide, { id: round.id, theme: 'Cão   astronauta' }), true);
  return round;
}

test('só quem guia escolhe e recebe o tema durante a rodada', () => {
  const round = createDrawingRound('guest');
  assert.equal(chooseDrawingTheme(round, 'host', { id: round.id, theme: 'Casa' }), false);
  assert.equal(chooseDrawingTheme(round, 'guest', { id: round.id, theme: '   ' }), false);
  assert.equal(guessDrawingTheme(round, 'host', { id: round.id, attempt: 0, guess: 'casa' }), false);
  assert.equal(chooseDrawingTheme(round, 'guest', { id: round.id, theme: 'Cão astronauta' }), true);
  assert.equal(chooseDrawingTheme(round, 'guest', { id: round.id, theme: 'Casa' }), false);
  assert.equal(drawingState(round, 'guest').theme, 'Cão astronauta');
  assert.equal(Object.hasOwn(drawingState(round, 'host'), 'theme'), false);
  assert.equal(guessDrawingTheme(round, 'host', { id: round.id, attempt: 0, guess: 'CAO astronauta ' }), true);
  assert.equal(drawingState(round, 'host').result, 'won');
  assert.equal(drawingState(round, 'host').theme, 'Cão astronauta');
});

test('o terceiro erro encerra a rodada e tentativas repetidas não são contadas duas vezes', () => {
  const round = playRound();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const payload = { id: round.id, attempt, guess: 'Barco' };
    assert.equal(guessDrawingTheme(round, 'host', payload), false);
    assert.equal(guessDrawingTheme(round, 'guest', payload), true);
    assert.equal(guessDrawingTheme(round, 'guest', payload), false);
    assert.equal(drawingState(round, 'guest').attemptsLeft, 2 - attempt);
    assert.equal(drawingState(round, 'guest').result, attempt === 2 ? 'lost' : null);
  }
  assert.equal(drawingState(round, 'host').result, 'won');
  assert.equal(drawingState(round, 'guest').reason, 'attempts');
});

test('só quem está adivinhando pode desistir de uma rodada em andamento', () => {
  const round = playRound('guest');
  assert.equal(surrenderDrawing(round, 'guest', { id: round.id }), false);
  assert.equal(surrenderDrawing(round, 'host', { id: 'anterior' }), false);
  assert.equal(surrenderDrawing(round, 'host', { id: round.id }), true);
  assert.equal(drawingState(round, 'guest').result, 'won');
  assert.equal(drawingState(round, 'host').reason, 'surrender');
  assert.equal(surrenderDrawing(round, 'host', { id: round.id }), false);
});

test('os dois desenhos podem avançar ao mesmo tempo e ficam privados até o fim', () => {
  const round = playRound();
  const hostStroke = { id: round.id, ...stroke };
  const guestStroke = { ...hostStroke, color: 'red' };
  assert.equal(addDrawingStroke(round, 'host', hostStroke), true);
  assert.equal(addDrawingStroke(round, 'guest', guestStroke), true);
  assert.equal(addDrawingStroke(round, 'guest', { ...guestStroke, points: [[-1, 2]] }), false);
  assert.equal(addDrawingStroke(round, 'guest', { ...guestStroke, color: 'invalid' }), false);
  const guide = drawingState(round, 'host', { includeBoard: true });
  assert.deepEqual(guide.board, [stroke]);
  assert.equal(Object.hasOwn(guide, 'peerBoard'), false);
  assert.deepEqual(drawingState(round, 'guest', { includeBoard: true }).board, [{ ...stroke, color: 'red' }]);
  assert.equal(clearDrawingBoard(round, 'host', { id: round.id }), true);
  assert.deepEqual(drawingState(round, 'host', { includeBoard: true }).board, []);
  assert.equal(addDrawingStroke(round, 'host', hostStroke), true);
  assert.equal(surrenderDrawing(round, 'guest', { id: round.id }), true);
  assert.deepEqual(drawingState(round, 'guest').peerBoard, [stroke]);
  assert.equal(addDrawingStroke(round, 'host', hostStroke), false);
});
