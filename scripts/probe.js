'use strict';
/* Diagnostika: proč ARES vrací 403 – podle právní formy subjektu a rychlosti. */
const ARES = 'https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty-rzp';
const A = require('./ares-scan.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const res = await fetch('https://opendata.csu.gov.cz/soubory/od/od_org03/res_data.csv', { headers: { Range: 'bytes=0-120000000' } });
  const txt = await res.text();
  const lines = txt.slice(0, txt.lastIndexOf('\n')).split(/\r?\n/);
  const H = lines[0].split(','); const ix = (n) => H.indexOf(n);
  const by = {};
  for (let i = 1; i < lines.length; i++) {
    const f = A.splitLine(lines[i], ',');
    if (f[ix('DDATZAN')] || !/Praha/.test(f[ix('OBEC_TEXT')])) continue;
    const forma = f[ix('FORMA')]; (by[forma] = by[forma] || []).push(f[0].padStart(8, '0'));
  }
  console.log('FORMY: ' + Object.keys(by).map((k) => k + '=' + by[k].length).join(' '));
  for (const forma of Object.keys(by).sort((a, b) => by[b].length - by[a].length).slice(0, 5)) {
    const sample = by[forma].filter((_, i) => i % Math.max(1, Math.floor(by[forma].length / 40)) === 0).slice(0, 40);
    const codes = {}; let b403 = '';
    for (const ico of sample) {
      const r = await fetch(ARES + '/' + ico, { headers: { Accept: 'application/json' } }).catch(() => ({ status: 0, text: async () => '' }));
      codes[r.status] = (codes[r.status] || 0) + 1;
      if (r.status === 403 && !b403) b403 = ico + ' ' + (await r.text()).slice(0, 400);
      await sleep(250);
    }
    console.log('FORMA ' + forma + ': ' + JSON.stringify(codes) + (b403 ? ' | 403: ' + b403 : ''));
  }
})();
