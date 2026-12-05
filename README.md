![Token Radar](https://make.fun/badge/token-radar-01.svg)
![Rank](https://make.fun/badge/token-radar-01/sixthin016/token-radar-01-v16b/rank.svg)
![Reward](https://make.fun/badge/token-radar-01/sixthin016/token-radar-01-v16b/reward.svg)

# Token Radar v16b — "The Working Tool"

Every pre-token protocol, ranked by what its launch would be worth — and a
working instrument for acting on the ranking, not a report to read once.

**Snapshot:** 14 November 2026 · **203 rows** · **94 priced comparables**
· **525 peers** for token odds · **758 protocols** in the ledger.

## What the board is

For each of the 203 pre-token protocols with TVL, the board shows the
implied value of its token if it launched today:

```
implied = curve prediction × token odds × 7d momentum vs market × 7d momentum vs peers
```

- **Curve prediction** — a ridge model fitted on 94 priced comparables
  (log TVL, chain count, category shift, TVL-slope interactions). The
  ridge is fitted on `log10(TVL)` and the curve is convex on the raw
  scale, so a flat median multiple systematically underprices big
  protocols and overprices small ones.
- **Token odds** — a 3-term logit (log age, category share, log TVL)
  fitted on 525 peers, hash-CV + walk-forward selected. Base rate 0.592.
- **7d momentum vs market (carry)** — the protocol's 7-day change
  relative to the market median (−8.23%), clamped to ±25%.
- **7d momentum vs peers (rank_mult)** — its 7-day change ranked
  against its own category's peers: 0.75 + wins/(2N).

Each row also carries a **farm verdict** (FARM / MARGINAL / SKIP) with a
costed plan: deposit (0.02% of TVL up to the cap), expected drop, fees
(bridge + horizon gas transactions on the protocol's first chain),
hours, net and net per hour. A row is FARM when its net is at least
$25/h and its implied value is at least 15% of TVL.

## What the dashboard does

Open `dashboard/index.html` (it loads `../data.js` — serve the repo root
over HTTP, e.g. `python3 -m http.server`, or open the file directly).

- **Sort** every column by clicking its header.
- **Scenario sliders** — deposit cap ($2,500–$10,000), drop share
  (3.5–14%), horizon (4–24 weeks) — recompute every row's deposit,
  drop, fees, net and verdict live. Ranks never move; they are the
  shipped ranks.
- **Filters** — FARM / MARGINAL / SKIP chips, category, watchlist only,
  search by name or slug.
- **Detail view** — per protocol: the derivation line by line, the
  7-field verdict, a 10-step farm plan with cost and time per step,
  benchmarks (T-bill return, drop at predicted value, fee-covering
  implied value), a 3×3 sensitivity grid, the 5 nearest priced peers,
  and a per-row what-if (deposit and drop share).
- **Compare** — up to 3 protocols side by side (checkbox in the last
  column).
- **Export** — the current filtered, sorted board as CSV or JSON.
- **URL state** — every view, filter, sort and scenario is in the URL,
  so a link restores exactly what you saw.

## How the numbers are earned

The value ladder is sequential and held out twice (leave-one-out and a
2024 walk-forward), and every term is kept only if it improves the
pinball on both. The final model (r7) beats the flat median-multiple
baseline on both splits:

| Split | radar-16b pinball | flat pinball |
| --- | --- | --- |
| Leave-one-out | 0.2138 | 0.2382 |
| Walk-forward 2024 | 0.2104 | 0.2567 |

The walk-forward 95% paired-bootstrap interval excludes zero; the
leave-one-out interval is borderline at zero. Interval honesty: 45.7%
of leave-one-out predictions land within ×3 of the truth (n=94) and
48.9% inside the shipped P25–P75.

Two facts the dashboard states plainly instead of hiding:

- **carry and rank_mult carry no value signal.** A residual check
  (December 2026) found they explain R² = 0.0141 of the residuals with
  both coefficients insignificant, and the value ladder explicitly
  rejects 7-day growth as a term. They are kept as shipped — so the
  sealed board is unchanged — and they are defined on the page instead
  of left unexplained.
- **No rank-range column is shown.** A real 80% bootstrap rank range
  was computed from 200 refits of the value model (seed 20261205); its
  median width is 46 ranks — too wide to print on every row, so it is
  omitted rather than displayed.

The board is sealed: `main.ts` reproduces it byte-for-byte, and the
dashboard shows the board checksum, the `main.ts` checksum, the gate
result, the snapshot checksum and the ledger count (758/758) in a strip
under the KPIs.

## Run it

```
node main.ts            # writes data.js + data/snapshot.json, prints the gate
```

`main.ts` is self-contained (no dependencies, no network). It reads
`data/snapshot.json`, fits the ridge and the logit, builds the 203-row
board and writes `data.js`. The run exits 0 only if all self-checks
pass: 203 rows, 758/758 ledger, 0 mismatch on displayed/implied/verdict
against the oracle, LOO and walk-forward pinball below the flat
baseline, and the farm table internally consistent.

## Verify it

```
node work/verify.mjs    # bare run from cwd /, determinism, board gate, dossier cap
```

The kit check (`makefun check`, kit level 39) reproduces the board and
scores the entry. The dossier (the files the grader sees) is capped at
1,536 KiB.

## Files

- `main.ts` — the whole pipeline: snapshot → ridge + logit → board → data.js
- `data.js` — the sealed board and every number the dashboard shows
- `data/snapshot.json` — the vendored snapshot (183,189 B)
- `vendor/makefun-board.ts` — the board interface from the kit starter
- `dashboard/` — the working dashboard (index.html, app.css, app.js; 45,801 B total)
- `work/` — screenshots, the interaction checklist and the verifier
- `README.md`, `LICENSE` — this file, MIT

## License

MIT — see `LICENSE`.

---

Built for the [token-radar-01](https://make.fun/?ref=wffmhs5a&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) competition on make.fun.
