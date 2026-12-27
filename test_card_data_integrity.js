/* Data integrity gate: dataset fixes verified against the official SJG card list
   and the card scans must not silently regress. Read-only. */
'use strict';
const fs = require('fs');
const path = require('path');
global.window = {};
require('./game/js/images.js');
require('./game/js/cards.js');
const C = window.INWO_CARDS.cards;

let failed = 0;
function ok(cond, msg) {
  if (cond) console.log('ok - ' + msg);
  else { console.error('FAIL: ' + msg); failed++; }
}

ok(C.length === 421, '421 cards loaded');
const byType = {};
C.forEach(function (c) { byType[c.type] = (byType[c.type] || 0) + 1; });
ok(byType.group === 167, 'group count 167');
ok(byType.illuminati === 18, 'illuminati count 18');
ok(byType.plot === 200, 'plot count 200 (Xanadu moved to resource)');
ok(byType.resource === 36, 'resource count 36 (Xanadu included)');

const xan = C.filter(function (c) { return c.id === 'xanadu'; })[0];
ok(!!xan && xan.type === 'resource', 'xanadu is a resource (official list + scan)');
ok(!!xan && xan.effect && xan.effect.kind === 'xanadu_loyal', 'xanadu keeps its verified mechanic');

const imp = C.filter(function (c) { return c.id === 'imposter'; })[0];
ok(!!imp && imp.name === 'Impostor', 'imposter displayed as Impostor (scan title)');
const eco = C.filter(function (c) { return c.id === 'ecoguerillas'; })[0];
ok(!!eco && eco.name === 'Eco-Guerrillas', 'ecoguerillas displayed as Eco-Guerrillas (scan title)');

const ids = new Set();
let dup = 0;
C.forEach(function (c) { if (ids.has(c.id)) dup++; ids.add(c.id); });
ok(dup === 0, 'card ids are unique');

const missing = C.filter(function (c) { return !fs.existsSync(path.join(__dirname, c.img)); });
ok(missing.length === 0, 'all card images exist on disk');

if (failed) { console.error('CARD DATA INTEGRITY FAILED (' + failed + ')'); process.exitCode = 1; }
else console.log('CARD DATA INTEGRITY PASSED');
