'use strict';
const B = 'https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/vyhledat';
async function post(body) { try { const r = await fetch(B, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) }); return { s: r.status, t: await r.text() }; } catch (e) { return { s: 0, t: String(e.message) }; } }
(async () => {
  const tests = [
    { n: 'P1 forma112', b: { start: 0, pocet: 1000, sidlo: { kodObce: 554782, kodMestskeCastiObvodu: 500054 }, pravniForma: ['112'] } },
    { n: 'P1 forma101', b: { start: 0, pocet: 1000, sidlo: { kodObce: 554782, kodMestskeCastiObvodu: 500054 }, pravniForma: ['101'] } },
    { n: 'P2 forma112', b: { start: 0, pocet: 1000, sidlo: { kodObce: 554782, kodMestskeCastiObvodu: 500089 }, pravniForma: ['112'] } },
    { n: 'P1 cznace47', b: { start: 0, pocet: 1000, sidlo: { kodObce: 554782, kodMestskeCastiObvodu: 500054 }, czNace: ['47'] } },
    { n: 'P1 cznace4711', b: { start: 0, pocet: 1000, sidlo: { kodObce: 554782, kodMestskeCastiObvodu: 500054 }, czNace: ['4711'] } },
    { n: 'P1 psc11000 f101', b: { start: 0, pocet: 5, sidlo: { psc: 11000 }, pravniForma: ['101'] } }
  ];
  for (const t of tests) {
    const r = await post(t.b);
    let info = r.t.slice(0, 300);
    try { const j = JSON.parse(r.t); if (j.ekonomickeSubjekty) { const e = j.ekonomickeSubjekty; info = 'pocetCelkem=' + j.pocetCelkem + ' vraceno=' + e.length + ' klice=' + Object.keys(e[0] || {}).join(',') + ' vzor=' + JSON.stringify(e[0]).slice(0, 700); } } catch (x) {}
    console.log('Q ' + t.n + ' -> ' + r.s + ' ' + info);
  }
})();
