import { test } from 'vitest';
import assert from 'node:assert/strict';
import { Ledger, createWorld, buyPlot, placeDrill, upgradeDrill, sellOre, tick, credits, oreHeld, reserveLeft, RULES } from '../src/index';

test('ledger rejects unbalanced transactions', () => {
  const l = new Ledger();
  assert.throws(() => l.post('bad', [{ account: 'a', asset: 'x', amount: 5 }]));
});

test('ledger rejects overdrafts except for mint', () => {
  const l = new Ledger();
  assert.throws(() => l.transfer('t', 'alice', 'bob', 'credits', 1));
  l.transfer('t', 'mint', 'alice', 'credits', 10);
  assert.equal(l.balance('alice', 'credits'), 10);
});

test('buying a plot and drilling moves ore from the plot reserve to the wallet', () => {
  const w = createWorld({ seed: 1 });
  const p = w.plots.slice().sort((a, b) => a.price - b.price)[0]!;
  assert.equal(buyPlot(w, p.id).ok, true);
  assert.equal(credits(w), RULES.startCredits - p.price);
  assert.equal(placeDrill(w, p.id).ok, true);
  const before = reserveLeft(w, p);
  for (let i = 0; i < 60; i++) tick(w, 1);
  const mined = oreHeld(w, 'you', p.ore);
  assert.ok(mined > 0);
  assert.equal(reserveLeft(w, p), before - mined);
});

test('cannot drill land you do not own', () => {
  const w = createWorld({ seed: 1 });
  assert.equal(placeDrill(w, 0).ok, false);
});

test('reserves deplete and never go negative', () => {
  const w = createWorld({ seed: 2 });
  const p = w.plots.slice().sort((a, b) => a.price - b.price)[0]!;
  buyPlot(w, p.id); placeDrill(w, p.id);
  w.ledger.transfer('cash for test', 'mint', 'wallet:you', 'credits', 100000);
  for (let i = 0; i < 6; i++) upgradeDrill(w, p.id);
  for (let i = 0; i < 5000; i++) tick(w, 1);
  assert.equal(reserveLeft(w, p), 0);
});

test('ledger stays balanced through a long simulation with NPC companies', () => {
  const w = createWorld({ seed: 3 });
  const p = w.plots.slice().sort((a, b) => a.price - b.price)[0]!;
  buyPlot(w, p.id); placeDrill(w, p.id);
  for (let i = 0; i < 3000; i++) {
    tick(w, 1);
    if (i % 100 === 0) sellOre(w, p.ore, Infinity);
  }
  assert.equal(w.ledger.isBalanced(), true);
  assert.ok(w.plots.some((q) => q.owner && q.owner !== 'you'), 'NPCs should buy land');
});
