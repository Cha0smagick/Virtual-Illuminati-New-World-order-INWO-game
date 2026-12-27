/* Fase 1 (2026-12-27) — reglas P0/P1 corregidas contra el rulebook + OBD:
   - guardia de primer turno (no se puede atacar/targetear a un rival que aun no ha jugado)
   - atacar la PROPIA mano: exito captura bajo la flecha del atacante sin ficha; fallo -> area neutral
   - Bronze Head conserva la carta en la mano al fallar
   - grupo capturado (ataque normal): sin ficha y colgado de la flecha del atacante
   - eliminacion: grupos de la mano -> area neutral; Resources -> descarte
   - duplicados de Illuminati permitidos
   - exchangeForPlot en cualquier momento (fuera de tu turno)
   Headless. */
'use strict';
global.window = {};
require('./game/js/images.js');
require('./game/js/cards.js');
require('./game/js/engine.js');
var E = window.Engine;
var C = window.INWO_CARDS;

var fails = 0, total = 0;
function ok(cond, msg) { total++; if (cond) console.log('ok - ' + msg); else { fails++; console.log('FAIL - ' + msg); } }
function throws(fn, re, msg) {
  total++;
  try { fn(); console.log('FAIL (no throw) - ' + msg); fails++; }
  catch (e) { if (re && !re.test(e.message || '')) { fails++; console.log('FAIL (wrong msg "' + e.message + '") - ' + msg); } else console.log('ok - ' + msg); }
}
function idxOf(id) { for (var i = 0; i < C.cards.length; i++) if (C.cards[i].id === id) return i; return -1; }
function firstGroup(pred) {
  for (var i = 0; i < C.cards.length; i++) { var c = C.cards[i]; if (c.type === 'group' && (!pred || pred(c))) return i; }
  return -1;
}
function fresh(a, b) {
  E.newGame([{ name: 'A', human: false }, { name: 'B', human: false }]);
  E.setIlluminati(0, a); E.setIlluminati(1, b);
  E.startGame();
  /* Purga cartas que abren ventanas aleatorias (rodadero/suceso/negacion) para que
     el fixture sea determinista. */
  var r = E._raw();
  var KINDS = ['plot_negate_prev', 'plot_negate_computer', 'plot_negate_steal', 'stealing_the_plans', 'embezzlement',
    'takeover_return', 'dup_payoff', 'bodyguard', 'talisman', 'bribery', 'computervirus', 'murphyslaw', 'timewarp',
    'mistakenidentity', 'mothersmarch', 'fnord', 'readmylips', 'deathmask', 'backlash', 'coverup_react',
    'second_bullet', 'unlucky13', 'seizethetime', 'senateinvestigatingcommittee', 'peek_block', 'feud_pick',
    'declared_noop', 'counter_spell', 'counterspell'];
  var bad = function (ix) { var e = ix != null && C.cards[ix] ? C.cards[ix].effect : null; return !!(e && KINDS.indexOf(e.kind) >= 0); };
  r.plotDeck = r.plotDeck.filter(function (ix) { return !bad(ix); });
  r.players.forEach(function (p) { p.hand = p.hand.filter(function (ix) { return !bad(ix); }); });
  return r;
}
function bothPlayed() { E._raw().players.forEach(function (p) { if ((p.turnsCompleted | 0) < 1) p.turnsCompleted = 1; }); }
function plant(pid, uid, cardId, tokens) {
  var n = { uid: uid, cardId: cardId, children: [], tokens: tokens || 0 };
  E._raw().players[pid].structure.children.push(n);
  E._raw().players[pid].hadPuppet = true;
  return n;
}
function giveHand(pid, ix) {
  var r = E._raw();
  for (var q = 0; q < r.players.length; q++) r.players[q].hand = r.players[q].hand.filter(function (x) { return x !== ix; });
  r.players[pid].hand.push(ix);
}
function inTree(root, uid) {
  if (root.uid === uid) return true;
  return (root.children || []).some(function (n) { return inTree(n, uid); });
}
function parentOf(root, uid, par) {
  if (root.uid === uid) return par;
  for (var i = 0; i < (root.children || []).length; i++) {
    var r = parentOf(root.children[i], uid, root);
    if (r !== undefined) return r;
  }
  return undefined;
}

/* ---------- 1. guardia de primer turno (rulebook 79-84) ---------- */
(function () {
  var S = fresh('bavarianilluminati1', 'servantsofcthulhu1');
  var p = S.currentPid, q = 1 - p;
  plant(p, 'atk', 148, 2);            /* Texas P>=10 con ficha */
  plant(q, 'def', 58, 1);             /* Gordo Remora en la estructura rival */
  ok((S.players[q].turnsCompleted | 0) === 0, 'primer turno: el rival aun no ha completado el suyo');
  throws(function () { E.declareAttack(p, 'control', { attackerUid: 'atk', uid: 'def' }); },
    /primer turno/, 'no se puede atacar a un rival que aun no ha completado su primer turno');
  var as = C.cards.filter(function (c) { return c.effect && c.effect.kind === 'assassination'; })[0];
  if (as) {
    giveHand(p, as.idx);
    throws(function () { E.playPlot(p, as.idx, 'def'); },
      /primer turno/, 'no se puede jugar una carta sobre ese rival');
  }
  throws(function () { E.instantAttack(p, 50, 'def'); },
    /primer turno/, 'instantAttack tambien respeta el primer turno');
  bothPlayed();
  /* ahora si: es legal atacar (el guardia ya no bloquea) */
  E.declareAttack(p, 'control', { attackerUid: 'atk', uid: 'def' });
  ok(!!E.getState().attack, 'tras completarse el primer turno el ataque si es legal');
  E._raw().attack = null;
})();

/* ---------- 2. atacar la PROPIA mano: exito / fallo (OBD) ---------- */
(function () {
  var S = fresh('bavarianilluminati1', 'servantsofcthulhu1');
  var p = S.currentPid;
  bothPlayed();
  plant(p, 'atk2', 148, 1);
  giveHand(p, 58);
  E.declareAttack(p, 'control', { attackerUid: 'atk2', handIdx: 58 });
  var rr = Math.random; Math.random = function () { return 0; };
  try { E.resolveAttack(); } finally { Math.random = rr; }
  var raw = E._raw();
  ok(inTree(raw.players[p].structure, 'h' + 'x') === false, 'tip: captura con uid nuevo');
  var node = null;
  (function w(n) { if (n.cardId === 58) node = n; (n.children || []).forEach(w); })(raw.players[p].structure);
  ok(!!node, 'exito: el grupo de la mano entra en la estructura');
  ok(node && node.tokens === 0, 'exito: el capturado desde mano no recibe ficha');
  ok(node && parentOf(raw.players[p].structure, node.uid).uid === 'atk2', 'exito: cuelga de la flecha del grupo atacante');
  ok(raw.players[p].hand.indexOf(58) < 0, 'exito: sale de la mano');

  /* fallo -> area neutral */
  var S2 = fresh('bavarianilluminati1', 'servantsofcthulhu1');
  var p2 = S2.currentPid; bothPlayed();
  plant(p2, 'atk3', 148, 1); giveHand(p2, 58);
  E.declareAttack(p2, 'control', { attackerUid: 'atk3', handIdx: 58 });
  var rr2 = Math.random; Math.random = function () { return 0.99; };
  try { E.resolveAttack(); } finally { Math.random = rr2; }
  var raw2 = E._raw();
  ok(raw2.neutralArea.some(function (n) { return n.cardId === 58; }), 'fallo: la carta va al AREA NEUTRAL');
  ok(raw2.players[p2].hand.indexOf(58) < 0 && raw2.groupDiscard.indexOf(58) < 0, 'fallo: sale de la mano y NO se descarta');

  /* Bronze Head: el fallo conserva la carta en la mano */
  var S3 = fresh('bavarianilluminati1', 'servantsofcthulhu1');
  var p3 = S3.currentPid; bothPlayed();
  plant(p3, 'atk4', 148, 1); giveHand(p3, 58);
  var bh = idxOf('thebronzehead');
  E._raw().players[p3].resources.push({ uid: 'rBH', cardId: bh, linkedTo: null, tokens: 0 });
  E.declareAttack(p3, 'control', { attackerUid: 'atk4', handIdx: 58 });
  var rr3 = Math.random; Math.random = function () { return 0.99; };
  try { E.resolveAttack(); } finally { Math.random = rr3; }
  var raw3 = E._raw();
  ok(raw3.players[p3].hand.indexOf(58) >= 0 && raw3.neutralArea.length === 0, 'The Bronze Head: el fallo devuelve la carta a la mano');
})();

/* ---------- 3. captura normal: sin ficha + flecha del atacante ---------- */
(function () {
  var S = fresh('bavarianilluminati1', 'servantsofcthulhu1');
  var p = S.currentPid, q = 1 - p; bothPlayed();
  var atk = plant(p, 'atkN', 148, 1); atk.powerOverride = 30;
  plant(q, 'defN', 58, 2);
  E.declareAttack(p, 'control', { attackerUid: 'atkN', uid: 'defN' });
  var rr = Math.random; Math.random = function () { return 0; };
  try { E.resolveAttack(); } finally { Math.random = rr; }
  var raw = E._raw();
  var node = null;
  (function w(n) { if (n.uid === 'defN') node = n; (n.children || []).forEach(w); })(raw.players[p].structure);
  ok(!!node && !inTree(raw.players[q].structure, 'defN'), 'captura normal: el objetivo cambia de dueno');
  ok(node && node.tokens === 0, 'captura normal: el grupo capturado pierde la ficha (tokens=0)');
  ok(node && parentOf(raw.players[p].structure, 'defN').uid === 'atkN', 'captura normal: se coloca bajo la flecha del atacante');
})();

/* ---------- 4. eliminacion: mano->neutral, Resources->descarte ---------- */
(function () {
  var S = fresh('bavarianilluminati1', 'servantsofcthulhu1');
  var p = S.currentPid, q = 1 - p;
  var raw = E._raw();
  raw.currentPid = p; raw.phase = 'main';
  raw.players[p].turnsCompleted = 3;
  raw.players[p].hadPuppet = true; /* tuvo titeres y los perdio */
  raw.players[p].hand = [58, 60];
  raw.players[p].resources.push({ uid: 'rE1', cardId: idxOf('thebronzehead'), linkedTo: null, tokens: 0 });
  E.endTurn(); /* sin titires y con 3 turnos -> eliminado */
  var raw2 = E._raw();
  ok(raw2.players[p].eliminated === true, 'eliminacion: el jugador sin titires tras su tercer turno queda eliminado');
  ok(raw2.players[p].hand.length === 0, 'eliminacion: su mano desaparece');
  ok(raw2.neutralArea.length >= 2, 'eliminacion (OBD): los grupos de su mano pasan al AREA NEUTRAL');
  ok(raw2.players[p].resources.length === 0, 'eliminacion: sus Resources salen de juego');
  ok(!!raw2.winner, 'eliminacion: el rival gana la partida');
})();

/* ---------- 5. duplicados de Illuminati permitidos (OBD) ---------- */
(function () {
  E.newGame([{ name: 'A', human: false }, { name: 'B', human: false }]);
  E.setIlluminati(0, 'bavarianilluminati1');
  var threw = null;
  try { E.setIlluminati(1, 'bavarianilluminati2'); } catch (e) { threw = e; }
  ok(threw === null, 'dos jugadores pueden elegir la misma sociedad (facciones rivales)');
  ok(E.getState().players[1].illumId === 'bavarianilluminati2', 'la segunda copia conserva su id concreto');
})();

/* ---------- 6. exchangeForPlot en cualquier momento ---------- */
(function () {
  var S = fresh('bavarianilluminati1', 'servantsofcthulhu1');
  var p = S.currentPid, q = 1 - p; bothPlayed();
  var raw = E._raw();
  raw.currentPid = q;              /* es el turno del rival */
  raw.players[p].illumTokens = 1;
  raw.players[p].flags.noPlotUntilTurnEnd = 0;
  var threw = null;
  try { E.exchangeForPlot(p, { illum: true }); } catch (e) { threw = e; }
  ok(threw === null, 'exchangeForPlot funciona tambien en el turno del rival');
  ok(E._raw().players[p].illumTokens === 0, 'exchangeForPlot cobra la accion del Illuminati');
})();

/* ---------- 7. limite de mano: el jugador elige que descartar ---------- */
(function () {
  var S = fresh('bavarianilluminati1', 'servantsofcthulhu1');
  var p = S.currentPid; bothPlayed();
  var raw = E._raw();
  raw.currentPid = p; raw.phase = 'main';
  var plots = [];
  for (var i = 0; i < C.cards.length && plots.length < 7; i++) {
    var cc = C.cards[i];
    if (cc.type === 'plot' && cc.effect && cc.effect.kind !== 'goal') plots.push(i);
  }
  raw.players[p].hand = plots.slice();
  raw.players[p].exposedPlots = [];
  var st = E.plotHandStatus(p);
  ok(st && st.excess === 2, 'limite: con 7 Plots en mano sobran 2 -> ' + JSON.stringify(st && st.excess));
  E.endTurn({ discardPlots: [plots[4], plots[5]] });
  var raw2 = E._raw();
  ok(raw2.plotDiscard.indexOf(plots[4]) >= 0 && raw2.plotDiscard.indexOf(plots[5]) >= 0,
    'limite: se descartan las DOS elegidas');
  var handPlots = raw2.players[p].hand.filter(function (ix) { return C.cards[ix] && C.cards[ix].type === 'plot'; });
  ok(handPlots.length === 5 && handPlots.indexOf(plots[0]) >= 0 && handPlots.indexOf(plots[6]) >= 0,
    'limite: las otras 5 siguen en la mano (la eleccion manda)');
  ok(raw2.plotDiscard.indexOf(plots[0]) < 0,
    'limite: no se auto-descarta la primera de la mano cuando hay eleccion');
})();

if (fails) console.log('FASE 1 RULES FAILED (' + fails + ' de ' + total + ')');
else console.log('FASE 1 RULES PASSED (' + total + ' aserciones)');
process.exitCode = fails ? 1 : 0;
