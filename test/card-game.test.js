import assert from 'node:assert/strict';
import test from 'node:test';
import { attachSignaling } from '../server/signaling.js';

test('os dois podem palpitar e o resultado só sai ao completar a dupla', (t) => {
  const room = {
    code: 'CARDS1',
    host: { name: 'Host', token: 'host' },
    guest: { name: 'Convidado', token: 'guest' },
  };
  const rooms = new Map([[room.code, room]]);
  const sockets = new Map();
  const handlers = new Map();
  const states = new Map();
  let connect;
  const signaling = attachSignaling({
    sockets: { sockets, adapter: { rooms: new Map() } },
    use() {},
    on(event, handler) { connect = handler; },
    to(id) { return { emit(event, state) { states.set(id, state); } }; },
  }, { rooms: { rooms, getRoom: code => rooms.get(code) } });
  t.after(signaling.close);

  for (const role of ['host', 'guest']) {
    const socket = {
      id: role,
      data: { session: { role, token: role, roomCode: room.code } },
      join() {},
      emit() {},
      on(event, handler) { handlers.set(role + ':' + event, handler); },
    };
    sockets.set(role, socket);
    connect(socket);
    handlers.get(role + ':cards:open')();
  }

  const host = () => states.get('host');
  const guest = () => states.get('guest');
  const submit = (role, guess, attemptNumber = 0) => {
    handlers.get(role + ':cards:guess')({ guess, attemptNumber, roundId: host().roundId });
  };
  assert.equal(host().canGuess, true);
  assert.equal(guest().canGuess, true);

  submit('guest', String((host().cards[0] + 1) % 10) + '000');
  assert.equal(guest().canGuess, false);
  assert.equal(guest().attempts[0].correct, null);
  assert.equal(host().canGuess, true);
  submit('guest', '1111');
  assert.equal(guest().attempts.length, 1);

  // Erra pelo menos um dígito para garantir que a partida prossiga.
  submit('host', String((guest().cards[0] + 1) % 10) + '000');
  for (const state of [host(), guest()]) {
    assert.equal(state.attemptNumber, 1);
    assert.equal(state.canGuess, true);
    assert.equal(state.attempts[0].correct.length, 4);
  }

  submit('host', '1111'); // Evento atrasado da dupla anterior.
  assert.equal(host().attempts.length, 1);
  submit('host', guest().cards.join(''), 1);
  assert.equal(host().result, null);
  assert.equal(host().attempts[1].correct, null);
  assert.equal(guest().canGuess, true);
  submit('guest', host().cards.join(''), 1);
  assert.equal(host().result, 'draw');
  assert.equal(guest().result, 'draw');

  const oldRound = host().roundId;
  handlers.get('guest:cards:restart')(oldRound);
  assert.notEqual(host().roundId, oldRound);
  assert.equal(host().canGuess, true);
  assert.equal(guest().canGuess, true);
});
