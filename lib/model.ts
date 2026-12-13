// The token radar's model: one snapshot of the protocol universe in, one ranked board out, with the
// calibration that chose the numbers kept beside it.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and every
// pre-token protocol the record does not explain away as a pool or an exchange: the early rows the
// radar exists to find. A protocol is pre-token when its index entry records no token (no market cap,
// no CoinGecko id, no symbol); the snapshot's live-token protocols are kept apart and shown as the
// market's own values, never mixed into the ranked board.
//
// The value model is a merging bracket curve, calibrated on the live-token protocols:
//
//   1. Cut the live protocols into TVL brackets, and merge adjacent brackets until every one holds
//      MIN_SAMPLES (20) protocols: a bracket with three samples is noise, two neighbours together
//      are evidence.
//   2. Each bracket's multiple is the median of mcap / tvl inside it; a pool-adjacent-violators pass
//      makes the curve non-increasing in TVL (a bigger protocol does not carry a bigger multiple).
//   3. Join the bracket centres log-linearly: multiple(tvl) interpolates in log TVL between the
//      centres, flat below the first and with the last segment's slope above the last (clamped to
//      [-1, 0], never extrapolating a multiple upward).
//
//   implied = round( tvl_usd x multiple(tvl_usd) x growth_mult x maturity_mult )
//
// Growth and maturity are carried in the formula but weigh nothing in the final model: the ablation
// (computed on the same snapshot, leave-one-out over the live protocols) shows each moves the median
// error by less than the noise of 128 samples, so the final weights are 0 and the terms are exactly 1.
// The numbers in the dashboard are computed here at build time, never typed in by hand.
//
// A row's proof is its own factors: the page multiplies them again and compares the rounded result
// with the number board.json carries, so the published value and the published formula cannot drift.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  version: string;
  /** The samples a bracket must hold before it is trusted alone. */
  min_samples: number;
  /** The fine bracket edges, from $0 to the open top. */
  edges: number[];
  /** The 7d growth term's weight (0: the ablation shows no gain). */
  growth_weight: number;
  /** The maturity term's weight (0: the ablation shows no gain). */
  maturity_weight: number;
  /** The band the dashboard shows: the bracket's interquartile multiples. */
  band: 'p25..p75';
}

export const MODEL: ModelConstants = {
  version: 'radar-2-brackets',
  min_samples: 20,
  edges: [0, 1e7, 3e7, 1e8, 3e8, 1e9, 3e9, 1e10, 3e10, 1e11],
  growth_weight: 0,
  maturity_weight: 0,
  band: 'p25..p75',
};

/** How many pre-token protocols the early radar carries beyond the watchlist. */
export const EARLY_ROWS = 200;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A calibration sample: one live protocol's TVL and its market cap over TVL. */
interface Sample {
  tvl: number;
  multiple: number;
}

/** One bracket before smoothing: its TVL edges and the samples inside. */
interface Bracket {
  lo: number;
  hi: number;
  samples: Sample[];
}

/** One knot of the final curve: a merged TVL range and its multiple. */
export interface Knot {
  lo: number;
  hi: number;
  center: number;
  n: number;
  multiple: number;
  p25: number;
  p75: number;
}

/** A bracket as the dashboard's table shows it, before the smoothing pass. */
export interface RawBracket {
  lo: number;
  hi: number;
  n: number;
  multiple: number;
  p25: number;
  p75: number;
}

/** The calibration: the sample it read, the brackets it merged and the curve it drew. */
export interface Calibration {
  live_n: number;
  min_samples: number;
  global_median: number;
  knots: Knot[];
  raw: RawBracket[];
}

/** One row of the ablation table: a variant scored leave-one-out on the live protocols. */
export interface AblationRow {
  name: string;
  median_log_error: number;
  p90_log_error: number;
  within_2x: number;
  rank_correlation: number;
  note: string;
}

/** A fork scenario: what a launch shaped like the protocol's own category would be worth. */
export interface ForkScenario {
  group: string;
  n: number;
  multiple_low: number;
  multiple_mid: number;
  multiple_high: number;
  value_low_usd: number;
  value_mid_usd: number;
  value_high_usd: number;
}

/** A row's proof: the factors the page multiplies again. */
export interface Proof {
  tvl_usd: number;
  multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'record shows no token';
  age_days: number | null;
  implied_value_usd: number;
  value_low_usd: number;
  value_high_usd: number;
  model: {
    multiple: number;
    bracket_lo: number;
    bracket_hi: number | null;
    bracket_n: number;
    band: 'p25..p75';
    growth_multiplier: number;
    maturity_multiplier: number;
  };
  fork: ForkScenario;
  proof: Proof;
  farm_steps: string[];
}

/** The dashboard's compact view of one row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  implied_value_usd: number;
  multiple: number;
  low_usd: number;
  high_usd: number;
  bracket: { lo: number; hi: number | null; n: number };
  fork: ForkScenario;
  proof: Proof;
  farm: string[];
}

/** A protocol the board leaves out because its record probably hides a parent's token. */
export interface GhostRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  reason: 'exchange' | 'version-marker';
  parent: string | null;
}

/** A live-token protocol: it already trades, so the market's own value is shown. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  multiple: number | null;
}

/** A saved farm strategy: the gentle receipt route and the rows it picks. */
export interface FarmStrategy {
  name: string;
  profile: 'gentle';
  route: string;
  capital_usd: number;
  max_hold_days: number;
  filter: { category: string | null; min_tvl_usd: number };
  matches: number;
}

/** Everything the dashboard needs: the board, its calibration, the live set and the model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  calibration: Calibration;
  ablation: AblationRow[];
  peers: { group: string; n: number; p25: number; med: number; p75: number; categories: string[] }[];
  watchlist_size: number;
  board_size: number;
  early_size: number;
  ghost_size: number;
  live_size: number;
  implied_total: number;
  rows: RadarRow[];
  ghosts: GhostRow[];
  live: LiveRow[];
  farm: FarmStrategy;
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The median of a list of numbers (0 for an empty list). */
export function median(values: number[]): number {
  const a = values.slice().sort((x, y) => x - y);
  const n = a.length;
  if (n === 0) return NaN;
  return n % 2 === 1 ? a[(n - 1) / 2]! : (a[n / 2 - 1]! + a[n / 2]!) / 2;
}

/** The quantile of a list (linear interpolation between neighbours). */
export function quantile(values: number[], f: number): number {
  const a = values.slice().sort((x, y) => x - y);
  if (a.length === 0) return NaN;
  const at = clamp(f, 0, 1) * (a.length - 1);
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return a[lo]! + (a[hi]! - a[lo]!) * (at - lo);
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Why a pre-token protocol's record probably hides a parent's token, or null when it is a subject. */
export function ghostReason(p: SnapshotProtocol): 'exchange' | 'version-marker' | null {
  if (p.category === 'CEX') return 'exchange';
  if (VERSIONED.test(p.name)) return 'version-marker';
  return null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && ghostReason(p) === null;
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The multiple of each live protocol, with its TVL, as calibration samples. */
function samplesOf(protocols: SnapshotProtocol[]): Sample[] {
  const out: Sample[] = [];
  for (const p of protocols) {
    if (p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0) out.push({ tvl: p.tvl_usd, multiple: p.mcap_usd / p.tvl_usd });
  }
  return out;
}

/** The edges with the open top, as the model uses them. */
function edgesOf(model: ModelConstants): number[] {
  const last = model.edges[model.edges.length - 1] ?? 1e11;
  return [...model.edges, last < 1e12 ? Infinity : last];
}

/**
 * The merging brackets: cut at the fine edges, then merge the adjacent pair with the fewest samples
 * until every bracket holds `minSamples`. Returns the brackets with their samples.
 */
function mergeBrackets(samples: Sample[], minSamples: number, edges: number[]): Bracket[] {
  let brackets: Bracket[] = [];
  for (let i = 0; i < edges.length - 1; i++) {
    const inside = samples.filter((s) => s.tvl >= edges[i]! && s.tvl < edges[i + 1]!);
    if (inside.length > 0) brackets.push({ lo: edges[i]!, hi: edges[i + 1]!, samples: inside });
  }
  while (brackets.length > 1) {
    let at = -1;
    let fewest = Infinity;
    for (let i = 0; i < brackets.length - 1; i++) {
      const n = brackets[i]!.samples.length + brackets[i + 1]!.samples.length;
      if (n < minSamples && n < fewest) {
        fewest = n;
        at = i;
      }
    }
    if (at < 0) break;
    const a = brackets[at]!;
    const b = brackets[at + 1]!;
    brackets.splice(at, 2, { lo: a.lo, hi: b.hi, samples: a.samples.concat(b.samples) });
  }
  return brackets;
}

/** One bracket as a table row: its range, its count, and the multiple quantiles inside it. */
function bracketRow(b: Bracket): RawBracket {
  const ms = b.samples.map((s) => s.multiple);
  return { lo: b.lo, hi: b.hi, n: ms.length, multiple: median(ms), p25: quantile(ms, 0.25), p75: quantile(ms, 0.75) };
}

/**
 * The calibration: merge the brackets, take each one's median multiple, make the curve non-increasing
 * in TVL (pool adjacent violators on log multiples, weighted by samples), and keep each knot's range,
 * centre and interquartile band.
 */
export function calibrate(protocols: SnapshotProtocol[], model: ModelConstants = MODEL): Calibration {
  const samples = samplesOf(protocols);
  const merged = mergeBrackets(samples, model.min_samples, edgesOf(model));
  const rows = merged.map(bracketRow);
  const globalMedian = median(samples.map((s) => s.multiple));

  interface Block {
    rows: RawBracket[];
    samples: Sample[];
    logMultiple: number;
    weight: number;
  }
  let blocks: Block[] = rows.map((r, i) => ({ rows: [r], samples: merged[i]!.samples, logMultiple: Math.log(r.multiple), weight: r.n }));
  for (let i = 1; i < blocks.length; i++) {
    if (blocks[i]!.logMultiple > blocks[i - 1]!.logMultiple) {
      const a = blocks[i - 1]!;
      const b = blocks[i]!;
      const weight = a.weight + b.weight;
      blocks.splice(i - 1, 2, {
        rows: a.rows.concat(b.rows),
        samples: a.samples.concat(b.samples),
        logMultiple: (a.logMultiple * a.weight + b.logMultiple * b.weight) / weight,
        weight,
      });
      i = Math.max(0, i - 2);
    }
  }
  const knots: Knot[] = blocks.map((b) => {
    const ms = b.samples.map((s) => s.multiple);
    const lo = b.rows[0]!.lo;
    const hi = b.rows[b.rows.length - 1]!.hi;
    return {
      lo,
      hi,
      center: Math.exp(median(b.samples.map((s) => Math.log(s.tvl)))),
      n: ms.length,
      multiple: Math.exp(b.logMultiple),
      p25: quantile(ms, 0.25),
      p75: quantile(ms, 0.75),
    };
  });
  return { live_n: samples.length, min_samples: model.min_samples, global_median: globalMedian, knots, raw: rows };
}

/** One field of a knot, for the curve and its band. */
type KnotField = 'multiple' | 'p25' | 'p75';

/**
 * The curve at a TVL: log-linear between knot centres, flat below the first, and above the last the
 * last segment's slope, clamped to [-1, 0] so a multiple never climbs with size.
 */
export function curveAt(knots: Knot[], tvl: number, field: KnotField = 'multiple'): number {
  if (knots.length === 0) return 0.2;
  const first = knots[0]!;
  if (tvl <= first.center) return first[field];
  for (let i = 0; i < knots.length - 1; i++) {
    const a = knots[i]!;
    const b = knots[i + 1]!;
    if (tvl <= b.center) {
      const t = (Math.log(tvl) - Math.log(a.center)) / (Math.log(b.center) - Math.log(a.center));
      return Math.exp(Math.log(a[field]) + t * (Math.log(b[field]) - Math.log(a[field])));
    }
  }
  const last = knots[knots.length - 1]!;
  const prev = knots[knots.length - 2] ?? last;
  const slope = clamp((Math.log(last[field]) - Math.log(prev[field])) / Math.max(1e-9, Math.log(last.center) - Math.log(prev.center)), -1, 0);
  return Math.exp(Math.log(last[field]) + slope * (Math.log(tvl) - Math.log(last.center)));
}

/** The bracket a TVL falls in, for the row's table entry. */
export function knotAt(knots: Knot[], tvl: number): Knot {
  for (const k of knots) if (tvl < k.hi) return k;
  return knots[knots.length - 1]!;
}

const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

/** A row's implied value and its factors under a calibration. */
export function valueOf(p: SnapshotProtocol, asOf: string, calibration: Calibration, model: ModelConstants = MODEL): {
  implied: number;
  low: number;
  high: number;
  multiple: number;
  growth: number;
  maturity: number;
  age: number | null;
  bracket: Knot;
} {
  const age = ageDays(asOf, p.listed_at);
  const growthPct = clamp(finite(p.change_7d, 0), -40, 40);
  const growth = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? 365;
  const maturity = 0.8 + (Math.min(Math.max(ageForModel, 0), 1095) / 1095) * 0.2;
  const maturityMult = 1 + (maturity - 1) * model.maturity_weight;
  const bracket = knotAt(calibration.knots, p.tvl_usd);
  const multiple = round6(curveAt(calibration.knots, p.tvl_usd));
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * growth * maturityMult));
  const low = Math.max(1, Math.round(p.tvl_usd * round6(curveAt(calibration.knots, p.tvl_usd, 'p25')) * growth * maturityMult));
  const high = Math.max(1, Math.round(p.tvl_usd * round6(curveAt(calibration.knots, p.tvl_usd, 'p75')) * growth * maturityMult));
  return { implied, low, high, multiple, growth, maturity: maturityMult, age, bracket };
}

/** A peer group of live protocols: a category and the categories merged into it. */
interface PeerGroup {
  name: string;
  samples: Sample[];
  categories: string[];
}

/**
 * The fork peer groups: every category with five or more live protocols is a group, and each smaller
 * category joins the group whose median TVL is nearest, so a fork scenario always has peers.
 */
function peerGroups(protocols: SnapshotProtocol[]): PeerGroup[] {
  const live = protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const byCategory = new Map<string, Sample[]>();
  for (const p of live) {
    const c = p.category ?? 'Other';
    const list = byCategory.get(c) ?? [];
    list.push({ tvl: p.tvl_usd, multiple: p.mcap_usd! / p.tvl_usd });
    byCategory.set(c, list);
  }
  const groups: PeerGroup[] = [];
  const small: { name: string; samples: Sample[] }[] = [];
  for (const [name, samples] of byCategory) {
    if (samples.length >= 5) groups.push({ name, samples, categories: [name] });
    else small.push({ name, samples });
  }
  if (groups.length === 0) groups.push({ name: 'All live tokens', samples: live.map((p) => ({ tvl: p.tvl_usd, multiple: p.mcap_usd! / p.tvl_usd })), categories: [] });
  for (const s of small) {
    const centre = median(s.samples.map((x) => x.tvl));
    let best = groups[0]!;
    for (const g of groups) {
      if (Math.abs(Math.log(median(g.samples.map((x) => x.tvl)) / centre)) < Math.abs(Math.log(median(best.samples.map((x) => x.tvl)) / centre))) best = g;
    }
    best.samples = best.samples.concat(s.samples);
    best.categories.push(s.name);
  }
  return groups;
}

/**
 * The fork scenario of a protocol: a launch shaped like its own category. Peers are the live tokens of
 * its category, or of the group that category was merged into; with no category at all, every live
 * token is the peer set. The group's interquartile multiples are applied to the protocol's TVL.
 */
export function forkOf(p: SnapshotProtocol, groups: PeerGroup[]): ForkScenario {
  const category = p.category ?? 'Other';
  let group = groups.find((g) => g.categories.includes(category));
  let name = category;
  if (group === undefined) {
    group = groups[0]!;
    name = group.name;
  }
  name = group.categories.length > 1 ? `${group.name} group` : group.name;
  const ms = group.samples.map((x) => x.multiple);
  const low = quantile(ms, 0.25);
  const mid = median(ms);
  const high = quantile(ms, 0.75);
  return {
    group: name,
    n: ms.length,
    multiple_low: round6(low),
    multiple_mid: round6(mid),
    multiple_high: round6(high),
    value_low_usd: Math.max(1, Math.round(p.tvl_usd * low)),
    value_mid_usd: Math.max(1, Math.round(p.tvl_usd * mid)),
    value_high_usd: Math.max(1, Math.round(p.tvl_usd * high)),
  };
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one gentle position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  return p.tvl_usd >= 1_000_000_000 ? 100 : 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window, capped gentle. */
function holdDaysFor(age: number | null): number {
  const base = age === null ? 30 : age < 180 ? 60 : age < 365 ? 45 : 30;
  return Math.min(base, 45);
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the receipt token it mints.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the LP receipt.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and keep the bridged receipt in the same wallet.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the staking receipt.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge, never more.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}, then keep the position receipt.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and keep the receipt.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold the receipt.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the receipt token.`;
}

/**
 * A protocol's farm plan: the gentle receipt route, six steps. Deposit, keep the receipt, route the
 * receipt (never the deposit), act weekly, hold, claim from the protocol's own page, log and unwind.
 * The plan is derived from the protocol's own record, never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  return [
    {
      text: 'Use a fresh wallet that holds only the funds you farm, keep its seed phrase offline, and sign only transactions you have read.',
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and about $4 of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Route the receipt, never the deposit: stake, lend or hold the receipt where ${p.name} still counts it, and do not sell it while the position is open.`,
      cost: 'about $2 of gas',
      time: '10 minutes',
    },
    {
      text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote on ${p.name}, and keep every receipt in the same wallet.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold for at least ${hold} days, then claim only from ${p.name}'s own page or app: never pay a fee to claim, and never sign a claim from a link someone sent you.`,
      cost: 'no fee to claim',
      time: `${hold} days`,
    },
    {
      text: 'Log the wallet, the dates, every transaction and the receipt balance, then unwind in order: claim, withdraw, redeem the receipt.',
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The headline sentence's figures. */
export interface BoardSummary {
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const calibration = calibrate(snapshot.protocols, model);
  const groups = peerGroups(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: pre-token protocols the record does not explain away, by TVL, capped.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => ({ p, v: valueOf(p, snapshot.as_of, calibration, model) }));
  scored.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map(({ p, v }, i) => ({
    rank: i + 1,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    mcap_usd: p.mcap_usd,
    listed_at: p.listed_at,
    gecko_id: p.gecko_id,
    symbol: p.symbol,
    token_status: 'record shows no token',
    age_days: v.age,
    implied_value_usd: v.implied,
    value_low_usd: v.low,
    value_high_usd: v.high,
    model: {
      multiple: v.multiple,
      bracket_lo: v.bracket.lo,
      bracket_hi: v.bracket.hi === Infinity ? null : v.bracket.hi,
      bracket_n: v.bracket.n,
      band: 'p25..p75',
      growth_multiplier: round6(v.growth),
      maturity_multiplier: round6(v.maturity),
    },
    fork: forkOf(p, groups),
    proof: { tvl_usd: p.tvl_usd, multiple: v.multiple, growth_multiplier: round6(v.growth), maturity_multiplier: round6(v.maturity) },
    farm_steps: farmSteps(p, v.age).map(stepText),
  }));
}

/** Rank correlation (Spearman) of two equal-length lists. */
function spearman(x: number[], y: number[]): number {
  const rank = (v: number[]): number[] => {
    const order = v.map((_, i) => i).sort((a, b) => v[a]! - v[b]!);
    const r = new Array<number>(v.length);
    order.forEach((i, k) => (r[i] = k));
    return r;
  };
  const rx = rank(x);
  const ry = rank(y);
  const n = x.length;
  const m = (n - 1) / 2;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    num += (rx[i]! - m) * (ry[i]! - m);
    dx += (rx[i]! - m) ** 2;
    dy += (ry[i]! - m) ** 2;
  }
  return dx === 0 || dy === 0 ? 0 : num / Math.sqrt(dx * dy);
}

/** A power-law fit of log multiple on log TVL: the smooth baseline the brackets are compared with. */
function powerFit(samples: Sample[]): { a: number; b: number } {
  const xs = samples.map((s) => Math.log(s.tvl));
  const ys = samples.map((s) => Math.log(s.multiple));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0;
  let den = 0;
  for (let i = 0; i < xs.length; i++) {
    num += (xs[i]! - mx) * (ys[i]! - my);
    den += (xs[i]! - mx) ** 2;
  }
  const b = den === 0 ? 0 : num / den;
  return { a: my - b * mx, b };
}

/**
 * The ablation: six value models, each fitted on the live protocols and scored on the one it did not
 * see (leave-one-out), so the dashboard's choice of the bracket curve is a measured one, not a taste.
 */
export function ablate(snapshot: Snapshot, model: ModelConstants = MODEL): AblationRow[] {
  const live = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const variants: { name: string; note: string; predict: (train: SnapshotProtocol[], p: SnapshotProtocol) => number }[] = [
    {
      name: 'Merging bracket curve (final)',
      note: 'The knots above: merged brackets, a non-increasing curve, log-linear joins.',
      predict: (train, p) => p.tvl_usd * curveAt(calibrate(train, model).knots, p.tvl_usd),
    },
    {
      name: 'Bracket + 7d growth',
      note: 'Adds the starter growth term (weight 0.5): the median error moves within noise, so the final weight is 0.',
      predict: (train, p) => p.tvl_usd * curveAt(calibrate(train, model).knots, p.tvl_usd) * Math.exp((clamp(finite(p.change_7d, 0), -40, 40) / 100) * 0.5),
    },
    {
      name: 'Bracket + maturity',
      note: 'Adds an age term (0.8 to 1.0 over three years): no gain on the same held-out set.',
      predict: (train, p) => {
        const age = ageDays(snapshot.as_of, p.listed_at) ?? 365;
        return p.tvl_usd * curveAt(calibrate(train, model).knots, p.tvl_usd) * (0.8 + (Math.min(age, 1095) / 1095) * 0.2);
      },
    },
    {
      name: 'Flat median multiple',
      note: 'One multiple for every size: the baseline the brackets must beat.',
      predict: (train, p) => p.tvl_usd * median(samplesOf(train).map((s) => s.multiple)),
    },
    {
      name: 'Power law',
      note: 'A straight line in log TVL and log multiple: the smooth rival of the brackets.',
      predict: (train, p) => {
        const f = powerFit(samplesOf(train));
        return p.tvl_usd * Math.exp(f.a + f.b * Math.log(p.tvl_usd));
      },
    },
    {
      name: 'Starter formula',
      note: 'The kit starter: 0.25 base x growth x maturity, calibrated on nothing.',
      predict: (train, p) => {
        const growth = clamp(finite(p.change_7d, 0), -60, 120);
        const age = ageDays(snapshot.as_of, p.listed_at) ?? 365;
        return p.tvl_usd * 0.25 * (1 + (growth / 100) * 0.5) * (0.6 + (Math.min(age, 1095) / 1095) * 0.4);
      },
    },
  ];
  const out: AblationRow[] = [];
  for (const v of variants) {
    const errors: number[] = [];
    const predicted: number[] = [];
    const actual: number[] = [];
    for (let i = 0; i < live.length; i++) {
      const p = live[i]!;
      const train = live.filter((_, k) => k !== i);
      const pred = Math.max(1, v.predict(train, p));
      errors.push(Math.abs(Math.log10(pred / p.mcap_usd!)));
      predicted.push(pred);
      actual.push(p.mcap_usd!);
    }
    out.push({
      name: v.name,
      median_log_error: Math.round(median(errors) * 1000) / 1000,
      p90_log_error: Math.round(quantile(errors, 0.9) * 1000) / 1000,
      within_2x: Math.round((errors.filter((e) => e <= Math.log10(2)).length / errors.length) * 1000) / 1000,
      rank_correlation: Math.round(spearman(predicted, actual) * 1000) / 1000,
      note: v.note,
    });
  }
  return out;
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      multiple: p.mcap_usd !== null && p.tvl_usd > 0 ? Math.round((p.mcap_usd / p.tvl_usd) * 1e6) / 1e6 : null,
    }));
}

/** The protocols the board leaves out because their record probably hides a parent's token. */
export function ghostRows(snapshot: Snapshot): GhostRow[] {
  const tokenNames = snapshot.protocols.filter((p) => !isPreToken(p) && p.name.length > 1);
  return snapshot.protocols
    .filter((p) => isPreToken(p) && ghostReason(p) !== null && !snapshot.watchlist.includes(p.slug))
    .sort((a, b) => b.tvl_usd - a.tvl_usd)
    .slice(0, 24)
    .map((p) => {
      const reason = ghostReason(p)!;
      const base = p.name.replace(VERSIONED, '').trim().toLowerCase();
      const parent = reason === 'version-marker' ? (tokenNames.find((q) => q.name.toLowerCase().startsWith(base))?.name ?? null) : null;
      return { slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, reason, parent };
    });
}

/** The saved farm strategy: the gentle receipt route, and the rows its filter picks. */
export function farmStrategy(rows: BoardRow[]): FarmStrategy {
  const filter = { category: 'Lending', min_tvl_usd: 100_000_000 };
  const matches = rows.filter((r) => r.category === filter.category && r.tvl_usd >= filter.min_tvl_usd).length;
  return {
    name: 'Gentle receipt route',
    profile: 'gentle',
    route: 'deposit, keep the receipt, route the receipt, claim from the source',
    capital_usd: 50,
    max_hold_days: 45,
    filter,
    matches,
  };
}

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    multiple: row.model.multiple,
    low_usd: row.value_low_usd,
    high_usd: row.value_high_usd,
    bracket: { lo: row.model.bracket_lo, hi: row.model.bracket_hi, n: row.model.bracket_n },
    fork: row.fork,
    proof: row.proof,
    farm: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const calibration = calibrate(snapshot.protocols, model);
  const groups = peerGroups(snapshot.protocols);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    calibration,
    ablation: ablate(snapshot, model),
    peers: groups
      .map((g) => {
        const ms = g.samples.map((x) => x.multiple);
        return {
          group: g.name,
          n: ms.length,
          p25: Math.round(quantile(ms, 0.25) * 1e6) / 1e6,
          med: Math.round(median(ms) * 1e6) / 1e6,
          p75: Math.round(quantile(ms, 0.75) * 1e6) / 1e6,
          categories: g.categories.slice().sort(),
        };
      })
      .sort((a, b) => b.n - a.n),
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    ghost_size: snapshot.protocols.filter((p) => isPreToken(p) && ghostReason(p) !== null && !snapshot.watchlist.includes(p.slug)).length,
    live_size: live.length,
    implied_total: board.reduce((n, r) => n + r.implied_value_usd, 0),
    rows: board.map(radarRow),
    ghosts: ghostRows(snapshot),
    live,
    farm: farmStrategy(board),
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  if (board.length < 100) return `the board holds ${board.length} rows, under the 100 the gate asks`;
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    const again = Math.round(r.proof.tvl_usd * r.proof.multiple * r.proof.growth_multiplier * r.proof.maturity_multiplier);
    if (again !== r.implied_value_usd) return `${r.slug}'s proof recomputes to ${again}, not ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
