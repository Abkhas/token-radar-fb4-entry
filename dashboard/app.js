// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and renders
// the cover, the ranked board with its filter and its detail drawer, the bracket table and curve,
// the ablation, the farm plan, the ghost list and the live-token set. No network: every byte it
// shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', tab: 'board', sort: 'rank', dir: 1, selected: null };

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

  // ---- cover ------------------------------------------------------------------------------
  var cal = DATA.calibration;
  var best = DATA.rows[0];
  var stats = [
    { k: 'Board', v: DATA.board_size + ' rows', s: DATA.early_size + ' early + watchlist' },
    { k: 'Implied value', v: fmtUsd(DATA.implied_total), s: 'all rows, together' },
    { k: 'Top pick', v: best ? fmtUsd(best.implied_value_usd) : 'n/a', s: best ? best.name : '' },
    { k: 'Calibration', v: fmtMult(cal.global_median), s: cal.live_n + ' live tokens, median' },
    { k: 'Brackets', v: String(cal.knots.length), s: 'merged from ' + cal.raw.length }
  ];
  document.getElementById('stats').innerHTML = stats.map(function (s) {
    return '<div class="stat"><div class="k">' + esc(s.k) + '</div><div class="v">' + esc(s.v) + ' <small>' + esc(s.s) + '</small></div></div>';
  }).join('');

  document.getElementById('read').innerHTML =
    'Read in one line: <b>every pre-token protocol gets the median multiple of the live tokens in its TVL bracket</b>, ' +
    'so a protocol with <span class="ex">' + fmtUsd(best ? best.tvl_usd : 0) + '</span> of TVL at <span class="ex">' + fmtMult(best ? best.multiple : 0) + '</span> ' +
    'is worth <span class="ex">' + fmtUsd(best ? best.implied_value_usd : 0) + '</span>. ' +
    'Growth and maturity weigh nothing: the ablation below shows they do not beat the plain curve. ' +
    'The board ranks what could launch, not what already trades.';

  // ---- tabs -------------------------------------------------------------------------------
  var TABS = [
    { id: 'board', label: 'Board', n: DATA.rows.length },
    { id: 'brackets', label: 'Brackets', n: cal.knots.length },
    { id: 'ablation', label: 'Ablation', n: DATA.ablation.length },
    { id: 'farm', label: 'Farm plan', n: DATA.farm.matches },
    { id: 'ghosts', label: 'Ghosts', n: DATA.ghost_size },
    { id: 'live', label: 'Live tokens', n: DATA.live.length }
  ];
  var tabs = document.getElementById('tabs');
  function drawTabs() {
    tabs.innerHTML = TABS.map(function (t) {
      return '<button role="tab" data-tab="' + t.id + '" aria-selected="' + (state.tab === t.id) + '">' + esc(t.label) + '<span class="n">' + t.n + '</span></button>';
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
    { key: 'multiple', label: 'Bracket x', num: true },
    { key: 'implied_value_usd', label: 'Implied value', num: true },
    { key: 'low_usd', label: 'Band (p25..p75)', num: true },
    { key: 'fork', label: 'Fork mid', num: true },
    { key: 'change_7d', label: '7d TVL', num: true }
  ];

  function categories() {
    var seen = {};
    DATA.rows.forEach(function (r) { seen[r.category || 'Other'] = 1; });
    return Object.keys(seen).sort();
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
      var x = k === 'fork' ? a.fork.value_mid_usd : a[k];
      var y = k === 'fork' ? b.fork.value_mid_usd : b[k];
      if (x === null) x = -Infinity;
      if (y === null) y = -Infinity;
      if (typeof x === 'string' || typeof y === 'string') return String(x).localeCompare(String(y)) * state.dir;
      return (x - y) * state.dir;
    });
    return rows;
  }

  function drawBoard() {
    var rows = visibleRows();
    var html = '<div class="toolbar">' +
      '<input id="q" type="search" placeholder="Filter by name, slug, category or chain" value="' + esc(state.q) + '" aria-label="Filter the board">' +
      '<select id="cat" aria-label="Category"><option value="all">All categories</option>' +
      categories().map(function (c) { return '<option' + (state.category === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') +
      '</select>' +
      '<span class="count">' + rows.length + ' of ' + DATA.rows.length + ' rows</span>' +
      '</div>';
    html += '<div class="tablewrap"><table><thead><tr>' + COLUMNS.map(function (c) {
      return '<th data-sort="' + c.key + '" class="' + (c.num ? 'num ' : '') + (state.sort === c.key ? 'sorted' : '') + '">' + esc(c.label) + (state.sort === c.key ? (state.dir > 0 ? ' ▲' : ' ▼') : '') + '</th>';
    }).join('') + '</tr></thead><tbody>' + rows.map(function (r) {
      var chg = r.change_7d;
      return '<tr data-slug="' + esc(r.slug) + '">' +
        '<td class="rank">' + r.rank + '</td>' +
        '<td class="name">' + esc(r.name) + '<span class="sub">' + esc(r.chains.slice(0, 3).join(', ') || 'no chain listed') + '</span></td>' +
        '<td>' + esc(r.category || 'Other') + '</td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num flash">' + fmtMult(r.multiple) + '</td>' +
        '<td class="num"><b>' + fmtUsd(r.implied_value_usd) + '</b></td>' +
        '<td class="num low">' + fmtUsd(r.low_usd) + ' .. ' + fmtUsd(r.high_usd) + '</td>' +
        '<td class="num">' + fmtUsd(r.fork.value_mid_usd) + '</td>' +
        '<td class="num ' + (chg > 0 ? 'up' : chg < 0 ? 'down' : '') + '">' + fmtPct(chg) + '</td>' +
        '</tr>';
    }).join('') + '</tbody></table></div>';
    app.innerHTML = html;
    var q = document.getElementById('q');
    q.addEventListener('input', function () { state.q = q.value; drawBoard(); document.getElementById('q').focus(); });
    document.getElementById('cat').addEventListener('change', function (e) { state.category = e.target.value; drawBoard(); });
    app.querySelectorAll('th[data-sort]').forEach(function (th) {
      th.addEventListener('click', function () {
        var k = th.getAttribute('data-sort');
        if (state.sort === k) state.dir = -state.dir;
        else { state.sort = k; state.dir = k === 'rank' || k === 'name' || k === 'category' ? 1 : -1; }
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
    dialog.innerHTML =
      '<button class="close" id="close-detail">Close</button>' +
      '<h3 id="detail-title">' + esc(r.name) + '</h3>' +
      '<div class="sub">#' + r.rank + ' · ' + esc(r.category || 'Other') + ' · ' + esc(r.chains.join(', ') || 'no chain listed') + ' · tracked ' + fmtAge(r.age_days) + '</div>' +
      '<div class="grid">' +
      '<div class="box"><h4>Proof: the page does the arithmetic</h4><div class="proof">' +
      fmtWhole(p.tvl_usd) + ' TVL<br>× ' + p.multiple.toFixed(4) + ' bracket<br>× ' + p.growth_multiplier.toFixed(2) + ' growth<br>× ' + p.maturity_multiplier.toFixed(2) + ' maturity<br>= <b>' + fmtWhole(r.implied_value_usd) + '</b> implied value' +
      '</div></div>' +
      '<div class="box"><h4>Bracket</h4><div class="proof">' +
      fmtUsd(r.bracket.lo) + ' .. ' + (r.bracket.hi === null ? 'open top' : fmtUsd(r.bracket.hi)) + '<br>' + r.bracket.n + ' live tokens inside<br>band p25..p75: ' + fmtUsd(r.low_usd) + ' .. ' + fmtUsd(r.high_usd) +
      '</div></div>' +
      '<div class="box"><h4>Fork scenario</h4><div class="proof">' +
      esc(r.fork.group) + ', ' + r.fork.n + ' peers<br>p25 ' + fmtMult(r.fork.multiple_low) + ' → ' + fmtUsd(r.fork.value_low_usd) + '<br>mid ' + fmtMult(r.fork.multiple_mid) + ' → <b>' + fmtUsd(r.fork.value_mid_usd) + '</b><br>p75 ' + fmtMult(r.fork.multiple_high) + ' → ' + fmtUsd(r.fork.value_high_usd) +
      '</div></div>' +
      '<div class="box"><h4>Farm plan (gentle receipt route)</h4><ol>' + r.farm.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol></div>' +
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

  function drawBrackets() {
    var html = '<div class="cards"><div class="card" style="grid-column: 1 / -1"><h2>The bracket curve</h2>' +
      '<p class="lead">Merge the fine brackets until each holds <b>' + cal.min_samples + '</b> live-token samples, take each merged bracket\'s median market cap over TVL, then force the result non-increasing (pool adjacent violators). A protocol between two bracket centers gets the log-linear join; below the first center the curve is flat, above the last it keeps the last slope clamped.</p>' +
      curveSvg() +
      '<table><thead><tr><th>Merged bracket</th><th class="num">Tokens</th><th class="num">Multiple</th><th class="num">p25</th><th class="num">p75</th><th class="num">Center</th></tr></thead><tbody>' +
      cal.knots.map(function (k) {
        return '<tr><td>' + fmtUsd(k.lo) + ' .. ' + (k.hi === knots_hi ? 'open top' : fmtUsd(k.hi)) + '</td><td class="num">' + k.n + '</td><td class="num final">' + fmtMult(k.multiple) + '</td><td class="num">' + fmtMult(k.p25) + '</td><td class="num">' + fmtMult(k.p75) + '</td><td class="num">' + fmtUsd(k.center) + '</td></tr>';
      }).join('') + '</tbody></table>' +
      '<p class="note">The final curve is non-increasing by construction: a bigger TVL bracket never gets a bigger multiple. The band is the bracket\'s interquartile range of live multiples, the range the board shows as p25..p75.</p></div>' +
      '<div class="card"><h2>Before the merge</h2><p class="lead">The fine brackets as the snapshot gives them, before the sample floor merges neighbours.</p>' +
      '<table><thead><tr><th>Bracket</th><th class="num">n</th><th class="num">Median x</th><th class="num">p25</th><th class="num">p75</th></tr></thead><tbody>' +
      cal.raw.map(function (k) {
        return '<tr><td>' + fmtUsd(k.lo) + ' .. ' + (k.hi === knots_hi ? 'open top' : fmtUsd(k.hi)) + '</td><td class="num">' + k.n + '</td><td class="num">' + fmtMult(k.multiple) + '</td><td class="num">' + fmtMult(k.p25) + '</td><td class="num">' + fmtMult(k.p75) + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<div class="card"><h2>Peer groups</h2><p class="lead">A category with five or more live tokens is its own group; smaller categories merge into the nearest group by median TVL. The fork scenario uses these.</p>' +
      '<table><thead><tr><th>Group</th><th class="num">n</th><th class="num">p25</th><th class="num">Median</th><th class="num">p75</th><th>Categories</th></tr></thead><tbody>' +
      DATA.peers.map(function (g) {
        return '<tr><td>' + esc(g.group) + '</td><td class="num">' + g.n + '</td><td class="num">' + fmtMult(g.p25) + '</td><td class="num">' + fmtMult(g.med) + '</td><td class="num">' + fmtMult(g.p75) + '</td><td class="faint">' + esc(g.categories.join(', ')) + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';
    app.innerHTML = html;
  }
  var knots_hi = cal.knots[cal.knots.length - 1].hi;

  // ---- ablation ---------------------------------------------------------------------------
  function drawAblation() {
    var html = '<div class="card"><h2>Ablation: leave one live token out, predict its market cap</h2>' +
      '<p class="lead">Each variant is fitted on ' + (cal.live_n - 1) + ' live tokens and scored on the one left out, for all ' + cal.live_n + '. Median error and p90 are in log10 of the predicted multiple; within 2x is the share of tokens the variant gets within a factor of two; rank correlation is Spearman against the true order.</p>' +
      '<table><thead><tr><th>Variant</th><th class="num">Median error</th><th class="num">p90</th><th class="num">Within 2x</th><th class="num">Rank corr.</th><th>Note</th></tr></thead><tbody>' +
      DATA.ablation.map(function (a) {
        var final = a.name.indexOf('(final)') >= 0;
        return '<tr' + (final ? ' style="background:#14232a"' : '') + '><td class="' + (final ? 'final' : '') + '">' + esc(a.name) + '</td><td class="num">' + a.median_log_error.toFixed(3) + '</td><td class="num">' + a.p90_log_error.toFixed(3) + '</td><td class="num">' + pct(a.within_2x) + '</td><td class="num">' + a.rank_correlation.toFixed(3) + '</td><td class="faint">' + esc(a.note) + '</td></tr>';
      }).join('') + '</tbody></table>' +
      '<p class="note">Honest numbers: the plain bracket curve beats the flat median and the starter formula, and adding 7d growth or maturity does not beat it, so both weigh 0 in the final model. A power law has a lower median error but a weaker rank correlation and a worse p90 fit on the large tokens, and it is not the model this board uses.</p></div>';
    app.innerHTML = html;
  }

  // ---- farm -------------------------------------------------------------------------------
  function drawFarm() {
    var f = DATA.farm;
    var top = DATA.rows.filter(function (r) { return r.category === f.filter.category && r.tvl_usd >= f.filter.min_tvl_usd; }).slice(0, 8);
    var steps = best ? best.farm : [];
    app.innerHTML = '<div class="farm">' +
      '<div class="card"><h2>' + esc(f.name) + '</h2><p class="lead">A saved strategy: the profile, the route and the filter it keeps. ' + f.matches + ' board rows match it.</p>' +
      '<dl class="kv"><dt>Profile</dt><dd>' + esc(f.profile) + '</dd><dt>Route</dt><dd>' + esc(f.route) + '</dd><dt>Capital</dt><dd>$' + f.capital_usd + ' (above $1B TVL), $50 below</dd><dt>Max hold</dt><dd>' + f.max_hold_days + ' days</dd><dt>Filter</dt><dd>' + esc(f.filter.category || 'any') + ', TVL ≥ ' + fmtUsd(f.filter.min_tvl_usd) + '</dd></dl>' +
      '<h2 style="margin-top:14px">The steps, for ' + esc(best.name) + '</h2><ol>' + steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
      '<p class="note">Every board row carries its own version of these steps: open a row on the Board tab to read them.</p></div>' +
      '<div class="card"><h2>Rows the filter picks</h2><p class="lead">Lending protocols at or above $100M of TVL: the first ' + top.length + ' by implied value.</p>' +
      '<table><thead><tr><th>#</th><th>Protocol</th><th class="num">TVL</th><th class="num">Implied</th></tr></thead><tbody>' +
      top.map(function (r) { return '<tr><td class="rank">' + r.rank + '</td><td>' + esc(r.name) + '</td><td class="num">' + fmtUsd(r.tvl_usd) + '</td><td class="num">' + fmtUsd(r.implied_value_usd) + '</td></tr>'; }).join('') +
      '</tbody></table></div></div>';
  }

  // ---- ghosts -----------------------------------------------------------------------------
  function drawGhosts() {
    app.innerHTML = '<div class="card"><h2>Ghosts: records that probably hide a parent\'s token</h2>' +
      '<p class="lead">' + DATA.ghost_size + ' pre-token protocols are left off the board: an exchange\'s own record, or a pool named with a version marker, likely shows a token that already trades elsewhere. Ranking them would count one token twice. The ' + DATA.ghosts.length + ' with the most TVL are shown here, with the parent the name points at.</p>' +
      '<table><thead><tr><th>Protocol</th><th>Category</th><th class="num">TVL</th><th>Why</th><th>Parent</th></tr></thead><tbody>' +
      DATA.ghosts.map(function (g) {
        return '<tr><td>' + esc(g.name) + '</td><td>' + esc(g.category || 'Other') + '</td><td class="num">' + fmtUsd(g.tvl_usd) + '</td><td><span class="badge ghost">' + esc(g.reason) + '</span></td><td class="faint">' + esc(g.parent || (g.reason === 'exchange' ? 'an exchange' : 'not found')) + '</td></tr>';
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
    'Token Radar, bracket curve ' + DATA.model.version + ' · snapshot ' + DATA.as_of + ' · ' + DATA.source + ' · ' +
    DATA.watchlist_size + ' watchlist protocols, floor ' + fmtUsd(DATA.floor_usd) + ' · values are estimates from live-token multiples, not prices.';

  // ---- draw -------------------------------------------------------------------------------
  function draw() {
    if (state.tab === 'board') drawBoard();
    else if (state.tab === 'brackets') drawBrackets();
    else if (state.tab === 'ablation') drawAblation();
    else if (state.tab === 'farm') drawFarm();
    else if (state.tab === 'ghosts') drawGhosts();
    else drawLive();
    app.removeAttribute('aria-busy');
  }
  drawTabs();
  draw();
})();
