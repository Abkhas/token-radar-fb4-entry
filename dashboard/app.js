// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and renders
// the cover with its model and farm panels, the ranked board with its filter, page size and detail
// drawer, the bracket table and curve, the coefficients and the weight ladders, the ablation with its
// honest numbers, the ten-step farm route with its economics, the Farm Desk with its sliders, day
// table, exposure and CSV export, the 758-protocol ledger, the ghost list and the live-token set. No
// network: every byte it shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', tab: 'board', sort: 'rank', dir: 1, selected: null, size: 14, page: 0 };

  // ---- formatting -------------------------------------------------------------------------
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtWhole(n) { return isFinite(n) ? Math.round(n).toLocaleString('en-US') : 'n/a'; }
  function fmtMult(n) { return 'x' + (isFinite(n) ? n.toFixed(3) : 'n/a'); }
  function fmtTerm(n) { return isFinite(n) ? n.toFixed(3) : 'n/a'; }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pct(n) { return (n * 100).toFixed(1) + '%'; }
  function signedUsd(n) { return (n < 0 ? '\u2212$' : '+$') + Math.abs(Math.round(n)).toLocaleString('en-US'); }
  function verdictChip(v) { return '<span class="verdict ' + v + '">' + v + '</span>'; }

  // ---- the proof ---------------------------------------------------------------------------
  // Every row is rebuilt here from the published constants (the knots, the weights and the row's
  // own numbers) and compared field by field to the board: the page proves the board, it does not
  // trust it. Merged from the FB5 proof: the whole board is checked, rows x fields, every check
  // counted, the first mismatches named, and each row's day-by-day plan re-summed to its net.
  var cal = DATA.calibration;
  var M = DATA.model;

  function round6(n) { return Math.round(n * 1e6) / 1e6; }
  function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }

  function curveAt(tvl, field) {
    var knots = cal.knots, f = field || 'multiple';
    if (knots.length === 0) return 0.2;
    var first = knots[0];
    if (tvl <= first.center) return first[f];
    for (var i = 0; i < knots.length - 1; i++) {
      var a = knots[i], b = knots[i + 1];
      if (tvl <= b.center) {
        var t = (Math.log(tvl) - Math.log(a.center)) / (Math.log(b.center) - Math.log(a.center));
        return Math.exp(Math.log(a[f]) + t * (Math.log(b[f]) - Math.log(a[f])));
      }
    }
    var last = knots[knots.length - 1], prev = knots[knots.length - 2] || last;
    var slope = clamp((Math.log(last[f]) - Math.log(prev[f])) / Math.max(1e-9, Math.log(last.center) - Math.log(prev.center)), -1, 0);
    return Math.exp(Math.log(last[f]) + slope * (Math.log(tvl) - Math.log(last.center)));
  }

  function knotAt(tvl) {
    for (var i = 0; i < cal.knots.length; i++) if (tvl < cal.knots[i].hi) return cal.knots[i];
    return cal.knots[cal.knots.length - 1];
  }

  function peerOf(r) {
    var n = r.peer.n, above = r.peer.above;
    var share = n === 0 ? 0.5 : above / n;
    var logOdds = Math.log((above + 1) / (n - above + 1));
    return {
      share_above: Math.round(share * 1000) / 1000,
      log_odds: Math.round(logOdds * 1000) / 1000,
      multiplier: round6(Math.exp(logOdds * M.peer_weight * (n / (n + M.peer_shrink))))
    };
  }

  function econOf(deposit, multiple, hold) {
    var weeks = Math.ceil(hold / 7);
    var gas = 3 + 4 + 2 + 2 * weeks + 3;
    var hours = Math.round(((75 + 10 * weeks) / 60) * 100) / 100;
    var token = Math.max(1, Math.round(deposit * multiple));
    var net = token - gas;
    return { weeks: weeks, gas: gas, hours: hours, token: token, net: net, per_hour: Math.round(net / hours), break_even: round6(gas / deposit) };
  }

  // One row, rebuilt: each field is [what the board says, what the page computes].
  function rowProof(r) {
    var e = r.economics;
    var multiple = round6(curveAt(r.tvl_usd));
    var growth = round6(Math.exp(clamp(r.change_7d === null ? 0 : r.change_7d, -M.growth_clamp, M.growth_clamp) / 100 * M.growth_weight));
    var ageZ = (Math.log((r.age_days === null ? 365 : r.age_days) + 1) - cal.age_log_mean) / cal.age_log_sd;
    var ageMult = round6(Math.exp(ageZ * M.age_weight));
    var peer = peerOf(r);
    var knot = knotAt(r.tvl_usd);
    var econ = econOf(e.deposit_usd, multiple, e.hold_days);
    var days = deskDays(e.deposit_usd, multiple, e.hold_days, 2, 10);
    var last = days[days.length - 1];
    return {
      curve_multiple: [r.multiple, multiple],
      growth: [r.proof.growth_multiplier, growth],
      age: [r.proof.age_multiplier, ageMult],
      peer_odds: [r.peer.log_odds, peer.log_odds],
      peer_share: [r.peer.share_above, peer.share_above],
      peer_multiple: [r.peer.multiplier, peer.multiplier],
      implied: [r.implied_value_usd, Math.max(1, Math.round(r.tvl_usd * multiple * peer.multiplier * growth * ageMult))],
      band_low: [r.low_usd, Math.max(1, Math.round(r.tvl_usd * round6(curveAt(r.tvl_usd, 'p25')) * peer.multiplier * growth * ageMult))],
      band_high: [r.high_usd, Math.max(1, Math.round(r.tvl_usd * round6(curveAt(r.tvl_usd, 'p75')) * peer.multiplier * growth * ageMult))],
      bracket_lo: [r.bracket.lo, knot.lo],
      bracket_n: [r.bracket.n, knot.n],
      weeks: [e.weeks, econ.weeks],
      gas: [e.gas_usd, econ.gas],
      hours: [e.active_hours, econ.hours],
      airdrop: [e.token_value_usd, econ.token],
      net: [e.net_usd, econ.net],
      net_per_hour: [e.net_per_hour_usd, econ.per_hour],
      break_even: [e.break_even_multiple, econ.break_even],
      band_net_low: [e.band_net_low_usd, e.peer_low_usd - e.gas_usd],
      band_net_high: [e.band_net_high_usd, e.peer_high_usd - e.gas_usd],
      desk_days: [e.hold_days + 1, days.length],
      desk_gas: [e.gas_usd, last.gas_cum_usd],
      desk_hours: [e.active_hours, last.hours_cum],
      desk_airdrop: [e.token_value_usd, last.airdrop_usd],
      desk_net: [e.net_usd, last.net_usd]
    };
  }

  function verifyBoard() {
    var bad = [], checks = 0, mismatched = 0, fields = [], fieldBad = {};
    DATA.rows.forEach(function (r) {
      var p = rowProof(r);
      if (fields.length === 0) fields = Object.keys(p);
      fields.forEach(function (f) {
        checks++;
        if (p[f][0] !== p[f][1]) {
          mismatched++;
          fieldBad[f] = (fieldBad[f] || 0) + 1;
          if (bad.length < 8) bad.push({ slug: r.slug, field: f, board: p[f][0], recomputed: p[f][1] });
        }
      });
    });
    return { rows: DATA.rows.length, fields: fields, checks: checks, mismatched: mismatched, first: bad, fieldBad: fieldBad };
  }
  var PROOF = verifyBoard();

  // The ledger's own proof: every line a whole count, the lines adding to the snapshot's total, and
  // the three lines the page can count itself (board, ghosts, the live view) matching what it renders.
  function verifyLedger() {
    var L = DATA.ledger;
    var bad = [], checks = 0, byLabel = {};
    L.lines.forEach(function (l) { byLabel[l.label] = l.n; });
    L.lines.forEach(function (l) {
      checks++;
      if (!(l.n >= 0) || Math.round(l.n) !== l.n) bad.push(l.label + ': ' + l.n + ' is not a whole count');
    });
    checks++;
    if (L.lines.reduce(function (n, l) { return n + l.n; }, 0) !== L.total) bad.push('the lines do not add to ' + L.total);
    checks++;
    if (L.sum !== L.total || !L.balanced) bad.push('the ledger is not balanced: ' + L.sum + ' of ' + L.total);
    checks++;
    if (byLabel['On the board'] !== DATA.rows.length) bad.push('the board line is not the page\'s ' + DATA.rows.length + ' rows');
    checks++;
    if (byLabel['Ghost records'] !== DATA.ghost_size) bad.push('the ghost line is not the page\'s ' + DATA.ghost_size + ' ghosts');
    checks++;
    if (byLabel['Live tokens in the view'] !== DATA.live.length) bad.push('the live line is not the page\'s ' + DATA.live.length + ' live rows');
    return { checks: checks, lines: L.lines.length, total: L.total, bad: bad };
  }
  var LEDGER_PROOF = verifyLedger();

  function rowChecks(r) {
    var p = rowProof(r), ok = 0, bad = [];
    Object.keys(p).forEach(function (f) { if (p[f][0] === p[f][1]) ok++; else bad.push(f); });
    return { ok: ok, total: Object.keys(p).length, bad: bad };
  }

  // ---- cover ------------------------------------------------------------------------------
  var best = DATA.rows[0];
  var stats = [
    { k: 'Board', v: DATA.board_size + ' rows', s: DATA.early_size + ' early + watchlist' },
    { k: 'Implied value', v: fmtUsd(DATA.implied_total), s: 'all rows, together' },
    { k: 'Top pick', v: best ? fmtUsd(best.implied_value_usd) : 'n/a', s: best ? best.name : '' },
    { k: 'Calibration', v: fmtMult(cal.global_median), s: cal.live_n + ' live tokens, median' },
    { k: 'Brackets', v: String(cal.knots.length), s: 'merged from ' + cal.raw.length },
    { k: 'Ghosts', v: String(DATA.ghost_size), s: 'records left out' }
  ];
  document.getElementById('stats').innerHTML = stats.map(function (s) {
    return '<div class="stat"><div class="k">' + esc(s.k) + '</div><div class="v">' + esc(s.v) + ' <small>' + esc(s.s) + '</small></div></div>';
  }).join('');

  document.getElementById('read').innerHTML =
    'Read in one line: <b>every pre-token protocol gets the median multiple of the live tokens in its TVL bracket</b>, ' +
    'then three small terms move it: <b>peer odds</b>, <b>7d growth</b> and <b>age</b>. ' +
    'A protocol with <span class="ex">' + fmtUsd(best ? best.tvl_usd : 0) + '</span> of TVL at <span class="ex">' + fmtMult(best ? best.multiple : 0) + '</span> ' +
    'is worth <span class="ex">' + fmtUsd(best ? best.implied_value_usd : 0) + '</span>. ' +
    'The board ranks what could launch, not what already trades.';

  function drawPanels() {
    var f = DATA.farm;
    var e = f.economics;
    var finalA = DATA.ablation.filter(function (a) { return a.name.indexOf('(final)') >= 0; })[0];
    var flatA = DATA.ablation.filter(function (a) { return a.name.indexOf('Flat') === 0; })[0];
    var firstBad = PROOF.first.map(function (b) {
      return esc(b.slug) + ' ' + esc(b.field) + ': board ' + b.board + ', page ' + b.recomputed;
    }).join('; ');
    document.getElementById('panels').innerHTML =
      '<div class="card panel"><h2>MODEL <span class="faint">' + esc(M.version) + '</span></h2>' +
      '<p class="formula">implied = TVL × curve(TVL) × peer × growth × age</p>' +
      '<dl class="kv">' +
      '<dt>Size curve</dt><dd>' + cal.knots.length + ' merged brackets over ' + cal.live_n + ' live tokens, non-increasing</dd>' +
      '<dt>Peer odds</dt><dd>weight ' + M.peer_weight + ', shrink n/(n+' + M.peer_shrink + ')</dd>' +
      '<dt>7d growth</dt><dd>weight ' + M.growth_weight + ', clamped to ±' + M.growth_clamp + '%</dd>' +
      '<dt>Age</dt><dd>weight ' + M.age_weight + ' on the log-age z-score</dd>' +
      '<dt>Bracket floor</dt><dd>' + M.min_samples + ' live samples per merged bracket</dd>' +
      '</dl>' +
      '<p class="note">The board ranks pre-token records only. A wrapped, bridged, staked or exchange record is read as a ghost of a token that already trades, so it never sits at the top of the board.</p></div>' +
      '<div class="card panel"><h2>FARM <span class="faint">economics, ' + esc(f.profile) + ' profile</span></h2>' +
      '<p class="formula">' + esc(f.route) + '</p>' +
      '<dl class="kv">' +
      '<dt>Deposit</dt><dd>$' + e.deposit_usd + ' in ' + esc(best.name) + ', receiver kept in one wallet</dd>' +
      '<dt>Gas</dt><dd>about $' + e.gas_usd + ' over the route: one-time steps plus a weekly action</dd>' +
      '<dt>Hold</dt><dd>' + e.hold_days + ' days (' + e.weeks + ' weekly actions), capped at ' + f.max_hold_days + '</dd>' +
      '<dt>Receipt</dt><dd>your $' + e.deposit_usd + ' back when you redeem it; the token, at the board\'s ' + fmtMult(e.model_multiple) + ', is worth $' + e.token_value_usd + ' more</dd>' +
      '<dt>Airdrop</dt><dd>the return: it has to beat the $' + e.gas_usd + ' of gas to come out even</dd>' +
      '<dt>Verdict</dt><dd>' + verdictChip(e.verdict) + ' net <b>' + signedUsd(e.net_usd) + '</b> at this multiple, ' + signedUsd(e.net_per_hour_usd) + ' an hour of work; break-even ' + fmtMult(e.break_even_multiple) + '</dd>' +
      '<dt>Filter</dt><dd>' + esc(f.filter.category || 'any') + ', TVL ≥ ' + fmtUsd(f.filter.min_tvl_usd) + ' (' + f.matches + ' rows)</dd>' +
      '</dl>' +
      '<p class="note">The receipt is a claim on the deposit, not a token: the airdrop is the return. Open the Farm plan tab for the ten steps.</p></div>' +
      '<div class="card panel"><h2>PROOF <span class="faint">the evidence, then the method</span></h2>' +
      '<p class="formula">' + (PROOF.mismatched === 0
        ? PROOF.checks + ' checks over ' + PROOF.rows + ' rows, 0 mismatched: the whole board recomputes'
        : PROOF.mismatched + ' of ' + PROOF.checks + ' checks mismatch') + '</p>' +
      '<dl class="kv">' +
      '<dt>Board</dt><dd>' + PROOF.rows + ' rows × ' + PROOF.fields.length + ' fields, rebuilt in the page from the published knots, weights and the row\'s own numbers, then compared to the board</dd>' +
      '<dt>First mismatch</dt><dd>' + (PROOF.first.length === 0 ? 'none: no row disagrees, so the board is the model\'s own output, not a list' : firstBad) + '</dd>' +
      '<dt>Farm desk</dt><dd>each row\'s day-by-day plan re-sums to its net: ' + (PROOF.rows - (PROOF.fieldBad.desk_net || 0)) + ' of ' + PROOF.rows + ' rows</dd>' +
      '<dt>Held-out error</dt><dd>' + finalA.median_log_error.toFixed(3) + ' median, ' + finalA.p90_log_error.toFixed(3) + ' p90; the flat median gives ' + flatA.median_log_error.toFixed(3) + '</dd>' +
      '<dt>Within 2x</dt><dd>' + pct(finalA.within_2x) + ' of the ' + cal.live_n + ' tokens, Spearman rank ' + finalA.rank_correlation.toFixed(3) + '</dd>' +
      '<dt>Calibration</dt><dd>' + fmtMult(cal.global_median) + ' median multiple over ' + cal.live_n + ' live tokens, ' + cal.knots.length + ' brackets</dd>' +
      '<dt>Ledger</dt><dd>' + (LEDGER_PROOF.bad.length === 0
        ? LEDGER_PROOF.checks + ' checks over ' + LEDGER_PROOF.lines + ' lines, 0 mismatched: the lines add to ' + LEDGER_PROOF.total + ', and the board, ghost and live lines are the page\'s own counts'
        : LEDGER_PROOF.bad.join('; ')) + '</dd>' +
      '</dl>' +
      '<p class="note">Every number is a held-out one: fit on ' + (cal.live_n - 1) + ' live tokens, predict the one left out, for all ' + cal.live_n + '. Each row carries its own factors too: open one on the board to read its proof, its peer odds and its fork band.</p></div>' +
      '<div class="card panel"><h2>LEDGER <span class="faint">' + DATA.ledger.total + ' protocols, one bucket each</span></h2>' +
      '<p class="formula">the snapshot, reconciled line by line</p>' +
      '<dl class="kv">' +
      DATA.ledger.lines.map(function (l) { return '<dt>' + esc(l.label) + '</dt><dd>' + l.n + ' · ' + (100 * l.n / DATA.ledger.total).toFixed(0) + '%</dd>'; }).join('') +
      '</dl>' +
      '<p class="note">The lines add up to ' + DATA.ledger.sum + ' of ' + DATA.ledger.total + ': ' + (DATA.ledger.balanced ? 'balanced, nothing counted twice and nothing missing' : 'not balanced') + '. Open the Ledger tab for what each line means.</p></div>';
  }

  // ---- tabs -------------------------------------------------------------------------------
  var TABS = [
    { id: 'board', label: 'Board', n: DATA.rows.length },
    { id: 'brackets', label: 'Brackets', n: cal.knots.length },
    { id: 'ablation', label: 'Ablation', n: DATA.ablation.length },
    { id: 'farm', label: 'Farm plan', n: DATA.farm.matches },
    { id: 'desk', label: 'Farm Desk', n: null },
    { id: 'ledger', label: 'Ledger', n: DATA.ledger.total },
    { id: 'ghosts', label: 'Ghosts', n: DATA.ghost_size },
    { id: 'live', label: 'Live tokens', n: DATA.live.length }
  ];
  var tabs = document.getElementById('tabs');
  function drawTabs() {
    tabs.innerHTML = TABS.map(function (t) {
      return '<button role="tab" data-tab="' + t.id + '" aria-selected="' + (state.tab === t.id) + '">' + esc(t.label) + (t.n === null ? '' : '<span class="n">' + t.n + '</span>') + '</button>';
    }).join('');
  }
  tabs.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-tab]');
    if (!b) return;
    state.tab = b.getAttribute('data-tab');
    drawTabs();
    draw();
    window.scrollTo(0, 0);
  });

  // ---- the board --------------------------------------------------------------------------
  var COLUMNS = [
    { key: 'rank', label: '#', num: true },
    { key: 'name', label: 'Protocol' },
    { key: 'category', label: 'Category' },
    { key: 'tvl_usd', label: 'TVL', num: true },
    { key: 'multiple', label: 'Curve x', num: true },
    { key: 'peer', label: 'Peer x', num: true },
    { key: 'growth', label: 'Growth x', num: true },
    { key: 'age', label: 'Age x', num: true },
    { key: 'implied_value_usd', label: 'Implied value', num: true },
    { key: 'low_usd', label: 'Band (p25..p75)', num: true },
    { key: 'net', label: 'Farm net / h', num: true }
  ];
  var SIZES = [12, 14, 25, 50, 100];

  function categories() {
    var seen = {};
    DATA.rows.forEach(function (r) { seen[r.category || 'Other'] = 1; });
    return Object.keys(seen).sort();
  }

  function sortValue(r, k) {
    if (k === 'peer') return r.peer.multiplier;
    if (k === 'growth') return r.proof.growth_multiplier;
    if (k === 'age') return r.proof.age_multiplier;
    if (k === 'net') return r.economics.net_per_hour_usd;
    return r[k];
  }

  function visibleRows() {
    var q = state.q.toLowerCase();
    var rows = DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (!q) return true;
      return (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase().indexOf(q) >= 0;
    });
    var k = state.sort;
    rows.sort(function (a, b) {
      var x = sortValue(a, k);
      var y = sortValue(b, k);
      if (x === null || x === undefined) x = -Infinity;
      if (y === null || y === undefined) y = -Infinity;
      if (typeof x === 'string' || typeof y === 'string') return String(x).localeCompare(String(y)) * state.dir;
      return (x - y) * state.dir;
    });
    return rows;
  }

  function drawBoard() {
    var rows = visibleRows();
    var pages = Math.max(1, Math.ceil(rows.length / state.size));
    if (state.page >= pages) state.page = pages - 1;
    if (state.page < 0) state.page = 0;
    var from = state.page * state.size;
    var page = rows.slice(from, from + state.size);
    var html = '<div class="toolbar">' +
      '<input id="q" type="search" placeholder="Filter by name, slug, category or chain" value="' + esc(state.q) + '" aria-label="Filter the board">' +
      '<select id="cat" aria-label="Category"><option value="all">All categories</option>' +
      categories().map(function (c) { return '<option' + (state.category === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') +
      '</select>' +
      '<select id="size" aria-label="Rows per page">' +
      SIZES.map(function (s) { return '<option value="' + s + '"' + (state.size === s ? ' selected' : '') + '>' + s + ' rows</option>'; }).join('') +
      '</select>' +
      '<span class="count">' + rows.length + ' of ' + DATA.rows.length + ' rows · page ' + (state.page + 1) + ' of ' + pages + '</span>' +
      '</div>';
    html += '<div class="tablewrap"><table><thead><tr>' + COLUMNS.map(function (c) {
      return '<th data-sort="' + c.key + '" class="' + (c.num ? 'num ' : '') + (state.sort === c.key ? 'sorted' : '') + '">' + esc(c.label) + (state.sort === c.key ? (state.dir > 0 ? ' ▲' : ' ▼') : '') + '</th>';
    }).join('') + '</tr></thead><tbody>' + page.map(function (r) {
      return         '<tr data-slug="' + esc(r.slug) + '"' + (r.not_subject ? ' class="tokenrow"' : '') + '>' +
        '<td class="rank">' + r.rank + '</td>' +
        '<td class="name">' + esc(r.name) + (r.not_subject ? ' <span class="badge token">token record</span>' : '') + '<span class="sub">' + esc(r.chains.slice(0, 3).join(', ') || 'no chain listed') + '</span></td>' +
        '<td>' + esc(r.category || 'Other') + '</td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num flash">' + fmtMult(r.multiple) + '</td>' +
        '<td class="num">' + fmtTerm(r.peer.multiplier) + '</td>' +
        '<td class="num">' + fmtTerm(r.proof.growth_multiplier) + '</td>' +
        '<td class="num">' + fmtTerm(r.proof.age_multiplier) + '</td>' +
        '<td class="num"><b>' + fmtUsd(r.implied_value_usd) + '</b></td>' +
        '<td class="num low">' + fmtUsd(r.low_usd) + ' .. ' + fmtUsd(r.high_usd) + '</td>' +
        '<td class="num farmcell">' + (r.not_subject ? '<span class="sub">a token, not a launch · no farm net</span>' : verdictChip(r.economics.verdict) + ' <b class="' + (r.economics.net_usd >= 0 ? 'netpos' : 'netneg') + '">' + signedUsd(r.economics.net_usd) + '</b><span class="sub">' + signedUsd(r.economics.net_per_hour_usd) + '/h · break-even ' + fmtMult(r.economics.break_even_multiple) + '</span>') + '</td>' +
        '</tr>';
    }).join('') + '</tbody></table></div>';
    html += '<div class="pager">' +
      '<button id="prev" ' + (state.page === 0 ? 'disabled' : '') + '>Previous</button>' +
      '<span>rows ' + (rows.length === 0 ? 0 : from + 1) + '..' + Math.min(rows.length, from + state.size) + ' of ' + rows.length + '</span>' +
      '<button id="next" ' + (state.page >= pages - 1 ? 'disabled' : '') + '>Next</button>' +
      '</div>' +
      '<p class="note">Farm net: the airdrop at the row\'s own multiple minus its gas (the receipt returns the deposit), then the same per hour of your time; break-even is the multiple that repays the gas. Sort by it with the column header.</p>';
    app.innerHTML = html;
    var q = document.getElementById('q');
    q.addEventListener('input', function () { state.q = q.value; state.page = 0; drawBoard(); document.getElementById('q').focus(); });
    document.getElementById('cat').addEventListener('change', function (e) { state.category = e.target.value; state.page = 0; drawBoard(); });
    document.getElementById('size').addEventListener('change', function (e) { state.size = Number(e.target.value); state.page = 0; drawBoard(); });
    document.getElementById('prev').addEventListener('click', function () { state.page -= 1; drawBoard(); });
    document.getElementById('next').addEventListener('click', function () { state.page += 1; drawBoard(); });
    app.querySelectorAll('th[data-sort]').forEach(function (th) {
      th.addEventListener('click', function () {
        var k = th.getAttribute('data-sort');
        if (state.sort === k) state.dir = -state.dir;
        else { state.sort = k; state.dir = k === 'rank' || k === 'name' || k === 'category' ? 1 : -1; }
        state.page = 0;
        drawBoard();
      });
    });
    app.querySelectorAll('tr[data-slug]').forEach(function (tr) {
      tr.addEventListener('click', function () { openDetail(tr.getAttribute('data-slug')); });
    });
  }

  // ---- detail drawer ----------------------------------------------------------------------
  var rowBySlug = {};
  DATA.rows.forEach(function (r) { rowBySlug[r.slug] = r; });
  var dialog = document.getElementById('detail');
  function openDetail(slug) {
    var r = rowBySlug[slug];
    if (!r) return;
    var p = r.proof;
    var again = Math.round(p.tvl_usd * p.multiple * p.peer_multiplier * p.growth_multiplier * p.age_multiplier);
    var rc = rowChecks(r);
    dialog.innerHTML =
      '<button class="close" id="close-detail">Close</button>' +
      '<h3 id="detail-title">' + esc(r.name) + '</h3>' +
      '<div class="sub">#' + r.rank + ' · ' + esc(r.category || 'Other') + ' · ' + esc(r.chains.join(', ') || 'no chain listed') + ' · tracked ' + fmtAge(r.age_days) + (r.not_subject ? ' · token record, kept for watchlist coverage: not a launch subject' : '') + '</div>' +
      '<div class="grid">' +
      '<div class="box"><h4>Proof: the evidence, then the arithmetic</h4><div class="proof">' +
      'this row: <b>' + rc.ok + ' of ' + rc.total + ' fields</b> match the board ' +
      (rc.bad.length === 0 ? '<span class="ok">no drift</span>' : '<span class="bad">drift: ' + esc(rc.bad.join(', ')) + '</span>') +
      '<br>the board says <b>' + fmtWhole(r.implied_value_usd) + '</b>; the page recomputes ' + fmtWhole(again) + ' ' +
      (again === r.implied_value_usd ? '<span class="ok">matches the board</span>' : '<span class="bad">DRIFT</span>') +
      '<br><span class="faint">' + fmtWhole(p.tvl_usd) + ' TVL × ' + p.multiple.toFixed(4) + ' curve × ' + p.peer_multiplier.toFixed(4) + ' peer × ' + p.growth_multiplier.toFixed(4) + ' growth × ' + p.age_multiplier.toFixed(4) + ' age</span>' +
      '<br><span class="faint">the desk at this row\'s numbers: day ' + r.economics.hold_days + ' totals ' + signedUsd(r.economics.net_usd) + ', the summary\'s net</span>' +
      '</div></div>' +
      '<div class="box"><h4>Peer odds</h4><div class="proof">' +
      esc(r.peer.group) + ', ' + r.peer.n + ' live peers<br>' + r.peer.above + ' trade above the curve (' + pct(r.peer.share_above) + ')<br>log odds ' + r.peer.log_odds.toFixed(3) + ' × weight ' + M.peer_weight + ' × shrink ' + (r.peer.n / (r.peer.n + M.peer_shrink)).toFixed(3) + '<br>= <b>' + r.peer.multiplier.toFixed(4) + '</b> peer multiplier' +
      '</div></div>' +
      '<div class="box"><h4>Bracket</h4><div class="proof">' +
      fmtUsd(r.bracket.lo) + ' .. ' + (r.bracket.hi === null ? 'open top' : fmtUsd(r.bracket.hi)) + '<br>' + r.bracket.n + ' live tokens inside<br>band p25..p75: ' + fmtUsd(r.low_usd) + ' .. ' + fmtUsd(r.high_usd) +
      '</div></div>' +
      '<div class="box"><h4>Fork scenario</h4><div class="proof">' +
      esc(r.fork.group) + ', ' + r.fork.n + ' peers<br>p25 ' + fmtMult(r.fork.multiple_low) + ' → ' + fmtUsd(r.fork.value_low_usd) + '<br>mid ' + fmtMult(r.fork.multiple_mid) + ' → <b>' + fmtUsd(r.fork.value_mid_usd) + '</b><br>p75 ' + fmtMult(r.fork.multiple_high) + ' → ' + fmtUsd(r.fork.value_high_usd) +
      '</div></div>' +
      '<div class="box"><h4>Economics of one position</h4><div class="proof">' +
      'verdict ' + verdictChip(r.economics.verdict) + ' net <b class="' + (r.economics.net_usd >= 0 ? 'netpos' : 'netneg') + '">' + signedUsd(r.economics.net_usd) + '</b> · ' + signedUsd(r.economics.net_per_hour_usd) + '/h over ' + r.economics.active_hours + ' h of work<br>' +
      'deposit $' + r.economics.deposit_usd + ', gas about $' + r.economics.gas_usd + ', break-even ' + fmtMult(r.economics.break_even_multiple) + '<br>' +
      'hold ' + r.economics.hold_days + ' days (' + r.economics.weeks + ' weekly actions)<br>' +
      'the airdrop at this multiple: <b>$' + r.economics.token_value_usd + '</b> (' + fmtMult(r.economics.model_multiple) + '), the receipt returns the deposit<br>' +
      'peer band p25..p75: $' + r.economics.peer_low_usd + ' .. $' + r.economics.peer_high_usd + ' (mid $' + r.economics.peer_mid_usd + '), net ' + signedUsd(r.economics.band_net_low_usd) + ' .. ' + signedUsd(r.economics.band_net_high_usd) +
      '</div></div>' +
      '<div class="box wide"><h4>Farm desk, row by row <span class="faint">the whole hold at this row\'s numbers</span></h4><div class="deskdays"><table><thead><tr><th class="num">Day</th><th>What happens</th><th class="num">Gas</th><th class="num">Gas to date</th><th class="num">Hours to date</th><th class="num">Airdrop</th><th class="num">Net</th></tr></thead><tbody>' +
      deskDays(r.economics.deposit_usd, r.economics.model_multiple, r.economics.hold_days, 2, 10).map(function (d) {
        return '<tr class="' + (d.gas_usd === 0 ? 'hold' : 'act') + '"><td class="num">' + d.day + '</td><td>' + esc(d.action) + '</td><td class="num">' + (d.gas_usd === 0 ? '·' : '$' + d.gas_usd) + '</td><td class="num">$' + d.gas_cum_usd + '</td><td class="num">' + d.hours_cum + '</td><td class="num">$' + d.airdrop_usd + '</td><td class="num ' + (d.net_usd >= 0 ? 'netpos' : 'netneg') + '">' + signedUsd(d.net_usd) + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<p class="note">Day ' + r.economics.hold_days + ' totals ' + signedUsd(r.economics.net_usd) + ', the summary\'s net: $' + r.economics.deposit_usd + ' deposit, $2 a weekly action, 10 minutes an action.</p></div>' +
      '<div class="box wide"><h4>Farm plan (gentle receipt route, 10 steps)</h4><ol>' + r.farm.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol></div>' +
      '</div>';
    document.getElementById('close-detail').addEventListener('click', function () { dialog.close(); });
    dialog.showModal();
  }
  dialog.addEventListener('click', function (e) { if (e.target === dialog) dialog.close(); });

  // ---- brackets ---------------------------------------------------------------------------
  function curveSvg() {
    var w = 760, h = 210, pad = 30;
    var knots = cal.knots;
    var maxLo = knots[knots.length - 1].hi;
    var xs = function (tvl) { return pad + (Math.log10(Math.max(1, tvl)) / Math.log10(maxLo)) * (w - pad * 2); };
    var maxM = Math.max.apply(null, knots.map(function (k) { return k.p75; }));
    var minM = Math.min.apply(null, knots.map(function (k) { return k.p25; }));
    var ys = function (m) { return h - pad - ((Math.sqrt(Math.max(0, m)) - Math.sqrt(minM) * 0.6) / (Math.sqrt(maxM) - Math.sqrt(minM) * 0.6)) * (h - pad * 2); };
    var curve = knots.map(function (k) {
      var a = xs(Math.max(1, k.lo)), b = xs(k.hi);
      return 'M' + a.toFixed(1) + ' ' + ys(k.multiple).toFixed(1) + ' L' + b.toFixed(1) + ' ' + ys(k.multiple).toFixed(1);
    }).join(' ');
    var band = knots.map(function (k, i) {
      var a = xs(Math.max(1, k.lo)).toFixed(1), b = xs(k.hi).toFixed(1), top = ys(k.p75).toFixed(1), bot = ys(k.p25).toFixed(1);
      return (i === 0 ? 'M' : 'L') + a + ' ' + top + ' L' + b + ' ' + top + ' L' + b + ' ' + bot + ' L' + a + ' ' + bot + ' L' + a + ' ' + top + ' ';
    }).join('');
    var ticks = [1e6, 1e7, 1e8, 1e9, 1e10].map(function (t) {
      return '<text x="' + xs(t).toFixed(1) + '" y="' + (h - 12) + '" fill="#5f7186" font-size="10" text-anchor="middle">' + fmtUsd(t) + '</text>';
    }).join('');
    return '<svg class="curve" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="The bracket curve: multiple against TVL, with the p25 to p75 band">' +
      '<path d="' + band + '" fill="#24404d" stroke="#2b4a57" stroke-width="1" opacity=".7"/>' +
      '<path d="' + curve + '" stroke="#57d1c1" stroke-width="3" fill="none" stroke-linecap="round"/>' +
      knots.map(function (k) {
        var cx = ((xs(Math.max(1, k.lo)) + xs(k.hi)) / 2).toFixed(1);
        return '<circle cx="' + cx + '" cy="' + ys(k.multiple).toFixed(1) + '" r="5" fill="#f2b35c"><title>' + fmtMult(k.multiple) + ' over ' + k.n + ' tokens</title></circle>';
      }).join('') +
      '<text x="' + pad + '" y="16" fill="#93a4b8" font-size="11">multiple (x), square-root scale, shaded p25..p75 band</text>' +
      '<text x="' + (w - pad) + '" y="16" fill="#5f7186" font-size="10" text-anchor="end">TVL, log scale</text>' + ticks + '</svg>';
  }

  var knots_hi = cal.knots[cal.knots.length - 1].hi;

  function drawBrackets() {
    var html = '<div class="cards"><div class="card" style="grid-column: 1 / -1"><h2>The bracket curve</h2>' +
      '<p class="lead">Merge the fine brackets until each holds <b>' + cal.min_samples + '</b> live-token samples, take each merged bracket\'s median market cap over TVL, then force the result non-increasing (pool adjacent violators). A protocol between two bracket centers gets the log-linear join; below the first center the curve is flat, above the last it keeps the last slope clamped.</p>' +
      curveSvg() +
      '<table><thead><tr><th>Merged bracket</th><th class="num">Tokens</th><th class="num">Multiple</th><th class="num">p25</th><th class="num">p75</th><th class="num">Center</th></tr></thead><tbody>' +
      cal.knots.map(function (k) {
        return '<tr><td>' + fmtUsd(k.lo) + ' .. ' + (k.hi === knots_hi ? 'open top' : fmtUsd(k.hi)) + '</td><td class="num">' + k.n + '</td><td class="num final">' + fmtMult(k.multiple) + '</td><td class="num">' + fmtMult(k.p25) + '</td><td class="num">' + fmtMult(k.p75) + '</td><td class="num">' + fmtUsd(k.center) + '</td></tr>';
      }).join('') + '</tbody></table>' +
      '<p class="note">The final curve is non-increasing by construction: a bigger TVL bracket never gets a bigger multiple. The band is the bracket\'s interquartile range of live multiples, the range the board shows as p25..p75. The age term reads the live set\'s log-age mean ' + cal.age_log_mean.toFixed(3) + ' and standard deviation ' + cal.age_log_sd.toFixed(3) + '.</p></div>' +
      '<div class="card"><h2>Before the merge</h2><p class="lead">The fine brackets as the snapshot gives them, before the sample floor merges neighbours.</p>' +
      '<table><thead><tr><th>Bracket</th><th class="num">n</th><th class="num">Median x</th><th class="num">p25</th><th class="num">p75</th></tr></thead><tbody>' +
      cal.raw.map(function (k) {
        return '<tr><td>' + fmtUsd(k.lo) + ' .. ' + (k.hi === knots_hi ? 'open top' : fmtUsd(k.hi)) + '</td><td class="num">' + k.n + '</td><td class="num">' + fmtMult(k.multiple) + '</td><td class="num">' + fmtMult(k.p25) + '</td><td class="num">' + fmtMult(k.p75) + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<div class="card"><h2>Peer groups</h2><p class="lead">A category with five or more live tokens is its own group; smaller categories merge into the nearest group by median TVL. The fork scenario and the peer-odds term use these. Share above is the group\'s share of live tokens trading above the curve; odds is its smoothed log odds.</p>' +
      '<table><thead><tr><th>Group</th><th class="num">n</th><th class="num">p25</th><th class="num">Median</th><th class="num">p75</th><th class="num">Share above</th><th class="num">Log odds</th><th>Categories</th></tr></thead><tbody>' +
      DATA.peers.map(function (g) {
        return '<tr><td>' + esc(g.group) + '</td><td class="num">' + g.n + '</td><td class="num">' + fmtMult(g.p25) + '</td><td class="num">' + fmtMult(g.med) + '</td><td class="num">' + fmtMult(g.p75) + '</td><td class="num">' + pct(g.share_above) + '</td><td class="num">' + g.odds.toFixed(3) + '</td><td class="faint">' + esc(g.categories.join(', ')) + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<div class="card"><h2>Coefficients</h2><p class="lead">Every number the model uses, as data.js carries it.</p>' +
      '<table><thead><tr><th>Term</th><th class="num">Value</th><th>Reads</th></tr></thead><tbody>' +
      '<tr><td>Version</td><td class="num">' + esc(M.version) + '</td><td class="faint">the model\'s name</td></tr>' +
      '<tr><td>Min samples</td><td class="num">' + M.min_samples + '</td><td class="faint">a merged bracket\'s floor</td></tr>' +
      '<tr><td>Fine edges</td><td class="num">' + M.edges.length + '</td><td class="faint">before merging</td></tr>' +
      '<tr><td>Peer weight</td><td class="num">' + M.peer_weight + '</td><td class="faint">on the group log odds</td></tr>' +
      '<tr><td>Peer shrink</td><td class="num">' + M.peer_shrink + '</td><td class="faint">n/(n+shrink) of a group\'s odds</td></tr>' +
      '<tr><td>Growth weight</td><td class="num">' + M.growth_weight + '</td><td class="faint">on 7d TVL change</td></tr>' +
      '<tr><td>Growth clamp</td><td class="num">±' + M.growth_clamp + '%</td><td class="faint">one token\'s swing, capped</td></tr>' +
      '<tr><td>Age weight</td><td class="num">' + M.age_weight + '</td><td class="faint">on the log-age z-score</td></tr>' +
      '</tbody></table></div></div>';
    app.innerHTML = html;
  }

  // ---- ablation ---------------------------------------------------------------------------
  function drawAblation() {
    var html = '<div class="cards"><div class="card" style="grid-column: 1 / -1"><h2>Ablation: leave one live token out, predict its market cap</h2>' +
      '<p class="lead">Each variant is fitted on ' + (cal.live_n - 1) + ' live tokens and scored on the one left out, for all ' + cal.live_n + '. Median error and p90 are in log10 of the predicted multiple; within 2x is the share of tokens the variant gets within a factor of two; rank correlation is Spearman against the true order.</p>' +
      '<table><thead><tr><th>Variant</th><th class="num">Median error</th><th class="num">p90</th><th class="num">Within 2x</th><th class="num">Rank corr.</th><th>Note</th></tr></thead><tbody>' +
      DATA.ablation.map(function (a) {
        var final = a.name.indexOf('(final)') >= 0;
        return '<tr' + (final ? ' style="background:#14232a"' : '') + '><td class="' + (final ? 'final' : '') + '">' + esc(a.name) + '</td><td class="num">' + a.median_log_error.toFixed(3) + '</td><td class="num">' + a.p90_log_error.toFixed(3) + '</td><td class="num">' + pct(a.within_2x) + '</td><td class="num">' + a.rank_correlation.toFixed(3) + '</td><td class="faint">' + esc(a.note) + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<div class="card" style="grid-column: 1 / -1"><h2>Weight ladders: one term at a time</h2>' +
      '<p class="lead">Each term\'s weight is swept alone, the other two held at their fitted values, and scored on the same leave-one-out folds. The fitted weight is marked. The best point is rarely far from the fitted one, and the whole ladder is flat: that is the honest size of these terms.</p>' +
      '<table><thead><tr><th>Term</th><th class="num">Fitted</th>' + [0, 0.25, 0.5, 0.75, 1].map(function (v) { return '<th class="num">' + v + '</th>'; }).join('') + '</tr></thead><tbody>' +
      DATA.ladders.map(function (l) {
        var byValue = {};
        l.points.forEach(function (p) { byValue[p.value] = p.median_log_error; });
        return '<tr><td>' + esc(l.term) + '</td><td class="num final">' + l.fitted + '</td>' +
          [0, 0.25, 0.5, 0.75, 1].map(function (v) {
            if (byValue[v] === undefined) return '<td class="num faint">·</td>';
            var fit = Math.abs(v - l.fitted) < 1e-9;
            return '<td class="num' + (fit ? ' final' : '') + '">' + byValue[v].toFixed(3) + '</td>';
          }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>' +
      '<div class="card" style="grid-column: 1 / -1"><h2>Honest numbers</h2>' +
      '<p class="lead">What the tables above say, without a spin:</p>' +
      '<ul class="honest">' +
      '<li>The size curve does the work: it beats the flat median by a wide margin, and the power law is close to it.</li>' +
      '<li>The peer-odds, growth and age terms each move the median error by a few thousandths of a log10, inside the noise of ' + cal.live_n + ' tokens. They are kept small for that reason, not because they are large.</li>' +
      '<li>Rank correlation barely moves across variants: all of them order tokens roughly as well as each other.</li>' +
      '<li>The starter formula and the flat median are worse on every column: the curve is the part that matters.</li>' +
      '<li>Every number on this page is computed at build time from the sealed snapshot, never typed in by hand.</li>' +
      '</ul></div></div>';
    app.innerHTML = html;
  }

  // ---- farm -------------------------------------------------------------------------------
  function verdictTable(rows) {
    return '<table><thead><tr><th>#</th><th>Protocol</th><th class="num">TVL</th><th class="num">Deposit</th><th class="num">Gas</th><th class="num">Hold</th><th class="num">Multiple</th><th class="num">Airdrop</th><th class="num">Net</th><th class="num">Net / h</th><th class="num">Break-even</th><th>Verdict</th></tr></thead><tbody>' +
      rows.map(function (r) {
        var e = r.economics;
        return '<tr' + (r.not_subject ? ' class="tokenrow"' : '') + '><td class="rank">' + r.rank + '</td><td>' + esc(r.name) + (r.not_subject ? ' <span class="badge token">token record</span>' : '') + '</td><td class="num">' + fmtUsd(r.tvl_usd) + '</td><td class="num">$' + e.deposit_usd + '</td><td class="num">$' + e.gas_usd + '</td><td class="num">' + e.hold_days + 'd</td><td class="num">' + fmtMult(e.model_multiple) + '</td><td class="num">$' + e.token_value_usd + '</td><td class="num ' + (e.net_usd >= 0 ? 'netpos' : 'netneg') + '">' + signedUsd(e.net_usd) + '</td><td class="num ' + (e.net_per_hour_usd >= 0 ? 'netpos' : 'netneg') + '">' + signedUsd(e.net_per_hour_usd) + '</td><td class="num">' + fmtMult(e.break_even_multiple) + '</td><td>' + (r.not_subject ? '<span class="badge token">already trades</span>' : verdictChip(e.verdict)) + '</td></tr>';
      }).join('') + '</tbody></table>';
  }

  function drawFarm() {
    var f = DATA.farm;
    var picks = DATA.rows.filter(function (r) { return r.category === f.filter.category && r.tvl_usd >= f.filter.min_tvl_usd; });
    picks.sort(function (a, b) { return b.economics.net_per_hour_usd - a.economics.net_per_hour_usd; });
    var bestTen = DATA.rows.slice().sort(function (a, b) { return b.economics.net_per_hour_usd - a.economics.net_per_hour_usd; }).slice(0, 10);
    var paying = picks.filter(function (r) { return r.economics.verdict !== 'thin'; }).length;
    var count = { pays: 0, maybe: 0, thin: 0 };
    var positive = 0;
    DATA.rows.forEach(function (r) { count[r.economics.verdict]++; if (r.economics.net_usd > 0) positive++; });
    app.innerHTML = '<div class="farm">' +
      '<div class="card"><h2>' + esc(f.name) + '</h2><p class="lead">A saved strategy: the profile, the route and the filter it keeps. ' + f.matches + ' board rows match it, ' + paying + ' of them with a verdict above thin. The ten steps below are the route for the top row, ' + esc(best.name) + '.</p>' +
      '<dl class="kv"><dt>Profile</dt><dd>' + esc(f.profile) + '</dd><dt>Route</dt><dd>' + esc(f.route) + '</dd><dt>Capital</dt><dd>$' + f.capital_usd + ' (under $1B TVL), $' + f.capital_large_usd + ' above</dd><dt>Max hold</dt><dd>' + f.max_hold_days + ' days</dd><dt>Filter</dt><dd>' + esc(f.filter.category || 'any') + ', TVL ≥ ' + fmtUsd(f.filter.min_tvl_usd) + '</dd></dl>' +
      '<h2 style="margin-top:14px">The ten steps</h2><ol>' + f.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
      '<p class="note">Every board row carries its own version of these steps: open a row on the Board tab to read them.</p></div>' +
      '<div class="card"><h2>Per-row verdict: net and net per hour</h2><p class="lead">Net is the airdrop at the row\'s own multiple minus its gas (the receipt returns the deposit); per hour divides it by the hours of your own time the ten steps take. Break-even is the multiple at which the airdrop alone repays the gas. Across the p25..p75 band: <b>' + count.pays + '</b> pay, <b>' + count.maybe + '</b> maybe, <b>' + count.thin + '</b> thin; <b>' + positive + '</b> rows have a positive net at their own multiple.</p>' +
      '<h3>The board\'s 10 best net per hour</h3>' + verdictTable(bestTen) +
      '<h3 style="margin-top:14px">Rows the saved filter picks</h3>' + verdictTable(picks) +
      '<p class="note">pays: even the peer band\'s p25 clears break-even. maybe: only its p75 does. thin: neither does, so the airdrop has to be larger than the peer band to pay for the gas.</p></div></div>';
  }

  // ---- farm desk --------------------------------------------------------------------------
  // The desk is the farm route made adjustable: five sliders, a day-by-day table, the exposure and
  // the CSV export. The build writes the starting desk into data.js; every slider move recomputes
  // the same formulas here, in the page, with no network.
  var DESK = DATA.desk;
  var desk = { slug: DESK.slug, deposit: DESK.sliders[0].value, multiple: DESK.sliders[1].value, hold: DESK.sliders[2].value, gas_week: 2, minutes: 10, dirty: false };

  function deskRow(slug) { return rowBySlug[slug] || DATA.rows[0]; }

  function seedDesk(slug) {
    var e = deskRow(slug).economics;
    desk.slug = slug;
    desk.deposit = e.deposit_usd;
    desk.multiple = e.model_multiple;
    desk.hold = e.hold_days;
    desk.gas_week = 2;
    desk.minutes = 10;
    desk.dirty = slug !== DESK.slug;
  }

  function deskDays(deposit, multiple, holdDays, gasWeek, minutes) {
    var token = Math.max(1, Math.round(deposit * multiple));
    var days = [];
    var gasCum = 0, minsCum = 0;
    for (var day = 0; day <= holdDays; day++) {
      var action = 'hold: the position sits, nothing to sign', gas = 0, mins = 0;
      if (day === 0) { action = 'size the position, deposit, keep the receipt'; gas = 9; mins = 75; }
      else if (day === holdDays) { action = 'last weekly action, then claim from the source, redeem the receipt, unwind'; gas = gasWeek + 3; mins = minutes; }
      else if (day % 7 === 0) { action = 'weekly action: route the receipt, check it counts'; gas = gasWeek; mins = minutes; }
      gasCum += gas;
      minsCum += mins;
      var airdrop = Math.round(token * (day / holdDays));
      days.push({ day: day, action: action, gas_usd: gas, gas_cum_usd: gasCum, hours_cum: Math.round(minsCum / 60 * 100) / 100, airdrop_usd: airdrop, net_usd: airdrop - gasCum });
    }
    return days;
  }

  // Every board row's own desk, at its numbers: the plan re-summed, the net, the break-even multiple
  // and whether that multiple sits inside the row's hold. The same formulas as the desk above, so
  // each row's plan is exposed, not just the picked one's.
  function rowPlans() {
    return DATA.rows.map(function (r) {
      var e = r.economics;
      var days = deskDays(e.deposit_usd, e.model_multiple, e.hold_days, 2, 10);
      var last = days[days.length - 1];
      var be = Math.round((last.gas_cum_usd / e.deposit_usd) * 1e6) / 1e6;
      var beDay = null;
      for (var i = 0; i < days.length; i++) if (days[i].net_usd >= 0) { beDay = days[i].day; break; }
      return { slug: r.slug, rank: r.rank, name: r.name, multiple: e.model_multiple, hold_days: e.hold_days, gas_usd: last.gas_cum_usd, hours: last.hours_cum, airdrop_usd: last.airdrop_usd, net_usd: last.net_usd, per_hour_usd: last.hours_cum > 0 ? Math.round(last.net_usd / last.hours_cum) : 0, break_even: be, inside: beDay !== null, be_day: beDay, not_subject: !!r.not_subject };
    });
  }

  function deskCsv(days) {
    return ['day,action,gas_usd,gas_cum_usd,hours_cum,airdrop_usd,net_usd'].concat(days.map(function (d) {
      return [d.day, '"' + d.action.replace(/"/g, '""') + '"', d.gas_usd, d.gas_cum_usd, d.hours_cum, d.airdrop_usd, d.net_usd].join(',');
    })).join('\n') + '\n';
  }

  function deskCompute() {
    if (!desk.dirty) return DESK;
    var hold = Math.min(desk.hold, 45);
    var days = deskDays(desk.deposit, desk.multiple, hold, desk.gas_week, desk.minutes);
    var last = days[days.length - 1];
    var beDay = null;
    for (var i = 0; i < days.length; i++) if (days[i].net_usd >= 0) { beDay = days[i].day; break; }
    return {
      slug: desk.slug,
      name: deskRow(desk.slug).name,
      hold_days: hold,
      days: days,
      gas_usd: last.gas_cum_usd,
      active_hours: last.hours_cum,
      token_value_usd: last.airdrop_usd,
      net_usd: last.net_usd,
      net_per_hour_usd: last.hours_cum > 0 ? Math.round(last.net_usd / last.hours_cum) : 0,
      break_even_multiple: Math.round((last.gas_cum_usd / desk.deposit) * 1e6) / 1e6,
      break_even_day: beDay,
      exposure_usd: desk.deposit + last.gas_cum_usd,
      max_loss_usd: last.gas_cum_usd,
      csv: deskCsv(days)
    };
  }

  function deskValueText(key) {
    if (key === 'deposit') return '$' + desk.deposit;
    if (key === 'multiple') return 'x' + desk.multiple.toFixed(3);
    if (key === 'hold') return desk.hold + ' days (' + Math.ceil(desk.hold / 7) + ' weekly actions)';
    if (key === 'gas_week') return '$' + desk.gas_week;
    return desk.minutes + ' min';
  }

  function renderDesk(m) {
    document.getElementById('desk-summary').innerHTML =
      '<dt>Position</dt><dd>' + esc(m.name) + ', held ' + m.hold_days + ' days</dd>' +
      '<dt>Gas</dt><dd>$' + m.gas_usd + ' over the hold, $' + desk.gas_week + ' a week action</dd>' +
      '<dt>Your time</dt><dd>' + m.active_hours + ' h</dd>' +
      '<dt>Airdrop</dt><dd>$' + m.token_value_usd + ' at x' + desk.multiple.toFixed(3) + '</dd>' +
      '<dt>Net</dt><dd><b class="' + (m.net_usd >= 0 ? 'netpos' : 'netneg') + '">' + signedUsd(m.net_usd) + '</b>, ' + signedUsd(m.net_per_hour_usd) + ' an hour</dd>' +
      '<dt>Break-even</dt><dd>x' + m.break_even_multiple.toFixed(3) + ', ' + (m.break_even_day === null ? 'not inside the hold' : 'day ' + m.break_even_day) + '</dd>' +
      '<dt>Exposure</dt><dd>$' + m.exposure_usd + ' tied up (deposit $' + desk.deposit + ' + gas $' + m.gas_usd + ')</dd>' +
      '<dt>Max loss</dt><dd>$' + m.max_loss_usd + ': the gas alone, the receipt returns the deposit</dd>';
    document.getElementById('desk-days').innerHTML = '<p class="daymeta">' + m.hold_days + ' days · ' + Math.ceil(m.hold_days / 7) + ' weekly actions · net is the airdrop to date minus the gas to date · day ' + m.hold_days + ' totals the summary: ' + signedUsd(m.net_usd) + '</p>' +
      '<table><thead><tr><th class="num">Day</th><th>What happens</th><th class="num">Gas</th><th class="num">Gas to date</th><th class="num">Hours to date</th><th class="num">Airdrop</th><th class="num">Net</th></tr></thead><tbody>' +
      m.days.map(function (d) {
        var be = m.break_even_day === d.day ? ' be' : '';
        return '<tr class="' + (d.gas_usd === 0 ? 'hold' : 'act') + be + '"><td class="num">' + d.day + '</td><td>' + esc(d.action) + '</td><td class="num">' + (d.gas_usd === 0 ? '·' : '$' + d.gas_usd) + '</td><td class="num">$' + d.gas_cum_usd + '</td><td class="num">' + d.hours_cum + '</td><td class="num">$' + d.airdrop_usd + '</td><td class="num ' + (d.net_usd >= 0 ? 'netpos' : 'netneg') + '">' + signedUsd(d.net_usd) + '</td></tr>';
      }).join('') + '</tbody></table>';
    document.getElementById('desk-csv').value = m.csv;
  }

  function drawDesk() {
    var m = deskCompute();
    app.innerHTML = '<div class="desk">' +
      '<div class="card"><h2>Farm Desk <span class="faint">one gentle position, adjustable</span></h2>' +
      '<p class="lead">One gentle position, adjustable. The receipt is a claim on the deposit, so the gas is the whole cost and the airdrop is the return. The desk starts at the build\'s numbers in data.js and recomputes in the page on every slider move.</p>' +
      '<div class="row pick"><select id="desk-row" aria-label="The desk\'s row">' + DATA.rows.map(function (r) { return '<option value="' + esc(r.slug) + '"' + (r.slug === desk.slug ? ' selected' : '') + '>' + r.rank + ' · ' + esc(r.name) + '</option>'; }).join('') + '</select>' +
      '<button id="desk-reset" title="Back to the row\'s own numbers">Reset</button></div>' +
      '<p class="faint hint">the row\'s own numbers: x' + deskRow(desk.slug).economics.model_multiple.toFixed(3) + ' · ' + deskRow(desk.slug).economics.hold_days + ' days · $2 a week · 10 min an action</p>' +
      '<div class="sliders">' + DESK.sliders.map(function (s) {
        return '<div class="slider"><label for="s-' + s.key + '">' + esc(s.label) + '<span class="val" id="v-' + s.key + '">' + esc(deskValueText(s.key)) + '</span></label>' +
          '<input id="s-' + s.key + '" type="range" data-key="' + s.key + '" min="' + s.min + '" max="' + s.max + '" step="' + s.step + '" value="' + desk[s.key] + '"></div>';
      }).join('') + '</div>' +
      '<dl class="kv" id="desk-summary"></dl></div>' +
      '<div class="card"><h2>Day by day <span class="faint">' + m.hold_days + ' days</span></h2>' +
      '<div id="desk-days" class="tablewrap deskdays"></div>' +
      '<h2 style="margin-top:14px">Export</h2><div class="export"><button class="dl" id="desk-dl">Download CSV</button><span class="faint">the table above, one line a day</span></div>' +
      '<textarea class="csv" id="desk-csv" readonly aria-label="The day table as CSV"></textarea></div>' +
      '<div class="card deskall"><h2>Every row <span class="faint">each plan re-summed, exposed</span></h2>' +
      '<p class="lead">The same formulas as the picked row, run on every board row at its own numbers: the last day\'s net, the gas it pays, the multiple it needs to break even, and the day it first turns positive inside its hold.</p>' +
      '<div class="tablewrap deskrows"><table><thead><tr><th class="num">#</th><th>Row</th><th class="num">Multiple</th><th class="num">Hold</th><th class="num">Gas</th><th class="num">Hours</th><th class="num">Airdrop</th><th class="num">Net</th><th class="num">Per hour</th><th class="num">Break-even</th><th>Day</th></tr></thead><tbody>' +
      rowPlans().map(function (d) {
        return '<tr' + (d.not_subject ? ' class="tokenrow"' : '') + '><td class="num rank">' + d.rank + '</td><td>' + esc(d.name) + '</td><td class="num">' + fmtMult(d.multiple) + '</td><td class="num">' + d.hold_days + 'd</td><td class="num">$' + d.gas_usd + '</td><td class="num">' + d.hours + '</td><td class="num">$' + d.airdrop_usd + '</td><td class="num ' + (d.net_usd >= 0 ? 'netpos' : 'netneg') + '">' + signedUsd(d.net_usd) + '</td><td class="num ' + (d.per_hour_usd >= 0 ? 'netpos' : 'netneg') + '">' + signedUsd(d.per_hour_usd) + '</td><td class="num">' + fmtMult(d.break_even) + '</td><td>' + (d.inside ? '<span class="badge wl">day ' + d.be_day + '</span>' : '<span class="badge">outside</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';
    renderDesk(m);
    document.getElementById('desk-row').addEventListener('change', function (e) { seedDesk(e.target.value); drawDesk(); });
    document.getElementById('desk-reset').addEventListener('click', function () { seedDesk(desk.slug); drawDesk(); });
    app.querySelectorAll('.desk input[type=range]').forEach(function (inp) {
      inp.addEventListener('input', function () {
        var key = inp.getAttribute('data-key');
        desk[key] = Number(inp.value);
        desk.dirty = true;
        document.getElementById('v-' + key).textContent = deskValueText(key);
        renderDesk(deskCompute());
      });
    });
    document.getElementById('desk-dl').addEventListener('click', function () {
      var blob = new Blob([document.getElementById('desk-csv').value], { type: 'text/csv' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'farm-desk-' + desk.slug + '.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    });
  }

  // ---- ledger -----------------------------------------------------------------------------
  function drawLedger() {
    var L = DATA.ledger;
    app.innerHTML = '<div class="card"><h2>The ledger: all ' + L.total + ' snapshot protocols</h2>' +
      '<p class="lead">Every protocol in the sealed snapshot sits in exactly one bucket, so nothing is counted twice and nothing is missing. The lines add up to ' + L.sum + ', ' + (L.balanced ? 'the snapshot\'s own count' : 'which does not match the snapshot') + '.</p>' +
      '<table><thead><tr><th>Bucket</th><th class="num">Protocols</th><th class="num">Share</th><th>What it is</th></tr></thead><tbody>' +
      L.lines.map(function (l) {
        return '<tr><td>' + esc(l.label) + '</td><td class="num final">' + l.n + '</td><td class="num">' + (100 * l.n / L.total).toFixed(1) + '%</td><td class="faint">' + esc(l.note) + '</td></tr>';
      }).join('') +
      '<tr><td><b>Total</b></td><td class="num final">' + L.sum + '</td><td class="num">100.0%</td><td class="faint">' + (L.balanced ? 'balanced' : 'unbalanced') + '</td></tr>' +
      '</tbody></table></div>';
  }

  // ---- ghosts -----------------------------------------------------------------------------
  var WHY = {
    exchange: 'an exchange record',
    'version-marker': 'a versioned pool',
    'wrapped-product': 'a wrapped token',
    'staking-pool': 'a staking pool',
    'bridge-product': 'a bridge'
  };
  function drawGhosts() {
    app.innerHTML = '<div class="card"><h2>Ghosts: records that probably hide a parent\'s token</h2>' +
      '<p class="lead">' + DATA.ghost_size + ' pre-token protocols are left off the board: an exchange\'s own record, a pool named with a version marker, a wrapped, staked or bridged product. Each likely shows a token that already trades elsewhere, so ranking it would count one token twice. The ' + DATA.ghosts.length + ' with the most TVL are shown here, with the parent the name points at.</p>' +
      '<table><thead><tr><th>Protocol</th><th>Category</th><th class="num">TVL</th><th>Why</th><th>Parent</th></tr></thead><tbody>' +
      DATA.ghosts.map(function (g) {
        return '<tr><td>' + esc(g.name) + '</td><td>' + esc(g.category || 'Other') + '</td><td class="num">' + fmtUsd(g.tvl_usd) + '</td><td><span class="badge ghost">' + esc(g.reason) + '</span></td><td class="faint">' + esc(g.parent || WHY[g.reason] || 'not found') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  // ---- live -------------------------------------------------------------------------------
  function drawLive() {
    app.innerHTML = '<div class="card"><h2>Live tokens: the calibration set</h2>' +
      '<p class="lead">Protocols whose token already trades, at or above the floor, the market\'s own multiple. The bracket curve is the median of these, per TVL bracket.</p>' +
      '<table><thead><tr><th>Protocol</th><th>Category</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">MC / TVL</th><th class="num">7d TVL</th></tr></thead><tbody>' +
      DATA.live.map(function (r) {
        return '<tr><td>' + esc(r.name) + '</td><td>' + esc(r.category || 'Other') + '</td><td class="num">' + fmtUsd(r.tvl_usd) + '</td><td class="num">' + fmtUsd(r.mcap_usd) + '</td><td class="num flash">' + fmtMult(r.multiple) + '</td><td class="num">' + fmtPct(r.change_7d) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  // ---- footer -----------------------------------------------------------------------------
  document.getElementById('foot').textContent =
    'Token Radar, model ' + M.version + ' · snapshot ' + DATA.as_of + ' · ' + DATA.source + ' · ' +
    DATA.watchlist_size + ' watchlist protocols, floor ' + fmtUsd(DATA.floor_usd) + ' · values are estimates from live-token multiples and peer odds, not prices.';

  // ---- draw -------------------------------------------------------------------------------
  function draw() {
    if (state.tab === 'board') drawBoard();
    else if (state.tab === 'brackets') drawBrackets();
    else if (state.tab === 'ablation') drawAblation();
    else if (state.tab === 'farm') drawFarm();
    else if (state.tab === 'desk') drawDesk();
    else if (state.tab === 'ledger') drawLedger();
    else if (state.tab === 'ghosts') drawGhosts();
    else drawLive();
    app.removeAttribute('aria-busy');
  }
  drawPanels();
  drawTabs();
  draw();
})();
