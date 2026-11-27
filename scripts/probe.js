'use strict';
/* Diagnostika: statistiky ROS (počty sídel v P1/P2, zaniklé apod.). Spouští se ručně nebo po změně souboru. */
const A = require('./ares-scan.js');
(async () => {
  const res = await fetch('https://opendata.csu.gov.cz/soubory/od/od_org03/res_data.csv', { headers: { Range: 'bytes=0-60000000' } });
  const txt = await res.text();
  const lines = txt.slice(0, txt.lastIndexOf('\n')).split(/\r?\n/);
  const H = lines[0].split(',');
  const ix = (n) => H.indexOf(n);
  const re = /Praha ?[12]($|[^0-9])/i;
  let rows = 0, match = 0, matchEnded = 0, matchNoEnd = 0, matchCob = 0; const samples = [], ended = [];
  const zp = {};
  for (let i = 1; i < lines.length; i++) {
    const f = A.splitLine(lines[i], ','); rows++;
    const seat = [f[ix('PSC')], f[ix('OBEC_TEXT')], f[ix('COBCE_TEXT')], f[ix('ULICE_TEXT')], f[ix('TEXTADR')]].join(' ');
    if (!re.test(seat)) continue;
    match++;
    if (f[ix('COBCE_TEXT')] && re.test(f[ix('COBCE_TEXT')])) matchCob++;
    if (f[ix('DDATZAN')]) { matchEnded++; zp[f[ix('ZPZAN')]] = (zp[f[ix('ZPZAN')]] || 0) + 1; if (ended.length < 3) ended.push(lines[i].slice(0, 250)); }
    else { matchNoEnd++; if (samples.length < 3) samples.push(lines[i].slice(0, 250)); }
  }
  console.log('STAT řádků ' + rows + ', P1/P2 celkem ' + match + ', z toho zaniklé ' + matchEnded + ', aktivní ' + matchNoEnd + ', v COBCE_TEXT ' + matchCob);
  console.log('STAT ZPZAN:', JSON.stringify(zp));
  samples.forEach((s) => console.log('STAT AKTIVNI:', s));
  ended.forEach((s) => console.log('STAT ZANIKLE:', s));
  console.log('STAT poslední řádek:', lines[lines.length - 1].slice(0, 200));
})();
