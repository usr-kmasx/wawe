import {
  DRAWING_ATTEMPTS, DRAWING_BATCH_LIMIT, DRAWING_COLORS, DRAWING_HEIGHT, DRAWING_PAPER,
  DRAWING_POINT_LIMIT, DRAWING_STROKE_LIMIT, DRAWING_WIDTH,
} from './drawing-tools.js';

const SCALE = 2;
const FLUSH_MS = 55;

function preparePad(canvas) {
  canvas.width = DRAWING_WIDTH * SCALE;
  canvas.height = DRAWING_HEIGHT * SCALE;
  const context = canvas.getContext('2d');
  context?.scale(SCALE, SCALE);
  return context;
}

function paintStroke(ctx, { color, size, points }) {
  const ink = color === 'eraser' ? DRAWING_PAPER : DRAWING_COLORS[color].hex;
  ctx.beginPath();
  if (points.length === 1) {
    ctx.fillStyle = ink;
    ctx.arc(...points[0], size / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.strokeStyle = ink;
  ctx.lineWidth = size;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.moveTo(...points[0]);
  for (let i = 1; i < points.length; i += 1) ctx.lineTo(...points[i]);
  ctx.stroke();
}

function paintBoard(ctx, board) {
  if (!ctx) return;
  ctx.fillStyle = DRAWING_PAPER;
  ctx.fillRect(0, 0, DRAWING_WIDTH, DRAWING_HEIGHT);
  for (const stroke of board) paintStroke(ctx, stroke);
}

function pointAt(canvas, event) {
  const rect = canvas.getBoundingClientRect();
  const x = (event.clientX - rect.left) * DRAWING_WIDTH / rect.width;
  const y = (event.clientY - rect.top) * DRAWING_HEIGHT / rect.height;
  return [Math.round(Math.max(0, Math.min(DRAWING_WIDTH, x))), Math.round(Math.max(0, Math.min(DRAWING_HEIGHT, y)))];
}

function roundMessage(game, ready, connected) {
  if (!connected) return 'Reconectando à sala…';
  if (game?.result) {
    const outcome = game.result === 'won' ? 'Você ganhou!' : 'O adversário ganhou.';
    const reason = game.reason === 'correct' ? 'O tema foi adivinhado.'
      : game.reason === 'surrender' ? 'Quem adivinhava desistiu.' : 'As três tentativas acabaram.';
    return `${outcome} ${reason}`;
  }
  if (!ready || !game) return 'Aguardando o outro jogador abrir o jogo…';
  if (game.phase === 'theme') return game.isGuide ? 'Escolha um tema para guiar a rodada.' : 'O adversário está escolhendo o tema.';
  const tries = game.attemptsLeft === 1 ? '1 tentativa restante' : `${game.attemptsLeft} tentativas restantes`;
  if (game.isGuide) return `Desenhe e oriente o adversário por voz. ${tries} para ele.`;
  const miss = game.attemptsLeft < DRAWING_ATTEMPTS ? 'Você errou o último palpite. ' : '';
  return `${miss}${tries}.`;
}

export function setupDrawingGame(stage, socket, toast) {
  const get = name => stage.querySelector(`#drawing-${name}`);
  const status = get('status');
  const theme = get('theme');
  const themeLabel = get('theme-label');
  const themeValue = get('theme-value');
  const themeForm = get('theme-form');
  const themeInput = get('theme-input');
  const guessForm = get('guess-form');
  const guessInput = get('guess-input');
  const surrender = get('surrender');
  const boards = get('boards');
  const canvas = get('canvas');
  const ctx = preparePad(canvas);
  const peer = get('peer');
  const peerContext = preparePad(get('peer-canvas'));
  const controls = get('controls');
  const palette = get('colors');
  const size = get('size');
  const eraser = get('eraser');
  const clear = get('clear');
  const restart = get('restart');
  const swatches = Object.entries(DRAWING_COLORS).map(([value, option]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ghost';
    button.title = option.label;
    button.setAttribute('aria-label', option.label);
    const swatch = document.createElement('span');
    swatch.style.backgroundColor = option.hex;
    button.append(swatch);
    button.addEventListener('click', () => {
      color = value;
      erasing = false;
      render();
    });
    palette.append(button);
    return { button, value };
  });

  let game = null;
  let ready = false;
  let visible = false;
  let pending = null;
  let stroke = null;
  let flushTimer;
  let pointCount = 0;
  let strokeCount = 0;
  let color = 'black';
  let erasing = false;

  const activeBoard = () => Boolean(ctx && visible && ready && !pending && socket.connected && game?.phase === 'drawing');
  const boardHasSpace = () => pointCount < DRAWING_POINT_LIMIT && strokeCount < DRAWING_STROKE_LIMIT;

  function render() {
    if (!visible) return;
    const playing = game?.phase === 'drawing';
    const choosing = game?.phase === 'theme' && game.isGuide;
    const guessing = playing && !game.isGuide;
    const finished = game?.phase === 'finished';
    const canAct = socket.connected && ready && !pending;
    const canDraw = activeBoard();
    const message = !ctx ? 'Seu navegador não consegue exibir a área de desenho.'
      : canDraw && !boardHasSpace() ? 'A área de desenho está cheia. Você pode limpá-la para continuar.'
        : roundMessage(game, ready, socket.connected);
    if (status.textContent !== message) status.textContent = message;
    theme.hidden = !game?.theme;
    themeLabel.textContent = finished ? 'Tema da rodada' : 'Seu tema';
    themeValue.textContent = game?.theme ?? '';
    themeForm.hidden = !choosing;
    themeInput.disabled = themeForm.querySelector('button').disabled = !canAct;
    guessForm.hidden = !guessing;
    guessInput.disabled = guessForm.querySelector('button[type="submit"]').disabled = !canAct;
    surrender.disabled = !socket.connected || Boolean(pending);
    boards.hidden = !playing && !finished;
    peer.hidden = !finished;
    controls.hidden = !playing;
    restart.hidden = !finished;
    restart.disabled = !canAct;
    canvas.toggleAttribute('data-drawing', canDraw && boardHasSpace());
    size.disabled = eraser.disabled = !canDraw;
    eraser.setAttribute('aria-pressed', String(erasing));
    clear.disabled = !canDraw || (strokeCount === 0 && !stroke);
    for (const { button, value } of swatches) {
      button.disabled = !canDraw;
      button.setAttribute('aria-pressed', String(!erasing && value === color));
    }
  }

  function flushStroke() {
    clearTimeout(flushTimer);
    flushTimer = undefined;
    if (!stroke || (stroke.sent && stroke.points.length === 1) || !activeBoard() || !boardHasSpace()) return;
    const { color, size, points } = stroke;
    socket.emit('drawing:stroke', { id: game.id, color, size, points });
    stroke.points = [points.at(-1)];
    stroke.sent = true;
    pointCount += points.length;
    strokeCount += 1;
    render();
  }

  function discardStroke() {
    clearTimeout(flushTimer);
    flushTimer = undefined;
    stroke = null;
  }

  function finishStroke() {
    flushStroke();
    discardStroke();
  }

  canvas.addEventListener('pointerdown', event => {
    if (stroke || !event.isPrimary || event.button !== 0 || !activeBoard() || !boardHasSpace()) return;
    canvas.setPointerCapture(event.pointerId);
    stroke = {
      pointerId: event.pointerId, color: erasing ? 'eraser' : color, size: Number(size.value),
      points: [pointAt(canvas, event)], sent: false,
    };
    paintStroke(ctx, stroke);
    flushTimer = setTimeout(flushStroke, FLUSH_MS);
  });

  function addPoint(event) {
    if (!activeBoard() || !boardHasSpace() || pointCount + stroke.points.length >= DRAWING_POINT_LIMIT) return;
    const point = pointAt(canvas, event);
    const previous = stroke.points.at(-1);
    if (point[0] === previous[0] && point[1] === previous[1]) return;
    paintStroke(ctx, { color: stroke.color, size: stroke.size, points: [previous, point] });
    stroke.points.push(point);
    if (stroke.points.length >= DRAWING_BATCH_LIMIT) flushStroke();
    else if (!flushTimer) flushTimer = setTimeout(flushStroke, FLUSH_MS);
  }

  canvas.addEventListener('pointermove', event => {
    if (stroke?.pointerId !== event.pointerId) return;
    const samples = event.getCoalescedEvents?.();
    for (const sample of samples?.length ? samples : [event]) addPoint(sample);
  });
  canvas.addEventListener('pointerup', event => {
    if (stroke?.pointerId !== event.pointerId) return;
    addPoint(event);
    finishStroke();
  });
  function stopDrawing(event) {
    if (stroke?.pointerId === event.pointerId) finishStroke();
  }
  canvas.addEventListener('pointercancel', stopDrawing);
  canvas.addEventListener('lostpointercapture', stopDrawing);

  socket.on('drawing:state', snapshot => {
    if (!visible) return;
    const next = snapshot.game;
    if (next?.id !== game?.id) {
      themeInput.value = '';
      guessInput.value = '';
    } else if (next?.attemptsLeft !== game?.attemptsLeft) {
      guessInput.value = '';
    }
    if (next?.board || !snapshot.ready || next?.phase !== 'drawing') discardStroke();
    if (next?.board || !next) {
      const board = next?.board ?? [];
      paintBoard(ctx, board);
      pointCount = board.reduce((sum, segment) => sum + segment.points.length, 0);
      strokeCount = board.length;
    }
    if (next?.peerBoard) paintBoard(peerContext, next.peerBoard);
    game = next;
    ready = snapshot.ready;
    render();
  });
  socket.on('disconnect', () => {
    pending = null;
    ready = false;
    discardStroke();
    render();
  });

  function sendAction(action, payload = {}) {
    if (!game || pending || !socket.connected || (!ready && action !== 'surrender')) return;
    finishStroke();
    const command = { ...payload, id: game.id };
    pending = command;
    render();
    socket.timeout(4000).emit(`drawing:${action}`, command, (error, accepted) => {
      if (pending !== command) return;
      pending = null;
      if (error || !accepted) toast('O jogo não registrou a ação.');
      render();
    });
  }

  function readInput(field) {
    const value = field.value.trim();
    if (/[\p{L}\p{N}]/u.test(value)) return value;
    toast('Digite pelo menos uma letra ou número.');
    return null;
  }
  themeForm.addEventListener('submit', event => {
    event.preventDefault();
    const value = readInput(themeInput);
    if (value) sendAction('theme', { theme: value });
  });
  guessForm.addEventListener('submit', event => {
    event.preventDefault();
    if (game?.phase !== 'drawing' || game.isGuide) return;
    const guess = readInput(guessInput);
    if (guess) sendAction('guess', { guess, attempt: DRAWING_ATTEMPTS - game.attemptsLeft });
  });
  eraser.addEventListener('click', () => {
    erasing = !erasing;
    render();
  });
  clear.addEventListener('click', () => sendAction('clear'));
  surrender.addEventListener('click', () => sendAction('surrender'));
  restart.addEventListener('click', () => sendAction('restart'));

  return {
    finishStroke,
    setVisible(open) {
      if (visible === open) return;
      visible = open;
      if (!visible) {
        game = pending = null;
        ready = false;
        discardStroke();
      }
      render();
    },
  };
}
