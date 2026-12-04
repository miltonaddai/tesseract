// Mining API server: owns the world and its double-entry ledger, runs drills and NPC companies
// in real time, and serves a JSON view of the world to the browser.
import http from 'node:http';
import {
  createWorld, tick, buyPlot, placeDrill, upgradeDrill, sellOre, toView, isOreKey,
  type ActionBody, type ActionName, type ActionResponse, type ActionResult, type World,
} from '@tesseract/shared';

const PORT = Number(process.env.PORT || 3003);
const SEED = 2077;
let world: World = createWorld({ seed: SEED, size: 12 });
setInterval(() => tick(world, 0.25), 250);

const actions: Record<ActionName, (b: ActionBody) => ActionResult> = {
  buy: (b) => buyPlot(world, Number(b.id)),
  drill: (b) => placeDrill(world, Number(b.id)),
  upgrade: (b) => upgradeDrill(world, Number(b.id)),
  sell: (b) => (isOreKey(b.ore) ? sellOre(world, b.ore, Infinity) : { ok: false, error: 'unknown ore' }),
  reset: () => { world = createWorld({ seed: SEED, size: 12 }); return { ok: true }; },
};
const isAction = (n: string): n is ActionName => n in actions;

http.createServer(async (req, res) => {
  const send = (code: number, body: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (req.method === 'GET' && req.url === '/api/state') return send(200, toView(world));
  if (req.method === 'POST' && req.url?.startsWith('/api/action/')) {
    const name = req.url.split('/').pop() ?? '';
    let body = '';
    for await (const chunk of req) body += chunk;
    let data: ActionBody = {};
    try { data = body ? (JSON.parse(body) as ActionBody) : {}; } catch { return send(400, { ok: false, error: 'bad json' }); }
    if (!isAction(name)) return send(404, { ok: false, error: 'unknown action' });
    return send(200, { result: actions[name](data), view: toView(world) } satisfies ActionResponse);
  }
  send(404, { error: 'not found' });
}).listen(PORT, () => console.log(`Tesseract API on http://localhost:${PORT}`));
