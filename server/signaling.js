import { createSecretNumber, secretNumberState, guessSecretNumber, skipSecretNumber } from './secret-number.js';
import {
  addDrawingStroke, chooseDrawingTheme, clearDrawingBoard, createDrawingRound,
  drawingState, guessDrawingTheme, otherDrawingPlayer, surrenderDrawing,
} from './drawing-game.js';
import { activePoolMotion, createPool, playPool, poolState } from './pool.js';
import { EIGHT_BALL, MOST_BALLS } from '../public/js/pool-table.js';
import crypto from 'node:crypto';
import { createTicTac, expireTicTac, playTicTac, ticTacState } from './tic-tac.js';
import { cleanMessage, cleanText, getClientIp } from './security.js';

function dealCardHand() {
  return { cards: Array.from({ length: 4 }, () => crypto.randomInt(10)), attempts: [] };
}

function createCardRound(players = {}) {
  return { id: crypto.randomUUID(), players, winner: null, attemptNumber: 0 };
}
const CHAT_WINDOW_MS = 10_000;
const CHAT_MAX_MESSAGES = 12;

function defaultMedia() {
  return { mic: false, cam: false, screen: false };
}

function readMediaState(socket) {
  const state = socket?.data?.mediaState;
  if (!state) return defaultMedia();
  return { mic: !!state.mic, cam: !!state.cam, screen: !!state.screen };
}

export function attachSignaling(io, {
  rooms,
  hostGraceMs = 60_000,
  guestGraceMs = 30_000,
  trustCloudflare = true,
}) {
  const chatBuckets = new Map();
  const connectionBuckets = new Map();
  const pendingTimers = new Set();
  const cardGames = new WeakMap();
  const soloCardGames = new WeakMap();
  const secretGames = new WeakMap();
  const drawingGames = new WeakMap();
  const poolGames = new WeakMap();
  const poolModes = new WeakMap();
  const ticTacGames = new WeakMap();
  const ticTacTimers = new WeakMap();

  function schedule(fn, delay) {
    const timer = setTimeout(() => {
      pendingTimers.delete(timer);
      fn();
    }, delay);
    timer.unref?.();
    pendingTimers.add(timer);
    return timer;
  }

  function allowConnection(ip) {
    const now = Date.now();
    let bucket = connectionBuckets.get(ip);
    if (!bucket || now - bucket.start >= 60_000) {
      bucket = { start: now, count: 0 };
      connectionBuckets.set(ip, bucket);
    }
    bucket.count += 1;

    if (connectionBuckets.size > 5000) {
      for (const [key, value] of connectionBuckets) {
        if (now - value.start >= 60_000) connectionBuckets.delete(key);
      }
    }
    return bucket.count <= 60;
  }

  function allowChat(socketId) {
    const now = Date.now();
    let bucket = chatBuckets.get(socketId);
    if (!bucket || now - bucket.start >= CHAT_WINDOW_MS) {
      bucket = { start: now, count: 0 };
      chatBuckets.set(socketId, bucket);
    }
    bucket.count += 1;
    return bucket.count <= CHAT_MAX_MESSAGES;
  }

  function buildState(room, socket) {
    const participants = [];

    if (room.host.socketId) {
      const hostSocket = io.sockets.sockets.get(room.host.socketId);
      participants.push({
        id: room.host.socketId,
        role: 'host',
        name: room.host.name,
        online: !!hostSocket,
        media: readMediaState(hostSocket),
      });
    }

    if (room.guest?.socketId) {
      const guestSocket = io.sockets.sockets.get(room.guest.socketId);
      participants.push({
        id: room.guest.socketId,
        role: 'guest',
        name: room.guest.name,
        online: !!guestSocket,
        media: readMediaState(guestSocket),
      });
    }

    return {
      self: {
        id: socket.id,
        role: socket.data.session.role,
        name: socket.data.session.name,
      },
      room: {
        code: room.code,
        name: room.name,
        hostName: room.host.name,
        locked: room.locked,
      },
      participants,
    };
  }

  function emitStates(room) {
    const socketIds = io.sockets.adapter.rooms.get(room.code);
    if (!socketIds) return;
    for (const id of socketIds) {
      const socket = io.sockets.sockets.get(id);
      if (socket) socket.emit('room:state', buildState(room, socket));
    }
    emitCardGame(room);
    emitTicTac(room);
    emitSecretNumber(room);
    emitPool(room);
    emitDrawing(room);
  }

  function secretPlayers(room) {
    return [hostSocketId(room), guestSocketId(room)].map(id => io.sockets.sockets.get(id));
  }

  function emitSecretNumber(room) {
    const [host, guest] = secretPlayers(room);
    const ready = Boolean(host?.data.secretNumberOpen && guest?.data.secretNumberOpen);
    const game = room.guest && secretGames.get(room.guest);
    for (const [role, player] of [['host', host], ['guest', guest]]) {
      if (player?.data.secretNumberOpen) {
        player.emit('secret-number:state', { ready, game: game ? secretNumberState(game, role) : null });
      }
    }
  }

  function gamePlayers(room, openFlag) {
    return [hostSocketId(room), guestSocketId(room)].map(id => {
      const player = io.sockets.sockets.get(id);
      return player?.data[openFlag] && player.data.stageMode === 'game' ? player : null;
    });
  }

  function emitPool(room) {
    const [host, guest] = gamePlayers(room, 'poolOpen');
    const ready = Boolean(host && guest);
    const game = room.guest && poolGames.get(room.guest);
    const mode = poolModes.get(room) ?? EIGHT_BALL;
    const now = Date.now();
    for (const [role, player] of [['host', host], ['guest', guest]]) {
      player?.emit('pool:state', { ready, mode, game: game ? poolState(game, role, now) : null });
    }
  }

  function emitDrawing(room) {
    const [host, guest] = gamePlayers(room, 'drawingOpen');
    const ready = Boolean(host && guest);
    const round = room.guest && drawingGames.get(room.guest);
    for (const [role, player] of [['host', host], ['guest', guest]]) {
      if (!player) continue;
      const includeBoard = player.data.drawingRoundId !== round?.id || (!ready && player.data.drawingReady);
      player.data.drawingRoundId = round?.id;
      player.data.drawingReady = ready;
      player.emit('drawing:state', { ready, game: round ? drawingState(round, role, { includeBoard }) : null });
    }
  }

  function emitTicTac(room) {
    const host = hostSocketId(room);
    const guest = guestSocketId(room);
    const ready = Boolean(host && guest
      && io.sockets.sockets.get(host)?.data.ticTacOpen
      && io.sockets.sockets.get(guest)?.data.ticTacOpen);
    const game = room.guest && ticTacGames.get(room.guest);
    const now = Date.now();
    for (const [role, id] of [['host', host], ['guest', guest]]) {
      if (io.sockets.sockets.get(id)?.data.ticTacOpen) {
        io.to(id).emit('tic-tac:state', { ready, game: game ? ticTacState(game, now, role) : null });
      }
    }
  }

  function stopTicTacTimer(game) {
    const timer = ticTacTimers.get(game);
    clearTimeout(timer);
    pendingTimers.delete(timer);
    ticTacTimers.delete(game);
  }

  function scheduleTicTacExpiry(room, game, role) {
    const state = ticTacState(game, Date.now(), role);
    const timer = schedule(() => {
      ticTacTimers.delete(game);
      if (rooms.getRoom(room.code) !== room || !room.guest || ticTacGames.get(room.guest) !== game) return;
      if (expireTicTac(game)) emitTicTac(room);
      else scheduleTicTacExpiry(room, game, role);
    }, Math.max(1, state.limit - state.elapsed));
    ticTacTimers.set(game, timer);
  }

  function emitCardGame(room) {
    const game = (room.guest && cardGames.get(room.guest)) || soloCardGames.get(room);
    const online = Boolean(hostSocketId(room) && guestSocketId(room));
    const ready = Boolean(online && game?.players.host && game.players.guest);
    for (const role of ['host', 'guest']) {
      const id = role === 'host' ? hostSocketId(room) : guestSocketId(room);
      if (!id) continue;
      const player = game?.players[role];
      io.to(id).emit('cards:state', {
        cards: player?.cards ?? [],
        attempts: player?.attempts.map(({ guess, correct }, index) => ({
          guess,
          correct: index < game.attemptNumber ? correct : null,
        })) ?? [],
        ready,
        canGuess: ready && !game.winner && player.attempts.length === game.attemptNumber,
        roundId: game?.id ?? null,
        attemptNumber: game?.attemptNumber ?? 0,
        result: game?.winner === 'draw' ? 'draw'
          : game?.winner ? (game.winner === role ? 'won' : 'lost') : null,
      });
    }
  }

  function scheduleDisconnects(code) {
    const socketIds = io.sockets.adapter.rooms.get(code);
    if (!socketIds) return;
    for (const id of [...socketIds]) {
      const socket = io.sockets.sockets.get(id);
      if (!socket) continue;
      socket.data.roomEnded = true;
      schedule(() => socket.disconnect(true), 250);
    }
  }

  function announceEnd(room, reason, message, { alreadyEnded = false } = {}) {
    if (!alreadyEnded) rooms.end(room.code, reason);
    io.to(room.code).emit('room:ended', { reason, message });
    scheduleDisconnects(room.code);
  }

  function hostSocketId(room) {
    const id = room?.host?.socketId;
    return id && io.sockets.sockets.get(id) ? id : null;
  }

  function guestSocketId(room) {
    const id = room?.guest?.socketId;
    return id && io.sockets.sockets.get(id) ? id : null;
  }

  io.use((socket, next) => {
    const ip = getClientIp(socket.request, trustCloudflare);
    if (!allowConnection(ip)) return next(new Error('rate_limited'));

    const token = socket.handshake.auth?.token;
    const session = rooms.getSession(token);
    if (!session) return next(new Error('invalid_session'));

    const room = rooms.getRoom(session.roomCode);
    if (!room || room.ended) return next(new Error('invalid_session'));

    if (session.role === 'host' && room.host.token !== session.token) {
      return next(new Error('invalid_session'));
    }
    if (session.role === 'guest' && room.guest?.token !== session.token) {
      return next(new Error('invalid_session'));
    }

    socket.data.session = session;
    socket.data.token = session.token;
    next();
  });

  io.on('connection', (socket) => {
    const session = socket.data.session;
    const isHost = session.role === 'host';
    let room = rooms.getRoom(session.roomCode);

    if (!room) {
      socket.disconnect(true);
      return;
    }

    socket.join(room.code);
    socket.data.mediaState = defaultMedia();

    if (isHost) {
      if (room.host.timer) {
        clearTimeout(room.host.timer);
        room.host.timer = null;
      }
      const previous = room.host.socketId;
      room.host.socketId = socket.id;
      room.host.disconnectedAt = null;
      if (previous && previous !== socket.id) {
        io.sockets.sockets.get(previous)?.disconnect(true);
      }
    } else {
      if (!room.guest || room.guest.token !== session.token) {
        socket.disconnect(true);
        return;
      }
      if (room.guest.timer) {
        clearTimeout(room.guest.timer);
        room.guest.timer = null;
      }
      const previous = room.guest.socketId;
      room.guest.socketId = socket.id;
      if (previous && previous !== socket.id) {
        io.sockets.sockets.get(previous)?.disconnect(true);
      }
    }

    const otherId = isHost ? guestSocketId(room) : hostSocketId(room);
    emitStates(room);

    if (otherId && otherId !== socket.id) {
      const other = io.sockets.sockets.get(otherId);
      other?.emit('peer:joined', {
        peer: {
          id: socket.id,
          role: session.role,
          name: session.name,
          media: readMediaState(socket),
        },
      });
    }

    const currentRoom = () => rooms.getRoom(session.roomCode);

    function cardRoom() {
      const activeRoom = currentRoom();
      return activeRoom?.[session.role]?.socketId === socket.id ? activeRoom : null;
    }

    socket.on('stage:claim', (mode, reply) => {
      if (typeof reply !== 'function') return;
      const activeRoom = cardRoom();
      if (!activeRoom || (mode !== 'game' && mode !== 'screen')) return reply(false);
      const otherId = isHost ? guestSocketId(activeRoom) : hostSocketId(activeRoom);
      const other = io.sockets.sockets.get(otherId)?.data;
      const ownScreen = socket.data.stageMode === 'screen' || socket.data.mediaState.screen;
      const otherScreen = other?.stageMode === 'screen' || other?.mediaState?.screen;
      if (mode === 'game' && (ownScreen || otherScreen)) return reply(false);
      if (mode === 'screen' && (otherScreen
        || socket.data.stageMode === 'game' || other?.stageMode === 'game')) return reply(false);
      socket.data.stageMode = mode;
      reply(true);
    });

    socket.on('stage:release', (mode) => {
      if (socket.data.stageMode !== mode) return;
      socket.data.stageMode = null;
      if (mode !== 'game') return;
      const activeRoom = cardRoom();
      if (socket.data.poolOpen) {
        socket.data.poolOpen = false;
        if (activeRoom) emitPool(activeRoom);
      }
      if (socket.data.drawingOpen) {
        socket.data.drawingOpen = false;
        if (activeRoom) emitDrawing(activeRoom);
      }
    });

    socket.on('drawing:open', () => {
      const activeRoom = cardRoom();
      if (!activeRoom || socket.data.stageMode !== 'game' || socket.data.drawingOpen) return;
      socket.data.drawingOpen = true;
      socket.data.drawingRoundId = null;
      if (activeRoom.guest && !drawingGames.has(activeRoom.guest) && gamePlayers(activeRoom, 'drawingOpen').every(Boolean)) {
        drawingGames.set(activeRoom.guest, createDrawingRound(otherDrawingPlayer(session.role)));
      }
      emitDrawing(activeRoom);
    });

    socket.on('drawing:close', () => {
      const activeRoom = cardRoom();
      if (!activeRoom || !socket.data.drawingOpen) return;
      socket.data.drawingOpen = false;
      emitDrawing(activeRoom);
    });

    function drawingRoom() {
      const activeRoom = cardRoom();
      return activeRoom?.guest && socket.data.stageMode === 'game' && socket.data.drawingOpen ? activeRoom : null;
    }

    socket.on('drawing:stroke', (payload) => {
      const activeRoom = drawingRoom();
      if (!activeRoom || !gamePlayers(activeRoom, 'drawingOpen').every(Boolean)) return;
      const round = drawingGames.get(activeRoom.guest);
      if (round) addDrawingStroke(round, session.role, payload);
    });

    for (const [action, apply] of [
      ['theme', chooseDrawingTheme], ['guess', guessDrawingTheme],
      ['surrender', surrenderDrawing], ['clear', clearDrawingBoard],
    ]) {
      socket.on(`drawing:${action}`, (payload, reply) => {
        const activeRoom = drawingRoom();
        const round = activeRoom && drawingGames.get(activeRoom.guest);
        const allowed = round && (action === 'surrender' || gamePlayers(activeRoom, 'drawingOpen').every(Boolean));
        const accepted = Boolean(allowed && apply(round, session.role, payload));
        if (accepted) {
          if (action === 'clear') socket.data.drawingRoundId = null;
          emitDrawing(activeRoom);
        }
        if (typeof reply === 'function') reply(accepted);
      });
    }

    socket.on('drawing:restart', (payload, reply) => {
      const activeRoom = drawingRoom();
      const round = activeRoom && drawingGames.get(activeRoom.guest);
      const accepted = Boolean(round?.winner && round.id === payload?.id && gamePlayers(activeRoom, 'drawingOpen').every(Boolean));
      if (accepted) {
        drawingGames.set(activeRoom.guest, createDrawingRound(otherDrawingPlayer(round.guide)));
        emitDrawing(activeRoom);
      }
      if (typeof reply === 'function') reply(accepted);
    });

    socket.on('pool:open', () => {
      const activeRoom = cardRoom();
      if (!activeRoom || socket.data.stageMode !== 'game' || socket.data.poolOpen) return;
      socket.data.poolOpen = true;
      if (activeRoom.guest && !poolGames.has(activeRoom.guest)) {
        poolGames.set(activeRoom.guest, createPool('host', poolModes.get(activeRoom)));
      }
      emitPool(activeRoom);
    });

    socket.on('pool:close', () => {
      const activeRoom = cardRoom();
      if (!activeRoom || !socket.data.poolOpen) return;
      socket.data.poolOpen = false;
      emitPool(activeRoom);
    });

    socket.on('pool:mode', (mode) => {
      const activeRoom = cardRoom();
      if (!isHost || !activeRoom || !gamePlayers(activeRoom, 'poolOpen')[0]) return;
      if (mode !== EIGHT_BALL && mode !== MOST_BALLS) return;
      if (mode === (poolModes.get(activeRoom) ?? EIGHT_BALL)) return;
      poolModes.set(activeRoom, mode);
      if (activeRoom.guest) poolGames.set(activeRoom.guest, createPool('host', mode));
      emitPool(activeRoom);
    });

    socket.on('pool:play', (shot, reply) => {
      const acknowledge = typeof reply === 'function' ? reply : () => {};
      const activeRoom = cardRoom();
      if (!activeRoom?.guest || !gamePlayers(activeRoom, 'poolOpen').every(Boolean)) return acknowledge(false);
      const game = poolGames.get(activeRoom.guest);
      if (!game || !playPool(game, session.role, shot)) return acknowledge(false);
      emitPool(activeRoom);
      acknowledge(true);
    });

    socket.on('pool:restart', (id) => {
      const activeRoom = cardRoom();
      if (!activeRoom?.guest || !gamePlayers(activeRoom, 'poolOpen').every(Boolean)) return;
      const game = poolGames.get(activeRoom.guest);
      if (!game?.winner || game.id !== id || activePoolMotion(game, Date.now())) return;
      poolGames.set(activeRoom.guest, createPool(game.starter === 'host' ? 'guest' : 'host', game.mode));
      emitPool(activeRoom);
    });

    socket.on('secret-number:open', () => {
      const activeRoom = cardRoom();
      if (!activeRoom || socket.data.stageMode !== 'game') return;
      socket.data.secretNumberOpen = true;
      if (activeRoom.guest && !secretGames.has(activeRoom.guest)) {
        secretGames.set(activeRoom.guest, createSecretNumber());
      }
      emitSecretNumber(activeRoom);
    });

    socket.on('secret-number:close', () => {
      const activeRoom = cardRoom();
      if (!activeRoom) return;
      socket.data.secretNumberOpen = false;
      emitSecretNumber(activeRoom);
    });

    for (const [event, play] of [
      ['secret-number:guess', guessSecretNumber],
      ['secret-number:skip', skipSecretNumber],
    ]) {
      socket.on(event, (payload) => {
        const activeRoom = cardRoom();
        if (!activeRoom?.guest || !secretPlayers(activeRoom).every(player => player?.data.secretNumberOpen)) return;
        const game = secretGames.get(activeRoom.guest);
        if (game && play(game, session.role, payload)) emitSecretNumber(activeRoom);
      });
    }

    socket.on('secret-number:restart', (id) => {
      const activeRoom = cardRoom();
      if (!activeRoom?.guest || !secretPlayers(activeRoom).every(player => player?.data.secretNumberOpen)) return;
      const game = secretGames.get(activeRoom.guest);
      if (!game?.winner || game.id !== id) return;
      secretGames.set(activeRoom.guest, createSecretNumber());
      emitSecretNumber(activeRoom);
    });

    socket.on('tic-tac:open', () => {
      const activeRoom = cardRoom();
      if (!activeRoom || socket.data.stageMode !== 'game') return;
      socket.data.ticTacOpen = true;
      if (activeRoom.guest && !ticTacGames.has(activeRoom.guest)) {
        ticTacGames.set(activeRoom.guest, createTicTac());
      }
      emitTicTac(activeRoom);
    });

    socket.on('tic-tac:close', () => {
      const activeRoom = cardRoom();
      if (!activeRoom) return;
      socket.data.ticTacOpen = false;
      emitTicTac(activeRoom);
    });

    socket.on('tic-tac:play', (payload) => {
      const activeRoom = cardRoom();
      const host = io.sockets.sockets.get(hostSocketId(activeRoom));
      const guest = io.sockets.sockets.get(guestSocketId(activeRoom));
      if (!host?.data.ticTacOpen || !guest?.data.ticTacOpen) return;
      const game = ticTacGames.get(activeRoom.guest);
      const role = session.role;
      if (!game || payload?.id !== game.id || payload.step !== game.players[role].found.length) return;
      if (expireTicTac(game)) {
        stopTicTacTimer(game);
        emitTicTac(activeRoom);
        return;
      }
      if (payload.action === 'restart' && game.winner) {
        ticTacGames.set(activeRoom.guest, createTicTac(game.starter === 'host' ? 'guest' : 'host'));
      } else {
        if (!playTicTac(game, role, payload.action, payload.number)) return;
        stopTicTacTimer(game);
        if (payload.action === 'select') scheduleTicTacExpiry(activeRoom, game, role);
      }
      emitTicTac(activeRoom);
    });

    socket.on('cards:open', () => {
      const activeRoom = cardRoom();
      if (!activeRoom) return;
      const guest = activeRoom.guest;
      let game = (guest && cardGames.get(guest)) || soloCardGames.get(activeRoom);
      if (!game) {
        game = createCardRound();
      }
      if (guest) {
        cardGames.set(guest, game);
        soloCardGames.delete(activeRoom);
      } else {
        soloCardGames.set(activeRoom, game);
      }
      game.players[session.role] ??= dealCardHand();
      emitCardGame(activeRoom);
    });

    socket.on('cards:restart', (roundId) => {
      const activeRoom = cardRoom();
      if (!hostSocketId(activeRoom) || !guestSocketId(activeRoom)) return;
      const game = cardGames.get(activeRoom.guest);
      if (!game || game.id !== roundId || (game.winner !== session.role && game.winner !== 'draw')) return;
      cardGames.set(activeRoom.guest, createCardRound({
        host: dealCardHand(),
        guest: dealCardHand(),
      }));
      emitCardGame(activeRoom);
    });

    socket.on('cards:guess', (payload) => {
      const guess = payload?.guess;
      if (typeof guess !== 'string' || guess.length !== 4 || !/^[0-9]{4}$/.test(guess)) return;
      const activeRoom = cardRoom();
      if (!hostSocketId(activeRoom) || !guestSocketId(activeRoom)) return;
      const game = cardGames.get(activeRoom.guest);
      if (!game?.players.host || !game.players.guest || game.winner) return;
      const player = game.players[session.role];
      if (game.id !== payload.roundId || payload.attemptNumber !== game.attemptNumber
        || player.attempts.length !== game.attemptNumber) return;

      const opponentRole = isHost ? 'guest' : 'host';
      const opponent = game.players[opponentRole];
      const correct = opponent.cards.map((digit, index) => digit === Number(guess[index]));
      player.attempts.push({ guess, correct });
      if (opponent.attempts.length === player.attempts.length) {
        const playerWon = correct.every(Boolean);
        const opponentWon = opponent.attempts.at(-1).correct.every(Boolean);
        if (playerWon && opponentWon) game.winner = 'draw';
        else if (playerWon) game.winner = session.role;
        else if (opponentWon) game.winner = opponentRole;
        game.attemptNumber += 1;
      }
      emitCardGame(activeRoom);
    });

    function relayToPeer(event, payload) {
      const activeRoom = currentRoom();
      if (!activeRoom) return;
      const targetId = isHost ? guestSocketId(activeRoom) : hostSocketId(activeRoom);
      if (!targetId) return;
      socket.to(targetId).emit(event, payload);
    }

    socket.on('rtc:offer', (payload) => {
      const sdp = payload?.sdp;
      if (!sdp || typeof sdp.type !== 'string' || typeof sdp.sdp !== 'string') return;
      if (sdp.sdp.length > 60_000) return;
      relayToPeer('rtc:offer', { sdp });
    });

    socket.on('rtc:answer', (payload) => {
      const sdp = payload?.sdp;
      if (!sdp || typeof sdp.type !== 'string' || typeof sdp.sdp !== 'string') return;
      if (sdp.sdp.length > 60_000) return;
      relayToPeer('rtc:answer', { sdp });
    });

    socket.on('rtc:ice', (payload) => {
      const candidate = payload?.candidate;
      if (!candidate || typeof candidate.candidate !== 'string') return;
      if (candidate.candidate.length > 4000) return;
      relayToPeer('rtc:ice', {
        candidate: {
          candidate: candidate.candidate,
          sdpMid: typeof candidate.sdpMid === 'string' ? candidate.sdpMid : null,
          sdpMLineIndex: Number.isInteger(candidate.sdpMLineIndex)
            ? candidate.sdpMLineIndex
            : null,
          usernameFragment: typeof candidate.usernameFragment === 'string'
            ? candidate.usernameFragment
            : null,
        },
      });
    });

    socket.on('chat:send', (payload) => {
      if (!currentRoom()) return;
      if (!allowChat(socket.id)) {
        socket.emit('chat:error', { message: 'Você está enviando mensagens rápido demais.' });
        return;
      }
      const text = cleanMessage(payload?.text);
      if (!text) return;

      const activeRoom = currentRoom();
      io.to(activeRoom.code).emit('chat:message', {
        id: crypto.randomUUID(),
        from: socket.id,
        name: session.name,
        role: session.role,
        text,
        ts: Date.now(),
      });
    });

    socket.on('media:state', (payload) => {
      if (socket.data.mediaState.screen && !payload?.screen && socket.data.stageMode === 'screen') {
        socket.data.stageMode = null;
      }
      socket.data.mediaState = {
        mic: !!payload?.mic,
        cam: !!payload?.cam,
        screen: !!payload?.screen,
        screenAudio: !!payload?.screen && !!payload?.screenAudio,
      };
      relayToPeer('media:state', {
        from: socket.id,
        ...socket.data.mediaState,
      });
    });

    function hostOnly(handler) {
      return (...args) => {
        if (!isHost) return;
        const activeRoom = currentRoom();
        if (!activeRoom) return;
        handler(activeRoom, ...args);
      };
    }

    socket.on('host:lock', hostOnly((activeRoom) => {
      activeRoom.locked = true;
      io.to(activeRoom.code).emit('room:locked', { locked: true });
      emitStates(activeRoom);
    }));

    socket.on('host:unlock', hostOnly((activeRoom) => {
      activeRoom.locked = false;
      io.to(activeRoom.code).emit('room:locked', { locked: false });
      emitStates(activeRoom);
    }));

    socket.on('host:kick', hostOnly((activeRoom) => {
      const guest = rooms.endGuest(activeRoom.code, 'kicked');
      if (!guest) return;

      activeRoom.locked = true;
      const guestSocket = guest.socketId ? io.sockets.sockets.get(guest.socketId) : null;
      if (guestSocket) {
        guestSocket.emit('room:ended', {
          reason: 'removed',
          message: 'Você foi removido da sala pelo host.',
        });
        schedule(() => guestSocket.disconnect(true), 250);
      }

      const hostSocket = hostSocketId(activeRoom);
      if (hostSocket) {
        io.sockets.sockets.get(hostSocket)?.emit('peer:left', {
          role: 'guest',
          name: guest.name,
          reason: 'removed',
        });
      }

      socket.emit('room:locked', { locked: true });
      emitStates(activeRoom);
    }));

    socket.on('host:end', hostOnly((activeRoom) => {
      announceEnd(activeRoom, 'host-ended', 'O host encerrou a sala.');
    }));

    socket.on('room:leave', () => {
      if (isHost) return;
      const activeRoom = currentRoom();
      if (!activeRoom) return;

      const guest = rooms.endGuest(activeRoom.code, 'left');
      if (!guest) return;

      const hostSocket = hostSocketId(activeRoom);
      if (hostSocket) {
        io.sockets.sockets.get(hostSocket)?.emit('peer:left', {
          role: 'guest',
          name: guest.name,
          reason: 'left',
        });
      }
      emitStates(activeRoom);
      schedule(() => socket.disconnect(true), 150);
    });

    socket.on('disconnect', () => {
      chatBuckets.delete(socket.id);
      const activeRoom = currentRoom();
      if (!activeRoom) return;

      if (isHost) {
        if (activeRoom.host.socketId !== socket.id) return;
        activeRoom.host.socketId = null;
        activeRoom.host.disconnectedAt = Date.now();

        const guestSocket = guestSocketId(activeRoom);
        if (guestSocket) {
          io.sockets.sockets.get(guestSocket)?.emit('host:disconnected', {
            graceMs: hostGraceMs,
          });
        }
        emitStates(activeRoom);

        activeRoom.host.timer = schedule(() => {
          const latest = rooms.getRoom(session.roomCode);
          if (latest && !latest.host.socketId) {
            announceEnd(latest, 'host-left', 'O host saiu da sala.');
          }
        }, hostGraceMs);
        return;
      }

      if (activeRoom.guest?.socketId !== socket.id) return;
      activeRoom.guest.socketId = null;

      const hostSocket = hostSocketId(activeRoom);
      if (hostSocket && activeRoom.guest) {
        io.sockets.sockets.get(hostSocket)?.emit('peer:left', {
          role: 'guest',
          name: activeRoom.guest.name,
        });
      }
      emitStates(activeRoom);

      activeRoom.guest.timer = schedule(() => {
        const latest = rooms.getRoom(session.roomCode);
        if (latest?.guest && !latest.guest.socketId) {
          const guest = rooms.endGuest(latest.code, 'timeout');
          const latestHost = hostSocketId(latest);
          if (latestHost) {
            io.sockets.sockets.get(latestHost)?.emit('peer:left', {
              role: 'guest',
              name: guest?.name || 'Convidado',
            });
          }
          emitStates(latest);
        }
      }, guestGraceMs);
    });
  });

  const sweeper = setInterval(() => {
    for (const room of rooms.expireOld()) {
      io.to(room.code).emit('room:ended', {
        reason: 'expired',
        message: 'A sala expirou por inatividade.',
      });
      scheduleDisconnects(room.code);
    }
  }, 60_000);
  sweeper.unref?.();

  function close() {
    clearInterval(sweeper);
    for (const timer of pendingTimers) clearTimeout(timer);
    pendingTimers.clear();
    for (const room of rooms.rooms.values()) {
      if (room.host.timer) clearTimeout(room.host.timer);
      if (room.guest?.timer) clearTimeout(room.guest.timer);
    }
  }

  return { close };
}
