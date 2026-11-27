'use strict';
/* Automatické zjišťování provozoven přes ARES (živnostenský rejstřík) po jednotlivých IČO.

   Jak se hledá, aby nic neuniklo i při sídle jinde:
   1) NOVÉ FIRMY: z otevřených dat ČSÚ (res_data.csv) se vezmou všechny subjekty, které vznikly v posledních
      WATCH_DAYS dnech (výchozí 90), BEZ OHLEDU NA SÍDLO. Každá se zkontroluje v ARES jednou za 7 dní,
      protože provozovna se v rejstříku často objeví až s odstupem.
   2) ZNÁMÉ FIRMY V P1/P2: každé IČO, které už má provozovnu v Praze 1/2, se kontroluje každé 3 dny
      (nová provozovna, zrušení, změna).
   3) POMALÝ PRŮCHOD: všechny firmy se sídlem v Praze 1/2 (CRAWL_SEAT) se postupně projdou podle IČO,
      v dávkách (MAX_CALLS na běh). Tím se najdou i staré firmy, které teprve otevřely provozovnu.
   Co zůstává mimo dosah: stará firma se sídlem mimo Prahu 1/2, která si otevře první provozovnu v P1/P2
   (není nová a není v seznamu známých). To veřejná data nedovolí zjistit.

   Nastavení (prostředí): ROS_URL, ROS_FILE, ARES_BASE, MAX_CALLS (60000), MAX_MINUTES (300), CONCURRENCY (4),
   WATCH_DAYS (90), CRAWL_SEAT (regulární výraz, výchozí "Praha ?[12]($|[^0-9])"), SCAN_ICO (seznam IČO čárkou – jen na zkoušku). */
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { spawn } = require('child_process');
const D = require('../site/diff.js');

const ROOT = path.join(__dirname, '..');
const STATE_FILE = path.join(ROOT, 'state', 'ares.json');
const ARES = (process.env.ARES_BASE || 'https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty-rzp').replace(/\/$/, '');
const ROS_URL = process.env.ROS_URL || 'https://opendata.csu.gov.cz/soubory/od/od_org03/res_data.csv';
const num = (v, d) => (v !== undefined && v !== '' && !isNaN(+v) ? +v : d);

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function addDays(iso, n) { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function pad8(s) { s = String(s).replace(/\D/g, ''); return s && s.length < 8 ? ('00000000' + s).slice(-8) : s; }

/* ---------- ARES: odpověď -> řádky pro rowsToPremises ---------- */
/* Struktura odpovědi se hledá tolerantně: pole „provozovny“ a „obchodniJmeno“ kdekoli v JSONu. */
function walk(node, fn) {
  if (Array.isArray(node)) { node.forEach((n) => walk(n, fn)); return; }
  if (node && typeof node === 'object') {
    Object.keys(node).forEach((k) => { fn(k, node[k], node); walk(node[k], fn); });
  }
}
function addressText(a) {
  if (!a) return { text: '', part: '' };
  if (typeof a === 'string') return { text: a, part: '' };
  let text = a.textovaAdresa || '';
  const part = [a.nazevMestskeCastiObvodu, a.nazevCastiObce, a.nazevObce].filter(Boolean).join(' ');
  if (!text) {
    const street = a.nazevUlice || a.nazevCastiObce || a.nazevObce || '';
    const cd = a.cisloDomovni, co = a.cisloOrientacni ? a.cisloOrientacni + (a.cisloOrientacniPismeno || '') : '';
    const no = cd ? cd + (co ? '/' + co : '') : co;
    text = [street + (no ? ' ' + no : ''), a.nazevObce, [a.psc, a.nazevObce].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  }
  return { text: text, part: part };
}
/* vrací { rows, found } – found = kolik provozoven odpověď obsahovala (včetně neaktivních).
   Skutečný tvar odpovědi: zaznamy[].zivnosti[].provozovny[] (provozovna má sidloProvozovny, platnostOd, popř. platnostDo,
   obor je v předmětu podnikání živnosti). Zaniklé živnosti a provozovny se přeskočí. */
function extractRows(json, ico, today) {
  let name = '';
  const lists = [];
  walk(json, (k, v, parent) => {
    if (k === 'obchodniJmeno' && typeof v === 'string' && !name) name = v;
    if (k === 'provozovny' && Array.isArray(v)) lists.push({ list: v, parent: parent || {} });
  });
  const byIcp = {}; const order = []; let found = 0;
  lists.forEach((L) => L.list.forEach((p) => {
    found++;
    if (p.platnostDo && String(p.platnostDo).slice(0, 10) < today) return; /* zaniklá */
    if (L.parent.datumZaniku && String(L.parent.datumZaniku).slice(0, 10) < today) return; /* zaniklá živnost */
    const a = addressText(p.sidloProvozovny || p.adresaProvozovny || p.adresa);
    const obory = (p.oboryCinnosti || []).filter((o) => !o.platnostDo).map((o) => o.oborNazev).filter(Boolean);
    if (L.parent.predmetPodnikani) obory.push(String(L.parent.predmetPodnikani).replace(/\s+/g, ' ').trim());
    const key = p.icp !== undefined && p.icp !== null ? String(p.icp) : ico + '@' + a.text;
    if (byIcp[key]) { byIcp[key]['Obor'] += '; ' + obory.join('; '); return; }
    byIcp[key] = {
      'IČP': p.icp !== undefined && p.icp !== null ? String(p.icp) : '',
      'IČO': ico, 'Název': p.nazev || name, 'Adresa': a.text, 'Městská část': a.part,
      'Obor': obory.join('; '), 'Od': p.platnostOd ? String(p.platnostOd).slice(0, 10) : ''
    };
    order.push(key);
  }));
  return { rows: order.map((k) => byIcp[k]), found: found, name: name };
}
function rowsToPrem(rows) {
  if (!rows.length) return [];
  const map = { id: 'IČP', ico: 'IČO', name: 'Název', address: 'Adresa', district: 'Městská část', cat: 'Obor' };
  const res = D.rowsToPremises(rows, map);
  const byId = {};
  rows.forEach((r) => { byId[r['IČP'] || (r['IČO'] + '@' + D.addrKey(r['Adresa']))] = r['Od']; });
  res.premises.forEach((p) => { p.since = byId[p.id] || ''; });
  return res.premises;
}

/* ---------- klient ARES ---------- */
const stats = { calls: 0, notFound: 0, errors: 0, empty: 0, codes: {} };
async function fetchIco(ico) {
  for (let attempt = 0; attempt < 4; attempt++) {
    stats.calls++;
    try {
      const r = await fetch(ARES + '/' + ico, { headers: { Accept: 'application/json', 'User-Agent': 'radar-provozoven' } });
      if (r.status === 404) { stats.notFound++; return { missing: true }; }
      if (r.status !== 200 && r.status !== 404) stats.codes[r.status] = (stats.codes[r.status] || 0) + 1;
      if (r.status === 429 || r.status >= 500) { await sleep(2000 * Math.pow(2, attempt)); continue; }
      if (!r.ok) { stats.errors++; return { error: 'HTTP ' + r.status }; }
      return { json: await r.json() };
    } catch (e) { stats.codes[e.cause && e.cause.code || e.name] = (stats.codes[e.cause && e.cause.code || e.name] || 0) + 1; await sleep(1500 * (attempt + 1)); }
  }
  stats.errors++;
  return { error: 'neodpovídá' };
}

/* ---------- ROS (ČSÚ) ---------- */
function splitLine(line, delim) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === delim) { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur); return out;
}
async function openRos() {
  if (process.env.ROS_FILE) return { stream: fs.createReadStream(process.env.ROS_FILE, 'utf8'), done: () => {} };
  const tmp = path.join(os.tmpdir(), 'radar-ros.' + (/\.zip(\?|$)/i.test(ROS_URL) ? 'zip' : 'csv'));
  const res = await fetch(ROS_URL, { headers: { 'User-Agent': 'radar-provozoven' } });
  if (!res.ok) throw new Error('Stažení ROS selhalo: HTTP ' + res.status);
  await require('stream/promises').pipeline(require('stream').Readable.fromWeb(res.body), fs.createWriteStream(tmp));
  if (/\.zip$/.test(tmp)) {
    const p = spawn('unzip', ['-p', tmp]); p.stdout.setEncoding('utf8');
    return { stream: p.stdout, done: () => fs.rmSync(tmp, { force: true }) };
  }
  return { stream: fs.createReadStream(tmp, 'utf8'), done: () => fs.rmSync(tmp, { force: true }) };
}
const hn = (s) => D.norm(s).replace(/[^a-z0-9]/g, '');
/* Projde ROS a vrátí { fresh: [ico...] (vznik v okně), seat: [ico...] (sídlo v P1/P2) } */
async function readRos(today) {
  const watchFrom = addDays(today, -num(process.env.WATCH_DAYS, 90));
  const seatRe = new RegExp(process.env.CRAWL_SEAT || 'Praha ?[12]($|[^0-9])', 'i');
  const src = await openRos();
  const rl = readline.createInterface({ input: src.stream, crlfDelay: Infinity });
  let delim = ';', idx = null, header = null;
  const fresh = [], seat = [];
  let n = 0;
  for await (const line of rl) {
    if (!line) continue;
    if (!header) {
      const clean = line.replace(/^﻿/, '');
      delim = (clean.split(';').length >= clean.split(',').length) ? ';' : ',';
      header = splitLine(clean, delim);
      const H = header.map(hn);
      const find = (re) => H.findIndex((h) => re.test(h));
      idx = {
        ico: H.findIndex((h) => h === 'ico'),
        born: find(/vznik|datumvz|dtvz|ddatvzn|zalozen/),
        ended: find(/zanik|datumza|dtza|ddatzan/),
        seat: H.map((h, i) => (/sidlo|adr|psc|obec|obce|ulice/.test(h) ? i : -1)).filter((i) => i >= 0)
      };
      if (idx.ico < 0 || idx.born < 0) {
        throw new Error('V ROS nenalezen sloupec IČO nebo data vzniku. Sloupce: ' + header.join(' | '));
      }
      continue;
    }
    n++;
    const f = splitLine(line, delim);
    const ico = pad8(f[idx.ico]);
    if (!ico) continue;
    if (idx.ended >= 0 && f[idx.ended] && /\d/.test(f[idx.ended])) continue; /* zaniklé */
    const born = String(f[idx.born] || '').trim().replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3').slice(0, 10).replace(/^(\d{1,2})\.(\d{1,2})\.(\d{4}).*$/, (m, d, mo, y) => y + '-' + ('0' + mo).slice(-2) + '-' + ('0' + d).slice(-2));
    if (/^\d{4}-\d\d-\d\d$/.test(born) && born >= watchFrom) fresh.push(ico);
    if (idx.seat.length && seatRe.test(idx.seat.map((i) => f[i]).join(' '))) seat.push(ico);
  }
  src.done();
  seat.sort();
  console.log('ROS: ' + n + ' řádků, nové firmy (od ' + watchFrom + '): ' + fresh.length + ', sídlo P1/P2: ' + seat.length + '.');
  if (!idx.seat.length) console.log('Upozornění: v ROS jsem nenašel sloupce se sídlem, průchod podle sídla se přeskočí.');
  return { fresh: fresh, seat: seat };
}

/* ---------- hlavní běh ---------- */
/* prev = { premises: {id: premise} }; vrací { cur: [premise], silent: počet tiše přidaných, stats } */
async function run(prev, today) {
  const st = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : { fresh: {}, known: {}, cursor: '' };
  const maxCalls = num(process.env.MAX_CALLS, 60000);
  const deadline = Date.now() + num(process.env.MAX_MINUTES, 300) * 60000;
  const conc = num(process.env.CONCURRENCY, 4);

  /* fronta */
  let fresh = [], seat = [];
  if (process.env.SCAN_ICO) fresh = process.env.SCAN_ICO.split(',').map(pad8);
  else { const r = await readRos(today); fresh = r.fresh; seat = r.seat; }
  const queue = []; const queued = {};
  const add = (ico, kind) => { if (!queued[ico]) { queued[ico] = kind; queue.push({ ico: ico, kind: kind }); } };
  fresh.forEach((i) => { const last = st.fresh[i]; if (!last || last <= addDays(today, -7)) add(i, 'fresh'); });
  Object.keys(st.known).forEach((i) => { if (st.known[i] <= addDays(today, -3)) add(i, 'known'); });
  /* pomalý průchod: IČO větší než kurzor; po dojetí na konec začíná znovu */
  let rest = seat.filter((i) => i > st.cursor);
  const wrapped = !rest.length && seat.length > 0;
  if (wrapped) rest = seat;
  rest.forEach((i) => add(i, 'crawl'));
  console.log('Fronta: ' + queue.length + ' IČO (limit ' + maxCalls + ' dotazů).');

  /* uzavřené/zachované provozovny */
  const prevBy = {};
  Object.keys(prev.premises).forEach((id) => { const p = prev.premises[id]; (prevBy[p.ico] = prevBy[p.ico] || []).push(p); });
  const result = {};            /* ico -> aktuální provozovny (jen pro prohledaná IČO) */
  const origin = {};            /* ico -> kind */
  let pos = 0, maxCrawl = wrapped ? '' : st.cursor, silent = 0;
  const wantDist = (process.env.DISTRICTS || 'P1,P2').split(',');

  async function worker() {
    while (pos < queue.length && stats.calls < maxCalls && Date.now() < deadline) {
      const job = queue[pos++];
      const r = await fetchIco(job.ico);
      if (r.error) continue;                       /* zkusí se příště */
      if (job.kind === 'crawl' && job.ico > maxCrawl) maxCrawl = job.ico;
      if (job.kind === 'fresh') st.fresh[job.ico] = today;
      if (r.missing) { result[job.ico] = []; origin[job.ico] = job.kind; continue; }
      const ex = extractRows(r.json, job.ico, today);
      if (!ex.found) stats.empty++;
      const prems = rowsToPrem(ex.rows).filter((p) => wantDist.indexOf(p.dist) !== -1);
      result[job.ico] = prems; origin[job.ico] = job.kind;
      if (prems.length) st.known[job.ico] = today; else if (st.known[job.ico]) st.known[job.ico] = today;
    }
  }
  await Promise.all(Array.from({ length: conc }, worker));
  /* kurzor průchodu: nejvyšší hotové IČO; když už ve frontě nic z průchodu nezbylo, začne se příště znovu */
  st.cursor = queue.slice(pos).some((j) => j.kind === 'crawl') ? maxCrawl : '';
  /* IČO, která už nemají žádnou provozovnu v P1/P2, ze „známých“ vypadnou po 30 dnech */
  Object.keys(st.known).forEach((i) => { if (st.known[i] < addDays(today, -30) && !(result[i] && result[i].length)) delete st.known[i]; });
  Object.keys(st.fresh).forEach((i) => { if (st.fresh[i] < addDays(today, -120)) delete st.fresh[i]; });

  /* složení výsledku: neprohledaná IČO zůstávají beze změny */
  const cur = [];
  Object.keys(prev.premises).forEach((id) => { const p = prev.premises[id]; if (!(p.ico in result)) cur.push(p); });
  const recent = addDays(today, -45);
  Object.keys(result).forEach((ico) => {
    result[ico].forEach((p) => {
      const isNew = !prev.premises[p.id];
      /* při průchodu starých firem se dávno existující provozovny uloží potichu jako výchozí stav */
      if (isNew && origin[ico] === 'crawl' && !(p.since && p.since >= recent)) { prev.premises[p.id] = Object.assign({}, p); silent++; }
      const q = Object.assign({}, p); delete q.since; cur.push(q);
    });
  });
  Object.keys(prev.premises).forEach((id) => { const p = prev.premises[id]; delete p.since; });

  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(st));
  console.log('ARES: dotazů ' + stats.calls + ', bez záznamu ' + stats.notFound + ', chyb ' + stats.errors + ', odpovědí bez provozoven ' + stats.empty +
    ', kódy chyb ' + JSON.stringify(stats.codes) + ', prohledáno ' + Object.keys(result).length + ' IČO, tiše přidáno ' + silent + '.');
  if (stats.calls > 50 && stats.errors > stats.calls * 0.5) throw new Error('ARES odpovídá chybami u většiny dotazů, zkontrolujte ARES_BASE a dostupnost.');
  return { cur: cur, silent: silent, stats: stats };
}

module.exports = { splitLine, run, extractRows, rowsToPrem, addressText, readRos };
