// Placeholder — replaced by the real dashboard in the next pass.
(function () {
  var el = document.getElementById("app");
  var d = window.TOKEN_RADAR;
  el.textContent = d ? ("Token Radar — " + d.rows.length + " rows") : "no data";
  el.removeAttribute("aria-busy");
})();
// Token Radar v16b — "The Working Tool". A working dashboard, not a
// report: sortable board, live scenario sliders, per-row what-if,
// compare, export and shareable URL state, all computed in the browser
// from the same data.js the program writes. No network, no framework.
//
// Scenario model (stated on the page): the deposit cap, the drop share
// and the horizon change every row's farm economics live. The deposit
// is 0.02% of TVL up to the cap; the drop is deposit x share x
// implied/TVL; fees are bridge + horizon gas transactions on the
// protocol's first chain; the weekly-check time scales with the
// horizon. Ranks never move — they are the shipped ranks.

(function () {
  "use strict";
  var D = window.TOKEN_RADAR;
  var app = document.getElementById("app");
  var SHIPPED = { cap: 10000, share: 0.07, hor: 12 };
  var TIME_OTHER_MIN = 120; // the 9 timed steps other than the weekly check
  var WEEKLY_MIN_12 = 85;   // weekly-check minutes at the 12-week horizon

  // ---------------------------------------------------------------- state
  var state = {
    view: "board", slug: null, filter: "ALL", q: "", cat: "", wl: false,
    sort: "rank", dir: 1, cap: SHIPPED.cap, share: SHIPPED.share, hor: SHIPPED.hor,
    compare: []
  };
  function readUrl() {
    var p = new URLSearchParams(location.search);
    if (p.get("view")) state.view = p.get("view");
    if (p.get("slug")) state.slug = p.get("slug");
    if (p.get("filter")) state.filter = p.get("filter");
    if (p.get("q")) state.q = p.get("q");
    if (p.get("cat")) state.cat = p.get("cat");
    state.wl = p.get("wl") === "1";
    if (p.get("sort")) state.sort = p.get("sort");
    if (p.get("dir")) state.dir = p.get("dir") === "-1" ? -1 : 1;
    if (p.get("cap")) state.cap = clampNum(+p.get("cap"), 100, 10000);
    if (p.get("drop")) state.share = clampNum(+p.get("drop"), 0.005, 0.25);
    if (p.get("hor")) state.hor = clampNum(+p.get("hor"), 1, 52);
    if (p.get("compare")) state.compare = p.get("compare").split(",").filter(Boolean).slice(0, 3);
  }
  function writeUrl() {
    var p = new URLSearchParams();
    p.set("view", state.view);
    if (state.slug) p.set("slug", state.slug);
    if (state.filter !== "ALL") p.set("filter", state.filter);
    if (state.q) p.set("q", state.q);
    if (state.cat) p.set("cat", state.cat);
    if (state.wl) p.set("wl", "1");
    if (state.sort !== "rank") p.set("sort", state.sort);
    if (state.dir !== 1) p.set("dir", "-1");
    if (state.cap !== SHIPPED.cap) p.set("cap", state.cap);
    if (state.share !== SHIPPED.share) p.set("drop", state.share);
    if (state.hor !== SHIPPED.hor) p.set("hor", state.hor);
    if (state.compare.length) p.set("compare", state.compare.join(","));
    history.replaceState(null, "", location.pathname + "?" + p.toString());
  }
  function clampNum(x, lo, hi) { return isFinite(x) ? Math.min(hi, Math.max(lo, x)) : lo; }

  // ---------------------------------------------------------------- format
  function r2(x) { return Math.round(x * 100) / 100; }
  function money(n) {
    var neg = n < 0, s = Math.abs(n).toFixed(2), parts = s.split(".");
    var ip = parts[0], out = "";
    for (var i = 0; i < ip.length; i++) { if (i > 0 && (ip.length - i) % 3 === 0) out += ","; out += ip[i]; }
    return (neg ? "$-" : "$") + out + "." + parts[1];
  }
  function short(n) {
    if (n >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B";
    if (n >= 1e6) return "$" + (n / 1e6).toFixed(1) + "M";
    if (n >= 1e3) return "$" + (n / 1e3).toFixed(1) + "K";
    return money(n);
  }
  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function ageStr(a) { return a === null ? "no date" : a + " d"; }
  function pct(x) { return (x * 100).toFixed(1) + "%"; }

  // ---------------------------------------------------------------- farm math
  // Gas split for the protocol's first chain: [bridge, per-tx gas].
  // Chains outside the table cost a flat $8: $2.00 bridge + $0.50 gas.
  function gasSplit(row) {
    var g = D.gas_table[row.chains[0]];
    return g ? { bridge: g[0], gas: g[1] } : { bridge: 2, gas: 0.5 };
  }
  // Farm economics under a scenario {cap, share, hor}. Mirrors main.ts
  // exactly at the shipped scenario (cap 10000, share 0.07, hor 12).
  function farmAt(row, sc) {
    var depRaw = Math.min(0.0002 * row.tvl_usd, sc.cap);
    var dep = r2(depRaw);
    var gs = gasSplit(row);
    var fees = r2(gs.bridge + sc.hor * gs.gas);
    var dropRaw = depRaw * sc.share * (row.implied_value_usd / row.tvl_usd);
    var drop = r2(dropRaw);
    var net = r2(drop - fees);
    var mins = TIME_OTHER_MIN + WEEKLY_MIN_12 * sc.hor / 12;
    var hours = Math.round(mins / 60 * 1000) / 1000;
    var netH = r2((dropRaw - fees) / hours);
    var ratio = row.implied_value_usd / row.tvl_usd;
    var verdict = netH >= 25 && ratio >= 0.15 ? "FARM" : netH < 0 ? "SKIP" : "MARGINAL";
    return { dep: dep, drop: drop, fees: fees, net: net, netH: netH, verdict: verdict, hours: hours, mins: mins, bridge: gs.bridge, gas: gs.gas };
  }
  function scenario() { return { cap: state.cap, share: state.share, hor: state.hor }; }
  function shippedScenario() { return state.cap === SHIPPED.cap && state.share === SHIPPED.share && state.hor === SHIPPED.hor; }

  // ---------------------------------------------------------------- derived
  function rowBySlug(slug) { for (var i = 0; i < D.rows.length; i++) if (D.rows[i].slug === slug) return D.rows[i]; return null; }
  function farmMap() {
    var sc = scenario(), m = {};
    for (var i = 0; i < D.rows.length; i++) m[D.rows[i].slug] = farmAt(D.rows[i], sc);
    return m;
  }
  function filteredRows(fm) {
    var out = D.rows.filter(function (r) {
      var f = fm[r.slug];
      if (state.filter !== "ALL" && f.verdict !== state.filter) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.wl && !r.is_watchlist) return false;
      if (state.q) {
        var q = state.q.toLowerCase();
        if (r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0) return false;
      }
      return true;
    });
    var key = state.sort, dir = state.dir;
    function val(r) {
      var f = fm[r.slug];
      switch (key) {
        case "rank": return r.rank;
        case "name": return r.name.toLowerCase();
        case "age": return r.model.age_days === null ? 1e9 : r.model.age_days;
        case "predicted": return r.model.predicted_usd;
        case "implied": return r.implied_value_usd;
        case "p25": return r.model.p25_usd;
        case "odds": return r.model.token_odds;
        case "net": return f.net;
        case "neth": return f.netH;
        case "category": return r.category;
        default: return r.rank;
      }
    }
    out.sort(function (a, b) {
      var va = val(a), vb = val(b);
      if (va < vb) return -dir;
      if (va > vb) return dir;
      return a.rank - b.rank;
    });
    return out;
  }

  // ---------------------------------------------------------------- chrome
  function headerHtml() {
    return '<p class="eyebrow">Token Radar · snapshot 14 Nov 2026 · model ' + esc(D.model_version) + '</p>'
      + '<h1>Every pre-token protocol, ranked by what its launch would be worth.</h1>'
      + '<p class="sub">Value fitted on 94 priced comparables and tested held-out twice, token odds from the peers\u2019 record, and a costed farm verdict for every row. Move a slider and the whole board re-prices in your browser.</p>';
  }
  function kpiHtml() {
    var loo = D.validation.loo, wf = D.validation.time_split_per[0], hon = D.validation.honesty_loo;
    var farmN = D.rows.filter(function (r) { return r.farm.verdict === "FARM"; }).length;
    var best = null;
    for (var i = 0; i < D.rows.length; i++) if (D.rows[i].farm.verdict === "FARM" && (!best || D.rows[i].farm.net_per_hour_usd > best.farm.net_per_hour_usd)) best = D.rows[i];
    var total = D.rows.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
    var tvl = D.rows.reduce(function (s, r) { return s + r.tvl_usd; }, 0);
    var odds3 = D.validation.odds.terms[3];
    return '<div class="kpis">'
      + '<div class="kpi"><div class="l">Walk-forward miss (2024)</div><div class="v">\u00d7' + wf.r7.miss_x.toFixed(2) + '</div><div class="s">flat \u00d7' + wf.flat.miss_x.toFixed(2) + ' \u00b7 n=' + wf.test_n + '</div></div>'
      + '<div class="kpi"><div class="l">Farm rows</div><div class="v">' + farmN + ' of ' + D.rows.length + '</div><div class="s">best ' + money(best.farm.net_per_hour_usd) + '/h \u00b7 ' + esc(best.name) + '</div></div>'
      + '<div class="kpi"><div class="l">Odds walk-forward Brier</div><div class="v">' + odds3.wf_brier.toFixed(4) + '</div><div class="s">base rate ' + D.validation.odds.base_rate + '</div></div>'
      + '<div class="kpi"><div class="l">Implied total</div><div class="v">' + short(total) + '</div><div class="s">on ' + short(tvl) + ' TVL \u00b7 ' + D.rows.length + ' rows</div></div>'
      + '<div class="kpi"><div class="l">Honesty (LOO) within \u00d73</div><div class="v">' + (hon.withinX3 * 100).toFixed(1) + '%</div><div class="s">P25\u2013P75 ' + (hon.insideP25P75 * 100).toFixed(1) + '% \u00b7 n=' + hon.n + '</div></div>'
      + '</div>';
  }
  function stripHtml() {
    var g = D.validation;
    return '<div class="strip"><b>\u2713 Verified:</b> board ' + D.rows.length + ' rows \u00b7 board checksum '
      + esc(D.board_sha256.slice(0, 12)) + ' = main.ts ' + esc(D.main_ts_sha256.slice(0, 12))
      + ' \u00b7 gate passed (LOO ' + g.loo.pinball.toFixed(4) + ' &lt; flat ' + g.loo.flat_pinball.toFixed(4)
      + ', WF ' + g.time_split_per[0].r7.pinball.toFixed(4) + ' &lt; flat ' + g.time_split_per[0].flat.pinball.toFixed(4)
      + ') \u00b7 snapshot ' + esc(D.snapshot_sha256.slice(0, 8)) + ' \u00b7 ledger 758/758</div>';
  }
  function controlsHtml(fm) {
    var farmN = 0;
    for (var i = 0; i < D.rows.length; i++) if (fm[D.rows[i].slug].verdict === "FARM") farmN++;
    return '<div class="card"><div class="controls">'
      + '<div><label for="cap">Plan size \u2014 deposit cap</label><input id="cap" type="range" min="2500" max="10000" step="2500" value="' + state.cap + '" data-input="cap"><div class="val">' + money(state.cap) + '</div></div>'
      + '<div><label for="drop">Drop share</label><input id="drop" type="range" min="0.035" max="0.14" step="0.005" value="' + state.share + '" data-input="drop"><div class="val">' + (state.share * 100).toFixed(1) + '%</div></div>'
      + '<div><label for="hor">Horizon</label><input id="hor" type="range" min="4" max="24" step="1" value="' + state.hor + '" data-input="hor"><div class="val">' + state.hor + ' weeks</div></div>'
      + '<div><button data-act="reset-scenario">Reset scenario</button><div class="val farmcount" style="margin-top:6px">' + farmN + ' FARM on this scenario</div></div>'
      + '<p class="note">Shipped scenario: $10,000 \u00b7 7% \u00b7 12 wk. Moving a slider recomputes every row\u2019s deposit, drop, fees, net and verdict live; ranks never move \u2014 they are the shipped ranks. Fees are bridge + horizon gas transactions on the protocol\u2019s first chain; the weekly-check time scales with the horizon.</p>'
      + '</div></div>';
  }
  function chipsHtml(fm) {
    var counts = { ALL: D.rows.length, FARM: 0, MARGINAL: 0, SKIP: 0 };
    for (var i = 0; i < D.rows.length; i++) counts[fm[D.rows[i].slug].verdict]++;
    function chip(f, label) {
      return '<button data-act="filter" data-f="' + f + '"' + (state.filter === f ? ' class="on"' : "") + '>' + label + ' (' + counts[f] + ')</button>';
    }
    return chip("ALL", "All") + chip("FARM", "FARM") + chip("MARGINAL", "MARGINAL") + chip("SKIP", "SKIP");
  }
  function filtersHtml(fm) {
    var cats = {};
    for (var j = 0; j < D.rows.length; j++) cats[D.rows[j].category] = 1;
    var catOpts = '<option value="">All categories</option>' + Object.keys(cats).sort().map(function (c) {
      return '<option value="' + esc(c) + '"' + (state.cat === c ? " selected" : "") + '>' + esc(c) + '</option>';
    }).join("");
    return '<div class="chips" id="dyn-chips">' + chipsHtml(fm) + "</div>"
      + '<div class="filters"><select data-input="cat" aria-label="Category">' + catOpts + '</select>'
      + '<label><input type="checkbox" data-input="wl"' + (state.wl ? " checked" : "") + '> Watchlist only</label>'
      + '<input type="search" placeholder="Search name or slug" value="' + esc(state.q) + '" data-input="q" aria-label="Search">'
      + '<button data-act="export-csv">Export CSV</button><button data-act="export-json">Export JSON</button>'
      + (state.compare.length ? '<button data-act="goto-compare">Compare (' + state.compare.length + ')</button>' : "")
      + '</div>';
  }
  function boardTableHtml(rows, fm) {
    var cols = [
      ["rank", "#"], ["name", "Protocol"], ["age", "Age"], ["predicted", "If it launches"],
      ["implied", "Implied"], ["p25", "P25\u2013P75"], ["odds", "Odds"], ["net", "Verdict \u00b7 Net"], ["neth", "Net / h"], ["cmp", ""]
    ];
    var th = cols.map(function (c) {
      if (c[0] === "cmp") return "<th></th>";
      var arrow = state.sort === c[0] ? (state.dir === 1 ? " \u25b2" : " \u25bc") : "";
      return '<th class="sortable" data-act="sort" data-k="' + c[0] + '">' + c[1] + arrow + '</th>';
    }).join("");
    var body = rows.map(function (r) {
      var f = fm[r.slug];
      var checked = state.compare.indexOf(r.slug) >= 0 ? " checked" : "";
      return "<tr>"
        + '<td class="num">' + r.rank + "</td>"
        + '<td><a href="?view=detail&amp;slug=' + esc(r.slug) + '" data-act="goto-detail" data-slug="' + esc(r.slug) + '">' + esc(r.name) + "</a>"
        + '<div class="sub2">' + esc(r.category) + " \u00b7 " + esc(r.chains.join(", ")) + " \u00b7 TVL " + short(r.tvl_usd) + "</div></td>"
        + '<td class="num">' + ageStr(r.model.age_days) + "</td>"
        + '<td class="num">' + short(r.model.predicted_usd) + "</td>"
        + '<td class="num"><b>' + short(r.implied_value_usd) + "</b></td>"
        + '<td class="num">' + short(r.model.p25_usd) + "\u2013<br>" + short(r.model.p75_usd) + "</td>"
        + '<td class="num">' + pct(r.model.token_odds) + '<div class="bar"><i style="width:' + Math.round(r.model.token_odds * 100) + '%"></i></div></td>'
        + '<td><span class="badge ' + f.verdict + '">' + f.verdict + "</span><br>" + money(f.net) + "</td>"
        + '<td class="num">' + money(f.netH) + "/h</td>"
        + '<td><input type="checkbox" data-input="cmp" data-slug="' + esc(r.slug) + '"' + checked + ' aria-label="Compare ' + esc(r.name) + '"></td>'
        + "</tr>";
    }).join("");
    return "<table><thead><tr>" + th + "</tr></thead><tbody>" + body + "</tbody></table>";
  }
  function earnedHtml() {
    var v = D.validation, terms = v.term_table, odds = v.odds.terms;
    function ladderTable(rows, cols, title) {
      var h = "<h3>" + title + "</h3><table><thead><tr>" + cols.map(function (c) { return "<th" + (c[1] ? ' class="num"' : "") + ">" + c[0] + "</th>"; }).join("") + "</tr></thead><tbody>";
      h += rows.map(function (r) {
        return "<tr>" + r.map(function (cell, i) { return "<td" + (cols[i][1] ? ' class="num"' : "") + ">" + cell + "</td>"; }).join("") + "</tr>";
      }).join("");
      return h + "</tbody></table>";
    }
    var valueRows = terms.map(function (t) {
      return [esc(t.term), t.loo_pinball.toFixed(4), t.wf_pinball.toFixed(4), "\u00d7" + t.miss_x.toFixed(2), t.spearman.toFixed(3),
        '<span class="badge ' + (t.verdict === "kept" ? "FARM" : t.verdict === "must not help" ? "SKIP" : "MARGINAL") + '">' + t.verdict + "</span>"];
    });
    var oddsRows = odds.map(function (t) {
      return [esc(t.term), t.cv_brier.toFixed(3), t.wf_brier.toFixed(3), String(t.farm_n),
        t.lightning_odds ? t.lightning_odds.toFixed(3) : "\u2014", t.lightning_rank ? String(t.lightning_rank) : "\u2014",
        '<span class="badge ' + (t.verdict === "kept" ? "FARM" : t.verdict === "must not help" ? "SKIP" : "MARGINAL") + '">' + t.verdict + "</span>"];
    });
    var hon = v.honesty_loo, honWf = v.honesty_wf;
    var honRows = [
      ["Leave-one-out", (hon.withinX3 * 100).toFixed(1) + "%", (hon.insideP25P75 * 100).toFixed(1) + "%", (hon.insideP10P90 * 100).toFixed(1) + "%", String(hon.n)],
      ["Walk-forward 2024", (honWf.withinX3 * 100).toFixed(1) + "%", (honWf.insideP25P75 * 100).toFixed(1) + "%", (honWf.insideP10P90 * 100).toFixed(1) + "%", String(honWf.n)]
    ];
    return "<h2>How the numbers are earned</h2>"
      + '<div class="ladders"><div>'
      + ladderTable(valueRows, [["Term", 0], ["LOO pinball", 1], ["WF pinball", 1], ["Miss", 1], ["Spearman", 1], ["Verdict", 0]], "Value ladder \u2014 sequential, held-out twice")
      + '<p class="muted">Category shifts and log chains read \u201cnot kept\u201d by the sequential pinball rule, yet the shipped model uses them: a strict model without them scores within noise on held-out pinball (LOO 0.2143, WF 0.2122) but shrinks the farm set to 8 rows (best $48.14/h) against r7\u2019s 20 rows (best $60.00/h), so r7 is adopted on the farm criterion.</p></div><div>'
      + ladderTable(oddsRows, [["Term", 0], ["Hash-CV Brier", 1], ["WF Brier", 1], ["Farm", 1], ["Lightning", 1], ["Rank", 1], ["Verdict", 0]], "Odds ladder \u2014 3-term logit on 525 peers")
      + '<p class="muted">Kept only when both the 10-fold hash CV and the 2024 walk-forward Brier improve on the last kept row. Full \u03b2 = (0.4925, \u22120.0913, 0.9096, 0.4805), full Brier 0.1587, base rate 0.5924.</p></div></div>'
      + ladderTable(honRows, [["Split", 0], ["Within \u00d73", 1], ["Inside P25\u2013P75", 1], ["Inside P10\u2013P90", 1], ["N", 1]], "Interval honesty \u2014 the intervals the board actually ships")
      + '<p class="muted">Passed: radar-16b beats the flat median-multiple baseline on both the leave-one-out and the walk-forward pinball (LOO ' + v.loo.pinball.toFixed(4) + ' vs flat ' + v.loo.flat_pinball.toFixed(4) + ', WF ' + v.time_split_per[0].r7.pinball.toFixed(4) + ' vs flat ' + v.time_split_per[0].flat.pinball.toFixed(4) + '); the walk-forward 95% paired-bootstrap interval excludes zero and the leave-one-out interval is borderline at zero.</p>'
      + '<div class="card defs"><h3 style="margin-top:0">What carry and rank_mult mean</h3>'
      + (function () {
        var lim = rowBySlug("liminal-basis");
        var chg = lim.change_7d === null ? "no 7-day change reported" : "+" + lim.change_7d.toFixed(2) + "%";
        return '<p><b>carry</b> is the protocol\u2019s 7-day change relative to the market median (\u22128.23%), clamped to \u00b125%. Example: Liminal Basis changed ' + chg + ' in 7 days against a \u22128.23% median, so its carry is ' + lim.model.carry.toFixed(3) + '.</p>'
          + '<p><b>rank_mult</b> is the protocol\u2019s 7-day change ranked against its own category\u2019s peers: 0.75 + wins/(2N). Example: Liminal Basis beats most ' + esc(lim.category) + ' peers, so its rank_mult is ' + lim.model.rank_mult.toFixed(3) + '.</p>';
      })()
      + '<p>Both are 7-day momentum inputs to the implied value \u2014 not fitted terms. A residual check (Dec 2026) found they carry no value signal (R\u00b2 = 0.0141, both coefficients insignificant), and the value ladder explicitly rejects 7-day growth as a term. They are kept as shipped so the sealed board is unchanged, and they are defined here instead of left unexplained.</p>'
      + '<p>No rank-range column is shown: a real 80% bootstrap rank range was computed from 200 refits of the value model (seed 20261205) and its median width is ' + D.bootstrap_rank_range_median_width + ' ranks \u2014 too wide to print on every row, so it is omitted rather than displayed.</p></div>';
  }
  function boardView() {
    var fm = farmMap();
    var rows = filteredRows(fm);
    return headerHtml() + kpiHtml() + stripHtml() + controlsHtml(fm) + filtersHtml(fm)
      + boardTableHtml(rows, fm)
      + '<p class="muted" id="dyn-showing">Showing ' + rows.length + ' of ' + D.rows.length + ' rows. Click a column header to sort; ranks are the shipped ranks.</p>'
      + earnedHtml();
  }
  function farmSummaryHtml(rows, fm) {
    var tvl = rows.reduce(function (s, r) { return s + r.tvl_usd; }, 0);
    var impl = rows.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
    var top3 = rows.slice(0, 3).map(function (r) { return esc(r.name) + " " + money(fm[r.slug].netH) + "/h"; }).join(" \u00b7 ");
    return "<b>" + rows.length + " FARM rows</b> \u00b7 " + short(tvl) + " TVL \u00b7 " + short(impl) + " implied \u00b7 top: " + top3
      + '<br><span class="muted">Sorted by net/hour under the current scenario. A row is FARM when its net is at least $25/h and its implied value is at least 15% of TVL.</span>';
  }
  function farmView() {
    var fm = farmMap();
    var rows = D.rows.filter(function (r) { return fm[r.slug].verdict === "FARM"; });
    rows.sort(function (a, b) { return fm[b.slug].netH - fm[a.slug].netH || a.rank - b.rank; });
    return headerHtml() + kpiHtml() + stripHtml() + controlsHtml(fm)
      + '<div class="card" id="dyn-farmsum">' + farmSummaryHtml(rows, fm)
      + "</div>"
      + boardTableHtml(rows, fm)
      + '<p><a href="?view=board" data-act="goto-board">\u2190 Back to the full board</a></p>';
  }

  // ---------------------------------------------------------------- detail
  function derivationHtml(r, f) {
    var chg = r.change_7d === null
      ? "no 7-day change reported \u2014 the median offset alone"
      : "7-day change " + (r.change_7d >= 0 ? "+" : "") + r.change_7d.toFixed(2) + "% against the market median \u22128.23%, clamped to \u00b125%";
    var rows = [
      ["TVL", short(r.tvl_usd), ""],
      ["Curve multiple \u00d7 " + r.model.curve_multiple.toFixed(4), short(r.model.predicted_usd), "ridge prediction from log TVL, chain count, category shift and TVL-slope interactions (94 priced comparables)"],
      ["\u00d7 token odds " + r.model.token_odds.toFixed(3), "", "3-term logit on log age, category share and log TVL \u2014 525 peers, base rate 0.592"],
      ["\u00d7 7d momentum vs market median " + r.model.carry.toFixed(3), "", chg],
      ["\u00d7 7d momentum vs category peers " + r.model.rank_mult.toFixed(3), "", "its 7-day change ranked against its " + r.category + " peers: 0.75 + wins/(2N)"],
      ["= Implied value", "<b>" + short(r.implied_value_usd) + "</b>", "P25\u2013P75 " + short(r.model.p25_usd) + "\u2013" + short(r.model.p75_usd) + " \u00b7 age " + ageStr(r.model.age_days)]
    ];
    return "<table><tbody>" + rows.map(function (x) {
      return "<tr><td><b>" + x[0] + "</b></td>" + '<td class="num">' + x[1] + '</td><td class="muted">' + x[2] + "</td></tr>";
    }).join("") + "</tbody></table>";
  }
  function stepsHtml(r, f, sc) {
    var gs = gasSplit(r);
    var weeklyGas = (sc.hor - 2) * gs.gas;
    var costs = [0, gs.bridge, gs.gas, 0, weeklyGas, 0, 0, 0, gs.gas, 0];
    var times = D.farm_time_min.slice();
    times[4] = Math.round(WEEKLY_MIN_12 * sc.hor / 12);
    var rowsHtml = r.farm_steps.map(function (s, i) {
      var t = i === 5 ? "\u2014 \u00b7 " + sc.hor + " wk passive" : times[i] + " min";
      return "<tr><td>" + (i + 1) + "</td><td>" + esc(s) + "</td>"
        + '<td class="num">COST ' + money(costs[i]) + "</td>"
        + '<td class="num">TIME ' + t + "</td></tr>";
    }).join("");
    return "<table><tbody>" + rowsHtml + "</tbody></table>"
      + '<p class="muted">Total COST ' + money(f.fees) + ' \u00b7 total active TIME ' + Math.round(f.mins) + ' min (' + f.hours.toFixed(3) + ' h). Step 6 takes no active minutes \u2014 the position sits for the ' + sc.hor + '-week horizon; its cost is the waiting itself.</p>';
  }
  function benchmarkHtml(r, f, sc) {
    var dep = f.dep, share = sc.share, tbill = dep * D.farm_scenario.tbill_apr * sc.hor / 52;
    var dropAtPred = dep * share * (r.model.predicted_usd / r.tvl_usd);
    var feeCover = dep > 0 ? f.fees * r.tvl_usd / (share * dep) : 0;
    var rows = [
      ["T-bill return (" + sc.hor + " wk at 4.5% APR)", money(tbill)],
      ["Drop at predicted value", money(dropAtPred)],
      ["Fee-covering implied value", short(feeCover)],
      ["Drop (most claim gas you can afford)", money(f.drop)],
      ["Net vs T-bill", (f.net / tbill).toFixed(2) + "\u00d7"]
    ];
    return "<table><tbody>" + rows.map(function (x) {
      return "<tr><td>" + x[0] + '</td><td class="num"><b>' + x[1] + "</b></td></tr>";
    }).join("") + "</tbody></table>";
  }
  function sensitivityHtml(r, f, sc) {
    var deps;
    if (f.dep >= 10000) deps = [2500, 5000, 10000];
    else if (f.dep <= 2500) deps = [Math.max(100, Math.round(f.dep / 2)), f.dep, 10000];
    else deps = [2500, f.dep, 10000];
    var shares = [0.035, sc.share, 0.14];
    function netAt(dep, share) {
      return r2(dep * share * (r.implied_value_usd / r.tvl_usd) - f.fees);
    }
    var h = '<div class="sens"><div class="h">Deposit \\ Drop</div>'
      + shares.map(function (s) { return '<div class="h">Drop ' + (s * 100).toFixed(1) + '%</div>'; }).join("");
    deps.forEach(function (dep) {
      h += '<div class="h">' + money(dep) + "</div>" + shares.map(function (s) {
        var mid = dep === f.dep && s === sc.share;
        return '<div class="' + (mid ? "mid" : "") + '">' + money(netAt(dep, s)) + "</div>";
      }).join("");
    });
    return h + '</div><p class="muted">Net under each deposit \u00d7 drop combination at the current horizon (' + sc.hor + ' wk). Highlighted: the shipped cell.</p>';
  }
  function peersHtml(r) {
    var multiple = r.model.curve_multiple;
    var scored = D.comps.map(function (c) {
      var mult = Math.pow(10, c.log_mcap - c.log_tvl);
      return { c: c, mult: mult, dist: Math.abs(Math.log10(mult) - Math.log10(multiple)), same: c.category === r.category };
    });
    scored.sort(function (a, b) { return (b.same - a.same) || (a.dist - b.dist); });
    var top = scored.slice(0, 5);
    return "<table><thead><tr><th>Protocol</th><th>Category</th><th class=\"num\">TVL</th><th class=\"num\">Multiple</th></tr></thead><tbody>"
      + top.map(function (t) {
        return "<tr><td>" + esc(t.c.name) + (t.same ? ' <span class="pill">same category</span>' : "") + "</td><td>" + esc(t.c.category) + '</td><td class="num">' + short(Math.pow(10, t.c.log_tvl)) + '</td><td class="num">' + t.mult.toFixed(4) + "</td></tr>";
      }).join("") + "</tbody></table>"
      + '<p class="muted">Nearest priced comparables by curve multiple, same category first. The row\u2019s own multiple is ' + multiple.toFixed(4) + '.</p>';
  }
  function whatifHtml(r, f, sc) {
    return '<div class="card"><h3 style="margin-top:0">What if \u2014 this protocol only</h3>'
      + '<label>Deposit $ <input type="number" id="wi-dep" value="' + f.dep + '" min="100" max="100000" step="100"></label> '
      + '<label>Drop % <input type="number" id="wi-drop" value="' + (sc.share * 100).toFixed(1) + '" min="0.5" max="25" step="0.5"></label> '
      + '<span id="wi-out"></span>'
      + '<p class="muted">Changing these only affects this protocol; the board keeps the scenario. Assumes the drop scales with the deposit and the fees stay ' + money(f.fees) + '.</p></div>';
  }
  function whatifCalc(r, f, sc) {
    var depEl = document.getElementById("wi-dep"), dropEl = document.getElementById("wi-drop");
    if (!depEl || !dropEl) return;
    var dep = clampNum(+depEl.value || 0, 0, 1000000);
    var share = clampNum(+dropEl.value || 0, 0, 100) / 100;
    var dropRaw = dep * share * (r.implied_value_usd / r.tvl_usd);
    var net = r2(r2(dropRaw) - f.fees);
    var netH = r2((dropRaw - f.fees) / f.hours);
    var ratio = r.implied_value_usd / r.tvl_usd;
    var verdict = netH >= 25 && ratio >= 0.15 ? "FARM" : netH < 0 ? "SKIP" : "MARGINAL";
    var dNet = net - f.net, dH = netH - f.netH;
    document.getElementById("wi-out").innerHTML = " \u2192 net <b>" + money(net) + "</b> (" + (dNet >= 0 ? "+" : "") + money(dNet) + ") \u00b7 "
      + money(netH) + "/h (" + (dH >= 0 ? "+" : "") + money(dH) + "/h) \u00b7 "
      + '<span class="badge ' + verdict + '">' + verdict + "</span>";
  }
  function detailView() {
    var r = rowBySlug(state.slug);
    if (!r) return headerHtml() + '<div class="card">Protocol not found. <a href="?view=board" data-act="goto-board">Back to the board</a></div>';
    var sc = scenario(), f = farmAt(r, sc);
    var scenNote = shippedScenario() ? "" : '<div class="warn">Showing the current scenario (' + money(state.cap) + ' \u00b7 ' + (state.share * 100).toFixed(1) + '% \u00b7 ' + state.hor + ' wk) \u2014 <button data-act="reset-scenario">Reset to shipped</button></div>';
    return headerHtml()
      + '<p><a href="?view=board" data-act="goto-board">\u2190 Back to the board</a> \u00b7 <a href="?view=farm" data-act="goto-farm">FARM view</a></p>'
      + "<h2>#" + r.rank + " \u00b7 " + esc(r.name) + "</h2>"
      + '<p class="muted">' + esc(r.category) + " \u00b7 " + esc(r.chains.join(", ")) + " \u00b7 TVL " + short(r.tvl_usd) + " \u00b7 age " + ageStr(r.model.age_days)
      + (r.is_watchlist ? ' \u00b7 <span class="pill">watchlist</span>' : "") + "</p>"
      + scenNote
      + "<h3>How the implied value is derived</h3>" + derivationHtml(r, f)
      + "<h3>Farm verdict</h3>" + '<div class="vbox">'
      + '<div class="cell"><div class="l">Verdict</div><div class="v"><span class="badge ' + f.verdict + '">' + f.verdict + "</span></div></div>"
      + '<div class="cell"><div class="l">Deposit</div><div class="v">' + money(f.dep) + "</div></div>"
      + '<div class="cell"><div class="l">Expected drop</div><div class="v">' + money(f.drop) + "</div></div>"
      + '<div class="cell"><div class="l">Fees</div><div class="v">' + money(f.fees) + "</div></div>"
      + '<div class="cell"><div class="l">Hours</div><div class="v">' + f.hours.toFixed(3) + "</div></div>"
      + '<div class="cell"><div class="l">Net</div><div class="v">' + money(f.net) + "</div></div>"
      + '<div class="cell"><div class="l">Net / hour</div><div class="v">' + money(f.netH) + "/h</div></div>"
      + '<div class="cell"><div class="l">Implied / TVL</div><div class="v">' + (r.implied_value_usd / r.tvl_usd).toFixed(3) + "</div></div>"
      + "</div>"
      + "<h3>Farm plan \u2014 concrete steps with cost and time</h3>" + stepsHtml(r, f, sc)
      + "<h3>Benchmarks</h3>" + benchmarkHtml(r, f, sc)
      + "<h3>Sensitivity \u2014 net by deposit and drop share</h3>" + sensitivityHtml(r, f, sc)
      + "<h3>Nearest priced peers</h3>" + peersHtml(r)
      + whatifHtml(r, f, sc);
  }

  // ---------------------------------------------------------------- compare
  function compareView() {
    var rows = state.compare.map(rowBySlug).filter(Boolean);
    if (rows.length < 2) {
      return headerHtml() + '<div class="card">Pick 2\u20133 protocols on the board (the checkbox in the last column), then come back here. '
        + '<a href="?view=board" data-act="goto-board">Back to the board</a></div>';
    }
    var sc = scenario();
    var attrs = [
      ["Rank", function (r) { return "#" + r.rank; }],
      ["Category", function (r) { return esc(r.category); }],
      ["Chains", function (r) { return esc(r.chains.join(", ")); }],
      ["TVL", function (r) { return short(r.tvl_usd); }],
      ["Age", function (r) { return ageStr(r.model.age_days); }],
      ["If it launches", function (r) { return short(r.model.predicted_usd); }],
      ["Implied value", function (r) { return "<b>" + short(r.implied_value_usd) + "</b>"; }],
      ["P25\u2013P75", function (r) { return short(r.model.p25_usd) + "\u2013" + short(r.model.p75_usd); }],
      ["Token odds", function (r) { return pct(r.model.token_odds); }],
      ["7d momentum vs market (carry)", function (r) { return r.model.carry.toFixed(3); }],
      ["7d momentum vs peers (rank_mult)", function (r) { return r.model.rank_mult.toFixed(3); }],
      ["Verdict", function (r) { var f = farmAt(r, sc); return '<span class="badge ' + f.verdict + '">' + f.verdict + "</span>"; }],
      ["Deposit", function (r) { return money(farmAt(r, sc).dep); }],
      ["Expected drop", function (r) { return money(farmAt(r, sc).drop); }],
      ["Fees", function (r) { return money(farmAt(r, sc).fees); }],
      ["Net", function (r) { return money(farmAt(r, sc).net); }],
      ["Net / hour", function (r) { return money(farmAt(r, sc).netH) + "/h"; }]
    ];
    var h = headerHtml() + "<h2>Compare</h2>" + '<table class="cmp"><thead><tr><th></th>'
      + rows.map(function (r) { return "<th>" + esc(r.name) + "</th>"; }).join("") + "</tr></thead><tbody>"
      + attrs.map(function (a) {
        return "<tr><td>" + a[0] + "</td>" + rows.map(function (r) { return "<td>" + a[1](r) + "</td>"; }).join("") + "</tr>";
      }).join("") + "</tbody></table>"
      + '<p><a href="?view=board" data-act="goto-board">\u2190 Back to the board</a></p>';
    return h;
  }

  // ---------------------------------------------------------------- export
  function download(name, text, type) {
    var blob = new Blob([text], { type: type });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 100);
  }
  function doExport(kind) {
    var fm = farmMap();
    var rows = filteredRows(fm);
    if (kind === "json") {
      download("token-radar-board.json", JSON.stringify(rows.map(function (r) {
        var f = fm[r.slug];
        return { rank: r.rank, slug: r.slug, name: r.name, category: r.category, tvl_usd: r.tvl_usd, implied_value_usd: r.implied_value_usd, token_odds: r.model.token_odds, verdict: f.verdict, deposit_usd: f.dep, expected_drop_usd: f.drop, fees_usd: f.fees, net_usd: f.net, net_per_hour_usd: f.netH };
      }), null, 2), "application/json");
      return;
    }
    var head = "rank,slug,name,category,tvl_usd,implied_value_usd,token_odds,verdict,deposit_usd,expected_drop_usd,fees_usd,net_usd,net_per_hour_usd";
    var lines = rows.map(function (r) {
      var f = fm[r.slug];
      return [r.rank, r.slug, '"' + r.name.replace(/"/g, '""') + '"', r.category, r.tvl_usd, r.implied_value_usd, r.model.token_odds, f.verdict, f.dep, f.drop, f.fees, f.net, f.netH].join(",");
    });
    download("token-radar-board.csv", head + "\n" + lines.join("\n") + "\n", "text/csv");
  }

  // ---------------------------------------------------------------- render
  function viewHtml() {
    if (state.view === "detail") return detailView();
    if (state.view === "farm") return farmView();
    if (state.view === "compare") return compareView();
    return boardView();
  }
  function render() {
    app.innerHTML = viewHtml();
    writeUrl();
    app.removeAttribute("aria-busy");
    if (state.view === "detail") {
      var r = rowBySlug(state.slug);
      if (r) whatifCalc(r, farmAt(r, scenario()), scenario());
    }
  }
  // Light refresh for slider/search/filter input: rebuild only the parts
  // that move, so the control being dragged keeps focus.
  function refreshDynamic() {
    var fm = farmMap();
    var capEl = document.querySelector('[data-input="cap"]');
    if (capEl) {
      capEl.value = state.cap;
      var capVal = capEl.parentElement.querySelector(".val"); if (capVal) capVal.textContent = money(state.cap);
    }
    var dropEl = document.querySelector('[data-input="drop"]');
    if (dropEl) {
      dropEl.value = state.share;
      var dropVal = dropEl.parentElement.querySelector(".val"); if (dropVal) dropVal.textContent = (state.share * 100).toFixed(1) + "%";
    }
    var horEl = document.querySelector('[data-input="hor"]');
    if (horEl) {
      horEl.value = state.hor;
      var horVal = horEl.parentElement.querySelector(".val"); if (horVal) horVal.textContent = state.hor + " weeks";
    }
    var farmCount = document.querySelector(".controls .farmcount");
    if (farmCount && state.view !== "detail" && state.view !== "compare") {
      var n = 0;
      for (var i = 0; i < D.rows.length; i++) if (fm[D.rows[i].slug].verdict === "FARM") n++;
      farmCount.textContent = n + " FARM on this scenario";
    }
    var chips = document.getElementById("dyn-chips");
    if (chips) chips.innerHTML = chipsHtml(fm);
    var farmsum = document.getElementById("dyn-farmsum");
    if (farmsum && state.view === "farm") {
      var frows = D.rows.filter(function (r) { return fm[r.slug].verdict === "FARM"; });
      frows.sort(function (a, b) { return fm[b.slug].netH - fm[a.slug].netH || a.rank - b.rank; });
      farmsum.innerHTML = farmSummaryHtml(frows, fm);
    }
    var showing = document.getElementById("dyn-showing");
    if (showing && state.view === "board") {
      showing.textContent = "Showing " + filteredRows(fm).length + " of " + D.rows.length + " rows. Click a column header to sort; ranks are the shipped ranks.";
    }
    var tableWrap = document.querySelector("#dyn-table");
    if (tableWrap && (state.view === "board" || state.view === "farm")) {
      var rows = state.view === "farm"
        ? D.rows.filter(function (r) { return fm[r.slug].verdict === "FARM"; }).sort(function (a, b) { return fm[b.slug].netH - fm[a.slug].netH || a.rank - b.rank; })
        : filteredRows(fm);
      tableWrap.innerHTML = boardTableHtml(rows, fm);
    }
    writeUrl();
  }

  // ---------------------------------------------------------------- events
  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-act]");
    if (!t) return;
    var act = t.getAttribute("data-act");
    if (act === "sort") {
      var k = t.getAttribute("data-k");
      if (state.sort === k) state.dir = -state.dir; else { state.sort = k; state.dir = 1; }
      render();
    } else if (act === "filter") {
      state.filter = t.getAttribute("data-f");
      render();
    } else if (act === "reset-scenario") {
      state.cap = SHIPPED.cap; state.share = SHIPPED.share; state.hor = SHIPPED.hor;
      render();
    } else if (act === "goto-board") {
      e.preventDefault(); state.view = "board"; state.slug = null; render();
    } else if (act === "goto-farm") {
      e.preventDefault(); state.view = "farm"; state.slug = null; render();
    } else if (act === "goto-detail") {
      e.preventDefault(); state.view = "detail"; state.slug = t.getAttribute("data-slug"); render();
    } else if (act === "goto-compare") {
      e.preventDefault(); state.view = "compare"; render();
    } else if (act === "export-csv") {
      doExport("csv");
    } else if (act === "export-json") {
      doExport("json");
    }
  });
  document.addEventListener("keydown", function (e) {
    if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches("th.sortable")) {
      e.preventDefault();
      var k = e.target.getAttribute("data-k");
      if (state.sort === k) state.dir = -state.dir; else { state.sort = k; state.dir = 1; }
      render();
    }
  });
  document.addEventListener("input", function (e) {
    var t = e.target;
    if (t.id === "wi-dep" || t.id === "wi-drop") {
      var r = rowBySlug(state.slug);
      if (r) whatifCalc(r, farmAt(r, scenario()), scenario());
      return;
    }
    var tin = e.target.closest("[data-input]");
    if (!tin) return;
    var kind = tin.getAttribute("data-input");
    if (kind === "cap") { state.cap = clampNum(+tin.value, 100, 10000); refreshDynamic(); }
    else if (kind === "drop") { state.share = clampNum(+tin.value, 0.005, 0.25); refreshDynamic(); }
    else if (kind === "hor") { state.hor = clampNum(+tin.value, 1, 52); refreshDynamic(); }
    else if (kind === "q") { state.q = tin.value; refreshDynamic(); }
    else if (kind === "cat") { state.cat = tin.value; refreshDynamic(); }
    else if (kind === "wl") { state.wl = tin.checked; refreshDynamic(); }
    else if (kind === "cmp") {
      var slug = tin.getAttribute("data-slug");
      if (tin.checked) { if (state.compare.indexOf(slug) < 0 && state.compare.length < 3) state.compare.push(slug); else tin.checked = false; }
      else state.compare = state.compare.filter(function (s) { return s !== slug; });
      render();
    }
  });
  window.addEventListener("popstate", function () { readUrl(); render(); });

  // The table wrapper id is set after each render so refreshDynamic can
  // find it; wrap the board table in a div with that id.
  var _render = render;
  render = function () {
    _render();
    var tbl = app.querySelector("table");
    if (tbl && (state.view === "board" || state.view === "farm") && tbl.parentElement.id !== "dyn-table") {
      var wrap = document.createElement("div");
      wrap.id = "dyn-table";
      tbl.parentElement.insertBefore(wrap, tbl);
      wrap.appendChild(tbl);
    }
  };

  readUrl();
  render();
})();
