'use strict';
/* Diagnostika: vypíše ukázku dat z ROS a odpovědí ARES, aby šlo ověřit jejich tvar. Spouští se ručně (workflow Probe). */
const ARES = 'https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty-rzp';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const res = await fetch('https://opendata.csu.gov.cz/soubory/od/od_org03/res_data.csv', { headers: { Range: 'bytes=0-20000000' } });
  const txt = await res.text();
  const lines = txt.split(/\r?\n/);
  console.log('HEAD:', lines[0]);
  const fs = require('fs');
  const cut = txt.slice(0, txt.lastIndexOf('\n'));
  fs.writeFileSync('/tmp/ros-head.csv', cut);
  process.env.ROS_FILE = '/tmp/ros-head.csv';
  const A = require('./ares-scan.js');
  const today = new Date().toISOString().slice(0, 10);
  const ros = await A.readRos(today);
  console.log('READROS na prvních 20 MB: nové ' + ros.fresh.length + ', sídlo P1/P2 ' + ros.seat.length);
  const icos = ros.seat.slice(0, 60);
  if (!icos.length) { console.log('ŽÁDNÁ IČO SE SÍDLEM'); return; }
  let shown = 0, empty = 0, withProv = 0; const codes = {};
  for (const ico of icos) {
    const t0 = Date.now();
    let r; try { r = await fetch(ARES + '/' + ico, { headers: { Accept: 'application/json' } }); } catch (e) { console.log(ico, 'ERR', e.message); continue; }
    codes[r.status] = (codes[r.status] || 0) + 1;
    const body = await r.text();
    if (r.status !== 200) { if (shown < 3) { console.log(ico, 'HTTP', r.status, body.slice(0, 300)); shown++; } continue; }
    if (/provozovn/i.test(body)) { withProv++; if (withProv <= 2) console.log('S PROVOZOVNOU', ico, (Date.now() - t0) + 'ms', body.slice(0, 3500)); }
    else { empty++; if (empty <= 2) console.log('BEZ PROVOZOVEN', ico, body.slice(0, 700)); }
    await sleep(200);
  }
  console.log('STATUSY:', JSON.stringify(codes), 's provozovnou:', withProv, 'bez:', empty);
  /* rychlost: 30 dotazů za sebou bez pauzy, 4 paralelně */
  const t0 = Date.now(); const c2 = {};
  await Promise.all([0, 1, 2, 3].map(async (w) => { for (let i = w; i < 40; i += 4) { const r = await fetch(ARES + '/' + icos[i % icos.length]).catch(() => ({ status: 0 })); c2[r.status] = (c2[r.status] || 0) + 1; } }));
  console.log('RYCHLOST: 40 dotazů, 4 paralelně: ' + (Date.now() - t0) + ' ms', JSON.stringify(c2));
})();
