import { Ledger, type Tx } from './ledger';
export { Ledger };
export type { Posting, Tx } from './ledger';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type OreKey = 'regolith' | 'ice' | 'iron' | 'titanium' | 'helium3' | 'platinum';
export interface Ore { name: string; color: string; price: number; weight: number }

export const ORES: Record<OreKey, Ore> = {
  regolith: { name: 'Regolith', color: '#9e9e9e', price: 2,  weight: 40 },
  ice:      { name: 'Water Ice', color: '#81d4fa', price: 6,  weight: 20 },
  iron:     { name: 'Iron',      color: '#d84315', price: 9,  weight: 18 },
  titanium: { name: 'Titanium',  color: '#b0bec5', price: 18, weight: 12 },
  helium3:  { name: 'Helium-3',  color: '#ce93d8', price: 45, weight: 7 },
  platinum: { name: 'Platinum',  color: '#fff59d', price: 90, weight: 3 },
};
export const ORE_KEYS = Object.keys(ORES) as OreKey[];
export const isOreKey = (k: unknown): k is OreKey => typeof k === 'string' && k in ORES;

export const RULES = {
  startCredits: 2000,
  drillCost: 400,
  drillUpgradeCost: (level: number) => 300 * level,
  drillRate: 0.6,            // ore units per second at richness 1, level 1
  marketCredits: 10_000_000,
};

export type CompanyId = 'you' | 'npc-alpha' | 'npc-beta';
export interface Company { id: CompanyId; name: string; color: string }
export const COMPANIES: Company[] = [
  { id: 'you', name: 'You', color: '#00e5ff' },
  { id: 'npc-alpha', name: 'Crater Co.', color: '#ff7043' },
  { id: 'npc-beta', name: 'Regolith Ltd.', color: '#aeea00' },
];

export interface Drill { level: number; buffer: number }
export interface Plot {
  id: number; x: number; y: number;
  ore: OreKey; richness: number; price: number;
  owner: CompanyId | null; drill: Drill | null; mined: number;
}
export interface Crater { x: number; y: number; r: number; d: number }
export type WorldEvent = { type: 'buy'; owner: CompanyId; id: number } | { type: 'depleted'; id: number; owner: CompanyId | null };

export interface World {
  seed: number; size: number; time: number; rngState: number;
  plots: Plot[]; ledger: Ledger; heightAt: (x: number, y: number) => number; craters: Crater[]; events: WorldEvent[];
}

export type ActionResult = { ok: true; qty?: number; value?: number } | { ok: false; error: string };

const acct = (owner: CompanyId) => `wallet:${owner}`;

export function createWorld({ seed = 7, size = 12 }: { seed?: number; size?: number } = {}): World {
  const rng = mulberry32(seed);
  const ledger = new Ledger();
  // craters: a few random bowls give the surface shape
  const craters: Crater[] = Array.from({ length: 9 }, () => ({ x: rng() * size, y: rng() * size, r: 1 + rng() * 3, d: 0.4 + rng() * 1.2 }));
  const heightAt = (x: number, y: number) => {
    let h = Math.sin(x * 0.7) * 0.15 + Math.cos(y * 0.5) * 0.15;
    for (const c of craters) {
      const dist = Math.hypot(x - c.x, y - c.y) / c.r;
      if (dist < 1) h -= c.d * (1 - dist * dist);
      else if (dist < 1.3) h += c.d * 0.35 * (1.3 - dist) / 0.3; // rim
    }
    return h;
  };
  const totalW = ORE_KEYS.reduce((s, k) => s + ORES[k].weight, 0);
  const plots: Plot[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = rng() * totalW;
      let ore: OreKey = 'regolith';
      for (const k of ORE_KEYS) { r -= ORES[k].weight; if (r <= 0) { ore = k; break; } }
      const h = heightAt(x + 0.5, y + 0.5);
      const richness = +(0.5 + rng() * 1.5 + Math.max(0, -h) * 0.8).toFixed(2); // crater floors are richer
      const reserve = Math.round(200 + rng() * 800 * richness);
      const id = y * size + x;
      const price = Math.round(150 + ORES[ore].price * richness * 12);
      plots.push({ id, x, y, ore, richness, price, owner: null, drill: null, mined: 0 });
      ledger.transfer('genesis: ore deposit', 'mint', `plot:${id}`, ore, reserve, 0);
    }
  }
  ledger.transfer('genesis: market liquidity', 'mint', 'market', 'credits', RULES.marketCredits, 0);
  for (const c of COMPANIES) ledger.transfer(`genesis: grant to ${c.name}`, 'mint', acct(c.id), 'credits', RULES.startCredits, 0);
  return { seed, size, time: 0, rngState: seed, plots, ledger, heightAt, craters, events: [] };
}

function rand(w: World): number {
  w.rngState = (w.rngState * 1664525 + 1013904223) >>> 0;
  return w.rngState / 4294967296;
}

export const credits = (w: World, owner: CompanyId = 'you') => w.ledger.balance(acct(owner), 'credits');
export const oreHeld = (w: World, owner: CompanyId, ore: OreKey) => w.ledger.balance(acct(owner), ore);
export const reserveLeft = (w: World, plot: Plot) => w.ledger.balance(`plot:${plot.id}`, plot.ore);

export function buyPlot(w: World, id: number, owner: CompanyId = 'you'): ActionResult {
  const p = w.plots[id];
  if (!p || p.owner) return { ok: false, error: 'plot not available' };
  if (credits(w, owner) < p.price) return { ok: false, error: 'not enough credits' };
  w.ledger.transfer(`buy plot #${id}`, acct(owner), 'treasury', 'credits', p.price, w.time);
  p.owner = owner;
  w.events.push({ type: 'buy', owner, id });
  return { ok: true };
}

export function placeDrill(w: World, id: number, owner: CompanyId = 'you'): ActionResult {
  const p = w.plots[id];
  if (!p || p.owner !== owner) return { ok: false, error: 'you do not own this plot' };
  if (p.drill) return { ok: false, error: 'drill already placed' };
  if (credits(w, owner) < RULES.drillCost) return { ok: false, error: 'not enough credits' };
  w.ledger.transfer(`drill on plot #${id}`, acct(owner), 'treasury', 'credits', RULES.drillCost, w.time);
  p.drill = { level: 1, buffer: 0 };
  return { ok: true };
}

export function upgradeDrill(w: World, id: number, owner: CompanyId = 'you'): ActionResult {
  const p = w.plots[id];
  if (!p || p.owner !== owner || !p.drill) return { ok: false, error: 'no drill here' };
  const cost = RULES.drillUpgradeCost(p.drill.level);
  if (credits(w, owner) < cost) return { ok: false, error: 'not enough credits' };
  w.ledger.transfer(`upgrade drill #${id} to L${p.drill.level + 1}`, acct(owner), 'treasury', 'credits', cost, w.time);
  p.drill.level++;
  return { ok: true };
}

export function sellOre(w: World, ore: OreKey, amount: number, owner: CompanyId = 'you'): ActionResult {
  const qty = Math.floor(Math.min(amount, oreHeld(w, owner, ore)));
  if (qty <= 0) return { ok: false, error: 'no ore' };
  const value = qty * ORES[ore].price;
  w.ledger.post(`sell ${qty} ${ore}`, [
    { account: acct(owner), asset: ore, amount: -qty },
    { account: 'market', asset: ore, amount: qty },
    { account: 'market', asset: 'credits', amount: -value },
    { account: acct(owner), asset: 'credits', amount: value },
  ], w.time);
  return { ok: true, qty, value };
}

// advance the world; drills pull ore out of plot reserves into owner wallets
export function tick(w: World, dt: number): World {
  w.time += dt;
  w.events = [];
  for (const p of w.plots) {
    if (!p.drill || !p.owner) continue;
    const left = reserveLeft(w, p);
    if (left <= 0) continue;
    p.drill.buffer += RULES.drillRate * p.richness * p.drill.level * dt;
    const whole = Math.min(Math.floor(p.drill.buffer), Math.floor(left));
    if (whole >= 1) {
      p.drill.buffer -= whole;
      w.ledger.transfer(`mined plot #${p.id}`, `plot:${p.id}`, acct(p.owner), p.ore, whole, w.time);
      p.mined += whole;
      if (reserveLeft(w, p) <= 0) w.events.push({ type: 'depleted', id: p.id, owner: p.owner });
    }
  }
  // NPC companies: occasionally buy cheap land, drill it, and sell their ore
  for (const c of COMPANIES.slice(1)) {
    if (rand(w) < 0.02 * dt) {
      const free = w.plots.filter((p) => !p.owner && p.price <= credits(w, c.id) - RULES.drillCost);
      const pick = free[Math.floor(rand(w) * free.length)];
      if (pick) {
        buyPlot(w, pick.id, c.id);
        placeDrill(w, pick.id, c.id);
      }
    }
    if (rand(w) < 0.05 * dt) for (const ore of ORE_KEYS) if (oreHeld(w, c.id, ore) >= 1) sellOre(w, ore, Infinity, c.id);
  }
  return w;
}

export interface LeaderRow extends Company { plots: number; value: number }

export function leaderboard(w: World): LeaderRow[] {
  return COMPANIES.map((c) => {
    let value = credits(w, c.id);
    for (const k of ORE_KEYS) value += oreHeld(w, c.id, k) * ORES[k].price;
    const land = w.plots.filter((p) => p.owner === c.id);
    value += land.reduce((s, p) => s + p.price * 0.5, 0);
    return { ...c, plots: land.length, value: Math.round(value) };
  }).sort((a, b) => b.value - a.value);
}

// API contract between web and server
export interface PlotView extends Plot { reserve: number }
export interface WorldView {
  seed: number; size: number; time: number;
  plots: PlotView[];
  credits: number;
  cargo: Record<OreKey, number>;
  leaderboard: LeaderRow[];
  balanced: boolean;
  txs: Tx[];
}
export type ActionName = 'buy' | 'drill' | 'upgrade' | 'sell' | 'reset';
export interface ActionBody { id?: number; ore?: string }
export interface ActionResponse { result: ActionResult; view: WorldView }

export function toView(w: World): WorldView {
  return {
    seed: w.seed, size: w.size, time: w.time,
    plots: w.plots.map((p) => ({ ...p, reserve: reserveLeft(w, p) })),
    credits: credits(w),
    cargo: Object.fromEntries(ORE_KEYS.map((k) => [k, oreHeld(w, 'you', k)])) as Record<OreKey, number>,
    leaderboard: leaderboard(w),
    balanced: w.ledger.isBalanced(),
    txs: w.ledger.txs.slice(-10).reverse(),
  };
}
