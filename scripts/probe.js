'use strict';
const K = process.env.GEMINI_API_KEY;
async function t(model, tools) {
  const body = { contents: [{ role: 'user', parts: [{ text: 'Odpověz jedním slovem: kolik je 2+2?' }] }] };
  if (tools) body.tools = [{ google_search: {} }];
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': K }, body: JSON.stringify(body) });
  console.log('T ' + model + (tools ? ' +search' : '') + ' -> ' + r.status + ' ' + (await r.text()).replace(/\s+/g, ' ').slice(0, 450));
}
(async () => {
  const l = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100', { headers: { 'x-goog-api-key': K } });
  const j = await l.json(); console.log('T modely ' + l.status + ': ' + ((j.models || []).map((m) => m.name.replace('models/', '')).filter((n) => /flash|pro/.test(n)).join(', ')).slice(0, 900));
  for (const m of ['gemini-flash-latest', 'gemini-2.5-flash', 'gemini-2.5-flash-lite']) { await t(m, false); await t(m, true); }
})();
