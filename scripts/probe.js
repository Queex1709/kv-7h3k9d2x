'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');
const out = path.join(__dirname, '..', 'site', 'data', 'ai-verify.json');
try { execFileSync('node', [path.join(__dirname, 'ai-verify.js')], { stdio: 'inherit', env: Object.assign({}, process.env, { AI_MAX: '3', AI_GAP_MS: '2000', _t: String(Date.now()) }) }); } catch (e) { console.log('chyba ' + e.message); }
if (fs.existsSync(out)) console.log('VÝSTUP ' + fs.readFileSync(out, 'utf8').slice(0, 1500));
