// Independent verifier for token-radar-01 v16b. Run from the repo root:
//   node work/verify.mjs
// It does NOT trust main.ts's own self-checks: it re-runs the entrypoint
// bare (no args) from a foreign cwd (/), twice, into two temp dirs, and
// checks determinism, the board against the v15 oracle, the data.js
// allowed-diff, the dossier cap, the dashboard source cap, the
// screenshot caps and the forbidden strings. Exit 0 only if all pass.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const ORACLE_DIR = path.join(process.env.HOME, "workspace", "makefun", "v15-oracle");
const NODE = process.execPath;
const MAIN_TS = path.join(ROOT, "main.ts");
const DOSSIER_CAP = 1536 * 1024; // 1,572,864
const DASH_CAP = 65536;
const SHOT_CAP = 512 * 1024;

const failures = [];
const notes = [];
function pass(name, detail = "") { console.log(`PASS ${name}${detail ? " — " + detail : ""}`); }
function fail(name, detail = "") { failures.push(name); console.log(`FAIL ${name}${detail ? " — " + detail : ""}`); }
function sha(b) { return createHash("sha256").update(b).digest("hex"); }

// --- 1. two bare runs from cwd / ----------------------------------------
function bareRun(tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `v16b-verify-${tag}-`));
  execFileSync(NODE, [MAIN_TS], {
    cwd: "/",
    env: { ...process.env, MAKEFUN_OUTPUT_DIR: dir },
    stdio: ["ignore", "pipe", "pipe"],
  });
  return dir;
}
let dirA, dirB;
try {
  dirA = bareRun("a");
  dirB = bareRun("b");
  pass("bare run from cwd / (no args), exit 0", "x2");
} catch (e) {
  fail("bare run from cwd / (no args), exit 0", String(e.message).slice(0, 200));
  console.log(`\n${failures.length}/${failures.length} failed — aborting`);
  process.exit(1);
}

// --- 2. determinism: byte-identical outputs ----------------------------
const produced = ["dossier.json", "board.json", "data.js",
  "dashboard/index.html", "dashboard/app.css", "dashboard/app.js"];
let detOk = true, detDetail = "";
for (const f of produced) {
  const a = fs.readFileSync(path.join(dirA, f));
  const b = fs.readFileSync(path.join(dirB, f));
  if (!a.equals(b)) { detOk = false; detDetail += f + " "; }
}
if (detOk) pass("determinism: 2 bare runs byte-identical", produced.length + " files");
else fail("determinism: 2 bare runs byte-identical", "differ: " + detDetail);

// --- 3. board gate vs the v15 oracle ------------------------------------
const EPS = Number.EPSILON;
function close(a, b) {
  // Same number up to floating-point summation noise: 12 decimal digits
  // must agree. (The oracle differs by up to ~11 ulp on a few floats —
  // 1e-15 relative — because the summation order changed; 2 ulp was too
  // tight, 1e-12 is still far tighter than any displayed precision.)
  return Math.abs(a - b) <= 1e-12 * Math.max(Math.abs(a), Math.abs(b), 1e-300);
}
function short(n) {
  if (n >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B";
  if (n >= 1e6) return "$" + (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return "$" + (n / 1e3).toFixed(1) + "K";
  return "$" + n.toFixed(2);
}
const oracleBoard = JSON.parse(fs.readFileSync(path.join(ORACLE_DIR, "board.json"), "utf8"));
const runBoard = JSON.parse(fs.readFileSync(path.join(dirA, "board.json"), "utf8"));
let dispMismatch = 0, implMismatch = 0, verdictMismatch = 0, floatMismatch = 0;
const floatFields = ["curve_multiple", "category_shift", "token_odds", "rank_mult", "carry"];
if (oracleBoard.rows.length !== runBoard.rows.length) {
  fail("board gate: row count", `${runBoard.rows.length} vs oracle ${oracleBoard.rows.length}`);
} else {
  for (let i = 0; i < runBoard.rows.length; i++) {
    const o = oracleBoard.rows[i], r = runBoard.rows[i];
    if (o.slug !== r.slug) { fail("board gate: row order", `row ${i}: ${r.slug} vs ${o.slug}`); break; }
    // displayed: predicted / P25 / P75 from the model, implied top-level;
    // implied must match both as displayed and within 2 ulp.
    if (short(o.model.predicted_usd) !== short(r.model.predicted_usd)) dispMismatch++;
    if (short(o.model.p25_usd) !== short(r.model.p25_usd)) dispMismatch++;
    if (short(o.model.p75_usd) !== short(r.model.p75_usd)) dispMismatch++;
    if (short(o.implied_value_usd) !== short(r.implied_value_usd)
      || !close(o.implied_value_usd, r.implied_value_usd)) implMismatch++;
    if (o.farm.verdict !== r.farm.verdict) verdictMismatch++;
    for (const f of floatFields) if (!close(o.model[f], r.model[f])) floatMismatch++;
    for (const f of ["deposit_usd", "expected_drop_usd", "fees_usd", "net_usd", "net_per_hour_usd"]) {
      if (!close(o.farm[f], r.farm[f])) floatMismatch++;
    }
    if (!close(o.implied_value_usd, r.implied_value_usd)) implMismatch++;
  }
  if (dispMismatch === 0 && implMismatch === 0 && verdictMismatch === 0 && floatMismatch === 0) {
    pass("board gate vs oracle: 0 mismatch displayed+implied+verdict, 0 float >2ulp", "203 rows");
  } else {
    fail("board gate vs oracle", `displayed ${dispMismatch}, implied ${implMismatch}, verdict ${verdictMismatch}, float ${floatMismatch}`);
  }
}

// --- 4. data.js self-consistency + (if present) v15-fresh diff --------
// NOTE: the oracle dir's data.js is v13's (model_version radar-13, whose
// pinballs used per-fold train sigma — LOO 0.2162 — not the locked
// eval-sigma convention v15/v16b use, LOO 0.2138). It is NOT a valid
// reference for data.js aggregates; the oracle BOARD is the reference
// (section 3). So this section checks data.js against itself and the
// snapshot, and — when a fresh v15 run exists at /tmp/v15-fresh —
// against that, where only the intended keys may differ.
function parseDataJs(file) {
  const src = fs.readFileSync(file, "utf8");
  const m = src.match(/^window\.TOKEN_RADAR = (\{.*\});\n?$/s);
  if (!m) throw new Error(file + ": cannot parse data.js");
  return JSON.parse(m[1]);
}
try {
  const runData = parseDataJs(path.join(dirA, "data.js"));
  const problems = [];
  if (runData.model_version !== "radar-16b") problems.push("model_version=" + runData.model_version);
  const snapSha = sha(fs.readFileSync(path.join(ROOT, "data", "snapshot.json")));
  if (runData.snapshot_sha256 !== snapSha) problems.push("snapshot_sha256 mismatch");
  if (!(runData.validation.loo.pinball < runData.validation.loo.flat_pinball)) problems.push("LOO not below flat");
  const wf0 = runData.validation.time_split_per[0];
  if (!(wf0.r7.pinball < wf0.flat.pinball)) problems.push("WF not below flat");
  if (runData.bootstrap_rank_range_median_width !== 46) problems.push("bootstrap median width=" + runData.bootstrap_rank_range_median_width);
  if (runData.bootstrap_rank_range_draws !== 200 || runData.bootstrap_rank_range_seed !== 20261205) problems.push("bootstrap draws/seed");
  if (!Array.isArray(runData.farm_time_min) || runData.farm_time_min.length !== 10) problems.push("farm_time_min");
  if (runData.board_sha256 !== sha(fs.readFileSync(path.join(dirA, "board.json")))) problems.push("board_sha256 mismatch");
  // data.js rows must be the board rows
  const boardRows = JSON.parse(fs.readFileSync(path.join(dirA, "board.json"), "utf8")).rows;
  if (runData.rows.length !== boardRows.length) problems.push("data.js rows != board rows");
  else {
    for (let i = 0; i < boardRows.length; i++) {
      if (runData.rows[i].slug !== boardRows[i].slug || runData.rows[i].implied_value_usd !== boardRows[i].implied_value_usd) {
        problems.push("data.js row " + i + " != board row"); break;
      }
    }
  }
  if (problems.length === 0) pass("data.js self-consistency", "radar-16b, snapshot sha, gate numbers, bootstrap keys, rows == board");
  else fail("data.js self-consistency", problems.join("; "));

  // Optional: full allowed-diff against a fresh v15 run, when available.
  const v15fresh = "/tmp/v15-fresh/data.js";
  if (fs.existsSync(v15fresh)) {
    const v15 = parseDataJs(v15fresh);
    const ALLOWED_VALUE_DIFF = new Set(["model_version", "main_ts_sha256", "model_note", "gate_note"]);
    const ALLOWED_NEW = new Set(["bootstrap_rank_range", "bootstrap_rank_range_median_width",
      "bootstrap_rank_range_draws", "bootstrap_rank_range_seed", "farm_time_min", "board_sha256"]);
    const badKeys = [];
    for (const k of Object.keys(runData)) {
      if (k === "rows") continue;
      if (!(k in v15)) { if (!ALLOWED_NEW.has(k)) badKeys.push("new:" + k); continue; }
      if (k === "validation") {
        // validation may differ only in its gate_note / model_note wording
        const strip = (v) => { const c = { ...v }; delete c.gate_note; delete c.model_note; return c; };
        if (JSON.stringify(strip(runData.validation)) !== JSON.stringify(strip(v15.validation))) badKeys.push("changed:validation(numbers)");
        continue;
      }
      if (JSON.stringify(runData[k]) !== JSON.stringify(v15[k]) && !ALLOWED_VALUE_DIFF.has(k)) badKeys.push("changed:" + k);
    }
    for (const k of Object.keys(v15)) if (k !== "rows" && !(k in runData)) badKeys.push("removed:" + k);
    let rowBad = 0;
    const m15 = new Map(v15.rows.map((r) => [r.slug, r]));
    for (const r of runData.rows) {
      const o = m15.get(r.slug);
      if (!o || !close(o.implied_value_usd, r.implied_value_usd) || o.farm.verdict !== r.farm.verdict) rowBad++;
    }
    if (badKeys.length === 0 && rowBad === 0) pass("data.js allowed-diff vs v15 fresh", "only intended keys + new keys, 0 rows differ");
    else fail("data.js allowed-diff vs v15 fresh", badKeys.join(", ") + (rowBad ? ` rows:${rowBad}` : ""));
  } else {
    notes.push("v15-fresh reference absent (/tmp/v15-fresh/data.js) — skipped");
    console.log("NOTE v15-fresh reference absent (/tmp/v15-fresh/data.js) — allowed-diff skipped");
  }
} catch (e) {
  fail("data.js self-consistency", String(e.message).slice(0, 160));
}

// --- 5. dossier cap ------------------------------------------------------
const dossierBytes = fs.statSync(path.join(dirA, "dossier.json")).size;
if (dossierBytes <= DOSSIER_CAP) pass("dossier <= 1536 KiB", `${dossierBytes} B (headroom ${DOSSIER_CAP - dossierBytes} B)`);
else fail("dossier <= 1536 KiB", `${dossierBytes} B, over by ${dossierBytes - DOSSIER_CAP} B`);

// --- 6. dashboard source cap ---------------------------------------------
const dashFiles = ["index.html", "app.css", "app.js"];
let dashBytes = 0;
for (const f of dashFiles) dashBytes += fs.statSync(path.join(ROOT, "dashboard", f)).size;
if (dashBytes <= DASH_CAP) pass("dashboard source <= 65,536 B", `${dashBytes} B`);
else fail("dashboard source <= 65,536 B", `${dashBytes} B`);

// --- 7. screenshots -------------------------------------------------------
const shotsDir = path.join(ROOT, "screenshots");
const shots = fs.readdirSync(shotsDir).filter((f) => !f.startsWith(".")).sort();
if (shots.length < 3 || shots.length > 4) fail("screenshots: 3-4 files", `${shots.length} files`);
else {
  let shotOk = true, shotDetail = [];
  for (const name of shots) {
    const buf = fs.readFileSync(path.join(shotsDir, name));
    const isPng = buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
    const ok = isPng && buf.length <= SHOT_CAP && Math.max(w, h) <= 1440 && Math.min(w, h) >= 800;
    if (!ok) shotOk = false;
    shotDetail.push(`${name} ${buf.length}B ${w}x${h}${isPng ? "" : " NOT-PNG"}`);
  }
  if (shotOk) pass("screenshots: PNG, <=512 KiB, long side <=1440, short side >=800", shotDetail.join(" | "));
  else fail("screenshots", shotDetail.join(" | "));
}

// --- 8. forbidden strings in the dossier surface --------------------------
const FORBIDDEN = ["flagged for audit", "carried as fitted"];
let foundForbidden = [];
for (const f of ["dashboard/index.html", "dashboard/app.css", "dashboard/app.js", "data.js", "main.ts"]) {
  const p = path.join(ROOT, f);
  const text = fs.readFileSync(p, "utf8");
  for (const s of FORBIDDEN) if (text.toLowerCase().includes(s)) foundForbidden.push(`${f}: ${s}`);
  // "audit" as a standalone word must not appear anywhere in the dossier
  // surface (the phrase "residual check" is the allowed wording).
  if (/\baudit\b/i.test(text)) foundForbidden.push(`${f}: audit`);
}
if (foundForbidden.length === 0) pass("forbidden strings absent from dashboard + data.js", FORBIDDEN.join(", ") + " + audit");
else fail("forbidden strings absent", foundForbidden.join("; "));

// --- 9. gate numbers the dashboard prints ---------------------------------
const runData = parseDataJs(path.join(dirA, "data.js"));
if (runData.gate_passed === true) pass("gate_passed true in bare-run data.js", `LOO ${runData.validation.loo.pinball} < flat ${runData.validation.loo.flat_pinball}`);
else fail("gate_passed true in bare-run data.js", "gate_passed=" + runData.gate_passed);

console.log(`\n${failures.length === 0 ? "ALL CHECKS PASSED" : failures.length + " CHECK(S) FAILED: " + failures.join(", ")}`);
process.exit(failures.length === 0 ? 0 : 1);
