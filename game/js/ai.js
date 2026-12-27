/* ================================================================
   INWO AI v2 â€” Sisyphus self-build.
   IA competitiva: economía de tokens, colocación por sinergia,
   uso real de Plots, ataques con matemática del motor
   (previewStrength + boosts) y RESPUESTAS defensivas
   (autodefensa, boost de defensa, oposición/ayuda selectiva).
   API: window.AI = { takeTurn(E,pid), respond(E,pid) }
   ================================================================ */
(function () {
'use strict';
var C = window.INWO_CARDS;

/* ---------- utilidades base ---------- */
function card(x) {
  if (typeof x === 'number') return C.cards[x];
  return (C.byId && C.byId[x]) || C.cards.filter(function (c) { return c.id === x; })[0];
}
function aligns(ix) { var c = card(ix); return (c && c.alignments) || []; }
function walkNodes(nd, f) { f(nd); (nd.children || []).forEach(function (ch) { walkNodes(ch, f); }); }
function collectNodes(st, pid) {
  var out = [];
  walkNodes(st.players[pid].structure, function (n) { out.push(n); });
  return out;
}
function controlled(st, pid) {
  return collectNodes(st, pid).filter(function (n) { return n.cardId != null && !/-root$/.test(String(n.uid)); });
}
function findNodeAny(st, uid) {
  for (var i = 0; i < st.players.length; i++) {
    var hit = null;
    walkNodes(st.players[i].structure, function (n) { if (n.uid === uid) hit = n; });
    if (hit) return hit;
  }
  var na = st.neutralArea.filter(function (n) { return n.uid === uid; })[0];
  return na ? { cardId: na.cardId, tokens: 0, children: [], neutral: true } : null;
}
function ownerPid(st, uid) {
  for (var i = 0; i < st.players.length; i++) {
    var found = false;
    walkNodes(st.players[i].structure, function (n) { if (n.uid === uid) found = true; });
    if (found) return i;
  }
  return -1;
}
function parentOf(st, pid, uid) {
  var res = null;
  (function walk(n, par) {
    if (n.uid === uid) { res = par; return; }
    (n.children || []).forEach(function (ch) { walk(ch, n); });
  })(st.players[pid].structure, null);
  return res;
}
function depthOf(st, pid, uid) {
  var d = -1;
  (function walk(n, dep) { if (d >= 0) return; if (String(n.uid) === String(uid)) { d = dep; return; } (n.children || []).forEach(function (ch) { walk(ch, dep + 1); }); })(st.players[pid].structure, 0);
  return d;
}
function posBonus(depth) { return depth === 1 ? 10 : (depth === 2 ? 5 : 0); }
function sharedWithMaster(st, pid, uid) {
  var m = parentOf(st, pid, uid);
  if (!m || m.cardId == null) return 0;
  var ma = aligns(m.cardId), ta = aligns(findNodeAny(st, uid).cardId), n = 0;
  ta.forEach(function (a) { if (ma.indexOf(a) >= 0) n++; });
  return n;
}
var OPP = { peaceful: 'violent', violent: 'peaceful', liberal: 'conservative', conservative: 'liberal', weird: 'straight', straight: 'weird' };
function alignDeltaControl(aA, aT) {
  var d = 0;
  aA.forEach(function (a) {
    if (aT.indexOf(a) >= 0) d += 4;
    else if (OPP[a] && aT.indexOf(OPP[a]) >= 0) d -= 4;
  });
  return d;
}
function alignDeltaDestroy(aA, aT) { /* opuestos suman, idénticos restan */
  var d = 0;
  aA.forEach(function (a) {
    if (aT.indexOf(a) >= 0) d -= 4;
    else if (OPP[a] && aT.indexOf(OPP[a]) >= 0) d += 4;
  });
  return d;
}
/* P(éxito) tirando ≤ fuerza en 2d6 con 11-12 fallo automático */
var W2D6 = [0, 0, 1, 2, 3, 4, 5, 6, 5, 4, 3, 0, 0]; /* índice 2..10 */
var CUM = (function () { var s = 0, o = [0, 0]; for (var i = 2; i <= 10; i++) { s += W2D6[i]; o[i] = s; } o[11] = s; o[12] = s; return o; })();
function winProb(strength) {
  var s = Math.max(0, Math.min(12, Math.floor(strength)));
  return CUM[s] / 36;
}
function subtreeValue(st, uid) {
  var n = findNodeAny(st, uid);
  if (!n) return 0;
  var v = 1, pow = 0, cnt = 0;
  walkNodes(n, function (x) {
    if (x.cardId != null) { cnt++; var c = card(x.cardId); pow += (c && c.power) || 0; }
  });
  v += 0.65 * (cnt - 1) + 0.06 * pow;
  return v;
}
function baseIllum(id) { return String(id || '').replace(/\d+$/, ''); }
function illumCode(st, pid) {
  var p = st.players[pid];
  var c = card(p.illumId);
  return (c && c.effect && c.effect.code) || baseIllum(p.illumId);
}
function leaderPid(st) {
  var best = 0, bv = -1;
  st.victoryStatus.forEach(function (v) {
    var m = String((v.progress || {}).groups || '').match(/(\d+)/);
    var g = m ? parseInt(m[1], 10) : 0;
    if (g > bv) { bv = g; best = v.pid; }
  });
  return best;
}
function isRootNode(n) { return n.cardId == null || /-root$/.test(String(n.uid)); }
function openArrows(st, pid, nd) {
  var cap = isRootNode(nd) ? 4 : 3;
  return cap - (nd.children || []).length;
}
/* Only source-backed implemented +10 combat plots are safe to replay. */
/* Unlimited: cualquier Plot con kind ejecutable entra. El filtro por
   mechanicsStatus ('implemented'/'implemented-special') dejaba fuera los 194
   Plots y los 35 Resources del dataset actual (estado 'implemented-pending-engine'),
   o sea que la IA no jugaba practicamente nada. Solo se excluye lo que el motor
   rechaza antes de ejecutar (unverified) o lo que no tiene efecto (declared_noop). */
function playableKind(c) {
  var k = c && c.effect && c.effect.kind;
  if (!k || k === 'unverified' || k === 'plot_generic' || k === 'resource_generic') return null;
  if (c.mechanicsStatus === 'unverified' || c.mechanicsStatus === 'source-text-unmapped') return null;
  if (k === 'declared_noop' || k === 'goal') return null;
  return k;
}
function sparePlotIdx(st, pid) {
  var h = st.players[pid].hand;
  for (var i = 0; i < h.length; i++) {
    var c = card(h[i]);
    if (!c || c.type !== 'plot') continue;
    var k = c.effect && c.effect.kind;
    if (k === 'boost10') return h[i];
  }
  return null;
}

/* ---------- economía y colocación ---------- */
function bestHandGroup(st, pid) {
  var h = (st.players[pid] || {}).hand || [];
  var best = null, bv = -1;
  for (var i = 0; i < h.length; i++) {
    var c = card(h[i]);
    if (!c || c.type !== 'group') continue;
    var v = cardGoalValue(st, pid, c);
    if (v > bv) { bv = v; best = { idx: h[i], score: v }; }
  }
  return best;
}
function placeUnder(E, st, pid, handIdx) {
  /* deepest-first: los hosts con flecha abierta ya vienen ordenados por profundidad */
  var hosts = [];
  try { hosts = openArrowHosts(st, pid) || []; } catch (h1) {}
  if (hosts.length) {
    try { E.autoTakeover(pid, handIdx, hosts[0]); return true; } catch (eA) {}
  }
  var rootUid = (st.players[pid].structure || {}).uid;
  try { E.autoTakeover(pid, handIdx, rootUid); return true; } catch (eB) { return false; }
}
function playBestResource(E, st, pid) {
  if (diffLevel() === 'easy') return false;
  var pl = st.players[pid];
  if (!pl || pl.usedResourceThisTurn || (pl.illumTokens | 0) <= 0) return false;
  var h = pl.hand || [];
  var cands = [];
  for (var i = 0; i < h.length; i++) {
    var c = card(h[i]);
    if (!c || c.type !== 'resource') continue;
    if (!playableKind(c)) continue;
    var t = tx(h[i]);
    var s = 2;
    if (hasRe(t, /\+\d+\s*(to|on|for)?\s*(any|all)?\s*(control|attack|destroy)/)) s += 5;
    if (hasRe(t, /(draw|take).*extra.*(plot|group)/)) s += 4;
    if (hasRe(t, /(action token|actions?)\s*(each|per|every|instead)/)) s += 3;
    if (hasRe(t, /immune|immunity/)) s += 3;
    if (hasRe(t, /double|twice/)) s += 2;
    if (g_goalHack && hasRe(t, /aid|defen[cs]e/)) s += 1;
    cands.push({ idx: h[i], s: s });
  }
  cands.sort(function (a, b) { return b.s - a.s; });
  for (var k = 0; k < cands.length; k++) {
    try { E.playResource(pid, cands[k].idx, null); return true; } catch (e) { /* siguiente recurso */ }
  }
  return false;
}
var g_goalHack = false;

/* ---------- uso inteligente de Plots ---------- */
function strongestEnemyNode(st, pid, minPow) {
  var best = null, bp = minPow || 5;
  for (var q = 0; q < st.players.length; q++) {
    if (q === pid) continue;
    controlled(st, q).forEach(function (nd) {
      var c = card(nd.cardId);
      var pw = (c && c.power) || 0;
      if (nd.paralyzed || nd.devastated) pw = 0;
      if (pw >= bp) { bp = pw; best = nd; }
    });
  }
  return best;
}
function richestEnemyPlace(st, pid) {
  var best = null, bv = 0;
  for (var q = 0; q < st.players.length; q++) {
    if (q === pid) continue;
    controlled(st, q).forEach(function (nd) {
      var c = card(nd.cardId);
      if (!c || c.subtype !== 'Place') return;
      var v = (c.power || 0) + (nd.children || []).length;
      if (v > bv) { bv = v; best = nd; }
    });
  }
  return best;
}
function strongestPersonality(st, pid) {
  var best = null, bp = 4;
  for (var q = 0; q < st.players.length; q++) {
    if (q === pid) continue;
    controlled(st, q).forEach(function (nd) {
      var c = card(nd.cardId);
      if (!c || c.subtype !== 'Personality' || nd.paralyzed) return;
      if ((c.power || 0) >= bp) { bp = c.power; best = nd; }
    });
  }
  return best;
}
/* Declara victoria con una Goal card SOLO si su objetivo ya se cumple (la sonda
   E.goalCardObjective evita revelar una que no toca y dejarla expuesta). */
/* ---------- dificultad (setteada por app.js via window.AI._difficulty) ---------- */
function diffLevel() {
  try { return (window.AI && window.AI._difficulty) || 'normal'; } catch (e) { return 'normal'; }
}

function tryGoalVictory(E, pid) {
  try {
    var st = E.getState();
    if (!st || st.phase !== 'main' || !E.goalCardObjective) return false;
    var pl = st.players[pid];
    for (var i = 0; i < (pl.hand || []).length; i++) {
      var ix = pl.hand[i];
      var c = card(ix);
      if (!c || c.type !== 'plot' || !c.effect || c.effect.kind !== 'goal') continue;
      var res = null;
      try { res = E.goalCardObjective(ix, pid); } catch (e) {}
      if (res && res.met) {
        try { E.declareGoalVictory(pid, ix); settleWindows(E); return true; } catch (e2) {}
      }
    }
  } catch (e3) {}
  return false;
}
function ownNodeList(st, pid, pred) {
  var out = [];
  collectNodes(st, pid).forEach(function (nd) {
    if (isRootNode(nd)) return;
    var c = card(nd.cardId); if (!c) return;
    if (pred && !pred(c, nd)) return;
    out.push(nd);
  });
  return out;
}
function playUsefulPlots(E, st, pid) {
  if (diffLevel() === 'easy') return;
  var pl = st.players[pid];
  if (!pl) return;
  var gi = goalInfo(st, pid);
  var lead = leaderPid(st);
  var acted = true, guard = 0;
  while (acted && guard++ < 8) {
    acted = false;
    var s2 = E.getState();
    if (s2.phase !== 'main' || s2.attack) break;
    var p2 = s2.players[pid]; if (!p2) break;
    var h = p2.hand || [];
    for (var i = 0; i < h.length; i++) {
      var c = card(h[i]);
      if (!c || c.type !== 'plot') continue;
      var t = tx(h[i]), k = (c.effect || {}).kind;
      if (!playableKind(c)) continue;
      try {
        if (k === 'paralyze' || k === 'freeze' || hasRe(t, /paraly[sz]e|attribute freeze/)) {
          var tn = strongestEnemyNode(s2, pid, 6);
          if (tn) { E.playPlot(pid, h[i], tn.uid); logless('paraliza', c.name); acted = true; break; }
        } else if (k === 'zap' || hasRe(t, /^zap|\bzap\b/)) {
          if (lead != null && lead !== pid) {
            var zn = strongestEnemyNode(s2, lead, 5);
            if (zn) { E.playPlot(pid, h[i], zn.uid); acted = true; break; }
          }
        } else if (k === 'assassination' || hasRe(t, /assassinat/)) {
          var pn = strongestPersonality(s2, pid);
          if (pn) { E.playPlot(pid, h[i], pn.uid); acted = true; break; }
        } else if (k === 'disaster' || hasRe(t, /disaster/)) {
          var dn = richestEnemyPlace(s2, pid);
          if (dn) { E.playPlot(pid, h[i], dn.uid); acted = true; break; }
        } else if (k === 'nwo' || /new world order/.test(String(c.name).toLowerCase())) {
          E.playPlot(pid, h[i], null); acted = true; break;
        } else if (k === 'goal' || /(^|\W)goal(s)?(\W|$)/.test(t) || /goal/i.test(String(c.name))) {
          /* Una Goal card NO se juega: se revela con E.declareGoalVictory. */
          continue;
        } else if (k === 'power_increase' || hasRe(t, /power (is|becomes|increased)/)) {
          var own = strongestOwnNode(s2, pid, 5);
          if (own) { E.playPlot(pid, h[i], own.uid); acted = true; break; }
        } else if (k === 'token_gift') {
          /* Unlimited: cuesta 1 accion del Illuminati. */
          if ((p2.illumTokens | 0) >= 1) { E.playPlot(pid, h[i], null, {}); acted = true; break; }
        } else if (k === 'bulk_power' || k === 'resource_recover' || k === 'token_wither' || k === 'tax_reform') {
          E.playPlot(pid, h[i], null, {}); acted = true; break;
        } else if (k === 'peek_steal' || k === 'peek_expose' || k === 'peek_rob' || k === 'peek_discard' || k === 'peek_choice') {
          /* Abre ventana de espionaje; settleWindows la cierra con la politica IA. */
          E.playPlot(pid, h[i], null, {}); acted = true; settleWindows(E); break;
        } else if (k === 'def_triple' || k === 'resistance_increase' || k === 'group_boost_timed' || k === 'tripled_once' || k === 'control_arrows' || k === 'link_effect') {
          var ownL = ownNodeList(s2, pid);
          for (var oi = 0; oi < ownL.length; oi++) {
            try { E.playPlot(pid, h[i], ownL[oi].uid, {}); acted = true; break; } catch (eO) {}
          }
          if (acted) break;
        } else if (k === 'messiah') {
          var persL = ownNodeList(s2, pid, function (cc) { return cc.subtype === 'personality'; });
          for (var mi = 0; mi < persL.length; mi++) {
            try { E.playPlot(pid, h[i], persL[mi].uid, {}); acted = true; break; } catch (eM) {}
          }
          if (acted) break;
        } else if (k === 'feud_pick') {
          try { E.playPlot(pid, h[i], null, {}); acted = true; settleWindows(E); break; } catch (eF) {}
        }
      } catch (e) {}
    }
  }
}
/* Habilidades ACTIVAS de grupos (kind group_action / combo_bonus.ga): la IA
   intenta cada grupo con ficha; las que exigen opts que no conocemos lanzan y
   se saltan (try/catch). Se repite mientras alguna tenga exito. */
function useGroupActions(E, pid) {
  if (diffLevel() === 'easy') return;
  var guard = 0;
  while (guard++ < 8) {
    var st = E.getState();
    if (!st || st.phase !== 'main' || st.attack) return;
    var list = ownNodeList(st, pid, function (c) {
      return c.effect && (c.effect.kind === 'group_action' || (c.effect.kind === 'combo_bonus' && c.effect.ga));
    });
    var done = false;
    for (var i = 0; i < list.length && !done; i++) {
      var nd = list[i];
      if ((nd.tokens | 0) < 1) continue;
      try { E.useGroupAction(pid, nd.uid, {}); done = true; } catch (e) { done = false; }
      if (done) { settleWindows(E); break; }
    }
    if (!done) break;
  }
}
function strongestOwnNode(st, pid, minPow) {
  var best = null, bp = minPow;
  collectNodes(st, pid).forEach(function (nd) {
    if (isRootNode(nd)) return;
    var c = card(nd.cardId);
    var pw = curPow(st, nd, c);
    if (pw != null && pw > bp) { bp = pw; best = nd; }
  });
  return best;
}
function curPow(st, nd, c) {
  if (!c) return null;
  var base = (c.power == null ? null : c.power);
  if (base == null) return null;
  return base;
}
function logless(k, n) { try { if (window.AI_LOG) window.AI_LOG.push(k + ': ' + n); } catch (e) {} }

/* ---------- evaluación de ataques ---------- */
/* --- prefiltro de ataques legales -------------------------------------------
   El motor rechaza un ataque por inmunidades que se pueden LEER del estado
   publico: fallo previo contra el rival en el turno (immuneFrom), estructura
   inmune (attack_immune / combo_bonus.immune), Discordian (Government/Straight)
   y guardia de primer turno. Declararlos igualmente hacia que el 37% de los
   ataques de la IA acabara en rechazo y en ruido de log. */
function aiVsMatch(vs, tNode, tCard) {
  if (!vs) return true;
  var al = alignsOf(tCard);
  if (vs.align && al.indexOf(String(vs.align).toLowerCase()) < 0) return false;
  if (vs.notAlign && al.indexOf(String(vs.notAlign).toLowerCase()) >= 0) return false;
  if (Array.isArray(vs.aligns) && vs.aligns.length) {
    var want = vs.aligns.map(function (a) { return String(a).toLowerCase(); });
    var hit = vs.match === 'any'
      ? want.some(function (a) { return al.indexOf(a) >= 0; })
      : want.every(function (a) { return al.indexOf(a) >= 0; });
    if (!hit) return false;
  }
  var attrs = (tCard && tCard.attributes) || [];
  if (tNode && tNode.attrsAdded) attrs = attrs.concat(tNode.attrsAdded);
  var has = function (x) { return attrs.indexOf(String(x).toLowerCase()) >= 0; };
  if (vs.attr && !has(vs.attr)) return false;
  if (vs.notAttr && has(vs.notAttr)) return false;
  if (Array.isArray(vs.attrs) && vs.attrs.length) {
    var any = vs.match === 'any';
    var ok = any ? vs.attrs.some(has) : vs.attrs.every(has);
    if (!ok) return false;
  }
  if (vs.subtype && (!tCard || tCard.subtype !== String(vs.subtype).toLowerCase())) return false;
  if (vs.cardId && (!tCard || tCard.id !== vs.cardId)) return false;
  if (typeof vs.minPower === 'number' && !(tCard && tCard.power >= vs.minPower)) return false;
  if (typeof vs.maxPower === 'number' && !(tCard && tCard.power <= vs.maxPower)) return false;
  return true;
}
function aiOwnerHasStructureImmunity(st, ownerPid, attNode, attCard, atkType) {
  var pl = st.players[ownerPid];
  if (!pl) return false;
  var blocked = false;
  walkNodes(pl.structure, function (nd) {
    if (blocked || nd.cardId == null) return;
    var c = card(nd.cardId);
    if (!c || !c.effect) return;
    var e = c.effect.kind === 'attack_immune' ? c.effect
      : (c.effect.kind === 'combo_bonus' ? c.effect.immune : null);
    if (!e) return;
    if (e.onlyDestroy && atkType !== 'destroy') return;
    if (e.protects && !aiVsMatch(e.protects, nd, c)) return;
    if (aiVsMatch(e.vsAtk || e.vs || {}, attNode, attCard)) blocked = true;
  });
  return blocked;
}
function aiDiscordianBlocks(st, ownerPid, attCard) {
  var owner = st.players[ownerPid];
  if (!owner) return false;
  var ic = card(owner.illumId), eff = ic && ic.effect;
  if (!eff || eff.code !== 'discordian') return false;
  if (attCard && attCard.effect && attCard.effect.ignoreDiscordian === true) return false;
  var al = alignsOf(attCard);
  return al.indexOf('government') >= 0 || al.indexOf('straight') >= 0;
}
function aiTargetLegal(st, pid, att, ac, q, tn, tc, type) {
  if (!tn || !tc) return false;
  var enemy = st.players[q];
  if (!enemy) return false;
  if (enemy.immuneFrom && enemy.immuneFrom[pid] && enemy.immuneFrom[pid].indexOf(tn.uid) >= 0) return false;
  if (aiDiscordianBlocks(st, q, ac)) return false;
  if (aiOwnerHasStructureImmunity(st, q, att, ac, type)) return false;
  return true;
}
function candidateAttacks(E, st, pid) {
  var out = [];
  if (st.config && st.config.players && st.config.players.length === 2 && st.turn < 2) return out;
  if (st.players.length === 2 && st.players.some(function (pl) { return (pl.turnsCompleted | 0) < 1; })) return out;
  var me = st.players[pid];
  if (!me) return out;
  var gi = goalInfo(st, pid);
  var lead = leaderPid(st);
  var canBoost = sparePlotIdx(st, pid) != null;
  var floorCtl = canBoost ? (gi.near ? -22 : -8) : (gi.near ? -4 : 3);
  var floorDst = canBoost ? (gi.near ? -18 : -6) : (gi.near ? -2 : 4);
  /* Dificultad: facil es mas conservadora; dificil ataca con un margen menor. */
  var dLv = diffLevel();
  if (dLv === 'easy') { floorCtl += 2; floorDst += 2; }
  else if (dLv === 'hard') { floorCtl -= 1; floorDst -= 1; }
  var attackers = [];
  collectNodes(st, pid).forEach(function (nd) {
    if (isRootNode(nd)) return;
    if ((nd.tokens | 0) > 0) attackers.push(nd);
  });
  attackers.forEach(function (att) {
    var ac = card(att.cardId);
    if (!ac) return;
    var aAl = alignsOf(ac), secretA = aAl.indexOf('secret') >= 0;
    var arrows = openArrows(st, pid, att);
    /* CONTROLAR: neutral + rivales */
    (st.neutralArea || []).forEach(function (nn) {
      var tc = card(nn.cardId); if (!tc) return;
      var est = estimateControl(st, ac, tc, null);
      var ev = winProb(est) * subtreeValCard(tc) * 2.4;
      if (est >= floorCtl) out.push({ type: 'control', att: att.uid, target: nn.uid, est: est, ev: ev, handTarget: false });
    });
    for (var q = 0; q < st.players.length; q++) {
      if (q === pid) continue;
      var enemy = st.players[q];
      if (!enemy) continue;
      var isLeader = (q === lead);
      collectNodes(st, q).forEach(function (tn) {
        if (isRootNode(tn)) return;
        var tc = card(tn.cardId); if (!tc) return;
        var tAl = alignsOf(tc), secretT = tAl.indexOf('secret') >= 0;
        if (secretT && !secretA && !ac._isIllu) return;
        var legalCtl = arrows > 0 && aiTargetLegal(st, pid, att, ac, q, tn, tc, 'control');
        var legalDst = aiTargetLegal(st, pid, att, ac, q, tn, tc, 'destroy');
        /* controlar rival */
        if (legalCtl) {
          var estC = estimateControl(st, ac, tc, tn);
          var valC = subtreeValue(st, tn.uid) * (isLeader ? 1.35 : 1) * (gi.doubleAttr && tAl.indexOf(gi.doubleAttr) >= 0 ? 1.6 : 1);
          if (estC >= floorCtl) out.push({ type: 'control', att: att.uid, target: tn.uid, est: estC, ev: winProb(estC) * valC * 2.4, handTarget: false });
        }
        /* destruir: prioridad lider y metas de destruccion */
        var wantDestroy = isLeader || gi.type === 'destroy';
        if (wantDestroy && legalDst) {
          if (illumCode(st, pid) === 'shangrila' && !(tAl.indexOf('violent') >= 0)) return;
          var estD = estimateDestroy(st, ac, tc, tn);
          if (estD >= floorDst) out.push({ type: 'destroy', att: att.uid, target: tn.uid, est: estD, ev: winProb(estD) * subtreeValCard(tc) * 1.7, handTarget: false });
        }
      });
    }
  });
  out.sort(function (a, b) { return b.ev - a.ev; });
  return out.slice(0, 6);
}
function subtreeValCard(tc) { return 1 + 0.65 * 0 + 0.06 * ((tc && tc.power) || 0); }
function estimateControl(st, ac, tc, tNode) {
  var P = ac.power == null ? 5 : ac.power;
  var R = tc.resistance == null ? 5 : tc.resistance;
  var d = alignDeltaControl(alignsOf(ac), alignsOf(tc));
  var def = R + 4 * sharedWithMasterAligns(st, tc, tNode) + posBonusNode(st, tNode);
  return P + d - def;
}
function estimateDestroy(st, ac, tc, tNode) {
  var P = ac.power == null ? 5 : ac.power;
  var TP = tc.power == null ? 5 : tc.power;
  var d = alignDeltaDestroy(alignsOf(ac), alignsOf(tc));
  var pos = tNode ? posBonusNode(st, tNode) : 0;
  return P + d + pos - TP;
}
function sharedWithMasterAligns(st, tc, tNode) {
  if (!tNode) return 0;
  var par = null;
  for (var q = 0; q < st.players.length; q++) {
    var found = null;
    walkNodes(st.players[q].structure, function (nd) { if (nd.uid === tNode.uid) found = nd; });
    if (found) {
      var rootC = card(st.players[q].structure.cardId);
      var rAl = rootC ? alignsOf(rootC) : [];
      var tAl = alignsOf(tc), sh = 0;
      tAl.forEach(function (a) { if (rAl.indexOf(a) >= 0) sh++; });
      if (sh >= 2 && tAl.indexOf('fanatic') >= 0 && rAl.indexOf('fanatic') >= 0) sh -= 1;
      return Math.min(sh, 9);
    }
  }
  return 0;
}
function posBonusNode(st, tNode) {
  if (!tNode) return 0;
  for (var q = 0; q < st.players.length; q++) {
    var hit = false;
    walkNodes(st.players[q].structure, function (nd) { if (nd.uid === tNode.uid) hit = true; });
    if (hit) return posBonus(depthOf(st, q, tNode.uid));
  }
  return 0;
}
function openArrowHosts(st, pid) {
  var hosts = [];
  collectNodes(st, pid).forEach(function (nd) {
    if (openArrows(st, pid, nd) > 0) hosts.push(nd.uid);
  });
  hosts.sort(function (a, b) { return depthOf(st, pid, b) - depthOf(st, pid, a); });
  return hosts;
}

function runAttack(E, st, pid) {
  var cands = candidateAttacks(E, st, pid);
  if (!cands.length) return 'none';
  for (var ci = 0; ci < cands.length; ci++) {
    var cand = cands[ci];
    try {
      E.declareAttack(pid, cand.type, { attackerUid: cand.att, uid: cand.target });
      var det = E.previewStrength();
      var tries = 0;
      while (det && det.total < 9 && tries < 2) {
        var sp = sparePlotIdx(E.getState(), pid);
        if (sp == null) break;
        try { E.addBoost(pid, sp, false); } catch (e2) { break; }
        det = E.previewStrength(); tries++;
      }
      var humansLeft = 0;
      var s3 = E.getState();
      (s3.players || []).forEach(function (p, qi) { if (p.human && qi !== s3.attack.pid) humansLeft++; });
      if (humansLeft > 0) return 'open';
      var others = [];
      (s3.players || []).forEach(function (p, qi) { if (qi !== pid && !p.human) others.push(qi); });
      for (var oi = 0; oi < others.length; oi++) { try { respondInternal(E, others[oi]); } catch (e4) {} }
      try { E.resolveAttack(); } catch (e3) {}
      settleRollWindow(E);           /* P1-024: cierra la ventana de rodadero */
      return 'done';
    } catch (e) { try { E.resolveAttack(); } catch (e5) {} settleRollWindow(E); }
  }
  return 'none';
}

/* ---------- RESPUESTAS (defensa/oposición/ayuda) ---------- */

/* ======== AI v3: meta + playbook ======== */
function victoryRow(st, pid) {
  var vs = st.victoryStatus || [];
  for (var i = 0; i < vs.length; i++) if (vs[i].pid === pid) return vs[i];
  return null;
}
function goalInfo(st, pid) {
  var row = victoryRow(st, pid);
  var ic = illumCode(st, pid);
  var g = { type: 'basic', target: 12, have: 0, near: false };
  /* Progreso real de la meta segun la faccion (victoryStatus.progress). Antes
     solo se leia groups, asi que Cthulhu/Shangri-La/UFOs/Bavarian median la
     distancia a la victoria con la barra equivocada. */
  var key = ic === 'cthulhu' ? 'destroyed'
    : ic === 'shangrila' ? 'peacefulPower'
    : ic === 'ufos' ? 'goalCards'
    : ic === 'bavarian' ? 'powerTotal' : 'groups';
  if (row) {
    var pr = row.progress || {};
    var m = String(pr[key] || pr.groups || '0/12').split('/');
    g.have = Number(m[0]) || 0;
    g.target = Number(m[1]) || 12;
  }
  if (ic === 'cthulhu') g.type = 'destroy';
  else if (ic === 'shangrila') g.type = 'peaceful';
  else if (ic === 'ufos') g.type = 'goals';
  else if (ic === 'bavarian') g.type = 'power_total';
  var da = { network: 'computer', gnomes: 'corporate', discordian: 'weird' }[ic];
  if (da && g.type === 'basic') g.doubleAttr = da;
  g.near = g.have >= g.target - 2;
  return g;
}
function alignsOf(c) { return (c && c.alignments) || []; }
function cardGoalValue(st, pid, c) {
  if (!c) return 0;
  var g = goalInfo(st, pid);
  var v = (c.power == null ? 3 : c.power) * 2 + (c.resistance == null ? 5 : c.resistance);
  if (g.doubleAttr && alignsOf(c).indexOf(g.doubleAttr) >= 0) v *= 1.9;
  if (g.type === 'peaceful' && alignsOf(c).indexOf('peaceful') >= 0) v += 6;
  return v;
}
function tx(ix) {
  var c = card(typeof ix === 'number' ? ix : ix);
  if (!c) return '';
  var ocr = window.INWO_OCR || {};
  return String(c.text || ocr[c.id] || '').toLowerCase();
}
function hasRe(text, re) { try { return re.test(text); } catch (e) { return false; } }

function respondInternal(E, q) {
  var st = E.getState(), A = st.attack;
  if (!A || A.resolved || A.pid === q) return;
  function safe(f) { try { return f(); } catch (e) { return null; } }

  /* 1) autodefensa si el ataque amenaza en serio */
  if (A.targetPid === q && !A.selfDefended) {
    var det0 = safe(function () { return E.previewStrength(); }) || { total: 0 };
    var tv = subtreeValue(st, A.targetUid);
    if (det0.total >= 7 || tv >= 3.2) safe(function () { E.addSupport(q, { selfDefend: true }); });
  }
  var det = safe(function () { return E.previewStrength(); }) || { total: 0 };

  /* 2) boost de defensa si sigue siendo probable que caiga algo valioso */
  if (diffLevel() !== 'easy' && !A.resolved && det.total >= 8 && A.targetPid === q) {
    var tv2 = subtreeValue(st, A.targetUid);
    if (tv2 >= 2.5) {
      var dp = sparePlotIdx(st, q);
      if (dp != null) safe(function () { E.addBoost(q, dp, true); });
      det = safe(function () { return E.previewStrength(); }) || det;
    }
  }

  /* 3) oposición selectiva: frenar al líder o protegerme */
  var attIsLeader = leaderPid(st) === A.pid;
  var threatensMe = A.targetPid === q;
  var gain = A.type === 'control' ? subtreeValue(st, A.targetUid)
    : ((card(findNodeAny(st, A.targetUid).cardId) || {}).power || 0) >= 6 ? 1.5 : 0.6;
  if (diffLevel() !== 'easy' && (det.total >= 9 || (det.total >= 7 && (attIsLeader || threatensMe))) && gain >= 1) {
    var best = null, bp = 1;
    controlled(st, q).forEach(function (nd) {
      if ((nd.tokens == null ? 0 : nd.tokens) < 1 || nd.paralyzed || nd.zapped || nd.devastated) return;
      var pw = (card(nd.cardId).power || 0);
      if (pw > bp) { bp = pw; best = nd; }
    });
    if (best) safe(function () { E.addSupport(q, { uid: best.uid, oppose: true }); });
  }

  /* 4) ayudar a DESTRUIR un grupo del líder (si el atacante no es él ni yo) */
  if (A.type === 'destroy' && !A.resolved) {
    var lp = leaderPid(st), tp = A.targetPid;
    if (tp === lp && lp !== A.pid && lp !== q) {
      var g = null, gp = 1;
      controlled(st, q).forEach(function (nd) {
        if ((nd.tokens == null ? 0 : nd.tokens) < 1) return;
        var pw = (card(nd.cardId).power || 0);
        if (pw > gp) { gp = pw; g = nd; }
      });
      if (g) safe(function () { E.addSupport(q, { uid: g.uid, oppose: false }); });
    }
  }
}

/* ---------- TURNO COMPLETO ---------- */
function takeTurn(E, pid) {
  var st = E.getState();
  if (!st || st.phase === 'gameover' || st.phase !== 'main') return;
  E.drawPlot(pid);
  /* P1-027: robar la Plot es el suceso que abre la ventana de EMBEZZLEMENT. */
  settleWindows(E);
  E.drawGroup(pid);
  st = E.getState();
  /* takeover automatico: mejor grupo por valor de meta */
  var bg = bestHandGroup(st, pid);
  if (bg != null) { try { placeUnder(E, st, pid, bg.idx); } catch (e0) {} }
  st = E.getState();
  var gi = goalInfo(st, pid);
  /* recursos inteligentes */
  try { playBestResource(E, st, pid); } catch (eR) {}
  st = E.getState();
  /* extra group draw del illuminati */
  var pl = st.players[pid];
  if (pl && !pl.usedExtraDrawThisTurn && (pl.illumTokens | 0) > 0) { try { E.illumDrawGroup(pid); } catch (eX) {} }
  /* intercambio tokens -> plots (mantener 1 para emergencias; agresivo en endgame) */
  var exch = 0;
  st = E.getState();
  pl = st.players[pid];
  while (pl && exch < 3 && (pl.illumTokens | 0) > (gi.near ? 1 : 2)) {
    try { E.exchangeForPlot(pid, { illum: true }); exch++; } catch (eE) { break; }
    st = E.getState(); pl = st.players[pid];
  }
  /* plots utiles */
  try { playUsefulPlots(E, st, pid); } catch (eP) {}
  /* habilidades activas de grupo (group_action / combo_bonus.ga) */
  try { useGroupActions(E, pid); } catch (eG) {}
  /* victoria inmediata con una Goal card cuyo objetivo ya se cumple */
  try { if (tryGoalVictory(E, pid)) return; } catch (eGV) {}
  /* P1-027: jugar un Plot lo descarta (P1-025), y descartar abre la ventana de
     STOLING THE PLANS. Tambien puede haber quedado una de EMBEZZLEMENT. */
  settleWindows(E);
  st = E.getState();
  /* ataques hasta 3 rondas */
  var rounds = 0;
  while (rounds++ < 3) {
    st = E.getState();
    if (st.phase === 'gameover') return;
    if (st.attack) { runAttackResume(E, st, pid); }
    else {
      var r = runAttack(E, st, pid);
      if (r === 'open' || r === 'none') break;
    }
    st = E.getState();
    if (st.attack) break;
  }
  settleWindows(E);
}
/* P1-024 — la ventana de RODADERO. Tras tirar, el motor puede parar esperando
   una carta de rodadero (Bribery, Computer Virus, Murphy's Law, Time Warp,
   Mistaken Identity, Mothers' March).
   Fase 3 (§37/§38): la IA AHORA SI juega sus reactivas — reactRoll aplica la
   politica defensiva antes de aplicar la ventana. Y si un HUMANO esta entre
   los respondedores, la ventana NO se cierra aqui: se deja ABIERTA para que
   la UI le ofrezca sus cartas (driveWindow, en app.js, pausa el turno de la
   IA y lo reanuda cuando el humano aplica). Cerrarla a ciegas convertia las
   reactivas del humano en papel mojado contra la IA. */
function settleRollWindow(E) {
  var st = E.getState();
  if (!st || !st.pendingRoll) return;
  if (humanResponds(st.pendingRoll, st)) return;
  try { reactRoll(E); } catch (e0) { aiErr('[INWO] AI rodadero: ' + (e0 && e0.message ? e0.message : e0)); }
  try { if (E.getState().pendingRoll) E.resolvePendingRoll(); } catch (e1) { aiErr('[INWO] AI resolveroll: ' + (e1 && e1.message ? e1.message : e1)); }
}
/* P1-027 — la ventana de SUCESO. Mismo trato que la de rodadero, con un matiz
   que obliga a llamarla en MAS sitios: la ventana de suceso se abre al ROBAR
   una Plot (E.drawPlot, linea 518) y al DESCARTAR una, y `E.drawPlot` es justo
   lo primero que hace la IA. La ventana de EMBEZZLEMENT bloquea el uso de la
   Plot robada; cerrar en seco la que no interesa a nadie evita el atasco.
   Fase 3: reactEvent RECLAMA el suceso cuando la IA es respondedor (sus
   reactivas solo se abren por sucesos de OTRO jugador y benefician a quien
   responde). Con respondedor humano, la ventana queda ABIERTA para la UI. */
function settleEventWindow(E) {
  var st = E.getState();
  if (!st || !st.pendingEvent) return;
  if (humanResponds(st.pendingEvent, st)) return;
  try { reactEvent(E); } catch (e0) { aiErr('[INWO] AI suceso: ' + (e0 && e0.message ? e0.message : e0)); }
  try { if (E.getState().pendingEvent) E.resolvePendingEvent(); } catch (e1) { aiErr('[INWO] AI resolveevent: ' + (e1 && e1.message ? e1.message : e1)); }
}
/* L8b — la ventana de ELECCIÓN DE ROBO (233 Crystal Skull, 367 Shroud of Turin).
   Es la QUINTA ventana y, a diferencia de las otras cuatro, no se puede dejar
   abierta: las cartas ya salieron del mazo y `E.endTurn` rechaza el turno entero
   mientras siga abierta. Ademas se abre en el sitio mas incomodo del turno,
   `E.drawPlot` (primera llamada de `takeTurn`), igual que la de suceso.
   DECLARACION DE LIMITACION: `getState()` solo proyecta `{idx,name}` de las cartas
   de la ventana, no el objeto completo, y la IA no tiene un oraculo de "que carta
   es buena". Asi que la politica es NEUTRA y honesta: quedarse con la que ya
   habria robado (la de cima) y devolver las otras dos al fondo. Nunca es peor que
   no tener la carta, y no finge una heuristica que no existe. Que loija el humano
   es lo que hace el hook. */
function settleDrawWindow(E) {
  var st = E.getState();
  if (!st || !st.pendingDraw) return;
  /* La eleccion de robo es del jugador que roba (publicState solo la proyecta
     cuando byPid===currentPid). Si el que roba es un humano, la ventana es SUYA
     y la IA no puede elegir por el. */
  if (st.players && st.players[st.currentPid] && st.players[st.currentPid].human) return;
   var DR = st.pendingDraw;
   /* L29 — la ventana SEARCH de Crop Circles no es un robo: la carta ya se jugo
      y el mazo entero sigue en el deck. Politica NEUTRA: coger la de cima
      (picks:[0]) y rebarajar. Sin esta rama, el `take:'top'` de abajo lanzaria
      y la ventana quedaria abierta bloqueando `E.endTurn`. */
   if (DR.kind === 'cropcircles' || DR.mode === 'search') {
     try { E.resolvePendingDraw({ picks: [0] }); } catch (e) { if (window.console) console.error('[INWO] AI: fallo al resolver la busqueda de Crop Circles: ' + (e && e.message ? e.message : e)); }
     return;
   }
   var act = DR.mode === 'choose3' ? { pick: 0, rest: 'bottom' } : { take: 'top' };
  try { E.resolvePendingDraw(act); }
  catch (e) { if (window.console) console.error('[INWO] AI: fallo al resolver la eleccion de robo: ' + (e && e.message ? e.message : e)); }
}
/* Un solo punto de entrada para las cinco ventanas: cada vez que la IA toca el
   motor y vuelve a leer el estado, cierra lo que quedara abierto. Es mas barato
   y mas seguro que recordar cerrar despues de cada llamada.
   ORDEN IMPORTA: la de robo va PRIMERA porque es la unica que bloquea `E.endTurn`,
   y resolverla puede abrir la de suceso (P1-027) al entregar la Plot, asi que la
   de suceso tiene que cerrarse DESPUES. */
/* L9 - la ventana de ACCION DE GADGET (332 Orbital Mind Control Lasers). Es la
   SEXTA ventana. Hoy la IA no puede abrirla (solo `E.useGadgetAction` la abre, y
   eso lo llama exclusively el boton de la UI), asi que su radio de explosion es
   CERO; pero se cablea igual por la misma razon que §53: una ventana que
   `E.endTurn` rechaza convierte un forgetting future en un atasco silencioso.
   DECLARACION DE LIMITACION: la politica es NEUTRA y honesta - la IA no tiene un
   oraculo de "que re-alineacion conviene", asi que **pasa**. Nunca es peor que no
   usar la accion, y no finge una heuristica que no existe. Si la ventana es de un
   HUMANO no se toca: cada jugador cierra la suya. */
function settleAlignEditWindow(E) {
  var st = E.getState();
  if (!st || !st.pendingAlignEdit) return;
  var AE = st.pendingAlignEdit;
  var owner = AE.byPid;
  if (owner !== undefined && owner !== null) {
    var pl = (st.players || [])[owner];
    if (pl && pl.human) return;
  }
  try { E.resolveAlignEdit({ pass: true }); }
  catch (e) { if (window.console) console.error('[INWO] AI: fallo al cerrar la accion de Gadget: ' + (e && e.message ? e.message : e)); }
}
/* L31 — la ventana de PELEA (Let's You and Him Fight). La abre E.playPlot del
   instigador y la cierra E.resolveLyhf; E.endTurn RECHAZA el turno mientras
   siga abierta, igual que las otras ventanas. La IA no la abre hoy (no juega
   LYHF todavia), pero si un humano la abre y el turno pasa a la IA, sin este
   settle el atasco seria silencioso. Politica NEUTRA: elegir la primera. */
function settleLyhfWindow(E) {
  var st = E.getState();
  if (!st || !st.pendingLyhf) return;
  var owner = st.pendingLyhf.byPid;
  var pl = (st.players || [])[owner];
  if (pl && pl.human) return;
  try { E.resolveLyhf(owner, 0); }
  catch (e) { if (window.console) console.error('[INWO] AI: fallo al resolver la pelea instigada: ' + (e && e.message ? e.message : e)); }
}
/* L34 — Read My Lips: la IA defensora no gasta la carta (pasa). */
function settleLipsWindow(E) {
  var st = E.getState();
  if (!st || !st.pendingLips) return;
  var owner = st.pendingLips.byPid;
  var pl = (st.players || [])[owner];
  if (pl && pl.human) return;
  try { E.resolveLips(owner, false); }
  catch (e) { if (window.console) console.error('[INWO] AI: fallo al resolver Read My Lips: ' + (e && e.message ? e.message : e)); }
}
/* L34 — Death Mask: la IA deja que el resultado quede como estaba (pasa). */
function settleMaskWindow(E) {
  var st = E.getState();
  if (!st || !st.pendingMask) return;
  var owner = st.pendingMask.byPid;
  var pl = (st.players || [])[owner];
  if (pl && pl.human) return;
  try { E.maskPass(owner); }
  catch (e) { if (window.console) console.error('[INWO] AI: fallo al resolver Death Mask: ' + (e && e.message ? e.message : e)); }
}

/* Fase 3 — ¿hay un HUMANO entre los respondedores de la ventana? Si lo hay,
   la ventana no se cierra sola: la UI debe ofrecerle sus cartas. */
function aiErr(msg) {
  /* En el navegador window.console existe; en los tests Node (global.window={})
     no, y un catch que silencia convierte el gate en un falso verde. */
  try { if (typeof console !== 'undefined' && console.error) console.error(msg); } catch (e) {}
}
function humanResponds(win, st) {
  if (!win || !win.responders) return false;
  for (var i = 0; i < win.responders.length; i++) {
    var pl = (st.players || [])[win.responders[i].pid];
    if (pl && pl.human) return true;
  }
  return false;
}
/* Fase 3 — la IA JUEGA sus cartas de rodadero (antes solo cerraba la ventana).
   Politica defensiva y honesta: si el ataque AJENO va ganando (exito
   provisional), quema la primera carta de rodadero que el motor le habilito —
   `responders` ya trae cardIdx legal (el indice global de la carta), no hay
   que adivinar nada. Si el ataque es suyo o ya falla, pasa: no se sabotea ni
   gasta papel sin motivo. Se intentan TODAS las reactivas IA en una pasada,
   porque `responders` es una foto fija: distinguir jugada de pendiente se hace
   con hand.indexOf(cardIdx). */
function reactRoll(E) {
  var st = E.getState();
  var R = st && st.pendingRoll;
  if (!R || !R.responders) return;
  R.responders.forEach(function (r) {
    var pl = (st.players || [])[r.pid];
    if (!pl || pl.human) return;
    if (pl.hand.indexOf(r.cardIdx) < 0) return; /* ya jugada en pasada previa */
    /* OJO al nombre: reactRoll lee la PROYECCION (publicState), donde
       S.pendingRoll.pid se publica como `attackerPid` (engine:1192). En el
       estado crudo se llama `pid`; aqui, `attackerPid`. */
    if (R.attackerPid === r.pid) return;        /* ataque propio: pasar */
    if (!R.success) return;                     /* el enemigo ya falla: pasar */
    try { E.playPlot(r.pid, r.cardIdx, null, {}); }
    catch (e) { aiErr('[INWO] AI reactRoll ' + r.cardName + ': ' + (e && e.message ? e.message : e)); }
  });
}
/* Fase 3 — la IA RECLAMA los sucesos. Las cuatro reactivas de suceso
   (embezzlement, stealing_the_plans, takeover_return, dup_payoff) solo se
   abren por sucesos de OTRO jugador (lo garantiza eventReactionAllowed) y
   todas benefician a quien responde, asi que la politica honesta es reclamar
   siempre que el motor la tenga habilitada. El pago de embezzlement lo
   auto-elige el motor (primera Plot propia) si no se le pasa opts.payment. */
function reactEvent(E) {
  var st = E.getState();
  var EV = st && st.pendingEvent;
  if (!EV || !EV.responders) return;
  EV.responders.forEach(function (r) {
    var pl = (st.players || [])[r.pid];
    if (!pl || pl.human) return;
    if (pl.hand.indexOf(r.cardIdx) < 0) return;
    try { E.playPlot(r.pid, r.cardIdx, null, {}); }
    catch (e) { aiErr('[INWO] AI reactEvent ' + r.cardName + ': ' + (e && e.message ? e.message : e)); }
  });
}
/* Fase 3 — conductor de ventanas que usa app.js (driveWindow): la IA aplica
   su politica sobre la ventana que este abierta, sin cerrarla. El cierre lo
   decide el conductor despues de mirar si queda un humano por reaccionar. */
function reactWindow(E) {
  var st = E.getState();
  if (!st) return;
  if (st.pendingRoll) reactRoll(E);
  else if (st.pendingEvent) reactEvent(E);
}

/* la ventana de NEGACION: una Plot jugada por la IA es anulable y el motor
   para esperando a un negador (Assassination/NWO, E.playPlot 5663-5686).
   E.endTurn RECHAZA el turno con ella abierta, y sin conductor IA-vs-IA se
   congelaba (diag_attack.cjs: "sin resolver la negacion"). Politica NEUTRA,
   igual que Read My Lips/Death Mask: la IA no gasta negaciones; si un HUMANO
   esta entre los negadores (negs[].pid) se deja ABIERTA para la UI
   (onResolveNegation), y si no, `pass` re-juega la Plot. Va PRIMERA en
   settleWindows porque resolverla puede abrir suceso/rodadero (la Plot
   se re-ejecuta) y esas ventanas se cierran despues. */
function settleNegationWindow(E) {
  var st = E.getState();
  if (!st || !st.pendingNegation) return;
  var negs = st.pendingNegation.negs || [];
  for (var i = 0; i < negs.length; i++) {
    var pl = (st.players || [])[negs[i].pid];
    if (pl && pl.human) return;
  }
  try { E.resolvePendingNegation('pass'); }
  catch (e) { aiErr('[INWO] AI negacion: ' + (e && e.message ? e.message : e)); }
}

/* ---- ventanas de final de lote (P0 Fase 0): peek, Cover-Up, Suicide Squad,
   pendingAttack y turnStart. Cada una deja intacta la ventana si un humano
   tiene que decidir en ella; si no, la cierra con una politica honesta. ---- */
function settlePeekWindow(E) {
  var st = E.getState();
  if (!st || !st.pendingPeek) return;
  var PK = st.pendingPeek;
  var pl = st.players[PK.byPid];
  if (pl && pl.human) return;
  /* Si un humano puede jugar Double-Cross (peek_block) o tiene la ventana en su
     mano, se deja abierta para que la UI se la ofrezca. */
  if (PK.responders && PK.responders.some(function (r) {
    var p = st.players[r.pid];
    return p && p.human && p.hand.indexOf(r.cardIdx) >= 0;
  })) return;
  try {
    if (PK.cancelledBy) { E.resolvePendingPeek({}, PK.byPid); return; }
    if (PK.staged) {
      if (PK.stage === 1) {
        var rival = st.players[PK.rivalPid];
        if (rival && rival.human) return;
        E.resolvePendingPeek({ janitorPick: 0 }, PK.rivalPid);
      } else if (PK.stage === 2) {
        E.resolvePendingPeek({ janitorBlind: 'picked' }, PK.byPid);
      }
      return;
    }
    var act = {};
    if (PK.kind === 'peek_steal' && PK.cards && PK.cards.length) act = { steal: PK.cards[0].idx };
    else if (PK.kind === 'peek_expose' && PK.cards && PK.cards.length) act = { exposeEqual: PK.cards.length };
    else if (PK.kind === 'peek_rob' && PK.cards && PK.cards.length) act = { exposeAll: true };
    else if (PK.discardable && PK.cards && PK.cards.length) act = { discardOne: PK.cards[0].idx };
    E.resolvePendingPeek(act, PK.byPid);
  } catch (e) { aiErr('[INWO] AI peek: ' + (e && e.message ? e.message : e)); }
}
function settleCoverupWindow(E) {
  var st = E.getState();
  if (!st || !st.pendingCoverup) return;
  var CV = st.pendingCoverup;
  var pl = st.players[CV.byPid];
  if (pl && pl.human) return;
  var use = false;
  if (pl && pl.hand) {
    for (var i = 0; i < pl.hand.length; i++) {
      var c = card(pl.hand[i]);
      if (c && c.effect && c.effect.kind === 'coverup_react') { use = true; break; }
    }
  }
  try { E.resolveCoverup(CV.byPid, use); }
  catch (e) {
    aiErr('[INWO] AI Cover-Up: ' + (e && e.message ? e.message : e));
    try { if (E.getState().pendingCoverup) E.resolveCoverup(CV.byPid, false); } catch (e2) {}
  }
}
function settleResDestroyWindow(E) {
  var st = E.getState();
  if (!st || !st.pendingResDestroy) return;
  var RD = st.pendingResDestroy;
  var pl = st.players[RD.byPid];
  if (pl && pl.human) return;
  var target = null;
  for (var q = 0; q < st.players.length && !target; q++) {
    if (q === RD.byPid) continue;
    var rs = st.players[q].resources || [];
    for (var i = 0; i < rs.length; i++) {
      if (card(rs[i].cardId)) { target = rs[i].uid; break; }
    }
  }
  try { E.resolveResDestroy(target ? { resUid: target } : { pass: true }); }
  catch (e) {
    aiErr('[INWO] AI Resource: ' + (e && e.message ? e.message : e));
    try { if (E.getState().pendingResDestroy) E.resolveResDestroy({ pass: true }); } catch (e2) {}
  }
}
function settlePendingAttackWindow(E) {
  var st = E.getState();
  if (!st || !st.pendingAttack) return;
  /* Bodyguard / Talisman: si un humano tiene uno en mano, la ventana es suya. */
  for (var q = 0; q < st.players.length; q++) {
    var p = st.players[q];
    if (!p || !p.human) continue;
    var h = p.hand || [];
    for (var i = 0; i < h.length; i++) {
      var k = card(h[i]) && card(h[i]).effect && card(h[i]).effect.kind;
      if (k === 'bodyguard' || k === 'talisman') return;
    }
  }
  try { E.resolvePendingAttack(); }
  catch (e) { aiErr('[INWO] AI pendingAttack: ' + (e && e.message ? e.message : e)); }
}
/* NOTA: pendingTurnStart NO se cierra aqui a proposito. El motor solo lo abre
   cuando un HUMANO distinto del jugador del turno tiene 405/364/366 en mano
   (engine.js endTurn), asi que cerrarlo seria robarle su ventana. */

function settleWindows(E) {
  settleNegationWindow(E);
  settleLyhfWindow(E);
  settleLipsWindow(E);
  settleMaskWindow(E);
  settleAlignEditWindow(E);
  settlePeekWindow(E);
  settleCoverupWindow(E);
  settleResDestroyWindow(E);
  settlePendingAttackWindow(E);
  settleDrawWindow(E);
  settleEventWindow(E);
  settleRollWindow(E);
}

function runAttackResume(E, st, pid) {
  var A = st.attack;
  if (!A) return;
  if (A.pid !== pid) return;
  var humansLeft = 0;
  (st.players || []).forEach(function (p, qi) { if (p.human && qi !== pid) humansLeft++; });
  if (humansLeft > 0) return;
  try { E.resolveAttack(); }
  catch (e) { if (window.console) console.error('[INWO] AI: fallo al resolver el ataque: ' + (e && e.message ? e.message : e), e); throw e; }
  settleRollWindow(E);
}

/* Errors are RE-THROWN on purpose. app.js already wraps every AI call in a
   try/catch that logs '⚠ IA: ...' (runAI) or '⚠ IA reacción: ...'
   (scheduleResponses). Swallowing them here made that logging dead code and let
   the turn advance as if the AI had played normally. Rethrowing lets app.js
   report the failure and hand control back to the human. */
window.AI = {
  takeTurn: function (E, pid) { takeTurn(E, pid); },
  respond: function (E, pid) { respondInternal(E, pid); },
  /* Exportada a proposito: app.js la llama justo antes de `E.endTurn` de la IA.
     `settleWindows` ya cierra la ventana en cada punto de contacto con el motor,
     pero `E.endTurn` RECHAZA el turno si queda alguna abierta, y si un camino
     futuro del turno de la IA se olvidara de cerrar una, la partida se quedaria
     atascada sin crash (el throw cae en un catch que solo loguea). Esta segunda
     puerta, en el ultimo momento antes de terminar el turno, convierte ese
     atasco silencioso en nada. Se reutiliza `settleDrawWindow` para que la
     politica de eleccion este escrita una sola vez. */
  settleDraw: function (E) { settleDrawWindow(E); },
  /* Fase 3 — exportadas para las ventanas de rodadero/suceso:
     - reactWindow: app.js (driveWindow) la llama para que la IA aplique su
       politica sobre la ventana abierta, SIN cerrarla (el conductor decide).
     - settleWindows: puerta de cierre usada por los tests y por caminos donde
       nadie mas va a reaccionar (espectador IA vs IA). */
  reactWindow: function (E) { reactWindow(E); },
  settleWindows: function (E) { settleWindows(E); },
  _internal: { respondInternal: respondInternal, takeTurn: takeTurn }
};
})();
