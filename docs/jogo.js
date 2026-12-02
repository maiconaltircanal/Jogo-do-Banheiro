// Tela do Jogo do Banheiro: fluxo, cronômetro, toque/mouse e desenho em canvas.
"use strict";

const canvas = document.getElementById("jogo");
const ctx = canvas.getContext("2d");

const GOLD = "#f0be1e";
const FONT = '"Segoe UI", -apple-system, system-ui, Roboto, "Helvetica Neue", Arial, sans-serif';
const TIER_COLORS = ["#f5c828", "#46d264", "#5aaaf0", "#f08c32", "#ff5aaa"];

// ---------- estado ----------

const S = {
  state: "intro",        // intro | playing | chosen | result
  scenes: [],
  current: 0,
  intro: null,
  resultado: null,
  hover: -1,
  mouse: { x: -1, y: -1 },
  sceneStart: 0,
  pausedAt: 0,
  pauseUntil: 0,
  lastTick: Infinity,
  toast: null,
  buttons: {},
  preview: null,
};

// ---------- layout (unidades lógicas; a cena tem 700 de altura) ----------

const L = { W: 1100, H: 700, ui: 1, oy: 0, portrait: false, s: 1, offX: 0, offY: 0, dpr: 1, cssW: 0, cssH: 0 };

function resize() {
  const r = canvas.getBoundingClientRect();
  const w = Math.max(1, r.width), h = Math.max(1, r.height);
  L.cssW = w; L.cssH = h;
  L.dpr = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = Math.round(w * L.dpr);
  canvas.height = Math.round(h * L.dpr);
  L.portrait = w / h < 1.25;
  if (L.portrait) {
    L.W = 1100;
    L.H = Math.max(700, 1100 * h / w);
    L.ui = Math.max(1, Math.min(2.2, (L.H / 700) * 0.7));
    L.oy = Math.max(184 * L.ui - 150, (L.H - 700) / 2);
  } else {
    L.W = Math.max(1100, 700 * w / h);
    L.H = Math.max(700, L.W * h / w);
    L.ui = 1;
    L.oy = (L.H - 700) / 2;
  }
  L.s = Math.min(w / L.W, h / L.H);
  L.offX = (w - L.W * L.s) / 2;
  L.offY = (h - L.H * L.s) / 2;
}

const FLOOR = () => L.oy + 560;
const headerH = () => (L.portrait ? 110 : 90) * L.ui;

function slotRect(i, s) {
  const m = L.portrait ? 25 : 60;
  const left = m, right = s.stall ? L.W - 215 : L.W - m;
  const slot = Math.min(140, (right - left) / s.n);
  const x0 = left + (right - left - slot * s.n) / 2;
  return { x: x0 + i * slot, y: L.oy + 170, w: slot, h: 450 };
}
function stallRect() { return { x: L.W - 195, y: L.oy + 175, w: 150, h: 560 + 30 - 175 }; }
function urinalWidth(s) { return Math.min(74, slotRect(0, s).w * 0.62); }
function inside(p, r) { return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h; }

// Em retrato a cena ganha zoom: quanto menos mictórios, maior. Em paisagem fica 1:1.
function sceneFrame(s) {
  if (!L.portrait) return { z: 1, sx: 0, sy: L.oy, SW: L.W };
  const u = L.ui, top = headerH() + 96 * u;            // cabeçalho + cronômetro + faixa de aviso
  const need = 25 + s.n * 95 + (s.stall ? 215 : 25);   // largura mínima confortável
  const z = Math.min(1100 / Math.max(need, 1), (L.H - top) / 540, 2.2);
  const SW = 1100 / z;
  const sy = top + (L.H - top - 520 * z) / 2 - 150 * z; // conteúdo da cena vai de y=150 a ~670
  return { z, sx: 0, sy, SW };
}

// Executa fn com o canvas e o layout no sistema de coordenadas da cena.
function withScene(s, fn) {
  const f = sceneFrame(s), W = L.W, oy = L.oy;
  ctx.save();
  ctx.translate(f.sx, f.sy);
  ctx.scale(f.z, f.z);
  L.W = f.SW; L.oy = 0;
  try { return fn(f); } finally { L.W = W; L.oy = oy; ctx.restore(); }
}

function hitTest(p, s) {
  return withScene(s, f => {
    const q = { x: (p.x - f.sx) / f.z, y: (p.y - f.sy) / f.z };
    if (s.stall && inside(q, stallRect())) return STALL;
    for (let i = 0; i < s.n; i++) if (inside(q, slotRect(i, s))) return i;
    return -1;
  });
}

// ---------- som (Web Audio, liberado no primeiro toque) ----------

let audio = null;
function ensureAudio() {
  try {
    if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === "suspended") audio.resume();
  } catch (e) { audio = null; }
}
function beep(freq, dur, type = "sine", vol = 0.2, delay = 0) {
  if (!audio) return;
  const t = audio.currentTime + delay;
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(audio.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}
const Som = {
  tic: alt => beep(alt ? 900 : 1400, 0.05, "square", 0.08),
  ocupado: () => beep(200, 0.15, "square", 0.12),
  escolha: () => beep(520, 0.08, "triangle", 0.15),
  tempo: () => { beep(160, 0.45, "sawtooth", 0.2); beep(110, 0.5, "sawtooth", 0.2, 0.2); },
  bom: () => { beep(660, 0.15, "triangle", 0.2); beep(880, 0.3, "triangle", 0.2, 0.15); },
  ruim: () => { beep(330, 0.2, "triangle", 0.2); beep(220, 0.4, "triangle", 0.2, 0.2); },
};

// ---------- métricas (contador público gratuito: só guarda dois números) ----------

const CONTADOR = {
  base: "https://abacus.jasoncameron.dev",
  // testes locais usam outro contador para não poluir os números reais
  ns: /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? "jogo-do-banheiro-maiconaltircanal-teste" : "jogo-do-banheiro-maiconaltircanal",
};
const Metricas = { jogadores: null, partidas: null };

async function contador(acao, chave) {
  try {
    const r = await fetch(`${CONTADOR.base}/${acao}/${CONTADOR.ns}/${chave}`, { cache: "no-store" });
    if (!r.ok) return null;
    const j = await r.json();
    return typeof j.value === "number" ? j.value : null;
  } catch (e) { return null; }
}

// Conta a pessoa uma vez por aparelho e lê o total de partidas.
async function iniciarMetricas() {
  let novo = false;
  try { novo = !localStorage.getItem("jdb-jogador-contado"); } catch (e) {}
  const jog = await contador(novo ? "hit" : "get", "jogadores");
  if (novo && jog !== null) { try { localStorage.setItem("jdb-jogador-contado", "1"); } catch (e) {} }
  Metricas.jogadores = jog;
  Metricas.partidas = await contador("get", "partidas");
}

function contarPartida() {
  contador("hit", "partidas").then(v => { if (v !== null) Metricas.partidas = v; });
}

function textoMetricas() {
  const { jogadores, partidas } = Metricas;
  if (partidas === null && jogadores === null) return "";
  const fmt = v => v.toLocaleString("pt-BR");
  const p = partidas || 0, j = jogadores || 0;
  return `🚽 ${fmt(p)} ${p === 1 ? "partida jogada" : "partidas jogadas"} por ${fmt(j)} ${j === 1 ? "pessoa" : "pessoas"}`;
}

// Contato com o desenvolvedor (abre o WhatsApp direto)
const WHATSAPP = "5545999502838";
function abrirWhatsApp() {
  const msg = "Olá! Joguei o " + CONFIG.titulo + " e queria falar com o desenvolvedor.";
  window.open("https://wa.me/" + WHATSAPP + "?text=" + encodeURIComponent(msg), "_blank");
}

// ---------- fluxo ----------

function now() { return performance.now(); }

function startGame() {
  S.scenes = Generator.makeGame(CONFIG);
  S.current = 0;
  beginScene();
}

function beginScene() {
  S.hover = -1;
  S.lastTick = Infinity;
  S.state = "playing";
  S.sceneStart = now();
}

function elapsed() { return (now() - S.sceneStart) / 1000; }

function choose(choice) {
  const s = S.scenes[S.current];
  s.chosen = choice;
  s.elapsed = choice === TIMEOUT ? s.limit : elapsed();
  s.evaluate();
  if (s.timedOut) Som.tempo(); else Som.escolha();
  S.state = "chosen";
  S.pauseUntil = now() + (s.timedOut ? 1800 : 1100);
}

function tick() {
  if (S.state === "playing") {
    const s = S.scenes[S.current];
    const remaining = s.limit - elapsed();
    if (remaining <= 0) choose(TIMEOUT);
    else if (remaining <= 2) {
      const half = Math.ceil(remaining * 2);
      if (half < S.lastTick) { S.lastTick = half; Som.tic(half % 2 === 0); }
    }
  } else if (S.state === "chosen" && now() >= S.pauseUntil) {
    S.current++;
    if (S.current < S.scenes.length) beginScene();
    else {
      S.resultado = calcularResultado(S.scenes, CONFIG);
      S.state = "result";
      contarPartida();
      if (S.resultado.nivel <= 1) Som.bom(); else Som.ruim();
    }
  }
}

// pausa o cronômetro se o jogador sair do app no meio da cena
document.addEventListener("visibilitychange", () => {
  if (document.hidden) S.pausedAt = now();
  else if (S.pausedAt) {
    const gap = now() - S.pausedAt;
    S.sceneStart += gap;
    S.pauseUntil += gap;
    S.pausedAt = 0;
  }
});

// ---------- entrada ----------

function toLogical(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left - L.offX) / L.s, y: (e.clientY - r.top - L.offY) / L.s };
}

canvas.addEventListener("pointerdown", e => {
  e.preventDefault();
  ensureAudio();
  const p = toLogical(e);
  S.mouse = p;
  const b = S.buttons;
  if (S.state === "intro") {
    if (b.start && inside(p, b.start)) startGame();
  } else if (S.state === "result") {
    if (b.again && inside(p, b.again)) startGame();
  } else if (S.state === "playing") {
    const s = S.scenes[S.current];
    const i = hitTest(p, s);
    if (i === -1) return;
    if (i !== STALL && s.occ[i]) {
      Som.ocupado();
      S.toast = { text: "Ocupado!", x: p.x, y: p.y, until: now() + 800 };
      return;
    }
    choose(i);
  }
});

canvas.addEventListener("pointermove", e => {
  if (e.pointerType !== "mouse") return;
  const p = toLogical(e);
  S.mouse = p;
  let clickable = false;
  S.hover = -1;
  if (S.state === "playing") {
    const s = S.scenes[S.current];
    S.hover = hitTest(p, s);
    clickable = S.hover === STALL || (S.hover >= 0 && !s.occ[S.hover]);
  } else {
    clickable = Object.values(S.buttons).some(r => r && inside(p, r));
  }
  canvas.style.cursor = clickable ? "pointer" : "default";
});

document.addEventListener("keydown", e => {
  if (e.key === "Enter" && (S.state === "intro" || S.state === "result")) { ensureAudio(); startGame(); }
});

// ---------- desenho: utilitários ----------

function font(size, bold) { return (bold ? "bold " : "") + Math.round(size) + "px " + FONT; }

function rr(x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function fillRR(x, y, w, h, r, color) { rr(x, y, w, h, r); ctx.fillStyle = color; ctx.fill(); }

// Desenha texto (com \n) dentro de um retângulo, reduzindo a fonte se não couber na largura.
function textBox(str, r, size, bold, color, align = "center", lineGap = 1.25) {
  const lines = String(str).split("\n");
  ctx.font = font(size, bold);
  const widest = Math.max(...lines.map(l => ctx.measureText(l).width));
  if (widest > r.w) { size = size * r.w / widest; ctx.font = font(size, bold); }
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  const x = align === "center" ? r.x + r.w / 2 : align === "right" ? r.x + r.w : r.x;
  const total = lines.length * size * lineGap;
  let y = r.y + r.h / 2 - total / 2 + size * lineGap / 2;
  for (const l of lines) { ctx.fillText(l, x, y); y += size * lineGap; }
}

function shadowText(str, r, size, color) {
  textBox(str, { x: r.x + 3, y: r.y + 3, w: r.w, h: r.h }, size, true, "rgba(0,0,0,0.6)");
  textBox(str, r, size, true, color);
}

function wrap(str, maxW, size, bold) {
  ctx.font = font(size, bold);
  const words = str.split(" "), lines = [];
  let line = "";
  for (const w of words) {
    const t = line ? line + " " + w : w;
    if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines.join("\n");
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const c = v => Math.max(0, Math.min(255, v + amt));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

// ---------- desenho: cenário ----------

function drawRoom(s) {
  const f = s ? sceneFrame(s) : { z: 1, sy: L.oy };
  const floor = f.sy + 560 * f.z;
  ctx.fillStyle = "#d6e6e2";
  ctx.fillRect(0, 0, L.W, floor);
  ctx.strokeStyle = "#bed2ce";
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = 0; x < L.W; x += 46) { ctx.moveTo(x, 0); ctx.lineTo(x, floor); }
  for (let y = floor % 46; y < floor; y += 46) { ctx.moveTo(0, y); ctx.lineTo(L.W, y); }
  ctx.stroke();
  ctx.fillStyle = "#46828c";
  ctx.fillRect(0, f.sy + 128 * f.z, L.W, 14);

  const tile = 50;
  for (let y = floor, row = 0; y < L.H; y += tile, row++)
    for (let x = 0, col = 0; x < L.W; x += tile, col++) {
      ctx.fillStyle = (row + col) % 2 === 0 ? "#464850" : "#696c76";
      ctx.fillRect(x, y, tile + 1, tile + 1);
    }
  ctx.fillStyle = "#283c41";
  ctx.fillRect(0, floor - 8, L.W, 10);
}

function drawUrinal(cx, uw, number) {
  const oy = L.oy;
  ctx.fillStyle = "#a5aaaf";
  ctx.fillRect(cx - 4, oy + 228, 8, 62);
  ctx.fillStyle = "#c8cdd2";
  ctx.beginPath(); ctx.arc(cx, oy + 241, 9, 0, Math.PI * 2); ctx.fill();

  const px = cx - uw / 2, py = oy + 285, ph = 178;
  const g = ctx.createLinearGradient(px, 0, px + uw, 0);
  g.addColorStop(0, "#ffffff"); g.addColorStop(1, "#d7dee2");
  rr(px, py, uw, ph, uw * 0.45);
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = "#96a0a5"; ctx.lineWidth = 2; ctx.stroke();

  ctx.fillStyle = "#cddae0";
  ctx.beginPath(); ctx.ellipse(cx, oy + 398, uw * 0.32, 46, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#96a0a5";
  ctx.beginPath(); ctx.ellipse(cx, oy + 431.5, 6, 3.5, 0, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = "#283c41";
  ctx.beginPath(); ctx.arc(cx, oy + 199, 17, 0, Math.PI * 2); ctx.fill();
  textBox(String(number), { x: cx - 17, y: oy + 182, w: 34, h: 34 }, 16, true, "#fff");
}

function drawDivider(x) {
  const y = L.oy + 262;
  const g = ctx.createLinearGradient(x - 6, 0, x + 6, 0);
  g.addColorStop(0, "#ebf0f2"); g.addColorStop(1, "#aab6bc");
  rr(x - 6, y, 12, 250, 5);
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = "#6e7d82"; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = "#6e7d82";
  ctx.fillRect(x - 9, y + 8, 18, 8);
}

function youTag(cx, y) {
  fillRR(cx - 36, y, 72, 28, 8, GOLD);
  textBox("VOCÊ", { x: cx - 36, y, w: 72, h: 28 }, 16, true, "#000");
}

function drawPerson(cx, uw, shirt, player) {
  const s = uw / 70, oy = L.oy, floor = FLOOR();
  ctx.fillStyle = player ? "#1e1e23" : "#2d416e";
  ctx.fillRect(cx - 16 * s, oy + 495, 14 * s, floor + 30 - (oy + 495));
  ctx.fillRect(cx + 2 * s, oy + 495, 14 * s, floor + 30 - (oy + 495));
  ctx.fillStyle = "#191919";
  ctx.beginPath(); ctx.ellipse(cx - 10 * s, floor + 28, 10 * s, 6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(cx + 10 * s, floor + 28, 10 * s, 6, 0, 0, Math.PI * 2); ctx.fill();
  fillRR(cx - 28 * s, oy + 382, 56 * s, 128, 16 * s, shirt);
  ctx.fillStyle = shade(shirt, -40);
  ctx.fillRect(cx - 30 * s, oy + 396, 9 * s, 70);
  ctx.fillRect(cx + 21 * s, oy + 396, 9 * s, 70);
  ctx.fillStyle = "#e8c09e";
  ctx.fillRect(cx - 7 * s, oy + 370, 14 * s, 16);
  ctx.beginPath(); ctx.ellipse(cx, oy + 355, 20 * s, 21, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#462d1e";
  ctx.beginPath(); ctx.ellipse(cx, oy + 353, 21 * s, 22, 0, Math.PI, Math.PI * 2); ctx.fill();
  if (player) youTag(cx, oy + 296);
}

function drawStall(occupied) {
  const r = stallRect();
  ctx.fillStyle = "#465f69";
  ctx.fillRect(r.x, r.y, r.w, r.h - 24);
  const d = { x: r.x + 14, y: r.y + 14, w: r.w - 28, h: r.h - 44 };

  // vão escuro (aparece na fresta da porta entreaberta)
  let g = ctx.createLinearGradient(0, d.y, 0, d.y + d.h);
  g.addColorStop(0, "#12181c"); g.addColorStop(1, "#303c42");
  ctx.fillStyle = g;
  ctx.fillRect(d.x, d.y, d.w, d.h);

  const gap = occupied ? 0 : 30, inset = occupied ? 0 : 7;
  ctx.beginPath();
  ctx.moveTo(d.x, d.y);
  ctx.lineTo(d.x + d.w - gap, d.y + inset);
  ctx.lineTo(d.x + d.w - gap, d.y + d.h - inset);
  ctx.lineTo(d.x, d.y + d.h);
  ctx.closePath();
  g = ctx.createLinearGradient(d.x, 0, d.x + d.w, 0);
  g.addColorStop(0, "#7da0af"); g.addColorStop(1, "#506e7a");
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = "#2d4148"; ctx.lineWidth = 3; ctx.stroke();
  ctx.strokeRect(d.x, d.y, d.w, d.h);

  ctx.fillStyle = "#2d4148";
  ctx.fillRect(r.x, r.y + r.h - 24, 10, 24);
  ctx.fillRect(r.x + r.w - 10, r.y + r.h - 24, 10, 24);

  const pw = d.w - gap, pcx = d.x + pw / 2;
  fillRR(pcx - 24, d.y + 26, 48, 28, 6, "#fff");
  textBox("WC", { x: pcx - 24, y: d.y + 26, w: 48, h: 28 }, 16, true, "#2d4148");
  ctx.fillStyle = "#d2d7dc";
  ctx.fillRect(d.x + pw - 20, d.y + d.h / 2 + 62, 12, 8);

  const st = { x: d.x + 8, y: d.y + d.h / 2 - 40, w: pw - 16, h: 36 };
  fillRR(st.x, st.y, st.w, st.h, 8, occupied ? "#cd2d2d" : "#2daf55");
  rr(st.x, st.y, st.w, st.h, 8);
  ctx.strokeStyle = "rgba(255,255,255,0.6)"; ctx.lineWidth = 2; ctx.stroke();
  textBox(occupied ? "OCUPADO" : "LIVRE", st, occupied ? 16 : 21, true, "#fff");

  textBox("CABINE", { x: r.x, y: r.y - 2, w: r.w, h: 18 }, 13, true, "#fff");
  if (occupied) {
    youTag(r.x + r.w / 2, d.y + d.h / 2 + 12);
    ctx.fillStyle = "#191919";
    ctx.beginPath(); ctx.ellipse(r.x + r.w / 2 - 13, r.y + r.h - 8, 11, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(r.x + r.w / 2 + 13, r.y + r.h - 8, 11, 6, 0, 0, Math.PI * 2); ctx.fill();
  }
}

function highlight(r) {
  rr(r.x, r.y, r.w, r.h, 16);
  ctx.fillStyle = "rgba(80,160,255,0.27)"; ctx.fill();
  ctx.strokeStyle = "rgba(60,130,230,0.8)"; ctx.lineWidth = 3; ctx.stroke();
}

function drawBathroom(s, interactive) {
  withScene(s, () => drawBathroomInner(s, interactive));
}

function drawBathroomInner(s, interactive) {
  const hovering = interactive && S.state === "playing";
  const uw = urinalWidth(s);
  if (hovering && S.hover >= 0 && S.hover < s.n && !s.occ[S.hover]) {
    const sl = slotRect(S.hover, s);
    highlight({ x: sl.x + 4, y: L.oy + 176, w: sl.w - 8, h: 440 });
  }
  if (s.stall && hovering && S.hover === STALL) {
    const st = stallRect();
    highlight({ x: st.x - 8, y: st.y - 8, w: st.w + 16, h: st.h + 16 });
  }
  for (let i = 0; i < s.n; i++) { const sl = slotRect(i, s); drawUrinal(sl.x + sl.w / 2, uw, i + 1); }
  for (let i = 0; i < s.n - 1; i++) if (s.div[i]) drawDivider(slotRect(i + 1, s).x);
  for (let i = 0; i < s.n; i++) {
    const sl = slotRect(i, s), cx = sl.x + sl.w / 2;
    if (s.occ[i]) drawPerson(cx, uw, s.shirts[i], false);
    else if (i === s.chosen) drawPerson(cx, uw, GOLD, true);
  }
  if (s.stall) drawStall(s.stallChosen);
}

// ---------- desenho: jogo ----------

function drawHeader() {
  const u = L.ui, hh = headerH();
  ctx.fillStyle = "rgba(25,35,40,0.9)";
  ctx.fillRect(0, 0, L.W, hh);
  const rowH = L.portrait ? 70 * u : hh;
  textBox("CENA " + (S.current + 1) + " DE " + S.scenes.length, { x: 30, y: 0, w: 400 * u, h: rowH }, 26 * u, true, GOLD, "left");
  const instr = "Clique onde você vai mijar";
  if (L.portrait) textBox(instr, { x: 30, y: rowH - 6 * u, w: L.W - 60, h: hh - rowH }, 17 * u, false, "#fff");
  else textBox(instr, { x: 250, y: 0, w: L.W - 500, h: hh }, 19, false, "#fff");

  const n = S.scenes.length, dot = 18 * u, gap = 10 * u;
  const x0 = L.W - 30 - n * (dot + gap) + gap;
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = i < S.current ? GOLD : i === S.current ? "#fff" : "rgba(255,255,255,0.35)";
    ctx.beginPath(); ctx.arc(x0 + i * (dot + gap) + dot / 2, rowH / 2, dot / 2, 0, Math.PI * 2); ctx.fill();
  }
}

function drawClock(s) {
  const u = L.ui, y = headerH();
  const remaining = S.state === "playing" ? Math.max(0, s.limit - elapsed()) : Math.max(0, s.limit - s.elapsed);
  const frac = remaining / s.limit;
  ctx.fillStyle = "rgba(20,28,32,0.8)";
  ctx.fillRect(0, y, L.W, 16 * u);
  const c = frac > 0.5 ? "#46c864" : frac > 0.25 ? GOLD : "#e63c3c";
  ctx.fillStyle = c;
  ctx.fillRect(0, y + 2 * u, L.W * frac, 12 * u);
  const tr = { x: L.W - 94 * u, y: y + 14 * u, w: 84 * u, h: 30 * u };
  fillRR(tr.x, tr.y, tr.w, tr.h, 8, "rgba(20,28,32,0.8)");
  textBox(remaining.toFixed(1).replace(".", ",") + " s", tr, 16 * u, true, c);
}

function banner(text, bg) {
  const u = L.ui, size = 21 * u;
  ctx.font = font(size, true);
  const w = Math.min(L.W - 40, ctx.measureText(text).width + 60 * u);
  const r = { x: L.W / 2 - w / 2, y: headerH() + 22 * u, w, h: 52 * u };
  fillRR(r.x, r.y, r.w, r.h, 14, bg);
  textBox(text, { x: r.x + 20, y: r.y, w: r.w - 40, h: r.h }, size, true, "#fff");
}

function drawScene() {
  const s = S.scenes[S.current];
  drawBathroom(s, true);
  if (s.timedOut) withScene(s, () => {
    ctx.fillStyle = "rgba(240,205,40,0.75)";
    ctx.beginPath(); ctx.ellipse(L.W / 2, FLOOR() + 83, 150, 23, 0, 0, Math.PI * 2); ctx.fill();
  });
  drawHeader();
  drawClock(s);

  if (S.state === "chosen") {
    if (s.timedOut) banner("Tempo esgotado! Não aguentou e mijou na calça...", "rgba(190,40,40,0.92)");
    else banner("Escolha registrada...", "rgba(25,35,40,0.9)");
  } else {
    let tip = null;
    if (S.toast && now() < S.toast.until) tip = S.toast;
    else if (S.hover >= 0 && S.hover < s.n && s.occ[S.hover]) tip = { text: "Ocupado!", x: S.mouse.x, y: S.mouse.y };
    if (tip) {
      const w = 150, h = 42;
      const r = { x: Math.min(L.W - w - 10, Math.max(10, tip.x - w / 2)), y: tip.y - 70, w, h };
      fillRR(r.x, r.y, r.w, r.h, 10, "rgba(180,40,40,0.92)");
      textBox(tip.text, r, 18, true, "#fff");
    }
  }
}

// ---------- desenho: telas ----------

function overlay(alpha) {
  ctx.fillStyle = `rgba(15,20,25,${alpha})`;
  ctx.fillRect(0, 0, L.W, L.H);
}

function button(key, r, label, color) {
  S.buttons[key] = r;
  const hot = inside(S.mouse, r);
  fillRR(r.x, r.y, r.w, r.h, 16, hot ? shade(color, 30) : color);
  rr(r.x, r.y, r.w, r.h, 16);
  ctx.strokeStyle = "rgba(0,0,0,0.45)"; ctx.lineWidth = 2; ctx.stroke();
  textBox(label, { x: r.x + 10, y: r.y, w: r.w - 20, h: r.h }, 26 * L.ui, true, "#000");
}

function drawIntro() {
  drawBathroom(S.intro, false);
  overlay(0.75);
  const u = L.ui, W = L.W;
  const t = Math.max(0, (L.H - 600 * u) / 2 - 20 * u);
  shadowText(CONFIG.titulo, { x: 20, y: t + 40 * u, w: W - 40, h: 90 * u }, 58 * u, GOLD);
  textBox(CONFIG.subtitulo, { x: 20, y: t + 130 * u, w: W - 40, h: 40 * u }, 21 * u, false, "#fff");

  const bw = Math.min(W - 60, 700 * u), box = { x: W / 2 - bw / 2, y: t + 195 * u, w: bw, h: 260 * u };
  fillRR(box.x, box.y, box.w, box.h, 18, "rgba(35,45,50,0.8)");
  rr(box.x, box.y, box.w, box.h, 18);
  ctx.strokeStyle = "rgba(255,255,255,0.4)"; ctx.lineWidth = 2; ctx.stroke();
  const rules =
    "Você vai passar por " + CONFIG.cenas + " cenas de banheiro.\n\n" +
    "Em cada uma, toque no mictório onde você vai mijar.\n" +
    "Às vezes a cabine também é uma opção.\n\n" +
    "Decida rápido: o tempo está correndo.\n" +
    "No final, o seu ranking.";
  textBox(rules, { x: box.x + 24, y: box.y, w: box.w - 48, h: box.h }, 21 * u, false, "#fff");

  S.buttons = {};
  button("start", { x: W / 2 - 140 * u, y: t + 495 * u, w: 280 * u, h: 76 * u }, "COMEÇAR", GOLD);
  const m = textoMetricas();
  if (m) textBox(m, { x: 30, y: t + 584 * u, w: W - 60, h: 34 * u }, 18 * u, true, "rgba(255,255,255,0.85)");
  textBox("v" + VERSAO, { x: W - 130, y: L.H - 44, w: 110, h: 30 }, 15, true, "rgba(255,255,255,0.6)", "right");
}

function drawResult() {
  overlay(0.86);
  const r = S.resultado, u = L.ui, W = L.W;
  const main = TIER_COLORS[r.nivel];
  S.buttons = {};

  const n = S.scenes.length;
  const contentH = (186 + (r.dicaCabine ? 75 : 0) + n * 104 + 82 + 70) * u;
  let y = L.portrait ? Math.max(20, (L.H - contentH) / 2) : (L.H - 700) / 2 + 22;
  shadowText(r.titulo, { x: 30, y, w: W - 60, h: 110 * u }, 80 * u, main); y += 108 * u;
  textBox(r.mensagem, { x: 30, y, w: W - 60, h: 36 * u }, 21 * u, false, "#fff"); y += 36 * u;
  let placar = "Pontuação: " + r.total + " de " + r.maximo;
  if (r.grave) placar += "   •   Falta grave na cena " + (r.cenaGrave + 1);
  textBox(placar, { x: 30, y, w: W - 60, h: 36 * u }, 21 * u, true, GOLD); y += 42 * u;

  if (r.dicaCabine) {
    const dw = Math.min(W - 60, 820 * u);
    const txt = wrap("Dica: quando todo mictório livre está colado em alguém, a CABINE é a saída honrosa.", dw - 40, 16 * u, true);
    const lines = txt.split("\n").length;
    const dh = (16 + lines * 21) * u;
    fillRR(W / 2 - dw / 2, y, dw, dh, 10, "rgba(45,140,75,0.9)");
    textBox(txt, { x: W / 2 - dw / 2 + 20, y, w: dw - 40, h: dh }, 16 * u, true, "#fff");
    y += dh + 8 * u;
  }

  const rowW = L.portrait ? W - 60 : Math.min(940, W - 160);
  const rowX = W / 2 - rowW / 2;
  const rowH = L.portrait ? 104 * u : Math.min(64, ((L.H - 700) / 2 + 600 - y) / n);
  for (let i = 0; i < n; i++) drawResultRow(S.scenes[i], i, { x: rowX, y: y + i * rowH + 3, w: rowW, h: rowH - 6 });
  y += n * rowH + 14 * u;

  const bh = 68 * u, bw = Math.min(280 * u, (W - 90) / 2);
  if (!L.portrait) y = (L.H - 700) / 2 + 612;
  button("again", { x: W / 2 - bw - 10, y, w: bw, h: bh }, "JOGAR DE NOVO", GOLD);
  button("share", { x: W / 2 + 10, y, w: bw, h: bh }, "COMPARTILHAR", "#c8cdd2");

  const zap = L.portrait
    ? { x: W / 2 - 230 * u, y: y + bh + 18 * u, w: 460 * u, h: 50 * u }
    : { x: W / 2 + bw + 30, y: y + 14, w: Math.min(250, W - (W / 2 + bw + 30) - 20), h: 40 };
  if (zap.w > 120) linkButton("zap", zap, "💬 Fale com o desenvolvedor");
}

// Botão discreto (contorno verde), para o contato.
function linkButton(key, r, label) {
  S.buttons[key] = r;
  const hot = inside(S.mouse, r);
  fillRR(r.x, r.y, r.w, r.h, r.h / 2, hot ? "rgba(37,211,102,0.25)" : "rgba(37,211,102,0.1)");
  rr(r.x, r.y, r.w, r.h, r.h / 2);
  ctx.strokeStyle = "rgba(37,211,102,0.8)"; ctx.lineWidth = 2; ctx.stroke();
  textBox(label, { x: r.x + 12, y: r.y, w: r.w - 24, h: r.h }, (L.portrait ? 18 : 15) * L.ui, true, "#6ee69a");
}

function drawResultRow(s, index, row) {
  const u = L.ui;
  fillRR(row.x, row.y, row.w, row.h, 10, s.grave ? "rgba(110,30,60,0.75)" : "rgba(40,50,58,0.65)");
  const line1 = L.portrait ? { y: row.y + 4 * u, h: row.h * 0.5 } : { y: row.y, h: row.h };
  textBox("Cena " + (index + 1), { x: row.x + 16, y: line1.y, w: 110 * u, h: line1.h }, 20 * u, true, "#fff", "left");

  // mini mapa: cinza = livre, azul = ocupado, amarelo = você; traço branco = divisória; porta = cabine
  const sq = Math.min(24 * u, line1.h - 16), gap = 5 * u;
  const mx = row.x + 26 + 110 * u, my = line1.y + (line1.h - sq) / 2;
  for (let k = 0; k < s.n; k++) {
    const c = s.occ[k] ? "#4678c8" : k === s.chosen ? GOLD : "#c8cdd2";
    fillRR(mx + k * (sq + gap), my, sq, sq, 5, c);
    if (k < s.n - 1 && s.div[k]) { ctx.fillStyle = "#fff"; ctx.fillRect(mx + k * (sq + gap) + sq + 1, my - 4, 3, sq + 8); }
  }
  if (s.stall) {
    const st = { x: mx + s.n * (sq + gap) + 8, y: my - 3, w: sq * 0.8, h: sq + 6 };
    fillRR(st.x, st.y, st.w, st.h, 3, s.stallChosen ? GOLD : "#7a9baa");
    textBox("C", st, 13 * u, true, "#1e282d");
  }

  const comment = s.ignorouCabine ? "Colou no parceiro — a cabine estava livre!"
    : s.comment + (s.bonus ? "  + Decidido" : "");
  const cc = s.grave ? "#ff6eb4" : s.points >= 100 ? "#5adc78" : s.points > 0 ? "#f0c85a" : "#ff826e";
  if (L.portrait) {
    textBox(comment, { x: row.x + 16, y: row.y + row.h * 0.5, w: row.w - 32, h: row.h * 0.46 }, 18 * u, true, cc, "left");
    textBox(String(s.points), { x: row.x + row.w - 120 * u, y: line1.y, w: 104 * u, h: line1.h }, 30 * u, true, "#fff", "right");
  } else {
    const cx = row.x + 500;
    textBox(comment, { x: cx, y: row.y, w: row.w - (cx - row.x) - 90, h: row.h }, 16, true, cc, "left");
    textBox(String(s.points), { x: row.x + row.w - 90, y: row.y, w: 74, h: row.h }, 28, true, "#fff", "right");
  }
}

// ---------- compartilhar ----------

canvas.addEventListener("pointerup", e => {
  if (S.state === "result" && S.buttons.zap && inside(toLogical(e), S.buttons.zap)) { abrirWhatsApp(); return; }
  if (S.state !== "result" || !S.buttons.share || !inside(toLogical(e), S.buttons.share)) return;
  const r = S.resultado;
  const texto = `${r.titulo} — fiz ${r.total} de ${r.maximo} pontos no ${CONFIG.titulo}. Duvido você fazer mais!`;
  const url = location.href.split("?")[0];
  if (navigator.share) navigator.share({ title: CONFIG.titulo, text: texto, url }).catch(() => {});
  else if (navigator.clipboard) {
    navigator.clipboard.writeText(texto + " " + url).then(() => {
      S.toast = { text: "Link copiado!", x: S.buttons.share.x + S.buttons.share.w / 2, y: S.buttons.share.y, until: now() + 1500 };
    }).catch(() => {});
  }
});

// ---------- laço principal ----------

function render() {
  const d = L.dpr;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#1e2a2e";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(d * L.s, 0, 0, d * L.s, d * L.offX, d * L.offY);
  const cenaAtual = S.state === "intro" ? S.intro : (S.state === "playing" || S.state === "chosen") ? S.scenes[S.current] : null;
  drawRoom(cenaAtual);
  if (S.state === "intro") drawIntro();
  else if (S.state === "result") {
    drawResult();
    if (S.toast && now() < S.toast.until) {
      const t = S.toast, w = 220, h = 44;
      fillRR(t.x - w / 2, t.y - h - 10, w, h, 10, "rgba(45,140,75,0.95)");
      textBox(t.text, { x: t.x - w / 2, y: t.y - h - 10, w, h }, 18, true, "#fff");
    }
  } else drawScene();
}

function frame() {
  if (!S.preview) tick();
  render();
  requestAnimationFrame(frame);
}

// ---------- prévias para teste: ?preview=intro|normal|vazio|divisorias|socabine|cabine-ocupada|timeout|result|result-bom|result-cabine&seed=11

function setupPreview(mode, seed) {
  rand = semente(seed);
  S.intro = introScene();
  S.preview = mode;
  if (mode === "intro") return;
  S.scenes = Generator.makeGame(CONFIG);
  if (mode.startsWith("result")) {
    for (const s of S.scenes) {
      if (mode === "result-bom") s.chosen = Generator.bestChoice(s);
      else if (mode === "result-cabine") s.chosen = s.kind === KIND.SOCABINE ? s.occ.indexOf(false) : Generator.bestChoice(s);
      else {
        const opts = [];
        for (let i = 0; i < s.n; i++) if (!s.occ[i]) opts.push(i);
        if (s.stall) opts.push(STALL);
        s.chosen = opts[Math.floor(rand() * opts.length)];
      }
      s.elapsed = rand() * s.limit;
      s.evaluate();
    }
    S.resultado = calcularResultado(S.scenes, CONFIG);
    S.current = S.scenes.length;
    S.state = "result";
    return;
  }
  const kind = mode === "vazio" ? KIND.VAZIO : mode === "divisorias" ? KIND.DIVISORIAS
    : (mode === "socabine" || mode === "cabine-ocupada") ? KIND.SOCABINE : KIND.NORMAL;
  S.current = Math.max(0, S.scenes.findIndex(s => s.kind === kind));
  const s = S.scenes[S.current];
  S.state = "playing";
  S.sceneStart = now() - s.limit * 0.6 * 1000;
  if (mode === "timeout" || mode === "cabine-ocupada") {
    s.chosen = mode === "timeout" ? TIMEOUT : STALL;
    s.elapsed = s.limit;
    s.evaluate();
    S.state = "chosen";
  }
}

function introScene() {
  const s = Generator.make(KIND.NORMAL, 6, 6);
  s.stall = true;
  return s;
}

// ---------- início ----------

window.addEventListener("resize", resize);
window.addEventListener("orientationchange", () => setTimeout(resize, 200));
resize();

const params = new URLSearchParams(location.search);
if (params.get("preview")) setupPreview(params.get("preview"), parseInt(params.get("seed") || "11", 10));
else { S.intro = introScene(); iniciarMetricas(); }
requestAnimationFrame(frame);

if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
