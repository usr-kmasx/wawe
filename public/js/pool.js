import {
  BALL_RADIUS, CUE_PULL_DISTANCE, CUE_STRIKE_MS, EIGHT_BALL, FRAME_MS, MOST_BALLS,
  POCKET_RADIUS, POCKETS, POOL_HEIGHT, POOL_WIDTH,
} from './pool-table.js';
import { aimPreview, pullCue, rollBall, rollFrame, rotateBallVector } from './pool-geometry.js';

const RAIL = 24;
const WIDTH = POOL_WIDTH + 2 * RAIL;
const HEIGHT = POOL_HEIGHT + 2 * RAIL;
const SCALE = 2;
const CUE_GAP = BALL_RADIUS + 4;
const CUE_LENGTH = 154;
const COLORS = ['#ebba35', '#2869bf', '#d94343', '#8339a4', '#e47a26', '#26936b', '#a13652'];
const MODES = {
  [EIGHT_BALL]: 'Bola 8',
  [MOST_BALLS]: 'Encaçapa mais',
};

function circle(ctx, x, y, radius, color) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function paintFelt(ctx) {
  const wood = ctx.createLinearGradient(0, -RAIL, 0, POOL_HEIGHT + RAIL);
  wood.addColorStop(0, '#714431');
  wood.addColorStop(0.1, '#40251b');
  wood.addColorStop(0.9, '#2d1d17');
  wood.addColorStop(1, '#5a3526');
  ctx.fillStyle = wood;
  ctx.fillRect(-RAIL, -RAIL, WIDTH, HEIGHT);
  ctx.fillStyle = '#10473b';
  ctx.fillRect(-9, -9, POOL_WIDTH + 18, POOL_HEIGHT + 18);
  const felt = ctx.createRadialGradient(POOL_WIDTH / 2, POOL_HEIGHT / 2, 40, POOL_WIDTH / 2, POOL_HEIGHT / 2, 465);
  felt.addColorStop(0, '#28775b');
  felt.addColorStop(1, '#16523e');
  ctx.fillStyle = felt;
  ctx.fillRect(0, 0, POOL_WIDTH, POOL_HEIGHT);

  ctx.strokeStyle = '#c5ddbd32';
  ctx.beginPath();
  ctx.moveTo(POOL_WIDTH / 4, 0);
  ctx.lineTo(POOL_WIDTH / 4, POOL_HEIGHT);
  ctx.stroke();
  circle(ctx, POOL_WIDTH * 0.71, POOL_HEIGHT / 2, 2.5, '#bdd9ad77');
  for (const [x, y] of POCKETS) {
    circle(ctx, x, y, POCKET_RADIUS + 2, '#2e251f');
    circle(ctx, x, y, POCKET_RADIUS, '#101616');
  }

  for (let i = 1; i < 8; i += 1) {
    if (i === 4) continue;
    for (const y of [-16, POOL_HEIGHT + 16]) circle(ctx, POOL_WIDTH * i / 8, y, 2, '#d1a97c');
  }
  for (let i = 1; i < 4; i += 1) {
    for (const x of [-16, POOL_WIDTH + 16]) circle(ctx, x, POOL_HEIGHT * i / 4, 2, '#d1a97c');
  }
}

function paintStripe(ctx, x, y, color, axis) {
  const radiusSquared = BALL_RADIUS ** 2;
  const step = 0.75;
  ctx.beginPath();
  for (let row = -BALL_RADIUS; row < BALL_RADIUS; row += step) {
    const sy = row + step / 2;
    let start = null;
    for (let column = -BALL_RADIUS; column <= BALL_RADIUS; column += step) {
      const sx = column + step / 2;
      const depthSquared = radiusSquared - sx * sx - sy * sy;
      const latitude = sx * axis[0] + sy * axis[1] + Math.sqrt(Math.max(0, depthSquared)) * axis[2];
      const inStripe = depthSquared > 0 && Math.abs(latitude) < BALL_RADIUS * 0.57;
      if (inStripe && start === null) start = column;
      if (!inStripe && start !== null) {
        ctx.rect(x + start, y + row, column - start, step);
        start = null;
      }
    }
  }
  ctx.fillStyle = color;
  ctx.fill();
}

function paintBall(ctx, [x, y], number, orientation) {
  const striped = number > 8;
  const color = number === 8 ? '#16181c' : COLORS[(number - 1) % 8];
  circle(ctx, x + 1.4, y + 2, BALL_RADIUS + 0.7, '#0a251b80');
  circle(ctx, x, y, BALL_RADIUS, !number || striped ? '#fbf3dc' : color);
  ctx.save();
  ctx.clip();
  const up = rotateBallVector(orientation, [0, 1, 0]);
  if (striped) {
    paintStripe(ctx, x, y, color, up);
  }

  const front = rotateBallVector(orientation, [0, 0, 1]);
  const right = rotateBallVector(orientation, [1, 0, 0]);
  const side = front[2] < 0 ? -1 : 1;
  const inset = BALL_RADIUS * 0.87 * side;
  ctx.save();
  ctx.globalAlpha = Math.min(1, Math.abs(front[2]) * 5);
  ctx.transform(side * right[0], side * right[1], up[0], up[1], x + inset * front[0], y + inset * front[1]);
  if (number) {
    circle(ctx, 0, 0, 4.7, '#fcf5e0');
    ctx.fillStyle = '#1e2323';
    ctx.font = 'bold 6.7px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(number, 0, 0.25);
  } else {
    circle(ctx, 0, 0, 1.65, '#b8584d');
  }
  ctx.restore();

  const shine = ctx.createRadialGradient(x - 3, y - 4, 0.7, x - 1, y - 1, BALL_RADIUS + 1);
  shine.addColorStop(0, '#ffffff78');
  shine.addColorStop(0.38, '#ffffff12');
  shine.addColorStop(1, '#00000066');
  circle(ctx, x, y, BALL_RADIUS, shine);
  ctx.restore();
}

function paintAim(ctx, balls, angle, mode, role) {
  const [x, y] = balls[0];
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const { contact, target } = aimPreview(balls, angle, mode, role);
  if (Math.hypot(contact[0] - x, contact[1] - y) > BALL_RADIUS) {
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = '#f1ffe1b3';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x + BALL_RADIUS * dx, y + BALL_RADIUS * dy);
    ctx.lineTo(...contact);
    ctx.stroke();
    ctx.setLineDash([]);
    circle(ctx, ...contact, 2.7, '#e5f3cceb');
  }
  return target;
}

function paintTarget(ctx, { from, to }) {
  const [endX, endY] = to;
  const direction = Math.atan2(endY - from[1], endX - from[0]);
  ctx.beginPath();
  ctx.moveTo(...from);
  ctx.lineTo(endX, endY);
  for (const wing of [-0.52, 0.52]) {
    ctx.moveTo(endX - 8 * Math.cos(direction + wing), endY - 8 * Math.sin(direction + wing));
    ctx.lineTo(endX, endY);
  }
  ctx.strokeStyle = '#14231de6';
  ctx.lineWidth = 4.8;
  ctx.stroke();
  ctx.strokeStyle = '#fae19a';
  ctx.lineWidth = 2.4;
  ctx.stroke();
}

function paintCue(ctx, [x, y], angle, pull) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  const tip = -(CUE_GAP + pull);
  const end = tip - CUE_LENGTH;
  const cue = ctx.createLinearGradient(end, 0, tip, 0);
  cue.addColorStop(0, '#573126');
  cue.addColorStop(0.34, '#774333');
  cue.addColorStop(0.37, '#e5b778');
  cue.addColorStop(1, '#f7d7a2');
  ctx.fillStyle = cue;
  ctx.shadowColor = '#101915a0';
  ctx.shadowBlur = 3;
  ctx.shadowOffsetY = 2;
  ctx.beginPath();
  ctx.moveTo(tip, -2.2);
  ctx.lineTo(end, -4.6);
  ctx.lineTo(end, 4.6);
  ctx.lineTo(tip, 2.2);
  ctx.closePath();
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = '#dae5dc';
  ctx.fillRect(tip - 7, -2.2, 7, 4.4);
  ctx.fillStyle = '#5499b1';
  ctx.fillRect(tip - 2.6, -2.2, 2.6, 4.4);
  ctx.restore();
}

export function setupPool(stage, socket, role, toast) {
  const get = id => stage.querySelector(`#pool-${id}`);
  const canvas = get('table');
  const ctx = canvas.getContext('2d');
  const background = document.createElement('canvas');
  canvas.width = background.width = WIDTH * SCALE;
  canvas.height = background.height = HEIGHT * SCALE;
  const felt = background.getContext('2d');
  felt?.setTransform(SCALE, 0, 0, SCALE, RAIL * SCALE, RAIL * SCALE);
  if (felt) paintFelt(felt);

  const switchMode = get('switch-mode');
  const modeLabel = get('mode');
  const playerLabel = get('player-label');
  const opponentLabel = get('opponent-label');
  const score = get('score');
  const opponentScore = get('opponent-score');
  const status = get('status');
  const angleSlider = get('angle');
  const power = get('power');
  const powerValue = get('power-value');
  const shoot = get('shoot');
  const restart = get('restart');
  const rules = get('rules');
  switchMode.hidden = role !== 'host';

  let game = null;
  let mode = EIGHT_BALL;
  let ready = false;
  let visible = false;
  let animation = null;
  let frame = 0;
  let angle = 0;
  let drag = null;
  let pending = null;

  function render() {
    cancelAnimationFrame(frame);
    if (!visible) return;

    const elapsed = animation ? performance.now() - animation.start : 0;
    const index = Math.max(0, (elapsed - CUE_STRIKE_MS) / FRAME_MS);
    const moving = animation && index < animation.frames.length - 1;
    if (!moving) animation = null;
    const aiming = Boolean(ready && game?.yourTurn && !moving && !pending && socket.connected && ctx);
    const points = mode === MOST_BALLS;
    const nextMode = points ? EIGHT_BALL : MOST_BALLS;
    switchMode.disabled = !socket.connected;
    switchMode.textContent = `Mudar para ${MODES[nextMode]}`;
    if (modeLabel.textContent !== MODES[mode]) modeLabel.textContent = MODES[mode];
    playerLabel.textContent = points ? 'Você' : role === 'host' ? 'Você · Lisas' : 'Você · Listradas';
    opponentLabel.textContent = points ? 'Adversário' : role === 'host' ? 'Adversário · Listradas' : 'Adversário · Lisas';
    rules.textContent = points ? 'Cada bola colorida vale um ponto. Vence quem somar mais ao esvaziar a mesa.'
      : 'Encaçape todas as suas bolas antes da 8. Encaçapar a 8 antes da hora dá a vitória ao adversário.';
    if (!moving) {
      score.textContent = game ? (points ? game.score : `${7 - game.remaining}/7`) : '—';
      opponentScore.textContent = game ? (points ? game.opponentScore : `${7 - game.opponentRemaining}/7`) : '—';
    }
    const message = !ctx ? 'A mesa não pode ser exibida neste navegador.'
      : moving ? 'Tacada em andamento…'
        : game?.result ? (game.result === 'won' ? 'Você ganhou!' : 'O adversário ganhou.')
          : !ready ? 'Aguardando o outro jogador abrir a sinuca…'
            : `${game?.scratch ? 'A branca caiu. ' : ''}${game?.yourTurn ? 'Sua vez de tacar.' : 'Vez do adversário.'}`;
    if (status.textContent !== message) status.textContent = message;
    shoot.disabled = angleSlider.disabled = power.disabled = !aiming;
    powerValue.value = `${drag?.preview ? Math.round(drag.preview.power * 100) : power.value}%`;
    canvas.toggleAttribute('data-aiming', aiming);
    canvas.toggleAttribute('data-pulling', aiming && drag?.grip != null);
    restart.hidden = moving || !game?.result;
    restart.disabled = !ready || !socket.connected;

    if (ctx) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(background, 0, 0);
      ctx.setTransform(SCALE, 0, 0, SCALE, RAIL * SCALE, RAIL * SCALE);
      if (moving) {
        const sample = Math.floor(index);
        const previous = animation.frames[sample];
        const next = animation.frames[sample + 1];
        const fraction = index % 1;
        if (elapsed < CUE_STRIKE_MS) {
          const stroke = (Math.max(0, elapsed) / CUE_STRIKE_MS) ** 2;
          const pull = animation.power * CUE_PULL_DISTANCE * (1 - stroke) + (BALL_RADIUS - CUE_GAP) * stroke;
          paintCue(ctx, previous[0], animation.angle, pull);
        }
        previous.forEach((ball, number) => {
          if (!ball) return;
          const target = next[number] ?? ball;
          const dx = (target[0] - ball[0]) * fraction;
          const dy = (target[1] - ball[1]) * fraction;
          const orientation = rollBall(animation.rotations[sample][number], dx, dy);
          paintBall(ctx, [ball[0] + dx, ball[1] + dy], number, orientation);
        });
      } else if (game) {
        let target = null;
        if (aiming) {
          target = paintAim(ctx, game.balls, angle, mode, role);
          paintCue(ctx, game.balls[0], angle, (drag?.preview?.power ?? 0) * CUE_PULL_DISTANCE);
        } else if (pending?.id === game.id && pending.step === game.step) {
          paintCue(ctx, game.balls[0], pending.angle, pending.power * CUE_PULL_DISTANCE);
        }
        game.balls.forEach((ball, number) => { if (ball) paintBall(ctx, ball, number, game.rotations[number]); });
        if (target) paintTarget(ctx, target);
      }
    }
    if (moving) frame = requestAnimationFrame(render);
  }

  socket.on('pool:state', snapshot => {
    if (!visible) return;
    if (snapshot.game?.id !== game?.id) setAngle(0);
    if (!snapshot.ready || snapshot.game?.id !== game?.id || snapshot.game?.step !== game?.step) drag = null;
    game = snapshot.game;
    mode = snapshot.mode;
    ready = snapshot.ready;
    const motion = game?.motion;
    animation = null;
    if (motion) {
      const rotations = [motion.startRotations];
      for (let index = 1; index < motion.frames.length; index += 1) {
        rotations.push(rollFrame(motion.frames[index - 1], motion.frames[index], rotations[index - 1]));
      }
      animation = { ...motion, start: performance.now() - motion.elapsed, rotations };
    }
    render();
  });
  socket.on('disconnect', () => {
    ready = false;
    drag = null;
    pending = null;
    render();
  });

  function canvasPoint(event) {
    const bounds = canvas.getBoundingClientRect();
    return [(event.clientX - bounds.left) * WIDTH / bounds.width - RAIL,
      (event.clientY - bounds.top) * HEIGHT / bounds.height - RAIL];
  }

  function setAngle(value) {
    angle = value;
    angleSlider.value = angle * 180 / Math.PI;
  }

  function updateDrag(event) {
    const [x, y] = canvasPoint(event);
    if (drag.grip !== null) {
      drag.preview = pullCue(drag.angle, drag.grip, x - drag.x, y - drag.y);
      setAngle(drag.preview.angle);
    } else {
      const [whiteX, whiteY] = game.balls[0];
      if (Math.hypot(x - whiteX, y - whiteY) >= BALL_RADIUS) setAngle(Math.atan2(y - whiteY, x - whiteX));
    }
  }

  canvas.addEventListener('pointerdown', event => {
    if (shoot.disabled || drag || !event.isPrimary || event.button !== 0) return;
    const [x, y] = canvasPoint(event);
    const dx = x - game.balls[0][0];
    const dy = y - game.balls[0][1];
    const along = -(dx * Math.cos(angle) + dy * Math.sin(angle));
    const across = dy * Math.cos(angle) - dx * Math.sin(angle);
    const hitWidth = Math.max(14, (event.pointerType === 'touch' ? 13 : 7) * WIDTH / canvas.clientWidth);
    let grip = null;
    if (Math.hypot(dx, dy) <= hitWidth) grip = 0;
    else if (along >= CUE_GAP && along <= CUE_GAP + CUE_LENGTH && Math.abs(across) <= hitWidth) grip = along;
    drag = { pointerId: event.pointerId, x, y, angle, grip, preview: null };
    canvas.setPointerCapture(event.pointerId);
    updateDrag(event);
    render();
  });
  canvas.addEventListener('pointermove', event => {
    if (drag?.pointerId !== event.pointerId || shoot.disabled) return;
    updateDrag(event);
    render();
  });
  canvas.addEventListener('pointerup', event => {
    if (drag?.pointerId !== event.pointerId) return;
    if (!shoot.disabled) updateDrag(event);
    const strength = drag.preview?.power;
    drag = null;
    if (strength && !shoot.disabled) {
      power.value = Math.round(strength * 100);
      sendShot(strength);
    } else {
      render();
    }
  });
  function cancelDrag(event) {
    if (drag?.pointerId !== event.pointerId) return;
    drag = null;
    render();
  }
  canvas.addEventListener('pointercancel', cancelDrag);
  canvas.addEventListener('lostpointercapture', cancelDrag);
  angleSlider.addEventListener('input', () => {
    setAngle(angleSlider.valueAsNumber * Math.PI / 180);
    render();
  });
  power.addEventListener('input', render);

  function sendShot(strength) {
    if (shoot.disabled || !socket.connected) return;
    const shot = { id: game.id, step: game.step, angle, power: strength };
    pending = shot;
    render();
    socket.timeout(4000).emit('pool:play', shot, (error, accepted) => {
      if (pending !== shot) return;
      pending = null;
      if (visible && socket.connected && (error || !accepted)) toast('A tacada não foi registrada.');
      render();
    });
  }

  shoot.addEventListener('click', () => sendShot(power.valueAsNumber / 100));
  restart.addEventListener('click', () => {
    if (!restart.disabled && game?.result && socket.connected) socket.emit('pool:restart', game.id);
  });
  switchMode.addEventListener('click', () => {
    if (role === 'host' && socket.connected) socket.emit('pool:mode', mode === MOST_BALLS ? EIGHT_BALL : MOST_BALLS);
  });

  return {
    setVisible(open) {
      visible = open;
      if (!visible) {
        game = animation = null;
        drag = pending = null;
        ready = false;
      }
      render();
    },
  };
}
