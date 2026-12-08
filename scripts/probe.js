'use strict';
/* Zkouška: sekvenční IČO za posledním známým – existují v ARES nové firmy, které ještě nejsou v ROS? */
const B = 'https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/';
function check(base7) { const d = String(base7).padStart(7, '0').split('').map(Number); let s = 0; for (let i = 0; i < 7; i++) s += d[i] * (8 - i); const c = (11 - (s % 11)) % 10; return String(base7).padStart(7, '0') + c; }
async function one(ico) { try { const r = await fetch(B + ico, { headers: { Accept: 'application/json' } }); if (r.status === 200) { const j = await r.json(); return { ico, s: 200, v: j.datumVzniku, z: j.datumZaniku, p: j.sidlo && j.sidlo.nazevObce, o: j.sidlo && j.sidlo.nazevMestskeCastiObvodu, n: j.obchodniJmeno }; } return { ico, s: r.status }; } catch (e) { return { ico, s: 0 }; } }
(async () => {
  const start = 3030187, N = +process.env.N || 1200;
  const res = []; let i = 0;
  async function w() { while (i < N) { const b = start + i++; res.push(await one(check(b))); await new Promise((r) => setTimeout(r, 120)); } }
  await Promise.all([w(), w(), w(), w()]);
  const st = {}; res.forEach((r) => st[r.s] = (st[r.s] || 0) + 1);
  console.log('P stavy ' + JSON.stringify(st));
  const ok = res.filter((r) => r.s === 200).sort((a, b) => a.ico < b.ico ? -1 : 1);
  console.log('P nalezeno ' + ok.length + ', první ' + (ok[0] && ok[0].ico + ' ' + ok[0].v) + ', poslední ' + (ok.length && ok[ok.length - 1].ico + ' ' + ok[ok.length - 1].v));
  const ds = ok.map((r) => r.v).filter(Boolean).sort(); console.log('P rozsah vzniku ' + ds[0] + ' .. ' + ds[ds.length - 1]);
  console.log('P praha ' + ok.filter((r) => /Praha/.test(r.p || '')).length + ' z ' + ok.length + ', P1/P2: ' + ok.filter((r) => /Praha 1$|Praha 2$/.test(r.o || '')).length);
  console.log('P vzorek ' + JSON.stringify(ok.slice(-3)));
})();
