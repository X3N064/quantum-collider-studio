import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { ELEMENTS, getElementByZ, bohrShells, electronConfiguration, isKnownElementZ, fallbackIonizationEv } from './elements.js';

const CONST = Object.freeze({
  c: 299_792_458,
  speedOfSound: 343,
  amuKg: 1.66053906660e-27,
  eVJ: 1.602176634e-19,
  mevJ: 1.602176634e-13,
  kB: 1.380649e-23,
  r0Fm: 1.2,
  coulombMevFm: 1.4399764,
  nucleonMassMev: 931.494,
  defaultSeparationM: 2e-9
});

const palette = {
  proton: 0xfb7185,
  neutron: 0x94a3b8,
  electron: 0x67e8f9,
  gamma: 0xfbbf24,
  alpha: 0xa78bfa,
  ion: 0x34d399,
  field: 0x38bdf8,
  hot: 0xff7a18,
  grid: 0x263244
};

const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOut = (t) => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const sigmoid = (x) => 1 / (1 + Math.exp(-x));

function mulberry32(seed) {
  let t = seed >>> 0;
  return function random() {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function hashParams(...values) {
  let h = 2166136261;
  for (const value of values.join('|')) {
    h ^= value.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function fmtEnergyMeV(mev) {
  if (!Number.isFinite(mev)) return '--';
  const abs = Math.abs(mev);
  if (abs < 1e-9) return `${(mev * 1e12).toFixed(2)} µeV`;
  if (abs < 1e-6) return `${(mev * 1e9).toFixed(2)} meV`;
  if (abs < 1e-3) return `${(mev * 1e6).toFixed(2)} eV`;
  if (abs < 1) return `${(mev * 1e3).toFixed(2)} keV`;
  if (abs < 1000) return `${mev.toFixed(abs < 10 ? 3 : 2)} MeV`;
  return `${(mev / 1000).toFixed(3)} GeV`;
}

function fmtTime(seconds) {
  const abs = Math.abs(seconds);
  if (abs < 1e-18) return `${(seconds * 1e21).toFixed(2)} zs`;
  if (abs < 1e-15) return `${(seconds * 1e18).toFixed(2)} as`;
  if (abs < 1e-12) return `${(seconds * 1e15).toFixed(2)} fs`;
  if (abs < 1e-9) return `${(seconds * 1e12).toFixed(2)} ps`;
  if (abs < 1e-6) return `${(seconds * 1e9).toFixed(2)} ns`;
  return `${seconds.toExponential(2)} s`;
}

function fmtMetric(v, unit = '') {
  if (!Number.isFinite(v)) return '--';
  const abs = Math.abs(v);
  if (abs === 0) return `0${unit}`;
  if (abs >= 1e9 || abs < 1e-3) return `${v.toExponential(2)}${unit}`;
  if (abs >= 100) return `${v.toFixed(1)}${unit}`;
  if (abs >= 10) return `${v.toFixed(2)}${unit}`;
  return `${v.toFixed(3)}${unit}`;
}

function radiusFm(atom) {
  return CONST.r0Fm * Math.pow(Math.max(1, atom.A), 1 / 3);
}

function coulombBarrierMeV(a, b) {
  const r = radiusFm(a) + radiusFm(b);
  return CONST.coulombMevFm * a.Z * b.Z / Math.max(0.2, r);
}

function bindingEnergyMeV(Z, N) {
  const A = Z + N;
  if (A <= 0 || Z <= 0) return 0;
  const av = 15.75;
  const as = 17.8;
  const ac = 0.711;
  const aa = 23.7;
  let delta = 0;
  if (A % 2 === 0) delta = (Z % 2 === 0 && N % 2 === 0) ? 11.18 / Math.sqrt(A) : -11.18 / Math.sqrt(A);
  return av * A - as * Math.pow(A, 2 / 3) - ac * Z * (Z - 1) / Math.pow(A, 1 / 3) - aa * Math.pow(A - 2 * Z, 2) / A + delta;
}

function stabilityIndex(Z, N) {
  const A = Z + N;
  if (A <= 0) return 1;
  const targetN = Z * (1 + 0.0065 * Z);
  return clamp(Math.abs(N - targetN) / Math.max(1, A * 0.18), 0, 2);
}

function betaFromMevPerNucleon(mev) {
  const gamma = 1 + Math.max(0, mev) / CONST.nucleonMassMev;
  return Math.sqrt(Math.max(0, 1 - 1 / (gamma * gamma)));
}

function vectorFromSpherical(rng) {
  const u = rng() * 2 - 1;
  const theta = rng() * Math.PI * 2;
  const s = Math.sqrt(1 - u * u);
  return new THREE.Vector3(s * Math.cos(theta), u, s * Math.sin(theta));
}

function makeCanvasTextTexture(text, options = {}) {
  const fontSize = options.fontSize || 48;
  const padding = options.padding || 18;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.font = `700 ${fontSize}px Inter, system-ui, sans-serif`;
  const metrics = ctx.measureText(text);
  canvas.width = Math.ceil(metrics.width + padding * 2);
  canvas.height = Math.ceil(fontSize + padding * 2);
  ctx.font = `700 ${fontSize}px Inter, system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = options.bg || 'rgba(2, 6, 23, 0.72)';
  roundRect(ctx, 0, 0, canvas.width, canvas.height, 16);
  ctx.fill();
  ctx.strokeStyle = options.stroke || 'rgba(103,232,249,.55)';
  ctx.lineWidth = 2;
  roundRect(ctx, 1, 1, canvas.width - 2, canvas.height - 2, 16);
  ctx.stroke();
  ctx.fillStyle = options.color || '#e0f2fe';
  ctx.fillText(text, padding, canvas.height / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function makeTextSprite(text, scale = 1) {
  const texture = makeCanvasTextTexture(text);
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(scale * texture.image.width / texture.image.height, scale, 1);
  return sprite;
}

function readNumber(id, fallback = 0) {
  const n = Number($(id).value);
  return Number.isFinite(n) ? n : fallback;
}

function setNumber(id, value) {
  $(id).value = String(value);
}

function downloadText(filename, text, mime = 'text/plain') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function atomLabel(atom) {
  return `${atom.symbol}-${atom.A}`;
}

function sanitizeAtom(Z, N, electrons) {
  const known = isKnownElementZ(Z) ? getElementByZ(Z) : null;
  const A = Math.max(1, Math.round(Z + Math.max(0, N)));
  const symbol = known ? known.symbol : `X${Math.round(Z)}`;
  const name = known ? known.name : `Custom element Z=${Math.round(Z)}`;
  return {
    Z: Math.max(1, Math.round(Z)),
    N: Math.max(0, Math.round(N)),
    electrons: Math.max(0, Math.round(electrons)),
    A,
    symbol,
    name,
    known,
    massKg: A * CONST.amuKg,
    ionizationEv: known ? known.firstIonizationEv : fallbackIonizationEv(Z),
    shells: bohrShells(electrons),
    configuration: electronConfiguration(electrons),
    charge: Math.round(Z - electrons),
    family: known ? known.family : 'Custom / hypothetical'
  };
}

function makeExperiment(input) {
  const a = input.atomA;
  const b = input.atomB;
  const framesN = clamp(Math.round(input.frames || 720), 180, 1800);
  const rng = mulberry32(hashParams(a.Z, a.N, a.electrons, b.Z, b.N, b.electrons, input.mode, input.mach, input.energyMev, input.impact));
  const reducedMassKg = (a.massKg * b.massKg) / (a.massKg + b.massKg);
  let vRel;
  let keCmMeV;
  let energyPerNucleonMeV;
  if (input.mode === 'mev') {
    energyPerNucleonMeV = Math.max(0, input.energyMev);
    keCmMeV = energyPerNucleonMeV * (a.A + b.A);
    const beta = betaFromMevPerNucleon(energyPerNucleonMeV);
    vRel = Math.min(CONST.c * 0.999999, (2 * beta / (1 + beta * beta)) * CONST.c);
  } else {
    vRel = Math.max(0.01, input.mach * CONST.speedOfSound);
    keCmMeV = 0.5 * reducedMassKg * vRel * vRel / CONST.mevJ;
    energyPerNucleonMeV = keCmMeV / Math.max(1, a.A + b.A);
  }

  const barrier = coulombBarrierMeV(a, b);
  const R1 = radiusFm(a);
  const R2 = radiusFm(b);
  const contactFm = R1 + R2;
  const closestBareFm = CONST.coulombMevFm * a.Z * b.Z / Math.max(keCmMeV, 1e-18);
  const electronCloudFloorFm = 85_000 * (Math.pow(Math.max(1, a.Z), -0.28) + Math.pow(Math.max(1, b.Z), -0.28));
  const closestFm = Math.max(contactFm, input.mode === 'mach' ? Math.min(closestBareFm, electronCloudFloorFm) : Math.min(closestBareFm, contactFm * (1 + 1 / Math.max(1, keCmMeV / Math.max(barrier, 1e-9)))));
  const energyRatio = keCmMeV / Math.max(barrier, 1e-18);
  const totalElectrons = a.electrons + b.electrons;
  const avgIonization = Math.max(1, (a.ionizationEv + b.ionizationEv) / 2);
  const keEv = keCmMeV * 1e6;
  const ionizationLog = Math.log10(Math.max(1e-12, keEv / Math.max(1, avgIonization * Math.max(1, totalElectrons))));
  const strippingFactor = clamp((ionizationLog + 0.35 + Math.log10(1 + a.Z * b.Z) * 0.14 + (input.mode === 'mev' ? 0.35 : 0)) / 4.4, 0, 1);
  const totalIonized = Math.min(totalElectrons, Math.round(totalElectrons * strippingFactor));
  const lightSystem = a.Z + b.Z <= 8 && a.A + b.A <= 20;
  const tunnelingScore = input.quantum ? Math.exp(-2.6 * Math.sqrt(Math.max(0, barrier / Math.max(keCmMeV, 1e-12)))) : 0;
  const impactGate = clamp(1 - input.impact / 1.35, 0, 1);
  const fusionScore = impactGate * (energyRatio + (lightSystem ? 18 * tunnelingScore : 2 * tunnelingScore));
  const heavyIonFireball = input.mode === 'mev' && energyPerNucleonMeV > 600 && (a.A + b.A > 80);
  const violentFragmentation = input.mode === 'mev' && energyPerNucleonMeV > 55 && (a.Z + b.Z > 24);

  let outcome = 'elastic';
  let outcomeLabel = 'Elastic scattering';
  let outcomeSub = 'The atoms scatter because fusion conditions were not reached.';
  let products = [];
  let fused = null;
  let qValue = 0;
  let notes = [];
  const events = [];
  const collisionFrame = Math.floor(framesN * 0.46);

  const isDT = (a.Z === 1 && b.Z === 1 && ((a.N === 1 && b.N === 2) || (a.N === 2 && b.N === 1)));
  const isDD = (a.Z === 1 && b.Z === 1 && a.N === 1 && b.N === 1);
  const isPB11 = ((a.Z === 1 && a.N === 0 && b.Z === 5 && b.N === 6) || (b.Z === 1 && b.N === 0 && a.Z === 5 && a.N === 6));

  events.push({ frame: 0, text: `${atomLabel(a)} and ${atomLabel(b)} injected into the beamline`, severity: 'info' });
  if (totalIonized > 0) {
    events.push({ frame: Math.max(1, collisionFrame - 80), text: `${totalIonized} electron(s) expected to strip under the strong electromagnetic field`, severity: 'warn' });
  }

  if (heavyIonFireball) {
    outcome = 'qgp';
    outcomeLabel = 'High-energy heavy-ion fireball';
    outcomeSub = 'The per-nucleon energy is high enough to display a multi-particle hot-dense-matter event scene.';
    notes.push('High-energy heavy-ion conditions such as Pb-Pb require QCD, hydrodynamics, and detector-reconstruction models in real research. This app shows an event-display approximation.');
    qValue = 0;
    products = buildFireballProducts(rng, a, b, totalIonized, framesN, collisionFrame);
    events.push({ frame: collisionFrame, text: 'Hot fireball forms in the heavy-ion collision core', severity: 'bad' });
    events.push({ frame: collisionFrame + 26, text: 'Charged-particle tracks and gamma-like showers cross detector layers', severity: 'info' });
  } else if (violentFragmentation && fusionScore < 0.8) {
    outcome = 'fragmentation';
    outcomeLabel = 'Nuclear fragmentation / spallation';
    outcomeSub = 'The incident energy and system mass favor multi-fragment emission over fusion.';
    products = buildFragmentProducts(rng, a, b, totalIonized, framesN, collisionFrame);
    events.push({ frame: collisionFrame, text: 'Nuclear breakup and secondary particles form at the collision point', severity: 'bad' });
  } else if (isDT && (energyRatio > 0.08 || input.mode === 'mev')) {
    outcome = 'fusion-decay';
    outcomeLabel = 'D–T fusion';
    outcomeSub = 'Displays the D + T → He-4 + n + 17.6 MeV channel.';
    qValue = 17.59;
    fused = sanitizeAtom(2, 2, Math.max(0, a.electrons + b.electrons - totalIonized));
    products = buildSpecialFusionProducts(rng, 'DT', totalIonized, framesN, collisionFrame);
    events.push({ frame: collisionFrame, text: 'D–T fusion channel selected after Coulomb-barrier approach and tunneling correction', severity: 'good' });
    events.push({ frame: collisionFrame + 18, text: 'He-4 and a fast neutron are emitted', severity: 'good' });
  } else if (isDD && (energyRatio > 0.11 || (input.mode === 'mev' && energyPerNucleonMeV > 0.02))) {
    outcome = 'fusion-decay';
    outcomeLabel = 'D–D fusion candidate';
    outcomeSub = 'Displays the D + D → T + p or He-3 + n branch with a 50/50 simplified split.';
    qValue = 3.6;
    fused = sanitizeAtom(2, 2, Math.max(0, a.electrons + b.electrons - totalIonized));
    products = buildSpecialFusionProducts(rng, rng() > 0.5 ? 'DD_TP' : 'DD_HE3N', totalIonized, framesN, collisionFrame);
    events.push({ frame: collisionFrame, text: 'D–D fusion branch channel triggered', severity: 'good' });
  } else if (isPB11 && energyPerNucleonMeV > 0.08 && input.impact < 0.9) {
    outcome = 'aneutronic-fusion';
    outcomeLabel = 'p–B¹¹ aneutronic fusion';
    outcomeSub = 'Displays a simplified p + B-11 → 3α channel.';
    qValue = 8.68;
    fused = sanitizeAtom(6, 6, Math.max(0, totalElectrons - totalIonized));
    products = buildSpecialFusionProducts(rng, 'PB11', totalIonized, framesN, collisionFrame);
    events.push({ frame: collisionFrame, text: 'p–B¹¹ resonant fusion candidate with 3α emission', severity: 'good' });
  } else if (fusionScore > 1.02 && input.impact < 1.2) {
    outcome = 'fusion';
    const Z = a.Z + b.Z;
    const N = a.N + b.N;
    fused = sanitizeAtom(Z, N, Math.max(0, totalElectrons - totalIonized));
    const before = bindingEnergyMeV(a.Z, a.N) + bindingEnergyMeV(b.Z, b.N);
    const after = bindingEnergyMeV(Z, N);
    qValue = after - before;
    const unstable = stabilityIndex(Z, N);
    if (Z > 118 || unstable > 0.86 || qValue < -20) {
      outcome = 'fusion-decay';
      outcomeLabel = 'Compound nucleus followed by decay';
      outcomeSub = `${Z <= 118 ? fused.symbol : 'superheavy element'}-${fused.A} compound nucleus forms, but it is unstable and emits particles.`;
      products = buildDecayProducts(rng, fused, totalIonized, framesN, collisionFrame, unstable);
      events.push({ frame: collisionFrame, text: `Compound nucleus ${atomLabel(fused)} forms`, severity: 'good' });
      events.push({ frame: collisionFrame + 28, text: `Instability index ${unstable.toFixed(2)} → decay / particle emission`, severity: 'warn' });
    } else {
      outcomeLabel = 'Fusion / stable compound nucleus';
      outcomeSub = `${atomLabel(fused)} compound nucleus forms and loses excess energy through gamma emission.`;
      products = buildGammaAndElectronProducts(rng, totalIonized, framesN, collisionFrame, 4);
      events.push({ frame: collisionFrame, text: `${atomLabel(fused)} compound nucleus forms`, severity: 'good' });
      events.push({ frame: collisionFrame + 35, text: 'Excited state relaxes through gamma emission', severity: 'info' });
    }
  } else {
    const backscatter = energyRatio < 0.02 && input.impact < 1.0;
    outcome = backscatter ? 'backscatter' : 'elastic';
    outcomeLabel = backscatter ? 'Coulomb / electron-cloud repulsive scattering' : 'Elastic / inelastic scattering';
    outcomeSub = energyRatio < 1
      ? `CM energy ${fmtEnergyMeV(keCmMeV)} is below the barrier ${fmtEnergyMeV(barrier)}.`
      : 'The energy is sufficient, but the impact parameter is too large for nuclear contact.';
    products = buildGammaAndElectronProducts(rng, totalIonized, framesN, collisionFrame, energyRatio > 0.2 ? 2 : 0);
    events.push({ frame: collisionFrame, text: backscatter ? 'Particles scatter before close approach' : 'Post-collision scattering tracks form', severity: 'info' });
  }

  const frames = [];
  const initialFm = Math.max(closestFm * 25, contactFm * 42, 1e5);
  const timeSpan = Math.max(2e-21, CONST.defaultSeparationM / Math.max(vRel, 1));
  const scatterAngle = clamp((barrier / (barrier + Math.max(keCmMeV, 1e-12))) * (1 - input.impact / 4) * 1.6 + 0.05, 0.05, 1.42);
  const visualImpact = input.impact * 0.8;
  const lowEnergyBounce = outcome === 'backscatter';
  const fusionLike = ['fusion', 'fusion-decay', 'aneutronic-fusion'].includes(outcome);
  const fireballLike = ['qgp', 'fragmentation'].includes(outcome);

  for (let i = 0; i < framesN; i++) {
    const preT = clamp(i / collisionFrame, 0, 1);
    const postT = clamp((i - collisionFrame) / Math.max(1, framesN - collisionFrame - 1), 0, 1);
    const t = (i - collisionFrame) / framesN * timeSpan * 2.25;
    let distanceFm;
    if (i <= collisionFrame) {
      distanceFm = lerp(initialFm, closestFm, easeInOut(preT));
    } else {
      distanceFm = fusionLike || fireballLike ? contactFm * (1 + 0.025 * Math.sin(postT * 18)) : lerp(closestFm, initialFm * 0.62, easeOut(postT));
    }
    const dynamicPotential = CONST.coulombMevFm * a.Z * b.Z / Math.max(distanceFm, contactFm * 0.74);
    const ionizedNow = Math.round(totalIonized * sigmoid((i - collisionFrame + 35) / 18));
    const depositedMeV = ionizedNow * avgIonization / 1e6 + (fireballLike ? keCmMeV * clamp(postT, 0, 0.5) * 0.45 : 0);
    const keNow = Math.max(0, keCmMeV - dynamicPotential * 0.18 - depositedMeV + (postT > 0.1 ? Math.max(0, qValue) * clamp(postT * 2, 0, 1) : 0));
    const tempK = Math.max(0, (2 / 3) * (Math.max(0, keNow) * CONST.mevJ) / CONST.kB / Math.max(1, a.A + b.A));
    const potentialScaled = dynamicPotential;

    let posA, posB, fusedPos;
    if (i <= collisionFrame) {
      const x = lerp(-8.0, -0.28, easeInOut(preT));
      posA = new THREE.Vector3(x, visualImpact * 0.5, 0);
      posB = new THREE.Vector3(-x, -visualImpact * 0.5, 0);
      fusedPos = new THREE.Vector3(0, 0, 0);
    } else if (fusionLike || fireballLike) {
      const wobble = Math.sin(postT * Math.PI * 10) * 0.025 * (1 - postT);
      posA = new THREE.Vector3(0, visualImpact * 0.15, 0);
      posB = new THREE.Vector3(0, -visualImpact * 0.15, 0);
      fusedPos = new THREE.Vector3(wobble, Math.sin(postT * 7) * 0.035, Math.cos(postT * 5) * 0.035);
    } else {
      const dir = lowEnergyBounce ? -1 : 1;
      const x = dir * lerp(0.28, 8.2, easeOut(postT));
      const yDeflect = Math.sin(scatterAngle) * postT * 4.0 * (1 - input.impact / 5);
      const zDeflect = Math.cos(scatterAngle) * postT * 1.8 * (input.impact / 3);
      posA = new THREE.Vector3(x, visualImpact * 0.5 + yDeflect, zDeflect);
      posB = new THREE.Vector3(-x, -visualImpact * 0.5 - yDeflect, -zDeflect);
      fusedPos = new THREE.Vector3(0, 0, 0);
    }

    frames.push({
      index: i,
      t,
      distanceFm,
      potentialMeV: potentialScaled,
      keMeV: keNow,
      ionized: ionizedNow,
      electronsRemaining: Math.max(0, totalElectrons - ionizedNow),
      tempK,
      posA,
      posB,
      fusedPos,
      phase: i < collisionFrame ? 'approach' : (fusionLike || fireballLike ? 'reaction' : 'scatter')
    });
  }

  events.sort((x, y) => x.frame - y.frame);
  return {
    input,
    atomA: a,
    atomB: b,
    frames,
    products,
    fused,
    events,
    collisionFrame,
    summary: {
      outcome,
      outcomeLabel,
      outcomeSub,
      barrier,
      contactFm,
      closestFm,
      keCmMeV,
      energyPerNucleonMeV,
      velocity: vRel,
      beta: vRel / CONST.c,
      energyRatio,
      totalIonized,
      qValue,
      fusionScore,
      tunnelingScore,
      notes,
      totalElectrons,
      avgIonization
    }
  };
}

function buildGammaAndElectronProducts(rng, totalIonized, framesN, collisionFrame, gammaCount = 0) {
  const products = [];
  const electronDisplay = Math.min(totalIonized, 80);
  for (let i = 0; i < electronDisplay; i++) {
    products.push({
      type: 'electron', label: 'e⁻', charge: -1, start: collisionFrame - 35 + Math.round(rng() * 65),
      dir: vectorFromSpherical(rng), speed: lerp(3.4, 9.2, rng()), curve: lerp(0.7, 2.4, rng()), color: palette.electron, radius: 0.045
    });
  }
  for (let i = 0; i < gammaCount; i++) {
    products.push({
      type: 'gamma', label: 'γ', charge: 0, start: collisionFrame + 12 + Math.round(rng() * 45),
      dir: vectorFromSpherical(rng), speed: lerp(6.0, 11.5, rng()), curve: 0, color: palette.gamma, radius: 0.035
    });
  }
  return products;
}

function buildSpecialFusionProducts(rng, channel, totalIonized, framesN, collisionFrame) {
  const products = buildGammaAndElectronProducts(rng, totalIonized, framesN, collisionFrame, 2);
  const add = (type, label, charge, color, radius, speed) => products.push({
    type, label, charge, start: collisionFrame + Math.round(rng() * 16), dir: vectorFromSpherical(rng), speed, curve: Math.abs(charge) * lerp(0.35, 1.2, rng()), color, radius
  });
  if (channel === 'DT') {
    add('alpha', 'He⁴', 2, palette.alpha, 0.13, 3.6);
    add('neutron', 'n', 0, palette.neutron, 0.10, 7.8);
  } else if (channel === 'DD_TP') {
    add('triton', 'T', 1, palette.ion, 0.11, 4.3);
    add('proton', 'p', 1, palette.proton, 0.09, 6.3);
  } else if (channel === 'DD_HE3N') {
    add('helium3', 'He³', 2, palette.alpha, 0.12, 4.4);
    add('neutron', 'n', 0, palette.neutron, 0.10, 6.2);
  } else if (channel === 'PB11') {
    for (let i = 0; i < 3; i++) add('alpha', 'α', 2, palette.alpha, 0.13, lerp(4.2, 6.5, rng()));
  }
  return products;
}

function buildDecayProducts(rng, fused, totalIonized, framesN, collisionFrame, instability) {
  const products = buildGammaAndElectronProducts(rng, totalIonized, framesN, collisionFrame, 3 + Math.round(instability * 4));
  const neutronCount = clamp(Math.round(instability * 3 + (fused.N > fused.Z ? 1 : 0)), 1, 8);
  const protonCount = clamp(Math.round(instability * 2 + (fused.Z > fused.N ? 1 : 0)), 0, 6);
  const alphaCount = fused.A > 8 ? clamp(Math.round(instability * 1.5), 0, 4) : 0;
  for (let i = 0; i < neutronCount; i++) products.push({ type: 'neutron', label: 'n', charge: 0, start: collisionFrame + 18 + Math.round(rng() * 38), dir: vectorFromSpherical(rng), speed: lerp(3.2, 8.3, rng()), curve: 0, color: palette.neutron, radius: 0.095 });
  for (let i = 0; i < protonCount; i++) products.push({ type: 'proton', label: 'p', charge: 1, start: collisionFrame + 22 + Math.round(rng() * 42), dir: vectorFromSpherical(rng), speed: lerp(2.4, 6.4, rng()), curve: lerp(0.5, 1.7, rng()), color: palette.proton, radius: 0.09 });
  for (let i = 0; i < alphaCount; i++) products.push({ type: 'alpha', label: 'α', charge: 2, start: collisionFrame + 30 + Math.round(rng() * 54), dir: vectorFromSpherical(rng), speed: lerp(2.2, 5.6, rng()), curve: lerp(0.5, 1.7, rng()), color: palette.alpha, radius: 0.13 });
  return products;
}

function buildFragmentProducts(rng, a, b, totalIonized, framesN, collisionFrame) {
  const products = buildGammaAndElectronProducts(rng, Math.min(totalIonized + 16, a.electrons + b.electrons), framesN, collisionFrame, 8);
  const count = Math.min(34, Math.round((a.A + b.A) / 8));
  for (let i = 0; i < count; i++) {
    const typeRoll = rng();
    let type = 'neutron', label = 'n', charge = 0, color = palette.neutron, radius = 0.075;
    if (typeRoll > 0.48) { type = 'proton'; label = 'p'; charge = 1; color = palette.proton; radius = 0.085; }
    if (typeRoll > 0.82) { type = 'alpha'; label = 'α'; charge = 2; color = palette.alpha; radius = 0.12; }
    products.push({ type, label, charge, start: collisionFrame + Math.round(rng() * 30), dir: vectorFromSpherical(rng), speed: lerp(3.5, 9.5, rng()), curve: Math.abs(charge) * lerp(0.4, 1.8, rng()), color, radius });
  }
  return products;
}

function buildFireballProducts(rng, a, b, totalIonized, framesN, collisionFrame) {
  const products = buildFragmentProducts(rng, a, b, Math.min(totalIonized + 30, a.electrons + b.electrons), framesN, collisionFrame);
  const extra = Math.min(160, Math.round(Math.sqrt(a.A + b.A) * 12));
  for (let i = 0; i < extra; i++) {
    const charged = rng() > 0.25;
    const sign = rng() > 0.5 ? 1 : -1;
    products.push({
      type: charged ? 'charged-hadron' : 'neutral-hadron', label: charged ? (sign > 0 ? 'π⁺' : 'π⁻') : 'π⁰', charge: charged ? sign : 0,
      start: collisionFrame + Math.round(rng() * 42), dir: vectorFromSpherical(rng), speed: lerp(4.5, 12.5, rng()),
      curve: charged ? lerp(0.7, 3.0, rng()) : 0, color: charged ? (sign > 0 ? palette.proton : palette.electron) : palette.gamma, radius: charged ? 0.052 : 0.046
    });
  }
  return products;
}

class ColliderApp {
  constructor() {
    this.frame = 0;
    this.isPlaying = false;
    this.lastTime = 0;
    this.fpsLast = performance.now();
    this.fpsFrames = 0;
    this.experiment = null;
    this.productMeshes = [];
    this.atomElectronObjects = [];
    this.pendingRegenerate = 0;
    this.chart = null;
    this.materials = {};
    this.initDom();
    this.initThree();
    this.initChartWhenReady();
    this.bindEvents();
    this.applyPreset('mach2');
    this.animate(0);
  }

  initDom() {
    this.dom = {
      canvas: $('sceneCanvas'),
      runState: $('runState'),
      fpsBadge: $('fpsBadge'),
      frameBadge: $('frameBadge'),
      modelBadge: $('modelBadge'),
      frameSlider: $('frameSlider'),
      timelineTime: $('timelineTime'),
      outcomeText: $('outcomeText'),
      outcomeSub: $('outcomeSub'),
      eventLog: $('eventLog'),
      frameTable: $('frameTable'),
      reportPanel: $('reportPanel'),
      toast: $('toast')
    };
    for (const selectId of ['elementA', 'elementB']) {
      const select = $(selectId);
      select.innerHTML = ELEMENTS.map(el => `<option value="${el.Z}">${String(el.Z).padStart(3, '0')} · ${el.symbol} · ${el.name}</option>`).join('');
    }
  }

  initThree() {
    const canvas = this.dom.canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x020617);
    this.scene.fog = new THREE.FogExp2(0x020617, 0.024);

    this.camera = new THREE.PerspectiveCamera(55, 1, 0.05, 500);
    this.camera.position.set(10, 6.4, 11.5);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.target.set(0, 0, 0);

    const amb = new THREE.AmbientLight(0xbfdcff, 0.45);
    const key = new THREE.DirectionalLight(0xffffff, 1.25);
    key.position.set(6, 9, 6);
    const rim = new THREE.PointLight(0x67e8f9, 1.2, 28);
    rim.position.set(-5, 3, 6);
    this.scene.add(amb, key, rim);

    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.detectorGroup = new THREE.Group();
    this.fieldGroup = new THREE.Group();
    this.trailGroup = new THREE.Group();
    this.particleGroup = new THREE.Group();
    this.atomAGroup = new THREE.Group();
    this.atomBGroup = new THREE.Group();
    this.fusedGroup = new THREE.Group();
    this.fireballGroup = new THREE.Group();
    this.root.add(this.detectorGroup, this.fieldGroup, this.trailGroup, this.particleGroup, this.atomAGroup, this.atomBGroup, this.fusedGroup, this.fireballGroup);

    this.materials.proton = new THREE.MeshStandardMaterial({ color: palette.proton, emissive: 0x4f0715, roughness: 0.35, metalness: 0.08 });
    this.materials.neutron = new THREE.MeshStandardMaterial({ color: palette.neutron, emissive: 0x101827, roughness: 0.6, metalness: 0.02 });
    this.materials.electron = new THREE.MeshStandardMaterial({ color: palette.electron, emissive: palette.electron, emissiveIntensity: 0.65, roughness: 0.22 });
    this.materials.alpha = new THREE.MeshStandardMaterial({ color: palette.alpha, emissive: 0x25105f, roughness: 0.25 });
    this.materials.gamma = new THREE.MeshBasicMaterial({ color: palette.gamma, transparent: true, opacity: 0.95 });
    this.materials.hot = new THREE.MeshBasicMaterial({ color: palette.hot, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false });

    this.buildDetector();
    this.buildField();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  buildDetector() {
    this.detectorGroup.clear();
    const grid = new THREE.GridHelper(28, 28, palette.grid, 0x101827);
    grid.position.y = -4.2;
    this.detectorGroup.add(grid);

    const ringMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.22, wireframe: true });
    const ringMat2 = new THREE.MeshBasicMaterial({ color: 0xa78bfa, transparent: true, opacity: 0.15, wireframe: true });
    const radii = [2.2, 3.4, 4.8, 6.2];
    for (const r of radii) {
      for (const x of [-6, -3, 0, 3, 6]) {
        const torus = new THREE.Mesh(new THREE.TorusGeometry(r, 0.015, 8, 96), r < 4 ? ringMat : ringMat2);
        torus.rotation.y = Math.PI / 2;
        torus.position.x = x;
        this.detectorGroup.add(torus);
      }
    }

    const barrelMat = new THREE.MeshBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.055, wireframe: true });
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 6.2, 13.8, 64, 6, true), barrelMat);
    barrel.rotation.z = Math.PI / 2;
    this.detectorGroup.add(barrel);

    const xAxis = new THREE.ArrowHelper(new THREE.Vector3(1,0,0), new THREE.Vector3(-8, -3.8, -5.4), 16, 0x67e8f9, 0.35, 0.18);
    const yAxis = new THREE.ArrowHelper(new THREE.Vector3(0,1,0), new THREE.Vector3(-8, -3.8, -5.4), 7.6, 0xf472b6, 0.35, 0.18);
    const zAxis = new THREE.ArrowHelper(new THREE.Vector3(0,0,1), new THREE.Vector3(-8, -3.8, -5.4), 10.8, 0xa78bfa, 0.35, 0.18);
    this.detectorGroup.add(xAxis, yAxis, zAxis);
    const lx = makeTextSprite('x beam', 0.36); lx.position.set(8.5, -3.8, -5.4);
    const ly = makeTextSprite('y', 0.32); ly.position.set(-8, 4.2, -5.4);
    const lz = makeTextSprite('z', 0.32); lz.position.set(-8, -3.8, 5.9);
    this.detectorGroup.add(lx, ly, lz);
  }

  buildField() {
    this.fieldGroup.clear();
    const mat = new THREE.MeshBasicMaterial({ color: palette.field, transparent: true, opacity: 0.12, wireframe: true, blending: THREE.AdditiveBlending });
    for (let i = 0; i < 8; i++) {
      const torus = new THREE.Mesh(new THREE.TorusGeometry(0.65 + i * 0.46, 0.008, 6, 96), mat);
      torus.rotation.x = (i % 2) * Math.PI / 2;
      torus.rotation.y = (i % 3) * Math.PI / 3;
      this.fieldGroup.add(torus);
    }
  }

  initChartWhenReady() {
    const tryInit = () => {
      if (!window.Chart) {
        setTimeout(tryInit, 60);
        return;
      }
      const ctx = $('metricsChart').getContext('2d');
      this.chart = new window.Chart(ctx, {
        type: 'line',
        data: { labels: [], datasets: [] },
        options: {
          animation: false,
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { labels: { color: '#cbd5e1', boxWidth: 10, usePointStyle: true } },
            tooltip: { backgroundColor: 'rgba(2,6,23,.92)', borderColor: 'rgba(103,232,249,.3)', borderWidth: 1 }
          },
          scales: {
            x: { ticks: { color: '#64748b', maxTicksLimit: 7 }, grid: { color: 'rgba(148,163,184,.10)' } },
            y: { ticks: { color: '#94a3b8' }, grid: { color: 'rgba(148,163,184,.10)' } }
          }
        }
      });
      if (this.experiment) this.updateChart();
    };
    tryInit();
  }

  bindEvents() {
    const simpleInputs = ['zA','nA','eA','zB','nB','eB','mach','energyMev','impact','frames','energyMode','axisMode','graphMetric','particleBudget','timeWarp','showElectrons','showTrails','showDetector','showFields','quantumToggle'];
    for (const id of simpleInputs) {
      $(id).addEventListener('input', () => {
        this.syncUiText();
        if (['graphMetric'].includes(id)) this.updateChart();
        else this.scheduleRegenerate();
      });
      $(id).addEventListener('change', () => {
        this.syncUiText();
        if (id !== 'graphMetric') this.generateExperiment();
      });
    }
    $('elementA').addEventListener('change', () => this.applyElement('A', Number($('elementA').value)));
    $('elementB').addEventListener('change', () => this.applyElement('B', Number($('elementB').value)));
    $('btnPlay').addEventListener('click', () => this.togglePlay());
    $('btnRunTop').addEventListener('click', () => { this.generateExperiment(); this.play(); });
    $('btnReset').addEventListener('click', () => { this.pause(); this.setFrame(0); });
    $('btnStepBack').addEventListener('click', () => { this.pause(); this.setFrame(this.frame - 1); });
    $('btnStepForward').addEventListener('click', () => { this.pause(); this.setFrame(this.frame + 1); });
    this.dom.frameSlider.addEventListener('input', () => { this.pause(); this.setFrame(Number(this.dom.frameSlider.value)); });
    $('btnExportCsv').addEventListener('click', () => this.exportCsv());
    $('btnExportReport').addEventListener('click', () => this.exportReport());
    $('btnSnapshot').addEventListener('click', () => this.exportSnapshot());
    $('btnLoadDT').addEventListener('click', () => this.applyPreset('dt', true));
    $('btnLoadPb').addEventListener('click', () => this.applyPreset('lead', true));
    $('btnRunTop').addEventListener('keydown', (e) => { if (e.key === ' ') e.preventDefault(); });
    document.querySelectorAll('.chip[data-preset]').forEach(btn => btn.addEventListener('click', () => this.applyPreset(btn.dataset.preset, true)));
    document.querySelectorAll('.tab').forEach(tab => tab.addEventListener('click', () => this.activateTab(tab.dataset.tab)));
    window.addEventListener('keydown', (e) => {
      if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
      if (e.code === 'Space') { e.preventDefault(); this.togglePlay(); }
      if (e.code === 'ArrowLeft') { this.pause(); this.setFrame(this.frame - 1); }
      if (e.code === 'ArrowRight') { this.pause(); this.setFrame(this.frame + 1); }
    });
  }

  applyElement(prefix, z) {
    const el = getElementByZ(z);
    setNumber(`z${prefix}`, el.Z);
    setNumber(`n${prefix}`, el.commonNeutrons);
    setNumber(`e${prefix}`, el.Z);
    this.syncUiText();
    this.generateExperiment();
  }

  applyPreset(name, autoplay = false) {
    const setAtom = (prefix, z, n, electrons) => {
      const knownZ = clamp(z, 1, 118);
      $(`element${prefix}`).value = String(knownZ);
      setNumber(`z${prefix}`, z);
      setNumber(`n${prefix}`, n);
      setNumber(`e${prefix}`, electrons);
    };
    if (name === 'mach2') {
      setAtom('A', 1, 0, 1);
      setAtom('B', 1, 0, 1);
      $('energyMode').value = 'mach';
      $('mach').value = '2';
      $('impact').value = '0.25';
    } else if (name === 'dt') {
      setAtom('A', 1, 1, 1);
      setAtom('B', 1, 2, 1);
      $('energyMode').value = 'mev';
      $('energyMev').value = '0.12';
      $('impact').value = '0.08';
    } else if (name === 'carbonOxygen') {
      setAtom('A', 6, 6, 6);
      setAtom('B', 8, 8, 8);
      $('energyMode').value = 'mev';
      $('energyMev').value = '4.2';
      $('impact').value = '0.35';
    } else if (name === 'lead') {
      setAtom('A', 82, 126, 0);
      setAtom('B', 82, 126, 0);
      $('energyMode').value = 'mev';
      $('energyMev').value = '2680';
      $('impact').value = '0.55';
      $('particleBudget').value = 'high';
    } else if (name === 'customIon') {
      setAtom('A', 26, 30, 0);
      setAtom('B', 8, 8, 0);
      $('energyMode').value = 'mev';
      $('energyMev').value = '25';
      $('impact').value = '0.18';
    }
    this.syncUiText();
    this.generateExperiment();
    if (autoplay) this.play();
  }

  syncUiText() {
    const mode = $('energyMode').value;
    $('machControl').classList.toggle('hidden', mode !== 'mach');
    $('energyControl').classList.toggle('hidden', mode !== 'mev');
    $('machOut').textContent = Number($('mach').value).toFixed(2);
    $('energyMevOut').textContent = Number($('energyMev').value) >= 100 ? Number($('energyMev').value).toFixed(0) : Number($('energyMev').value).toFixed(3);
    $('impactOut').textContent = Number($('impact').value).toFixed(2);
    this.updateAtomCards();
    this.detectorGroup.visible = $('showDetector').checked;
    this.fieldGroup.visible = $('showFields').checked;
    this.trailGroup.visible = $('showTrails').checked;
    this.applyAxisMode();
  }

  readAtom(prefix) {
    return sanitizeAtom(readNumber(`z${prefix}`, 1), readNumber(`n${prefix}`, 0), readNumber(`e${prefix}`, 1));
  }

  updateAtomCards() {
    for (const prefix of ['A', 'B']) {
      const atom = this.readAtom(prefix);
      $(`symbol${prefix}`).textContent = atom.symbol;
      $(`name${prefix}`).textContent = atom.name;
      $(`meta${prefix}`).textContent = `Z=${atom.Z} · N=${atom.N} · A=${atom.A} · ${atom.configuration || 'no electrons'}`;
      $(`charge${prefix}`).textContent = `q = ${atom.charge >= 0 ? '+' : ''}${atom.charge}e`;
      if (isKnownElementZ(atom.Z)) $(`element${prefix}`).value = String(atom.Z);
    }
  }

  scheduleRegenerate() {
    clearTimeout(this.pendingRegenerate);
    this.pendingRegenerate = setTimeout(() => this.generateExperiment(), 160);
  }

  generateExperiment() {
    const input = {
      atomA: this.readAtom('A'),
      atomB: this.readAtom('B'),
      mode: $('energyMode').value,
      mach: readNumber('mach', 2),
      energyMev: readNumber('energyMev', 0.1),
      impact: readNumber('impact', 0.25),
      frames: readNumber('frames', 720),
      quantum: $('quantumToggle').checked
    };
    this.experiment = makeExperiment(input);
    this.frame = 0;
    this.rebuildSceneObjects();
    this.dom.frameSlider.max = String(this.experiment.frames.length - 1);
    this.dom.frameSlider.value = '0';
    this.updateChart();
    this.updateReport();
    this.setFrame(0);
    this.toast('Experiment recalculated. Frame scrubbing and the report were updated.');
  }

  rebuildSceneObjects() {
    this.atomElectronObjects = [];
    this.atomAGroup.clear();
    this.atomBGroup.clear();
    this.fusedGroup.clear();
    this.particleGroup.clear();
    this.trailGroup.clear();
    this.fireballGroup.clear();
    this.productMeshes = [];
    this.atomAGroup.add(this.buildAtomVisual(this.experiment.atomA, 'A'));
    this.atomBGroup.add(this.buildAtomVisual(this.experiment.atomB, 'B'));
    if (this.experiment.fused) {
      this.fusedGroup.add(this.buildAtomVisual(this.experiment.fused, 'Fused', 1.12));
      this.fusedGroup.visible = false;
    }
    if (this.experiment.summary.outcome === 'qgp' || this.experiment.summary.outcome === 'fragmentation') {
      this.buildFireballVisual();
    }
    for (const product of this.experiment.products) {
      const mesh = this.makeProductMesh(product);
      const trail = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: product.color, transparent: true, opacity: product.type === 'gamma' ? 0.42 : 0.56 }));
      this.particleGroup.add(mesh);
      this.trailGroup.add(trail);
      this.productMeshes.push({ product, mesh, trail });
    }
  }

  buildAtomVisual(atom, tag, scale = 1) {
    const group = new THREE.Group();
    group.name = `${tag}-${atom.symbol}`;
    const budget = $('particleBudget').value;
    const maxNucleons = budget === 'high' ? 140 : budget === 'low' ? 32 : 76;
    const maxElectrons = budget === 'high' ? 118 : budget === 'low' ? 36 : 72;
    const totalNucleons = atom.Z + atom.N;
    const displayNucleons = Math.min(totalNucleons, maxNucleons);
    const rng = mulberry32(hashParams('atom', tag, atom.Z, atom.N, atom.electrons, budget));
    const sphereGeo = new THREE.SphereGeometry(0.105 * scale, 16, 12);
    const coreRadius = clamp(0.36 + Math.pow(Math.max(1, atom.A), 1 / 3) * 0.048, 0.42, 0.9) * scale;
    for (let i = 0; i < displayNucleons; i++) {
      const protonFraction = atom.Z / Math.max(1, totalNucleons);
      const isProton = i / displayNucleons < protonFraction;
      const dir = vectorFromSpherical(rng);
      const r = Math.cbrt(rng()) * coreRadius;
      const mesh = new THREE.Mesh(sphereGeo, isProton ? this.materials.proton : this.materials.neutron);
      mesh.position.copy(dir.multiplyScalar(r));
      group.add(mesh);
    }
    const shellGroup = new THREE.Group();
    shellGroup.name = 'electron-shells';
    const shells = bohrShells(atom.electrons);
    let visibleLeft = Math.min(atom.electrons, maxElectrons);
    const electronGeo = new THREE.SphereGeometry(0.055 * scale, 12, 8);
    const shellMat = new THREE.MeshBasicMaterial({ color: palette.electron, transparent: true, opacity: 0.25 });
    shells.forEach((count, shellIndex) => {
      const shellRadius = (1.0 + shellIndex * 0.44 + Math.min(shellIndex, 3) * 0.05) * scale;
      const torus = new THREE.Mesh(new THREE.TorusGeometry(shellRadius, 0.007 * scale, 6, 96), shellMat);
      torus.rotation.x = Math.PI / 2 + shellIndex * 0.25;
      torus.rotation.y = shellIndex * 0.42;
      shellGroup.add(torus);
      const share = atom.electrons > 0 ? count / atom.electrons : 0;
      const dots = Math.min(count, Math.max(0, Math.round(Math.min(visibleLeft, maxElectrons) * share)) || (count > 0 && visibleLeft > 0 ? 1 : 0));
      visibleLeft -= dots;
      for (let i = 0; i < dots; i++) {
        const angle = (i / Math.max(1, dots)) * Math.PI * 2;
        const e = new THREE.Mesh(electronGeo, this.materials.electron);
        e.position.set(Math.cos(angle) * shellRadius, Math.sin(angle) * shellRadius, 0);
        const orbit = new THREE.Group();
        orbit.rotation.x = Math.PI / 2 + shellIndex * 0.25;
        orbit.rotation.y = shellIndex * 0.42;
        orbit.add(e);
        shellGroup.add(orbit);
        this.atomElectronObjects.push({ orbit, speed: (0.45 + shellIndex * 0.18) * (i % 2 ? 1 : -1), phase: angle });
      }
    });
    const cloud = new THREE.Mesh(new THREE.SphereGeometry((1.28 + shells.length * 0.42) * scale, 32, 20), new THREE.MeshBasicMaterial({ color: palette.electron, transparent: true, opacity: 0.035, blending: THREE.AdditiveBlending, depthWrite: false }));
    shellGroup.add(cloud);
    group.add(shellGroup);
    const label = makeTextSprite(`${atom.symbol}-${atom.A}`, 0.34 * scale);
    label.position.set(0, (2.0 + shells.length * 0.25) * scale, 0);
    group.add(label);
    if (totalNucleons > displayNucleons) {
      const cap = makeTextSprite(`×${totalNucleons}`, 0.24 * scale);
      cap.position.set(0.8 * scale, -0.85 * scale, 0);
      group.add(cap);
    }
    group.userData.shellGroup = shellGroup;
    return group;
  }

  buildFireballVisual() {
    const geo = new THREE.IcosahedronGeometry(1.0, 5);
    const core = new THREE.Mesh(geo, this.materials.hot);
    core.scale.set(1, 1, 1);
    this.fireballGroup.add(core);
    const halo = new THREE.Mesh(new THREE.SphereGeometry(1.55, 32, 16), new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.10, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.fireballGroup.add(halo);
    this.fireballGroup.visible = false;
  }

  makeProductMesh(product) {
    if (product.type === 'gamma') {
      const geo = new THREE.ConeGeometry(product.radius * 1.8, 0.34, 8);
      const mesh = new THREE.Mesh(geo, this.materials.gamma);
      mesh.userData.baseScale = product.radius;
      return mesh;
    }
    let mat;
    if (product.type === 'electron' || product.charge < 0) mat = this.materials.electron;
    else if (product.type === 'neutron' || product.charge === 0) mat = this.materials.neutron;
    else if (product.type === 'alpha' || product.label.includes('He') || product.label === 'α') mat = this.materials.alpha;
    else mat = this.materials.proton;
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(product.radius, 14, 10), mat);
    const label = makeTextSprite(product.label, 0.16);
    label.position.set(0, product.radius + 0.18, 0);
    mesh.add(label);
    return mesh;
  }

  productPosition(product, frame) {
    if (!this.experiment) return new THREE.Vector3();
    const framesN = this.experiment.frames.length;
    const u = clamp((frame - product.start) / Math.max(1, framesN - product.start - 1), 0, 1);
    const dir = product.dir.clone().normalize();
    const base = dir.multiplyScalar(product.speed * 1.6 * easeOut(u));
    if (product.charge !== 0 && product.curve) {
      const curveAxis = new THREE.Vector3(-product.dir.z, 0.25, product.dir.x).normalize();
      base.add(curveAxis.multiplyScalar(product.charge * product.curve * Math.sin(u * Math.PI) * 0.95));
    }
    return base;
  }

  updateProductMeshes(frame) {
    for (const entry of this.productMeshes) {
      const { product, mesh, trail } = entry;
      const visible = frame >= product.start;
      mesh.visible = visible;
      trail.visible = visible && $('showTrails').checked;
      if (!visible) continue;
      const pos = this.productPosition(product, frame);
      mesh.position.copy(pos);
      if (product.type === 'gamma') mesh.lookAt(pos.clone().multiplyScalar(1.05));
      const points = [];
      const steps = 18;
      for (let i = 0; i <= steps; i++) {
        const f = lerp(product.start, frame, i / steps);
        points.push(this.productPosition(product, f));
      }
      trail.geometry.dispose();
      trail.geometry = new THREE.BufferGeometry().setFromPoints(points);
    }
  }

  setFrame(index) {
    if (!this.experiment) return;
    const max = this.experiment.frames.length - 1;
    this.frame = clamp(Math.round(index), 0, max);
    const f = this.experiment.frames[this.frame];
    this.dom.frameSlider.value = String(this.frame);
    this.dom.frameBadge.textContent = `${this.frame} / ${max}`;
    this.dom.timelineTime.textContent = fmtTime(f.t);
    this.dom.runState.textContent = this.isPlaying ? 'Running' : 'Paused';
    const fusionLike = ['fusion', 'fusion-decay', 'aneutronic-fusion'].includes(this.experiment.summary.outcome);
    const fireballLike = ['qgp', 'fragmentation'].includes(this.experiment.summary.outcome);
    const afterCollision = this.frame >= this.experiment.collisionFrame;
    this.atomAGroup.position.copy(f.posA);
    this.atomBGroup.position.copy(f.posB);
    this.fusedGroup.position.copy(f.fusedPos);
    this.atomAGroup.visible = !(afterCollision && (fusionLike || fireballLike));
    this.atomBGroup.visible = !(afterCollision && (fusionLike || fireballLike));
    this.fusedGroup.visible = afterCollision && fusionLike && Boolean(this.experiment.fused);
    this.fireballGroup.visible = afterCollision && fireballLike;
    if (this.fireballGroup.visible) {
      const pulse = 1 + 0.26 * Math.sin(this.frame * 0.21) * Math.exp(-Math.max(0, this.frame - this.experiment.collisionFrame) / 500);
      this.fireballGroup.scale.setScalar(pulse * (1 + Math.min(1.8, (this.frame - this.experiment.collisionFrame) / 360)));
    }
    this.updateProductMeshes(this.frame);
    this.updateFrameReadout(f);
    this.updateEventLog();
    this.fieldGroup.scale.setScalar(clamp(0.85 + Math.log10(1 + f.potentialMeV) * 0.28, 0.85, 2.4));
  }

  updateFrameReadout(f) {
    const e = this.experiment;
    $('outcomeText').textContent = e.summary.outcomeLabel;
    $('outcomeSub').textContent = e.summary.outcomeSub;
    $('kpiKe').textContent = fmtEnergyMeV(e.summary.keCmMeV);
    $('kpiBarrier').textContent = fmtEnergyMeV(e.summary.barrier);
    $('kpiIonized').textContent = String(e.summary.totalIonized);
    $('kpiQ').textContent = fmtEnergyMeV(e.summary.qValue);
    $('currentT').textContent = `t = ${fmtTime(f.t)}`;
    $('miniDistance').textContent = `${fmtMetric(f.distanceFm, ' fm')}`;
    $('miniPotential').textContent = fmtEnergyMeV(f.potentialMeV);
    $('miniTemp').textContent = fmtMetric(f.tempK, ' K');
    $('frameTable').innerHTML = `
      <tr><th>Phase</th><td>${f.phase}</td></tr>
      <tr><th>Internuclear distance</th><td>${fmtMetric(f.distanceFm, ' fm')}</td></tr>
      <tr><th>Current KE</th><td>${fmtEnergyMeV(f.keMeV)}</td></tr>
      <tr><th>Coulomb potential</th><td>${fmtEnergyMeV(f.potentialMeV)}</td></tr>
      <tr><th>Stripped electrons</th><td>${f.ionized} / ${e.summary.totalElectrons}</td></tr>
      <tr><th>Remaining electrons</th><td>${f.electronsRemaining}</td></tr>
      <tr><th>Temperature estimate</th><td>${fmtMetric(f.tempK, ' K')}</td></tr>
      <tr><th>β=v/c</th><td>${fmtMetric(e.summary.beta)}</td></tr>
    `;
  }

  updateEventLog() {
    if (!this.experiment) return;
    const active = this.experiment.events.filter(ev => ev.frame <= this.frame + 2).slice(-7);
    if (active.length === 0) {
      this.dom.eventLog.innerHTML = `<h3>Event Stream</h3><div class="event-row"><span class="event-time">t=0</span><span class="event-text">Waiting</span></div>`;
      return;
    }
    const rows = active.map(ev => {
      const f = this.experiment.frames[Math.min(ev.frame, this.experiment.frames.length - 1)];
      return `<div class="event-row"><span class="event-time">${fmtTime(f.t)}</span><span class="event-text">${ev.text}</span></div>`;
    }).join('');
    this.dom.eventLog.innerHTML = `<h3>Event Stream</h3>${rows}`;
  }

  updateChart() {
    if (!this.chart || !this.experiment) return;
    const metric = $('graphMetric').value;
    const frames = this.experiment.frames;
    const labels = frames.map((f, i) => i % Math.ceil(frames.length / 260) === 0 ? fmtTime(f.t) : '');
    let datasets;
    if (metric === 'distance') {
      datasets = [
        { label: 'distance log10(fm)', data: frames.map(f => Math.log10(Math.max(1, f.distanceFm))), borderColor: '#67e8f9', backgroundColor: 'rgba(103,232,249,.08)', pointRadius: 0, tension: .18 },
        { label: 'Coulomb V (MeV)', data: frames.map(f => f.potentialMeV), borderColor: '#fbbf24', pointRadius: 0, tension: .18 }
      ];
    } else if (metric === 'ionization') {
      datasets = [
        { label: 'ionized e⁻', data: frames.map(f => f.ionized), borderColor: '#67e8f9', pointRadius: 0, tension: .18 },
        { label: 'remaining e⁻', data: frames.map(f => f.electronsRemaining), borderColor: '#a78bfa', pointRadius: 0, tension: .18 }
      ];
    } else if (metric === 'temperature') {
      datasets = [
        { label: 'log10(T/K)', data: frames.map(f => Math.log10(Math.max(1, f.tempK))), borderColor: '#f472b6', pointRadius: 0, tension: .18 },
        { label: 'deposited/ionization e⁻', data: frames.map(f => f.ionized), borderColor: '#67e8f9', pointRadius: 0, tension: .18 }
      ];
    } else {
      datasets = [
        { label: 'KE (MeV)', data: frames.map(f => f.keMeV), borderColor: '#67e8f9', pointRadius: 0, tension: .18 },
        { label: 'Coulomb V (MeV)', data: frames.map(f => f.potentialMeV), borderColor: '#fbbf24', pointRadius: 0, tension: .18 },
        { label: 'Q-value (MeV)', data: frames.map(() => this.experiment.summary.qValue), borderColor: '#34d399', pointRadius: 0, borderDash: [6, 5], tension: 0 }
      ];
    }
    this.chart.data.labels = labels;
    this.chart.data.datasets = datasets;
    this.chart.update('none');
  }

  updateReport() {
    if (!this.experiment) return;
    const e = this.experiment;
    const a = e.atomA;
    const b = e.atomB;
    const fused = e.fused;
    const references = [
      'NIST atomic weights / ionization energy tables',
      'Coulomb barrier: V ≈ 1.44 Z₁Z₂/r MeV·fm',
      'SEMF binding-energy approximation',
      'Three.js WebGL event-display layer',
      'Chart.js metric panel'
    ];
    this.dom.reportPanel.innerHTML = `
      <h3>Experiment Summary</h3>
      <p><b>${atomLabel(a)}</b> and <b>${atomLabel(b)}</b> were collided under ${e.input.mode === 'mev' ? `${fmtEnergyMeV(e.summary.energyPerNucleonMeV)} / nucleon` : `Mach ${e.input.mach.toFixed(2)}`} conditions. The outcome is <b>${e.summary.outcomeLabel}</b>.</p>
      <h3>Key Computed Values</h3>
      <ul>
        <li>CM kinetic energy: <code>${fmtEnergyMeV(e.summary.keCmMeV)}</code></li>
        <li>Energy per nucleon: <code>${fmtEnergyMeV(e.summary.energyPerNucleonMeV)}</code></li>
        <li>Coulomb barrier: <code>${fmtEnergyMeV(e.summary.barrier)}</code></li>
        <li>Contact radius: <code>${e.summary.contactFm.toFixed(2)} fm</code></li>
        <li>Energy/barrier ratio: <code>${e.summary.energyRatio.toExponential(3)}</code></li>
        <li>Tunneling score: <code>${e.summary.tunnelingScore.toExponential(3)}</code></li>
        <li>Stripped electrons: <code>${e.summary.totalIonized}/${e.summary.totalElectrons}</code></li>
        <li>Estimated Q-value: <code>${fmtEnergyMeV(e.summary.qValue)}</code></li>
      </ul>
      ${fused ? `<h3>Product / Compound Nucleus</h3><p><b>${atomLabel(fused)}</b> · Z=${fused.Z}, N=${fused.N}, q=${fused.charge >= 0 ? '+' : ''}${fused.charge}e · ${fused.known ? fused.name : 'hypothetical nucleus'}</p>` : ''}
      <h3>Observation Interpretation</h3>
      <p>${e.summary.outcomeSub}</p>
      ${e.summary.notes.length ? `<ul>${e.summary.notes.map(n => `<li>${n}</li>`).join('')}</ul>` : ''}
      <h3>Important Limits</h3>
      <p class="note">This simulation is an approximate model for visualization and experiment-prototyping UI. It does not include real cross sections, quantum many-body calculations, molecular dynamics, QCD showers, or detector-response simulation.</p>
      <h3>Built-in References</h3>
      <ul>${references.map(r => `<li>${r}</li>`).join('')}</ul>
    `;
  }

  reportMarkdown() {
    const e = this.experiment;
    if (!e) return '';
    const a = e.atomA;
    const b = e.atomB;
    const fused = e.fused;
    return `# Quantum Collider Studio Report\n\n` +
      `## Inputs\n- Atom A: ${atomLabel(a)} / Z=${a.Z}, N=${a.N}, e=${a.electrons}, charge=${a.charge}\n- Atom B: ${atomLabel(b)} / Z=${b.Z}, N=${b.N}, e=${b.electrons}, charge=${b.charge}\n- Mode: ${e.input.mode}\n- Mach: ${e.input.mach}\n- Energy: ${e.input.energyMev} MeV/u\n- Impact parameter: ${e.input.impact}\n\n` +
      `## Result\n- Outcome: ${e.summary.outcomeLabel}\n- Description: ${e.summary.outcomeSub}\n- CM kinetic energy: ${fmtEnergyMeV(e.summary.keCmMeV)}\n- Energy per nucleon: ${fmtEnergyMeV(e.summary.energyPerNucleonMeV)}\n- Coulomb barrier: ${fmtEnergyMeV(e.summary.barrier)}\n- Contact radius: ${e.summary.contactFm.toFixed(3)} fm\n- Energy/barrier: ${e.summary.energyRatio.toExponential(4)}\n- Tunneling score: ${e.summary.tunnelingScore.toExponential(4)}\n- Ionized electrons: ${e.summary.totalIonized}/${e.summary.totalElectrons}\n- Q-value: ${fmtEnergyMeV(e.summary.qValue)}\n` +
      (fused ? `- Product/compound nucleus: ${atomLabel(fused)} (Z=${fused.Z}, N=${fused.N})\n` : '') +
      `\n## Event stream\n${e.events.map(ev => `- frame ${ev.frame}: ${ev.text}`).join('\n')}\n\n` +
      `## Model limits\nSemi-classical educational model. Use Geant4/FLUKA/ROOT/SRIM/PIC/MD or validated nuclear data for research-grade numerical results.\n`;
  }

  exportCsv() {
    if (!this.experiment) return;
    const header = ['frame','time_s','distance_fm','ke_MeV','coulomb_potential_MeV','ionized_electrons','electrons_remaining','temperature_K','phase'];
    const rows = this.experiment.frames.map(f => [f.index, f.t, f.distanceFm, f.keMeV, f.potentialMeV, f.ionized, f.electronsRemaining, f.tempK, f.phase].join(','));
    downloadText('collider_frames.csv', [header.join(','), ...rows].join('\n'), 'text/csv');
    this.toast('CSV file exported.');
  }

  exportReport() {
    downloadText('collider_report.md', this.reportMarkdown(), 'text/markdown');
    this.toast('Markdown report exported.');
  }

  exportSnapshot() {
    const url = this.renderer.domElement.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = 'collider_snapshot.png';
    a.click();
    this.toast('Current 3D scene saved as PNG.');
  }

  activateTab(name) {
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
    document.querySelectorAll('.tab-panel').forEach(panel => panel.classList.remove('active'));
    $(`tab-${name}`).classList.add('active');
  }

  applyAxisMode() {
    const mode = $('axisMode').value;
    if (!this.camera) return;
    if (mode === 'xy') {
      this.camera.position.set(0, 0, 18);
      this.controls.target.set(0, 0, 0);
    } else if (mode === 'xz') {
      this.camera.position.set(0, 18, 0.01);
      this.controls.target.set(0, 0, 0);
    } else if (mode === 'yz') {
      this.camera.position.set(18, 0.01, 0);
      this.controls.target.set(0, 0, 0);
    } else {
      if (!this.experiment || this.frame === 0) this.camera.position.set(10, 6.4, 11.5);
      this.controls.target.set(0, 0, 0);
    }
    this.controls.update();
  }

  togglePlay() {
    if (this.isPlaying) this.pause();
    else this.play();
  }

  play() {
    this.isPlaying = true;
    $('btnPlay').textContent = 'Ⅱ';
    $('btnRunTop').textContent = 'Running';
    this.dom.runState.textContent = 'Running';
    if (this.experiment && this.frame >= this.experiment.frames.length - 2) this.setFrame(0);
  }

  pause() {
    this.isPlaying = false;
    $('btnPlay').textContent = '▶';
    $('btnRunTop').textContent = '▶ Run';
    this.dom.runState.textContent = 'Paused';
  }

  animate(time) {
    requestAnimationFrame((t) => this.animate(t));
    const dt = this.lastTime ? Math.min(0.08, (time - this.lastTime) / 1000) : 0;
    this.lastTime = time;
    this.controls.update();
    for (const obj of this.atomElectronObjects) obj.orbit.rotation.z += obj.speed * dt;
    this.atomAGroup.rotation.y += 0.08 * dt;
    this.atomBGroup.rotation.y -= 0.08 * dt;
    this.fusedGroup.rotation.y += 0.18 * dt;
    this.fieldGroup.rotation.x += 0.05 * dt;
    this.fieldGroup.rotation.y += 0.07 * dt;
    if (this.isPlaying && this.experiment) {
      const warp = Number($('timeWarp').value) || 1;
      const next = this.frame + Math.max(1, Math.round(dt * 60 * warp));
      if (next >= this.experiment.frames.length - 1) {
        this.setFrame(this.experiment.frames.length - 1);
        this.pause();
      } else {
        this.setFrame(next);
      }
    }
    this.renderer.render(this.scene, this.camera);
    this.fpsFrames++;
    if (time - this.fpsLast > 600) {
      const fps = this.fpsFrames / ((time - this.fpsLast) / 1000);
      this.dom.fpsBadge.textContent = fps.toFixed(0);
      this.fpsLast = time;
      this.fpsFrames = 0;
    }
  }

  resize() {
    const rect = this.dom.canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  toast(message) {
    this.dom.toast.textContent = message;
    this.dom.toast.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.dom.toast.classList.remove('show'), 2600);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  try {
    window.colliderApp = new ColliderApp();
  } catch (err) {
    console.error(err);
    const toast = $('toast');
    toast.textContent = `Initialization error: ${err.message}`;
    toast.classList.add('show');
  }
});
