// Regras do Jogo do Banheiro (mesma lógica da versão de PC: src/Regras.cs).
"use strict";

const VERSAO = "1.0.3";

// Textos e parâmetros do jogo. Edite à vontade.
const CONFIG = {
  titulo: "JOGO DO BANHEIRO",
  subtitulo: "Entre no banheiro e escolha onde você vai mijar.",
  msgReprovado: "VOCÊ É GAY!",
  detalheReprovado: "Escolheu mictório colado em outro cara.",
  detalheReprovadoPontos: "Pontuação abaixo do mínimo aceitável no banheiro.",
  cenas: 5,
  minMictorios: 2,
  maxMictorios: 10,
  tempoInicial: 6,
  tempoMinimo: 3,
  // Do melhor para o pior. Pontos mínimos valem para 5 cenas (máximo 600).
  ranks: [
    { pontos: 540, titulo: "MACHO ALFA", msg: "Código do mictório executado com perfeição." },
    { pontos: 420, titulo: "MACHO", msg: "Respeitou o espaço sagrado de cada um." },
    { pontos: 300, titulo: "MACHO EM TREINAMENTO", msg: "Tá no caminho, mas ainda erra a mira." },
    { pontos: 150, titulo: "SUSPEITO", msg: "Os caras do banheiro estão de olho em você." },
  ],
};

// ---------- aleatório (com semente opcional, para prévias) ----------

let rand = Math.random;
function semente(seed) {
  return function () {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function rndInt(lo, hi) { return lo + Math.floor(rand() * (hi - lo + 1)); }

// ---------- cenas ----------

const STALL = 1000;     // escolheu a cabine
const TIMEOUT = -2;     // tempo esgotado
const KIND = { NORMAL: "normal", VAZIO: "vazio", DIVISORIAS: "divisorias", SOCABINE: "socabine" };
const PALETTE = ["#c83c3c", "#3c78c8", "#46a05a", "#9650aa", "#e68228", "#3c3c46", "#2896a0", "#aa6e46"];

class Scene {
  constructor(kind, n) {
    this.kind = kind;
    this.n = n;
    this.occ = new Array(n).fill(false);
    this.div = new Array(Math.max(0, n - 1)).fill(false); // div[i] = divisória entre i e i+1
    this.stall = false;
    this.shirts = [];
    this.limit = 6;
    this.chosen = -1;
    this.elapsed = 0;
    this.points = 0;
    this.bonus = false;
    this.grave = false;
    this.comment = "";
  }

  get occupiedCount() { return this.occ.filter(Boolean).length; }
  get stallChosen() { return this.chosen === STALL; }
  get timedOut() { return this.chosen === TIMEOUT; }

  nextTo(i) { return (i > 0 && this.occ[i - 1]) || (i < this.n - 1 && this.occ[i + 1]); }

  // Regra principal: colado em alguém sem divisória no meio.
  exposed(i) {
    return (i > 0 && this.occ[i - 1] && !this.div[i - 1]) ||
           (i < this.n - 1 && this.occ[i + 1] && !this.div[i]);
  }

  isSafe(i) { return !this.occ[i] && !this.exposed(i); }

  get hasSafe() {
    for (let i = 0; i < this.n; i++) if (this.isSafe(i)) return true;
    return false;
  }

  // Colou em alguém numa cena em que a única saída era a cabine.
  get ignorouCabine() { return this.grave && this.stall && !this.hasSafe; }

  // Distância até o ocupado mais próximo; as pontas ganham meio ponto (parede de um lado).
  safety(i) {
    let d = Infinity;
    for (let j = 0; j < this.n; j++) if (this.occ[j]) d = Math.min(d, Math.abs(i - j));
    let v = d === Infinity ? 100 : d;
    if (i === 0 || i === this.n - 1) v += 0.5;
    return v;
  }

  bestSafety() {
    let best = -1;
    for (let i = 0; i < this.n; i++) if (this.isSafe(i)) best = Math.max(best, this.safety(i));
    return best;
  }

  isMiddle(i) {
    const n = this.n;
    return n % 2 === 1 ? i === (n - 1) / 2 : (i === n / 2 - 1 || i === n / 2);
  }

  evaluate() {
    this.points = 0;
    this.bonus = false;
    this.grave = false;

    if (this.timedOut) { this.comment = "Não aguentou e mijou na calça"; return; }

    if (this.stallChosen) {
      if (!this.hasSafe) { this.points = 100; this.comment = "Saída honrosa"; }
      else { this.points = 40; this.comment = "Fugiu da responsabilidade"; }
    } else if (this.exposed(this.chosen)) {
      this.grave = true;
      this.comment = "Colou no parceiro";
      return;
    } else if (this.occupiedCount === 0) {
      const c = this.chosen;
      if (c === 0 || c === this.n - 1) { this.points = 100; this.comment = "Conhece o código"; }
      else if (this.isMiddle(c)) { this.points = 30; this.comment = "Se achando o dono do banheiro"; }
      else { this.points = 60; this.comment = "Sem estratégia nenhuma"; }
    } else if (this.safety(this.chosen) >= this.bestSafety() - 1e-9) {
      this.points = 100; this.comment = "Distância regulamentar";
    } else if (this.nextTo(this.chosen)) {
      this.points = 70; this.comment = "Salvo pela divisória";
    } else {
      this.points = 70; this.comment = "Passou raspando";
    }

    if (this.points > 0 && this.elapsed <= this.limit / 2) {
      this.bonus = true;
      this.points += 20;
    }
  }
}

// ---------- sorteio ----------

const Generator = {
  // Sempre 1 banheiro vazio, 1 com divisórias, 1 onde só a cabine salva e o resto normal, em ordem sorteada.
  makeGame(cfg) {
    const kinds = [KIND.VAZIO, KIND.DIVISORIAS, KIND.SOCABINE];
    while (kinds.length < cfg.cenas) kinds.push(KIND.NORMAL);
    for (let i = kinds.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
    }
    kinds.length = Math.min(kinds.length, cfg.cenas);
    return kinds.map((k, i) => {
      const s = Generator.make(k, cfg.minMictorios, cfg.maxMictorios);
      s.limit = Math.max(cfg.tempoMinimo, cfg.tempoInicial - i);
      return s;
    });
  },

  make(kind, min, max) {
    let lo = min;
    if (kind === KIND.NORMAL) lo = Math.max(lo, 3);
    if (kind === KIND.VAZIO || kind === KIND.DIVISORIAS) lo = Math.max(lo, 4);
    const hi = Math.max(lo, max);

    for (;;) {
      const n = rndInt(lo, hi);
      const s = new Scene(kind, n);

      if (kind === KIND.VAZIO) {
        s.stall = rand() < 0.5;
      } else if (kind === KIND.NORMAL) {
        fill(s, 0.25, 0.6);
        if (s.occupiedCount === 0 || !s.hasSafe || countExposedFree(s) === 0) continue;
        s.stall = rand() < 0.5;
      } else if (kind === KIND.DIVISORIAS) {
        fill(s, 0.3, 0.6);
        for (let i = 0; i < n - 1; i++) s.div[i] = rand() < 0.5;
        // precisa ter: um lugar seguro, um lugar salvo pela divisória e uma armadilha sem divisória
        let protegido = false;
        for (let i = 0; i < n; i++) if (!s.occ[i] && s.nextTo(i) && !s.exposed(i)) protegido = true;
        if (!protegido || !s.hasSafe || countExposedFree(s) === 0) continue;
        s.stall = rand() < 0.5;
      } else { // SOCABINE
        fill(s, 0.45, 0.85);
        if (s.occupiedCount === s.n || s.hasSafe) continue;
        s.stall = true;
      }

      for (let i = 0; i < n; i++) s.shirts.push(PALETTE[Math.floor(rand() * PALETTE.length)]);
      return s;
    }
  },

  bestChoice(s) {
    if (!s.hasSafe) return s.stall ? STALL : 0;
    if (s.occupiedCount === 0) return 0;
    let best = -1;
    for (let i = 0; i < s.n; i++)
      if (s.isSafe(i) && (best < 0 || s.safety(i) > s.safety(best))) best = i;
    return best;
  },
};

function fill(s, pMin, pMax) {
  const p = pMin + rand() * (pMax - pMin);
  for (let i = 0; i < s.n; i++) s.occ[i] = rand() < p;
}

function countExposedFree(s) {
  let c = 0;
  for (let i = 0; i < s.n; i++) if (!s.occ[i] && s.exposed(i)) c++;
  return c;
}

// ---------- ranking ----------

const PONTOS_POR_CENA = 120;

function calcularResultado(scenes, cfg) {
  const r = { total: 0, maximo: PONTOS_POR_CENA * scenes.length, grave: false, cenaGrave: -1, dicaCabine: false, nivel: 4 };
  scenes.forEach((s, i) => {
    r.total += s.points;
    if (s.grave && !r.grave) { r.grave = true; r.cenaGrave = i; }
    if (s.ignorouCabine) r.dicaCabine = true;
  });
  if (!r.grave) {
    for (let i = 0; i < 4; i++) {
      const minimo = Math.ceil(cfg.ranks[i].pontos * scenes.length / 5);
      if (r.total >= minimo) { r.nivel = i; break; }
    }
  }
  if (r.nivel < 4) {
    r.titulo = cfg.ranks[r.nivel].titulo;
    r.mensagem = cfg.ranks[r.nivel].msg;
  } else {
    r.titulo = cfg.msgReprovado;
    r.mensagem = r.grave ? cfg.detalheReprovado : cfg.detalheReprovadoPontos;
  }
  return r;
}

if (typeof module !== "undefined") module.exports = { CONFIG, Scene, Generator, calcularResultado, STALL, TIMEOUT, KIND, semente, setRand: f => { rand = f; } };
