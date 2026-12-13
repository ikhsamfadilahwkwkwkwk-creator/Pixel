// Obsidian Tower Roguelike — mobile-only canvas game. No bundler, no dependencies.
const W = 360, H = 480, S = 2;
const TOWER = { x: 180, y: 236 };
const ELEMENTS = ["light", "fire", "dark", "tree", "rock"];
const TIERS = ["rare", "epic", "legendary", "mythical"];
const TYPES = ["melee", "ranged", "healer", "support"];
const TIER_MULT = [1, 1.8, 3.1, 5.2];
const SELL = [12, 40, 120, 400];
const PAL = ["#f8e4a8", "#c8a868", "#786848", "#4a4030", "#2c2420", "#1c1416"]; // 6 quantized candle bands, bright -> dark
const BOSS_AT = 28;
// tower sprite is 96x96 with 7 socket centers (clockwise from top); soldier cards sit in these sockets
const SOCK = [[48, 12], [76, 26], [84, 56], [64, 80], [33, 80], [13, 56], [20, 26]];
const SAVE_KEY = "obsidian-tower-v1";
const LEVELS = [
  { name: "Chapel Crypt", mechKey: "l1_mechanic_snuffer", mech: "snuffer", boss: "boss_l1_ashen_deacon", bossName: "Ashen Deacon" },
  { name: "Rime Belfry", mechKey: "l2_mechanic_bell_acolyte", mech: "frost", boss: "boss_l2_bell_keeper_warden", bossName: "Bell-Keeper Warden" },
  { name: "Obsidian Bastion", mechKey: "l3_mechanic_mason_golem", mech: "golem", boss: "boss_l3_sovereign_of_vaults", bossName: "Sovereign of Vaults" },
];
const CANDLES = [[62, 104], [298, 104], [62, 372], [298, 372]];
const DECOR = [
  ["wall_spikes", 22, 24], ["wall_spikes", 338, 24], ["floor_spikes", 62, 452], ["floor_spikes", 300, 452],
  ["barricades", 180, 22], ["totems", 20, 240], ["obelisks", 340, 240], ["rune_tiles", 108, 340],
  ["rune_tiles", 252, 134], ["chests", 180, 458], ["coin_piles", 326, 400], ["rubble", 36, 150],
];
const $ = (id) => document.getElementById(id);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// ---------- assets (pack manifest, 3x strips: frame i starts at x = i * frame_width * 3) ----------
const A = {};
let MANIFEST = null, TREE = null;
function loadImg(src) {
  return new Promise((res) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => { console.warn("missing asset", src); res(null); };
    i.src = src;
  });
}
async function loadAssets(onProgress) {
  MANIFEST = await (await fetch("assets/manifest.json")).json();
  TREE = await (await fetch("assets/skill_tree/skill_tree.json")).json();
  let done = 0; const list = MANIFEST.assets;
  await Promise.all(list.map(async (e) => {
    const src = "assets/" + e.file_3x, img = await loadImg(src);
    A[e.id] = { w: e.frame_size.w, h: e.frame_size.h, n: e.frames, img, src, group: e.group, meta: e };
    onProgress(++done, list.length);
  }));
}
const cardSrc = (d) => A[`${d.type}_${d.tier}_${d.v}_${d.element}`]?.src || "";
const baseSrc = (d) => A[`${d.type}_${d.tier}_${d.v}`]?.src || "";
const uiSrc = (k) => A[k]?.src || "";

// ---------- save ----------
const DEF = () => ({ coins: 60, unlocked: 0, level: 0, ranks: {}, equipped: Array(7).fill(null), bag: [], pending: [] });
let save = DEF();
try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); if (s && Array.isArray(s.equipped)) save = Object.assign(DEF(), s); } catch (e) { /* ignore */ }
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* ignore */ } }
const R = (id) => save.ranks[id] || 0;

// ---------- derived stats ----------
let M = {}, SYN = {};
// per-pip effects of every node in assets/skill_tree/skill_tree.json
const FX = {
  a1: { hp: 20 }, a2: { hp: 30 }, a3: { hp: 45 }, a2s: { bolt: 8 }, a3s: { bolt: 12 },
  b1: { coinP: 0.03 }, b2: { coinP: 0.03 }, b3: { coinP: 0.04 }, b2s: { coinM: 0.10 }, b3s: { coinM: 0.12 }, b4: { coinM: 0.15 },
  c1: { dmg: 0.04 }, c2: { dmg: 0.04 }, c3: { dmg: 0.05 },
  d1: { sol: 0.08 }, d2: { sol: 0.08 }, d3: { sol: 0.10 }, d2s: { rar: 0.05 }, d3s: { rar: 0.05 }, d4: { rar: 0.06 },
  e1: { circ: 0.08 }, e3: { circ: 0.10 }, e2: { rad: 3 }, e3s: { rad: 3 }, e2s: { cdr: 0.04 }, e4: { cdr: 0.04 },
  f1: { pot: 0.05 }, f3: { pot: 0.05 }, f4: { pot: 0.06 }, f2: { dr: 0.02 }, f2s: { regen: 0.5 }, f3s: { luck: 0.04 }, f5: { luck: 0.05 },
};
const BASE_COST = { a1: 40, a2: 90, b1: 40, c1: 60, c2: 200, d1: 60, e1: 50, e2: 90, f1: 70 };
function fx(key) { let t = 0; for (const [id, f] of Object.entries(FX)) if (f[key]) t += f[key] * R(id); return t; }
function recalc() {
  SYN = synergy();
  M = {
    hp: (260 + fx("hp")) * SYN.hpMult, boltDmg: 7 + fx("bolt"),
    coinChance: fx("coinP"), coinMult: 1 + fx("coinM"),
    dmg: (1 + fx("dmg")) * (R("c4") ? 1.4 : 1) * SYN.globalDmg,
    soldier: 1 + fx("sol"), rarity: fx("rar"), circle: 1 + fx("circ"), radius: 54 + fx("rad"),
    cdMax: 1.0 * (1 - Math.min(0.6, fx("cdr"))), echo: !!R("e5"),
    dr: Math.min(0.75, fx("dr") + SYN.dr), regen: fx("regen") + SYN.regen, luck: fx("luck"),
    lethal: !!R("a4"), heavy: !!R("a5"), execute: !!R("c5"),
  };
  let sup = 0;
  save.equipped.forEach((s) => { if (s && s.type === "support") sup += 0.05 * TIER_MULT[TIERS.indexOf(s.tier)]; });
  M.dmg *= 1 + sup;
  if (run && run.state === "play") { const old = G.maxHp; G.maxHp = M.hp; G.hp += Math.max(0, G.maxHp - old); }
}
function synergy() {
  const pot = 1 + fx("pot");
  const counts = Object.fromEntries(ELEMENTS.map((e) => [e, 0]));
  save.equipped.forEach((s) => { if (s) counts[s.element]++; });
  const tierOf = (c) => (c >= 7 ? 7 : c >= 5 ? 5 : c >= 3 ? 3 : c >= 1 ? 1 : 0);
  const o = { counts, tiers: {}, soldierDmg: 1, burn: 0, killHeal: 0, regen: 0, dr: 0, hpMult: 1, globalDmg: 1, circleDmg: 1, towerDmg: 1, skills: [], desc: {} };
  for (const e of ELEMENTS) {
    const t = tierOf(counts[e]); o.tiers[e] = t; if (!t) { o.desc[e] = "-"; continue; }
    if (e === "light") {
      o.soldierDmg += (t >= 3 ? 0.25 : 0.10) * pot; o.desc[e] = `+${t >= 3 ? 25 : 10}% soldier dmg`;
      if (t >= 5) { o.desc[e] += " | Radiant Pulse"; o.skills.push({ el: e, every: t >= 7 ? 5 : 7, dmg: t >= 7 ? 85 : 42, r: 125 }); }
      if (t >= 7) o.globalDmg += 0.15 * pot;
    } else if (e === "fire") {
      o.burn += (t >= 3 ? 8 : 3.5) * pot; o.desc[e] = `burn ${t >= 3 ? 8 : 3.5}/s`;
      if (t >= 5) { o.desc[e] += " | Meteor"; o.skills.push({ el: e, every: t >= 7 ? 6 : 8, dmg: t >= 7 ? 170 : 95, r: 48 }); }
      if (t >= 7) o.soldierDmg += 0.25 * pot;
    } else if (e === "dark") {
      o.killHeal += (t >= 3 ? 5 : 2) * pot; o.desc[e] = `kill heal ${t >= 3 ? 5 : 2}`;
      if (t >= 5) { o.desc[e] += " | Soul Drain"; o.skills.push({ el: e, every: t >= 7 ? 5 : 7, dmg: t >= 7 ? 95 : 55, heal: t >= 7 ? 40 : 20, n: 3 }); }
      if (t >= 7) o.circleDmg += 0.25 * pot;
    } else if (e === "tree") {
      o.regen += (t >= 3 ? 3.5 : 1.5) * pot; o.desc[e] = `regen ${t >= 3 ? 3.5 : 1.5}/s`;
      if (t >= 5) { o.desc[e] += " | Thorn Bloom"; o.skills.push({ el: e, every: t >= 7 ? 6 : 9, r: 115, heal: t >= 7 ? 35 : 15 }); }
      if (t >= 7) o.hpMult += 0.3 * pot;
    } else {
      o.dr += (t >= 3 ? 0.14 : 0.06) * pot; o.desc[e] = `-${t >= 3 ? 14 : 6}% damage taken`;
      if (t >= 5) { o.desc[e] += " | Stone Guard"; o.skills.push({ el: e, every: t >= 7 ? 7 : 10, shield: t >= 7 ? 170 : 85 }); }
      if (t >= 7) { o.dr += 0.10 * pot; o.towerDmg += 0.5; }
    }
  }
  return o;
}

// ---------- canvas ----------
const cv = $("game"); cv.width = W * S; cv.height = H * S;
const ctx = cv.getContext("2d");
const dk = document.createElement("canvas"); dk.width = W; dk.height = H;
const dctx = dk.getContext("2d");
const bgCache = {};
function sprite(id, frame, cx, cy, sc) {
  const a = A[id]; if (!a || !a.img) return;
  const fw = a.w * 3, fh = a.h * 3, w = a.w * sc, h = a.h * sc;
  ctx.drawImage(a.img, (frame % a.n) * fw, 0, fw, fh, Math.round(cx - w / 2), Math.round(cy - h / 2), w, h);
}

// ---------- run state ----------
let run = null;   // { state: idle|play|win|lose, level, t, kills, spawnT, boss, dark }
let G = null;
function newG() {
  return {
    hp: M.hp, maxHp: M.hp, shield: 0, flash: 0, boltT: 1, healT: 0,
    cur: { x: TOWER.x, y: 120, cd: 0.6, echo: 0, burst: 0, dragging: false, r: M.radius },
    enemies: [], proj: [], eproj: [], fx: [], texts: [], zones: [], wards: [], pillars: [], rings: [],
    candles: CANDLES.map(([x, y]) => ({ x, y, scale: 1 })), darkScale: 1, frozen: false,
    sold: save.equipped.map(() => ({ cd: rnd(0, 0.8) })), skillT: {}, coinsRun: 0, drops: 0,
  };
}
function startRun(level) {
  save.level = level; recalc();
  run = { state: "play", level, t: 0, kills: 0, spawnT: 0.6, boss: null, dark: false };
  G = newG(); hideOverlay(); closeDrawer(); persist();
}
function toast(msg) {
  const t = $("toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 1800);
}
const globalMult = () => M.dmg;
function lightSources() {
  const a = [{ x: TOWER.x, y: TOWER.y, r: run.dark ? 52 : 78, tower: true }];
  if (run.level === 0) {
    if (run.dark) { for (let i = 0; i < 2; i++) a.push({ x: G.candles[i].x, y: G.candles[i].y, r: 78 * Math.min(G.candles[i].scale, G.darkScale), candle: true }); }
    else G.candles.forEach((c) => a.push({ x: c.x, y: c.y, r: 66 * c.scale, candle: true }));
  }
  return a;
}
function lightMult(e) {
  if (run.level !== 0) return 1;
  let inCandle = false, inTower = false;
  for (const l of lightSources()) { if (dist(e, l) <= l.r) { if (l.candle) inCandle = true; else inTower = true; } }
  if (inCandle) return 1.25;
  if (run.dark && !inTower) return 0.5;
  return 1;
}
function fxRing(x, y, max, life, color) { G.fx.push({ x, y, r: 0, max, t: 0, life, color }); }
function floatText(x, y, s, color) { G.texts.push({ x, y, s, color, t: 0 }); }

// ---------- damage ----------
function dealDamage(e, dmg, useLight = true) {
  if (e.dead) return;
  if (e.boss && G.pillars.length) { floatText(e.x, e.y - 24, "SHIELD", "#78b8e8"); return; }
  if (useLight) dmg *= lightMult(e);
  e.hp -= dmg; e.hit = 0.12;
  if (M.execute && !e.boss && e.hp > 0 && e.hp < e.maxHp * 0.15) { e.hp = 0; floatText(e.x, e.y - 20, "EXECUTE", "#d85862"); }
  if (e.hp <= 0) kill(e);
}
function hurtTower(a) {
  a *= 1 - M.dr;
  if (G.shield > 0) { const ab = Math.min(G.shield, a); G.shield -= ab; a -= ab; }
  if (a <= 0) return;
  G.hp -= a; G.flash = 0.15;
  if (G.hp <= 0 && M.lethal && !G.lethalUsed) { G.lethalUsed = true; G.hp = G.maxHp * 0.3; toast("BULWARK: survived a lethal hit"); }
  if (G.hp <= 0 && run.state === "play") endRun(false);
}
const healTower = (a) => { G.hp = Math.min(G.maxHp, G.hp + a); };
function circleDmg() { return 40 * M.circle * globalMult() * SYN.circleDmg; }
function strike(mult, rm) {
  const rad = G.cur.r * rm, dmg = circleDmg() * mult, c = G.cur;
  for (const e of G.enemies) if (!e.dead && dist(e, c) <= rad + e.r * 0.6) dealDamage(e, dmg);
  for (const w of G.wards) if (dist(w, c) <= rad + 10) { w.hp -= dmg; w.hit = 0.12; }
  for (const p of G.pillars) if (dist(p, c) <= rad + 10) { p.hp -= dmg; p.hit = 0.12; }
  G.pillars = G.pillars.filter((p) => { if (p.hp > 0) return true; fxRing(p.x, p.y, 40, 0.4, PAL[1]); toast(G.pillars.length === 1 ? "PILLARS SHATTERED!" : "Pillar shattered"); return false; });
  G.wards = G.wards.filter((w) => w.hp > 0);
  c.burst = mult > 1 ? 0.5 : 0.22; fxRing(c.x, c.y, rad, 0.28, mult > 1 ? PAL[0] : PAL[1]);
}
function doubleTap() {
  if (!run || run.state !== "play") return;
  if (!M.echo) { toast("Unlock Double-Tap Burst (branch E)"); return; }
  if (G.cur.echo > 0) { toast(`Echo ready in ${G.cur.echo.toFixed(1)}s`); return; }
  G.cur.echo = 7; strike(2.6, 1.35);
}

// ---------- drops ----------
function rollTier(minIdx, rarity) {
  const s = 1 + M.rarity * 4 + (rarity - 1) * 0.35 + M.luck;
  const r = Math.random();
  let t = 0;
  if (r < 0.012 * s) t = 3; else if (r < 0.06 * s) t = 2; else if (r < 0.24 * s) t = 1;
  return Math.max(minIdx, t);
}
function addDrop(d) {
  const i = save.equipped.findIndex((x) => !x);
  G.drops++;
  if (i >= 0) { save.equipped[i] = d; G.sold[i] = { cd: 0.4 }; recalc(); toast(`EQUIPPED ${d.tier} ${d.type} (${d.element})`); }
  else if (save.pending.length < 8) { save.pending.push(d); toast(`NEW ${d.tier.toUpperCase()} ${d.type} - open SLOTS`); $("btn-slots").classList.add("on"); }
  else { save.coins += SELL[TIERS.indexOf(d.tier)]; floatText(TOWER.x, TOWER.y - 50, "AUTO-SELL", "#f0c858"); }
  if (!$("drawer").hidden) renderDrawer();
  persist();
}
function makeDrop(minIdx, rarity) {
  return { type: pick(TYPES), tier: TIERS[rollTier(minIdx, rarity)], v: 1 + Math.floor(Math.random() * 3), element: pick(ELEMENTS) };
}
function kill(e) {
  if (e.dead) return; e.dead = true;
  if (e.wisp) return;
  run.kills++;
  const L = run.level;
  const coinP = Math.min(0.97, 0.30 + e.maxHp / 500 + e.rarity * 0.05 + M.coinChance);
  if (e.boss || Math.random() < coinP) {
    const amt = Math.round((3 + e.maxHp / 18) * (e.gold ? 3.2 : 1) * (e.boss ? 4 : 1) * M.coinMult * (1 + L * 0.4));
    save.coins += amt; G.coinsRun += amt; floatText(e.x, e.y - 10, `+${amt}G`, "#f0c858");
  }
  const dropP = Math.min(0.55, 0.012 + e.maxHp / 2600 + e.rarity * 0.012) * (1 + M.luck);
  if (e.boss) addDrop(makeDrop(1, e.rarity)); else if (Math.random() < dropP) addDrop(makeDrop(0, e.rarity));
  if (SYN.killHeal) healTower(SYN.killHeal);
  fxRing(e.x, e.y, 18, 0.25, PAL[2]);
  if (e.boss) { G.pillars = []; endRun(true); }
}
function endRun(win) {
  run.state = win ? "win" : "lose";
  if (win && run.level === save.unlocked && save.unlocked < 2) save.unlocked++;
  persist(); setTimeout(showEndOverlay, 700);
}

// ---------- spawning ----------
const BASE = { small: [40, 34, 13, 1], fast: [28, 64, 11, 1], tanky: [150, 22, 17, 2], long_range: [55, 28, 13, 2], gold_carrier: [85, 30, 13, 3], mech: [115, 30, 15, 3] };
function spawnEnemy() {
  const L = run.level;
  const w = [["small", 34], ["fast", 22], ["tanky", 14], ["long_range", 14], ["gold_carrier", 8], ["mech", 8]];
  let r = Math.random() * 100, arch = "small";
  for (const [a, k] of w) { if ((r -= k) <= 0) { arch = a; break; } }
  const [hp0, speed, rad, rarity] = BASE[arch];
  const hp = hp0 * (1 + L * 0.6 + run.kills * 0.012);
  const ang = Math.random() * Math.PI * 2;
  G.enemies.push({
    key: arch === "mech" ? LEVELS[L].mechKey : `l${L + 1}_${{ long_range: "longrange", gold_carrier: "gold" }[arch] || arch}`, mech: arch === "mech" ? LEVELS[L].mech : null, arch, x: TOWER.x + Math.cos(ang) * 280, y: TOWER.y + Math.sin(ang) * 280,
    hp, maxHp: hp, speed, r: rad, rarity, gold: arch === "gold_carrier", slowT: 0, burnT: 0, burn: 0, atk: rnd(0.3, 1.2), tmr: rnd(2, 4), hit: 0,
  });
}
function spawnWisp(x, y) {
  G.enemies.push({ key: "l1_small", arch: "wisp", wisp: true, x, y, hp: 24, maxHp: 24, speed: 44, r: 11, rarity: 1, slowT: 0, burnT: 0, burn: 0, atk: 0.5, tmr: 0, hit: 0 });
}
function spawnBoss() {
  const L = run.level, hp = 1500 * (1 + 0.8 * L), ang = -Math.PI / 2;
  const b = { key: LEVELS[L].boss, arch: "boss", boss: true, x: TOWER.x + Math.cos(ang) * 300, y: TOWER.y + Math.sin(ang) * 300, hp, maxHp: hp, speed: 22, r: 26, rarity: 5,
    slowT: 0, burnT: 0, burn: 0, atk: 0, tmr: 0, hit: 0, pose: 0, phase: "idle", phaseT: 3, dps: 11 + 4 * L };
  G.enemies.push(b); run.boss = b;
  if (L === 0) { run.dark = true; G.darkScale = 1; }
  if (L === 2) for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + i * Math.PI / 2; G.pillars.push({ x: TOWER.x + Math.cos(a) * 118, y: TOWER.y + Math.sin(a) * 118, hp: 150, max: 150, hit: 0 }); }
  toast(`BOSS: ${LEVELS[L].bossName}`);
}
function bossCast(b) {
  const L = run.level;
  if (L === 0) { for (let i = 0; i < 2; i++) spawnWisp(b.x + rnd(-30, 30), b.y + rnd(-30, 30)); }
  else if (L === 1) G.rings.push({ x: b.x, y: b.y, r: 10, speed: 85, max: 210, w: 14 });
  else { hurtTower(22); fxRing(TOWER.x, TOWER.y, 70, 0.4, PAL[0]); }
}
function bossAI(b, dt) {
  const L = run.level, d = dist(b, TOWER), stop = [100, 110, 120][L];
  if (d > stop) { const f = (b.slowT > 0 ? 0.5 : 1) * b.speed * dt; b.x += (TOWER.x - b.x) / d * f; b.y += (TOWER.y - b.y) / d * f; }
  else hurtTower(b.dps * dt);
  b.phaseT -= dt;
  if (b.phase === "idle" && b.phaseT <= 0) { b.phase = "tele"; b.phaseT = [1.0, 1.1, 1.0][L]; b.pose = 1; b.teleDur = b.phaseT; }
  else if (b.phase === "tele" && b.phaseT <= 0) { b.phase = "cast"; b.phaseT = 0.5; b.pose = 2; bossCast(b); }
  else if (b.phase === "cast" && b.phaseT <= 0) { b.phase = "idle"; b.phaseT = [5.5, 7, 8][L]; b.pose = 0; }
  if (L === 0) G.darkScale = Math.max(0.38, 1 - (run.t - (run.bossT0 ?? (run.bossT0 = run.t))) * 0.012);
}

// ---------- update ----------
function update(dt) {
  if (!run || run.state !== "play") return;
  const c = G.cur; run.t += dt;
  c.r = M.radius;
  healTower(dt * M.regen);
  G.flash = Math.max(0, G.flash - dt);
  run.spawnT -= dt;
  if (run.spawnT <= 0) { spawnEnemy(); run.spawnT = Math.max(0.6, 1.7 - run.kills * 0.014) * (run.boss ? 1.8 : 1); }
  if (!run.boss && run.kills >= BOSS_AT) spawnBoss();

  // cursor cooldown: frost zones slow it, boss rings freeze it
  let rate = 1; G.frozen = false;
  for (const z of G.zones) if (dist(z, c) < z.r + c.r * 0.4) rate = Math.min(rate, 0.35);
  for (const ring of G.rings) if (Math.abs(dist(ring, c) - ring.r) <= ring.w + c.r * 0.5) { G.frozen = true; rate = 0; }
  c.cd -= dt * rate;
  if (c.cd <= 0) { c.cd = M.cdMax; strike(1, 1); }
  c.echo = Math.max(0, c.echo - dt); c.burst = Math.max(0, c.burst - dt);

  // tower bolt (branch A)
  if (M.boltDmg) {
    G.boltT -= dt;
    if (G.boltT <= 0) { const t = nearest(TOWER, 100); if (t) { G.boltT = 1.1; dealDamage(t, M.boltDmg * globalMult() * SYN.towerDmg, false); G.fx.push({ line: true, x: TOWER.x, y: TOWER.y, x2: t.x, y2: t.y, t: 0, life: 0.12, color: PAL[0] }); } else G.boltT = 0.2; }
  }
  if (M.heavy) {
    G.heavyT = (G.heavyT ?? 10) - dt;
    if (G.heavyT <= 0) { const t = G.enemies.filter((e) => !e.dead && dist(e, TOWER) < 260).sort((a, b) => b.hp - a.hp)[0]; if (t) { G.heavyT = 10; dealDamage(t, 120 * globalMult() * SYN.towerDmg, false); G.fx.push({ line: true, x: TOWER.x, y: TOWER.y, x2: t.x, y2: t.y, t: 0, life: 0.3, color: PAL[0] }); fxRing(t.x, t.y, 30, 0.3, PAL[0]); } else G.heavyT = 0.5; }
  }
  updateSoldiers(dt);
  updateSkills(dt);

  // enemies
  for (const e of G.enemies) {
    if (e.dead) continue;
    e.hit = Math.max(0, e.hit - dt); e.slowT = Math.max(0, e.slowT - dt);
    if (e.burnT > 0) { e.burnT -= dt; e.hp -= e.burn * dt; if (e.hp <= 0) { kill(e); continue; } }
    if (e.boss) { bossAI(e, dt); continue; }
    const sp = e.speed * (e.slowT > 0 ? 0.5 : 1) * dt, d = dist(e, TOWER);
    let tx = TOWER.x, ty = TOWER.y, stop = e.arch === "tanky" ? 36 : 30;
    if (e.arch === "long_range") stop = 120;
    if (e.mech === "frost") stop = 150;
    if (e.mech === "golem") stop = 140;
    if (e.mech === "snuffer") {
      const cs = G.candles.filter((k) => k.scale > 0.36).sort((a, b) => dist(a, e) - dist(b, e))[0];
      if (cs) { tx = cs.x; ty = cs.y; stop = 20; const dc = dist(e, cs); if (dc <= 26) { cs.scale = Math.max(0.35, cs.scale - 0.14 * dt); } }
    }
    const dd = Math.hypot(tx - e.x, ty - e.y);
    if (dd > stop) { e.x += (tx - e.x) / dd * sp; e.y += (ty - e.y) / dd * sp; }
    if (tx === TOWER.x && ty === TOWER.y && d <= stop + 6 && e.arch !== "long_range" && !e.mech === "frost" && !e.mech === "golem") hurtTower({ small: 3, fast: 2.5, tanky: 6, gold_carrier: 2, mech: 3, wisp: 2 }[e.arch] * dt);
    e.atk -= dt; e.tmr -= dt;
    if (e.arch === "long_range" && d <= stop + 20 && e.atk <= 0) { e.atk = 1.7; shootAtTower(e, 7); }
    if (e.mech === "frost" && e.tmr <= 0) { e.tmr = 5; G.zones.push({ x: e.x, y: e.y, r: 44, life: 9, max: 9 }); }
    if (e.mech === "golem" && e.tmr <= 0 && G.wards.length < 3) {
      e.tmr = 6; const a = Math.atan2(e.y - TOWER.y, e.x - TOWER.x) + rnd(-0.5, 0.5);
      G.wards.push({ x: TOWER.x + Math.cos(a) * 84, y: TOWER.y + Math.sin(a) * 84, hp: 80, max: 80, life: 14, hit: 0 });
    } else if (e.mech === "golem" && e.tmr <= 0) e.tmr = 2;
    if (e.mech === "golem" && d <= stop + 20) hurtTo
