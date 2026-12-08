'use strict';
/* Diagnostika ARES: jaké má API vyhledávání a oznamování změn (výpis cest, parametrů a zkušební dotaz). */
const B = 'https://ares.gov.cz/ekonomicke-subjekty-v-be';
async function get(u, o) { try { const r = await fetch(u, o); return { s: r.status, t: await r.text() }; } catch (e) { return { s: 0, t: String(e.message) }; } }
(async () => {
  for (const u of [B + '/v3/api-docs', B + '/v3/api-docs/ekonomicke-subjekty', 'https://ares.gov.cz/ekonomicke-subjekty-v-be/v3/api-docs?group=all']) {
    const r = await get(u); console.log('DOCS ' + u + ' -> ' + r.s + ' ' + r.t.length);
    if (r.s !== 200) continue;
    let j; try { j = JSON.parse(r.t); } catch (e) { console.log('DOCS není JSON: ' + r.t.slice(0, 200)); continue; }
    console.log('PATHS: ' + Object.keys(j.paths || {}).map((p) => p + ' [' + Object.keys(j.paths[p]).join(',') + ']').join(' | '));
    const sch = (j.components && j.components.schemas) || {};
    Object.keys(sch).filter((k) => /vyhled|notif|zmen|davk|filtr/i.test(k)).forEach((k) => {
      console.log('SCHEMA ' + k + ': ' + JSON.stringify(sch[k].properties ? Object.keys(sch[k].properties) : sch[k]).slice(0, 700));
    });
    break;
  }
  /* zkušební vyhledání subjektů podle sídla (Praha 1 – kód MČ 500054) */
  const body = { start: 0, pocet: 3, sidlo: { kodObce: 554782, kodMestskeCastiObvodu: 500054 } };
  for (const ep of ['/rest/ekonomicke-subjekty/vyhledat', '/rest/ekonomicke-subjekty-rzp/vyhledat']) {
    const r = await get(B + ep, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
    console.log('SEARCH ' + ep + ' -> ' + r.s + ' ' + r.t.slice(0, 900));
  }
  const body2 = { start: 0, pocet: 3, sidlo: { kodObce: 554782 }, razeni: ['-datumVzniku'] };
  const r2 = await get(B + '/rest/ekonomicke-subjekty/vyhledat', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body2) });
  console.log('SEARCH2 řazení podle vzniku -> ' + r2.s + ' ' + r2.t.slice(0, 700));
  for (const ep of ['/rest/ekonomicke-subjekty-notifikace', '/rest/ekonomicke-subjekty-notifikace/vyhledat', '/rest/notifikace', '/rest/ekonomicke-subjekty-rzp/notifikace']) {
    const r = await get(B + ep, { headers: { Accept: 'application/json' } });
    console.log('NOTIF ' + ep + ' -> ' + r.s + ' ' + r.t.slice(0, 200));
  }
})();
