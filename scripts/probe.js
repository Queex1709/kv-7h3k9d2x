'use strict';
/* Diagnostika: (1) jak ARES reaguje na rychlost dotazů (chyba 403), (2) jestli jde z kódu adresního místa získat souřadnice z RUIAN. */
const ARES = 'https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty-rzp';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, opt) { try { const r = await fetch(url, opt); return { s: r.status, t: await r.text(), h: Object.fromEntries(r.headers) }; } catch (e) { return { s: 0, t: String(e.message) }; } }
(async () => {
  const icos = ['00571245', '02106612', '25596641', '27074358', '45274649', '00000175', '00000752', '00000914', '00000931', '00000981'];
  for (const rps of [3, 6, 12, 25]) {
    const codes = {}; let body403 = '', hdr403 = '';
    const t0 = Date.now(); const N = rps * 8; let i = 0;
    const workers = Array.from({ length: Math.min(4, rps) }, async () => {
      while (i < N) {
        const my = i++; const gap = 1000 / rps * Math.min(4, rps);
        const t = Date.now();
        const r = await get(ARES + '/' + icos[my % icos.length], { headers: { Accept: 'application/json' } });
        codes[r.s] = (codes[r.s] || 0) + 1;
        if (r.s === 403 && !body403) { body403 = r.t.slice(0, 300); hdr403 = JSON.stringify(r.h).slice(0, 400); }
        const wait = gap - (Date.now() - t); if (wait > 0) await sleep(wait);
      }
    });
    await Promise.all(workers);
    console.log('RATE ' + rps + '/s: ' + JSON.stringify(codes) + ' za ' + (Date.now() - t0) + ' ms' + (body403 ? ' | 403 body: ' + body403 + ' | hdr: ' + hdr403 : ''));
    await sleep(15000);
  }
  /* RUIAN */
  const base = 'https://ags.cuzk.cz/arcgis/rest/services/RUIAN/Vyhledavaci_sluzba_nad_daty_RUIAN/MapServer';
  const meta = await get(base + '?f=json');
  console.log('RUIAN meta', meta.s, meta.t.slice(0, 900));
  let layers = []; try { layers = JSON.parse(meta.t).layers || []; } catch (e) { /* nic */ }
  console.log('RUIAN vrstvy:', layers.map((l) => l.id + '=' + l.name).join(' | '));
  const am = layers.find((l) => /adres/i.test(l.name) && /m[ií]sto|mist/i.test(l.name));
  const lid = am ? am.id : 1;
  const q = await get(base + '/' + lid + '/query?where=' + encodeURIComponent('kod IN (21749043,21745536)') + '&outFields=kod&returnGeometry=true&outSR=4326&f=json');
  console.log('RUIAN query layer ' + lid + ':', q.s, q.t.slice(0, 700));
  const f = await get(base + '/' + lid + '?f=json');
  try { console.log('RUIAN pole:', JSON.parse(f.t).fields.map((x) => x.name).join(',')); } catch (e) { console.log('RUIAN pole ERR', f.s, f.t.slice(0, 200)); }
})();
