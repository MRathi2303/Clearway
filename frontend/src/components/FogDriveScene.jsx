import { useEffect, useRef, useState } from 'react';
import { motion, useInView, useReducedMotion } from 'motion/react';
import './FogDriveScene.css';

function createCloudTile(width, height, alphaScale = 1) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d');
  if (!g) return c;

  const puffs = [
    [0.1, 0.56, 0.18, 0.36 * alphaScale],
    [0.27, 0.5, 0.21, 0.3 * alphaScale],
    [0.46, 0.6, 0.2, 0.38 * alphaScale],
    [0.65, 0.52, 0.22, 0.32 * alphaScale],
    [0.85, 0.58, 0.18, 0.35 * alphaScale],
  ];

  for (const [fx, fy, fr, a] of puffs) {
    const cy = fy * height;
    const rx = fr * width * 1.48;
    const ry = fr * height * 1.18;
    for (const shift of [-1, 0, 1]) {
      const cx = (fx + shift) * width;
      g.save();
      g.translate(cx, cy);
      g.scale(1, ry / rx);
      const grad = g.createRadialGradient(0, 0, rx * 0.06, 0, 0, rx);
      grad.addColorStop(0, `rgba(225, 236, 235, ${a})`);
      grad.addColorStop(0.55, `rgba(190, 210, 209, ${a * 0.55})`);
      grad.addColorStop(1, 'rgba(190, 210, 209, 0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(0, 0, rx, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  }

  g.globalCompositeOperation = 'destination-in';
  const vMask = g.createLinearGradient(0, 0, 0, height);
  vMask.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vMask.addColorStop(0.22, 'rgba(0, 0, 0, 1)');
  vMask.addColorStop(0.8, 'rgba(0, 0, 0, 1)');
  vMask.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = vMask;
  g.fillRect(0, 0, width, height);
  g.globalCompositeOperation = 'source-over';
  return c;
}

function createLampGlowSprite(size = 200) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;

  const half = size / 2;
  const grad = g.createRadialGradient(half, half, 4, half, half, half);
  grad.addColorStop(0, 'rgba(255, 245, 204, 0.72)');
  grad.addColorStop(0.22, 'rgba(253, 224, 130, 0.36)');
  grad.addColorStop(0.55, 'rgba(226, 212, 165, 0.1)');
  grad.addColorStop(1, 'rgba(226, 212, 165, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

function initMotes(count) {
  const motes = [];
  for (let i = 0; i < count; i++) {
    motes.push({
      x: (i * 0.6180339887) % 1,
      y: ((i * 0.3819660113) % 0.76) + 0.12,
      r: 1.1 + (i % 4) * 0.6,
      speed: 0.75 + (i % 5) * 0.25,
      alpha: 0.32 + (i % 3) * 0.18,
    });
  }
  return motes;
}

function drawDenseFogBackdrop(ctx, W, horizonY) {
  // Milky winter dawn whiteout sky — far sky is already muted slate-mist, lower horizon turns opaque haze
  const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
  sky.addColorStop(0, '#192d32');
  sky.addColorStop(0.42, '#3d585d');
  sky.addColorStop(0.82, '#7d9897');
  sky.addColorStop(1, '#b6c9c7');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, horizonY + 2);

  // Barely visible ghostly horizon silhouette obscured by fog
  ctx.fillStyle = 'rgba(42, 65, 69, 0.18)';
  ctx.beginPath();
  ctx.moveTo(0, horizonY);
  for (let x = 0; x <= W + 40; x += 40) {
    const h = Math.sin(x * 0.011) * 10 + Math.cos(x * 0.029) * 6 + 14;
    ctx.lineTo(x, horizonY - h);
  }
  ctx.lineTo(W + 40, horizonY);
  ctx.closePath();
  ctx.fill();
}

function drawMistyLamps(ctx, W, horizonY, groundY, scrollDist, glowSprite) {
  const spacing = Math.max(300, W * 0.44);
  const lampTravel = scrollDist * 0.45;
  const startIdx = Math.floor(lampTravel / spacing) - 1;
  const lampTopY = horizonY * 0.24;
  const glowR = Math.min(130, horizonY * 0.75);

  for (let i = startIdx; i < startIdx + 5; i++) {
    const sx = i * spacing - lampTravel + W * 0.16;
    if (sx < -glowR || sx > W + glowR) continue;

    // Fade overhead lights out heavily as they vanish rightwards into the whiteout wall
    const fogFade = Math.max(0.08, 1 - Math.max(0, sx - W * 0.25) / (W * 0.75));

    ctx.strokeStyle = `rgba(38, 60, 64, ${0.38 * fogFade})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(sx, horizonY - 2);
    ctx.lineTo(sx, lampTopY);
    ctx.lineTo(sx + 16, lampTopY + 3);
    ctx.stroke();

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.56 * fogFade;
    ctx.drawImage(glowSprite, sx + 16 - glowR, lampTopY + 3 - glowR, glowR * 2, glowR * 2);

    const reflGrad = ctx.createLinearGradient(0, groundY - 2, 0, groundY + 40);
    reflGrad.addColorStop(0, `rgba(253, 224, 130, ${0.14 * fogFade})`);
    reflGrad.addColorStop(1, 'rgba(253, 224, 130, 0)');
    ctx.fillStyle = reflGrad;
    ctx.fillRect(sx + 6, groundY - 2, 20, 42);
    ctx.restore();
  }
}

function drawWetFogRoad(ctx, W, H, horizonY, scrollDist, frontBumperX) {
  const roadH = H - horizonY;
  const road = ctx.createLinearGradient(0, horizonY, 0, H);
  road.addColorStop(0, '#5f7a7b');
  road.addColorStop(0.22, '#1f353b');
  road.addColorStop(0.6, '#122227');
  road.addColorStop(1, '#091418');
  ctx.fillStyle = road;
  ctx.fillRect(0, horizonY, W, roadH);

  // Dashed lane markings & amber cat-eyes quickly swallowed by dense fog ahead
  const dashCycle = 92;
  const offset = scrollDist % dashCycle;
  const laneY = horizonY + roadH * 0.42;

  for (let x = -dashCycle; x < W + dashCycle; x += dashCycle) {
    const dx = x - offset;
    const aheadDist = dx - frontBumperX;
    const fogAtten = aheadDist > 20 ? Math.max(0.05, 1 - aheadDist / 260) : 0.85;

    ctx.fillStyle = `rgba(220, 232, 230, ${0.28 * fogAtten})`;
    ctx.fillRect(dx, laneY, 38, 2.5);

    const studX = dx - 16;
    const beamCatch =
      aheadDist > -10 && aheadDist < 220 ? Math.max(0.18, 1 - aheadDist / 220) : 0.08;
    ctx.fillStyle = `rgba(251, 191, 36, ${beamCatch})`;
    ctx.fillRect(studX, laneY - 0.5, 4, 3.2);
  }
}

function drawAlloyWheel(ctx, wx, wy, r, angle) {
  ctx.save();
  ctx.translate(wx, wy);

  const tireGrad = ctx.createRadialGradient(0, 0, r * 0.55, 0, 0, r);
  tireGrad.addColorStop(0, '#131d20');
  tireGrad.addColorStop(0.75, '#091012');
  tireGrad.addColorStop(1, '#1a2a2e');
  ctx.fillStyle = tireGrad;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();

  const rimR = r * 0.66;
  ctx.fillStyle = '#070f12';
  ctx.beginPath();
  ctx.arc(0, 0, rimR, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, 0, rimR * 0.54, -0.5, 0.5);
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = '#b91c1c';
  ctx.stroke();

  ctx.rotate(angle);
  ctx.strokeStyle = '#9eb4b8';
  ctx.lineWidth = Math.max(1.5, r * 0.09);
  ctx.lineCap = 'round';
  for (let s = 0; s < 5; s++) {
    const a = (s * Math.PI * 2) / 5;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * rimR * 0.22, Math.sin(a) * rimR * 0.22);
    ctx.lineTo(Math.cos(a + 0.14) * rimR * 0.88, Math.sin(a + 0.14) * rimR * 0.88);
    ctx.moveTo(Math.cos(a) * rimR * 0.22, Math.sin(a) * rimR * 0.22);
    ctx.lineTo(Math.cos(a - 0.14) * rimR * 0.88, Math.sin(a - 0.14) * rimR * 0.88);
    ctx.stroke();
  }

  ctx.strokeStyle = '#b8cbce';
  ctx.lineWidth = Math.max(1.4, r * 0.07);
  ctx.beginPath();
  ctx.arc(0, 0, rimR * 0.92, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#dce8e7';
  ctx.beginPath();
  ctx.arc(0, 0, rimR * 0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawMetallicCar(ctx, startX, groundY, scale, wheelAngle, heaveY, hazardOn) {
  ctx.save();
  ctx.translate(startX, groundY);
  ctx.scale(scale, scale);

  const shadow = ctx.createRadialGradient(136, 0, 18, 136, 0, 146);
  shadow.addColorStop(0, 'rgba(2, 7, 9, 0.88)');
  shadow.addColorStop(0.75, 'rgba(2, 7, 9, 0.5)');
  shadow.addColorStop(1, 'rgba(2, 7, 9, 0)');
  ctx.fillStyle = shadow;
  ctx.beginPath();
  ctx.ellipse(136, 0, 146, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(0, heaveY);

  ctx.fillStyle = '#03090b';
  for (const wx of [58, 218]) {
    ctx.beginPath();
    ctx.arc(wx, -21, 27, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
  }

  const bodyGrad = ctx.createLinearGradient(0, -82, 0, -14);
  bodyGrad.addColorStop(0, '#5a7e85');
  bodyGrad.addColorStop(0.18, '#305158');
  bodyGrad.addColorStop(0.45, '#193339');
  bodyGrad.addColorStop(0.78, '#102429');
  bodyGrad.addColorStop(1, '#091518');

  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(14, -22);
  ctx.lineTo(10, -40);
  ctx.quadraticCurveTo(10, -52, 22, -56);
  ctx.lineTo(54, -73);
  ctx.quadraticCurveTo(86, -83, 132, -83);
  ctx.quadraticCurveTo(164, -83, 198, -56);
  ctx.lineTo(254, -49);
  ctx.quadraticCurveTo(271, -46, 272, -31);
  ctx.lineTo(270, -19);
  ctx.lineTo(244, -17);
  ctx.arc(218, -21, 26.5, 0.16, Math.PI - 0.16, true);
  ctx.lineTo(84, -17);
  ctx.arc(58, -21, 26.5, 0.16, Math.PI - 0.16, true);
  ctx.lineTo(18, -18);
  ctx.closePath();
  ctx.fill();

  const crestGrad = ctx.createLinearGradient(16, 0, 268, 0);
  crestGrad.addColorStop(0, 'rgba(218, 232, 231, 0.25)');
  crestGrad.addColorStop(0.45, 'rgba(238, 246, 245, 0.62)');
  crestGrad.addColorStop(1, 'rgba(254, 240, 138, 0.42)');
  ctx.strokeStyle = crestGrad;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(22, -53);
  ctx.quadraticCurveTo(132, -52, 262, -45);
  ctx.stroke();

  const glassGrad = ctx.createLinearGradient(72, -80, 196, -54);
  glassGrad.addColorStop(0, '#071418');
  glassGrad.addColorStop(0.55, '#123138');
  glassGrad.addColorStop(1, '#08181c');
  ctx.fillStyle = glassGrad;
  ctx.beginPath();
  ctx.moveTo(42, -54);
  ctx.lineTo(66, -72);
  ctx.quadraticCurveTo(118, -79, 158, -77);
  ctx.lineTo(192, -54);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#0d2227';
  ctx.fillRect(114, -77, 6, 23);
  ctx.beginPath();
  ctx.moveTo(60, -70);
  ctx.lineTo(67, -70);
  ctx.lineTo(56, -54);
  ctx.lineTo(48, -54);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#25444b';
  ctx.beginPath();
  ctx.roundRect(166, -55, 13, 7, 3);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(256, -42);
  ctx.lineTo(270, -39);
  ctx.lineTo(266, -34);
  ctx.lineTo(253, -36);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#fde047';
  ctx.beginPath();
  ctx.arc(266, -26, 3.4, 0, Math.PI * 2);
  ctx.fill();

  // Pulsing amber highway-fog hazard lamps (front side + rear corner)
  if (hazardOn) {
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(250, -39, 2.5, 0, Math.PI * 2);
    ctx.arc(172, -51.5, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.roundRect(10.5, -51, 9, 4.8, 2);
  ctx.fill();
  ctx.fillStyle = '#fecaca';
  ctx.fillRect(11.5, -50, 5.5, 2.2);

  ctx.restore();

  drawAlloyWheel(ctx, 58, -21, 21.5, wheelAngle);
  drawAlloyWheel(ctx, 218, -21, 21.5, wheelAngle);
  ctx.restore();
}

function drawHeavyFogAndGlare(
  ctx,
  state,
  W,
  H,
  horizonY,
  carX,
  scale,
  groundY,
  heaveY,
  tSec,
  scrollDist,
  hazardOn,
) {
  const headX = carX + 269 * scale;
  const headY = groundY + (-38 + heaveY) * scale;
  const fogLampX = carX + 266 * scale;
  const fogLampY = groundY + (-26 + heaveY) * scale;
  const tailX = carX + 12 * scale;
  const tailY = groundY + (-48 + heaveY) * scale;

  // Shorter visibility reach in thick fog: glare hits a milky wall ~220-290px ahead
  const beamReach = Math.min(W - headX + 20, Math.max(175, W * 0.36));
  const beamEndX = headX + beamReach;

  // 1. Dense approaching fog wall obscuring distant road on the right (Beer-Lambert whiteout)
  const whiteout = ctx.createLinearGradient(carX + 60 * scale, 0, W, 0);
  whiteout.addColorStop(0, 'rgba(182, 202, 200, 0)');
  whiteout.addColorStop(0.45, 'rgba(188, 208, 206, 0.52)');
  whiteout.addColorStop(0.78, 'rgba(196, 214, 212, 0.84)');
  whiteout.addColorStop(1, 'rgba(204, 220, 218, 0.94)');
  ctx.fillStyle = whiteout;
  ctx.fillRect(carX, 0, W - carX, H);

  // 2. Heavy rear red fog-beacon glow + blinking hazard flash reflection in swirling mist
  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  const tailBloom = ctx.createRadialGradient(tailX, tailY, 2, tailX - 24, tailY, 96);
  tailBloom.addColorStop(0, 'rgba(248, 113, 113, 0.82)');
  tailBloom.addColorStop(0.32, 'rgba(220, 38, 38, 0.42)');
  tailBloom.addColorStop(1, 'rgba(220, 38, 38, 0)');
  ctx.fillStyle = tailBloom;
  ctx.beginPath();
  ctx.arc(tailX - 18, tailY, 96, 0, Math.PI * 2);
  ctx.fill();

  const tailRoad = ctx.createRadialGradient(tailX, groundY + 4, 2, tailX - 18, groundY + 4, 68);
  tailRoad.addColorStop(0, 'rgba(239, 68, 68, 0.38)');
  tailRoad.addColorStop(1, 'rgba(239, 68, 68, 0)');
  ctx.fillStyle = tailRoad;
  ctx.beginPath();
  ctx.ellipse(tailX - 16, groundY + 4, 68, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  if (hazardOn) {
    const hazX = carX + 250 * scale;
    const hazY = groundY + (-38 + heaveY) * scale;
    const hazBloom = ctx.createRadialGradient(hazX, hazY, 1, hazX, hazY, 44);
    hazBloom.addColorStop(0, 'rgba(251, 191, 36, 0.55)');
    hazBloom.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = hazBloom;
    ctx.beginPath();
    ctx.arc(hazX, hazY, 44, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Broad backscattered glare cone (wide dispersion halted early by thick fog)
  const glareGrad = ctx.createLinearGradient(headX, headY, beamEndX, headY);
  glareGrad.addColorStop(0, 'rgba(255, 253, 236, 0.86)');
  glareGrad.addColorStop(0.28, 'rgba(236, 245, 244, 0.52)');
  glareGrad.addColorStop(0.68, 'rgba(214, 230, 228, 0.2)');
  glareGrad.addColorStop(1, 'rgba(214, 230, 228, 0)');

  for (const [spreadTop, spreadBottom, alphaMul] of [
    [92, 34, 0.48],
    [58, 22, 0.65],
    [30, 12, 0.82],
  ]) {
    ctx.save();
    ctx.globalAlpha = alphaMul;
    ctx.fillStyle = glareGrad;
    ctx.beginPath();
    ctx.moveTo(headX, headY - 2);
    ctx.lineTo(beamEndX, headY - spreadTop);
    ctx.lineTo(beamEndX, Math.min(H, groundY + spreadBottom));
    ctx.lineTo(headX, headY + 3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Focused lower yellow fog-lamp beam hugging wet asphalt edge
  const fogEndX = fogLampX + beamReach * 0.85;
  const fogBeam = ctx.createLinearGradient(fogLampX, fogLampY, fogEndX, groundY);
  fogBeam.addColorStop(0, 'rgba(254, 240, 138, 0.85)');
  fogBeam.addColorStop(0.42, 'rgba(253, 224, 130, 0.36)');
  fogBeam.addColorStop(1, 'rgba(253, 224, 130, 0)');
  ctx.fillStyle = fogBeam;
  ctx.beginPath();
  ctx.moveTo(fogLampX, fogLampY - 2);
  ctx.lineTo(fogEndX, groundY - 22);
  ctx.lineTo(fogEndX, Math.min(H, groundY + 20));
  ctx.lineTo(fogLampX, fogLampY + 4);
  ctx.closePath();
  ctx.fill();

  // Illuminated swirling mist droplets ONLY inside glare cone (gradient fade prevents vertical clip edge)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(headX, headY - 4);
  ctx.lineTo(W + 20, headY - 110);
  ctx.lineTo(W + 20, Math.min(H, groundY + 34));
  ctx.lineTo(fogLampX, fogLampY + 5);
  ctx.closePath();
  ctx.clip();

  for (const mote of state.motes) {
    const mx =
      headX + (((mote.x * beamReach - scrollDist * mote.speed * 1.15) % beamReach) + beamReach) % beamReach;
    const my = headY - 56 + mote.y * (groundY - headY + 72);
    const distFade = Math.max(0, 1 - (mx - headX) / beamReach);
    ctx.fillStyle = `rgba(255, 252, 232, ${mote.alpha * distFade * distFade})`;
    ctx.beginPath();
    ctx.arc(mx, my, mote.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.restore();

  // 4. Heavy foreground rolling fog banks shrouding car hood, glass, and tires
  const waveDensity = 0.68 + 0.16 * Math.sin(tSec * 0.6);
  const fTileW = state.fogTileFront.width;
  const frontShift = (scrollDist * 0.92) % fTileW;

  ctx.save();
  ctx.globalAlpha = waveDensity;
  for (let x = -frontShift; x < W + fTileW; x += fTileW) {
    ctx.drawImage(state.fogTileFront, x, horizonY * 0.36, fTileW, H - horizonY * 0.24);
  }
  ctx.restore();
}

function renderSceneFrame(ctx, state, width, height, tSec, scrollDist, wheelAngle) {
  const horizonY = height * 0.66;
  const groundY = horizonY + (height - horizonY) * 0.56;
  const scale = Math.min(260, Math.max(162, width * 0.26)) / 280;
  const carLen = 280 * scale;
  // Subtle hesitant drift as car probes thick fog walls ahead
  const carBaseX = width * 0.24 + Math.sin(tSec * 0.62) * 10 - carLen * 0.2;
  const heaveY = Math.sin(tSec * 3.8) * 0.45 + Math.cos(tSec * 8.2) * 0.2;
  const hazardOn = Math.sin(tSec * 6.4) > 0.15;

  ctx.clearRect(0, 0, width, height);
  drawDenseFogBackdrop(ctx, width, horizonY);

  const bTileW = state.fogTileBack.width;
  const backShift = (scrollDist * 0.32) % bTileW;
  ctx.save();
  ctx.globalAlpha = 0.78;
  for (let x = -backShift; x < width + bTileW; x += bTileW) {
    ctx.drawImage(state.fogTileBack, x, horizonY * 0.24, bTileW, height - horizonY * 0.24);
  }
  ctx.restore();

  drawMistyLamps(ctx, width, horizonY, groundY, scrollDist, state.glowSprite);
  drawWetFogRoad(ctx, width, height, horizonY, scrollDist, carBaseX + carLen * 0.96);
  drawMetallicCar(ctx, carBaseX, groundY, scale, wheelAngle, heaveY, hazardOn);
  drawHeavyFogAndGlare(
    ctx,
    state,
    width,
    height,
    horizonY,
    carBaseX,
    scale,
    groundY,
    heaveY,
    tSec,
    scrollDist,
    hazardOn,
  );
}

/**
 * High-craft Canvas 2D winter highway whiteout simulation integrated cleanly into LandingPage.
 */
export default function FogDriveScene() {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const simRef = useRef({
    scrollDist: 140,
    wheelAngle: 0,
    elapsedSec: 1.8,
    assets: null,
  });
  const isInView = useInView(wrapRef, { amount: 0.05 });
  const prefersReduced = useReducedMotion();
  const [tabVisible, setTabVisible] = useState(
    () => (typeof document === 'undefined' ? true : !document.hidden),
  );

  useEffect(() => {
    const onVis = () => setTabVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    if (!simRef.current.assets) {
      simRef.current.assets = {
        fogTileBack: createCloudTile(760, 220, 0.85),
        fogTileFront: createCloudTile(680, 220, 0.95),
        glowSprite: createLampGlowSprite(200),
        motes: initMotes(75),
      };
    }
    const sceneState = simRef.current.assets;

    let logicalW = wrap.clientWidth || 680;
    let logicalH = wrap.clientHeight || 300;
    const syncSize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      logicalW = Math.max(280, wrap.clientWidth);
      logicalH = Math.max(200, wrap.clientHeight);
      canvas.width = Math.round(logicalW * dpr);
      canvas.height = Math.round(logicalH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    syncSize();

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncSize) : null;
    ro?.observe(wrap);

    let lastTs = performance.now();
    let rafId = 0;
    const shouldAnimate = isInView && tabVisible && !prefersReduced;
    const sim = simRef.current;

    const renderFrame = (now) => {
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;
      sim.elapsedSec += dt;
      // Slower cautious crawl through thick fog walls with gentle speed swells
      const roadSpeed = 128 + Math.sin(sim.elapsedSec * 0.62) * 26;
      sim.scrollDist += roadSpeed * dt;
      sim.wheelAngle += (roadSpeed / 21.5) * dt;

      renderSceneFrame(ctx, sceneState, logicalW, logicalH, sim.elapsedSec, sim.scrollDist, sim.wheelAngle);
      if (shouldAnimate) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    renderFrame(lastTs);
    if (shouldAnimate) {
      lastTs = performance.now();
      rafId = requestAnimationFrame(renderFrame);
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [isInView, tabVisible, prefersReduced]);

  return (
    <motion.div
      ref={wrapRef}
      className="fds-showcase"
      initial={prefersReduced ? false : { opacity: 0, y: 12, scale: 0.988 }}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: 0.45, ease: [0.23, 1, 0.32, 1] }}
      role="img"
      aria-label="Vehicle creeping through thick winter fog with glowing fog lamps"
    >
      <canvas ref={canvasRef} className="fds-canvas" />
    </motion.div>
  );
}
