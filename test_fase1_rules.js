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

/* ---------- 8. deltas Unlimited (canon = Unlimited / Factory Set) ---------- */
(function () {
  /* 8.1 The Oregon Crud: Poder 24, destruye si la tirada supera por mas de 10. */
  var oc = idxOf('theoregoncrud');
  var ecc = C.cards[oc];
  ok(ecc && ecc.effect && ecc.effect.power && ecc.effect.power[0].value === 24,
    'Unlimited: Oregon Crud Poder 24 -> ' + JSON.stringify(ecc && ecc.effect && ecc.effect.power));
  ok(ecc && ecc.effect && ecc.effect.destroyMargin === 10, 'Unlimited: Oregon Crud destruye con margen > 10 -> ' + (ecc && ecc.effect && ecc.effect.destroyMargin));
  ok(ecc && /Power is 24/.test(ecc.text || '') && /more than 10/.test(ecc.text || ''), 'Unlimited: texto impreso del Oregon Crud actualizado (P 24 / > 10)');
  /* 8.2 Weather Satellite: primera frase Unlimited (+10/-4 Hurricane, Rain of Frogs, Tornado). */
  var ws = C.cards[idxOf('weathersatellite')];
  ok(ws && /increase by 10, or decrease by 4/.test(ws.text || '') && /Rain of Frogs/.test(ws.text || ''),
    'Unlimited: texto del Weather Satellite (+10/-4, Rain of Frogs)');

  /* 8.3 Eliza: "No group may have more than one Eliza." */
  var S82 = fresh('bavarianilluminati1', 'servantsofcthulhu1');
  var p82 = S82.currentPid;
  bothPlayed();
  var compIdx = -1;
  for (var i82 = 0; i82 < C.cards.length; i82++) {
    var cc82 = C.cards[i82];
    if (cc82.type === 'group' && (cc82.attributes || []).indexOf('computer') >= 0) { compIdx = i82; break; }
  }
  plant(p82, 'cgEliza', compIdx, 0);
  var elizaIx = idxOf('eliza');
  var raw82 = E._raw();
  raw82.players[p82].illumTokens = 2;
  raw82.players[p82].usedResourceThisTurn = false;
  giveHand(p82, elizaIx);
  var elizaErr1 = null;
  try { E.playResource(p82, elizaIx, 'cgEliza'); } catch (e82) { elizaErr1 = e82.message; }
  ok(!elizaErr1, 'Unlimited: primera Eliza se enlaza -> ' + (elizaErr1 || 'OK'));
  raw82 = E._raw();
  raw82.players[p82].illumTokens = 2;
  raw82.players[p82].usedResourceThisTurn = false;
  giveHand(p82, elizaIx);
  throws(function () { E.playResource(p82, elizaIx, 'cgEliza'); }, /more than one Eliza/,
    'Unlimited: segunda Eliza en el MISMO grupo se rechaza');

  /* 8.4 Clipper Chip: "No player may have more than one Clipper Chip in play at a time." */
  var S83 = fresh('bavarianilluminati1', 'servantsofcthulhu1');
  var p83 = S83.currentPid;
  bothPlayed();
  var clIx = idxOf('clipperchip');
  var raw83 = E._raw();
  raw83.players[p83].illumTokens = 2;
  raw83.players[p83].usedResourceThisTurn = false;
  giveHand(p83, clIx);
  var clErr1 = null;
  try { E.playResource(p83, clIx, null); } catch (e83) { clErr1 = e83.message; }
  ok(!clErr1, 'Unlimited: primer Clipper Chip se coloca -> ' + (clErr1 || 'OK'));
  raw83 = E._raw();
  raw83.players[p83].illumTokens = 2;
  raw83.players[p83].usedResourceThisTurn = false;
  giveHand(p83, clIx);
  throws(function () { E.playResource(p83, clIx, null); }, /more than one Clipper Chip/,
    'Unlimited: segundo Clipper Chip del mismo jugador se rechaza');
})();

/* ---------- 9. deltas Unlimited lote B: China, Video Games, Nephews of God ---------- */
(function () {
  /* 9.1 China: -20 a cualquier intento de destruirla (tambien Disaster). */
  var cnIx = idxOf('china');
  var cnCard = C.cards[cnIx];
  ok(cnCard && cnCard.effect && cnCard.effect.destroyPenalty && cnCard.effect.destroyPenalty.value === -20,
    'Unlimited: China tiene destroyPenalty -20 -> ' + JSON.stringify(cnCard && cnCard.effect && cnCard.effect.destroyPenalty));
  var S9 = fresh('bavarianilluminati1', 'servantsofcthulhu1');
  var p9 = S9.currentPid, q9 = 1 - p9;
  bothPlayed();
  plant(q9, 'cnCN', cnIx, 0);
  plant(p9, 'atkCN', 148, 1);
  E.declareAttack(p9, 'destroy', { attackerUid: 'atkCN', uid: 'cnCN' });
  var detCN1 = E.previewStrength();
  var savedPen = C.cards[cnIx].effect.destroyPenalty;
  C.cards[cnIx].effect.destroyPenalty = null;
  var detCN0 = E.previewStrength();
  C.cards[cnIx].effect.destroyPenalty = savedPen;
  ok(detCN0.total - detCN1.total === 20,
    'Unlimited: China resta 20 al atacante (total sin/son ' + detCN0.total + '/' + detCN1.total + ')');

  /* 9.2 Video Games: +1 Poder a los otros grupos Computer del dueno. */
  var Sv = fresh('bavarianilluminati1', 'servantsofcthulhu1');
  var pv = Sv.currentPid, qv = 1 - pv;
  bothPlayed();
  var cgIx = -1;
  for (var iv = 0; iv < C.cards.length; iv++) {
    var cv = C.cards[iv];
    if (cv.type === 'group' && cv.id !== 'videogames' && (cv.attributes || []).indexOf('computer') >= 0 && (cv.power || 0) > 0) { cgIx = iv; break; }
  }
  plant(qv, 'defVG', 58, 0);
  plant(pv, 'cgVG', cgIx, 1);
  E.declareAttack(pv, 'control', { attackerUid: 'cgVG', uid: 'defVG' });
  var tVG1 = E.previewStrength().total;
  plant(pv, 'vgNode', idxOf('videogames'), 0);
  var tVG2 = E.previewStrength().total;
  ok(tVG2 - tVG1 === 1, 'Unlimited: Video Games da +1 Poder a los otros grupos Computer (' + tVG1 + ' -> ' + tVG2 + ')');

  /* 9.3 Nephews of God: 2d6 al empezar el turno; 6 o menos = 1 robo extra. */
  var Sn = fresh('bavarianilluminati1', 'servantsofcthulhu1');
  var pn = Sn.currentPid;
  bothPlayed();
  plant(pn, 'ngNG', idxOf('nephewsofgod'), 0);
  var rrNG = Math.random;
  Math.random = function () { return 0; }; /* 2d6 = 1+1 = 2 <= 6 */
  try { E.endTurn(); E.endTurn(); } finally { Math.random = rrNG; }
  ok(E.getState().currentPid === pn, 'Nephews: el turno vuelve a su dueno (currentPid=' + E.getState().currentPid + ')');
  ok(E.getState().players[pn].nephewsExtra === true, 'Nephews: con 2d6<=6 queda disponible 1 robo extra este turno');
  var ngErr = null;
  try { E.drawPlot(pn); E.drawPlot(pn); } catch (eNG) { ngErr = eNG.message; }
  ok(!ngErr, 'Nephews: el robo extra permite robar una segunda Plot en el turno -> ' + (ngErr || 'OK'));
  var ngErr2 = null;
  try { E.drawPlot(pn); } catch (eNG2) { ngErr2 = eNG2.message; }
  ok(!!ngErr2, 'Nephews: un tercer robo de Plot sigue rechazado');
})();

/* ---------- 10. deltas Unlimited lote C: Volcano + textos (Card_Changes) ---------- */
(function () {
  var vc = C.cards[idxOf('volcano')];
  ok(vc && vc.effect && vc.effect.power[0].value === 18 && vc.effect.destroyMargin === 2,
    'Unlimited: Volcano Poder 18 y margen > 2 -> ' + JSON.stringify({ p: vc.effect.power, m: vc.effect.destroyMargin }));
  ok(vc && /Power is 18/.test(vc.text || '') && /more than 2/.test(vc.text || ''), 'Unlimited: texto del Volcano actualizado (18 / >2)');

  var tx = function (id) { var c = C.cards[idxOf(id)]; return (c && c.text) || ''; };
  ok(/extra Action token each turn/.test(tx('bookofkells')) && /no Attack to Destroy/.test(tx('bookofkells')),
    'Unlimited: texto de Book of Kells (ficha extra por turno; sin ataque a destruir)');
  ok(/EACH TURN/.test(tx('hawaii')), 'Unlimited: Hawaii concede la ficha extra CADA TURNO');
  ok(/one extra automatic takeover each turn/.test(tx('flyingsaucer')) && /only be used for a Resource/.test(tx('flyingsaucer')),
    'Unlimited: Flying Saucer (takeover extra solo para Resource)');
  ok(/do not have to pay taxes to the IRS/.test(tx('lawyers')), 'Unlimited: Lawyers no paga impuestos al IRS');
  ok(/has 5 for a direct attack on any Science group/.test(tx('ama')), 'Unlimited: texto del A.M.A.');
  ok(/free move/.test(tx('italy')) && /no Action token required/.test(tx('italy')), 'Unlimited: texto de Italy (free move, sin token)');
  ok(/That card is canceled/.test(tx('hoax')), 'Unlimited: Hoax (That card is canceled)');
  ok(/from your hand/.test(tx('centerforweirdstudies')), 'Unlimited: Center for Weird Studies (carta de la mano)');
  ok(/The privilege is negated/.test(tx('israel')), 'Unlimited: Israel (The privilege is negated)');
  var famOk = 0, famBad = 0;
  ['assertivenesstraining', 'fundiemoney', 'jakeday', 'kinderandgentler', 'liberalagenda', 'nationalization', 'powercorrupts', 'privatization', 'straightenup'].forEach(function (id) {
    var t = tx(id);
    if (/Alternatively, one Illuminati action will do the job\./.test(t) && !/either the Illuminati, or/.test(t)) famOk++; else famBad++;
  });
  ok(famOk === 9 && famBad === 0, 'Unlimited: familia force_align (9 cartas) con "Alternatively, one Illuminati action will do the job." -> ' + famOk + '/9');
})();

/* ---------- 11. Orbit One (Unlimited) + alcance real de disasterImmune ---------- */
(function () {
  function nodeByUid(root, uid) {
    var out = null;
    (function w(n) { if (out) return; if (n.uid === uid) { out = n; return; } (n.children || []).forEach(w); })(root);
    return out;
  }
  var oi = idxOf('orbitone');
  var oc = C.cards[oi];
  ok(oc.effect.kind === 'combo_bonus' && !!oc.effect.disasterImmune && /Nuclear Accident and Meteor/.test(oc.text || ''),
    'Unlimited: Orbit One con disasterImmune (excepto Nuclear Accident y Meteor) -> ' + oc.effect.kind);

  /* 11.1 inmune a Epidemic; 11.2 NO inmune a Meteor Strike (esta en la lista de excepciones). */
  var So = fresh('bavarianilluminati1', 'servantsofcthulhu1');
  var po = So.currentPid, qo = 1 - po; bothPlayed();
  plant(qo, 'orI', oi, 0);
  giveHand(po, idxOf('epidemic'));
  E.playPlot(po, idxOf('epidemic'), 'orI', {});
  var rI = nodeByUid(E._raw().players[qo].structure, 'orI');
  ok(!!rI && rI.devastated !== true, 'Orbit One es inmune a Epidemic (sigue intacto)');
  plant(qo, 'orM', oi, 0);
  giveHand(po, idxOf('meteorstrike'));
  var rrM = Math.random; Math.random = function () { return 0; };
  try { E.playPlot(po, idxOf('meteorstrike'), 'orM', {}); } finally { Math.random = rrM; }
  var rM = nodeByUid(E._raw().players[qo].structure, 'orM');
  ok(!rM || rM.devastated === true, 'Orbit One NO es inmune a Meteor Strike -> ' + (rM ? ('devastated=' + rM.devastated) : 'destruido'));

  /* 11.3 disasterImmune es SOLO de la carta que lo lleva: un Moonbase en la misma
     estructura ya no vuelve inmunes a todos los grupos del dueno (bug corregido). */
  var Sm = fresh('bavarianilluminati1', 'servantsofcthulhu1');
  var pm = Sm.currentPid, qm = 1 - pm; bothPlayed();
  var rootM = E._raw().players[qm].structure;
  rootM.children.push({ uid: 'mbX', cardId: idxOf('moonbase'), children: [], tokens: 0 });
  rootM.children.push({ uid: 'gx1', cardId: 148, children: [{ uid: 'gx2', cardId: 148, children: [{ uid: 'plX', cardId: idxOf('canada'), children: [], tokens: 0 }], tokens: 0 }], tokens: 0 });
  giveHand(pm, idxOf('epidemic'));
  var rrE = Math.random; Math.random = function () { return 0; };
  try { E.playPlot(pm, idxOf('epidemic'), 'plX', {}); } finally { Math.random = rrE; }
  var plX = nodeByUid(E._raw().players[qm].structure, 'plX');
  ok(!!plX && plX.devastated === true, 'disasterImmune no protege al resto de la estructura (Canada se devasta con Moonbase presente)');

  /* 11.4 Orbit One: cada grupo Science controlado directamente = 1 robo extra de Plot. */
  var Sd = fresh('bavarianilluminati1', 'servantsofcthulhu1');
  var pd = Sd.currentPid; bothPlayed();
  var orNode = plant(pd, 'orD', oi, 0);
  orNode.children.push({ uid: 'scD', cardId: idxOf('ama'), children: [], tokens: 0 });
  var rrD = Math.random; Math.random = function () { return 0; };
  try { E.endTurn(); E.endTurn(); } finally { Math.random = rrD; }
  ok(E.getState().currentPid === pd, 'Orbit One: el turno vuelve a su dueno (currentPid=' + E.getState().currentPid + ')');
  var oErr = null;
  try { E.drawPlot(pd); E.drawPlot(pd); } catch (eOR) { oErr = eOR.message; }
  ok(!oErr, 'Orbit One: el grupo Science controlado da un robo extra de Plot -> ' + (oErr || 'OK'));
  var oErr3 = null;
  try { E.drawPlot(pd); } catch (eOR3) { oErr3 = eOR3.message; }
  ok(!!oErr3, 'Orbit One: un tercer robo de Plot sigue rechazado');
})();

/* ---------- 12. Voodoo Economics Unlimited: accion Illuminati + 1 vez por partida ---------- */
(function () {
  var ve = idxOf('voodooeconomics');
  var vc = C.cards[ve];
  ok(/You must spend your Illuminati action/.test(vc.text || '') && /No player may use this card more than once a game/.test(vc.text || ''),
    'Unlimited: texto de Voodoo Economics (accion Illuminati + 1 vez por partida)');

  var Sv = fresh('bavarianilluminati1', 'servantsofcthulhu1');
  var pv = Sv.currentPid; bothPlayed();
  plant(pv, 'gV', 148, 0);
  giveHand(pv, ve);
  E._raw().players[pv].illumTokens = 1;
  var before = E._raw().plotDeck.length;
  var vErr = null;
  try { E.playPlot(pv, ve, null, { n: 1, bonusUids: ['gV'] }); } catch (eV) { vErr = eV.message; }
  ok(!vErr, 'Voodoo Economics se juega con 1 accion Illuminati -> ' + (vErr || 'OK'));
  ok(E._raw().players[pv].illumTokens === 0, 'Voodoo Economics gasta 1 accion del Illuminati (queda ' + E._raw().players[pv].illumTokens + ')');
  ok(E._raw().plotDeck.length === before - 1, 'Voodoo Economics quema 1 Plot del mazo (' + before + ' -> ' + E._raw().plotDeck.length + ')');

  giveHand(pv, ve);
  E._raw().players[pv].illumTokens = 5;
  throws(function () { E.playPlot(pv, ve, null, { n: 1, bonusUids: ['gV'] }); }, /once a game/,
    'Voodoo Economics: segunda vez del mismo jugador en la partida se rechaza');

  var Sv0 = fresh('bavarianilluminati1', 'servantsofcthulhu1');
  var pv0 = Sv0.currentPid; bothPlayed();
  plant(pv0, 'gV0', 148, 0);
  giveHand(pv0, ve);
  E._raw().players[pv0].illumTokens = 0;
  var deck0 = E._raw().plotDeck.length;
  throws(function () { E.playPlot(pv0, ve, null, { n: 1, bonusUids: ['gV0'] }); }, /Illuminati action/,
    'Voodoo Economics sin accion Illuminati se rechaza');
  ok(E._raw().plotDeck.length === deck0, 'el rechazo por falta de accion Illuminati no quema ninguna Plot');
})();

/* ---------- 13. Upheaval! Unlimited: solo tras el primer turno de TODOS ---------- */
(function () {
  var uh = idxOf('upheaval');
  var uc = C.cards[uh];
  ok(uc.effect.allFirstTurns === true && /only after all players have completed their first turns/.test(uc.text || ''),
    'Unlimited: Upheaval exige que todos hayan completado su primer turno (dato + texto)');
  var S13 = fresh('bavarianilluminati1', 'servantsofcthulhu1');
  var p13 = S13.currentPid;
  giveHand(p13, uh);
  E._raw().players[p13].illumTokens = 2;
  throws(function () { E.playPlot(p13, uh, null, { choices: [null, null] }); }, /first turns/,
    'Upheaval se rechaza antes de que todos completen su primer turno');
  ok(E._raw().players[p13].hand.indexOf(uh) >= 0, 'el rechazo de Upheaval no gasta la carta');
  bothPlayed();
  var e13 = null;
  try { E.playPlot(p13, uh, null, { choices: [null, null] }); } catch (eU) { e13 = eU.message; }
  ok(!e13 || !/first turns/.test(e13), 'Upheaval ya no lo frena la guarda de primer turno -> ' + (e13 || 'OK'));
})();

/* ---------- 14. Seize the Time Unlimited: accion Illuminati, 1er turno, sin Plots en el turno especial ---------- */
(function () {
  var sz = idxOf('seizethetime');
  var sc = C.cards[sz];
  ok(sc.effect.illumAction === true && sc.effect.allFirstTurns === true &&
     /You must spend your Illuminati action/.test(sc.text || '') && /except your Illuminati/.test(sc.text || '') && /play any Plot card/.test(sc.text || ''),
    'Unlimited: Seize the Time (accion Illuminati, grupos salvo el Illuminati, sin Plots, tras el 1er turno de todos)');

  var S14 = fresh('bavarianilluminati1', 'servantsofcthulhu1');
  var p14 = S14.currentPid, q14 = 1 - p14;
  plant(p14, 'gS14', 148, 0);
  giveHand(p14, sz);
  E._raw().players.forEach(function (x) { x.turnsCompleted = 0; });
  E._raw().players[p14].illumTokens = 3;
  E._raw().pendingTurnStart = { forPid: q14 };
  throws(function () { E.playPlot(p14, sz, null, {}); }, /first turn/,
    'Seize the Time se rechaza antes de que todos completen su primer turno');

  E._raw().players.forEach(function (x) { x.turnsCompleted = 1; });
  E._raw().players[p14].illumTokens = 0;
  E._raw().pendingTurnStart = { forPid: q14 };
  throws(function () { E.playPlot(p14, sz, null, {}); }, /Illuminati action/,
    'Seize the Time sin accion del Illuminati se rechaza');

  E._raw().players[p14].illumTokens = 3;
  E._raw().pendingTurnStart = { forPid: q14 };
  var err14 = null;
  try { E.playPlot(p14, sz, null, {}); } catch (eS) { err14 = eS.message; }
  ok(!err14, 'Seize the Time se juega con 1 accion del Illuminati -> ' + (err14 || 'OK'));
  ok(E.getState().currentPid === p14, 'Seize the Time: el turno pasa al actor (currentPid=' + E.getState().currentPid + ')');
  ok(E._raw().players[p14].illumTokens === 2,
    'Seize the Time gasta 1 accion y el turno especial NO reparte ficha de Illuminati (3 -> ' + E._raw().players[p14].illumTokens + ')');
  ok(E._raw().players[p14].flags.noDrawTurn === true, 'turno especial marcado: sin robar ni jugar Plots');
  var anyPlot = idxOf('jihad');
  giveHand(p14, anyPlot);
  var plotErr = null;
  try { E.playPlot(p14, anyPlot, 'gS14', {}); } catch (eP) { plotErr = eP.message; }
  ok(!!plotErr && /no puedes jugar Plot cards durante el turno especial/.test(plotErr || ''),
    'no se puede jugar ninguna Plot durante el turno especial -> ' + plotErr);
})();

if (fails) console.log('FASE 1 RULES FAILED (' + fails + ' de ' + total + ')');
else console.log('FASE 1 RULES PASSED (' + total + ' aserciones)');
process.exitCode = fails ? 1 : 0;
