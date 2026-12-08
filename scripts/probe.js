'use strict';
/* Zkouška AI ověření: 2 události do dočasného souboru, nic se neukládá do dat. */
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');
const out = path.join(__dirname, '..', 'site', 'data', 'ai-verify.json');
console.log('KEY set: ' + !!process.env.GEMINI_API_KEY);
try { execFileSync('node', [path.join(__dirname, 'ai-verify.js')], { stdio: 'inherit', env: Object.assign({}, process.env, { AI_MAX: '3', AI_GAP_MS: '2000' }) }); } catch (e) { console.log('chyba ' + e.message); }
if (fs.existsSync(out)) console.log('VÝSTUP ' + fs.readFileSync(out, 'utf8').slice(0, 1500));
