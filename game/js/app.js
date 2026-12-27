/* INWO App — orquestador (Sisyphus self-build). Depende de: INWO_CARDS, Engine, AI, UI */
(function () {
'use strict';

var E = window.Engine;

function log(m) { window.UI.log(m); }
function refresh() {
  var st = E.getState();
  window.UI.render(st);
  return st;
}

function baseOf(id) { return String(id || '').replace(/\d+$/, ''); }

function concreteIds(bases) {
  var avail = E.availableIlluminati();
  var used = {};
  return bases.map(function (b) {
    var hits = avail.filter(function (c) { return baseOf(c.id) === b; });
    if (!hits.length) throw new Error('Illuminati no disponible: ' + b);
    /* Si dos jugadores eligen la misma sociedad, el segundo toma la otra copia
       (version 2) para no compartir id de carta. */
    var hit = hits.filter(function (h) { return !used[h.id]; })[0] || hits[0];
    used[hit.id] = true;
    return hit.id;
  });
}

var busyAI = false;
var respKey = null, respDone = {}, aiPending = null, respTimer = null;

function humanPid() {
  var st = E.getState();
  for (var i = 0; i < st.players.length; i++) if (st.players[i].human) return i;
  return -1;
}

/* The player who is allowed to SUPPORT the attack under way.
   Must NOT be the attacker: engine.addSupport rejects pid===A.pid and rejects a
   group the pid does not own. In hot-seat (2 humans) humanPid() always returns 0,
   so when player 1 attacked, player 0's own groups could never be used to aid or
   oppose, and self-defend was impossible. This mirrors stepResp()'s iteration:
   first human that is not the attacker. */
function responderPid() {
  var st = E.getState();
  var A = st.attack;
  for (var i = 0; i < st.players.length; i++) {
    if (A && i === A.pid) continue;
    if (st.players[i].human) return i;
  }
  return -1;
}

var CB = {
  onDrawPlot: function () { E.drawPlot(E.getState().currentPid); after('Robas una carta de Plot'); },
  onDrawGroup: function () { E.drawGroup(E.getState().currentPid); after('Robas una carta de Grupo'); },
  onExchangeIllum: function () { E.exchangeForPlot(E.getState().currentPid, { illum: true }); after('Intercambio ★ por Plot'); },
  onExtraGroupDraw: function () { E.illumDrawGroup(E.getState().currentPid); after('Acción Illuminati: draw extra'); },
  onAutoTakeover: function (handIdx, parentUid) { E.autoTakeover(E.getState().currentPid, handIdx, parentUid); after('Takeover automático'); },
  onPlayResource: function (handIdx) { E.playResource(E.getState().currentPid, handIdx); after('Recurso jugado'); },
  onPlayPlot: function (handIdx, targetUid) { E.playPlot(E.getState().currentPid, handIdx, targetUid); after('Plot jugado'); },
  /* L19 (P1-116) — 354 Reorganization. No cabe en onPlayPlot porque su `opts` es una
     LISTA de movimientos de estructura `{uid, newParentUid}`, y el camino generico
     llama sin `opts` (juego siempre el caso minimo: 0 movimientos). El motor valida
     la lista ENTERA antes de aplicar el primero (applyStructureMoves), asi que si
     un movimiento es ilegal no se gasta la accion Illuminati ni se toca la
     estructura: el error sale de E.playPlot y lo recoge `after`. */
  /* L20 (P1-121) — 408 Upheaval!. No cabe en onPlayPlot porque su `opts` es una
     * lista de ELECCIONES, una por jugador ("Each player must choose one group"),
     * no un objetivo unico. El motor valida la lista completa antes de retirar nada,
     * asi que si una eleccion es ilegal no se descarta nada ni se gasta la accion. */
  onPlayUpheaval: function (handIdx, choices) {
    E.playPlot(humanPid(), handIdx, null, { choices: choices });
    after('🌍 Upheaval!: cada jugador descarta un grupo (no cuentan como destruidos)');
  },
  /* L16 (P1-127) — 207 Blood, Toil, Tears and Sweat y 362 Scandal. No caben en
   * onPlayPlot porque su `opts` no es un nodo: 207 elige una carta New World Order
   * EN JUEGO (una Plot expuesta o linkada, que no es ningun nodo) y 362 elige RIVAL
   * + UNA alineacion. El motor valida las dos cosas antes de retirar fichas o
   *   descartar nada, asi que si la eleccion es ilegal no se gasta la accion Media. */
  onPlayNwoOne: function (handIdx, nwoCardId) {
    E.playPlot(humanPid(), handIdx, null, { nwoCardId: nwoCardId });
    after('🃏 Blood, Toil, Tears and Sweat: una carta New World Order descartada');
  },
  onPlayScandal: function (handIdx, rivalPid, align) {
    E.playPlot(humanPid(), handIdx, null, { rivalPid: rivalPid, align: align });
    after('🗞 Scandal contra ' + E.getState().players[rivalPid].name + ' (' + align + ')');
  },
  /* L22 — resolver la ventana de NEGACION. handIdx solo se usa con 'negate': es
   * el indice de catalogo de la carta de negacion del jugador humano. Con 'pass' no
   * hace falta, porque lo unico que hay que hacer es dejar que la Plot se juegue. */
  /* L26 · VENTANA DE ESPIONAJE. El segundo argumento de `E.resolvePendingPeek` es el
     * ACTOR de la decision, y no siempre es quien abrio la ventana: en la etapa 1 del 266
     * George the Janitor el impreso dice "That rival must now pick one of his hidden Plot
     * cards", o sea que decide el RIVAL. En la etapa 2 ("Now you decide") y en las demas
     * cartas decide quien la abrio. Por eso se lee de la ventana en vez de usar
     * `humanPid()` a pelo: si se usara el dueno, el motor rechazaria la etapa 1 (P1-153).
     * Si no hay ventana, `actor` queda a null y el motor responde con su "no hay ninguna
     * espionaje pendiente" sin lanzar. */
    onResolvePeek: function (action) {
      var pk = E.getState().pendingPeek;
      var actor = pk ? (pk.staged && pk.stage === 1 ? pk.rivalPid : pk.byPid) : null;
      E.resolvePendingPeek(action, actor);
      after('Espionaje resuelto');
    },
    onResolveNegation: function (action, handIdx) {
    E.resolvePendingNegation(action, humanPid(), handIdx == null ? null : handIdx);
    after(action === 'negate' ? 'Plot anulada: ambas cartas al descarte' : 'Plot jugada: nadie la niega');
  },
  onPlayReorg: function (handIdx, moves) {
    E.playPlot(E.getState().currentPid, handIdx, null, { moves: moves });
    after('🔀 Reorganization: ' + moves.length + ' movimiento(s) de estructura');
  },
  /* P1-010: una carta Goal no se juega, se REVELA al declarar victoria. Si el
     objetivo no se cumple la carta vuelve a la mano expuesta, asi que el
     intento nunca se pierde: solo se gasta la exposicion. */
  onDeclareGoalVictory: function (handIdx) {
    var r = E.declareGoalVictory(E.getState().currentPid, handIdx);
    if (r && r.lastGoalAttempt) {
      var a = r.lastGoalAttempt;
      if (a.met) after('\u{1F3C6} \u00A1VICTORIA! Carta Goal: ' + a.card);
      else log('\u26A0 La carta Goal ' + a.card + ' queda EXPUESTA en tu mano (ya no podras usarla para ganar).');
    }
    after('Carta Goal revelada');
  },
  onDiscard: function (ix) { E.discardCard(E.getState().currentPid, ix); after('Carta descartada'); },
  onDeclareAttack: function (type, attackerUid, tgt) {
    E.declareAttack(E.getState().currentPid, type, { attackerUid: attackerUid, uid: tgt.uid, handIdx: tgt.handIdx });
    try {
      var d = E.previewStrength();
      log('\u{1F3B2} Ataque montado: necesitas sacar ' + d.total + ' o MENOS con dos dados (solo un 11 o un 12 falla). Con ' + d.total + ' de fuerza, ganas casi siempre.');
      var ns = d.notes || [];
      if (ns.length) log('   En n\u00FAmeros: ' + ns.join(' \u00B7 '));
      log('   \u{1F4A1}\u00BFDudas? El bot\u00F3n \u00AB+10\u00BB refuerza tu ataque antes de tirar.');
    } catch (e) { log('⚠ No se pudo calcular la fuerza del ataque: ' + e.message); }
    after('Ataque declarado (' + type + ')');
  },
  onSupport: function (entry) { E.addSupport(responderPid(), entry); after(entry.oppose ? 'Te opones' : 'Ayudas al ataque'); },
  onSelfDefend: function () { E.addSupport(responderPid(), { selfDefend: true }); after('Defensa propia (Power×2)'); },
  onResolveAttack: function () {
    E.resolveAttack();
    var lr = null; try { lr = E.getState().lastResultText; } catch (e) {}
    after(lr ? ('🎲 ' + lr) : 'Ataque resuelto');
  },
  /* P1-016 — Cierre de la ventana de reacción. Si un Assassination quedó
     anunciado (porque alguien tiene un Bodyguard o un Talisman en la mano), el
     ataque NO se resuelve solo: hace falta una acción explícita. Sin este botón
     la partida se queda colgada, porque onPlayPlot nunca resolvía. */
  onResolvePendingAttack: function () {
    var st = E.resolvePendingAttack();
    var r = st.lastPlotResult || {};
    if (r.cancelled) after('❌ ' + (r.reason || 'ataque cancelado'));
    else if (r.pending === undefined && r.ok === false && r.reason) after('❌ ' + r.reason);
    else after((r.ok ? '✅ ' : '❌ ') + (r.plot || 'Ataque instantáneo') + ' vs ' + (r.target || '?') +
               ' · fuerza ' + (r.strength != null ? r.strength : '?') +
               ' · dados ' + (r.roll != null ? r.roll : 'sin tirada') +
               (r.ok ? ' · ÉXITO' : ' · ' + (r.reason || 'fallo')));
  },
  /* P1-016 — Una carta de cancelación no elige objetivo: protege a la carta que
     el ataque iba a matar. Por eso el motor no necesita targetUid. */
  onPlayCancelCard: function (handIdx) {
    try { E.playPlot(E.getState().currentPid, handIdx); after('Carta de cancelación jugada'); }
    catch (e) { log('⚠ ' + e.message); }
  },
  /* P1-024 — Una carta de RODADERO tampoco elige objetivo: modifica el numero
     que ya salio, no a quien se ataca. Ojo con el doble paso: jugar la carta
     MODIFICA el rodadero pero la ventana sigue ABIERTA, porque varias cartas
     pueden encadenarse. El cierre es un boton aparte (onResolvePendingRoll). */
  onPlayRollCard: function (handIdx, opts) {
    /* L29 — `opts` es el pago de 258 Fnord!: {pay:{mode:'top'}} o
       {pay:{mode:'hand',handIdx:[a,b]}}. Las demás cartas de rodadero no lo usan. */
    /* Fase 3: `responderPidFor` resuelve el pid del respondedor (durante una
       ventana el que reacciona puede no ser el jugador activo). */
    try { E.playPlot(responderPidFor(handIdx), handIdx, null, opts || {}); after('Carta de rodadero jugada'); }
    catch (e) { log('⚠ ' + e.message); }
  },
  /* L29 — 232 Crop Circles: acción de búsqueda. `deck` es 'plot'|'group'; el motor
     cobra la ficha de un grupo Magic, valida el derecho de robo y abre la ventana
     de búsqueda (pendingDraw mode 'search') que se resuelve con onResolveDraw. */
  onPlayCropCircles: function (handIdx, deck) {
    try { E.playPlot(E.getState().currentPid, handIdx, null, { deck: deck }); after('🍄 Crop Circles: mazo abierto, elige tus cartas'); }
    catch (e) { log('! ' + e.message); }
  },
  onResolvePendingRoll: function () {
    var st = E.resolvePendingRoll();
    var r = st.lastPlotResult || {};
    if (r.cancelled) after('⚠ ' + (r.reason || 'rodadero anulado'));
    else if (r.reroll) after('🔁 ' + (r.plot || 'Carta de rodadero') + ': ' + (r.reason || 'se repite el rodadero'));
    else if (r.mod) after('🎲 ' + (r.plot || 'Carta de rodadero') + ': el rodadero pasa de ' + r.from + ' a ' + r.roll);
    else after((r.ok ? '✔ ' : '✖ ') + (r.plot || 'Ataque') + ' vs ' + (r.target || '?') +
               ' · fuerza ' + (r.strength != null ? r.strength : '?') +
               ' · dados ' + (r.roll != null ? r.roll : 'sin tirada'));
  },
  onBoost: function (idx, toDefense) { try { E.addBoost(E.getState().currentPid, idx, toDefense); after('📜 Plot +10 añadido al ataque'); } catch (e) { log('⚠ ' + e.message); } },
  /* P1-026 — el ataque privilegiado. Lo declara el ATACANTE sobre su propio
     ataque, y solo antes de que nadie participe. */
  onTogglePrivilege: function () {
    try { E.togglePrivilege(); after('Ataque declarado PRIVILEGIADO: nadie mas puede ayudar ni oponerse'); }
    catch (e) { log('! ' + e.message); }
  },
  /* P1-027 — cartas de la ventana de SUCESO. Mismo contrato de dos pasos que
     §37: jugar la carta NO cierra la ventana; cerrar es otro boton. */
  onPlayEventCard: function (handIdx, opts) {
    /* Fase 3: `responderPidFor` resuelve el pid del respondedor (el humano
       reclama el suceso abierto por el robo de la IA). */
    try { E.playPlot(responderPidFor(handIdx), handIdx, null, opts || {}); after('Carta de suceso jugada: ahora aplica el resultado'); }
    catch (e) { log('! ' + e.message); }
  },
  /* L8a — 361/388/411 (deck_manip). `opts` trae lo que el jugador eligio en el menu
     de showDeckMenu: `{n}` para la cima del mazo, `{handIx}` para las cartas de la
     mano y `{bonusUids}` para los grupos que reciben el token extra. Se pasan como
     4º argumento igual que onPlayEventCard; el objetivo de mesa es `null` porque estas
     cartas no tienen un grupo OBJETIVO (los que reciben el token se eligen a mano y ya
     viajan dentro de `opts`). */
  onPlayDeckManip: function (handIdx, opts) {
    try { E.playPlot(E.getState().currentPid, handIdx, null, opts || {}); after('Plot de manipulacion de mazo jugado'); }
    catch (e) { log('! ' + e.message); }
  },
  onResolvePendingEvent: function () {
    var st = E.resolvePendingEvent();
    var r = st.lastPlotResult || {};
    if (r.stolen) after((r.ok ? '✔ ' : '⚠ ') + (r.by ? r.by + ' se queda con ' : '') + r.stolen +
      (r.paid ? ' (paga con ' + r.paid + ')' : ''));
    else after((r.ok ? '✔ ' : '⚠ ') + (r.reason || 'suceso resuelto'));
  },
  /* L8b — 233 Crystal Skull / 367 Shroud of Turin (draw_hook). A diferencia de las otras
     tres ventanas, aqui `act` NO es "aplicar lo que ya decidio una carta": es la ELECCION
     en si. El robo ya se aplazo y las cartas ya salieron del mazo, asi que cada boton de
     la barra llama directamente a este callback con su respuesta: `{pick,rest}` para 233
     (que carta de las tres te quedas, y las otras dos arriba o abajo) o `{take}` para 367
     (la de cima o la del fondo sin mirar). El mensaje se deriva del propio log del motor
     porque el motor ya lo explica con el nombre de las cartas concretas. */
  onResolveDraw: function (act) {
    try { E.resolvePendingDraw(act || {}); after('Eleccion de robo resuelta'); }
    catch (e) { log('! ' + e.message); }
  },
  /* L8c — 405 Unlucky 13: la ventana de comienzo de turno se cierra desde aqui.
   * El play usa humanPid(), NO currentPid: durante la ventana currentPid apunta
   * al jugador cuyo turno va a empezar (el objetivo), no al que reacciona. */
  /* L8c/L14 — la ventana de comienzo de turno se cierra desde aqui, y ahora la
   * comparten 405 Unlucky 13 y 364 Seize the Time!.
   * El play usa humanPid(), NO currentPid: durante la ventana el motor ya ha
   * movido currentPid al jugador cuyo turno va a empezar (engine.js: S.currentPid=next
   * al abrir la ventana), o sea el OBJETIVO, no el que reacciona.
   * cardId solo se usa para el texto del registro: el motor valida la carta por si
   * misma y su error (si lo hay) llega al registro por el catch, no por aqui. */
  onTurnStartPlay: function (handIdx, cardId) {
    var nm = cardId === 'seizethetime' ? 'Seize the Time!' : (cardId === 'unlucky13' ? 'Unlucky 13' : 'la carta');
    try { E.playPlot(humanPid(), handIdx, null, {}); after(nm + ' jugada en el comienzo del turno'); }
    catch (e) { log('! ' + e.message); }
  },
  onTurnStartPass: function () {
    try { E.resolvePendingTurnStart({ pass: true }); after('Los rivales dejan pasar el comienzo del turno'); }
    catch (e) { log('! ' + e.message); }
  },
  /* L31 — LYHF y Fraternal Orders. LYHF la cierra el INSTIGADOR (byPid), que
     durante la ventana no es currentPid, así que humanPid() y no currentPid.
     Fraternal sí es acción del turno: currentPid. */
  onResolveLyhf: function (pos) {
    try { E.resolveLyhf(humanPid(), pos); after('La pelea se resuelve: una carta va al descarte, la otra vuelve a la mano del rival'); }
    catch (e) { log('! ' + e.message); }
  },
  onFraternalDraw: function (uid) {
    try { E.fraternalDraw(E.getState().currentPid, uid); after('Fraternal Orders: robas una carta de Grupo'); }
    catch (e) { log('! ' + e.message); }
  },
  /* L32 — Center for Weird Studies: "discard any Plot card and add an extra
   * Action token to any of your Groups or Resources which has already used
   * its action". La UI no tiene selector de doble eleccion: se recarga el
   * PRIMER grupo/resource propio que ya gasto su ficha y se descarta el
   * primer Plot de la mano; el motor valida el resto (laguna UI declarada en
   * plan.md SS82: para elegir el objetivo concreto, usar la API del motor). */
  /* L46 - accion de grupo: el motor aplica los defaults (primer rival / primera Plot expuesta).
     L69 - `opts` viaja desde la UI: las acciones que necesitan objetivo (bring_relief)
     lo eligen con un clic y lo mandan aqui; el motor lo valida y rechaza con su motivo. */
  onUseGroupAction: function (uid, opts) {
    try {
      var stG = E.getState();
      E.useGroupAction(stG.currentPid, uid, opts || {});
      after('Accion de grupo usada');
    } catch (e) { log("! " + e.message); }
  },

  onCwsRefuel: function () {
    try {
      var stE = E.getState();
      var me = stE.players[stE.currentPid];
      if (!me || !me.human) return;
      var tgt = null;
      var wk = function (n) {
        if (tgt || n.cardId == null) return;
        if (n.tokensAtTurnStart != null && (n.tokens || 0) < n.tokensAtTurnStart) { tgt = n.uid; return; }
        (n.children || []).forEach(wk);
      };
      wk(me.structure);
      if (!tgt) {
        for (var r = 0; r < (me.resources || []).length; r++) {
          var rr = me.resources[r];
          if (rr.tokensAtTurnStart != null && (rr.tokens || 0) < rr.tokensAtTurnStart) { tgt = rr.uid; break; }
        }
      }
      if (!tgt) { log('! CWS: ninguno de tus grupos ya ha usado su accion este turno'); return; }
      var plot = null;
      for (var h = 0; h < (me.hand || []).length; h++) { if (me.hand[h].type === 'plot') { plot = me.hand[h].idx; break; } }
      if (plot == null) { log('! CWS: no tienes Plot cards que descartar'); return; }
      E.weirdRefuel(stE.currentPid, tgt, plot);
      after('Center for Weird Studies: accion recargada (Plot descartada)');
    } catch (e) { log('! ' + e.message); }
  },
  /* L34 — Read My Lips y Death Mask. Ambas las cierra el DECISOR (byPid,
     que durante la ventana no es currentPid): humanPid(). */
  onLipsUse: function () {
    try { E.resolveLips(humanPid(), true); after('Read My Lips: el ataque se convierte en fallo'); }
    catch (e) { log('! ' + e.message); }
  },
  onLipsPass: function () {
    try { E.resolveLips(humanPid(), false); after('Read My Lips: el ataque se aplica'); }
    catch (e) { log('! ' + e.message); }
  },
  onMaskJoin: function () {
    try { E.maskJoin(humanPid()); after('Death Mask: el grupo Magic entra tras los dados'); }
    catch (e) { log('! ' + e.message); }
  },
  onMaskPass: function () {
    try { E.maskPass(humanPid()); after('Death Mask: el grupo Magic no entra'); }
    catch (e) { log('! ' + e.message); }
  },
  /* L9 — 332 Orbital Mind Control Lasers. La ventana la abre E.useGadgetAction y
   * la cierra E.resolveAlignEdit. Aqui NO se elige grupo ni alineacion: eso ya lo
   * ha hecho la UI (pick + selects), asi que solo se reenvia la decision. Usamos
   * currentPid (NO humanPid) porque `useGadgetAction` exige requireOwnMain: el
   * Gadget solo se puede usar en TU turno, a diferencia de la ventana de 405. */
  /* L11 - JUGAR UN DUPLICADO DESDE LA MANO (220/227/287/309). La habilitadora y el
     duplicado se juegan en UNA SOLA llamada: el texto de las 4 cartas dice "Used
     this card WHEN YOU PLAY, from your hand, ...", asi que no hay ventana de
     reaccion y no hace falta settler en la IA. El motor devuelve los errores
     oficiales (falta de original, de alcance o de coste) y aqui se muestran. */
  onPlayDuplicate: function (dupIdx, enablerIdx, parentUid) {
    try {
      E.playGroupFromHand(E.getState().currentPid, dupIdx, enablerIdx, parentUid);
      after('Duplicado jugado');
    } catch (e) { log('! ' + e.message); }
  },
  onUseGadgetAction: function (resourceUid) {
    try { E.useGadgetAction(E.getState().currentPid, { resourceUid: resourceUid }); after('Accion de Gadget abierta'); }
    catch (e) { log('! ' + e.message); }
  },
  onResolveAlignEdit: function (act) {
    try { E.resolveAlignEdit(act || {}); after(act && act.pass ? 'Gadget no usado' : 'Alineacion editada'); }
    catch (e) { log('! ' + e.message); }
  },
  /* L12 / P1-083 - 378 Suicide Squad. Abre y cierra la ventana de la accion de un
   * Resource ya en juego. El objetivo NO lo elige el motor: se abre una ventana y el
 * jugador elige cual de los Resources del rival destruir (DoD 6). El catch es el
 * mismo patron que onUseGadgetAction/onResolveAlignEdit, para que un rechazo por
 * regla del motor llegue al registro y no solo a la consola (P1-076). */
  onUseResDestroy: function (resourceUid) {
    try { E.useResDestroy(E.getState().currentPid, { resourceUid: resourceUid }); after('Accion de Resource abierta'); }
    catch (e) { log('! ' + e.message); }
  },
  onResolveResDestroy: function (act) {
    try { E.resolveResDestroy(act || {}); after(act && act.pass ? 'Resource no usado' : 'Dado tirado'); }
    catch (e) { log('! ' + e.message); }
  },
  /* L13 / P1-091 - 245 Earthquake Projector. Su impreso dice 'This device can act
   * once per turn. It can increase the Power of any Attack to Destroy a Place, or
   * of any Disaster card, by 2. Gadget ACTION': el objetivo es CUALQUIER ataque, no
   * una carta concreta, asi que el motor lo aplica al proximo Disaster/ataque a
   * destruir que se anuncie y NO abre ventana de eleccion. Aqui solo se le da al
   * jugador el boton que ejecuta la accion (lo pone chipAct en el panel de
   * Resources). El catch es el mismo patron que onUseResDestroy: un rechazo por
   * regla del motor llega al registro y no solo a la consola (P1-076). */
  onUseDisasterBoost: function (resourceUid) {
    try { E.useDisasterBoost(E.getState().currentPid, { resourceUid: resourceUid }); after('Earthquake Projector se activa: +2 al Poder del proximo ataque'); }
    catch (e) { log('! ' + e.message); }
  },
  /* L23 / P1-146 - Mercenaries, Spear of Longinus, The Library at Alexandria. El
   * impreso de las tres es "usa su ACCION para dar un bonus al Poder de un
   * ataque ya declarado", asi que el objetivo NO lo elige el motor (es el
   * ataque abierto) y por eso solo hace falta el boton, igual que
   * onUseDisasterBoost. El catch es el mismo patron: un rechazo por regla del
   * motor llega al registro y no solo a la consola (P1-076). */
  onUseAttackBonus: function (resourceUid) {
    try { E.useAttackBonus(E.getState().currentPid, { resourceUid: resourceUid }); after('El Resource aporta su bonus al ataque'); }
    catch (e) { log('! ' + e.message); }
  },
  onPlayCombo: function (handIdx, targetUid, mainCardId, otherCardId) {
    try {
      E.playPlot(humanPid(), handIdx, targetUid, { mainCardId: mainCardId, otherCardId: otherCardId });
      after('⛓ Ataque combinado anunciado');
    }     catch (e) { log('! ' + e.message); }
  },
  /* L35 — 051 Celebrity Spokesman: dos picks acumulados por route('spokesmanP'/'spokesmanO'). */
  onPlaySpokesman: function (handIdx, personalityUid, orgUid) {
    try {
      E.playPlot(humanPid(), handIdx, null, { personalityUid: personalityUid, orgUid: orgUid });
      after('🎤 Celebrity Spokesman enlazado');
    } catch (e) { log('! ' + e.message); }
  },
  /* L36 — acciones de Resource (P1-167). */
  onUseL36Cancel: function (resUid, kind, targetUid) {
    try {
      var pid = E.getState().currentPid, o = { resourceUid: resUid, mode: 'cancel', targetUid: targetUid };
      if (kind === 'bigfoot_cancel') E.useBigfoot(pid, o);
      else if (kind === 'hallu_cancel') E.useHallucinations(pid, o);
      else E.useLochNess(pid, o);
      after('🚫 Accion del objetivo cancelada (ficha devuelta)');
    } catch (e) { log('! ' + e.message); }
  },
  onUseBigfootBoost: function (resUid) {
    try { E.useBigfoot(E.getState().currentPid, { resourceUid: resUid, mode: 'boost' }); after('✊ Bigfoot: +3 al Intento de Control'); } catch (e) { log('! ' + e.message); }
  },
  onUseHallucinationsBoost: function (resUid) {
    try { E.useHallucinations(E.getState().currentPid, { resourceUid: resUid, mode: 'boost' }); after('💀 Hallucinations: +3 al Intento de Destruir'); } catch (e) { log('! ' + e.message); }
  },
  onUseLochNessBoost: function (resUid, mode) {
    try { E.useLochNess(E.getState().currentPid, { resourceUid: resUid, mode: mode || 'destroy' }); after('🌊 Loch Ness: bono aplicado al ataque'); } catch (e) { log('! ' + e.message); }
  },
  onUseFrogGod: function (resUid) {
    try { E.useFrogGod(E.getState().currentPid, { resourceUid: resUid }); after('🐸 The Frog God abre la interferencia'); } catch (e) { log('! ' + e.message); }
  },
  onPlayDietPlan: function (handIdx, scienceUid, rivalUid) {
    try {
      E.playPlot(humanPid(), handIdx, null, { scienceUid: scienceUid, rivalUid: rivalUid });
      after('💊 Miracle Diet Plan aplicado');
    } catch (e) { log('! ' + e.message); }
  },
  /* L37 — familia reactivas (P1-168). */
  onCoverupUse: function () {
    try { E.resolveCoverup(humanPid(), true); after('🛡 Cover-Up: el ataque se convierte en FALLO'); } catch (e) { log('! ' + e.message); }
  },
  onCoverupPass: function () {
    try { E.resolveCoverup(humanPid(), false); after('🛡 Cover-Up: el ataque se aplica'); } catch (e) { log('! ' + e.message); }
  },
  onUseSerum: function (resUid) {
    try { E.useSerum(E.getState().currentPid, { resourceUid: resUid }); after('💉 Immortality Serum: Personality robada e inmortal'); } catch (e) { log('! ' + e.message); }
  },
  onChangeArk: function (resUid, newUid) {
    try { E.changeArk(E.getState().currentPid, { resourceUid: resUid, newUid: newUid }); after('📜 Ark of the Covenant: nombre actualizado'); } catch (e) { log('! ' + e.message); }
  },
  onResolveArkPenalty: function (uid) {
    try { E.resolveArkPenalty(humanPid(), uid); after('📜 Ark of the Covenant: penalizacion aplicada'); } catch (e) { log('! ' + e.message); }
  },
  onMoveGroup: function (uid, newParentUid) { E.moveGroup(E.getState().currentPid, uid, newParentUid); after('Grupo movido'); },
  onEndTurn: function (discardPlots) { endTurnFlow(discardPlots); }
};

function after(msg) {
  if (msg) log(msg);
  var st = refresh();
  if (checkOver(st)) return;
  if (st.attack && !st.attack.resolved) { scheduleResponses(); return; }
  /* Fase 3: ventana de rodadero/suceso abierta (por resolver un ataque, jugar
     una reactiva o aplicar la ventana). El turno pausado se reanuda desde
     resumeFromWindow cuando el humano aplica; NUNCA relanzando takeTurn, que
     duplicaria el turno de la IA. onResolvePendingRoll/Event llegan aqui, asi
     que este es el UNICO punto de reanudacion que hace falta. */
  if (st.pendingRoll || st.pendingEvent) { driveWindow(function () { resumeFromWindow(); }); return; }
  if (respKey !== null) { respKey = null; resumeAfterAttack(); return; }
  /* P2-AF4: si el humano acaba de aplicar una ventana abierta por la IA
     (Embezzlement al robar, Botched Contact al takeover, negacion...), aiPending
     sigue puesto: resumeFromWindow reentra en finishAITurn. Con `maybeRunAI`
     la IA relanzaba takeTurn y chocaba con "Ya robaste tu carta de
     Plot este turno" (E.drawPlot), congelando su turno. Cuando no hay aiPending
     ni ventana, resumeFromWindow cae a maybeRunAI: mismo comportamiento. */
  resumeFromWindow();
}

/* ---- control de velocidad (espectador IA vs IA y ritmo general) ---- */
var SPEEDS = [1, 2, 4];
var speedIx = 0;
try { speedIx = parseInt(localStorage.getItem('inwo_speed') || '0', 10) || 0; } catch (e) {}
if (!(speedIx >= 0 && speedIx < SPEEDS.length)) speedIx = 0;
function isSpec() { try { return E.getState().players.every(function (p) { return !p.human; }); } catch (e) { return false; } }
function D(ms) {
  var f = SPEEDS[speedIx];
  var base = isSpec() ? 4000 : 380;
  return Math.max(120, Math.round(ms * base / 1000 / f));
}
function ensureSpeedBtn() {
  var help = document.getElementById('helpBtn');
  if (!help || document.getElementById('speedBtn')) return;
  var b = document.createElement('button');
  b.id = 'speedBtn'; b.className = 'spdbtn';
  b.title = 'Velocidad de juego de la IA';
  function lbl() { b.textContent = '\u23F1 \u00D7' + SPEEDS[speedIx]; }
  b.onclick = function () { speedIx = (speedIx + 1) % SPEEDS.length; try { localStorage.setItem('inwo_speed', String(speedIx)); } catch (e) {} lbl(); };
  lbl();
  help.parentNode.insertBefore(b, help);
}
/* ---- dificultad de la IA (facil / normal / dificil) ---- */
var DIFFS = ['easy', 'normal', 'hard'];
var DIFF_LABEL = { easy: 'F\u00E1cil', normal: 'Normal', hard: 'Dif\u00EDcil' };
var diffIx = 1;
try { diffIx = parseInt(localStorage.getItem('inwo_diff') || '1', 10); } catch (e) {}
if (!(diffIx >= 0 && diffIx < DIFFS.length)) diffIx = 1;
function applyDiff() { try { if (window.AI) window.AI._difficulty = DIFFS[diffIx]; } catch (e) {} }
applyDiff();
function ensureDiffBtn() {
  var help = document.getElementById('helpBtn');
  if (!help || document.getElementById('diffBtn')) return;
  var b = document.createElement('button');
  b.id = 'diffBtn'; b.className = 'spdbtn';
  b.title = 'Dificultad de la IA (clic para cambiar)';
  function lbl() { b.textContent = 'IA: ' + DIFF_LABEL[DIFFS[diffIx]]; }
  b.onclick = function () {
    diffIx = (diffIx + 1) % DIFFS.length;
    try { localStorage.setItem('inwo_diff', String(diffIx)); } catch (e) {}
    applyDiff(); lbl();
  };
  lbl();
  help.parentNode.insertBefore(b, help);
}
/* ---- ventana de reacciones: IA responde a ataques humanos y viceversa ---- */
function scheduleResponses() {
  var st = E.getState();
  var A = st.attack;
  if (!A || A.resolved || st.phase === 'gameover') return;
  if (respKey !== A.id) { respKey = A.id; respDone = {}; }
  clearTimeout(respTimer);
  stepResp();
  function stepResp() {
    var s = E.getState(), a = s.attack;
    if (!a || a.resolved) return;
    for (var q = 0; q < s.players.length; q++) {
      if (q === a.pid) continue;
      if (respDone[a.id + '_' + q]) continue;
      if (s.players[q].human) return; /* espera los botones del humano */
      respDone[a.id + '_' + q] = true;
      respTimer = setTimeout(function () {
        try { window.AI.respond(E, q); } catch (e) { log('⚠ IA reacción: ' + e.message); }
        refresh();
        scheduleResponses();
      }, D(500));
      return;
    }
    /* todos los demás ya reaccionaron */
    if (!s.players[a.pid].human) {
      respTimer = setTimeout(function () {
        try { E.resolveAttack(); } catch (e) { log('⚠ resolver: ' + e.message); }
        resumeAfterAttack();
      }, D(1100));
    }
    /* atacante humano: resuelve con el botón RESOLVER ▶ */
  }
}
function resumeAfterAttack() {
  /* Any AI respond-timer queued by scheduleResponses() is now obsolete: the
     attack is over. It used to survive and fire later against an unrelated game
     state, injecting a support for a player who was no longer defending. */
  if (respTimer != null) { clearTimeout(respTimer); respTimer = null; }
  var st = refresh();
  if (checkOver(st)) return;
  if (aiPending != null) {
    var p = aiPending; aiPending = null;
    finishAITurn(p);
  } else {
    maybeRunAI();
  }
}

/* ---- Fase 3: maquina de estados de las ventanas de rodadero/suceso ----
   Las ventanas P1-024 (rodadero) y P1-027 (suceso) tienen RESPONDEDORES:
   jugadores que sostienen una carta que el motor habilito para esa ventana
   exacta (responders[].cardIdx es el indice global de la carta). Antes la IA
   las cerraba a ciegas en su turno (settleWindows) y el humano nunca podia
   jugar sus reactivas contra acciones de la IA. Ahora:
     1. Los respondedores IA aplican su politica (AI.reactWindow) con retardo.
     2. Si queda un respondedor HUMANO (con la carta aun en mano), se espera:
        la UI le pinta su mano y el boton «Aplicar el resultado».
     3. Si no queda nadie, se aplica la ventana y se sigue (onDone).
   Usa su PROPIO temporizador (winTimer): resumeAfterAttack limpia respTimer y
   no debe matar una reaccion de ventana en vuelo. */
var winTimer = null;
function winRespondersLeft(st, isAI) {
  var win = st.pendingRoll || st.pendingEvent;
  if (!win || !win.responders) return [];
  return (win.responders || []).filter(function (r) {
    var pl = st.players[r.pid];
    if (!pl || pl.human !== !isAI) return false;
    return pl.hand.indexOf(r.cardIdx) >= 0;
  });
}
function winHumanPending(st) { return winRespondersLeft(st, false).length > 0; }
function applyWindowAndChain(onDone, isRoll) {
  try { if (isRoll) E.resolvePendingRoll(); else E.resolvePendingEvent(); }
  catch (e) { log('⚠ ' + e.message); }
  var s2 = refresh();
  if (checkOver(s2)) return;
  if (s2.pendingRoll || s2.pendingEvent) { driveWindow(onDone); return; }
  onDone();
}
function driveWindow(onDone) {
  var st = E.getState();
  if (st.phase === 'gameover') return;
  var win = st.pendingRoll || st.pendingEvent;
  if (!win) { onDone(); return; }
  var isRoll = !!st.pendingRoll;
  var aiLeft = winRespondersLeft(st, true);
  if (aiLeft.length) {
    /* Guardia anti-bucle: si la IA no consume ninguna carta en esta pasada
       (politica de pasar, o un fallo ya logueado), no reiterar eternamente. */
    var before = aiLeft.map(function (r) { return r.pid + ':' + r.cardIdx; }).sort().join('|');
    clearTimeout(winTimer);
    winTimer = setTimeout(function () {
      try { window.AI.reactWindow(E); } catch (e) { log('⚠ IA reacción: ' + e.message); }
      var s2 = E.getState();
      var after2 = winRespondersLeft(s2, true);
      var consumed = after2.map(function (r) { return r.pid + ':' + r.cardIdx; }).sort().join('|') !== before;
      if (!consumed) { applyWindowAndChain(onDone, isRoll); return; }
      driveWindow(onDone);
    }, D(600));
    return;
  }
  if (winHumanPending(st)) { refresh(); return; } /* el humano decide con sus botones */
  applyWindowAndChain(onDone, isRoll);
}
/* Continuacion tras aplicar una ventana: ventanas encadenadas -> driveWindow;
   turno de IA pausado -> finishAITurn; si no, el flujo normal (maybeRunAI). */
function resumeFromWindow() {
  var st = refresh();
  if (checkOver(st)) return;
  if (st.pendingRoll || st.pendingEvent) { driveWindow(function () { resumeFromWindow(); }); return; }
  if (aiPending != null) { var p = aiPending; aiPending = null; finishAITurn(p); return; }
  maybeRunAI();
}
/* Fase 3 — pid del respondedor cuya carta habilitada en la ventana abierta es
   `handIdx` (indice global). Durante una ventana el que reacciona puede no ser
   el jugador activo (el humano reacciona a un rodadero/suceso de la IA). Si la
   ventana no lo lista, se asume el activo (comportamiento pre-Fase 3). */
function responderPidFor(handIdx) {
  var st = E.getState();
  var win = st.pendingRoll || st.pendingEvent;
  if (win && win.responders) {
    for (var i = 0; i < win.responders.length; i++) {
      if (win.responders[i].cardIdx === handIdx) return win.responders[i].pid;
    }
  }
  return st.currentPid;
}

function checkOver(st) {
  if (st.phase === 'gameover' && st.winner) {
    var names = (st.winner.pids || []).map(function (p) { return st.players[p] ? st.players[p].name : p; }).join(' & ');
    window.UI.showGameOver((names || 'Alguien') + ' gana: ' + (st.winner.how || ''), st);
    return true;
  }
  return false;
}

function endTurnFlow(discardPlots) {
  try {
    /* IMPORTANTE: E.endTurn() YA avanza currentPid y hace beginTurn del siguiente.
       Nunca volver a llamar beginTurn aquí (bug histórico de doble avance). */
    E.endTurn(discardPlots && discardPlots.length ? { discardPlots: discardPlots } : undefined);
    afterAdvance();
  } catch (e) { log('⚠ ' + e.message); refresh(); }
}

function afterAdvance() {
  var st = refresh();
  if (checkOver(st)) return;
  var cur = st.players[st.currentPid];
  if (!cur) return;
  /* L8c — 405: igual que maybeRunAI: la ventana de comienzo de turno bloquea el
   * turno del proximo jugador; endTurn abre la ventana y retorna sin beginTurn,
   * asi que aqui el turno del IA no puede arrancar todavia (P1-047). */
  if (st.pendingTurnStart) return;
  if (!cur.human) { runAI(st.currentPid); return; }
  if (countHumans(st) > 1) window.UI.showCurtain('Pasa el dispositivo a ' + cur.name, function () { refresh(); });
}

function countHumans(st) { return st.players.filter(function (p) { return p.human; }).length; }

function needsHuman(st) {
  var A = st.attack;
  if (!A) return false;
  for (var q = 0; q < st.players.length; q++) if (q !== A.pid && st.players[q].human) return true;
  return false;
}
/* P2-AF3: ¿hay un HUMANO entre los negadores potenciales de la ventana de
   negacion? (AI.humanResponds no cubre pendingNegation: sus respondedores viven
   en negs[], no en responders[]) */
function negHumanPending(st) {
  var N = st && st.pendingNegation;
  if (!N || !N.negs) return false;
  for (var i = 0; i < N.negs.length; i++) {
    var pl = (st.players || [])[N.negs[i].pid];
    if (pl && pl.human) return true;
  }
  return false;
}

function runAI(pid) {
  if (busyAI) return;
  busyAI = true;
  setTimeout(function () {
    try {
      var st = E.getState();
      if (st.phase === 'gameover') { busyAI = false; return; }
      window.AI.takeTurn(E, pid);
      st = E.getState();
      if (st.attack && !st.attack.resolved && needsHuman(st)) {
        /* la IA dejó un ataque abierto esperando tu reacción */
        aiPending = pid; busyAI = false; refresh(); scheduleResponses(); return;
      }
      /* Fase 3: ventana de rodadero/suceso con respondedor humano — se PAUSA el
         turno (aiPending) y driveWindow conduce la ventana; al aplicar el humano,
         resumeFromWindow reentra en finishAITurn. Sin la pausa, takeTurn->endTurn
         pisaba la ventana y las reactivas del humano eran papel mojado. */
      if (st.pendingRoll || st.pendingEvent) {
        aiPending = pid; busyAI = false; refresh();
        driveWindow(function () { resumeFromWindow(); });
        return;
      }
      /* P2-AF3: ventana de negacion con negador humano — pausa SIN driveWindow
         (driveWindow no conduce la negacion; el humano decide en la UI y
         onResolveNegation -> after -> resumeFromWindow reentra). Sin negador
         humano, AI.settleWindows (llamada dentro de takeTurn) ya la cerro. */
      if (st.pendingNegation && negHumanPending(st)) {
        aiPending = pid; busyAI = false; refresh(); return;
      }
      finishAITurn(pid);
    } catch (e) { busyAI = false; log('⚠ IA: ' + e.message); refresh(); }
  }, D(350));
}

function finishAITurn(pid) {
  busyAI = false;
  try {
    var st = E.getState();
    if (st.phase === 'gameover') { checkOver(refresh()); return; }
    if (st.attack && !st.attack.resolved) { try { E.resolveAttack(); } catch (e) { log('⚠ IA no pudo resolver el ataque: ' + e.message); } }
    /* Fase 3: resolver el ataque pudo abrir la ventana de rodadero (el defensor
       humano sostiene Bribery...). NO se avanza a endTurn con ella abierta: se
       pausa el turno y driveWindow conduce — la IA reacciona si le toca; el
       humano decide si tambien es respondedor; al aplicar, se reentra aqui. */
    var stw = E.getState();
    if (stw.pendingRoll || stw.pendingEvent) {
      aiPending = pid; refresh();
      driveWindow(function () { var q = aiPending; aiPending = null; finishAITurn(q); });
      return;
    }
    /* P2-AF3: negacion con negador humano — mismo trato que en runAI. */
    if (stw.pendingNegation && negHumanPending(stw)) { aiPending = pid; refresh(); return; }
    /* L8b — ultima puerta antes de terminar: `E.endTurn` rechaza si queda una
       eleccion de robo abierta (233/367). `settleWindows` ya la cierra en cada
       contacto con el motor, asi que esto solo puede saltar si un camino futuro
       se olvida; sin esta linea la partida se quedaria atascada en silencio,
       porque el throw cae en el catch de abajo y solo loguea. */
    if (window.AI && window.AI.settleDraw) { try { window.AI.settleDraw(E); } catch (e) { log('⚠ IA no pudo resolver su eleccion de robo: ' + e.message); } }
    /* P2-AF3: segunda puerta para la NEGACION (y demas ventanas): si algo la
       reabrio tras el settleDraw, se cierra aqui o se pausa si el humano es
       negador; evita el atasco silencioso que solo loguea el throw. */
    if (!negHumanPending(E.getState()) && window.AI && window.AI.settleWindows) {
      try { window.AI.settleWindows(E); } catch (e) { log('⚠ IA no pudo cerrar sus ventanas: ' + e.message); }
    }
    /* E.endTurn avanza y hace beginTurn del siguiente él mismo */
    E.endTurn();
    afterAdvance();
  } catch (e) { busyAI = false; log('⚠ IA fin de turno: ' + e.message); refresh(); }
}

function maybeRunAI() {
  var st = E.getState();
  if (st.phase === 'gameover' || busyAI) return;
  /* L8c — 405: la ventana de comienzo de turno bloquea el turno del proximo
   * jugador hasta que el humano decida. Sin esta guarda runAI arrancaria el
   * turno del IA con la ventana abierta y 405 seria injugable (P1-047). */
  if (st.pendingTurnStart) return;
  var cur = st.players[st.currentPid];
  if (cur && !cur.human) runAI(st.currentPid);
}

function start(mode, bases) {
  try {
    window.UI.init(CB);
    ensureSpeedBtn();
    ensureDiffBtn();
    applyDiff();
    /* Auditoria (backlog §66.4/§65): window.__INWO_STATE de solo lectura para que la
     * verificacion en navegador real (consola, harness externo) deje de depender de
     * inyeccion de cartas. publicState() (engine.js:1181) es una proyeccion campo a
     * campo reconstruida en cada llamada, con los arrays internos copiados (slice):
     * mutar lo que devuelve el getter NO toca el estado vivo del motor. */
    try {
      Object.defineProperty(window, '__INWO_STATE', {
        configurable: false, enumerable: true,
        /* null = todavia no hay partida (publicState exige estado vivo). */
        get: function () { try { return E.getState(); } catch (e) { return null; } }
      });
    } catch (e) { /* si ya existia, se respeta el primero */ }
    /* reinicio blindado: sin residuos de partidas anteriores */
    try {
      clearTimeout(respTimer); respTimer = null; respKey = null; respDone = {};
      aiPending = null; busyAI = false;
      document.body.classList.remove('spectate');
      var ovz = document.getElementById('overlays'); if (ovz) ovz.innerHTML = '';
      ['hdrBtns','board','handCards','actionBtns','logLines'].forEach(function (id) {
        var el = document.getElementById(id); if (el) el.innerHTML = '';
      });
      if (window.UI.resetForNewGame) window.UI.resetForNewGame();
    } catch (e) {}
    window.UI.showSetupScreen({
      illuminati: [],
      onStart: function (m, pickedBases, dailySeedStr) {
        var players;
        if (m === 'hot-seat') players = [{ name: 'Jugador 1', human: true }, { name: 'Jugador 2', human: true }];
        else if (m === 'ai-vs-ai') players = [{ name: 'IA-1', human: false }, { name: 'IA-2', human: false }];
        else players = [{ name: 'Jugador 1', human: true }, { name: 'IA', human: false }];
        if (dailySeedStr) {
          var hs = 5381; for (var hi = 0; hi < dailySeedStr.length; hi++) hs = ((hs * 33) ^ dailySeedStr.charCodeAt(hi)) >>> 0;
          if (E.setSeed) E.setSeed(hs);
        } else if (E.clearSeed) E.clearSeed();
        E.newGame(players);
        var ids = concreteIds(pickedBases);
        E.setIlluminati(0, ids[0]);
        E.setIlluminati(1, ids[1]);
        E.startGame();
        document.body.classList[m === 'ai-vs-ai' ? 'add' : 'remove']('spectate');
        document.body.classList.add('ingame');
        if (dailySeedStr) log('Reto diario: semilla ' + dailySeedStr);
        log('Partida iniciada: modo ' + (m === 'vs-ai' ? 'Humano vs IA' : (m === 'ai-vs-ai' ? 'IA vs IA (espectador)' : 'Hot-seat')));
        refresh();
        /* tutorial primero; la partida arranca SOLO al pulsar «¡ENTENDIDO, A JUGAR!» */
        window.UI.showHowTo(function () { refresh(); maybeRunAI(); });
      }
    });
  } catch (e) { alert('Error al iniciar: ' + e.message); }
}

window.App = { start: start };
})();
