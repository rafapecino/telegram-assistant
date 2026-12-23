// Lo que pasa en el cielo los días señalados: dibujos propios en un lienzo, animados a mano y sin librerías.
// Cada pieza es una función que recibe el estado inicial y devuelve otra que avanza y pinta un fotograma.

export type Stage = {
  width: number;
  height: number;
  /** Borde de la primera tarjeta: el suelo por el que se anda. null si no se ve. */
  ground: number | null;
  /** Borde inferior de la barra del ordenador, que tapa el cielo. En el móvil es transparente: 0. */
  ceiling: number;
  /** Tamaño de las figuras: más pequeñas en el móvil. */
  scale: number;
  isNight: boolean;
};
export type Painter = (context: CanvasRenderingContext2D, stage: Stage, seconds: number, time: number) => void;
type Context = CanvasRenderingContext2D;

const TAU = Math.PI * 2;
const between = (from: number, to: number) => from + Math.random() * (to - from);
const pick = <T,>(options: readonly T[]) => options[Math.floor(Math.random() * options.length)];
const clamp = (value: number, from: number, to: number) => Math.min(to, Math.max(from, value));
/** Tinta de las siluetas: oscura de día y clara de noche, para que se distingan del cielo. */
const ink = (stage: Stage) => stage.isNight ? '#93a8d9' : '#0d1f45';
/** Altura dentro de la franja de cielo que hay encima de la primera tarjeta: 0 arriba, 1 en el suelo. */
const inSky = (stage: Stage, part: number) => stage.ceiling + (clamp(stage.ground ?? 0, stage.ceiling + 135, stage.ceiling + 260) - stage.ceiling) * part;
/** Altura del sol y de la luna. En el móvil van arriba del todo, para no caer detrás del título. */
const celestialY = (stage: Stage) => stage.ceiling ? inSky(stage, .4) : 38;
/** Viento que va y viene sin repetirse a simple vista, entre -1 y 1. */
const wind = (time: number) => Math.sin(time * .21) * .5 + Math.sin(time * .53 + 1.3) * .3 + Math.sin(time * 1.1 + 4) * .2;

function at(context: Context, x: number, y: number, scale: number, angle: number, draw: () => void) {
  context.save();
  context.translate(x, y);
  context.rotate(angle);
  context.scale(scale, scale);
  draw();
  context.restore();
}

function line(context: Context, points: number[], width: number, color?: string) {
  context.beginPath();
  context.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) context.lineTo(points[i], points[i + 1]);
  context.lineWidth = width;
  if (color) context.strokeStyle = color;
  context.stroke();
}

function polygon(context: Context, points: number[], color?: string | CanvasGradient) {
  context.beginPath();
  for (let i = 0; i < points.length; i += 2) context.lineTo(points[i], points[i + 1]);
  context.closePath();
  if (color) context.fillStyle = color;
  context.fill();
}

function dot(context: Context, x: number, y: number, radius: number, color?: string | CanvasGradient) {
  context.beginPath();
  context.arc(x, y, Math.max(0, radius), 0, TAU);
  if (color) context.fillStyle = color;
  context.fill();
}

function oval(context: Context, x: number, y: number, radiusX: number, radiusY: number, angle = 0, color?: string) {
  context.beginPath();
  context.ellipse(x, y, radiusX, radiusY, angle, 0, TAU);
  if (color) context.fillStyle = color;
  context.fill();
}

function glow(context: Context, x: number, y: number, radius: number, rgb: string, alpha: number) {
  const light = context.createRadialGradient(x, y, 0, x, y, radius);
  light.addColorStop(0, `rgba(${rgb},${alpha})`);
  light.addColorStop(1, `rgba(${rgb},0)`);
  dot(context, x, y, radius, light);
}

/** Repite un recorrido: devuelve de 0 a 1 mientras cruza y null mientras descansa. */
function crossing(time: number, seconds: number, rest: number, delay = 1): number | null {
  const progress = ((time - delay) % (seconds + rest)) / seconds;
  return time > delay && progress <= 1 ? progress : null;
}

// ---------- Partículas ----------

function snow(): Painter {
  type Flake = {x: number; y: number; depth: number; phase: number};
  let flakes: Flake[] = [];
  const flake = (stage: Stage, y: number): Flake => ({x: between(-40, stage.width + 40), y, depth: Math.random() ** 1.6, phase: between(0, TAU)});
  return (context, stage, seconds, time) => {
    const amount = Math.round(clamp(stage.width * stage.height / 2200, 60, 260));
    while (flakes.length < amount) flakes.push(flake(stage, between(-20, stage.height)));
    context.fillStyle = context.strokeStyle = '#fff';
    context.lineCap = 'round';
    flakes = flakes.slice(0, amount).map((item) => {
      // Lo cercano cae más deprisa y nota más el viento: da la profundidad.
      item.y += (16 + item.depth * 46) * seconds;
      item.x += (wind(time) * (8 + item.depth * 38) + Math.sin(time * .9 + item.phase) * 9) * seconds;
      if (item.x < -40) item.x = stage.width + 40;
      if (item.x > stage.width + 40) item.x = -40;
      context.globalAlpha = .4 + item.depth * .55;
      if (item.depth > .72) crystal(context, item.x, item.y, 3.2 + item.depth * 2.6, time * .5 + item.phase);
      else dot(context, item.x, item.y, 1 + item.depth * 2.6);
      return item.y > stage.height + 10 ? flake(stage, -10) : item;
    });
    context.globalAlpha = 1;
  };
}

function crystal(context: Context, x: number, y: number, radius: number, angle: number) {
  context.lineWidth = 1.1;
  context.beginPath();
  for (let arm = 0; arm < 6; arm++) {
    const direction = angle + arm * TAU / 6, cos = Math.cos(direction), sin = Math.sin(direction);
    context.moveTo(x, y);
    context.lineTo(x + cos * radius, y + sin * radius);
    for (const side of [-.6, .6]) {
      context.moveTo(x + cos * radius * .6, y + sin * radius * .6);
      context.lineTo(x + cos * radius * .6 + Math.cos(direction + side) * radius * .4, y + sin * radius * .6 + Math.sin(direction + side) * radius * .4);
    }
  }
  context.stroke();
}

type Shape = (context: Context, color: string, time: number) => void;

const petal: Shape = (context, color) => {
  context.fillStyle = color;
  context.beginPath();
  context.moveTo(0, 7);
  context.bezierCurveTo(-8, 1, -5, -7, 0, -5);
  context.bezierCurveTo(5, -7, 8, 1, 0, 7);
  context.fill();
};
const paperStrip: Shape = (context, color) => { context.fillStyle = color; context.fillRect(-3, -5, 6, 10); };
const heart: Shape = (context, color) => {
  context.fillStyle = color;
  context.beginPath();
  context.moveTo(0, 9);
  context.bezierCurveTo(-15, -2, -8, -13, 0, -5);
  context.bezierCurveTo(8, -13, 15, -2, 0, 9);
  context.fill();
};
/** El monigote de papel que se cuelga de la espalda el 28 de diciembre. */
const paperDoll: Shape = (context, color) => {
  context.fillStyle = color;
  dot(context, 0, -13, 5.5);
  polygon(context, [-3, -9, 3, -9, 13, -7, 13, -2, 5, -2, 6, 5, 9, 15, 3, 15, 0, 7, -3, 15, -9, 15, -6, 5, -5, -2, -13, -2, -13, -7]);
  context.fillStyle = '#51617f';
  dot(context, -2, -14, .8);
  dot(context, 2, -14, .8);
};
const balloon: Shape = (context, color, time) => {
  context.strokeStyle = '#ffffffb0';
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(0, 15);
  context.quadraticCurveTo(Math.sin(time * 2) * 6, 26, 0, 38);
  context.stroke();
  oval(context, 0, 0, 12, 15, 0, color);
  polygon(context, [0, 14, -3, 18, 3, 18]);
  oval(context, -4, -6, 2.6, 4.5, .5, '#ffffff80');
};
const lantern: Shape = (context, color, time) => {
  glow(context, 0, 4, 30, '255,190,90', .4 + Math.sin(time * 5) * .08);
  polygon(context, [-8, -9, 8, -9, 6, 10, -6, 10], color);
  oval(context, 0, -9, 8, 3, 0, color);
  oval(context, 0, 9, 4, 3, 0, '#fff1b8');
};
const letterZ: Shape = (context, color) => {
  context.lineJoin = context.lineCap = 'round';
  line(context, [-6, -7, 6, -7, -6, 7, 6, 7], 3, color);
};

type DriftOptions = {colors: readonly string[]; count: number; speed: number; size?: [number, number]; hasFlip?: boolean};
/** En el móvil las tarjetas ocupan todo el ancho: lo que cae se queda en la franja de cielo que se ve. */
const skyFloor = (stage: Stage) => stage.width <= 850 && stage.ground ? stage.ground + 40 : stage.height;

/** Cosas que caen (velocidad positiva) o suben (negativa) meciéndose. */
function drift(shape: Shape, {colors, count, speed, size = [.7, 1.2], hasFlip = false}: DriftOptions): Painter {
  const create = (stage: Stage, y: number) => ({x: between(0, stage.width), y, size: between(...size), color: pick(colors), phase: between(0, TAU), pace: between(.7, 1.3)});
  let items: ReturnType<typeof create>[] = [];
  return (context, stage, seconds, time) => {
    const floor = skyFloor(stage), amount = Math.round(count * clamp(stage.width / 700, .6, 1.7));
    while (items.length < amount) items.push(create(stage, between(0, floor)));
    items = items.slice(0, amount).map((item) => {
      item.y += speed * item.pace * seconds;
      item.x += (wind(time) * 14 + Math.sin(time * item.pace + item.phase) * 16) * seconds;
      context.save();
      context.translate(item.x, item.y);
      context.rotate(Math.sin(time * item.pace * .9 + item.phase) * (hasFlip ? 1.1 : .18));
      // Girar sobre sí mismo como un papel: se estrecha hasta verse de canto.
      context.scale(item.size, item.size * (hasFlip ? Math.cos(time * 2.2 * item.pace + item.phase) : 1));
      shape(context, item.color, time + item.phase);
      context.restore();
      const isGone = speed > 0 ? item.y > floor + 50 : item.y < -60;
      return isGone ? create(stage, speed > 0 ? -40 : floor + 50) : item;
    });
  };
}

function stars(count: number): Painter {
  const points = Array.from({length: count}, () => ({x: Math.random(), y: Math.random() ** 1.5, size: between(.7, 1.9), phase: between(0, TAU)}));
  return (context, stage, _seconds, time) => {
    for (const {x, y, size, phase} of points) {
      context.globalAlpha = .35 + .6 * Math.abs(Math.sin(time * .8 + phase));
      dot(context, x * stage.width, y * stage.height * .8, size, '#fff6d8');
    }
    context.globalAlpha = 1;
  };
}

function fireworks(palette: readonly string[]): Painter {
  type Spark = {x: number; y: number; vx: number; vy: number; life: number; fade: number; color: string};
  let rockets: {x: number; y: number; apex: number; color: string}[] = [], sparks: Spark[] = [], wait = .4;
  const burst = (x: number, y: number, color: string, scale: number) => {
    const isRing = Math.random() < .35, amount = isRing ? 30 : 46, second = pick(palette);
    for (let i = 0; i < amount; i++) {
      const angle = i / amount * TAU, speed = (isRing ? 105 : between(25, 125)) * scale;
      sparks.push({x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 1, fade: between(.5, .85), color: i % 3 ? color : second});
    }
  };
  return (context, stage, seconds, time) => {
    const floor = stage.ground ?? stage.height;
    wait -= seconds;
    if (wait <= 0) {
      rockets.push({x: between(.12, .88) * stage.width, y: floor, apex: inSky(stage, between(.15, .6)), color: pick(palette)});
      wait = between(.7, 1.9);
    }
    context.lineCap = 'round';
    rockets = rockets.filter((rocket) => {
      rocket.y -= clamp((rocket.y - rocket.apex) * 2.4, 40, 420) * seconds;
      line(context, [rocket.x, rocket.y, rocket.x + Math.sin(time * 20) * 1.5, rocket.y + 14], 2, '#ffe9b0');
      if (rocket.y > rocket.apex + 4) return true;
      burst(rocket.x, rocket.y, rocket.color, stage.scale);
      return false;
    });
    context.globalCompositeOperation = 'lighter';
    sparks = sparks.filter((spark) => {
      const drag = Math.exp(-1.5 * seconds);
      spark.vx *= drag;
      spark.vy = spark.vy * drag + 34 * seconds;
      spark.x += spark.vx * seconds;
      spark.y += spark.vy * seconds;
      spark.life -= spark.fade * seconds;
      context.globalAlpha = Math.max(0, spark.life);
      line(context, [spark.x, spark.y, spark.x - spark.vx * .09, spark.y - spark.vy * .09], 2, spark.color);
      return spark.life > 0;
    });
    context.globalAlpha = 1;
    context.globalCompositeOperation = 'source-over';
  };
}

// ---------- Animales y personajes ----------

/** Pata de dos huesos. `bend` dobla la rodilla solo cuando la pata va hacia delante. */
function leg(context: Context, x: number, y: number, upper: number, lower: number, phase: number, swing: number, width: number) {
  const thigh = Math.sin(phase) * swing, bend = Math.max(0, Math.cos(phase)) * swing * 1.5;
  const kneeX = x + Math.sin(thigh) * upper, kneeY = y + Math.cos(thigh) * upper;
  line(context, [x, y, kneeX, kneeY], width);
  line(context, [kneeX, kneeY, kneeX + Math.sin(thigh - bend) * lower, kneeY + Math.cos(thigh - bend) * lower], width * .62);
}

/** Mira a la derecha; el origen está en el centro del cuerpo. */
function reindeer(context: Context, color: string, phase: number, hasRedNose: boolean) {
  context.fillStyle = context.strokeStyle = color;
  context.lineCap = context.lineJoin = 'round';
  leg(context, -9, 3, 7, 8, phase, .95, 3.2);
  leg(context, -7, 3, 7, 8, phase + .7, .95, 3.2);
  leg(context, 8, 3, 7, 8, phase + 2.6, .95, 2.8);
  leg(context, 10, 3, 7, 8, phase + 3.3, .95, 2.8);
  oval(context, 0, 0, 13, 5.6);
  oval(context, -8, -.5, 6, 6);
  polygon(context, [6, -4, 13, -15, 18, -12, 13, 3]);
  oval(context, 18.5, -14, 5.6, 2.9, .3);
  polygon(context, [13, -15, 9, -18, 14, -18]);
  polygon(context, [-13, -3, -17, -6, -13, 1]);
  line(context, [15, -16, 13, -22, 8, -26], 1.5);
  line(context, [13, -22, 15, -28], 1.4);
  line(context, [16, -16, 18, -22, 15, -25], 1.3);
  line(context, [18, -22, 21, -27], 1.3);
  if (!hasRedNose) return;
  glow(context, 24, -12.5, 9, '255,70,60', .75);
  dot(context, 24, -12.5, 2, '#ff4338');
}

function sleigh(context: Context, color: string, time: number) {
  context.fillStyle = context.strokeStyle = color;
  context.lineCap = context.lineJoin = 'round';
  context.beginPath();
  context.moveTo(-23, -12);
  context.quadraticCurveTo(-25, 6, -12, 8);
  context.lineTo(13, 8);
  context.quadraticCurveTo(22, 6, 21, -5);
  context.quadraticCurveTo(12, 2, 4, -3);
  context.quadraticCurveTo(-12, -4, -17, -15);
  context.fill();
  line(context, [-8, 8, -9, 14], 1.6);
  line(context, [10, 8, 11, 14], 1.6);
  context.beginPath();
  context.moveTo(-23, 14);
  context.lineTo(20, 14);
  context.quadraticCurveTo(29, 13, 27, 5);
  context.lineWidth = 2;
  context.stroke();
  // El saco detrás y Papá Noel saludando.
  oval(context, -13, -13, 9, 11, -.25);
  polygon(context, [-15, -22, -11, -22, -9, -27, -17, -27]);
  oval(context, 3, -9, 8, 9);
  dot(context, 5, -21, 5.2);
  polygon(context, [0, -23, 10, -25, 4, -32, -5, -29]);
  dot(context, -6, -28, 2.2);
  oval(context, 9, -17, 3.6, 4.6);
  line(context, [6, -13, 13, -17, 15, -24 + Math.sin(time * 7) * 3], 3.2);
}

function santa(): Painter {
  let dust: {x: number; y: number; life: number; size: number}[] = [];
  const team = 4, gap = 40;
  return (context, stage, seconds, time) => {
    const progress = crossing(time, 15, 9);
    const scale = stage.scale, length = (team * gap + 60) * scale;
    // Entra bajo, sube y vuelve a bajar, como si saltase por encima del panel.
    const path = (x: number) => inSky(stage, stage.ceiling ? .5 : .38) - Math.sin(clamp(x / stage.width, 0, 1) * Math.PI) * 14 * scale + Math.sin(x * .02) * 4;
    if (progress !== null) {
      const tail = -length + progress * (stage.width + length * 1.4), color = ink(stage);
      const place = (offset: number) => {
        const x = tail + offset * scale, y = path(x);
        return {x, y, angle: Math.atan2(path(x + 6) - y, 6)};
      };
      const sled = place(0);
      const head = place(gap * team + 14);
      line(context, [sled.x + 18 * scale, sled.y - 6 * scale, ...Array.from({length: team}, (_, i) => { const p = place(gap * (i + 1) + 14); return [p.x, p.y - 4 * scale]; }).flat(), head.x, head.y - 4 * scale], 1, color);
      for (let i = 0; i < team; i++) {
        const spot = place(gap * (i + 1) + 14);
        at(context, spot.x, spot.y + Math.sin(time * 9 + i) * 1.5, scale, spot.angle, () => reindeer(context, color, time * 9 + i * .8, i === team - 1));
      }
      at(context, sled.x, sled.y, scale, sled.angle, () => sleigh(context, color, time));
      if (dust.length < 90) dust.push({x: sled.x - 24 * scale, y: sled.y + between(4, 14) * scale, life: 1, size: between(.8, 2.2)});
    }
    dust = dust.filter((speck) => {
      speck.life -= seconds * .55;
      speck.y += 9 * seconds;
      context.globalAlpha = Math.max(0, speck.life) * (.6 + .4 * Math.sin(time * 14 + speck.x));
      dot(context, speck.x, speck.y, speck.size, '#ffd977');
      return speck.life > 0;
    });
    context.globalAlpha = 1;
  };
}

/** Con el origen en el suelo. Los camellos andan en ambladura: mueven a la vez las dos patas del mismo lado. */
function camelWithKing(context: Context, color: string, phase: number, robe: string) {
  context.fillStyle = context.strokeStyle = color;
  context.lineCap = context.lineJoin = 'round';
  leg(context, -11, -19, 9, 10, phase, .42, 3.4);
  leg(context, 10, -19, 9, 10, phase + .4, .42, 3.2);
  leg(context, -8, -19, 9, 10, phase + Math.PI, .42, 3.4);
  leg(context, 13, -19, 9, 10, phase + Math.PI + .4, .42, 3.2);
  oval(context, 1, -23, 16, 7);
  oval(context, 0, -29, 8, 7);
  context.beginPath();
  context.moveTo(12, -26);
  context.quadraticCurveTo(24, -20, 25, -36);
  context.lineWidth = 5;
  context.stroke();
  oval(context, 28, -38, 6, 3, .15);
  polygon(context, [23, -39, 22, -43, 26, -40]);
  line(context, [-15, -25, -18, -16], 1.6);
  polygon(context, [-7, -22, 9, -22, 6, -40, 1, -46, -4, -40], robe);
  context.fillStyle = context.strokeStyle = color;
  dot(context, 1.5, -47, 4);
  polygon(context, [-3.5, -50, 6.5, -50, 7.5, -57, 4, -53, 1.5, -58, -1, -53, -4.5, -57], '#ffcf4a');
  line(context, [2, -37, 11, -34], 2.4, robe);
  context.fillStyle = '#ffcf4a';
  context.fillRect(10, -38, 5, 5);
}

function threeKings(): Painter {
  return (context, stage, _seconds, time) => {
    const starX = stage.width * .8, starY = celestialY(stage);
    // La cola de la estrella, que es la que marca el camino.
    context.save();
    context.translate(starX, starY);
    context.rotate(-.42);
    const tail = context.createLinearGradient(0, 0, -130 * stage.scale, 0);
    tail.addColorStop(0, 'rgba(255,230,150,.75)');
    tail.addColorStop(1, 'rgba(255,230,150,0)');
    polygon(context, [0, -5, 0, 5, -130 * stage.scale, 1], tail);
    context.restore();
    glow(context, starX, starY, (30 + Math.sin(time * 2) * 4) * stage.scale, '255,226,140', .8);
    at(context, starX, starY, stage.scale, Math.sin(time * .6) * .12, () => {
      const points = Array.from({length: 16}, (_, i) => { const r = i % 2 ? 3 : i % 4 ? 8 : 15; return [Math.cos(i * TAU / 16) * r, Math.sin(i * TAU / 16) * r]; }).flat();
      polygon(context, points, '#fff3c4');
    });
    const progress = crossing(time, clamp(stage.width / 24, 18, 50), 4, .5);
    if (progress === null || stage.ground === null) return;
    const gap = 74 * stage.scale, x = -70 + progress * (stage.width + gap * 3 + 90);
    ['#b3273a', '#1f8a5b', '#7a49c9'].forEach((robe, i) =>
      at(context, x - gap * i, stage.ground! + 1, stage.scale, Math.sin(time * 2.4 + i) * .015, () => camelWithKing(context, ink(stage), time * 3 + i * 1.7, robe)));
  };
}

/** De noche, morado: tiene que verse contra el cielo negro y contra la luna. */
const spooky = (stage: Stage) => stage.isNight ? '#55468f' : '#150f2b';

function bats(count: number): Painter {
  const flock = Array.from({length: count}, () => ({lag: between(0, 2.6), x: between(-60, 60), y: between(-34, 34), size: between(.5, 1.15), pace: between(9, 14)}));
  return (context, stage, _seconds, time) => {
    context.fillStyle = spooky(stage);
    for (const bat of flock) {
      const moment = time * .33 - bat.lag * .2;
      const x = stage.width * (.5 + .56 * Math.sin(moment)) + bat.x, y = inSky(stage, .5 + .3 * Math.sin(moment * 2.3)) + bat.y;
      const flap = Math.sin(time * bat.pace + bat.lag * 9);
      at(context, x, y, bat.size * stage.scale, Math.cos(moment) * .15, () => {
        for (const side of [-1, 1]) {
          context.beginPath();
          context.moveTo(0, -3);
          context.quadraticCurveTo(side * 8, -8 - flap * 9, side * 20, -4 - flap * 11);
          context.quadraticCurveTo(side * 16, 0 - flap * 5, side * 14, 4 - flap * 6);
          context.quadraticCurveTo(side * 10, 0 - flap * 2, side * 7, 5 - flap * 2);
          context.quadraticCurveTo(side * 4, 2, 0, 5);
          context.fill();
        }
        oval(context, 0, 0, 2.8, 5);
        polygon(context, [-2.6, -3, -2.4, -8, 0, -4.5, 2.4, -8, 2.6, -3]);
      });
    }
  };
}

function moonDisc(context: Context, x: number, y: number, radius: number, color: string, craters: string) {
  glow(context, x, y, radius * 2.3, '255,224,160', .42);
  dot(context, x, y, radius, color);
  for (const [left, top, size] of [[-.35, -.2, .2], [.25, .3, .26], [.35, -.35, .13], [-.15, .5, .12]]) dot(context, x + left * radius, y + top * radius, size * radius, craters);
}

/**
 * La luna de esta noche con su fase (0 nueva, .5 llena; se lee en cada fotograma porque la escena puede durar días), que se añade a la escena que haya. La llena es más grande y sale
 * también de día, pálida.
 */
export function moon(readPhase: () => number, isFull: boolean): Painter {
  return (context, stage) => {
    if (!isFull && !stage.isNight) return;
    const x = stage.width * .64, y = celestialY(stage), radius = (isFull ? 30 : 21) * stage.scale;
    if (isFull) {
      context.globalAlpha = stage.isNight ? 1 : .6;
      moonDisc(context, x, y, radius, '#fff6dc', '#e6d9b4');
      context.globalAlpha = 1;
      return;
    }
    dot(context, x, y, radius, 'rgba(190,205,240,.1)');
    // Creciendo se ilumina por la derecha; menguando, por la izquierda: es el mismo dibujo en espejo.
    const phase = readPhase(), isWaning = phase > .5, terminator = Math.cos((isWaning ? 1 - phase : phase) * TAU) * radius;
    context.save();
    context.translate(x, y);
    context.scale(isWaning ? -1 : 1, 1);
    context.beginPath();
    context.arc(0, 0, radius, -Math.PI / 2, Math.PI / 2);
    context.ellipse(0, 0, Math.abs(terminator), radius, 0, Math.PI / 2, -Math.PI / 2, terminator > 0);
    context.clip();
    moonDisc(context, 0, 0, radius, '#fff6dc', '#e6d9b4');
    context.restore();
  };
}

/** Estrellas en una noche despejada; de día no pinta nada. */
export function nightStars(): Painter {
  const sky = stars(45);
  return (context, stage, seconds, time) => { if (stage.isNight) sky(context, stage, seconds, time); };
}

/** Un lobo sentado en el borde de la tarjeta que levanta la cabeza y aúlla. */
function howlingWolf(): Painter {
  return (context, stage, _seconds, time) => {
    if (stage.ground === null) return;
    const howl = clamp(Math.sin(time * .7) * 2.2, 0, 1), color = ink(stage);
    at(context, stage.width * .82, stage.ground + 1, stage.scale * 1.15, 0, () => {
      context.fillStyle = context.strokeStyle = color;
      context.lineCap = context.lineJoin = 'round';
      polygon(context, [13, 0, 15, -9, 9, -20, -2, -27, -9, -22, -7, -9, -9, 0, -5, 0, -2, -9, 3, 0]);
      context.beginPath();
      context.moveTo(12, -2);
      context.quadraticCurveTo(25, 2, 27, -8 + Math.sin(time * 1.4) * 2);
      context.lineWidth = 4.5;
      context.stroke();
      at(context, -5, -25, 1, howl * .85, () => {
        polygon(context, [6, 3, 5, -7, 2, -14, -1, -8, -8, -5, -16, -3, -15, 0, -6, 2, -3, 6]);
      });
      if (howl < 1) return;
      context.lineWidth = 1.3;
      for (let ring = 0; ring < 3; ring++) {
        const spread = (time * .8 + ring / 3) % 1;
        context.globalAlpha = .7 * (1 - spread);
        context.beginPath();
        context.arc(-15, -40, 4 + spread * 15, Math.PI * 1.05, Math.PI * 1.55);
        context.stroke();
      }
      context.globalAlpha = 1;
    });
  };
}

// ---------- El tiempo de ahora ----------

/** Velo gris: el cielo de fondo no cambia con el tiempo. */
function overcast(strength: number): Painter {
  return (context, stage) => {
    const veil = context.createLinearGradient(0, 0, 0, stage.height);
    veil.addColorStop(0, stage.isNight ? `rgba(38,46,66,${strength})` : `rgba(92,106,128,${strength})`);
    veil.addColorStop(1, stage.isNight ? `rgba(24,30,46,${strength * .6})` : `rgba(120,134,154,${strength * .7})`);
    context.fillStyle = veil;
    context.fillRect(0, 0, stage.width, stage.height);
  };
}

/** Bancos de nube o de niebla que pasan despacio. */
function mist(rgb: string, alpha: number): Painter {
  const banks = Array.from({length: 9}, (_, i) => ({x: i / 9, y: between(.05, .95), size: between(90, 190), pace: between(5, 13)}));
  return (context, stage, _seconds, time) => banks.forEach(({x, y, size, pace}) => {
    const span = stage.width + size * 4, left = (x * span + time * pace) % span - size * 2;
    context.save();
    context.translate(left, y * skyFloor(stage));
    context.scale(2, .42);
    glow(context, 0, 0, size, rgb, alpha);
    context.restore();
  });
}

/** Lluvia que salpica en el borde de la primera tarjeta. */
function rain(count: number, speed: number, length: number): Painter {
  const create = (stage: Stage, y: number) => ({x: between(-30, stage.width + 60), y, depth: between(.45, 1)});
  let drops: ReturnType<typeof create>[] = [], splashes: {x: number; life: number}[] = [];
  return (context, stage, seconds, time) => {
    const floor = skyFloor(stage), amount = Math.round(count * clamp(stage.width / 700, .6, 1.7)), slant = -.12 + wind(time) * .1;
    while (drops.length < amount) drops.push(create(stage, between(-40, floor)));
    context.lineCap = 'round';
    context.strokeStyle = '#d5e4ff';
    drops = drops.slice(0, amount).map((drop) => {
      const before = drop.y;
      drop.y += speed * drop.depth * seconds;
      drop.x += speed * drop.depth * slant * seconds;
      context.globalAlpha = .25 + drop.depth * .4;
      line(context, [drop.x, drop.y, drop.x - slant * length * drop.depth, drop.y - length * drop.depth], .7 + drop.depth * .8);
      if (stage.ground !== null && before < stage.ground && drop.y >= stage.ground && splashes.length < 40) splashes.push({x: drop.x, life: 1});
      return drop.y > floor + length ? create(stage, -length) : drop;
    });
    splashes = splashes.filter((splash) => {
      splash.life -= seconds * 3.6;
      if (stage.ground === null || splash.life <= 0) return false;
      const spread = (1 - splash.life) * 7;
      context.globalAlpha = splash.life * .8;
      for (const side of [-1, 1]) dot(context, splash.x + side * spread, stage.ground - 2 - Math.sin(splash.life * Math.PI) * 5, 1, '#eaf2ff');
      return true;
    });
    context.globalAlpha = 1;
  };
}

/** Un rayo cada 7 a 13 segundos. Un solo destello suave: los parpadeos rápidos pueden provocar crisis fotosensibles. */
function lightning(): Painter {
  let wait = 2.5, life = 0, bolt: number[] = [];
  return (context, stage, seconds) => {
    wait -= seconds;
    if (wait <= 0) {
      let x = between(.35, .92) * stage.width;
      const end = inSky(stage, 1), top = stage.ceiling;
      bolt = [];
      for (let step = 0; step <= 8; step++) {
        bolt.push(x, top + (end - top) * step / 8);
        x += between(-15, 15);
      }
      wait = between(7, 13);
      life = 1;
    }
    if (life <= 0) return;
    life -= seconds * 1.7;
    const light = Math.max(0, life);
    context.fillStyle = `rgba(215,226,255,${(light * .2).toFixed(3)})`;
    context.fillRect(0, 0, stage.width, stage.height);
    context.lineJoin = context.lineCap = 'round';
    context.globalAlpha = light;
    line(context, bolt, 5, 'rgba(170,195,255,.45)');
    line(context, bolt, 1.8, '#ffffff');
    line(context, [bolt[6], bolt[7], bolt[6] + 14, bolt[7] + 16, bolt[6] + 11, bolt[7] + 30], 1.1);
    context.globalAlpha = 1;
  };
}

// ---------- Citas con el cielo ----------

/** Estrellas fugaces: salen todas de la misma zona del cielo, como en una lluvia de verdad. */
function shootingStars(): Painter {
  let meteors: {x: number; y: number; angle: number; speed: number; life: number; size: number}[] = [], wait = .6;
  return (context, stage, seconds) => {
    wait -= seconds;
    if (wait <= 0) {
      const angle = between(.35, .75);
      meteors.push({x: between(-.05, .75) * stage.width, y: stage.ceiling + between(-10, 45), angle, speed: between(230, 420) * stage.scale, life: 1, size: between(1, 2.3)});
      wait = between(.7, 2.6);
    }
    context.lineCap = 'round';
    meteors = meteors.filter((meteor) => {
      meteor.x += Math.cos(meteor.angle) * meteor.speed * seconds;
      meteor.y += Math.sin(meteor.angle) * meteor.speed * seconds;
      meteor.life -= seconds * 1.05;
      if (meteor.life <= 0) return false;
      const length = meteor.speed * .27, tailX = meteor.x - Math.cos(meteor.angle) * length, tailY = meteor.y - Math.sin(meteor.angle) * length;
      const trail = context.createLinearGradient(meteor.x, meteor.y, tailX, tailY);
      trail.addColorStop(0, `rgba(255,255,255,${Math.min(1, meteor.life * 2).toFixed(3)})`);
      trail.addColorStop(1, 'rgba(160,200,255,0)');
      context.beginPath();
      context.moveTo(meteor.x, meteor.y);
      context.lineTo(tailX, tailY);
      context.lineWidth = meteor.size;
      context.strokeStyle = trail;
      context.stroke();
      glow(context, meteor.x, meteor.y, meteor.size * 5, '220,235,255', meteor.life * .8);
      return true;
    });
  };
}

/** Dos hogueras de San Juan y alguien que las salta. */
function bonfires(): Painter {
  type Flame = {x: number; y: number; life: number; size: number; isEmber: boolean};
  let flames: Flame[] = [];
  return (context, stage, seconds, time) => {
    if (stage.ground === null) return;
    const ground = stage.ground, size = stage.scale, fires = [.34, .82].map((part) => part * stage.width);
    for (const x of fires) {
      glow(context, x, ground - 14 * size, (62 + Math.sin(time * 9 + x) * 5) * size, '255,140,40', .5);
      if (flames.length < 130) flames.push({x: x + between(-11, 11) * size, y: ground - 4, life: 1, size: between(5, 10) * size, isEmber: Math.random() < .16});
      context.lineCap = 'round';
      for (const side of [-1, 1]) line(context, [x - side * 15 * size, ground, x + side * 9 * size, ground - 9 * size], 4 * size, '#5b3521');
    }
    context.globalCompositeOperation = 'lighter';
    flames = flames.filter((flame) => {
      flame.life -= seconds * (flame.isEmber ? .5 : 1.25);
      if (flame.life <= 0) return false;
      flame.y -= (flame.isEmber ? 46 : 38) * size * seconds;
      flame.x += (wind(time) * 10 + Math.sin(time * 8 + flame.size) * 8) * seconds;
      context.globalAlpha = flame.life * (flame.isEmber ? 1 : .55);
      dot(context, flame.x, flame.y, flame.isEmber ? 1.2 : flame.size * flame.life, flame.isEmber ? '#ffd27a' : flame.life > .6 ? '#ffb12e' : '#f2541b');
      return true;
    });
    context.globalAlpha = 1;
    context.globalCompositeOperation = 'source-over';
    const progress = crossing(time, 6, 3, 1.5);
    if (progress === null) return;
    const x = -20 + progress * (stage.width + 40);
    // En el aire solo al pasar por encima de cada hoguera.
    const lift = Math.max(...fires.map((fire) => Math.cos(clamp((x - fire) / (46 * size), -1, 1) * Math.PI / 2)));
    at(context, x, ground - lift * 34 * size, size, lift * .12, () => {
      context.fillStyle = context.strokeStyle = ink(stage);
      context.lineCap = context.lineJoin = 'round';
      const stride = lift > .05 ? .95 : Math.sin(time * 12) * .8;
      line(context, [0, -14, Math.sin(stride) * 13, -14 + Math.cos(stride) * 13], 3.2);
      line(context, [0, -14, -Math.sin(stride) * 13, -14 + Math.cos(stride) * 13], 3.2);
      line(context, [0, -14, 2, -26], 5);
      line(context, [2, -25, 10, -24 - lift * 10], 2.6);
      line(context, [2, -25, -7, -21 - lift * 12], 2.6);
      dot(context, 3, -32, 3.8);
    });
  };
}

/** El eclipse visto desde Madrid, acelerado: la luna entra por arriba a la derecha y sale por abajo a la izquierda. */
function eclipse(): Painter {
  // Posición de la luna respecto al sol, en radios del sol, al empezar, en el máximo y al acabar (calculado con PyEphem).
  const path = [[.91, -1.83], [.3, .09], [-.45, 2.01]];
  return (context, stage, _seconds, time) => {
    const progress = (time % 26) / 26, x = stage.width * .64, y = celestialY(stage), radius = 27 * stage.scale;
    const half = progress < .5 ? 0 : 1, part = progress * 2 - half;
    const moonX = path[half][0] + (path[half + 1][0] - path[half][0]) * part, moonY = path[half][1] + (path[half + 1][1] - path[half][1]) * part;
    const covered = clamp(1 - Math.hypot(moonX, moonY) / 2.05, 0, 1);
    context.fillStyle = `rgba(8,14,38,${(covered * .72).toFixed(3)})`;
    context.fillRect(0, 0, stage.width, stage.height);
    glow(context, x, y, radius * 2.8, '255,206,110', .65 - covered * .25);
    context.save();
    context.beginPath();
    context.arc(x, y, radius, 0, TAU);
    context.clip();
    dot(context, x, y, radius, '#ffe07a');
    dot(context, x + moonX * radius, y + moonY * radius, radius * 1.074, '#1a2550');
    context.restore();
  };
}

// ---------- Estaciones ----------

/** Hierba y flores que brotan del borde de la tarjeta. */
function meadow(): Painter {
  const plants = Array.from({length: 70}, (_, i) => ({x: (i + Math.random()) / 70, height: between(10, 27), phase: between(0, TAU), color: i % 3 ? null : pick(['#ff9dc0', '#ffe07a', '#ffffff', '#c7a6ff', '#ff8a7a'])}));
  return (context, stage, _seconds, time) => {
    if (stage.ground === null) return;
    context.lineCap = 'round';
    for (const {x, height, phase, color} of plants) {
      const grown = clamp((time - x * 2.5) / 3, 0, 1), top = height * (color ? 1.15 : .75) * grown * stage.scale;
      const left = x * stage.width, tip = left + (wind(time + x * 3) * 5 + Math.sin(time * 1.6 + phase) * 2) * grown;
      context.beginPath();
      context.moveTo(left, stage.ground + 2);
      context.quadraticCurveTo(left, stage.ground - top * .6, tip, stage.ground - top);
      context.lineWidth = 2;
      context.strokeStyle = color ? '#3f9d58' : '#5cbd6c';
      context.stroke();
      if (!color) continue;
      const size = 3.1 * grown * stage.scale;
      for (let i = 0; i < 5; i++) dot(context, tip + Math.cos(phase + i * TAU / 5) * size, stage.ground - top + Math.sin(phase + i * TAU / 5) * size, size * .8, color);
      dot(context, tip, stage.ground - top, size * .7, '#f7b731');
    }
  };
}

function sun(context: Context, stage: Stage, time: number) {
  const x = stage.width * .8, y = celestialY(stage), radius = 21 * stage.scale;
  glow(context, x, y, radius * 3.4, '255,214,110', .5);
  context.fillStyle = '#ffd34d';
  for (let ray = 0; ray < 12; ray++) at(context, x, y, stage.scale, time * .12 + ray * TAU / 12, () => polygon(context, [25, -4, 25, 4, 35 + Math.sin(time * 2 + ray * 2) * 3, 0]));
  dot(context, x, y, radius, '#ffdf6b');
}

/** Sol, mar en el borde de la tarjeta y un velero. */
function seaside(): Painter {
  return (context, stage, _seconds, time) => {
    if (!stage.isNight) sun(context, stage, time);
    if (stage.ground === null) return;
    const level = stage.ground - 9 * stage.scale;
    const swell = (x: number, row: number) => level + row * 5 * stage.scale + Math.sin(x * .035 + time * (1.1 + row * .4) + row * 2) * 3.2;
    const wave = (row: number, rgb: string) => {
      // Se desvanece hacia abajo: a los lados de la tarjeta no puede acabar en un corte.
      const water = context.createLinearGradient(0, level, 0, stage.ground! + 46);
      water.addColorStop(.2, `rgb(${rgb})`);
      water.addColorStop(1, `rgba(${rgb},0)`);
      context.beginPath();
      context.moveTo(0, stage.ground! + 46);
      for (let x = 0; x <= stage.width + 12; x += 12) context.lineTo(x, swell(x, row));
      context.lineTo(stage.width + 12, stage.ground! + 46);
      context.fillStyle = water;
      context.fill();
    };
    wave(0, stage.isNight ? '40,92,140' : '87,195,221');
    const boatX = (time * 13) % (stage.width + 120) - 60;
    at(context, boatX, swell(boatX, 0) + 1, stage.scale, (swell(boatX + 8, 0) - swell(boatX - 8, 0)) / 16, () => {
      polygon(context, [-17, -5, 19, -5, 12, 5, -12, 5], '#c4452f');
      line(context, [0, -5, 0, -40], 1.8, '#6b4a2f');
      polygon(context, [2, -39, 2, -9, 19, -9], '#ffffff');
      polygon(context, [-2, -34, -2, -9, -13, -9], '#ffe3c2');
    });
    wave(1, stage.isNight ? '27,66,112' : '47,159,198');
  };
}

const leaf: Shape = (context, color) => {
  context.fillStyle = color;
  // Hoja de arce, media silueta y su reflejo.
  const half = [0, -13, 3, -8, 7, -10, 6, -4, 13, -4, 9, 1, 11, 4, 4, 5, 1, 8], mirrored: number[] = [];
  for (let i = half.length - 2; i > 0; i -= 2) mirrored.push(-half[i], half[i + 1]);
  polygon(context, [...half, ...mirrored]);
  line(context, [0, 7, 1, 14], 1.4, color);
};

/** Cortinas de luz que ondulan. */
function aurora(): Painter {
  return (context, stage, _seconds, time) => {
    const strength = stage.isNight ? .5 : .24, bottom = inSky(stage, 1.05);
    ['90,240,180', '90,190,255', '180,120,255'].forEach((rgb, row) => {
      for (let x = -10; x < stage.width + 10; x += 4) {
        const base = bottom * (.62 + row * .1) + Math.sin(x * .011 + time * .35 + row * 1.7) * 24 + Math.sin(x * .027 - time * .5) * 9;
        const height = 62 + Math.sin(x * .045 + time * .9 + row) * 26, light = strength * (.55 + .45 * Math.sin(x * .02 + time * .45 + row * 2));
        const curtain = context.createLinearGradient(0, base - height, 0, base);
        curtain.addColorStop(0, `rgba(${rgb},0)`);
        curtain.addColorStop(.8, `rgba(${rgb},${light.toFixed(3)})`);
        curtain.addColorStop(1, `rgba(${rgb},0)`);
        context.fillStyle = curtain;
        context.fillRect(x, base - height, 4, height);
      }
    });
  };
}

function witchAndMoon(): Painter {
  return (context, stage, _seconds, time) => {
    const radius = 34 * stage.scale, moonX = stage.width * .72, moonY = celestialY(stage);
    moonDisc(context, moonX, moonY, radius, '#ffe6a6', '#f0cd80');
    const progress = crossing(time, 11, 5);
    if (progress === null) return;
    const x = -60 + progress * (stage.width + 120);
    at(context, x, moonY + Math.sin(time * 1.6) * 6, stage.scale * 1.05, Math.sin(time * 1.1) * .08 - .06, () => {
      context.fillStyle = context.strokeStyle = spooky(stage);
      context.lineCap = 'round';
      line(context, [-20, 8, 30, 3], 2.2);
      polygon(context, [-18, 4, -40, 3 + Math.sin(time * 12), -37, 9, -41, 15, -18, 12], '#8a5a24');
      context.fillStyle = spooky(stage);
      polygon(context, [-9, 8, 8, 7, 9, -8, 3, -13, -3, -9]);
      polygon(context, [0, -11, -12, -4, -26, -7 + Math.sin(time * 6) * 4, -22, 2 + Math.sin(time * 6 + 1) * 3, -8, 6]);
      dot(context, 7, -15, 4.6);
      polygon(context, [10, -16, 15, -13, 10, -12.5]);
      polygon(context, [-3, -18, 17, -19, 9, -21, 2, -36, 0, -21]);
      line(context, [6, -6, 16, 3], 2.6);
      line(context, [4, 6, 10, 14, 15, 13], 2.8);
    });
  };
}

/** Pájaros en V: dos trazos que baten. */
function birds(count: number, isDark = false): Painter {
  return (context, stage, _seconds, time) => {
    const progress = crossing(time, 17, 5);
    if (progress === null) return;
    context.lineCap = context.lineJoin = 'round';
    context.strokeStyle = context.fillStyle = isDark ? ink(stage) : '#ffffff';
    const gap = 25 * stage.scale, leadX = -30 + progress * (stage.width + gap * count);
    const leadY = inSky(stage, .36) + Math.sin(progress * 5) * 12;
    for (let i = 0; i < count; i++) {
      const row = Math.ceil(i / 2), side = i % 2 ? -1 : 1, flap = Math.sin(time * 6.5 - row * .7);
      at(context, leadX - row * gap, leadY + side * row * 9 * stage.scale + Math.sin(time + i) * 2, stage.scale, -.05, () => {
        for (const wing of [-1, 1]) {
          context.beginPath();
          context.moveTo(2, 0);
          context.quadraticCurveTo(-1 + wing * 3, -5 - flap * 7, -5 + wing * 6, -3 - flap * 12);
          context.quadraticCurveTo(-6 + wing * 2, -1 - flap * 4, -4, 1);
          context.fill();
        }
        oval(context, 0, 0, 7, 2.5);
        polygon(context, [-5, 0, -12, -2.5, -12, 2.5]);
      });
    }
  };
}

function butterflies(count: number): Painter {
  const all = Array.from({length: count}, (_, i) => ({phase: i * 2.1, color: ['#ff9f43', '#ff7eb6', '#ffd35c', '#a98bff'][i % 4], size: between(.8, 1.3)}));
  return (context, stage, _seconds, time) => {
    for (const {phase, color, size} of all) {
      const moment = time * .22 + phase, x = stage.width * (.5 + .46 * Math.sin(moment)), y = inSky(stage, .45 + .3 * Math.sin(moment * 2.7 + phase));
      const open = .25 + .75 * Math.abs(Math.sin(time * 7 + phase));
      at(context, x, y, size * stage.scale, .35 * Math.cos(moment * 2), () => {
        for (const side of [-1, 1]) {
          oval(context, side * 7 * open, -4, 7 * open, 7, side * .5, color);
          oval(context, side * 5 * open, 5, 5 * open, 5, 0, color);
          dot(context, side * 8 * open, -5, 2 * open, '#ffffffb0');
        }
        oval(context, 0, 0, 1.4, 7, 0, '#2b2140');
      });
    }
  };
}

function paperPlanes(): Painter {
  const route = (stage: Stage, progress: number, lane: number) => {
    // Un rizo a mitad de camino.
    const loop = clamp((progress - .42) / .2, 0, 1) * TAU, radius = 24 * stage.scale;
    return {x: -40 + progress * (stage.width + 80) + Math.sin(loop) * radius, y: inSky(stage, .45) + lane * 30 + Math.sin(progress * 9) * 9 - (1 - Math.cos(loop)) * radius};
  };
  return (context, stage, _seconds, time) => [0, 1].forEach((lane) => {
    const progress = crossing(time, 13, 4, 1 + lane * 4);
    if (progress === null) return;
    const now = route(stage, progress, lane), next = route(stage, progress + .002, lane);
    for (let i = 1; i < 26; i++) {
      const past = route(stage, progress - i * .009, lane);
      context.globalAlpha = .75 * (1 - i / 26);
      dot(context, past.x, past.y, 1.3, '#fff');
    }
    context.globalAlpha = 1;
    at(context, now.x, now.y, stage.scale, Math.atan2(next.y - now.y, next.x - now.x), () => {
      polygon(context, [18, 0, -14, -11, -7, 0], '#ffffff');
      polygon(context, [18, 0, -7, 0, -14, 9], '#c9d6ee');
      polygon(context, [18, 0, -7, 0, -9, 5], '#93a8cc');
    });
  });
}

/** Cinco aviones en cuña que pintan la bandera con el humo. */
function flypast(): Painter {
  return (context, stage, _seconds, time) => {
    const progress = crossing(time, 10, 5);
    if (progress === null) return;
    const scale = stage.scale, trail = 330 * scale, lead = progress * (stage.width + trail + 120), middle = inSky(stage, .4);
    ['#e3202f', '#ffc928', '#ffc928', '#ffc928', '#e3202f'].forEach((color, i) => {
      const offset = i - 2, x = lead - Math.abs(offset) * 17 * scale, y = middle + offset * 11 * scale;
      const smoke = context.createLinearGradient(x - trail, 0, x, 0);
      smoke.addColorStop(0, `${color}00`);
      smoke.addColorStop(.55, `${color}b0`);
      smoke.addColorStop(1, color);
      context.beginPath();
      context.moveTo(x - 14 * scale, y);
      // Se ensancha y ondula al alejarse del avión.
      for (let step = 1; step <= 14; step++) context.lineTo(x - 14 * scale - step * trail / 14, y - (2 + step * .3) * scale + Math.sin(step * .8 - time * 2) * step * .22);
      for (let step = 14; step >= 1; step--) context.lineTo(x - 14 * scale - step * trail / 14, y + (2 + step * .3) * scale + Math.sin(step * .8 - time * 2) * step * .22);
      context.fillStyle = smoke;
      context.fill();
      at(context, x, y, scale, 0, () => {
        polygon(context, [15, 0, 6, -2.5, -1, -9, -5, -9, -3, -2.5, -11, -2, -14, -6, -16, -6, -14, 0, -16, 6, -14, 6, -11, 2, -3, 2.5, -5, 9, -1, 9, 6, 2.5], '#f4f7ff');
      });
    });
  };
}

/** Banderines y farolillos de verbena colgados de lado a lado. */
function verbena(): Painter {
  const colors = ['#ffcf4a', '#ff6b6b', '#4fd1a5', '#ff9ecb', '#7fb6ff'];
  return (context, stage, _seconds, time) => {
    const spans = Math.max(2, Math.round(stage.width / 260)), width = stage.width / spans;
    for (let span = 0; span < spans; span++) {
      const sag = 40 + Math.sin(time * .9 + span) * 5, point = (t: number) => ({x: (span + t) * width, y: stage.ceiling + 6 + 4 * sag * t * (1 - t)});
      context.beginPath();
      for (let i = 0; i <= 20; i++) context.lineTo(point(i / 20).x, point(i / 20).y);
      context.lineWidth = 1.4;
      context.strokeStyle = '#ffffffb0';
      context.stroke();
      for (let i = 1; i < 12; i++) {
        const {x, y} = point(i / 12), color = colors[(i + span) % colors.length];
        at(context, x, y, 1, Math.sin(time * 1.7 + i * .6) * .16, () => {
          if (i % 4) return polygon(context, [-8, 0, 8, 0, 0, 17], color);
          glow(context, 0, 13, 26, '255,214,120', stage.isNight ? .6 : .3);
          oval(context, 0, 13, 9, 11, 0, color);
          context.fillStyle = '#00000022';
          for (const stripe of [-5, 0, 5]) context.fillRect(stripe - .6, 3, 1.2, 20);
        });
      }
    }
  };
}

// [posición, ancho, alto, forma] de cada edificio. De izquierda a derecha: torres KIO, Pirulí, Telefónica, Puerta de Alcalá y las Cuatro Torres.
function skyline(): Painter {
  const windows = Array.from({length: 46}, () => ({x: between(2, 338), y: between(4, 40), phase: between(0, TAU)}));
  const roofs: [number, number, number][] = [[0, 24, 14], [56, 26, 19], [84, 18, 27], [126, 20, 16], [146, 22, 23], [214, 22, 17], [234, 20, 26], [322, 20, 18]];
  return (context, stage, _seconds, time) => {
    if (stage.ground === null) return;
    const size = stage.scale * 1.05, count = Math.ceil(stage.width / (342 * size));
    context.save();
    context.translate(0, stage.ground + 2);
    context.scale(size, size);
    for (let copy = 0; copy < count; copy++) {
      context.save();
      context.translate(copy * 342, 0);
      context.globalAlpha = stage.isNight ? .9 : .62;
      context.fillStyle = context.strokeStyle = stage.isNight ? '#263a6d' : '#0a1736';
      for (const [x, width, height] of roofs) context.fillRect(x, -height, width, height);
      polygon(context, [26, 0, 38, 0, 43, -40, 31, -40]);
      polygon(context, [66, 0, 54, 0, 47, -40, 59, -40]);
      line(context, [76, 0, 76, -58], 2.4);
      oval(context, 76, -41, 7, 4);
      line(context, [76, -58, 76, -70], 1);
      context.fillRect(104, -34, 22, 34);
      context.fillRect(109, -43, 12, 10);
      polygon(context, [111, -43, 119, -43, 115, -54]);
      // Puerta de Alcalá, con sus cinco huecos.
      context.beginPath();
      context.rect(168, -20, 46, 20);
      context.rect(182, -26, 18, 6);
      for (const [x, width, height] of [[171, 5, 9], [179, 6, 13], [188, 7, 15], [198, 6, 13], [207, 5, 9]]) {
        context.moveTo(x + width, 0);
        context.lineTo(x, 0);
        context.lineTo(x, -height + width / 2);
        context.arc(x + width / 2, -height + width / 2, width / 2, Math.PI, 0);
        context.closePath();
      }
      context.fill('evenodd');
      context.fillRect(256, -62, 12, 62);
      polygon(context, [272, 0, 285, 0, 285, -70, 278, -66, 272, -58]);
      polygon(context, [289, 0, 302, 0, 299, -66, 291, -66]);
      context.fillRect(306, -60, 13, 60);
      for (const {x, y, phase} of windows) {
        context.globalAlpha = .25 + .6 * Math.max(0, Math.sin(time * .5 + phase));
        context.fillStyle = '#ffdf8a';
        if (roofs.some(([left, width, height]) => x > left + 1 && x < left + width - 3 && y < height - 3) || (x > 257 && x < 265)) context.fillRect(x, -y, 1.6, 2);
      }
      context.restore();
    }
    context.restore();
  };
}

const PARTY = ['#ffcf4a', '#ff5d8f', '#5fd3ff', '#8be08b', '#b794ff'];

/** Las piezas de cada escena, de atrás hacia delante. */
export const SCENES = {
  navidad: () => [snow(), santa()],
  inocentes: () => [drift(paperDoll, {colors: ['#ffffffd9', '#f3f6ffd9'], count: 9, speed: 26, size: [.8, 1.3]}), drift(paperStrip, {colors: ['#ffffffc0'], count: 12, speed: 34, size: [.5, .8], hasFlip: true})],
  nochevieja: () => [fireworks(['#ffd35c', '#ff6b8f', '#7fd8ff', '#b99bff', '#8cf0b4']), skyline()],
  'ano-nuevo': () => [fireworks(['#ffe08a', '#ffffff', '#ffb84d']), drift(paperStrip, {colors: ['#ffd35c', '#ffffff', '#ffb84d'], count: 34, speed: 42, size: [.5, 1], hasFlip: true})],
  reyes: () => [stars(60), threeKings()],
  corazones: () => [drift(heart, {colors: ['#ff5d7e', '#ff8fab', '#ffc2d1', '#e8315b'], count: 20, speed: -30, size: [.5, 1.5]})],
  aviones: () => [paperPlanes()],
  siesta: () => [drift(letterZ, {colors: ['#ffffffd0'], count: 11, speed: -20, size: [.6, 1.4]})],
  madre: () => [drift(petal, {colors: ['#ffc2d9', '#ff9dc0', '#ffe3ee'], count: 26, speed: 26, size: [.7, 1.3], hasFlip: true}), butterflies(4)],
  madrid: () => [stars(30), skyline(), birds(5)],
  verbena: () => [verbena(), drift(paperStrip, {colors: PARTY, count: 18, speed: 30, size: [.5, .9], hasFlip: true})],
  'fiesta-nacional': () => [flypast()],
  halloween: () => [witchAndMoon(), bats(11)],
  farolillos: () => [drift(lantern, {colors: ['#ffb765', '#ffa24a', '#ffcb85'], count: 15, speed: -13, size: [.6, 1.2]})],
  palomas: () => [birds(7)],
  primavera: () => [drift(petal, {colors: ['#ffd3e2', '#ffb3cf', '#ffffff'], count: 20, speed: 24, size: [.6, 1.1], hasFlip: true}), meadow(), butterflies(3)],
  verano: () => [stars(20), seaside(), birds(3)],
  otono: () => [birds(7, true), drift(leaf, {colors: ['#e2622b', '#f0a02f', '#c23b22', '#d98a2b', '#8f4a24'], count: 24, speed: 30, size: [.6, 1.2], hasFlip: true})],
  invierno: () => [aurora(), snow()],
  'luna-llena': () => [stars(50), howlingWolf()],
  'estrellas-fugaces': () => [stars(70), shootingStars()],
  hogueras: () => [stars(30), bonfires()],
  eclipse: () => [eclipse()],
  nublado: () => [overcast(.35), mist('235,240,250', .2)],
  niebla: () => [overcast(.3), mist('235,240,248', .38)],
  llovizna: () => [overcast(.4), rain(60, 380, 9)],
  lluvia: () => [overcast(.55), rain(130, 620, 17)],
  tormenta: () => [overcast(.75), lightning(), rain(170, 760, 21)],
  nevada: () => [overcast(.35), snow()],
  cumpleanos: () => [drift(balloon, {colors: PARTY, count: 10, speed: -34, size: [.8, 1.4]}), drift(paperStrip, {colors: PARTY, count: 26, speed: 36, size: [.5, .9], hasFlip: true})],
} satisfies Record<string, () => Painter[]>;
export type SceneName = keyof typeof SCENES;
