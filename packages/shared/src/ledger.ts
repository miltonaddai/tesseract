// Tiny double-entry ledger. Every transaction is a list of postings
// { account, asset, amount } whose amounts sum to zero per asset.
// The "mint" account is allowed to go negative, which is how supply enters the world.

export interface Posting { account: string; asset: string; amount: number }
export interface Tx { id: number; memo: string; postings: Posting[]; time: number }

export class Ledger {
  balances = new Map<string, number>(); // `${account}|${asset}` -> number
  txs: Tx[] = [];
  seq = 0;

  balance(account: string, asset: string): number {
    return this.balances.get(`${account}|${asset}`) ?? 0;
  }

  post(memo: string, postings: Posting[], time = 0): Tx {
    const sums: Record<string, number> = {};
    for (const p of postings) {
      if (!Number.isFinite(p.amount)) throw new Error('bad amount');
      sums[p.asset] = (sums[p.asset] ?? 0) + p.amount;
    }
    for (const [asset, s] of Object.entries(sums)) {
      if (Math.abs(s) > 1e-9) throw new Error(`unbalanced ${asset}: ${s}`);
    }
    for (const p of postings) {
      if (p.amount < 0 && p.account !== 'mint' && this.balance(p.account, p.asset) + p.amount < -1e-9) {
        throw new Error(`insufficient ${p.asset} in ${p.account}`);
      }
    }
    for (const p of postings) {
      const k = `${p.account}|${p.asset}`;
      this.balances.set(k, (this.balances.get(k) ?? 0) + p.amount);
    }
    const tx: Tx = { id: ++this.seq, memo, postings, time };
    this.txs.push(tx);
    if (this.txs.length > 500) this.txs.shift();
    return tx;
  }

  transfer(memo: string, from: string, to: string, asset: string, amount: number, time = 0): Tx {
    return this.post(memo, [
      { account: from, asset, amount: -amount },
      { account: to, asset, amount },
    ], time);
  }

  // sum of every account per asset; must be all zeros
  trialBalance(): Record<string, number> {
    const sums: Record<string, number> = {};
    for (const [k, v] of this.balances) {
      const asset = k.split('|')[1] ?? '';
      sums[asset] = (sums[asset] ?? 0) + v;
    }
    return sums;
  }

  isBalanced(): boolean {
    return Object.values(this.trialBalance()).every((v) => Math.abs(v) < 1e-6);
  }
}
